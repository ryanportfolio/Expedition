// Eased zoom. The display scale only ever takes whole steps, so every game pixel stays a solid block;
// for a moment after a step the finished frame is resampled about the pointer (nearest pixel, no
// blending) so the picture grows or shrinks to its new size instead of jumping there. Zooming out
// shrinks the new, wider frame into place. Zooming in enlarges the last frame of the old scale, because
// the new one does not hold what lies past its edges.
const TIME = 0.17; // s

export function createZoomEase() {
  let last = new Uint32Array(0), lw = 0, lh = 0; // the last frame shown, without the hand
  let from = null; // a copy of it, while zooming in: { buf, w, h }
  let step = null; // { t, s0, s1, px, py }: px, py = device pixel that stays put
  let scratch = new Uint32Array(0);

  return {
    get active() { return !!step; },
    start(s0, s1, px, py) {
      step = { t: 0, s0, s1, px, py };
      from = s1 > s0 && lw ? { buf: last.slice(), w: lw, h: lh } : null;
      if (s1 > s0 && !from) step = null;
    },
    cancel() { step = null; from = null; },
    advance(dt) { if (step && (step.t += dt / TIME) >= 1) { step = null; from = null; } },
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
      if (last.length !== buf.length) last = new Uint32Array(buf.length);
      last.set(buf); lw = w; lh = h;
    },
  };
}
