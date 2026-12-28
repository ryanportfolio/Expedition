// Small things miracles leave standing: flowers after rain and healing, black stumps after fire, the
// crater of a meteor, a tree split by lightning. Looks only; they fade away again.
import { getSprite } from '../art/registry.js';
import { createSprite, px, ellipse } from '../art/sprite.js';
import { idx } from '../art/palette.js';
import { blit } from '../render/blit.js';
import { GROUND } from '../terrain/cache.js';
import { hash } from './paint.js';

const FLOWER_LIFE = 75, MAX = 260;
const PETALS = [['rose', 6, 4], ['ui-parchment', 7, 5], ['fire', 6, 5], ['lightning', 5, 3]];

/** A flower of `look` 0..3 at stage 0 (shoot), 1 (bud) or 2 (open). */
const flowers = new Map();
function flower(look, stage) {
  const key = look * 3 + stage;
  let s = flowers.get(key);
  if (s) return s;
  s = createSprite(7, 8, 3, 7);
  const [ramp, hi, lo] = PETALS[look], stem = idx('foliage', 4), leaf = idx('foliage', 6), P = idx(ramp, hi), Q = idx(ramp, lo);
  const top = [5, 4, look & 1 ? 2 : 3][stage];
  for (let y = top; y < 8; y++) px(s, 3, y, stem);
  px(s, 2, 6, leaf); if (stage) px(s, 4, 5, leaf);
  if (stage === 1) { px(s, 3, 3, Q); px(s, 3, 2, P); }
  if (stage === 2) {
    px(s, 3, top - 1, P); px(s, 2, top, P); px(s, 4, top, P); px(s, 3, top + 1, Q); px(s, 2, top + 1, Q); px(s, 4, top + 1, Q); px(s, 1, top, Q); px(s, 5, top, Q); px(s, 3, top, idx(ramp === 'fire' ? 'clay' : 'fire', ramp === 'fire' ? 4 : 5));
    if (look === 0) { px(s, 2, top - 1, Q); px(s, 4, top - 1, Q); }
  }
  flowers.set(key, s);
  return s;
}

let craterPic = null;
function crater() {
  if (craterPic) return craterPic;
  const s = createSprite(76, 40, 38, 20), D = (n) => idx('dirt', n);
  ellipse(s, 37.5, 19.5, 35, 17, D(3));
  ellipse(s, 37.5, 18.5, 31, 14.5, D(5)); // the rim catches the light on its near lip
  ellipse(s, 37.5, 19.5, 28, 12.5, D(1));
  ellipse(s, 37.5, 21.5, 24, 9.5, D(2));
  ellipse(s, 37.5, 23, 17, 6, idx('ink', 1));
  for (let y = 0; y < 40; y++) for (let x = 0; x < 76; x++) { // a broken edge
    const d = Math.hypot((x - 37.5) / 35, (y - 19.5) / 17);
    if (d > 0.86 && hash(x >> 1, y, 3) < (d - 0.86) * 6) px(s, x, y, 0);
    else if (d > 0.5 && d < 0.8 && hash(x, y, 8) > 0.93) px(s, x, y, idx('rock', 4));
  }
  return (craterPic = s);
}

/** The two halves of a tree, leaning away from the crack. */
export function split(s) {
  const pad = 7, out = createSprite(s.w + pad * 2, s.h, s.ax + pad, s.ay);
  for (let y = 0; y < s.h; y++) {
    const lean = Math.round(((s.h - 1 - y) / s.h) ** 1.4 * 6), crack = s.ax + ((y >> 1) & 1);
    for (let x = 0; x < s.w; x++) {
      const c = s.data[y * s.w + x];
      if (!c) continue;
      out.data[y * out.w + x + pad + (x < crack ? -lean : lean)] = c;
    }
    if (lean > 0) for (const X of [crack - 1 - lean, crack + lean]) { const i = y * out.w + X + pad; if (out.data[i]) out.data[i] = idx('skin', y & 1 ? 6 : 7); } // raw wood
  }
  return out;
}

