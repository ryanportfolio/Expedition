// Camera: (x, y) is the world-pixel position of the view's top-left corner. Pans with WASD/arrows,
// a drag that grabs the land (the middle button, or the right one where the hand allows it) and the view edge; the wheel steps the display scale through SCALES, keeping
// the world point under the pointer fixed. Position is clamped so the view stays over the map's
// world-pixel bounds (centered when the view is larger than the map). Runs on sim ticks, or
// once per drawn frame in the real-time loop (game.frame), so the view that is shown is the view that
// clicks are measured in; touches no DOM (display.setScale is pure math, the canvas is resized at present time).
//
// Edge pan runs while camera.edgePan and the player's setting (game.settings.edgePan) are both on,
// camera.edgeBlocked (null, or a function the interface sets) does not return true, and no button is
// down; the left button may be down when the hand carries something, so a load can be taken past the
// view. A plain stroke or press at the edge does not pan. In the real-time loop (smooth()) keys and
// edge ease in and out, land let go while moving slides on a little, and a zoom step is eased
// (zoom-ease.js); scenarios and checks get the plain, instant version. glideTo() eases the view to a world point;
// any pan by the player ends it.
import { worldToScreen } from '../world/iso.js';
import { createZoomEase } from './zoom-ease.js';

const KEY_SPEED = 240; // world px / s
const PAN_RATE = 11; // 1/s: how fast keys reach full speed and stop
const EDGE_WAIT = 0.12, EDGE_RAMP = 0.6; // s at the edge before it pans, and until it pans at full speed
const SLIDE_DRAG = 5.5; // 1/s: how fast land let go comes to rest
const SLIDE_MAX = 900; // px/s
const DRAG_START = 3; // px the right button moves before it is a drag and not a click
const EDGE = 2; // view px band that triggers edge pan
const MARGIN = 32; // world px of sea allowed past the map edge
const MAX_Z = 16;
// Wheel delta per zoom step. A mouse notch is 100 (Chrome, deltaMode pixels); a touchpad sends many
// small deltas (a few px each). Stepping on any delta made one touchpad flick jump 3 -> 4 -> 6.
const WHEEL_STEP = 100;
const GLIDE_TIME = 0.5; // s
const PAN_KEYS = ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** `carrying()` says whether the hand holds something, `smooth()` whether glideTo may take its
 * time, `paused()` whether the view must stay where it is. */
