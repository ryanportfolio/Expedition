// The hand between its poses. Only six are baked (src/art/painters/hand-data.js); this bends them by
// code into the frames in between, so fingers curl shut, reach and open again instead of being swapped,
// and into a slow ripple of the fingers while the open hand rests.
//
// How: seven marks on every pose (wrist, palm, fingertips and so on) sit on the same parts of the hand's
// outline. For a frame part of the way from A to B the marks move that far, every pixel looks up where
// it came from by how the marks near it moved, and takes that pixel's palette index: from A in the first
// half, from B in the second. No blending, so the frames recolour and stay pixel art like the baked ones.
// Each frame is made once and kept.
import { createSprite, trim } from '../art/sprite.js';

/** Marks in source pixels (art-src/hand/<pose>.png): wrist, palm, top edge, three tips from upper to
 * lower, heel. `at`: the pose's anchor there, `clear` px it sits off the hand: as in scripts/bake-hand.mjs. */
const MARKS = {
  'hand-open': { at: [266, 38], clear: [7, -6], m: [[92, 148], [150, 125], [172, 17], [235, 45], [264, 68], [284, 92], [192, 185]] },
  'hand-grab': { at: [205, 150], m: [[62, 165], [110, 100], [177, 30], [225, 60], [254, 115], [205, 172], [127, 172]] },
  'hand-hold': { at: [236, 74], m: [[62, 158], [100, 95], [177, 28], [240, 60], [190, 93], [242, 128], [122, 178]] },
  'hand-point': { at: [290, 70], m: [[72, 95], [122, 90], [162, 48], [289, 72], [222, 110], [172, 160], [110, 135]] },
  'hand-stroke': { at: [240, 150], m: [[62, 56], [122, 84], [182, 69], [257, 141], [227, 149], [152, 134], [82, 109]] },
  'hand-slap': { at: [235, 195], m: [[72, 46], [132, 98], [187, 123], [235, 188], [212, 193], [157, 168], [82, 108]] },
};
const LARGE = 0.26, SMALL = 0.18; // native px per source px of the two sizes
export const STEPS = 6; // a change of pose is this many steps: STEPS - 1 frames in between
export const RIPPLE = 14; // frames in one slow ripple of the resting fingers

const cache = new Map();

/** A pose's marks in px from its anchor. */
function marksOf(pose, small) {
  const { at, clear = [0, 0], m } = MARKS[pose], k = small ? SMALL : LARGE;
  return m.map(([x, y]) => [(x - at[0]) * k - clear[0], (y - at[1]) * k - clear[1]]);
}

/** `sprite` with its marks moved from `from` to `to`. */
function bend(sprite, from, to) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < to.length; i++) {
    x0 = Math.min(x0, to[i][0] - from[i][0]); x1 = Math.max(x1, to[i][0] - from[i][0]);
    y0 = Math.min(y0, to[i][1] - from[i][1]); y1 = Math.max(y1, to[i][1] - from[i][1]);
  }
  const left = Math.floor(Math.min(0, x0)), top = Math.floor(Math.min(0, y0));
  const { w, h, ax, ay, data } = sprite;
  const out = createSprite(w + Math.ceil(Math.max(0, x1)) - left, h + Math.ceil(Math.max(0, y1)) - top, ax - left, ay - top);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    const px = x - out.ax, py = y - out.ay;
    let sx = 0, sy = 0, sum = 0;
    for (let i = 0; i < to.length; i++) {
      const dx = px - to[i][0], dy = py - to[i][1], d = dx * dx + dy * dy + 6, weight = 1 / (d * Math.sqrt(d));
      sx += weight * (from[i][0] - to[i][0]); sy += weight * (from[i][1] - to[i][1]); sum += weight;
    }
    const X = Math.round(px + sx / sum) + ax, Y = Math.round(py + sy / sum) + ay;
    if (X >= 0 && Y >= 0 && X < w && Y < h) out.data[y * out.w + x] = data[Y * w + X];
  }
  return trim(out);
}

/** Frame `k` of STEPS on the way from pose `a` to pose `b`; `get(pose)` gives a baked sprite of the size asked. */
export function between(a, b, k, small, get) {
  if (k <= 0 || !MARKS[a] || !MARKS[b]) return get(k <= 0 ? a : b);
  if (k >= STEPS) return get(b);
  const key = `${a}>${b}:${k}${small ? 's' : ''}`;
  let s = cache.get(key);
  if (!s) {
    const A = marksOf(a, small), B = marksOf(b, small), t = k / STEPS;
    const at = A.map(([x, y], i) => [x + (B[i][0] - x) * t, y + (B[i][1] - y) * t]);
    cache.set(key, (s = t < 0.5 ? bend(get(a), A, at) : bend(get(b), B, at)));
  }
  return s;
}

/** The open hand at rest: each finger in turn dips a little. `ready` holds them stretched toward the pointer. */
export function resting(k, ready, small, get) {
  const key = `rest:${ready ? 'r' : k}${small ? 's' : ''}`;
  let s = cache.get(key);
  if (!s) {
    const A = marksOf('hand-open', small), size = small ? 1.7 : 2.4;
    const at = A.map(([x, y], i) => {
      if (i < 2 || i === 6) return [x, y];
      if (ready) return [x + size * 0.7, y - size * 0.5];
      const dip = Math.max(0, Math.sin((k / RIPPLE) * Math.PI * 2 - (i - 2) * 0.75));
      return [x - dip * size * 0.9, y + dip * size];
    });
    cache.set(key, (s = bend(get('hand-open'), A, at)));
  }
  return s;
}

/** The stroking hand: the fingers press down and lift again. k 0..3. */
export function stroking(k, small, get) {
  const key = `stroke:${k}${small ? 's' : ''}`;
  let s = cache.get(key);
  if (!s) {
    const A = marksOf('hand-stroke', small), by = [0, 1, 2, 1][k] * (small ? 0.8 : 1.2);
    cache.set(key, (s = bend(get('hand-stroke'), A, A.map(([x, y], i) => (i >= 3 && i <= 5 ? [x - by, y + by] : [x, y])))));
  }
  return s;
}
