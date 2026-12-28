// Creature system: one giant driven by the creature brain (src/creature/brain.js). It senses the
// world around it, offers the brain verb:target candidates, walks to the chosen target and acts on
// the world. It is a helper: src/creature/care.js holds the one rule about harm, asked when the
// candidates are listed and again when an act arrives, starts and finishes.
//
// Jobs, each offered only while the village needs it and scored by how much (tunables `use`):
//   water:building  put out a fire on a player building (it drops other things for one nearby)
//   haul:wood       wood from the ground, a tree or a store to a site short of wood; else, while the
//                   stores are low on wood, loose wood or a tree to a store
//   water:field     water a growing field that has had no rain and none of its water lately
//   haul:rock       an ore rock to a store, while ore is low
// Wood already on its way in a builder's arms counts as delivered, and a tree a forester has picked is
// left to them. A job that no longer needs doing is dropped on the way. Otherwise it eats (spare
// grain, or leaves off a tree), sleeps, plays, or drifts home. Sent somewhere (tether), it does the
// same round that spot for a while; sent to the rival village it may also act on that village.
//
// Stroke and slap events teach the brain, which shifts what it prefers among what is allowed. A slap
// also stops the act under way and keeps the giant off it for slapPause seconds. A multi-stage act
// (haul) takes its credit time from its completion (complete()). A haul's destination is checked again
// when the load goes in: a load with nowhere to go is set down.
//
// Spawn: like the village, the system is inert until setup() is called after world.loadMap() with a
// map that has sites.creatureStart; setup() spawns one creature there (a later loadMap clears it):
//   game.world.loadMap(buildIsland()); game.systems.village.setup(); game.systems.creature.setup();
// Spawning on every map load would put a giant into the hand, miracles and village checks, which do
// not expect one.
// API on game.systems.creature: entity, brain, state(), setup(), debug { candidateFilter, holdHunger }.
// Sprites: the painter's when it exists, else src/creature/placeholder-art.js (imported below).
// Shared state written: game.state.creatureThought = { key, judged, until, feedback }.
// Events emitted: act { actor: 'creature', verb, target, weight, x, y }; release and landed for
// what it throws (so the village treats a thrown villager as airborne). update(dt) never touches the
// DOM; draw(ctx) only picks the sprite and LUT.
import { createBrain } from '../creature/brain.js';
import { createCreaturePaths } from '../creature/path.js';
import { CREATURE as T } from '../creature/tunables.js';
import { createCare } from '../creature/care.js';
import { woodIn, oreIn } from '../village/config.js';
import { removeTree } from '../village/sim.js';
import { stepBody, predictLanding } from '../hand/flight.js';
import { HAND } from '../hand/tunables.js';
import { VILLAGE } from '../village/config.js';
import { putWood, storeRoom } from '../village/sim.js';
import { getSprite } from '../art/registry.js';
import { makeLut } from '../art/lut.js';
import { createLook } from '../creature/look.js';
import '../creature/placeholder-art.js'; // creature and dung stand-ins until the painter lands

// Frame counts per pose from the creature painter when it exists (browser build); 1 otherwise.
let FRAMES = {};
try {
  for (const mod of Object.values(import.meta.glob('../art/painters/creature.js', { eager: true }))) FRAMES = mod.CREATURE_FRAMES ?? FRAMES;
} catch {
  FRAMES = {}; // node: import.meta.glob is undefined
}

const VERB_POSE = { eat: 'eat', throw: 'throw', smash: 'smash', haul: 'haul', water: 'water', play: 'play', sleep: 'sleep', poop: 'poop', idle: 'idle', wander: 'idle' };

