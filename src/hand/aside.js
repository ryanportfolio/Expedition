// The hand keeps out of the way. Whatever says something this frame (a thought or speech bubble, the giant's
// face and the notes by its head) puts its rectangle in ctx.keep; when the hand would lie on one it comes from
// the other side instead (its own side is the right), and where both sides are taken it goes thin as breath. Looks only.
import { mix } from '../miracles/paint.js';

const THIN = 132; // of 256: how much of the hand is left where nothing helps
const TOUCH = 18; // px^2 of a rectangle the hand may cover before it moves
const RATE = 14, BACK = 0.5; // 1/s; seconds its usual side has to be clear before it goes back

/** The part of a hand sprite that hides things, from its anchor: not the loose motes round the wrist. */
const bodyOf = (s, flip) => {
  const x0 = Math.round(s.w * 0.24) - s.ax, x1 = s.w - 3 - s.ax, y0 = Math.round(s.h * 0.06) - s.ay, y1 = Math.round(s.h * 0.9) - s.ay;
  return flip ? [-x1, y0, -x0, y1] : [x0, y0, x1, y1];
};
function covered(b, vx, vy, keep) {
  let n = 0;
  for (const [x0, y0, x1, y1] of keep) n += Math.max(0, Math.min(vx + b[2], x1) - Math.max(vx + b[0], x0)) * Math.max(0, Math.min(vy + b[3], y1) - Math.max(vy + b[1], y0));
  return n;
}

export function createAside() {
  let turned = false, alpha = 256, clear = 0; // turned: it comes from the left just now
  return {
    /** True while it comes from the right: the sprites are drawn mirrored. */
    get flip() { return !turned; }, get alpha() { return alpha; },
    /** Decides for sprite s with its anchor at view (vx, vy). `turns` false: it keeps its side and may only go thin (it holds or
     * strokes something). `dt` real seconds. */
    step(s, vx, vy, keep, dt, turns) {
      const usual = covered(bodyOf(s, true), vx, vy, keep) > TOUCH, other = covered(bodyOf(s, false), vx, vy, keep) > TOUCH;
      clear = usual ? 0 : clear + dt;
      const want = !turns ? turned : usual && !other ? true : turned && !other ? clear < BACK : false;
      const thin = (want ? other : usual) ? THIN : 256;
      // it changes sides while thin, so it never jumps across at full strength
      const goal = want !== turned ? 0 : thin;
      alpha += (goal - alpha) * (1 - Math.exp(-RATE * 1.6 * dt));
      if (Math.abs(goal - alpha) < 4) alpha = goal;
      if (want !== turned && alpha < 90) turned = want;
    },
    reset() { turned = false; alpha = 256; clear = 0; },
  };
}

/** blitOpaque (src/hand/draw.js) at share k (0..256). */
export function blitThin(ctx, sprite, x, y, lut, flipX, k) {
  const { w, h, ax, ay, data } = sprite, dir = flipX ? -1 : 1, base = x - dir * ax;
  for (let r = 0; r < h; r++) {
    const Y = y - ay + r;
    if (Y < 0 || Y >= ctx.h) continue;
    for (let c = 0; c < w; c++) {
      const v = data[r * w + c], X = base + dir * c;
      if (!(v && X >= 0 && X < ctx.w && lut[v] >>> 24)) continue;
      // its rim stays bright, so the hand is never lost against leaves or stone
      const rim = c === 0 || c === w - 1 || r === 0 || r === h - 1 || !data[r * w + c - 1] || !data[r * w + c + 1] || !data[(r - 1) * w + c] || !data[(r + 1) * w + c];
      mix(ctx.buf, Y * ctx.w + X, lut[v], rim ? Math.min(256, k * 1.8) | 0 : k);
    }
  }
}
