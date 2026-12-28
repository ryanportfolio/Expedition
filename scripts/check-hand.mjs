// Node check for the hand system (no browser). Builds createGame() without a canvas on the real
// island, drives it only through input.synth, and checks grab / carry / release / flight / landing,
// lethal and gentle villager landings, a cancelled press (blur) that drops instead of throwing, the sea, buildings, thrown pedestal orbs casting on their
// landing point (and a landed entity already on its contact point), stroke reversal counting, slap, tether,
// the flight math against the closed form, the lethal threshold edge, that update() and the input
// handlers never touch the DOM or call Math.random, that every emitted event carries its spec
// fields, and that a painter registered before the hand loads keeps its sprite. Exits 1 and prints
// every failed check.
//
//   node scripts/check-hand.mjs
import { registerPainters, getSprite, listSprites, placeholderSprite } from '../src/art/registry.js';
import { createSprite } from '../src/art/sprite.js';
import { idx } from '../src/art/palette.js';
import * as testPattern from '../src/art/painters/test-pattern.js';
import { readFileSync, readdirSync } from 'node:fs';

registerPainters(testPattern);

// A painter registered before the hand system loads stands in for the real hand painter round: the
// hand's placeholder art must leave it alone. Everything that imports the hand is loaded after this.
const customShadow = createSprite(3, 1, 1, 0);
customShadow.data.fill(idx('shadow', 0));
registerPainters({ sprites: { 'shadow-l': () => customShadow } });

const { createGame } = await import('../src/game.js');
const { buildIsland } = await import('../src/world/island.js');
// Spots below are written as offsets from the player village's 64 x 64 centre (20, 40); OX, OY move
// them to where the village stands on the island now.
const { village: V0 } = buildIsland().sites;
const OX = V0.x - 20, OY = V0.y - 40;
const { HAND } = await import('../src/systems/hand.js');
const { stepBody, apexHeight, flatRange, predictLanding } = await import('../src/hand/flight.js');
const { createStrokeTracker } = await import('../src/hand/stroke.js');
const { VILLAGE, woodIn, oreIn } = await import('../src/village/config.js');
const { releaseVelocity, groundToScreenVelocity, screenToGroundVelocity, isGrabbable } = await import('../src/hand/tunables.js');
const { drawTop } = await import('../src/hand/draw.js');
const { makeLut } = await import('../src/art/lut.js');

