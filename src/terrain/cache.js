// Static terrain, pre-rendered once per map into a palette-index buffer that covers the whole map
// in world pixels. The terrain pass copies the visible window of it through the LUT every frame.
//
// Each tile is a 32 x 16 top diamond at its surface height plus the side faces that show where a
// front neighbor is lower: the left face toward (tx, ty + 1), the right face toward (tx + 1, ty).
// Water tiles sit flat at sea level (a lake above it at its own height), shaded by distance to land.
// Tiles are drawn back to front (ascending tx + ty), so nearer, higher tiles cover what they hide.
//
// A drop of one step is drawn as a grass bank, a drop of several as a rock cliff. The colour of grass
// follows world.cover (COVER in src/world/island.js): meadow, woodland floor, flowers and so on, with
// wandering edges between them. Past the map's edge the open sea goes on.
//
// Deterministic: hash noise only (src/terrain/noise.js), no Math.random, no shared state.

import { idx } from '../art/palette.js';
import { hash32, hash01, valueNoise, fbm } from './noise.js';
import { COVER } from '../world/island.js';

export const GROUND = Object.freeze({ DEEP: 0, SHALLOW: 1, SAND: 2, GRASS: 3, DIRT: 4, ROCK: 5, BRIDGE: 6, KEPT: 7 });
/** Pixel kinds in the optional owner map. */
export const PART = Object.freeze({ TOP: 1, LEFT: 2, RIGHT: 3 });

const ramp = (name) => Array.from({ length: 8 }, (_, s) => idx(name, s));
const GRASS = ramp('grass'), DIRT = ramp('dirt'), SAND = ramp('sand'), ROCK = ramp('rock');
const WATER = ramp('water'), MOSS = ramp('moss'), LEAF = ramp('foliage'), GRAIN = ramp('grain'), PLANK = ramp('thatch');
const PINK = ramp('heart'), WHITE = ramp('plaster'), BLUE = ramp('cloth-player'), RED = ramp('tile');
/** Palette index range of the water ramp: the pass animates these pixels. */
export const WATER_LO = WATER[0], WATER_HI = WATER[7];
/** The grass ramp, which the pass ripples in the wind, and the grain ramp with it. */
export const GRASS_LO = GRASS[0], GRAIN_LO = GRAIN[0];
/** Falling water and the churn at its foot: past the palette's last ramp, so no sprite can hold them.
 * The pass draws them from the water ramp, moving. */
export const FALLING = 250, CHURN = 251;

const isWater = (g) => g === GROUND.DEEP || g === GROUND.SHALLOW;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Noise salts.
const S_PATCH = 101, S_FINE = 131, S_BLEND = 151, S_TUFT = 171, S_PEBBLE = 181, S_GRAIN = 191;
const S_CRACK = 211, S_MOSS = 223, S_STRATA = 239, S_JOINT = 251, S_LIP = 263;
const S_DEPTH = 283, S_FOAM = 293, S_SHADE = 307, S_WARP = 311, S_BLOOM = 331, S_BLADE = 347, S_BAR = 359;

/** Surface height per tile: water lies flat at sea level, land at its own height. */
export function surfaceHeights(world) {
  const n = world.w * world.h, out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = isWater(world.ground[i]) ? Math.max(world.height[i], world.seaLevel) : world.height[i];
  return out;
}

/** Chebyshev distance in tiles from every tile to the nearest land tile (0 on land; 99 with no land). */
function distanceToLand(world) {
  const { w, h, ground } = world, n = w * h;
  const d = new Int16Array(n).fill(-1), queue = new Int32Array(n);
  let qn = 0;
  for (let i = 0; i < n; i++) if (!isWater(ground[i])) { d[i] = 0; queue[qn++] = i; }
  for (let q = 0; q < qn; q++) {
    const i = queue[q], x = i % w, y = (i - x) / w;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = x + ox, ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (d[j] < 0) { d[j] = d[i] + 1; queue[qn++] = j; }
    }
  }
  for (let i = 0; i < n; i++) if (d[i] < 0) d[i] = 99;
  return d;
}

