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
const STILL = new Set(['tree', 'building', 'rock', 'relic', 'keepsake']); // their shadows are kept from frame to frame
const MOVING = new Set(['villager', 'creature', 'guest', 'beast']);
/** Kinds of entity that throw a shadow. */
export const CASTS = new Set([...STILL, ...MOVING]);
const EDGE = { from: 0.62, to: 1.18, dark: 0.3 }; // vignette: distance from the middle where it starts and ends, and its depth
const STEPS = 40; // brightness steps of the vignette: fine enough to show no bands
const POOL = { rx: 34, ry: 17, bands: 5, color: [104, 62, 16] }; // lamplight on the ground: px, rings, added at its middle
const LAMP = 5, DOORSTEP = 3; // brightness of one ring: of a street lamp, of a lit house's doorstep
// Clouds: shapes (px half-width, half-height, and its lumps as [x, y, r] shares of those) that drift over
// a repeating field, each keeping its place in it.
const CLOUD = { field: [1500, 860], speed: [9, 2.2], shade: 0.17, shapes: [
  { at: [180, 160], rx: 170, ry: 58, lumps: [[-0.5, 0.1, 0.5], [0, -0.15, 0.62], [0.5, 0.12, 0.48]] },
  { at: [860, 90], rx: 120, ry: 40, lumps: [[-0.45, 0, 0.5], [0.2, 0.05, 0.66]] },
  { at: [620, 470], rx: 200, ry: 66, lumps: [[-0.6, 0.15, 0.4], [-0.15, -0.1, 0.6], [0.4, 0.1, 0.58]] },
  { at: [1240, 560], rx: 140, ry: 50, lumps: [[-0.4, -0.05, 0.55], [0.35, 0.1, 0.6]] },
] };
const NIGHT = { ground: [0.8, 0.84, 0.92], folk: [1.5, 1.42, 1.22] }; // light on the ground and on people in the dark, against everything else's
const BRIGHT = 40; // where pools overlap they add up to at most this (one lamp's middle is LAMP * bands)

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

/** Rows of a cloud's shadow, [y, x0, x1, ...] from its middle, grown by `more` px. */
function cloudRows({ rx, ry, lumps }, more) {
  const out = [];
  for (let y = -Math.ceil(ry * 1.2) - more; y <= ry * 1.2 + more; y++) {
    let a = Infinity, b = -Infinity;
    for (const [cx, cy, r] of lumps) {
      const w = r * rx + more, h = r * ry * 1.35 + more * 0.6, t = 1 - ((y - cy * ry) / h) ** 2;
      if (t > 0) { const half = Math.sqrt(t) * w; a = Math.min(a, cx * rx - half); b = Math.max(b, cx * rx + half); }
    }
    // The edge wanders by a few px, so it does not look drawn with a compass.
    const jag = Math.round(4 * Math.sin(y * 0.31) + 2 * Math.sin(y * 0.83));
    if (b > a) out.push(y, Math.round(a + jag), Math.round(b + jag * 0.8));
  }
  return Int16Array.from(out);
}
const cloudShapes = CLOUD.shapes.map((c) => [cloudRows(c, 0), cloudRows(c, 9)]);