let failed = 0, passed = 0;
const ok = (cond, msg) => {
  if (cond) passed++;
  else { failed++; console.log(`FAIL ${msg}`); }
  return !!cond;
};
const section = (name, fn) => {
  try { fn(); } catch (err) { failed++; console.log(`FAIL [${name}] threw: ${err?.stack || err}`); }
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;

/** Every event any fixture saw, checked against the spec payloads at the end. */
const allEvents = [];

// ------------------------------------------------------------------ placeholder art
section('placeholder art', () => {
  const names = ['hand-open', 'hand-grab', 'hand-hold', 'hand-point', 'hand-stroke', 'hand-slap', 'shadow-s', 'shadow-m', 'shadow-l'];
  const have = new Set(listSprites());
  ok(names.every((n) => have.has(n)), `every hand and shadow name has a painter (missing: ${names.filter((n) => !have.has(n)).join(', ') || 'none'})`);
  ok(names.every((n) => getSprite(n) !== placeholderSprite()), 'no hand or shadow sprite falls back to the checker placeholder');
  ok(getSprite('shadow-l') === customShadow, 'a painter registered before the hand system loads keeps its sprite');
});

// ------------------------------------------------------------------ fixture
function setup() {
  const game = createGame({ seed: 3 });
  game.display.setDevice(1920, 1080, 1);
  game.world.loadMap(buildIsland());
  game.input.now = () => game.clock.time * 1000;
  const { world, camera, events } = game;
  const site = world.sites.village;
  camera.centerOn(site.x, site.y, world.heightAt(site.x, site.y));
  const log = [];
  for (const type of ['grab', 'release', 'landed', 'act', 'stroke', 'slap', 'tether']) {
    events.on(type, (e) => { const rec = { type, ...e }; log.push(rec); allEvents.push(rec); });
  }
  const s = game.input.synth;
  const step = (sec) => game.clock.run(Math.max(1, Math.round(sec / game.clock.step)), game.tick);
  const view = (e) => camera.worldToView(e.x, e.y, e.z);
  /** View pixel in the middle of an entity's sprite (or a little above its foot without one). */
  const middle = (e) => {
    const v = view(e);
    return { sx: v.sx, sy: v.sy - (e.sprite ? Math.floor(e.sprite.ay / 2) : e.kind === 'creature' ? 30 : 4) };
  };
  const moveTo = (q) => { s.move(q.sx, q.sy); step(1 / 30); };
  const sp = (kind, x, y, extra = {}) => world.spawn(kind, { x, y, ...extra });
  /** Press on e and hold for `hold` seconds. */
  const grab = (e, hold = 0.4) => { moveTo(middle(e)); s.down(0); step(hold); };
  /** Move the pointer so the release launches at `speed` tiles/s toward (dx, dy), then let go. */
  const flick = (dx, dy, speed, ticks = 4) => {
    const n = Math.hypot(dx, dy), k = speed / HAND.throwGain / n;
    const v = groundToScreenVelocity(dx * k, dy * k);
    const p = game.input.pointer;
    for (let i = 0; i < ticks; i++) { s.move(p.sx + v.vsx / 30, p.sy + v.vsy / 30); step(1 / 30); }
    s.up(0);
  };
  const since = (n) => log.slice(n);
  return { game, world, camera, events, log, s, step, view, middle, moveTo, sp, grab, flick, since, site };
}

const onTerrain = (world, e) => Math.abs(e.z - world.heightAt(e.x, e.y)) <= 0.05;

// ------------------------------------------------------------------ pure math
section('release velocity', () => {
  ok(near(screenToGroundVelocity(160, 0).vx, 5, 1e-9) && near(screenToGroundVelocity(160, 0).vy, -5, 1e-9), 'screen -> ground velocity: +160 px/s across = (+5, -5) tiles/s');
  const back = groundToScreenVelocity(3, -2), fwd = screenToGroundVelocity(back.vsx, back.vsy);
  ok(near(fwd.vx, 3, 1e-9) && near(fwd.vy, -2, 1e-9), 'ground <-> screen velocity round trip');
  const slow = releaseVelocity(10, 0);
  ok(!slow.thrown && slow.vx === 0 && slow.vz === 0, `slow pointer (10 px/s) drops: ${JSON.stringify(slow)}`);
  const fast = releaseVelocity(5000, 0);
  ok(fast.thrown && near(fast.speed, HAND.throwMax, 1e-9) && near(Math.hypot(fast.vx, fast.vy), HAND.throwMax, 1e-9), `fast pointer is capped at ${HAND.throwMax} tiles/s`);
  ok(near(fast.vz, HAND.throwMax * HAND.loft, 1e-9), 'vertical launch speed = speed * loft');
  const g = groundToScreenVelocity(8 / HAND.throwGain, 0), mid = releaseVelocity(g.vsx, g.vsy);
  ok(near(mid.vx, 8, 1e-9) && near(mid.vy, 0, 1e-9), `gain applied: pointer at ${8 / HAND.throwGain} tiles/s launches at 8 (${mid.vx})`);
});

section('flight math vs closed form', () => {
  const g = HAND.gravity, flat = () => 2;
  for (const [vx, vy, vz, z0] of [[8, 0, 10, 5], [3, 4, 16, 3.5], [0, 12, 4, 2.5], [5, -5, 0, 6]]) {
    const b = { x: 10, y: 10, z: z0, vx, vy, vz };
    let apex = z0, contact = null, t = 0;
    for (let i = 0; i < 600 && !contact; i++) {
      contact = stepBody(b, 1 / 30, flat, g, null);
      apex = Math.max(apex, b.z);
      t += 1 / 30;
    }
    // the sampled apex can only miss the true top between samples; the closed form is the bound
    const wantApex = apexHeight(z0, vz, g), wantRange = flatRange(z0, 2, Math.hypot(vx, vy), vz, g);
    const range = Math.hypot(b.x - 10, b.y - 10);
    ok(contact && Math.abs(apex - wantApex) <= 0.05 * wantApex, `apex ${apex.toFixed(3)} within 5% of closed form ${wantApex.toFixed(3)} (v ${vx},${vy},${vz} from z ${z0})`);
    ok(contact && (wantRange === 0 ? range < 1e-6 : Math.abs(range - wantRange) <= 0.05 * wantRange), `range ${range.toFixed(3)} within 5% of closed form ${wantRange.toFixed(3)}`);
    ok(contact && b.z === 2, 'contact point sits on the terrain');
    const pred = predictLanding(10, 10, z0, vx, vy, vz, flat, g, null);
    ok(pred && near(Math.hypot(pred.x - 10, pred.y - 10), range, 1e-9), 'predictLanding matches the stepped flight');
  }
  // step size does not change the arc (exact constant-gravity update)
  const a = { x: 0, y: 0, z: 9, vx: 6, vy: 0, vz: 7 }, b = { ...a };
  for (let i = 0; i < 12; i++) stepBody(a, 1 / 30, () => -100, 36, null);
  for (let i = 0; i < 3; i++) stepBody(b, 4 / 30, () => -100, 36, null);
  ok(near(a.z, b.z, 1e-9) && near(a.x, b.x, 1e-9), `same arc at dt 1/30 and 4/30 (${a.z.toFixed(6)} vs ${b.z.toFixed(6)})`);
});

section('stroke reversal counting (pure)', () => {
  const run = (segments) => {
    const tr = createStrokeTracker({ within: HAND.strokeWindow, need: HAND.strokeReversals, minTravel: HAND.strokeMinTravel, fullSpeed: HAND.strokeFullSpeed });
    let t = 0, fired = 0, strength = null;
    for (const dir of segments) for (let i = 0; i < 3; i++) {
      t += 1 / 30;
      const r = tr.move(4 * dir, 0, t, true);
      if (r) { fired++; strength = r.strength; }
    }
    return { fired, strength };
  };
  ok(run([1, -1, 1]).fired === 0, '2 reversals: no stroke');
  const three = run([1, -1, 1, -1]);
  ok(three.fired === 1 && three.strength >= 0.2 && three.strength <= 1, `3 reversals: one stroke (strength ${three.strength})`);
  ok(run([1, -1, 1, -1, 1]).fired === 1, '4 reversals: still one stroke');
  ok(run([1, -1, 1, -1, 1, -1, 1]).fired === 2, '6 reversals: two strokes');
  // tremor: 1 px back-and-forth never counts
  const tr = createStrokeTracker({ need: 3, minTravel: 3 });
  let any = false;
  for (let i = 0; i < 40; i++) any ||= !!tr.move(i % 2 ? 1 : -1, 0, i / 30, true);
  ok(!any && tr.reversals === 0, '1 px tremor counts no reversals');
  // reversals spread over more than the window do not add up
  const slow = createStrokeTracker({ within: 1.2, need: 3, minTravel: 3 });
  let fired = false, t = 0;
  for (const dir of [1, -1, 1, -1]) for (let i = 0; i < 20; i++) { t += 1 / 30; fired ||= !!slow.move(dir, 0, t, true); }
  ok(!fired, '3 reversals spread over 2 s do not stroke');
});

section('grabbable rules', () => {
  ok(['villager', 'tree', 'rock', 'wood', 'grain', 'orb'].every((kind) => isGrabbable({ kind })), 'default grabbable kinds');
  ok(!isGrabbable({ kind: 'creature', grabbable: true }) && !isGrabbable({ kind: 'building', grabbable: true }), 'creature and buildings never grabbable, even when flagged');
  ok(!isGrabbable({ kind: 'villager', grabbable: false }), 'owner flag false wins');
  ok(!isGrabbable({ kind: 'post' }), 'unknown kinds are not grabbable');
});

// ------------------------------------------------------------------ in game
section('grab, carry, drop a rock', () => {
  const f = setup();
  const { world, s, step, sp, grab, game } = f;
  const rock = sp('rock', OX + 20.5, OY + 40.5, { sprite: getSprite('test-sphere', { ramp: 'rock', r: 3 }) });
  const n = f.log.length;
  grab(rock, 0.1);
  const hand = game.systems.hand;
  ok(hand.state.heldId === rock.id && rock.held === true, 'left press on the rock holds it');
  const g = f.since(n).find((e) => e.type === 'grab');
  ok(g && g.entityId === rock.id && g.kind === 'rock', `grab event ${JSON.stringify(g)}`);
  // carry: move the pointer 2 tiles; the rock follows with lag and hovers above the terrain
  const target = f.camera.worldToView(OX + 22.5, OY + 40.5, world.heightAt(OX + 22.5, OY + 40.5));
  s.move(target.sx, target.sy);
  step(1 / 30);
  const lagging = Math.hypot(rock.x - (OX + 22.5), rock.y - (OY + 40.5));
  step(0.8);
  ok(lagging > 0.3 && Math.hypot(rock.x - (OX + 22.5), rock.y - (OY + 40.5)) < 0.1, `carried rock lags (${lagging.toFixed(2)} tiles after one tick) then catches up`);
  ok(near(rock.z - world.heightAt(rock.x, rock.y), HAND.carryZ, 0.05), `carried rock hovers ${HAND.carryZ} above the terrain (${(rock.z - world.heightAt(rock.x, rock.y)).toFixed(2)})`);
  ok(hand.state.pose === 'hand-hold', `pose while carrying: ${hand.state.pose}`);
  ok(hand.state.z > rock.z, 'hand sits above the carried rock');
  // drop: release while still
  s.up(0);
  const rel = f.since(n).find((e) => e.type === 'release');
  ok(rel && rel.entityId === rock.id && rel.kind === 'rock' && rel.vx === 0 && rel.vy === 0 && rel.vz === 0, `still release drops: ${JSON.stringify(rel)}`);
  ok(rel && ['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => typeof rel[k] === 'number'), 'release carries x, y, z, vx, vy, vz');
  ok(f.since(n).some((e) => e.type === 'act' && e.verb === 'drop' && e.target === 'rock' && e.actor === 'player'), 'drop act emitted');
  step(1);
  const landed = f.since(n).filter((e) => e.type === 'landed');
  ok(landed.length === 1 && landed[0].entityId === rock.id && landed[0].speed > 0, `one landed event (${JSON.stringify(landed[0])})`);
  ok(onTerrain(world, rock) && !rock.held && !rock.airborne && Math.hypot(rock.x - (OX + 22.5), rock.y - (OY + 40.5)) < 0.15, `rock rests on the terrain under the drop point (${rock.x.toFixed(2)}, ${rock.y.toFixed(2)}, z ${rock.z.toFixed(3)})`);
});

section('throw a rock far, bounce and settle', () => {
  const f = setup();
  const { world, step, sp, grab, flick } = f;
  const rock = sp('rock', OX + 19.5, OY + 40.5, { sprite: getSprite('test-sphere', { ramp: 'rock', r: 3 }) });
  const n = f.log.length;
  grab(rock);
  flick(-1, 0.12, 12); // west over flat ground, away from the river and the sea
  const rel = f.since(n).find((e) => e.type === 'release');
  ok(rel && near(Math.hypot(rel.vx, rel.vy), 12, 0.05), `release speed ~12 tiles/s (${rel && Math.hypot(rel.vx, rel.vy).toFixed(2)})`);
  ok(rel && near(rel.vz, 12 * HAND.loft, 0.06), 'release vz = speed * loft');
  let apex = rock.z, maxShadowGap = 0;
  for (let i = 0; i < 90 && rock.airborne; i++) { step(1 / 30); apex = Math.max(apex, rock.z); maxShadowGap = Math.max(maxShadowGap, rock.z - world.heightAt(rock.x, rock.y)); }
  const landed = f.since(n).find((e) => e.type === 'landed');
  const dist = landed && Math.hypot(landed.x - rel.x, landed.y - rel.y);
  ok(landed && dist > 6, `thrown rock travels ${dist?.toFixed(2)} tiles (> 6) before landing`);
  ok(landed && near(landed.z, world.heightAt(landed.x, landed.y), 0.05), 'lands on the terrain height');
  ok(apex > rel.z + 1, `flies in an arc (apex ${apex.toFixed(2)} vs release z ${rel.z.toFixed(2)})`);
  ok(f.since(n).filter((e) => e.type === 'landed').length === 1, 'bounces do not emit extra landed events');
  ok(!rock.airborne && onTerrain(world, rock), `rock settles on the terrain (z ${rock.z.toFixed(3)} vs ${world.heightAt(rock.x, rock.y).toFixed(3)})`);
  ok(Math.hypot(rock.x - landed.x, rock.y - landed.y) > 0.2, `rock bounced on past its first contact (landed ${JSON.stringify(landed)}, rests at ${rock.x.toFixed(2)}, ${rock.y.toFixed(2)})`);
  ok(f.since(n).some((e) => e.type === 'act' && e.verb === 'throw' && e.target === 'rock'), 'throw act emitted');
});

section('villagers: hard throw kills, gentle drop does not', () => {
  const f = setup();
  const { world, step, sp, grab, flick, s } = f;
  const fig = getSprite('test-figure');
  const v1 = sp('villager', OX + 20.5, OY + 39.5, { hp: 1, sprite: fig, owner: 'rival' });
  let n = f.log.length;
  grab(v1);
  flick(1, 0.2, 14);
  step(2);
  const landed = f.since(n).find((e) => e.type === 'landed' && e.entityId === v1.id);
  ok(landed && landed.speed > HAND.lethalSpeed, `hard throw lands at ${landed?.speed.toFixed(2)} (> lethal ${HAND.lethalSpeed})`);
  ok(v1.hp === 0, `hard-thrown villager hp 0 (got ${v1.hp})`);
  const kill = f.since(n).find((e) => e.type === 'act' && e.weight === -0.6);
  ok(kill && kill.actor === 'player' && kill.verb === 'throw' && kill.target === 'villager' && typeof kill.x === 'number' && typeof kill.y === 'number', `kill act ${JSON.stringify(kill)}`);
  const acts = f.since(n).filter((e) => e.type === 'act');
  ok(kill?.owner === 'rival' && acts.length > 1 && acts.every((e) => e === kill || !('owner' in e)), `only the kill act names the victim's owner (${JSON.stringify(acts)})`);
  ok(world.get(v1.id) === v1, 'the hand leaves villager removal to the village');

  const v2 = sp('villager', OX + 21.5, OY + 41.5, { hp: 0.8, sprite: fig });
  n = f.log.length;
  grab(v2);
  s.up(0);
  step(1.5);
  const soft = f.since(n).find((e) => e.type === 'landed' && e.entityId === v2.id);
  ok(soft && soft.speed < HAND.lethalSpeed, `gentle drop lands at ${soft?.speed.toFixed(2)}`);
  ok(v2.hp === 0.8 && !f.since(n).some((e) => e.type === 'act' && e.weight === -0.6), 'gently dropped villager keeps its hp, no kill act');
  ok(onTerrain(world, v2) && !v2.airborne, 'dropped villager stands on the terrain');
});

// Round 46: a window blur, a lost capture or a cancelled pointer ends the press through
// input.cancel() (scripts/check-engine.mjs checks the DOM side). Before, it was an ordinary release
// with the speed of the last moves, so alt-tabbing out mid-throw threw the villager to its death.
section('a cancelled press mid-throw drops the villager, never throws it', () => {
  const f = setup();
  const { step, sp, grab, s, game } = f;
  const v = sp('villager', OX + 20.5, OY + 39.5, { hp: 1, sprite: getSprite('test-figure') });
  const n = f.log.length;
  grab(v);
  // the moves of the hard throw above (flick(1, 0.2, 14)), ended by a cancel instead of a release
  const k = 14 / HAND.throwGain / Math.hypot(1, 0.2), sv = groundToScreenVelocity(k, 0.2 * k), p = game.input.pointer;
  for (let i = 0; i < 4; i++) { s.move(p.sx + sv.vsx / 30, p.sy + sv.vsy / 30); step(1 / 30); }
  const would = releaseVelocity(p.vsx, p.vsy);
  s.cancel();
  step(2);
  const rel = f.since(n).find((e) => e.type === 'release' && e.entityId === v.id);
  const landed = f.since(n).find((e) => e.type === 'landed' && e.entityId === v.id);
  const act = f.since(n).find((e) => e.type === 'act' && e.target === 'villager');
  ok(would.thrown && rel && rel.vx === 0 && rel.vy === 0 && rel.vz === 0,
    `the cancel releases with no speed (a release here would throw at ${would.speed.toFixed(1)} tiles/s; released at ${rel ? Math.hypot(rel.vx, rel.vy).toFixed(1) : '-'})`);
  ok(landed && landed.speed < HAND.lethalSpeed && v.hp === 1 && act?.verb === 'drop',
    `the villager is dropped and lives (landed at ${landed?.speed.toFixed(2)}, hp ${v.hp}, act ${act?.verb})`);
});

section('lethal threshold edge', () => {
  const f = setup();
  const { world, game } = f;
  const g = HAND.gravity;
  for (const [factor, dies] of [[0.98, false], [1.02, true]]) {
    const v = world.spawn('villager', { x: OX + 21.5, y: OY + 40.5, hp: 1 });
    const ground = world.heightAt(v.x, v.y);
    const want = HAND.lethalSpeed * factor;
    world.move(v, v.x, v.y, ground + (want * want) / (2 * g)); // free fall reaches `want` at the ground
    const n = f.log.length;
    game.systems.hand.launch(v, 0, 0, 0);
    f.step(2);
    const l = f.since(n).find((e) => e.type === 'landed' && e.entityId === v.id);
    ok(l && near(l.speed, want, want * 0.005), `fall lands at ${l?.speed.toFixed(3)} ~ ${want.toFixed(3)}`);
    ok((v.hp === 0) === dies, `landing at ${factor} x lethal speed: ${dies ? 'dies' : 'survives'} (hp ${v.hp})`);
  }
});

section('throw a rock into the sea', () => {
  const f = setup();
  const { world, step, sp, grab, flick, game } = f;
  // the walkable tile nearest the village with open water 3 tiles off (the sea is far from the
  // village on the island now), with the camera on it
  const shore = (() => {
    const v = f.site, W = world.w;
    let best = null, bd = Infinity;
    for (let ty = 3; ty < world.h - 3; ty++) for (let tx = 3; tx < W - 3; tx++) {
      const g = world.ground[ty * W + tx];
      if (g < 2 || g > 4 || world.ground[ty * W + tx - 3] > HAND.waterGround) continue;
      const d = Math.hypot(tx - v.x, ty - v.y);
      if (d < bd) { bd = d; best = { x: tx + 0.5, y: ty + 0.5 }; }
    }
    return best;
  })();
  f.camera.centerOn(shore.x, shore.y, world.heightAt(shore.x, shore.y));
  const rock = sp('rock', shore.x, shore.y);
  grab(rock);
  // pick a direction whose landing is open water from anywhere along the flick
  const water = (p) => p && world.ground[Math.floor(p.y) * world.w + Math.floor(p.x)] <= HAND.waterGround;
  let dir = null;
  for (let k = 0; k < 32 && !dir; k++) {
    const a = Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 16);
    const dx = Math.cos(a), dy = Math.sin(a);
    const okAll = [0, 1, 2, 3].every((d) => {
      const x = rock.x + dx * d, y = rock.y + dy * d, z = world.heightAt(x, y) + HAND.carryZ;
      return water(predictLanding(x, y, z, dx * HAND.throwMax, dy * HAND.throwMax, HAND.throwMax * HAND.loft, world.heightAt, HAND.gravity, world));
    });
    if (okAll) dir = [dx, dy];
  }
  ok(dir, 'found a throw direction that lands in the sea');
  if (!dir) return;
  const n = f.log.length, fx0 = game.fx.live.length;
  flick(dir[0], dir[1], HAND.throwMax);
  for (let i = 0; i < 90 && rock.airborne; i++) step(1 / 30);
  const landed = f.since(n).find((e) => e.type === 'landed');
  ok(landed && landed.water === true, `landed in water (${JSON.stringify(landed)})`);
  ok(rock.sinking && game.fx.live.length > fx0, 'rock sinks with a splash effect');
  step(HAND.sinkTime + 0.1);
  ok(!world.get(rock.id), 'rock removed after sinking');
});

section('creature and buildings are never grabbed', () => {
  const f = setup();
  const { world, s, step, sp, grab, game } = f;
  const c = sp('creature', OX + 24.5, OY + 42.5);
  const b = sp('building', OX + 18.5, OY + 37.5, { hp: 1, grabbable: true, sprite: getSprite('test-box', { ramp: 'stone', h: 12 }) });
  const n = f.log.length;
  grab(c, 0.2);
  ok(game.systems.hand.state.heldId === null && !c.held, 'left press on the creature holds nothing');
  s.up(0);
  grab(b, 0.2);
  ok(game.systems.hand.state.heldId === null && !b.held, 'left press on a building holds nothing');
  s.up(0);
  step(0.1);
  ok(!f.since(n).some((e) => e.type === 'grab'), 'no grab event');
});

section('rock thrown into a building damages it', () => {
  const f = setup();
  const { world, step, sp, game } = f;
  const b = sp('building', OX + 24.5, OY + 40.5, { hp: 1, r: 1 });
  const rock = sp('rock', OX + 20.5, OY + 40.5);
  world.move(rock, rock.x, rock.y, world.heightAt(rock.x, rock.y) + 1.5);
  game.systems.hand.launch(rock, 14, 0, 3);
  step(2);
  ok(b.hp < 1 && b.hp >= 0, `building hp after a fast rock: ${b.hp.toFixed(2)}`);
  const b2 = sp('building', OX + 30.5, OY + 44.5, { hp: 1, r: 1 });
  const pebble = sp('rock', OX + 30.5, OY + 43.2);
  world.move(pebble, pebble.x, pebble.y, world.heightAt(pebble.x, pebble.y) + 0.2);
  game.systems.hand.launch(pebble, 0, 0.5, 0);
  step(1);
  ok(b2.hp === 1, 'a slow rock does no damage');
});

section('trees uproot, orbs carry their miracle', () => {
  const f = setup();
  const { sp, grab, s, step, game, moveTo, middle } = f;
  const tree = sp('tree', OX + 22.5, OY + 38.5, { sprite: getSprite('test-tree') });
  // a press on a tree that moves pulls it up; one held still draws its wood (bulk section)
  const pull = (e) => { const q = middle(e); moveTo(q); s.down(0); s.move(q.sx + 4, q.sy); step(0.2); };
  let n = f.log.length;
  s.move(0, 0);
  moveTo(middle(tree)); s.down(0); step(HAND.treeDrawDelay / 2); s.up(0); step(1 / 30);
  ok(!tree.held && !tree.uprooted && f.since(n).length === 0, 'a short click on a tree does nothing');
  pull(tree);
  const up = f.since(n).find((e) => e.type === 'act' && e.verb === 'uproot');
  ok(up && up.target === 'tree' && up.actor === 'player' && typeof up.weight === 'number', `grabbing a tree uproots it: ${JSON.stringify(up)}`);
  ok(tree.uprooted === true, 'tree marked uprooted');
  s.up(0);
  step(1);
  pull(tree);
  ok(f.since(n).filter((e) => e.type === 'act' && e.verb === 'uproot').length === 1, 'a tree uproots once');
  s.up(0);
  step(1);
  const orb = sp('orb', OX + 19.5, OY + 41.5, { miracle: 'rain' });
  n = f.log.length;
  grab(orb, 0.2);
  s.up(0);
  ok(f.game.systems.hand.state.stowed && f.game.systems.hand.state.held.length === 1, 'a click on an orb only picks it up: it never goes off where it stood');
  s.down(0); s.up(0);
  const rel = f.since(n).find((e) => e.type === 'release');
  ok(rel && rel.kind === 'orb' && rel.miracle === 'rain', `orb release carries kind and miracle: ${JSON.stringify(rel)}`);
  ok(!f.since(n).some((e) => e.type === 'act'), 'orb release emits no act (miracles reports the cast)');
  step(1);
  ok(f.since(n).some((e) => e.type === 'landed' && e.entityId === orb.id), 'orb lands');
  ok(game.systems.hand.state.flights.size === 0, 'no flights left');
});

// The miracles testbed flies its orbs with a stand-in that moves the orb exactly onto the landing
// point, so it can't see where the real hand leaves the entity when `landed` fires. Here the real
// hand throws the real pedestal orbs (village set up, temple and orbs where the game puts them) and
// the cast must land on the reported landing point. Before round 44 the hand emitted `landed` with
// the entity still at its last tick position, up to 0.4 tiles short.
section('thrown pedestal orbs cast where they land', () => {
  const f = setup();
  const { game, world, camera, s, step, middle, moveTo, flick, since } = f;
  game.systems.village.setup();
  game.state.power = 1000;
  step(0.2);
  const ts = world.sites.temple;
  camera.centerOn(ts.x, ts.y, world.heightAt(ts.x, ts.y));
  step(1 / 30);
  const casts = [];
  game.events.on('miracle-cast', (e) => casts.push(e));
  // landed listeners read the entity (the orbs cast where the orb is; the village reads the landed
  // villager): it must already sit on the reported contact point. The orbs' own listener removes the
  // orb before a listener added here runs, so a thrown rock checks this.
  const seen = [];
  game.events.on('landed', (e) => { const o = world.get(e.entityId); if (o) seen.push({ ...e, ex: o.x, ey: o.y, ez: o.z }); });
  const rock = world.spawn('rock', { x: OX + 20.5, y: OY + 40.5 });
  world.move(rock, rock.x, rock.y, world.heightAt(rock.x, rock.y) + 1.5);
  game.systems.hand.launch(rock, 14, 0, 14);
  step(2);
  const at = seen.find((e) => e.entityId === rock.id);
  ok(at && at.ex === at.x && at.ey === at.y && at.ez === at.z,
    `a thrown rock sits on the landing point when landed fires (entity ${at && [at.ex.toFixed(3), at.ey.toFixed(3), at.ez.toFixed(3)]}, landed ${at && [at.x.toFixed(3), at.y.toFixed(3), at.z.toFixed(3)]})`);
  const dirs = { rain: [1, 0.3], heal: [0.3, 1], fire: [1, 1], lightning: [0.6, 1] };
  for (const [miracle, [dx, dy]] of Object.entries(dirs)) {
    const id = game.systems.miracles.orbs.orbOn(miracle);
    const orb = id !== null && world.get(id);
    if (!ok(orb, `${miracle}: a pedestal orb is waiting`)) continue;
    moveTo(middle(orb));
    s.down(0);
    step(0.3);
    if (!ok(game.systems.hand.state.heldId === id, `${miracle}: the hand grabs the pedestal orb`)) { s.up(0); step(1); continue; }
    const n = f.log.length, c0 = casts.length;
    flick(dx, dy, 12);
    const rel = since(n).find((e) => e.type === 'release' && e.entityId === id);
    ok(rel && Math.hypot(rel.vx, rel.vy) > 6, `${miracle}: thrown, not dropped (${rel && Math.hypot(rel.vx, rel.vy).toFixed(2)} tiles/s)`);
    step(2);
    const land = since(n).find((e) => e.type === 'landed' && e.entityId === id), cast = casts.slice(c0).find((e) => e.miracle === miracle);
    ok(land && cast && near(cast.x, land.x, 1e-9) && near(cast.y, land.y, 1e-9),
      `${miracle}: cast point equals the landing point (landed ${land && [land.x.toFixed(3), land.y.toFixed(3)]}, cast ${cast && [cast.x.toFixed(3), cast.y.toFixed(3)]})`);
    ok(!world.get(id), `${miracle}: the orb is gone after its cast`);
    step(5); // pedestal respawn
  }
});

section('catch a flying rock', () => {
  const f = setup();
  const { world, sp, game, moveTo, s, step, middle } = f;
  const rock = sp('rock', OX + 20.5, OY + 40.5, { sprite: getSprite('test-sphere', { ramp: 'rock', r: 3 }) });
  world.move(rock, rock.x, rock.y, world.heightAt(rock.x, rock.y) + 6);
  game.systems.hand.launch(rock, 0, 0, 0);
  step(1 / 30);
  moveTo(middle(rock));
  s.down(0);
  ok(game.systems.hand.state.heldId === rock.id && !rock.airborne && game.systems.hand.state.flights.size === 0, 'pressing on an airborne rock catches it');
  s.up(0);
  step(1);
});

section('stroke, slap, select and tether', () => {
  const f = setup();
  const { world, s, step, sp, moveTo, middle, game } = f;
  const c = sp('creature', OX + 24.5, OY + 42.5);
  const hand = game.systems.hand;
  const rub = (segments) => {
    const n = f.log.length;
    moveTo(middle(c));
    s.down(0);
    step(1 / 30);
    const p = game.input.pointer;
    for (const dir of segments) for (let i = 0; i < 3; i++) { s.move(p.sx + 4 * dir, p.sy); step(1 / 30); }
    const pose = hand.state.pose;
    s.up(0);
    step(0.6);
    return { strokes: f.since(n).filter((e) => e.type === 'stroke'), pose };
  };
  ok(rub([1]).strokes.length === 1, 'one short move with the button down on the creature is already a stroke');
  ok(rub([]).strokes.length === 0, 'a press without a move is none');
  game.state.selectedCreature = null;
  { // beside him: his box is 40 px wide, so 25 px off is 5 px (15 on screen) past his side
    const n = f.log.length, m = middle(c), q = { sx: m.sx + 25, sy: m.sy };
    moveTo(q);
    ok(hand.target === c, 'a few px beside the creature he is what a press takes');
    s.down(0); for (let i = 0; i < 4; i++) { s.move(q.sx + 3 * i, q.sy); step(1 / 30); } s.up(0); step(0.6);
    ok(f.since(n).filter((e) => e.type === 'stroke').length === 1, 'and a rub that starts there counts');
    moveTo({ sx: m.sx + 40, sy: m.sy });
    ok(hand.target !== c, 'farther off he is not');
  }
  const three = rub([1, -1, 1, -1]);
  ok(three.strokes.length === 1 && three.strokes[0].creatureId === c.id && three.strokes[0].strength >= 0.2 && three.strokes[0].strength <= 1, `3 reversals: one stroke ${JSON.stringify(three.strokes[0])}`);
  ok(three.pose === 'hand-stroke', `pose while stroking: ${three.pose}`);
  ok(rub([1, -1, 1, -1, 1]).strokes.length === 1, '4 reversals: one stroke');
  ok(game.state.selectedCreature === null, 'stroking does not select the creature');
  // a rub away from the creature strokes nothing
  const away = f.log.length;
  moveTo(f.camera.worldToView(OX + 16.5, OY + 40.5, world.heightAt(OX + 16.5, OY + 40.5)));
  s.down(0);
  const p = game.input.pointer;
  for (const dir of [1, -1, 1, -1, 1]) for (let i = 0; i < 3; i++) { s.move(p.sx + 4 * dir, p.sy); step(1 / 30); }
  s.up(0);
  ok(!f.since(away).some((e) => e.type === 'stroke'), 'rubbing empty ground strokes nothing');

  // slap
  let n = f.log.length;
  moveTo(middle(c));
  s.down(2); s.up(2);
  const slap = f.since(n).filter((e) => e.type === 'slap');
  ok(slap.length === 1 && slap[0].creatureId === c.id && slap[0].strength === 1, `right click on the creature slaps: ${JSON.stringify(slap[0])}`);
  step(1 / 30);
  ok(hand.state.pose === 'hand-slap', `slap pose: ${hand.state.pose}`);
  step(0.5);

  // right click on ground without a selection does nothing
  n = f.log.length;
  moveTo(f.camera.worldToView(OX + 20.5, OY + 44.5, world.heightAt(OX + 20.5, OY + 44.5)));
  s.down(2); s.up(2);
  ok(!f.since(n).some((e) => e.type === 'tether'), 'no tether without a selected creature');

  // select with a click, then right click the ground
  moveTo(middle(c));
  s.down(0); s.up(0);
  ok(game.state.selectedCreature === c.id, 'left click on the creature selects it');
  step(1 / 30);
  ok(hand.state.pose === 'hand-point', `pose while a creature is selected: ${hand.state.pose}`);
  const gx = OX + 19.5, gy = OY + 44.5;
  moveTo(f.camera.worldToView(gx, gy, world.heightAt(gx, gy)));
  n = f.log.length;
  s.down(2); s.up(2);
  const tether = f.since(n).filter((e) => e.type === 'tether');
  ok(tether.length === 1 && tether[0].creatureId === c.id && Math.hypot(tether[0].x - gx, tether[0].y - gy) < 0.5, `tether to the ground point: ${JSON.stringify(tether[0])}`);
  ok(game.state.selectedCreature === null, 'tether clears the selection');
  // right click on the creature while selected still slaps, and keeps the selection
  moveTo(middle(c));
  s.down(0); s.up(0);
  n = f.log.length;
  s.down(2); s.up(2);
  ok(f.since(n).some((e) => e.type === 'slap') && !f.since(n).some((e) => e.type === 'tether'), 'right click on the selected creature slaps, no tether');
  // a click on empty ground clears the selection
  moveTo(f.camera.worldToView(gx, gy, world.heightAt(gx, gy)));
  s.down(0); s.up(0);
  ok(game.state.selectedCreature === null, 'left click on the ground clears the selection');
});

section('front-most pick wins', () => {
  const f = setup();
  const { world, sp, moveTo, s, game } = f;
  const fig = getSprite('test-figure');
  const back = sp('villager', OX + 20.5, OY + 40.5, { sprite: fig });
  const front = sp('villager', OX + 20.9, OY + 40.9, { sprite: fig }); // larger x + y: drawn later, in front
  const v = f.camera.worldToView(front.x, front.y, front.z);
  moveTo({ sx: v.sx, sy: v.sy - 6 });
  s.down(0);
  ok(game.systems.hand.state.heldId === front.id, `overlapping villagers: the front one is grabbed (${game.systems.hand.state.heldId} vs front ${front.id}, back ${back.id})`);
  s.up(0);
});

section('game.state.uiCapture blocks new grabs, strokes, slaps and tethers, never a release', () => {
  const f = setup();
  const { s, step, sp, grab, moveTo, middle, game } = f;
  const hand = game.systems.hand;
  const rock = sp('rock', OX + 20.5, OY + 40.5, { sprite: getSprite('test-sphere', { ramp: 'rock', r: 3 }) });
  const c = sp('creature', OX + 24.5, OY + 42.5);
  const seen = (n, type) => f.since(n).filter((e) => e.type === type);
  // captured: press on the rock grabs nothing, a right click slaps nothing, a rub strokes nothing
  game.state.uiCapture = true;
  let n = f.log.length;
  grab(rock, 0.1);
  ok(hand.state.heldId === null && !rock.held && seen(n, 'grab').length === 0, `captured: left press on the rock grabs nothing (held ${hand.state.heldId})`);
  s.up(0);
  moveTo(middle(c));
  s.down(2); s.up(2);
  s.down(0);
  const p = game.input.pointer;
  for (const dir of [1, -1, 1, -1, 1]) for (let i = 0; i < 3; i++) { s.move(p.sx + 4 * dir, p.sy); step(1 / 30); }
  s.up(0);
  ok(seen(n, 'slap').length === 0 && seen(n, 'stroke').length === 0 && game.state.selectedCreature === null, 'captured: no slap, stroke or selection on the creature');
  // released: the same press grabs; capture switched on while holding still lets the rock go
  game.state.uiCapture = false;
  n = f.log.length;
  grab(rock, 0.1);
  ok(hand.state.heldId === rock.id && seen(n, 'grab').length === 1, 'capture off: the same press grabs the rock');
  game.state.uiCapture = true;
  s.up(0);
  ok(hand.state.heldId === null && !rock.held && seen(n, 'release').length === 1, 'captured while holding: the release still happens');
  game.state.uiCapture = false;
  // select, then capture: the right click on the ground sends no tether
  moveTo(middle(c));
  s.down(0); s.up(0);
  game.state.uiCapture = true;
  n = f.log.length;
  moveTo(f.camera.worldToView(OX + 19.5, OY + 44.5, f.world.heightAt(OX + 19.5, OY + 44.5)));
  s.down(2); s.up(2);
  ok(game.state.selectedCreature === c.id && seen(n, 'tether').length === 0, 'captured: a right click on the ground sends no tether');
  game.state.uiCapture = null; // hand it back to the ui system
});

// The hand in bulk on the real island with both villages set up: draw grain from a field and drop
// it on the store; draw a standing tree's wood; take wood out of the store (its right third), drop
// some on a blueprint and pour the rest in (god-building at godBuildFactor x the cost); multi
// pick-up of villagers (all set down together) and of trees (dropped on the
// store at once); never two rocks; shaking empties the hand. Step 3: the store's thirds draw ore,
// grain and wood; an ore rock drains or goes in whole; a store at its cap takes only what fits.
section('the hand in bulk', () => {
  const f = setup();
  const { game, world, camera, s, step, sp, middle, moveTo } = f;
  const vs = game.systems.village;
  vs.setup();
  const hs = game.systems.hand, H = hs.state;
  const own = (type) => world.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === type && b.stage === 'done');
  const at = (x, y) => { const v = camera.worldToView(x, y, world.heightAt(x, y)); return { sx: v.sx, sy: v.sy }; };
  const over = (b) => at(b.x, b.y);
  const field = own('field'), store = own('store'), pile = store;
  // The store's thirds as the hand reads them (storeKindAt): left ore, middle grain, right wood.
  const third = (b, k) => { const o = over(b); return { sx: o.sx + 20 * k, sy: o.sy }; };
  const woodSide = (b) => third(b, 1), oreSide = (b) => third(b, -1);
  game.settings.set('edgePan', false); // a tree near the edge of the view must not slide it away
  camera.centerOn(store.x, store.y, world.heightAt(store.x, store.y));
  step(1 / 30);
  const seen = { shake: [], pour: [] };
  game.events.on('shake', (e) => seen.shake.push(e));
  game.events.on('pour', (e) => seen.pour.push(e));

  // grain: hold on a ripe field, carry to the store, let go
  field.growth = 1;
  // a click on the field takes nothing (drawing starts after drawDelay)
  moveTo(over(field)); s.down(0); s.up(0); step(1 / 30);
  ok(!H.held.length && field.growth === 1 && !world.query({ kind: 'grain' }).some((e) => e.madeBy === 'hand'), 'a click on a field draws nothing');
  s.down(0); step(HAND.drawDelay + 0.3);
  const early = H.load?.amount ?? 0;
  step(0.4);
  const grain = H.load;
  // the rate grows while the button is held: the second window draws faster than the first
  const r1 = early / 0.3, r2 = ((grain?.amount ?? 0) - early) / 0.4;
  ok(grain && grain.kind === 'grain' && early > 0 && r2 > 1.3 * r1, `holding on a field draws grain, faster the longer it is held (${r1.toFixed(0)}/s in the first 0.3 s, ${r2.toFixed(0)}/s in the next 0.4 s)`);
  // the field keeps growing while it is drawn from (by under 0.04 in 0.8 s, tended)
  ok(grain && field.growth >= 1 - grain.amount / VILLAGE.fieldYield && field.growth < 1 - grain.amount / VILLAGE.fieldYield + 0.04, `the field's crop falls by what was drawn (growth ${field.growth.toFixed(3)} after ${grain?.amount} drawn)`);
  const g0 = store.grain;
  moveTo(over(store)); step(0.2);
  ok(H.load?.amount === grain?.amount, 'passing over the store with a field\'s grain takes none out of it');
  s.up(0); step(1 / 30);
  ok(store.grain === g0 + grain.amount && !H.held.length && !world.query({ kind: 'grain' }).some((e) => e.madeBy === 'hand'),
    `dropped on the store, the grain goes into stock (${g0} -> ${store.grain})`);

  // a standing tree held still: its wood drains into the hand and the tree is gone when empty
  const tree = world.query({ kind: 'tree' }).filter((t) => !t.held).sort((a, b) => Math.hypot(a.x - store.x, a.y - store.y) - Math.hypot(b.x - store.x, b.y - store.y))[0];
  const want = woodIn(tree);
  let n = f.log.length;
  moveTo(middle(tree)); s.down(0);
  for (let i = 0; i < 200 && world.get(tree.id); i++) step(1 / 30);
  ok(!world.get(tree.id) && H.load?.kind === 'wood' && H.load.amount === want && !tree.held,
    `a press held still on a tree draws its ${want} wood and the tree is gone (hand ${H.load?.amount})`);
  ok(f.since(n).some((e) => e.type === 'act' && e.verb === 'uproot'), 'draining a tree uproots it (act)');
  const w0 = pile.wood;
  moveTo(over(pile)); step(0.2); s.up(0); step(1 / 30);
  ok(pile.wood === w0 + want && !H.held.length, `the wood dropped on the store goes into stock (${w0} -> ${pile.wood})`);
  // a tree pulled up, set down, then drained: one uproot act in all (grab() counts it, the drain not again)
  // a tree with no other within 6 tiles, so the drag below sweeps up no second one
  const alone = (t) => !world.query({ kind: 'tree', x: t.x, y: t.y, r: 6 }).some((o) => o !== t);
  const lying = world.query({ kind: 'tree' }).filter((t) => !t.held && alone(t)).sort((a, b) => Math.hypot(a.x - store.x, a.y - store.y) - Math.hypot(b.x - store.x, b.y - store.y))[0];
  n = f.log.length;
  const lq = middle(lying);
  moveTo(lq); s.down(0); s.move(lq.sx + 4, lq.sy); step(0.2);
  const pulled = lying.held && lying.uprooted;
  for (let i = 0; i < 20; i++) { s.move(lq.sx + 4 + i, lq.sy + 30 + i * 2); step(1 / 30); }
  step(0.5); s.up(0); step(1.5);
  moveTo(middle(lying)); s.down(0);
  for (let i = 0; i < 200 && world.get(lying.id); i++) step(1 / 30);
  ok(pulled && !world.get(lying.id) && H.load?.kind === 'wood', `a tree pulled up and set down drains like a standing one (pulled ${pulled}, hand ${H.load?.amount})`);
  const ups = f.since(n).filter((e) => e.type === 'act' && e.verb === 'uproot').length;
  ok(ups === 1, `pulling a tree up and then draining it acts one uproot, not two (${ups})`);
  moveTo(over(pile)); step(0.2); s.up(0); step(1 / 30);

  // the store's wood: take wood out, drop part on a blueprint, pour the rest in
  pile.wood = 5000;
  const spot = (() => {
    for (let r = 3; r < 9; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const tx = Math.floor(store.x) + dx, ty = Math.floor(store.y) + dy;
      if (vs.validate('house', tx, ty).ok) return [tx, ty];
    }
    return null;
  })();
  const site = world.get(vs.placeBlueprint('house', spot[0], spot[1]));
  const cost = site.woodCost;
  moveTo(woodSide(pile)); s.down(0);
  for (let i = 0; i < 300 && (H.load?.amount ?? 0) < 100; i++) step(1 / 30);
  const taken = H.load?.amount ?? 0;
  ok(taken >= 100 && pile.wood === 5000 - taken && H.load?.kind === 'wood', `holding on the store's log stack takes wood out (${taken}, store ${pile.wood})`);
  moveTo(over(site)); step(HAND.pourDelay / 2); s.up(0); step(1 / 30);
  ok(site.woodHave === Math.min(cost, taken) && site.stage === 'blueprint' && site.progress === 0, `dropped on a blueprint, the wood pays in at cost (woodHave ${site.woodHave} of ${cost})`);
  const before = { have: site.woodHave, god: vs.stats().player.godWood };
  moveTo(woodSide(pile)); s.down(0);
  for (let i = 0; i < 400 && (H.load?.amount ?? 0) < 2 * cost; i++) step(1 / 30);
  moveTo(over(site));
  step(HAND.pourDelay / 2);
  ok(site.woodHave === before.have && !seen.pour.length, 'passing over a site does not pour (the hand must stay over it)');
  const carried = H.load?.amount ?? 0;
  // The village's villagers stand still while the hand pours: a builder hauling a load into the site
  // mid-pour changes what god-building needs (step 3 moved the store; on seed 1 one brought 99 wood).
  const frozen = world.query({ kind: 'villager' });
  for (const v of frozen) { v.path = null; v.work = null; v.wait = 60; }
  for (let i = 0; i < 300 && site.stage !== 'done'; i++) step(1 / 30);
  for (const v of frozen) v.wait = 0;
  const god = vs.stats().player.godWood - before.god;
  const left = H.load?.amount ?? 0;
  ok(site.stage === 'done' && seen.pour.length > 0, `held over the blueprint, the wood pours in and god-builds it (${site.stage})`);
  const expect = (cost - before.have) + cost * (VILLAGE.godBuildFactor - 1);
  ok(Math.abs(god - expect) <= 1 && carried - left === god, `god-building used ${god} wood for the ${cost - before.have} the site still lacked (expected ${expect}: more than builders use); the hand kept ${left}`);
  s.up(0); step(1 / 30);
  if (H.held.length) hs.shake();

  // multi pick-up: villagers the hand rests on join in; one only passed over does not; letting go sets all down
  const fig = getSprite('test-figure');
  const vx = store.x + 3, vy = store.y + 3;
  const group = [0, 1, 2].map((i) => sp('villager', vx + i * 0.8, vy, { hp: 1, sprite: fig, grabbable: true, owner: 'player' }));
  step(1 / 30);
  for (const v of group) Object.assign(v, { path: null, work: null, plan: null, wait: 60 }); // they have a will of their own otherwise
  for (const v of group) world.move(v, vx + group.indexOf(v) * 0.8, vy, world.heightAt(vx + group.indexOf(v) * 0.8, vy));
  moveTo(middle(group[0])); s.down(0); step(1 / 30);
  for (const v of group.slice(1)) { moveTo(middle(v)); step(1 / 30); }
  ok(H.held.length === 1, `one only passed over stays where it is (${H.held.length})`);
  for (const v of group.slice(1)) { moveTo(middle(v)); step(HAND.sweepRest + 0.05); }
  ok(H.held.length === 3 && group.every((v) => v.held), `sweeping across villagers holds all three (${H.held.length})`);
  step(0.2); // the hand comes to rest: a slow release
  s.up(0); step(1 / 30);
  ok(!H.held.length && !H.stowed && group.every((v) => !v.held && v.hp === 1), 'let go slowly, all of them are set down');
  step(1);
  // a flick throws a whole group; a press on two overlapping villagers takes only the front one
  for (const [i, v] of group.entries()) { v.path = null; v.work = null; v.wait = 5; world.move(v, vx + i * 0.8, vy, world.heightAt(vx + i * 0.8, vy)); }
  step(1 / 30);
  moveTo(middle(group[0])); s.down(0); step(1 / 30);
  for (const v of group.slice(1)) { moveTo(middle(v)); step(HAND.sweepRest + 0.05); }
  const nGroup = H.held.length;
  f.flick(1, 0, 10);
  step(1 / 30);
  ok(nGroup === 3 && !H.held.length && group.every((v) => !v.held && v.airborne), `a flick throws the whole group (${nGroup} held, then ${H.held.length}; airborne ${group.filter((v) => v.airborne).length})`);
  step(2);
  // a fresh pair: whether the thrown group survives its landing depends on the ground it lands on
  const pair = [0, 1].map(() => sp('villager', vx, vy, { hp: 1, sprite: fig, grabbable: true, owner: 'player' }));
  step(1 / 30);
  for (const v of pair) { v.path = null; v.work = null; v.wait = 5; world.move(v, vx, vy, world.heightAt(vx, vy)); }
  moveTo(middle(pair[0])); s.down(0); step(0.2);
  ok(H.held.length === 1, `a press on two villagers standing on one spot holds one (${H.held.length})`);
  step(0.2); s.up(0); step(1);

  // multi pick-up of trees, let go over the store: all their wood goes in at once. Villagers stand
  // still meanwhile: since step 3 the store also takes the foresters' loads, which would land in
  // the same window.
  const still = world.query({ kind: 'villager' });
  for (const v of still) { v.path = null; v.work = null; v.wait = 60; }
  const trees = [0, 1, 2].map((i) => sp('tree', store.x - 3 + i * 0.9, store.y - 3, { sprite: getSprite('test-tree'), species: 'broad', growth: 1, grabbable: true }));
  step(1 / 30);
  const woods = trees.reduce((a, t) => a + woodIn(t), 0);
  const p0 = pile.wood;
  const q0 = middle(trees[0]);
  moveTo(q0); s.down(0); s.move(q0.sx + 4, q0.sy); step(1 / 30);
  for (const t of trees.slice(1)) { moveTo(middle(t)); step(1 / 30); }
  ok(H.held.length === 3 && H.load?.amount === woods, `sweeping across trees holds three with ${woods} wood (${H.held.length}, ${H.load?.amount})`);
  moveTo(over(pile)); step(0.3); s.up(0); step(1 / 30);
  ok(pile.wood === p0 + woods && trees.every((t) => !world.get(t.id)) && !H.held.length, `trees let go over the store go in together (${p0} -> ${pile.wood}, want +${woods}; left ${trees.filter((t) => world.get(t.id)).length}, held ${H.held.length})`);
  for (const v of still) v.wait = 0;

  // Step 3. The store's thirds: a press held on the middle draws grain, on the left third ore.
  // Villagers are made ungrabbable meanwhile, so one standing by the store is not picked instead, and
  // stand still, so no farmer brings a harvest into the count.
  for (const v of world.query({ kind: 'villager' })) { v.grabbable = false; v.path = null; v.work = null; v.wait = 60; }
  VILLAGE.familyEvery.player = Infinity; // a birth would take grain out of the count
  store.grain = 1000; store.ore = 1000;
  for (const [pt, kind] of [[over(store), 'grain'], [oreSide(store), 'ore']]) {
    const before = store[kind];
    moveTo(pt); s.down(0);
    for (let i = 0; i < 300 && (H.load?.amount ?? 0) < 100; i++) step(1 / 30);
    const got = H.load?.amount ?? 0;
    ok(H.load?.kind === kind && got >= 100 && store[kind] === before - got, `a press held on the store's ${kind === 'ore' ? 'left third' : 'middle'} draws ${kind} (${H.load?.kind} ${got}, store ${before} -> ${store[kind]})`);
    moveTo(over(store)); step(0.2); s.up(0); step(1 / 30);
    ok(!H.held.length && store[kind] === before, `dropped back on the store, the ${kind} goes back in (${store[kind]})`);
  }
  for (const v of world.query({ kind: 'villager' })) { v.path = null; v.work = null; v.wait = 60; } // no miner brings a load meanwhile
  // An ore rock: a press held still drains its ore; one pulled up and dropped on the store goes in whole.
  const oreRocks = [0, 1].map((i) => sp('rock', store.x + 1 + i * 3, store.y + 4, { sprite: getSprite('test-sphere', { ramp: 'rock', r: 3 }), size: 2, ore: true, grabbable: true, hp: 1 }));
  step(1 / 30);
  const oreA = oreIn(oreRocks[0]);
  moveTo(middle(oreRocks[0])); s.down(0);
  for (let i = 0; i < 200 && world.get(oreRocks[0].id); i++) step(1 / 30);
  ok(!world.get(oreRocks[0].id) && H.load?.kind === 'ore' && H.load.amount === oreA, `a press held still on an ore rock draws its ${oreA} ore and the rock is gone (hand ${H.load?.kind} ${H.load?.amount})`);
  const o0 = store.ore;
  moveTo(over(store)); step(0.2); s.up(0); step(1 / 30);
  ok(store.ore === o0 + oreA && !H.held.length, `the ore dropped on the store goes into stock (${o0} -> ${store.ore})`);
  const oreB = oreIn(oreRocks[1]), q1 = middle(oreRocks[1]);
  moveTo(q1); s.down(0); s.move(q1.sx + 4, q1.sy); step(0.2);
  const lifted = oreRocks[1].held;
  moveTo(over(store)); step(0.3); s.up(0); step(1 / 30);
  ok(lifted && !world.get(oreRocks[1].id) && store.ore === o0 + oreA + oreB, `an ore rock picked up and dropped on the store puts its ${oreB} ore in and is gone (lifted ${lifted}, store ${store.ore})`);
  // A store at its cap takes only what fits; the rest is left as a pile.
  store.wood = VILLAGE.storeCap - 50;
  const capPile = sp('wood', store.x + 3, store.y + 3, { amount: 200, grabbable: true, sprite: getSprite('wood') });
  step(1 / 30);
  moveTo(middle(capPile)); s.down(0); step(0.1);
  const gotPile = capPile.held;
  moveTo(over(store)); step(0.3); s.up(0); step(1 / 30);
  ok(gotPile && store.wood === VILLAGE.storeCap && world.get(capPile.id) && capPile.amount === 150, `a store 50 short of its cap takes 50 of 200 wood, 150 stay as a pile (store ${store.wood}, pile ${world.get(capPile.id) ? capPile.amount : 'gone'})`);
  ok(vs.sim.handSink(store, 'wood') === null && vs.sim.handSink(store, 'grain') === 'store', 'a store full of wood takes no more wood, still takes grain');
  world.remove(capPile.id);
  store.wood = 5000;

  // never rocks: a second rock is not swept up. Villagers are made ungrabbable meanwhile, so one
  // walking past is not picked in front of a rock.
  const people = world.query({ kind: 'villager' });
  for (const v of people) v.grabbable = false;
  const rocks = [0, 1].map((i) => sp('rock', vx + i * 0.8, vy + 1.5, { sprite: getSprite('test-sphere', { ramp: 'rock', r: 3 }) }));
  moveTo(middle(rocks[0])); s.down(0); step(1 / 30);
  moveTo(middle(rocks[1])); step(1 / 30);
  ok(H.held.length === 1 && !rocks[1].held, `rocks are never swept up together (${H.held.length}: ${H.held.map((id) => world.get(id)?.kind)})`);
  s.up(0); step(1);
  world.move(rocks[0], vx - 5, vy + 5, world.heightAt(vx - 5, vy + 5)); // it was set down on the other one

  // shake: fast side-to-side while holding empties the hand
  const v2 = rocks[1];
  moveTo(middle(v2)); s.down(0); step(1 / 30);
  ok(H.heldId === v2.id, `holding a rock before the shake (${H.held.map((id) => world.get(id)?.kind)})`);
  const p = game.input.pointer;
  for (let i = 0; i < 12 && H.held.length; i++) { s.move(p.sx + (i % 2 ? -40 : 40), p.sy); step(1 / 30); }
  ok(!H.held.length && seen.shake.length === 1 && !v2.held, `shaking empties the hand (${seen.shake.length} shake)`);
  s.up(0); step(1 / 30);
  ok(!H.held.length, 'letting go after a shake drops nothing more');
  // a slow back-and-forth keeps what is held
  moveTo(middle(rocks[0])); s.down(0); step(1 / 30);
  for (let i = 0; i < 30; i++) { s.move(p.sx + (i % 2 ? -14 : 14), p.sy); step(2 / 30); } // 14 px moves at 210 px/s
  ok(H.heldId === rocks[0].id && seen.shake.length === 1, `a slow wiggle does not shake (held ${H.held.length}, ${seen.shake.length} shake)`);
  s.up(0); step(1);
  // shaken mid-draw with the button still down: the hand stays empty
  field.growth = 1;
  for (const v of people) if (v.job === 'farmer') { v.path = null; v.work = null; v.wait = 5; world.move(v, store.x + 6, store.y + 6, world.heightAt(store.x + 6, store.y + 6)); }
  moveTo(over(field)); s.down(0); step(HAND.drawDelay + 0.4);
  const drew = H.load?.amount ?? 0;
  for (let i = 0; i < 12 && H.held.length; i++) { s.move(p.sx + (i % 2 ? -40 : 40), p.sy); step(1 / 30); }
  const g1 = f.log.length;
  step(1);
  ok(drew > 0 && !H.held.length && !f.since(g1).some((e) => e.type === 'grab'), `shaken mid-draw, the hand stays empty while the button is held (drew ${drew}, holds ${H.held.length})`);
  s.up(0); step(1 / 30);
  // Escape empties it too
  moveTo(middle(rocks[0])); s.down(0); step(1 / 30);
  s.keyDown('Escape'); s.keyUp('Escape'); step(1 / 30);
  ok(!H.held.length && seen.shake.length === 3, 'Escape empties the hand');
  s.up(0); step(1 / 30);
  // Esc with the hand full keeps a creature selected; with it empty clears the selection
  const c = sp('creature', store.x + 4, store.y - 4);
  step(1 / 30);
  game.state.selectedCreature = c.id;
  moveTo(middle(rocks[0])); s.down(0); step(1 / 30);
  s.keyDown('Escape'); s.keyUp('Escape'); step(1 / 30);
  ok(!H.held.length && game.state.selectedCreature === c.id, 'Esc while holding empties the hand and keeps the creature selected');
  s.up(0); step(1 / 30);
  s.keyDown('Escape'); s.keyUp('Escape'); step(1 / 30);
  ok(game.state.selectedCreature === null, 'Esc with the hand empty clears the selection');
  world.remove(c.id);
  // a pedestal orb shaken out is cancelled: no cast, no fizzle, gone, its pedestal refills
  const casts = [];
  for (const type of ['miracle-cast', 'miracle-fizzle']) game.events.on(type, (e) => casts.push(type));
  const orbId = game.systems.miracles.orbs.orbOn('rain');
  const orb = orbId !== null && world.get(orbId);
  if (ok(orb, 'a rain orb waits on its pedestal')) {
    camera.centerOn(orb.x, orb.y, orb.z);
    step(1 / 30);
    moveTo(middle(orb)); s.down(0); step(0.2);
    ok(H.heldId === orb.id, 'the hand holds the orb');
    s.keyDown('Escape'); s.keyUp('Escape'); step(1 / 30);
    s.up(0); step(1);
    ok(!world.get(orb.id) && !casts.length && !H.held.length, `the shaken-out orb is gone uncast (${casts.join(',') || 'no cast or fizzle'})`);
    step(5);
    ok(game.systems.miracles.orbs.orbOn('rain') !== null && !casts.length, 'its pedestal has a new orb a few seconds later');
  }
  for (const v of people) v.grabbable = true;
});

// Over an interface panel (ui.overPanel) an orb let go is cancelled, and the empty hand is not drawn.
section('over a panel: orbs cancel, the empty hand hides', () => {
  const f = setup();
  const { game, world, camera, s, step, middle, moveTo, sp } = f;
  game.systems.village.setup();
  step(1 / 30);
  const hs = game.systems.hand, ui = game.systems.ui;
  let panel = false;
  ui.overPanel = () => panel;
  const casts = [];
  for (const type of ['miracle-cast', 'miracle-fizzle']) game.events.on(type, () => casts.push(type));
  game.state.power = 100;
  for (const over of [true, false]) {
    panel = false;
    const orb = world.get(game.systems.miracles.orbs.orbOn('rain'));
    camera.centerOn(orb.x, orb.y, orb.z);
    step(1 / 30);
    moveTo(middle(orb)); s.down(0); step(0.6); // held, not clicked
    ok(hs.state.heldId === orb.id, 'the hand holds the rain orb');
    panel = over;
    s.up(0); step(1);
    ok(!world.get(orb.id) && !hs.state.held.length && casts.length === (over ? 0 : 1) && game.state.power >= (over ? 100 : 85),
      over ? `let go over a panel the orb is gone uncast (${casts.join(',') || 'no cast or fizzle'})` : `let go over the world it casts (${casts.join(',')})`);
    step(5);
  }
  /** What the hand's draw adds: draw-list items (its shadow) and overlays (one for the outlines, one for
   * the hand), and the thing the outline goes round. */
  const drawn = () => {
    const out = { items: 0, overlays: 0 };
    out.target = hs.target?.id ?? null;
    hs.draw({ list: { push() { out.items++; } }, overlay() { out.overlays++; } });
    return out;
  };
  const rock = sp('rock', f.site.x + 0.5, f.site.y + 0.5, { sprite: getSprite('test-figure') });
  camera.centerOn(rock.x, rock.y, rock.z);
  for (const v of world.query({ kind: 'villager' })) v.grabbable = false; // nobody passing by is picked instead
  for (const kind of ['wood', 'grain', 'ore']) for (const it of world.query({ kind, x: rock.x, y: rock.y, r: 4 })) world.remove(it.id);
  step(1 / 30);
  moveTo(middle(rock)); step(1 / 30);
  const target = hs.state.hoverId;
  const open = drawn();
  panel = true;
  const hidden = drawn();
  ok(target !== null && open.items === 1 && open.overlays === 2 && open.target === rock.id, `over the world: shadow, outlines and hand are drawn (${JSON.stringify(open)}, a ${world.get(open.target)?.kind} ${world.get(open.target)?.job ?? ''})`);
  ok(hidden.items === 0 && hidden.overlays === 1 && hidden.target === null, `over a panel no shadow, no outline and no hand (${JSON.stringify(hidden)})`);
  panel = false;
  s.down(0); step(0.3);
  panel = true;
  ok(hs.state.held.length === 1 && drawn().overlays === 2, 'a hand that carries something is still drawn over a panel');
  delete ui.overPanel;
  s.up(0); step(1);
  ok(drawn().overlays === 2, 'an interface without overPanel counts as not over a panel');
});

// The amount label stays on screen: drawn with and without a tag, the pixels that differ are the
// label's. Near the right edge of the view it moves to the hand's left, whole and clear of the hand.
section('the amount label stays in view', () => {
  const W = 160, H = 90, lut = makeLut(0);
  const hand = { x: 0, y: 0, z: 0, pose: 'hand-hold' }, tag = { text: '1234', icon: getSprite('wood') };
  const sprite = getSprite(hand.pose);
  /** Columns of the label's pixels with the hand at view x vx. */
  const labelCols = (vx) => {
    const frame = (t) => {
      const ctx = { w: W, h: H, buf: new Uint32Array(W * H), lut, toView: () => ({ vx, vy: 45 }) };
      drawTop(ctx, hand, [], t);
      return ctx.buf;
    };
    const a = frame(null), b = frame(tag), cols = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) cols.push(i % W);
    return cols;
  };
  const mid = labelCols(60), edge = labelCols(W - 4);
  ok(mid.length > 0 && Math.min(...mid) > 60 - sprite.ax, `in the middle of the view the label is drawn right of the hand (${mid.length} px)`);
  ok(edge.length === mid.length, `at the right edge the whole label is drawn (${edge.length} of ${mid.length} px)`);
  ok(edge.length > 0 && Math.max(...edge) < W - 4 - sprite.ax, `at the right edge the label is left of the hand (rightmost column ${Math.max(...edge)}, hand from ${W - 4 - sprite.ax})`);
  // the flip point: the last hand position whose label still fits on the right keeps it there, whole
  const fit = W - 1 - (Math.max(...mid) - 60);
  const atFit = labelCols(fit), past = labelCols(fit + 1);
  ok(atFit.length === mid.length && Math.min(...atFit) > fit - sprite.ax && Math.max(...atFit) === W - 1, `a label that just fits stays right of the hand, whole (${atFit.length} of ${mid.length} px, rightmost column ${Math.max(...atFit)})`);
  ok(past.length === mid.length && Math.max(...past) < fit + 1 - sprite.ax, `one pixel further right it moves left of the hand, whole (${past.length} of ${mid.length} px)`);
});

