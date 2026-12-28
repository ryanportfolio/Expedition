// Aim check: node only. Does the hand take what the player means? A made-up player aims at people and
// at the lost child of a tale, all standing or walking among trees (some of them behind the leaves, some
// with the giant at their back), the way people aim: the pointer comes in over a few moves, ends 8 to 30
// screen px off the middle of the target, and 80 to 250 ms pass, with a small tremor and the target walking
// on, between the last look and the press. 200 aims, spread over zooms 2, 3 and 4 and drawn from a seeded
// generator, with the real sprites. At least 95% must take the target, and every press must take what was
// outlined. Then the other way round: trees, rocks and the giant can still be picked when they are meant, the
// outline holds through small moves, and a mistaken press on a tree costs nothing.
// Exits 1 and prints each failing check.
//
//   node scripts/check-aim.mjs [--misses] [--seed n]     --misses lists what each miss took instead
import { readdirSync } from 'node:fs';
import { registerPainters } from '../src/art/registry.js';

for (const f of readdirSync(new URL('../src/art/painters/', import.meta.url))) if (f.endsWith('.js') && f !== 'hand-data.js') registerPainters(await import(`../src/art/painters/${f}`));
const { createGame } = await import('../src/game.js');
const { buildIsland } = await import('../src/world/island.js');
const { createRng } = await import('../src/engine/rng.js');

const AIMS = 200, WANT = 0.95, ZOOMS = [2, 3, 4], DT = 1 / 30;
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.log(`FAIL ${msg}`); } return !!cond; };

const game = createGame({ seed: 3 });
const { world, camera, display, input } = game, hand = game.systems.hand, s = input.synth, rng = createRng(Number(process.argv[process.argv.indexOf('--seed') + 1 || 1e9]) || 77);
display.setDevice(1920, 1080, 1);
world.loadMap(buildIsland());
input.now = () => game.clock.time * 1000;
game.systems.village.setup();
game.systems.creature.setup();
game.state.screen = 'play';
camera.edgePan = false;
game.state.uiCapture = false; // the aims are at the world: no panel in the way
game.systems.ui.overPanel = () => false;
game.motion.enable();
const giant = game.systems.creature.entity;

// ---- the scene: whoever is aimed at stands where this says, everybody else is far off
const pins = new Map(); // entity -> { x, y, vx, vy }
function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    game.clock.run(1, game.tick);
    for (const [e, p] of pins) {
      if (e.held || e.airborne || world.get(e.id) !== e) continue;
      p.x += p.vx * DT; p.y += p.vy * DT;
      Object.assign(e, { path: null, work: null, task: null, plan: null, react: null, wait: 5, flee: 0, dizzy: 0, inside: null });
      world.move(e, p.x, p.y, world.heightAt(p.x, p.y));
    }
  }
}
const people = world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.job !== 'child');
const tale = game.systems.tales.start('child');
if (!ok(tale && tale.cast?.child, 'the tale of the lost child opens')) process.exit(1);
const child = tale.cast.child, trees = world.query({ kind: 'tree' }).filter((t) => (t.growth ?? 1) >= 1);
const crowded = trees.filter((t) => t.x > 12 && t.y > 12 && t.x < world.w - 12 && t.y < world.h - 12 && world.query({ kind: 'tree', x: t.x, y: t.y, r: 2.5 }).length >= 4 && !world.query({ x: t.x, y: t.y, r: 7 }).some((e) => e.kind !== 'tree'));
ok(crowded.length > 20, `woods to aim into (${crowded.length} spots)`);
const away = { x: world.sites.rival.x, y: world.sites.rival.y };
const park = (e) => pins.set(e, { x: away.x + 6, y: away.y + 6, vx: 0, vy: 0 });
people.forEach(park); park(giant); park(child); park(tale.cast.mother);
if (tale.scroll) park(tale.scroll);

/** Middle of e as it is drawn, in screen px. */
function middle(e) {
  const at = world.drawnAt?.(e) ?? e, v = camera.worldToView(at.x, at.y, at.z ?? 0), sp = e.sprite, k = display.scale;
  return { x: (v.sx + 0.5) * k, y: (v.sy - (sp ? sp.ay - sp.h / 2 : 6)) * k };
}
const point = (x, y) => s.move(Math.floor(x / display.scale), Math.floor(y / display.scale));
const name = (e) => (e ? (e === child ? 'the child' : e.kind) : 'nothing');
/** What a press right now takes hold of; the hand is emptied again. */
function press() {
  const shown = hand.target;
  s.down(0);
  const e = hand.held;
  tick();
  if (hand.held) hand.shake();
  s.up(0);
  input.pointer.drag = null;
  game.state.selectedCreature = null;
  for (let i = 0; i < 40 && e && e.airborne; i++) tick();
  return { e, shown };
}

