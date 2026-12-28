// Small world particles: dust, leaves, chips and chimney smoke, drawn as palette pixels.
//
// Visual only: they read nothing from the sim and own their seeded generator, so game.rng and a
// replay never notice them. update() runs on the fixed tick; draw() blends the last two ticks so
// motion is smooth at any display rate. Each particle is its own draw-list item, so it sorts with
// the villagers and trees around it. Records are reused, and past CAP the oldest one goes.
//
// A particle keeps its birth point in world units and its travel in screen px: u to the right,
// v up, g down the screen along the ground (g changes depth, u and v do not).
import { idx } from '../art/palette.js';
import { createRng } from '../engine/rng.js';

const CAP = 500;
const SEED = 0x5eed;
const FIRST_ID = -1000000; // far below entity ids and other effects' small negative ids

const colors = (ramp, ...shades) => shades.map((s) => idx(ramp, s));
const DUST = [...colors('dirt', 5, 6), ...colors('sand', 4)];
const LEAF = colors('foliage', 3, 4, 6, 7);
const CHIP = { wood: [...colors('bark', 4, 5), ...colors('thatch', 5)], stone: colors('rock', 4, 5, 6) };
const SMOKE = colors('rock', 5);

// Puff shapes by size: rows of column spans [from, to] relative to the particle's pixel.
const SHAPES = [null, [[0, 0]], [[0, 1], [0, 1]], [[1, 1], [0, 2], [1, 1]], [[1, 2], [0, 3], [0, 3], [1, 2]],
  [[1, 3], [0, 4], [0, 4], [0, 4], [1, 3]]];

// Draw method of a particle's list item (`this` is the item). `thin`: 0 solid, 1 checker; the pattern is fixed to the puff, so it does not shimmer as the puff moves.
function paint(ctx, vx, vy) {
  const { size, thin } = this;
  const c = ctx.lut[this.color];
  if (!c) return;
  const rows = SHAPES[size], half = size >> 1;
  for (let r = 0; r < size; r++) {
    const y = vy - half + r;
    if (y < 0 || y >= ctx.h) continue;
    for (let q = rows[r][0]; q <= rows[r][1]; q++) {
      const x = vx - half + q;
      if (x < 0 || x >= ctx.w) continue;
      // size 3 keeps the odd half of its checker: the even half is only the middle pixel
      if (thin && ((q + r) & 1) !== (size === 3 ? 1 : 0)) continue;
      ctx.buf[y * ctx.w + x] = c;
    }
  }
}

