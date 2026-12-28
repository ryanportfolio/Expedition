// Sprite blit per spec. Sprite = { w, h, ax, ay, data: Uint8Array(w*h) } of palette indices
// (0 transparent). (x, y) is where the anchor pixel (ax, ay) lands in dst. flipX mirrors the sprite
// about its anchor column, so the anchor stays put. lut maps index -> 0xAABBGGRR. Clips to dst.
//
// A sprite drawn a second time gets its opaque runs worked out and kept, and is drawn run by run from
// then on: asking of every pixel whether it is there took longer than copying the ones that are. So a
// sprite's data must not change once it has been drawn (nothing in the game does that).

const known = new WeakMap(); // sprite -> null (drawn once) or its runs: row, first column, column past the last
function runsOf(sprite) {
  const had = known.get(sprite);
  if (had) return had;
  if (had === undefined) { known.set(sprite, null); return null; }
  const { w, h, data } = sprite, out = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    if (!data[r * w + c]) continue;
    const from = c;
    while (c < w && data[r * w + c]) c++;
    out.push(r, from, c);
  }
  const runs = Int32Array.from(out);
  known.set(sprite, runs);
  return runs;
}

export function blit(dst, dw, dh, sprite, x, y, lut, flipX = false) {
  const { w, h, ax, ay, data } = sprite;
  x |= 0; y |= 0;
  const top = y - ay;
  const r0 = Math.max(0, -top), r1 = Math.min(h, dh - top);
  if (r0 >= r1) return;
  // destination column of source column c: x + (c - ax) normally, x - (c - ax) mirrored
  const dir = flipX ? -1 : 1;
  const base = x - dir * ax;
  let c0, c1;
  if (!flipX) { c0 = Math.max(0, -base); c1 = Math.min(w, dw - base); }
  else { c0 = Math.max(0, base - dw + 1); c1 = Math.min(w, base + 1); }
  if (c0 >= c1) return;
  const runs = runsOf(sprite);
  if (runs) {
    for (let k = 0; k < runs.length; k += 3) {
      const r = runs[k];
      if (r < r0) continue;
      if (r >= r1) return;
      const from = r * w + Math.max(c0, runs[k + 1]), to = r * w + Math.min(c1, runs[k + 2]);
      if (flipX) for (let s = from, d = (top + r) * dw + base + r * w - from; s < to; s++, d--) dst[d] = lut[data[s]];
      else for (let s = from, d = (top + r) * dw + base - r * w + from; s < to; s++, d++) dst[d] = lut[data[s]];
    }
    return;
  }
  for (let r = r0; r < r1; r++) {
    const srow = r * w, drow = (top + r) * dw + base;
    for (let c = c0; c < c1; c++) {
      const v = data[srow + c];
      if (v) dst[drow + dir * c] = lut[v];
    }
  }
}