/** What painting any part of the cache needs from the world's current map, worked out once. */
function prepare(world) {
  const MW = world.w, MH = world.h, N = MW * MH;
  const surf = surfaceHeights(world);
  let maxS = 0;
  for (let i = 0; i < surf.length; i++) if (surf[i] > maxS) maxS = surf[i];
  // Ground as drawn: under a landmark it is what lies round it.
  const G = world.ground.slice();
  for (let i = 0; i < N; i++) if (G[i] === GROUND.KEPT) {
    let r = 1;
    while (r < 4 && !(world.ground[i - r] >= 2 && world.ground[i - r] <= 4)) r++;
    G[i] = r < 4 ? world.ground[i - r] : GROUND.GRASS;
  }
  // mixed: tiles near a border between two covers, the only ones whose pixels look it up one by one.
  const cover = world.cover ?? new Uint8Array(N), mixed = new Uint8Array(N);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const i = y * MW + x;
    for (let oy = -2; oy <= 2 && !mixed[i]; oy++) for (let ox = -2; ox <= 2; ox++) {
      const nx = x + ox, ny = y + oy;
      if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && cover[ny * MW + nx] !== cover[i]) { mixed[i] = 1; break; }
    }
  }
  return {
    MW, MH, H: world.height, ground: world.ground, G, blooming: world.sky !== 'snow', cover, mixed, surf, maxS, dist: distanceToLand(world),
    ox: -MH * 16, oy: -maxS * 8, cw: (MW + MH) * 16, ch: (MW + MH) * 8 + maxS * 8,
  };
}

/**
 * Builds the cache for the world's current map.
 * Returns { data: Uint8Array(w*h) of palette indices (0 = nothing), w, h, ox, oy, mapW, mapH,
 *   surf, height, ground, owner? }. (ox, oy) is the world pixel of data[0]. `height` and
 * `ground` are the world arrays the cache was built from (identity marks the map version).
 * opts.owner = true also fills `owner`: Int32Array, per pixel (tileIndex + 1) * 4 + PART (final
 * pixels), and `faces`: Int32Array(w*h*2), side-face pixels each tile wrote [left, right] (before
 * nearer tiles cover any of them). Checks use both; the game draws from createTerrainChunks, whose
 * chunks hold the same bytes.
 */
export function buildTerrainCache(world, { owner: wantOwner = false } = {}) {
  const P = prepare(world), { cw, ch } = P;
  const data = new Uint8Array(cw * ch);
  const owner = wantOwner ? new Int32Array(cw * ch) : null;
  const faces = wantOwner ? new Int32Array(P.MW * P.MH * 2) : null;
  paintRegion(P, data, 0, 0, cw, ch, owner, faces);
  return { data, w: cw, h: ch, ox: P.ox, oy: P.oy, mapW: P.MW, mapH: P.MH, surf: P.surf, height: P.H, ground: P.ground, owner, faces };
}

/** Cache px per chunk side. A chunk paints in about a millisecond; a 640 x 360 view spans about 24. */
export const CHUNK = 128;
/** Chunks kept painted at least (16 KB each); the least recently drawn go first. The pass raises the
 * count (keep) to twice what a view and its prefetch ring touch, so a very large view never evicts
 * chunks it is still drawing. */
const CHUNKS_KEPT = 256;

/**
 * The cache in CHUNK x CHUNK pieces, painted on first use (step 2 of docs/gameplay-spec.md: the
 * 192 x 192 island's whole cache took 0.6 s and 20 MB to build at load). Same fields as
 * buildTerrainCache except `data`; chunk(ci, cj) returns the Uint8Array(CHUNK * CHUNK) for cache
 * pixels [ci * CHUNK, +CHUNK) x [cj * CHUNK, +CHUNK), byte for byte what buildTerrainCache holds
 * there (0 past the cache's edge), and at(x, y) one pixel. has(ci, cj) tells whether a chunk is
 * painted; `built` counts chunks painted, `paintMs` their time.
 */
