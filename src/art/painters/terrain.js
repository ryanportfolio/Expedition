// Terrain painters: trees (nine species, five growth stages, four shapes each), stumps and boulders
// (plain, or ore rocks streaked with rust-red veins).
// Pure and deterministic; light from the top-left; anchors on the ground contact point (trunk
// base, stump base, boulder base center), which is the bottom outline row.

import { idx } from '../palette.js';
import { createSprite, ellipse, line, outline, polygon, px, get, rect, sphereShade, stamp, trim } from '../sprite.js';

const F = (s) => idx('foliage', s);
const BARK = (s) => idx('bark', s);
const B = BARK;
const R = (s) => idx('rock', s);
const M = (s) => idx('moss', s);
const O = (s) => idx('clay', s);

/** Small integer hash for deterministic per-sprite variation. */
export function hash(a, b) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

const quantGrowth = (g) => {
  const n = Number.isFinite(g) ? g : 1;
  return Math.round(Math.max(0, Math.min(1, n)) * 4) / 4;
};

/** Trunk with root flare: (cx, top..base), width 1-3 px, lit on the left. */
function trunk(s, cx, top, base, w, B = BARK) {
  const x0 = cx - (w >> 1);
  rect(s, x0, top, w, base - top + 1, B(3));
  line(s, x0, top, x0, base, B(5));
  if (w >= 2) line(s, x0 + w - 1, top, x0 + w - 1, base, B(2));
  if (w >= 3) for (let y = top + 1; y <= base; y += 3) px(s, x0 + 1, y, B(4)); // bark grain
  if (w >= 2) { px(s, x0 - 1, base, B(4)); px(s, x0 + w, base, B(2)); } // roots
}

/** One crown lump: a filled ellipse shaded as its own ball, so the crown reads as clumps. */
export function lump(s, cx, cy, rx, ry, hi = 6, ramp = 'foliage', lo = 1) {
  const t = createSprite(s.w, s.h);
  ellipse(t, cx, cy, rx, ry, idx(ramp, 4));
  sphereShade(t, ramp, { lo, hi, cx: cx + 0.5 - rx * 0.15, cy: cy + 0.5 + ry * 0.1, rx: rx + 1, ry: ry + 1 });
  stamp(s, t, 0, 0);
}

/** Underside shadow: crown pixels with no crown below them get the darkest leaf shade. */
export function shadeUnderside(s, ramp) {
  const L = (n) => idx(ramp, n), isCrown = (v) => v >= L(0) && v <= L(7);
  for (let y = s.h - 1; y >= 0; y--) for (let x = 0; x < s.w; x++) {
    const v = get(s, x, y);
    if (isCrown(v) && !isCrown(get(s, x, y + 1))) {
      px(s, x, y, L(1));
      if (isCrown(get(s, x, y - 1)) && get(s, x, y - 1) > L(2)) px(s, x, y - 1, L(2));
    }
  }
}

/** Leaf clusters: lit two-pixel dabs on the bright side of the crown and dark ones on the other, so it
 * reads as foliage and not as a ball. `bloom`: a pixel index sprinkled over it. */
export function leaves(s, ramp, seed, bloom = 0) {
  const L = (n) => idx(ramp, n), src = s.data.slice();
  for (let y = 1; y < s.h - 1; y++) for (let x = 1; x < s.w - 2; x++) {
    const v = src[y * s.w + x], w = src[y * s.w + x + 1];
    if (v < L(2) || v > L(6) || w < L(2) || w > L(7)) continue;
    const r = hash(x * 31 + y, seed);
    if (r < 0.09) { px(s, x, y, v + 1); px(s, x + 1, y, v + 1); px(s, x, y + 1, Math.max(L(1), v - 1)); }
    else if (r > 0.965) { px(s, x, y, v - 1); px(s, x + 1, y, v - 1); }
    else if (bloom && r > 0.86) px(s, x, y, bloom);
  }
}