// What is outlined is what a press takes: a villager near the pointer wins over the ripe field under it,
// from as far off as HAND.catch says and no further, and the job shown before letting go is the job given.
section('the target is what a press takes, and small things are easy to catch', () => {
  const f = setup();
  const { game, world, camera, s, step, middle, moveTo } = f;
  game.systems.village.setup();
  const hs = game.systems.hand, H = hs.state;
  const field = world.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === 'field' && b.stage === 'done');
  camera.centerOn(field.x, field.y, world.heightAt(field.x, field.y));
  field.growth = 1;
  const v = world.query({ kind: 'villager' }).find((u) => u.owner === 'player');
  for (const u of world.query({ kind: 'villager' })) { u.path = null; u.work = null; u.wait = 60; if (u !== v) world.move(u, field.x + 12, field.y + 12, world.heightAt(field.x + 12, field.y + 12)); }
  world.move(v, field.x, field.y, world.heightAt(field.x, field.y));
  v.sprite = getSprite('test-figure');
  const m = middle(v), half = v.sprite.w / 2;
  for (const scale of [2, 3, 6]) {
    game.display.setScale(scale);
    camera.centerOn(field.x, field.y, world.heightAt(field.x, field.y));
    const q = middle(v), off = Math.round(half + (HAND.catch.person.reach * 0.7) / scale), far = Math.round(half + (HAND.catch.person.reach + HAND.stick) / scale) + 4;
    moveTo({ sx: q.sx + off, sy: q.sy });
    ok(hs.target?.id === v.id, `scale ${scale}: ${off} px beside a villager on a ripe field picks the villager (${hs.target?.kind})`);
    moveTo({ sx: q.sx + far, sy: q.sy }); step(HAND.hold + 0.1); // the outline holds a moment first
    ok(hs.target?.id === field.id, `scale ${scale}: ${far} px beside him it is the field (${hs.target?.kind})`);
  }
  game.display.setScale(3);
  camera.centerOn(field.x, field.y, world.heightAt(field.x, field.y));
  moveTo({ sx: m.sx + Math.round(half) + 5, sy: m.sy });
  const shown = hs.target;
  s.down(0); step(0.1);
  ok(shown?.id === v.id && H.heldId === v.id && hs.target === null, 'the press takes the thing that was outlined; a full hand outlines nothing');
  const temple = world.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === 'temple');
  camera.centerOn(temple.x, temple.y, world.heightAt(temple.x, temple.y));
  for (const b of [temple, field]) {
    camera.centerOn(b.x, b.y, world.heightAt(b.x, b.y));
    moveTo(camera.worldToView(b.x, b.y, world.heightAt(b.x, b.y))); step(0.5);
    const want = b === temple ? 'worshipper' : 'farmer', hint = H.drop;
    ok(hint?.job === want && hint.place === b.id, `over the ${b.type} the hand promises ${want} (${JSON.stringify(hint)})`);
    s.up(0); step(1.5);
    ok(v.job === want, `and that is the job he gets (${v.job})`);
    if (b === temple) { v.path = null; v.work = null; v.wait = 60; moveTo(middle(v)); s.down(0); step(0.2); }
  }
});

