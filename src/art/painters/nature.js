// Nature painters: the landmarks between the villages (an old tree, standing stones, a hot spring, a
// ruined shrine, a wreck), the jetty and its boat, sea stacks, small plants, and the animals. Placed
// and moved by src/scenery/wild.js and src/scenery/life.js; scenery only, the sim never sees them.
//
// Pure and deterministic; light from the top-left; dark outline like the trees'. The anchor is the
// point on the ground (or the water) the thing stands on.

import { idx } from '../palette.js';
import { createSprite, ellipse, get, isoBox, line, outline, polygon, px, rect, sphereShade, stamp, trim } from '../sprite.js';
import { hash, leaves, lump, shadeUnderside } from './terrain.js';

const INK = idx('ink', 0);
const of = (ramp) => (n) => idx(ramp, Math.max(0, Math.min(7, n)));
const F = of('foliage'), G = of('grass'), B = of('bark'), R = of('rock'), M = of('moss'), S = of('stone'), P = of('plaster');
const D = of('dirt'), N = of('grain'), K = of('ink'), W = of('water'), H = of('heart'), T = of('thatch'), GLOW = of('hand-glow');
const finish = (s, ink = INK) => outline(trim(s), ink);

/** One row per string, top to bottom; the anchor is column ax of the last row. */
function fromMap(map, key, ax, ink = INK) {
  const s = createSprite(Math.max(...map.map((r) => r.length)), map.length, ax, map.length - 1);
  map.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return ink ? outline(s, ink) : s;
}

// ---- landmarks ---------------------------------------------------------------------------------

/** The oldest tree on the island: a hollow trunk on spread roots under a crown of many clumps. */
function oldtree() {
  const s = createSprite(112, 100, 56, 93), cx = 56, base = 93;
  // Trunk: wide at the foot, waisted, forking.
  for (let y = 58; y <= base; y++) {
    const t = (y - 58) / (base - 58), half = 9 + 9 * t * t * t + 1.5 * (1 - t);
    for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) {
      const rel = (x + 0.5 - cx) / half, grain = hash(x >> 1, (y >> 3) + x) < 0.24 ? -1 : 0;
      px(s, x, y, B((rel < -0.55 ? 6 : rel < -0.1 ? 5 : rel < 0.45 ? 4 : 2) + grain));
    }
  }
  for (const [x0, x1, y1, n] of [[-12, -23, 3, 5], [-8, -14, 5, 4], [3, 6, 6, 4], [11, 22, 2, 3], [9, 15, 5, 2]]) { // roots
    for (let k = 0; k < 4; k++) line(s, cx + x0, base - 4 + k, cx + x1, base + y1 - 3 + (k >> 1), B(k === 0 ? n + 1 : k === 3 ? 1 : n));
  }
  polygon(s, [[cx - 4, base - 1], [cx - 5, base - 11], [cx - 1, base - 17], [cx + 4, base - 12], [cx + 4, base - 1]], INK); // the hollow
  line(s, cx - 6, base - 2, cx - 6, base - 11, B(6)); line(s, cx - 5, base - 13, cx - 2, base - 18, B(6));
  for (const [x1, y1, w] of [[-24, 44, 4], [22, 46, 4], [-8, 36, 5], [12, 36, 4]]) for (let k = 0; k < w; k++) line(s, cx - 3 + k, 64, cx + x1 + k, y1, B(k === 0 ? 5 : k === w - 1 ? 2 : 4));
  const crown = createSprite(s.w, s.h);
  for (const [x, y, rx, ry, hi] of [[34, 48, 13, 10, 4], [-36, 50, 13, 10, 5], [18, 54, 13, 8, 4], [-17, 55, 13, 8, 4], [38, 34, 14, 12, 4], [-38, 36, 15, 12, 5],
    [22, 22, 17, 13, 5], [-24, 21, 18, 14, 6], [4, 42, 20, 13, 5], [0, 14, 18, 12, 6], [-12, 32, 17, 13, 6], [18, 36, 14, 11, 5]]) lump(crown, cx + x, y, rx, ry, hi);
  shadeUnderside(crown, 'foliage');
  leaves(crown, 'foliage', 91);
  leaves(crown, 'foliage', 47);
  stamp(s, crown, 0, 0);
  return finish(s, F(0));
}

