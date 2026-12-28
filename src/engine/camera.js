// Camera: (x, y) is the world-pixel position of the view's top-left corner. Pans with WASD/arrows,
// middle-button drag and the view edge; the wheel steps the display scale through SCALES, keeping
// the world point under the pointer fixed. Position is clamped so the view stays over the map's
// world-pixel bounds (centered when the view is larger than the map). Runs on sim ticks, or
// once per drawn frame in the real-time loop (game.frame), so the view that is shown is the view that
// clicks are measured in; touches no DOM (display.setScale is pure math, the canvas is resized at present time).
//
// Edge pan runs while camera.edgePan and the player's setting (game.settings.edgePan) are both on,
// camera.edgeBlocked (null, or a function the interface sets) does not return true, and no button is
// down; the left button may be down when the hand carries something, so a load can be taken past the
// view. A plain stroke or press at the edge does not pan. glideTo() eases the view to a world point;
// any pan by the player ends it.
import { worldToScreen } from '../world/iso.js';

const KEY_SPEED = 240; // world px / s
const EDGE = 2; // view px band that triggers edge pan
const MARGIN = 32; // world px of sea allowed past the map edge
const MAX_Z = 16;
// Wheel delta per zoom step. A mouse notch is 100 (Chrome, deltaMode pixels); a touchpad sends many
// small deltas (a few px each). Stepping on any delta made one touchpad flick jump 3 -> 4 -> 6.
const WHEEL_STEP = 100;
const GLIDE_TIME = 0.7; // s
const PAN_KEYS = ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** `carrying()` says whether the hand holds something, `smooth()` whether glideTo may take its
 * time, `paused()` whether the view must stay where it is. */
export function createCamera({ display, input, world, events = null, settings = null, carrying = () => false, smooth = () => false, paused = () => false }) {
  let dragLast = null;
  let glide = null; // { t, x0, y0, x1, y1 }
  // The event, not input.wheel: that keeps a remainder under one step long after the wheel stopped.
  events?.on('wheel', () => { if (!paused()) glide = null; });
  // Middle drag: anchor at the press, not at the first tick after it, so movement between the press
  // and that tick still pans (round 42: a quick drag lost its start). The release applies the
  // movement since the last tick the same way.
  events?.on('pointer-down', (e) => {
    if (e.button !== 1 || paused()) return;
    dragLast = { sx: e.sx, sy: e.sy };
    glide = null;
  });
  events?.on('pointer-up', (e) => {
    if (e.button !== 1 || !dragLast || paused()) return;
    camera.x -= e.sx - dragLast.sx; camera.y -= e.sy - dragLast.sy;
    dragLast = null;
    camera.clamp();
  });
  const camera = {
    x: 0, y: 0,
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
      glide = null;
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
    hold() { input.wheel = 0; dragLast = null; },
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
      glide = null; // its end point was worked out for the old view size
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
      const k = input.keys, p = input.pointer;
      let dx = 0, dy = 0;
      if (k.has('KeyA') || k.has('ArrowLeft')) dx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) dx += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) dy -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) dy += 1;
      if (PAN_KEYS.some((c) => k.has(c)) || p.buttons & 4) glide = null;
      const free = !p.buttons || (p.buttons === 1 && carrying());
      if (camera.edgePan && settings?.edgePan !== false && p.inside && free && !camera.edgeBlocked?.()) {
        const ex = p.sx < EDGE ? -1 : p.sx >= display.w - EDGE ? 1 : 0;
        const ey = p.sy < EDGE ? -1 : p.sy >= display.h - EDGE ? 1 : 0;
        dx += ex; dy += ey;
        if (ex || ey) glide = null;
      }
      if (glide) {
        glide.t = Math.min(1, glide.t + dt / GLIDE_TIME);
        const e = glide.t * glide.t * (3 - 2 * glide.t);
        camera.x = glide.x0 + (glide.x1 - glide.x0) * e;
        camera.y = glide.y0 + (glide.y1 - glide.y0) * e;
        if (glide.t >= 1) glide = null;
      }
      camera.x += Math.sign(dx) * KEY_SPEED * dt;
      camera.y += Math.sign(dy) * KEY_SPEED * dt;
      // middle drag: the world point under the pointer follows the pointer
      if (p.buttons & 4) {
        if (dragLast) { camera.x -= p.sx - dragLast.sx; camera.y -= p.sy - dragLast.sy; }
        dragLast = { sx: p.sx, sy: p.sy };
      } else dragLast = null;
      // Wheel: one zoom step per WHEEL_STEP of accumulated delta; the remainder waits for more. At
      // the last scale the delta is dropped, so a later turn the other way acts at once.
      while (Math.abs(input.wheel) >= WHEEL_STEP) {
        const dir = input.wheel < 0 ? 1 : -1;
        if (!camera.zoomStep(dir, p.sx, p.sy)) { input.wheel = 0; break; }
        input.wheel += dir * WHEEL_STEP;
        if (dragLast) dragLast = null; // the pointer now sits on another view pixel
      }
      camera.clamp();
    },
  };
  return camera;
}
