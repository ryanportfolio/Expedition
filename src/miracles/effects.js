// What each miracle does to the world once cast. How it looks is in show.js. Effects with a delay
// (the fire ring reaching its targets, the heal ring rolling out, the lightning bolt landing) are
// queued on the miracles clock so the world changes when the picture does.
import { TUNING } from './tuning.js';
import { FX, PX_PER_TILE } from './fx.js';
import { getSprite } from '../art/registry.js';
import { GROUND } from '../terrain/cache.js';

/** Entity kinds a heal restores hp to (see apply.heal). */
const HEALS = new Set(['villager', 'creature', 'building', 'tree']);

export function createEffects(game, { getFire, getShow }) {
  let time = 0;
  const queue = []; // { at, fn }, run in insertion order once due
  const rains = []; // { x, y, r, until }
  const flashes = []; // { at, until, k }
  const dist2 = (e, x, y) => (e.x - x) ** 2 + (e.y - y) ** 2;
  const later = (delay, fn) => queue.push({ at: time + delay, fn });
  const ground = (x, y) => game.world.heightAt(x, y);
  const seed = () => game.rng.int(1e6);
  const spawn = ([mod, opts], x, y, z = ground(x, y)) => game.fx.spawn(mod, { x, y, z, ...opts });

  function isWet(x, y) {
    for (const r of rains) if ((x - r.x) ** 2 + (y - r.y) ** 2 <= r.r * r.r) return true;
    return false;
  }

  const apply = {
    rain(x, y) {
      const R = TUNING.rain;
      getShow().rain(x, y);
      rains.push({ x, y, r: R.radius, until: time + R.duration });
    },
    fire(x, y) {
      const F = TUNING.fire;
      getShow().fire(x, y);
      later(F.igniteDelay, () => {
        for (const e of game.world.query({ x, y, r: F.radius })) getFire().ignite(e, F.startBurning);
      });
    },
    heal(x, y) {
      const H = TUNING.heal;
      spawn(FX.heal(Math.round(H.radius * PX_PER_TILE), seed()), x, y);
      getShow().heal(x, y);
      later(H.delay, () => {
        // Heal mends buildings and trees as well as the living (round 46, user decision "Repair
        // buildings"). Villagers spawn healthy, can't burn and die outright, and the creature is
        // back at full hp every tick, so a heal that touched only them changed nothing in play.
        // Buildings and trees are what play leaves hurt: scorched by a fire that rain put out, struck
        // by lightning, hit by a thrown rock or the creature's smash.
        // - Only hp > 0 is mended. A wreck (hp 0) is already on its village's lost list and waits
        //   to be cleared and rebuilt; raising its hp would leave a wreck the village no longer
        //   wrecks or rebuilds. The same rule keeps the dead dead.
        // - Blueprints and building sites are mended too: lightning and rocks hurt them like any
        //   building, and hp is all heal changes.
        // - A burning building or tree is mended but keeps burning: heal buys time, rain puts fires
        //   out. Village and fire damage rules are unchanged.
        for (const e of game.world.query({ x, y, r: H.radius })) {
          if (e.kind === 'villager' && e.dying > 0 && !e.held) {
            // the dying get up again: a heal in time undoes the worst
            e.dying = 0; e.hp = H.amount; e.burning = 0; e.grabbable = true; e.pose = 'idle'; e.wait = 1;
            getShow().mended(e, true);
            game.events.emit('villager-saved', { id: e.id, x: e.x, y: e.y });
          } else if (HEALS.has(e.kind) && typeof e.hp === 'number' && e.hp > 0) {
            if (e.hp < 1) getShow().mended(e, e.hp < 0.5 && e.kind === 'villager');
            e.hp = Math.min(1, e.hp + H.amount);
            if (e.kind === 'villager' && e.hunger > 0) e.hunger = 0; // fed and rested
          }
        }
        game.events.emit('heal', { x, y, r: H.radius, amount: H.amount });
      });
    },
    lightning(x, y) {
      const L = TUNING.lightning;
      spawn(FX.lightning(seed()), x, y);
      getShow().lightning(x, y, L.strokes[0]);
      L.strokes.forEach((t, i) => {
        later(t, () => {
          flashes.push({ at: time, until: time + L.flashTime, k: L.flash[i] ?? 0.3 });
          getShow().strike(x, y, i);
          if (i > 0) return;
          const tree = game.world.query({ kind: 'tree', x, y, r: L.damageRadius }).sort((a, b) => dist2(a, x, y) - dist2(b, x, y) || a.id - b.id)[0];
          if (tree) { getShow().splitTree(tree); tree.hp = Math.min(tree.hp ?? 1, 0.7); }
          for (const e of game.world.query({ x, y, r: L.damageRadius })) {
            const d2 = dist2(e, x, y);
            if (e.kind === 'villager' && d2 <= L.killRadius ** 2 && typeof e.hp === 'number') e.hp = 0;
            if (e.kind === 'building' && typeof e.hp === 'number') e.hp = Math.max(0, e.hp - L.buildingDamage);
            if (d2 <= L.igniteRadius ** 2) getFire().ignite(e, TUNING.fire.startBurning);
          }
          wounds(x, y, L.damageRadius);
          game.events.emit('strike', { x, y, r: L.damageRadius, power: 1 });
        });
      });
    },
    bounty(x, y) {
      const B = TUNING.bounty;
      getShow().bounty(x, y);
      B.drops.forEach(([kind, amount], i) => {
        const at = openSpot(x, y, B.radius), wait = B.first + i * B.every;
        getShow().drop(kind, at.x, at.y, wait);
        later(wait, () => {
          game.world.spawn(kind, { x: at.x, y: at.y, z: ground(at.x, at.y), vx: 0, vy: 0, vz: 0, amount, grabbable: true, carriedBy: null, madeBy: 'village' });
        });
      });
      later(B.first + B.drops.length * B.every, () => game.events.emit('bounty', { x, y, r: B.radius }));
    },
    meteor(x, y) {
      const M = TUNING.meteor;
      getShow().meteor(x, y, M.fall);
      later(M.fall, () => {
        flashes.push({ at: time, until: time + 0.18, k: 0.6 });
        getShow().impact(x, y);
        for (const e of game.world.query({ x, y, r: M.radius + 2 })) {
          const d = Math.max(0, edge(e, x, y));
          if (e.kind === 'villager' && d <= M.killRadius && typeof e.hp === 'number') e.hp = 0;
          if (e.kind === 'building' && d <= M.radius - 1 && typeof e.hp === 'number') e.hp = Math.max(0, e.hp - M.buildingDamage);
          if (e.kind === 'tree' && d <= M.killRadius) e.hp = Math.min(e.hp ?? 1, 0.25);
          if (d <= M.igniteRadius) getFire().ignite(e, TUNING.fire.startBurning);
        }
        wounds(x, y, M.radius + 2);
        leaveOre(x, y, M.oreRock);
        game.events.emit('strike', { x, y, r: M.radius, power: 2 });
        game.events.emit('meteor-impact', { x, y, r: M.radius });
      });
    },
  };

  const wounds = (x, y, r) => { for (const e of game.world.query({ x, y, r })) getShow().blaze.wound(e); };
  /** Distance from (x, y) to the edge of e's footprint, or to e itself when it has none. */
  function edge(e, x, y) {
    if (e.tx === undefined || !(e.fw > 0)) return Math.hypot(e.x - x, e.y - y);
    return Math.hypot(Math.max(0, e.tx - x, x - e.tx - e.fw), Math.max(0, e.ty - y, y - e.ty - (e.fh ?? e.fw)));
  }
  /** Dry land within r of (x, y) that no building covers; (x, y) itself when a dozen tries find none. */
  function openSpot(x, y, r) {
    for (let i = 0; i < 12; i++) {
      const a = game.rng.next() * Math.PI * 2, d = Math.sqrt(game.rng.next()) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const tx = Math.floor(px), ty = Math.floor(py);
      if (!game.world.inBounds(tx, ty) || game.world.ground[ty * game.world.w + tx] <= GROUND.SHALLOW) continue;
      if (!game.world.query({ kind: 'building', x: px, y: py, r: 3 }).some((b) => edge(b, px, py) < 0.15)) return { x: px, y: py };
    }
    return { x, y };
  }
  /** The meteor itself: an ore rock in its crater. In a town, where a rock would block the rebuilding,
   * it breaks into heaps of ore instead. In the sea it is simply gone. */
  function leaveOre(x, y, size) {
    const { world } = game, tx = Math.floor(x), ty = Math.floor(y);
    if (!world.inBounds(tx, ty) || world.ground[ty * world.w + tx] <= GROUND.SHALLOW) return;
    if (!world.query({ kind: 'building', x, y, r: 5 }).some((b) => edge(b, x, y) < 2)) {
      world.spawn('rock', { x, y, vx: 0, vy: 0, vz: 0, size, grabbable: true, hp: 1, ore: true, sprite: getSprite('rock', { size, ore: true }) });
      return;
    }
    for (let i = 0; i < 3; i++) {
      const at = openSpot(x, y, 1.6);
      world.spawn('ore', { x: at.x, y: at.y, z: ground(at.x, at.y), vx: 0, vy: 0, vz: 0, amount: 100, grabbable: true, carriedBy: null, madeBy: 'village' });
    }
  }

  function update(dt) {
    time += dt;
    // rain: growth, extinguishing, the per-tick event; then let finished clouds drift off
    for (let i = rains.length - 1; i >= 0; i--) {
      const r = rains[i];
      if (time >= r.until) {
        rains.splice(i, 1);
      }
    }
    const R = TUNING.rain;
    for (const r of rains) {
      for (const e of game.world.query({ x: r.x, y: r.y, r: r.r })) {
        if (typeof e.growth === 'number') e.growth = Math.min(1, e.growth + R.growthRate * dt);
        if (e.burning > 0) e.burning = Math.max(0, e.burning - dt / R.extinguishTime);
      }
      game.events.emit('rain', { x: r.x, y: r.y, r: r.r, dt });
    }
    // due actions (an action may queue more; those wait for their own time)
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].at <= time + 1e-9) {
        const [q] = queue.splice(i, 1);
        i--;
        q.fn();
      }
    }
    for (let i = flashes.length - 1; i >= 0; i--) if (time >= flashes[i].until) flashes.splice(i, 1);
  }

  /** Strength 0..1 of the screen flash right now. */
  function flash() {
    let k = 0;
    for (const f of flashes) k = Math.max(k, f.k * (1 - (time - f.at) / (f.until - f.at)));
    return Math.max(0, k);
  }

  function spawnFizzle(x, y, z) { spawn(FX.fizzle(seed()), x, y, z); }

  const save = () => ({ time, rains });
  function load(s) {
    queue.length = rains.length = flashes.length = 0;
    time = s?.time ?? 0;
    for (const r of s?.rains ?? []) { rains.push(r); getShow().rain(r.x, r.y, r.until - time); }
  }

  return { save, load, get pending() { return queue.length; }, apply, update, isWet, flash, spawnFizzle, rains, get time() { return time; } };
}
