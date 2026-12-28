// The small stance. Over people, animals and the things of a tale the open hand draws itself in: about 60% of
// its size, coming from the lower right, with nothing of it within CLEAR screen px of the pointer nor on the
// thing it points at. It grows back as it grips, throws, casts or pets. Looks only.
//
// The small hand is baked for each zoom (hand-near-2, -3, -4 in scripts/bake-hand.mjs), so its rim stays
// crisp; the few frames between the two sizes are resampled, nearest pixel, once each, and kept.
import { createSprite } from '../art/sprite.js';
import { getSprite, listSprites } from '../art/registry.js';

export const CLEAR = 40; // screen px round the pointer the small hand stays out of
export const SHRINK = 5; // steps between full size and small
const AWAY = [0.8, 0.6]; // the way it backs off: to its own side, and down
const FAR = 60; // view px it backs off at most

let names = null;
/** The baked small hand for a display scale, or null where the art is not loaded (node checks). */
export function nearHand(scale) {
  names ??= new Set(listSprites().filter((n) => n.startsWith('hand-near')));
  const name = `hand-near-${Math.min(4, Math.max(2, scale))}`;
  return names.has(name) ? getSprite(name) : null;
}

const sizes = new WeakMap(); // sprite -> Map(size in 1/64 -> resampled sprite)
/** `sprite` at `size` (0..1) of itself about its anchor. */
export function sized(sprite, size) {
  const key = Math.round(size * 64);
  if (key >= 64) return sprite;
  let m = sizes.get(sprite);
  if (!m) sizes.set(sprite, (m = new Map()));
  let out = m.get(key);
  if (out) return out;
  const k = key / 64, { w, h, ax, ay, data } = sprite, x0 = Math.floor(-ax * k), y0 = Math.floor(-ay * k);
  out = createSprite(Math.ceil((w - ax) * k) - x0, Math.ceil((h - ay) * k) - y0, -x0, -y0);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    const X = Math.floor((x + x0 + 0.5) / k + ax), Y = Math.floor((y + y0 + 0.5) / k + ay);
    if (X >= 0 && Y >= 0 && X < w && Y < h) out.data[y * out.w + x] = data[Y * w + X];
  }
  m.set(key, out);
  return out;
}

/** Is a pixel of the sprite, moved by (dx, dy), on the box or in the circle of radius r round the pointer? */
function hides(s, flip, dx, dy, r, box) {
  const at = (x, y) => {
    const c = (flip ? -(x - dx) : x - dx) + s.ax, q = y - dy + s.ay;
    return c >= 0 && q >= 0 && c < s.w && q < s.h && s.data[q * s.w + c] !== 0;
  };
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r && at(x, y)) return true;
  if (box) for (let y = box[1]; y <= box[3]; y++) for (let x = box[0]; x <= box[2]; x++) if (at(x, y)) return true;
  return false;
}

const last = { key: '', dx: 0, dy: 0 };
/** How far (view px) the sprite has to back off from the pointer. `box`: [x0, y0, x1, y1] of the thing pointed at,
 * in view px from the pointer, or null. `flip`: it comes from the right. */
export function backOff(s, flip, scale, box) {
  const r = Math.ceil(CLEAR / scale), key = `${s.w},${s.h},${s.ax}|${flip}|${r}|${box}`;
  if (key === last.key) return last;
  let n = 0;
  for (; n < FAR; n++) if (!hides(s, flip, Math.round((flip ? 1 : -1) * AWAY[0] * n), Math.round(AWAY[1] * n), r, box)) break;
  Object.assign(last, { key, dx: Math.round((flip ? 1 : -1) * AWAY[0] * n), dy: Math.round(AWAY[1] * n) });
  return last;
}
