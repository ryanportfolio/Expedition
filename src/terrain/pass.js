// Per-frame terrain draw: copy the visible window of the cached index buffer through the LUT into
// the view buffer. Some of it moves, keyed to sim time (deterministic): slow swells and glints on the
// water, foam that comes and goes along the shore, falling water, and gusts that cross the grass as
// lit blades. All of it is table lookups in small repeating patterns, so it costs little per pixel.
// The cache is either one whole buffer (buildTerrainCache, checks; drawn by copy(), a pixel at a time) or
// chunks painted on first use (createTerrainChunks, the game; paint() and stir() lay the still picture
// and then only the pixels that move). Both draw the same pixels, and check-terrain compares them, since the glint is keyed to cache
// coordinates, not to the buffer a pixel sits in.

import { WATER_LO, WATER_HI, GRASS_LO, GRAIN_LO, FALLING, CHURN, CHUNK } from './cache.js';
import { hash01, hash32 } from './noise.js';

// 64 x 64 glint phases; most cells never glint. A cell lights for one step out of 64.
const NEVER = 255; // phase of a cell that never glints
const GLINT = new Uint8Array(64 * 64);
for (let i = 0; i < GLINT.length; i++) {
  const h = hash32(i & 63, i >> 6, 977);
  GLINT[i] = (h & 7) < 3 ? (h >>> 8) & 63 : NEVER;
}
const GLINT_RATE = 5; // steps per second of sim time
const CYCLE = 1024; // steps before the water and the wind start again: every pattern below fits it whole

/** Smooth noise 0..255 that repeats every 256 x 128 px, with features cw x ch px. */
function pattern(cw, ch, salt) {
  const out = new Uint8Array(256 * 128), nx = 256 / cw, ny = 128 / ch;
  const at = (x, y) => hash01(((x % nx) + nx) % nx, ((y % ny) + ny) % ny, salt), ease = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
    const gx = Math.floor(x / cw), gy = Math.floor(y / ch), fx = ease(x / cw - gx), fy = ease(y / ch - gy);
    const a = at(gx, gy) * (1 - fx) + at(gx + 1, gy) * fx, b = at(gx, gy + 1) * (1 - fx) + at(gx + 1, gy + 1) * fx;
    out[y * 256 + x] = Math.min(255, (a * (1 - fy) + b * fy) * 256);
  }
  return out;
}
const SWELL = pattern(32, 4, 811), CROSS = pattern(16, 4, 823); // two sets of long low waves, sliding past each other
const GUST = pattern(64, 32, 839);
const STREAM = pattern(4, 16, 853);
// Which grass pixels are blades that catch the wind: short upright strokes, about one in seven.
const BLADE = new Uint8Array(64 * 64);
for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) BLADE[y * 64 + x] = (hash32(x, y >> 1, 877) & 7) < 1 ? 1 : 0;

/** The step at `time`: between two steps the same view shows the same pixels. */
export const glintStep = (time) => Math.floor(time * GLINT_RATE) & (CYCLE - 1);

/**
 * Draws the cache into ctx.buf at camera (ctx.camX, ctx.camY). time = sim seconds. With a chunked
 * cache, every chunk the view touches is painted first if need be; returns the number painted.
 */
export function drawTerrain(ctx, cache, time) {
  const { w: VW, h: VH, camX, camY } = ctx;
  const { w: CW, h: CH, ox, oy } = cache;
  const step = glintStep(time);
  if (!cache.data) {
    const base = baseOf(ctx, cache, 0);
    if (base) ctx.buf.fill(base);
    return paint(ctx.buf, ctx, cache, step, 0, VW, 0, VH);
  }
  // View pixel (vx, vy) shows cache pixel (vx + camX - ox, vy + camY - oy).
  const dx = camX - ox, dy = camY - oy;
  const vx0 = Math.max(0, -dx), vx1 = Math.min(VW, CW - dx);
  const vy0 = Math.max(0, -dy), vy1 = Math.min(VH, CH - dy);
  if (vx0 > 0 || vy0 > 0 || vx1 < VW || vy1 < VH) ctx.buf.fill(ctx.lut[WATER_LO] || 0); // open sea past the cache
  if (vx0 >= vx1 || vy0 >= vy1) return 0;
  copy(ctx, cache.data, CW, 0, 0, dx, dy, vx0, vx1, vy0, vy1, step);
  return 0;
}