section('takeOrb: an orb straight from its card', () => {
  const f = setup();
  const { game, world, s, step, moveTo } = f;
  game.systems.village.setup();
  step(1 / 30);
  const hs = game.systems.hand, H = hs.state, ui = game.systems.ui;
  const seen = [];
  for (const type of ['miracle-cast', 'miracle-fizzle']) game.events.on(type, (e) => seen.push([type, e.x, e.y]));
  let panel = true;
  ui.overPanel = () => panel;
  game.state.power = 100;
  const v = world.sites.village, far = f.camera.worldToView(v.x + 6, v.y + 6, world.heightAt(v.x + 6, v.y + 6));
  moveTo({ sx: 300, sy: 340 });
  s.down(0);
  ok(hs.takeOrb('rain') === true && world.get(H.heldId)?.miracle === 'rain', 'the hand carries the rain orb at once');
  ok(hs.takeOrb('fire') === false, 'a full hand takes no second one');
  step(0.5); // a drag that comes back, not a click
  s.up(0); step(0.2);
  ok(!H.held.length && !seen.length && game.state.power === 100, 'let go over the panel it is cancelled for free');
  s.down(0); hs.takeOrb('rain'); s.up(0); step(0.2);
  ok(H.stowed && H.held.length === 1, 'a click on the card keeps it in the hand for the next click');
  s.down(2); s.up(2); step(0.1);
  ok(!H.held.length && game.state.power === 100, 'the right button puts it back for free');
  s.down(0);
  ok(hs.takeOrb('rain') === true, 'and can be taken again at once, before the pedestal has refilled');
  panel = false;
  moveTo(far); step(0.5);
  const at = { x: H.x, y: H.y };
  s.up(0); step(0.2);
  ok(seen.length === 1 && seen[0][0] === 'miracle-cast' && Math.hypot(seen[0][1] - at.x, seen[0][2] - at.y) < 0.3, `let go over the land it casts there (${JSON.stringify(seen)})`);
  game.state.power = 0;
  ok(hs.takeOrb('heal') === false && !H.held.length && seen.at(-1)[0] === 'miracle-fizzle', 'without the worship for it nothing is taken, and the player is told');
  game.state.power = 100;
  ok(hs.takeOrb('heal') === true && H.stowed, 'taken with no button down it stays in the hand');
  step(0.2); s.down(0); s.up(0); step(0.2);
  ok(!H.held.length && seen.at(-1)[0] === 'miracle-cast', 'until a click casts it');
  // the click lands where it is made, however fast the pointer got there; a flick with the button down throws
  const click = (flick) => {
    game.state.power = 100;
    moveTo({ sx: far.sx - 160, sy: far.sy }); step(0.4);
    hs.takeOrb('rain');
    for (const k of [120, 80, 40, 0]) moveTo({ sx: far.sx - k, sy: far.sy });
    s.down(0);
    if (flick) for (const k of [25, 50]) moveTo({ sx: far.sx + k, sy: far.sy });
    const n = seen.length, p = game.input.pointer, to = { x: p.x, y: p.y };
    s.up(0);
    step(1.6);
    return seen.length > n ? Math.hypot(seen[n][1] - to.x, seen[n][2] - to.y) : NaN;
  };
  const placed = click(false), thrown = click(true);
  ok(placed < 0.6, `a click on arrival casts at the pointer (${placed.toFixed(2)} tiles off)`);
  ok(thrown > 2, `a flick throws the orb on (${thrown.toFixed(2)} tiles)`);
  delete ui.overPanel;
});

