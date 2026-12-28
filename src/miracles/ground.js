// What miracles leave on the ground: soot, embers, wet earth and puddles, and grass that stays greener where
// a kind one fell. Looks only.
//
// Marks are kept per tile as 8 x 8 cells. On flat ground one cell is exactly a run of 4 pixels on one
// row, so marks tile without gaps and follow the terraces. They are painted over the finished terrain
// and under everything that stands on it, and they fade: rain dries, grass grows back over soot.
import { GROUND } from '../terrain/cache.js';
import { dim, mix, add, hash, noise } from './paint.js';
import { idx } from '../art/palette.js';

const C = 8; // cells along a tile
const STEP = 0.25; // seconds between two rounds of fading
const SOOT_FADE = 0.7, WET_FADE = 3.2, LUSH_FADE = 0.25; // levels (of 255) lost each round: about 90, 20 and 250 seconds
const EMBERS = 7; // seconds soot keeps glowing
const SOOT = idx('ink', 1), PUDDLE = idx('water', 5), GLINT = idx('water', 7), LUSH = idx('heal', 4), LUSH_LIT = idx('heal', 5);

// each cell's own grain, the same on every tile, so edges are ragged but still
const GRAIN = new Float32Array(4096);
for (let i = 0; i < GRAIN.length; i++) GRAIN[i] = hash(i, 5);
const grain = (I, J) => GRAIN[(I & 63) * 64 + (J & 63)];

export function createGround(game) {
  const { world } = game;
  let tiles = new Map(); // tile index -> { x, y, z, soot, wet, hot }
  let clock = 0;
  const dry = (g) => g !== GROUND.DEEP && g !== GROUND.SHALLOW;

  function tile(tx, ty) {
    if (!world.inBounds(tx, ty)) return null;
    const i = ty * world.w + tx;
    let t = tiles.get(i);
    if (t) return t;
    if (!dry(world.ground[i])) return null;
    t = { x: tx, y: ty, z: game.surface.get().surf[i], soot: null, wet: null, lush: null, hot: 0, grass: world.ground[i] === GROUND.GRASS };
    tiles.set(i, t);
    return t;
  }

  /** Raises `what` toward `level` (0..255) in a circle of radius r tiles with a ragged edge. */
  function mark(what, x, y, r, level, hot = 0) {
    const reach = r + 0.4;
    for (let ty = Math.floor(y - reach); ty <= y + reach; ty++) for (let tx = Math.floor(x - reach); tx <= x + reach; tx++) {
      const t = tile(tx, ty);
      if (!t) continue;
      let cells = null;
      for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
        const I = tx * C + i, J = ty * C + j;
        const d = Math.hypot(tx + (i + 0.5) / C - x, ty + (j + 0.5) / C - y) / r + (noise(I / 5, J / 5) - 0.5) * 0.5;
        if (d >= 1) continue;
        cells ??= t[what] ??= new Float32Array(C * C);
        const v = level * Math.min(1, (1 - d) * 3), k = j * C + i;
        if (v > cells[k]) cells[k] = v;
      }
      if (cells && hot > t.hot) t.hot = hot;
    }
  }

  return {
    get tiles() { return tiles; },
    /** Leaves soot; `embers` seconds of glow with it. */
    burn(x, y, r, level = 220, embers = EMBERS) { mark('soot', x, y, r, level, embers); },
    /** Wets the ground. */
    soak(x, y, r, level = 255) { mark('wet', x, y, r, level); },
    /** Greener grass. */
    green(x, y, r, level = 255) { mark('lush', x, y, r, level); },
    clear() { tiles = new Map(); },
    save: () => tiles,
    load(m) { tiles = m; },

    update(dt) {
      clock += dt;
      for (const t of tiles.values()) if (t.hot > 0) t.hot -= dt;
      if (clock < STEP) return;
      clock -= STEP;
      for (const [i, t] of tiles) {
        t.soot = fade(t.soot, SOOT_FADE);
        t.wet = fade(t.wet, WET_FADE);
        t.lush = t.grass ? fade(t.lush, LUSH_FADE) : null;
        if (!t.soot && !t.wet && !t.lush) tiles.delete(i);
      }
    },

    /** Over the terrain, under everything else. `time` moves the glints and the embers. */
    draw(ctx, time) {
      const { buf, w, h, camX, camY, lut } = ctx, beat = Math.floor(time * 8);
      const soot = lut[SOOT], puddle = lut[PUDDLE], glint = lut[GLINT], lush = lut[LUSH], lit = lut[LUSH_LIT];
      for (const t of tiles.values()) {
        const left = (t.x - t.y) * 16 - camX, top = (t.x + t.y) * 8 - t.z * 8 - camY;
        if (left < -18 || left > w + 18 || top < -16 || top > h) continue;
        for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
          const y = top + i + j;
          if (y < 0 || y >= h) continue;
          const k = j * C + i, s = t.soot ? t.soot[k] : 0, m = t.wet ? t.wet[k] : 0, l = t.lush && s <= 0 ? t.lush[k] : 0;
          if (s <= 0 && m <= 0 && l <= 0) continue;
          const x = left + (i - j) * 2 - 2, a = Math.max(0, x), b = Math.min(w, x + 4), row = y * w;
          const I = t.x * C + i, J = t.y * C + j, g = grain(I, J);
          if (l > 20 + g * 70) { const c = g > 0.86 ? lit : lush, k2 = l > 140 ? 92 : 52; for (let p = row + a; p < row + b; p++) mix(buf, p, c, k2); }
          if (m > 24 + g * 60) {
            const deep = m > 120 && noise(I / 4.5 + 9, J / 4.5) > 0.77;
            for (let p = row + a; p < row + b; p++) {
              if (deep) mix(buf, p, puddle, 150); else dim(buf, p, 198, 206, 226);
            }
            if (deep && ((I * 3 + J * 5 + beat) & 31) === 0) for (let p = row + a; p < row + b; p++) mix(buf, p, glint, 200);
          }
          if (s > 20 + g * 70) {
            const depth = s > 150 ? 176 : s > 80 ? 128 : 74;
            for (let p = row + a; p < row + b; p++) mix(buf, p, soot, depth);
            if (t.hot > 0 && g < Math.min(0.2, t.hot * 0.03) && ((beat + (g * 970 | 0)) & 3)) {
              const e = Math.min(1, t.hot / 4);
              for (let p = row + a, end = Math.min(row + b, p + 2); p < end; p++) add(buf, p, (190 * e) | 0, (66 * e) | 0, (10 * e) | 0);
            }
          }
        }
      }
    },
  };

  function fade(cells, by) {
    if (!cells) return null;
    let left = false;
    for (let i = 0; i < cells.length; i++) if (cells[i] > 0) { cells[i] -= by; if (cells[i] > 0) left = true; }
    return left ? cells : null;
  }
}
