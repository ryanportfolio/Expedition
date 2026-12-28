// Small pixel helpers for the miracles' own drawing. Colours are 0xAABBGGRR, as in the view buffer.
// Everything here writes whole game pixels straight into ctx.buf and allocates nothing.

export const rgb = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
export const hex = (h) => { const n = parseInt(h.slice(1), 16); return rgb(n >> 16, (n >> 8) & 255, n & 255); };

/** Mixes share k (0..256) of colour c into pixel i. */
export function mix(buf, i, c, k) {
  const b = buf[i], j = 256 - k;
  buf[i] = 0xff000000
    | ((((b & 0xff00ff) * j + (c & 0xff00ff) * k) >>> 8) & 0xff00ff)
    | ((((b >>> 8) & 255) * j + ((c >>> 8) & 255) * k) & 0xff00);
}

/** Adds r, g, b to pixel i, stopping at white. */
export function add(buf, i, r, g, b) {
  const c = buf[i], R = (c & 255) + r, G = ((c >>> 8) & 255) + g, B = ((c >>> 16) & 255) + b;
  buf[i] = 0xff000000 | ((B > 255 ? 255 : B) << 16) | ((G > 255 ? 255 : G) << 8) | (R > 255 ? 255 : R);
}

/** Share kr, kg, kb (of 256) of pixel i is left. */
export function dim(buf, i, kr, kg, kb) {
  const c = buf[i];
  buf[i] = 0xff000000 | ((((c >>> 16) & 255) * kb & 0xff00) << 8) | (((c >>> 8) & 255) * kg & 0xff00) | (((c & 255) * kr) >> 8);
}

/** 0..1 from three integers: the same everywhere, for looks that must not touch game.rng. */
export function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth noise that repeats every 64 cells, from a table so hot loops can afford it.
const N = 64, GRID = new Float32Array(N * N);
for (let i = 0; i < GRID.length; i++) GRID[i] = hash(i, 71);
/** Value noise 0..1 at (x, y), repeating every `py` cells in y (at most 64). */
export function noise(x, y, py = N) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const y0 = (((yi % py) + py) % py) * N, y1 = ((((yi + 1) % py) + py) % py) * N, x0 = xi & 63, x1 = (xi + 1) & 63;
  const a = GRID[y0 + x0], b = GRID[y0 + x1], c = GRID[y1 + x0], d = GRID[y1 + x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Rings of light by size, so an additive glow is a table look-up per pixel.
const glows = new Map();
function glowTable(rx, ry) {
  const key = rx * 1000 + ry;
  let t = glows.get(key);
  if (t) return t;
  t = new Uint8Array((2 * rx + 1) * (2 * ry + 1));
  for (let y = -ry, i = 0; y <= ry; y++) for (let x = -rx; x <= rx; x++, i++) {
    const d = 1 - Math.hypot(x / rx, y / ry);
    t[i] = d <= 0 ? 0 : Math.ceil(d * d * 8) * 32 - 1; // eight flat rings, like the lamplight
  }
  glows.set(key, t);
  return t;
}
const AR = new Int32Array(8), AG = new Int32Array(8), AB = new Int32Array(8); // what each ring adds
/** Adds a soft elliptical light at view pixel (cx, cy); r, g, b is what its middle adds. */
export function glow(ctx, cx, cy, rx, ry, r, g, b) {
  const t = glowTable(rx, ry), W = 2 * rx + 1, { buf, w, h } = ctx;
  for (let i = 0; i < 8; i++) { const k = i * 32 + 31; AR[i] = (r * k) >> 8; AG[i] = (g * k) >> 8; AB[i] = (b * k) >> 8; }
  const x0 = Math.max(0, rx - cx), x1 = Math.min(W, w - cx + rx);
  for (let y = Math.max(0, ry - cy), end = Math.min(2 * ry + 1, h - cy + ry); y < end; y++) {
    const row = y * W, out = (cy - ry + y) * w + cx - rx;
    let edge = 0;
    while (edge < rx && !t[row + edge]) edge++; // the corners of the box hold nothing, the same on both sides
    for (let x = Math.max(x0, edge), stop = Math.min(x1, W - edge); x < stop; x++) {
      const k = t[row + x];
      if (!k) continue;
      const i = k >> 5, c = buf[out + x], R = (c & 255) + AR[i], G = ((c >>> 8) & 255) + AG[i], B = ((c >>> 16) & 255) + AB[i];
      buf[out + x] = 0xff000000 | ((B > 255 ? 255 : B) << 16) | ((G > 255 ? 255 : G) << 8) | (R > 255 ? 255 : R);
    }
  }
}

const filled = new WeakMap(); // picture -> its solid runs: row, first column, column past the last
function runsOf(pic) {
  let runs = filled.get(pic);
  if (runs) return runs;
  const out = [];
  for (let y = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++) if (pic.data[y * pic.w + x]) {
    const from = x;
    while (x < pic.w && pic.data[y * pic.w + x]) x++;
    out.push(y, from, x);
  }
  filled.set(pic, (runs = Int32Array.from(out)));
  return runs;
}
/** Draws a baked picture { w, h, ax, ay, data: Uint32Array (0 = clear) } with its anchor at (vx, vy). */
export function stampRgb(ctx, pic, vx, vy, flip = false) {
  const { buf, w, h } = ctx, left = flip ? vx - (pic.w - 1 - pic.ax) : vx - pic.ax, top = vy - pic.ay;
  const { data } = pic, W = pic.w, runs = runsOf(pic);
  // column c of the picture lands on `left` + c, or counted from the other side when it is flipped
  const c0 = flip ? Math.max(0, left + W - w) : Math.max(0, -left), c1 = flip ? Math.min(W, left + W) : Math.min(W, w - left);
  for (let k = 0; k < runs.length; k += 3) {
    const y = top + runs[k];
    if (y < 0) continue;
    if (y >= h) return;
    const src = runs[k] * W;
    for (let c = Math.max(c0, runs[k + 1]), end = Math.min(c1, runs[k + 2]), out = y * w + (flip ? left + W - 1 - c : left + c), d = flip ? -1 : 1; c < end; c++, out += d) buf[out] = data[src + c];
  }
}