// ---- the chunked cache: the still picture first, then the pixels that move over it

/** What shows where the cache holds nothing: open sea in a view that reaches past it, else `clear`. */
function baseOf({ w, h, camX, camY, lut }, { w: CW, h: CH, ox, oy }, clear) {
  const dx = camX - ox, dy = camY - oy;
  return dx < 0 || dy < 0 || dx + w > CW || dy + h > CH ? lut[WATER_LO] || 0 : clear;
}

// Which palette indices can change with the step: 1 water, falls and churn, 2 grass and grain where a
// blade stands (STIRS is the test copy() makes for each pixel, worked out once).
const STIRS = new Uint8Array(256);
for (let v = WATER_LO; v <= WATER_HI; v++) STIRS[v] = 1;
STIRS[FALLING] = STIRS[CHURN] = 1;
for (const v of [GRASS_LO + 3, GRASS_LO + 4, GRASS_LO + 5, GRAIN_LO + 4, GRAIN_LO + 5]) STIRS[v] = 2;

const stirring = new WeakMap(); // chunk -> the places in it (row * CHUNK + column) that can change
const places = new Uint16Array(CHUNK * CHUNK);
function stirsOf(chunk, cx0, cy0) {
  let list = stirring.get(chunk);
  if (list) return list;
  let n = 0;
  for (let i = 0; i < chunk.length; i++) {
    const k = STIRS[chunk[i]];
    if (k === 1 || (k === 2 && BLADE[(((cy0 + (i / CHUNK | 0)) & 63) << 6) | ((cx0 + i % CHUNK) & 63)])) places[n++] = i;
  }
  stirring.set(chunk, (list = places.slice(0, n)));
  return list;
}

/** Calls run(chunk, cx0, cy0, x0, x1, y0, y1) for the part of every chunk that lies in view columns
 * [x0, x1) and rows [y0, y1). Returns the number of chunks painted for it. */
function eachChunk(ctx, cache, x0, x1, y0, y1, run) {
  const dx = ctx.camX - cache.ox, dy = ctx.camY - cache.oy, built = cache.built;
  x0 = Math.max(x0, -dx); x1 = Math.min(x1, cache.w - dx);
  y0 = Math.max(y0, -dy); y1 = Math.min(y1, cache.h - dy);
  if (x0 >= x1 || y0 >= y1) return 0;
  const ci0 = Math.floor((x0 + dx) / CHUNK), ci1 = Math.floor((x1 - 1 + dx) / CHUNK);
  const cj0 = Math.floor((y0 + dy) / CHUNK), cj1 = Math.floor((y1 - 1 + dy) / CHUNK);
  cache.keep = Math.max(cache.keep, 2 * (ci1 - ci0 + 3) * (cj1 - cj0 + 3)); // the view and its prefetch ring, twice
  for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
    const cx0 = ci * CHUNK, cy0 = cj * CHUNK; // the chunk's cache pixel origin
    run(cache.chunk(ci, cj), cx0, cy0, Math.max(x0, cx0 - dx), Math.min(x1, cx0 + CHUNK - dx), Math.max(y0, cy0 - dy), Math.min(y1, cy0 + CHUNK - dy));
  }
  return cache.built - built;
}

/** Paints view columns [x0, x1), rows [y0, y1) of the ground into `px`, a picture the size of the view. */
function paint(px, ctx, cache, step, x0, x1, y0, y1) {
  const { w: VW, lut } = ctx, dx = ctx.camX - cache.ox, dy = ctx.camY - cache.oy;
  return eachChunk(ctx, cache, x0, x1, y0, y1, (chunk, cx0, cy0, ax, bx, ay, by) => {
    for (let y = ay; y < by; y++) {
      const src = (y + dy - cy0) * CHUNK + dx - cx0, dst = y * VW;
      for (let x = ax; x < bx; x++) { const c = lut[chunk[src + x]]; if (c) px[dst + x] = c; } // lut[0] is 0
    }
    stir(px, ctx, chunk, cx0, cy0, dx, dy, ax, bx, ay, by, step);
  });
}

