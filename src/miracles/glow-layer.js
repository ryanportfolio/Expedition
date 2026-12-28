// Private pixelfx layer for small effects that follow an entity and sort in depth with it (the orb
// glows).
//
// Why not game.fx: the shared layer composites every effect in one plane, back layer under all
// sprites and front layer over all of them, so an orb glow would paint over a house standing in
// front of the orb. Its live list is also read by other code (scripts/check-engine.mjs expects
// exactly its own effect after loading a map with a temple site, where the orbs appear).
//
// Here each effect is two draw-list items beside its entity: the back layer just before the entity
// (id - 0.5) and the front layer just after it (id + 0.5). Each item paints the effect into a small
// frame of the effect's own size (meta.size) and composites it over the view pixels under it.
//
// Ticks on sim steps (update), paints on render (draw); update touches no DOM.
import { createFrame, clearFrame, createFx } from 'pixelfx';
import { compositeAt, touchedRuns } from '../render/fx.js';

export function createGlowLayer() {
  const items = new Map(); // key -> { inst, back, front, ox, oy, x, y, z, id }

  /** One layer's own small frame: painted when the effect has moved on, laid over the view every frame. */
  const layerOf = (inst, layer, fw, fh) => ({ inst, layer, frame: createFrame(fw, fh), runs: [], t: -1, x: 0, y: 0, z: 0, id: 0 });
  function paint(ctx, l, left, top) {
    if (l.t !== l.inst.t) { // an effect's picture follows from its time alone here: its options never change
      l.t = l.inst.t;
      l.inst.draw(clearFrame(l.frame), l.layer);
      touchedRuns(l.frame, l.runs);
    }
    compositeAt(l.frame, l.runs, ctx.view, left, top);
  }

  return {
    items,
    /** Start effect `mod` under `key` (replacing any effect there). Its origin sits on the item's point. */
    add(key, mod, opts) {
      const [fw, fh] = mod.meta?.size ?? [64, 64];
      const [ox, oy] = mod.meta?.origin ?? [fw >> 1, fh >> 1];
      const inst = createFx(mod, { ...opts, x: ox, y: oy });
      const it = { inst, layers: [layerOf(inst, 'back', fw, fh), layerOf(inst, 'front', fw, fh)], ox, oy, x: 0, y: 0, z: 0, id: 0 };
      for (const l of it.layers) l.draw = (c, vx, vy) => paint(c, l, vx - ox, vy - oy);
      items.set(key, it);
    },
    /** Put an item at a world point; `id` is the entity id it sorts beside. */
    place(key, x, y, z, id) {
      const it = items.get(key);
      if (!it) return;
      it.x = x; it.y = y; it.z = z; it.id = id;
    },
    remove(key) { items.delete(key); },
    clear() { items.clear(); },
    update(dt) { for (const it of items.values()) it.inst.update(dt); },
    /** Push the back and front draw-list items of every effect (render path only). */
    draw(ctx) {
      const motion = ctx.game?.motion?.enabled ? ctx.game.motion : null;
      for (const it of items.values()) {
        const e = motion && ctx.world.get(it.id), p = e ? motion.at(e) : it; // beside its entity as drawn
        for (const l of it.layers) {
          l.x = p.x; l.y = p.y; l.z = p.z; l.id = it.id + (l.layer === 'back' ? -0.5 : 0.5);
          ctx.list.push(l);
        }
      }
    },
  };
}
