// Creature system: one giant driven by the creature brain (src/creature/brain.js). It senses the
// world around it, offers the brain verb:target candidates, walks to the chosen target and acts on
// the world. It is a helper: src/creature/care.js holds the one rule about harm, asked when the
// candidates are listed and again when an act arrives, starts and finishes.
//
// Jobs, each offered only while the village needs it and scored by how much (tunables `use`):
//   water:building  put out a fire on a player building (it drops other things for one nearby)
//   water:tree      stamp out a burning tree beside the town, before it spreads
//   build:building  lend its fists at a site that has its wood
//   haul:wood       wood from the ground, a tree or a store to a site short of wood; else, while the
//                   stores are low on wood, loose wood or a tree to a store
//   water:field     water a growing field that has had no rain and none of its water lately
//   haul:rock       an ore rock to a store, while ore is low
// Wood already on its way in a builder's arms counts as delivered, and a tree a forester has picked is
// left to them. A job that no longer needs doing is dropped on the way. Otherwise it eats (spare
// grain, or leaves off a tree), dances with the villagers, plays, or drifts home, and at night it sleeps
// in its bed by the temple. Sent somewhere (tether), it does the
// same round that spot for a while; sent to the rival village it may also act on that village.
//
// Every act can be read: it looks at what it has chosen and thinks (phase 'think'), walks there, does
// it, then turns to the player and waits a moment (`review`). A stroke or a slap in that moment is about
// that deed. Good work also makes it grow, in steps.
//
// It walks round buildings, crops and people rather than through them, and stands beside what it works
// on, in front where that can be.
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
// API on game.systems.creature: entity, brain, state(), card(), setup(), debug { candidateFilter, holdHunger, night, mealFirst }.
// Sprites: the painter's when it exists, else src/creature/placeholder-art.js (imported below).
// Shared state written: game.state.creatureThought = { key, judged, until, feedback }.
// Events emitted: act { actor: 'creature', verb, target, weight, x, y }; release and landed for
// what it throws (so the village treats a thrown villager as airborne). update(dt) never touches the
// DOM; draw(ctx) only picks the sprite and LUT, and draws the bed and the notes that float over it.
//
// Next to its work it has a life of its own (whims, src/creature/whims.js) and a memory of what it has been
// praised for (src/creature/soul.js): an act praised three times it does with a flourish, quicker and better,
// and it makes up habits. How it looks follows the way the player rules, a step at a time over minutes.
// Also emitted: giant-skill { key }, giant-habit { habit }, giant-look { look, was }, giant-five, giant-gift, giant-cairn { n },
// and giant-deed { key, x, y } when it turns to the player for a word, giant-lesson { key, kind,
// liking } when it was taught something, giant-grow { size }.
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
import { idx } from '../art/palette.js';
import { CREATURE_SIZES } from '../art/painters/creature.js';
import { createLook } from '../creature/look.js';
import { newSoul, stepTone, lookFor, praised, scolded, skilled, packed } from '../creature/soul.js';
import { createWhims } from '../creature/whims.js';
import { NAME, doingWords, lessonWords, KNOWN } from '../creature/words.js';
import { DAY } from '../render/daylight.js';
import '../creature/placeholder-art.js'; // creature and dung stand-ins until the painter lands

// Frame counts per pose from the creature painter when it exists (browser build); 1 otherwise.
let FRAMES = {};
try {
  for (const mod of Object.values(import.meta.glob('../art/painters/creature.js', { eager: true }))) FRAMES = mod.CREATURE_FRAMES ?? FRAMES;
} catch {
  FRAMES = {}; // node: import.meta.glob is undefined
}

/** Where a child sits on its shoulder: px to the side of its feet and up, at scale 1. */
const RIDER = [19, 49];
const BURST = { petal: [idx('rose', 6), idx('plaster', 6), idx('grain', 6)], ember: [idx('fire', 6), idx('fire', 4), idx('fire', 2)], gold: [idx('fire', 6), idx('fire', 7), idx('fire', 5)] };
const PETTED = 1.2; // seconds a stroke keeps it standing
const VERB_POSE = { eat: 'eat', throw: 'throw', smash: 'smash', haul: 'haul', water: 'water', play: 'play', sleep: 'sleep', poop: 'poop', idle: 'idle', wander: 'idle', build: 'build' };
/** Pose of an act, by its whole key where that differs from the verb's. */
const KEY_POSE = { 'water:tree': 'stomp', 'play:villager': 'dance' };
const DEEDS = new Set(['haul', 'water', 'build', 'throw', 'smash', 'play', 'poop']); // acts it looks to the player about