// Crown lumps of the leafy trees, four shapes each: [dx, dy, rx, ry, hi] in units of the crown radius,
// back to front.
const BROAD = [
  [[0.55, 0.2, 0.6, 0.5, 4], [0.5, -0.4, 0.55, 0.5, 5], [-0.6, 0.2, 0.62, 0.5, 5], [-0.25, -0.45, 0.72, 0.6, 6]],
  [[-0.65, 0.05, 0.5, 0.42, 5], [0.6, 0.25, 0.55, 0.45, 4], [0.15, -0.6, 0.62, 0.5, 6], [-0.1, 0.05, 0.75, 0.55, 5], [-0.45, -0.3, 0.45, 0.4, 6]],
  [[0.6, -0.15, 0.6, 0.52, 5], [-0.6, 0.3, 0.52, 0.4, 4], [0.1, 0.25, 0.7, 0.45, 4], [-0.35, -0.35, 0.68, 0.6, 6]],
  [[0.3, -0.75, 0.5, 0.42, 5], [0.6, 0.1, 0.55, 0.5, 4], [-0.62, 0.1, 0.55, 0.48, 5], [-0.2, -0.35, 0.7, 0.62, 6]],
];
const SLIM = [
  [[0.2, 0.55, 0.62, 0.55, 4], [-0.2, 0.05, 0.6, 0.6, 5], [0.15, -0.6, 0.5, 0.6, 6]],
  [[-0.2, 0.6, 0.6, 0.5, 5], [0.28, 0.1, 0.55, 0.6, 4], [-0.12, -0.5, 0.55, 0.66, 6]],
  [[0.3, 0.4, 0.55, 0.5, 4], [-0.32, 0.35, 0.5, 0.5, 5], [0, -0.4, 0.58, 0.75, 6]],
  [[0, 0.6, 0.7, 0.45, 4], [0.22, -0.05, 0.5, 0.55, 5], [-0.2, -0.5, 0.48, 0.62, 6]],
];
const SPREAD = [
  [[0.7, 0.05, 0.5, 0.36, 5], [-0.7, 0.1, 0.52, 0.36, 5], [0.05, -0.25, 0.75, 0.5, 6]],
  [[-0.55, -0.1, 0.6, 0.42, 6], [0.6, 0.15, 0.6, 0.36, 5], [0.25, -0.4, 0.5, 0.4, 6]],
  [[0.55, -0.2, 0.55, 0.42, 5], [-0.6, 0.12, 0.6, 0.38, 5], [-0.1, -0.3, 0.6, 0.45, 6]],
  [[0.65, 0.12, 0.5, 0.34, 4], [0, 0.05, 0.6, 0.38, 5], [-0.45, -0.25, 0.62, 0.46, 6]],
];
const SIZE = [1, 0.9, 1.08, 0.96]; // of the four shapes

/** Leafy species: ramp of the crown, its half-width r and trunk height in px when grown, how much taller
 * than wide it is, its lumps, trunk colours. */
const LEAFY = {
  broad: { ramp: 'foliage', r: 10, trunk: 7, tall: 0.8, lumps: BROAD },
  birch: { ramp: 'grass', r: 6.4, trunk: 8, tall: 1.35, lumps: SLIM, bark: (n) => idx('plaster', n + 1), ticks: true },
  gold: { ramp: 'grain', r: 7.6, trunk: 7, tall: 1.05, lumps: BROAD, bark: (n) => idx('plaster', n), ticks: true, turn: 'tile' },
  blossom: { ramp: 'heart', r: 8.6, trunk: 6, tall: 0.75, lumps: SPREAD, bloom: idx('plaster', 7), lo: 4, hi: 1, edge: 1 },
  olive: { ramp: 'moss', r: 8.6, trunk: 6, tall: 0.75, lumps: SPREAD, lo: 2, hi: 1 },
};

function leafyTree(species, growth, v) {
  if (growth === 0) return sapling('broad');
  const o = LEAFY[species], k = (0.42 + 0.58 * growth) * (growth === 1 ? SIZE[v] : 1);
  const W = 34, H = 38, cx = 17, base = H - 1, s = createSprite(W, H, cx, base);
  const ramp = o.turn && v === 1 ? o.turn : o.ramp; // now and then one has turned red
  const r = Math.max(3.2, o.r * k), trunkH = Math.max(3, Math.round(o.trunk * k)), ry = r * o.tall;
  const cy = base - trunkH - Math.round(ry * 0.68), bark = o.bark ?? BARK, w = growth >= 0.75 && !o.ticks ? 3 : 2;
  trunk(s, cx, cy, base, w, bark);
  if (o.ticks) for (let y = cy + 2 + v % 2; y < base; y += 3) px(s, cx - ((y >> 1) & 1), y, idx('ink', 2));
  // Limbs forking into the crown, seen through its gaps.
  if (growth >= 0.5) {
    line(s, cx - 1, cy + 2, cx - Math.round(r * 0.5), cy - Math.round(ry * 0.35), bark(4));
    line(s, cx + 1, cy + 3, cx + Math.round(r * 0.55), cy - Math.round(ry * 0.2), bark(2));
  }
  for (const [dx, dy, lx, ly, hi] of o.lumps[v]) {
    lump(s, cx + Math.round(dx * r), cy + Math.round(dy * ry), lx * r, Math.max(1.6, ly * (o.tall > 1 ? ry * 0.85 : r)), Math.min(7, hi + (o.hi ?? 0)), ramp, o.lo ?? 1);
  }
  if (!o.edge) shadeUnderside(s, ramp);
  if (growth >= 0.5) leaves(s, ramp, 17 + v * 7, o.bloom);
  return outline(trim(s), idx(ramp, o.edge ?? 0));
}

