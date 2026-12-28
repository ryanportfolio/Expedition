// Showing instead of telling: a pale hand acts out the next thing worth trying, right where it is
// done. It lifts a villager over to the temple, pulls rain out of its card onto a field, taps the sign
// that leads to the neighbours. It waits for a quiet moment, steps aside while the player's own hand is
// busy, and is gone for good once the player has done the thing.
//
// Pure: gestures are described in layer px by src/systems/ui.js and drawn into the interface layer.
import { PAPER, INK, GOLD, px, round, icon, picture } from './theme.js';

/** Seconds one showing takes, with the pause after it. */
export const LOOP = { drag: 3.4, tap: 2.2, rub: 2.6, swish: 2.8 };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
const clamp = (t) => Math.max(0, Math.min(1, t));

/** The hand's place and grip at `t` seconds into gesture g: { x, y, down, on } or null in the pause. */
export function gestureAt(g, t) {
  const loop = LOOP[g.kind], s = ((t % loop) + loop) % loop;
  if (g.kind === 'drag') {
    if (s > 2.9) return null;
    const k = ease(clamp((s - 0.75) / 1.35)), lift = Math.sin(k * Math.PI) * Math.min(34, 8 + Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y) * 0.12);
    return { x: Math.round(g.from.x + (g.to.x - g.from.x) * k), y: Math.round(g.from.y + (g.to.y - g.from.y) * k - lift), down: s > 0.45 && s < 2.25, k };
  }
  if (g.kind === 'swish') { // nothing pressed: a wide sweep, there and back
    const u = (s % 1.4) / 1.4, k = u < 0.5 ? u * 2 : 2 - u * 2, e = k * k * (3 - 2 * k);
    return { x: Math.round(g.from.x - 34 + 68 * e), y: Math.round(g.from.y + 4 - Math.sin(e * Math.PI) * 8), down: false, k: 0 };
  }
  if (g.kind === 'rub') {
    if (s > 2.1) return null;
    return { x: Math.round(g.from.x + Math.sin(s * 9) * 13), y: g.from.y, down: s > 0.25, k: 0 };
  }
  if (s > 1.5) return null;
  return { x: g.from.x + (s < 0.5 ? Math.round((0.5 - s) * 24) : 0), y: g.from.y + (s < 0.5 ? Math.round((0.5 - s) * 24) : 0), down: s > 0.6 && s < 0.95, k: 0 };
}

/** Draws gesture g at time t. `lut` colours the picture of what the hand carries. */
export function drawGesture(c, g, t) {
  const h = gestureAt(g, t);
  if (!h) return null;
  if (g.kind === 'drag') { // the way there, in dots that the hand eats up as it goes
    const n = Math.max(3, Math.round(Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y) / 9));
    const top = Math.min(34, 8 + Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y) * 0.12);
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      if (k <= h.k) continue;
      const x = Math.round(g.from.x + (g.to.x - g.from.x) * k), y = Math.round(g.from.y + (g.to.y - g.from.y) * k - Math.sin(k * Math.PI) * top);
      round(c, x - 1, y - 1, 4, 4, 1, INK[1]);
      round(c, x, y, 2, 2, 0, PAPER[7]);
    }
    ring(c, g.to.x, g.to.y, 9 + (Math.floor(t * 4) % 3));
  }
  // what it carries hangs under the fingers
  if (g.item && h.down) picture(c, g.item, h.x - (g.item.w >> 1), h.y - (g.item.h >> 1) + 4);
  if (g.kind === 'tap') { // a fingertip beside the thing, so the thing stays in sight
    const x = h.x + 5 - (h.down ? 2 : 0), y = h.y + 5 - (h.down ? 2 : 0);
    if (h.down) ring(c, h.x, h.y, 8);
    icon(c, 'glovePoint', x, y);
    icon(c, h.down ? 'mouse' : 'mouseUp', x + 16, y + 3);
    return h;
  }
  const x = h.x - 8, y = h.y - (h.down ? 9 : 13);
  icon(c, h.down ? 'gloveGrab' : 'gloveOpen', x, y);
  if (g.kind !== 'swish') icon(c, h.down ? 'mouse' : 'mouseUp', x + 18, y + 3);
  return h;
}
/** A flat ring on the ground, seen at the game's angle. */
function ring(c, cx, cy, r) {
  for (let a = 0; a < 40; a++) {
    if (a % 5 > 2) continue;
    const x = Math.round(cx + Math.cos((a / 40) * 2 * Math.PI) * r * 1.6), y = Math.round(cy + Math.sin((a / 40) * 2 * Math.PI) * r * 0.8);
    px(c, x, y + 1, INK[1]);
    px(c, x, y, GOLD[3]);
  }
}

/** Seconds one heart or skull takes from the crowd to the goal bar. */
export const FLIGHT = 1.1;
/** What the crowd felt, on its way to the goal bar: f = { name, x, y (layer px), at, side }, `to` the end
 * of the bar's fill. Returns true once it has arrived. */
export function drawFlight(c, f, to, time) {
  const k = (time - f.at) / FLIGHT;
  if (k < 0) return false;
  if (k >= 1) return true;
  const e = k * k * (3 - 2 * k), bow = Math.sin(k * Math.PI);
  const x = Math.round(f.x + (to.x - f.x) * e + f.side * bow * 26), y = Math.round(f.y + (to.y - f.y) * e - bow * 12);
  for (let i = 1; i < 4; i++) { // a short tail
    const q = Math.max(0, k - i * 0.035), g = q * q * (3 - 2 * q), b = Math.sin(q * Math.PI);
    round(c, Math.round(f.x + (to.x - f.x) * g + f.side * b * 26) + 2, Math.round(f.y + (to.y - f.y) * g - b * 12) + 2, 3 - (i >> 1), 3 - (i >> 1), 0, f.name === 'heart' ? GOLD[3] : INK[3]);
  }
  icon(c, f.name, x, y);
  return false;
}
