// Renderer. Frame order:
//   1. clear the view buffer to the background color (left to the ground pass when that draws first,
//      since it nearly always covers the whole view: pass.clears)
//   2. terrain passes (registered with addTerrainPass), in registration order
//   3. systems' draw(ctx) in spec order: they push world items into ctx.list or queue overlays
//   4. world entities that carry a `sprite` and overlap the view are pushed into the draw list
//      (spriteInView: on the island of step 2 most entities are off screen, and sorting and
//      projecting them all cost more than drawing the visible ones)
//   5. shadows and pools of lamplight on the ground (light.js), then the fx back layer
//   6. draw list, sorted by depth key (x + y, or an item's sortDepth; then z, then id)
//   7. cloud shadows (real-time loop only), fx front layer, darker view edges
//   8. overlays (screen space, registration order), then present to the canvas
import { createViewBuffer, rgba } from './buffer.js';
import { CASTS, createLight } from './light.js';
import { createDrawList } from './drawlist.js';
import { blit } from './blit.js';
import { worldToScreen } from '../world/iso.js';

/** True when entity e's sprite, anchored at its projected point, may cover a pixel of a w x h view
 * whose top-left is world pixel (camX, camY), grown by `pad` px on every side. Conservative by a
 * pixel: the draw list rounds the anchor, and a mirrored sprite spans w columns on the other side of
 * its anchor column. */
export function spriteInView(e, camX, camY, w, h, pad = 0) {
  const s = e.sprite, x = e.x, y = e.y; // worldToScreen, written out: every entity goes through here every frame
  const vx = (x - y) * 16 - camX, reach = Math.max(s.ax, s.w - s.ax) + 1 + pad;
  if (!(vx + reach >= 0 && vx - reach < w)) return false;
  const vy = (x + y) * 8 - (e.z ?? 0) * 8 - camY;
  return vy + (s.h - s.ay) + 1 + pad >= 0 && vy - s.ay - 1 - pad < h;
}

/** Px the motion layer may draw an entity away from its sim position: the trail of a walker, a swinging load. */
const DRAWN_PAD = 32;

export function createRenderer(game) {
  const list = createDrawList();
  const light = createLight();
  const outside = []; // past the view's edge, but near enough to throw a shadow into it
  const terrainPasses = [];
  const overlays = [];
  let view = createViewBuffer(0, 0);

  const renderer = {
    light,
    clearColor: rgba('#0b1730'),
    /** Default LUT (Uint32Array(256)); the alignment system swaps it. */
    lut: new Uint32Array(256),
    /** Draw only the entity sprites that overlap the view (spriteInView). Checks turn it off to
     * compare a frame against the same frame with every sprite drawn. */
    cull: true,
    get view() { return view; },
    /** The terrain pass that draws first, straight over the clear colour. */
    get firstPass() { return terrainPasses[0]; },
    list,
    /** fn(ctx) runs after clear and before entities. Returns an unregister function. */
    addTerrainPass(fn) {
      terrainPasses.push(fn);
      return () => { const i = terrainPasses.indexOf(fn); if (i >= 0) terrainPasses.splice(i, 1); };
    },
    render() {
      const { display, camera, world, fx, systems } = game;
      if (view.w !== display.w || view.h !== display.h) view = createViewBuffer(display.w, display.h, true);
      // In the real-time loop the motion layer gives the camera and every drawn position.
      const motion = game.motion?.enabled ? game.motion : null;
      const at = motion ? motion.camera() : camera;
      const camX = Math.round(at.x), camY = Math.round(at.y);
      const pad = motion ? DRAWN_PAD : 0;
      // The hours pass in the real-time loop only; scenarios and node checks stay at the opening evening.
      light.set(motion ? motion.dayTime() : null);
      const m = light.margin(); // what stands just outside, toward the sun, still throws its shadow in
      const ctx = {
        buf: view.data, w: view.w, h: view.h, view, camX, camY, lut: light.tint(renderer.lut), tint: light.tint, world, list, game, cull: renderer.cull, margin: m, outside,
        blit: (sprite, vx, vy, flipX = false, lut = ctx.lut) => blit(view.data, view.w, view.h, sprite, vx, vy, lut, flipX),
        toView: (x, y, z = 0) => { const p = worldToScreen(x, y, z); return { vx: Math.round(p.sx - camX), vy: Math.round(p.sy - camY) }; },
        overlay: (fn) => overlays.push(fn),
      };
      if (systems.voyage?.paint(ctx)) { // a picture in place of the world
        overlays.length = 0;
        systems.ui.draw(ctx);
        systems.audio?.draw(ctx); // it writes its music a second ahead, here too
        for (const fn of overlays) fn(ctx);
        display.present(view.image);
        return ctx;
      }
      if (!terrainPasses[0]?.clears) view.data.fill(renderer.clearColor);
      ctx.lut = light.ground(renderer.lut);
      for (const pass of terrainPasses) pass(ctx);
      ctx.lut = light.tint(renderer.lut);
      list.clear();
      overlays.length = 0;
      for (const name of game.systemOrder) systems[name].draw(ctx);
      ctx.lut = light.tint(renderer.lut); // the alignment system may just have set a new one
      outside.length = 0;
      const beyond = m.left + m.right + m.top > 0; // no shadows at night, so nothing past the edge matters
      for (const e of world.entities.values()) {
        if (!e.sprite) continue;
        if (!renderer.cull || spriteInView(e, camX, camY, view.w, view.h, pad)) list.push(motion ? motion.item(e) : e);
        else if (beyond && CASTS.has(e.kind) && spriteInView(e, camX - m.left, camY - m.top, view.w + m.left + m.right, view.h + m.top)) outside.push(motion && e.kind !== 'tree' ? motion.item(e) : e);
      }
      motion?.draw(ctx);
      light.shadows(ctx, list.items, outside);
      light.pools(ctx, motion ? game.scenery.lamps() : []);
      fx.draw(view, camX, camY, 'back');
      ctx.folk = light.folk(renderer.lut);
      list.draw(ctx);
      if (motion) light.clouds(ctx, motion.time);
      fx.draw(view, camX, camY, 'front');
      light.vignette(ctx);
      ctx.lut = renderer.lut; // the hand and the interface keep their own colours
      for (const fn of overlays) fn(ctx);
      display.present(view.image);
      return ctx;
    },
  };
  return renderer;
}
