// Drawing kit for painters/creature.js: a canvas that remembers which body part owns each pixel, and
// the few big solid shapes the giant is made of (rounded boulders and tapered limbs), each lit from
// the upper left in flat steps. Not a painter module: it exports no `sprites`.
//
// Coordinates are sprite-local pixels: x right (forward for the `se` and `ne` facings), y down, origin
// on the ground at the giant's anchor. A shape covers a pixel when the pixel's middle is inside it.
import { idx } from '../palette.js';

export const W = 160, H = 136, OX = 80, OY = 124;
const LIGHT = [-0.52, -0.66, 0.54]; // towards the light: up, left and out of the picture

const HIDE = idx('creature-hide', 0);
export const STONE = (s) => HIDE + Math.max(0, Math.min(7, Math.round(s)));
export const GLOW = (s) => idx('creature-accent', Math.max(0, Math.min(7, s)));

export const lerp = (a, b, t) => a + (b - a) * t;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];

/** Joint and end of a two-bone arm from a towards t, bending to the side `pole` points to. */
export function reach(a, t, L1, L2, pole) {
  let dx = t[0] - a[0], dy = t[1] - a[1], d = Math.hypot(dx, dy) || 1e-6;
  const far = L1 + L2 - 0.01, least = Math.abs(L1 - L2) + 0.5, k = Math.min(far, Math.max(least, d)) / d;
  dx *= k; dy *= k; d *= k;
  const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - along * along));
  let nx = -dy / d, ny = dx / d;
  if (nx * pole[0] + ny * pole[1] < 0) { nx = -nx; ny = -ny; }
  return { joint: [a[0] + (dx / d) * along + nx * h, a[1] + (dy / d) * along + ny * h], end: [a[0] + dx, a[1] + dy] };
}

export function newCanvas() {
  return { data: new Uint8Array(W * H), own: new Uint8Array(W * H) };
}
const at = (x, y) => {
  const X = Math.floor(x + OX), Y = Math.floor(y + OY);
  return X < 0 || Y < 0 || X >= W || Y >= H ? -1 : Y * W + X;
};
export function put(cv, x, y, c, id) {
  const i = at(x, y);
  if (i < 0) return;
  cv.data[i] = c; cv.own[i] = id;
}
export const ownerAt = (cv, x, y) => { const i = at(x, y); return i < 0 ? 0 : cv.own[i]; };
/** Paints only over pixels of part `id`: marks that stay on the stone they are cut into. */
export function mark(cv, x, y, c, id) {
  const i = at(x, y);
  if (i >= 0 && cv.own[i] === id) cv.data[i] = c;
}

/** Flat stone tone for a surface normal: five steps, so a shape reads as one lit solid. */
function tone(nx, ny, nz) {
  const d = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
  return d > 0.91 ? 6 : d > 0.6 ? 5 : d > 0.16 ? 4 : d > -0.24 ? 3 : 2;
}

let within = new Uint8Array(0); // scratch for boulder()
/**
 * A boulder: a superellipse at (cx, cy) with half sizes rx, ry, tilted by `rot`. n 2 is an egg, 3 a
 * squarer block; `taper` widens its top and narrows its foot. `skin(u, v, tone)` may swap the colour of a pixel (moss, markings); u and v run -1..1
 * across the untilted shape. A dark line runs round the whole of it.
 */
export function boulder(cv, id, cx, cy, rx, ry, { rot = 0, n = 2.5, dark = 0, taper = 0, skin = null } = {}) {
  const c = Math.cos(rot), s = Math.sin(rot), R = Math.max(rx, ry) * 1.25 + 1;
  // which pixels are inside, worked out once each, with a rim of outside ones round them
  const X0 = Math.floor(cx - R), Y0 = Math.floor(cy - R), w = Math.floor(cx + R) - X0 + 3, h = Math.floor(cy + R) - Y0 + 3;
  if (within.length < w * h) within = new Uint8Array(w * h * 2);
  within.fill(0, 0, w * h);
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    const px = X0 + i - 0.5 - cx, py = Y0 + j - 0.5 - cy, v = (py * c - px * s) / ry, u = (px * c + py * s) / (rx * (1 - taper * v));
    if (u > 1 || u < -1 || v > 1 || v < -1) continue;
    if (Math.abs(u) ** n + Math.abs(v) ** n <= 1) within[j * w + i] = 1;
  }
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    const at = j * w + i;
    if (!within[at]) continue;
    const x = X0 + i - 1, y = Y0 + j - 1, px = x + 0.5 - cx, py = y + 0.5 - cy;
    if (!within[at + 1] || !within[at - 1] || !within[at + w] || !within[at - w]) { put(cv, x, y, STONE(1), id); continue; }
    const u = (px * c + py * s) / rx, v = (py * c - px * s) / ry;
    const gu = Math.sign(u) * Math.abs(u) ** (n - 1), gv = Math.sign(v) * Math.abs(v) ** (n - 1);
    const nx = gu * c - gv * s, ny = gu * s + gv * c, nz = Math.sqrt(Math.max(0, 1 - Math.min(1, nx * nx + ny * ny)));
    const t = Math.max(2, tone(nx, ny, nz) - dark);
    put(cv, x, y, skin?.(u, v, t, x, y) ?? STONE(t), id);
  }
}

/** A limb: a tapered bar from a (half width ra) to b (rb), round at both ends. */
export function limb(cv, id, a, b, ra, rb, { dark = 0 } = {}) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-6, R = Math.max(ra, rb) + 1;
  const X0 = Math.floor(Math.min(a[0], b[0]) - R), X1 = Math.max(a[0], b[0]) + R, Y0 = Math.floor(Math.min(a[1], b[1]) - R), Y1 = Math.max(a[1], b[1]) + R;
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
    const px = x + 0.5 - a[0], py = y + 0.5 - a[1], t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
    const ex = px - dx * t, ey = py - dy * t, r = lerp(ra, rb, t), d = Math.hypot(ex, ey);
    if (d > r) continue;
    if (d > r - 1) { put(cv, x, y, STONE(1), id); continue; }
    const nx = ex / r, ny = ey / r;
    put(cv, x, y, STONE(Math.max(2, tone(nx, ny, Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))) - dark)), id);
  }
}

/** A 1 px line through the points, each pixel painted by `paint(x, y, i)`. */
export function stroke(pts, paint) {
  let i = 0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let j = k ? 1 : 0; j <= n; j++) paint(lerp(x0, x1, j / n), lerp(y0, y1, j / n), i++);
  }
}

/** Closes the figure with a dark line just outside it, so it stands out from any ground. */
export function ring(cv) {
  const { data, own } = cv, ink = STONE(0), add_ = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++)
    if (!data[i] && ((data[i - 1] && own[i - 1] < 64) || (data[i + 1] && own[i + 1] < 64) || (data[i - W] && own[i - W] < 64) || (data[i + W] && own[i + W] < 64))) add_.push(i);
  for (const i of add_) { data[i] = ink; own[i] = 63; }
}
