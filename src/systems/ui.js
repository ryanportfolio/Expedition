// UI system: everything the player reads and clicks that is not part of the world.
//
// Two places to draw. The interface layer (src/ui/layer.js) is a second canvas over the game view: it
// keeps its size whatever the world's zoom and is redrawn only when its view model changes. The
// game's own view buffer gets what belongs to a spot in the world: the giant's thought bubble
// (src/ui/bubble.js), the building ghost (src/ui/build.js) and the advisors' arrows.
//
//   play      counts, what the people want, goal, giant, miracles, build button and tray, pause and
//             sound buttons, the lamb and the crow (src/guide/guide.js decides what they say; a line
//             folds into its face once read), markers for a village off screen, tips on hover, a short
//             line about what just happened and a banner for the big moments (src/ui/panels.js)
//   title     game.state.screen === 'title': a click, Enter or Space sets 'play', emits `game-start` once
//   pause     Esc (with nothing to put away or drop), P or the pause button: game.paused stops the sim;
//             how to play and settings (src/ui/screens.js). Mouse, or arrows and Enter
//   scene     while game.state.scene is set (src/voyage/) the panels are gone and two dark bands frame the
//             view; the banner after a village is won comes when its feast is over
//   debug     backquote: the creature's mind (src/ui/debug.js), PageUp / PageDown scroll it
//
// Keys: B opens the buildings, 1-9 pick one (right click or Esc puts it away), H goes
// home, P pauses. Clicking a card travels: the counts to your temple, the goal to the other village,
// the giant's to the giant. Pressing a miracle puts its orb in the hand; what the people want is a
// button that takes that building in hand.
//
// With screen unset (node checks, scenarios until they set it) nothing is drawn and no input is held.
//
// Reads: game.state.power, alignment, belief, beliefMix, won, wonHow, creatureThought, screen;
// game.systems.creature (.entity, .brain, .state(); may be absent), miracles.costs(), alignment.state(),
// village (validate, placeBlueprint, stats, lastReason, sim.buildingAt), hand.state.
// Writes: game.state.screen, game.paused, game.settings, camera.edgeBlocked, and game.state.uiCapture,
// an accessor that is true while the title or the menu is up, while a building is
// picked, or while the pointer is over a panel; the hand starts nothing while it is true. It is
// computed when read, so a press between ticks sees the pointer where it is. Assigning true or false
// pins it (checks), null hands it back.
//
// The first update or draw decides on the title: main.js creates the game before a scenario attaches.
import { getSprite } from '../art/registry.js';
import { VILLAGE } from '../village/config.js';
import { MIRACLE_LIST, TUNING } from '../miracles/tuning.js';
import { areaOf } from '../hand/aim.js';
import { createSettings } from '../settings.js';
import { createGuide } from '../guide/guide.js';
import { createLayer } from '../ui/layer.js';
import { layout, panelRects, menuLayout, withRibbon, contains, overlaps } from '../ui/layout.js';
import * as P from '../ui/panels.js';
import { drawTitle, titleRects, drawMenu, drawBands, WIN_LINE } from '../ui/screens.js';
import { icon, paper, picture, textWidth } from '../ui/theme.js';
import { drawGesture, drawFlight, FLIGHT } from '../ui/show.js';
import { drawThought } from '../ui/bubble.js';
import { drawDebug, tableLines } from '../ui/debug.js';
import { BUILD_KINDS, BUILD_KEYS, FROM, TABS, tabOf, priceOf, nameOf, blurbOf, isTrim, drawGhost, townEdge, drawEdge, reasonText } from '../ui/build.js';

const BANDS = 16, BAND_TIME = 0.9; // layer px of the bands round a scene, and seconds they take to close in
const NEWS_TIME = 5; // sim seconds a line about what happened stays up
const STATS_EVERY = 0.25; // sim seconds between counts of the village (it walks every villager)
const SIGN_REST = 0.7; // sim seconds a full hand rests on the sign to a village before the view goes there
const LOOK_DELAY = 0.7; // sim seconds the hand rests on something before its tip shows
const TITLE_TIME = 20; // sim seconds a new town may live behind the title before Play starts it afresh
const SNAP = 3; // tiles a plan may jump from the pointer to a spot that takes it
/** What is going on over there, for a pointer that rests on it (src/village/needs.js). */
const TROUBLE = {
  dry: ['A field dries out', 'It longs for rain.'], sick: ['Somebody is ill', 'Heal the house.'], hungry: ['Nothing to eat', 'Bring grain, or bounty.'], cold: ['Their fire went out', 'Bring fire, or wood.'], stone: ['A rock at the door', 'Lift it away.'], roof: ['Stuck on the roof', 'Take them down gently.'],
  harvest: ['Dry sheaves', 'One spark would do.'], statue: ['A feast for a statue', 'Lightning would spoil it.'], tower: ['All alone up there', 'Throw something at it.'], march: ['Torches in the dark', 'Easy to scare tonight.'],
};
/** Why the goal bar went down, by what their god did (src/rival/answer.js). */
const LOST = { storm: () => 'Their storm shook our people', left: (n) => (n > 1 ? `${n} went to live with them` : 'One went to live with them'), dare: () => 'Their god won the tug of war', flame: () => 'Their god has your flame', big: () => 'Squashed! Hearts are flying off' };
const GREAT = { dare: { won: ['Heave!', 'You won the tug of war.'] }, flame: { begins: ['Their god wants your flame', ''], won: ['The flame is home!', 'Everybody saw who brought it back.'] }, big: { begins: ['Their god is full of hot air', ''], won: ['Pop!', 'Their god has run out of air.'], lost: ['It has had its fun', 'Next time, pop it.'] } };
/** What is different about an island, in a line under its name, by what it does by itself (src/voyage/nature.js). */
const ISLAND_LINE = { blizzard: 'Nothing grows in a blizzard. Nothing burns, either.', dryWind: 'A hot wind dries the fields. Bring rain.', eruption: 'The mountain throws rocks. There is ore in them.' };
const BANNER_TIME = 5; // sim seconds a banner stays up
const READ_TIME = 14; // sim seconds an advisor's line stays open before it folds into the face