/** Weeping willow: a dome with long strands hanging from it. */
function willowTree(growth, v) {
  if (growth === 0) return sapling('broad');
  const k = (0.42 + 0.58 * growth) * (growth === 1 ? SIZE[v] : 1), W = 36, H = 36, cx = 18, base = H - 1, s = createSprite(W, H, cx, base);
  const r = 11 * k, trunkH = Math.max(4, Math.round(12 * k)), cy = base - trunkH - Math.round(r * 0.35), G = (n) => idx('grass', n);
  trunk(s, cx, cy, base, growth >= 0.75 ? 3 : 2);
  lump(s, cx + Math.round(r * 0.35), cy, r * 0.65, r * 0.55, 4, 'grass');
  lump(s, cx - Math.round(r * 0.3), cy - 1, r * 0.72, r * 0.62, 5, 'grass');
  const R = Math.round(r);
  for (let dx = -R; dx <= R; dx++) {
    const far = Math.abs(dx) / r, len = Math.round((5 + 7 * far + 4 * hash(dx, 71 + v)) * k);
    if ((dx + v) % 3 === 0 && far < 0.55) continue; // gaps that show the trunk
    const top = cy + Math.round(r * 0.1 - r * 0.3 * (1 - far));
    for (let q = 0; q < len; q++) {
      const y = Math.min(base - 2, top + q), lit = dx < -R * 0.2 ? 1 : dx > R * 0.45 ? -1 : 0;
      px(s, cx + dx, y, G(Math.max(1, (q > len - 3 ? 4 : 3) + lit - ((dx & 1) ? 1 : 0))));
    }
  }
  return outline(trim(s), G(0));
}

/** Cypress: a tall dark flame. */
function cypressTree(growth, v) {
  if (growth === 0) return sapling('pine');
  const k = (0.42 + 0.58 * growth) * (growth === 1 ? SIZE[v] : 1), H = 40, base = H - 1, cx = 6, s = createSprite(13, H, cx, base);
  const h = Math.round(31 * k), half = 3.9 * k;
  trunk(s, cx, base - 4, base, 2);
  for (let q = 0; q < h; q++) {
    const t = q / h, y = base - 3 - h + q, wide = half * Math.min(1, 0.12 + 1.9 * t) * (t > 0.85 ? 0.8 : 1) + 0.35 * (hash(q >> 1, 5 + v) - 0.5);
    for (let dx = -Math.round(wide); dx <= Math.round(wide); dx++) {
      const rel = dx / (wide + 0.5);
      let n = rel < -0.4 ? 4 : rel < 0.25 ? 3 : 2;
      if (hash(dx + 9, q + v * 13) < 0.16) n += rel < 0.2 ? 1 : -1;
      px(s, cx + dx, y, F(q > h - 3 ? 1 : n));
    }
  }
  return outline(trim(s), F(0));
}