section('the land: right drag, order, double click', () => {
  const f = setup();
  const { game, world, camera, s, step, sp, middle, moveTo } = f;
  const c = sp('creature', OX + 24.5, OY + 42.5);
  const at = (x, y) => camera.worldToView(x, y, world.heightAt(x, y));
  const g = at(OX + 19.5, OY + 44.5);
  moveTo(g);
  let x = camera.x, y = camera.y;
  s.down(2); s.move(g.sx + 30, g.sy - 20); step(1 / 30);
  ok(camera.x === x - 30 && camera.y === y + 20 && game.systems.hand.state.pose === 'hand-grab', `a right drag pulls the land along, in a closed hand (${camera.x - x}, ${camera.y - y}, ${game.systems.hand.state.pose})`);
  s.up(2);
  // with the giant picked out: a drag still only drags, a click orders
  moveTo(middle(c)); s.down(0); s.up(0);
  moveTo(at(OX + 19.5, OY + 44.5));
  let n = f.log.length;
  const p = game.input.pointer;
  s.down(2); s.move(p.sx + 12, p.sy); step(1 / 30); s.up(2);
  ok(!f.since(n).some((e) => e.type === 'tether') && game.state.selectedCreature === c.id, 'dragging the land orders nothing and keeps the giant picked out');
  s.down(2); s.up(2);
  ok(f.since(n).filter((e) => e.type === 'tether').length === 1, 'a right click still sends him');
  // a right press on the giant slaps and drags nothing
  moveTo(middle(c));
  x = camera.x; n = f.log.length;
  s.down(2); s.move(p.sx + 12, p.sy); step(1 / 30); s.up(2);
  ok(camera.x === x && f.since(n).some((e) => e.type === 'slap'), 'a right press on the giant slaps, and the land stays');
  // two quick clicks travel; two slow ones do not
  const spot = { x: OX + 17.5, y: OY + 45.5 }, q = at(spot.x, spot.y);
  moveTo(q); x = camera.x;
  s.down(0); s.up(0); step(1); s.down(0); s.up(0); step(1);
  ok(camera.x === x, 'two slow clicks stay put');
  s.down(0); s.up(0); step(0.1); s.down(0); s.up(0); step(0.1);
  const mid = at(spot.x, spot.y);
  ok(Math.hypot(mid.sx - game.display.w / 2, mid.sy - game.display.h / 2) < 12, `two quick clicks on empty ground travel there (${mid.sx}, ${mid.sy})`);
});

