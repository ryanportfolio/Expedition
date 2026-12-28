// World-anchored pixelfx layer.
//
// pixelfx draws an effect into a frame: `color` (opaque or translucent pixels, 0xAABBGGRR) and
// `light` (additive glow), both w*h, with the frame's top-left at (ox, oy) in the effect's coordinate
// space. Here that space is world pixels: each frame is the size of the view and its origin is the
// camera position, and each effect's origin is placed at worldToScreen(x, y, z) of its anchor.
//
// Compositing: color is blended over the view buffer by alpha and light is added on top; the
// background is never discarded, so effects draw over the existing world. compositeOver() below gives
// the same bytes as pixelfx's composite(frame, view.bytes, view.data) (same formula, written through
// the same clamped byte view), but leaves pixels the frame does not touch (color alpha 0, no light)
// as they are instead of recomputing them; those make up most of the view.
//
// Layering: pixelfx splits an effect into "back" (behind a character) and "front". The renderer
// composites the back layer after terrain and before entity sprites, and the front layer after them.
// Effects tick on sim steps (update(dt) from game.tick), never on render.
//
// Frame cache: an effect's picture is a function of its time, options and placement, and those change
// only on sim ticks (or when the camera moves), while the renderer runs at the display rate. Each
// layer keeps its own frame and a signature of what was drawn into it (camera, view size, and per
// live effect its id, time, anchor and option values); a render with the same signature reuses the
// frame and only composites it again over the new view buffer. Options are compared by value, so an
// option replaced between ticks (fire.js sets `light`) redraws; mutating an option array in place
// would not, and nothing does.
//
// Two savings on top of that. The first composite of a frame notes the runs of pixels it touched, and
// later ones visit only those. And with `stagger` set (the real-time loop, which draws several frames a
// tick) a tick that only moved the effects on redraws the back layer `stagger` frames later and the
// front one a frame before it, so the two costs do not fall in one frame, nor, at 2, in the frame that
// also ran the tick.
//
// Glow: installGlow() puts a faster Painter.glow on pixelfx, with the same output (src/render/glow.js).
import { createFrame, createFx } from 'pixelfx';
import { worldToScreen } from '../world/iso.js';
import { installGlow } from './glow.js';

installGlow();

/**
 * In-place composite of frame f over the view: out is the view's byte view, bg its Uint32Array over
 * the same memory. Byte-identical to pixelfx composite(f, out, bg) with lightK 1; untouched pixels
 * (color alpha 0 and no light) keep their background color, with alpha forced to 255 as pixelfx does.
 * `note` (an empty array) receives the runs [from, to) of pixels that hold anything.
 */
export function compositeOver(f, out, bg, note = null) {
  const n = f.w * f.h, C = f.color, L = f.light;
  if (note) {
    let open = -1;
    for (let i = 0; i < n; i++) {
      // most of a frame is empty: eight pixels at a time while nothing is there
      if (open < 0) while (i + 8 <= n && !(C[i] | C[i + 1] | C[i + 2] | C[i + 3] | C[i + 4] | C[i + 5] | C[i + 6] | C[i + 7]
        | L[i] | L[i + 1] | L[i + 2] | L[i + 3] | L[i + 4] | L[i + 5] | L[i + 6] | L[i + 7])) i += 8;
      if (i >= n) break;
      if (C[i] | L[i]) { if (open < 0) open = i; } // any byte at all, so that wiping these runs empties the frame
      else if (open >= 0) { note.push(open, i); open = -1; }
    }
    if (open >= 0) note.push(open, n);
    return compositeRuns(f, out, bg, note);
  }
  return compositeRuns(f, out, bg, [0, n]);
}

/** Composites the small frame f with its top-left at view pixel (left, top), clipped to the view: the
 * same arithmetic as compositeRuns. `runs` as noted by touchedRuns(f). */
export function compositeAt(f, runs, view, left, top) {
  const C = f.color, L = f.light, fw = f.w, { data: bg, bytes: out, w, h } = view;
  for (let q = 0; q < runs.length; q += 2) for (let i = runs[q], end = runs[q + 1]; i < end; i++) {
    const x = left + i % fw, y = top + (i / fw | 0);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const c = C[i], l = L[i] & 0xffffff, ca = c >>> 24, d = y * w + x;
    if (l === 0) {
      if (ca === 0) continue;
      if (ca === 255) { bg[d] = c; continue; }
    } else if (ca === 0 || ca === 255) {
      const k = ca ? c : bg[d], R = (k & 255) + (l & 255), G = ((k >>> 8) & 255) + ((l >>> 8) & 255), B = ((k >>> 16) & 255) + (l >>> 16);
      bg[d] = 0xff000000 | ((B > 255 ? 255 : B) << 16) | ((G > 255 ? 255 : G) << 8) | (R > 255 ? 255 : R);
      continue;
    }
    let r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
    if (ca !== 255) {
      const k = bg[d], a = ca / 255;
      r = r * a + (k & 255) * (1 - a); g = g * a + ((k >>> 8) & 255) * (1 - a); b = b * a + ((k >>> 16) & 255) * (1 - a);
    }
    if (l) { r = Math.min(255, r + (l & 255)); g = Math.min(255, g + ((l >>> 8) & 255)); b = Math.min(255, b + ((l >>> 16) & 255)); }
    const j = d * 4;
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = 255;
  }
}

/** Runs [from, to) of the pixels of f that hold anything, into `runs`. */
export function touchedRuns(f, runs) {
  runs.length = 0;
  let open = -1;
  for (let i = 0; i < f.color.length; i++) {
    if (f.color[i] | f.light[i]) { if (open < 0) open = i; }
    else if (open >= 0) { runs.push(open, i); open = -1; }
  }
  if (open >= 0) runs.push(open, f.color.length);
}

