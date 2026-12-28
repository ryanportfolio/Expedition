// UI check: node only, no browser. Checks, for window sizes from 800x600 to 2560x1440 and every menu
// size: each panel inside the layer, clear of the others and of the middle of the view; the value
// mapping (bar lengths, scales, belief split) at edge values; that the panels drawn in the layer hold
// exactly the computed fills; that the layer keeps its size when the world zooms and is not redrawn
// when nothing changed; tips for every panel, with no line wider than its paper; the title, pause menu,
// settings and win card by mouse and by keys; what holds the pointer; the advisors' words and their
// cross; the markers for a village off screen; planning a building through input.synth; the thought
// icons; the debug panel; and that update() and the input handlers touch no DOM and never call
// Math.random. Exits 1 and prints each failing check.
//
//   node scripts/check-ui.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { registerPainters, getSprite, placeholderSprite } from '../src/art/registry.js';
import { VERBS, TARGETS } from '../src/creature/brain.js';
import { layout, panelRects, menuLayout, withRibbon, overlaps, contains, barFill, signedFill, beliefFill, pct, short } from '../src/ui/layout.js';
import { layerScale } from '../src/ui/layer.js';
import { textWidth, wrap, GOLD, RED, GREEN, PAPER } from '../src/ui/theme.js';
import { titleRects } from '../src/ui/screens.js';
import { thoughtView } from '../src/ui/bubble.js';
import { drawText, measure } from '../src/ui/draw.js';
import { FONTS } from 'pixelfx';
import { BUILD_KINDS, costOf, reasonText } from '../src/ui/build.js';
import { KINDS } from '../src/village/config.js';
import { createSettings } from '../src/settings.js';

for (const f of readdirSync('src/art/painters')) registerPainters(await import(`../src/art/painters/${f}`));
const { createGame } = await import('../src/game.js');

let failed = 0, passed = 0;
const ok = (cond, msg) => {
  if (cond) passed++;
  else { failed++; console.log(`FAIL ${msg}`); }
  return !!cond;
};
const section = (name, fn) => {
  try { fn(); } catch (err) { failed++; console.log(`FAIL [${name}] threw: ${err?.stack || err}`); }
};
const DT = 1 / 30;
const WINDOWS = [[1920, 1080], [1920, 940], [1280, 720], [1366, 650], [1024, 768], [800, 600], [2560, 1440]];

function newGame({ window = [1920, 1080], play = true, setup = true } = {}) {
  const game = createGame({ seed: 2 });
  game.display.setDevice(...window, 1);
  if (setup) { game.systems.village.setup(); game.systems.creature.setup(); }
  if (play) game.state.screen = 'play'; // node games start with the screen unset
  const t = game.world.sites.temple;
  game.camera.centerOn(t.x, t.y, game.world.heightAt(t.x, t.y));
  return game;
}
const run = (game, seconds) => game.clock.run(Math.max(1, Math.round(seconds / DT)), game.tick);
const show = (game) => { game.renderer.render(); return game.systems.ui.last; };
const key = (game, code) => { game.input.synth.keyDown(code); game.input.synth.keyUp(code); };
/** Moves the pointer to the middle of a layer rect. */
const point = (game, r) => { const v = game.systems.ui.toView(r.x + (r.w >> 1), r.y + (r.h >> 1)); game.input.synth.move(v.sx, v.sy); };
const click = (game, r) => { point(game, r); game.input.synth.down(0); game.input.synth.up(0); };
const hit = (game, id) => game.systems.ui.hits().find((h) => h.id === id)?.rect;
const count = (layer, r, c) => { let n = 0; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (layer.data[y * layer.w + x] === c) n++; return n; };

