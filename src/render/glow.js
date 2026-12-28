// A faster Painter.glow for pixelfx, writing the same light buffer bytes. Adapted from pixelfx's
// glow() and add() (src/core/painter.js), Copyright (c) 2026 Patch, MIT License.
//
// pixelfx's glow(x, y, r, c, k) visits every pixel of the square round the glow's centre and calls
// add(sx, sy, c, f * f * k) for those inside the radius (f = 1 - distance / r). add() multiplies by the
// painter's fade and light strength, drops the pixel when the result is 0.004 or less or the pixel is
// outside the frame, and otherwise adds the color to the light buffer, clamped at 255 per channel.
// Glows are a large share of effect painting (each burning tree throws three big ones, about 50, 90
// and 100 px across), and much of the square adds nothing: its corners lie outside the radius, the
// rim falls under the 0.004 cut, and part of it is often outside the frame.
//
// This version runs the same arithmetic on the same pixels in the same order, minus the ones that
// cannot be written:
// - rows and columns outside the frame (add() returns for them);
// - pixels farther from the centre than re = r * (1 - q) + 1, where q = sqrt(0.004 / (k * strength)) is
//   the f below which f * f * k * strength <= 0.004. The pixel margin (1 px against radii of at most a
//   few hundred) dwarfs floating point error, so every pixel left out fails add()'s cut in the original.
// Every visited pixel still goes through the original's two tests (inside the radius, above the cut).
// The original touches nothing but the light buffer, so the results are byte for byte the same (the
// comparison is described in docs/architecture.md, "Performance"). A NaN strength, which the
// original turns into writes, goes to the original.
import { Painter } from 'pixelfx';

const original = Painter.prototype.glow;

export function glow(x, y, r, c, k = 0.5) {
  if (r < 1 || k <= 0.004) return;
  const ks = this.fade * this.lightK; // add(): k *= this.fade * this.lightK
  if (ks * k <= 0.004) return; // no pixel can pass add()'s cut (f <= 1)
  if (!(ks * k > 0.004)) return original.call(this, x, y, r, c, k);
  const cx = this.toX(x, y), cy = this.toY(x, y);
  const re = Math.min(r, r * (1 - Math.sqrt(0.004 / (k * ks)))) + 1;
  const ox = this.ox, oy = this.oy, w = this.w, L = this.L;
  const y0 = Math.max(Math.floor(cy - r), Math.floor(cy - re), oy);
  const y1 = Math.min(Math.ceil(cy + r), Math.ceil(cy + re), oy + this.h - 1);
  const cr = c & 255, cg = (c >>> 8) & 255, cb = (c >>> 16) & 255;
  for (let sy = y0; sy <= y1; sy++) {
    const DY = sy + 0.5 - cy, dy = DY / r, half = Math.sqrt(Math.max(0, re * re - DY * DY));
    const x0 = Math.max(Math.floor(cx - r), Math.floor(cx - half - 1), ox);
    const x1 = Math.min(Math.ceil(cx + r), Math.ceil(cx + half + 1), ox + w - 1);
    const row = (sy - oy) * w - ox;
    for (let sx = x0; sx <= x1; sx++) {
      const dx = (sx + 0.5 - cx) / r, d = dx * dx + dy * dy;
      if (d >= 1) continue;
      const f = 1 - Math.sqrt(d);
      const kk = f * f * k * ks;
      if (kk <= 0.004) continue;
      const i = row + sx, v = L[i];
      const R = Math.min(255, (v & 255) + cr * kk) | 0;
      const G = Math.min(255, ((v >>> 8) & 255) + cg * kk) | 0;
      const B = Math.min(255, ((v >>> 16) & 255) + cb * kk) | 0;
      L[i] = (255 << 24) | (B << 16) | (G << 8) | R;
    }
  }
}

