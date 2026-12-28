// Light on the picture: long shadows on the ground, the colour of the hour, pools of lamplight after
// dark and a soft fall-off toward the view's edges. The hours are in daylight.js.
//
// Everything upright throws its own silhouette, sheared about its anchor, away from the sun. A
// sprite's shadow is worked out once per sun position. All shadows of a frame are marked in one mask
// and the ground is darkened once, so where two overlap it gets no darker. They are laid before any
// sprite is drawn, so they fall on the ground and never over a villager or a wall. What stands still
// throws the same shadow as last frame, so that part of the mask is kept as runs of pixels until the
// view, the sun or one of those things changes; a swaying tree's shadow does not sway.
//
// The hour colours the world through its LUT, which costs nothing per pixel. Effects, the hand and
// the interface keep their own colours, so fire and magic glow at night and menus stay readable.
import { worldToScreen } from '../world/iso.js';
import { EVENING, lightAt, tintLut } from './daylight.js';

const MAX_H = 60; // px: taller things throw no longer shadow
const SHADE = [0.55, 0.62, 0.8]; // share of red, green and blue left in full shadow: a cool dusk blue
const STILL = new Set(['tree', 'building', 'rock']); // their shadows are kept from frame to frame
const MOVING = new Set(['villager', 'creature']);
const EDGE = { from: 0.62, to: 1.18, dark: 0.3 }; // vignette: distance from the middle where it starts and ends, and its depth
const STEPS = 40; // brightness steps of the vignette: fine enough to show no bands
const POOL = { rx: 34, ry: 17, bands: 5, color: [104, 62, 16] }; // lamplight on the ground: px, rings, added at its middle
const DOORSTEP = 0.6; // share of a lamp's pool a lit house throws

const spans = new WeakMap(); // sprite -> Map(sun position -> Int16Array of [dy, x0, x1, ...])

/** Rows of a sprite's shadow, relative to its anchor. */
function shadowOf(s, { reach, drop }) {
  let bySun = spans.get(s);
  if (!bySun) spans.set(s, (bySun = new Map()));
  const sun = reach * 1000 + drop;
  let out = bySun.get(sun);
  if (out) return out;
  const top = Math.min(MAX_H, s.ay), rows = new Map();
  for (let h = 0; h <= top; h++) {
    const y = s.ay - h;
    if (y >= s.h) continue;
    let x0 = -1, x1 = -1;
    for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x]) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 < 0) continue;
    const dy = Math.round(h * drop), dx = Math.round(h * reach) - s.ax, r = rows.get(dy);
    // Several sprite rows land on one ground row: keep their union, which leaves no gaps.
    if (r) { r[0] = Math.min(r[0], x0 + dx); r[1] = Math.max(r[1], x1 + dx); } else rows.set(dy, [x0 + dx, x1 + dx]);
  }
  out = new Int16Array(rows.size * 3);
  let i = 0;
  for (const [dy, [a, b]] of rows) { out[i++] = dy; out[i++] = a; out[i++] = b; }
  if (bySun.size > 3) bySun.clear(); // the sun has moved on
  bySun.set(sun, out);
  return out;
}


// Lamplight falls off in flat rings, like the rest of the art: ring strength 0..bands per pixel.
const RINGS = new Uint8Array((2 * POOL.rx + 1) * (2 * POOL.ry + 1));
for (let y = 0, i = 0; y <= 2 * POOL.ry; y++) for (let x = 0; x <= 2 * POOL.rx; x++, i++)
  RINGS[i] = Math.max(0, Math.ceil((1 - Math.hypot(x / POOL.rx - 1, y / POOL.ry - 1)) * POOL.bands));