export function createParticles() {
  let rng = createRng(SEED);
  let clock = 0;
  const live = []; // oldest first
  const free = [];
  let made = 0;

  function spawn(kind, x, y, z, life, color) {
    let p;
    if (live.length >= CAP) p = live.shift();
    else p = free.pop() ?? { item: { x: 0, y: 0, z: 0, id: FIRST_ID - made++, size: 1, thin: 0, color: 0, draw: paint } };
    p.kind = kind; p.x = x; p.y = y; p.z = z; p.life = life; p.age = 0;
    p.u = p.v = p.g = p.pu = p.pv = p.pg = 0;
    p.du = p.dv = p.dg = 0; // px per second
    p.phase = 0; p.big = 1; p.floor = -Infinity;
    p.item.color = color; p.item.size = 1; p.item.thin = 0;
    live.push(p);
    return p;
  }

  /** Sets the birth offset; the previous tick starts there too, so nothing streaks in. */
  function offset(p, u, v, g) {
    p.u = p.pu = u; p.v = p.pv = v; p.g = p.pg = g;
  }

  // Moves one particle and picks its look for this tick; false when it is done.
  function step(p, dt, wind) {
    p.pu = p.u; p.pv = p.v; p.pg = p.g;
    p.age += dt;
    const t = p.age / p.life, it = p.item;
    if (t >= 1) return false;
    if (p.kind === 'dust') {
      const drag = Math.max(0, 1 - 4 * dt);
      p.du *= drag; p.dg *= drag;
      it.size = t < 0.2 ? Math.min(2, p.big) : t < 0.7 ? p.big : Math.max(1, p.big - 1);
      it.thin = p.big > 1 && t > 0.35 ? 1 : 0;
    } else if (p.kind === 'leaves') {
      p.phase += dt * 7;
      p.du = Math.cos(p.phase) * 16;
      p.dv = -p.big * (0.65 + 0.35 * Math.abs(Math.sin(p.phase))); // slows at each end of a swing
      it.size = t < 0.75 && Math.sin(p.phase * 0.5) > 0.2 ? 2 : 1;
      it.thin = it.size === 2 ? 1 : 0; // a turned leaf: two pixels on the diagonal
    } else if (p.kind === 'chips') {
      p.dv -= 240 * dt;
    } else {
      p.du = wind;
      // Solid puffs that swell, then shrink away: thinned ones read as loose dots over grass.
      it.size = t < 0.15 ? 2 : t < 0.35 ? 4 : t < 0.6 ? p.big : t < 0.85 ? 4 : 2;
    }
    p.u += p.du * dt; p.v += p.dv * dt; p.g += p.dg * dt;
    return p.v > p.floor;
  }

  return {
    get count() { return live.length; },

    update(dt) {
      clock += dt;
      const wind = 5 + 2 * Math.sin(clock * 0.5); // one breeze for every chimney
      let n = 0;
      for (let i = 0; i < live.length; i++) {
        const p = live[i];
        if (step(p, dt, wind)) live[n++] = p;
        else free.push(p);
      }
      live.length = n;
    },

    draw(ctx, alpha) {
      for (let i = 0; i < live.length; i++) {
        const p = live[i], it = p.item;
        const u = p.pu + (p.u - p.pu) * alpha, v = p.pv + (p.v - p.pv) * alpha, g = p.pg + (p.g - p.pg) * alpha;
        const sx = (p.x - p.y) * 16 + u - ctx.camX, sy = (p.x + p.y) * 8 - p.z * 8 + g - v - ctx.camY;
        if (sx < -4 || sy < -4 || sx > ctx.w + 4 || sy > ctx.h + 4) continue;
        it.x = p.x + u / 32 + g / 16;
        it.y = p.y - u / 32 + g / 16;
        it.z = p.z + v / 8;
        ctx.list.push(it);
      }
    },

    /** Drops every particle and restarts the generator, so a replayed scenario looks the same. */
    clear() {
      while (live.length) free.push(live.pop());
      rng = createRng(SEED);
      clock = 0;
    },

    /** Low puffs spreading along the ground from a footfall or an impact. */
    dust(x, y, z, { n = 4, power = 1 } = {}) {
      const turn = rng.range(0, Math.PI * 2);
      for (let i = 0; i < n; i++) {
        const a = turn + ((i + rng.range(-0.3, 0.3)) * Math.PI * 2) / n;
        const p = spawn('dust', x, y, z, rng.range(0.45, 0.8), rng.pick(DUST));
        const speed = rng.range(14, 26) * power;
        p.du = Math.cos(a) * speed; p.dg = Math.sin(a) * speed * 0.5; p.dv = rng.range(2, 5);
        p.big = i % 4 === 3 ? 1 : 2 + rng.int(2);
        offset(p, Math.cos(a) * 2, 0, Math.sin(a));
      }
    },

    /** Leaves fluttering down from (x, y, z) to height `ground` (default 20 px lower). */
    leaves(x, y, z, { n = 5, ground = z - 2.5 } = {}) {
      for (let i = 0; i < n; i++) {
        const p = spawn('leaves', x, y, z, rng.range(1.2, 2), rng.pick(LEAF));
        p.phase = rng.range(0, Math.PI * 2);
        p.big = rng.range(15, 24); // fall speed
        p.floor = (ground - z) * 8;
        offset(p, rng.range(-7, 7), rng.range(-3, 3), 0);
      }
    },

    /** Chips thrown up from (x, y, z) that vanish on reaching height `ground` (default z). */
    chips(x, y, z, { n = 3, kind = 'wood', ground = z } = {}) {
      const list = CHIP[kind] ?? CHIP.wood;
      for (let i = 0; i < n; i++) {
        const p = spawn('chips', x, y, z, 1, rng.pick(list));
        p.du = rng.range(-28, 28); p.dv = rng.range(38, 62);
        p.floor = (ground - z) * 8;
      }
    },

    /** One puff of chimney smoke. */
    smoke(x, y, z) {
      const p = spawn('smoke', x, y, z, rng.range(2, 3), rng.pick(SMOKE));
      p.dv = rng.range(9, 11);
      p.big = rng.next() < 0.3 ? 4 : 5;
      offset(p, rng.range(-1, 1), 0, 0);
    },
  };
}