export function createTerrainChunks(world) {
  const P = prepare(world);
  const cols = Math.ceil(P.cw / CHUNK), rows = Math.ceil(P.ch / CHUNK);
  const kept = new Map(); // ci + cj * cols -> chunk, least recently used first
  const c = {
    w: P.cw, h: P.ch, ox: P.ox, oy: P.oy, mapW: P.MW, mapH: P.MH, surf: P.surf, height: P.H, ground: P.ground,
    cols, rows, built: 0, paintMs: 0, keep: CHUNKS_KEPT,
    has(ci, cj) { return kept.has(ci + cj * cols); },
    /** The palette index at cache pixel (x, y) (0 outside the cache), painting its chunk if need be. */
    at(x, y) {
      if (x < 0 || y < 0 || x >= P.cw || y >= P.ch) return 0;
      return c.chunk(Math.floor(x / CHUNK), Math.floor(y / CHUNK))[(y % CHUNK) * CHUNK + (x % CHUNK)];
    },
    chunk(ci, cj) {
      const key = ci + cj * cols;
      let d = kept.get(key);
      if (d) { kept.delete(key); kept.set(key, d); return d; }
      const t0 = performance.now();
      d = new Uint8Array(CHUNK * CHUNK);
      paintRegion(P, d, ci * CHUNK, cj * CHUNK, CHUNK, CHUNK, null, null);
      c.paintMs += performance.now() - t0;
      c.built++;
      kept.set(key, d);
      if (kept.size > c.keep) kept.delete(kept.keys().next().value);
      return d;
    },
  };
  return c;
}

/**
 * Paints every tile that reaches cache pixels [rx0, rx0 + rw) x [ry0, ry0 + rh) into `out`
 * (out[(y - ry0) * rw + (x - rx0)]), in the cache's painter order: tiles back to front (ascending
 * tx + ty, then tx), nearer and higher tiles over what they hide. Pixels are worked out from their
 * cache coordinates alone, so any region holds the bytes the whole cache holds there. owner and
 * faces (whole-cache builds only) as in buildTerrainCache.
 */