const tally = {}, misses = [];
let same = 0, right = 0;
for (let i = 0; i < AIMS; i++) {
  const zoom = ZOOMS[i % 3], aimed = i % 2 ? child : people[(i >> 1) % people.length], tree = crowded[rng.int(crowded.length)];
  display.setScale(zoom);
  // beside the trunk, or behind it under the leaves
  const behind = rng.next() < 0.5, off = behind ? [-rng.range(0.25, 0.8), -rng.range(0.25, 0.8)] : [rng.range(-0.8, 0.8), rng.range(0.1, 0.8)];
  const a = rng.range(0, Math.PI * 2), speed = rng.next() < 0.6 ? rng.range(0.6, 1.5) : 0;
  const p = { x: tree.x + off[0], y: tree.y + off[1], vx: Math.cos(a) * speed, vy: Math.sin(a) * speed };
  pins.set(aimed, p);
  if (rng.next() < 0.2) pins.set(giant, { x: p.x - 0.8, y: p.y - 0.6, vx: 0, vy: 0 });
  camera.centerOn(p.x, p.y, world.heightAt(p.x, p.y));
  tick(3);
  game.renderer.render(); // sprites are picked as they are drawn
  // the way in, then the spot: this far off, in any direction
  const from = rng.range(0, Math.PI * 2), err = rng.range(8, 30), side = rng.range(0, Math.PI * 2), steps = 3 + rng.int(4);
  for (let k = steps; k >= 0; k--) {
    const m = middle(aimed), far = (k / steps) * 190;
    point(m.x + Math.cos(from) * far + Math.cos(side) * err, m.y + Math.sin(from) * far + Math.sin(side) * err);
    tick();
  }
  const last = middle(aimed), wait = Math.round(rng.range(0.08, 0.25) / DT);
  for (let k = 0; k < wait; k++) { point(last.x + Math.cos(side) * err + rng.range(-3, 3), last.y + Math.sin(side) * err + rng.range(-3, 3)); tick(); }
  game.renderer.render();
  const got = press(), key = `${aimed === child ? 'tale' : 'person'} at ${zoom}`, row = (tally[key] ??= { n: 0, right: 0 });
  row.n++;
  if (got.e === aimed) { right++; row.right++; } else misses.push(`${key}, ${err.toFixed(0)} px off${behind ? ', behind a tree' : ''}${pins.get(giant).x === p.x - 0.8 ? ', by the giant' : ''}: got ${got.e ? name(got.e) : name(got.shown)}`);
  if (got.e === got.shown || (!got.e && (!got.shown || ['tree', 'creature', 'building', 'rock'].includes(got.shown.kind)))) same++;
  park(aimed); park(giant);
  tick(2);
}
console.log(Object.entries(tally).sort().map(([k, r]) => `${k}: ${r.right}/${r.n}`).join('  '));
if (process.argv.includes('--misses')) for (const m of misses) console.log(`  ${m}`);
ok(right / AIMS >= WANT, `${right} of ${AIMS} aims took what was meant (${((100 * right) / AIMS).toFixed(1)}%, want ${WANT * 100}%)`);
ok(same === AIMS, `every press took what was outlined (${same} of ${AIMS})`);

// ---- what is meant to stay easy, and what must not happen
display.setScale(3);
const lone = crowded[5];
camera.centerOn(lone.x, lone.y, world.heightAt(lone.x, lone.y));
tick(3); game.renderer.render();
const crown = () => { const m = middle(lone); return { x: m.x, y: m.y - 12 }; };
/** Presses on the lone tree, moves `px` screen px over `secs`, and lets go. */
function slip(px, secs) {
  const m = crown();
  point(m.x, m.y); tick(9);
  s.down(0);
  const n = Math.max(1, Math.round(secs / DT));
  for (let k = 1; k <= n; k++) { point(m.x + (px * k) / n, m.y); tick(); }
  const lifted = hand.held;
  s.up(0); tick(3);
  return lifted;
}
{
  const m = crown();
  point(m.x, m.y); tick(9);
  ok(hand.target?.kind === 'tree', `with nobody near, a tree is picked (${name(hand.target)})`);
  const { x, y } = lone, wood = lone.wood;
  for (const [px, secs] of [[0, 0.1], [6, 0.1], [9, 0.2], [15, 0.06]]) {
    slip(px, secs);
    ok(!lone.uprooted && !lone.held && lone.x === x && lone.y === y && lone.wood === wood && world.get(lone.id) === lone, `a press on a tree that slips ${px} px in ${secs} s leaves it standing`);
  }
}
{ // the outline holds while the pointer slips off onto the leaves, and lets go when it really leaves
  const v = people[0];
  pins.set(v, { x: lone.x + 0.5, y: lone.y + 0.5, vx: 0, vy: 0 });
  tick(3); game.renderer.render();
  const m = middle(v);
  point(m.x, m.y); tick(4);
  const on = hand.target === v;
  point(m.x + 58, m.y - 20); tick(3);
  ok(on && hand.target === v, `the outline stays on someone when the pointer slips 60 px off for a tenth of a second (${name(hand.target)})`);
  point(m.x + 150, m.y - 90); tick();
  ok(hand.target !== v, 'and lets go at once when the pointer goes well away');
  point(m.x, m.y); tick(4); point(m.x + 58, m.y - 20); tick(12);
  ok(hand.target !== v && press().e !== v, 'after a third of a second there it is not his any more');
  park(v);
}
{ // the giant, when he is meant
  pins.set(giant, { x: lone.x + 5, y: lone.y + 5, vx: 0, vy: 0 });
  camera.centerOn(lone.x + 5, lone.y + 5, world.heightAt(lone.x + 5, lone.y + 5));
  tick(3); game.renderer.render();
  const m = middle(giant);
  point(m.x, m.y); tick(9);
  ok(hand.target === giant, `on the giant, with nobody small near, it is the giant (${name(hand.target)})`);
}
console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
