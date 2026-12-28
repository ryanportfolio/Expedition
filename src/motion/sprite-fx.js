// Sprite variants for motion: turned, squashed, swaying and dissolving copies of a painted sprite.
//
// Every variant is made of the source's own palette indices (nearest-neighbour sampling, no
// blending), so it recolours through the LUT like the original and stays pixel art. Variants are
// computed once per source sprite and kept in a WeakMap; callers must treat them as read-only.
// The step and level counts are small on purpose: that is what bounds the memory.
import { createSprite, trim } from '../art/sprite.js';

export const ROT_STEP = Math.PI / 24;
const MAX_ROT = 12; // a quarter turn either way

const memo = new WeakMap(); // source sprite -> Map(key -> variant)
function cached(sprite, key, make) {
  let m = memo.get(sprite);
  if (!m) memo.set(sprite, m = new Map());
  let out = m.get(key);
  if (!out) m.set(key, out = make());
  return out;
}

const whole = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v) || 0));

/** Top centre of the opaque pixels: the opaque pixel of the top row nearest that row's middle. */
function topPixel(s) {
  const first = s.data.findIndex((v) => v !== 0);
  if (first < 0) return { x: s.ax, y: s.ay };
  const y = Math.floor(first / s.w), x0 = first % s.w;
  let x1 = x0;
  for (let x = x0; x < s.w; x++) if (s.data[y * s.w + x]) x1 = x;
  const mid = (x0 + x1) / 2;
  let best = x0;
  for (let x = x0; x <= x1; x++) if (s.data[y * s.w + x] && Math.abs(x - mid) < Math.abs(best - mid)) best = x;
  return { x: best, y };
}

const MAX_PINCH = 4; // px; a larger gap that closes is a real gap (an arm against a body), not noise

/** Transparent areas shut in by opaque pixels on all sides: a list of lists of data indices. */
function holes(s) {
  const { w, h, data } = s, seen = new Uint8Array(w * h), found = [];
  for (let start = 0; start < data.length; start++) {
    if (data[start] || seen[start]) continue;
    const area = [start];
    let open = false;
    seen[start] = 1;
    for (let k = 0; k < area.length; k++) {
      const i = area[k], x = i % w;
      if (x === 0 || x === w - 1 || i < w || i >= data.length - w) open = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= data.length || data[j] || seen[j]) continue;
        seen[j] = 1;
        area.push(j);
      }
    }
    if (!open) found.push(area);
  }
  return found;
}

/**
 * Sprite turned by `step` * ROT_STEP (whole steps, -12..12, positive = clockwise on screen).
 * pivot 'anchor' turns about (ax, ay); 'top' turns about the top centre of the opaque pixels, for
 * things hanging from a hand. Blitted at the same x, y, the pivot pixel stays where it was.
 */
export function rotateSprite(sprite, step, pivot = 'anchor') {
  const n = whole(step, -MAX_ROT, MAX_ROT);
  if (!n) return sprite;
  const top = pivot === 'top';
  return cached(sprite, `r${top ? 't' : 'a'}${n}`, () => {
    const { w, h, data } = sprite;
    const { x: px, y: py } = top ? topPixel(sprite) : { x: sprite.ax, y: sprite.ay };
    const cos = Math.cos(n * ROT_STEP), sin = Math.sin(n * ROT_STEP);
    // Bounds of the turned corners, relative to the pivot pixel.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const cx of [-px, w - 1 - px]) for (const cy of [-py, h - 1 - py]) {
      const rx = cx * cos - cy * sin, ry = cx * sin + cy * cos;
      x0 = Math.min(x0, rx); x1 = Math.max(x1, rx); y0 = Math.min(y0, ry); y1 = Math.max(y1, ry);
    }
    x0 = Math.floor(x0) - 1; y0 = Math.floor(y0) - 1; x1 = Math.ceil(x1) + 1; y1 = Math.ceil(y1) + 1;
    // The anchor keeps its offset from the pivot, so the pivot pixel does not move on screen.
    const out = createSprite(x1 - x0 + 1, y1 - y0 + 1, sprite.ax - px - x0, sprite.ay - py - y0);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const sx = Math.round(x * cos + y * sin) + px, sy = Math.round(y * cos - x * sin) + py;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      out.data[(y - y0) * out.w + (x - x0)] = data[sy * w + sx];
    }
    // Sampling can pinch a notch in the outline shut and leave a small hole the source does not
    // have: close it with the pixel beside it. Holes the source does have stay.
    const had = holes(sprite).flat();
    for (const hole of holes(out)) {
      if (hole.length > MAX_PINCH) continue;
      for (const i of hole.sort((a, b) => a - b)) {
        const x = (i % out.w) + x0, y = Math.floor(i / out.w) + y0;
        const sx = Math.round(x * cos + y * sin) + px, sy = Math.round(y * cos - x * sin) + py;
        if (!had.includes(sy * w + sx)) out.data[i] = out.data[i - 1];
      }
    }
    return trim(out);
  });
}