function paintRegion(P, out, rx0, ry0, rw, rh, owner, faces) {
  const { MW, MH, G, cover, mixed, surf, maxS, dist, ox, oy } = P;
  const rx1 = rx0 + rw, ry1 = ry0 + rh;
  out.fill(WATER[0]); // open sea past the map
  blooming = P.blooming;
  const map = { w: MW, h: MH, ground: G, surf };
  const inMap = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH;
  const at = (x, y) => (inMap(x, y) ? y * MW + x : -1);
  const distAt = (x, y) => dist[clamp(y, 0, MH - 1) * MW + clamp(x, 0, MW - 1)];
  distAt.w = MW - 1;
  distAt.h = MH - 1;
  /** Cover at a ground-plane point: the tile found a noisy step away, so borders wander. */
  const coverAt = (gx, gy) => {
    const fine = valueNoise(gx, gy, 5, S_WARP + 2) - 0.5;
    const x = gx / 16 + 2.4 * (valueNoise(gx, gy, 24, S_WARP) - 0.5) + 0.7 * fine;
    const y = gy / 16 + 2.4 * (valueNoise(gx, gy, 24, S_WARP + 1) - 0.5) - 0.7 * fine;
    return cover[clamp(Math.floor(y), 0, MH - 1) * MW + clamp(Math.floor(x), 0, MW - 1)];
  };
  // A tile on diagonal s = tx + ty spans rows s*8 - S*8 - oy .. s*8 - oy + 15 at most (its side
  // faces drop no lower than height 0) and columns d*16 - ox - 16 .. d*16 - ox + 15 for d = tx - ty.
  const s0 = Math.max(0, Math.ceil((ry0 - 15 + oy) / 8)), s1 = Math.min(MW + MH - 2, Math.floor((ry1 - 1 + oy) / 8) + maxS);
  const d0 = Math.ceil((rx0 - 15 + ox) / 16), d1 = Math.floor((rx1 + 15 + ox) / 16);

  for (let s = s0; s <= s1; s++) {
    const t0 = Math.max(0, s - MH + 1, Math.ceil((s + d0) / 2)), t1 = Math.min(s, MW - 1, Math.floor((s + d1) / 2));
    for (let tx = t0; tx <= t1; tx++) {
      const ty = s - tx, i = ty * MW + tx, S = surf[i], g0 = G[i];
      const cx = (tx - ty) * 16 - ox, cy = (tx + ty) * 8 - S * 8 - oy;
      // Neighbors: back-left (tx-1), back-right (ty-1), front-left (ty+1), front-right (tx+1).
      const nBL = at(tx - 1, ty), nBR = at(tx, ty - 1), nFL = at(tx, ty + 1), nFR = at(tx + 1, ty);
      const sBL = nBL >= 0 ? surf[nBL] : S, sBR = nBR >= 0 ? surf[nBR] : S;
      const dropL = nFL >= 0 ? S - surf[nFL] : 0, dropR = nFR >= 0 ? S - surf[nFR] : 0;
      if (cy > ry1 - 1 || cy + 15 + Math.max(dropL, dropR, 0) * 8 < ry0) continue;
      const water = isWater(g0), own = cover[i], mix = mixed[i];
      // Land neighbors (8-way) for foam and wet sand: [index, kind, cu, cv]; kind 0 = edge u, 1 = edge v, 2 = corner.
      const shore = [];
      for (let oy2 = -1; oy2 <= 1; oy2++) for (let ox2 = -1; ox2 <= 1; ox2++) {
        if (!ox2 && !oy2) continue;
        const j = at(tx + ox2, ty + oy2);
        if (j < 0 || isWater(G[j]) === water) continue;
        shore.push([ox2, oy2]);
      }

      for (let c = 0; c < 32; c++) {
        // Rows whose pixel centers lie inside the diamond: k above and k below the center line,
        // so neighboring diamonds tile with no gap or overlap (same rule as sprite.js isoDiamond).
        const x = cx - 16 + c, k = c < 16 ? (c + 1) >> 1 : (32 - c) >> 1;
        if (x < rx0 || x >= rx1) continue;
        const yTop = cy + 8 - k, yBot = cy + 7 + k;
        for (let y = Math.max(yTop, ry0), yEnd = Math.min(yBot, ry1 - 1); y <= yEnd; y++) {
          // Pixel center -> position on this tile (u along +x, v along +y), in [0, 1].
          const wsx = x + ox + 0.5, wsy = y + oy + 0.5 + S * 8;
          const d16 = wsx / 16, s8 = wsy / 8;
          const u = (s8 + d16) / 2 - tx, v = (s8 - d16) / 2 - ty;
          const gx = (tx + u) * 16, gy = (ty + v) * 16; // ground-plane coordinates, 16 per tile
          let e = 9; // distance to the nearest tile of the other kind (land vs water), in tiles
          for (const [ax, ay] of shore) {
            const du = ax < 0 ? u : ax > 0 ? 1 - u : 0, dv = ay < 0 ? v : ay > 0 ? 1 - v : 0;
            const dd = ax && ay ? Math.sqrt(du * du + dv * dv) : ax ? du : dv;
            if (dd < e) e = dd;
          }
          let col;
          if (water) col = waterTop(gx, gy, tx + u - 0.5, ty + v - 0.5, e, distAt);
          else if (g0 === GROUND.BRIDGE) col = nBR >= 0 && isWater(G[nBR]) || isWater(G[nFL]) ? bridgeTop(v, u, isWater(G[nFL]), nBR >= 0 && isWater(G[nBR])) : bridgeTop(u, v, isWater(G[nFR]), nBL >= 0 && isWater(G[nBL]));
          else {
            const g = blendGround(map, g0, u, v, gx, gy, S, tx, ty);
            col = landTop(g, x, y, gx, gy, g === GROUND.GRASS ? (mix ? coverAt(gx, gy) : own) : 0);
            const k = rampShift(col);
            let shift = 0;
            // Shade at the foot of higher ground: wide on the light side (back-left), thin on the back-right.
            if (sBL > S + 1 && u < 0.2 + 0.16 * valueNoise(gx, gy, 5, S_SHADE)) shift -= u < 0.1 ? 2 : 1;
            else if (sBL > S && u < 0.05) shift--;
            else if (sBR > S && v < (sBR > S + 1 ? 0.1 : 0.04)) shift--;
            // Rim light on the lip above a lit (left) face.
            if (y === yBot && c < 16 && dropL > 0) shift++;
            else if (y === yBot && c >= 16 && dropR === 1) shift--;
            if (shift) col = k.base + clamp(k.shade + shift, 1, 7);
          }
          const o = (y - ry0) * rw + x - rx0;
          out[o] = col;
          if (owner) owner[o] = (i + 1) * 4 + PART.TOP;
        }
        // Side face below this column when the front neighbor on that side is lower.
        const left = c < 16, drop = left ? dropL : dropR;
        if (drop <= 0) continue;
        const nIdx = left ? nFL : nFR, frontWater = isWater(G[nIdx]);
        const depth = drop * 8;
        for (let d = Math.max(1, ry0 - yBot), dEnd = Math.min(depth, ry1 - 1 - yBot); d <= dEnd; d++) {
          const y = yBot + d, o = (y - ry0) * rw + x - rx0;
          out[o] = facePixel(g0, left, x, d, depth, S * 8 - d, i, frontWater, own);
          if (owner) { owner[o] = (i + 1) * 4 + (left ? PART.LEFT : PART.RIGHT); faces[i * 2 + (left ? 0 : 1)]++; }
        }
      }
    }
  }
}