/** One standing stone; variant 0-3 its shape, lit: its carving shines. */
function monolith({ variant = 0, lit = false } = {}) {
  const [w, h, lean] = [[9, 25, 1], [8, 20, -1], [10, 29, 0], [8, 15, 2]][variant & 3], s = createSprite(20, 36, 10, 34), base = 34, x0 = 10 - (w >> 1);
  polygon(s, [[x0, base], [x0 + lean, base - h + 3], [x0 + lean + 3, base - h], [x0 + lean + w - 1, base - h + 2], [x0 + w, base]], R(5));
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    if (!get(s, x, y)) continue;
    const rel = (x - x0 - lean * ((base - y) / h)) / w;
    let n = rel < 0.2 ? 6 : rel < 0.66 ? 5 : 3;
    if (hash(x + y * 3, 7 + variant) < 0.1) n--;
    if (y > base - 3) n--;
    px(s, x, y, R(n));
  }
  for (let x = 0; x < s.w; x++) for (let y = 1; y < s.h; y++) if (get(s, x, y) && !get(s, x, y - 1)) { if (hash(x, 31 + variant) < 0.7) px(s, x, y, M(5)); break; }
  const c = lit ? GLOW(7) : R(2), e = lit ? GLOW(5) : R(3), gx = 10 + (lean > 0 ? 0 : -1), gy = base - (h >> 1) - 3;
  const RUNES = [[[0, 0], [0, 1], [0, 2], [-1, 3], [1, 3]], [[-1, 0], [0, 1], [1, 0], [0, 2], [0, 3]], [[0, 0], [-1, 1], [1, 1], [0, 2], [0, 4]], [[-1, 0], [1, 0], [0, 1], [0, 2]]];
  for (const [x, y] of RUNES[variant & 3]) { px(s, gx + x, gy + y * 2, c); px(s, gx + x, gy + y * 2 + 1, e); }
  return finish(s);
}

/** Flat slab in the middle of the ring. */
function altar() {
  const s = createSprite(48, 34, 24, 22);
  isoBox(s, 24, 11, 9, 8, 5, { top: R(6), left: R(4), right: R(2) });
  for (const [x, y] of [[22, 17], [25, 16], [24, 19], [27, 18], [21, 19]]) px(s, x, y, R(3));
  for (const [x, y] of [[12, 18], [13, 19], [14, 19], [30, 25], [31, 25]]) px(s, x, y, M(4));
  return finish(s);
}

// Points round the unit circle, back to front (literal, so every engine gets the same bytes).
const RIM = [[1, 0], [0.96, 0.28], [0.84, 0.54], [0.66, 0.76], [0.42, 0.91], [0.14, 0.99], [-0.14, 0.99], [-0.42, 0.91], [-0.66, 0.76], [-0.84, 0.54], [-0.96, 0.28],
  [-1, 0], [-0.96, -0.28], [-0.84, -0.54], [-0.66, -0.76], [-0.42, -0.91], [-0.14, -0.99], [0.14, -0.99], [0.42, -0.91], [0.66, -0.76], [0.84, -0.54], [0.96, -0.28]]
  .sort((a, b) => a[1] - b[1]);

/** Hot spring: a stepped pool of clear water inside a rim of pale stones. Lies flat. */
function spring() {
  const s = createSprite(100, 58, 50, 31), cx = 50, cy = 31;
  ellipse(s, cx, cy, 38, 18, S(5));
  ellipse(s, cx + 1, cy + 1, 34, 15, S(3));
  ellipse(s, cx + 1, cy + 2, 32, 13, W(6));
  ellipse(s, cx + 1, cy + 3, 26, 9.5, W(5));
  ellipse(s, cx + 2, cy + 4, 16, 5.5, W(4));
  RIM.forEach(([rx, ry], i) => {
    const x = cx + rx * 37, y = cy + ry * 17, r = 2.6 + 2.6 * hash(i, 5), t = createSprite(s.w, s.h);
    ellipse(t, x, y - r * 0.4, r + 1, r * 0.8, S(5));
    sphereShade(t, 'stone', { lo: 2, hi: 7 });
    if (hash(i, 9) < 0.35) for (let q = -1; q <= 1; q++) px(t, x + q, y - r, M(5));
    stamp(s, t, 0, 0);
  });
  return finish(s, S(1));
}

