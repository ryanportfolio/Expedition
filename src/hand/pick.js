// Entity picking under a view pixel. Each candidate's box is its sprite's rectangle around the
// projected anchor (mirrored for flipX), or a kind-sized box standing on its world point when it has
// no sprite, grown by HAND.pickPad and widened to HAND.pickMin. Large sprites also need an opaque
// pixel within pickPad of the pointer, so the transparent corners of a tree or the creature do not
// steal clicks. Among hits the front-most in draw order wins (depth x + y, then z, then id), which
// accounts for terrain height because boxes come from projected positions. Pure: no DOM.
import { compareDepth } from '../world/iso.js';
import { HAND } from './tunables.js';
import { rotateSprite } from '../motion/sprite-fx.js';

/** The sprite e lies on the ground in: a thrown tree rests on its side. */
const shapeOf = (e) => (e.lying && !e.held && e.sprite ? rotateSprite(e.sprite, e.lying * 11, 'anchor') : e.sprite);

const PIXEL_TEST_AREA = 400; // sprites bigger than this (in px) use the opaque-pixel test

/** View-pixel box { x0, y0, x1, y1 } (inclusive) of entity e drawn at `at`, before padding. */
export function entityBox(e, camera, T = HAND, at = e) {
  const v = camera.worldToView(at.x, at.y, at.z ?? 0);
  const s = shapeOf(e);
  if (s && s.w && s.h) {
    const left = e.flipX ? v.sx - (s.w - 1 - s.ax) : v.sx - s.ax;
    return { x0: left, y0: v.sy - s.ay, x1: left + s.w - 1, y1: v.sy - s.ay + s.h - 1, v };
  }
  const hb = e.hitBox ?? T.hitBox[e.kind] ?? T.hitBox.default;
  const x0 = v.sx - Math.floor(hb.w / 2);
  return { x0, y0: v.sy - hb.h + 1, x1: x0 + hb.w - 1, y1: v.sy, v };
}

/** True when view pixel (sx, sy) is on entity e. */
export function hitsEntity(e, sx, sy, camera, T = HAND, at = e) {
  const b = entityBox(e, camera, T, at);
  let { x0, y0, x1, y1 } = b;
  const grow = (lo, hi) => {
    const need = T.pickMin - (hi - lo + 1);
    return need > 0 ? [lo - Math.floor(need / 2), hi + Math.ceil(need / 2)] : [lo, hi];
  };
  [x0, x1] = grow(x0, x1);
  [y0, y1] = grow(y0, y1);
  const pad = T.pickPad;
  if (sx < x0 - pad || sx > x1 + pad || sy < y0 - pad || sy > y1 + pad) return false;
  const s = shapeOf(e);
  if (!s || !s.data || s.w * s.h <= PIXEL_TEST_AREA) return true;
  // opaque pixel within pad of the pointer
  for (let dy = -pad; dy <= pad; dy++) {
    for (let dx = -pad; dx <= pad; dx++) {
      const px = sx + dx - b.x0, py = sy + dy - b.y0;
      if (px < 0 || py < 0 || px >= s.w || py >= s.h) continue;
      const col = e.flipX ? s.w - 1 - px : px;
      if (s.data[py * s.w + col]) return true;
    }
  }
  return false;
}

/**
 * Front-most entity under view pixel (sx, sy) that passes filter(e), or null.
 * near = { x, y } ground point to search around (HAND.queryRadius); without it every entity is tested.
 */
export function pickEntity(world, camera, sx, sy, filter, near = null, T = HAND) {
  const list = near ? world.query({ x: near.x, y: near.y, r: T.queryRadius }) : world.entities.values();
  let best = null, front = null;
  for (const e of list) {
    if (!filter(e)) continue;
    const at = world.drawnAt?.(e) ?? e;
    if (!hitsEntity(e, sx, sy, camera, T, at)) continue;
    const depth = at === e ? e : { x: at.x, y: at.y, z: at.z, id: e.id, sortDepth: e.sortDepth };
    if (!best || compareDepth(depth, front) > 0) { best = e; front = depth; }
  }
  return best;
}

/**
 * What the hand means to touch at view pixel (sx, sy): the front-most thing right under it, else the
 * nearest small thing (HAND.small) within `reachPx` screen px (HAND.reach). `scale` is the display scale, so the
 * reach feels the same at every zoom. `keepId` is the thing picked out last: it counts as HAND.stick
 * screen px nearer, so the choice does not flicker between two people walking side by side.
 */
export function pickReach(world, camera, sx, sy, filter, near, { scale = 3, keepId = null, reachPx = HAND.reach } = {}, T = HAND) {
  const hit = pickEntity(world, camera, sx, sy, filter, near, T);
  if (hit || !near) return hit;
  const reach = reachPx / scale, stick = T.stick / scale;
  let best = null, bd = reach;
  for (const e of world.query({ x: near.x, y: near.y, r: T.queryRadius })) {
    if (!T.small.includes(e.kind) || !filter(e)) continue;
    const b = entityBox(e, camera, T, world.drawnAt?.(e) ?? e);
    const d = Math.hypot(Math.max(b.x0 - sx, 0, sx - b.x1), Math.max(b.y0 - sy, 0, sy - b.y1));
    const score = d - (e.id === keepId ? stick : 0); // the one outlined also stays in reach that much longer
    if (score < bd || (!best && score <= bd)) { best = e; bd = score; }
  }
  return best;
}
