// Finding where a scene of the voyage is best filmed: an open, level place that nothing tall stands in front
// of, and how near the camera goes for a window of this size. Reads the world, changes nothing.
import { SCALES } from '../engine/display.js';

const NEAR = 270; // game px of height a close shot shows, about
const HALF = 32, TALL = 72; // px of the one in the middle: a giant, or a glove with room round it
const PERSON = 40; // px over the ground that must be seen: a glove, a crowd

/** The display scale at which the view is about `high` game px high. */
export function scaleFor(display, high = NEAR) {
  const want = display.devH / high;
  return SCALES.reduce((a, b) => (Math.abs(Math.log(b / want)) < Math.abs(Math.log(a / want)) ? b : a));
}
/** The next wider one. */
export const wider = (scale) => SCALES[Math.max(0, SCALES.indexOf(scale) - 1)];

/** Px a thing in the world stands high and wide. Houses that nobody has looked at yet have no picture. */
function size(e) {
  if (e.sprite?.h) return { w: e.sprite.w, h: e.sprite.ay ?? e.sprite.h };
  if (e.kind === 'tree') return { w: 24, h: 34 };
  const f = Math.max(e.fw ?? 2, e.fh ?? 2);
  return { w: f * 32, h: e.type === 'wonder' ? 150 : e.type === 'temple' || e.type === 'windmill' ? 84 : e.type === 'field' || e.type === 'garden' ? 6 : 26 + f * 12 };
}

/** What may stand in the way of a shot round (x, y). */
export const things = (world, x, y, r) => ['building', 'tree'].flatMap((kind) => world.query({ kind, x, y, r })).map((e) => ({ x: e.x, y: e.y, z: e.z ?? world.heightAt(e.x, e.y), ...size(e), tree: e.kind === 'tree' }));

/** How much of a crowd `r` tiles round (x, y) is hidden behind `list`: 0 nothing, 1 and more as good as all. */
export function hidden(list, x, y, z, r) {
  const L = -r * 20, R = r * 20, T = -PERSON - r * 5, B = r * 9;
  let sum = 0;
  for (const e of list) {
    const dx = (e.x - e.y - x + y) * 16, dy = (e.x + e.y - x - y) * 8 - (e.z - z) * 8;
    if (dy <= 0) continue; // behind it
    const wide = Math.min(R, dx + e.w / 2) - Math.max(L, dx - e.w / 2), high = Math.min(B, dy) - Math.max(T, dy - e.h);
    if (wide <= 0 || high <= 0) continue;
    sum += (wide * high) / ((R - L) * (B - T)); // and twice over what hides the one in the middle
    const mw = Math.min(HALF, dx + e.w / 2) - Math.max(-HALF, dx - e.w / 2), mh = Math.min(8, dy) - Math.max(-TALL, dy - e.h);
    if (mw > 0 && mh > 0) sum += (2 * mw * mh) / (2 * HALF * (TALL + 8));
  }
  return sum;
}

/** The best place for a crowd of radius `r` within `reach` tiles of (x, y). open(x, y): can somebody stand there?
 * `close`: how much each tile from (x, y) counts against it. */
export function clearing(world, open, { x, y }, r, reach, close = 0.08) {
  const list = things(world, x, y, reach + 16), trees = list.filter((e) => e.tree);
  // which tiles somebody can stand on, looked up once
  const side = 2 * Math.ceil(reach + r + 2) + 1, x0 = Math.floor(x) - (side >> 1), y0 = Math.floor(y) - (side >> 1), level = new Float32Array(side * side).fill(NaN);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) if (open(x0 + i + 0.5, y0 + j + 0.5)) level[j * side + i] = world.heightAt(x0 + i + 0.5, y0 + j + 0.5);
  for (const e of trees) { const i = Math.floor(e.x) - x0, j = Math.floor(e.y) - y0; if (i >= 0 && j >= 0 && i < side && j < side) level[j * side + i] = NaN; }
  let best = null, bs = Infinity;
  for (let ty = Math.floor(y) - reach; ty <= y + reach; ty++) for (let tx = Math.floor(x) - reach; tx <= x + reach; tx++) {
    const px = tx + 0.5, py = ty + 0.5;
    if (!open(px, py)) continue;
    const z = world.heightAt(px, py);
    let free = 0, n = 0;
    for (let q = 1; q <= r; q++) for (let k = 0; k < 8 * q; k++) {
      const a = (k / (8 * q)) * 6.2832, i = Math.floor(px + Math.cos(a) * q) - x0, j = Math.floor(py + Math.sin(a) * q) - y0;
      n++;
      if (Math.abs(level[j * side + i] - z) <= 1) free++; // NaN: no
    }
    const score = Math.hypot(px - x, py - y) * close + 3 * hidden(list, px, py, z, r) + 4.5 * (1 - free / n);
    if (score < bs) { bs = score; best = { x: px, y: py }; }
  }
  return best ?? { x, y };
}