/** Ruined shrine: a stepped floor, columns broken at different heights, one length of roof beam. */
function shrine() {
  const s = createSprite(112, 104, 56, 72), cx = 56;
  isoBox(s, cx, 50, 23, 23, 5, { top: S(5), left: S(4), right: S(2) });
  isoBox(s, cx, 48, 19, 19, 4, { top: S(6), left: S(5), right: S(3) });
  for (let k = 1; k < 5; k++) { // floor slabs
    line(s, cx - 38 + k * 8, 67 - k * 4, cx + k * 8, 86 - k * 4, S(5));
    line(s, cx + 38 - k * 8, 67 - k * 4, cx - k * 8, 86 - k * 4, S(5));
  }
  const column = (x, y, h, broken) => {
    rect(s, x - 4, y - 2, 9, 3, S(5)); rect(s, x - 4, y - 2, 9, 1, S(7)); rect(s, x + 3, y - 1, 2, 2, S(3));
    for (let q = 2; q < h; q++) for (let c = 0; c < 7; c++) px(s, x - 3 + c, y - q, S([6, 7, 5, 6, 4, 5, 3][c] - (q % 9 === 0 ? 1 : 0)));
    if (broken) for (let c = 0; c < 7; c++) for (let q = 0; q < [3, 2, 0, 1, 0, 2, 4][c]; q++) px(s, x - 3 + c, y - h + 1 + q, 0);
    else { rect(s, x - 5, y - h - 2, 11, 3, S(6)); rect(s, x - 5, y - h - 2, 11, 1, S(7)); rect(s, x + 3, y - h - 1, 3, 2, S(3)); }
    for (let q = 3; q < h - 2; q++) if (hash(q, x) < 0.24) { px(s, x - 3 + ((q * 3 + x) % 4), y - q, M(4)); px(s, x - 2 + ((q * 3 + x) % 4), y - q, M(3)); } // ivy
  };
  column(cx, 55, 34, false);
  column(cx + 28, 68, 34, false);
  polygon(s, [[cx - 7, 13], [cx - 1, 10], [cx + 35, 28], [cx + 35, 35], [cx + 29, 34], [cx - 7, 19]], S(5)); // beam on the two back columns
  polygon(s, [[cx - 7, 13], [cx - 1, 10], [cx + 35, 28], [cx + 29, 31]], S(7));
  for (let k = 0; k < 8; k++) px(s, cx - 4 + k * 4, 19 + k * 2, S(3));
  column(cx - 28, 69, 21, true);
  // A fallen drum, and the brazier in the middle.
  ellipse(s, cx + 12, 80, 4, 3, S(4)); ellipse(s, cx + 9, 79, 3, 3, S(6)); px(s, cx + 9, 79, S(4));
  rect(s, cx - 3, 73, 7, 10, S(5)); rect(s, cx - 3, 73, 1, 10, S(7)); rect(s, cx + 2, 73, 2, 10, S(3)); rect(s, cx - 4, 82, 9, 2, S(6));
  rect(s, cx - 3, 66, 7, 2, idx('copper', 4)); rect(s, cx - 3, 66, 7, 1, idx('copper', 6)); rect(s, cx - 1, 68, 3, 4, idx('copper', 3)); rect(s, cx - 2, 72, 5, 1, idx('copper', 2));
  for (const [x, y] of [[20, 74], [22, 75], [24, 77], [88, 76], [86, 78], [62, 92], [48, 91]]) { px(s, x, y, M(5)); px(s, x + 1, y, M(4)); px(s, x, y + 1, M(3)); }
  return finish(s);
}

/** A ship's bones on the sand: planked far side, bare ribs, a leaning mast with the rag of a sail.
 * flap 0-2 moves the rag. */
