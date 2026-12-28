// Evening light: long shadows on the ground and a soft fall-off toward the view's edges.
//
// The sun stands low on the left, so everything upright throws its own silhouette to the right and a
// little toward the viewer. A sprite's shadow is that silhouette sheared about its anchor, worked out
// once per sprite. All shadows of a frame are marked in one mask and the ground is darkened once,
// so where two overlap it gets no darker. They are laid before any sprite is drawn, so they fall on
// the ground and never over a villager or a wall.
import { worldToScreen } from '../world/iso.js';

const REACH = 1.4; // px to the right per px of height
const DROP = 0.38; // px down the screen per px of height
const MAX_H = 60; // px: taller things throw no longer shadow
const SHADE = [0.55, 0.62, 0.8]; // share of red, green and blue left in shadow: a cool dusk blue
const CASTS = new Set(['tree', 'building', 'rock', 'villager', 'creature']);
const EDGE = { from: 0.62, to: 1.18, dark: 0.3 }; // vignette: distance from the middle where it starts and ends, and its depth

const STEPS = 40; // brightness steps of the vignette: fine enough to show no bands

const spans = new WeakMap(); // sprite -> Int16Array of [dy, x0, x1, ...]

/** Rows of a sprite's shadow, relative to its anchor. */
function shadowOf(s) {
  let out = spans.get(s);
  if (out) return out;
  const top = Math.min(MAX_H, s.ay), rows = new Map();
  for (let h = 0; h <= top; h++) {
    const y = s.ay - h;
    if (y >= s.h) continue;
    let x0 = -1, x1 = -1;
    for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x]) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 < 0) continue;
    const dy = Math.round(h * DROP), dx = Math.round(h * REACH), r = rows.get(dy);
    // Several sprite rows land on one ground row: keep their union, which leaves no gaps.
    if (r) { r[0] = Math.min(r[0], x0 - s.ax + dx); r[1] = Math.max(r[1], x1 - s.ax + dx); } else rows.set(dy, [x0 - s.ax + dx, x1 - s.ax + dx]);
  }
  out = new Int16Array(rows.size * 3);
  let i = 0;
  for (const [dy, [a, b]] of rows) { out[i++] = dy; out[i++] = a; out[i++] = b; }
  spans.set(s, out);
  return out;
}

const table = (k) => Uint8Array.from({ length: 256 }, (_, v) => Math.round(v * k));
const [SR, SG, SB] = SHADE.map(table);

export function createLight() {
  let mask = new Uint8Array(0), edge = null, edgeW = 0, edgeH = 0;

  return {
    /** Shadows of the draw-list items that stand on the ground. */
    shadows(ctx, items) {
      const { buf, w, h, world } = ctx;
      if (mask.length !== w * h) mask = new Uint8Array(w * h);
      else mask.fill(0);
      for (const it of items) {
        const e = it.kind ? it : world.get(it.id);
        if (!e || !it.sprite || !CASTS.has(e.kind) || e.held || e.airborne || e.sinking || e.dying > 0) continue;
        if (e.kind === 'building' && (e.type === 'field' || e.stage === 'blueprint')) continue;
        const p = worldToScreen(it.x, it.y, it.z ?? 0);
        const vx = Math.round(p.sx - ctx.camX), vy = Math.round(p.sy - ctx.camY), rows = shadowOf(it.sprite);
        for (let i = 0; i < rows.length; i += 3) {
          const y = vy + rows[i];
          if (y < 0 || y >= h) continue;
          const a = Math.max(0, vx + rows[i + 1]), b = Math.min(w - 1, vx + rows[i + 2]);
          if (a <= b) mask.fill(1, y * w + a, y * w + b + 1);
        }
      }
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const c = buf[i];
        buf[i] = (0xff000000 | (SB[(c >>> 16) & 255] << 16) | (SG[(c >>> 8) & 255] << 8) | SR[c & 255]) >>> 0;
      }
    },

    /** Darkens the view toward its edges. */
    vignette({ buf, w, h }) {
      if (!edge || edgeW !== w || edgeH !== h) {
        edgeW = w; edgeH = h;
        const list = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const d = Math.hypot((x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1);
          const t = Math.min(1, Math.max(0, (d - EDGE.from) / (EDGE.to - EDGE.from)));
          const level = Math.round(t * t * STEPS);
          if (level > 0) list.push(y * w + x, level);
        }
        edge = Uint32Array.from(list);
      }
      for (let i = 0; i < edge.length; i += 2) {
        const c = buf[edge[i]], t = DIM[edge[i + 1]];
        buf[edge[i]] = (0xff000000 | (t[(c >>> 16) & 255] << 16) | (t[(c >>> 8) & 255] << 8) | t[c & 255]) >>> 0;
      }
    },
  };
}
const DIM = Array.from({ length: STEPS + 1 }, (_, l) => table(1 - (EDGE.dark * l) / STEPS));
