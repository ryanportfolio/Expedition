// The course of a day: where the sun stands, how strong its shadows are, what colour the light has
// and how far lamps and windows are lit. Pure functions of a time in seconds, so any moment can be
// drawn on its own. Only the picture changes: nobody sleeps, works or walks differently at night.
import { RAMP, SHADES } from '../art/palette.js';
import { packRGBA } from '../art/lut.js';

export const DAY = 480; // seconds from one evening to the next
const STEPS = 960; // moments of a day that are told apart

// share of the day | light r, g, b | shadow px per px of height: right, down | shadow depth | lamps
const KEYS = [
  [0.00, 1.00, 1.00, 1.00, 1.4, 0.38, 1.0, 0.0], // golden evening: the look the game opens with
  [0.07, 1.02, 0.94, 0.88, 1.8, 0.36, 1.0, 0.0], // the lamps are lit from here on
  [0.12, 1.04, 0.86, 0.74, 2.1, 0.34, 0.9, 0.35], // sunset
  [0.20, 0.60, 0.65, 0.95, 2.1, 0.34, 0.0, 1.0], // blue night
  [0.30, 0.55, 0.61, 0.93, 0.0, 0.34, 0.0, 1.0],
  [0.40, 0.60, 0.65, 0.95, -2.1, 0.34, 0.0, 1.0],
  [0.47, 0.98, 0.86, 0.86, -2.1, 0.34, 0.8, 0.3], // rosy dawn
  [0.56, 1.00, 0.98, 0.94, -1.3, 0.38, 1.0, 0.0],
  [0.76, 1.03, 1.03, 1.00, 0.3, 0.42, 0.85, 0.0], // noon
  [1.00, 1.00, 1.00, 1.00, 1.4, 0.38, 1.0, 0.0],
];

/** The light at `seconds` into the first day: { step, tint: [r, g, b], reach, drop, depth, lamps }. */
export function lightAt(seconds) {
  const step = ((Math.round((seconds / DAY) * STEPS) % STEPS) + STEPS) % STEPS, p = step / STEPS;
  let i = 1;
  while (KEYS[i][0] < p) i++;
  const a = KEYS[i - 1], b = KEYS[i], u = (p - a[0]) / (b[0] - a[0]), v = a.map((n, k) => n + (b[k] - n) * u);
  return { step, tint: [v[1], v[2], v[3]], reach: Math.round(v[4] * 10) / 10, drop: Math.round(v[5] * 50) / 50, depth: v[6], lamps: v[7] };
}

/** The opening light, and the only one while the day stands still (scenarios, node checks). */
export const EVENING = lightAt(0);

const LAMP = [[122, 62, 18], [150, 82, 24], [184, 108, 34], [214, 138, 46], [238, 168, 64], [252, 198, 92], [255, 222, 134], [255, 240, 184]];
const GLASS = 1 + RAMP.glass * SHADES;

/** `lut` seen in light `l`. */
export function tintLut(lut, l) {
  const out = new Uint32Array(256), [r, g, b] = l.tint;
  for (let i = 1; i < 256; i++) {
    const c = lut[i];
    if (!c) continue;
    let R = Math.min(255, (c & 255) * r), G = Math.min(255, ((c >>> 8) & 255) * g), B = Math.min(255, ((c >>> 16) & 255) * b);
    if (i >= GLASS && i < GLASS + SHADES) {
      const w = LAMP[i - GLASS];
      R += (w[0] - R) * l.lamps; G += (w[1] - G) * l.lamps; B += (w[2] - B) * l.lamps;
    }
    out[i] = packRGBA(Math.round(R), Math.round(G), Math.round(B), c >>> 24);
  }
  return out;
}
