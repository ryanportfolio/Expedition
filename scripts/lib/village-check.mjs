// Shared by the village checks (scripts/check-village*.mjs): the game they start from, small lookups,
// the step sampler, the event recorder and the chaos procedure. finish() prints the count and sets the
// exit code.
import { createGame } from '../../src/game.js';
import { createWorld } from '../../src/world/world.js';
import { buildIsland, SCALE } from '../../src/world/island.js';
import { createRng } from '../../src/engine/rng.js';
import { VILLAGE, KINDS } from '../../src/village/config.js';
import { createPaths } from '../../src/village/path.js';
import { HAND } from '../../src/hand/tunables.js';
import { CREATURE } from '../../src/creature/tunables.js';
import { liveRocks } from '../../src/systems/terrain.js';
import { removeTree } from '../../src/village/sim.js';
import { registerPainters, getSprite } from '../../src/art/registry.js';
import { readdirSync } from 'node:fs';

// Node has no Vite glob to register the painters: the village draw check needs them.
const PAINTERS = new URL('../../src/art/painters/', import.meta.url);
for (const f of readdirSync(PAINTERS).filter((n) => n.endsWith('.js'))) registerPainters(await import(new URL(f, PAINTERS).href));

export const fails = [];
let passes = 0;
export function check(cond, msg) {
  if (cond) passes++;
  else { fails.push(msg); console.log(`FAIL ${msg}`); }
  return !!cond;
}
/** Ground a villager may stand on: sand, grass, dirt, a bridge, the ground round a landmark. */
export const WALK = [2, 3, 4, 6, 7];
export const MIN = 60 * 30; // ticks per sim minute
export const W = 64 * SCALE;

export function newGame(seed = 1) {
  const game = createGame({ seed });
  game.world.loadMap(buildIsland());
  game.systems.village.setup();
  return game;
}
export const villagers = (game, owner) => game.world.query({ kind: 'villager' }).filter((v) => !owner || v.owner === owner);
export const buildings = (game, owner, type) => game.world.query({ kind: 'building' }).filter((b) => b.owner === owner && (!type || b.type === type));

/** Call tick() after every sim tick: counts villager tile changes and flags any step from walkable
 * ground onto water or rock, over more than 1 height, or skipping a tile. Villagers that are held,
 * dying, up on a roof (needs.js) or for which skip(v) is true (a test moving them itself) are not sampled. */
export function stepSampler(game, skip = () => false) {
  const { world } = game;
  const last = new Map();
  const s = { steps: 0, bad: 0, first: '' };
  s.tick = () => {
    for (const v of villagers(game)) {
      if (v.held || v.dying > 0 || v.perch || skip(v)) { last.delete(v.id); continue; }
      const t = Math.floor(v.y) * world.w + Math.floor(v.x);
      const p = last.get(v.id);
      last.set(v.id, t);
      if (p === undefined || p === t) continue;
      s.steps++;
      const px = p % world.w, py = (p / world.w) | 0, tx = t % world.w, ty = (t / world.w) | 0;
      const g = world.ground[t], gp = world.ground[p];
      const dh = Math.abs(world.height[t] - world.height[p]);
      const adj = Math.max(Math.abs(px - tx), Math.abs(py - ty)) === 1;
      if (WALK.includes(gp) && (!WALK.includes(g) || dh > 1 || !adj)) {
        s.bad++;
        s.first ||= `villager #${v.id} ${px},${py} -> ${tx},${ty} ground ${g} dh ${dh}`;
      }
    }
  };
  return s;
}
/** Centre tile of the first spot in rings 2..8 around (cx, cy) where `kind` validates, or null. */
export function spotNear(vs, kind, cx, cy) {
  for (let r = 2; r <= 8; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (vs.validate(kind, cx + dx, cy + dy).ok) return [cx + dx, cy + dy];
    }
  return null;
}
/** Records every village event into lists by type. */
export function record(game) {
  const log = { 'villager-died': [], 'building-destroyed': [], 'building-complete': [], 'building-placed': [] };
  for (const t of Object.keys(log)) game.events.on(t, (p) => log[t].push(p));
  return log;
}