function wreck({ flap = 0 } = {}) {
  const s = createSprite(112, 92, 52, 68);
  // Far side: planks from the high stern (left) to the bow, following the hull's sheer.
  for (let x = 14; x <= 92; x++) {
    const t = (x - 14) / 78, top = 40 + 30 * t - 13 * (1 - t) * (1 - t) - 9 * t * t * t, foot = 52 + 27 * t - 5 * t * t * t;
    for (let y = Math.round(top); y <= foot; y++) {
      const row = Math.floor((y - top) / 3.2), gap = hash(Math.floor((x + row * 7) / 11), row + 3) < 0.2 && row > 0;
      const last = (y - top) % 3.2 > 2.2;
      px(s, x, y, gap ? K(1) : D((last ? 1 : 3) - (hash(x >> 2, row) < 0.3 ? 1 : 0)));
    }
    px(s, x, Math.round(top) - 1, D(5));
    px(s, x, Math.round(top), D(4));
  }
  // Mast through the deck, leaning, with a yard and a torn sail.
  for (let k = 0; k < 3; k++) line(s, 45 + k, 66, 58 + k, 6, B(k === 0 ? 6 : k === 1 ? 4 : 2));
  line(s, 36, 20, 76, 14, B(5)); line(s, 36, 21, 76, 15, B(2));
  for (let x = 38; x <= 71; x++) {
    const len = 12 + 9 * hash(x >> 2, 3) + (x > 60 ? -5 : 0) + (x % 7 === 0 ? 3 : 0);
    for (let q = 0; q < len; q++) {
      if (hash(x >> 2, (q >> 2) + 40) < 0.12) continue; // holes
      const y = 22 - Math.floor((x - 36) * 0.15) + q, wave = Math.round(((q / 9) * ((x + flap * 5) % 11 - 5)) / 9);
      px(s, x + (q > 8 ? flap - 1 : 0), y + wave, P(((x + flap * 2) >> 2) % 3 === 0 ? 4 : 6 - (q > 13 ? 1 : 0)));
    }
  }
  // Near ribs, some broken off, their feet in the sand.
  for (let i = 0; i < 7; i++) {
    const x = 18 + i * 11, y = 61 + i * 3.6, h = [16, 21, 8, 19, 18, 6, 12][i];
    for (let q = 0; q < h; q++) { const bow = Math.round(((q - h * 0.3) * (q - h * 0.3)) / 40); rect(s, x - 3 + bow, y - q, 3, 1, D(2)); px(s, x - 3 + bow, y - q, D(q > h - 3 ? 6 : 5)); }
  }
  for (let x = 10; x <= 96; x++) { // sand drifted against it
    const y = 59 + (x - 10) * 0.29 + 2 * hash(x >> 3, 8), d = 4 + 3 * hash(x >> 2, 2);
    for (let q = 0; q < d; q++) px(s, x, y + q, idx('sand', q === 0 ? 6 : q > d - 2 ? 4 : 5));
  }
  rect(s, 80, 84, 5, 4, D(4)); rect(s, 80, 84, 5, 1, D(6)); rect(s, 84, 85, 1, 3, D(2)); // a chest
  px(s, 82, 85, N(6));
  return finish(s, B(0));
}

/** Jetty: three tiles of planks along +x on posts, from the shore out over the water. */
function jetty() {
  const s = createSprite(72, 52, 12, 14), X = 24, x0 = 12, y0 = 6; // X steps of 2 px long
  for (const k of [6, 15, 23]) for (const side of [0, 1]) rect(s, x0 + k * 2 - side * 9, y0 + k + side * 5 + 2, 2, 11, B(side ? 4 : 2));
  isoBox(s, x0, y0, X, 5, 2, { top: T(5), left: T(4), right: T(2) });
  for (let k = 2; k < X; k += 2) line(s, x0 + k * 2, y0 + k, x0 + k * 2 - 9, y0 + k + 4, T(k % 4 ? 3 : 4));
  for (const [k, side] of [[15, 1], [23, 0], [23, 1]]) { const x = x0 + k * 2 - side * 9, y = y0 + k + side * 5; rect(s, x, y - 5, 2, 7, B(5)); px(s, x, y - 5, B(7)); rect(s, x + 1, y - 4, 1, 6, B(3)); }
  return finish(s);
}