function rampShift(col) {
  const shade = (col - 1) % 8;
  return { base: col - shade, shade };
}

/**
 * Ground under a top pixel. Where two land grounds meet on level tiles the border wanders: one
 * displaced boundary per edge (noise sampled on the ground plane, so both tiles agree on it).
 */
function blendGround(map, g, u, v, gx, gy, S, tx, ty) {
  // Edge distances and neighbor offsets: u=0 (tx-1), u=1 (tx+1), v=0 (ty-1), v=1 (ty+1).
  let best = g, bestD = 1;
  for (let k = 0; k < 4; k++) {
    const nx = tx + (k === 0 ? -1 : k === 1 ? 1 : 0), ny = ty + (k === 2 ? -1 : k === 3 ? 1 : 0);
    if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
    const j = ny * map.w + nx, gn = map.ground[j];
    if (gn === g || isWater(gn) || map.surf[j] !== S) continue;
    const d = k === 0 ? u : k === 1 ? 1 - u : k === 2 ? v : 1 - v;
    const off = (valueNoise(gx, gy, 7, S_BLEND) - 0.5) * 0.9; // > 0: the lower ground id spreads
    const reach = g > gn ? off : -off;
    if (d < reach && d < bestD) { best = gn; bestD = d; }
  }
  return best;
}

const BLOOMS = [[PINK[7], PINK[5]], [WHITE[7], GRAIN[5]], [GRAIN[6], GRAIN[4]], [BLUE[6], BLUE[4]], [RED[5], RED[4]]];

/** A flower at screen pixel (x, y), or 0: one to a 6 x 4 px cell, `share` of the cells (of 256) in
 * bloom, each drift of a colour or two. `only`: palette pairs to draw from. */
