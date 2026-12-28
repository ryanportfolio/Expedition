// Scenery: small props round the homes (src/art/painters/props.js), so a town looks lived in.
//
// Looks only. Props are not world entities: nothing collides with them, picks them or counts them,
// and nothing here draws from game.rng. The whole layout is worked out from the standing buildings
// (their ids, positions, kinds and owners) and the ground, so the same town always gets the same props.
//
// Props stand in the ring of tiles round a footprint, close to its edge, which keeps them off the
// lines villagers walk (tile centre to tile centre). Each prop claims a small ground rectangle
// (PROPS: half extents in tiles). The tiles under it must be land at one height with no building on
// them, no tree or rock may stand within CLEAR of it, and no two props' rectangles overlap. Upright
// props never cover a house door.
//
// The country round the towns (plants, landmarks, animals) is in wild.js and life.js; this module runs
// them along with the props.
import { getSprite } from '../art/registry.js';
import { LAMP_FLAME } from '../art/painters/props.js';
import { hash32 } from '../terrain/noise.js';
import { GROUND } from '../terrain/cache.js';
import { worldToScreen } from '../world/iso.js';
import { liveRocks } from '../systems/terrain.js';
import { createRng } from '../engine/rng.js';
import { createMotes } from './motes.js';
import { createWild } from './wild.js';
import { createLife } from './life.js';
import { turnSprite, dissolveSprite, ROT_STEP } from '../motion/sprite-fx.js';

/** Sim ticks between looks at the set of buildings (one second). */
const CHECK_TICKS = 30;
/** Buildings dressed per tick while a changed town is laid out again. */
const PER_TICK = 40;
/** Tiles kept free between a prop's ground rectangle and a tree or rock. */
export const CLEAR = 0.4;
/** Tiles between a footprint's edge and the props along it. */
const GAP = 0.06;
/** Px round the view inside which props are drawn. */
const VIEW_PAD = 40;
/** Homes a town needs before it gets its well and market stall, and how far from its centre they may stand. */
const TOWN_HOUSES = 5, TOWN_REACH = 14;
/** One lamp per this many houses, no closer together than this many tiles. */
const HOUSES_PER_LAMP = 2, LAMP_SPACING = 3;

/** Ground half extents (tiles) with the prop's length along x, and the px its sprite spans: `wide`
 * to either side of the anchor, `up` above it. flat: too low to throw a shadow. */
export const PROPS = {
  'prop-flowers': { hx: 0.2, hy: 0.2, wide: 9, up: 6, flat: true },
  'prop-flowerbed': { hx: 0.46, hy: 0.1, wide: 10, up: 9, flat: true },
  'prop-bush': { hx: 0.2, hy: 0.2, wide: 8, up: 11 },
  'prop-tree': { hx: 0.14, hy: 0.14, wide: 9, up: 23 },
  'prop-pots': { hx: 0.18, hy: 0.14, wide: 7, up: 8 },
  'prop-fence': { hx: 0.48, hy: 0.04, wide: 10, up: 12 },
  'prop-lamp': { hx: 0.1, hy: 0.1, wide: 4, up: 16 },
  'prop-cart': { hx: 0.42, hy: 0.18, wide: 13, up: 11 },
  'prop-laundry': { hx: 0.48, hy: 0.06, wide: 10, up: 19 },
  'prop-barrels': { hx: 0.28, hy: 0.2, wide: 14, up: 18 },
  'prop-bench': { hx: 0.34, hy: 0.1, wide: 9, up: 12 },
  'prop-stall': { hx: 0.48, hy: 0.4, wide: 18, up: 33 },
  'prop-well': { hx: 0.42, hy: 0.42, wide: 10, up: 23 },
  'prop-beehive': { hx: 0.14, hy: 0.14, wide: 6, up: 11 },
  'prop-hay': { hx: 0.24, hy: 0.2, wide: 9, up: 11 },
};

/** Where a done house's door shows, in px from its projected centre: [x0, y0, x1, y1]. */
export const DOORS = { player: [-17, -10, -10, 3], rival: [-18, -9, -11, 4] };