/** Small rowing boat lying along +x. */
function boat() {
  const s = createSprite(34, 24, 17, 15);
  const hull = (d, k) => [[4 + k, 6 + d], [9 + k, 4 + d], [24 - k, 10 + d], [31 - k, 16 + d], [24 - k, 17 + d], [9 + k, 12 + d]];
  polygon(s, hull(4, 1), idx('tile', 2));
  polygon(s, hull(2, 0), idx('tile', 4));
  polygon(s, hull(0, 0), D(6));
  polygon(s, hull(1, 2), D(2));
  for (const x of [11, 17, 23]) line(s, x, 6 + (x - 9) * 0.4, x - 2, 10 + (x - 9) * 0.4, D(5));
  line(s, 8, 9, 25, 14, N(6));
  return finish(s);
}

/** Rock standing in the sea, a grassy cap on the large one. */
function stack({ variant = 0 } = {}) {
  const s = createSprite(48, 58, 24, 48);
  const shape = [[[9, 48], [11, 26], [16, 12], [24, 8], [31, 13], [35, 28], [39, 48]], [[14, 48], [16, 35], [22, 27], [29, 31], [33, 48]], [[8, 48], [12, 40], [20, 36], [31, 39], [38, 48]]][variant % 3];
  polygon(s, shape, R(4));
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    if (!get(s, x, y)) continue;
    const band = Math.floor((y + (x >> 3)) / 5);
    let n = x < 20 ? 5 : x < 27 ? 4 : 2;
    if ((y + (x >> 3)) % 5 === 0) n++;
    if (hash(x >> 2, band) < 0.25) n--;
    if (y > 44) n = 1;
    px(s, x, y, R(n));
  }
  if (variant === 0) for (let x = 0; x < s.w; x++) for (let y = 0; y < 26; y++) if (get(s, x, y)) { for (let q = 0; q < 3 + 2 * hash(x >> 1, 4); q++) px(s, x, y + q, G(q === 0 ? 5 : x < 24 ? 4 : 2)); break; }
  const out = outline(s, INK);
  for (let k = 0; k < 2; k++) for (let x = 7 - k * 2; x < 43 + k * 2; x++) if (hash(x >> 2, k + variant) < 0.72) px(out, x, 49 + k, W(k ? 6 : 7)); // foam
  return out;
}

/** Bridge rail, one tile along y. */
function rail() {
  const s = createSprite(24, 24, 12, 14);
  for (let k = -8; k <= 7; k++) { const x = 12 + k, y = 14 - Math.floor(k / 2); px(s, x, y - 7, T(6)); px(s, x, y - 6, T(3)); }
  for (const k of [-8, 0]) { const x = 12 + k, y = 14 - k / 2; rect(s, x, y - 9, 2, 10, B(4)); rect(s, x, y - 9, 1, 10, B(6)); }
  return finish(s);
}

// ---- small plants and beach finds --------------------------------------------------------------