export function createLight() {
  let mask = new Uint8Array(0); // 1: in the shadow of something still; 2: of something moving, this frame
  let kept = [], keptFor = '', walked = new Int32Array(1024); // runs [from, to) of the 1s, what they were worked out from, pixels set to 2
  const still = [], moving = [];
  let glow = new Uint8Array(0), glowRuns = [], glowFor = [], lightIn = null, added = null, addedFor = -1; // summed ring brightness per pixel, kept like the shadows
  let edge = null, edgeIn = null; // the vignette of this view size, and the view buffer its factors were copied into
  const edges = new Map(); // `w,h` -> vignette, for the sizes the zoom steps go through
  let now = EVENING;
  const grounds = new Map(), folks = new Map(); // the same for the ground and for people, set apart after dark
  const tinted = new Map(); // LUT -> the same LUT in the light of `now`
  let gloom = null; // [r, g, b] shares a miracle leaves of the daylight, or null

  const light = {
    /** Darken the view toward its edges. Off where a scenario compares sprite pixels near them. */
    edges: true,

    /** Seconds into the first day, or null: the day stands still at the opening evening. */
    set(seconds) {
      const next = seconds === null ? EVENING : lightAt(seconds);
      if (next.step === now.step) return;
      now = next;
      tinted.clear(); grounds.clear(); folks.clear();
    },
    get now() { return now; },
    /** Darkens the light for a while: a storm before a bolt (src/miracles/sky.js). null: clear sky. */
    weather(left) {
      if (left ? gloom && left.every((v, i) => v === gloom[i]) : !gloom) return;
      gloom = left ? [...left] : null;
      tinted.clear(); grounds.clear(); folks.clear();
    },
    /** The colour of the light now, weather and all: [r, g, b] shares. */
    shade: () => (gloom ? now.tint.map((v, i) => v * gloom[i]) : now.tint),
    /** How many still things threw a shadow in the last frame. */
    get casting() { return still.length; },

    /** Px past each view edge from which a shadow can still fall into the view. */
    margin() {
      const far = now.depth > 0.02 ? MAX_H : 0;
      return { left: Math.ceil(Math.max(0, now.reach) * far), right: Math.ceil(Math.max(0, -now.reach) * far), top: Math.ceil(now.drop * far) };
    },

    /** A LUT in the light of the hour. The opening evening is the palette itself. */
    tint(lut) {
      if ((now.step === EVENING.step && !gloom) || !lut) return lut;
      let out = tinted.get(lut);
      if (!out) tinted.set(lut, (out = tintLut(lut, gloom ? { ...now, tint: light.shade() } : now)));
      return out;
    },

    /** The LUT the ground is drawn with. After dark it lies a little darker than what stands on it, and
     * people a good deal lighter, so roofs and figures stay easy to tell apart. */
    ground: (lut) => apart(grounds, lut, NIGHT.ground),
    folk: (lut) => apart(folks, lut, NIGHT.folk),

    /** Shadows of the draw-list items that stand on the ground, and of `outside`: things past the view's
     * edge that are not drawn themselves. */
    shadows(ctx, items, outside = []) {
      still.length = moving.length = 0;
      if (now.depth <= 0.02) return;
      const { buf, w, h } = ctx, fast = ctx.view?.fast;
      const [kr, kg, kb] = SHADE.map((k) => Math.round(256 * (1 - (1 - k) * now.depth)));
      const darken = (from, to) => {
        if (fast) { fast.scale(from, to - from, kr, kg, kb); return; }
        for (let i = from; i < to; i++) {
          const c = buf[i]; // each channel is scaled in place, so nothing is shifted down and up again
          buf[i] = 0xff000000 | ((Math.imul((c >>> 8) & 0xff00, kb)) & 0xff0000) | (((c >>> 8) & 255) * kg & 0xff00) | (((c & 255) * kr) >> 8);
        }
      };
      let sum = 0; // changes when a still thing comes, goes, moves or gets another picture
      const add = (it) => {
        const e = it.copyOf ?? it; // the motion layer draws some things through a copy
        if (!e.sprite) return;
        if (e.kind === 'villager') { // the many first
          if (!(e.held || e.airborne || e.sinking || e.dying > 0)) moving.push(it);
          return;
        }
        if (!e.casts) {
          if (e.held || e.airborne || e.sinking || e.dying > 0) return;
          if (e.walks || MOVING.has(e.kind)) { moving.push(it); return; }
          if (!STILL.has(e.kind) || (e.kind === 'building' && (e.type === 'field' || e.stage === 'blueprint'))) return;
        }
        still.push(e);
        const s = e.sprite; // summed, not chained: the order of the list does not matter
        sum = (sum + Math.imul((Math.imul(e.id, 0x9e3779b1) ^ Math.imul((e.x * 64) | 0, 0x85ebca6b) ^ Math.imul((e.y * 64) | 0, 0xc2b2ae35)) + s.w * 4099 + s.h * 131 + s.ax * 17 + s.ay, 0x27d4eb2f)) | 0;
      };
      for (let i = 0; i < items.length; i++) add(items[i]);
      for (let i = 0; i < outside.length; i++) add(outside[i]);
      const key = `${w},${h},${ctx.camX},${ctx.camY},${now.reach},${now.drop},${still.length},${sum}`;
      if (key !== keptFor) {
        keptFor = key;
        if (mask.length !== w * h) mask = new Uint8Array(w * h);
        else mask.fill(0);
        for (const e of still) rows(ctx, e, e.sprite, (from, to) => mask.fill(1, from, to));
        kept = [];
        for (let i = mask.indexOf(1); i >= 0; ) {
          let end = mask.indexOf(0, i);
          if (end < 0) end = mask.length;
          kept.push(i, end);
          i = mask.indexOf(1, end);
        }
      }
      for (let r = 0; r < kept.length; r += 2) darken(kept[r], kept[r + 1]);
      let n = 0;
      for (const it of moving) { // as rows() and darken(), written out: these are hundreds of rows a few px long
        const vx = Math.round((it.x - it.y) * 16 - ctx.camX), vy = Math.round((it.x + it.y) * 8 - (it.z ?? 0) * 8 - ctx.camY), list = shadowOf(it.sprite, now);
        for (let k = 0; k < list.length; k += 3) {
          const y = vy + list[k];
          if (y < 0 || y >= h) continue;
          const a = y * w + Math.max(0, vx + list[k + 1]), b = y * w + Math.min(w - 1, vx + list[k + 2]);
          if (n + b - a >= walked.length) { const more = new Int32Array(walked.length * 2 + b - a); more.set(walked); walked = more; }
          for (let i = a; i <= b; i++) if (!mask[i]) {
            mask[i] = 2; walked[n++] = i;
            const c = buf[i];
            buf[i] = 0xff000000 | ((Math.imul((c >>> 8) & 0xff00, kb)) & 0xff0000) | (((c >>> 8) & 255) * kg & 0xff00) | (((c & 255) * kr) >> 8);
          }
        }
      }
      for (let k = 0; k < n; k++) mask[walked[k]] = 0;
    },

    /** Lamplight after dark: `lamps` ({ x, y, z }) and the doorstep of every finished house. */
    pools({ buf, w, h, camX, camY, world, view }, lamps) {
      if (now.lamps <= 0.02) return;
      const spots = [w, h], fast = view?.fast; // the view's size, then left, top and strength of each pool in it
      const add = (x, y, z, ring) => {
        const p = worldToScreen(x, y, z), left = Math.round(p.sx - camX) - POOL.rx, top = Math.round(p.sy - camY) - POOL.ry;
        if (left + 2 * POOL.rx < 0 || left >= w || top + 2 * POOL.ry < 0 || top >= h) return;
        spots.push(left, top, ring);
      };
      for (const l of lamps) add(l.x, l.y, l.z, LAMP);
      for (const b of world.query({ kind: 'building' })) if (b.stage === 'done' && !b.dark && (b.type === 'house' || b.type === 'temple')) add(b.x + 0.35, b.y + 0.75, b.z ?? 0, DOORSTEP);
      const moved = spots.length !== glowFor.length || spots.some((v, i) => v !== glowFor[i]);
      if (moved) {
        glowFor = spots;
        if (glow.length !== w * h) glow = new Uint8Array(w * h);
        else glow.fill(0);
        for (let i = 2; i < spots.length; i += 3) pool(w, h, spots[i], spots[i + 1], spots[i + 2]);
        glowRuns = [];
        for (let i = 0, open = -1; i <= glow.length; i++) {
          const on = i < glow.length && glow[i] > 0;
          if (on && open < 0) open = i;
          else if (!on && open >= 0) { glowRuns.push(open, i); open = -1; }
        }
      }
      const turned = addedFor !== now.lamps;
      if (turned) {
        addedFor = now.lamps;
        added = POOL.color.map((c) => Uint8Array.from({ length: BRIGHT + 1 }, (_, n) => Math.min(255, Math.round((c * now.lamps * n) / (LAMP * POOL.bands)))));
      }
      const [ar, ag, ab] = added;
      if (fast) {
        if (moved || turned || lightIn !== fast) {
          lightIn = fast;
          for (let r = 0; r < glowRuns.length; r += 2) for (let i = glowRuns[r], end = glowRuns[r + 1]; i < end; i++) { const n = glow[i]; fast.light[i] = (ab[n] << 16) | (ag[n] << 8) | ar[n]; }
        }
        for (let r = 0; r < glowRuns.length; r += 2) fast.add(glowRuns[r], glowRuns[r + 1] - glowRuns[r]);
        return;
      }
      for (let r = 0; r < glowRuns.length; r += 2) for (let i = glowRuns[r], end = glowRuns[r + 1]; i < end; i++) {
        const c = buf[i], n = glow[i], R = (c & 255) + ar[n], G = ((c >>> 8) & 255) + ag[n], B = ((c >>> 16) & 255) + ab[n];
        buf[i] = 0xff000000 | ((B > 255 ? 255 : B) << 16) | ((G > 255 ? 255 : G) << 8) | (R > 255 ? 255 : R);
      }
    },

    /** Shadows of clouds drifting over everything in the view; none at night. seconds: time of day. */
    clouds({ buf, w, h, camX, camY, view }, seconds) {
      const deep = CLOUD.shade * now.depth;
      if (deep < 0.03) return;
      const [fw, fh] = CLOUD.field, wrap = (v, n) => ((v % n) + n) % n;
      const f = Math.round(256 * (1 - deep * 0.5)), fb = Math.round(256 * (1 - deep * 0.32)); // laid twice, the rim once
      CLOUD.shapes.forEach(({ at, rx, ry }, k) => {
        const mx = rx * 1.4, my = ry * 1.6;
        // Every copy of the field the view touches.
        for (let cy = wrap(at[1] + seconds * CLOUD.speed[1] - camY + my, fh) - my; cy < h + my; cy += fh) for (let cx = wrap(at[0] + seconds * CLOUD.speed[0] - camX + mx, fw) - mx; cx < w + mx; cx += fw) {
          const X = Math.round(cx), Y = Math.round(cy);
          for (const rows of cloudShapes[k]) for (let r = 0; r < rows.length; r += 3) {
            const y = Y + rows[r];
            if (y < 0 || y >= h) continue;
            const from = y * w + Math.max(0, X + rows[r + 1]), end = y * w + Math.min(w, X + rows[r + 2]);
            if (view?.fast) { if (end > from) view.fast.scale(from, end - from, f, f, fb); continue; }
            for (let i = from; i < end; i++) {
              const c = buf[i];
              buf[i] = 0xff000000 | ((Math.imul((c >>> 16) & 255, fb) << 8) & 0xff0000) | (Math.imul((c >>> 8) & 255, f) & 0xff00) | (Math.imul(c & 255, f) >>> 8);
            }
          }
        }
      });
    },

    /** Darkens the view toward its edges. */
    vignette({ buf, w, h, view }) {
      if (!light.edges) return;
      light.prepare(w, h);
      const { at, k } = edge, fast = view?.fast;
      if (fast) {
        if (edgeIn !== fast) { edgeIn = fast; fast.factors.set(k); }
        for (let r = 0; r < at.length; r += 2) fast.scaleBy(at[r], at[r + 1] - at[r]);
        return;
      }
      for (let r = 0; r < at.length; r += 2) for (let i = at[r], end = at[r + 1]; i < end; i++) {
        const c = buf[i], f = k[i]; // red and blue in one multiplication
        buf[i] = 0xff000000 | ((Math.imul(c & 0xff00ff, f) >>> 8) & 0xff00ff) | ((((c >>> 8) & 255) * f) & 0xff00);
      }
    },

    /** Works out the vignette of a view size ahead of time: a few milliseconds that would otherwise fall
     * in the frame of a zoom step. */
    prepare(w, h) {
      const key = `${w},${h}`;
      edge = edges.get(key);
      if (edge) return;
      if (edges.size > 7) edges.clear();
      const at = [], k = new Uint8Array(w * h); // runs of pixels to darken, and each pixel's factor of 256
      for (let y = 0; y < h; y++) {
        const v = (y + 0.5) / h * 2 - 1;
        let open = -1;
        for (let x = 0; x < w; x++) {
          const u = (x + 0.5) / w * 2 - 1, d = Math.sqrt(u * u + v * v);
          const t = d <= EDGE.from ? 0 : Math.min(1, (d - EDGE.from) / (EDGE.to - EDGE.from)), level = Math.round(t * t * STEPS);
          if (level > 0) { k[y * w + x] = Math.round(256 * (1 - (EDGE.dark * level) / STEPS)); if (open < 0) open = y * w + x; }
          else if (open >= 0) { at.push(open, y * w + x); open = -1; }
        }
        if (open >= 0) at.push(open, y * w + w);
      }
      edges.set(key, (edge = { at, k }));
    },
  };

  function apart(kept, lut, by) {
    if (!(now.lamps > 0.02) || !lut) return light.tint(lut);
    let out = kept.get(lut);
    if (!out) kept.set(lut, (out = tintLut(lut, { ...now, tint: light.shade().map((v, i) => v * (1 + (by[i] - 1) * now.lamps)) })));
    return out;
  }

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

  /** Adds one pool of light, its box at view pixel (left, top), to the brightness map. */
  function pool(w, h, left, top, ring) {
    const W = 2 * POOL.rx + 1, x0 = Math.max(0, -left), x1 = Math.min(W, w - left);
    for (let dy = Math.max(0, -top), end = Math.min(2 * POOL.ry + 1, h - top); dy < end; dy++) {
      const row = dy * W, out = (top + dy) * w + left;
      for (let dx = x0; dx < x1; dx++) if (RINGS[row + dx]) glow[out + dx] = Math.min(BRIGHT, glow[out + dx] + RINGS[row + dx] * ring);
    }
  }

  return light;
}