/** compositeOver for the pixels in `runs` only. */
function compositeRuns(f, out, bg, runs) {
  const C = f.color, L = f.light;
  for (let r = 0; r < runs.length; r += 2) for (let i = runs[r], end = runs[r + 1]; i < end; i++) {
    const c = C[i], l = L[i] & 0xffffff, ca = c >>> 24;
    if (l === 0) {
      if (ca === 0) {
        if (bg[i] >>> 24 !== 255) out[i * 4 + 3] = 255;
        continue;
      }
      if (ca === 255) { bg[i] = c; continue; }
    } else if (ca === 0 || ca === 255) { // light on its own, or on solid colour: whole numbers throughout
      const k = ca ? c : bg[i], R = (k & 255) + (l & 255), G = ((k >>> 8) & 255) + ((l >>> 8) & 255), B = ((k >>> 16) & 255) + (l >>> 16);
      bg[i] = 0xff000000 | ((B > 255 ? 255 : B) << 16) | ((G > 255 ? 255 : G) << 8) | (R > 255 ? 255 : R);
      continue;
    }
    let r, g, b;
    if (ca === 255) {
      r = c & 255; g = (c >>> 8) & 255; b = (c >>> 16) & 255;
    } else {
      const k = bg[i], a = ca / 255;
      r = (c & 255) * a + (k & 255) * (1 - a); g = ((c >>> 8) & 255) * a + ((k >>> 8) & 255) * (1 - a);
      b = ((c >>> 16) & 255) * a + ((k >>> 16) & 255) * (1 - a);
    }
    if (l) {
      r = Math.min(255, r + (l & 255)); g = Math.min(255, g + ((l >>> 8) & 255)); b = Math.min(255, b + ((l >>> 16) & 255));
    }
    const j = i * 4;
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = 255;
  }
  return out;
}

const SAME = 0, TIME = 1, NEW = 2;

export function createFxLayer() {
  const live = [];
  let nextId = 1;
  // per layer: the frame and the signature of what is drawn in it
  const layers = {};

  /** Writes the signature of the current draw into sig; returns SAME when it equals what was there, TIME
   * when only effects moved on or were changed, NEW when the view or the set of effects did. */
  function signature(sig, view, camX, camY) {
    let i = 0, same = true, set = true;
    const put = (v) => {
      if (same && (i >= sig.length || !Object.is(sig[i], v))) same = false;
      sig[i++] = v;
    };
    const putSet = (v) => {
      if (set && (i >= sig.length || !Object.is(sig[i], v))) set = false;
      put(v);
    };
    putSet(view.w); putSet(view.h); putSet(camX); putSet(camY); putSet(live.length);
    for (const h of live) {
      const o = h.fx.options;
      putSet(h); put(h.fx.t);
      for (const k in o) { put(k); put(o[k]); }
    }
    if (i !== sig.length) same = false;
    sig.length = i;
    return same ? SAME : set ? TIME : NEW;
  }

  const fx = {
    live,
    /** Frames the back layer may lag behind a tick: 0, 1 or 2 (see the header). */
    stagger: 0,
    /** spawn(fxModule, { x, y, z, ...pixelfx options }) -> handle { id, fx, x, y, z, move, stop, done }. */
    spawn(mod, { x = 0, y = 0, z = 0, ...opts } = {}) {
      const inst = createFx(mod, opts);
      const h = {
        id: nextId++, fx: inst, x, y, z,
        move(nx, ny, nz = h.z) { h.x = nx; h.y = ny; h.z = nz; },
        stop() { inst.stop(); },
        done: () => inst.done(),
      };
      live.push(h);
      return h;
    },
    /** Advance every live effect by dt (sim time) and drop finished ones. */
    update(dt) {
      for (const h of live) h.fx.update(dt);
      for (let i = live.length - 1; i >= 0; i--) if (live[i].fx.done()) live.splice(i, 1);
    },
    clear() { live.length = 0; },
    /** Composite one layer ('back' or 'front') of every live effect over the view buffer. */
    draw(view, camX, camY, layer) {
      if (!live.length) return;
      const L = (layers[layer] ??= { frame: null, sig: [], runs: [], late: 0 });
      for (const h of live) {
        const p = worldToScreen(h.x, h.y, h.z);
        h.fx.options.x = Math.round(p.sx);
        h.fx.options.y = Math.round(p.sy);
      }
      let frame = L.frame;
      if (!frame || frame.w !== view.w || frame.h !== view.h) {
        frame = L.frame = createFrame(view.w, view.h);
        L.sig.length = L.runs.length = 0;
      }
      const change = signature(L.sig, view, camX, camY);
      const wait = Math.max(0, layer === 'back' ? fx.stagger : fx.stagger - 1);
      if (change === TIME && wait && !L.late) L.late = wait; // redrawn that many frames from now
      else if (change === SAME && L.late > 1) L.late--;
      else if (change !== SAME || L.late) { // also when the next tick came before a late redraw did
        L.late = 0;
        frame.ox = camX; frame.oy = camY;
        for (let r = 0; r < L.runs.length; r += 2) { frame.color.fill(0, L.runs[r], L.runs[r + 1]); frame.light.fill(0, L.runs[r], L.runs[r + 1]); }
        L.runs.length = 0;
        for (const h of live) h.fx.draw(frame, layer);
        compositeOver(frame, view.bytes, view.data, L.runs);
        return;
      }
      compositeRuns(frame, view.bytes, view.data, L.runs);
    },
  };
  return fx;
}