// Throws have somewhere to end: someone thrown rolls on and is put where they stop before anyone hears of
// it, stones skip, rocks stack and fall when the lower one goes, a flying rock bowls people over.
section('landings: slide, skip, stack, bowl, lie', () => {
  const f = setup();
  const { game, world, s, step, sp, grab, flick, moveTo, middle } = f;
  const heard = [];
  for (const type of ['landed', 'skip', 'hit', 'release']) game.events.on(type, (e) => heard.push({ type, ...e, at: world.get(e.entityId) && { x: world.get(e.entityId).x, y: world.get(e.entityId).y, air: world.get(e.entityId).airborne } }));
  const last = (type, id) => heard.filter((e) => e.type === type && e.entityId === id).at(-1);
  const fig = getSprite('test-figure'), ball = getSprite('test-sphere', { ramp: 'rock', r: 3 });
  const flat = (() => { // open level ground, 6 x 3 tiles
    const { x: vx, y: vy } = f.site;
    let best = null;
    for (let y = 4; y < world.h - 4; y++) for (let x = 4; x < world.w - 12; x++) {
      const d = Math.hypot(x - vx, y - vy);
      if (best && d >= best.d) continue;
      let ok = true;
      for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 8; i++) { const g = world.ground[(y + j) * world.w + x + i]; if (g < 3 || g > 4 || world.heightAt(x + i, y + j) !== world.heightAt(x, y)) { ok = false; break; } }
      if (ok) best = { x: x + 0.5, y: y + 0.5, d };
    }
    return best;
  })();
  f.camera.centerOn(flat.x, flat.y, world.heightAt(flat.x, flat.y));
  const put = (kind, dx, dy, more) => { const e = sp(kind, flat.x + dx, flat.y + dy, more); step(1 / 30); return e; };
  // a throw slides, and the listener finds the villager at rest where they stop
  const v = put('villager', 0, 0, { hp: 1, sprite: fig });
  world.move(v, flat.x, flat.y, world.heightAt(flat.x, flat.y));
  game.systems.hand.launch(v, 7, 0, 5, true);
  step(2);
  const l = last('landed', v.id);
  ok(l && l.thrown && l.at.x - l.x > 0.5 && l.at.x - l.x <= HAND.slideMax + 0.01 && l.at.air === false && v.x === l.at.x, `someone thrown rolls on, and is at rest when the landing is told (${l && (l.at.x - l.x).toFixed(2)} tiles past ${l?.x.toFixed(2)}, airborne ${l?.at.air})`);
  game.systems.hand.launch(v, 0, 0, 5);
  step(2);
  ok(last('landed', v.id).x === v.x && !last('landed', v.id).thrown, 'set down gently they stay where they land');
  // bowling
  world.move(v, flat.x + 3, flat.y, world.heightAt(flat.x, flat.y));
  const r = put('rock', 0, 0, { sprite: ball });
  world.move(r, r.x, r.y, r.z + 0.6);
  game.systems.hand.launch(r, 12, 0, 3, true);
  const hp = v.hp;
  step(0.5);
  ok(last('release', v.id)?.by === 'rock' && v.hp === hp, `a flying rock bowls someone over without killing them (hp ${v.hp})`);
  step(2);
  // stacking
  const rocks = [0, 1, 2].map((i) => put('rock', i * 1.5, 1, { sprite: ball }));
  const setOn = (e, on) => { moveTo(middle(e)); s.down(0); s.move(game.input.pointer.sx + 4, game.input.pointer.sy); step(0.2); moveTo(f.camera.worldToView(on.x, on.y, world.heightAt(on.x, on.y))); step(0.8); s.up(0); step(0.8); };
  setOn(rocks[1], rocks[0]);
  ok(rocks[1].on === rocks[0].id && rocks[1].z > rocks[0].z + 0.2 && Math.hypot(rocks[1].x - rocks[0].x, rocks[1].y - rocks[0].y) < 1e-6, `a rock set down on a rock stays on it (z ${rocks[1].z.toFixed(2)} over ${rocks[0].z.toFixed(2)})`);
  setOn(rocks[2], rocks[0]);
  ok(rocks[2].on === rocks[1].id && rocks[2].z > rocks[1].z + 0.2, 'and a third on both');
  world.remove(rocks[0].id);
  step(1.5);
  ok(rocks[1].on == null && rocks[2].on == null && onTerrain(world, rocks[1]) && onTerrain(world, rocks[2]), 'with the lowest gone the others come down');
  // skipping: over 14 tiles of open water
  let sea = null;
  for (let y = 3; y < world.h - 3 && !sea; y++) for (let x = 3; x < world.w - 18 && !sea; x++) { let n = 0; while (n < 14 && world.ground[y * world.w + x + n] <= HAND.waterGround) n++; if (n === 14) sea = { x: x + 0.5, y: y + 0.5 }; }
  const throwAt = (size, vx) => { const e = world.spawn('rock', { x: sea.x, y: sea.y, size }); world.move(e, sea.x, sea.y, world.heightAt(sea.x, sea.y) + 1); game.systems.hand.launch(e, vx, 0, 2, true); const n = heard.length; step(3); return { skips: heard.slice(n).filter((q) => q.type === 'skip').length, gone: !world.get(e.id), wet: heard.slice(n).find((q) => q.type === 'landed')?.water }; };
  const small = throwAt(1, 12), slow = throwAt(1, 4), big = throwAt(3, 12);
  ok(small.skips >= 2 && small.gone && small.wet === true, `a small stone thrown flat skips, then sinks (${JSON.stringify(small)})`);
  ok(slow.skips === 0 && big.skips === 0, `a slow or a big one just sinks (${slow.skips}, ${big.skips})`);
  // a thrown tree lies down; picked up again it does not
  const tree = put('tree', 0, -0.5, { sprite: getSprite('test-tree') });
  game.systems.hand.launch(tree, 6, 0, 4, true);
  step(2);
  ok(tree.lying === 1, `a thrown tree lies on its side (${tree.lying})`);
  moveTo(middle(tree)); s.down(0); s.move(game.input.pointer.sx + 5, game.input.pointer.sy); step(0.2);
  ok(!tree.held || tree.lying === 0, 'and hangs straight again in the hand');
  s.up(0); step(1);
});

