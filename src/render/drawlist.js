// Draw list: world items collected each frame, sorted by the spec depth key, drawn back to front.
// Item: { x, y, z, id, sprite, flipX?, lut?, draw?, sortDepth? } (sortDepth: see depthKey in iso.js). With draw(ctx, vx, vy) the item paints itself;
// otherwise its sprite is blitted with the anchor on the projected point.
//
// Sorting: items go into slices of depth 1/64 tile wide, front to back in one pass, and only the few
// that share a slice are compared with each other. That gives the order of items.sort(compareDepth)
// without its many comparisons, which with a town of hundreds in view were a large share of the frame.
import { compareDepth, depthKey, worldToScreen } from '../world/iso.js';
import { blit } from './blit.js';

const SLICES = 64; // per tile of depth
const MAX_SLICES = 1 << 16;

export function createDrawList() {
  const items = [];
  let head = new Int32Array(0), next = new Int32Array(0), sorted = [];

  function sort() {
    const n = items.length;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const d = depthKey(items[i]); if (d < lo) lo = d; if (d > hi) hi = d; }
    const span = Math.floor((hi - lo) * SLICES) + 1;
    if (n < 32 || !(span <= MAX_SLICES)) return items.sort(compareDepth); // also when a depth is NaN or infinite
    if (head.length < span) head = new Int32Array(span);
    head.fill(-1, 0, span);
    if (next.length < n) next = new Int32Array(n * 2);
    for (let i = n - 1; i >= 0; i--) { // backwards, so each slice lists its items in the order they came
      const s = Math.floor((depthKey(items[i]) - lo) * SLICES);
      next[i] = head[s];
      head[s] = i;
    }
    sorted.length = 0;
    for (let s = 0; s < span; s++) {
      const from = sorted.length;
      for (let i = head[s]; i >= 0; i = next[i]) {
        const it = items[i];
        let k = sorted.length;
        while (k > from && compareDepth(sorted[k - 1], it) > 0) { sorted[k] = sorted[k - 1]; k--; }
        sorted[k] = it;
      }
    }
    for (let i = 0; i < n; i++) items[i] = sorted[i];
    return items;
  }

  return {
    items,
    push(item) { items.push(item); },
    clear() { items.length = 0; },
    sort,
    draw(ctx) {
      sort();
      for (const it of items) {
        const p = worldToScreen(it.x, it.y, it.z ?? 0);
        const vx = Math.round(p.sx - ctx.camX), vy = Math.round(p.sy - ctx.camY);
        if (it.draw) it.draw(ctx, vx, vy);
        else if (it.sprite) blit(ctx.buf, ctx.w, ctx.h, it.sprite, vx, vy, it.lut ? (ctx.tint?.(it.lut) ?? it.lut) : ctx.folk && (it.copyOf ?? it).kind === 'villager' ? ctx.folk : ctx.lut, !!it.flipX);
      }
    },
  };
}