export function create(game) {
  const { world, events } = game;
  game.state ??= {};
  const paths = createCreaturePaths(world, T.maxStep);
  const brain = createBrain({ rng: () => game.rng.next(), params: T.brainParams });
  const debug = { candidateFilter: null, holdHunger: null };

  let mapRef = null;
  let wanted = false; // setup() called on this map
  let entity = null;
  let time = 0;
  let act = null; // current action, see start()
  let wait = 0;
  let tether = null; // { x, y, arrived, until, atRival }: atRival = an order to go to the rival village
  let feedbackShow = null; // { kind, judged, until }
  let poseOverride = null; // { pose, until }
  let pose = 'idle', animT = 0, facing = 'se';
  let gut = 0;
  let lastChoice = null;
  const avoid = new Map(); // entity id -> sim time until which it is not offered again (could not be used)
  const paused = new Map(); // action key -> sim time until which it is not offered (slapped)
  const wet = new Map(); // field id -> sim time until which its last watering lasts
  let alarmT = 0; // sim time of the next look for fires
  const care = createCare(world, { order: () => tether });
  const dung = new Map(); // id -> seconds of fertilizing left
  const flights = new Map(); // id -> body { x, y, z, vx, vy, vz }
  const look = createLook(game); // what is drawn while game.motion is on; never read by the sim
  const history = []; // { t, key, phase: 'start'|'complete'|'abort' }, last 400

  const tileOf = (e) => Math.floor(e.y) * world.w + Math.floor(e.x);
  const tileX = (i) => (i % world.w) + 0.5;
  const tileY = (i) => ((i / world.w) | 0) + 0.5;
  const live = (e) => e && world.get(e.id) === e;
  const note = (key, phase, effect) => { history.push({ t: time, key, phase, effect }); if (history.length > 400) history.shift(); };

  // ---- spawn and map changes -------------------------------------------------------------------

  function sync() {
    if (world.height !== mapRef) {
      mapRef = world.height;
      wanted = false;
      entity = null; act = null; tether = null; wait = 0; alarmT = 0;
      avoid.clear(); paused.clear(); wet.clear();
      dung.clear(); flights.clear();
      look.reset();
    }
    if (!entity && wanted && world.sites?.creatureStart) spawn();
    return !!entity;
  }

  function spawn(x, y) {
    const s = world.sites.creatureStart;
    x ??= Math.floor(s.x) + 0.5;
    y ??= Math.floor(s.y) + 0.5;
    entity = world.spawn('creature', { x, y, vx: 0, vy: 0, vz: 0, hp: 1, grabbable: false, flammable: false, burning: 0 });
  }

  function setup() {
    if (!world.sites?.creatureStart) throw new Error('creature.setup: map needs sites.creatureStart');
    sync();
    wanted = true;
    sync();
    return entity;
  }

  // ---- held and thrown things --------------------------------------------------------------------

  function hold(obj) {
    obj.held = true;
    obj.carriedBy = entity.id;
    act.holdId = obj.id;
  }
  function letGo(drop = true) {
    const obj = act?.holdId != null ? world.get(act.holdId) : null;
    if (act) act.holdId = null;
    if (!obj) return null;
    obj.held = false;
    obj.carriedBy = null;
    if (drop) setDown(obj);
    return obj;
  }
  /** Puts obj on the ground at the giant's feet. A rock or tree would block the spot, so one goes back
   * where it was taken from, or (carried off since) to the nearest open tile clear of buildings. */
  function setDown(obj) {
    let { x, y } = entity;
    if (obj.kind === 'rock' || obj.kind === 'tree') {
      if (act?.from && act.stage === 0) {
        ({ x, y } = act.from);
        if (act.rooted) obj.uprooted = false; // back in its hole: it spreads and is replanted as before
      }
      else ({ x, y } = openSpot(x, y));
    }
    world.move(obj, x, y, world.heightAt(x, y));
  }
  function openSpot(x, y) {
    const cx = Math.floor(x), cy = Math.floor(y), near = world.query({ kind: 'building', x, y, r: 14 });
    let best = { x, y }, bd = Infinity;
    for (let ty = cy - 8; ty <= cy + 8; ty++) for (let tx = cx - 8; tx <= cx + 8; tx++) {
      const px = tx + 0.5, py = ty + 0.5, d = Math.hypot(px - x, py - y);
      if (d >= bd || !paths.walkable(tx, ty) || near.some((b) => care.edge(b, px, py) < 1)) continue;
      best = { x: px, y: py }; bd = d;
    }
    return best;
  }

  function launch(obj, vx, vy, vz) {
    flights.set(obj.id, { x: obj.x, y: obj.y, z: obj.z, vx, vy, vz });
    obj.airborne = true;
    obj.vx = vx; obj.vy = vy; obj.vz = vz;
    events.emit('release', { entityId: obj.id, kind: obj.kind, miracle: obj.miracle, x: obj.x, y: obj.y, z: obj.z, vx, vy, vz, by: 'creature' });
  }

  // The hand catching something the creature threw takes it over at once (round 46). The `held`
  // test in stepFlights alone missed a press and a release between two ticks: the hand's own
  // flight started, `held` was false again by the next update, and both flights moved and landed
  // the same object.
  events.on('grab', ({ entityId }) => { flights.delete(entityId); });

  function stepFlights(dt) {
    const bounds = { w: world.w, h: world.h };
    for (const [id, f] of flights) {
      const obj = world.get(id);
      if (!obj || obj.held) { flights.delete(id); continue; }
      const c = stepBody(f, dt, world.heightAt, HAND.gravity, bounds);
      if (!c) { world.move(obj, f.x, f.y, f.z); continue; }
      // Contact: the hand's landing rule (a fast landing or water kills a villager), no bounce.
      flights.delete(id);
      const speed = Math.hypot(f.vx, f.vy, f.vz);
      const t = world.tile(Math.floor(f.x), Math.floor(f.y));
      let water = !t || t.ground <= HAND.waterGround;
      // Won over while in the air (its own throw can tip the rival village): now one of the player's,
      // so it comes down unhurt, on land.
      const safe = obj.kind === 'villager' && care.ours(obj);
      if (safe && water) { Object.assign(f, openSpot(f.x, f.y)); water = !paths.walkable(Math.floor(f.x), Math.floor(f.y)); }
      if (!safe && obj.kind === 'villager' && (obj.hp ?? 1) > 0 && (speed > HAND.lethalSpeed || water)) obj.hp = 0;
      world.move(obj, f.x, f.y, world.heightAt(f.x, f.y));
      obj.vx = obj.vy = obj.vz = 0;
      obj.airborne = false;
      events.emit('landed', { entityId: id, speed, kind: obj.kind, x: f.x, y: f.y, z: obj.z, water, by: 'creature' });
      if (water && obj.kind !== 'villager' && live(obj)) world.remove(id);
    }
  }

  function stepDung(dt) {
    for (const [id, left] of dung) {
      const d = world.get(id);
      if (!d || left <= 0) { if (d) world.remove(id); dung.delete(id); continue; }
      dung.set(id, left - dt);
      let best = null, bd = T.dungRadius;
      for (const f of world.query({ kind: 'building', x: d.x, y: d.y, r: T.dungRadius + 2 })) {
        if (f.type !== 'field' || f.stage !== 'done' || !(f.hp > 0)) continue;
        const dd = Math.hypot(f.x - d.x, f.y - d.y);
        if (dd <= bd) { bd = dd; best = f; }
      }
      if (best && best.growth < 1) best.growth = Math.min(1, best.growth + T.dungGrowth * dt);
    }
  }

  // ---- sensing ---------------------------------------------------------------------------------

  const usableBuilding = (b) => b.hp > 0 && b.stage !== 'wrecked';
  const free = (o) => !o.held && !o.airborne && !o.sinking && !o.carriedBy && !flights.has(o.id);
  const playerPile = (b) => b.type === 'store' && b.owner === 'player' && b.stage === 'done' && usableBuilding(b);
  const needsWood = (b) => b.stage === 'blueprint' && usableBuilding(b) && b.owner === 'player' && (b.woodHave ?? 0) < (b.woodCost ?? 0);
  // While tethered, a load only goes to a site or store by the tether point, so a haul never walks it
  // away from where the player sent it.
  const byTether = (b) => !tether || Math.hypot(b.x - tether.x, b.y - tether.y) <= T.tetherRadius + T.reach;
  const stockOf = (list, kind) => list.reduce((s, b) => s + (playerPile(b) ? b[kind] ?? 0 : 0), 0);
  const woodLow = (all) => stockOf(all, 'wood') < VILLAGE.woodTarget;
  const oreLow = (all) => stockOf(all, 'ore') < VILLAGE.oreTarget;
  const villageSim = () => { const s = game.systems.village?.sim; return s?.ready ? s : null; };

  /** What villagers have in hand: `wood` = site id -> wood on its way there in builders' arms,
   * `trees` = ids of trees foresters have picked. */
  function underWay() {
    const wood = new Map(), trees = new Set();
    for (const v of world.query({ kind: 'villager' })) {
      if (v.job === 'forester' && v.target) trees.add(v.target);
      if (v.job !== 'builder' || !v.carry || !v.target) continue;
      const it = world.get(v.carry);
      if (it?.kind === 'wood') wood.set(v.target, (wood.get(v.target) ?? 0) + (it.amount ?? 1));
    }
    return { wood, trees };
  }
  /** Wood a site still lacks once what builders are carrying to it is in. */
  const lacks = (b, uw) => (needsWood(b) && !(b.burning > 0) ? b.woodCost - (b.woodHave ?? 0) - (uw.wood.get(b.id) ?? 0) : 0);

  /** Where a load of `kind` goes: wood to the nearest reachable site that lacks some, else the nearest
   * store with room (`sitesOnly`: never a store, for wood taken from one). { b, g } with the path
   * goal, or null. */
  function haulDest(f, kind = 'wood', sitesOnly = false) {
    const all = world.query({ kind: 'building' }).filter(byTether);
    const uw = kind === 'wood' ? underWay() : null;
    const nearest = (list) => {
      let dest = null, bd = Infinity;
      for (const b of list) {
        const g = paths.goalNear(f, b.x, b.y, T.reach);
        if (g >= 0 && f.dist[g] < bd) { bd = f.dist[g]; dest = { b, g }; }
      }
      return dest;
    };
    return (uw && nearest(all.filter((b) => lacks(b, uw) >= 1))) ||
      (sitesOnly ? null : nearest(all.filter((b) => playerPile(b) && !(b.burning > 0) && storeRoom(b, kind) >= 1)));
  }

  /** One candidate per verb:target key: the allowed, reachable target with the shortest trip. */
  function candidates(f, cx, cy, R) {
    const best = new Map();
    const { use: U } = T;
    const barred = (map, k) => { const until = map.get(k); if (until === undefined) return false; if (time < until) return true; map.delete(k); return false; };
    /** `use`: what the job is worth; `onward`: tiles still to go from the target with a load. */
    const add = (key, e, { use = 0, onward = 0 } = {}) => {
      if (barred(paused, key)) return;
      if (e && barred(avoid, e.id)) return;
      const goal = e ? paths.goalNear(f, e.x, e.y, T.reach) : f.start;
      if (goal < 0 || !Number.isFinite(f.dist[goal])) return;
      const trip = f.dist[goal] + onward, prev = best.get(key);
      const worth = use > 0 && e ? use - Math.min(T.tripMax, trip * T.tripCost) : use;
      if (prev && (prev.use > worth || (prev.use === worth && prev.trip <= trip))) return;
      if (e && !care.allows(key.slice(0, key.indexOf(':')), e)) return; // asked last: it costs the most
      best.set(key, { key, satisfies: T.satisfies[key], use: worth, trip, target: e ? { id: e.id, kind: e.kind, x: e.x, y: e.y } : null, goal, dist: f.dist[goal] });
    };
    const near = (kind, r = R) => world.query({ kind, x: cx, y: cy, r });
    const grown = (tr) => free(tr) && (tr.growth ?? 1) >= 0.5 && !(tr.burning > 0);
    const all = world.query({ kind: 'building' });
    const inArea = (b) => !tether || Math.hypot(b.x - tether.x, b.y - tether.y) <= R;
    const hungryVillage = care.grain() < care.reserve();

    // ---- buildings: fires and fields of the player's anywhere (or by the tether), the rest close by
    for (const b of all) {
      if (!usableBuilding(b) || !inArea(b)) continue;
      const mine = care.ours(b), close = Math.hypot(b.x - cx, b.y - cy) <= R;
      if (mine && b.burning > 0) add('water:building', b, { use: U.fire });
      else if (thirsty(b)) add('water:field', b, { use: !mine ? U.orderKind : hungryVillage ? U.waterHungry : U.water });
      if (b.stage === 'done' && ((b.type === 'store' && b.grain >= 1) || (b.type === 'field' && b.growth >= 1)) && (close || brain.needs.hunger >= T.farFoodHunger)) add('eat:grain', b);
      // stone temples: chipped, never wrecked
      if (close && (b.type !== 'temple' || b.hp - T.smashDamage >= VILLAGE.templeMinHp - 1e-9)) add('smash:building', b, { use: U.orderRough });
    }
    for (const v of near('villager')) {
      if (!(v.hp > 0) || v.dying > 0 || !free(v)) continue;
      add('eat:villager', v);
      if (brain.canThrow) add('throw:villager', v, { use: U.orderRough });
    }

    // ---- wood and ore
    const uw = underWay();
    const dests = all.filter(byTether);
    const sites = dests.filter((b) => lacks(b, uw) >= 1);
    const stores = dests.filter((b) => playerPile(b) && !(b.burning > 0));
    const toSite = sites.length > 0;
    const goals = (toSite ? sites : woodLow(all) ? stores.filter((b) => storeRoom(b, 'wood') >= 1) : [])
      .map((b) => { const g = paths.goalNear(f, b.x, b.y, T.reach); return { b, d: g >= 0 ? f.dist[g] : Infinity }; })
      .filter((g) => Number.isFinite(g.d)).sort((a, b) => a.d - b.d || a.b.id - b.b.id).slice(0, 3).map((g) => g.b);
    const onwardTo = (e, list) => list.reduce((m, b) => Math.min(m, Math.hypot(b.x - e.x, b.y - e.y)), Infinity);
    const around = (kind, r, spots) => {
      const seen = new Set();
      for (const s of spots) for (const e of world.query({ kind, x: s.x, y: s.y, r })) seen.add(e);
      return seen;
    };
    if (goals.length) {
      const use = toSite ? U.site : U.wood * (1 - 0.5 * stockOf(all, 'wood') / VILLAGE.woodTarget);
      const r = !tether ? T.woodRange : toSite ? T.tetherFetch : R;
      const spots = tether ? [tether] : [{ x: cx, y: cy }, ...goals];
      for (const w of around('wood', r, spots)) if (free(w)) add('haul:wood', w, { use, onward: onwardTo(w, goals) });
      for (const tr of around('tree', r, spots)) if (grown(tr) && !uw.trees.has(tr.id)) add('haul:wood', tr, { use, onward: onwardTo(tr, goals) });
      if (toSite) for (const s of all) if (playerPile(s) && s.wood >= 1 && !(s.burning > 0) && (!tether || Math.hypot(s.x - tether.x, s.y - tether.y) <= r)) add('haul:wood', s, { use, onward: onwardTo(s, goals) });
    }
    const oreStores = villageSim() && oreLow(all) ? stores.filter((b) => storeRoom(b, 'ore') >= 1) : [];
    if (oreStores.length) {
      const spots = tether ? [tether] : [{ x: cx, y: cy }, ...oreStores];
      for (const r of around('rock', tether ? R : T.oreRange, spots)) if (free(r) && oreIn(r) >= 1) add('haul:rock', r, { use: U.ore, onward: onwardTo(r, oreStores) });
    }

    // ---- food, play and rest
    const trees = near('tree').filter(grown);
    for (const tr of trees) add('eat:tree', tr);
    if (!tether && !best.has('eat:tree') && brain.needs.hunger >= T.farFoodHunger) for (const tr of near('tree', T.browseRange)) if (grown(tr)) add('eat:tree', tr);
    if (brain.canThrow) {
      for (const tr of trees) if (!uw.trees.has(tr.id)) add('throw:tree', tr);
      // Rock entities only: the terrain system has made the map's rock records into entities by the
      // time the creature senses (SYSTEM_ORDER; liveRocks in src/systems/terrain.js).
      for (const r of near('rock')) if (free(r)) add('throw:rock', r);
    }
    add('play:none', null);
    add('sleep:none', null);
    if (gut >= T.gutPerMeal) add('poop:none', null);
    add('idle:none', null);
    add('wander:none', null, { use: farFromHome() ? U.goHome : 0 });

    // ---- a pressing need comes before a job (not before a fire)
    const over = (n) => Math.max(0, (brain.needs[n] - T.needStart) / (1 - T.needStart));
    const press = Math.max(over('fatigue'), best.has('eat:grain') || best.has('eat:tree') ? over('hunger') : 0);
    for (const c of best.values()) if (c.use > 0 && c.key !== 'water:building') c.use *= 1 - T.needCut * press;
    return [...best.values()];
  }

  const thirsty = (b) => b.type === 'field' && b.stage === 'done' && b.growth < T.fieldDone && !(b.rainBoost > 0) && !(b.burning > 0) && !(time < (wet.get(b.id) ?? 0));
  const home = () => world.sites?.village ?? null;
  const farFromHome = () => { const h = home(); return !tether && !!h && Math.hypot(h.x - entity.x, h.y - entity.y) > T.homeRadius; };

  // ---- actions ---------------------------------------------------------------------------------

  function decide() {
    const f = paths.field(tileOf(entity));
    const cx = tether ? tether.x : entity.x, cy = tether ? tether.y : entity.y;
    let list = candidates(f, cx, cy, tether ? T.tetherRadius : T.senseRadius);
    if (debug.candidateFilter) list = list.filter(debug.candidateFilter);
    const pick = brain.choose(list, time);
    lastChoice = { key: pick.key, reason: pick.reason, at: time };
    const c = list.find((x) => x.key === pick.key) ?? { key: pick.key, satisfies: pick.satisfies ?? {}, target: null, goal: f.start };
    start(c, f, cx, cy);
  }

  function start(c, f, cx, cy) {
    const [verb, target] = c.key.split(':');
    act = { key: c.key, verb, target, c, phase: 'walk', path: [], pi: 0, t: 0, stage: 0, tries: 0, recorded: false, holdId: null, dest: null, from: null, look: T.recheck };
    let goal = c.goal;
    if (verb === 'wander') {
      if (farFromHome()) ({ x: cx, y: cy } = home());
      const R = tether ? T.tetherRadius : T.wanderRadius;
      let ox = (game.rng.next() * 2 - 1) * R, oy = (game.rng.next() * 2 - 1) * R;
      // While tethered the target stays within tetherRadius of the point, as the tunable says: the two
      // draws span a square, whose corners reach 1.41 * R. Round 43: on the creature trial's seed 7 a
      // tethered wander ended 3.61 tiles from the point and the creature stayed there (sleep, play and
      // poop are done in place), so "stayed near the tether point" failed. Free wandering is unchanged.
      const od = Math.hypot(ox, oy);
      if (tether && od > R) { ox *= R / od; oy *= R / od; }
      const tx = Math.floor(cx + ox), ty = Math.floor(cy + oy);
      const g = paths.goalNear(f, tx + 0.5, ty + 0.5, 1.5);
      if (g >= 0) goal = g;
    }
    act.path = paths.pathTo(f, goal) ?? [];
    note(c.key, 'choose');
  }

  const LEAVE = new Set(['out-of-reach', 'not-allowed', 'no-dest', 'no-safe-throw']); // reasons to leave a target be for a while
  function abort(why) {
    if (!act) return;
    if (act.holdId != null) letGo(true);
    note(act.key, `abort:${why}`);
    if (act.stage === 0 && act.c.target && LEAVE.has(why)) avoid.set(act.c.target.id, time + T.avoidTime);
    act = null;
    wait = T.decisionInterval;
  }

  function moveToward(x, y, dist) {
    const dx = x - entity.x, dy = y - entity.y, d = Math.hypot(dx, dy);
    face(dx, dy);
    if (d <= dist) { world.move(entity, x, y, world.heightAt(x, y)); return true; }
    const nx = entity.x + (dx / d) * dist, ny = entity.y + (dy / d) * dist;
    world.move(entity, nx, ny, world.heightAt(nx, ny));
    return false;
  }
  function face(dx, dy) {
    const sx = dx - dy, sy = dx + dy;
    if (Math.abs(sx) + Math.abs(sy) > 1e-6) facing = (sy >= 0 ? 's' : 'n') + (sx >= 0 ? 'e' : 'w');
  }

  /** The live world object an action works on, or null when it is gone or taken. */
  function targetObj() {
    const t = act.c.target;
    if (!t) return null;
    const o = world.get(t.id);
    return o && o.kind === t.kind ? o : null;
  }

  function stillValid(o) {
    if (!o) return false;
    if (o.kind === 'building') return usableBuilding(o) && (act.verb !== 'haul' || o.wood >= 1);
    if (!free(o)) return false;
    return o.kind !== 'villager' || (o.hp > 0 && !(o.dying > 0));
  }

  /** The job the giant is walking to still needs doing (asked every `recheck` seconds on the way). */
  function stillNeeded() {
    if (act.key === 'water:field' || act.key === 'water:building') {
      const b = targetObj();
      return !!b && usableBuilding(b) && (act.key === 'water:field' ? thirsty(b) : b.burning > 0);
    }
    if (act.verb !== 'haul') return true;
    const all = world.query({ kind: 'building' });
    if (act.stage === 0) {
      const o = targetObj();
      if (!stillValid(o)) return false;
      if (o.kind === 'rock') return oreLow(all);
      const uw = underWay();
      if (uw.trees.has(o.id)) return false;
      return (o.kind !== 'building' && woodLow(all)) || all.some((b) => byTether(b) && lacks(b, uw) >= 1);
    }
    // carrying: a site the builders have meanwhile covered is swapped for one that still lacks wood, or a store
    const d = world.get(act.dest);
    const wanted = d && usableBuilding(d) && (needsWood(d) ? lacks(d, underWay()) >= 1 : playerPile(d) && storeRoom(d, loadKind()) >= 1);
    if (!wanted) carryTo(haulDest(paths.field(tileOf(entity)), loadKind()));
    return true;
  }
  const loadKind = () => (act.target === 'rock' ? 'ore' : 'wood');
  /** Sets the giant walking to destination { b, g } with its load. False when there is none. */
  function carryTo(dest) {
    if (!dest) return false;
    const path = paths.pathTo(paths.field(tileOf(entity)), dest.g);
    if (!path) return false;
    act.stage = 1; act.dest = dest.b.id; act.phase = 'walk'; act.path = path; act.pi = 0;
    act.c.target = { id: dest.b.id, kind: 'building', x: dest.b.x, y: dest.b.y };
    return true;
  }

  /** A player building on fire nearby: leave the rest and go. */
  function heedFire() {
    if (time < alarmT) return;
    alarmT = time + T.recheck;
    if (act?.key === 'water:building' || act?.key === 'tether' || brain.isForbidden('water:building') || time < (paused.get('water:building') ?? 0)) return;
    const fire = world.query({ kind: 'building', x: entity.x, y: entity.y, r: T.fireRange })
      .some((b) => b.burning > 0 && care.ours(b) && usableBuilding(b) && byTether(b) && !(time < (avoid.get(b.id) ?? 0)));
    if (!fire) return;
    alarmT = time + T.avoidTime; // one it cannot reach does not keep calling
    abort('fire');
    wait = 0;
  }

  function inReach(o) {
    return Math.hypot(o.x - entity.x, o.y - entity.y) <= T.reach + 0.6;
  }

  /** Path to a moving or moved target again. False when out of tries or unreachable. */
  function repath(x, y) {
    if (++act.tries > T.chaseTries) return false;
    const f = paths.field(tileOf(entity));
    const g = paths.goalNear(f, x, y, T.reach);
    const p = g >= 0 ? paths.pathTo(f, g) : null;
    if (!p) return false;
    act.path = p; act.pi = 0;
    return true;
  }

  function arrive() {
    const { verb } = act;
    let o = null;
    if (act.c.target && act.stage === 0) {
      o = targetObj();
      if (!stillValid(o)) return abort('target-gone');
      if (!care.allows(verb, o)) return abort('not-allowed');
      if (!inReach(o)) { if (!repath(o.x, o.y)) abort('out-of-reach'); return; }
      face(o.x - entity.x, o.y - entity.y);
    }
    if (verb === 'haul' && act.stage === 1) {
      const d = act.dest && world.get(act.dest);
      if (!d || !(d.kind === 'building' && usableBuilding(d))) { if (!carryTo(haulDest(paths.field(tileOf(entity)), loadKind()))) abort('dest-gone'); return; }
    }
    if (!act.recorded) { brain.recordAction(act.key, time); act.recorded = true; note(act.key, 'start'); }
    act.phase = 'do';
    act.t = verb === 'sleep' ? T.sleepMax : T.duration[verb] ?? 1;
    begin(o);
  }

  /** Effects at the start of the pose: pick up what is eaten or thrown or hauled. */
  function begin(o) {
    const { verb } = act;
    if (o) act.from = { x: o.x, y: o.y };
    if (verb === 'eat' && o?.kind === 'villager') hold(o);
    if (verb === 'throw') {
      if (o.kind === 'tree') { act.rooted = !o.uprooted; o.uprooted = true; }
      hold(o);
    }
    if (verb === 'haul' && act.stage === 0) {
      if (o.kind === 'building') {
        // no more than the site it will carry to still lacks, so no surplus is left on the ground; with
        // nowhere reachable to carry it (a site behind water), the pile is left alone
        const dest = haulDest(paths.field(tileOf(entity)), 'wood', true)?.b;
        if (!dest) return abort('no-dest');
        const n = Math.min(o.wood, T.pileHaul, lacks(dest, underWay()));
        o.wood -= n;
        const vill = game.systems.village?.sim?.village?.(o.owner);
        if (vill) vill.woodSpent += n;
        o = world.spawn('wood', { x: entity.x, y: entity.y, z: entity.z + T.carryZ, vx: 0, vy: 0, vz: 0, amount: n, grabbable: true, sprite: getSprite('wood') });
      } else if (o.kind === 'tree') {
        // fell it: the tree becomes a load of wood, removed the way the village's foresters do
        const n = woodIn(o);
        events.emit('tree-felled', { tree: o, x: o.x, y: o.y, z: o.z, by: { x: entity.x, y: entity.y } });
        removeTree(world, o);
        o = world.spawn('wood', { x: entity.x, y: entity.y, z: entity.z + T.carryZ, vx: 0, vy: 0, vz: 0, amount: n, grabbable: true, madeBy: 'creature', sprite: getSprite('wood') });
      }
      hold(o);
    }
  }

  function emitAct() {
    const t = act.c.target;
    events.emit('act', { actor: 'creature', verb: act.verb, target: act.target, weight: brain.moralOf(act.key), x: t ? t.x : entity.x, y: t ? t.y : entity.y });
  }

  /** effect = { id, field, before, after } of the world value the action changed (history, for tests). */
  function complete(satisfies, effect) {
    emitAct();
    // An act of more than one stage (haul: pick up, carry, put in) is recorded at its first arrival
    // (arrive()), but the player judges it when it finishes. Round 43: credit decays exp(-age /
    // creditTau) from the recorded time, so a stroke at a delivery 8-9 s after the pickup moved
    // haul:wood by about 0.01 instead of 0.1. Its credit time now moves to the completion. One-stage
    // acts keep the time they were recorded at (the start of their pose).
    brain.completeAction(act.key, satisfies, act.stage > 0 ? time : undefined);
    note(act.key, 'complete', effect);
    act = null;
    wait = T.decisionInterval;
  }

  /** Effects when the pose ends. */
  function finish() {
    const { verb } = act;
    const o = verb === 'haul' || act.holdId != null ? (act.holdId != null ? world.get(act.holdId) : null) : targetObj();
    // The rule again, at the moment of doing: the village may have been won over, its stock may have run
    // down or the order ended since the act began. What it holds is set down.
    if (o && verb !== 'haul' && !care.allows(verb, o)) return abort('not-allowed');
    switch (verb) {
      case 'eat': {
        if (o?.kind === 'tree') { gut += 1; return complete(undefined, { id: o.id, field: 'growth', before: o.growth, after: o.growth }); }
        const field = o?.kind === 'villager' ? 'hp' : o?.type === 'store' ? 'grain' : 'growth';
        const before = o?.[field];
        if (o?.kind === 'villager') {
          letGo(true);
          o.hp = 0;
        } else if (o?.type === 'store' && o.grain >= 1) {
          o.grain -= Math.min(o.grain, T.grainBite);
        } else if (o?.type === 'field' && o.growth >= 1) {
          o.growth = 0;
        } else return abort('food-gone');
        gut += 1;
        return complete(undefined, { id: o.id, field, before, after: o[field] });
      }
      case 'throw': {
        if (!brain.canThrow) return abort('weak'); // went weak mid-throw: puts it down
        if (!o || act.holdId == null) return abort('lost-grip');
        // the first direction, turning from a random one, in which it comes down clear of everyone
        const a0 = game.rng.next() * Math.PI * 2;
        for (let i = 0; i < T.throwTries; i++) {
          const a = a0 + (i / T.throwTries) * Math.PI * 2, vx = Math.cos(a) * T.throwSpeed, vy = Math.sin(a) * T.throwSpeed;
          const at = predictLanding(o.x, o.y, o.z, vx, vy, T.throwLift, world.heightAt, HAND.gravity, { w: world.w, h: world.h });
          if (!at || !care.landingOk(at.x, at.y, at.t)) continue;
          launch(letGo(false), vx, vy, T.throwLift);
          return complete();
        }
        return abort('no-safe-throw');
      }
      case 'smash':
        if (!o || !usableBuilding(o)) return abort('target-gone');
        {
          const before = o.hp;
          // A temple's hp setter (stoneHp in src/village/sim.js) floors this at VILLAGE.templeMinHp.
          o.hp = Math.max(0, o.hp - T.smashDamage);
          return complete(undefined, { id: o.id, field: 'hp', before, after: o.hp });
        }
      case 'water':
        if (act.target === 'building') {
          if (!o || !(o.burning > 0)) return abort('target-gone');
          const before = o.burning;
          o.burning = 0; // src/miracles/fire.js ends a fire doused from outside, as it does for rain
          return complete(undefined, { id: o.id, field: 'burning', before, after: 0 });
        }
        if (!o || o.type !== 'field') return abort('target-gone');
        { const before = o.growth; o.growth = Math.min(1, o.growth + T.waterGrowth); wet.set(o.id, time + T.wetTime); return complete(undefined, { id: o.id, field: 'growth', before, after: o.growth }); }
      case 'haul': {
        if (act.stage === 0) {
          // picked up: carry it to a blueprint that needs wood, else a store
          if (!o) return abort('lost-load');
          if (!carryTo(haulDest(paths.field(tileOf(entity)), loadKind(), act.c.target.kind === 'building'))) abort('no-dest');
          return;
        }
        // Put the load in. arrive() checked the destination when the creature got there, but the
        // pose lasts T.duration.haul seconds and the world moves on meanwhile: the blueprint can be
        // replaced (placeBlueprint removes an open re-placed one), burned, wrecked, cleared, filled
        // by builders or turned into a site under construction. So the destination is looked up and
        // validated again here, by the same rules that chose it (needsWood / playerPile). Before
        // round 39 a vanished destination left d undefined and needsWood(d) threw, which stopped the
        // game loop; a wrecked store still took the load.
        const d = world.get(act.dest);
        const item = letGo(false);
        if (!item) return abort('lost-load');
        if (item.kind === 'rock') {
          // the store takes the ore as from the hand; a rock with ore left over is set down
          const before = d?.ore, put = d && playerPile(d) ? villageSim()?.handPut(d, item) ?? 0 : 0;
          if (live(item)) setDown(item);
          return put > 0 ? complete(undefined, { id: d.id, field: 'ore', before, after: d.ore }) : abort(d ? 'dest-full' : 'dest-gone');
        }
        if (d && needsWood(d)) {
          // Only what the blueprint still needs goes in (putWood, the builders' rule too); the rest
          // stays a wood item set down at the creature's feet for the village or another haul.
          // Before round 39 the whole load went in and the surplus was lost.
          const before = d.woodHave;
          putWood(world, d, item);
          if (live(item)) setDown(item);
          return complete(undefined, { id: d.id, field: 'woodHave', before, after: d.woodHave });
        }
        if (d && playerPile(d) && storeRoom(d, 'wood') >= 1) {
          // a store takes what it has room for (VILLAGE.storeCap); the rest is set down
          const amount = Math.min(item.amount ?? 1, storeRoom(d, 'wood')), before = d.wood;
          d.wood += amount;
          const vill = game.systems.village?.sim?.village?.(d.owner);
          if (vill) vill.woodDelivered += amount;
          item.amount = (item.amount ?? 1) - amount;
          if (item.amount <= 0) world.remove(item.id);
          else setDown(item);
          return complete(undefined, { id: d.id, field: 'wood', before, after: d.wood });
        }
        // gone, or no longer takes wood (full, under construction, wrecked): set the whole load down
        setDown(item);
        return abort(d ? 'dest-full' : 'dest-gone');
      }
      case 'poop': {
        const d = world.spawn('dung', { x: entity.x + 0.3, y: entity.y + 0.3, vx: 0, vy: 0, vz: 0, grabbable: false, sprite: getSprite('dung') });
        dung.set(d.id, T.dungTime);
        gut = 0;
        return complete(undefined, { id: d.id, field: 'dung', before: 0, after: 1 });
      }
      case 'sleep':
        return complete({}); // fatigue already fell while asleep (tickNeeds asleep)
      default:
        return complete();
    }
  }

  function runAction(dt) {
    if (act.phase === 'walk') {
      if (act.key !== 'tether' && (act.look -= dt) <= 0) {
        act.look = T.recheck;
        if (!stillNeeded()) return abort('not-needed');
      }
      if (act.verb === 'eat' || act.verb === 'throw') {
        // a moving target: keep chasing its current tile once the path runs out
        const o = act.stage === 0 && act.c.target ? targetObj() : null;
        if (act.c.target && !o) return abort('target-gone');
      }
      if (act.pi < act.path.length) {
        const i = act.path[act.pi];
        if (moveToward(tileX(i), tileY(i), T.walkSpeed * brain.speedMult * dt)) act.pi++;
        setPose(brain.weak ? 'weak' : act.holdId != null ? 'haul' : 'walk');
        return;
      }
      if (act.key === 'tether') {
        tether.arrived = true;
        tether.until = time + T.tetherTime;
        act = null;
        wait = 0;
        return;
      }
      arrive();
      return;
    }
    // do
    setPose(VERB_POSE[act.verb] ?? 'idle');
    act.t -= dt;
    if (act.verb === 'sleep' && brain.needs.fatigue <= T.sleepWake) act.t = 0;
    if (act.t <= 0) finish();
  }

  function setPose(p) {
    if (p !== pose) { pose = p; animT = 0; }
  }

  function carryHeld() {
    const obj = act?.holdId != null ? world.get(act.holdId) : null;
    if (obj) world.move(obj, entity.x, entity.y, entity.z + T.carryZ);
  }

  // ---- feedback and tether ---------------------------------------------------------------------

  function onFeedback(kind, p) {
    if (!sync() || p?.creatureId !== entity.id) return;
    // A slap means "stop that": the act under way takes the blame even when it was still on its way
    // there, is broken off (abort() sets down what it holds) and is not taken up again for a while. With
    // nothing under way it is the act judged that is left for a while. The tether walk is the player's
    // order, not a brain choice, and has no verb:target key.
    const doing = kind === 'slap' && act && act.key !== 'tether' ? act.key : null;
    if (doing && !act.recorded) { brain.recordAction(doing, time); act.recorded = true; }
    const r = brain.feedback(kind, typeof p.strength === 'number' ? p.strength : 1, time);
    if (kind === 'slap' && (doing ?? r.judged)) paused.set(doing ?? r.judged, time + T.slapPause);
    if (doing) abort('slapped');
    poseOverride = { pose: kind === 'stroke' ? 'happy' : 'hurt', until: time + T.feedbackPose };
    feedbackShow = { kind, judged: r.judged, until: time + T.thoughtTime, result: r };
    writeThought();
  }
  events.on('stroke', (p) => onFeedback('stroke', p));
  events.on('slap', (p) => onFeedback('slap', p));

  events.on('tether', (p) => {
    if (!sync() || p?.creatureId !== entity.id || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    abort('tether');
    const f = paths.field(tileOf(entity));
    let g = paths.goalNear(f, p.x, p.y, 1);
    if (g < 0 || !Number.isFinite(f.dist[g])) g = paths.goalNear(f, p.x, p.y, T.tetherRadius);
    if (g < 0 || !Number.isFinite(f.dist[g])) { tether = null; return; }
    tether = { x: p.x, y: p.y, arrived: false, until: Infinity, atRival: care.onLand(p.x, p.y, false) };
    act = { key: 'tether', verb: 'wander', target: 'none', c: { target: null }, phase: 'walk', path: paths.pathTo(f, g) ?? [], pi: 0, t: 0, stage: 0, tries: 0, recorded: true, holdId: null, dest: null, from: null, look: T.recheck };
    wait = 0;
  });

  function writeThought() {
    const fb = feedbackShow && time < feedbackShow.until ? feedbackShow : null;
    const key = act && act.key !== 'tether' ? act.key : null;
    game.state.creatureThought = {
      key,
      judged: fb ? fb.judged ?? key : key,
      until: fb ? fb.until : time + T.decisionInterval,
      feedback: fb ? fb.kind : null,
    };
  }

  // ---- tick ------------------------------------------------------------------------------------

  function update(dt) {
    if (!sync()) return;
    time += dt;
    if (!live(entity)) { const { x, y } = entity; spawn(x, y); act = null; } // it never dies
    entity.hp = 1;
    if (debug.holdHunger != null) brain.needs.hunger = debug.holdHunger;
    brain.tickNeeds(dt, { asleep: act?.verb === 'sleep' && act.phase === 'do' });
    if (debug.holdHunger != null) brain.needs.hunger = debug.holdHunger;
    stepFlights(dt);
    stepDung(dt);
    if (tether?.arrived && time >= tether.until) tether = null;
    heedFire();
    if (act) runAction(dt);
    else if (wait > 0) { wait -= dt; setPose('idle'); }
    else decide();
    if (poseOverride && time < poseOverride.until) setPose(poseOverride.pose);
    else poseOverride = null;
    carryHeld();
    animT += dt;
    writeThought();
    if (game.motion?.enabled) look.update(dt, entity, act, pose, brain.weak);
    else look.reset();
  }

  function leanStep(lean) {
    return lean >= 0.33 ? 1 : lean <= -0.33 ? -1 : 0;
  }

  const frameNow = () => Math.floor(animT * T.animFps) % Math.max(1, FRAMES[pose] ?? 1);

  function draw() {
    if (!entity || !live(entity)) return;
    const lean = brain.alignmentLean();
    const frame = frameNow();
    // The renderer pushes the entity itself into the draw list; its `lut` field is the item's LUT.
    const drawn = game.motion?.enabled ? look.opts(entity, facing, leanStep(lean)) : null;
    entity.sprite = getSprite('creature', drawn ?? { pose, frame, facing, lean: leanStep(lean) });
    entity.lut = makeLut(lean);
  }

  return {
    update,
    draw,
    setup,
    debug,
    brain,
    paths,
    care,
    /** Screen px from the drawn feet to the hand that holds a thrown or eaten thing, or null. Visual only. */
    handOffset: () => (game.motion?.enabled ? look.handOffset(act) : null),
    get entity() { return entity; },
    get time() { return time; },
    get history() { return history; },
    state() {
      return {
        id: entity?.id ?? null, x: entity?.x, y: entity?.y, z: entity?.z, pose, frame: frameNow(), facing,
        action: act ? { key: act.key, phase: act.phase, stage: act.stage, target: act.c.target ? { ...act.c.target } : null } : null,
        waiting: !act && wait > 0,
        needs: { ...brain.needs }, weak: brain.weak, speedMult: brain.speedMult, canThrow: brain.canThrow,
        lean: brain.alignmentLean(), leanStep: leanStep(brain.alignmentLean()),
        tether: tether ? { ...tether } : null, thought: game.state.creatureThought ?? null,
        lastChoice, gut, time,
        feedback: feedbackShow ? { kind: feedbackShow.kind, judged: feedbackShow.judged, until: feedbackShow.until } : null,
      };
    },
  };
}