export function create(game) {
  const { world, events } = game;
  game.state ??= {};
  const paths = createCreaturePaths(world, T.maxStep);
  const brain = createBrain({ rng: () => game.rng.next(), params: T.brainParams });
  const debug = { candidateFilter: null, holdHunger: null, night: null, mealFirst: true, whims: true };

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
  let review = null; // { key, until, max }: the last deed, while it waits for a word about it
  let lastDeed = null; // { key, at, told: 'stroke'|'slap'|null }
  let soul = newSoul();
  let grown = 0; // kind deeds so far, see T.grownAt
  let hello = 0; // sim time until which it waves on arriving
  let beck = null; // { x, y, by, left }: it waves toward there as soon as it has nothing on, before time `by`
  let bed = null; // { x, y, goal }: where it sleeps
  let petted = 0; // sim time until which it stands still under the hand
  let toll = null; // Float32Array of path tolls, one per tile
  const tolled = []; // the tiles with one
  const notes = []; // { kind, key, t }: what floats up over it, newest last
  let lastChoice = null;
  const avoid = new Map(); // entity id -> sim time until which it is not offered again (could not be used)
  const paused = new Map(); // action key -> sim time until which it is not offered (slapped)
  const wet = new Map(); // field id -> sim time until which its last watering lasts
  let alarmT = 0, siteT = 0; // sim times of the next look for fires, and for building sites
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
      entity = null; act = null; tether = null; wait = 0; alarmT = siteT = 0;
      avoid.clear(); paused.clear(); wet.clear();
      dung.clear(); flights.clear();
      soul = newSoul();
      feedbackShow = poseOverride = beck = null;
      review = null; lastDeed = null; bed = null; grown = 0; hello = 0; petted = 0; toll = null; tolled.length = 0; notes.length = 0;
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
    const fresh = !entity;
    wanted = true;
    sync();
    if (fresh) hello = time + T.helloTime;
    return entity;
  }

  // ---- held and thrown things --------------------------------------------------------------------

  function hold(obj, hide = act.verb === 'haul') {
    obj.held = true;
    obj.carriedBy = entity.id;
    act.holdId = obj.id;
    if (hide) { act.loadSprite = obj.sprite; obj.sprite = null; } // the giant's own sprite shows the load in its arms
  }
  function letGo(drop = true) {
    const obj = act?.holdId != null ? world.get(act.holdId) : null;
    if (act) act.holdId = null;
    if (act?.whim) act.whim.load = act.whim.rides = undefined;
    if (!obj) return null;
    obj.held = false;
    obj.carriedBy = null;
    if (act?.loadSprite) { obj.sprite = act.loadSprite; act.loadSprite = null; }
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
  const byTether = (b) => !tether || Math.min(care.edge(b, tether.x, tether.y), Math.hypot(b.x - tether.x, b.y - tether.y) - T.reach) <= T.tetherRadius;
  const stockOf = (list, kind) => list.reduce((s, b) => s + (playerPile(b) ? b[kind] ?? 0 : 0), 0);
  const woodLow = (all) => stockOf(all, 'wood') < VILLAGE.woodTarget;
  const oreLow = (all) => stockOf(all, 'ore') < VILLAGE.oreTarget;

  // ---- getting about ---------------------------------------------------------------------------

  /** Paths from where it stands, going round houses, crops and people. */
  function field() {
    const W = world.w;
    if (!toll || toll.length !== W * world.h) { toll = new Float32Array(W * world.h); tolled.length = 0; }
    for (const i of tolled) toll[i] = 0;
    tolled.length = 0;
    const charge = (tx, ty, c) => { if (!world.inBounds(tx, ty)) return; const i = ty * W + tx; toll[i] += c; tolled.push(i); };
    for (const b of world.query({ kind: 'building' })) {
      const c = b.type === 'field' ? T.toll.field : T.toll.building;
      for (let ty = b.ty; ty < b.ty + b.fh; ty++) for (let tx = b.tx; tx < b.tx + b.fw; tx++) charge(tx, ty, c);
      if (b.type === 'field' || b.stage !== 'done') continue;
      for (let ty = b.ty - 1; ty < b.ty + b.fh; ty++) charge(b.tx - 1, ty, T.toll.hidden); // the roof would hide it there
      for (let tx = b.tx; tx < b.tx + b.fw; tx++) charge(tx, b.ty - 1, T.toll.hidden);
    }
    for (const v of world.query({ kind: 'villager', x: entity.x, y: entity.y, r: 6 })) charge(Math.floor(v.x), Math.floor(v.y), T.toll.villager);
    return paths.field(tileOf(entity), toll);
  }
  /** The tile it would stand on to work on e, or -1. */
  const spotBy = (f, e) => (e.kind === 'building' ? paths.goalBeside(f, e, e.type === 'field' ? -T.toll.faceless : T.toll.behind) : paths.goalNear(f, e.x, e.y, T.reach));

  /** Somebody stands where it is about to step: take the free tile beside theirs, when that joins the
   * path on both sides. */
  function sidestep() {
    const W = world.w, i = act.path[act.pi], nx = tileX(i), ny = tileY(i);
    if (act.pi + 1 >= act.path.length || Math.hypot(nx - entity.x, ny - entity.y) > 1.6) return;
    const busy = (x, y) => world.query({ kind: 'villager', x, y, r: T.sidestep }).some((v) => !v.held && !v.airborne);
    if (!busy(nx, ny)) return;
    const here = tileOf(entity), hx = here % W, hy = (here / W) | 0, j = act.path[act.pi + 1], jx = j % W, jy = (j / W) | 0;
    for (const [dx, dy] of paths.D8) {
      const tx = hx + dx, ty = hy + dy, k = ty * W + tx;
      if (k === i || !paths.canStep(hx, hy, dx, dy) || toll?.[k] >= T.toll.field) continue;
      if (Math.max(Math.abs(jx - tx), Math.abs(jy - ty)) > 1 || (k !== j && !paths.canStep(tx, ty, jx - tx, jy - ty)) || busy(tx + 0.5, ty + 0.5)) continue;
      if (k === j) act.path.splice(act.pi, 1); else act.path[act.pi] = k;
      return;
    }
  }

  // ---- night and bed ---------------------------------------------------------------------------

  /** Bedtime by the sim's own clock, which the sky keeps too. */
  const dayShare = () => { const v = game.systems.village; return v?.ready ? v.sim.day : (game.clock.time / DAY) % 1; };
  const night = () => { if (debug.night !== null) return debug.night; const p = dayShare(); return p >= T.bedtime[0] && p < T.bedtime[1]; };

  /** Its bed: open, level ground beside its temple, on the near side. It keeps the same one until
   * something is built there. */
  function findBed() {
    const temple = world.query({ kind: 'building' }).find((b) => b.type === 'temple' && care.ours(b));
    if (!temple) return (bed = null);
    const taken = (x, y) => world.query({ kind: 'building', x, y, r: 5 }).some((b) => care.edge(b, x, y) < 1) ||
      world.query({ x, y, r: 1.4 }).some((e) => e.kind === 'tree' || e.kind === 'rock');
    if (bed && !taken(bed.x, bed.y)) return bed;
    let best = null, bd = Infinity;
    const R = T.bedReach + 2;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = Math.floor(temple.x) + dx + 0.5, y = Math.floor(temple.y) + dy + 0.5, tx = Math.floor(x), ty = Math.floor(y);
      if (!paths.walkable(tx, ty) || taken(x, y)) continue;
      const h = world.heightAt(x, y);
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !paths.walkable(tx + a, ty + b) || Math.abs(world.heightAt(x + a, y + b) - h) > 0.3)) continue;
      const d = Math.abs(Math.hypot(x - temple.x, y - temple.y) - T.bedReach) - 0.5 * Math.min(2, x + y - temple.x - temple.y);
      if (d < bd) { bd = d; best = { x, y }; }
    }
    return (bed = best);
  }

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
        const g = spotBy(f, b);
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
    const add = (key, e, { use = 0, onward = 0, at = null } = {}) => {
      if (barred(paused, key)) return;
      if (e && barred(avoid, e.id)) return;
      const goal = e ? spotBy(f, e) : at ? paths.goalNear(f, at.x, at.y, 0.6) : f.start;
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
    const inArea = (b) => !tether || Math.min(care.edge(b, tether.x, tether.y), Math.hypot(b.x - tether.x, b.y - tether.y)) <= R;
    const grain = care.grain(), reserve = care.reserve(), dry = grain < reserve ? U.waterHungry : grain < reserve * 2 ? U.water : U.waterPlenty;
    const hour = dayShare(), dawn = soul.habits.includes('dawn') && hour >= T.dawn[0] && hour < T.dawn[1];

    // ---- buildings: fires and fields of the player's anywhere (or by the tether), the rest close by
    for (const b of all) {
      if (!usableBuilding(b) || !inArea(b)) continue;
      const mine = care.ours(b), close = Math.hypot(b.x - cx, b.y - cy) <= R;
      if (mine && b.burning > 0) add('water:building', b, { use: U.fire });
      else if (mine && b.stage === 'building') add('build:building', b, { use: U.build });
      else if (thirsty(b)) add('water:field', b, { use: !mine ? U.orderKind : dawn ? Math.max(dry, U.waterDawn) : dry });
      if (b.stage === 'done' && ((b.type === 'store' && b.grain >= 1) || (b.type === 'field' && b.growth >= 1)) && (close || brain.needs.hunger >= T.farFoodHunger)) add('eat:grain', b);
      // stone temples: chipped, never wrecked
      if (close && (b.type !== 'temple' || b.hp - T.smashDamage >= VILLAGE.templeMinHp - 1e-9)) add('smash:building', b, { use: U.orderRough });
    }
    for (const v of near('villager')) {
      if (v.inside) continue;
      if (!(v.hp > 0) || v.dying > 0 || !free(v)) continue;
      if (care.ours(v)) add('play:villager', v);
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

    // ---- a tree alight beside the town
    for (const tr of near('tree', tether ? R : T.fireRange)) if (tr.burning > 0 && free(tr) && care.onLand(tr.x, tr.y, true)) add('water:tree', tr, { use: U.treeFire });

    // ---- food, play and rest
    const trees = near('tree').filter(grown);
    for (const tr of trees) add('eat:tree', tr);
    if (!tether && !best.has('eat:tree') && brain.needs.hunger >= T.farFoodHunger) for (const tr of near('tree', T.browseRange)) if (grown(tr)) add('eat:tree', tr);
    if (brain.canThrow) {
      if (leaning() < 0 || brain.liking('throw:tree') > 0) for (const tr of trees) if (!uw.trees.has(tr.id)) add('throw:tree', tr); // a kind giant leaves the woods be
      // Rock entities only: the terrain system has made the map's rock records into entities by the
      // time the creature senses (SYSTEM_ORDER; liveRocks in src/systems/terrain.js).
      for (const r of near('rock')) if (free(r)) add('throw:rock', r);
    }
    add('play:none', null);
    if (night() && !tether && findBed()) add('sleep:none', null, { use: U.bed, at: bed });
    else if (brain.needs.fatigue > 0.85 || debug.candidateFilter) {
      if (!tether && !debug.candidateFilter && findBed()) add('sleep:none', null, { at: bed }); // tired by day it goes to bed too
      if (!best.has('sleep:none')) add('sleep:none', null);
    }
    if (gut >= T.gutPerMeal) add('poop:none', null);
    add('idle:none', null);
    add('wander:none', null, { use: farFromHome() ? U.goHome : 0 });

    // ---- a pressing need comes before a job (not before a fire)
    const over = (n) => Math.max(0, (brain.needs[n] - T.needStart) / (1 - T.needStart));
    const press = Math.max(over('fatigue'), best.has('eat:grain') || best.has('eat:tree') ? over('hunger') : 0);
    for (const c of best.values()) if (c.use > 0 && c.key !== 'water:building' && c.key !== 'sleep:none') c.use *= 1 - T.needCut * press;
    // Really hungry: a meal first, from the store when it may, else leaves; only a fire comes before it.
    if (brain.needs.hunger >= T.mealFirst && !tether && !debug.candidateFilter && debug.mealFirst && debug.holdHunger == null && !best.has('water:building')) {
      const meal = best.get('eat:grain') ?? best.get('eat:tree');
      if (meal && (brain.liking(meal.key) ?? 0) > -0.9) return [meal];
    }
    return [...best.values()];
  }

  const thirsty = (b) => b.type === 'field' && b.stage === 'done' && b.growth < T.fieldDone && !(b.rainBoost > 0) && !(b.burning > 0) && !(time < (wet.get(b.id) ?? 0));
  const home = () => world.sites?.village ?? null;
  const farFromHome = () => { const h = home(); return !tether && !!h && Math.hypot(h.x - entity.x, h.y - entity.y) > T.homeRadius; };

  // ---- actions ---------------------------------------------------------------------------------

  function decide() {
    const f = field();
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
    act = { key: c.key, verb, target, c, phase: 'walk', path: [], pi: 0, t: 0, stage: 0, tries: 0, recorded: false, holdId: null, dest: null, from: null, look: T.recheck, step: 0 };
    act.hurry = !!tether || (verb === 'water' && target !== 'field');
    act.skill = skilled(soul, c.key); // it knows how: a flourish, and off
    act.pace = act.skill ? T.skill.pace : 1;
    if (c.target) { // looks at it first, and thinks
      act.phase = 'think'; act.t = act.think = act.hurry ? T.thinkTime / 2 : T.thinkTime;
      face(c.target.x - entity.x, c.target.y - entity.y);
      facing = `s${facing[1]}`; // over its shoulder if need be: the player should see it think
    }
    let goal = c.goal;
    if (verb === 'wander') {
      if (farFromHome()) ({ x: cx, y: cy } = home());
      const R = tether ? T.tetherRadius : T.wanderRadius;
      goal = tileOf(entity); // nowhere better than here, should every spot below lie inside a building
      for (let n = 0; n < 4; n++) {
        let ox = (game.rng.next() * 2 - 1) * R, oy = (game.rng.next() * 2 - 1) * R;
        // While tethered the target stays within tetherRadius of the point, as the tunable says: the two
        // draws span a square, whose corners reach 1.41 * R. Round 43: on the creature trial's seed 7 a
        // tethered wander ended 3.61 tiles from the point and the creature stayed there (sleep, play and
        // poop are done in place), so "stayed near the tether point" failed. Free wandering is unchanged.
        const od = Math.hypot(ox, oy);
        if (tether && od > R) { ox *= R / od; oy *= R / od; }
        const tx = Math.floor(cx + ox), ty = Math.floor(cy + oy);
        const g = paths.goalNear(f, tx + 0.5, ty + 0.5, 1.5);
        // not one just over a cliff, with a long way round to it
        if (g >= 0 && !(toll?.[g] >= T.toll.building) && (farFromHome() || f.dist[g] <= R * 2)) { goal = g; break; }
      }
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
    review = null;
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
    if (act.key === 'water:tree') return targetObj()?.burning > 0;
    if (act.key === 'build:building') { const b = targetObj(); return b?.stage === 'building' && usableBuilding(b) && !(b.burning > 0); }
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
    if (!wanted) carryTo(haulDest(field(), loadKind()));
    return true;
  }
  const loadKind = () => (act.target === 'rock' ? 'ore' : 'wood');
  /** Sets the giant walking to destination { b, g } with its load. False when there is none. */
  function carryTo(dest) {
    if (!dest) return false;
    const path = paths.pathTo(field(), dest.g);
    if (!path) return false;
    act.stage = 1; act.dest = dest.b.id; act.phase = 'walk'; act.path = path; act.pi = 0;
    act.c.target = { id: dest.b.id, kind: 'building', x: dest.b.x, y: dest.b.y };
    return true;
  }

  /** A building site has opened: an errand it has not yet got its hands on can wait. */
  function heedSite() {
    if (time < siteT) return;
    siteT = time + T.recheck;
    if (!act || act.whim || act.until > time || act.phase === 'do' || act.stage > 0 || act.hurry || act.key === 'build:building' || (act.key === 'haul:wood' && act.c.use > 0.9)) return;
    const uw = underWay();
    if (!world.query({ kind: 'building' }).some((b) => care.ours(b) && usableBuilding(b) && !(b.burning > 0) && ((b.stage === 'building' && !brain.isForbidden('build:building')) || (lacks(b, uw) >= 1 && !brain.isForbidden('haul:wood'))))) return;
    siteT = time + T.avoidTime; // one it cannot help at does not keep calling
    abort('site');
    wait = 0;
  }

  /** A player building on fire nearby: leave the rest and go. */
  function heedFire() {
    if (time < alarmT) return;
    alarmT = time + T.recheck;
    if (act?.key === 'water:building' || act?.key === 'tether' || act?.until > time || time < (paused.get('water:building') ?? 0)) return;
    const fire = world.query({ kind: 'building', x: entity.x, y: entity.y, r: T.fireRange })
      .some((b) => b.burning > 0 && care.ours(b) && usableBuilding(b) && byTether(b) && !(time < (avoid.get(b.id) ?? 0)));
    if (!fire) return;
    alarmT = time + T.avoidTime; // one it cannot reach does not keep calling
    abort('fire');
    review = null;
    wait = 0;
  }

  function inReach(o) {
    if (o.kind === 'building') return care.edge(o, entity.x, entity.y) <= 1.1;
    return Math.hypot(o.x - entity.x, o.y - entity.y) <= T.reach + 0.6;
  }

  /** Path to a moving or moved target again. False when out of tries or unreachable. */
  function repath(o) {
    if (++act.tries > T.chaseTries) return false;
    const f = field();
    const g = spotBy(f, o);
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
      if (!inReach(o)) { if (!repath(o)) abort('out-of-reach'); return; }
      face(o.x - entity.x, o.y - entity.y);
    }
    if (verb === 'haul' && act.stage === 1) {
      const d = act.dest && world.get(act.dest);
      if (!d || !(d.kind === 'building' && usableBuilding(d))) { if (!carryTo(haulDest(field(), loadKind()))) abort('dest-gone'); return; }
      face(d.x - entity.x, d.y - entity.y);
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
    if (verb === 'play' || verb === 'sleep' || verb === 'poop' || verb === 'eat') facing = `s${facing[1]}`;
    if (verb === 'eat' && o?.kind === 'villager') hold(o);
    if (verb === 'throw') {
      if (o.kind === 'tree') { act.rooted = !o.uprooted; o.uprooted = true; }
      hold(o);
    }
    if (verb === 'haul' && act.stage === 0) {
      if (o.kind === 'building') {
        // no more than the site it will carry to still lacks, so no surplus is left on the ground; with
        // nowhere reachable to carry it (a site behind water), the pile is left alone
        const dest = haulDest(field(), 'wood', true)?.b;
        if (!dest) return abort('no-dest');
        const n = Math.min(o.wood, Math.round(T.pileHaul * (act.skill ? T.skill.load : 1)), lacks(dest, underWay()));
        o.wood -= n;
        const vill = game.systems.village?.sim?.village?.(o.owner);
        if (vill) vill.woodSpent += n;
        o = world.spawn('wood', { x: entity.x, y: entity.y, z: entity.z + T.carryZ, vx: 0, vy: 0, vz: 0, amount: n, grabbable: true, sprite: getSprite('wood') });
      } else if (o.kind === 'tree') return; // it comes out of the ground at the end of the heave: finish()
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
    // One-stage acts too: a site takes a dozen seconds, and it is the end of the work that the player sees.
    brain.completeAction(act.key, satisfies, time);
    note(act.key, 'complete', effect);
    const { key, verb, target } = act, who = act.c.target?.id;
    act = null;
    if (key === 'play:villager' && who != null && !whims.friend()) befriend(world.get(who));
    wait = T.decisionInterval;
    if (brain.moralOf(key) > 0 && verb !== 'play') grow(1);
    if (!DEEDS.has(verb) && target !== 'villager') return;
    // now it looks to the player
    lastDeed = { key, at: time, told: null };
    review = { key, at: time, until: time + T.reviewTime, max: time + T.reviewMax, skill: skilled(soul, key) };
    if (review.skill) burst('gold');
    wait = T.reviewTime;
    facing = `s${facing[1]}`;
    events.emit('giant-deed', { key, x: entity.x, y: entity.y });
  }

  /** Counts towards its size. */
  function grow(n) {
    const was = sizeNow();
    grown = Math.min(T.grownAt, grown + n);
    if (sizeNow() === was) return;
    notes.push({ kind: 'grow', key: null, t: time });
    events.emit('giant-grow', { size: sizeNow() });
  }
  const sizeNow = () => T.sizeAt.reduce((n, at) => n + (grown >= at * T.grownAt ? 1 : 0), 0);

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
      case 'build':
        return complete(undefined, { id: act.c.target.id, field: 'progress', before: act.was, after: o?.progress ?? null });
      case 'water':
        if (act.target === 'building' || act.target === 'tree') {
          if (!o || !(o.burning > 0)) return abort('target-gone');
          const before = o.burning;
          o.burning = 0; // src/miracles/fire.js ends a fire doused from outside, as it does for rain
          return complete(undefined, { id: o.id, field: 'burning', before, after: 0 });
        }
        if (!o || o.type !== 'field') return abort('target-gone');
        { const before = o.growth; o.growth = Math.min(1, o.growth + T.waterGrowth * (act.skill ? T.skill.grow : 1)); wet.set(o.id, time + T.wetTime); return complete(undefined, { id: o.id, field: 'growth', before, after: o.growth }); }
      case 'haul': {
        if (act.stage === 0) {
          // picked up: carry it to a blueprint that needs wood, else a store
          if (act.target === 'wood' && act.c.target.kind === 'tree' && !o) {
            // the tree becomes a load of wood, removed the way the village's foresters do
            const tr = targetObj();
            if (!stillValid(tr) || !care.allows('haul', tr)) return abort('target-gone');
            const n = woodIn(tr);
            events.emit('tree-felled', { tree: tr, x: tr.x, y: tr.y, z: tr.z, by: { x: entity.x, y: entity.y } });
            removeTree(world, tr);
            hold(world.spawn('wood', { x: entity.x, y: entity.y, z: entity.z + T.carryZ, vx: 0, vy: 0, vz: 0, amount: n, grabbable: true, madeBy: 'creature', sprite: getSprite('wood') }));
          } else if (!o) return abort('lost-load');
          if (!carryTo(haulDest(field(), loadKind(), act.c.target.kind === 'building'))) abort('no-dest');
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
    if (act.whim) { runWhim(dt); return; }
    if (act.phase === 'think') {
      // looks at it, then lifts its tool: what it is a master of with a spin, what it was scolded for with folded arms
      setPose(liking(act.key) <= -0.15 ? 'grump' : act.t > act.think * 0.55 ? 'think' : act.skill ? 'twirl' : 'ready');
      if ((act.t -= dt) <= 0) act.phase = 'walk';
      return;
    }
    if (act.phase === 'walk') {
      // being petted is worth stopping for, unless the player sent it off or something burns
      if (time < petted && !act.hurry) { facing = `s${facing[1]}`; setPose('happy'); return; }
      if (act.key !== 'tether' && act.key !== 'dance' && (act.look -= dt) <= 0) {
        act.look = T.recheck;
        if (!stillNeeded()) return abort('not-needed');
      }
      if (act.verb === 'eat' || act.verb === 'throw') {
        // a moving target: keep chasing its current tile once the path runs out
        const o = act.stage === 0 && act.c.target ? targetObj() : null;
        if (act.c.target && !o) return abort('target-gone');
      }
      if (act.pi < act.path.length) {
        if ((act.step -= dt) <= 0) { act.step = 0.2; sidestep(); }
        const i = act.path[act.pi];
        if (moveToward(tileX(i), tileY(i), T.walkSpeed * (act.errand === 'board' ? T.dash : brain.weak ? brain.speedMult : (act.hurry ? T.hurry : 1) * (act.skill ? T.skill.walk : 1)) * dt)) act.pi++;
        setPose(brain.weak ? 'weak' : act.holdId != null ? 'haul' : 'walk');
        return;
      }
      if (act.key === 'dance') { Object.assign(act, { key: 'play:villager', verb: 'play', target: 'villager', phase: 'do', t: Math.max(1, act.until - time) }); facing = `s${facing[1]}`; return; }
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
    setPose(act.errand === 'ship' ? 'build' : act.verb === 'haul' && act.stage === 0 && act.c.target?.kind === 'tree' ? 'uproot' : KEY_POSE[act.key] ?? VERB_POSE[act.verb] ?? 'idle');
    act.t -= dt * (act.pace ?? 1);
    act.for = (act.for ?? 0) + dt;
    if (act.verb === 'sleep') { // the night through in its bed; by day until it is rested
      if (night() ? !tether : act.for < T.sleepMax && brain.needs.fatigue > T.sleepWake) act.t = Math.max(act.t, dt);
      else act.t = 0;
    }
    if (act.verb === 'build') {
      const b = targetObj();
      act.was ??= b?.progress ?? 0;
      if (!stillNeeded()) return act.for > 1 ? finish() : abort('not-needed');
      if (act.for >= 0.6 && !villageSim()?.lendHand(b, T.buildRate * (act.skill ? T.skill.build : 1) * dt)) return finish();
      act.t = act.for < T.buildTime ? 1 : 0;
    }
    if (act.t <= 0) finish();
  }

  // ---- a life of its own -----------------------------------------------------------------------

  const side = () => (facing[1] === 'w' ? -1 : 1);
  const front = () => { facing = `s${facing[1]}`; };
  const addNote = (kind) => notes.push({ kind, key: null, t: time });
  const burst = (color) => notes.push({ kind: 'burst', color, key: null, t: time });
  /** Turns its front to the hand's side. */
  function toHand(h) { front(); if (h && Math.abs(h.x - h.y - entity.x + entity.y) > 0.6) facing = h.x - h.y > entity.x - entity.y ? 'se' : 'sw'; }
  /** The pointer on its body, its head or what it holds out; on screen those lie over ground further up. */
  function touched() {
    const h = game.systems.hand?.state;
    if (!h || !game.input.pointer.inside || game.state.uiCapture) return false;
    const dx = h.x - entity.x, dy = h.y - entity.y;
    return Math.abs(dx - dy) * 16 < T.reviewSide && (dx + dy) * 8 > -T.reviewUp && (dx + dy) * 8 < 16;
  }
  function befriend(v) { if (!v || !care.ours(v)) return; soul.friend = v.id; addNote('heart'); villageSim()?.feel?.(v, entity.x, entity.y, [['cheer', 1.6, 'heart']]); }
  const whims = createWhims({
    game, world, events, T, care, paths, field, night, front, side, toHand, touched, befriend, burst, face, note: addNote,
    get entity() { return entity; }, get time() { return time; }, get soul() { return soul; },
    bed: findBed,
    tethered: () => !!tether,
    wantLook: () => lookFor(soul),
    /** There is work that cannot wait, or it is too hungry for games. */
    busy: () => brain.weak || brain.needs.hunger > T.mealFirst || world.query({ kind: 'building' }).some((b) => care.ours(b) && usableBuilding(b) && (b.burning > 0 || b.stage === 'building')),
    /** Off to within `reach` of (x, y). False when there is no way there. */
    walkTo(x, y, reach, hurry = false) {
      const f = field(), i = paths.goalNear(f, x, y, reach);
      if (i < 0 || !Number.isFinite(f.dist[i]) || toll[i] >= T.toll.building) return false;
      act.path = paths.pathTo(f, i) ?? []; act.pi = 0; act.hurry = hurry;
      return true;
    },
    hold(obj, load) { hold(obj, !!load); act.whim.load = load; },
    /** What it holds goes on the ground, at `at` or by its feet. */
    setDown(at = null) { const o = letGo(!at); if (o && at) world.move(o, at.x, at.y, world.heightAt(at.x, at.y)); },
    /** The stone it holds is part of the pile now. */
    keepLoad() { const o = letGo(false); if (o) world.remove(o.id); },
    turnLook(to) { const was = soul.look; soul.look = to; soul.lookAt = soul.freshAt = time; burst(to > was ? 'petal' : 'ember'); events.emit('giant-look', { look: to, was }); },
  });

  function startWhim(w) {
    review = null; wait = 0; hello = 0;
    act = { key: 'whim', verb: 'wander', target: 'none', whim: whims.begin(w), c: { target: null }, phase: 'whim', path: [], pi: 0, t: 0, stage: 0, tries: 0, recorded: true, holdId: null, dest: null, from: null, look: T.recheck, step: 0, hurry: false };
    note(`whim:${w.kind}`, 'start');
  }
  /** Something it feels like doing, if it may just now. */
  function whim() {
    if (!debug.whims || debug.candidateFilter || debug.holdHunger !== null) return false;
    const w = whims.pick();
    if (w) startWhim(w);
    return !!w;
  }
  function runWhim(dt) {
    const w = act.whim;
    if (act.pi < act.path.length) {
      if (time < petted && !act.hurry) { front(); setPose('happy'); return; }
      if ((act.step -= dt) <= 0) { act.step = 0.2; sidestep(); }
      const i = act.path[act.pi];
      if (moveToward(tileX(i), tileY(i), T.walkSpeed * (brain.weak ? brain.speedMult : act.hurry ? T.hurry : 1) * dt)) act.pi++;
      setPose(brain.weak ? 'weak' : w.load ? 'haul' : 'walk');
      return;
    }
    const p = whims.step(w, dt);
    if (p !== null) { if (p === 'pick' || p === 'load') front(); setPose(p); return; }
    if (act.holdId != null) letGo(true);
    note(`whim:${w.kind}`, 'complete');
    whims.over();
    act = null; wait = 0.3;
  }
  /** News that will not wait until it has finished what it is at. */
  function heedNews() {
    const h = soul.heed;
    if (!h) return;
    if (time >= h.by || tether || !debug.whims || debug.candidateFilter) { soul.heed = null; return; }
    const asleep = act?.verb === 'sleep' && act.phase === 'do';
    if (act?.whim?.kind === 'hide' || (act && ((act.verb === 'water' && act.target !== 'field') || act.key === 'dance' || act.until > time || (asleep && h.kind !== 'hide')))) return;
    abort('news');
    whim();
  }
  const far = (x, y) => Math.hypot(x - entity.x, y - entity.y);
  const heed = (kind, x, y, secs, more) => { if (soul.heed?.kind !== 'hide') soul.heed = { kind, x, y, by: time + secs, ...more }; };
  const awake = () => !!entity && live(entity) && !(act?.verb === 'sleep' && act.phase === 'do');
  events.on('meteor-impact', (p) => {
    if (!entity || !p || p.small || !(far(p.x, p.y) < 45)) return;
    if (++soul.meteors === 1) heed('hide', p.x, p.y, 4);
    else if (far(p.x, p.y) < 16) poseOverride = { pose: 'duck', until: time + 1.4 };
  });
  events.on('strike', (p) => { if (awake() && p && far(p.x, p.y) < 10 && !(poseOverride?.until > time)) poseOverride = { pose: 'duck', until: time + 0.9 }; });
  events.on('villager-died', (p) => {
    const v = p ? world.get(p.id) : null;
    if (!awake() || !v || !care.ours(v)) return;
    const dear = v.id === soul.friend;
    if (dear) soul.friend = null;
    if (!(far(v.x, v.y) < (dear ? 60 : 26)) || (!dear && time - soul.mournAt < 90)) return;
    soul.mournAt = time;
    heed('mourn', v.x, v.y, 25, { friend: dear || undefined });
  });
  const party = (x, y, dur, r, rest) => { if (awake() && time > 60 && Number.isFinite(x) && far(x, y) < r && time - soul.cheerAt > rest) { soul.cheerAt = time; heed('cheer', x, y, 20, { dur }); } };
  events.on('child-born', (p) => { if (p?.owner === 'player') party(p.x, p.y, 2.6, 24, 260); });
  events.on('tale-begin', (p) => { if (p?.id === 'wedding') party(p.x, p.y, 9, 60, 0); });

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
    const busy = act && act.key !== 'tether' && act.key !== 'dance' && !act.whim ? act.key : null, doing = kind === 'slap' ? busy : null;
    if (kind === 'slap' && act?.whim) abort('slapped');
    if (doing && !act.recorded) { brain.recordAction(doing, time); act.recorded = true; }
    const about = review?.key ?? null;
    // a stroke is for the job it is at or off to, which is what its label says, not for one long done
    if (kind === 'stroke' && !about && busy && !act.recorded) { brain.recordAction(busy, time); act.recorded = true; }
    if (about) brain.completeAction(about, {}, time); // however long it has waited, the lesson counts in full
    const r = brain.feedback(kind, typeof p.strength === 'number' ? p.strength : 1, time);
    if (about) r.judged = about;
    if (kind === 'slap' && (doing ?? r.judged)) paused.set(doing ?? r.judged, time + T.slapPause);
    if (doing) abort('slapped');
    poseOverride = { pose: kind === 'stroke' ? 'happy' : 'hurt', until: time + T.feedbackPose };
    feedbackShow = { kind, judged: r.judged, until: time + T.thoughtTime, result: r };
    if (r.judged) {
      notes.push({ kind: kind === 'stroke' ? 'heart' : 'frown', key: r.judged, t: time });
      if (lastDeed?.key === r.judged) lastDeed.told = kind;
      events.emit('giant-lesson', { key: r.judged, kind, liking: liking(r.judged) });
    } else notes.push({ kind: kind === 'stroke' ? 'heart' : 'frown', key: null, t: time });
    if (kind === 'stroke') grow(T.growPraise);
    if (kind === 'slap' && r.judged) scolded(soul, r.judged);
    if (kind === 'stroke' && about) {
      const { skilled: master, habit } = praised(soul, about);
      if (master) { addNote('star'); burst('gold'); events.emit('giant-skill', { key: about }); }
      if (habit) { addNote('idea'); delete soul.last[habit]; soul.next = time + 4; events.emit('giant-habit', { habit }); }
    }
    if (!act) { review = null; wait = T.toldTime; facing = `s${facing[1]}`; }
    writeThought();
  }
  /** How it feels about an act: -1 will not do it, 0 no opinion, 1 loves it. */
  const liking = (key) => (brain.isForbidden(key) ? -1 : Math.max(-1, Math.min(1, brain.liking(key) / T.likingFull)));
  events.on('stroke', (p) => { if (entity && p?.creatureId === entity.id) petted = time + PETTED; onFeedback('stroke', p); });
  events.on('slap', (p) => onFeedback('slap', p));

  events.on('tether', (p) => {
    if (!sync() || p?.creatureId !== entity.id || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    abort('tether');
    hello = 0; review = null;
    const f = field();
    let g = paths.goalNear(f, p.x, p.y, 1);
    if (g < 0 || !Number.isFinite(f.dist[g])) g = paths.goalNear(f, p.x, p.y, T.tetherRadius);
    if (g < 0 || !Number.isFinite(f.dist[g])) { tether = null; return; }
    tether = { x: p.x, y: p.y, arrived: false, until: Infinity, atRival: care.onLand(p.x, p.y, false) };
    act = { key: 'tether', verb: 'wander', target: 'none', c: { target: null }, phase: 'walk', path: paths.pathTo(f, g) ?? [], pi: 0, t: 0, stage: 0, tries: 0, recorded: true, holdId: null, dest: null, from: null, look: T.recheck, step: 0, hurry: true };
    wait = 0;
  });

  function writeThought() {
    const fb = feedbackShow && time < feedbackShow.until ? feedbackShow : null;
    const key = act ? (act.key !== 'tether' && act.key !== 'dance' && !act.whim ? act.key : null) : review?.key ?? null;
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
    while (notes.length && time - notes[0].t > T.noteTime) notes.shift();
    if (soul.flowers.length && time - soul.flowers[0].t > 420) soul.flowers.shift();
    stepTone(soul, T.alignLean * (game.state.alignment ?? 0) + T.brainLean * brain.alignmentLean(), dt);
    heedFire();
    heedSite();
    heedNews();
    if (act) runAction(dt);
    else if (time < hello) { facing = 'se'; setPose('wave'); }
    else if (beck && time < beck.by && beck.left > 0) { beck.left -= dt; facing = beck.x - beck.y > entity.x - entity.y ? 'se' : 'sw'; setPose('wave'); }
    else if (review && waitForWord()) setPose(time - review.at < T.proudTime ? (review.skill ? 'tada' : 'proud') : review.skill ? 'five' : review.near ? 'offer' : 'ask');
    else if (wait > 0) { wait -= dt; setPose('idle'); }
    else if (!whim()) decide();
    if (poseOverride && time < poseOverride.until) setPose(poseOverride.pose);
    else poseOverride = null;
    carryHeld();
    animT += dt;
    writeThought();
    if (game.motion?.enabled) look.update(dt, entity, act, pose, brain.weak, sizeNow(), soul.look);
    else look.reset();
  }

  /** Stands and looks to the player, longer while the hand is close, then gets on. */
  function waitForWord() {
    const h = game.systems.hand?.state, dx = (h?.x ?? 0) - entity.x, dy = (h?.y ?? 0) - entity.y;
    const here = !!h && game.input.pointer.inside;
    // the pointer is on its body or its head, which on screen lies over ground further up the picture
    review.near = here && Math.abs(dx - dy) * 16 < T.reviewSide && (dx + dy) * 8 > -T.reviewUp && (dx + dy) * 8 < 16;
    if (here && Math.abs(dx - dy) > 0.6) facing = dx > dy ? 'se' : 'sw'; // holds its head out on the hand's side
    if (review.skill && here && time - review.at > T.proudTime) { // its palm is up: a flick of the hand across it is a high five
      const px = (dx - dy) * 16 - side() * 31, py = (dx + dy) * 8 + 62, p = game.input.pointer;
      if (Math.abs(px) < 17 && Math.abs(py) < 17 && Math.hypot(p.vsx, p.vsy) > 60) {
        soul.fives++;
        burst('gold');
        events.emit('giant-five', { x: entity.x, y: entity.y });
        events.emit('stroke', { creatureId: entity.id, strength: 0.7 });
        return review !== null;
      }
    }
    if (review.near) review.until = Math.min(review.max, Math.max(review.until, time + 0.6));
    if (time < review.until) return true;
    review = null; wait = 0;
    return false;
  }

  /** What shows in it, -1 cruel to 1 kind: the step it has got to (src/creature/soul.js). */
  const leaning = () => soul.look / 5;
  const loadNow = () => act?.whim?.load ?? (act?.verb === 'haul' && act.target === 'rock' ? 'rock' : act?.key === 'eat:grain' ? 'bread' : undefined);
  /** What else its sprite needs: the tool in its hand, whom it carries, what it holds out, what just grew. */
  function extras() {
    const w = act?.whim, k = act && !w && act.stage === 0 ? act.key : null, since = time - soul.freshAt;
    return {
      tool: k === 'water:field' || k === 'water:building' ? 'pot' : k === 'build:building' ? 'mallet' : undefined, fine: act?.skill || undefined,
      ride: w?.rides || undefined, gift: w ? (w.load ? 'stone' : 'flower') : undefined, fresh: since < 0.25 ? 1 : since < 1.8 ? 2 : undefined,
    };
  }

  const frameNow = () => Math.floor(animT * T.animFps) % Math.max(1, FRAMES[pose] ?? 1);

  /** What floats up over its head when it is taught something, each note once and a little apart. */
  function drawNotes(ctx) {
    ctx.front?.push(paintNotes);
    paintNotes(ctx);
  }
  function paintNotes(ctx) {
    const at = game.motion?.enabled ? game.motion.at(entity) : entity, p = ctx.toView(at.x, at.y, at.z), crown = entity.sprite?.crown ?? [0, -60];
    if (review && time - review.at > T.proudTime) { // an empty heart beats there until a stroke fills it, or it gives up hoping
      const beat = Math.floor((time - lastDeed.at) * 4) % 2;
      if (review.until - time > 0.5 || beat) ctx.blit(getSprite('giant-note', { kind: 'want' }), p.vx + crown[0] - 24, p.vy + crown[1] - 2 - beat, false, ctx.lut);
    }
    for (const n of notes) {
      if (n.kind === 'burst') { // petals, embers or gold flying off it
        const u = (time - n.t) / 0.9;
        if (u < 1) for (let i = 0; i < 16; i++) {
          const a = i * 2.4, r = (14 + (i * 7) % 22) * (1 - (1 - u) ** 2), x = Math.round(p.vx + crown[0] + Math.cos(a) * r * 1.3), y = Math.round(p.vy + crown[1] + 22 + Math.sin(a) * r + 26 * u * u), c = ctx.lut[BURST[n.color][i % 3]];
          for (let j = 0; j < (u < 0.6 ? 4 : 1); j++) { const X = x + (j & 1), Y = y + (j >> 1); if (X >= 0 && Y >= 0 && X < ctx.w && Y < ctx.h) ctx.buf[Y * ctx.w + X] = c; }
        }
        continue;
      }
      // to the left of its head: its thoughts are on the right
      const t = (time - n.t) / T.noteTime, y = Math.round(p.vy + crown[1] + 12 - 22 * (1 - (1 - t) ** 3)), x = p.vx + crown[0] - (n.key ? 46 : 24);
      if (t > 0.85 && Math.floor(t * 60) % 2) continue; // flickers out
      ctx.blit(getSprite('giant-note', { kind: n.kind }), x, y, false, ctx.lut);
      ctx.keep?.push([x - 4, y - 12, x + (n.key ? 34 : 14), y + 12]);
      if (n.kind === 'heart') for (let i = 0; i < 4; i++) { // small ones rise off it
        const u = t * 1.5 - i * 0.12;
        if (u > 0 && u < 1) ctx.blit(getSprite('giant-note', { kind: 'spark' }), Math.round(p.vx + crown[0] - 21 + i * 14 + 3 * Math.sin(u * 7 + i)), Math.round(p.vy + crown[1] + 20 - 34 * u), false, ctx.lut);
      }
      if (!n.key) continue;
      const i = n.key.indexOf(':'), of = n.key.slice(i + 1);
      const icon = of === 'none' ? getSprite('ui-verb', { verb: n.key.slice(0, i) }) : getSprite('ui-target', { target: of });
      ctx.blit(icon, x + 7 + icon.ax, y - icon.h + 1 + icon.ay, false, ctx.lut);
      ctx.blit(getSprite('giant-note', { kind: n.kind === 'heart' ? 'up' : 'down' }), x + 22, y, false, ctx.lut);
    }
  }

  function draw(ctx) {
    if (!entity || !live(entity)) return;
    const lean = soul.look, size = sizeNow(), extra = extras();
    if (ctx?.list) {
      const at = soul.place;
      if (at && soul.cairn) ctx.list.push({ id: -2, x: at.x + 1, y: at.y - 0.6, z: world.heightAt(at.x + 1, at.y - 0.6), sprite: getSprite('giant-cairn', { n: soul.cairn }) });
      soul.flowers.forEach((f, i) => ctx.list.push({ id: -3 - i, x: f.x, y: f.y, z: world.heightAt(f.x, f.y), sprite: getSprite('giant-note', { kind: 'flower' }) }));
    }
    if (bed && ctx?.list) ctx.list.push({ id: -1, x: bed.x, y: bed.y, z: world.heightAt(bed.x, bed.y), sortDepth: bed.x + bed.y - 1.4, sprite: getSprite('giant-bed', { lean: lean < -1 ? -1 : 0 }) });
    if ((notes.length || review) && ctx?.overlay) ctx.overlay(drawNotes);
    const frame = frameNow();
    // The renderer pushes the entity itself into the draw list; its `lut` field is the item's LUT.
    const drawn = game.motion?.enabled ? look.opts(entity, facing, lean, size, loadNow(), extra) : null;
    entity.sprite = getSprite('creature', drawn ?? { pose, frame, facing, lean, size, load: loadNow(), ...extra });
    entity.lut = makeLut(lean / 5);
  }

  function save() {
    return {
      here: !!entity && live(entity), entity, brain: brain.serialize(), time, act, wait, tether, feedbackShow, poseOverride, pose, animT, facing, gut, review, lastDeed,
      grown, hello, beck, bed, toll, lastChoice, avoid, paused, wet, alarmT, siteT, dung, flights, soul,
    };
  }
  /** Takes save()'s state back; null: no giant, and one that comes later knows nothing. */
  function load(s) {
    mapRef = null;
    sync();
    brain.load(s?.brain);
    if (!s) return;
    ({ time, act, wait, tether, feedbackShow, poseOverride, pose, animT, facing, gut, review, lastDeed, grown, hello, beck = null, bed, toll, lastChoice, alarmT, siteT } = s);
    soul = { ...newSoul(), ...s.soul };
    wanted = s.here;
    entity = s.entity ?? null;
    if (toll) for (let i = 0; i < toll.length; i++) if (toll[i]) tolled.push(i);
    for (const [to, from] of [[avoid, s.avoid], [paused, s.paused], [wet, s.wet], [dung, s.dung], [flights, s.flights]]) for (const [k, v] of from) to.set(k, v);
    const load = (act?.verb === 'haul' || act?.whim?.load) && act.holdId != null ? world.get(act.holdId) : null;
    if (load) { act.loadSprite = load.sprite; load.sprite = null; }
  }
  /** Sends it to (x, y) to dance there with the people for `seconds` (grim if it leans that way).
   * `errand`: 'ship' to build there instead, 'board' to be off at a run, whatever it was at. */
  function dance(x, y, seconds, errand = null) {
    if (!sync()) return false;
    abort('dance');
    hello = 0; review = null; tether = null; wait = 0;
    brain.needs.hunger = Math.min(brain.needs.hunger, 0.1); // nobody goes hungry at a feast
    brain.needs.fatigue = Math.min(brain.needs.fatigue, 0.4);
    const f = field(), g = paths.goalNear(f, x, y, 1.2);
    if (g < 0 || !Number.isFinite(f.dist[g])) return false;
    const quiet = { c: { target: null }, stage: 0, tries: 0, recorded: true, holdId: null, dest: null, from: null, look: T.recheck, step: 0, t: 0 };
    act = { ...quiet, key: 'dance', errand, verb: 'wander', target: 'none', phase: 'walk', path: paths.pathTo(f, g) ?? [], pi: 0, hurry: true, until: time + seconds };
    return true;
  }
  /** It would like to be off to (x, y): in the next `within` seconds, once it is free, it waves that way. */
  function beckon(x, y, within = 20) { beck = { x, y, by: time + within, left: 2.6 }; }
  /** Keeps it at what it is doing now, or standing merrily, for another moment: something else moves it. */
  function stay() {
    if (!entity) return;
    if (act?.key === 'play:villager') { act.phase = 'do'; act.t = Math.max(act.t, 0.5); return; }
    abort('stay');
    act = { key: 'play:villager', verb: 'play', target: 'villager', c: { target: null }, phase: 'do', path: [], pi: 0, t: 0.5, stage: 0, tries: 0, recorded: true, holdId: null, dest: null, from: null, look: T.recheck, step: 0 };
  }
  /** Lets it choose for itself again. */
  function rest() { if (act) abort('rest'); review = null; wait = 0.8; }
  /** What it brings to a new island: its size and itself. What it has learned stays in its brain. */
  const luggage = { get grown() { return grown; }, set grown(v) { grown = v; }, get soul() { return packed(soul); }, set soul(v) { soul = { ...newSoul(), ...v }; } };

  return {
    update,
    draw,
    save,
    load,
    luggage,
    dance,
    stay,
    beckon,
    rest,
    /** On its way to a dance, and at it. */
    get coming() { return act?.key === 'dance'; },
    get dancing() { return act?.key === 'play:villager'; },
    /** Why it is there: 'ship', 'board' or null. */
    get errand() { return act?.errand ?? null; },
    /** Has it nothing better to do? Awake, fed, and neither sent somewhere nor asked for a word. */
    get idle() { return !!entity && !entity.held && !entity.airborne && !tether && !review && !brain.weak && time >= hello && brain.needs.hunger < 0.8 && brain.needs.fatigue < 0.8 && (!act || ['wander', 'idle', 'poop'].includes(act.verb) || (act.verb === 'play' && !act.until)) && act?.key !== 'dance'; },
    setup,
    debug,
    brain,
    paths,
    care,
    /** For the interface: what a player wants to know about it at a glance. */
    card() {
      if (!entity) return null;
      const n = brain.needs, asleep = act?.verb === 'sleep' && act.phase === 'do';
      const known = brain.table().aggregates.map((a) => a.key).filter((k) => lessonWords(k) && !KNOWN.includes(k) && Math.abs(liking(k)) >= 0.05);
      const mood = asleep ? 'Asleep' : feedbackShow && time < feedbackShow.until ? (feedbackShow.kind === 'stroke' ? 'Delighted' : 'Sorry') : brain.weak ? 'Weak with hunger'
        : review ? 'Hopeful' : n.hunger > 0.75 ? 'Hungry' : n.fatigue > 0.85 ? 'Sleepy' : n.boredom > 0.9 ? 'Bored' : soul.look <= -3 ? 'Grumpy' : 'Happy';
      const w = act?.whim?.kind, told = feedbackShow && time < feedbackShow.until ? feedbackShow.kind : null;
      return {
        name: NAME,
        doing: asleep ? 'fast asleep' : time < hello ? 'saying hello' : review ? 'waiting for a word from you' : doingWords(act),
        mood,
        asleep, look: soul.look,
        /** The face for its portrait: 'shut', 'glad', 'sad', 'wide' or null for its everyday one. */
        face: asleep ? 'shut' : told === 'slap' || brain.weak || w === 'mourn' ? 'sad' : w === 'hide' || w === 'bloom' ? 'wide' : told || (w && w !== 'guard' && w !== 'sit') || pose === 'dance' ? 'glad' : null,
        habits: [...soul.habits], friend: whims.friend()?.id ?? null,
        lessons: [...KNOWN, ...known].map((key) => { const [verb, target] = key.split(':'); return { key, verb, target, icon: { verb, target }, words: lessonWords(key), liking: liking(key), praise: soul.praise[key] ?? 0, skilled: skilled(soul, key) }; })
          .sort((a, b) => Math.abs(b.liking) - Math.abs(a.liking)),
        growth: grown / T.grownAt,
        size: sizeNow(),
        canPraise: !!review,
        lastDeed: lastDeed ? { ...lastDeed, words: lessonWords(lastDeed.key), ago: time - lastDeed.at } : null,
      };
    },
    /** Screen px from the drawn feet to the hand that holds a thrown or eaten thing, or null. Visual only. */
    handOffset: () => (!game.motion?.enabled ? null : act?.whim?.rides ? [-side() * RIDER[0] * CREATURE_SIZES[sizeNow()], -RIDER[1] * CREATURE_SIZES[sizeNow()]] : look.handOffset(act)),
    /** What it remembers and has made of it (src/creature/soul.js), for checks and the debug panel; and a whim to order. */
    get soul() { return soul; },
    whim(w) { if (act) abort('whim'); startWhim(w); },
    get entity() { return entity; },
    get time() { return time; },
    get history() { return history; },
    state() {
      return {
        id: entity?.id ?? null, x: entity?.x, y: entity?.y, z: entity?.z, pose, frame: frameNow(), facing,
        action: act ? { key: act.key, phase: act.phase, stage: act.stage, whim: act.whim?.kind, target: act.c.target ? { ...act.c.target } : null } : null,
        waiting: !act && wait > 0,
        needs: { ...brain.needs }, weak: brain.weak, speedMult: brain.speedMult, canThrow: brain.canThrow,
        lean: leaning(), leanStep: soul.look, extras: extras(), size: sizeNow(), load: loadNow(), review: review ? { ...review } : null, bed: bed ? { ...bed } : null,
        tether: tether ? { ...tether } : null, thought: game.state.creatureThought ?? null,
        lastChoice, gut, time,
        feedback: feedbackShow ? { kind: feedbackShow.kind, judged: feedbackShow.judged, until: feedbackShow.until } : null,
      };
    },
  };
}
