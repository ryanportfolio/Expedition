// UI system: everything the player reads and clicks that is not part of the world.
//
// Two places to draw. The interface layer (src/ui/layer.js) is a second canvas over the game view: it
// keeps its size whatever the world's zoom and is redrawn only when its view model changes. The
// game's own view buffer gets what belongs to a spot in the world: the giant's thought bubble
// (src/ui/bubble.js), the building ghost (src/ui/build.js) and the advisors' arrows.
//
//   play      village card, goal, giant, miracles, build card, pause and sound buttons, the lamb and
//             the crow (src/guide/guide.js decides what they say), markers for a village off screen,
//             tips on hover and a short line about what just happened (src/ui/panels.js)
//   title     game.state.screen === 'title': a click, Enter or Space sets 'play', emits `game-start` once
//   pause     Esc (with nothing to put away or drop), P or the pause button: game.paused stops the sim;
//             how to play and settings (src/ui/screens.js). Mouse, or arrows and Enter
//   win card  once, when game.state.won first turns true in play; its button or Enter closes it (a
//             click only after a second, so a stray click mid-throw cannot)
//   debug     backquote: the creature's mind (src/ui/debug.js), PageUp / PageDown scroll it
//
// Keys: 1-3 pick a building (the same key, right click or Esc puts it away), H goes home, P pauses.
// Clicking a card travels: the village and miracles cards to your temple, the goal to the other
// village, the giant's to the giant.
//
// With screen unset (node checks, scenarios until they set it) nothing is drawn and no input is held.
//
// Reads: game.state.power, alignment, belief, beliefMix, won, wonHow, creatureThought, screen;
// game.systems.creature (.entity, .brain, .state(); may be absent), miracles.costs(), alignment.state(),
// village (validate, placeBlueprint, stats, lastReason, sim.buildingAt), hand.state.
// Writes: game.state.screen, game.paused, game.settings, camera.edgeBlocked, and game.state.uiCapture,
// an accessor that is true while the title, the menu or the win card is up, while a building is
// picked, or while the pointer is over a panel; the hand starts nothing while it is true. It is
// computed when read, so a press between ticks sees the pointer where it is. Assigning true or false
// pins it (checks), null hands it back.
//
// The first update or draw decides on the title: main.js creates the game before a scenario attaches.
import { VILLAGE } from '../village/config.js';
import { createSettings } from '../settings.js';
import { createGuide } from '../guide/guide.js';
import { createLayer } from '../ui/layer.js';
import { layout, panelRects, menuLayout, withRibbon, contains, overlaps } from '../ui/layout.js';
import * as P from '../ui/panels.js';
import { drawTitle, titleRects, drawMenu, drawWin, winRects } from '../ui/screens.js';
import { icon } from '../ui/theme.js';
import { drawThought } from '../ui/bubble.js';
import { drawDebug, tableLines } from '../ui/debug.js';
import { BUILD_KINDS, BUILD_KEYS, costOf, drawGhost, reasonText } from '../ui/build.js';

const WIN_CLICK_DELAY = 1; // sim seconds before a click may close the win card
const NEWS_TIME = 5; // sim seconds a line about what happened stays up
const STATS_EVERY = 0.25; // sim seconds between counts of the village (it walks every villager)
const LOOK_DELAY = 0.45; // sim seconds the hand rests on something before its tip shows
const FALLBACK_COSTS = Object.freeze({ rain: 15, heal: 20, fire: 20, lightning: 30 });
const HIGH = 0.66; // the brain's "high" need

const MIRACLE_TIP = {
  rain: ['Rain', 'Crops and trees grow, and fires go out.', 'blue'],
  heal: ['Heal', 'People and buildings under it recover.', 'green'],
  fire: ['Fire', 'Burns homes, crops, trees and people.', 'red'],
  lightning: ['Lightning', 'One hard strike. It hurts and frightens.', 'purple'],
};
const BUILD_TIP = { house: 'A home. More beds, more people.', field: 'Grows the grain your people eat.', store: 'Keeps grain, wood and ore.' };
const JOB = { farmer: 'Farmer', forester: 'Forester', miner: 'Miner', builder: 'Builder', worshipper: 'Worshipper', breeder: 'Parent', idle: 'Villager' };
const DOING = { eat: 'eating', throw: 'throwing', smash: 'smashing', haul: 'carrying', water: 'watering', play: 'playing with', sleep: 'sleeping', poop: 'fertilising', idle: 'resting', wander: 'wandering', build: 'putting up' };
const THING = { grain: 'grain', villager: 'villagers', tree: 'trees', rock: 'rocks', wood: 'wood', field: 'fields', building: 'buildings' };
/** What a villager says yes to when the hand sets them down by a workplace: the job stays until shaken off. */
const NEW_JOB = {
  farmer: ['A new farmer', 'They will work the fields from now on.'],
  forester: ['A new forester', 'They will cut and plant trees from now on.'],
  miner: ['A new miner', 'They will dig ore from now on.'],
  builder: ['A new builder', 'They will build from now on.'],
  worshipper: ['A new worshipper', 'They will pray at the temple and earn you worship.'],
  breeder: ['A new parent', 'Set down by a home, they will raise children there.'],
};
/** A brain action key ('eat:grain') in words. */
export function actionText(key) {
  const [verb, target] = String(key).split(':');
  const v = DOING[verb] ?? verb, t = THING[target];
  if (!t) return verb === 'play' ? 'playing' : v;
  return `${v} ${t}`;
}

