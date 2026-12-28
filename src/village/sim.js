// Village simulation for both villages: setup from the map's sites, villager jobs, hauling,
// blueprints and construction, fields and food, the store and the mine, births, worship power,
// death, wrecks and fear, and the forests that regrow. Inert until setup() is called after
// world.loadMap(), so scenarios that load a map for other systems are not filled with villages. Sim
// randomness only from game.rng; no DOM.
//
// Economy (step 3 of docs/gameplay-spec.md): one store kind holds grain, wood and ore, up to
// storeCap of each; carriers take a load to the nearest usable store with room for it. A prebuilt
// mine near each village holds a finite amount of ore that miners carry to the store. Foresters
// plant a sapling where they fell a tree, saplings grow over treeGrowTime (rain speeds them, see
// src/miracles/effects.js), grown trees seed saplings at forest edges while the island holds fewer
// trees than it started with, and rain seeds saplings on free grass under the cloud.
//
// Recovery (both villages): every building of ours that is wrecked (fire, lightning, anything that
// takes hp to 0; never the mine, and a fallen temple is raised again on its spot instead: ruin.js) goes on the village's `lost` list. Foresters clear wrecks that
// still hold timber before they fell trees, and builders clear them when they have no wood to haul;
// clearing takes clearTime and salvages salvageShare of the timber (and of a store's grain and ore).
// Once a lost building's wreck is gone, the village re-places its blueprint on the old footprint, or
// on the nearest free spot within rebuildRadius (one validate() accepts: no rock, tree, water or
// building in it); a wreck still standing after wreckWait seconds no longer holds it up and it goes
// up beside the wreck. A lost store (oneOf) goes up beside its wreck at once
// when the village has none, and is not rebuilt while it has one. At most rebuildSites re-placed
// blueprints at a time, rebuildOrder first; the player's own blueprints are never refused for their
// number. These blueprints are marked `auto`. A blueprint the village or the player places on a lost
// building's wreck or within rebuildRadius of its old spot takes the place of one lost building of
// its type, so nothing is rebuilt twice, and the player may place over a re-placed
// blueprint that has no wood in it yet (it goes back on the list). Builders and foresters work one
// focus site at a time (focus()). With no usable store, no one is sent to farm, carried grain
// is set down and ripe crops wait in the fields. Temples and mines never fall: every hp write on one stops at
// templeMinHp (stoneHp), so worship resumes once a fire on it is out. An empty blueprint can't burn,
// and one knocked to hp 0 leaves no wreck: it goes on the lost list and its plot is removed at once. While a village with a temple has
// fewer than settlerMinPop villagers, a settler arrives at the temple every settlerInterval seconds;
// births then take over as houses and grain return.
//
// Everything people do that is not their job (homes, families, evenings, nights, errands) is in lives.js,
// asked first whenever somebody has finished what they were doing. The sim keeps the time of day itself
// (dayTime). When beds, food or store room are short for `patience` seconds and the player has planned
// nothing for it, the player's people put up a plain building themselves (fend).
//
// The town (town.js) says what each village wants, how its people feel and how splendid it looks; the
// sim feeds it once a second, lets mood set the pace of births, and has the rival build what
// its own people ask for. Finer buildings cost ore as well as wood: a blueprint turns into a site once
// both are in. Streets (streets.js) run between finished buildings, and villagers keep to them. When
// belief crosses a step the alignment system calls migrate(): a group of the rival's people pack up and
// walk to the player's town, where they join it (migrants-leave, migrants-arrive).
import { createNeeds } from './needs.js';
import { VILLAGE as T, KINDS, PLACEABLE, START_LAYOUT, STOCK_KINDS, TOWN, MIGRATION, HOMES, DECOR, LOOK_COUNT, NICE, WONDER, FESTIVAL, BOATS, woodIn, oreIn } from './config.js';
import { createPaths } from './path.js';
import { createReactions } from './react.js';
import { floorOf, tendDamage } from './ruin.js';
import { createStreets } from './streets.js';
import { newTown, updateTown, grieve, birthPace } from './town.js';
import { createLives } from './lives.js';
import { createWonders, godLook, wonderRise, workRoom } from './wonder.js';
import { createFestival } from './festival.js';
import { createBoats } from './boats.js';
import { createTrims, isTrim } from './trims.js';
import { DAY, OPENS } from './day.js';
import { liveRocks } from '../systems/terrain.js';

const OWNERS = ['player', 'rival'];
/** Prebuilt stone buildings: never on the lost list. The mine and the player's temple never fall (stoneHp); the rival's temple can, and ruin.js brings it back. */
const STONE = new Set(['temple', 'mine']);
/** Nothing in these to burn: a fire next door passes them by. */
const FIREPROOF = new Set(['mine', 'garden', 'statue', 'bathhouse', 'wonder']);

/** True for a thing resting on the ground that a villager may take: not in the hand, not in flight
 * (the hand and the creature set `airborne` while their flight physics moves it) and not sinking in
 * the sea (the hand sets `sinking` until it removes it). Before round 39 the village tested a
 * `flying` field that nothing sets, so villagers took thrown wood and grain mid-air and felled
 * trees in flight. Used by item and tree selection and again at the moment of pickup or felling,
 * since a thing can be thrown between choosing it and reaching it. */
export const grounded = (e) => !e.held && !e.airborne && !e.sinking;

/** What site b still lacks of 'wood' or 'ore'. */
export const lacking = (b, kind) => (kind === 'wood' ? Math.max(0, b.woodCost - b.woodHave) : kind === 'ore' ? Math.max(0, (b.oreCost ?? 0) - (b.oreHave ?? 0)) : 0);
/** A blueprint with all its wood and ore in turns into a site to work on. */
function stocked(b) { if (b.stage === 'blueprint' && !lacking(b, 'wood') && !lacking(b, 'ore')) b.stage = 'building'; }

/** Puts wood or ore item `it` into blueprint `site`, no more than the site still needs: the item keeps the rest and is removed from the world only once empty, so a big load
 * is never sunk into a nearly full site. A site with all it needs in moves on to 'building'. Returns
 * the amount put in. Shared by the village's builders (unload) and the creature's haul, so both
 * deliver by the same rule (round 39: the creature added its whole load and lost the surplus). */
export function putWood(world, site, it) {
  const amount = it.amount ?? 1;
  const n = Math.min(amount, lacking(site, it.kind));
  if (it.kind === 'ore') site.oreHave += n; else site.woodHave += n;
  it.amount = amount - n;
  if (it.amount <= 0) world.remove(it.id);
  stocked(site);
  return n;
}

/** Removes tree t from the world and from the map's tree list (so a reloaded view does not bring it
 * back). Shared by foresters, the creature's haul and the hand drawing a tree's wood out. */
export function removeTree(world, t) {
  world.remove(t.id);
  const i = t.src ? world.trees.indexOf(t.src) : -1;
  if (i >= 0) world.trees.splice(i, 1);
}

/** Room left in store b for `kind` (grain, wood or ore) under VILLAGE.storeCap. */
export const storeRoom = (b, kind) => Math.max(0, T.storeCap - (b[kind] ?? 0));

/** Position of a building type in rebuildOrder (types not listed come last). */
const rank = (t) => { const i = T.rebuildOrder.indexOf(t); return i < 0 ? T.rebuildOrder.length : i; };