let blooming = true; // false on an island under snow
function flowerAt(x, y, gx, gy, share, only = BLOOMS) {
  if (!blooming) return 0;
  const cx = Math.floor(x / 6), cy = Math.floor(y / 4), h = hash32(cx, cy, S_BLOOM);
  if ((h & 255) >= share) return 0;
  const px = x - cx * 6 - ((h >>> 8) & 3), py = y - cy * 4 - ((h >>> 10) & 1);
  if (py < 0 || py > 2 || px < 0 || px > 1) return 0;
  if (py === 2) return px === 0 ? GRASS[2] : 0;
  const drift = Math.floor(valueNoise(gx, gy, 48, S_BLOOM + 1) * only.length * 1.8) + ((h >>> 12) & 7 ? 0 : 1);
  return only[drift % only.length][px === 0 && py === 0 ? 0 : 1];
}

/** Grass by what grows there. b: slow patches of light and dark, the same everywhere. */
function grassTop(x, y, gx, gy, cover) {
  const b = 0.75 * valueNoise(gx, gy, 72, S_PATCH) + 0.25 * valueNoise(gx, gy, 16, S_FINE);
  // Sparse tufts: a lit blade with its shadow under it.
  const T = (px, py) => (hash32(px, py, S_TUFT) & 4095) < 6;
  if (cover === COVER.WOOD) {
    const r = hash32(x, y, S_BLADE) & 1023;
    if (r < 9) return r < 4 ? DIRT[4] : GRAIN[4]; // fallen leaves
    const t = 0.5 * b + 0.5 * valueNoise(gx, gy, 9, S_FINE + 9);
    return t < 0.42 ? LEAF[3] : t < 0.6 ? LEAF[4] : GRASS[3];
  }
  if (cover === COVER.GOLD) { // tall ripe grass in upright strokes
    const r = hash32(x, y >> 2, S_BLADE) & 15, t = b + (r < 4 ? -0.16 : r > 12 ? 0.16 : 0);
    if (r === 9 && (y & 3) === 0) return GRAIN[6];
    return t < 0.24 ? GRAIN[3] : t < 0.52 ? GRAIN[4] : GRAIN[5];
  }
  if (T(x, y) || T(x - 1, y - 1) || T(x + 1, y - 1)) return cover === COVER.DRY ? GRAIN[3] : GRASS[2];
  if (T(x, y + 1)) return cover === COVER.DRY ? GRAIN[6] : GRASS[6];
  if (cover === COVER.DRY) {
    const f = flowerAt(x, y, gx, gy, 5, [BLOOMS[1], BLOOMS[4]]);
    if (f) return f;
    const t = 0.55 * b + 0.45 * valueNoise(gx, gy, 20, S_FINE + 3);
    return t < 0.36 ? GRASS[4] : t < 0.5 ? GRASS[5] : t < 0.76 ? GRAIN[5] : GRAIN[6];
  }
  if (cover === COVER.HEATH) {
    const t = 0.5 * b + 0.5 * valueNoise(gx, gy, 12, S_FINE + 5);
    if (t > 0.5 && (hash32(x >> 1, y, S_BLADE) & 15) < 3) return PINK[t > 0.6 ? 5 : 4]; // heather
    return t < 0.4 ? GRASS[3] : t < 0.62 ? MOSS[5] : MOSS[4];
  }
  if (cover === COVER.LUSH) {
    const f = flowerAt(x, y, gx, gy, 12, [BLOOMS[1], BLOOMS[2]]);
    return f || (b < 0.4 ? LEAF[4] : b < 0.66 ? GRASS[3] : GRASS[4]);
  }
  const f = cover === COVER.FLOWERS ? flowerAt(x, y, gx, gy, 14 + 170 * clamp(valueNoise(gx, gy, 26, S_BLOOM + 2) * 5 - 2.2, 0, 1))
    : flowerAt(x, y, gx, gy, 3);
  return f || GRASS[b < 0.34 ? 3 : b < 0.6 ? 4 : 5];
}