/** Paints the moving pixels of one chunk that lie in the given part of the view. */
function stir(px, { w: VW, lut }, chunk, cx0, cy0, dx, dy, ax, bx, ay, by, step) {
  const list = stirsOf(chunk, cx0, cy0), left = cx0 - dx, top = cy0 - dy;
  const whole = ax === left && bx === left + CHUNK && ay === top && by === top + CHUNK;
  for (let k = 0; k < list.length; k++) {
    const i = list[k], col = i % CHUNK, row = i / CHUNK | 0, x = left + col, y = top + row;
    if (!whole && (x < ax || x >= bx || y < ay || y >= by)) continue;
    const c = lut[moved(chunk[i], cx0 + col, cy0 + row, step)];
    if (c) px[y * VW + x] = c;
  }
}

/** Palette index a stirring pixel shows at `step`: v is its own, (cx, cy) its place in the cache. */
function moved(v, cx, cy, step) {
  if (v >= WATER_LO && v <= WATER_HI) {
    const shade = v - WATER_LO;
    const m = SWELL[(((cy + (step >> 3)) & 127) << 8) | ((cx + step) & 255)] + CROSS[(((cy - (step >> 2)) & 127) << 8) | ((cx - step) & 255)];
    if (shade > 5) return shade === 6 && m < 215 ? v - 1 : v; // the wash draws back
    if (shade >= 1 && shade <= 4) {
      const g = GLINT[((cy & 63) << 6) | ((cx >> 1) & 63)];
      if (g !== NEVER && ((g + step) & 63) === 0) return v + 2; // NEVER first: see copy()
    }
    return m > 345 ? v + 1 : m < 150 && shade > 1 ? v - 1 : v;
  }
  if (v === FALLING) return WATER_LO + 4 + (STREAM[(((cy - step * 4) & 127) << 8) | (cx & 255)] >> 6);
  if (v === CHURN) return WATER_LO + 6 + (STREAM[(((cy + step * 3) & 127) << 8) | ((cx + step * 5) & 255)] >> 7);
  return GUST[(((cy + step) & 127) << 8) | ((cx - step * 3) & 255)] > 150 ? v + 1 : v; // a blade
}

/** A picture of the ground kept from frame to frame, for drawKept. */
export const createKept = () => ({ px: new Uint32Array(0), w: 0, h: 0, camX: 0, camY: 0, step: -1, base: 0, lut: null, cache: null });

/**
 * drawTerrain into ctx.buf over `clear`, by way of `kept`: what is still right in it is used again.
 * Nothing changed: copied. A new step: the pixels that move are painted afresh. The camera moved: the
 * picture is shifted and the strips that came into view are painted. Anything else: all of it.
 */
export function drawKept(ctx, cache, time, kept, clear) {
  const { w, h, camX, camY, lut } = ctx, step = glintStep(time), base = baseOf(ctx, cache, clear);
  let built = 0;
  const sx = camX - kept.camX, sy = camY - kept.camY;
  if (kept.w !== w || kept.h !== h || kept.lut !== lut || kept.cache !== cache || kept.base !== base || Math.abs(sx) >= w || Math.abs(sy) >= h) {
    if (kept.px.length !== w * h) kept.px = new Uint32Array(w * h);
    kept.px.fill(base);
    built = paint(kept.px, ctx, cache, step, 0, w, 0, h);
  } else {
    const { px } = kept;
    if (sx || sy) {
      const by = sy * w + sx; // rows wrap round into the strips, which are painted next
      if (by > 0) px.copyWithin(0, by); else px.copyWithin(-by, 0);
      const strip = (x0, x1, y0, y1) => {
        if (x0 >= x1 || y0 >= y1) return;
        for (let y = y0; y < y1; y++) px.fill(base, y * w + x0, y * w + x1);
        built += paint(px, ctx, cache, step, x0, x1, y0, y1);
      };
      const y0 = Math.max(0, -sy), y1 = Math.min(h, h - sy);
      strip(0, w, 0, y0); strip(0, w, y1, h);
      strip(0, -sx, y0, y1); strip(w - sx, w, y0, y1);
    }
    if (step !== kept.step) {
      const dx = camX - cache.ox, dy = camY - cache.oy;
      built += eachChunk(ctx, cache, 0, w, 0, h, (chunk, cx0, cy0, ax, bx, ay, by) => stir(px, ctx, chunk, cx0, cy0, dx, dy, ax, bx, ay, by, step));
    }
  }
  Object.assign(kept, { w, h, camX, camY, step, base, lut, cache });
  ctx.buf.set(kept.px);
  return built;
}