// What stands by a home. Sides of the footprint: F (+y, front-left, the door's side), R (+x,
// front-right), L (-x) and B (-y) behind it. at: places tried, [side, tiles along that side from the
// middle]; tall things go beside or behind the house, low ones in front.
const LOW = [['F', 0.72], ['R', 0.7], ['F', -0.76], ['R', -0.7], ['L', 0.72], ['B', 0.72]];
const HOME = [
  { name: 'prop-flowers', opts: (h) => ({ hue: h % 3 }), at: LOW },
  { name: 'prop-flowers', opts: (h) => ({ hue: (h + 1) % 3 }), at: [['R', 0], ['L', 0.72], ['F', -0.76], ['R', -0.7]] },
  { name: 'prop-bush', opts: (h) => ({ variant: h & 1 }), at: LOW },
  { name: 'prop-pots', opts: () => ({}), at: [['F', 0.36], ['R', 0.3], ['F', 0.72], ['R', -0.3]] },
  { name: 'prop-bench', opts: () => ({}), at: [['F', 0.6], ['R', 0], ['R', 0.4]] },
  { name: 'prop-barrels', opts: (h) => ({ variant: h & 1 }), at: [['R', -0.6], ['L', 0.68], ['B', 0.68]] },
  { name: 'prop-laundry', opts: () => ({}), at: [['L', 0.5], ['B', 0.5], ['R', -0.5]] },
  { name: 'prop-tree', opts: (h) => ({ kind: h & 1 ? 'olive' : 'cypress' }), at: [['B', 0.8], ['L', 0.8], ['L', 0], ['B', 0]] },
  { name: 'prop-beehive', opts: () => ({}), at: [['L', 0.7], ['R', -0.75], ['B', 0.7]] },
  { name: 'prop-hay', opts: () => ({}), at: [['L', 0.6], ['B', 0.6], ['R', -0.6]] },
];
/** By a store: the trade goods. */
const STORE = [
  { name: 'prop-cart', opts: () => ({}), at: [['F', 0.4], ['R', 0.4], ['F', -0.5], ['R', -0.5]] },
  { name: 'prop-barrels', opts: () => ({ variant: 0 }), at: [['R', 0.6], ['R', -0.6], ['F', 0.6], ['L', 0.6]] },
  { name: 'prop-barrels', opts: () => ({ variant: 1 }), at: [['R', -0.5], ['F', -0.6], ['B', 0.6], ['L', 0]] },
];
/** By a temple: flower beds along the front, clear of the stair, and a lamp to each side of it. */
const TEMPLE_BEDS = [['F', -0.95], ['R', 0.95], ['R', -0.95]];
const TEMPLE_LAMPS = [['F', -0.2], ['F', 0.95]];
/** Lamp spots round a house: just off its corners. [side, along]. */
const LAMP_SPOTS = [['F', 1.12], ['F', -1.12], ['R', -1.12], ['B', -1.12]];

const isDone = (b) => b.stage === 'done' && b.fw > 0;
const S_ORDER = 11, S_COUNT = 23, S_FENCE = 37, S_LOOK = 41, S_LAMP = 53;

const MENDED = 45; // seconds until a prop that was knocked away stands again
const LOOSE = new Set(['prop-fence', 'prop-pots', 'prop-bench', 'prop-barrels', 'prop-lamp', 'prop-hay', 'prop-beehive', 'prop-laundry', 'prop-cart']);