function landTop(g, x, y, gx, gy, cover) {
  if (g === GROUND.GRASS) return grassTop(x, y, gx, gy, cover);
  const t = 0.6 * valueNoise(gx, gy, 22, S_PATCH + g) + 0.4 * valueNoise(gx, gy, 7, S_FINE + g);
  if (g === GROUND.DIRT) {
    const P = (px, py) => (hash32(px, py, S_PEBBLE) & 4095) < 3;
    if (P(x, y)) return ROCK[6];
    if (P(x - 1, y)) return ROCK[4];
    if (P(x, y - 1) || P(x - 1, y - 1)) return DIRT[2];
    return DIRT[t < 0.5 ? 4 : 5];
  }
  if (g === GROUND.SAND) {
    const r = hash32(x, y, S_GRAIN) & 1023;
    if (r < 3) return r ? SAND[3] : WHITE[7]; // grains and a shell
    if (y % 5 === 0 && valueNoise(x, y * 4, 11, S_GRAIN) > 0.68) return SAND[4]; // wind ripples
    return SAND[t < 0.38 ? 4 : t < 0.76 ? 5 : 6];
  }
  // Rock top: weathered slate with winding cracks and moss in the hollows.
  const crack = Math.abs(valueNoise(gx, gy, 11, S_CRACK) - 0.5);
  if (crack < 0.022) return ROCK[2];
  if (crack < 0.04 && (x + y) & 1) return ROCK[3];
  const m = valueNoise(gx, gy, 13, S_MOSS);
  if (m > 0.7) return MOSS[m > 0.8 ? 3 : 4];
  return ROCK[t < 0.38 ? 4 : t < 0.62 ? 5 : 6];
}

/** Water surface: depth bands from the distance to land, foam rings at the shore. */
function waterTop(gx, gy, fx, fy, e, distAt) {
  // Bilinear distance to land between tile centers, with a little wobble.
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  const top = distAt(x0, y0) * (1 - ax) + distAt(x0 + 1, y0) * ax;
  const bot = distAt(x0, y0 + 1) * (1 - ax) + distAt(x0 + 1, y0 + 1) * ax;
  const far = top * (1 - ay) + bot * ay;
  // Close in the bands hug the shore; further out they swell into shoals.
  const edge = Math.min(fx, fy, distAt.w - fx, distAt.h - fy); // deep again before the map's edge, where the open sea takes over
  const D = Math.max(0, 13 - edge * 1.1) + far + (valueNoise(gx, gy, 12, S_DEPTH) - 0.5) * 0.9 + (valueNoise(gx, gy, 110, S_BAR) - 0.5) * clamp(far - 1.5, 0, 6);
  const fn = valueNoise(gx, gy, 5, S_FOAM);
  if (e < 0.08 + 0.12 * fn) return WATER[7];
  if (e < 0.2 + 0.1 * fn) return WATER[6];
  if (e > 0.4 && e < 0.5 && fn > 0.35) return WATER[6];
  return WATER[D < 1.3 ? 5 : D < 2.3 ? 4 : D < 3.8 ? 3 : D < 6.4 ? 2 : D < 11 ? 1 : 0];
}

/** Planks across the road's way (u across it, v along it), a beam along each side that is open to the water. */
function bridgeTop(u, v, openR, openL) {
  if ((openL && u < 0.12) || (openR && u > 0.88)) return PLANK[openL && u < 0.12 ? 6 : 3];
  const k = v * 4, board = Math.floor(k), t = k - board;
  if (t > 0.8) return PLANK[2];
  return PLANK[(board & 1 ? 5 : 4) + (t < 0.2 ? 1 : 0)];
}

/**
 * Rock cliff face pixel. k = rows below the top edge (0-based), L = face height in px, z = absolute
 * height in px. Strata bands 7 px tall follow world height, bent by slow noise along the face; the
 * top row of each band is a ledge that catches light, the bottom row a crease; joints lean and break
 * at band edges; moss tucks under the ledges on the lit face.
 */
