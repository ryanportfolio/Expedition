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

/** What sort of thing e is to the hand: a key of HAND.catch. */
export function sortOf(e) {
  if (e.tale && e.kind !== 'tree') return 'tale';
  if (e.part === 'rope') return 'rope';
  if (e.kind === 'relic' && e.madeBy === 'rival') return 'tale'; // what the other god holds out or carries off is what the press is meant for
  if (e.kind === 'villager' || e.kind === 'guest') return 'person';
  if (e.kind === 'beast') return 'beast';
  if (e.kind === 'orb' || e.kind === 'scroll') return 'orb';
  if (e.kind === 'wood' || e.kind === 'grain' || e.kind === 'ore') return 'loose';
  return e.kind === 'rock' ? 'rock' : e.kind === 'tree' ? 'tree' : 'big';
}

/** Screen px from view pixel (sx, sy) to the box of e as it is drawn (0 on it), and to the box's middle. */
export function distanceTo(e, sx, sy, camera, world, scale, T = HAND) {
  const b = entityBox(e, camera, T, world.drawnAt?.(e) ?? e);
  return {
    d: Math.hypot(Math.max(b.x0 - sx, 0, sx - b.x1), Math.max(b.y0 - sy, 0, sy - b.y1)) * scale,
    mid: Math.hypot((b.x0 + b.x1) / 2 - sx, (b.y0 + b.y1) / 2 - sy) * scale,
  };
}

/**
 * What the hand means to touch at view pixel (sx, sy). People aim by eye and a little off, and what they aim
 * at is small and walks, so the pointer need not be on it. Every candidate costs its distance in screen px
 * plus a handicap by its sort (HAND.catch), and the cheapest wins: someone 20 px away beats the tree right
 * under the pointer, wherever the leaves are, and the lost child of a tale beats them both. Trees, rocks and
 * the giant count only when the pointer is on their pixels, and among those the front-most. `scale` is the
 * display scale, so it feels the same at every zoom. `keepId` is the thing picked out last: it counts as
 * HAND.stick px nearer, so the choice does not flicker between two people walking side by side.
 * `crowdReach` caps the reach for everything but a tale: over a store people always mill about.
 */
export function pickReach(world, camera, sx, sy, filter, near, { scale = 3, keepId = null, crowdReach = Infinity } = {}, T = HAND) {
  const big = pickEntity(world, camera, sx, sy, (e) => T.catch[sortOf(e)].reach === 0 && filter(e), near, T);
  let best = big, cost = big ? T.catch[sortOf(big)].late : Infinity;
  for (const e of near ? world.query({ x: near.x, y: near.y, r: T.queryRadius }) : world.entities.values()) {
    const sort = sortOf(e), { reach, late } = T.catch[sort];
    if (reach === 0 || !filter(e)) continue;
    const { d, mid } = distanceTo(e, sx, sy, camera, world, scale, T), stick = e.id === keepId ? T.stick : 0;
    if (d - stick > (sort === 'tale' || sort === 'rope' ? reach : Math.min(reach, crowdReach))) continue;
    const c = d + mid * 0.15 + late - stick;
    if (c < cost) { best = e; cost = c; }
  }
  return best;
}