function pineTree(growth, v) {
  if (growth === 0) return sapling('pine');
  const k = (0.45 + 0.55 * growth) * (growth === 1 ? SIZE[v] : 1); // full pine about 27 px tall
  const W = 18, H = 34;
  const s = createSprite(W, H, 9, H - 1);
  const cx = 9, base = H - 1;
  const height = Math.round(26 * k);
  const top = base - height;
  const trunkH = Math.max(2, Math.round(4 * k));
  trunk(s, cx, base - trunkH - 2, base, 2);
  const tiers = growth === 1 && v === 1 ? 4 : growth >= 0.75 ? 5 : growth >= 0.5 ? 4 : 3;
  const crownBottom = base - trunkH;
  const span = crownBottom - top;
  // Bottom tier first; each upper tier overlaps the one below.
  for (let t = tiers - 1; t >= 0; t--) {
    const yTop = top + Math.round((span * t) / (tiers + 0.6));
    const yBot = top + Math.round((span * (t + 1.6)) / (tiers + 0.6));
    const half = Math.max(1.5, ((t + 1.4) / (tiers + 0.4)) * (v === 3 ? 7.3 : 6.5) * k + (t === tiers - 1 ? 0.5 : 0));
    const droop = (hash(t, 11 + v * 3) < 0.5 ? 1 : 0);
    const pts = [[cx + 0.5, yTop], [cx + 0.5 + half + 0.5, yBot - droop], [cx + 0.5 + half * 0.45, yBot - 1], [cx + 0.5, yBot + 0.5],
      [cx + 0.5 - half * 0.5, yBot - 1], [cx + 0.5 - half - 0.5, yBot - (1 - droop)]];
    const tier = createSprite(W, H);
    polygon(tier, pts, F(3));
    // Lit left half, shaded right half, a dark hem under each tier.
    for (let y = yTop; y <= yBot + 1; y++) for (let x = 0; x < W; x++) {
      if (!get(tier, x, y)) continue;
      const rel = (x + 0.5 - cx) / (half + 0.5);
      let sh = rel < -0.35 ? 4 : rel < 0.15 ? 3 : 2;
      if (hash(x * 7 + y, 23 + v) < 0.08) sh += rel < 0 ? 1 : -1; // a lit twig, a gap
      if (y <= yTop + 1 && rel < 0.2) sh = 5;
      if (!get(tier, x, y + 1)) sh = 1;
      px(tier, x, y, F(sh));
    }
    stamp(s, tier, 0, 0);
  }
  return outline(trim(s), F(0));
}

/** Growth 0: a thin stem with a few leaves. */
function sapling(species) {
  const s = createSprite(7, 9, 3, 8);
  line(s, 3, 3, 3, 8, B(4));
  px(s, 2, 8, B(3));
  if (species === 'pine') {
    px(s, 3, 1, F(5)); px(s, 3, 2, F(4));
    line(s, 2, 3, 4, 3, F(3)); px(s, 2, 3, F(4));
    line(s, 1, 5, 5, 5, F(3)); px(s, 1, 5, F(4)); px(s, 2, 5, F(4)); px(s, 5, 5, F(2));
    line(s, 2, 4, 4, 4, F(2));
  } else {
    px(s, 2, 2, F(5)); px(s, 1, 3, F(4)); px(s, 2, 3, F(4));
    px(s, 4, 3, F(4)); px(s, 5, 3, F(3)); px(s, 4, 4, F(2));
    px(s, 3, 1, F(5)); px(s, 2, 5, F(3));
  }
  return outline(trim(s), F(0));
}

/** variant 0-3: shape and size. */
function tree({ species = 'broad', growth = 1, variant = 0 } = {}) {
  const g = quantGrowth(growth), v = variant & 3;
  if (species === 'pine') return pineTree(g, v);
  if (species === 'cypress') return cypressTree(g, v);
  if (species === 'willow') return willowTree(g, v);
  return leafyTree(LEAFY[species] ? species : 'broad', g, v);
}

/** Felled tree stump: lit cut top with rings, bark sides, a root to each side. */
function stump() {
  const s = createSprite(10, 8, 5, 7);
  rect(s, 2, 2, 6, 5, B(3));
  line(s, 2, 2, 2, 6, B(5)); line(s, 3, 3, 3, 6, B(4));
  line(s, 7, 2, 7, 6, B(2)); line(s, 6, 4, 6, 6, B(2));
  ellipse(s, 4.5, 2, 2.5, 1, B(6));
  px(s, 4, 2, B(5)); px(s, 5, 2, B(4)); px(s, 3, 1, B(7));
  px(s, 1, 6, B(4)); px(s, 0, 7, B(3)); px(s, 8, 6, B(2)); px(s, 9, 7, B(2));
  px(s, 1, 7, B(3)); px(s, 8, 7, B(1));
  rect(s, 2, 7, 6, 1, B(1));
  return outline(trim(s), B(0));
}