/** Copies view rows [vy0, vy1) x columns [vx0, vx1) from `src` (stride sw, holding cache pixels
 * from (sx0, sy0)) through the LUT; view pixel (vx, vy) is cache pixel (vx + dx, vy + dy). */
function copy(ctx, src, sw, sx0, sy0, dx, dy, vx0, vx1, vy0, vy1, step) {
  const { buf, w: VW, lut } = ctx;
  for (let vy = vy0; vy < vy1; vy++) {
    const cy = vy + dy, row = (cy - sy0) * sw + dx - sx0, dst = vy * VW, grow = (cy & 63) << 6;
    const swell = ((cy + (step >> 3)) & 127) << 8, cross = ((cy - (step >> 2)) & 127) << 8, gust = ((cy + step) & 127) << 8;
    for (let vx = vx0; vx < vx1; vx++) {
      let v = src[row + vx];
      if (!v) continue;
      const cx = vx + dx;
      if (v >= WATER_LO && v <= WATER_HI) {
        const shade = v - WATER_LO;
        const m = SWELL[swell | ((cx + step) & 255)] + CROSS[cross | ((cx - step) & 255)];
        if (shade <= 5) {
          // NEVER is tested before the phase sum: (255 + 1) & 63 === 0, so without it every
          // never-glint cell (about 5/8 of the sea) lit together at step 1, once every 12.8 s
          // (round 46).
          const g = shade >= 1 && shade <= 4 ? GLINT[grow | ((cx >> 1) & 63)] : NEVER;
          if (g !== NEVER && ((g + step) & 63) === 0) v += 2;
          else if (m > 345) v++;
          else if (m < 150 && shade > 1) v--;
        } else if (shade === 6 && m < 215) v--; // the wash draws back
      } else if (v === FALLING) {
        v = WATER_LO + 4 + (STREAM[(((cy - step * 4) & 127) << 8) | (cx & 255)] >> 6);
      } else if (v === CHURN) {
        v = WATER_LO + 6 + (STREAM[(((cy + step * 3) & 127) << 8) | ((cx + step * 5) & 255)] >> 7);
      } else if (((v >= GRASS_LO + 3 && v <= GRASS_LO + 5) || v === GRAIN_LO + 4 || v === GRAIN_LO + 5)
        && BLADE[grow | (cx & 63)] && GUST[gust | ((cx - step * 3) & 255)] > 150) v++;
      const c = lut[v];
      if (c) buf[dst + vx] = c;
    }
  }
}

/**
 * Paints up to `max` not yet painted chunks of a chunked cache round the view (nearest the view's
 * middle first), so a camera pan finds them ready: a ring one chunk wide, or as far as `reach` px [x, y]
 * from its edges, for a view about to be zoomed out. Returns the number painted.
 */
export function prefetchTerrain(ctx, cache, max = 1, [reachX, reachY] = [0, 0]) {
  if (cache.data || max <= 0) return 0;
  const dx = ctx.camX - cache.ox, dy = ctx.camY - cache.oy;
  let rx = Math.max(1, Math.ceil(reachX / CHUNK)), ry = Math.max(1, Math.ceil(reachY / CHUNK));
  // never more than are kept at once, or they would push each other out for ever
  if ((ctx.w / CHUNK + 2 + 2 * rx) * (ctx.h / CHUNK + 2 + 2 * ry) > cache.keep * 0.9) rx = ry = 1;
  const ci0 = Math.floor(dx / CHUNK) - rx, ci1 = Math.floor((dx + ctx.w - 1) / CHUNK) + rx;
  const cj0 = Math.floor(dy / CHUNK) - ry, cj1 = Math.floor((dy + ctx.h - 1) / CHUNK) + ry;
  const mx = (ci0 + ci1) / 2, my = (cj0 + cj1) / 2, todo = [];
  for (let cj = Math.max(0, cj0); cj <= Math.min(cache.rows - 1, cj1); cj++)
    for (let ci = Math.max(0, ci0); ci <= Math.min(cache.cols - 1, ci1); ci++)
      if (!cache.has(ci, cj)) todo.push({ ci, cj, d: Math.hypot(ci - mx, cj - my) });
  todo.sort((a, b) => a.d - b.d || a.cj - b.cj || a.ci - b.ci);
  for (const t of todo.slice(0, max)) cache.chunk(t.ci, t.cj);
  return Math.min(max, todo.length);
}
