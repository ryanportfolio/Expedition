// Eased zoom. The display scale only ever takes whole steps, so every game pixel stays a solid block;
// for a moment after a step the finished frame is resampled about the pointer (nearest pixel, no
// blending) so the picture grows or shrinks to its new size instead of jumping there. Zooming out
// shrinks the new, wider frame into place. Zooming in enlarges the last frame of the old scale, because
// the new one does not hold what lies past its edges.
//
// A scene's cut (camera.cut) uses the same copy of the last frame: it comes a little nearer while it falls
// away pixel by pixel, and the new picture stands behind it.
const TIME = 0.17; // s
const GRAIN = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21].map((v) => (v + 0.5) / 64);

export function createZoomEase() {
  let last = new Uint32Array(0), lw = 0, lh = 0; // the last frame shown, without the hand
  let from = null; // a copy of it, while zooming in: { buf, w, h }
  let step = null; // { t, time, s0, s1, px, py }: px, py = device pixel that stays put
  let melt = null; // { t, time, buf, w, h, k }: the picture a cut leaves behind; k = its px per new px
  let scratch = new Uint32Array(0);

  return {
    get active() { return !!step; },
    start(s0, s1, px, py, time = TIME) {
      step = { t: 0, time, s0, s1, px, py };
      from = s1 > s0 && lw ? { buf: last.slice(), w: lw, h: lh } : null;
      if (s1 > s0 && !from) step = null;
    },
    /** The last frame, shown at scale s0, melts into what is drawn from now on at s1. */
    cut(s0, s1, time) { step = from = null; melt = lw ? { t: 0, time, buf: last.slice(), w: lw, h: lh, k: s1 / s0 } : null; },
    cancel() { step = from = melt = null; },
    advance(dt) {
      if (step && (step.t += dt / step.time) >= 1) { step = null; from = null; }
      if (melt && (melt.t += dt / melt.time) >= 1) melt = null;
    },
    /** Runs on the finished world, before the hand is drawn over it. */
    apply({ buf, w, h }) {
      if (step) {
        const { s0, s1, px, py } = step, u = 1 - step.t, e = 1 - u * u * u;
        const shown = s0 + (s1 - s0) * e; // the scale the picture seems to have now
        let src = from?.buf, sw = from?.w, sh = from?.h, own = s0;
        if (!src) {
          if (scratch.length !== buf.length) scratch = new Uint32Array(buf.length);
          scratch.set(buf);
          src = scratch; sw = w; sh = h; own = s1;
        }
        const k = s1 / shown, x0 = (px - (px * own) / shown) / own; // source px per view px, and its start
        const dx = k, bx = x0 + 0.5 * k, by = (py - (py * own) / shown) / own + 0.5 * k;
        for (let y = 0; y < h; y++) {
          const row = Math.min(sh - 1, Math.max(0, Math.floor(by + y * k))) * sw;
          for (let x = 0, sx = bx, o = y * w; x < w; x++, sx += dx) buf[o + x] = src[row + (sx < 0 ? 0 : sx >= sw ? sw - 1 : sx | 0)];
        }
      }
      if (melt) {
        const { t, k, buf: src, w: sw, h: sh } = melt, near = k / (1 + 0.12 * t * t);
        for (let y = 0; y < h; y++) {
          const sy = Math.floor(sh / 2 + (y + 0.5 - h / 2) * near);
          if (sy < 0 || sy >= sh) continue;
          for (let x = 0; x < w; x++) {
            if (GRAIN[((y & 7) << 3) | (x & 7)] < t) continue;
            const sx = Math.floor(sw / 2 + (x + 0.5 - w / 2) * near);
            if (sx >= 0 && sx < sw) buf[y * w + x] = src[sy * sw + sx];
          }
        }
      }
      if (last.length !== buf.length) last = new Uint32Array(buf.length);
      last.set(buf); lw = w; lh = h;
    },
  };
}