export function createLight() {
  let mask = new Uint8Array(0); // 1: in the shadow of something still; 2: of something moving, this frame
  let kept = [], keptFor = [], walked = []; // runs [from, to) of the 1s, what they were worked out from, pixels set to 2
  const key = [], still = [], moving = [];
  let edge = null, edgeW = 0, edgeH = 0;
  let now = EVENING;
  const tinted = new Map(); // LUT -> the same LUT in the light of `now`

  const light = {
    /** Seconds into the first day, or null: the day stands still at the opening evening. */
    set(seconds) {
      const next = seconds === null ? EVENING : lightAt(seconds);
      if (next.step === now.step) return;
      now = next;
      tinted.clear();
    },
    get now() { return now; },

    /** Px past each view edge from which a shadow can still fall into the view. */
    margin() {
      const far = now.depth > 0.02 ? MAX_H : 0;
      return { left: Math.ceil(Math.max(0, now.reach) * far), right: Math.ceil(Math.max(0, -now.reach) * far), top: Math.ceil(now.drop * far) };
    },

    /** A LUT in the light of the hour. The opening evening is the palette itself. */
    tint(lut) {
      if (now.step === EVENING.step || !lut) return lut;
      let out = tinted.get(lut);
      if (!out) tinted.set(lut, (out = tintLut(lut, now)));
      return out;
    },

    /** Shadows of the draw-list items that stand on the ground. */
    shadows(ctx, items) {
      if (now.depth <= 0.02) return;
      const { buf, w, h, world } = ctx;
      const [kr, kg, kb] = SHADE.map((k) => Math.round(256 * (1 - (1 - k) * now.depth)));
      const dim = (c) => 0xff000000 | (((((c >>> 16) & 255) * kb) >> 8) << 16) | ((((c >>> 8) & 255) * kg) & 0xff00) | (((c & 255) * kr) >> 8);
      key.length = still.length = moving.length = 0;
      key.push(w, h, ctx.camX, ctx.camY, now.reach, now.drop);
      for (const it of items) {
        if (!it.sprite) continue;
        if (it.casts) { still.push(it, it.sprite); key.push(it.x, it.y, it.sprite); continue; }
        const e = it.kind ? it : world.get(it.id);
        if (!e || e.held || e.airborne || e.sinking || e.dying > 0) continue;
        if (MOVING.has(e.kind)) moving.push(it);
        else if (STILL.has(e.kind) && !(e.kind === 'building' && (e.type === 'field' || e.stage === 'blueprint'))) { still.push(e, e.sprite); key.push(e.x, e.y, e.sprite); }
      }
      if (key.length !== keptFor.length || key.some((v, i) => v !== keptFor[i])) {
        keptFor = key.slice();
        if (mask.length !== w * h) mask = new Uint8Array(w * h);
        else mask.fill(0);
        for (let i = 0; i < still.length; i += 2) rows(ctx, still[i], still[i + 1], (from, to) => mask.fill(1, from, to));
        kept = [];
        for (let i = mask.indexOf(1); i >= 0; ) {
          let end = mask.indexOf(0, i);
          if (end < 0) end = mask.length;
          kept.push(i, end);
          i = mask.indexOf(1, end);
        }
      }
      for (let r = 0; r < kept.length; r += 2) for (let i = kept[r], end = kept[r + 1]; i < end; i++) buf[i] = dim(buf[i]);
      for (const it of moving) rows(ctx, it, it.sprite, (from, to) => {
        for (let i = from; i < to; i++) if (!mask[i]) { mask[i] = 2; walked.push(i); buf[i] = dim(buf[i]); }
      });
      for (const i of walked) mask[i] = 0;
      walked.length = 0;
    },

    /** Lamplight after dark: `lamps` ({ x, y, z }) and the doorstep of every finished house. */
    pools(ctx, lamps) {
      if (now.lamps <= 0.02) return;
      for (const l of lamps) pool(ctx, l.x, l.y, l.z, now.lamps);
      for (const b of ctx.world.query({ kind: 'building' })) {
        if (b.stage !== 'done' || (b.type !== 'house' && b.type !== 'temple')) continue;
        pool(ctx, b.x + 0.35, b.y + 0.75, b.z ?? 0, now.lamps * DOORSTEP);
      }
    },

    /** Darkens the view toward its edges. */
    vignette({ buf, w, h }) {
      if (!edge || edgeW !== w || edgeH !== h) {
        edgeW = w; edgeH = h;
        edge = { at: [], k: new Uint16Array(w * h) }; // runs of pixels to darken, and each pixel's factor of 256
        for (let y = 0; y < h; y++) for (let x = 0, open = -1; x <= w; x++) {
          const d = Math.hypot((x + 0.5) / w * 2 - 1, (y + 0.5) / h * 2 - 1);
          const t = Math.min(1, Math.max(0, (d - EDGE.from) / (EDGE.to - EDGE.from)));
          const level = Math.round(t * t * STEPS);
          const on = x < w && level > 0;
          if (on) edge.k[y * w + x] = Math.round(256 * (1 - (EDGE.dark * level) / STEPS));
          if (on && open < 0) open = y * w + x;
          else if (!on && open >= 0) { edge.at.push(open, y * w + x); open = -1; }
        }
      }
      const { at, k } = edge;
      for (let r = 0; r < at.length; r += 2) for (let i = at[r], end = at[r + 1]; i < end; i++) {
        const c = buf[i], f = k[i]; // red and blue in one multiplication
        buf[i] = 0xff000000 | ((Math.imul(c & 0xff00ff, f) >>> 8) & 0xff00ff) | ((((c >>> 8) & 255) * f) & 0xff00);
      }
    },
  };

  /** Calls run(from, to) for each row of view pixels in the shadow of `sprite` standing at p. */
  function rows({ w, h, camX, camY }, p, sprite, run) {
    const q = worldToScreen(p.x, p.y, p.z ?? 0), vx = Math.round(q.sx - camX), vy = Math.round(q.sy - camY), list = shadowOf(sprite, now);
    for (let i = 0; i < list.length; i += 3) {
      const y = vy + list[i];
      if (y < 0 || y >= h) continue;
      const a = Math.max(0, vx + list[i + 1]), b = Math.min(w - 1, vx + list[i + 2]);
      if (a <= b) run(y * w + a, y * w + b + 1);
    }
  }

  /** Adds one pool of warm light round a ground point, at strength k. */
  function pool({ buf, w, h, camX, camY }, x, y, z, k) {
    const p = worldToScreen(x, y, z), { rx, ry, bands, color } = POOL;
    const left = Math.round(p.sx - camX) - rx, top = Math.round(p.sy - camY) - ry, W = 2 * rx + 1;
    if (left + W <= 0 || left >= w || top + 2 * ry < 0 || top >= h) return;
    const [ar, ag, ab] = color.map((c) => Array.from({ length: bands + 1 }, (_, n) => Math.round((c * k * n) / bands)));
    const x0 = Math.max(0, -left), x1 = Math.min(W, w - left);
    for (let dy = Math.max(0, -top), end = Math.min(2 * ry + 1, h - top); dy < end; dy++) {
      const row = dy * W, out = (top + dy) * w + left;
      for (let dx = x0; dx < x1; dx++) {
        const n = RINGS[row + dx];
        if (!n) continue;
        const i = out + dx, c = buf[i], r = (c & 255) + ar[n], g = ((c >>> 8) & 255) + ag[n], b = ((c >>> 16) & 255) + ab[n];
        buf[i] = 0xff000000 | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
      }
    }
  }

  return light;
}