// ---------------------------------------------------------------------------------------------
// The chaos procedure (sections 11 and 17): `minutes` sim minutes of what the hand and miracles may
// do, from a stand-in for the player seeded with `chaosSeed`, on the island with game seed
// `gameSeed`. `init(game)` runs once before the first tick, `each(game, i)` after every tick (tick
// index i). Returns what the checks need.
//
// Fire and lightning are real casts paid from worship power: game.systems.miracles.cast(miracle,
// x, y) without `free`, so the stand-in can only cast what the village's worship pays for. A cast it
// cannot afford fizzles (no effect). The power arithmetic:
//   - income: VILLAGE.worshipPower 0.08 power per second per praying worshipper; auto-assignment
//     sends VILLAGE.worshipShare 0.25 of adults to pray, round(n * 0.25) of n villagers. The
//     starting 9 give 2 worshippers, 0.16 power/s = 9.6 power per sim minute. The village grows
//     while the chaos runs (13-21 villagers at the end of the section 17 seeds), so it earns up to
//     4-5 worshippers' worth, about 20-24 power a minute, late in the run; less while it is smaller
//     (1 worshipper at 2-5 villagers, 0 at 1), starving (no worship at 0 grain), or walking to the
//     temple. The run sets power to 0 at the start, not VILLAGE.startPower: every number below was
//     measured on worship alone, and a free first fire shifts the dice of every seed.
//   - costs (src/miracles/tuning.js TUNING.costs): fire 20, lightning 30. One fire every 2.1 minutes
//     at the start, about one a minute once the village has grown. Measured over game seeds 1-50
//     with chaos seeds 5001-5050: 1-8 paid fire casts per 10-minute run, 5.0 on average, and 13
//     buildings lit (spread included) on average.
//   - the stand-in rolls a fire every ~13 s and a lightning every ~25 s (15% and 8% of one act per
//     ~2 s), so it spends power as soon as worship has paid for a cast. Before round 28 these acts
//     were free: 32-58 fire casts (45 on average) and ~24 strikes in 10 minutes, about 1600 power
//     and 9 times the fires worship paid for, which burnt down ~2 player buildings a minute.
// The other acts (hand throws, some lethal; buildings knocked to hp 0; rain; blueprints; trees
// removed) keep their frequencies and stay free: the hand costs no power, and rain here is a
// fertility stand-in that never harms.
export function runChaos(gameSeed, chaosSeed, { minutes = 10, init = null, each = null } = {}) {
  const game = newGame(gameSeed);
  game.state.power = 0;
  const { world } = game;
  const vs = game.systems.village;
  const M = game.systems.miracles;
  const log = record(game);
  init?.(game);
  const rnd = createRng(chaosSeed);
  const flights = new Map(); // villager id -> flight
  const sampler = stepSampler(game, (v) => flights.has(v.id));
  const site = world.sites.village;
  let threw = null, nan = 0, ticks = 0, ignitions = 0, emptyRun = 0, longestEmpty = 0;
  const casts = { fire: 0, lightning: 0 }, fizzles = { fire: 0, lightning: 0 };
  const alight = new Set(); // buildings burning at the last tick: a building newly in it is one ignition
  const finite = (e) => Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z);
  try {
    for (let i = 0; i < minutes * MIN; i++) {
      ticks++;
      game.tick(1 / 30);
      sampler.tick();
      emptyRun = vs.stats().player.population === 0 ? emptyRun + 1 : 0;
      longestEmpty = Math.max(longestEmpty, emptyRun);
      for (const kind of ['villager', 'wood', 'grain']) for (const e of world.query({ kind })) if (!finite(e)) nan++;
      for (const b of world.query({ kind: 'building' })) {
        if (b.burning > 0) { if (!alight.has(b.id)) { alight.add(b.id); ignitions++; } } else alight.delete(b.id);
      }
      for (const [vid, f] of flights) {
        const e = world.get(vid);
        if (!e) { flights.delete(vid); continue; }
        f.t += 1 / 30;
        const k = Math.min(1, f.t / f.dur);
        const x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k;
        world.move(e, x, y, world.heightAt(x, y) + 3 * Math.sin(Math.PI * k));
        if (k < 1) continue;
        flights.delete(vid);
        if (world.ground[Math.floor(y) * world.w + Math.floor(x)] <= 1) { world.remove(vid); continue; }
        world.move(e, x, y, world.heightAt(x, y));
        if (f.lethal) e.hp = 0;
        game.events.emit('landed', { entityId: vid, speed: f.lethal ? 12 : 2 });
      }
      each?.(game, i);
      if (rnd.next() >= 1 / 60) continue; // about one act every 2 s
      const roll = rnd.next();
      const free = villagers(game).filter((v) => v.hp > 0 && !(v.dying > 0) && !v.held && !flights.has(v.id));
      if (roll < 0.45) {
        if (!free.length) continue;
        const v = free[rnd.int(free.length)];
        v.held = true;
        game.events.emit('grab', { entityId: v.id, x: v.x, y: v.y, z: v.z });
        v.held = false;
        const x1 = Math.min(world.w - 1.5, Math.max(1.5, v.x + rnd.range(-7, 7))), y1 = Math.min(world.h - 1.5, Math.max(1.5, v.y + rnd.range(-7, 7)));
        const f = { x0: v.x, y0: v.y, x1, y1, t: 0, dur: rnd.range(0.3, 2), lethal: rnd.next() < 0.1 };
        // A flight at throwMin or faster is a throw, as the hand reports it, and sets no job (step 4:
        // a slow drop sets a job for good).
        const thrown = Math.hypot(x1 - v.x, y1 - v.y) / f.dur >= HAND.throwMin;
        game.events.emit('release', { entityId: v.id, kind: 'villager', x: v.x, y: v.y, z: v.z + 2, vx: 0, vy: 0, vz: 0, thrown, shaken: false });
        flights.set(v.id, f);
      } else if (roll < 0.49) {
        const bs = world.query({ kind: 'building' }).filter((b) => b.type !== 'temple' && b.stage !== 'wrecked');
        if (bs.length) bs[rnd.int(bs.length)].hp = 0;
      } else if (roll < 0.64) {
        // a fire miracle on a building, paid from worship power (fizzles without it): the real fire
        // system burns, spreads, wrecks and dies out on its own
        const bs = world.query({ kind: 'building' });
        const b = bs[rnd.int(bs.length)];
        if (M.cast('fire', b.x, b.y)) casts.fire++; else fizzles.fire++;
      } else if (roll < 0.72) {
        // a lightning miracle on a villager, paid from worship power (fizzles without it)
        if (!free.length) continue;
        const v = free[rnd.int(free.length)];
        if (M.cast('lightning', v.x, v.y)) casts.lightning++; else fizzles.lightning++;
      } else if (roll < 0.82) {
        const f = buildings(game, 'player', 'field')[0];
        if (f) game.events.emit('rain', { x: f.x, y: f.y, r: 4, dt: 1 / 30 });
      } else if (roll < 0.94) {
        const kind = ['house', 'field', 'store', 'house'][rnd.int(4)];
        const at = spotNear(vs, kind, site.x + rnd.int(9) - 4, site.y + rnd.int(9) - 4);
        if (at) vs.placeBlueprint(kind, at[0], at[1]);
      } else {
        const trees = world.query({ kind: 'tree', x: site.x, y: site.y, r: 15 }).filter((t) => !t.held);
        if (trees.length) world.remove(trees[rnd.int(trees.length)].id);
      }
    }
  } catch (err) {
    threw = err;
  }
  return { game, world, vs, log, sampler, threw, nan, ticks, ignitions, longestEmpty, casts, fizzles };
}

/** Prints how the check went and sets the exit code. */
export function finish(name) {
  console.log(`${name}: ${passes} passed, ${fails.length} failed`);
  process.exitCode = fails.length ? 1 : 0;
}
