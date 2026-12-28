// What each miracle does to the world once cast. How it looks is in show.js. Effects with a delay
// (the fire ring reaching its targets, the heal ring rolling out, the lightning bolt landing) are
// queued on the miracles clock so the world changes when the picture does.
import { TUNING } from './tuning.js';
import { FX, PX_PER_TILE } from './fx.js';
import { getSprite } from '../art/registry.js';
import { GROUND } from '../terrain/cache.js';

/** Entity kinds a heal restores hp to (see apply.heal). */
const HEALS = new Set(['villager', 'creature', 'building', 'tree']);

export function createEffects(game, { getFire, getShow, blame }) {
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

  // Each returns when its act counts: { at: seconds from now, awe() }. The bar pays when the thing lands.
  const A = TUNING.awe;
  const seen = (x, y, r) => game.world.query({ kind: 'villager', x, y, r: r + 6 }).filter((v) => v.hp > 0 && !(v.dying > 0)).length * A.seen;
  const standing = (x, y, r) => game.world.query({ kind: 'building', x, y, r: r + 2 }).filter((b) => b.hp > 0 && b.stage !== 'wrecked' && edge(b, x, y) <= r).map((b) => [b, b.hp]);
  /** What a blow did to the buildings listed before it. */
  const toll = (list) => list.reduce((n, [b, hp]) => n + (b.hp <= 0 ? A.fallen + (b.type === 'temple' ? A.temple : 0) : b.hp < hp - 0.05 ? A.hurt : 0), 0);
  /** How much of a show miracle m would be at (x, y), about: the crowd, and the houses it would hurt. */
  const impression = (m, x, y, r) => 1 + seen(x, y, r) * (m === 'bounty' ? 1.5 : 1) + (TUNING.weights[m] < 0 ? standing(x, y, r).length * A.hurt : 0);
  let follow = -Infinity;

  /** Kind miracles in the other village: the crowd is told, the spot stays blessed, a few leave at once. */
  function bless(x, y, r) {
    getShow().bless(x, y, r);
    const ring = game.systems.alignment?.ring?.(), sim = game.systems.village?.sim, F = TUNING.follow;
    if (!ring || !sim?.ready || game.state.won || Math.hypot(x - ring.x, y - ring.y) > ring.r || time - follow < F.rest) return;
    if (game.world.query({ kind: 'villager', x, y, r: r + 6 }).filter((v) => v.owner === 'rival').length < F.crowd) return;
    follow = time;
    later(3.2, () => sim.migrate({ how: 'awe', count: F.count })); // once they have knelt and danced
  }

  const MIGHT = TUNING.mighty;
  const wide = (r, big) => (big ? r * MIGHT.reach : r);
  let twisters = []; // fire that walks: { x, y, cx, cy, h, left, next }

  /** Each takes where it falls and { big, joke, due }: `big` a mighty one, `joke` true where home.js plays
   * something in place of the harm, `due` when it only makes amends (nothing is blessed then). */
  const apply = {
    rain(x, y, { big, due } = {}) {
      const R = TUNING.rain, r = wide(R.radius, big);
      getShow().rain(x, y, R.duration, big);
      rains.push({ x, y, r, until: time + R.duration, big });
      if (!due) later(1, () => bless(x, y, r));
      return { at: 1, awe: () => 1 + seen(x, y, r) };
    },
    fire(x, y, { big, joke } = {}) {
      const F = TUNING.fire, r = wide(F.radius, big);
      if (joke) return { at: F.igniteDelay, awe: () => 1 };
      getShow().fire(x, y, big);
      later(F.igniteDelay, () => {
        for (const e of game.world.query({ x, y, r })) getFire().ignite(e, F.startBurning, 'player');
      });
      if (big) later(0.5, () => { twisters.push({ x, y, cx: x, cy: y, h: game.rng.next() * Math.PI * 2, left: MIGHT.twister, next: 0 }); });
      return { at: F.igniteDelay, awe: () => 1 + standing(x, y, r).length * A.hurt + seen(x, y, r) };
    },
    heal(x, y, { big, due } = {}) {
      const H = TUNING.heal, r = wide(H.radius, big);
      let good = 0;
      for (let k = 0; k < (big ? 3 : 1); k++) later(k * 0.7, () => spawn(FX.heal(Math.round(r * PX_PER_TILE * (1 - k * 0.22)), seed()), x, y));
      getShow().heal(x, y, big);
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
        for (const e of game.world.query({ x, y, r })) {
          if (e.kind === 'villager' && e.dying > 0 && !e.held) {
            // the dying get up again: a heal in time undoes the worst
            e.dying = 0; e.hp = H.amount; e.burning = 0; e.grabbable = true; e.pose = 'idle'; e.wait = 1;
            good += A.saved;
            getShow().mended(e, true);
            game.events.emit('villager-saved', { id: e.id, x: e.x, y: e.y });
          } else if (HEALS.has(e.kind) && typeof e.hp === 'number' && e.hp > 0) {
            if (e.hp < 0.98) good += A.mended;
            if (e.hp < 1) getShow().mended(e, e.hp < 0.5 && e.kind === 'villager');
            e.hp = Math.min(1, e.hp + H.amount);
            if (e.kind === 'villager' && e.hunger > 0) e.hunger = 0; // fed and rested
          }
        }
        game.events.emit('heal', { x, y, r, amount: H.amount, mighty: !!big });
        if (!due) bless(x, y, r);
      });
      return { at: H.delay, awe: () => 1 + good + seen(x, y, r) };
    },
    lightning(x, y, { big, joke } = {}) {
      const L = TUNING.lightning;
      let done = 0;
      if (big && !joke) done += chain(x, y);
      spawn(FX.lightning(seed()), x, y);
      getShow().lightning(x, y, L.strokes[0]);
      L.strokes.forEach((t, i) => {
        later(t, () => {
          flashes.push({ at: time, until: time + L.flashTime, k: L.flash[i] ?? 0.3 });
          getShow().strike(x, y, i, joke);
          if (i > 0 || joke) return;
          const before = standing(x, y, L.damageRadius);
          const tree = game.world.query({ kind: 'tree', x, y, r: L.damageRadius }).sort((a, b) => dist2(a, x, y) - dist2(b, x, y) || a.id - b.id)[0];
          if (tree) { getShow().splitTree(tree); tree.hp = Math.min(tree.hp ?? 1, 0.7); }
          for (const [b] of before) { b.hp = Math.max(0, b.hp - (edge(b, x, y) <= 0 ? L.directDamage : L.buildingDamage)); if (edge(b, x, y) <= 0) getShow().crack(b, x, y); }
          for (const e of game.world.query({ x, y, r: L.damageRadius })) {
            const d2 = dist2(e, x, y);
            if (e.kind === 'villager' && d2 <= L.killRadius ** 2 && typeof e.hp === 'number') e.hp = 0;
            if (d2 <= L.igniteRadius ** 2) getFire().ignite(e, TUNING.fire.startBurning, 'player');
          }
          done += toll(before);
          fault(before, x, y, L.damageRadius);
          wounds(x, y, L.damageRadius);
          game.events.emit('strike', { x, y, r: L.damageRadius, power: 1 });
        });
      });
      return { at: L.strokes[0], awe: () => 1 + done + seen(x, y, L.damageRadius) };
    },
    bounty(x, y, { big, due } = {}) {
      const B = TUNING.bounty, r = wide(B.radius, big);
      getShow().bounty(x, y, big);
      // a mighty one is a feast: as much again, all of it melons
      const drops = big ? [...B.drops, ...B.drops.map(([, amount]) => ['melon', amount])] : B.drops, every = big ? B.every * 0.6 : B.every;
      drops.forEach(([kind, amount], i) => {
        const at = openSpot(x, y, r), wait = B.first + i * every, melon = kind === 'melon';
        getShow().drop(kind, at.x, at.y, wait);
        later(wait, () => {
          game.world.spawn(melon ? 'grain' : kind, { x: at.x, y: at.y, z: ground(at.x, at.y), vx: 0, vy: 0, vz: 0, amount, grabbable: true, carriedBy: null, madeBy: 'village', ...(melon ? { heap: 'melon', sprite: getSprite('melon') } : null) });
        });
      });
      later(B.first + drops.length * every, () => { game.events.emit('bounty', { x, y, r }); if (!due) bless(x, y, r); });
      return { at: B.first, awe: () => 1 + 1.5 * seen(x, y, r) };
    },
    meteor(x, y, { big, joke } = {}) {
      const M = TUNING.meteor;
      let done = 0;
      getShow().meteor(x, y, M.fall);
      if (joke) return { at: M.fall, awe: () => 1 + seen(x, y, M.radius + 8) };
      if (big) for (let i = 0; i < MIGHT.shower; i++) { // a shower: small ones all round the first
        const a = (i / MIGHT.shower) * Math.PI * 2 + 0.6, px = x + Math.cos(a) * 3.4, py = y + Math.sin(a) * 3.4;
        later(0.25 + i * 0.3, () => { getShow().meteor(px, py, M.fall, true); later(M.fall, () => { done += pebble(px, py); }); });
      }
      later(M.fall, () => {
        flashes.push({ at: time, until: time + 0.18, k: 0.6 });
        getShow().impact(x, y);
        const before = standing(x, y, M.buildingDamage.at(-1)[0]);
        for (const [b] of before) {
          const d = edge(b, x, y), hit = M.buildingDamage.find(([r]) => d <= r);
          b.blasted = true;
          if (hit) b.hp = Math.max(0, b.hp - hit[1]);
        }
        done += toll(before);
        fault(before, x, y, M.radius + 2);
        for (const [b, hp] of before) if (b.hp < hp) getShow().shatter(b, x, y, b.hp <= 0);
        for (const e of game.world.query({ x, y, r: M.radius + 2 })) {
          const d = Math.max(0, edge(e, x, y));
          if (e.kind === 'villager' && d <= M.killRadius && typeof e.hp === 'number') e.hp = 0;
          if (e.kind === 'tree' && d <= M.killRadius) e.hp = Math.min(e.hp ?? 1, 0.25);
          if (d <= (e.kind === 'building' ? M.igniteBuildings : M.igniteRadius)) getFire().ignite(e, TUNING.fire.startBurning, 'player');
        }
        wounds(x, y, M.radius + 2);
        blast(x, y);
        leaveOre(x, y, M.oreRock);
        game.events.emit('strike', { x, y, r: M.radius, power: 2 });
        game.events.emit('meteor-impact', { x, y, r: M.radius });
      });
      return { at: M.fall, awe: () => 1 + done + seen(x, y, M.radius) };
    },
  };

  /** Remembers what a blow did as the player's doing: the buildings it hurt and whoever fell. */
  function fault(before, x, y, r) {
    for (const [b, hp] of before) if (b.hp < hp) blame(b);
    for (const v of game.world.query({ kind: 'villager', x, y, r })) if (!(v.hp > 0)) blame(v);
  }
  /** One of a shower: it breaks roofs and lights trees, and that is all. */
  function pebble(x, y) {
    getShow().impact(x, y, true);
    const before = standing(x, y, 2.4);
    for (const [b] of before) { b.blasted = true; b.hp = Math.max(0, b.hp - (edge(b, x, y) <= 0.4 ? 0.6 : 0.25)); }
    for (const [b, hp] of before) if (b.hp < hp) getShow().shatter(b, x, y, b.hp <= 0);
    fault(before, x, y, 1);
    for (const e of game.world.query({ kind: 'tree', x, y, r: 1.4 })) getFire().ignite(e, 1, 'player');
    game.events.emit('meteor-impact', { x, y, r: 1.4, small: true });
    return toll(before);
  }
  /** Mighty lightning leaps on from what it hits: to the nearest trees and houses not yet touched, one
   * after the other. The player's own houses only when the bolt was meant for one. */
  function chain(x, y) {
    const L = TUNING.lightning, own = standing(x, y, 0.5).some(([b]) => b.owner === 'player'), hit = new Set();
    let from = { x, y }, done = 0;
    for (let k = 0; k < MIGHT.chain; k++) {
      const next = game.world.query({ x: from.x, y: from.y, r: MIGHT.chainReach })
        .filter((e) => !hit.has(e.id) && Math.hypot(e.x - x, e.y - y) > 1.6 && Math.hypot(e.x - from.x, e.y - from.y) > 1.2 && (e.kind === 'tree' || (e.kind === 'building' && e.hp > 0 && e.stage !== 'wrecked' && (own || e.owner !== 'player'))))
        .sort((a, b) => (a.kind === 'building' ? 0 : 1) - (b.kind === 'building' ? 0 : 1) || dist2(a, from.x, from.y) - dist2(b, from.x, from.y) || a.id - b.id)[0];
      if (!next) break;
      hit.add(next.id);
      const a = from, at = L.strokes[0] + 0.14 * (k + 1), to = { x: next.x, y: next.y };
      later(at, () => {
        getShow().arc(a.x, a.y, to.x, to.y);
        getShow().strike(to.x, to.y, 0);
        if (game.world.get(next.id) !== next) return;
        const before = next.kind === 'building' ? [[next, next.hp]] : [];
        if (before.length) { next.hp = Math.max(0, next.hp - 0.4); getShow().crack(next, to.x, to.y); }
        else getShow().splitTree(next);
        getFire().ignite(next, TUNING.fire.startBurning, 'player');
        fault(before, to.x, to.y, 0.8);
        game.events.emit('strike', { x: to.x, y: to.y, r: 0.8, power: 1, chain: true });
      });
      if (next.kind === 'building') done += A.hurt;
      from = to;
    }
    return done;
  }
  /** A fire tornado wanders round where it was let loose, and lights what it touches. */
  function walkTwisters(dt) {
    for (const t of twisters) {
      t.left -= dt;
      const home = Math.atan2(t.cy - t.y, t.cx - t.x), out = Math.hypot(t.cx - t.x, t.cy - t.y);
      t.h += (game.rng.next() - 0.5) * 7 * dt + (out > 3 ? Math.sin(home - t.h) * 4 * dt : 0);
      t.x += Math.cos(t.h) * MIGHT.twisterSpeed * dt; t.y += Math.sin(t.h) * MIGHT.twisterSpeed * dt;
      if ((t.next -= dt) > 0) continue;
      t.next = 0.25;
      if (isWet(t.x, t.y)) { t.left = 0; continue; }
      getShow().singe(t.x, t.y);
      for (const e of game.world.query({ x: t.x, y: t.y, r: 1.6 })) if (e.kind !== 'building' || edge(e, t.x, t.y) < 0.3) getFire().ignite(e, TUNING.fire.startBurning, 'player');
    }
    if (twisters.some((t) => t.left <= 0)) twisters = twisters.filter((t) => t.left > 0);
  }

  /** Throws people, trees and loose things outward, through the hand's own flight, so they land, bounce,
   * get dizzy or sink like anything thrown. Never fast enough to kill by itself (HAND.lethalSpeed). */
  function blast(x, y) {
    const M = TUNING.meteor, launch = game.systems.hand?.launch;
    if (!launch) return;
    let trees = 0;
    for (const e of game.world.query({ x, y, r: M.blast })) {
      const d = Math.hypot(e.x - x, e.y - y), k = 1 - d / M.blast;
      const loose = e.kind === 'wood' || e.kind === 'grain' || e.kind === 'ore' || (e.kind === 'rock' && e.size < 3);
      if (e.held || e.airborne || e.sinking || e.carriedBy != null || (e.kind === 'villager' ? !(e.hp > 0) || e.dying > 0 : e.kind === 'tree' ? d < 1 || (e.growth ?? 1) < 0.5 || trees >= M.blastTrees : !loose)) continue;
      const a = d > 0.1 ? Math.atan2(e.y - y, e.x - x) : e.id * 2.4, v = (e.kind === 'tree' ? 2.5 : 3.5) + 4.5 * k, up = 6 + 5 * k;
      if (e.kind === 'tree') { trees++; e.uprooted = true; }
      launch(e, Math.cos(a) * v, Math.sin(a) * v, up, false);
      if (e.kind === 'villager') game.events.emit('release', { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: up, thrown: true, by: 'blast' });
    }
  }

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
    if (twisters.length) walkTwisters(dt);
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

  const save = () => ({ time, follow, rains, twisters });
  function load(s) {
    queue.length = rains.length = flashes.length = 0;
    time = s?.time ?? 0;
    follow = s?.follow ?? -Infinity;
    twisters = s?.twisters ?? [];
    for (const r of s?.rains ?? []) { rains.push(r); getShow().rain(r.x, r.y, r.until - time, r.big); }
  }

  return { save, load, get twisters() { return twisters; }, get pending() { return queue.length; }, impression, apply, later, update, isWet, flash, spawnFizzle, rains, get time() { return time; } };
}