const PETALS = [[P(7), N(6)], [H(7), H(5)], [idx('cloth-player', 6), idx('cloth-player', 4)], [idx('tile', 5), idx('tile', 3)]];
const plants = {
  reeds(v) { // cattails and blades, fanning out from the waterline
    const s = createSprite(21, 21, 10, 20);
    for (let i = 0; i < 9; i++) {
      const foot = 10 + Math.round((i - 4) * 0.9), top = 10 + Math.round((i - 4) * 1.9 + 2 * hash(i, 9 + v) - 1), h = 9 + Math.round(8 * hash(i, 3 + v)) - Math.abs(i - 4);
      line(s, foot, 20 - (Math.abs(i - 4) < 3 ? 0 : 1), top, 20 - h, i & 1 ? G(3) : G(5));
      if (hash(i, 5 + v) < 0.4) { rect(s, top, 20 - h, 2, 4, B(4)); px(s, top, 20 - h, B(6)); }
    }
    return outline(trim(s), F(1));
  },
  fern: (v) => fromMap(v & 1 ? ['...l...', '.l.m.l.', 'lmlmlml', '.mdmdm.', '..ddd..'] : ['..l...l..', '.lml.lml.', 'lm.mlm.ml', '..mdmdm..', '...ddd...'], { l: G(4), m: F(4), d: F(2) }, v & 1 ? 3 : 4, F(0)),
  shroom: (v) => fromMap(v & 1 ? ['.rr....', 'rwrr...', '.pp.rr.', '.pprrrr', '.....p.'] : ['..rrr..', '.rwrrw.', '...p...', '...p...'], { r: idx('tile', 4), w: P(7), p: P(5) }, 3, INK),
  tuft: (v) => fromMap(v & 1 ? ['.l..l..', 'l.lm.l.', '.mlmml.', '..mdm..'] : ['l...l', '.l.l.', '.mlm.', '..d..'], { l: G(6), m: G(5), d: G(3) }, v & 1 ? 3 : 2, G(1)),
  bush(v) {
    const s = createSprite(22, 16, 11, 14);
    lump(s, 15, 9, 4.5, 4, 4); lump(s, 7, 9, 5, 4.4, 5); lump(s, 11, 6.5, 5, 4.4, 6);
    shadeUnderside(s, 'foliage');
    leaves(s, 'foliage', 3 + v, v === 1 ? idx('tile', 5) : v === 2 ? P(7) : 0);
    return finish(s, F(0));
  },
  log() {
    const s = createSprite(28, 18, 14, 13);
    for (let k = 0; k < 18; k++) for (let q = 0; q < 6; q++) px(s, 5 + k, 3 + q + (k >> 1), B(q === 0 ? 6 : q < 3 ? 5 : q < 5 ? 3 : 2));
    ellipse(s, 23, 14, 2, 3, B(6)); px(s, 23, 14, B(3));
    for (const k of [2, 3, 4, 8, 9, 13]) { px(s, 5 + k, 3 + (k >> 1), M(5)); px(s, 5 + k, 4 + (k >> 1), M(4)); }
    return finish(s, B(0));
  },
  blooms(v) { // a low mound of leaves with flower heads on it
    const s = createSprite(17, 12, 8, 10), [light, mid] = PETALS[v & 3];
    ellipse(s, 8, 8, 6.5, 2.6, F(3)); ellipse(s, 7, 7, 5.4, 2.2, F(4)); ellipse(s, 6, 6, 3, 1.2, G(4));
    for (const [x, y] of [[2, 6], [5, 3], [9, 2], [12, 5], [7, 6], [10, 8], [4, 8], [14, 7]]) {
      if (hash(x, y + v) < 0.12) continue;
      rect(s, x, y, 2, 2, mid); px(s, x, y, light); px(s, x + 1, y, light); px(s, x, y + 2, F(2));
    }
    return outline(trim(s), F(1));
  },
  wheat(v) { // a tuft of ears bending over the rest
    const s = createSprite(19, 14, 9, 13);
    for (let i = 0; i < 9; i++) {
      const foot = 9 + Math.round((i - 4) * 1.1), top = 9 + Math.round((i - 4) * 1.8 + 2 * hash(i, 31 + v)), h = 7 + Math.round(4 * hash(i, 33 + v)) - (Math.abs(i - 4) >> 1);
      line(s, foot, 13 - (Math.abs(i - 4) >> 1), top, 13 - h, N(i & 1 ? 4 : 5)); rect(s, top, 13 - h, 1, 3, N(6)); px(s, top, 13 - h, N(7));
    }
    return trim(s);
  },
  scrub(v) { // dry shrub, thistles
    const s = createSprite(15, 12, 7, 11);
    for (let i = 0; i < 9; i++) { const x = 7 + Math.round((i - 4) * 1.5); line(s, 7, 11, x, 3 + Math.round(3 * hash(i, v + 2)) + Math.abs(i - 4) / 2, i & 1 ? M(4) : M(6)); if (v & 1 && i % 3 === 0) px(s, x, 2 + Math.abs(i - 4) / 2, H(5)); }
    return outline(trim(s), M(1));
  },
  heather() {
    const s = createSprite(14, 9, 7, 8);
    lump(s, 7, 6, 5.5, 3, 5, 'moss', 2);
    for (let i = 0; i < 16; i++) { const x = 2 + Math.floor(10 * hash(i, 2)), y = 2 + Math.floor(5 * hash(i, 4)); if (get(s, x, y)) px(s, x, y, H(i & 1 ? 5 : 6)); }
    return finish(s, M(0));
  },
  lily(v) {
    const s = createSprite(18, 9, 9, 4);
    ellipse(s, 4, 3, 3, 1.4, G(4)); ellipse(s, 12, 5, 3.4, 1.5, G(5)); px(s, 5, 3, W(4)); px(s, 13, 5, W(4));
    if (v & 1) { rect(s, 11, 3, 3, 2, H(6)); px(s, 12, 2, H(7)); px(s, 12, 3, P(7)); }
    return outline(trim(s), F(2));
  },
  driftwood: () => fromMap(['......p...', '.....pt...', 'pppppttpp.', '.tttttttdd', '..dd...dd.'], { p: P(6), t: P(4), d: P(2) }, 5, B(1)),
  shell: (v) => (v & 1 ? fromMap(['..r..', '.rrr.', 'rrrrr', '.r.r.'], { r: idx('tile', 5) }, 2, idx('tile', 1)) : fromMap(['.www.', 'wpwpw', '.www.'], { w: P(7), p: H(6) }, 2, B(3))),
  dune(v) { const s = createSprite(13, 12, 6, 11); for (let i = 0; i < 7; i++) line(s, 3 + i, 11, i * 2, 1 + Math.round(5 * hash(i, 61 + v)), i & 1 ? G(4) : N(5)); return outline(trim(s), G(1)); },
};
const plant = ({ kind = 'tuft', variant = 0 } = {}) => plants[kind](variant);

