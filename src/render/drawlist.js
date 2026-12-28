// Draw list: world items collected each frame, sorted by the spec depth key, drawn back to front.
// Item: { x, y, z, id, sprite, flipX?, lut?, draw?, sortDepth? } (sortDepth: see depthKey in iso.js). With draw(ctx, vx, vy) the item paints itself;
// otherwise its sprite is blitted with the anchor on the projected point.
//
// Sorting: items go into slices of depth 1/64 tile wide, front to back in one pass, and only the few
// that share a slice are compared with each other. That gives the order of items.sort(compareDepth)
// without its many comparisons, which with a town of hundreds in view were a large share of the frame.
// Things drawn over the whole world (birds, rain, falling meteors) carry a depth far past any tile's;
// they are set aside and sorted on their own, or one bird would stretch the slices over a million tiles.
// Each depth is worked out once: the items are of many shapes, so reading them again is what costs.
import { compareDepth, depthKey } from '../world/iso.js';
import { blit } from './blit.js';

const SLICES = 64; // per tile of depth
const MAX_SLICES = 1 << 16;
const OVER = 1e4; // no point on a map is this deep

export function createDrawList() {
  const items = [];
  let head = new Int32Array(0), next = new Int32Array(0), order = new Int32Array(0), depth = new Float64Array(0);
  const sorted = [], over = [];

  /** Order of items a and b, by index: compareDepth on the depths already worked out. */
  const after = (a, b) => {
    const d = depth[a] - depth[b];
    if (d) return d > 0;
    const p = items[a], q = items[b];
    return ((p.z ?? 0) - (q.z ?? 0) || (p.id ?? 0) - (q.id ?? 0)) > 0;
  };

  function sort() {
    const n = items.length;
    if (n < 32) return items.sort(compareDepth);
    if (next.length < n) { next = new Int32Array(n * 2); order = new Int32Array(n * 2); depth = new Float64Array(n * 2); }
    let lo = Infinity, hi = -Infinity;
    over.length = 0;
    for (let i = 0; i < n; i++) {
      const d = depth[i] = depthKey(items[i]);
      if (d < OVER) { if (d < lo) lo = d; if (d > hi) hi = d; }
      else if (d < Infinity) over.push(i);
      else return items.sort(compareDepth); // no number, or endless
    }
    const span = hi < lo ? 0 : Math.floor((hi - lo) * SLICES) + 1;
    if (!(span <= MAX_SLICES)) return items.sort(compareDepth);
    if (head.length < span) head = new Int32Array(span);
    head.fill(-1, 0, span);
    for (let i = n - 1; i >= 0; i--) { // backwards, so each slice lists its items in the order they came
      if (depth[i] >= OVER) continue;
      const s = Math.floor((depth[i] - lo) * SLICES);
      next[i] = head[s];
      head[s] = i;
    }
    let count = 0;
    for (let s = 0; s < span; s++) {
      const from = count;
      for (let i = head[s]; i >= 0; i = next[i]) {
        let k = count++;
        while (k > from && after(order[k - 1], i)) { order[k] = order[k - 1]; k--; }
        order[k] = i;
      }
    }
    const from = count;
    for (const i of over) {
      let k = count++;
      while (k > from && after(order[k - 1], i)) { order[k] = order[k - 1]; k--; }
      order[k] = i;
    }
    for (let k = 0; k < n; k++) sorted[k] = items[order[k]];
    for (let k = 0; k < n; k++) items[k] = sorted[k];
    sorted.length = 0; // keeps nothing alive that has left the world
    return items;
  }

  return {
    items,
    push(item) { items.push(item); },
    clear() { items.length = 0; },
    sort,
    draw(ctx) {
      sort();
      const { buf, w, h, camX, camY, lut, tint, folk } = ctx; // folk: people stand out a little after dark
      let from = null, to = null; // an item's own LUT and its colours in this light: neighbours often share it
      for (let i = 0; i < items.length; i++) {
        const it = items[i], x = it.x, y = it.y;
        const vx = Math.round((x - y) * 16 - camX), vy = Math.round((x + y) * 8 - (it.z ?? 0) * 8 - camY); // worldToScreen
        if (it.draw) { it.draw(ctx, vx, vy); continue; }
        const s = it.sprite;
        if (!s) continue;
        const own = it.lut;
        if (own && own !== from) { from = own; to = tint?.(own) ?? own; }
        blit(buf, w, h, s, vx, vy, own ? to : folk && (it.copyOf ?? it).kind === 'villager' ? folk : lut, !!it.flipX);
      }
    },
  };
}