section('people run to someone who comes down hard, and a tickle makes them laugh', () => {
  const f = setup();
  const { game, world, s, step, middle, moveTo } = f;
  game.systems.village.setup();
  step(0.2);
  const all = world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.job !== 'child');
  const [v, ...rest] = all, c = f.site, z = world.heightAt(c.x, c.y);
  all.forEach((u, i) => { u.path = u.work = u.react = u.plan = u.task = null; u.inside = null; u.wait = 60; world.move(u, c.x + (i ? 2.5 + (i % 3) * 0.6 : 0), c.y + (i ? i % 4 : 0), z); });
  const thrown = (dead) => { v.hp = dead ? 0 : 1; game.events.emit('landed', { entityId: v.id, speed: dead ? 18 : 9, kind: 'villager', x: v.x, y: v.y, z, water: false, thrown: true }); return rest.filter((u) => u.react).map((u) => u.react.steps.map((q) => q[0])); };
  game.events.emit('landed', { entityId: v.id, speed: 10, kind: 'villager', x: v.x, y: v.y, z, water: false, thrown: false });
  ok(!v.react && !rest.some((u) => u.react), 'a gentle set-down alarms nobody');
  const help = thrown(false);
  ok(v.react?.steps[0][0] === 'dizzy' && help.length > 1 && help.some((q) => q.includes('come') && q.includes('reach')), `thrown, he sees stars and others run over to help (${help.length} of ${rest.length})`);
  for (const u of all) { u.react = null; u.reactAt = -99; }
  const grief = thrown(true);
  ok(grief.some((q) => q.includes('come') && q.includes('mourn')), 'killed, they stand by him');
  for (const u of all) { u.react = null; u.reactAt = -99; }
  const t = rest[0];
  f.camera.centerOn(t.x, t.y, z);
  world.move(t, c.x - 3, c.y - 3, world.heightAt(c.x - 3, c.y - 3));
  let laughs = 0;
  game.events.on('tickle', (e) => { if (e.entityId === t.id) laughs++; });
  t.sprite = getSprite('test-figure');
  const q = middle(t);
  moveTo(q); step(0.3);
  for (let i = 0; i < 6; i++) { s.move(q.sx + (i % 2 ? 4 : -4), q.sy); step(1 / 30); step(1 / 30); }
  ok(laughs === 1 && t.react?.steps[0][0] === 'cheer', `quick little moves over someone tickle (${laughs})`);
});