export function createSprouts(game) {
  const { world } = game;
  let list = []; // { x, y, z, look, t, life, grow, item }
  let craters = [], stumps = [], made = 0;

  /** Open grass with nothing standing on it. */
  function free(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (!world.inBounds(tx, ty) || world.ground[ty * world.w + tx] !== GROUND.GRASS) return false;
    for (const b of world.query({ kind: 'building', x, y, r: 3.2 })) if (b.tx !== undefined && x > b.tx - 0.2 && y > b.ty - 0.2 && x < b.tx + b.fw + 0.2 && y < b.ty + b.fh + 0.2) return false;
    for (const f of list) if (Math.abs(f.x - x) + Math.abs(f.y - y) < 0.3) return false;
    return true;
  }
  const surf = (x, y) => game.surface.get().surf[Math.floor(y) * world.w + Math.floor(x)];

  return {
    get flowers() { return list; },
    get stumps() { return stumps; },
    get craters() { return craters; },
    clear() { list = []; craters = []; stumps = []; },
    /** A flower at (x, y), if it is free grass. Returns whether one came up. */
    flower(x, y, wait = 0) {
      if (!free(x, y)) return false;
      if (list.length >= MAX) list.shift();
      const n = made++, look = Math.floor(hash(Math.round(x * 2), Math.round(y * 2), 5) * 4); // neighbours match: they grow in drifts
      list.push({ x, y, z: surf(x, y), look, t: -wait, life: FLOWER_LIFE * (0.7 + 0.6 * hash(n, 6)), item: { x, y, z: 0, id: -7000000 - n, sprite: null, casts: false } });
      return true;
    },
    /** What is left of a burnt tree, for `secs`. */
    stump(x, y, z, secs, id) { stumps.push({ id, x, y, z, t: 0, life: secs, item: { x, y, z, id: -8000000 - made++, sprite: null, lut: undefined } }); },
    unstump(id) { stumps = stumps.filter((s) => s.id !== id); },
    crater(x, y) { craters.push({ x, y, z: surf(x, y), t: 0 }); if (craters.length > 6) craters.shift(); },
    /** Fire takes the flowers. */
    scorch(x, y, r) { list = list.filter((f) => (f.x - x) ** 2 + (f.y - y) ** 2 > r * r); },

    update(dt) {
      let gone = false;
      for (const f of list) { f.t += dt; gone ||= f.t > f.life; }
      if (gone) list = list.filter((f) => f.t <= f.life);
      for (const s of stumps) s.t += dt;
      if (stumps.length && stumps[0].t > stumps[0].life + 5) stumps.shift();
      for (const c of craters) c.t += dt;
      if (craters.length && craters[0].t > 150) craters.shift();
    },
    drawGround(ctx) {
      for (const c of craters) {
        const vx = Math.round((c.x - c.y) * 16 - ctx.camX), vy = Math.round((c.x + c.y) * 8 - c.z * 8 - ctx.camY);
        blit(ctx.buf, ctx.w, ctx.h, crater(), vx, vy, ctx.lut, false);
      }
    },
    draw(ctx, charred) {
      const inView = (o) => { const sx = (o.x - o.y) * 16 - ctx.camX, sy = (o.x + o.y) * 8 - o.z * 8 - ctx.camY; return sx > -12 && sy > -4 && sx < ctx.w + 12 && sy < ctx.h + 12; };
      for (const f of list) {
        if (f.t < 0 || !inView(f)) continue;
        const left = f.life - f.t, it = f.item;
        it.sprite = flower(f.look, f.t < 0.12 || left < 0.6 ? 0 : f.t < 0.3 || left < 1.4 ? 1 : 2);
        it.z = f.z + (f.t > 0.3 && f.t < 0.42 ? 0.125 : 0); // a little hop as it opens
        ctx.list.push(it);
      }
      for (const s of stumps) {
        if (!inView(s)) continue;
        s.item.sprite = getSprite('stump');
        s.item.lut = charred(game.renderer.lut);
        ctx.list.push(s.item);
      }
    },
  };
}