// Three more of the painter's own methods, the same way: each() visits the pixels of a box, add() lights
// one and blendPx() lays a translucent one. An effect that is not rotated (cs 1, sn 0: every one here) needs no rotation
// worked out for each pixel, and (dx * 1 + dy * 0) * fx is exactly dx * fx.
const eachTurned = Painter.prototype.each;
function each(x0, y0, x1, y1, fn) {
  if (this.cs !== 1 || this.sn !== 0) return eachTurned.call(this, x0, y0, x1, y1, fn);
  const { tx, ty, fx, ox, oy } = this, ax = tx + x0 * fx, bx = tx + x1 * fx;
  const sx0 = Math.max(Math.floor(Math.min(ax, bx)), ox), sx1 = Math.min(Math.ceil(Math.max(ax, bx)), ox + this.w - 1);
  const sy0 = Math.max(Math.floor(ty + Math.min(y0, y1)), oy), sy1 = Math.min(Math.ceil(ty + Math.max(y0, y1)), oy + this.h - 1);
  for (let sy = sy0; sy <= sy1; sy++) {
    const ly = sy + 0.5 - ty;
    for (let sx = sx0; sx <= sx1; sx++) fn((sx + 0.5 - tx) * fx, ly, sx, sy);
  }
}
function add(sx, sy, c, k = 1) {
  k *= this.fade * this.lightK;
  if (k <= 0.004) return;
  const x = sx - this.ox, y = sy - this.oy;
  if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
  const i = y * this.w + x, d = this.L[i];
  const r = (d & 255) + (c & 255) * k, g = ((d >>> 8) & 255) + ((c >>> 8) & 255) * k, b = ((d >>> 16) & 255) + ((c >>> 16) & 255) * k;
  this.L[i] = 0xff000000 | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
}
function blendPx(sx, sy, c, a) {
  a *= this.fade;
  if (!c || a <= 0.004) return;
  const x = sx - this.ox, y = sy - this.oy;
  if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
  const i = y * this.w + x, d = this.C[i], da = (d >>> 24) / 255, oa = a + da * (1 - a), k = a / oa, j = 1 - k;
  this.C[i] = (((oa * 255) & 255) << 24)
    | ((((c >>> 16) & 255) * k + ((d >>> 16) & 255) * j & 255) << 16)
    | ((((c >>> 8) & 255) * k + ((d >>> 8) & 255) * j & 255) << 8)
    | ((c & 255) * k + (d & 255) * j & 255);
}

// And its filled discs, circle() (hard pixels) and disc() (translucent ones), when colour and alpha are
// plain numbers, as they are for the hundred puffs of a blast: the original asks two functions and an
// arctangent for each pixel to arrive at the same two numbers.
const circleOf = Painter.prototype.circle, discOf = Painter.prototype.disc;
const plain = (p, r, c, a) => p.cs === 1 && p.sn === 0 && typeof c === 'number' && typeof a === 'number' && r >= 0.6;
function fill(p, cx, cy, r, c, a, soft) {
  const { tx, ty, fx, ox, oy, w } = p, at = tx + cx * fx, C = p.C, solid = !soft && a * p.fade >= 1;
  const sx0 = Math.max(Math.floor(at - r) - 1, ox), sx1 = Math.min(Math.ceil(at + r) + 1, ox + w - 1);
  const sy0 = Math.max(Math.floor(ty + cy - r) - 1, oy), sy1 = Math.min(Math.ceil(ty + cy + r) + 1, oy + p.h - 1);
  for (let sy = sy0; sy <= sy1; sy++) {
    const dy = sy + 0.5 - ty - cy, row = (sy - oy) * w - ox;
    for (let sx = sx0; sx <= sx1; sx++) {
      const dx = (sx + 0.5 - tx) * fx - cx;
      if (dx * dx + dy * dy > r * r) continue;
      if (solid) C[row + sx] = c; else if (soft) p.blendPx(sx, sy, c, a); else p.put(sx, sy, c, a);
    }
  }
}
function circle(cx, cy, r, c, a = 1) {
  if (!plain(this, r, c, a)) return circleOf.call(this, cx, cy, r, c, a);
  if (c) fill(this, cx, cy, r, c, a, false);
}
function disc(cx, cy, r, c, a) {
  if (!plain(this, r, c, a)) return discOf.call(this, cx, cy, r, c, a);
  if (c) fill(this, cx, cy, r, c, a, true);
}

/** Puts these on pixelfx's Painter, for every effect. */
export function installGlow() {
  Object.assign(Painter.prototype, { glow, each, blendPx, add, circle, disc });
}