section('update and input handlers never touch the DOM or Math.random', () => {
  const f = setup();
  const { sp, s, game } = f;
  const rock = sp('rock', OX + 20.5, OY + 40.5);
  const c = sp('creature', OX + 24.5, OY + 42.5);
  const touched = [];
  const names = ['window', 'document', 'requestAnimationFrame', 'HTMLCanvasElement', 'navigator', 'localStorage'];
  const saved = new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of names) {
    Object.defineProperty(globalThis, name, { configurable: true, get() { touched.push(name); return undefined; } });
  }
  const realRandom = Math.random;
  let randomCalls = 0;
  Math.random = () => { randomCalls++; return realRandom(); };
  // the traps must count planted accesses, or the zero counts below prove nothing
  void globalThis.window; void document; Math.random();
  ok(touched.length === 2 && randomCalls === 1, `traps count planted accesses (DOM ${touched.length} of 2, Math.random ${randomCalls} of 1)`);
  touched.length = 0; randomCalls = 0;
  let threw = null;
  try {
    f.grab(rock);
    f.flick(1, 0, 10);
    for (let i = 0; i < 60; i++) game.tick(game.clock.step);
    f.moveTo(f.middle(c));
    s.down(2); s.up(2);
    s.down(0); s.up(0);
    for (let i = 0; i < 10; i++) game.tick(game.clock.step);
  } catch (err) { threw = err; }
  Math.random = realRandom;
  for (const name of names) {
    const d = saved.get(name);
    if (d) Object.defineProperty(globalThis, name, d); else delete globalThis[name];
  }
  ok(!threw, `hand sim ran without throwing (${threw})`);
  ok(touched.length === 0, `no DOM globals read during update and input handling (${[...new Set(touched)].join(', ')})`);
  ok(randomCalls === 0, `no Math.random calls during update and input handling (${randomCalls})`);
  // source scan: no Math.random, no DOM names in the hand's code
  const files = ['src/systems/hand.js', ...readdirSync('src/hand').map((n) => `src/hand/${n}`)];
  for (const file of files) {
    const code = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    ok(!/Math\.random/.test(code), `${file}: no Math.random`);
    ok(!/\b(window|document|requestAnimationFrame|getContext)\b/.test(code), `${file}: no DOM access`);
  }
});

// Step 4: jobs by hand. Through the real hand: a slow drop by a field sets the farmer job for good, a
// throw leaves it, a shake clears it and hands the villager back to automatic assignment.
section('jobs by hand: drop sets, throw keeps, shake clears', () => {
  const f = setup();
  const { game, world, camera, s, step, middle, moveTo, flick } = f;
  const vs = game.systems.village;
  vs.setup();
  const hs = game.systems.hand;
  const field = world.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === 'field' && b.stage === 'done');
  camera.centerOn(field.x, field.y, world.heightAt(field.x, field.y));
  const fig = getSprite('test-figure');
  const v = world.query({ kind: 'villager' }).find((u) => u.owner === 'player' && u.job !== 'farmer');
  const hold = () => { // nobody else within reach of the press
    for (const o of world.query({ kind: 'villager', x: v.x, y: v.y, r: 2 })) if (o !== v) world.move(o, o.x - 4, o.y - 4, world.heightAt(o.x - 4, o.y - 4));
    v.sprite = fig; v.path = null; v.wait = 60; moveTo(middle(v)); s.down(0); step(0.3); ok(hs.state.held.includes(v.id), `the hand holds villager ${v.id} (${hs.state.held})`); };
  const lastRelease = () => f.log.filter((e) => e.type === 'release' && e.entityId === v.id).at(-1);
  const overField = () => { const p = camera.worldToView(field.x, field.y, world.heightAt(field.x, field.y)); moveTo({ sx: p.sx, sy: p.sy }); step(0.4); };
  // a slow drop over the field
  hold(); overField(); s.up(0); step(2);
  ok(v.job === 'farmer' && v.byHand, `a villager dropped slowly on a field is a farmer by hand (${v.job}, by hand ${v.byHand})`);
  // a throw keeps the job set by hand, wherever the villager lands
  hold(); flick(1, 0.3, 6); step(3);
  ok(lastRelease()?.thrown === true, `the hand reports the flick as a throw (thrown ${lastRelease()?.thrown})`);
  ok(v.hp > 0 && v.job === 'farmer' && v.byHand, `a throw keeps the hand-set job (${v.job}, by hand ${v.byHand}, hp ${v.hp})`);
  // a shake over the field clears it, and the landing by the field does not set it again
  hold(); overField(); hs.shake(); step(2);
  ok(!hs.state.held.length && !v.byHand, `a shake clears the hand-set job (by hand ${v.byHand})`);
  step(4);
  ok(!v.byHand, `back under automatic assignment after the shake (${v.job}, by hand ${v.byHand})`);
});

section('every emitted event carries its spec fields', () => {
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const id = (v) => v !== undefined && v !== null;
  const SPEC = {
    grab: (e) => id(e.entityId) && ['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => num(e[k])),
    release: (e) => id(e.entityId) && ['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => num(e[k])) && typeof e.kind === 'string' && 'miracle' in e &&
      typeof e.thrown === 'boolean' && typeof e.shaken === 'boolean',
    landed: (e) => id(e.entityId) && num(e.speed) && e.speed >= 0,
    stroke: (e) => id(e.creatureId) && num(e.strength) && e.strength >= 0.2 && e.strength <= 1,
    slap: (e) => id(e.creatureId) && e.strength === 1,
    tether: (e) => id(e.creatureId) && num(e.x) && num(e.y),
    // 'cast' acts come from the miracles system (the pedestal orb throws above), the rest from the hand
    act: (e) => e.actor === 'player' && (['throw', 'drop', 'uproot'].includes(e.verb) || (e.verb === 'cast' && ['rain', 'heal', 'fire', 'lightning'].includes(e.target))) && typeof e.target === 'string'
      && num(e.weight) && e.weight >= -1 && e.weight <= 1 && num(e.x) && num(e.y),
  };
  for (const [type, valid] of Object.entries(SPEC)) {
    const seen = allEvents.filter((e) => e.type === type);
    const bad = seen.filter((e) => !valid(e));
    ok(seen.length > 0, `at least one ${type} event was emitted`);
    ok(bad.length === 0, `${type}: all ${seen.length} payloads carry the spec fields${bad.length ? ` (first bad: ${JSON.stringify(bad[0])})` : ''}`);
  }
});

console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
