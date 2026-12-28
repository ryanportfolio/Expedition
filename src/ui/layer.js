// The interface's own pixel layer, laid over the game view. It keeps one size on screen whatever the
// world's zoom (drawn into the game's buffer, text was 10 px tall zoomed out and 30 px zoomed in),
// and it is redrawn only when what it shows changes, so a frame that changes nothing costs nothing.
//
// One layer pixel covers `scale` x `scale` device pixels, as game pixels do at their own scale.
// Colours are 0xAABBGGRR; 0 is see-through and a half-transparent black darkens the game below.
// Works without a canvas (node checks read `data`).
import { createViewBuffer } from '../render/buffer.js';
import { blit } from '../render/blit.js';

/** Smallest layer size, in layer px, that the panels lay out well in at the default menu size. */
const ROOM = { w: 560, h: 300 };
/** And at the largest menu size a player may choose. */
const TIGHT = { w: 400, h: 240 };

/** Device px per layer px for a window of devW x devH, with the player's size step (-1, 0, 1). */
export function layerScale(devW, devH, size = 0) {
  const fit = (r) => Math.floor(Math.min(devW / r.w, devH / r.h));
  const most = Math.max(1, fit(TIGHT));
  // a window a little too small for the roomy layout still gets letters of two device px a stroke
  const base = Math.max(fit(ROOM), Math.min(2, most), 1);
  return Math.min(most, Math.max(1, base + size));
}

export function createLayer(gameCanvas = null) {
  let canvas = null, c2d = null, view = createViewBuffer(0, 0), shown = null, placed = '';
  const layer = {
    scale: 1,
    get w() { return view.w; },
    get h() { return view.h; },
    get data() { return view.data; },
    get canvas() { return canvas; },
    /** Bumped at every redraw (checks count them). */
    draws: 0,
    /** Follows the window and the menu size. */
    fit(display, size) {
      const scale = layerScale(display.devW, display.devH, size);
      const w = Math.floor(display.devW / scale), h = Math.floor(display.devH / scale);
      layer.scale = scale;
      if (w !== view.w || h !== view.h) { view = createViewBuffer(w, h); shown = null; }
      if (!gameCanvas || !(w > 0) || !(h > 0)) return;
      if (!canvas) {
        canvas = gameCanvas.ownerDocument.createElement('canvas');
        canvas.id = 'ui';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.pointerEvents = 'none'; // presses go to the window listeners, as over the game canvas
        gameCanvas.after(canvas);
        c2d = canvas.getContext('2d');
      }
      const at = `${w},${h},${scale},${display.dpr}`;
      if (at !== placed) {
        placed = at;
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${(w * scale) / display.dpr}px`;
        canvas.style.height = `${(h * scale) / display.dpr}px`;
        shown = null;
      }
    },
    /** Runs paint(ctx) on a cleared layer when `key` differs from the last one drawn. */
    draw(key, lut, paint) {
      if (key === shown) return false;
      shown = key;
      layer.draws++;
      const { data, w, h } = view;
      data.fill(0);
      paint({ buf: data, w, h, lut, blit: (s, x, y, flipX = false, l = lut) => blit(data, w, h, s, x, y, l, flipX) });
      if (c2d && view.image) c2d.putImageData(view.image, 0, 0);
      return true;
    },
    /** The pointer in layer px. From its device position when there is one: a game pixel can span the
     * edge of a button, so going through the view's grid would miss by up to one of them. */
    pointer(display, p) {
      return p.dev ? { x: Math.floor(p.dev.x / layer.scale), y: Math.floor(p.dev.y / layer.scale) } : layer.fromView(display, p.sx, p.sy);
    },
    /** Game view px -> layer px. */
    fromView(display, sx, sy) {
      const k = display.scale / layer.scale;
      return { x: Math.floor((sx + 0.5) * k), y: Math.floor((sy + 0.5) * k) };
    },
    /** Layer px -> the game view px under it. */
    toView(display, x, y) {
      const k = layer.scale / display.scale;
      return { sx: Math.floor((x + 0.5) * k), sy: Math.floor((y + 0.5) * k) };
    },
  };
  return layer;
}
