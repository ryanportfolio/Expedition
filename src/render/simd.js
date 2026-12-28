// Shading four pixels at a time, in WebAssembly: cloud shadows, long shadows, lamplight and the soft edges
// of the view all change the colours of a large part of the picture every frame, and in plain JavaScript that
// was the largest fixed cost of a big window.
//
// The view's pixels live in the module's own memory, so nothing is copied to use it. Where WebAssembly
// or its SIMD part is missing simdBuffer() returns null and src/render/light.js does the same sums
// itself: every channel is (value * factor) >> 8 and the pixel ends up opaque, so both give the same bytes
// (scripts/check-render.mjs compares them).
//
//   scale(at, n, r, g, b)   n pixels from pixel `at` on, by one factor (0..256) a channel
//   scaleBy(at, n)          n pixels from pixel `at` on, each by its own factor (0..255) in `factors`
//   add(at, n)              adds `light` (0x00BBGGRR a pixel) to n pixels from `at` on, stopping at 255
//
// There is no build step here, so the module is put together from its instructions below.

const I32 = 0x7f, V128 = 0x7b, VOID = 0x40;
const get = (i) => [0x20, i], set = (i) => [0x21, i];
const uleb = (n) => { const out = []; do { out.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return out; };
const int = (n) => [0x41, n]; // i32.const, -64..63
const ADD = 0x6a, SUB = 0x6b, LESS = 0x48, END = 0x0b;
const simd = (op, ...rest) => [0xfd, ...uleb(op), ...rest];
const LOAD = simd(0x00, 0, 0), STORE = simd(0x0b, 0, 0); // four pixels, any alignment
const LOAD1 = simd(0x5c, 0, 0), STORE1 = simd(0x5a, 0, 0, 0); // one pixel
const SPLAT16 = simd(0x10), lane16 = (i) => simd(0x1a, i), OR = simd(0x50), NARROW = simd(0x66);
const LOW = simd(0x89), HIGH = simd(0x8a), SHR16 = simd(0x8d), MUL16 = simd(0x95); // bytes to 16 bits and back
const LIGHTER = simd(0x70); // adds bytes, stopping at 255
const OPAQUE = simd(0x0c, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255);
const NOTHING = simd(0x0c, ...new Array(16).fill(0));

/** The two pixels in half `half` of local `px`, scaled by the 16-bit factors that `by` leaves. */
const half = (px, which, by) => [...get(px), ...which, ...by, ...MUL16, ...int(8), ...SHR16];
const step = (local, n) => [...get(local), ...int(n), ADD, ...set(local)];
/** while (n >= size) { body; n -= size } */
const loop = (n, size, body) => [0x02, VOID, 0x03, VOID, ...get(n), ...int(size), LESS, 0x0d, 1, ...body, ...get(n), ...int(size), SUB, ...set(n), 0x0c, 0, END, END];
/** Factors 0 and 1 (or 2 and 3) of the four bytes in local `k`, four times each, as 16-bit numbers. */
const spread = (k, a, b) => [...get(k), ...NOTHING, ...simd(0x0d, a, 16, a, 16, a, 16, a, 16, b, 16, b, 16, b, 16, b, 16)];

function moduleBytes() {
  const section = (id, body) => [id, ...uleb(body.length), ...body];
  const text = (s) => [s.length, ...[...s].map((c) => c.charCodeAt(0))];
  const func = (locals, code) => { const body = [locals.length, ...locals.flatMap((t) => [1, t]), ...code, END]; return [...uleb(body.length), ...body]; };
  // scale(p, n, r, g, b): locals 5 factors, 6 pixels
  const scale = func([V128, V128], [
    ...get(2), ...SPLAT16, ...get(3), ...lane16(1), ...get(3), ...lane16(5), ...get(4), ...lane16(2), ...get(4), ...lane16(6), ...set(5),
    ...loop(1, 4, [...get(0), ...get(0), ...LOAD, ...set(6), ...half(6, LOW, get(5)), ...half(6, HIGH, get(5)), ...NARROW, ...OPAQUE, ...OR, ...STORE, ...step(0, 16)]),
    ...loop(1, 1, [...get(0), ...get(0), ...LOAD1, ...set(6), ...half(6, LOW, get(5)), ...NOTHING, ...NARROW, ...OPAQUE, ...OR, ...STORE1, ...step(0, 4)]),
  ]);
  // scaleBy(p, q, n): q the factors, a byte each; locals 3 four factors, 4 pixels
  const scaleBy = func([V128, V128], [
    ...loop(2, 4, [...get(1), ...LOAD1, ...set(3), ...get(0), ...get(0), ...LOAD, ...set(4), ...half(4, LOW, spread(3, 0, 1)), ...half(4, HIGH, spread(3, 2, 3)), ...NARROW, ...OPAQUE, ...OR, ...STORE, ...step(0, 16), ...step(1, 4)]),
    ...loop(2, 1, [...get(0), ...get(0), ...LOAD1, ...set(4), ...half(4, LOW, [...get(1), 0x2d, 0, 0, ...SPLAT16]), ...NOTHING, ...NARROW, ...OPAQUE, ...OR, ...STORE1, ...step(0, 4), ...step(1, 1)]),
  ]);
  // add(p, q, n): q the light, four bytes a pixel
  const add = func([I32], [
    ...loop(2, 4, [...get(0), ...get(0), ...LOAD, ...get(1), ...LOAD, ...LIGHTER, ...STORE, ...step(0, 16), ...step(1, 16)]),
    ...loop(2, 1, [...get(0), ...get(0), ...LOAD1, ...get(1), ...LOAD1, ...LIGHTER, ...STORE1, ...step(0, 4), ...step(1, 4)]),
  ]);
  return Uint8Array.from([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, [2, 0x60, 5, I32, I32, I32, I32, I32, 0, 0x60, 3, I32, I32, I32, 0]),
    ...section(2, [1, ...text('e'), ...text('m'), 2, 0, 0]), // the memory comes from outside
    ...section(3, [3, 0, 1, 1]),
    ...section(7, [3, ...text('scale'), 0, 0, ...text('scaleBy'), 0, 1, ...text('add'), 0, 2]),
    ...section(10, [3, ...scale, ...scaleBy, ...add]),
  ]);
}

let compiled; // undefined: not tried yet, null: not to be had here
/** Room for n pixels: { data, light (Uint32Array), factors (Uint8Array), scale, scaleBy, add }, or null. */
export function simdBuffer(n) {
  if (!(n > 0)) return null;
  try {
    if (compiled === undefined) { const bytes = moduleBytes(); compiled = WebAssembly.validate(bytes) ? new WebAssembly.Module(bytes) : null; }
    if (!compiled) return null;
    const m = new WebAssembly.Memory({ initial: Math.ceil((n * 9 + 16) / 65536) });
    const { scale, scaleBy, add } = new WebAssembly.Instance(compiled, { e: { m } }).exports;
    return {
      data: new Uint32Array(m.buffer, 0, n),
      light: new Uint32Array(m.buffer, n * 4, n),
      factors: new Uint8Array(m.buffer, n * 8, n),
      scale: (at, count, r, g, b) => scale(at * 4, count, r, g, b),
      scaleBy: (at, count) => scaleBy(at * 4, n * 8 + at, count),
      add: (at, count) => add(at * 4, (n + at) * 4, count),
    };
  } catch {
    compiled = null;
    return null;
  }
}