function rockFace(x, z, k, L, left) {
  const b0 = left ? 4 : 2;
  const zq = z + (valueNoise(x, 0, 13, S_STRATA) - 0.5) * 7;
  const band = Math.floor(zq / 7), inBand = zq - band * 7;
  let s = b0 + (hash01(band, 0, S_STRATA + 1) < 0.3 ? -1 : 0);
  if (inBand >= 6) s += 1; // ledge
  else if (inBand < 1 && hash01(x >> 1, band, S_STRATA + 2) < 0.75) s -= 1; // crease
  const wb = fbm(x, z * 2, 9, S_STRATA + 3); // weathering blotches
  if (wb > 0.68) s += 1;
  else if (wb < 0.28) s -= 1;
  // Joints: a few per band, offset per band and leaning by one px every 3 rows.
  const j = x + ((hash01(band, 1, S_JOINT) * 23) | 0) + Math.floor(inBand / 3) * (hash01(band, 2, S_JOINT) < 0.5 ? 1 : -1);
  const seg = Math.floor(j / 11), pos = j - seg * 11;
  const jx = 3 + ((hash01(seg, band, S_JOINT + 1) * 6) | 0);
  if (hash01(seg, band, S_JOINT + 2) < 0.55) {
    if (pos === jx) s = b0 - 2;
    else if (pos === jx - 1 && left) s += 1; // lit edge of the joint
  }
  if (left && inBand >= 5.5 && hash01(x, band, S_MOSS) < 0.18) return MOSS[3];
  if (k > 20) s -= 1; // tall faces darken toward the foot
  if (k >= L - 2) s -= 1; // contact shade
  return ROCK[clamp(s, 1, 7)];
}

/** A single step down: the turf runs over it, so it reads as a slope and not as a wall. */
function bankPixel(g, left, x, d, cover) {
  const R = g === GROUND.DIRT ? DIRT : cover === COVER.GOLD || cover === COVER.DRY ? GRAIN : cover === COVER.WOOD ? LEAF : GRASS;
  const blade = hash32(x, d >> 1, S_BLADE) & 7;
  let s = left ? (d <= 2 ? 5 : 4) : d <= 2 ? 3 : 2;
  if (blade === 0) s++;
  else if (blade === 1 || d >= 7) s--;
  return R[clamp(s, 1, 6)];
}

/**
 * One side-face pixel. d = rows below the top edge (1..depth), z = absolute height in px of the
 * point, so strata line up across neighboring tiles. Left faces take the light, right faces less.
 */
function facePixel(g, left, x, d, depth, z, tile, frontWater, cover) {
  if (isWater(g)) return depth - d < 5 + (hash32(x >> 1, 0, S_FOAM) & 3) ? CHURN : FALLING;
  if (g === GROUND.BRIDGE) return d <= 3 ? PLANK[left ? 5 - d : 4 - d] : x % 9 < 2 ? PLANK[left ? 2 : 1] : WATER[1];
  if (g === GROUND.ROCK) {
    // Moss hanging over the top edge on about half the columns, one or two rows deep.
    if (d <= 1 + (hash01(x, 0, S_LIP) < 0.3 ? 1 : 0) && hash01(x >> 1, 1, S_LIP) < 0.5) return MOSS[left ? 3 : 2];
    return rockFace(x, z, d - 1, depth, left);
  }
  if (depth <= 8 && g !== GROUND.SAND) return bankPixel(g, left, x, d, cover);
  if (g === GROUND.GRASS || g === GROUND.DIRT) {
    if (g === GROUND.GRASS) {
      // Turf hangs over the edge in ragged tongues.
      const lip = 2 + (hash32(x >> 1, 5, S_LIP) & 1) + Math.floor(valueNoise(x, 0, 6, S_LIP) * 5);
      if (d <= lip) return (cover === COVER.DRY ? GRAIN : cover === COVER.WOOD ? LEAF : GRASS)[left ? (d === 1 ? 5 : d === lip ? 2 : 4) : d === lip ? 1 : 2];
    } else if (d === 1) return DIRT[left ? 5 : 3];
    return rockFace(x, z, d - 1, depth, left);
  }
  // Sand bank: darker and wet near the water line.
  let s = left ? 4 : 3;
  if (d === 1) s = left ? 5 : 4;
  if (frontWater && d > depth - 3) s -= 2;
  return SAND[clamp(s, 1, 7)];
}