export function createCamera({ display, input, world, events = null, settings = null, carrying = () => false, smooth = () => false, paused = () => false }) {
  let dragLast = null; // { button, sx, sy, on }: where the land was last pulled from; on = it is a drag by now
  let slide = null; // { x, y } px/s the view slides on with after the land is let go
  let vx = 0, vy = 0, edgeT = 0; // eased key and edge speed, seconds spent at the edge
  let glide = null; // { t, x0, y0, x1, y1 }
  let lead = null; // { at() -> { x, y, z }, rate }: a scene that the view follows, until the player moves it
  // The event, not input.wheel: that keeps a remainder under one step long after the wheel stopped.
  events?.on('wheel', () => { if (!paused()) glide = slide = lead = null; });
  // Middle drag: anchor at the press, not at the first tick after it, so movement between the press
  // and that tick still pans (round 42: a quick drag lost its start). The release applies the
  // movement since the last tick the same way.
  events?.on('pointer-down', (e) => {
    slide = null;
    if (e.button === 1 && !paused()) camera.grabLand(1, e.sx, e.sy);
  });
  events?.on('pointer-up', (e) => {
    if (!dragLast || e.button !== dragLast.button || paused()) return;
    pull(e.sx, e.sy);
    const speed = Math.hypot(e.vsx ?? 0, e.vsy ?? 0);
    if (dragLast.on && smooth() && speed > 60) {
      const k = Math.min(1, SLIDE_MAX / speed);
      slide = { x: -e.vsx * k, y: -e.vsy * k };
    }
    dragLast = null;
    camera.clamp();
  });
  /** Moves the land with the pointer, now at view pixel (sx, sy). */
  function pull(sx, sy) {
    const d = dragLast;
    if (!d.on) {
      if (Math.hypot(sx - d.sx, sy - d.sy) < DRAG_START) return;
      d.on = true;
    }
    camera.x -= sx - d.sx; camera.y -= sy - d.sy;
    d.sx = sx; d.sy = sy;
  }
  const zoomEase = createZoomEase();
  /** Sets the display scale; the pointer stays on the same device pixel. */
  function rescale(scale) {
    const k = display.scale / scale, p = input.pointer;
    if (k === 1) return;
    display.setScale(scale);
    p.sx = Math.floor(p.sx * k); p.sy = Math.floor(p.sy * k);
  }
  const camera = {
    x: 0, y: 0,
    zoomEase,
    /** True while a drag is pulling the land along. */
    get dragging() { return !!dragLast?.on; },
    /** Starts pulling the land at view pixel (sx, sy) with `button` held (1 middle, 2 right). */
    grabLand(button, sx, sy) {
      if (dragLast) return;
      dragLast = { button, sx, sy, on: button === 1 };
      glide = slide = lead = null;
    },
    edgePan: true,
    /** Set by the interface: returns true while the pointer at the edge is on a panel. */
    edgeBlocked: null,
    /** World-pixel bounds of the map: { minX, maxX, minY, maxY }. */
    bounds() {
      return {
        minX: -world.h * 16 - MARGIN,
        maxX: world.w * 16 + MARGIN,
        minY: -MAX_Z * 8 - MARGIN,
        maxY: (world.w + world.h) * 8 + MARGIN,
      };
    },
    clamp() {
      const b = camera.bounds();
      const fit = (v, lo, hi, size) => (hi - lo <= size ? (lo + hi - size) / 2 : Math.min(Math.max(v, lo), hi - size));
      camera.x = fit(camera.x, b.minX, b.maxX, display.w);
      camera.y = fit(camera.y, b.minY, b.maxY, display.h);
    },
    /** Center the view on world point (x, y, z). */
    centerOn(x, y, z = 0) {
      const p = worldToScreen(x, y, z);
      camera.x = p.sx - display.w / 2;
      camera.y = p.sy - display.h / 2;
      camera.clamp();
      glide = lead = null;
    },
    /** Follows the point at() gives, easing after it (`rate` 1/s), until the player moves the view, somebody
     * calls another of these, or follow(null). `leading` tells whether it still does. */
    follow(at, rate = 1.1) { glide = slide = null; lead = at ? { at, rate, speed: 0 } : null; },
    get leading() { return !!lead; },
    /** A scene's cut: the view is centred on (x, y, z) at `scale` at once, and the picture that was there
     * melts away over `seconds`. */
    cut(x, y, z, scale, seconds = 0.5) {
      const old = display.scale;
      rescale(scale);
      camera.centerOn(x, y, z);
      if (smooth()) zoomEase.cut(old, scale, seconds);
    },
    /** Eases to `scale` about the middle of the view. A scene goes on leading. */
    zoomTo(scale, seconds = 0.6) {
      const old = display.scale, cx = camera.x + display.w / 2, cy = camera.y + display.h / 2;
      if (scale === old) return;
      rescale(scale);
      camera.x = cx - display.w / 2; camera.y = cy - display.h / 2;
      camera.clamp();
      if (smooth()) zoomEase.start(old, scale, display.devW / 2, display.devH / 2, seconds);
    },
    /** Eases the view just far enough that world point (x, y, z) is well inside it, no more. Nothing moves when
     * it already is, while a scene leads the view, or where the view may not glide. */
    glimpse(x, y, z = 0) {
      if (lead || dragLast || paused() || !smooth()) return;
      const p = worldToScreen(x, y, z), mx = display.w * 0.24, my = display.h * 0.26, x0 = camera.x, y0 = camera.y;
      const dx = Math.min(0, p.sx - x0 - mx) + Math.max(0, p.sx - x0 - display.w + mx), dy = Math.min(0, p.sy - y0 - my) + Math.max(0, p.sy - y0 - display.h + my);
      if (Math.hypot(dx, dy) < 6) return;
      camera.x += dx; camera.y += dy;
      camera.clamp();
      slide = null;
      glide = { t: 0, x0, y0, x1: camera.x, y1: camera.y };
      camera.x = x0; camera.y = y0;
    },
    /** Ease the view to world point (x, y, z), or jump there when smooth() says no. */
    glideTo(x, y, z = 0) {
      const x0 = camera.x, y0 = camera.y;
      camera.centerOn(x, y, z); // also finds the clamped end point
      if (!smooth()) return;
      glide = { t: 0, x0, y0, x1: camera.x, y1: camera.y };
      camera.x = x0; camera.y = y0;
    },
    /** Called instead of update() while the game is paused: wheel turns and drags made meanwhile are
     * dropped, or the view would jump by all of them at once afterwards. */
    hold() { input.wheel = 0; dragLast = slide = null; vx = vy = 0; },
    /** View pixel -> world pixel. */
    viewToWorldPx(vx, vy) { return { sx: vx + Math.round(camera.x), sy: vy + Math.round(camera.y) }; },
    /** World point -> view pixel. */
    worldToView(x, y, z = 0) {
      const p = worldToScreen(x, y, z);
      return { sx: Math.round(p.sx - Math.round(camera.x)), sy: Math.round(p.sy - Math.round(camera.y)) };
    },
    /** Zoom one step about a view pixel; dir +1 zooms in. */
    zoomStep(dir, vx = display.w / 2, vy = display.h / 2) {
      const old = display.scale;
      const wx = camera.x + vx, wy = camera.y + vy;
      if (!display.stepScale(dir)) return false;
      if (smooth()) zoomEase.start(old, display.scale, (vx + 0.5) * old, (vy + 0.5) * old);
      glide = slide = null; // its end point was worked out for the old view size
      const k = old / display.scale; // same device pixel -> new view pixel
      camera.x = wx - vx * k;
      camera.y = wy - vy * k;
      // the pointer stays on the same device pixel, which is a different view pixel at the new scale
      const p = input.pointer;
      p.sx = Math.floor(p.sx * k);
      p.sy = Math.floor(p.sy * k);
      camera.clamp();
      return true;
    },
    update(dt) {
      const k = input.keys, p = input.pointer, easy = smooth();
      zoomEase.advance(dt);
      let dx = 0, dy = 0;
      if (k.has('KeyA') || k.has('ArrowLeft')) dx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) dx += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) dy -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) dy += 1;
      if (PAN_KEYS.some((c) => k.has(c))) glide = slide = lead = null;
      const free = !p.buttons || (p.buttons === 1 && carrying());
      if (camera.edgePan && !lead && settings?.edgePan !== false && p.inside && free && !camera.edgeBlocked?.()) {
        const ex = p.sx < EDGE ? -1 : p.sx >= display.w - EDGE ? 1 : 0;
        const ey = p.sy < EDGE ? -1 : p.sy >= display.h - EDGE ? 1 : 0;
        edgeT = ex || ey ? edgeT + dt : 0;
        const e = easy ? Math.min(1, Math.max(0, edgeT - EDGE_WAIT) / EDGE_RAMP) : 1; // gentle: a pointer shooting past the edge moves nothing
        dx = Math.abs(dx) > 0 ? dx : ex * e; dy = Math.abs(dy) > 0 ? dy : ey * e;
        if ((ex || ey) && !lead) glide = slide = null; // a mouse left at the edge does not end a scene
      } else edgeT = 0;
      if (glide) {
        glide.t = Math.min(1, glide.t + dt / GLIDE_TIME);
        const e = glide.t * glide.t * (3 - 2 * glide.t);
        camera.x = glide.x0 + (glide.x1 - glide.x0) * e;
        camera.y = glide.y0 + (glide.y1 - glide.y0) * e;
        if (glide.t >= 1) glide = null;
      }
      if (lead) {
        const q = lead.at(), p1 = q && worldToScreen(q.x, q.y, q.z ?? 0);
        if (p1) {
          const tx = p1.sx - display.w / 2 - camera.x, ty = p1.sy - display.h / 2 - camera.y;
          lead.speed = Math.min(1, lead.speed + dt * 0.7); // sets off gently
          const e = easy ? 1 - Math.exp(-lead.rate * lead.speed * dt) : 1;
          camera.x += tx * e; camera.y += ty * e;
        }
      }
      const a = easy ? 1 - Math.exp(-PAN_RATE * dt) : 1;
      vx += (dx * KEY_SPEED - vx) * a; vy += (dy * KEY_SPEED - vy) * a;
      if (!dx && Math.abs(vx) < 4) vx = 0;
      if (!dy && Math.abs(vy) < 4) vy = 0;
      camera.x += vx * dt;
      camera.y += vy * dt;
      if (slide) {
        const s = Math.exp(-SLIDE_DRAG * dt), way = (1 - s) / SLIDE_DRAG;
        camera.x += slide.x * way; camera.y += slide.y * way;
        slide.x *= s; slide.y *= s;
        if (Math.hypot(slide.x, slide.y) < 10) slide = null;
      }
      // a drag: the world point under the pointer follows the pointer
      if (p.buttons & 4 && !dragLast) camera.grabLand(1, p.sx, p.sy);
      if (dragLast) { if (p.buttons & (dragLast.button === 1 ? 4 : 2)) pull(p.sx, p.sy); else dragLast = null; }
      // Wheel: one zoom step per WHEEL_STEP of accumulated delta; the remainder waits for more. At
      // the last scale the delta is dropped, so a later turn the other way acts at once.
      while (Math.abs(input.wheel) >= WHEEL_STEP) {
        const dir = input.wheel < 0 ? 1 : -1;
        if (!camera.zoomStep(dir, p.sx, p.sy)) { input.wheel = 0; break; }
        input.wheel += dir * WHEEL_STEP;
        if (dragLast) { dragLast.sx = p.sx; dragLast.sy = p.sy; } // the pointer now sits on another view pixel
      }
      camera.clamp();
    },
  };
  return camera;
}