export function createVillageSim(game) {
  const { world, events } = game;
  const paths = createPaths(world);
  const feelings = createReactions(game, { scare: (v, x, y) => scare(v, x, y), hurry: (v, x, y, dt) => hurry(v, x, y, dt) }); // people stop to cheer, point or cower
  const streets = createStreets(world, paths);
  const air = new Map(); // villager id -> seconds left to wait for `landed`
  // What people do off the job (lives.js): homes, children, evenings, nights, errands.
  const lives = createLives(game, {
    paths, streets, feelings, air,
    time: () => time, day: () => (dayTime() / DAY) % 1, dayNumber: () => Math.floor(dayTime() / DAY + 0.3), ready: () => mapRef !== null && mapRef === world.height,
    village: (owner) => villages[owner],
    familyPace: (vill) => (vill.owner === 'player' ? festival.cheer : 1) * birthPace(vill.town) / (vill.owner === 'rival' ? 1 + T.doubtBirths * (game.state.belief ?? 0) : 1),
    treeRoom: () => world.query({ kind: 'tree' }).length < treeCap,
    raise: (...a) => raise(...a), chooseWreck: (v) => chooseWreck(v), clearWreck: (v, w) => clearWreck(v, w),
    turn: (v, x, y) => setFacing(v, x - v.x, y - v.y), gate: (vill) => (vill.gate ??= gateOf(vill)),
    tileOf: (e) => tileOf(e), tileAt: (x, y) => tileAt(x, y), need: (v, task) => needs.turn(v, task), own: (...a) => own(...a), homesOf: (o) => homesOf(o), grainOf: (o) => grainOf(o), takeGrain: (o, n) => takeGrain(o, n),
    goto: (...a) => goto(...a), walk: (v, dt) => walk(v, dt), moveToward: (...a) => moveToward(...a), speed: (v) => speed(v), scare: (v, x, y) => scare(v, x, y),
    carried: (v) => carried(v), dropCarry: (v) => dropCarry(v), pickUp: (v, it) => pickUp(v, it), deliver: (v, it) => deliver(v, it), canTake: (o, k) => canTake(o, k), grounded, bad: (v, id) => bad(v, id),
    setJob: (v, job) => setJob(v, job), spawnVillager: (...a) => spawnVillager(...a), doorstep: (b, v) => doorstep(b, v), campSite: (vill) => campSite(vill), holdsTemple: (vill) => holdsTemple(vill),
    seedable: (x, y) => seedable(x, y), plantSapling: (...a) => plantSapling(...a),
  });
  // The big things and the small ones (each in its own module): the wonder, festivals, boats, trims.
  const shared = {
    paths, streets, ready: () => mapRef !== null && mapRef === world.height, time: () => time, day: () => (dayTime() / DAY) % 1, shiftDay: (p) => { dayShift += p * DAY; },
    village: (o) => villages[o], own: (...a) => own(...a), grainOf: (o) => grainOf(o), stockOf: (o, k) => stockOf(o, k), takeGrain: (o, n) => takeGrain(o, n),
    buildingOn: (x, y) => buildingOn(x, y), inRange: (...a) => inRange(...a), spawnVillager: (...a) => spawnVillager(...a), plantSapling: (...a) => plantSapling(...a), relay: () => layStreets(true),
    feel: (...a) => feelings.feel(...a), give: (v, task) => lives.give(v, task), wake: (v, s) => api.wake(v, s), visit: (n) => migrate({ count: n, visit: true }), join: (v) => join(v), goBack: (v) => goBack(v),
    putTrim: (...a) => trims.put(...a), wonderOf: (god) => wonders.of(god),
    gate: (vill) => (vill.gate ??= gateOf(vill)), removeTree: (t) => removeTree(world, t), busy: () => !!game.state.scene,
  };
  const wonders = createWonders(game, shared), festival = createFestival(game, shared), boats = createBoats(game, shared), trims = createTrims(game, shared), needs = createNeeds(game, shared);
  /** Seconds on the clock of the sky (src/render/daylight.js) since the first day began. */
  const dayTime = () => time + OPENS + dayShift;
  let dayShift = 0;
  let laid = '', layT = 0, townT = 0; // the buildings the streets were last laid for, and timers
  let groups = [];  // people on their way over: { n, left, came, how }
  let mapRef = null; // world.height of the map we were set up on; null = inert
  let time = 0;
  let villages = {};
  const keepJob = new Set(); // villager ids whose last release (a throw, a shake, the creature's drop) sets no job on landing
  const badUntil = new Map(); // "villager:target" -> time before which that villager skips the target as unreachable
  const bad = (v, id) => badUntil.get(`${v.id}:${id}`) > time;
  let strikes = [];
  // Forests: saplings and other trees still growing (ids), the tree count the island may grow back
  // to (its count at setup), and the timers of the spread and of rain sprouting.
  const growing = new Set();
  let treeCap = 0, spreadT = 0, sproutAcc = 0;

  const tileOf = (e) => Math.floor(e.y) * world.w + Math.floor(e.x);
  const tileAt = (tx, ty) => ty * world.w + tx;
  const live = (e) => e && world.get(e.id) === e;
  const usable = (b) => live(b) && b.stage === 'done' && b.hp > 0 && !(b.burning > 0);
  const isSite = (b) => (b.stage === 'blueprint' || b.stage === 'building') && b.hp > 0;
  /** Buildings of `owner`'s own village. A village won over is the player's too, but its fields and
   * homes are a long walk off, so its people never count on them. */
  const own = (owner, type) => world.query({ kind: 'building' }).filter((b) => b.owner === owner && (b.home ?? owner) === owner && (!type || b.type === type));
  /** All of `owner`'s buildings, a village won over among them. */
  const held = (owner, type) => world.query({ kind: 'building' }).filter((b) => b.owner === owner && (!type || b.type === type));
  const d2 = (a, x, y) => (a.x - x) ** 2 + (a.y - y) ** 2;
  /** Distance from a point to a building's footprint rectangle (0 inside). */
  function rectDist(b, x, y) {
    if (b.tx === undefined) return Math.max(0, Math.hypot(b.x - x, b.y - y) - 0.5);
    const dx = Math.max(b.tx - x, 0, x - (b.tx + b.fw)), dy = Math.max(b.ty - y, 0, y - (b.ty + b.fh));
    return Math.hypot(dx, dy);
  }
  function nearest(list, x, y) {
    let best = null, bd = Infinity;
    for (const e of list) { const d = d2(e, x, y); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  // ---- placement -------------------------------------------------------------------------------

  /** A wreck of ours that builders clear and a new blueprint may replace. Never the temple, the worship
   * site, or the mine (stoneHp keeps both from wrecking at all). */
  const isWreck = (b) => b.stage === 'wrecked' && b.madeBy === 'village' && !STONE.has(b.type);
  /** A re-placed blueprint `owner` may build over: placed by recovery, no wood delivered yet, not alight. */
  const isOpenAuto = (b, owner) => b.auto === true && b.owner === owner && b.stage === 'blueprint' && b.hp > 0 &&
    !(b.woodHave > 0) && !(b.oreHave > 0) && !(b.burning > 0);
  /** Chipped or scorched, and worth mending. */
  const isHurt = (b) => b.stage === 'done' && b.hp > 0 && b.hp < 0.97 && !(b.burning > 0) && b.madeBy === 'village';
  /** What a blueprint placed by `owner` (not by recovery) may replace. */
  const clearable = (b, owner) => isWreck(b) || isOpenAuto(b, owner);

  /** Footprint origin for a building centred on tile (tx, ty); even sizes extend toward +x/+y. */
  const origin = (k, tx, ty) => ({ ox: tx - ((k.fw - 1) >> 1), oy: ty - ((k.fh - 1) >> 1) });

  /** True when (x, y) is inside `owner`'s village influence: within influenceR of its temple or
   * buildingInfluenceR of a finished building of its own. Only finished buildings extend it. Round 43:
   * any building not wrecked counted, so unbuilt blueprints placed one from the next chained across
   * the island (6 woodpile blueprints reached 2.8 tiles from the rival centre) without anything being
   * built. The mine, placed by setup about 10 tiles out, does not extend it either. */
  function inRange(owner, x, y, more = 0) {
    const temple = villages[owner]?.temple;
    if (temple && temple.hp > 0 && Math.hypot(temple.x - x, temple.y - y) <= T.influenceR + more) return true;
    return held(owner).some((b) => b.stage === 'done' && b.type !== 'mine' && Math.hypot(b.x - x, b.y - y) <= T.buildingInfluenceR + more);
  }
  /** The circles inRange answers for: [x, y, r] each. */
  function reaches(owner) {
    const temple = villages[owner]?.temple;
    return [...(temple && temple.hp > 0 ? [[temple.x, temple.y, T.influenceR]] : []), ...held(owner).filter((b) => b.stage === 'done' && b.type !== 'mine').map((b) => [b.x, b.y, T.buildingInfluenceR])];
  }
  /** True when (x, y) is inside either village's influence: town land, kept free of new trees. */
  const inTown = (x, y) => OWNERS.some((o) => inRange(o, x, y));

  /** { ok, reason } for a building of `type` centred on tile (tx, ty). `auto` (recovery re-placing a
   * lost building near its old spot): no influence check, and wrecks and blueprints all block. */
  function validate(type, tx, ty, owner = 'player', { setup = false, margin = 0, auto = false, fell = false } = {}) {
    const k = KINDS[type];
    if (!k) return { ok: false, reason: `unknown building kind "${type}"` };
    if (!setup && !PLACEABLE.includes(type)) return { ok: false, reason: `"${type}" cannot be placed (prebuilt only)` };
    if (!Number.isInteger(tx) || !Number.isInteger(ty)) return { ok: false, reason: 'tile coordinates must be integers' };
    if (isTrim(type)) return trims.validate(type, tx, ty);
    if (type === 'wonder' && owner === 'player' && !setup) {
      if (world.query({ kind: 'building' }).some((b) => b.type === 'wonder' && b.stage !== 'wrecked')) return { ok: false, reason: 'one wonder is enough' };
      if ((villages.player?.town.pop ?? 0) < WONDER.people) return { ok: false, reason: `needs a town of ${WONDER.people}` };
    }
    const { ox, oy } = origin(k, tx, ty);
    let lo = Infinity, hi = -Infinity;
    for (let y = oy; y < oy + k.fh; y++)
      for (let x = ox; x < ox + k.fw; x++) {
        if (!world.inBounds(x, y)) return { ok: false, reason: 'outside the map' };
        const g = world.ground[tileAt(x, y)], h = world.height[tileAt(x, y)];
        if (g <= 1) return { ok: false, reason: 'water' };
        if (g === 5) return { ok: false, reason: 'bare rock' };
        if (g > 5) return { ok: false, reason: 'not buildable ground' };
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
    // The wonder is so big that it may stand out past the last houses, on a slope its steps take up, and
    // the wood it goes up in makes way for it.
    const great = type === 'wonder';
    if (hi - lo > (great ? 2 : 1)) return { ok: false, reason: 'too steep (height varies by more than 1)' };
    const cx = ox + k.fw / 2, cy = oy + k.fh / 2;
    if (!setup && !auto && !inRange(owner, cx, cy, great ? WONDER.outside : type === 'harbour' ? BOATS.outside : 0)) return { ok: false, reason: 'out of range (outside the village influence)' };
    for (const b of world.query({ kind: 'building' })) {
      if (!auto && clearable(b, owner)) continue; // placeBlueprint clears it
      const bx = b.tx ?? Math.floor(b.x), by = b.ty ?? Math.floor(b.y), bw = b.fw ?? 1, bh = b.fh ?? 1;
      if (ox < bx + bw + margin && bx < ox + k.fw + margin && oy < by + bh + margin && by < oy + k.fh + margin)
        return { ok: false, reason: 'overlaps a building' };
    }
    const inside = (p) => p.x >= ox && p.x < ox + k.fw && p.y >= oy && p.y < oy + k.fh;
    // liveRocks: the map's rock records only until the terrain system has made them entities, then
    // the entities alone, so a rock the hand carried off frees its old tile (src/systems/terrain.js).
    if (liveRocks(world).some(inside)) return { ok: false, reason: 'a rock is in the way' };
    if (!setup && !great && !fell && world.query({ kind: 'tree' }).some((t) => !t.held && inside(t))) return { ok: false, reason: 'trees are in the way' };
    if (!setup && !auto && ['relic', 'keepsake'].some((kind) => world.query({ kind }).some((e) => !e.held && !e.airborne && inside(e)))) return { ok: false, reason: 'something from a tale stands here' };
    if (type === 'harbour' && !boats.shoreOf(ox, oy, k.fw, k.fh)) return { ok: false, reason: 'needs the shore' };
    return { ok: true, reason: null, ox, oy };
  }

  /** The look a new building takes: the one the nearest few of its kind wear least, so no two homes
   * side by side are copies of each other. */
  function pickLook(type, owner, x, y) {
    const n = LOOK_COUNT[type]?.[owner] ?? 1;
    if (n < 2) return 0;
    const near = own(owner, type).sort((a, b) => d2(a, x, y) - d2(b, x, y) || a.id - b.id).slice(0, n - 1);
    const from = Math.abs(Math.imul(Math.round(x * 2), 73) + Math.imul(Math.round(y * 2), 179)) % n;
    let best = from, bs = Infinity;
    for (let k = 0; k < n; k++) {
      const look = (from + k) % n;
      const score = near.reduce((sum, b, i) => sum + (b.look === look ? n - i : 0), 0);
      if (score < bs) { bs = score; best = look; }
    }
    return best;
  }

  function spawnBuilding(type, ox, oy, owner, stage) {
    const k = KINDS[type];
    const x = ox + k.fw / 2, y = oy + k.fh / 2;
    const done = stage === 'done';
    const b = world.spawn('building', {
      x, y, z: world.heightAt(x, y), vx: 0, vy: 0, vz: 0,
      type, owner, home: owner, stage, tx: ox, ty: oy, fw: k.fw, fh: k.fh, look: pickLook(type, owner, x, y),
      hp: 1, flammable: stage !== 'blueprint' && !FIREPROOF.has(type), grabbable: false, burning: 0, // an empty blueprint has nothing to burn
      woodCost: k.cost, woodHave: done ? k.cost : 0, oreCost: k.ore, oreHave: done ? k.ore : 0, progress: done ? k.buildTime : 0,
      wood: 0, grain: 0, ore: 0, madeBy: 'village',
    });
    if (type === 'wonder') b.god = godLook(game.state.alignment ?? 0);
    if (type === 'field') { b.growth = 0; b.rainBoost = 0; b.tendAt = -1; }
    if (type === 'mine') b.ore = T.mineOre; // the seam: finite, never refilled
    if (STONE.has(type)) stoneHp(b);
    return b;
  }

  /** Temples are stone: every hp write on the player's temple (floorOf in ruin.js; the rival's may reach 0) stops at templeMinHp, whoever makes it (fire,
   * lightning, a thrown object, the creature's smash, a test), so a temple is chipped and scorched
   * but never reaches hp 0 and is never wrecked. Round 43: before, only thrown-object hits were
   * floored here (the creature floored its own smash); fire and lightning took a temple to 0, the
   * update below wrecked it, and nothing repairs a temple, so worship (which needs a usable temple)
   * ended for good after one lightning bolt, or one fire on a temple a creature smash had chipped
   * to 0.5. Flooring in this one setter covers every writer, present and future; a floored temple
   * is usable again once its fire is out (fire.js lets a fire on an entity above hp 0 burn out after
   * burnTime). */
  function stoneHp(b) {
    let hp = b.hp;
    Object.defineProperty(b, 'hp', {
      enumerable: true,
      configurable: true,
      get: () => hp,
      set: (v) => { hp = Math.max(v, floorOf(b)); },
    });
  }

  function clearTrees(ox, oy, fw, fh) {
    for (const t of world.query({ kind: 'tree' })) {
      if (t.x >= ox && t.x < ox + fw && t.y >= oy && t.y < oy + fh) removeTree(world, t);
    }
  }

  /** Best centre tile for `type` near the village centre at about `pref` tiles out, or null. */
  function findSpot(type, owner, pref, opts) {
    const v = villages[owner];
    const R = Math.ceil(pref + 6), cx = Math.floor(v.cx), cy = Math.floor(v.cy);
    const cands = [];
    for (let ty = cy - R; ty <= cy + R; ty++)
      for (let tx = cx - R; tx <= cx + R; tx++) {
        const d = Math.hypot(tx + 0.5 - v.cx, ty + 0.5 - v.cy);
        if (d > R) continue;
        if (type !== 'temple' && v.temple && rectDist(v.temple, tx + 0.5, ty + 0.5) < 3) continue; // room to walk round the temple and reach its orbs
        const tie = (((tx * 7 + ty * 13 + v.phase) % 17) + 17) % 17;
        cands.push({ tx, ty, s: Math.abs(d - pref) + tie * 0.004 });
      }
    cands.sort((a, b) => a.s - b.s || a.ty - b.ty || a.tx - b.tx);
    for (const c of cands) if (validate(type, c.tx, c.ty, owner, opts).ok) return c;
    return null;
  }

  function placeBlueprint(type, tx, ty, owner = 'player') {
    const r = validate(type, tx, ty, owner, { fell: owner === 'player' }); // the player's plan: whatever trees stand there come down for it
    if (!r.ok) { api.lastReason = r.reason; return null; }
    if (isTrim(type)) { api.lastReason = null; return trims.place(type, tx, ty); }
    const k = KINDS[type];
    trims.clear(r.ox, r.oy, k.fw, k.fh);
    let timber = 0;
    if (type === 'wonder') clearTrees(r.ox, r.oy, k.fw, k.fh);
    else for (const t of world.query({ kind: 'tree' })) if (!t.held && t.x >= r.ox && t.x < r.ox + k.fw && t.y >= r.oy && t.y < r.oy + k.fh) {
      timber += woodIn(t);
      events.emit('tree-felled', { tree: t, x: t.x, y: t.y, z: t.z, by: { x: t.x - 1, y: t.y } });
      removeTree(world, t);
    }
    const cleared = [];
    for (const w of world.query({ kind: 'building' }))
      if (clearable(w, owner) && w.tx < r.ox + k.fw && r.ox < w.tx + w.fw && w.ty < r.oy + k.fh && r.oy < w.ty + w.fh) {
        if (w.stage === 'wrecked') salvageStock(w, true); // what clearing it would have saved is set down
        world.remove(w.id);
        cleared.push(w.id);
        if (w.stage !== 'wrecked') lose(w); // a re-placed blueprint built over: its building is still lost
      }
    const b = spawnBuilding(type, r.ox, r.oy, owner, KINDS[type].cost > 0 && type !== 'wonder' ? 'blueprint' : 'building');
    if (timber && b.stage === 'blueprint') { const use = Math.min(timber, lacking(b, 'wood')); b.woodHave += use; timber -= use; } // the plan keeps the timber
    if (timber >= 1) world.spawn('wood', { x: b.x, y: b.y + k.fh / 2 + 0.4, z: world.heightAt(b.x, b.y + k.fh / 2 + 0.4), vx: 0, vy: 0, vz: 0, amount: Math.round(timber), grabbable: true, carriedBy: null, madeBy: 'village' });
    claim(owner, type, b, cleared);
    api.lastReason = null;
    events.emit('building-placed', { buildingId: b.id, kind: type, owner });
    return b.id;
  }

  // ---- recovery: lost buildings come back -------------------------------------------------------
  //
  // Round 26: why the economy did not recover from chaos, and what changed.
  // What failed: in the chaos check (scripts/check-village.mjs section 11, one act every 2 s for 10
  // minutes) the player village ended with 0-1 re-placed buildings finished, 13-36 blueprints open
  // and wood 0, grain 0 in 26 of 30 seed pairs. Rocks were not the cause (round 23's bisect: the
  // result is the same without them).
  // Why: (1) Sprawl. Nothing capped open sites: the chaos places a blueprint every ~17 s, a placed
  // blueprint of a lost type claimed the lost entry, and builders took "re-placed first, else the
  // oldest", so wood was spread over 20+ sites and few finished. (2) Wood. At 0 stock builders stood
  // idle (they only hauled from the woodpile, one log a trip); assignment filled worshippers,
  // builders and farmers before foresters, so a 3-villager village could have no forester at
  // all; a wreck's timber was salvaged only by an idle builder; and a load delivered to a site was
  // sunk whole even past its cost. (3) Food. A lost storehouse waited behind the woodpile and for its
  // wreck to be cleared (or 120 s), so grain stayed at 0, villagers walked at hungrySpeed for half
  // the run and still went to pray. (4) A dead end: a builder holding wood or salvage with nowhere
  // to take it held it for ever and never built again.
  // What changed: jobs dealt in tiers, shortages first (farmers at 0 grain, foresters before
  // builders at 0 wood, no worship while starving); builders and foresters share one focus site
  // (focus(): a building the village has none of first, in rebuildOrder storehouse, woodpile, field,
  // house; then sites that need only labour; then re-placed lost buildings), builders keep a site until it is done and
  // fetch their own wood (salvage, else a tree) when the pile is empty; foresters clear timbered
  // wrecks before felling trees; salvage includes stacked wood and stored grain; a lost store is
  // re-placed at once when the village has none; a load with nowhere to go is set down; farmers are
  // re-dealt the tick a field or storehouse finishes. Tunables then (in logs, before the step-1 retune): treeYield 2, salvageShare 0.75,
  // haulLoad 3, rebuildSites 2 re-placed sites at once.
  //
  // Round 28: the stress rate, and the last two changes.
  // Rounds 23 and 26 still failed because the chaos check burnt the village faster than the game
  // lets a player burn it. Its fire and lightning were free: about 45 ignitions and 24 strikes in 10
  // minutes, roughly 1600 power of casts, and the player village lost 17-31 buildings (about 2 a
  // minute). Worship pays 0.08 power/s per worshipper with a quarter of adults praying (2 of the
  // starting 9, ~10 power a minute; 4-5 once the village grows to 13-21, ~20-24 a minute) and fire
  // costs 20, lightning 30 (src/miracles/tuning.js): a real player affords one fire every 1-2
  // minutes. The check now casts through miracles.cast with its real cost (see runChaos in
  // scripts/check-village.mjs), so the stress is what the game permits: 1-8 paid fires a run, 5 on
  // average, against 32-58 free ones.
  // A/B split (game seeds 1-50, chaos seeds 5001-5050, measured at the end of the chaos minutes;
  // pass = 2+ re-placed buildings finished during the run and 2+ standing at the end, wood or grain
  // in a standing store or woodpile, 3+ villagers): main's village code with free casts 0/50; main
  // with paid casts 7/50; this code with free casts 4/50; this code with paid casts 50/50. Each fix
  // alone falls short. Free casts defeat this code by burning what it rebuilds: of its 46 misses, 44
  // still finished 2+ re-placed buildings, but 41 had fewer than 2 left standing at the end, 28 had
  // empty stores and 22 fewer than 3 villagers. Under paid casts main misses on structure, faults
  // (1)-(4) above: 41 of its 43 misses finished fewer than 2 re-placed buildings (sprawl, wood),
  // 5 had empty stores (food), none fell below 3 villagers. With paid casts the structural fixes
  // carry the recovery, and two round-26 additions were dropped or changed:
  // (1) Round 26's siteCap (4 open sites per village, validate refused the player's 5th blueprint)
  // is gone: it blocked the player's own building. Only re-placed sites have a cap (rebuildSites).
  // (2) claim(): a player blueprint of a lost type anywhere in the village cancelled the rebuild, so
  // the chaos's random blueprints silently ate most rebuilds; now only one placed on the wreck or
  // within rebuildRadius of the old spot stands in for it. wreckWait 120 -> 30 s: with the player's
  // sites uncapped, builders rarely clear a wreck within 2 minutes, and a lost building waited that
  // long before going up beside it.
  // Measured (300 seed pairs, the paid chaos procedure, measured at the end of the 10 chaos minutes,
  // no calm period): 2-8 fire casts and 0-1 lightning per run; 295 of 300 end with 2+ re-placed lost
  // buildings finished and standing, wood or grain in the storehouses or woodpiles and 3+ villagers
  // (the 5 misses: a cast in the last minutes burnt re-placed buildings, or so little was lost that
  // fewer than 2 needed re-placing). wreckWait 120 instead: 290 of 300.

  /** Puts a wrecked (or built-over) building of ours on its village's lost list. */
  function lose(b) {
    const vill = villages[b.owner];
    if (!vill || b.madeBy !== 'village' || (b.home ?? b.owner) !== b.owner || STONE.has(b.type) || b.type === 'wonder' || !KINDS[b.type]) return;
    const k = KINDS[b.type];
    vill.lost.push({
      type: b.type, x: b.x, y: b.y, cx: b.tx + ((k.fw - 1) >> 1), cy: b.ty + ((k.fh - 1) >> 1),
      wreckId: b.stage === 'wrecked' ? b.id : null, retryAt: 0, seq: vill.lostSeq++, at: time,
    });
  }

  /** A blueprint placed on purpose stands in for one lost building of its type that it rebuilds: the
   * one whose wreck it was placed on, else the nearest whose old centre is within rebuildRadius (as
   * near as recovery itself would put it back). A blueprint of that type placed anywhere else is a
   * new building, and the lost one is still re-placed. */
  function claim(owner, type, b, cleared) {
    const vill = villages[owner];
    if (!vill) return;
    const list = vill.lost.filter((r) => r.type === type);
    const pick = list.find((r) => cleared.includes(r.wreckId)) ??
      nearest(list.filter((r) => Math.hypot(r.x - b.x, r.y - b.y) <= T.rebuildRadius), b.x, b.y);
    if (pick) vill.lost.splice(vill.lost.indexOf(pick), 1);
  }

  /** Blueprint for lost building `r` on its old footprint, else the nearest free spot within
   * rebuildRadius (a free tile round it first, as the villages lay out their own buildings). */
  function rePlace(vill, r) {
    let at = validate(r.type, r.cx, r.cy, vill.owner, { auto: true }).ok ? { tx: r.cx, ty: r.cy } : null;
    for (const margin of [1, 0]) {
      if (at) break;
      const R = T.rebuildRadius, cands = [];
      for (let ty = r.cy - R; ty <= r.cy + R; ty++)
        for (let tx = r.cx - R; tx <= r.cx + R; tx++) {
          const d = Math.hypot(tx - r.cx, ty - r.cy);
          if (d > 0 && d <= R) cands.push({ tx, ty, d });
        }
      cands.sort((a, b) => a.d - b.d || a.ty - b.ty || a.tx - b.tx);
      at = cands.find((c) => validate(r.type, c.tx, c.ty, vill.owner, { auto: true, margin }).ok) ?? null;
    }
    if (!at) return null;
    const v = validate(r.type, at.tx, at.ty, vill.owner, { auto: true });
    const b = spawnBuilding(r.type, v.ox, v.oy, vill.owner, KINDS[r.type].cost > 0 ? 'blueprint' : 'building');
    b.auto = true;
    events.emit('building-placed', { buildingId: b.id, kind: r.type, owner: vill.owner });
    return b;
  }

  /** Re-places lost buildings whose wrecks are cleared, rebuildOrder first, a few at a time. */
  function rebuild(vill) {
    if (!vill.lost.length || !holdsTemple(vill)) return;
    let open = own(vill.owner).filter((b) => b.auto && isSite(b)).length;
    const queue = [...vill.lost].sort((a, b) => rank(a.type) - rank(b.type) || a.seq - b.seq);
    for (const r of queue) {
      if (open >= T.rebuildSites) return;
      if (r.retryAt > time) continue;
      const w = r.wreckId !== null && world.get(r.wreckId);
      // Builders clear the wreck first, so the building comes back on its old footprint; a wreck still
      // standing after wreckWait seconds (builders busy elsewhere) no longer holds it up, and it is
      // re-placed on the nearest free spot beside the wreck.
      const store = T.oneOf.includes(r.type);
      const missing = !own(vill.owner, r.type).some((b) => usable(b) || isSite(b));
      if (store && !missing) { vill.lost.splice(vill.lost.indexOf(r), 1); continue; } // one stands or is going up: no second one
      if (w && w.kind === 'building' && w.stage === 'wrecked' && time - r.at < T.wreckWait && !(store && missing)) continue;
      if (!rePlace(vill, r)) { r.retryAt = time + T.rebuildRetry; continue; }
      vill.lost.splice(vill.lost.indexOf(r), 1);
      open++;
    }
  }

  /** Nearest wreck of v's village that can be cleared now (only ones holding salvage when `salvage`). */
  function chooseWreck(v, salvage = false) {
    const list = own(v.owner).filter((b) => isWreck(b) && !(b.burning > 0) && !bad(v, b.id) && (!salvage || salvageOf(b) > 0));
    return nearest(list, v.x, v.y);
  }
  /** Wood left in a wreck: salvageShare (rounded down) of the timber built into it and of any wood stacked on it. */
  const salvageOf = (b) => Math.floor(((b.woodHave ?? 0) + (b.wood ?? 0)) * T.salvageShare);
  /** Sets down salvageShare of wreck w's stored grain and ore as piles on its spot (and of its timber
   * too when `wood`), for the villagers to take to a store. Shared by clearing a wreck and by a
   * blueprint placed over one. */
  function salvageStock(w, wood = false) {
    const pile = (kind, amount) => world.spawn(kind, { x: w.x, y: w.y, z: world.heightAt(w.x, w.y), vx: 0, vy: 0, vz: 0, amount, grabbable: true, carriedBy: null, madeBy: 'village' });
    for (const kind of ['grain', 'ore']) { const n = Math.floor(((w[kind] ?? 0) + (kind === 'ore' ? w.oreHave ?? 0 : 0)) * T.salvageShare); if (n > 0) pile(kind, n); }
    if (wood && salvageOf(w) > 0) pile('wood', salvageOf(w));
  }
  function clearWreck(v, w) {
    v.target = w.id;
    if (goto(v, bTile(w), w.id)) v.work = { t: T.buildStep, pose: 'work', clear: w };
  }

  /** False once the village's temple has passed to another owner (the rival converted): its
   * recovery stops, so no rival settlers or blueprints appear in the player's converted village. */
  const holdsTemple = (vill) => !vill.temple || vill.temple.owner === vill.owner;

  /** While the village is very small and has a temple, a settler arrives there every settlerInterval. */
  function settlers(vill, pop, dt) {
    const t = vill.temple;
    const at = game.systems.voyage;
    if (at?.atSea || at?.ship?.state?.phase === 'arriving') { vill.settleT = 0; return; } // the settlers are on their way ashore
    if (pop >= T.settlerMinPop || !live(t) || !holdsTemple(vill)) { vill.settleT = 0; return; }
    vill.settleT += dt;
    if (vill.settleT < T.settlerInterval) return;
    vill.settleT = 0;
    const spots = praySpots(vill);
    if (!spots.length) return;
    const i = spots[game.rng.int(spots.length)];
    spawnVillager(vill.owner, (i % world.w) + 0.5, ((i / world.w) | 0) + 0.5);
  }

  // ---- setup -----------------------------------------------------------------------------------

  function setup() {
    if (!world.sites?.temple || !world.sites?.village || !world.sites?.rival || !world.sites?.rivalTemple)
      throw new Error('village.setup: map needs sites.temple, village, rival and rivalTemple');
    mapRef = world.height;
    time = 0;
    laid = ''; layT = townT = 0; groups = []; streets.clear();
    lives.clear(); dayShift = 0;
    wonders.clear(); festival.clear(); boats.clear(); needs.clear();
    air.clear(); keepJob.clear(); badUntil.clear(); strikes = []; growing.clear(); spreadT = 0; sproutAcc = 0;
    game.state ??= {};
    game.state.power ??= T.startPower;
    // Trees become entities (foresters fell them) unless another system already made them.
    if (!world.query({ kind: 'tree' }).length) {
      for (const t of world.trees) {
        world.spawn('tree', {
          x: t.x, y: t.y, vx: 0, vy: 0, vz: 0, species: t.kind, growth: 1, hp: 1,
          flammable: true, grabbable: true, burning: 0, src: t, madeBy: 'village',
        });
      }
    }
    for (const owner of OWNERS) {
      const site = owner === 'player' ? world.sites.village : world.sites.rival;
      const ts = owner === 'player' ? world.sites.temple : world.sites.rivalTemple;
      const v = villages[owner] = {
        owner, cx: site.x + 0.5, cy: site.y + 0.5, temple: null, phase: game.rng.int(17),
        assignT: 0, planT: 0, planI: 0, woodDelivered: 0, woodSpent: 0, grainHarvested: 0, oreMined: 0, godWood: 0, spots: null,
        lost: [], lostSeq: 0, rebuildT: 0, settleT: 0, town: newTown(), camp: -1, hearth: -1, wantT: 0, staking: null,
      };
      const place = (type, tx, ty) => {
        const r = validate(type, tx, ty, owner, { setup: true, margin: 1 });
        if (!r.ok) return null;
        const k = KINDS[type];
        clearTrees(r.ox, r.oy, k.fw, k.fh);
        return spawnBuilding(type, r.ox, r.oy, owner, 'done');
      };
      v.temple = place('temple', ts.x, ts.y);
      if (!v.temple) {
        // Temple site blocked: nearest valid tile to it.
        const save = { cx: v.cx, cy: v.cy };
        v.cx = ts.x + 0.5; v.cy = ts.y + 0.5;
        const c = findSpot('temple', owner, 0, { setup: true, margin: 1 });
        Object.assign(v, save);
        if (c) v.temple = place('temple', c.tx, c.ty);
      }
      const plan = world.start?.[owner] ?? {}; // an island may begin its villages in its own way
      for (const [type, pref] of plan.layout ?? START_LAYOUT[owner]) {
        const c = findSpot(type, owner, pref, { setup: true, margin: 1 }) ?? findSpot(type, owner, pref, { setup: true });
        if (c) place(type, c.tx, c.ty);
      }
      const st = own(owner, 'store')[0];
      if (st) { st.wood = plan.wood ?? T.startWood[owner]; st.grain = plan.grain ?? T.startGrain[owner]; st.ore = plan.ore ?? T.startOre[owner]; }
      // Villagers on free walkable tiles nearest the centre.
      const tiles = [];
      for (let ty = Math.floor(v.cy) - 4; ty <= Math.floor(v.cy) + 4; ty++)
        for (let tx = Math.floor(v.cx) - 4; tx <= Math.floor(v.cx) + 4; tx++)
          if (paths.walkable(tx, ty) && !own(owner).some((b) => b !== v.temple && rectDist(b, tx + 0.5, ty + 0.5) === 0))
            tiles.push({ tx, ty, d: Math.hypot(tx + 0.5 - v.cx, ty + 0.5 - v.cy) });
      tiles.sort((a, b) => a.d - b.d || a.ty - b.ty || a.tx - b.tx);
      const folk = [], pop = plan.pop ?? T.startPop[owner], kids = Math.min(T.startKids[owner], pop);
      for (let i = 0; i < pop && tiles.length; i++) {
        const t = tiles.splice(game.rng.int(Math.min(tiles.length, 6)), 1)[0];
        if (i < pop - kids) { folk.push(spawnVillager(owner, t.tx + 0.5, t.ty + 0.5)); continue; }
        // The youngest come last, once their parents have a home.
        if (i === pop - kids) lives.households(v, folk);
        const mum = folk.filter((o) => o.mate && o.id < o.mate)[folk.length ? i % 3 : 0];
        folk.push(lives.child(owner, t.tx + 0.5, t.ty + 0.5, mum, world.get(mum?.mate), mum?.home ?? null, T.childhood * (0.1 + 0.6 * game.rng.next())));
      }
    }
    layStreets(true);
    lookAtTowns(0);
    for (const owner of OWNERS) assign(villages[owner]);
    // Forests grow back to the size they start at (after the villages cleared their footprints), and
    // any tree still growing (another system may have spawned saplings) is tracked.
    const trees = world.query({ kind: 'tree' });
    treeCap = trees.length;
    for (const t of trees) if ((t.growth ?? 1) < 1) growing.add(t.id);
    return api.stats();
  }

  function spawnVillager(owner, x, y) {
    const v = world.spawn('villager', { x, y, vx: 0, vy: 0, vz: 0, owner, hp: 1, flammable: false, grabbable: true, burning: 0 });
    adopt(v, owner);
    return v;
  }
  function adopt(v, owner) {
    Object.assign(v, {
      owner: v.owner ?? owner ?? nearestOwner(v), job: 'idle', pose: 'idle', frame: 0, facing: 'se',
      hunger: game.rng.next() * 0.5, byHand: false, path: null, pi: 0, work: null, carry: null,
      target: null, wait: 0, migrant: null, flee: 0, fleeFrom: null, fleeTo: -1, anim: 0, dying: 0, landedAt: -99,
      home: null, mate: null, mum: null, dad: null, age: 0, inside: 0, task: null, plan: null, shift: 0, rest: false, watch: false, upUntil: 0, hop: -1, game: null, gameT: 0,
    });
    v.hp ??= 1; v.grabbable ??= true; v.flammable ??= false;
  }
  function nearestOwner(e) {
    let best = 'player', bd = Infinity;
    for (const o of OWNERS) { const t = villages[o]?.temple; if (t && d2(t, e.x, e.y) < bd) { bd = d2(t, e.x, e.y); best = o; } }
    return best;
  }

  // ---- items -----------------------------------------------------------------------------------

  function spawnItem(kind, v, amount = 1) {
    const it = world.spawn(kind, { x: v.x, y: v.y, z: v.z + 1.2, vx: 0, vy: 0, vz: 0, amount, grabbable: true, carriedBy: v.id, madeBy: 'village' });
    v.carry = it.id;
    return it;
  }
  function dropCarry(v) {
    const it = v.carry && world.get(v.carry);
    if (it) { it.carriedBy = null; if (!it.held) world.move(it, v.x, v.y, world.heightAt(v.x, v.y)); }
    v.carry = null;
  }
  function carried(v) {
    const it = v.carry && world.get(v.carry);
    if (!it || it.held || it.carriedBy !== v.id) { v.carry = null; return null; }
    return it;
  }
  function looseNear(v, kind) {
    const list = world.query({ kind, x: v.x, y: v.y, r: T.looseItemRadius })
      .filter((it) => grounded(it) && !it.carriedBy && !bad(v, it.id) && paths.walkable(Math.floor(it.x), Math.floor(it.y)));
    return nearest(list, v.x, v.y);
  }
  function pickUp(v, it) {
    if (!live(it) || !grounded(it) || it.carriedBy) return; // thrown since it was chosen: leave it
    it.carriedBy = v.id;
    v.carry = it.id;
  }

  // ---- movement --------------------------------------------------------------------------------

  /** Path to a goal tile. True when already standing on it. */
  function goto(v, goal, targetId) {
    const s = tileOf(v);
    if (s === goal) return true;
    const sx = s % world.w, sy = (s / world.w) | 0;
    if (!paths.walkable(sx, sy)) {
      // Thrown onto rock or similar: walk straight to the nearest walkable neighbour first.
      for (const [dx, dy] of paths.D8) if (paths.walkable(sx + dx, sy + dy)) { v.path = [tileAt(sx + dx, sy + dy)]; v.pi = 0; return false; }
      v.wait = 2; return false;
    }
    const p = paths.find(s, goal);
    if (!p) {
      if (targetId) badUntil.set(`${v.id}:${targetId}`, time + 30);
      v.target = null; v.wait = 1.5; return false;
    }
    v.path = p; v.pi = 0;
    return false;
  }
  function setFacing(v, dx, dy) {
    const sx = dx - dy, sy = dx + dy;
    if (Math.abs(sx) + Math.abs(sy) > 1e-6) v.facing = (sy >= 0 ? 's' : 'n') + (sx >= 0 ? 'e' : 'w');
  }
  function moveToward(v, x, y, dist) {
    const dx = x - v.x, dy = y - v.y, d = Math.hypot(dx, dy);
    setFacing(v, dx, dy);
    if (d <= dist) { world.move(v, x, y, world.heightAt(x, y)); return true; }
    const nx = v.x + (dx / d) * dist, ny = v.y + (dy / d) * dist;
    world.move(v, nx, ny, world.heightAt(nx, ny));
    return false;
  }
  /** One tick of a run straight toward (x, y), for people drawn to a wonder (react.js). True once there or
   * when a building or a step they cannot take is in the way. */
  function hurry(v, x, y, dt) {
    const d = Math.hypot(x - v.x, y - v.y), k = Math.min(1, 0.5 / (d || 1)), tx = Math.floor(v.x), ty = Math.floor(v.y);
    const nx = Math.floor(v.x + (x - v.x) * k), ny = Math.floor(v.y + (y - v.y) * k);
    if (d < 0.05 || ((nx !== tx || ny !== ty) && (!paths.canStep(tx, ty, nx - tx, ny - ty) || buildingOn(nx, ny)))) return true;
    return moveToward(v, x, y, speed(v) * T.fleeSpeed * dt);
  }
  function speed(v) {
    return T.walkSpeed * (v.task?.kind === 'fire' ? T.bucketSpeed : 1) * (v.hunger >= 1 ? T.hungrySpeed : 1) * (streets.on(tileOf(v)) ? T.streetSpeed : 1) * (v.migrant ? (v.migrant.visit ? FESTIVAL.visitSpeed : MIGRATION.speed[v.migrant.how] ?? 1) * (v.migrant.all ? MIGRATION.lastSpeed : 1) : 1);
  }
  /** Advance along the path. False once arrived. */
  function walk(v, dt) {
    const i = v.path[v.pi];
    if (moveToward(v, (i % world.w) + 0.5, ((i / world.w) | 0) + 0.5, speed(v) * dt)) {
      v.pi++;
      streets.step(i);
      if (v.pi >= v.path.length) { v.path = null; return false; }
    }
    v.pose = v.carry || v.migrant || (v.shift && !v.task) ? 'carry' : v.task?.kind === 'fire' ? 'bucket' : 'walk';
    return true;
  }
  // Fleeing. Two faults lived here (round 26). (1) The next tile was cached in fleeTo and walked to
  // in a straight line without checking it was still beside the villager: a villager thrown or
  // dropped mid-flee walked from where it landed straight back to the old tile, across rock and
  // water. (2) Each tile was the neighbour farthest from the threat, even when every neighbour was
  // nearer than the villager already was: in a rock corner it stepped out toward the threat and
  // straight back, forever. Now the cached tile is dropped unless it is the villager's own tile or
  // one valid step (paths.canStep) from it, and the next tile is the first step of the shortest
  // valid route to the tile farthest from the threat within fleeReach steps; a villager with no
  // tile farther than its own stays put.
  function fleeStep(v, dt) {
    v.pose = 'flee';
    const s = tileOf(v), sx = s % world.w, sy = (s / world.w) | 0;
    if (v.fleeTo >= 0 && v.fleeTo !== s) {
      const dx = (v.fleeTo % world.w) - sx, dy = ((v.fleeTo / world.w) | 0) - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1 || !paths.canStep(sx, sy, dx, dy)) v.fleeTo = -1;
    }
    if (v.fleeTo < 0) v.fleeTo = fleeTile(v, sx, sy);
    if (v.fleeTo < 0) return;
    const i = v.fleeTo;
    if (moveToward(v, (i % world.w) + 0.5, ((i / world.w) | 0) + 0.5, speed(v) * T.fleeSpeed * dt)) v.fleeTo = -1;
  }
  /** First tile of the way from tile (sx, sy) to the tile farthest from v's threat within fleeReach
   * valid steps (breadth-first over paths.canStep; ties: fewer steps, then lower index), or -1 when
   * no reachable tile is farther than (sx, sy). Off walkable ground (thrown onto rock), the walkable
   * neighbour farthest from the threat. */
  function fleeTile(v, sx, sy) {
    const far = (i) => ((i % world.w) + 0.5 - v.fleeFrom.x) ** 2 + (((i / world.w) | 0) + 0.5 - v.fleeFrom.y) ** 2;
    const s = tileAt(sx, sy);
    if (!paths.walkable(sx, sy)) {
      let best = -1;
      for (const [dx, dy] of paths.D8) {
        const j = tileAt(sx + dx, sy + dy);
        if (paths.walkable(sx + dx, sy + dy) && (best < 0 || far(j) > far(best))) best = j;
      }
      return best;
    }
    const from = new Map([[s, -1]]);
    let ring = [s], best = s, bestD = far(s);
    for (let step = 1; step <= T.fleeReach && ring.length; step++) {
      const next = [];
      for (const c of ring) {
        const cx = c % world.w, cy = (c / world.w) | 0;
        for (const [dx, dy] of paths.D8) {
          if (!paths.canStep(cx, cy, dx, dy)) continue;
          const j = tileAt(cx + dx, cy + dy);
          if (from.has(j)) continue;
          from.set(j, c);
          next.push(j);
        }
      }
      next.sort((a, b) => a - b);
      for (const j of next) { const d = far(j); if (d > bestD + 1e-9) { bestD = d; best = j; } }
      ring = next;
    }
    if (best === s) return -1;
    while (from.get(best) !== s) best = from.get(best);
    return best;
  }
  function scare(v, x, y) {
    if (v.dying || v.held) return;
    lives.leave(v);
    v.flee = T.fleeTime; v.fleeFrom = { x, y }; v.fleeTo = -1;
    v.path = null; v.work = null; v.plan = null; v.hop = -1;
  }

  // ---- jobs ------------------------------------------------------------------------------------

  /** Gives v a job. `byHand`: the hand set it, and it stays until v dies, the job's place is gone
   * (placeGone) or a shake clears it; automatic assignment never moves v meanwhile. */
  function setJob(v, job, target = null, byHand = false) {
    v.job = job; v.target = target; v.path = null; v.work = null; v.wait = 0; v.plan = null;
    if (byHand) v.byHand = true;
  }
  const bTile = (b) => tileOf(b);

  /** The site to work on next among `list` (all of one village): a building the village has none of
   * standing comes first, in rebuildOrder (no store: the store, whoever placed it); then a
   * site with all its wood in (it needs only labour); then re-placed lost buildings in rebuildOrder;
   * then the one closest to having its wood; then the oldest. Builders and foresters share it, so
   * wood and work go to one site at a time instead of being spread thin over every open blueprint.
   * Null for an empty list. */
  function focus(list) {
    if (!list.length) return null;
    const missing = new Set(T.essentials.filter((t) => !own(list[0].owner, t).some(usable)));
    const noOre = !held(list[0].owner, 'store').some((b) => usable(b) && b.ore >= 1);
    let best = null;
    for (const b of list) if (!best || focusBefore(b, best, missing, noOre)) best = b;
    return best;
  }
  function focusBefore(a, b, missing, noOre) {
    // Waiting for ore the stores have not got, with its wood all in: nobody can help it along now.
    const stuck = (c) => noOre && c.stage === 'blueprint' && !lacking(c, 'wood') && lacking(c, 'ore') > 0;
    if ((a.type === 'wonder') !== (b.type === 'wonder')) return b.type === 'wonder'; // it can wait, a roof cannot
    if (stuck(a) !== stuck(b)) return stuck(b);
    const na = missing.has(a.type) ? rank(a.type) : 99, nb = missing.has(b.type) ? rank(b.type) : 99;
    if (na !== nb) return na < nb;
    const ra = a.stage === 'building' ? 0 : 1, rb = b.stage === 'building' ? 0 : 1;
    if (ra !== rb) return ra < rb;
    if (!!a.self !== !!b.self) return !!b.self; // the player's plans before what the people started themselves
    if (!!a.auto !== !!b.auto) return !!a.auto;
    if (a.auto && rank(a.type) !== rank(b.type)) return rank(a.type) < rank(b.type);
    const full = (c) => (c.woodHave + c.oreHave) / (c.woodCost + c.oreCost || 1), fa = full(a), fb = full(b);
    if (fa !== fb) return fa > fb;
    return a.id < b.id;
  }

  /** Puts carried wood into blueprint `site`, no more than it still needs (the rest stays carried, so
   * a big salvage load is never sunk into a small site). Returns the wood put in. */
  function unload(v, it, site) {
    const n = putWood(world, site, it);
    if (!live(it)) v.carry = null;
    return n;
  }

  /** Ore lying loose that a villager of village `vill` may take: within workRadius of its centre (by
   * the mine, which stands outside the influence) or anywhere inside its influence (a store wreck's
   * salvage at the edge of a grown town). */
  const looseOre = (vill) => world.query({ kind: 'ore' })
    .filter((it) => grounded(it) && !it.carriedBy && paths.walkable(Math.floor(it.x), Math.floor(it.y)) &&
      (d2(it, vill.cx, vill.cy) <= T.workRadius ** 2 || inRange(vill.owner, it.x, it.y)));

  /** Usable stores of `owner` with room for `kind`. */
  const storesFor = (owner, kind) => held(owner, 'store').filter((b) => usable(b) && storeRoom(b, kind) >= 1);

  /** Take a carried item to the nearest store with room for it. */
  function deliver(v, it) {
    const depot = nearest(storesFor(v.owner, it.kind).filter((b) => !bad(v, b.id)), v.x, v.y);
    const vill = villages[v.owner];
    if (it.kind === 'wood') {
      // Wood goes to the store, where builders fetch it haulLoad wood at a time, so stock builds up
      // between sites. With no store to take it it goes straight to the village's focus blueprint, a
      // store blueprint first, so a lost store comes back. (Sending it straight to sites even with a
      // store standing kept the stock at 0 whenever any site was open.)
      const sites = depot ? [] : own(v.owner).filter((b) => b.stage === 'blueprint' && b.hp > 0 && !(b.burning > 0) && b.woodHave < b.woodCost && !bad(v, b.id));
      const site = focus(sites.filter((b) => b.type === 'store')) ?? focus(sites);
      if (site) {
        if (!goto(v, bTile(site), site.id)) return;
        const n = unload(v, it, site);
        vill.woodDelivered += n; vill.woodSpent += n;
        return;
      }
    }
    if (!depot) {
      // No store to take it: grain and ore are set down (fetched once a store has room) so the carrier
      // gets on with other work. Wood is held until a store or blueprint can take it.
      if (it.kind !== 'wood') { dropCarry(v); v.wait = 1; } else v.wait = 3;
      v.pose = 'idle';
      return;
    }
    if (!goto(v, bTile(depot), depot.id)) return;
    // A store filled by someone else on the way takes what it has room for; the rest stays carried.
    const n = Math.min(it.amount ?? 1, storeRoom(depot, it.kind));
    depot[it.kind] += n;
    if (it.kind === 'wood') vill.woodDelivered += n;
    it.amount = (it.amount ?? 1) - n;
    if (it.amount <= 0) { world.remove(it.id); v.carry = null; }
  }

  function chooseTree(v) {
    const vill = villages[v.owner];
    const taken = new Set();
    for (const o of world.query({ kind: 'villager' })) if (o !== v && o.job === 'forester' && o.target) taken.add(o.target);
    const list = world.query({ kind: 'tree', x: vill.cx, y: vill.cy, r: T.workRadius })
      .filter((t) => grounded(t) && !taken.has(t.id) && !(t.burning > 0) && (t.growth ?? 1) >= 0.5 && !bad(v, t.id));
    return nearest(list, v.x, v.y);
  }

  /** True when `owner` has somewhere to take an item of `kind` now: a usable store with room for it,
   * or for wood also a blueprint still short of wood. */
  function canTake(owner, kind) {
    if (storesFor(owner, kind).length) return true;
    return kind === 'wood' && own(owner).some((b) => b.stage === 'blueprint' && b.hp > 0 && !(b.burning > 0) && b.woodHave < b.woodCost);
  }

  function think(v) {
    if (lives.think(v)) return; // the hour, an errand or a move comes before the job
    let it = carried(v);
    // A load with nowhere to go is set down (it is fetched once a store or site wants it) instead of
    // being held: a builder holding salvage it could not deliver never built again (round 26).
    if (it && !canTake(v.owner, it.kind)) { dropCarry(v); it = null; }
    const vill = villages[v.owner];
    switch (v.job) {
      case 'forester': {
        if (it) return deliver(v, it);
        // Plenty in store and nothing planned: even one the hand made a woodcutter finds something better to do.
        if (!vill.busy && stockOf(v.owner, 'wood') >= T.woodPlenty * Math.max(1, storesFor(v.owner, 'wood').length)) { v.target = null; return lives.spare(v); }
        const loose = canTake(v.owner, 'wood') && looseNear(v, 'wood');
        if (loose) { if (goto(v, tileOf(loose), loose.id)) pickUp(v, loose); return; }
        let tree = v.target && world.get(v.target);
        if (tree?.kind === 'building') {
          if (isWreck(tree) && !(tree.burning > 0)) return clearWreck(v, tree);
          tree = null;
        }
        if (!tree || tree.kind !== 'tree' || !grounded(tree)) {
          // A wreck of ours with timber left in it beats a tree: clearing it yields a load of
          // salvage and frees the lost building's footprint for its rebuild.
          const wreck = chooseWreck(v, true);
          if (wreck) return clearWreck(v, wreck);
          tree = chooseTree(v);
        }
        if (!tree) { v.target = null; return lives.spare(v); }
        v.target = tree.id;
        if (goto(v, tileOf(tree), tree.id)) v.work = { t: T.chopTime, pose: 'work', do: 'chop', on: tree };
        return;
      }
      case 'farmer': {
        if (it) return deliver(v, it);
        const store = canTake(v.owner, 'grain');
        const loose = store && looseNear(v, 'grain');
        if (loose) { if (goto(v, tileOf(loose), loose.id)) pickUp(v, loose); return; }
        let field = v.target && world.get(v.target);
        // A ripe crop nobody is on comes before tending a green one.
        const ripe = store && !(field?.growth >= 1) && nearest(own(v.owner, 'field').filter((f) => usable(f) && f.growth >= 1 && !bad(v, f.id) && !(f.reap > time)), v.x, v.y);
        if (ripe) { field = ripe; ripe.reap = time + 14; }
        if (!field || field.type !== 'field' || field.owner !== v.owner || !usable(field)) {
          const fields = own(v.owner, 'field').filter((f) => usable(f) && !bad(v, f.id));
          const load = (f) => world.query({ kind: 'villager' }).filter((o) => o !== v && o.job === 'farmer' && o.target === f.id).length;
          field = fields.map((f) => ({ f, n: load(f) })).sort((a, b) => a.n - b.n || b.f.growth - a.f.growth || a.f.id - b.f.id)[0]?.f;
        }
        if (!field) { v.target = null; return lives.spare(v); }
        v.target = field.id;
        if (!goto(v, bTile(field), field.id)) return;
        if (field.growth >= 1 && !store) { v.wait = 3; v.pose = 'idle'; return; } // the crop waits in the field for a store with room
        if (field.growth >= 1) v.work = { t: T.harvestTime, pose: 'work', do: 'harvest', on: field };
        else v.work = { t: T.tendTime, pose: 'work', tend: field };
        return;
      }
      case 'builder': {
        let site = v.target && world.get(v.target);
        const great = v.owner === 'player' && own('player', 'wonder').find((b) => isSite(b));
        if (great && (site === great || v.id % 4 || !focus(own('player').filter((b) => isSite(b) && b !== great)))) return raiseWonder(v, great, it, vill);
        const valid = site && site.kind === 'building' && site.owner === v.owner && isSite(site) && !(site.burning > 0);
        // A builder keeps its site until it is done; a free one joins the village's focus site. The
        // one exception: a builder still waiting for wood on its site leaves it for a building the
        // village has none of (a lost store), so the essentials never queue behind a house.
        if (!valid || site.stage === 'blueprint') {
          const list = own(v.owner).filter((b) => isSite(b) && !(b.burning > 0) && !bad(v, b.id) && b.type !== 'wonder');
          // half the crew takes the next site in line, so a second plan does not wait for the first
          const first = focus(list), f = v.id % 2 && list.length > 1 && own(v.owner, 'store').some(usable) ? focus(list.filter((b) => b !== first)) : first;
          const waits = valid && lacking(site, 'wood') === 0 && !held(v.owner, 'store').some((b) => usable(b) && b.ore >= 1);
          if (!valid || waits || (f && f.type !== site.type && T.essentials.includes(f.type) && !own(v.owner, f.type).some(usable))) site = f;
        }
        if (!site) {
          const wreck = chooseWreck(v);
          if (it) return deliver(v, it);
          if (wreck) return clearWreck(v, wreck);
          const hurt = nearest(own(v.owner).filter((b) => isHurt(b) && !bad(v, b.id)), v.x, v.y);
          if (hurt) { v.target = hurt.id; if (goto(v, bTile(hurt), hurt.id)) v.work = { t: T.buildStep, pose: 'work', mend: hurt }; return; }
          v.target = null; return lives.spare(v);
        }
        v.target = site.id;
        if (site.stage === 'blueprint') {
          if (it && lacking(site, it.kind) > 0) {
            if (goto(v, bTile(site), site.id)) unload(v, it, site);
            return;
          }
          if (it) return deliver(v, it);
          const fetch = (kind) => {
            const st = nearest(held(v.owner, 'store').filter((b) => usable(b) && b[kind] > 0 && !bad(v, b.id)), v.x, v.y);
            if (!st) return false;
            if (goto(v, bTile(st), st.id)) {
              const n = Math.min(T.haulLoad, st[kind], lacking(site, kind));
              st[kind] -= n; spawnItem(kind, v, n);
              if (kind === 'wood') vill.woodSpent += n;
            }
            return true;
          };
          // Ore first when the wood is in, or when half the crew might as well: both are on their way.
          if (lacking(site, 'ore') > 0 && (!lacking(site, 'wood') || v.id % 2) && fetch('ore')) return;
          if (!lacking(site, 'wood')) { v.wait = 2; v.pose = 'idle'; return; } // the miners are at it
          const loose = looseNear(v, 'wood');
          if (loose) { if (goto(v, tileOf(loose), loose.id)) pickUp(v, loose); return; }
          if (!fetch('wood')) {
            // No wood in stock: the builder fetches it for its site itself, salvage from a wreck
            // first, else a tree it fells, instead of standing idle until a forester comes by.
            const wreck = chooseWreck(v);
            if (wreck) return clearWreck(v, wreck);
            const tree = chooseTree(v);
            if (!tree) { v.wait = 2; v.pose = 'idle'; return; }
            if (goto(v, tileOf(tree), tree.id)) v.work = { t: T.chopTime, pose: 'work', do: 'chop', on: tree };
          }
          return;
        }
        if (it) return deliver(v, it);
        if (goto(v, bTile(site), site.id)) v.work = { t: T.buildStep, pose: 'work', build: site };
        return;
      }
      case 'miner': {
        if (it) return deliver(v, it);
        let mine = v.target && world.get(v.target);
        if (!mine || mine.type !== 'mine' || mine.owner !== v.owner || !usable(mine) || !(mine.ore >= 1)) {
          mine = nearest(own(v.owner, 'mine').filter((b) => usable(b) && b.ore >= 1 && !bad(v, b.id)), v.x, v.y);
        }
        if (!canTake(v.owner, 'ore')) { v.target = null; v.wait = 3; v.pose = 'idle'; return; }
        // Loose ore (salvage from a store wreck, a pile the hand left) is fetched before digging: the
        // nearest one in reach, else any in the village (miners are dealt for it even once the mine is
        // worked out).
        const loose = looseNear(v, 'ore') ?? nearest(looseOre(vill).filter((it) => !bad(v, it.id)), v.x, v.y);
        if (loose) { if (goto(v, tileOf(loose), loose.id)) pickUp(v, loose); return; }
        if (!mine) { v.target = null; return lives.spare(v); }
        v.target = mine.id;
        if (goto(v, bTile(mine), mine.id)) v.work = { t: T.mineTime, pose: 'work', do: 'dig', on: mine };
        return;
      }
      case 'worshipper': {
        if (it) return deliver(v, it);
        const temple = vill.temple;
        if (!usable(temple)) { v.wait = 2; v.pose = 'idle'; return; }
        const spots = praySpots(vill);
        if (!spots.length) { v.wait = 2; return; }
        if (goto(v, spots[v.id % spots.length], temple.id)) v.work = { t: 2, pose: 'pray', praying: true };
        return;
      }
      default: {
        if (it) return deliver(v, it);
        lives.spare(v);
      }
    }
  }

  /** True when a building's footprint covers tile (tx, ty). */
  const buildingOn = (tx, ty) => world.query({ kind: 'building', x: tx + 0.5, y: ty + 0.5, r: 4 }).some((b) => b.tx !== undefined && tx >= b.tx && ty >= b.ty && tx < b.tx + b.fw && ty < b.ty + b.fh);
  /** A builder at the wonder: carries to it while it lacks something, hammers at what is there. */
  function raiseWonder(v, b, it, vill) {
    v.target = b.id;
    const spot = sideTile(b, v);
    if (it && lacking(b, it.kind) > 0) { if (goto(v, spot, b.id)) unload(v, it, b); return; }
    if (it) return deliver(v, it);
    const room = workRoom(b) - b.progress, kinds = v.id % 3 ? ['wood', 'ore'] : ['ore', 'wood'];
    if (room < 60 || v.id % 2) for (const kind of kinds) {
      if (!lacking(b, kind)) continue;
      const st = nearest(held(v.owner, 'store').filter((o) => usable(o) && o[kind] > 0 && !bad(v, o.id)), v.x, v.y);
      if (!st) continue;
      if (goto(v, bTile(st), st.id)) { const n = Math.min(T.haulLoad, st[kind], lacking(b, kind)); st[kind] -= n; spawnItem(kind, v, n); if (kind === 'wood') vill.woodSpent += n; }
      return;
    }
    if (room < 1) { // nothing to build with: fell a tree for it
      const tree = lacking(b, 'wood') > 0 && chooseTree(v);
      if (tree) { if (goto(v, tileOf(tree), tree.id)) v.work = { t: T.chopTime, pose: 'work', do: 'chop', on: tree }; return; }
    }
    if (goto(v, spot, b.id)) v.work = { t: T.buildStep * 2, pose: 'work', build: b, fx: b.x, fy: b.y };
  }
  /** Where v works at big building b: a tile along its two front sides, a different one for everybody. */
  function sideTile(b, v) {
    const n = b.fw + b.fh;
    for (let k = 0; k < n; k++) {
      const j = (v.id * 7 + k) % n, x = j < b.fw ? b.tx + j : b.tx + b.fw, y = j < b.fw ? b.ty + b.fh : b.ty + j - b.fw;
      if (paths.walkable(x, y) && !buildingOn(x, y)) return tileAt(x, y);
    }
    return bTile(b);
  }

  /** The walkable tile in the ring one tile outside building b's footprint nearest to v (ties: lower
   * index), or -1. */
  function doorstep(b, v) {
    let best = -1, bd = Infinity;
    for (let y = b.ty - 1; y <= b.ty + b.fh; y++)
      for (let x = b.tx - 1; x <= b.tx + b.fw; x++) {
        const ring = x === b.tx - 1 || y === b.ty - 1 || x === b.tx + b.fw || y === b.ty + b.fh;
        if (!ring || !paths.walkable(x, y)) continue;
        const d = (x + 0.5 - v.x) ** 2 + (y + 0.5 - v.y) ** 2;
        if (d < bd) { bd = d; best = tileAt(x, y); }
      }
    return best;
  }

  /** Walkable tiles in a ring one tile outside the temple footprint (cached per village). */
  function praySpots(vill) {
    const t = vill.temple;
    if (vill.spots && vill.spots.temple === t) return vill.spots.list;
    const list = [];
    for (let y = t.ty - 1; y <= t.ty + t.fh; y++)
      for (let x = t.tx - 1; x <= t.tx + t.fw; x++) {
        const ring = x === t.tx - 1 || y === t.ty - 1 || x === t.tx + t.fw || y === t.ty + t.fh;
        if (ring && paths.walkable(x, y) && Number.isFinite(paths.distance(tileAt(x, y), bTile(t)))) list.push(tileAt(x, y));
      }
    vill.spots = { temple: t, list };
    return list;
  }

  function chop(v, tree) {
    if (!live(tree) || !grounded(tree)) return; // thrown while the axe was swinging: nothing felled
    const wood = woodIn(tree);
    events.emit('tree-felled', { tree, x: tree.x, y: tree.y, z: tree.z, by: { x: v.x, y: v.y } });
    removeTree(world, tree);
    // The feller replants: a sapling of the same kind where the tree stood (spec: foresters cut and
    // replant). Only villagers do; the creature and the hand leave the ground bare. Not on town land
    // (inTown), which foresters clear for building as before, and not a tree the hand or the
    // creature moved, which has no roots where it lies; the island's tree count regrows at forest
    // edges instead (spread).
    if (!tree.uprooted && !inTown(tree.x, tree.y)) plantSapling(tree.x, tree.y, tree.species);
    spawnItem('wood', v, wood);
    v.target = null;
  }
  /** One load of ore out of mine m (no more than it holds). */
  function dig(v, m) {
    if (!usable(m) || !(m.ore >= 1)) return;
    const n = Math.min(T.oreLoad, Math.floor(m.ore));
    m.ore -= n;
    villages[v.owner].oreMined += n;
    spawnItem('ore', v, n);
    if (m.ore < 1) events.emit('mine-empty', { buildingId: m.id, owner: m.owner });
  }
  function harvest(v, field) {
    if (!usable(field) || field.growth < 1) return;
    field.growth = 0;
    // What the mill grinds feeds twice as many, twice that again while its sails race; a golden crop is a
    // record one (src/miracles/home.js).
    const fast = field.milled && own(field.owner, 'windmill').some((m) => m.whirl > game.clock.time);
    const n = T.fieldYield * (field.milled ? 2 : 1) * (fast ? 2 : 1) * (field.golden ? 3 : 1);
    if (field.golden) { field.golden = false; events.emit('record-harvest', { x: field.x, y: field.y, amount: n }); }
    spawnItem('grain', v, n);
    villages[v.owner].grainHarvested += n;
  }
  /** How a piece of work ends, by name: kept in v.work as data, so a saved game can go on with it. */
  const DOES = { chop, dig, harvest, ...lives.does };

  // ---- forests ---------------------------------------------------------------------------------

  /** A sapling (growth 0) of `species` at (x, y); it grows to a full tree over treeGrowTime. */
  function plantSapling(x, y, species = 'broad') {
    const t = world.spawn('tree', {
      x, y, vx: 0, vy: 0, vz: 0, species, growth: 0, hp: 1,
      flammable: true, grabbable: true, burning: 0, madeBy: 'village',
    });
    growing.add(t.id);
    return t;
  }

  /** True when a sapling may take root at (x, y): grass outside both villages' influence (town land
   * stays clear for building), no tree or rock on the tile, no building within spreadClear, at most
   * spreadCrowd trees within 1.6 tiles (a forest edge or open ground, not the thick of a wood). */
  function seedable(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!world.inBounds(tx, ty) || world.ground[tileAt(tx, ty)] !== 3 || inTown(x, y)) return false;
    const onTile = (e) => Math.floor(e.x) === tx && Math.floor(e.y) === ty;
    const trees = world.query({ kind: 'tree', x, y, r: 1.6 });
    if (trees.length > T.spreadCrowd || trees.some(onTile)) return false;
    // From the tile's centre: a rock anywhere on the tile is within 0.71 of it (from the point itself,
    // a rock in the opposite corner can be 1.4 away).
    if (world.query({ kind: 'rock', x: tx + 0.5, y: ty + 0.5, r: 0.75 }).some(onTile)) return false;
    for (const b of world.query({ kind: 'building', x, y, r: T.spreadClear + 3 })) if (rectDist(b, x, y) <= T.spreadClear) return false;
    return true;
  }

  /** Saplings and other young trees grow, except while held or flying. */
  function grow(dt) {
    for (const id of growing) {
      const t = world.get(id);
      if (!t || t.kind !== 'tree' || !((t.growth ?? 1) < 1)) { growing.delete(id); continue; }
      if (t.held || t.airborne) continue;
      t.growth = Math.min(1, t.growth + dt / T.treeGrowTime);
    }
  }

  /** Every spreadInterval, up to spreadTries grown trees each try to seed a sapling 1-2 tiles off,
   * while the island holds fewer trees than at setup. */
  function spread(dt) {
    spreadT += dt;
    if (spreadT < T.spreadInterval) return;
    spreadT = 0;
    const trees = world.query({ kind: 'tree' });
    let count = trees.length;
    if (!count || count >= treeCap) return;
    for (let k = 0; k < T.spreadTries && count < treeCap; k++) {
      const t = trees[game.rng.int(trees.length)];
      const dx = game.rng.int(5) - 2, dy = game.rng.int(5) - 2, jx = game.rng.next(), jy = game.rng.next();
      if ((!dx && !dy) || (t.growth ?? 1) < 1 || !grounded(t) || t.uprooted || t.burning > 0) continue;
      const x = Math.floor(t.x) + dx + 0.3 + jx * 0.4, y = Math.floor(t.y) + dy + 0.3 + jy * 0.4;
      if (seedable(x, y)) { plantSapling(x, y, t.species); count++; }
    }
  }

  function complete(b) {
    if (b.stage === 'done') return;
    b.stage = 'done';
    // Jobs are re-dealt on the next tick, not at the next assignInterval: a finished field or
    // store gets its farmers back at once.
    if (villages[b.owner]) villages[b.owner].assignT = T.assignInterval;
    events.emit('building-complete', { buildingId: b.id, kind: b.type, owner: b.owner });
  }

  // ---- hand drop -------------------------------------------------------------------------------

  /** A villager dropped near a temple, site, field, mine or tree takes that job (worshipper,
   * builder, farmer, miner, forester); right at a home's door with none of those in reach, they move in
   * there while it has a bed. A child takes no job. For the player's villagers the job is set by hand and
   * stays; a rival villager takes it under the rival's automatic assignment, which may move it again.
   * Only a slow drop from the hand calls this: a throw, a shake or the creature's drop leaves the job. */
  function dropAssign(v, x, y) {
    // Someone moving house: set down in the player's town they have arrived, anywhere else they walk on.
    if (v?.migrant) { if (inRange('player', x, y)) arrive(v); return; }
    const best = dropPlace(v, x, y);
    v.upUntil = time + T.handAwake; // whatever the hour, they get on with it
    if (best?.job === 'home') moveTo(v, world.get(best.place));
    else if (best) setJob(v, best.job, best.target, v.owner === 'player');
  }

  /** What dropAssign would give v at (x, y): { d, job, target, place } or null. `place` is the id of the
   * building or tree that decides it. Changes nothing, so the hand can show it before letting go. */
  function dropPlace(v, x, y) {
    if (!v || v.kind !== 'villager' || v.dying || v.job === undefined || v.job === 'child' || v.migrant) return null;
    const R = T.dropRadius;
    let best = null;
    const consider = (d, job, target, place = target) => { if (d <= R && (!best || d < best.d)) best = { d, job, target, place }; };
    for (const b of own(v.owner)) {
      if (b.hp <= 0) continue;
      if (b === villages[v.owner]?.temple) consider(rectDist(b, x, y), 'worshipper', null, b.id);
      else if (isSite(b)) consider(rectDist(b, x, y), 'builder', b.id);
      else if (b.type === 'field' && b.stage === 'done') consider(rectDist(b, x, y), 'farmer', b.id);
      else if (b.type === 'mine' && b.ore >= 1) consider(rectDist(b, x, y), 'miner', b.id);
    }
    // Trees stand everywhere, so a tree wins only when it is a tile closer than any building target.
    for (const t of world.query({ kind: 'tree', x, y, r: R })) if (!t.held) consider(Math.min(R, Math.hypot(t.x - x, t.y - y) + 1), 'forester', t.id);
    // Homes stand next to everything, so one counts only right at its door with no workplace in reach.
    if (!best) for (const b of own(v.owner)) if (b.hp > 0 && HOMES.includes(b.type) && b.stage === 'done' && rectDist(b, x, y) <= T.homeReach && (v.home === b.id || (b.folk ?? 0) < KINDS[b.type].cap)) consider(rectDist(b, x, y), 'home', b.id);
    return best;
  }
  /** The hand gave v a new home. A couple goes together when there is room for both. */
  function moveTo(v, b) {
    if (!b || v.home === b.id) return;
    const m = v.mate ? world.get(v.mate) : null;
    v.home = b.id; b.folk = (b.folk ?? 0) + 1;
    if (m && m.mate === v.id && m.owner === v.owner && b.folk < KINDS[b.type].cap) { m.home = b.id; m.shift = b.id; b.folk++; } else v.mate = null;
    v.path = null; v.work = null; v.plan = null; v.wait = 0; v.shift = b.id;
  }

  /** True when the place of v's hand-set job is gone, so v goes back to automatic assignment: the
   * village has no field (farmer), no mine with ore (miner), no temple of its own
   * (worshipper), or no tree within workRadius (forester).
   * `has` caches the village-wide answers for one assign() pass. */
  function placeGone(v, vill, has) {
    const any = (key, test) => (has[key] ??= test());
    // Finished and not wrecked: a fire on the place does not end the job (it burns out or wrecks it).
    const standing = (b) => live(b) && b.stage === 'done' && b.hp > 0;
    switch (v.job) {
      case 'farmer': return !any('field', () => own(vill.owner, 'field').some(standing));
      case 'miner': return !any('mine', () => own(vill.owner, 'mine').some((b) => standing(b) && b.ore >= 1));
      case 'worshipper': return !any('temple', () => live(vill.temple) && holdsTemple(vill));
      case 'forester': return !any('tree', () => world.query({ kind: 'tree', x: vill.cx, y: vill.cy, r: T.workRadius }).some((t) => !t.held));
      default: return false; // a builder keeps its job between sites
    }
  }

  // ---- auto-assignment, births, rival growth ---------------------------------------------------

  /** The wonder under way in a village, if there is one. */
  const greatSite = (vill) => own(vill.owner, 'wonder').find(isSite) ?? null;

  function assign(vill) {
    const list = world.query({ kind: 'villager' }).filter((v) => v.owner === vill.owner && v.job !== undefined && v.job !== 'child' && !v.dying && !v.migrant && !v.guest);
    const n = list.length;
    const great = greatSite(vill);
    const open = own(vill.owner).filter((b) => isSite(b) && !(b.burning > 0));
    const wrecks = own(vill.owner).filter((b) => isWreck(b) && !(b.burning > 0)).length; // wrecks to clear count as building work
    const sites = open.length + wrecks + own(vill.owner).filter(isHurt).length;
    const waiting = open.filter((b) => b.stage === 'blueprint' && b.woodHave < b.woodCost).length; // sites short of wood
    const short = (kind) => open.reduce((sum, b) => sum + lacking(b, kind), 0); // what the open sites still want
    const shortWood = short('wood'), shortOre = short('ore');
    const fields = own(vill.owner, 'field').filter(usable).length;
    const wood = own(vill.owner, 'store').reduce((s, b) => s + (usable(b) ? b.wood : 0), 0);
    const grain = grainOf(vill.owner);
    // Who works on into the night (duty() in lives.js).
    vill.busy = open.length + wrecks > 0; vill.shortWood = wood < shortWood; vill.shortOre = shortOre > stockOf(vill.owner, 'ore'); vill.starving = grain < T.mealGrain;
    const store = canTake(vill.owner, 'grain');
    // Miners dig while a mine still holds ore, a store has room for it and the stock is under oreTarget
    // on top of what the open sites want: a small share, more while a site waits for ore. Loose ore
    // lying in the village (a store wreck's salvage, a pile the hand left) gets one miner to bring it
    // in, mine or no mine.
    const mines = own(vill.owner, 'mine').filter((b) => usable(b) && b.ore >= 1).length;
    const oreRoom = canTake(vill.owner, 'ore');
    const oreStock = stockOf(vill.owner, 'ore');
    const miners = !oreRoom ? 0 : mines && oreStock < T.oreTarget + shortOre
      ? Math.min(mines * T.minersPerMine, Math.max(1, Math.round(n * (oreStock < shortOre ? T.siteMineShare : T.mineShare)))) : looseOre(vill).length ? 1 : 0;
    const share = vill.owner === 'player' ? T.worshipShare : T.rivalWorshipShare;
    // With nowhere to put wood (no store with room, no blueprint short of it) cutting is wasted:
    // everyone free builds, so the sites that hold their wood (a store among them) get finished.
    const woodRoom = canTake(vill.owner, 'wood');
    const builders = !sites ? 0 : great ? Math.min(sites * 2 + WONDER.crew, Math.floor(n * WONDER.crewShare)) : woodRoom ? Math.min(sites * 2, Math.max(1, Math.floor(n * T.builderShare))) : Math.min(sites * 2, n);
    const farmers = store ? Math.min(Math.max(fields, Math.min(fields * T.farmersPerField, Math.round(n * T.farmShare))), n) : 0; // no store for grain: the crop waits, hands go to wood
    // Jobs are filled in tier order until every adult has one. Shortages come first: with no grain
    // in store, farmers; with no wood in stock while sites wait for it, foresters before builders
    // (builders then only work sites whose wood is in and clear wrecks, which yields salvage wood).
    // Then the usual shares: worship, building, farming, mining and woodcutting (everyone left while a
    // site wants wood the stores have not got). With nothing pressing a few more go and pray; the rest
    // have time off, and spend it about the town.
    const tiers = [];
    // Starving: less grain in store than one meal (the rest cannot be eaten).
    const starving = grain < T.mealGrain;
    if (starving && farmers) tiers.push(['farmer', Math.min(farmers, Math.max(1, Math.round(n * T.foodShare)))]);
    if (wood === 0 && waiting) {
      tiers.push(['forester', Math.max(1, Math.round(n * T.gatherShare))]);
      tiers.push(['builder', Math.min(builders, (open.length - waiting) * 2 + (wrecks ? 1 : 0))]);
    }
    // A starving village sends no one to pray.
    tiers.push(['worshipper', usable(vill.temple) && !starving ? Math.round(n * share) : 0], ['builder', builders], ['farmer', farmers],
      ['miner', miners], ['forester', !woodRoom ? 0 : wood < shortWood ? n : wood < T.woodTarget + T.woodPerHead * n + shortWood ? Math.max(1, Math.round(n * T.forestShare)) : 0],
      ['worshipper', usable(vill.temple) && !starving && vill.owner === 'player' && share > 0 ? Math.round(n * T.freeWorshipShare) : 0]);
    const want = { worshipper: 0, builder: 0, farmer: 0, miner: 0, forester: 0 };
    const order = [];
    let left = n;
    for (const [job, k] of tiers) {
      if (!order.includes(job)) order.push(job);
      const give = Math.min(Math.max(0, k - want[job]), left);
      want[job] += give; left -= give;
    }
    const have = { worshipper: 0, builder: 0, farmer: 0, miner: 0, forester: 0, idle: 0 };
    const free = [];
    const has = {};
    for (const v of list) {
      // A hand-set job whose place is gone goes back to automatic assignment.
      if (v.byHand && placeGone(v, vill, has)) v.byHand = false;
      if (v.byHand) have[v.job] = (have[v.job] ?? 0) + 1;
      else free.push(v);
    }
    const pending = [];
    for (const v of free) {
      if (order.includes(v.job) && have[v.job] < want[v.job]) have[v.job]++;
      else pending.push(v);
    }
    for (const v of pending) {
      const job = order.find((j) => have[j] < want[j]) ?? 'idle';
      have[job]++;
      if (job !== v.job) setJob(v, job);
    }
    // Woodcutting takes everyone left over, so it never frees anyone above: when builders are still
    // short (a fire left wrecks and blueprints while every hand was cutting wood), unlocked
    // foresters become builders, the ones already carrying wood first (they bring it along).
    if (have.builder < want.builder) {
      const cutters = free.filter((v) => v.job === 'forester').sort((a, b) => (b.carry ? 1 : 0) - (a.carry ? 1 : 0) || a.id - b.id);
      for (const v of cutters) {
        if (have.builder >= want.builder || have.forester <= 1) break;
        setJob(v, 'builder');
        have.builder++; have.forester--;
      }
    }
  }

  /** Takes n grain out of the village's usable stores, fullest first, when together they hold
   * that much (the hand drops piles of any size, so a meal may be split over two stores). */
  function takeGrain(owner, n) {
    const list = own(owner, 'store').filter(usable).sort((a, b) => b.grain - a.grain || a.id - b.id);
    if (list.reduce((s, b) => s + b.grain, 0) < n) return false;
    for (const st of list) { const k = Math.min(st.grain, n); st.grain -= k; n -= k; if (n <= 0) break; }
    return true;
  }
  /** `kind` held in `owner`'s finished stores still standing. */
  const stockOf = (owner, kind) => own(owner, 'store').reduce((s, b) => s + (b.stage === 'done' && b.hp > 0 ? b[kind] : 0), 0);
  const grainOf = (owner) => stockOf(owner, 'grain');

  const homesOf = (owner) => own(owner).filter((b) => HOMES.includes(b.type));
  const bedsIn = (homes) => homes.reduce((n, b) => n + KINDS[b.type].cap, 0);

  /** The rival builds what its people ask for, and something handsome when they ask for nothing. */
  const RIVAL_TREATS = ['garden', 'house', 'statue', 'villa'];
  function rivalPlan(vill) {
    if (!holdsTemple(vill) || own('rival').some(isSite)) return;
    const type = vill.town.want?.build ?? RIVAL_TREATS[vill.planI++ % RIVAL_TREATS.length];
    const ring = (DECOR.includes(type) ? 3 : type === 'field' ? 7 : 4) + own('rival').length * 0.3;
    const c = findSpot(type, 'rival', ring, { margin: 1 }) ?? findSpot(type, 'rival', ring + 5, { margin: 1 });
    if (c) placeBlueprint(type, c.tx, c.ty, 'rival');
  }

  // ---- the town --------------------------------------------------------------------------------

  /** Lays the streets again when a building was finished, built over or lost since the last time. */
  function layStreets(now = false) {
    let key = '';
    const list = world.query({ kind: 'building' });
    for (const b of list) if (b.stage !== 'wrecked') key += `${b.id}${b.stage === 'done' ? 'd' : 's'}`;
    if (key === laid && !now) return;
    laid = key;
    streets.lay(list);
    paths.weigh(streets.factors());
  }

  /** What stands near what: fields in a windmill's reach, homes with good neighbours. */
  function neighbours(list) {
    const mills = list.filter((b) => b.type === 'windmill' && usable(b)), nice = list.filter((b) => NICE.kinds.includes(b.type) && usable(b));
    for (const b of list) {
      if (b.type === 'field') b.milled = mills.some((m) => m.owner === b.owner && Math.hypot(m.x - b.x, m.y - b.y) <= KINDS.windmill.reach);
      else if (HOMES.includes(b.type)) b.nice = Math.min(NICE.most, new Set(nice.filter((o) => Math.hypot(o.x - b.x, o.y - b.y) <= NICE.reach).map((o) => o.type)).size);
    }
  }
  /** What a `type` with its corner on (ox, oy) would touch: buildings it helps or that would help it. */
  function touches(type, ox, oy) {
    const k = KINDS[type];
    if (!mapRef || !k) return [];
    const x = ox + k.fw / 2, y = oy + k.fh / 2, near = (b, r) => Math.hypot(b.x - x, b.y - y) <= r;
    return own('player').filter((b) => b.stage !== 'wrecked' && (
      (type === 'windmill' && b.type === 'field' && near(b, KINDS.windmill.reach)) || (type === 'field' && b.type === 'windmill' && near(b, KINDS.windmill.reach)) ||
      (NICE.kinds.includes(type) && HOMES.includes(b.type) && near(b, NICE.reach)) || (HOMES.includes(type) && NICE.kinds.includes(b.type) && near(b, NICE.reach))));
  }

  /** Works out both villages' wants, mood and splendour and shares them in game.state.town. */
  function lookAtTowns(dt) {
    const folk = { player: [], rival: [] };
    for (const v of world.query({ kind: 'villager' })) if (v.job !== undefined && !v.dying && v.hp > 0 && !v.migrant && !v.guest && folk[v.owner]) folk[v.owner].push(v);
    const pop = { player: folk.player.length, rival: folk.rival.length };
    neighbours(world.query({ kind: 'building' }));
    for (const owner of OWNERS) {
      const vill = villages[owner], mine = own(owner);
      const asked = vill.town.want?.need ?? null;
      updateTown(vill.town, {
        done: mine.filter(usable), sites: mine.filter(isSite), pop: pop[owner], grain: grainOf(owner), grainRoom: storesFor(owner, 'grain').length > 0, trims: owner === 'player' ? trims.count() : 0,
      }, dt);
      lives.tend(vill, folk[owner], dt);
      vill.camp = vill.town.homeless ? vill.hearth : -1; // bedrolls round the evening fire
      if (owner === 'player' && dt > 0) fend(vill, dt);
      const want = vill.town.want;
      if (owner === 'player' && dt > 0 && want && want.need !== asked) events.emit('town-want', { need: want.need, build: want.build });
    }
    const p = villages.player.town, r = villages.rival.town;
    const st = (game.state.town ??= {});
    Object.assign(st, { splendour: p.splendour, rivalSplendour: r.splendour, want: p.want, mood: p.mood, beds: p.beds, homeless: p.homeless, rivalMood: r.mood });
    if (dt > 0) { boats.look(dt); wonders.update(dt); }
    game.state.powerCap = T.powerCap + TOWN.shrineCap * (p.shrines ?? 0);
  }

  /** What the player's people will not go on doing without: a plain building they can put up themselves, or
   * null. Beds first, then food, then room in the stores. Whatever is already planned for it is left to
   * be finished; the fine buildings are the player's to give. */
  function lack(vill) {
    const mine = own(vill.owner), n = (type) => mine.filter((b) => b.type === type && b.hp > 0 && b.stage === 'done').length;
    const going = (...types) => mine.some((b) => isSite(b) && types.includes(b.type)), t = vill.town;
    const back = (...types) => vill.lost.some((r) => types.includes(r.type)); // burnt down, and coming back anyway
    if (t.pop >= t.beds && !going(...HOMES) && !back(...HOMES)) return 'house';
    if (!n('store') && !going('store') && !back('store')) return 'store';
    if (t.ask.food > 0.45 && n('field') * 10 < t.pop + 6 && !going('field') && !back('field')) return 'field';
    if (n('store') && !going('store') && STOCK_KINDS.some((k) => !storesFor(vill.owner, k).length)) return 'store';
    return null;
  }
  /** Lets the player's people build for themselves once they have gone short for a while and the timber is
   * there on top of what the player's own plans still need: one building at a time, by a street. */
  function fend(vill, dt) {
    const type = lack(vill);
    vill.wantT = type && !vill.staking ? vill.wantT + dt : 0;
    if (vill.wantT < T.patience || !holdsTemple(vill) || own(vill.owner).some((b) => b.self && isSite(b))) return;
    const promised = own(vill.owner).reduce((sum, b) => sum + (isSite(b) && b.type !== 'wonder' ? lacking(b, 'wood') : 0), 0);
    if (stockOf(vill.owner, 'wood') < KINDS[type].cost + promised) return;
    const at = streetSpot(vill, type);
    if (!at) { vill.wantT = T.patience - 10; return; }
    vill.wantT = 0;
    if (!lives.stake(vill, type, at)) raise(vill, type, at);
  }
  /** The paced-out plot becomes a plan, unless the player has built there or met the need meanwhile. */
  function raise(vill, type, at) {
    if (lack(vill) !== type || !validate(type, at.tx, at.ty, vill.owner, { margin: 1 }).ok) return false;
    const id = placeBlueprint(type, at.tx, at.ty, vill.owner);
    if (id === null) return false;
    world.get(id).self = true;
    vill.assignT = T.assignInterval;
    return true;
  }
  /** Room for a `type` beside a street and as near the middle as it goes, fields further out. */
  function streetSpot(vill, type) {
    const pref = type === 'field' ? 6 : 0, seen = new Set(), cands = [];
    for (const i of streets.tiles) {
      const x = i % world.w, y = Math.floor(i / world.w);
      if (Math.hypot(x + 0.5 - vill.cx, y + 0.5 - vill.cy) > 24) continue;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const j = tileAt(x + dx, y + dy);
        if (seen.has(j)) continue;
        seen.add(j);
        cands.push({ tx: x + dx, ty: y + dy, s: Math.abs(Math.hypot(x + dx + 0.5 - vill.cx, y + dy + 0.5 - vill.cy) - pref) });
      }
    }
    cands.sort((a, b) => a.s - b.s || a.ty - b.ty || a.tx - b.tx);
    const k = KINDS[type];
    for (const c of cands) {
      const r = validate(type, c.tx, c.ty, vill.owner, { margin: 1 });
      if (!r.ok) continue;
      let onStreet = false; // it goes beside the street, never across it
      for (let y = r.oy; y < r.oy + k.fh; y++) for (let x = r.ox; x < r.ox + k.fw; x++) onStreet ||= streets.on(tileAt(x, y));
      if (!onStreet && !world.query({ kind: 'decor' }).some((e) => e.x >= r.ox && e.y >= r.oy && e.x < r.ox + k.fw && e.y < r.oy + k.fh)) return { ...c, ox: r.ox, oy: r.oy, fw: k.fw, fh: k.fh };
    }
    return null;
  }

  /** Where a village has its evening fire: the free tile nearest the middle with free tiles all round, off
   * the street when there is a choice. */
  function campSite(vill) {
    let best = -1, bd = Infinity;
    const cx = Math.floor(vill.cx), cy = Math.floor(vill.cy);
    for (let y = cy - 12; y <= cy + 12; y++) for (let x = cx - 12; x <= cx + 12; x++) {
      const i = tileAt(x, y), d = Math.hypot(x - cx, y - cy) + (streets.on(i) ? 2.5 : 0);
      if (d >= bd || !paths.walkable(x, y)) continue;
      if ([[0, 0], ...paths.D8].every(([dx, dy]) => paths.walkable(x + dx, y + dy) && world.height[tileAt(x + dx, y + dy)] === world.height[i] && !buildingOn(x + dx, y + dy)) &&
        !world.query({ kind: 'tree', x: x + 0.5, y: y + 0.5, r: 1.5 }).length) { bd = d; best = i; }
    }
    return best;
  }

  // ---- moving house ----------------------------------------------------------------------------

  /** Sends a group of the rival's people over to the player's town: `how` is 'awe' or 'fear', `steps`
   * how many steps belief took at once, `count` exactly how many go instead, `all` everyone left. Returns how many go. */
  function migrate({ how = 'awe', steps = 1, all = false, count = null, visit = false } = {}) {
    if (!mapRef || !villages.rival) return 0;
    const { cx, cy } = villages.rival;
    const list = world.query({ kind: 'villager' }).filter((v) => v.job !== undefined && !v.dying && !(v.hp <= 0) && !v.migrant && !v.guest && !v.held && !v.perch && !air.has(v.id) &&
      (v.owner === 'rival' || (all && d2(v, cx, cy) < d2(v, villages.player.cx, villages.player.cy))));
    const M = MIGRATION;
    const n = all ? list.length : Math.min(list.length - M.keep, count ?? Math.max(M.least, Math.min(M.most, Math.round(list.length * M.share))) * Math.min(2, steps));
    if (n <= 0) return 0;
    list.sort((a, b) => d2(a, cx, cy) - d2(b, cx, cy) || a.id - b.id);
    const group = { n, left: n, came: 0, how, all, visit };
    groups.push(group);
    list.slice(0, n).forEach((v, i) => {
      dropCarry(v);
      lives.leave(v);
      setJob(v, v.job === 'child' ? 'child' : 'idle');
      v.byHand = false; v.task = null; v.shift = 0; v.home = null; v.hop = -1;
      v.migrant = group;
      v.wait = Math.min(i, 24) * (all ? M.lastGap : M.gap);
    });
    events.emit(visit ? 'visitors-leave' : 'migrants-leave', { count: n, from: 'rival', x: cx, y: cy, how });
    return n;
  }

  /** One tick of a person on the way over. */
  function travel(v, dt) {
    if (v.wait > 0) { v.wait -= dt; v.pose = 'idle'; return; }
    if (v.migrant.back) { homeward(v, dt); return; }
    const { cx, cy } = villages.player;
    if (!v.migrant.met && d2(v, cx, cy) < 15 ** 2) { v.migrant.met = true; lives.greet(v, v.migrant); }
    if (d2(v, cx, cy) <= MIGRATION.arrive ** 2) { arrive(v); return; }
    if (v.path && walk(v, dt)) return;
    if (d2(v, cx, cy) <= MIGRATION.arrive ** 2) { arrive(v); return; }
    const goal = villages.player.gate ??= gateOf(villages.player);
    if (goal < 0 || goto(v, goal)) arrive(v);
  }
  /** The free tile nearest the middle of a village: where people walking over head for. */
  function gateOf(vill) {
    let best = -1, bd = Infinity;
    for (let y = Math.floor(vill.cy) - 6; y <= vill.cy + 6; y++) for (let x = Math.floor(vill.cx) - 6; x <= vill.cx + 6; x++) {
      const d = Math.hypot(x + 0.5 - vill.cx, y + 0.5 - vill.cy);
      if (d < bd && paths.walkable(x, y) && !buildingOn(x, y)) { bd = d; best = tileAt(x, y); }
    }
    return best;
  }
  /** A visitor on the way home again; at the door they tell everybody. */
  function homeward(v, dt) {
    const { cx, cy } = villages.rival, done = () => { v.migrant = null; setJob(v, 'idle'); if (game.state.won) v.owner = 'player'; else game.systems.alignment?.impress?.(0.008, 'impress'); feelings.feel(v, cx, cy, [['wave', 1.2, 'note'], ['cheer', 1.6, 'heart']]); };
    if (d2(v, cx, cy) <= MIGRATION.arrive ** 2) { done(); return; }
    if (v.path && walk(v, dt)) return;
    const goal = villages.rival.gate ??= gateOf(villages.rival);
    if (goal < 0 || goto(v, goal)) done();
  }
  function goBack(v) { v.guest = false; v.task = null; v.work = null; v.plan = null; v.path = null; v.wait = (v.id % 5) * 0.5; v.migrant = { back: true, how: 'awe', n: 1, left: 1, came: 0 }; }
  function join(v) { v.guest = false; v.task = null; v.owner = 'player'; v.home = null; setJob(v, 'idle'); feelings.feel(v, villages.player.cx, villages.player.cy, [['cheer', 1.6, 'heart']]); }
  function arrive(v) {
    const g = v.migrant;
    v.migrant = null;
    if (g.visit && !game.state.won) { v.wait = 0; festival.receive(v); gone(g, v); return; }
    v.owner = 'player';
    setJob(v, v.job === 'child' ? 'child' : 'idle');
    feelings.feel(v, villages.player.cx, villages.player.cy, [['wave', 1.4, 'heart']], (v.id % 5) * 0.12);
    g.came++;
    gone(g, v);
  }
  /** One of group g has arrived or will never arrive; the last one closes the group. */
  function gone(g, v) {
    if (--g.left > 0) return;
    groups = groups.filter((o) => o !== g);
    if (g.came) events.emit('migrants-arrive', { count: g.came, x: v.x, y: v.y, how: g.how });
    if (villages.player) villages.player.assignT = T.assignInterval;
  }

  // ---- tick ------------------------------------------------------------------------------------

  function deathCause(v) {
    if (strikes.some((s) => time - s.t < 1 && Math.hypot(s.x - v.x, s.y - v.y) <= (s.r ?? 1) + 1)) return 'lightning';
    if (v.burning > 0) return 'fire';
    if (time - v.landedAt < 1) return 'throw';
    return 'injury';
  }

  function update(dt) {
    if (!mapRef) return;
    if (world.height !== mapRef) { mapRef = null; return; } // a new map was loaded: inert until setup()
    time += dt;
    feelings.update(dt);
    strikes = strikes.filter((s) => time - s.t < 2);

    const buildings = world.query({ kind: 'building' });
    const burning = [], blessed = wonders.of('kind');
    for (const b of buildings) {
      if (b.madeBy === 'village') tendDamage(b, dt); // mending, and a fallen temple (ruin.js)
      if (b.madeBy === 'village') stocked(b); // whoever brought the last of it: felled trees, the hand, the giant
      if (b.madeBy === 'village' && b.stage === 'blueprint') {
        if (b.hp <= 0 && !(b.woodHave > 0)) {
          // A staked-out plot with no timber on it yet: nothing is left to wreck or clear. It is lost
          // like any building (the village re-places it in turn) and the plot goes at once.
          events.emit('building-destroyed', { buildingId: b.id, kind: b.type ?? 'building' });
          lose(b);
          world.remove(b.id);
          continue;
        }
        b.flammable = b.woodHave > 0 && !FIREPROOF.has(b.type); // an empty plot has nothing to burn; delivered timber does
      } else if (b.madeBy === 'village' && b.stage === 'building') b.flammable = !FIREPROOF.has(b.type);
      if (b.hp <= 0 && b.stage !== 'wrecked') {
        b.stage = 'wrecked';
        events.emit('building-destroyed', { buildingId: b.id, kind: b.type ?? 'building' });
        lose(b);
      }
      if (b.type === 'field' && blessed && b.owner === 'player') b.burning = 0; // under a kind god's tree no crop is ever lost
      if (b.burning > 0) burning.push(b);
      if (b.type === 'field') {
        b.rainBoost = Math.max(0, b.rainBoost - dt);
        if (usable(b) && b.growth < 1 && !b.dry) {
          const rate = (time - b.tendAt < 0.2 ? T.tendFactor : 1) * (b.rainBoost > 0 ? T.rainFactor : 1) * (blessed && b.owner === 'player' ? WONDER.growth : 1);
          b.growth = Math.min(1, b.growth + (dt / T.fieldGrowTime) * rate);
        }
      }
    }

    for (const b of buildings) if (b.type === 'wonder' && b.stage === 'building') { const r = wonderRise(b); if (r !== b.rise) { b.rise = r; if (r) events.emit('wonder-stage', { buildingId: b.id, rise: r, x: b.x, y: b.y }); } }
    const pop = { player: 0, rival: 0 };
    lives.fires(burning, dt);
    let praying = 0;
    for (const v of world.query({ kind: 'villager' })) {
      if (v.job === undefined) adopt(v);
      if (v.dying > 0) {
        v.pose = 'dead';
        if (!v.held) { v.dying -= dt; if (v.dying <= 0) { world.remove(v.id); keepJob.delete(v.id); } }
        continue;
      }
      if (v.hp <= 0) {
        lives.leave(v);
        v.dying = T.dyingTime; v.pose = 'dead'; v.grabbable = false;
        dropCarry(v); v.path = null; v.work = null; v.target = null;
        if (v.migrant) { const g = v.migrant; v.migrant = null; if (!g.back) gone(g, v); }
        if (villages[v.owner]) grieve(villages[v.owner].town);
        events.emit('villager-died', { id: v.id, cause: deathCause(v) });
        continue;
      }
      if (pop[v.owner] !== undefined && !v.migrant) pop[v.owner]++;
      v.hunger = Math.min(1, v.hunger + (dt / T.eatInterval) * (v.inside ? 0.12 : v.job === 'child' ? 0.5 : 1)); // sleepers hardly eat, and children half
      if (v.hunger >= 1 && takeGrain(v.owner, T.mealGrain)) v.hunger = 0;
      if (v.held || v.taken || air.has(v.id)) { // taken: in the other god's fingers (src/rival/)
        if (v.held || v.taken) { dropCarry(v); v.path = null; v.work = null; v.plan = null; v.task = null; v.hop = -1; v.pose = 'idle'; }
        else { const left = air.get(v.id) - dt; if (left <= 0) { air.delete(v.id); if (!keepJob.has(v.id)) dropAssign(v, v.x, v.y); } else air.set(v.id, left); }
        continue;
      }
      v.anim += dt;
      if (v.job === 'child' && (v.age += dt) >= T.childhood) lives.growUp(v);
      if (!(v.flee > 0) && v.task?.kind !== 'fire') for (const b of burning) if (rectDist(b, v.x, v.y) <= T.fireFearR) { scare(v, b.x, b.y); break; }
      if (v.perch) { world.move(v, v.perch.x, v.perch.y, v.perch.z); v.pose = 'wave'; v.flee = 0; } // up on a roof or a tower (needs.js)
      else if (!feelings.step(v, dt)) act(v, dt);
      if (v.work?.praying && v.owner === 'player' && usable(villages.player.temple)) praying++;
      const it = carried(v);
      if (it) world.move(it, v.x, v.y, v.z + 1.2);
      v.frame = Math.floor(v.anim * 6) % 4;
    }

    if (praying && !game.systems.rival?.flameless) { // nobody hears them while the temple is dark (src/rival/great.js)
      const more = 1 + TOWN.shrinePrayer * (villages.player.town.shrines ?? 0), cap = T.powerCap + TOWN.shrineCap * (villages.player.town.shrines ?? 0);
      game.state.power = Math.max(Math.min(game.state.power ?? 0, cap), Math.min(cap, (game.state.power ?? 0) + praying * T.worshipPower * more * dt));
    }
    lives.update();
    festival.update(dt);
    boats.update(dt);
    needs.update(dt);
    grow(dt);
    spread(dt);

    layT += dt;
    if (layT >= T.layInterval) { layT = 0; layStreets(); }
    townT += dt;
    if (townT >= TOWN.every) { lookAtTowns(townT); townT = 0; }

    for (const owner of OWNERS) {
      const vill = villages[owner];
      vill.assignT += dt;
      if (vill.assignT >= T.assignInterval) { vill.assignT = 0; assign(vill); }
      settlers(vill, pop[owner], dt);
      vill.rebuildT += dt;
      if (vill.rebuildT >= T.rebuildInterval) { vill.rebuildT = 0; rebuild(vill); }
      if (owner === 'rival') {
        vill.planT += dt;
        if (vill.planT >= T.rivalPlanInterval) { vill.planT = 0; rivalPlan(vill); }
      }
    }
  }

  function act(v, dt) {
    if (v.inside) { lives.sleep(v, dt); return; }
    if (v.flee > 0) {
      v.flee -= dt;
      fleeStep(v, dt);
      if (v.flee <= 0) { v.fleeTo = -1; v.path = null; }
      return;
    }
    if (v.migrant) { travel(v, dt); return; }
    if (v.job === 'child') { lives.play(v, dt); return; }
    if (v.path && walk(v, dt)) return;
    if (v.work) {
      const w = v.work;
      if (w.fx !== undefined && !w.there) { // the last step, to a seat within the tile, then turn to look
        if (w.x !== undefined && !moveToward(v, w.x, w.y, speed(v) * dt)) { v.pose = 'walk'; return; }
        w.there = true;
        setFacing(v, w.fx - v.x, w.fy - v.y);
      }
      v.pose = w.pose;
      if (w.mend) { const b = w.mend; if (!live(b) || b.burning > 0 || !(b.hp > 0)) { v.work = null; return; } b.hp = Math.min(1, b.hp + T.mendRate * dt); }
      if (w.tend) { if (usable(w.tend)) w.tend.tendAt = time; else v.work = null; }
      if (w.build) {
        const b = w.build;
        if (!live(b) || b.stage !== 'building' || b.hp <= 0 || b.burning > 0) { v.work = null; return; }
        b.progress = b.type === 'wonder' ? Math.max(b.progress, Math.min(workRoom(b), b.progress + dt)) : b.progress + dt;
        if (b.progress >= KINDS[b.type].buildTime) { complete(b); v.work = null; return; }
      }
      if (w.clear) {
        const b = w.clear;
        if (!live(b) || b.stage !== 'wrecked' || b.burning > 0) { v.work = null; return; }
        b.clearLeft = (b.clearLeft ?? T.clearTime) - dt;
        if (b.clearLeft <= 0) {
          // Sound timber is salvaged from the wreck: the builder carries it off (or leaves it there).
          const salvage = salvageOf(b);
          // Grain and ore pulled from a store wreck are set down for the farmers and miners to take to a store.
          salvageStock(b);
          world.remove(b.id); v.work = null; v.target = null;
          if (salvage > 0) {
            if (!carried(v)) spawnItem('wood', v, salvage);
            else world.spawn('wood', { x: v.x, y: v.y, z: world.heightAt(v.x, v.y), vx: 0, vy: 0, vz: 0, amount: salvage, grabbable: true, carriedBy: null, madeBy: 'village' });
          }
          return;
        }
      }
      w.t -= dt;
      if (w.t <= 0 && v.work === w) { v.work = null; if (w.do) DOES[w.do](v, w.on); }
      return;
    }
    if (v.wait > 0) { v.wait -= dt; if (v.pose !== 'idle') v.pose = 'idle'; return; }
    think(v);
  }

  // ---- events ----------------------------------------------------------------------------------

  events.on('grab', (p) => {
    if (!mapRef) return;
    const e = world.get(p?.entityId);
    if (e?.kind === 'villager' && e.job !== undefined) { dropCarry(e); e.path = null; e.work = null; e.plan = null; e.task = null; e.hop = -1; }
    // An item the hand takes out of a villager's arms is no longer carried. Round 43: carriedBy kept
    // naming the old carrier, and villagers (looseNear, pickUp) and the creature skip any item with
    // carriedBy set, so wood or grain grabbed from a carrier was never picked up again.
    const by = e?.carriedBy != null ? world.get(e.carriedBy) : null;
    if (by?.kind === 'villager') { if (by.carry === e.id) dropCarry(by); e.carriedBy = null; }
  });
  // Jobs by hand (step 4 of docs/gameplay-spec.md): a slow drop from the hand sets the job of the
  // place it lands by, for good (dropAssign); a shake clears a hand-set job and hands the villager
  // back to automatic assignment. A throw or the creature's drop changes nothing. Dropping at the
  // town centre is the spec's other way to clear one: the temple stands in for the town centre today
  // and a drop there makes a worshipper, so it waits for the town centre building (step 7).
  events.on('release', (p) => {
    if (!mapRef) return;
    const e = world.get(p?.entityId);
    if (e?.kind !== 'villager') return;
    air.set(e.id, 6);
    if (p.shaken && e.job !== undefined) e.byHand = false;
    if (p.thrown || p.shaken || p.by === 'creature') { keepJob.add(e.id); return; }
    keepJob.delete(e.id);
    dropAssign(e, p.x ?? e.x, p.y ?? e.y);
  });
  events.on('landed', (p) => {
    if (!mapRef) return;
    const e = world.get(p?.entityId);
    if (e?.kind !== 'villager') return;
    air.delete(e.id);
    e.landedAt = time;
    e.path = null;
    if (!keepJob.has(e.id)) dropAssign(e, e.x, e.y);
  });
  events.on('rain', (p) => {
    if (!mapRef || !p) return;
    const r = p.r ?? 4;
    for (const f of world.query({ kind: 'building', x: p.x, y: p.y, r: r + 1.5 }))
      if (f.type === 'field') f.rainBoost = T.rainBoostTime;
    // Rain seeds saplings on free grass under the cloud (rainSprout per second of rain), while the
    // island holds fewer trees than at setup. Rain's growthRate (src/miracles/effects.js) then grows them.
    sproutAcc += (p.dt ?? 0) * T.rainSprout * (r / 4) ** 2; // a wider rain seeds more
    while (sproutAcc >= 1) {
      sproutAcc -= 1;
      const x = p.x + (game.rng.next() * 2 - 1) * r, y = p.y + (game.rng.next() * 2 - 1) * r;
      if ((x - p.x) ** 2 + (y - p.y) ** 2 > r * r || world.query({ kind: 'tree' }).length >= treeCap) continue;
      if (seedable(x, y)) plantSapling(x, y, game.rng.next() < 0.3 ? 'pine' : 'broad');
    }
  });
  events.on('strike', (p) => {
    if (!mapRef || !p) return;
    strikes.push({ x: p.x, y: p.y, r: p.r ?? 1, t: time });
    for (const v of world.query({ kind: 'villager', x: p.x, y: p.y, r: (p.r ?? 1) + T.strikeFearPad }))
      if (v.job !== undefined && v.hp > 0) scare(v, p.x, p.y);
  });

  // ---- the hand in bulk ------------------------------------------------------------------------
  //
  // The hand (src/systems/hand.js) draws grain out of the player's fields and grain, wood or ore out
  // of their stores, puts piles, trees and ore rocks into stores and wood into blueprints, and pours
  // wood into a site to god-build it. Only the player's own buildings take part. The hand owns the
  // pointer and the piles it carries; these functions own the village's stock and sites.

  /** Building of ours whose footprint holds the ground point (x, y), or null. */
  function buildingAt(x, y) {
    if (!mapRef) return null;
    for (const b of world.query({ kind: 'building', x, y, r: 4 })) if (b.owner === 'player' && b.stage !== 'wrecked' && rectDist(b, x, y) === 0) return b;
    return null;
  }

  /** 'grain', 'wood' or 'ore' when the hand can draw that from building b now, else null. A field
   * gives grain; a store gives `kind` when it holds some, or with no `kind` the first of grain, wood
   * and ore it holds. `stores` false leaves out stores (fields only). */
  function handSource(b, { kind = null, stores = true } = {}) {
    if (!mapRef || b?.kind !== 'building' || b.owner !== 'player' || !usable(b)) return null;
    if (b.type === 'field') return b.growth * T.fieldYield >= 1 && (!kind || kind === 'grain') ? 'grain' : null;
    if (!stores || b.type !== 'store') return null;
    if (kind) return STOCK_KINDS.includes(kind) && b[kind] >= 1 ? kind : null;
    return STOCK_KINDS.find((k) => b[k] >= 1) ?? null;
  }

  /** Takes up to `max` whole units of `kind` out of building b for the hand. Returns the units taken.
   * A field gives its crop as it stands (growth falls back by the share taken). */
  function handTake(b, kind, max) {
    if (handSource(b, { kind }) !== kind) return 0;
    const vill = villages[b.owner];
    if (b.type === 'field') {
      const n = Math.floor(Math.min(max, b.growth * T.fieldYield + 1e-9));
      b.growth = Math.max(0, b.growth - n / T.fieldYield);
      vill.grainHarvested += n;
      return n;
    }
    const n = Math.floor(Math.min(max, b[kind]));
    b[kind] -= n;
    return n;
  }

  /** The store resource a hand drop of entity kind `kind` adds to (a tree is wood, a rock its ore). */
  const stockKind = (kind) => (kind === 'tree' ? 'wood' : kind === 'rock' ? 'ore' : kind);

  /** How building b takes a hand drop of `kind` ('grain', 'wood', 'ore', 'tree' or 'rock'; `e` the
   * dropped thing, for a rock's ore): 'store' (a usable store with room for it; a rock only when it
   * holds ore), 'site' (wood or a tree on a blueprint still short of wood), or null. */
  function handSink(b, kind, e = null) {
    if (!mapRef || b?.kind !== 'building' || b.owner !== 'player' || !(b.hp > 0) || b.burning > 0) return null;
    if (kind === 'rock' && !(e && oreIn(e) >= 1)) return null;
    const k = stockKind(kind);
    if (!STOCK_KINDS.includes(k)) return null;
    if (k === 'grain' && b.type === 'garden') return festival.ready(b, e?.amount ?? 0) ? 'feast' : null;
    if (b.type === 'store' && usable(b)) return storeRoom(b, k) >= 1 ? 'store' : null;
    return isSite(b) && lacking(b, k) > 0 ? 'site' : null;
  }

  /** Puts pile, tree or ore rock e (dropped by the hand) into building b: as much as the store has
   * room for, no more than the site still needs into a site. A pile keeps what is left over and a
   * rock the ore left in it; a tree is used up, and wood the building could not take is left as a pile
   * on it. A rock emptied of ore is gone. Returns the units put in (0 when b takes none). */
  function handPut(b, e) {
    const how = handSink(b, e?.kind, e);
    if (!how || !live(e)) return 0;
    if (how === 'feast') { const n = e.amount ?? 1; world.remove(e.id); festival.start(b, n); return n; }
    const tree = e.kind === 'tree', rock = e.kind === 'rock';
    const amount = tree ? woodIn(e) : rock ? oreIn(e) : e.amount ?? 1;
    // The village's wood stats (woodDelivered, woodSpent) count villagers' hauling only: the hand
    // can move the same wood in and out of a store any number of times.
    let put;
    if (how === 'store') {
      const k = stockKind(e.kind);
      put = Math.min(amount, storeRoom(b, k));
      b[k] += put;
    } else {
      const k = stockKind(e.kind);
      put = Math.min(amount, lacking(b, k));
      if (k === 'ore') b.oreHave += put; else b.woodHave += put;
      stocked(b);
    }
    const left = amount - put;
    if (tree) {
      removeTree(world, e);
      if (left > 0) world.spawn('wood', { x: b.x, y: b.y, z: world.heightAt(b.x, b.y), vx: 0, vy: 0, vz: 0, amount: left, grabbable: true, carriedBy: null, madeBy: 'village' });
    } else if (rock) {
      if (left > 0) e.oreLeft = left;
      else world.remove(e.id);
    } else if (left > 0) e.amount = left;
    else world.remove(e.id);
    return put;
  }

  /** True when the hand can god-build site b: a site of ours that is not alight. */
  const canGodBuild = (b) => !!mapRef && b?.kind === 'building' && b.owner === 'player' && isSite(b) && !(b.burning > 0);

  /** Somebody who is not a villager (the giant) puts `seconds` of a builder's work into site b.
   * Returns true while there is more to do. */
  function lendHand(b, seconds) {
    if (!canGodBuild(b) || b.stage !== 'building') return false;
    const need = KINDS[b.type].buildTime;
    b.progress = Math.max(b.progress, Math.min(b.type === 'wonder' ? workRoom(b) : need, b.progress + seconds));
    if (b.progress < need) return b.type !== 'wonder' || b.progress < workRoom(b);
    complete(b);
    return false;
  }

  /** God-building: pours up to `max` whole units of wood from the hand into site b. The whole job
   * costs godBuildFactor x woodCost: woodCost of it is the timber (woodHave), the rest stands in for
   * the builders' labour (progress). Each unit goes to the two parts in proportion to what each still
   * needs, so the building rises as the wood goes in, and it finishes when both are full. Returns the
   * units used (no more than the job still needs). */
  function godBuild(b, max) {
    if (!canGodBuild(b) || !(max >= 1)) return 0;
    const k = KINDS[b.type];
    const labour = b.woodCost * (T.godBuildFactor - 1);
    const woodNeed = Math.max(0, b.woodCost - b.woodHave);
    const labourNeed = labour > 0 ? Math.max(0, 1 - b.progress / k.buildTime) * labour : 0;
    const total = woodNeed + labourNeed;
    const used = Math.min(Math.floor(max), Math.ceil(total - 1e-9));
    if (used > 0) {
      const w = Math.min(woodNeed, Math.round((used * woodNeed) / total));
      b.woodHave += w;
      if (labour > 0) b.progress = Math.min(k.buildTime, b.progress + (k.buildTime * (used - w)) / labour);
      villages[b.owner].godWood += used;
    }
    stocked(b); // a site still short of ore waits for it, however much wood is poured
    if (b.type === 'wonder') b.progress = Math.min(b.progress, workRoom(b));
    if (b.stage === 'building' && (labour <= 0 || b.progress >= k.buildTime - 1e-6)) { b.progress = k.buildTime; complete(b); }
    return used;
  }

  // ---- public ----------------------------------------------------------------------------------

  function stats() {
    const out = { power: game.state?.power ?? 0, time, trees: world.query({ kind: 'tree' }).length, treeCap, growing: growing.size };
    for (const owner of OWNERS) {
      const jobs = { farmer: 0, forester: 0, miner: 0, builder: 0, worshipper: 0, idle: 0, child: 0 };
      let population = 0, byHand = 0;
      for (const v of world.query({ kind: 'villager' })) if (v.owner === owner && v.job !== undefined && !v.dying && !v.migrant) { population++; jobs[v.job]++; if (v.byHand) byHand++; }
      const bs = own(owner);
      const vill = villages[owner] ?? {};
      out[owner] = {
        population, jobs, byHand,
        grain: grainOf(owner), wood: stockOf(owner, 'wood'), ore: stockOf(owner, 'ore'),
        mineOre: bs.reduce((s, b) => s + (b.type === 'mine' ? b.ore : 0), 0),
        woodDelivered: vill.woodDelivered ?? 0, woodSpent: vill.woodSpent ?? 0, grainHarvested: vill.grainHarvested ?? 0,
        oreMined: vill.oreMined ?? 0,
        godWood: vill.godWood ?? 0,
        buildings: bs.filter((b) => b.stage === 'done').length,
        sites: bs.filter(isSite).length,
        wrecked: bs.filter((b) => b.stage === 'wrecked').length,
        cap: bedsIn(bs.filter(usable)),
        splendour: vill.town?.splendour ?? 0, mood: vill.town?.mood ?? 0,
      };
    }
    return out;
  }

  /** Everything the sim keeps between ticks (src/save/save.js). load() takes it back once the map and the
   * entities are in place. */
  function save() {
    return { time, villages, air, keepJob, badUntil, strikes, growing, treeCap, spreadT, sproutAcc, laid, layT, townT, groups, dayShift, wonders: wonders.save(), festival: festival.save(), boats: boats.save(), streets: streets.save(), feelings: feelings.save(), lives: lives.save(), needs: needs.save() };
  }
  function load(s) {
    if (!s) { mapRef = null; return; }
    mapRef = world.height;
    ({ time, villages, strikes, treeCap, spreadT, sproutAcc, laid, layT, townT, groups, dayShift } = s);
    for (const [to, from] of [[air, s.air], [badUntil, s.badUntil]]) { to.clear(); for (const [k, v] of from) to.set(k, v); }
    for (const [to, from] of [[keepJob, s.keepJob], [growing, s.growing]]) { to.clear(); for (const v of from) to.add(v); }
    for (const b of world.query({ kind: 'building' })) if (STONE.has(b.type)) stoneHp(b);
    streets.load(s.streets);
    paths.weigh(streets.factors());
    feelings.load(s.feelings);
    lives.load(s.lives);
    wonders.load(s.wonders); festival.load(s.festival); boats.load(s.boats); needs.load(s.needs);
  }

  const api = {
    setup, update, save, load, placeBlueprint, validate, stats, lastReason: null,
    migrate, streets, reaches, wonders, festival, boats, trims, needs, touches,
    /** For a scene (src/voyage/): what a villager is made to feel (react.js), and send(v, tile), which
     * walks v to a tile; the job waits as long as v.wait is kept above 0. False when there is no way. */
    feel: feelings.feel,
    /** Gets v out of the house and keeps them up for `seconds`, whatever the hour. */
    wake(v, seconds) { if (v.inside) lives.leave(v); v.upUntil = Math.max(v.upUntil ?? 0, time + seconds); },
    /** A new villager of the player's at (x, y): somebody coming ashore. */
    settle: (x, y, child = false, age = 0) => (child ? lives.child('player', x, y, null, null, null, age) : spawnVillager('player', x, y)),
    send(v, tile) {
      dropCarry(v);
      if (v.inside) lives.leave(v);
      v.work = null; v.react = null; v.path = null; v.plan = null; v.hop = -1;
      v.upUntil = Math.max(v.upUntil ?? 0, time + 30); // no going home to bed on the way
      const s = tileOf(v);
      if (s === tile) return true;
      const p = paths.walkable(s % world.w, Math.floor(s / world.w)) ? paths.find(s, tile) : null;
      if (!p) return false;
      v.path = p; v.pi = 0;
      return true;
    },
    buildingOn,
    /** The way from the other village's middle to the player's, as tiles, or null. */
    wayOver() {
      if (!villages.rival) return null;
      const [a, b] = ['rival', 'player'].map((o) => (villages[o].gate ??= gateOf(villages[o])));
      return a < 0 || b < 0 ? null : paths.find(a, b);
    },
    /** Everybody still on the way has arrived. */
    allOver() { for (const v of world.query({ kind: 'villager' })) if (v.migrant && !v.migrant.back) arrive(v); },
    /** People on their way over, not yet arrived. */
    get travellers() { return groups.reduce((n, g) => n + g.left, 0); },
    buildingAt, dropPlace, handSource, handTake, handSink, handPut, canGodBuild, godBuild, lendHand,
    plantSapling: (x, y, species) => plantSapling(x, y, species),
    /** True when a sapling could take root at (x, y) now (the spread's and rain's test). */
    seedable: (x, y) => !!mapRef && seedable(x, y),
    /** True when (x, y) is town land (either village's influence): no replanting or seeding there. */
    inTown: (x, y) => !!mapRef && inTown(x, y),
    get ready() { return mapRef !== null && mapRef === world.height; },
    get time() { return time; },
    lives, dayTime,
    /** The share of the day it is now, 0..1 (day.js). */
    get day() { return (dayTime() / DAY) % 1; },
    /** Moves the people's clock, and the sky with it: dev and scenarios. */
    /** Moves the clock by `seconds`, either way. */
    shiftDay(seconds) { dayShift += seconds; },
    setDay(p) { dayShift += (((p - api.day) % 1) + 1) % 1 * DAY; },
    village(owner) { return villages[owner]; },
    paths,
  };
  return api;
}