export function create(game) {
  game.state ??= {};
  const st = game.state;
  const { events, input, display, camera } = game;
  const settings = (game.settings ??= createSettings());
  const layer = createLayer(display.canvas);
  const guide = createGuide(game);

  let titlePending = !!display.canvas; // browser boot: decided once a scenario has had its chance
  let time = 0;
  let winSeen = st.won === true; // a game that starts already won shows no card
  let win = null; // { since }
  let menu = null; // { at: the item the keyboard is on, or -1; drag: the slider being dragged }
  let debugOpen = false, debugScroll = 0;
  let starts = 0;
  let pinned = null; // uiCapture pinned by assignment
  let news = null; // { title, text, bad, until }
  let stats = null, statsAt = -1;
  let look = { key: '', since: 0 }; // what the hand rests on
  let last = null; // what the last frame drew, for checks
  const build = { kind: null, placed: [], lastTry: null };

  const playing = () => st.screen === 'play';
  const village = () => game.systems.village;

  // ---------------------------------------------------------------- reads
  function creatureSys() {
    const cs = game.systems.creature, e = cs?.entity;
    return e && game.world.get(e.id) === e ? cs : null;
  }
  function creatureInfo() {
    const cs = creatureSys();
    if (!cs) return null;
    const s = typeof cs.state === 'function' ? cs.state() : {}, brain = cs.brain;
    return {
      needs: s.needs ?? brain?.needs ?? {},
      weak: !!(s.weak ?? brain?.weak),
      lean: Number.isFinite(s.lean) ? s.lean : (brain?.alignmentLean?.() ?? 0),
    };
  }
  function mood(info) {
    if (info.weak) return { mood: 'Weak with hunger', urgent: true };
    const n = info.needs, top = P.NEEDS.reduce((a, b) => ((n[b] ?? 0) > (n[a] ?? 0) ? b : a));
    if ((n[top] ?? 0) >= HIGH) return { mood: { hunger: 'Hungry', fatigue: 'Tired', boredom: 'Bored' }[top], urgent: true };
    if (String(st.creatureThought?.key).startsWith('sleep')) return { mood: 'Asleep', urgent: false };
    return { mood: 'Content', urgent: false };
  }
  const costs = () => {
    const c = game.systems.miracles?.costs?.();
    return c && typeof c === 'object' ? c : FALLBACK_COSTS;
  };
  function counts() {
    if (!stats || time - statsAt >= STATS_EVERY || time < statsAt) { stats = village()?.stats?.()?.player ?? null; statsAt = time; }
    return stats ?? { population: 0, cap: 0, grain: 0, wood: 0, ore: 0 };
  }
  const site = (who) => {
    const s = who === 'rival' ? game.world.sites?.rival : game.world.sites?.temple;
    return s && Number.isFinite(s.x) ? { x: s.x + 0.5, y: s.y + 0.5 } : null;
  };
  /** 'left' or 'right' when a village lies outside the view, else null. */
  function sideOf(who) {
    const s = site(who);
    if (!s) return null;
    const v = camera.worldToView(s.x, s.y, game.world.heightAt(s.x, s.y));
    if (v.sx >= 0 && v.sx < display.w && v.sy >= 0 && v.sy < display.h) return null;
    return v.sx < display.w / 2 ? 'left' : 'right';
  }

  // ---------------------------------------------------------------- layout
  function currentLayout() {
    layer.fit(display, settings.uiSize);
    const L = layout(layer.w, layer.h, { giant: !!creatureSys(), debug: debugOpen });
    L.edges = [];
    if (playing()) {
      const rows = { left: 0, right: 0 };
      for (const who of ['rival', 'home']) {
        const side = sideOf(who);
        if (side) L.edges.push({ who, side, rect: P.edgeRect(L, side, who, rows[side]++) });
      }
    }
    // the advisors, one under the other; one with no room above the giant's card waits
    L.advice = { ...L.advice, lamb: null, crow: null };
    if (playing()) {
      const say = guide.current();
      let y = L.advice.y;
      for (const who of ['lamb', 'crow']) {
        if (!say[who]) continue;
        const a = P.adviceRects(L.advice.x, y, say[who].text, Math.min(146, L.W - 2 * L.advice.x - 44));
        if (Math.max(a.face.y + a.face.h, a.box.y + a.box.h) > L.advice.bottom) break;
        L.advice[who] = { ...a, id: say[who].id };
        y = Math.max(a.face.y + a.face.h, a.box.y + a.box.h) + 7;
      }
      // markers on the left go under the advisors, and under each other
      const taken = ['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].box, L.advice[w].face] : []));
      for (const e of L.edges) if (e.side === 'left') {
        while (taken.some((r) => overlaps(e.rect, r))) e.rect.y += 1;
        taken.push({ ...e.rect, h: e.rect.h + 4 });
      }
    }
    return L;
  }
  const pointer = () => (input.pointer.inside && display.w ? layer.pointer(display, input.pointer) : null);

  /** Everything a click can land on now, front first: [{ id, rect }]. */
  function hits(L) {
    if (st.screen === 'title') return [{ id: 'play', rect: titleRects(L.W, L.H).play }];
    if (!playing()) return [];
    if (menu) return menuLayout(L.W, L.H).items.map((i) => ({ id: i.id, rect: i }));
    if (win) return [{ id: 'close', rect: winRects(L.W, L.H).close }];
    const out = [{ id: 'pause', rect: L.pause }, { id: 'sound', rect: L.sound }];
    for (const w of ['lamb', 'crow']) if (L.advice[w]) out.push({ id: `hide:${w}`, rect: L.advice[w].close });
    for (const e of L.edges) out.push({ id: `go:${e.who}`, rect: e.rect });
    P.MIRACLE_ORDER.forEach((m, i) => out.push({ id: `miracle:${m}`, rect: L.miracleSlots[i] }));
    if (village()) BUILD_KINDS.forEach((k, i) => out.push({ id: `build:${k}`, rect: L.buildSlots[i] }));
    out.push({ id: 'village', rect: withRibbon(L.village) }, { id: 'goal', rect: withRibbon(L.goal) }, { id: 'worship', rect: withRibbon(L.miracles) });
    if (L.giant) out.push({ id: 'giant', rect: withRibbon(L.giant) });
    return out;
  }
  const hitAt = (L, p) => (p ? hits(L).find((h) => contains(h.rect, p.x, p.y))?.id ?? null : null);
  function onPanel(L, p) {
    if (!p) return false;
    return panelRects(L).some((r) => contains(r, p.x, p.y)) || L.edges.some((e) => contains(e.rect, p.x, p.y))
      || ['lamb', 'crow'].some((w) => L.advice[w] && (contains(L.advice[w].box, p.x, p.y) || contains(L.advice[w].face, p.x, p.y)));
  }
  const overPanel = () => playing() && onPanel(currentLayout(), pointer());

  function capture() {
    if (pinned != null) return pinned;
    if (st.screen === 'title') return true;
    if (!playing()) return false;
    return !!(menu || win || build.kind) || overPanel();
  }
  Object.defineProperty(st, 'uiCapture', {
    configurable: true, enumerable: true, get: capture, set(v) { pinned = v == null ? null : !!v; },
  });
  // A panel by the window's edge: overshooting it by a few px must not slide the view away.
  camera.edgeBlocked = () => {
    if (st.screen === 'title' || menu || win) return true;
    if (!playing()) return false;
    const p = pointer();
    if (!p) return false;
    const L = currentLayout(), near = 8;
    const say = ['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].face, L.advice[w].box] : []));
    return [...panelRects(L), ...L.edges.map((e) => e.rect), ...say].some((r) => contains({ x: r.x - near, y: r.y - near, w: r.w + 2 * near, h: r.h + 2 * near }, p.x, p.y));
  };

  // ---------------------------------------------------------------- flow
  function resolveTitle() {
    if (!titlePending) return;
    titlePending = false;
    if (!game.scenario) st.screen = 'title';
  }
  function start() {
    if (st.screen !== 'title') return false;
    st.screen = 'play';
    starts++;
    events.emit('game-start', {});
    news = judge = dropped = null; // the village has been living behind the title: its news is old
    return true;
  }
  function closeWin() { const was = !!win; win = null; return was; }
  function openMenu(on = true) {
    if (!playing() || win) return false;
    if (on && !menu) { menu = { at: -1, drag: null }; cancelBuild(); } else if (!on) menu = null;
    game.paused = !!menu;
    return !!menu;
  }
  function checkWon() {
    if (playing() && st.won === true && !winSeen) { winSeen = true; openMenu(false); win = { since: time }; cancelBuild(); }
  }
  function tell(title, text, bad = false) { news = { title, text, bad, until: time + NEWS_TIME }; }
  function travel(who) {
    const e = who === 'giant' ? creatureSys()?.entity : null, s = e ?? site(who === 'rival' ? 'rival' : 'home');
    if (s) camera.glideTo?.(s.x, s.y, e?.z ?? game.world.heightAt(s.x, s.y));
  }

  // ---------------------------------------------------------------- what just happened
  events.on('miracle-fizzle', ({ miracle, cost, power }) => {
    tell(`Not enough worship for ${miracle}`, `It costs ${cost} and you have ${Math.floor(power)}. Set people at your temple to pray.`, true);
  });
  // read a tick later: the creature system works out the act it is judged for while handling this event
  let judge = null;
  events.on('stroke', () => { judge = 'stroke'; });
  events.on('slap', () => { judge = 'slap'; });
  // a slow drop sets a villager's job for good (dropAssign in src/village/sim.js): say which one, or a
  // miss by a few px turns a worshipper into a parent and nobody knows
  let dropped = null;
  const lifted = new Map(); // villager id -> the job the player had given them when the hand took them
  events.on('grab', (p) => {
    const e = game.world.get(p?.entityId);
    if (e?.kind === 'villager' && e.owner === 'player') lifted.set(e.id, e.byHand ? e.job : null);
  });
  events.on('release', (p) => {
    const e = game.world.get(p?.entityId);
    if (!e || !lifted.has(e.id)) return;
    if (!p.thrown && !p.shaken) dropped = { id: e.id, job: lifted.get(e.id) };
    lifted.delete(e.id);
  });
  function tellJob() {
    const e = game.world.get(dropped.id);
    if (e?.airborne) return; // the job may still change where they land
    if (e?.byHand && e.job !== dropped.job && NEW_JOB[e.job]) tell(...NEW_JOB[e.job]);
    dropped = null;
  }
  events.on('building-complete', ({ kind, owner }) => { if (owner === 'player') tell('Built', `Your new ${kind} is ready.`); });
  events.on('building-destroyed', ({ kind, buildingId }) => {
    const b = game.world.get(buildingId);
    if (!b || b.owner === 'player') tell('Destroyed', `${b ? 'Your' : 'A'} ${kind} is gone.`, true);
  });

  // ---------------------------------------------------------------- build
  /** The placement the pointer would make now: { kind, tx, ty, ok, reason } or null. */
  function hoverPlacement() {
    const p = input.pointer;
    if (!build.kind || !playing() || win || menu || !p.inside || !p.hit || overPanel()) return null;
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    const v = village()?.validate?.(build.kind, tx, ty, 'player') ?? { ok: false, reason: 'no village' };
    return { kind: build.kind, tx, ty, ok: !!v.ok, reason: v.ok ? null : v.reason };
  }
  const handFull = () => !!game.systems.hand?.state?.held?.length;
  /** Picks a kind for placing (the picked kind again puts it away). Returns the picked kind. */
  function pickBuild(kind) {
    // with a full hand a click puts down what it holds, so it cannot also place a building
    if (!playing() || win || menu || handFull() || !BUILD_KINDS.includes(kind)) return build.kind;
    build.kind = build.kind === kind ? null : kind;
    return build.kind;
  }
  function cancelBuild() {
    const was = build.kind;
    build.kind = null;
    return was != null;
  }
  /** Tries to plan the picked kind at the tile under the pointer. Returns the building id or null. */
  function placeAtPointer() {
    const hover = hoverPlacement();
    if (!hover) return null;
    const vs = village(), id = vs.placeBlueprint(hover.kind, hover.tx, hover.ty, 'player');
    const reason = id == null ? vs.lastReason ?? hover.reason : null;
    build.lastTry = { kind: hover.kind, tx: hover.tx, ty: hover.ty, ok: id != null, id, reason, at: time };
    if (id == null) return null; // the ghost under the pointer already says why
    build.placed.push({ id, kind: hover.kind, tx: hover.tx, ty: hover.ty });
    statsAt = -1;
    const cost = costOf(hover.kind), have = counts().wood;
    if (have < cost) tell('Planned, but short of wood', `A ${hover.kind} takes ${cost} wood and you have ${short(have)}. Drop a tree on the plan to help.`, true);
    else tell('Planned', `Your people will build the ${hover.kind}.`);
    return id;
  }
  const short = (n) => Math.floor(Math.max(0, n) || 0);

  // ---------------------------------------------------------------- the menu
  function slide(item, x) {
    const v = Math.max(0, Math.min(1, (x - item.track.x) / item.track.w));
    if (item.id === 'uiSize') settings.set('uiSize', Math.round(v * 2) - 1);
    else settings.set(item.id, Math.round(v * 20) / 20);
  }
  function useItem(item, x = null) {
    if (item.kind === 'button') openMenu(false);
    else if (item.kind === 'toggle') settings.set(item.id, !settings[item.id]);
    else if (x != null) { slide(item, x); menu.drag = item.id; }
  }
  function menuKey(code) {
    const { items } = menuLayout(layer.w, layer.h), it = items[menu.at];
    if (code === 'ArrowDown' || code === 'ArrowUp') menu.at = (menu.at + (code === 'ArrowDown' ? 1 : menu.at < 0 ? 0 : -1) + items.length) % items.length;
    else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') it ? useItem(it) : code !== 'Space' && openMenu(false);
    else if ((code === 'ArrowLeft' || code === 'ArrowRight') && it) {
      const d = code === 'ArrowLeft' ? -1 : 1;
      if (it.id === 'volume') settings.set('volume', Math.max(0, Math.min(1, Math.round((settings.volume + d * 0.1) * 20) / 20)));
      else if (it.id === 'uiSize') settings.set('uiSize', settings.uiSize + d);
      else if (it.kind === 'toggle') settings.set(it.id, d > 0);
    }
  }

  // ---------------------------------------------------------------- input
  function click(id) {
    const [what, arg] = id.split(':');
    if (what === 'pause') openMenu();
    else if (what === 'sound') game.systems.audio?.toggleMute?.();
    else if (what === 'hide') guide.dismiss(arg);
    else if (what === 'go') travel(arg);
    else if (what === 'goal') travel('rival');
    else if (what === 'giant') travel('giant');
    else if (what === 'build') pickBuild(arg);
    else if (what === 'village' || what === 'worship' || what === 'miracle') travel('home');
  }
  events.on('key-down', ({ code }) => {
    const enter = code === 'Enter' || code === 'NumpadEnter';
    if (st.screen === 'title') { if (enter || code === 'Space') start(); return; }
    if (code === 'Backquote') { debugOpen = !debugOpen; return; }
    if (!playing()) return;
    if (code === 'Escape' || code === 'KeyP') {
      // Esc first undoes what is in progress; the hand, whose listener runs before this one, has
      // already dropped what it held or let go of the giant
      const busy = code === 'Escape' && !!game.systems.hand?.state?.escaped;
      if (win) closeWin();
      else if (menu) openMenu(false);
      else if (code === 'Escape' && cancelBuild()) return;
      else if (!busy) openMenu();
      return;
    }
    if (menu) { menuKey(code); return; }
    if (win) { if (enter) closeWin(); return; }
    if (code in BUILD_KEYS) pickBuild(BUILD_KINDS[BUILD_KEYS[code]]);
    else if (code === 'KeyH') travel('home');
    else if (debugOpen && code === 'PageDown') debugScroll += 4;
    else if (debugOpen && code === 'PageUp') debugScroll = Math.max(0, debugScroll - 4);
  });
  events.on('pointer-down', ({ button }) => {
    if (st.screen === 'title') { if (button === 0) start(); return; }
    if (!playing()) return;
    const L = currentLayout(), p = pointer();
    if (win) { if (button === 0 && time - win.since >= WIN_CLICK_DELAY && hitAt(L, p) === 'close') closeWin(); return; }
    if (menu) {
      const item = button === 0 && p && menuLayout(L.W, L.H).items.find((i) => contains(i, p.x, p.y));
      if (item) useItem(item, p.x);
      return;
    }
    if (button === 2) { cancelBuild(); return; }
    if (button !== 0) return;
    const id = hitAt(L, p);
    if (id) click(id);
    else if (build.kind) placeAtPointer();
  });
  events.on('pointer-up', () => {
    if (!menu?.drag) return;
    followSlider(); // the last move may not have been drawn yet
    menu.drag = null;
  });
  function followSlider() {
    const p = pointer(), item = menuLayout(layer.w, layer.h).items.find((i) => i.id === menu.drag);
    if (p && item) slide(item, p.x);
  }

  // ---------------------------------------------------------------- tips
  /** The tip for a panel: { title, text } or null. */
  function panelTip(id) {
    const [what, arg] = (id ?? '').split(':'), n = counts();
    if (what === 'miracle') {
      const [title, words, colour] = MIRACLE_TIP[arg], cost = costs()[arg];
      const lack = cost - Math.floor(st.power ?? 0);
      return { title: `${title}: ${cost} worship`, text: lack > 0 ? `${words} You need ${lack} more. People at your temple pray for it.` : `${words} Take the ${colour} orb from your temple and drop it.` };
    }
    if (what === 'worship') return { title: 'Worship', text: `Pays for miracles. ${n.jobs?.worshipper ?? 0} of your people pray at the temple. Set more there to earn it faster.` };
    if (what === 'build') return { title: `${arg[0].toUpperCase()}${arg.slice(1)}: ${costOf(arg)} wood`, text: `${BUILD_TIP[arg]} Click, then pick a spot. Key ${BUILD_KINDS.indexOf(arg) + 1}.` };
    if (what === 'village') {
      const a = st.alignment ?? 0, seen = a > 0.15 ? 'You are seen as kind.' : a < -0.15 ? 'You are seen as cruel.' : 'They have not made up their minds about you.';
      return { title: 'Your village', text: `${n.population} people, beds for ${n.cap}. Grain ${short(n.grain)}, wood ${short(n.wood)}, ore ${short(n.ore)}. ${seen}` };
    }
    if (what === 'goal' || arg === 'rival') {
      if (st.won) return { title: 'Their village', text: 'It is yours. Play on as you like.' };
      const s = game.systems.alignment?.state?.() ?? {}, im = s.mix?.impress ?? 0, sc = s.mix?.scare ?? 0;
      const how = im + sc > 0 ? ` So far ${Math.round((100 * im) / (im + sc))}% wonder, ${100 - Math.round((100 * im) / (im + sc))}% fear.` : '';
      return { title: 'Win over their village', text: s.fading ? `They are forgetting you. Do something there again.${how}` : `Help or hurt them until they believe in you.${how} Each quarter you reach is safe.` };
    }
    if (arg === 'home') return { title: 'Your village', text: 'Click or press H to go home.' };
    if (what === 'giant') return giantTip();
    if (what === 'pause') return { title: 'Pause', text: 'How to play, and settings. Esc or P.' };
    if (what === 'sound') return { title: game.systems.audio?.muted ? 'Sound is off' : 'Sound is on', text: 'Click or press M.' };
    if (what === 'hide') return { title: '', text: 'Hide this. Hints can be turned off in the pause menu.' };
    return null;
  }
  function giantTip() {
    const cs = creatureSys();
    if (!cs) return null;
    const learned = (cs.brain?.table?.().aggregates ?? []).filter((a) => Math.abs(a.score) >= 0.05).sort((a, b) => b.score - a.score);
    const best = learned[0]?.score > 0 ? learned[0] : null, worst = learned.at(-1)?.score < 0 ? learned.at(-1) : null;
    const now = `Now ${actionText(st.creatureThought?.key ?? 'idle')}.`;
    const knows = best || worst ? `${best ? ` You taught it to like ${actionText(best.key)}.` : ''}${worst ? ` You taught it to avoid ${actionText(worst.key)}.` : ''}` : ' Rub it when it does well, right-click it when it does not.';
    return { title: 'Your giant', text: now + knows };
  }
  /** The tip for what the hand rests on in the world, once it has rested there a moment. */
  function worldTip() {
    const p = input.pointer, hand = game.systems.hand?.state;
    if (!p.inside || !p.hit || p.buttons || hand?.held?.length || build.kind) { look = { key: '', since: time }; return null; }
    const e = hand?.hoverId != null ? game.world.get(hand.hoverId) : null;
    const b = e ? null : village()?.ready ? village().sim.buildingAt(p.x, p.y) : null;
    const it = e ?? b, key = it ? `${it.kind}${it.id}` : '';
    if (key !== look.key) look = { key, since: time };
    if (!it || time - look.since < LOOK_DELAY) return null;
    if (it.kind === 'creature') return giantTip();
    if (it.kind === 'orb') { const [title, words] = MIRACLE_TIP[it.miracle] ?? []; return title ? { title: `${title}: ${costs()[it.miracle]} worship`, text: `${words} Drag it where you want it.` } : null; }
    if (it.kind === 'villager') return it.owner === 'player' ? { title: JOB[it.job] ?? 'Villager', text: it.byHand ? 'You gave them this job. Shake them to take it back.' : 'Drag to lift. Set them down at a workplace to give them its job.' } : { title: 'One of theirs', text: 'Whatever you do to them, their village will hear of it.' };
    if (it.kind !== 'building') return null;
    if (it.stage !== 'done') return { title: `A ${it.type}, not built yet`, text: `${short(it.woodHave)} of ${short(it.woodCost)} wood. Drop wood or a tree here to help.` };
    if (it.type === 'store') return { title: 'Store', text: `Grain ${short(it.grain)}, wood ${short(it.wood)}, ore ${short(it.ore)}. Room for ${VILLAGE.storeCap} of each. Hold the button on it to take some.` };
    if (it.type === 'temple') return { title: 'Your temple', text: 'Set people here to pray. Take an orb to cast a miracle.' };
    if (it.type === 'field') return { title: 'Field', text: (it.growth ?? 0) >= 1 ? 'Ripe. Hold the button on it to gather the grain.' : `${Math.floor((it.growth ?? 0) * 100)}% grown. Rain speeds it up.` };
    if (it.type === 'house') return { title: 'Home', text: `${counts().population} people share ${counts().cap} beds in your village.` };
    if (it.type === 'mine') return { title: 'Mine', text: 'Your miners dig ore here.' };
    return null;
  }

  // ---------------------------------------------------------------- draw
  /** The view model: every value the layer shows, already as rough as it is drawn. */
  function model(L) {
    const n = counts(), info = creatureInfo(), al = game.systems.alignment?.state?.() ?? {};
    const r2 = (v) => Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
    return {
      people: n.population, grain: n.grain, wood: n.wood, ore: n.ore, kind: build.kind,
      alignment: r2(st.alignment),
      power: Math.floor(Math.max(0, Number.isFinite(st.power) ? st.power : 0)), powerCap: VILLAGE.powerCap ?? 100, costs: costs(),
      belief: st.won ? 1 : Math.floor((st.belief || 0) * 200 + 1e-6) / 200,
      mix: st.won && !(al.mix?.impress || al.mix?.scare) ? { impress: +(st.wonHow !== 'scare'), scare: +(st.wonHow === 'scare') } : { impress: r2(al.mix?.impress), scare: r2(al.mix?.scare) },
      fading: !!al.fading, won: st.won === true,
      giant: info && { ...mood(info), look: Math.round(info.lean * 2) / 2, needs: Object.fromEntries(P.NEEDS.map((k) => [k, r2(info.needs[k])])) },
      muted: !!game.systems.audio?.muted,
    };
  }
  function paintPlay(c, L, v, hot, tip) {
    const out = {};
    out.village = P.drawVillage(c, L.village, v);
    out.goal = P.drawGoal(c, L.goal, v);
    P.drawButton(c, L.pause, 'pause', hot === 'pause');
    P.drawButton(c, L.sound, v.muted ? 'mute' : 'sound', hot === 'sound');
    for (const e of L.edges) P.drawEdge(c, e.rect, e.side, e.who, hot === `go:${e.who}`);
    for (const w of ['lamb', 'crow']) if (L.advice[w]) P.drawAdvice(c, w, L.advice[w], hot === `hide:${w}`);
    if (L.giant && v.giant) out.giant = P.drawGiant(c, L.giant, v.giant);
    out.miracles = P.drawMiracles(c, L.miracles, L.miracleSlots, v, hot);
    if (village()) P.drawBuild(c, L.build, L.buildSlots, v, hot);
    if (L.debug) {
      out.debug = drawDebug(c, L.debug, creatureInfo() && { ...creatureInfo(), table: creatureSys().brain?.table?.() ?? null }, debugScroll);
      debugScroll = out.debug.scroll;
    }
    if (tip) { out.tip = { ...P.tipRect(L, tip, tip.near), ...tip }; P.drawTip(c, out.tip, tip); }
    return out;
  }
  function currentTip(L, hot) {
    if (menu || win) return null;
    const t = hot && panelTip(hot);
    if (t) {
      // beside the thing itself, but clear of the card it sits in
      const r = hits(L).find((h) => h.id === hot).rect, card = hot.startsWith('miracle') ? L.miracles : hot.startsWith('build') ? L.build : null;
      return { ...t, near: card ? { ...withRibbon(card), x: r.x, w: r.w } : r };
    }
    if (news && time < news.until) return { title: news.title, text: news.text, bad: news.bad, near: null };
    if (build.kind) return { title: `Click to plan a ${build.kind}`, text: 'Right-click or Esc puts it away.', near: withRibbon(L.build) };
    const w = playing() && !overPanel() ? worldTip() : null;
    return w && { ...w, near: null };
  }
  function paintLayer(ctx) {
    const L = currentLayout(), hot = hitAt(L, pointer());
    const base = { layout: L, hot, title: null, menu: null, win: null, play: null, tip: null };
    let key = 'off', paint = () => {};
    if (st.screen === 'title') {
      key = `title ${hot}`;
      paint = (c) => { base.title = drawTitle(c, hot); };
    } else if (playing()) {
      const v = model(L), tip = currentTip(L, hot);
      base.model = v;
      base.tip = tip;
      const mind = debugOpen ? `${Math.floor(time * 4)} ${debugScroll}` : '';
      const set = menu && [settings.volume, settings.uiSize, settings.hints, settings.effects, settings.edgePan, menu.at];
      key = JSON.stringify([v, hot, tip, L.edges, L.advice, mind, set, !!win, st.wonHow]);
      paint = (c) => {
        base.play = paintPlay(c, L, v, hot, tip);
        if (menu) base.menu = drawMenu(c, settings, hot, menu.at);
        if (win) base.win = drawWin(c, st.wonHow, hot);
      };
    }
    const drew = layer.draw(`${key} ${lutId(ctx.lut)}`, ctx.lut, paint);
    // a frame that changed nothing keeps what the last redraw reported
    last = drew ? base : { ...base, title: last?.title ?? null, menu: last?.menu ?? null, win: last?.win ?? null, play: last?.play ?? null };
  }
  const lutIds = new WeakMap();
  let lutCount = 0;
  const lutId = (lut) => { if (!lutIds.has(lut)) lutIds.set(lut, ++lutCount); return lutIds.get(lut); };

  /** What belongs to a spot in the world, into the game's own view. */
  let world = { bubble: null, ghost: null, arrows: [] };
  function paintWorld(ctx) {
    world = { bubble: null, ghost: null, arrows: [] };
    if (!playing()) return;
    const hover = hoverPlacement();
    if (hover) world.ghost = { ...hover, ...drawGhost(ctx, hover, game.world.heightAt) };
    const cs = creatureSys();
    if (cs) world.bubble = drawThought(ctx, cs.entity, st.creatureThought);
    if (menu || win) return;
    const say = guide.current();
    for (const who of ['lamb', 'crow']) {
      const at = say[who]?.point;
      if (!at) continue;
      const e = at.entityId != null ? game.world.get(at.entityId) : null;
      if (at.entityId != null && !e) continue;
      const q = e ? (game.motion?.enabled ? game.motion.at(e) : e) : at;
      const v = ctx.toView(q.x, q.y, q.z ?? game.world.heightAt(q.x, q.y));
      const y = v.vy - (e?.sprite ? e.sprite.ay : 0) - 12 + Math.round(Math.sin(time * 5) * 1.5);
      if (v.vx < 4 || v.vx > ctx.w - 4 || y < 4 || y > ctx.h - 12) continue;
      icon(ctx, 'down', v.vx - 3, y);
      world.arrows.push({ who, x: v.vx, y });
    }
  }

  return {
    update(dt) {
      resolveTitle();
      if (Number.isFinite(dt) && dt > 0) time += dt;
      if (judge) {
        // null: it had done nothing yet to be praised or blamed for, and learned nothing
        const key = creatureSys()?.state?.().feedback?.judged;
        if (key) tell(judge === 'stroke' ? 'Good giant' : 'Bad giant', `It will do ${judge === 'stroke' ? 'more' : 'less'} of that: ${actionText(key)}.`);
        judge = null;
      }
      if (dropped) tellJob();
      if (playing()) guide.update(dt);
      checkWon();
    },
    draw(ctx) {
      resolveTitle();
      checkWon();
      if (menu?.drag) { // a slider follows the mouse; the sim is stopped, so this runs with the frames
        if (input.pointer.buttons & 1) followSlider(); else menu.drag = null;
      }
      ctx.overlay((c) => { paintWorld(c); paintLayer(c); });
    },
    layer,
    guide,
    /** Panel rects for the current window, in layer px. */
    layout: currentLayout,
    hits: () => hits(currentLayout()),
    /** Game view px of a layer px (scenarios aim the pointer with it). */
    toView: (x, y) => layer.toView(display, x, y),
    /** What is on screen: { layout, hot, model, title, menu, win, play, tip, bubble, ghost, arrows }. */
    get last() { return last && { ...last, ...world }; },
    overPanel,
    get debugOpen() { return debugOpen; },
    set debugOpen(v) { debugOpen = !!v; },
    get menuOpen() { return !!menu; },
    openMenu,
    get winOpen() { return !!win; },
    closeWin,
    /** Times the title screen handed over to play (game-start emitted). */
    get starts() { return starts; },
    /** Build state: { kind (picked or null), open, hover (what a click would plan now), lastTry, placed }. */
    get build() {
      return { kind: build.kind, open: build.kind != null, hover: hoverPlacement(), lastTry: build.lastTry, placed: build.placed.slice() };
    },
    pickBuild,
    cancelBuild,
    start,
    capture,
  };
}