// ---- animals (all face right; the draw list mirrors them) --------------------------------------

/** pose: 0 stand, 1 and 2 the two steps, 3 head down grazing. */
function sheep({ pose = 0, black = false } = {}) {
  const legs = [['..k..k.k...', '..k..k.k...'], ['..k.k..k...', '.k...k..k..'], ['...kk..k...', '..k..k.k...'], ['..k..k.k...', '..k..k.k...']][pose];
  const top = pose === 3
    ? ['..www.w....', '.wwWwwww...', 'wwwwwwwww..', 'wwwswwwwwf.', '.sssssssffk']
    : ['..www.w.ff.', '.wwWwwwwffk', 'wwwwwwwwwf.', 'wwwswwwws..', '.sssssss...'];
  const wool = black ? K : P;
  return fromMap([...top, ...legs], { w: wool(black ? 3 : 6), W: wool(black ? 4 : 7), s: wool(black ? 2 : 4), f: black ? P(5) : K(3), k: K(1) }, 5);
}
function goat({ pose = 0 } = {}) {
  const legs = [['..k..k.k...', '..k..k.k...', '..k..k.k...'], ['..k.k..k...', '..k.k...k..', '.k...k..k..'], ['...kk..k...', '..k..k.k...', '..k..k.k...'], ['..k..k.k...', '..k..k.k...', '..k..k.k...']][pose];
  const top = pose === 3 ? ['...........', 'tbbbbbb....', '.bbbbbbbb..', '.bwwwbbbbhh', '..wwww..bbk'] : ['.......hh..', 't......hbb.', '.bbbbbbbbbk', '.bbbbbbbp..', '..wwwwbp...'];
  return fromMap([...top, ...legs], { b: D(5), w: P(6), t: D(6), h: P(3), p: P(5), k: K(1) }, 5);
}
function duck({ dive = false } = {}) {
  return dive ? fromMap(['...w...', '..www..', '..wbw..', 'f.....f'], { w: P(7), b: D(3), f: W(7) }, 3)
    : fromMap(['....gg..', '....ggy.', 't..wbb..', 'wbbbbbb.', '.wwwww.f'], { g: idx('copper', 3), y: N(6), b: D(4), w: P(6), t: K(2), f: W(7) }, 3);
}
/** Little brown bird: 0 stand, 1 peck, 2-4 wing beats. */
function songbird({ pose = 0 } = {}) {
  const key = { b: D(3), l: D(5), w: P(6), y: N(5), k: K(1) };
  const map = [['..bb.', 'bbbby', '.ww..', '.k.k.'], ['.bb..', 'bbbb.', '.wwby', '.k.k.'], ['l..l.', '.bb..', 'bbbby', '.....'], ['.....', 'llbl.', 'bbbby', '.....'], ['.....', '.bb..', 'bbbby', '.l.l.']][pose];
  return fromMap(map, key, 2, pose > 1 ? 0 : B(0));
}
/** Gull: 0-2 wing beats from high to low, 3 perched. */
function gull({ pose = 0 } = {}) {
  const key = { w: P(7), g: P(4), k: K(1), y: N(6) };
  if (pose === 3) return fromMap(['....ww.', '....wky', 'kggwww.', '.gwwww.', '..y.y..'], key, 3);
  return fromMap([
    ['k.........k', '.g.......g.', '.ww.....ww.', '..ww...ww..', '...wwwww...', '....www....'],
    ['...........', '...........', 'kgww...wwgk', '..wwwwwww..', '....www....', '...........'],
    ['...........', '...........', '....www....', '..wwwwwww..', '.gw.www.wg.', 'kg.......gk']][pose], key, 5, P(2));
}
function crab({ pose = 0 } = {}) {
  return fromMap(pose ? ['r.....r', '.rkrkr.', '.rrrrr.', 'r.r.r.r'] : ['.r...r.', 'r.krk.r', '.rrrrr.', '.r.r.r.'], { r: idx('tile', 4), k: K(0) }, 3, idx('tile', 0));
}
function fish({ pose = 0 } = {}) {
  const key = { s: W(6), l: P(7), d: W(2) };
  return fromMap([['....ss', '...sll', '..sld.', 'dsl...', '.d....'], ['.ssss..', 'dslllss', '.d...d.'], ['ss....', 'lls...', '.dls..', '...lsd', '....d.']][pose], key, 3, W(1));
}