const MIRACLE_TIP = Object.fromEntries(MIRACLE_LIST.map((m) => [m.id, [m.name, m.blurb]]));
/** What the people ask for, in their words, and the building a click takes in hand when they name none. */
const WANT = { homes: ['More beds!', 'house'], food: ['More food!', 'field'], fun: ['Some fun!', 'tavern'], beauty: ['Something pretty!', 'garden'], faith: ['A place to pray!', 'shrine'] };
/** Sizes of the player's town worth stopping for. */
const SIZES = [[20, 'A village', 'Twenty people call you their god.'], [35, 'A big village', 'Smoke from every chimney.'], [50, 'A town', 'Fifty people. They argue about parking carts.'], [75, 'A proud town', 'Travellers slow down to look.'], [100, 'A city', 'One hundred people, one god.']];
const DOING = { eat: 'eating', throw: 'throwing', smash: 'smashing', haul: 'carrying', water: 'watering', play: 'playing with', sleep: 'sleeping', poop: 'fertilising', idle: 'resting', wander: 'wandering', build: 'putting up' };
const THING = { grain: 'grain', villager: 'villagers', tree: 'trees', rock: 'rocks', wood: 'wood', field: 'fields', building: 'buildings' };
/** What a villager says yes to when the hand sets them down by a workplace: the job stays until shaken off. */
const NEW_JOB = { farmer: 'A new farmer', forester: 'A new woodcutter', miner: 'A new miner', builder: 'A new builder', worshipper: 'A new believer' };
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
  let bands = 0; // how far the bands have closed in, 0 to 1
  let menu = null; // { at: the item the keyboard is on, or -1; drag: the slider being dragged }
  let debugOpen = false, debugScroll = 0;
  let starts = 0;
  let pinned = null; // uiCapture pinned by assignment
  let carry = null; // { sign, at }: the sign a full hand rests on, and since when; at null once it has gone there
  let resting = null; // { x, y }: where the pointer lay when play began: no tips until it moves
  let news = null; // { title, text, bad, until }
  let stats = null, statsAt = -1;
  let look = { key: '', since: 0 }; // what the hand rests on
  let last = null; // what the last frame drew, for checks
  let banner = null, banners = []; // { title, text, until }, and those waiting their turn
  let size = 0; // SIZES reached
  let tray = null; // the tab laid out: 'build', 'trim', or null while put away
  let lastTab = 'build';
  let arrival = null; // name of the island just reached, until everybody is ashore
  let sure = false; // the title's New button has been pressed once
  const read = { lamb: { id: null, since: 0 }, crow: { id: null, since: 0 } }; // the line each advisor shows, and since when
  let flights = [], swayed = 0, crowd = null; // hearts and skulls on their way to the goal bar; belief last seen; where it was won
  let bump = -9; // when the last one arrived
  const build = { kind: null, placed: [], lastTry: null };

  const playing = () => st.screen === 'play';
  /** A scene has the view: no panels, but the hand works as ever. */
  const scene = () => !!st.scene;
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
  /** It looks after itself, so only real trouble is worth a badge. */
  function mood(info) {
    if (info.weak) return { mood: 'Weak with hunger', urgent: true, need: 'hunger' };
    if (String(st.creatureThought?.key).startsWith('sleep')) return { mood: 'Asleep', urgent: false };
    return { mood: 'Content', urgent: false };
  }
  /** The giant's face for its portrait. */
  const portrait = () => { const c = creatureSys()?.card?.(); return { asleep: !!c?.asleep, face: c?.face ?? null }; };
  /** What the giant is doing, in a few words. */
  function doing() {
    const cs = creatureSys();
    if (!cs) return '';
    const m = mood(creatureInfo());
    if (m.urgent) return m.mood;
    const card = cs.card?.(), key = st.creatureThought?.key;
    const words = card?.doing || (key ? actionText(key) : m.mood);
    return words[0].toUpperCase() + words.slice(1);
  }
  const miracles = () => {
    const c = costs();
    return [...P.MIRACLE_ORDER.filter((m) => m in c), ...Object.keys(c).filter((m) => !P.MIRACLE_ORDER.includes(m))];
  };
  const held = { want: null }; // what the button showed last
  let wantRect = null; // and where
  /** What the people want now, as the panel shows it, or null. */
  function want() {
    const w = st.town?.want, k = WANT[w?.need];
    if (!k) return null;
    // a choice does not change under the pointer
    const p = playing() ? pointer() : null;
    if (held.want && p && wantRect && contains({ x: wantRect.x - 40, y: wantRect.y - 40, w: wantRect.w + 80, h: wantRect.h + 80 }, p.x, p.y)) return held.want;
    const kind = BUILD_KINDS.includes(w.build) ? w.build : BUILD_KINDS.includes(k[1]) ? k[1] : null;
    if (kind) learn(kind);
    const choices = [...new Set([kind, ...(w.choices ?? [])])].filter((c) => c && known(c)).slice(0, 3);
    return (held.want = { need: w.need, head: k[0], build: kind, choices, urgent: w.urgency > 0.7 });
  }
  // ---- what is on offer: more of it as the town grows (FROM in src/ui/build.js). Kept with the game.
  const offered = () => (st.offer ??= { known: [], fresh: [] });
  const known = (kind) => !FROM[kind] || game.world.island > 0 || offered().known.includes(kind);
  function learn(kind) {
    if (known(kind)) return;
    offered().known.push(kind);
    offered().fresh.push(kind);
    if (playing()) tell(`New: ${nameOf(kind).toLowerCase()}`, '');
  }
  /** In the order they came on offer, so a card never moves once it is there. */
  const onOffer = (tab) => { const came = offered().known, at = (k) => (FROM[k] ? came.indexOf(k) + 1 || 99 : 0); return BUILD_KINDS.filter((k) => tabOf(k) === tab && known(k)).sort((a, b) => at(a) - at(b)); };
  const costs = () => {
    const c = game.systems.miracles?.costs?.();
    return c && typeof c === 'object' ? c : TUNING.costs;
  };
  function counts() {
    if (!stats || time - statsAt >= STATS_EVERY || time < statsAt) { stats = village()?.stats?.()?.player ?? null; statsAt = time; }
    return stats ?? { population: 0, cap: 0, grain: 0, wood: 0, ore: 0 };
  }
  const shipView = () => game.systems.voyage?.ship.view() ?? null;
  const site = (who) => {
    if (who === 'ship') return game.systems.voyage.ship.spot();
    const s = who === 'rival' ? game.world.sites?.rival : game.world.sites?.temple;
    return s && Number.isFinite(s.x) ? { x: s.x + 0.5, y: s.y + 0.5 } : null;
  };
  /** The finished homes and halls of a village, counted anew now and then. */
  const roofList = {};
  function roofs(who) {
    const owner = who === 'rival' ? 'rival' : 'player', c = roofList[who];
    if (c && time - c.at < 1 && time >= c.at) return c.list;
    const s = who === 'rival' ? game.world.sites?.rival : game.world.sites?.village;
    const list = s ? game.world.query({ kind: 'building' }).filter((b) => (b.home ?? b.owner) === owner && b.stage === 'done' && b.type !== 'field' && b.type !== 'mine' && Math.hypot(b.x - s.x, b.y - s.y) < 22) : [];
    roofList[who] = { at: time, list };
    return list;
  }
  /** 'left' or 'right' when a village lies outside the view, else null. */
  function sideOf(who) {
    const s = site(who);
    if (!s) return null;
    const v = camera.worldToView(s.x, s.y, game.world.heightAt(s.x, s.y));
    if (v.sx >= 0 && v.sx < display.w && v.sy >= 0 && v.sy < display.h) return null;
    // a village is in sight while one of its roofs is
    if (who !== 'ship' && roofs(who).some((b) => { const q = camera.worldToView(b.x, b.y, b.z ?? 0); return q.sx > 12 && q.sx < display.w - 12 && q.sy > 12 && q.sy < display.h - 40; })) return null;
    return v.sx < display.w / 2 ? 'left' : 'right';
  }

  // ---------------------------------------------------------------- layout
  function currentLayout() {
    layer.fit(display, settings.uiSize);
    const w = playing() ? want() : null;
    const L = layout(layer.w, layer.h, {
      giant: !!creatureSys(), miracles: miracles().length, kinds: village() && tray ? onOffer(tray).length : 0, tray: !!tray, low: tray === 'trim', debug: debugOpen,
      want: P.wantWidth(w), choices: w?.choices.length ?? 0, words: textWidth(doing()),
    });
    wantRect = L.want;
    L.edges = [];
    if (playing()) {
      const rows = { left: 0, right: 0 };
      for (const who of [st.won ? (shipView() ? 'ship' : null) : 'rival', 'home'].filter(Boolean)) {
        const side = sideOf(who);
        if (side) L.edges.push({ who, side, rect: P.edgeRect(side === 'left' ? { ...L, edgeY: Math.round(L.H * 0.47) } : L, side, who, rows[side]++) });
      }
    }
    L.tales = [];
    L.banner = !!banner;
    // the advisors, one under the other; one with no room above the giant's card waits
    L.advice = { ...L.advice, lamb: null, crow: null };
    if (playing()) {
      const say = guide.current();
      let y = L.advice.y;
      for (const who of ['lamb', 'crow']) {
        if (!say[who]) continue;
        const p = pointer(), r = read[who];
        if (r.id !== say[who].id) { r.id = say[who].id; r.since = time; r.open = false; }
        const face = { x: L.advice.x, y, w: 27, h: 27 };
        // a folded line opens under the pointer and stays open while the pointer is on it
        const over = p && (contains(face, p.x, p.y) || (r.open && r.box && contains({ ...r.box, x: face.x, w: r.box.x + r.box.w - face.x }, p.x, p.y)));
        if (banner) r.since = time; // one thing to read at a time: it opens when the banner is gone
        r.open = (!banner && time - r.since < READ_TIME) || !!over;
        const a = P.adviceRects(L.advice.x, y, say[who].text, Math.min(176, L.W - 2 * L.advice.x - 44), !r.open);
        r.box = a.box;
        a.bottom = Math.max(a.face.y + a.face.h, a.box ? a.box.y + a.box.h : 0);
        if (a.bottom > L.advice.bottom) break;
        L.advice[who] = { ...a, id: say[who].id };
        y = a.bottom + 7;
      }
      // markers on the left go under the advisors, and under each other
      const taken = ['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].box, L.advice[w].face].filter(Boolean) : []));
      for (const e of L.edges) if (e.side === 'left') {
        while (taken.some((r) => overlaps(e.rect, r))) e.rect.y += 1;
        taken.push({ ...e.rect, h: e.rect.h + 4 });
      }
      if (!build.kind) L.tales = game.systems.tales?.badges?.(L, layer) ?? [];
    }
    return L;
  }
  const pointer = () => (input.pointer.inside && display.w ? layer.pointer(display, input.pointer) : null);

  /** Everything a click can land on now, front first: [{ id, rect }]. */
  function hits(L) {
    if (st.screen === 'title') {
      const T = titleRects(L.W, L.H, !!game.saved);
      return [{ id: 'play', rect: T.play }, ...(T.fresh ? [{ id: 'fresh', rect: T.fresh }] : [])];
    }
    if (!playing() || (scene() && !menu)) return [];
    if (menu) return menuLayout(L.W, L.H).items.map((i) => ({ id: i.id, rect: i }));
    const out = [{ id: 'pause', rect: L.pause }, { id: 'sound', rect: L.sound }];
    for (const w of ['lamb', 'crow']) if (L.advice[w]?.box) out.push({ id: `hide:${w}`, rect: L.advice[w].close });
    for (const e of L.edges) out.push({ id: `go:${e.who}`, rect: e.rect });
    for (const b of L.tales) { const m = b.id === 'rival' ? 6 : 0; out.push({ id: `tale:${b.id}`, rect: { x: b.rect.x - m, y: b.rect.y - m, w: b.rect.w + 2 * m, h: b.rect.h + 2 * m } }); }
    miracles().forEach((m, i) => out.push({ id: `miracle:${m}`, rect: L.miracleSlots[i] }));
    if (L.tray) {
      onOffer(tray).forEach((k, i) => out.push({ id: `build:${k}`, rect: L.buildSlots[i] }));
      TABS.forEach((t, i) => out.push({ id: `tab:${t}`, rect: L.tabs[i] }));
    }
    if (village()) out.push({ id: 'tray', rect: withRibbon(L.build) });
    if (L.want) {
      want()?.choices.forEach((k, i) => out.push({ id: `want:${k}`, rect: L.wantSlots[i] }));
      out.push({ id: 'want', rect: L.want });
    }
    if (shipView()?.boarding) out.push({ id: 'ashore', rect: P.shipCross(L.goal) });
    out.push({ id: 'village', rect: L.village }, { id: 'goal', rect: withRibbon(L.goal) }, { id: 'worship', rect: withRibbon(L.miracles) });
    if (L.giant) out.push({ id: 'giant', rect: withRibbon(L.giant) });
    return out;
  }
  const hitAt = (L, p) => (p ? hits(L).find((h) => contains(h.rect, p.x, p.y))?.id ?? null : null);
  function onPanel(L, p) {
    if (!p) return false;
    return panelRects(L).some((r) => contains(r, p.x, p.y)) || L.edges.some((e) => contains(e.rect, p.x, p.y)) || L.tales.some((b) => contains(b.rect, p.x, p.y))
      || ['lamb', 'crow'].some((w) => L.advice[w] && ((L.advice[w].box && contains(L.advice[w].box, p.x, p.y)) || contains(L.advice[w].face, p.x, p.y)));
  }
  const overPanel = () => playing() && !scene() && onPanel(currentLayout(), pointer());

  function capture() {
    if (pinned != null) return pinned;
    if (st.screen === 'title' || st.screen === 'crossing') return true;
    if (!playing()) return false;
    return !!(menu || build.kind) || overPanel();
  }
  Object.defineProperty(st, 'uiCapture', {
    configurable: true, enumerable: true, get: capture, set(v) { pinned = v == null ? null : !!v; },
  });
  // A panel by the window's edge: overshooting it by a few px must not slide the view away.
  camera.edgeBlocked = () => {
    if (st.screen === 'title' || menu) return true;
    if (!playing() || scene()) return false;
    const p = pointer();
    if (!p) return false;
    // with something in the hand, the very rim of the window moves the view whatever lies over it
    if (handFull() && (p.x <= 1 || p.y <= 1 || p.x >= layer.w - 2 || p.y >= layer.h - 2)) return false;
    const L = currentLayout(), near = 8;
    const say = ['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].face, L.advice[w].box].filter(Boolean) : []));
    return [...panelRects(L), ...L.edges.map((e) => e.rect), ...say].some((r) => contains({ x: r.x - near, y: r.y - near, w: r.w + 2 * near, h: r.h + 2 * near }, p.x, p.y));
  };

  // ---------------------------------------------------------------- flow
  function resolveTitle() {
    if (!titlePending) return;
    titlePending = false;
    if (!game.scenario) st.screen = 'title';
  }
  /** Leaves the title: on with the saved game when there is one, unless `fresh`. */
  function start(fresh = false) {
    if (st.screen !== 'title') return false;
    if (fresh || (!game.saved && game.clock.time > TITLE_TIME)) game.startOver?.(); // the town lived on behind the title: a new game starts at its start
    const continued = !!game.saved;
    st.screen = 'play';
    starts++;
    resting = pointer();
    events.emit('game-start', { continued });
    news = judge = dropped = null; // the village has been living behind the title: its news is old
    return true;
  }
  function openMenu(on = true) {
    if (!playing()) return false;
    if (on && !menu) { menu = { at: -1, drag: null }; cancelBuild(); } else if (!on) menu = null;
    game.paused = !!menu;
    return !!menu;
  }
  events.on('village-converted', () => { cancelBuild(); tray = null; });
  events.on('island-reached', ({ name }) => { arrival = name; });
  events.on('ashore', () => { if (arrival) proclaim(arrival, ISLAND_LINE[game.world.nature] ?? '', true); arrival = null; });
  events.on('feast-line', ({ how }) => proclaim(WIN_LINE[how === 'fear' ? 'scare' : 'impress'], '', true));
  /** A moment worth a banner; two at once take turns. */
  function proclaim(title, text, film = false) { banners.push({ title, text, film }); if (news?.bad) news = null; } // film: it is said in the scene itself
  function tell(title, text, bad = false) { news = { title, text, bad, until: time + NEWS_TIME }; }
  /** The middle of a village: between its roofs, a little low, for the cards along the bottom. */
  function heart(who) {
    const list = roofs(who);
    if (!list.length) return site(who);
    const x = list.reduce((a, b) => a + b.x, 0) / list.length, y = list.reduce((a, b) => a + b.y, 0) / list.length;
    const up = who === 'rival' ? 1.3 : 2.8;
    return { x: x - up, y: y - up }; // the temple stands behind the houses, and the goal card covers the top
  }
  function travel(who) {
    const e = who === 'giant' ? creatureSys()?.entity : null, s = e ?? (who === 'ship' ? site(who) : heart(who === 'rival' ? 'rival' : 'home'));
    if (s) camera.glideTo?.(s.x, s.y, e?.z ?? game.world.heightAt(s.x, s.y));
  }

  // ---------------------------------------------------------------- what just happened
  events.on('miracle-fizzle', ({ miracle, cost, power }) => {
    tell('Not enough worship', `${Math.ceil(cost - power)} more`, true);
  });
  // read a tick later: the creature system works out the act it is judged for while handling this event
  let judge = null;
  events.on('stroke', () => { judge = 'stroke'; });
  events.on('slap', () => { judge = 'slap'; });
  // a slow drop sets a villager's job for good (dropAssign in src/village/sim.js): say which one, or a
  // miss by a few px turns a worshipper into a farmer and nobody knows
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
    if (e?.byHand && e.job !== dropped.job && NEW_JOB[e.job]) tell(NEW_JOB[e.job], '');
    dropped = null;
  }
  events.on('building-complete', ({ kind, owner }) => { if (owner === 'player') tell(`${nameOf(kind)}: finished`, ''); });
  let came = 0;
  events.on('migrants-leave', ({ count }) => { if (!st.won) tell(count > 1 ? `${count} of them are on their way` : 'One of them is on the way', ''); });
  events.on('migrants-arrive', ({ count }) => {
    if (st.won) return; // the feast says it
    if (!came) proclaim('New neighbours', `${count} of their people came to live with you.`);
    else tell(count > 1 ? `${count} new neighbours` : 'A new neighbour', '');
    came += count;
  });
  events.on('building-destroyed', ({ kind, buildingId }) => {
    const b = game.world.get(buildingId);
    if (!b || b.owner === 'player') tell(`${nameOf(kind)}: destroyed`, '', true);
  });

  /** Banners: the town reaching a size worth a word, and whatever else asked for one. */
  function celebrate() {
    const n = counts().population;
    for (const k in FROM) if (n >= FROM[k]) learn(k);
    // the last neighbours have just moved in, or everybody is just ashore: that is the news, not the head count
    if (scene() || (st.won && game.systems.voyage?.feast.state)) while (size < SIZES.length && n >= SIZES[size][0]) size++;
    while (size < SIZES.length && n >= SIZES[size][0]) {
      const [at, title, text] = SIZES[size++];
      if (n < at + 10) proclaim(title, text); // a town that starts bigger has no news in it
    }
    if (banner && (time >= banner.until || (banner.film && banner.seen && !banner.text && !scene()))) banner = null;
    if (banner?.film && scene()) banner.seen = true; // it goes with the scene it was said in
    if (banner && news && !news.bad && time < news.until) news.until = time + NEWS_TIME; // it waits its turn
    if (!banner && banners.length && (!scene() || banners[0].film)) banner = { until: time + BANNER_TIME + (banners[0].text ? 3 : 0), ...banners.shift() };
  }

  // Winning people over shows: what they felt flies from the crowd to the goal bar.
  events.on('act', (p) => { if (p?.actor !== 'nature' && Number.isFinite(p?.x) && Number.isFinite(p?.y)) crowd = { x: p.x, y: p.y, name: p.weight < 0 ? 'skull' : 'heart' }; });
  events.on('belief-gain', (p) => { if (Number.isFinite(p?.x)) crowd = { x: p.x, y: p.y, name: p.how === 'scare' || p.how === 'fear' ? 'skull' : 'heart' }; });
  // Worship that comes back from a miracle their god has caught (src/rival/shield.js) floats to its bar.
  events.on('worship-back', ({ x, y, amount }) => {
    const v = camera.worldToView(x, y, game.world.heightAt(x, y) + 4), p = layer.fromView(display, v.sx, v.sy), n = Math.min(10, Math.max(3, Math.round(amount / 2)));
    for (let i = 0; i < n && flights.length < 40; i++) flights.push({ name: 'flame', x: p.x + ((i * 37) % 41) - 20, y: p.y + ((i * 23) % 25) - 16, at: time + 0.35 + i * 0.09, side: ((i * 53) % 21) / 10 - 1 });
  });
  // What their god wins back flies off the bar again, to where it was won.
  events.on('rival-great', ({ what, how }) => { const w = GREAT[what]?.[how]; if (w && how === 'won') proclaim(...w); else if (w) tell(...w, true); });
  events.on('rival-lure', ({ count }) => tell(count > 1 ? `${count} of yours are walking off!` : 'One of yours is walking off!', 'Pick them up.', true));
  events.on('belief-lost', ({ x, y, amount, why, count }) => {
    tell(LOST[why]?.(count) ?? 'Their god won some hearts back', '', true);
    const v = camera.worldToView(x, y, game.world.heightAt(x, y)), p = layer.fromView(display, v.sx, v.sy), n = Math.min(9, Math.max(3, Math.round(amount * 300)));
    const to = { x: Math.max(-12, Math.min(layer.w + 12, p.x)), y: Math.max(-12, Math.min(layer.h + 12, p.y)) };
    for (let i = 0; i < n && flights.length < 40; i++) flights.push({ name: 'broken', back: true, x: to.x + ((i * 37) % 41) - 20, y: to.y + ((i * 23) % 25) - 16, at: time + i * 0.12, side: ((i * 53) % 21) / 10 - 1 });
    bump = time;
  });
  function sway() {
    const b = Number.isFinite(st.belief) ? st.belief : 0, won = b - swayed;
    if (won > 0.004 && crowd) {
      const v = camera.worldToView(crowd.x, crowd.y, game.world.heightAt(crowd.x, crowd.y)), p = layer.fromView(display, v.sx, v.sy);
      const n = Math.min(16, Math.max(5, Math.round(won * 130)));
      if (p.x > -40 && p.y > -40 && p.x < layer.w + 40 && p.y < layer.h + 40)
        for (let i = 0; i < n && flights.length < 40; i++) flights.push({ name: crowd.name, x: p.x + ((i * 37) % 41) - 20, y: p.y + ((i * 23) % 25) - 16, at: time + 0.25 + i * 0.07, side: ((i * 53) % 21) / 10 - 1 });
      swayed = b;
    } else if (b < swayed || won > 0.02) swayed = b;
    flights = flights.filter((f) => { if (time - f.at < FLIGHT) return true; bump = f.at + FLIGHT; return false; });
  }

  // ---------------------------------------------------------------- build
  let edge = { n: -1, at: 0, points: [] }; // how far the town may build, worked out now and then
  const near = { kind: null }; // the closest good spot to the last tile that would not do
  /** The placement the pointer would make now: { kind, tx, ty, ok, reason } or null. */
  function hoverPlacement() {
    const p = input.pointer;
    if (!build.kind || !playing() || scene() || menu || !p.inside || !p.hit || overPanel()) return null;
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    const fits = (x, y) => village()?.validate?.(build.kind, x, y, 'player') ?? { ok: false, reason: 'no village' };
    const v = fits(tx, ty);
    if (v.ok) return { kind: build.kind, tx, ty, ok: true, reason: null };
    // near enough is good enough: the plan jumps to the closest spot that takes it
    if (near.kind !== build.kind || near.tx !== tx || near.ty !== ty || time - near.at > 0.5) {
      Object.assign(near, { kind: build.kind, tx, ty, at: time, spot: null });
      let bd = SNAP * SNAP + 0.1;
      for (let dy = -SNAP; dy <= SNAP; dy++) for (let dx = -SNAP; dx <= SNAP; dx++) {
        const d = (tx + dx + 0.5 - p.x) ** 2 + (ty + dy + 0.5 - p.y) ** 2;
        if (d < bd && fits(tx + dx, ty + dy).ok) { bd = d; near.spot = { tx: tx + dx, ty: ty + dy }; }
      }
    }
    return near.spot ? { kind: build.kind, ...near.spot, ok: true, reason: null } : { kind: build.kind, tx, ty, ok: false, reason: v.reason };
  }
  const handFull = () => !!game.systems.hand?.state?.held?.length;
  /** Picks a kind for placing (the picked kind again puts it away). Returns the picked kind. */
  function pickBuild(kind) {
    // with a full hand a click puts down what it holds, so it cannot also place a building
    if (!playing() || menu || handFull() || !BUILD_KINDS.includes(kind)) return build.kind;
    if (!known(kind)) return build.kind;
    build.kind = kind;
    if (tray) forget();
    offered().fresh = offered().fresh.filter((k) => k !== kind);
    tray = null; // out of the way of the ground
    return build.kind;
  }
  function cancelBuild() {
    const was = build.kind;
    build.kind = null;
    return was != null;
  }
  let brush = null; // drawing with a trim: { tx, ty, lay } the last tile, and whether paths are laid or taken up
  /** While the button is held, a trim goes down on every new tile the pointer comes to. */
  function paintTrims() {
    if (!brush) return;
    const p = input.pointer;
    if (!(p.buttons & 1) || !isTrim(build.kind)) { brush = null; return; }
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    if (!p.hit || overPanel() || (tx === brush.tx && ty === brush.ty)) return;
    // every tile on the way, one side at a time, so a quick hand still draws an unbroken path
    const vs = village();
    for (let n = 0; n < 60 && (brush.tx !== tx || brush.ty !== ty); n++) {
      const dx = tx - brush.tx, dy = ty - brush.ty;
      if (Math.abs(dx) >= Math.abs(dy)) brush.tx += Math.sign(dx); else brush.ty += Math.sign(dy);
      if (build.kind === 'path' && vs.sim.streets.paved(brush.ty * game.world.w + brush.tx) === brush.lay) continue;
      if (vs.validate(build.kind, brush.tx, brush.ty, 'player').ok) vs.placeBlueprint(build.kind, brush.tx, brush.ty, 'player');
    }
  }
  /** Tries to plan the picked kind at the tile under the pointer. Returns the building id or null. */
  function placeAtPointer() {
    const hover = hoverPlacement();
    if (!hover) return null;
    const vs = village(), id = vs.placeBlueprint(hover.kind, hover.tx, hover.ty, 'player');
    const reason = id == null ? vs.lastReason ?? hover.reason : null;
    build.lastTry = { kind: hover.kind, tx: hover.tx, ty: hover.ty, ok: id != null, id, reason, at: time };
    if (id == null) return null; // the ghost under the pointer already says why
    if (isTrim(hover.kind)) { // it stays in hand, and a held button draws a row of them
      if (!brush) brush = { tx: hover.tx, ty: hover.ty, lay: hover.kind !== 'path' || vs.sim.streets.paved(hover.ty * game.world.w + hover.tx) };
      return id;
    }
    build.placed.push({ id, kind: hover.kind, tx: hover.tx, ty: hover.ty });
    if (!input.keys?.has?.('ShiftLeft') && !input.keys?.has?.('ShiftRight')) build.kind = null; // Shift keeps it in hand for a row of them
    statsAt = -1;
    const { wood, ore } = priceOf(hover.kind), n = counts();
    if (n.wood < wood) tell(`Waiting for ${wood - short(n.wood)} wood`, '', true);
    else if ((n.ore ?? 0) < ore) tell(`Waiting for ${ore - short(n.ore)} ore`, '', true);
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
      if (it.id === 'volume' || it.id === 'music') settings.set(it.id, Math.max(0, Math.min(1, Math.round((settings[it.id] + d * 0.1) * 20) / 20)));
      else if (it.id === 'uiSize') settings.set('uiSize', settings.uiSize + d);
      else if (it.kind === 'toggle') settings.set(it.id, d > 0);
    }
  }

  // ---------------------------------------------------------------- input
  let seen = []; // new kinds the open tray has shown
  /** What was new when the tray opened is not new any more. */
  function forget() { const o = offered(); o.fresh = o.fresh.filter((k) => !seen.includes(k)); seen = []; }
  function click(id) {
    const [what, arg] = id.split(':');
    if (what === 'pause') openMenu();
    else if (what === 'ashore') game.systems.voyage.ship.callOff();
    else if (what === 'sound') game.systems.audio?.toggleMute?.();
    else if (what === 'hide') guide.dismiss(arg);
    else if (what === 'go') { if (arg !== 'home') cancelBuild(); travel(arg); } // nothing can be built over there
    else if (what === 'tale') { cancelBuild(); game.systems.tales.visit(arg); }
    else if (what === 'goal') travel(shipView() ? 'ship' : 'rival');
    else if (what === 'giant') travel('giant');
    else if (what === 'build') pickBuild(arg);
    else if (what === 'tray') { tray = tray ? null : lastTab; if (tray) seen = offered().fresh.slice(); else { cancelBuild(); forget(); } }
    else if (what === 'tab') tray = lastTab = arg;
    else if (what === 'want') { const k = arg ?? want()?.build; if (k && build.kind !== k) pickBuild(k); }
    else if (what === 'miracle') takeMiracle(arg);
    else if (what === 'village' || what === 'worship') travel('home');
  }
  /** The orb goes straight from the card into the hand, wherever the camera is. */
  function takeMiracle(m) {
    const cost = costs()[m] ?? 0, power = Math.floor(st.power ?? 0);
    if (power < cost) { tell('Not enough worship', `${cost - power} more`, true); return; }
    cancelBuild();
    const hand = game.systems.hand, had = hand?.state?.stowed ? game.world.get(hand.state.heldId) : null;
    if (had?.kind === 'orb') { hand.shake(); if (had.miracle === m) return; } // the same card again puts it back, another one swaps
    hand?.takeOrb?.(m, input.pointer);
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
      if (menu) openMenu(false);
      else if (code === 'Escape' && cancelBuild()) return;
      else if (code === 'Escape' && tray) tray = null;
      else if (code === 'Escape' && !busy && game.systems.voyage?.ship.callOff()) return;
      else if (!busy) openMenu();
      return;
    }
    if (menu) { menuKey(code); return; }
    if (code in BUILD_KEYS) { const k = onOffer(tray ?? 'build')[BUILD_KEYS[code]]; if (k) pickBuild(k); }
    else if (code === 'KeyB') click('tray');
    else if (code === 'KeyH') travel('home');
    else if (debugOpen && code === 'PageDown') debugScroll += 4;
    else if (debugOpen && code === 'PageUp') debugScroll = Math.max(0, debugScroll - 4);
  });
  events.on('pointer-down', ({ button }) => {
    if (st.screen === 'title') {
      if (button !== 0) return;
      // a new game ends the kept one, so its button asks once more
      if (hitAt(currentLayout(), pointer()) !== 'fresh') start();
      else if (sure) start(true);
      else sure = true;
      return;
    }
    if (!playing()) return;
    const L = currentLayout(), p = pointer();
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
      const [title, words] = MIRACLE_TIP[arg] ?? [arg, ''], cost = costs()[arg];
      const lack = cost - Math.floor(st.power ?? 0);
      return { title: `${title}: ${cost} worship`, text: lack > 0 ? `${lack} more worship needed.` : words };
    }
    if (what === 'ashore') return { title: 'Stay here', text: 'Esc' };
    if (what === 'tale') return arg === 'rival' ? { title: 'Their god is up to something', text: 'Click to follow it.' } : null;
    if (what === 'worship') return { title: 'Worship', text: `${n.jobs?.worshipper ?? 0} are praying.` };
    if (what === 'build') {
      const { wood, ore } = priceOf(arg);
      return { title: `${nameOf(arg)}: ${wood} wood${ore ? `, ${ore} ore` : ''}`, text: blurbOf(arg) };
    }
    if (what === 'tray') return tray ? null : { title: 'Build', text: 'Key B' };
    if (what === 'want') { const k = arg ?? want()?.build; return k ? { title: nameOf(k), text: blurbOf(k) } : null; }
    if (what === 'tab') return { title: arg === 'trim' ? 'Pretty things' : 'Buildings', text: '' };
    if (what === 'village') {
      const a = st.alignment ?? 0, seen = a > 0.15 ? 'You are seen as kind.' : a < -0.15 ? 'You are seen as cruel.' : 'They have not made up their minds about you.';
      return { title: 'Your village', text: `${n.population} people, ${n.cap} beds. ${seen}` };
    }
    if (what === 'goal' || arg === 'rival') {
      if (shipView()) return { title: 'Your ship', text: shipView().boarding ? 'Click it to hurry them.' : shipView().ready ? 'Click it to sail. No hurry.' : 'Bring wood or rocks. It goes faster.' };
      if (st.won) return null;
      const s = game.systems.alignment?.state?.() ?? {}, im = s.mix?.impress ?? 0, sc = s.mix?.scare ?? 0;
      const how = im + sc > 0 ? ` So far ${Math.round((100 * im) / (im + sc))}% wonder, ${100 - Math.round((100 * im) / (im + sc))}% fear.` : '';
      const sp = st.town, slow = Number.isFinite(sp?.splendour) ? (sp.splendour > sp.rivalSplendour ? 'Your town is finer. They keep coming.' : 'Amaze them, scare them, or build a finer town.') : '';
      if (slow) return { title: 'Win over their people', text: slow };
      return { title: 'Win over their village', text: `Amaze them or scare them.${how}` };
    }
    if (arg === 'home') return { title: 'Your village', text: 'Key H' };
    if (what === 'giant') return giantTip();
    if (what === 'pause') return { title: 'Pause', text: 'Key P' };
    if (what === 'sound') return { title: game.systems.audio?.muted ? 'Sound is off' : 'Sound is on', text: 'Key M' };
    if (what === 'hide') return { title: 'Hush', text: '' };
    return null;
  }
  function giantTip() {
    const cs = creatureSys();
    if (!cs) return null;
    const learned = (cs.brain?.table?.().aggregates ?? []).filter((a) => Math.abs(a.score) >= 0.05).sort((a, b) => b.score - a.score);
    const best = learned[0]?.score > 0 ? learned[0] : null, worst = learned.at(-1)?.score < 0 ? learned.at(-1) : null;
    const now = `Now ${actionText(st.creatureThought?.key ?? 'idle')}.`;
    const knows = best || worst ? `${best ? ` Likes ${actionText(best.key)}.` : ''}${worst ? ` Avoids ${actionText(worst.key)}.` : ''}` : '';
    return { title: 'Your giant', text: now + knows };
  }
  /** The tip for what the hand rests on in the world, once it has rested there a moment. */
  function worldTip() {
    const p = input.pointer, hand = game.systems.hand?.state;
    if (!p.inside || !p.hit || p.buttons || hand?.held?.length || build.kind) { look = { key: '', since: time }; return null; }
    const e = hand?.hoverId != null ? game.world.get(hand.hoverId) : null;
    const trouble = village()?.sim?.needs?.list?.find((n) => n.state === 'on' && TROUBLE[n.kind] && Math.hypot(n.x - p.x, n.y - p.y) < 2.2);
    if (trouble) {
      if (look.key !== `need${trouble.id}`) look = { key: `need${trouble.id}`, since: time };
      return time - look.since < LOOK_DELAY ? null : { title: TROUBLE[trouble.kind][0], text: TROUBLE[trouble.kind][1] };
    }
    const b = e ? null : village()?.ready ? village().sim.buildingAt(p.x, p.y) : null;
    const it = e ?? b, key = it ? `${it.kind}${it.id}` : '';
    if (key !== look.key) look = { key, since: time };
    if (!it || time - look.since < LOOK_DELAY) return null;
    if (it.tip) return { title: it.tip[0], text: it.tip[1] }; // a keepsake of a tale
    if (it.leaving) return { title: 'Off to live with them', text: 'Their god asked nicely. Pick them up.' };
    if (it.kind === 'creature') return giantTip();
    if (it.kind === 'orb') { const [title, words] = MIRACLE_TIP[it.miracle] ?? []; return title ? { title: `${title}: ${costs()[it.miracle]} worship`, text: words } : null; }
    if (it.kind !== 'building') return null;
    if (it.stage !== 'done') return { title: `${nameOf(it.type)}, not built yet`, text: `${short(it.woodHave)} of ${short(it.woodCost)} wood${it.oreCost ? `, ${short(it.oreHave)} of ${short(it.oreCost)} ore` : ''}` };
    if (it.type === 'store') return { title: 'Store', text: `Grain ${short(it.grain)}, wood ${short(it.wood)}, ore ${short(it.ore)}` };
    if (it.type === 'temple') return { title: 'Your temple', text: `${counts().jobs?.worshipper ?? 0} are praying.` };
    if (it.type === 'field') return { title: 'Field', text: (it.growth ?? 0) >= 1 ? 'Ripe' : `${Math.floor((it.growth ?? 0) * 100)}% grown` };
    return null; // a house looks like a house
  }

  // ---------------------------------------------------------------- showing
  /** The gesture that would take the player's next step, in layer px, or null when there is none to show
   * now: something in the hand, a menu up, or the place out of sight. */
  let stepSeen = { step: null, since: 0 }, spot = null;
  function gesture(L) {
    const swat = scene() || menu || build.kind || game.systems.hand?.state?.held?.length || input.pointer.buttons ? null : game.systems.rival?.hint?.();
    if (swat) { // how to get rid of what their god has sent: the glove sweeps through it until the player has
      const v = camera.worldToView(swat.x, swat.y, swat.z), p = v.sx > 30 && v.sy > 30 && v.sx < display.w - 30 && v.sy < display.h - 30 ? layer.fromView(display, v.sx, v.sy) : null;
      if (p && !onPanel(L, p)) return { kind: 'swish', from: p };
    }
    if (shipView()?.ready && !shipView().boarding && !scene() && !menu && !build.kind) { // all aboard: the glove taps the ship
      const h = site('ship'), v = camera.worldToView(h.x, h.y, game.world.seaLevel + 2), p = v.sx > 20 && v.sy > 20 && v.sx < display.w - 20 && v.sy < display.h - 20 ? layer.fromView(display, v.sx, v.sy) : null;
      if (p && !onPanel(L, p)) return { kind: 'tap', from: p };
    }
    const step = guide.step;
    if (step !== stepSeen.step) stepSeen = { step, since: time };
    if (!step || (build.kind && step !== 'build') || menu || scene() || time - stepSeen.since < 1.2 || game.systems.hand?.state?.held?.length || input.pointer.buttons) return null;
    const mid = (r) => r && { x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) };
    const ground = (e, up = 0) => {
      if (!e) return null;
      const q = e.id != null && game.motion?.enabled ? game.motion.at(e) : e;
      const v = camera.worldToView(q.x, q.y, q.z ?? game.world.heightAt(q.x, q.y));
      if (v.sx < 12 || v.sy < 12 || v.sx > display.w - 24 || v.sy > display.h - 24) return null;
      const p = layer.fromView(display, v.sx, v.sy - up);
      return onPanel(L, p) ? null : p;
    };
    const say = guide.current(), aim = (say.lamb ?? say.crow)?.point;
    const card = (m) => mid(L.miracleSlots[miracles().indexOf(m)]);
    const buildings = (type) => game.world.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === type && b.stage === 'done');
    const drag = (from, to, item) => (from && to ? { kind: 'drag', from, to, item } : null);
    const tap = (from) => (from ? { kind: 'tap', from } : null);
    if (step === 'lift' || step === 'pray') {
      const people = game.world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.job !== 'worshipper' && !v.held && !v.airborne && v.hp > 0);
      const keep = people.find((v) => v.id === stepSeen.who && ground(v)) ?? people.find((v) => ground(v)), t = buildings('temple');
      stepSeen.who = keep?.id;
      return drag(ground(keep, 5), ground(t && { x: t.x, y: t.y + 2.2 }), keep?.sprite ?? null);
    }
    if (step === 'orb') return (st.power ?? 0) >= (costs().rain ?? 0) ? drag(card('rain'), ground(buildings('field')), getSprite('orb', { miracle: 'rain' })) : null;
    if (step === 'build') {
      if (!build.kind) return tap(L.want && want()?.build ? mid(L.wantSlots[0]) : L.tray ? mid(L.buildSlots[0]) : mid(L.build));
      if (spot?.kind !== build.kind || time - spot.at > 3) spot = { kind: build.kind, at: time, ...freeSpot(build.kind) };
      return Number.isFinite(spot.x) ? tap(ground(spot)) : null;
    }
    if (step === 'giant') { const c = creatureSys()?.entity, p = c && ground(c, Math.round((c.sprite?.ay ?? 40) * 0.75)); return p ? { kind: 'rub', from: p } : null; }
    if (step === 'visit') return tap(mid(L.edges.find((e) => e.who === 'rival')?.rect));
    if (step === 'act' && aim) return drag(card('rain'), ground(site('rival')), getSprite('orb', { miracle: 'rain' }));
    return null;
  }
  /** Open ground near the player's village where a building of this kind may stand and can be seen. */
  function freeSpot(kind) {
    const c = game.world.sites?.village;
    if (!c) return {};
    for (let r = 3; r < 12; r++) for (let a = 0; a < 16; a++) {
      const tx = Math.round(c.x + Math.cos((a / 16) * 2 * Math.PI) * r), ty = Math.round(c.y + Math.sin((a / 16) * 2 * Math.PI) * r);
      if (village().validate?.(kind, tx, ty, 'player')?.ok) {
        const v = camera.worldToView(tx, ty, game.world.heightAt(tx, ty));
        if (v.sx > 40 && v.sy > 40 && v.sx < display.w - 60 && v.sy < display.h - 60) return { x: tx + 0.5, y: ty + 0.5 };
      }
    }
    return {};
  }

  // ---------------------------------------------------------------- draw
  /** What the miracle in the hand would win where it points, in % of the goal, or null while it points elsewhere. */
  const hope = { at: -1, v: null };
  function promise() {
    const e = game.world.get(game.systems.hand?.state?.heldId), q = input.pointer, r = game.systems.alignment?.ring?.();
    if (e?.kind !== 'orb' || st.won || !q.hit || !r || Math.hypot(q.x - r.x, q.y - r.y) > r.r + 6 || overPanel()) return null;
    if (time - hope.at > 0.1 || time < hope.at || hope.of !== e.id) { hope.of = e.id; hope.at = time; hope.v = { by: Math.round(100 * (game.systems.miracles.outlook?.(e.miracle, q.x, q.y) ?? 0)), kind: !!MIRACLE_LIST.find((m) => m.id === e.miracle)?.kind }; }
    return hope.v;
  }
  /** Would the grain be gone in three minutes, at the pace of the last minute? Only once the store is low. */
  const larder = [];
  function dwindling(grain) {
    if (larder.length && (time < larder.at(-1)[0] || time - larder.at(-1)[0] > 20)) larder.length = 0;
    if (!larder.length || time - larder.at(-1)[0] >= 5) larder.push([time, grain]);
    if (larder.length > 13) larder.shift();
    const [t0, g0] = larder[0], per = (g0 - grain) / Math.max(1, time - t0);
    return time - t0 >= 40 && grain < per * 180 && grain < (counts().population || 0) * 20;
  }
  /** The view model: every value the layer shows, already as rough as it is drawn. */
  function model(L) {
    const n = counts(), info = creatureInfo(), al = game.systems.alignment?.state?.() ?? {};
    const r2 = (v) => Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
    return {
      people: n.population, beds: n.cap, grain: n.grain, dwindling: dwindling(n.grain), wood: n.wood, ore: n.ore, kind: build.kind, tray, kinds: tray ? onOffer(tray) : [], fresh: offered().fresh.slice(),
      flameless: !!game.systems.rival?.flameless, mighty: game.systems.miracles?.mighty ? 1 + (Math.floor(time * 6) % 8) : 0, want: want(), wants: want()?.build ?? null, miracles: miracles(),
      splendour: Number.isFinite(st.town?.splendour) ? [Math.round(st.town.splendour), Math.round(st.town.rivalSplendour ?? 0)] : null,
      alignment: r2(st.alignment),
      power: Math.floor(Math.max(0, Number.isFinite(st.power) ? st.power : 0)), powerCap: st.powerCap ?? VILLAGE.powerCap ?? 100, costs: costs(),
      belief: st.won ? 1 : Math.floor((st.belief || 0) * 200 + 1e-6) / 200,
      mix: st.won && !(al.mix?.impress || al.mix?.scare) ? { impress: +(st.wonHow !== 'scare'), scare: +(st.wonHow === 'scare') } : { impress: r2(al.mix?.impress), scare: r2(al.mix?.scare) },
      soon: promise(), last: st.won || !((st.belief || 0) > 0.4) ? null : Math.round((game.systems.alignment?.last ?? 1) * 50) / 50,
      won: st.won === true, ship: shipView() && { ...shipView(), look: info ? Math.round(info.lean * 5) : 0, hot: hitAt(L, pointer()) === 'ashore', beat: shipView().giant === 'coming' && Math.floor(time * 5) % 2 === 0 },
      giant: info && { ...mood(info), doing: doing(), look: Math.round(info.lean * 5), ...portrait(), needs: Object.fromEntries(P.NEEDS.map((k) => [k, r2(info.needs[k])])) },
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
    for (const b of L.tales) game.systems.tales.paintBadge(c, b, hot === `tale:${b.id}`);
    for (const w of ['lamb', 'crow']) if (L.advice[w]) P.drawAdvice(c, w, L.advice[w], hot === `hide:${w}`);
    if (L.want && v.want) P.drawWant(c, L.want, L.wantSlots, v.want, hot === 'want' ? `want:${v.want.build}` : hot);
    if (L.giant && v.giant) P.drawGiant(c, L, v.giant, hot === 'giant');
    out.miracles = P.drawMiracles(c, L.miracles, L.miracleSlots, v, hot);
    if (village()) P.drawBuildButton(c, L.build, v, hot === 'tray');
    if (L.tray) P.drawTray(c, L, v, hot);
    if (banner) P.drawBanner(c, L, banner);
    if (L.debug) {
      out.debug = drawDebug(c, L.debug, creatureInfo() && { ...creatureInfo(), table: creatureSys().brain?.table?.() ?? null }, debugScroll);
      debugScroll = out.debug.scroll;
    }
    if (tip) { out.tip = { ...P.tipRect(L, tip, tip.near), ...tip }; P.drawTip(c, out.tip, tip); }
    return out;
  }
  function currentTip(L, hot) {
    if (menu || scene()) return null;
    const p = pointer();
    if (resting && p) { if (Math.hypot(p.x - resting.x, p.y - resting.y) > 6) resting = null; }
    const t = !resting && hot && panelTip(hot);
    if (t) {
      // beside the thing itself, but clear of the card it sits in
      const r = hits(L).find((h) => h.id === hot).rect, card = hot.startsWith('miracle') ? L.miracles : hot.startsWith('build') ? L.tray : null;
      return { ...t, near: card ? { ...withRibbon(card), x: r.x, w: r.w } : r };
    }
    if (news && time < news.until && !(banner && !news.bad)) return { title: news.title, text: news.text, bad: news.bad, near: null };
    if (build.kind) { const h = hoverPlacement(); return h && !h.ok && h.reason ? { title: reasonText(h.reason), text: '', bad: true, near: null } : null; } // a green ghost says it all
    const w = playing() && !resting && !overPanel() ? worldTip() : null;
    return w && { ...w, near: null };
  }
  function paintLayer(ctx) {
    const L = currentLayout(), hot = hitAt(L, pointer());
    if (time - bump < 0.12) L.goal = { ...L.goal, y: L.goal.y + 1 }; // the card gives a little as each one lands
    // an orb on its way out of the card: the panels lie over the world, so this layer draws it there
    const held = playing() && overPanel() ? game.world.get(game.systems.hand?.state?.heldId) : null, at = pointer();
    const orb = held?.kind === 'orb' && at ? { miracle: held.miracle, x: at.x, y: at.y } : null;
    const base = { layout: L, hot, title: null, menu: null, play: null, tip: null };
    let key = 'off', paint = () => {};
    if (st.screen === 'title') {
      if (hot !== 'fresh') sure = false;
      key = `title ${hot} ${sure} ${game.saved?.people ?? ''}`;
      paint = (c) => { base.title = drawTitle(c, hot, game.saved ?? null, sure); };
    } else if (playing() && !menu && scene()) {
      const h = bandHeight();
      key = `scene ${h} ${banner?.title ?? ''}`;
      paint = (c) => { drawBands(c, h); if (banner) P.drawBanner(c, { W: c.w, goal: { y: c.h - h - (banner.text ? 68 : 46), h: 0 } }, banner); };
    } else if (playing()) {
      const v = model(L), h = bandHeight(), tip = currentTip(L, hot), g = gesture(L), beat = Math.floor((time - stepSeen.since) * 20) / 20;
      base.model = v;
      base.tip = tip;
      const mind = debugOpen ? `${Math.floor(time * 4)} ${debugScroll}` : '';
      const set = menu && [settings.volume, settings.music, settings.uiSize, settings.hints, settings.effects, settings.edgePan, menu.at];
      key = JSON.stringify([v, hot, tip, L.edges, L.advice, L.tales, mind, set, h, banner && [banner.title, banner.text], orb, g && beat, flights.length || time - bump < 0.3 ? Math.floor(time * 30) : 0]);
      paint = (c) => {
        if (h) drawBands(c, h);
        base.play = paintPlay(c, L, v, hot, tip);
        if (flights.length) { const G = base.play.goal, to = { x: G.rect.x + Math.max(4, G.fill) - 3, y: G.rect.y }; for (const f of flights) if (f.name === 'flame') drawFlight(c, f, { x: L.miracles.x + (L.miracles.w >> 1), y: L.miracles.y + 6 }, time); else if (f.back) drawFlight(c, { ...f, ...to }, f, time); else drawFlight(c, f, to, time); }
        base.play.gestured = !!g;
        if (g) base.gesture = drawGesture(c, g, beat - 1.2);
        if (orb) { const sp = getSprite('orb', { miracle: orb.miracle }); c.blit(sp, orb.x - (sp.w >> 1) + sp.ax, orb.y - (sp.h >> 1) + sp.ay); }
        if (menu) base.menu = drawMenu(c, settings, hot, menu.at);
      };
    }
    const drew = layer.draw(`${key} ${lutId(ctx.lut)}`, ctx.lut, paint);
    // a frame that changed nothing keeps what the last redraw reported
    last = drew ? base : { ...base, title: last?.title ?? null, menu: last?.menu ?? null, play: last?.play ?? null };
  }
  const lutIds = new WeakMap();
  let lutCount = 0;
  const lutId = (lut) => { if (!lutIds.has(lut)) lutIds.set(lut, ++lutCount); return lutIds.get(lut); };

  const bandHeight = () => Math.round(BANDS * bands * bands * (3 - 2 * bands));

  /** The player's sites that have not got on for a while, each with what it waits for: wood, ore, the
   * morning (moon) or a builder (person). */
  const progress = new Map();
  let waits = { at: -9, list: [] };
  function waiting() {
    if (time - waits.at < 1 && time >= waits.at) return waits.list;
    const n = counts(), list = [], seen = new Set(), day = village()?.sim?.day ?? 0;
    for (const b of game.world.query({ kind: 'building' })) {
      if (b.owner !== 'player' || (b.stage !== 'blueprint' && b.stage !== 'building') || b.type === 'wonder') continue;
      seen.add(b.id);
      const key = `${b.stage} ${b.woodHave} ${b.oreHave} ${Math.floor(b.progress ?? 0)}`, p = progress.get(b.id);
      if (!p || p.key !== key) { progress.set(b.id, { key, since: time }); continue; }
      if (time - p.since < 18) continue;
      const wood = (b.woodCost ?? 0) - (b.woodHave ?? 0), ore = (b.oreCost ?? 0) - (b.oreHave ?? 0);
      list.push([b, b.stage === 'blueprint' && wood > 0 && n.wood < 1 ? 'wood' : b.stage === 'blueprint' && ore > 0 && n.ore < 1 ? 'ore' : day > 0.16 && day < 0.44 ? 'moon' : 'person']);
    }
    for (const id of progress.keys()) if (!seen.has(id)) progress.delete(id);
    waits = { at: time, list };
    return list;
  }
  /** What belongs to a spot in the world, into the game's own view. */
  let world = { bubble: null, ghost: null, arrows: [] };
  function paintWorld(ctx) {
    world = { bubble: null, ghost: null, arrows: [] };
    if (!playing() || scene()) return;
    const hover = hoverPlacement();
    if (build.kind) {
      const areas = village()?.sim?.reaches?.('player') ?? [];
      if (edge.n !== areas.length || time - edge.at > 2) edge = { n: areas.length, at: time, points: townEdge(areas) };
      drawEdge(ctx, edge.points, game.world.heightAt);
    }
    for (const [b, why] of waiting()) {
      const c = ctx.toView(b.x, b.y, b.z ?? game.world.heightAt(b.x, b.y)), w = 17, x = c.vx - 8, y = c.vy - 30 + (Math.floor(time * 2) % 2);
      if (x < 0 || y < 0 || x + w >= ctx.w || y + 18 >= ctx.h) continue;
      paper(ctx, { x, y, w, h: 16 }, { rule: false, r: 3 });
      if (why === 'wood' || why === 'ore') picture(ctx, getSprite(why), x + 4, y + 4); else icon(ctx, why, x + 5, y + 4);
    }
    // those their god is leading off: its mark over their heads
    for (const id of game.systems.rival?.state?.leavers?.ids ?? []) {
      const v = game.world.get(id);
      if (!v || v.held) continue;
      const q = game.motion?.enabled ? game.motion.at(v) : v, c = ctx.toView(q.x, q.y, q.z ?? game.world.heightAt(q.x, q.y)), s = getSprite('rival-mark'), w = s.w + 6, x = c.vx - (w >> 1), y = c.vy - (v.sprite?.ay ?? 14) - s.h - 9 + (Math.floor(time * 3 + id) % 2);
      if (x < 0 || y < 0 || x + w >= ctx.w || y + s.h + 8 >= ctx.h) continue;
      paper(ctx, { x, y, w, h: s.h + 6 }, { rule: false, r: 3 });
      picture(ctx, s, x + 3, y + 3);
    }
    // a miracle in hand over the other village: a heart or a skull over everyone it would reach
    const inHand = game.world.get(game.systems.hand?.state?.heldId), ptr = input.pointer;
    if (inHand?.kind === 'orb' && !st.won && ptr.hit && !overPanel()) {
      const kindly = MIRACLE_LIST.find((m) => m.id === inHand.miracle)?.kind, reach = areaOf(inHand.miracle) + 6;
      const worn = (game.systems.alignment?.worth?.(inHand.miracle) ?? 1) < 0.6; // they have seen it often: small ones
      let n = 0;
      for (const v of game.world.query({ kind: 'villager', x: ptr.x, y: ptr.y, r: reach })) {
        if (v.owner !== 'rival' || v.hp <= 0 || v.dying > 0 || n >= 40) continue;
        const q = game.motion?.enabled ? game.motion.at(v) : v, c = ctx.toView(q.x, q.y, q.z ?? game.world.heightAt(q.x, q.y));
        icon(ctx, worn ? (kindly ? 'heartlet' : 'skullet') : kindly ? 'heart' : 'skull', c.vx - (worn ? 2 : 3), c.vy - (v.sprite?.ay ?? 14) - 9 + (Math.floor(time * 4 + n) % 2));
        n++;
      }
      world.reached = n;
    }
    if (hover) world.ghost = { ...hover, ...drawGhost(ctx, { ...hover, told: true }, game.world.heightAt) }; // told: the reason stands over the miracles (currentTip)
    const cs = creatureSys();
    if (cs) world.bubble = drawThought(ctx, cs.entity, st.creatureThought);
    if (menu || scene()) return;
    const say = guide.current(), shown = !!last?.play?.gestured; // the glove already points at it
    for (const who of ['lamb', 'crow']) {
      if (shown) break;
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
      paintTrims();
      if (judge) {
        // null: it had done nothing yet to be praised or blamed for, and learned nothing
        const key = creatureSys()?.state?.().feedback?.judged;
        if (key) tell(judge === 'stroke' ? 'Good giant' : 'Bad giant', `${judge === 'stroke' ? 'More' : 'Less'} ${actionText(key)}`, judge !== 'stroke');
        judge = null;
      }
      if (dropped) tellJob();
      // a full hand resting on a sign to a village goes there with what it holds
      const sign = playing() && !scene() && !menu && game.systems.hand?.state?.held?.length ? hitAt(currentLayout(), pointer()) : null;
      if (!sign?.startsWith('go:')) carry = null;
      else if (carry?.sign !== sign) carry = { sign, at: time };
      else if (carry.at !== null && time - carry.at > SIGN_REST) { carry.at = null; travel(sign.slice(3)); }
      if (playing()) { guide.update(dt); celebrate(); sway(); }
      bands = Math.max(0, Math.min(1, bands + (playing() && scene() ? dt : -dt) / BAND_TIME));
    },
    draw(ctx) {
      resolveTitle();
      if (menu?.drag) { // a slider follows the mouse; the sim is stopped, so this runs with the frames
        if (input.pointer.buttons & 1) followSlider(); else menu.drag = null;
      }
      ctx.overlay((c) => { paintWorld(c); paintLayer(c); });
    },
    layer,
    guide,
    save: () => ({ size, came, guide: guide.save() }),
    load(s) {
      size = s?.size ?? 0; came = s?.came ?? 0;
      news = banner = judge = dropped = stats = null;
      banners = []; tray = null; lifted.clear(); cancelBuild();
      for (const k of Object.keys(roofList)) delete roofList[k];
      larder.length = 0; progress.clear(); waits = { at: -9, list: [] };
      flights = []; crowd = null; swayed = Number.isFinite(st.belief) ? st.belief : 0;
      guide.load(s?.guide ?? {});
    },
    /** Panel rects for the current window, in layer px. */
    layout: currentLayout,
    hits: () => hits(currentLayout()),
    /** Game view px of a layer px (scenarios aim the pointer with it). */
    toView: (x, y) => layer.toView(display, x, y),
    /** What is on screen: { layout, hot, model, title, menu, play, tip, bubble, ghost, arrows }. */
    get last() { return last && { ...last, ...world }; },
    overPanel,
    get debugOpen() { return debugOpen; },
    set debugOpen(v) { debugOpen = !!v; },
    get menuOpen() { return !!menu; },
    openMenu,
    /** Times the title screen handed over to play (game-start emitted). */
    get starts() { return starts; },
    /** Build state: { kind (picked or null), open, hover (what a click would plan now), lastTry, placed }. */
    get build() {
      return { kind: build.kind, open: build.kind != null, tray, offer: onOffer(tray ?? 'build'), hover: hoverPlacement(), lastTry: build.lastTry, placed: build.placed.slice() };
    },
    pickBuild,
    cancelBuild,
    start,
    capture,
  };
}