export function createScenery(game) {
  let clock = 0, flung = [], flungId = -9000000;
  const broken = new Map(); // spot of a prop knocked away -> when it stands again
  const spotOf = (it) => Math.round(it.x * 16) * 8192 + Math.round(it.y * 16);
  const items = [], lampList = []; // what stands now
  const motes = createMotes();
  motes.rng = createRng(0x11fe);
  const wild = createWild(game, motes), life = createLife(game, motes, wild);
  // The layout being worked out, swapped in when it is whole. Its objects come from the pool the
  // standing props are not using.
  const next = [], nextLamps = [], pools = [[], []];
  let pool = 0, job = null;
  const doors = new Map(); // px bucket -> doors showing there: [x0, y0, x1, y1]
  const own = {}; // look -> the options object every such prop shares
  let mapHeight = null, signature = 0, wait = 0;
  // Per tile: 1 where nothing may stand, and heads of the lists of trees and rocks, and of props.
  // land: the same marks for the bare map, worked out once per map.
  let land = null, landOf = null, blocked = new Uint8Array(0), standHead = new Int32Array(0), propHead = new Int32Array(0);
  const standX = [], standY = [], standNext = [], rects = [], propNext = [];

  /** A number that changes whenever a building appears, goes, moves, is finished or changes hands, or a
   * rock comes to rest somewhere else. */
  function signatureOf(buildings, rocks) {
    let s = buildings.length + moodStep('player') * 7919 + moodStep('rival') * 104729;
    for (const r of rocks) if (!r.held && !r.airborne) s = (s + hash32(Math.round(r.x * 8), Math.round(r.y * 8), 1)) | 0;
    for (const b of buildings) {
      const kind = (isDone(b) ? 1 : 0) + (b.owner === 'rival' ? 2 : 0) + (b.nice ?? 0) * 1021 + (b.type?.charCodeAt(0) ?? 0) * 4;
      s = (Math.imul(s, 31) + hash32(b.id, Math.round(b.x * 2) * 1024 + Math.round(b.y * 2), kind)) | 0;
    }
    return s;
  }

  // ---- what is in the way

  function readWorld(world, buildings) {
    const n = world.w * world.h, { ground } = world;
    if (blocked.length !== n) { blocked = new Uint8Array(n); standHead = new Int32Array(n); propHead = new Int32Array(n); }
    if (landOf !== ground) {
      land = Uint8Array.from(ground, (g) => (g === GROUND.SAND || g === GROUND.GRASS || g === GROUND.DIRT ? 0 : 1));
      landOf = ground;
    }
    blocked.set(land);
    standHead.fill(-1);
    propHead.fill(-1);
    standX.length = standY.length = standNext.length = rects.length = propNext.length = 0;
    doors.clear();
    for (const b of buildings) {
      const bx = b.tx ?? Math.floor(b.x), by = b.ty ?? Math.floor(b.y), x1 = bx + (b.fw ?? 1), y1 = by + (b.fh ?? 1);
      for (let y = Math.max(0, by); y < Math.min(world.h, y1); y++) for (let x = Math.max(0, bx); x < Math.min(world.w, x1); x++) blocked[y * world.w + x] = 1;
      if (b.type === 'house' && isDone(b)) addDoor(b);
    }
    for (const t of world.query({ kind: 'tree' })) if (!t.held) addStanding(world, t);
    for (const r of liveRocks(world)) if (!r.held) addStanding(world, r);
  }

  function addStanding(world, e) {
    const x = Math.floor(e.x), y = Math.floor(e.y);
    if (!world.inBounds(x, y)) return;
    standNext.push(standHead[y * world.w + x]);
    standHead[y * world.w + x] = standX.length;
    standX.push(e.x);
    standY.push(e.y);
  }

  const bucket = (sx, sy) => Math.floor(sx / 32) * 65536 + Math.floor(sy / 32);
  function addDoor(b) {
    const p = worldToScreen(b.x, b.y, b.z ?? 0), d = DOORS[b.owner] ?? DOORS.player;
    const door = [p.sx + d[0], p.sy + d[1], p.sx + d[2], p.sy + d[3]], k = bucket(door[0], door[1]);
    if (doors.has(k)) doors.get(k).push(door); else doors.set(k, [door]);
  }

  /** True when a sprite spanning px [x0, x1] x [y0, y1] covers part of a house door. */
  function coversDoor(x0, y0, x1, y1) {
    // A door is under 32 px each way, so its bucket is at most one before the first one touched.
    for (let by = Math.floor(y0 / 32) - 1; by <= Math.floor(y1 / 32); by++) for (let bx = Math.floor(x0 / 32) - 1; bx <= Math.floor(x1 / 32); bx++) {
      const list = doors.get(bx * 65536 + by);
      if (list) for (const d of list) if (x0 <= d[2] && x1 >= d[0] && y0 <= d[3] && y1 >= d[1]) return true;
    }
    return false;
  }

  // ---- placing

  /** Stands a prop at (x, y) if there is room for it; `axis` is the world axis its length runs along. */
  function place(world, name, opts, x, y, axis) {
    const p = PROPS[name], { w } = world;
    const hx = axis === 'y' ? p.hy : p.hx, hy = axis === 'y' ? p.hx : p.hy;
    const x0 = x - hx, x1 = x + hx, y0 = y - hy, y1 = y + hy;
    const tx0 = Math.floor(x0), tx1 = Math.floor(x1), ty0 = Math.floor(y0), ty1 = Math.floor(y1);
    if (tx0 < 0 || ty0 < 0 || tx1 >= w || ty1 >= world.h) return null;
    const z = world.height[ty0 * w + tx0], street = BULKY.has(name) ? game.systems.village?.sim?.streets : null;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const i = ty * w + tx;
      if (blocked[i] || world.height[i] !== z || street?.on(i)) return null;
      for (let k = propHead[i]; k >= 0; k = propNext[k + 1]) {
        const r = rects[propNext[k]];
        if (x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]) return null;
      }
    }
    for (let ty = Math.max(0, Math.floor(y0 - CLEAR)); ty <= Math.min(world.h - 1, Math.floor(y1 + CLEAR)); ty++) {
      for (let tx = Math.max(0, Math.floor(x0 - CLEAR)); tx <= Math.min(w - 1, Math.floor(x1 + CLEAR)); tx++) {
        for (let k = standHead[ty * w + tx]; k >= 0; k = standNext[k]) {
          const dx = Math.max(x0 - standX[k], 0, standX[k] - x1), dy = Math.max(y0 - standY[k], 0, standY[k] - y1);
          if (dx * dx + dy * dy <= CLEAR * CLEAR) return null;
        }
      }
    }
    const at = worldToScreen(x, y, z);
    if (coversDoor(at.sx - p.wide, at.sy - p.up, at.sx + p.wide, at.sy)) return null;
    const r = rects.length;
    rects.push([x0, y0, x1, y1]);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const k = propNext.length;
      propNext.push(r, propHead[ty * w + tx]);
      propHead[ty * w + tx] = k;
    }
    const n = next.length, spare = pools[pool];
    const it = spare[n] ?? (spare[n] = { x: 0, y: 0, z: 0, id: -3000000 - n, sprite: null, flipX: false, casts: false, name: '', opts: null, axis: 'x' });
    const look = `${name}|${opts.hue ?? opts.variant ?? opts.kind ?? ''}|${opts.axis ?? ''}|${opts.owner ?? ''}`;
    Object.assign(it, { x, y, z, sprite: null, casts: !p.flat, name, opts: own[look] ?? (own[look] = opts), axis });
    next.push(it);
    return it;
  }

  /** Stands a prop at the side of building b, `along` tiles from that side's middle, `out` tiles off it. */
  function beside(world, b, name, opts, side, along, out = GAP) {
    const p = PROPS[name], front = side === 'F' || side === 'R' ? 1 : -1, axis = side === 'F' || side === 'B' ? 'x' : 'y';
    const x = axis === 'x' ? b.x + along : b.x + front * (b.fw / 2 + out + p.hy);
    const y = axis === 'x' ? b.y + front * (b.fh / 2 + out + p.hy) : b.y + along;
    return place(world, name, LONG.has(name) ? { ...opts, axis } : opts, x, y, axis);
  }

  /** 0 glum, 1 getting by, 2 happy: the mood of the town `owner` lives in. */
  function moodStep(owner) {
    const m = game.systems.village?.ready ? game.systems.village.sim.village(owner)?.town?.mood ?? 0.7 : 0.7;
    return m < 0.5 ? 0 : m < 0.8 ? 1 : 2;
  }

  function dressHouse(world, b, seed) {
    const rival = b.owner === 'rival' ? { owner: 'rival' } : null;
    // A happy home puts out more flowers and pots than a glum one.
    // One with something handsome near it (a garden, a statue, a bathhouse) more still.
    let left = 1 + moodStep(b.owner) + (b.nice ?? 0) + hash32(seed, 0, S_COUNT) % 2;
    if (hash32(seed, 1, S_FENCE) % 3 === 0) {
      // A fenced front garden: two fence lengths along one side or round the front corner, flowers outside.
      const corner = hash32(seed, 2, S_FENCE) & 1, hue = hash32(seed, 3, S_FENCE) % 3;
      let grown = 0;
      for (const [side, along] of corner ? [['F', 0.5], ['R', 0.5]] : [['R', 0.5], ['R', -0.5]]) {
        if (!beside(world, b, 'prop-fence', { ...rival }, side, along)) continue;
        if (beside(world, b, 'prop-flowerbed', { hue }, side, along, GAP + 0.13)) grown++;
      }
      left -= grown;
    }
    // Then its own pick of the rest, from a different place in the list for each house.
    const from = hash32(seed, 4, S_ORDER) % HOME.length, step = [1, 3, 7, 9][hash32(seed, 5, S_ORDER) & 3];
    for (let k = 0; k < HOME.length && left > 0; k++) {
      const pick = HOME[(from + k * step) % HOME.length];
      if (tryAt(world, b, pick, hash32(seed, k, S_LOOK))) left--;
    }
  }

  /** Tries a pick at each of its places in turn, starting at one the hash h gives. */
  function tryAt(world, b, pick, h) {
    for (let j = 0; j < pick.at.length; j++) {
      const [side, along] = pick.at[(h + j) % pick.at.length];
      if (beside(world, b, pick.name, pick.opts(h >>> 8), side, along)) return true;
    }
    return false;
  }

  /** Well and stall on open ground near the town's middle: on the corner four free tiles share. */
  function dressTown(world, owner, houses) {
    const site = owner === 'rival' ? world.sites?.rival : world.sites?.village;
    const mid = site ?? houses[0], cx = Math.round(mid.x), cy = Math.round(mid.y), trimmed = owner === 'rival' ? { owner } : {};
    let first = null;
    for (const [dx, dy] of NEAR) {
      const x = cx + dx, y = cy + dy;
      if (first && Math.hypot(x - first.x, y - first.y) < 2) continue;
      const it = place(world, first ? 'prop-stall' : 'prop-well', trimmed, x, y, 'x');
      if (!it) continue;
      if (first) return;
      first = it;
    }
  }

  /** Works out the whole layout, pausing (yield) between parts so a big town never costs one long tick. */
  function* layOut(world, buildings) {
    pool ^= 1;
    next.length = nextLamps.length = 0;
    readWorld(world, buildings);
    yield;
    const towns = new Map();
    for (const b of buildings) if (isDone(b) && b.type === 'house') towns.has(b.owner) ? towns.get(b.owner).push(b) : towns.set(b.owner, [b]);
    // The shared things first, so a home's own props never take the last open spot in the middle.
    for (const [owner, houses] of towns) if (houses.length >= TOWN_HOUSES) dressTown(world, owner, houses);
    const light = (b, spots, h = 0) => {
      for (let j = 0; j < spots.length; j++) {
        const [side, along] = spots[(h + j) % spots.length];
        const p = PROPS['prop-lamp'], r = LAMP_SPACING;
        // Spacing is checked where the lamp would stand, before it is placed.
        const front = side === 'F' || side === 'R' ? 1 : -1, off = front * (b.fw / 2 + GAP + p.hy);
        const x = b.x + (side === 'F' || side === 'B' ? along : off), y = b.y + (side === 'F' || side === 'B' ? off : along);
        if (b.type === 'house' && nextLamps.some((l) => (l.x - x) ** 2 + (l.y - y) ** 2 < r * r)) continue;
        const it = beside(world, b, 'prop-lamp', b.owner === 'rival' ? { owner: 'rival' } : {}, side, along);
        if (it) { nextLamps.push({ x: it.x, y: it.y, z: it.z, h: LAMP_FLAME }); return true; }
      }
      return false;
    };
    for (const b of buildings) {
      if (!isDone(b) || b.type !== 'temple') continue;
      for (const spot of TEMPLE_LAMPS) light(b, [spot]);
      TEMPLE_BEDS.forEach(([side, along], k) => beside(world, b, 'prop-flowerbed', { hue: k % 3 }, side, along));
    }
    for (const houses of towns.values()) {
      let lit = 0;
      houses.forEach((b, k) => { if (lit * HOUSES_PER_LAMP <= k && light(b, LAMP_SPOTS, hash32(b.id, 0, S_LAMP))) lit++; });
    }
    yield;
    let n = 0;
    for (const b of buildings) {
      if (!isDone(b)) continue;
      if (++n % PER_TICK === 0) yield;
      const seed = hash32(b.id, b.tx * 1024 + b.ty, 0) | 0;
      if (b.type === 'house') dressHouse(world, b, seed);
      else if (b.type === 'store') STORE.forEach((pick, k) => tryAt(world, b, pick, hash32(seed, k, S_LOOK)));
    }
    items.length = lampList.length = 0;
    for (const it of next) items.push(it);
    for (const l of nextLamps) lampList.push(l);
  }

  return {
    /** The props standing now: draw items { x, y, z, id, sprite, flipX, casts } with their name, opts and axis. */
    items,
    /** Every lamp post: { x, y, z, h }, h px from the ground to its flame. Empty again after a change of map. */
    lamps: () => (game.world.height === mapHeight ? [...lampList, ...wild.lamps(), ...(game.systems.village?.sim?.trims?.lamps() ?? [])].filter((l) => !game.systems.rival?.snuffed(l.x, l.y)) : []),
    wild, life, motes,
    /** Something heavy came by at (x, y) with speed (vx, vy): the loose props within r go flying. How many. */
    knock(x, y, r, vx, vy) {
      let n = 0;
      for (const it of items) {
        if (!LOOSE.has(it.name) || Math.abs(it.x - x) > r + 0.3 || Math.abs(it.y - y) > r + 0.3 || broken.has(spotOf(it))) continue;
        broken.set(spotOf(it), clock + MENDED);
        const k = 0.3 + ((n * 7) % 5) * 0.07, side = n & 1 ? 1.6 : -1.6;
        flung.push({ x: it.x, y: it.y, z: it.z, z0: it.z, vx: vx * k + side, vy: vy * k - side, vz: 7 + ((n * 3) % 4), t: 0, a: 0, w: (n & 1 ? -1 : 1) * (9 + ((n * 5) % 6)), still: it.sprite ?? (it.sprite = getSprite(it.name, it.opts)), flipX: it.flipX, item: { id: flungId-- } });
        n++;
      }
      return n;
    },
    clear() { broken.clear(); flung = []; items.length = lampList.length = 0; mapHeight = null; job = null; wait = 0; wild.clear(); life.clear(); motes.clear(); },
    /** Once per sim tick. Lays the props out afresh when the buildings changed, looked at once a
     * second: at once on a new map, else over a few ticks while the old layout stays up. */
    update(dt = 1 / 30) {
      clock += dt;
      for (const [k, t] of broken) if (clock > t) broken.delete(k);
      for (const f of flung) {
        f.t += dt;
        if (f.rest) continue;
        f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.vz -= 34 * dt; f.a += f.w * dt;
        const g = game.world.heightAt(f.x, f.y);
        if (f.z <= g && f.vz < 0) { f.z = g; f.vx *= 0.5; f.vy *= 0.5; f.w *= 0.5; if (f.vz > -5) f.rest = f.t; else f.vz *= -0.35; }
      }
      flung = flung.filter((f) => !(f.rest && f.t > f.rest + 5));
      wild.update(dt);
      life.update(dt);
      motes.update(dt);
      const { world } = game, moved = world.height !== mapHeight;
      if (job && !moved) { if (job.next().done) job = null; return; }
      if (!moved && --wait > 0) return;
      wait = CHECK_TICKS;
      const buildings = world.query({ kind: 'building' }), s = signatureOf(buildings, liveRocks(world));
      if (!moved && s === signature) return;
      mapHeight = world.height;
      signature = s;
      job = layOut(world, buildings);
      if (moved) { while (!job.next().done); job = null; }
    },
    /** Adds the props near the view to the draw list, and to ctx.outside those that only throw a shadow
     * into it. */
    draw(ctx) {
      if (game.world.height !== mapHeight) return;
      const { alpha } = game.motion;
      wild.draw(ctx);
      life.draw(ctx, alpha);
      motes.draw(ctx, alpha);
      const m = ctx.margin;
      for (const f of flung) {
        const s = turnSprite(f.still, Math.round(f.a / ROT_STEP)), gone = f.rest ? Math.max(0, Math.ceil((f.t - f.rest - 4) * 4)) : 0;
        Object.assign(f.item, { x: f.x, y: f.y, z: f.z, flipX: f.flipX, sprite: gone ? dissolveSprite(s, gone) : s });
        ctx.list.push(f.item);
      }
      for (const it of items) {
        if (broken.size && broken.has(spotOf(it))) continue;
        const vx = (it.x - it.y) * 16 - ctx.camX, vy = (it.x + it.y - it.z) * 8 - ctx.camY;
        if (vx < -VIEW_PAD - m.left || vx > ctx.w + VIEW_PAD + m.right || vy < -VIEW_PAD - m.top || vy > ctx.h + VIEW_PAD) continue;
        if (!it.sprite) it.sprite = getSprite(it.name, it.opts);
        if (vx >= -VIEW_PAD && vx <= ctx.w + VIEW_PAD && vy >= -VIEW_PAD) ctx.list.push(it);
        else if (it.casts) ctx.outside.push(it);
      }
    },
  };
}

/** Props drawn along a wall take the axis they run along; the rest look the same either way. */
const LONG = new Set(['prop-flowerbed', 'prop-fence', 'prop-cart', 'prop-laundry', 'prop-bench']);

/** Props that would stand in the way on a street. */
const BULKY = new Set(['prop-well', 'prop-stall', 'prop-cart', 'prop-hay']);

/** Tile offsets within TOWN_REACH, nearest first (ties: row, then column). */
const NEAR = [];
for (let y = -TOWN_REACH; y <= TOWN_REACH; y++) for (let x = -TOWN_REACH; x <= TOWN_REACH; x++) if (x * x + y * y <= TOWN_REACH * TOWN_REACH) NEAR.push([x, y]);
NEAR.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2 || a[1] - b[1] || a[0] - b[0]);