/** Sprite turned any number of whole steps about its middle, for things that somersault. Blitted at the same
 * x, y its middle stays where it was. */
export function turnSprite(sprite, step) {
  const FULL = Math.round((Math.PI * 2) / ROT_STEP), n = ((Math.round(step) % FULL) + FULL) % FULL;
  if (!n) return sprite;
  return cached(sprite, `t${n}`, () => {
    const s = trim(sprite), cos = Math.cos(n * ROT_STEP), sin = Math.sin(n * ROT_STEP);
    const mx = (s.w - 1) / 2, my = (s.h - 1) / 2, r = Math.ceil(Math.hypot(s.w, s.h) / 2);
    const out = createSprite(2 * r + 1, 2 * r + 1, r + Math.round(s.ax - mx), r + Math.round(s.ay - my));
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const sx = Math.round(x * cos + y * sin + mx), sy = Math.round(y * cos - x * sin + my);
      if (sx >= 0 && sy >= 0 && sx < s.w && sy < s.h) out.data[(y + r) * out.w + x + r] = s.data[sy * s.w + sx];
    }
    return trim(out);
  });
}

const SQUASH_W = [1, 1.09, 1.2], SQUASH_H = [1, 0.91, 0.8];

/**
 * Shorter and wider: level 1 mild, 2 strong. The lowest opaque row (the feet) stays on its screen
 * row and the anchor column stays put. Always at least `level` px of change, so it shows on a
 * villager too.
 */
export function squashSprite(sprite, level) {
  const n = whole(level, 0, 2);
  if (!n) return sprite;
  return cached(sprite, `q${n}`, () => {
    const s = trim(sprite);
    const w = Math.max(s.w + n, Math.round(s.w * SQUASH_W[n]));
    const h = Math.max(1, Math.min(s.h - n, Math.round(s.h * SQUASH_H[n])));
    const ax = Math.floor(((s.ax + 0.5) * w) / s.w);
    const out = createSprite(w, h, ax, s.ay - (s.h - h));
    for (let y = 0; y < h; y++) {
      const sy = s.h - 1 - Math.floor(((h - 1 - y + 0.5) * s.h) / h);
      for (let x = 0; x < w; x++) out.data[y * w + x] = s.data[sy * s.w + Math.floor(((x + 0.5) * s.w) / w)];
    }
    return out;
  });
}

/** Taller and narrower by a tenth: something snatched up. The feet stay on their row. */
export function stretchSprite(sprite) {
  return cached(sprite, 'x', () => {
    const s = trim(sprite);
    const w = s.w > 6 ? Math.min(s.w - 1, Math.round(s.w * 0.9)) : s.w, h = Math.max(s.h + 1, Math.round(s.h * 1.12));
    const out = createSprite(w, h, Math.floor(((s.ax + 0.5) * w) / s.w), s.ay + (h - s.h));
    for (let y = 0; y < h; y++) {
      const sy = Math.floor(((y + 0.5) * s.h) / h);
      for (let x = 0; x < w; x++) out.data[y * w + x] = s.data[sy * s.w + Math.floor(((x + 0.5) * s.w) / w)];
    }
    return out;
  });
}

/**
 * Tree with its crown leaning: k = -1 left, 0 still, 1 right. Whole rows shift, so nothing tears:
 * the trunk and anchor stay, the crown moves 1 px, and the very top of a full tree 2 px.
 */
export function swaySprite(sprite, k) {
  const n = whole(k, -1, 1);
  if (!n) return sprite;
  return cached(sprite, `s${n}`, () => {
    const s = trim(sprite);
    const out = createSprite(s.w + 4, s.h, s.ax + 2, s.ay);
    const tall = Math.max(1, s.ay);
    for (let y = 0; y < s.h; y++) {
      const up = (s.ay - y) / tall; // 0 at the anchor row, 1 at the top
      const shift = up > 0.8 && tall >= 20 ? 2 : up > 0.4 ? 1 : 0;
      out.data.set(s.data.subarray(y * s.w, (y + 1) * s.w), y * out.w + 2 + n * shift);
    }
    return trim(out);
  });
}

const KEEP = [1, 0.75, 0.48, 0.24, 0.08]; // share of pixels left per dissolve level

/** Sprite with a scattered share of its pixels gone: level 0 (whole) to 4 (nearly gone). */
export function dissolveSprite(sprite, level) {
  const n = whole(level, 0, 4);
  if (!n) return sprite;
  return cached(sprite, `d${n}`, () => {
    const out = createSprite(sprite.w, sprite.h, sprite.ax, sprite.ay);
    for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
      const i = y * out.w + x;
      // The hash is per pixel, not per level, so a pixel that went stays gone at the next level.
      let q = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77);
      q = Math.imul(q ^ (q >>> 15), 0x2c1b3c6d);
      q ^= q >>> 13;
      if ((q >>> 0) / 4294967296 < KEEP[n]) out.data[i] = sprite.data[i];
    }
    return out;
  });
}