// Ten points around the unit circle (literal, so every engine gets the same bytes).
const RING = [[1.0000, 0.0000], [0.8090, 0.5878], [0.3090, 0.9511], [-0.3090, 0.9511], [-0.8090, 0.5878], [-1.0000, 0.0000], [-0.8090, -0.5878], [-0.3090, -0.9511], [0.3090, -0.9511], [0.8090, -0.5878]];

/** Weathered boulder: lumpy silhouette with a flat base, a crack, moss on the lit top. */
function boulder(s, cx, base, rx, ry, seed, mossy) {
  const pts = [];
  for (let i = 0; i < RING.length; i++) {
    const j = 0.82 + 0.3 * hash(seed, i);
    const x = cx + RING[i][0] * rx * j, y = base - ry + RING[i][1] * ry * j;
    pts.push([x, Math.min(y, base + 0.5)]);
  }
  const t = createSprite(s.w, s.h);
  polygon(t, pts, R(4));
  sphereShade(t, 'rock', { lo: 1, hi: 6, cx: cx - rx * 0.25, cy: base - ry * 1.1, rx: rx * 1.15, ry: ry * 1.1 });
  // Facets: a hard edge between the lit top and the shaded front.
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const v = get(t, x, y);
    if (!v) continue;
    if (y > base - ry * 0.55 && v > R(3)) px(t, x, y, v - 1);
    if (!get(t, x, y + 1) && y >= base - 1) px(t, x, y, R(1)); // contact shadow
  }
  if (rx >= 4) { // crack
    const x0 = Math.round(cx + rx * 0.2), y0 = Math.round(base - ry * 1.3);
    line(t, x0, y0, x0 - 1, y0 + 2, R(1));
    line(t, x0 - 1, y0 + 2, x0, y0 + 4, R(1));
    px(t, x0 - 1, y0, R(6));
  }
  if (mossy) {
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
      const v = get(t, x, y);
      if (!v || get(t, x, y - 1)) continue; // top surface only
      if (x < cx + rx * 0.2 && hash(x, seed) < 0.6) { px(t, x, y, M(3)); if (get(t, x, y + 1) && hash(x, seed + 1) < 0.4) px(t, x, y + 1, M(2)); }
    }
  }
  stamp(s, t, 0, 0);
}

const ROCK_SIZES = { 1: [3, 2.5], 2: [5, 4], 3: [7, 5.5] };

/** Ore streaks: rust-red veins and flecks over the lit and mid faces of a boulder, a few bright
 * glints on top, so an ore rock reads apart from plain stone at a glance. */
function oreVeins(s, seed) {
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const v = get(s, x, y);
    if (v < R(2) || v > R(6)) continue;
    const vein = hash(x + y * 2, seed) < 0.16 || hash((x - y) * 3, seed + 5) < 0.07;
    if (vein) px(s, x, y, O(Math.min(6, Math.max(2, v - R(0) + 1))));
    else if (v >= R(5) && hash(x * 5, y + seed) < 0.06) px(s, x, y, O(7));
  }
}

function rock({ size = 2, ore = false } = {}) {
  const sz = ROCK_SIZES[size] ? size : 2;
  const [rx, ry] = ROCK_SIZES[sz];
  const W = 18, H = 16;
  const s = createSprite(W, H, 9, H - 1);
  const base = H - 1;
  if (sz === 3) boulder(s, 6.5, base, 3, 2.4, 41, false); // a smaller stone behind on the left
  boulder(s, 9, base, rx, ry, 7 + sz, sz >= 2);
  if (sz >= 2) boulder(s, 9 + rx, base, 1.6, 1.4, 19 + sz, false); // chip at the foot
  if (ore) oreVeins(s, 31 + sz);
  return outline(trim(s), R(0));
}

export const sprites = { tree, stump, rock };

const GROWTHS = [0, 0.25, 0.5, 0.75, 1];
export const previews = {
  tree: [...GROWTHS.map((growth) => ({ species: 'pine', growth })), ...GROWTHS.map((growth) => ({ species: 'broad', growth })),
    ...['pine', 'broad', 'birch', 'gold', 'blossom', 'olive', 'willow', 'cypress'].flatMap((species) => [0, 1, 2, 3].map((variant) => ({ species, growth: 1, variant })))],
  stump: [{}],
  rock: [{ size: 1 }, { size: 2 }, { size: 3 }, { size: 1, ore: true }, { size: 2, ore: true }, { size: 3, ore: true }],
};