export const sprites = {
  'wild-oldtree': oldtree, 'wild-monolith': monolith, 'wild-altar': altar, 'wild-spring': spring, 'wild-shrine': shrine, 'wild-wreck': wreck,
  'wild-jetty': jetty, 'wild-boat': boat, 'wild-stack': stack, 'wild-rail': rail, 'wild-plant': plant,
  'life-sheep': sheep, 'life-goat': goat, 'life-duck': duck, 'life-songbird': songbird, 'life-gull': gull, 'life-crab': crab, 'life-fish': fish,
};

/** Small plants by kind, with how many shapes each has. */
export const PLANTS = { reeds: 3, fern: 2, shroom: 2, tuft: 2, bush: 3, log: 1, blooms: 4, wheat: 3, scrub: 2, heather: 1, lily: 2, driftwood: 1, shell: 2, dune: 2 };

const poses = (n) => Array.from({ length: n }, (_, pose) => ({ pose })), shapes = (n) => Array.from({ length: n }, (_, variant) => ({ variant }));
export const previews = {
  'wild-oldtree': [{}], 'wild-monolith': [...shapes(4), ...shapes(4).map((o) => ({ ...o, lit: true }))], 'wild-altar': [{}], 'wild-spring': [{}], 'wild-shrine': [{}],
  'wild-wreck': [{ flap: 0 }, { flap: 1 }, { flap: 2 }], 'wild-jetty': [{}], 'wild-boat': [{}], 'wild-stack': shapes(3), 'wild-rail': [{}],
  'wild-plant': Object.entries(PLANTS).flatMap(([kind, n]) => shapes(n).map((o) => ({ kind, ...o }))),
  'life-sheep': [...poses(4), { pose: 0, black: true }], 'life-goat': poses(4), 'life-duck': [{}, { dive: true }], 'life-songbird': poses(5),
  'life-gull': poses(4), 'life-crab': poses(2), 'life-fish': poses(3),
};