section('layout', () => {
  for (const [dw, dh] of WINDOWS) for (const size of [-1, 0, 1]) {
    const s = layerScale(dw, dh, size), W = Math.floor(dw / s), H = Math.floor(dh / s);
    for (const [name, opts] of [['plain', {}], ['no giant', { giant: false }], ['all', { want: 130, words: 80, miracles: 6, kinds: 8 }], ['tray', { tray: true, miracles: 6, kinds: 8 }]]) {
      const L = layout(W, H, opts), tag = `${dw}x${dh} size ${size} (${W}x${H}) ${name}`;
      const rects = panelRects(L), mid = { x: W * 0.36, y: H * 0.36, w: W * 0.28, h: H * 0.28 };
      rects.forEach((r, i) => {
        ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${tag}: panel ${i} ${JSON.stringify(r)} inside`);
        if (r.y !== (L.tray?.y ?? NaN) - 15) ok(!overlaps(r, mid), `${tag}: panel ${i} ${JSON.stringify(r)} clear of the middle`);
        for (let j = i + 1; j < rects.length; j++) ok(!overlaps(r, rects[j]), `${tag}: panels ${i} and ${j} apart (${JSON.stringify([r, rects[j]])})`);
      });
      ok(L.miracleSlots.every((r) => contains(L.miracles, r.x, r.y) && contains(L.miracles, r.x + r.w - 1, r.y + r.h - 1)), `${tag}: miracles inside their card`);
      ok(L.buildSlots.every((r) => contains(L.tray, r.x, r.y) && contains(L.tray, r.x + r.w - 1, r.y + r.h - 1)) && L.buildSlots.length === (opts.tray ? 8 : 0), `${tag}: buildings inside their tray`);
    }
    const M = menuLayout(W, H);
    ok(M.r.x >= 0 && M.r.y >= 12 && M.r.y + M.r.h <= H && M.items.every((i) => contains(M.r, i.x, i.y) && contains(M.r, i.x + i.w - 1, i.y + i.h - 1)), `${dw}x${dh} size ${size}: the menu and its controls fit (${JSON.stringify(M.r)} in ${W}x${H})`);
    const T = titleRects(W, H);
    ok(T.title.x >= 0 && T.play.y + T.play.h <= H, `${dw}x${dh} size ${size}: the title fits`);
  }
  ok(layerScale(1920, 1080) === 3 && layerScale(1920, 940) === 3 && layerScale(1280, 720) === 2 && layerScale(2560, 1440) === 4, 'letters are 3 device px a stroke at 1080p, 2 at 720p, 4 at 1440p');
  ok(layerScale(1920, 1080, 1) === 4 && layerScale(1920, 1080, -1) === 2, 'the menu size setting moves it a step either way');
});

section('value mapping', () => {
  ok(barFill(0, 100, 118) === 0 && barFill(100, 100, 118) === 118 && barFill(0.1, 100, 118) === 1 && barFill(150, 100, 118) === 118 && barFill(NaN, 100, 118) === 0 && barFill(50, 0, 118) === 0, 'bars: empty, full, a sliver for any amount, clamped, NaN and no capacity');
  ok(signedFill(-1, 88) === -44 && signedFill(1, 88) === 44 && signedFill(0, 88) === 0 && signedFill(NaN, 88) === 0 && signedFill(9, 88) === 44, 'the kind and cruel scale from end to end');
  const h = beliefFill(0.5, { impress: 0.3, scare: 0.2 }, 100);
  ok(h.fill === 50 && h.impress === 30 && h.scare === 20, `belief 0.5 split 3:2 (${JSON.stringify(h)})`);
  ok(beliefFill(0.5, 'garbage', 100).impress === 50 && beliefFill(NaN, null, 100).fill === 0, 'a bad mix does not throw');
  ok(pct(0.999) === 99 && pct(1) === 100 && pct(0.29) === 29, '100% only when it is won');
  ok(short(9999) === '9999' && short(20000) === '20k' && short(NaN) === '0', 'long counts are shortened');
});

section('thought icons', () => {
  for (const v of VERBS) ok(getSprite('ui-verb', { verb: v }) !== placeholderSprite(), `verb icon for ${v}`);
  for (const t of TARGETS) ok(getSprite('ui-target', { target: t }) !== placeholderSprite(), `target icon for ${t}`);
  ok(getSprite('ui-verb', { verb: 'teleport' }) === placeholderSprite(), 'an unknown verb falls back to the placeholder (so the checks above can fail)');
  const tv = thoughtView({ key: 'eat:grain', judged: 'haul:wood', feedback: 'slap' });
  ok(tv.verb === 'haul' && tv.target === 'wood' && tv.mark === 'jag', `after a slap the judged action shows with the jagged mark (${JSON.stringify(tv)})`);
  ok(thoughtView({ key: null }) === null && thoughtView(null) === null, 'no action, no bubble');
});

section('panels show the state', () => {
  for (const window of WINDOWS) {
    const game = newGame({ window }), st = game.state, layer = game.systems.ui.layer, tag = window.join('x');
    run(game, DT);
    Object.assign(st, { power: 26, alignment: -0.5, belief: 0.35, beliefMix: { impress: 0.24, scare: 0.11 } });
    const { play, layout: L } = show(game);
    const g = play.goal, wantG = beliefFill(0.35, st.beliefMix, g.rect.w);
    ok(g.impress === wantG.impress && [[GOLD, g.impress], [RED, g.scare]].every(([c, n]) => { const seen = count(layer, { ...g.rect, h: 1 }, c[3]); return n > 0 && seen <= n && seen >= n - 7; }), `${tag}: goal bar gold ${g.impress}, red ${g.scare}`);
    const m = play.miracles;
    ok(m.fill === barFill(26, 100, m.rect.w) && count(layer, { ...m.rect, h: 1 }, GOLD[3]) === m.fill, `${tag}: worship bar ${m.fill} px`);
    ok(m.lit.rain && m.lit.heal && m.lit.fire && !m.lit.lightning, `${tag}: 26 worship pays for all but lightning`);
    const a = play.village.alignment;
    ok(a.fill === signedFill(-0.5, a.rect.w) && a.fill < 0 && count(layer, { ...a.rect, h: 1 }, RED[3]) > 3 && count(layer, { ...a.rect, h: 1 }, GREEN[3]) === 0, `${tag}: cruel shows red, left of the middle (${a.fill})`);
    ok(L.doing && L.doing.w > 40, `${tag}: what the giant is doing stands beside it`);
    ok(layer.data.some((v) => v === PAPER[6]) && layer.data[Math.floor(layer.h / 2) * layer.w + (layer.w >> 1)] === 0, `${tag}: paper drawn, the middle left see-through`);
  }
});

section('the layer: own size, redrawn only on change', () => {
  const game = newGame(), ui = game.systems.ui;
  run(game, DT);
  show(game);
  const { w, h } = ui.layer, n = ui.layer.draws;
  for (let i = 0; i < 5; i++) game.renderer.render();
  ok(ui.layer.draws === n, `five frames with nothing new draw nothing (${ui.layer.draws - n})`);
  for (const s of [2, 4, 6]) { game.display.setScale(s); game.renderer.render(); ok(ui.layer.w === w && ui.layer.h === h && ui.layer.scale === 3, `zoom ${s}: the interface stays ${w}x${h}`); }
  game.state.power = 77;
  show(game);
  ok(ui.layer.draws > n && ui.last.play.miracles.fill === barFill(77, 100, ui.last.play.miracles.rect.w), 'new worship redraws it');
  // a real mouse gives device px: the very edge of a button works though a game pixel there is wider
  game.display.setScale(4);
  const edge = ui.layout().pause, dx = (edge.x + edge.w) * 3 - 1, dy = (edge.y + 9) * 3;
  game.input.move(Math.floor(dx / 4), Math.floor(dy / 4), { x: dx, y: dy });
  ok(show(game).hot === 'pause', 'the last device pixel of the pause button is the pause button');
  // the pointer finds the same panel at every zoom
  for (const s of [2, 3, 4, 6]) { game.display.setScale(s); point(game, ui.layout().pause); ok(show(game).hot === 'pause', `zoom ${s}: the pointer is on the pause button (${ui.last.hot})`); }
});

section('tips', () => {
  const game = newGame({ window: [1280, 720] }), ui = game.systems.ui;
  run(game, DT);
  click(game, hit(game, 'tray')); // the buildings are laid out
  const ids = ui.hits().map((h) => h.id);
  for (const id of ['pause', 'sound', 'village', 'goal', 'worship', 'giant', 'go:rival', 'miracle:rain', 'miracle:lightning', 'build:house', 'build:store']) {
    if (!ok(ids.includes(id), `${id} can be pointed at`)) continue;
    const r = hit(game, id);
    const v = ui.toView(r.x + 3, r.y + 3); // a card's corner: its middle may hold something of its own
    game.input.synth.move(v.sx, v.sy);
    const { tip, play } = show(game);
    ok(tip?.text && play.tip.lines.every((l) => textWidth(l) <= play.tip.r.w - 14) && play.tip.r.x >= 0 && play.tip.r.y >= 0 && play.tip.r.x + play.tip.r.w <= ui.layer.w && play.tip.r.y + play.tip.r.h <= ui.layer.h, `${id}: a tip inside the window ("${tip?.title}")`);
    ok(!overlaps(play.tip.r, r), `${id}: the tip does not cover what it explains`);
  }
  // nobody walks between the hand and the store
  for (const e of game.world.query({ kind: 'villager' })) game.world.remove(e.id);
  game.systems.creature.debug.candidateFilter = (c) => c.key === 'idle:none';
  game.world.move(game.systems.creature.entity, game.world.sites.rival.x, game.world.sites.rival.y);
  // in the world: the store tells what it holds, after the hand has rested on it
  const store = game.world.query({ kind: 'building' }).find((b) => b.type === 'store' && b.owner === 'player');
  game.camera.centerOn(store.x, store.y, store.z);
  const v = game.camera.worldToView(store.x, store.y, store.z);
  game.input.synth.move(v.sx, v.sy);
  run(game, DT);
  const early = show(game).tip;
  run(game, 0.8);
  const t = show(game).tip;
  ok(early?.title !== 'Store' && t?.title === 'Store' && t.text.includes(`wood ${store.wood}`), `resting on the store shows its stock ("${t?.text}")`);
});

section('what just happened', () => {
  const game = newGame(), ui = game.systems.ui, c = game.world.sites.temple;
  run(game, DT);
  game.state.power = 3;
  game.systems.miracles.cast('fire', c.x + 8, c.y);
  const t = show(game).tip;
  ok(t?.bad && /worship/.test(t.title) && /17/.test(t.text), `a failed miracle says how much was missing ("${t?.title}. ${t?.text}")`);
  run(game, 6);
  ok(show(game).tip?.title !== t.title, 'and the line goes away');
  // set down gently by the temple: the line names the job the villager took
  const v = game.world.query({ kind: 'villager' }).find((e) => e.owner === 'player' && e.job !== 'worshipper');
  const temple = game.world.query({ kind: 'building' }).find((b) => b.type === 'temple' && b.owner === 'player');
  const drop = (extra) => {
    game.world.move(v, temple.tx + temple.fw + 0.3, temple.ty + 1.5);
    game.events.emit('grab', { entityId: v.id });
    game.events.emit('release', { entityId: v.id, x: v.x, y: v.y, ...extra });
    run(game, DT * 2);
    return show(game).tip;
  };
  ok(drop({ thrown: true })?.title !== 'A new believer', 'a throw sets no job, so nothing is said');
  ok(drop({ thrown: false })?.title === 'A new believer' && v.job === 'worshipper', `a villager set down at the temple: "${ui.last.tip?.title}"`);
});

section('training says something only when the giant learned', () => {
  const game = newGame(), ui = game.systems.ui, cs = game.systems.creature;
  run(game, DT);
  game.events.emit('stroke', { creatureId: cs.entity.id, strength: 1 });
  run(game, DT * 2);
  ok(cs.state().feedback?.judged || show(game).tip?.title !== 'Good giant', 'rubbed before it did anything: no claim that it learned');
  for (let i = 0; i < 60 && !cs.brain.serialize().recent.length; i++) run(game, 1);
  game.events.emit('stroke', { creatureId: cs.entity.id, strength: 1 });
  run(game, DT * 2);
  ok(show(game).tip?.title === 'Good giant', `rubbed after an act: "${ui.last.tip?.text}"`);
  game.state.belief = 0.5 - 1e-12;
  ok(show(game).model.belief === 0.5, 'a quarter reached but for rounding shows as reached');
});

section('advisors', () => {
  const game = newGame(), ui = game.systems.ui;
  run(game, 3);
  const say = ui.guide.current(), L = show(game).layout;
  ok(say.lamb && L.advice.lamb && L.advice.lamb.lines.join(' ') === say.lamb.text, `the lamb speaks ("${say.lamb?.text}")`);
  for (const who of ['lamb', 'crow']) if (L.advice[who]) {
    const a = L.advice[who];
    ok(a.lines.every((l) => textWidth(l) <= a.box.w - 14) && a.box.y >= L.village.y + L.village.h && a.box.y + a.box.h < L.giant.y, `${who}: the words fit their paper, between the cards`);
  }
  click(game, L.advice.lamb.close);
  ok(ui.guide.current().lamb?.id !== say.lamb.id, 'the cross hides that line');
  game.settings.set('hints', false);
  const off = show(game).layout.advice;
  ok(!off.lamb && !off.crow, 'hints off: nobody speaks');
});

section('markers for a village off screen', () => {
  const game = newGame(), ui = game.systems.ui, { rival } = game.world.sites;
  run(game, DT);
  let e = ui.layout().edges;
  ok(e.length === 1 && e[0].who === 'rival' && e[0].side === 'right', `at home a marker on the right points to the other village (${JSON.stringify(e.map((x) => [x.who, x.side]))})`);
  click(game, e[0].rect);
  run(game, 2);
  e = ui.layout().edges;
  const v = game.camera.worldToView(rival.x, rival.y, game.world.heightAt(rival.x, rival.y));
  ok(v.sx > 0 && v.sx < game.display.w && e.some((x) => x.who === 'home' && x.side === 'left'), 'a click takes the view there, and the marker now points home');
  key(game, 'KeyH');
  run(game, 2);
  ok(ui.layout().edges.every((x) => x.who === 'rival'), 'H goes home');
  // both off the left side under two advisors: the signs do not cover each other or the advisors
  for (const window of WINDOWS) {
    const g = newGame({ window });
    run(g, 2);
    g.camera.x = g.camera.bounds().maxX - g.display.w;
    const L = g.systems.ui.layout(), rects = [...L.edges.map((x) => x.rect), ...['lamb', 'crow'].flatMap((w) => (L.advice[w] ? [L.advice[w].box, L.advice[w].face] : []))];
    ok(L.edges.length === 2 && L.edges.every((x) => x.side === 'left' && rects.every((r) => r === x.rect || !overlaps(r, x.rect))), `${window.join('x')}: two signs on the left stand apart`);
  }
});

section('title', () => {
  for (const how of ['click', 'Enter', 'Space']) {
    const game = newGame({ play: false, setup: false }), ui = game.systems.ui;
    let starts = 0;
    game.events.on('game-start', () => starts++);
    show(game);
    ok(ui.layer.data.every((v) => v === 0) && game.state.uiCapture === false, 'screen unset: nothing drawn, no input held');
    game.state.screen = 'title';
    const last = show(game);
    ok(last.title && !last.play && game.state.uiCapture === true, 'the title alone, holding the pointer');
    if (how === 'click') click(game, titleRects(ui.layer.w, ui.layer.h).play); else key(game, how);
    ok(game.state.screen === 'play' && starts === 1 && ui.starts === 1, `${how} starts play`);
    key(game, 'Enter');
    ok(starts === 1, 'and only once');
  }
});

section('pause menu and settings', () => {
  const game = newGame(), ui = game.systems.ui;
  run(game, DT);
  const item = (id) => ui.hits().find((h) => h.id === id).rect;
  key(game, 'Escape');
  ok(ui.menuOpen && game.paused === true && game.state.uiCapture === true && show(game).menu, 'Esc pauses and opens the menu');
  click(game, item('hints'));
  ok(game.settings.hints === false, 'a click on Hints turns them off');
  const vol = item('volume');
  const v = ui.toView(vol.track.x + vol.track.w - 1, vol.y + 4);
  game.input.synth.move(v.sx, v.sy); game.input.synth.down(0); game.input.synth.up(0);
  ok(game.settings.volume === 1, `a click at the end of the sound bar is full volume (${game.settings.volume})`);
  // press at one end, end up at the other with no frame between
  const lo = ui.toView(vol.track.x, vol.y + 4);
  game.input.synth.move(lo.sx, lo.sy); game.input.synth.down(0); show(game);
  game.input.synth.move(v.sx, v.sy); game.input.synth.up(0);
  ok(game.settings.volume === 1, `the slider ends where the mouse let go (${game.settings.volume})`);
  // by keys alone: down past Music to Menu size, right makes it larger; down to a switch, Enter flips it
  for (let i = 0; i < 3; i++) key(game, 'ArrowDown'); key(game, 'ArrowRight');
  const before = ui.layer.w;
  show(game);
  ok(game.settings.uiSize === 1 && ui.layer.w < before, 'arrows change the menu size at once');
  key(game, 'ArrowDown'); key(game, 'Enter');
  ok(game.settings.hints === true, 'Enter flips the switch the keys are on');
  key(game, 'KeyP');
  ok(!ui.menuOpen && game.paused === false && !show(game).menu, 'P closes it and time runs again');
  click(game, hit(game, 'pause'));
  ok(ui.menuOpen, 'the button opens it too');
  click(game, item('close'));
  ok(!ui.menuOpen && !game.paused, 'Keep playing closes it');
  // Esc undoes what is in progress before it pauses
  key(game, 'Digit1'); key(game, 'Escape');
  ok(ui.build.kind === null && !ui.menuOpen, 'with a building picked Esc puts it away instead');
  game.state.selectedCreature = game.systems.creature.entity.id;
  run(game, DT);
  key(game, 'Escape');
  ok(game.state.selectedCreature === null && !ui.menuOpen, 'with the giant picked Esc lets go of it instead');
  run(game, DT);
  key(game, 'Escape');
  ok(ui.menuOpen, 'then Esc pauses');
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, val) => kept.set(k, val) };
  createSettings(store).set('volume', 0.25);
  ok(createSettings(store).volume === 0.25 && !createSettings(store).set('volume', 7) && createSettings({ getItem: () => '{bad' }).volume === 0.7, 'settings are kept, bad values refused, unreadable ones ignored');
});

section('nothing happens behind the menu or the card', () => {
  const game = newGame(), ui = game.systems.ui, s = game.input.synth, { hand, miracles } = game.systems;
  run(game, 1);
  const casts = [];
  game.events.on('miracle-cast', (p) => casts.push(p));
  const take = () => {
    const orb = game.world.get(miracles.orbs.orbOn('rain'));
    const v = game.camera.worldToView(orb.x, orb.y, orb.z);
    s.move(v.sx, v.sy - 4);
    s.down(0);
    run(game, 0.2);
    return hand.state.held.length === 1;
  };
  ok(take(), 'the hand holds the rain orb');
  key(game, 'KeyP');
  const power = game.state.power, cam = game.camera.x;
  s.up(0);
  ok(casts.length === 0 && game.state.power === power && hand.state.held.length === 1, 'letting go while paused casts nothing');
  s.move(200, 180); s.down(1); s.move(240, 180); s.up(1);
  ok(game.camera.x === cam, 'a middle drag while paused moves nothing');
  key(game, 'Escape');
  ok(!ui.menuOpen && hand.state.held.length === 1, 'Esc closes the menu and leaves the hand alone');
  run(game, 0.2);
  ok(casts.length === 0 && hand.state.held.length === 0, 'back in play the orb goes home uncast');
  run(game, 6);
  ok(take(), 'the hand holds an orb again');
  game.state.won = true;
  run(game, 0.6); // held, not clicked
  s.up(0);
  run(game, 0.2);
  ok(hand.state.held.length === 0, `the village being won does not lock the hand: the orb can be let go (${casts.length} cast)`);
});

section('a full hand still works the panels', () => {
  const game = newGame(), ui = game.systems.ui, { hand } = game.systems;
  run(game, DT);
  const two = game.world.query({ kind: 'villager' }).filter((v) => v.owner === 'player').slice(0, 2);
  for (const v of two) v.held = true;
  hand.state.held = two.map((v) => v.id);
  hand.state.heldId = two[0].id;
  hand.state.stowed = true;
  key(game, 'Digit1');
  ok(ui.build.kind === null, 'no building can be picked');
  click(game, hit(game, 'pause'));
  ok(ui.menuOpen && hand.state.held.length === 2, 'the pause button works and nothing is put down');
});

section('a village won', () => {
  const game = newGame(), ui = game.systems.ui, st = game.state;
  run(game, DT);
  st.belief = 1; st.beliefMix = { impress: 0.2, scare: 0.8 };
  run(game, 0.1);
  ok(st.won && st.scene === 'win' && !show(game).play && !st.uiCapture && ui.hits().length === 0, 'won: the panels step aside and nothing holds the pointer');
  run(game, 1);
  show(game);
  ok(ui.layer.data[0] !== 0 && ui.layer.data[ui.layer.w * (ui.layer.h - 1)] !== 0 && ui.layer.data[ui.layer.w * (ui.layer.h >> 1) + 9] === 0, 'two bands frame the scene and leave the middle clear');
  click(game, { x: ui.layer.w >> 1, y: ui.layer.h >> 1, w: 4, h: 4 });
  run(game, DT);
  ok(!st.scene && show(game).play, 'a press anywhere brings the panels back at once');
  ok(ui.last.play.goal.fill === ui.last.play.goal.rect.w, 'the goal bar is full');
});

section('panels keep the pointer', () => {
  const game = newGame(), ui = game.systems.ui, s = game.input.synth, W = game.display.w, H = game.display.h;
  run(game, DT);
  for (const r of panelRects(ui.layout())) { point(game, r); ok(game.state.uiCapture === true && ui.overPanel(), `over ${JSON.stringify(r)} the interface has the pointer`); }
  s.move(Math.floor(W * 0.55), Math.floor(H * 0.55));
  ok(game.state.uiCapture === false && !ui.overPanel(), 'over the world the hand has it');
  s.leave();
  ok(game.state.uiCapture === false, 'and with the pointer outside');
  // at the window's very edge above a card the view must not slide away
  const r = ui.layout().village, v = ui.toView(r.x + 40, 0);
  s.move(v.sx, 0);
  ok(game.camera.edgeBlocked() === true, 'no edge panning just past a card');
  s.move(Math.floor(W * 0.8), 0);
  ok(game.camera.edgeBlocked() === false, 'edge panning elsewhere along the edge');
});

section('planning a building', () => {
  for (const k of BUILD_KINDS) ok(costOf(k) === KINDS[k].cost && (costOf(k) > 0 || KINDS[k].tab === 'trim'), `${k} costs ${costOf(k)} wood (village config)`);
  ok(reasonText('water') === 'cannot build on water' && reasonText('something new') === 'something new', 'village reasons read as player text');
  const game = newGame(), { world, camera, events } = game, ui = game.systems.ui, vs = game.systems.village, s = game.input.synth;
  run(game, DT);
  const grabs = [], placed = [];
  events.on('grab', (p) => grabs.push(p.entityId));
  events.on('building-placed', (p) => placed.push(p));
  key(game, 'Digit1');
  ok(ui.build.kind === 'house' && game.state.uiCapture === true, 'key 1 picks house and holds the pointer');
  key(game, 'Digit1');
  ok(ui.build.kind === 'house', 'key 1 again keeps it');
  key(game, 'Escape');
  ok(ui.build.kind === null, 'Esc puts it away');
  ok(!ui.layout().tray && ui.layout().buildSlots.length === 0, 'the buildings are put away until asked for');
  click(game, hit(game, 'tray'));
  ok(!!ui.layout().tray, 'the build button lays them out');
  click(game, ui.layout().buildSlots[0]);
  ok(ui.build.kind === 'house' && !ui.layout().tray, 'a click on one picks it and puts the tray away');
  const aim = (tx, ty) => {
    camera.centerOn(tx + 0.5, ty + 0.5, world.heightAt(tx + 0.5, ty + 0.5));
    const v = camera.worldToView(tx + 0.5, ty + 0.5, world.heightAt(tx + 0.5, ty + 0.5));
    s.move(v.sx, v.sy);
    return ui.build.hover;
  };
  const c = world.sites.village;
  let water = null, good = null;
  for (let r = 1; r < 90 && !(water && good); r++) for (let d = -r; d <= r; d++) for (const [dx, dy] of [[d, -r], [d, r], [-r, d], [r, d]]) {
    const x = Math.floor(c.x) + dx, y = Math.floor(c.y) + dy;
    if (x < 2 || y < 2 || x > world.w - 3 || y > world.h - 3) continue;
    if (!water && world.tile(x, y).ground <= 1 && aim(x, y)?.reason === 'water') water = [x, y];
    if (!good && vs.validate('house', x, y, 'player').ok && aim(x, y)?.ok) good = [x, y];
  }
  ok(water && good, `found water ${water} and open ground ${good}`);
  aim(...water);
  let g = show(game).ghost;
  ok(g && !g.ok && g.ramp === 'fire' && g.label === 'cannot build on water', `red ghost over water with the reason ("${g?.label}")`);
  s.down(0); s.up(0);
  ok(placed.length === 0 && ui.build.lastTry?.ok === false, 'a click there plans nothing');
  for (const b of world.query({ kind: 'building' })) if (b.type === 'store' && b.owner === 'player') b.wood = 200;
  aim(...good);
  g = show(game).ghost;
  ok(g && g.ok && g.ramp === 'heal' && !g.label, 'green ghost on open ground');
  s.down(0); s.up(0);
  ok(placed.length === 1 && world.get(placed[0].buildingId)?.type === 'house', 'a click there plans the house');
  ok(ui.build.kind === null, 'planned: the hand is free again');
  s.move(10, Math.floor(game.display.h * 0.6));
  ok(/Waiting for 100 wood/.test(show(game).tip?.title ?? ''), `200 wood for a 300 wood house: it says so ("${ui.last.tip?.title}")`);
  key(game, 'Digit2'); s.down(2); s.up(2);
  ok(ui.build.kind === null && grabs.length === 0, 'right click puts it away; the hand grabbed nothing');
});

section('debug panel', () => {
  const game = newGame(), ui = game.systems.ui;
  run(game, 20);
  key(game, 'Backquote');
  const { play, layout: L } = show(game);
  ok(ui.debugOpen && play.debug && L.debug && panelRects(L).every((r) => r === L.debug || !overlaps(r, L.debug)), 'backquote opens the giant\'s mind, clear of the panels');
  key(game, 'Backquote');
  ok(!ui.debugOpen && !show(game).play.debug, 'and closes it');
});

section('text', () => {
  ok(wrap('one two three', textWidth('one two')).join('|') === 'one two|three', 'words wrap at the width');
  for (const f of ['src/systems/ui.js', 'src/ui/panels.js', 'src/ui/screens.js']) ok(!/[\u2013\u2014\u2018\u2019\u201c\u201d]/.test(readFileSync(f, 'utf8')), `${f}: no character the font lacks`);
});

// ------------------------------------------------------------------ small font letters
// Rule (what a reader uses to tell the 3x5 capitals apart at 1x):
//   H has a crossbar: a full-width row in its middle three rows. W has no full-width row anywhere;
//   instead its centre column is empty in the top two rows and inked lower down (the middle notch: a
//   centre stroke rising from the bottom), and its bottom row has empty outer corners (pointed feet,
//   where H stands on two stems). M is the reverse of W: its centre column is inked in the middle row
//   and empty in the bottom two rows (the stroke hangs from the top), and it has no full-width row.
//   Every pair of W, H, M, N, V differs in width or in at least 3 pixels.
// The masks come from drawText itself (the UI's real text path). The same rule must reject
// pixelfx's own mini W, H and M, which is what this round replaced; that keeps the rule honest.
section('small font letters', () => {
  const maskOf = (ch) => {
    const ctx = { buf: new Uint32Array(16 * 9), w: 16, h: 9, lut: [] };
    const w = drawText(ctx, ch, 1, 1, 1);
    const rows = [];
    for (let r = 0; r < 5; r++) rows.push(Array.from({ length: w }, (_, k) => ctx.buf[(r + 1) * 16 + 1 + k] ? 1 : 0));
    let stray = 0;
    for (let i = 0; i < ctx.buf.length; i++) {
      const x = i % 16, y = (i / 16) | 0;
      if (ctx.buf[i] && (x < 1 || x > w || y < 1 || y > 5)) stray++;
    }
    return { w, rows, stray };
  };
  const rawMask = (ch) => { const g = FONTS.mini.glyphs[ch]; return { w: g.w, rows: g.rows.map((r) => Array.from(r, (v) => (v ? 1 : 0))), stray: 0 }; };
  const full = (m) => m.rows.map((r, i) => (r.every(Boolean) ? i : -1)).filter((i) => i >= 0);
  const mid = (m) => m.w >> 1;
  const col = (m, c) => m.rows.map((r) => r[c]);
  function ruleFails({ W, H, M }) {
    const bad = [];
    if (!full(H).some((i) => i >= 1 && i <= 3)) bad.push('H has no crossbar');
    if (full(W).length) bad.push(`W has a full-width row (${full(W)})`);
    const wc = col(W, mid(W));
    if (wc[0] || wc[1] || !(wc[2] || wc[3])) bad.push(`W has no centre stroke rising from the bottom (${wc.join('')})`);
    const wb = W.rows[4];
    if (wb[0] || wb[W.w - 1]) bad.push(`W's bottom row stands on its outer stems (${wb.join('')})`);
    const mc = col(M, mid(M));
    if (!mc[2] || mc[3] || mc[4]) bad.push(`M's centre stroke does not hang from the top (${mc.join('')})`);
    if (full(M).length) bad.push(`M has a full-width row (${full(M)})`);
    return bad;
  }
  const L = Object.fromEntries(['W', 'H', 'M', 'N', 'V'].map((c) => [c, maskOf(c)]));
  const show = (m) => m.rows.map((r) => r.map((v) => (v ? '#' : '.')).join('')).join('/');
  for (const [c, m] of Object.entries(L)) ok(m.w === measure(c) && m.stray === 0 && m.rows.flat().some(Boolean), `${c}: drawn ${m.w} px wide inside its measured box (${show(m)})`);
  const fails = ruleFails(L);
  ok(fails.length === 0, `W, H and M read as themselves at the small size (${fails.join('; ') || 'ok'})`);
  const raw = ruleFails({ W: rawMask('W'), H: rawMask('H'), M: rawMask('M') });
  ok(raw.length > 0, `the rule rejects pixelfx's own mini W/M (${raw.join('; ')})`);
  const names = Object.keys(L);
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = L[names[i]], b = L[names[j]];
    let diff = 0;
    if (a.w === b.w) for (let r = 0; r < 5; r++) for (let k = 0; k < a.w; k++) diff += a.rows[r][k] !== b.rows[r][k] ? 1 : 0;
    ok(a.w !== b.w || diff >= 3, `${names[i]} and ${names[j]} differ in width or in at least 3 pixels (${a.w}/${b.w} wide, ${diff} px)`);
  }
  ok(measure('AWE') === 3 + 1 + 5 + 1 + 3 && measure('WATER') === 5 + 4 * 4, `text widths follow the wider letters (AWE ${measure('AWE')}, WATER ${measure('WATER')})`);
});

// ------------------------------------------------------------------ DOM-free and deterministic
section('update and input handlers touch no DOM and never call Math.random', () => {
  const game = newGame();
  const names = ['window', 'document', 'requestAnimationFrame', 'HTMLCanvasElement', 'navigator', 'localStorage', 'location'];
  const saved = new Map(names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
  const touched = [];
  for (const n of names) Object.defineProperty(globalThis, n, { configurable: true, get() { touched.push(n); return undefined; } });
  const realRandom = Math.random;
  let randomCalls = 0;
  Math.random = () => { randomCalls++; return realRandom(); };
  void globalThis.window; Math.random();
  ok(touched.length === 1 && randomCalls === 1, 'traps count planted accesses');
  touched.length = 0; randomCalls = 0;
  const ui = game.systems.ui, s = game.input.synth;
  let threw = null;
  // only the ui's own code runs here (the creature brain's choice is seeded, but the brain is not
  // under test): update, the key and pointer handlers, the capture getter
  try {
    for (let i = 0; i < 30; i++) ui.update(DT);
    game.state.won = true; ui.update(DT);
    s.keyDown('Backquote'); s.keyUp('Backquote');
    s.keyDown('PageDown'); s.keyUp('PageDown');
    s.keyDown('Enter'); s.keyUp('Enter');
    game.state.screen = 'title'; s.down(0); s.up(0);
    s.move(10, 10); void game.state.uiCapture;
  } catch (err) { threw = err; }
  Math.random = realRandom;
  for (const n of names) { const d = saved.get(n); if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n]; }
  ok(!threw, `ui ran without throwing (${threw})`);
  ok(touched.length === 0, `no DOM globals read (${[...new Set(touched)].join(', ')})`);
  ok(randomCalls === 0, `no Math.random calls (${randomCalls})`);
  const files = ['src/systems/ui.js', 'src/art/painters/ui.js', ...readdirSync('src/ui').map((n) => `src/ui/${n}`)];
  for (const f of files) {
    const code = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    ok(!/Math\.random/.test(code), `${f}: no Math.random`);
    // the layer owns the interface's canvas, and makes one only when the game has one
    if (f !== 'src/ui/layer.js') ok(!/\b(window|document|requestAnimationFrame|getContext|location)\b/.test(code), `${f}: no DOM access`);
  }
});

console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
