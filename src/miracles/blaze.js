// Fire you can see: flames on grass, trees, roofs and people, the smoke over them and the light they
// throw. Looks only. What burns, for how long and what it does to things is decided in fire.js.
//
// The flames are painted once, FRAMES pictures for each size, and stamped from then on, so a burning
// wood costs little more than the wood. They sort in depth with everything else.
import { hex, glow, stampRgb, hash, noise, mix } from './paint.js';
import { COLORS } from './motes.js';
import { GROUND } from '../terrain/cache.js';
import { packRGBA } from '../art/lut.js';

const FRAMES = 16, FPS = 14;
const WELL = 0.85; // hp from which a building or tree looks whole
const HEAT = [[0.13, '#7a1f12'], [0.24, '#c9341a'], [0.38, '#ee6a1c'], [0.55, '#ffa62e'], [0.76, '#ffdc62'], [1.02, '#fffbe0']].map(([t, c]) => [t, hex(c)]);
// The same flame in pale gold: worship, not burning (the temple with the bar full).
const HOLY = [[0.13, '#b87a1c'], [0.24, '#e8a92e'], [0.38, '#ffd052'], [0.55, '#ffe88e'], [0.76, '#fff8d8'], [1.02, '#ffffff']].map(([t, c]) => [t, hex(c)]);
const SIZES = [[9, 13], [13, 20], [19, 31], [25, 44]]; // px wide and tall
const baked = [];

/** Picture `f` of a flame of size s: noise that climbs, cut by the shape of a flame. */
function bake(s, f, heats = HEAT) {
  const [W, H] = SIZES[s], w = W + 2, h = H + 2, data = new Uint32Array(w * h), cx = (w - 1) / 2, t = f / FRAMES;
  const wave = Math.sin(t * Math.PI * 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (h - 1 - y) / H; // 0 at the foot, 1 at the tip
    const lean = (wave * 1.4 * u * u * W) / 14, half = (W / 2) * Math.min(1, 0.72 + u * 1.6) * Math.pow(Math.max(0, 1 - u * 0.92), 0.6);
    const v = Math.abs(x - cx - lean) / Math.max(0.6, half);
    const n = noise(x * 0.34 + s * 11, y * 0.2 + t * 8, 8) * 0.68 + noise(x * 0.7 + 30, y * 0.42 + t * 16, 16) * 0.32;
    const heat = (s < 2 ? 1 : 1.16) - u * 1.02 - v * v * 0.8 + (n - 0.5) * (0.7 + u * 1.5);
    for (let k = heats.length - 1; k >= 0; k--) if (heat > heats[k][0]) { data[y * w + x] = heats[k][1]; break; }
  }
  return { w, h, ax: w >> 1, ay: h - 2, data };
}
const flame = (s, f) => (baked[s * FRAMES + f] ??= bake(s, f));

/** Bakes every flame ahead of the first fire, one per step (src/render/warm.js). */
export function* bakeFlames() { for (let s = 0; s < SIZES.length; s++) for (let f = 0; f < FRAMES; f++) { flame(s, f); yield; } }

const holy = [];
const holyFlame = (s, f) => (holy[s * FRAMES + f] ??= bake(s, f, HOLY));
function paintFlame(ctx, vx, vy) { stampRgb(ctx, (this.holy ? holyFlame : flame)(this.size, this.f), vx, vy, this.flip); }

/** Where flames stand on a sprite: columns across it, each on its topmost pixel and sunk into it. */
const seats = new WeakMap();
function seatsOf(sprite, id) {
  let list = seats.get(sprite);
  if (list) return list;
  list = [];
  const { w, h, ax, ay, data } = sprite, n = Math.max(2, Math.min(7, Math.round(w / 9)));
  for (let k = 0; k < n; k++) {
    const x = Math.round(w * (0.14 + (0.72 * (k + 0.5)) / n));
    let top = -1, bottom = -1;
    for (let y = 0; y < h; y++) if (data[y * w + x]) { if (top < 0) top = y; bottom = y; }
    if (top < 0) continue;
    const down = top + (bottom - top) * (0.28 + 0.4 * hash(k, id)) + 5;
    list.push({ u: x - ax, v: ay - Math.min(bottom, down), late: hash(k, id, 2) });
  }
  seats.set(sprite, list);
  return list;
}

export function createBlaze(game, { motes, ground, isWet }) {
  const { world } = game;
  const burning = new Map(); // entity id -> { e, t, smoke }
  const hurt = new Map(); // entity id -> building or tree that shows its damage until it is mended
  let smoulders = []; // places that go on smoking: { x, y, z, left, every, wait, size }
  let grass = []; // burning tufts: { x, y, z, at, end, size, seed, lit }
  const pool = [];
  let used = 0, time = 0, flames = 0, look = 0;
  const dark = new WeakMap(), sootyLight = new WeakMap(), sootyDeep = new WeakMap(); // LUT -> the same colours charred
  const lights = []; // x, y, radius, strength, flicker seed of each light in view
  const cells = new Map(); // the same, being gathered

  function item() {
    const it = pool[used] ??= { x: 0, y: 0, z: 0, id: -5000000 - used, size: 0, f: 0, flip: false, sortDepth: 0, draw: paintFlame };
    used++;
    return it;
  }
  /** The colours of something scorched (0) or badly burnt (1). */
  function sooty(lut, deep) {
    const dirty = deep ? sootyDeep : sootyLight;
    let out = dirty.get(lut);
    if (out) return out;
    const black = charred(lut), k = deep ? 0.66 : 0.4;
    out = new Uint32Array(256);
    for (let i = 1; i < 256; i++) if (lut[i]) { out[i] = lut[i]; mix(out, i, black[i], Math.round(k * 256)); }
    dirty.set(lut, out);
    return out;
  }
  function charred(lut) {
    let out = dark.get(lut);
    if (out) return out;
    out = new Uint32Array(256);
    for (let i = 1; i < 256; i++) { const c = lut[i]; if (c) out[i] = packRGBA(((c & 255) * 0.42 + 14) | 0, (((c >>> 8) & 255) * 0.34 + 8) | 0, (((c >>> 16) & 255) * 0.32 + 8) | 0); }
    dark.set(lut, out);
    return out;
  }

  const api = {
    burning,
    get grass() { return grass; },
    get flames() { return flames; },
    charred,

    /** Entity e has caught fire. */
    light(e) {
      if (burning.has(e.id)) return;
      burning.set(e.id, { e, t: 0, smoke: hash(e.id) * 0.4 });
      if (e.kind === 'tree') api.spill(e.x, e.y, 1.15, 0.5);
      else if (e.kind === 'building') api.spill(e.x, e.y, (e.fw ?? 1) / 2 + 0.5, 1.5);
    },
    /** Its fire is out. `wet`: rain did it, so it hisses. */
    out(id, wet) {
      const b = burning.get(id);
      if (!b) return;
      burning.delete(id);
      if (b.lutted) b.e.lut = undefined;
      api.wound(b.e);
      if (b.e.kind === 'building' && !wet) api.smoulder(b.e.x, b.e.y, 24, 5, 0.4);
      if (wet) hiss(b.e.x, b.e.y, 7, b.e.kind === 'building' ? 22 : 12);
    },

    /** Entity e has been damaged: it stays sooty until healed, so a player sees what a heal is for. */
    wound(e) { if ((e.kind === 'building' || e.kind === 'tree') && e.hp > 0 && e.hp < WELL) hurt.set(e.id, e); },
    hurt,
    /** A tall slow column of smoke at (x, y) for `secs`, thinning toward the end. */
    smoulder(x, y, secs, size = 6, every = 0.22) { smoulders.push({ x, y, z: world.heightAt(x, y), left: secs, secs, every, wait: 0, size }); if (smoulders.length > 12) smoulders.shift(); },

    /** Fire runs through the grass from (x, y) out to about r tiles, `creep` seconds a tile, leaving
     * soot. Bare earth and sand only flare up. */
    spill(x, y, r, creep = 0.8) {
      const gap = 0.5, seed = Math.round(x * 31 + y * 17);
      for (let j = -Math.ceil(r / gap); j <= r / gap; j++) for (let i = -Math.ceil(r / gap); i <= r / gap; i++) {
        const k = hash(i, j, seed), px = x + (i + k * 0.7 - 0.35) * gap, py = y + (j + hash(j, i, seed) * 0.7 - 0.35) * gap;
        const d = Math.hypot(px - x, py - y) / (r * (0.72 + 0.4 * noise(px * 1.7, py * 1.7)));
        if (d > 1 || !world.inBounds(Math.floor(px), Math.floor(py))) continue;
        const g = world.ground[Math.floor(py) * world.w + Math.floor(px)];
        if (g === GROUND.DEEP || g === GROUND.SHALLOW || g === GROUND.ROCK) continue;
        const green = g === GROUND.GRASS;
        if (!green && k > 0.55) continue;
        const at = time + d * r * creep + k * 0.35, last = green ? 1.7 + 2.6 * hash(i, j, 9) : 0.7 + k;
        grass.push({ x: px, y: py, z: game.surface.get().surf[Math.floor(py) * world.w + Math.floor(px)], at, end: at + last, size: hash(i, j, 4) > 0.94 ? 2 : hash(i, j, 4) > 0.55 ? 1 : 0, seed: k, green, lit: false });
      }
      if (grass.length > 420) grass.splice(0, grass.length - 420);
    },

    clear() { burning.clear(); hurt.clear(); grass = []; smoulders = []; },

    update(dt) {
      time += dt;
      if ((look += dt) >= 1.5) { look = 0; for (const e of world.query({ kind: 'building' })) if (e.hp < WELL) api.wound(e); } // rocks and fists hurt too
      let n = 0;
      for (let i = 0; i < grass.length; i++) {
        const g = grass[i];
        if (time < g.at) { if (!isWet(g.x, g.y)) grass[n++] = g; continue; }
        if (isWet(g.x, g.y) && time < g.end) { if (motes.seen(g.x, g.y, g.z) && g.seed < 0.35) hiss(g.x, g.y, 1, 2); continue; }
        if (!g.lit) { g.lit = true; if (g.green) ground.burn(g.x, g.y, 0.48, 175 + 80 * g.seed, 4 + 3 * g.seed); }
        if (time >= g.end) continue;
        if (g.seed < 0.5 && motes.rnd(1) < dt * 0.9) ember(g.x, g.y, g.z, 6);
        if (g.seed > 0.8 && motes.rnd(2) < dt * 1.3) smoke(g.x, g.y, g.z, 9, 3, COLORS.smoke);
        grass[n++] = g;
      }
      grass.length = n;
      for (const s of smoulders) {
        s.left -= dt; s.wait -= dt;
        if (s.left <= 0 || s.wait > 0 || isWet(s.x, s.y) || !motes.seen(s.x, s.y, s.z, 90)) continue;
        const k = s.left / s.secs;
        s.wait = s.every / (0.35 + 0.65 * k);
        motes.make({ x: s.x, y: s.y, z: s.z, u: (motes.rnd(5) - 0.5) * 10, v: 4, du: 7 + motes.rnd(6) * 5, dv: 20 + motes.rnd(7) * 9, life: 3.4 + motes.rnd(8) * 1.6, size: Math.max(3, Math.round(s.size * (0.6 + 0.4 * k) + motes.rnd(9))), look: 'puff', alpha: 60 + Math.round(100 * k), colors: k > 0.5 ? COLORS.soot : COLORS.smoke, depth: 0.5 });
      }
      if (smoulders.some((s) => s.left <= 0)) smoulders = smoulders.filter((s) => s.left > 0); // each burns out in its own time
      for (const b of burning.values()) {
        b.t += dt;
        const { e } = b;
        if (!motes.seen(e.x, e.y, e.z)) continue;
        b.smoke -= dt;
        const top = e.sprite ? e.sprite.ay : 14;
        if (b.smoke <= 0) { b.smoke = 0.16; smoke(e.x, e.y, e.z ?? 0, top * 0.8, e.kind === 'villager' ? 3 : 6, COLORS.soot); }
        if (motes.rnd(4) < dt * 5) ember(e.x, e.y, e.z ?? 0, top * 0.6, 9);
      }
    },

    /** One flame for this frame, sorted in with the world: `size` 0..3, u and v px from the point; `sacred`: in gold. */
    flame(ctx, x, y, z, u, v, size, seed, depth, sacred = false) {
      const sx = (x - y) * 16 + u - ctx.camX, sy = (x + y) * 8 - z * 8 - v - ctx.camY;
      if (sx < -16 || sy < -4 || sx > ctx.w + 16 || sy > ctx.h + 46) return;
      const it = item();
      it.x = x + u / 32; it.y = y - u / 32; it.z = z + v / 8; it.sortDepth = depth;
      it.holy = sacred;
      it.size = size; it.f = Math.floor(time * FPS + seed * FRAMES) % FRAMES; it.flip = seed * 7 % 1 > 0.5;
      ctx.list.push(it);
      flames++;
    },

    /** Light on the ground, before anything standing is drawn; also darkens what is burning. */
    drawGround(ctx, night) {
      used = 0; flames = 0; lights.length = 0;
      cells.clear();
      const k = 0.4 + 0.6 * night, beat = Math.floor(time * 10);
      for (const { e } of burning.values()) {
        const vx = Math.round((e.x - e.y) * 16 - ctx.camX), vy = Math.round((e.x + e.y) * 8 - (e.z ?? 0) * 8 - ctx.camY);
        if (vx < -70 || vy < -50 || vx > ctx.w + 70 || vy > ctx.h + 90) continue;
        shine(vx, vy, e.kind === 'villager' ? 18 : e.kind === 'building' ? 62 : 44, e.burning ?? 1);
      }
      for (const g of grass) if (g.lit && g.seed > 0.86) {
        const vx = Math.round((g.x - g.y) * 16 - ctx.camX), vy = Math.round((g.x + g.y) * 8 - g.z * 8 - ctx.camY);
        if (vx > -40 && vy > -30 && vx < ctx.w + 40 && vy < ctx.h + 30) shine(vx, vy, 30, 0.6);
      }
      for (const [key, c] of cells) lights.push(Math.round(c.x / c.n), Math.round(c.y / c.n), c.r, Math.min(1.5, Math.sqrt(c.heat)), key);
      // many fires together share the light, or the ground between them would burn out to white
      const share = k * Math.min(1, 2.4 / Math.sqrt(lights.length / 5 + 1));
      for (let i = 0; i < lights.length; i += 5) {
        const a = share * (0.4 + 0.6 * lights[i + 3]) * (0.88 + 0.12 * hash(lights[i + 4], beat));
        const r = Math.round(lights[i + 2] * (1 + 0.5 * night));
        glow(ctx, lights[i], lights[i + 1], r, r >> 1, 170 * a, 82 * a, 18 * a);
      }
    },

    /** Flames, sorted in with the world. */
    draw(ctx) {
      for (const [id, e] of hurt) {
        if (world.get(id) !== e || !(e.hp > 0) || e.hp >= WELL || burning.has(id)) { if (!burning.has(id)) e.lut = undefined; hurt.delete(id); continue; }
        e.lut = sooty(game.renderer.lut, e.hp < 0.45 ? 1 : 0);
      }
      const at = game.motion?.enabled ? game.motion : null;
      const push = (x, y, z, u, v, size, seed, depth) => api.flame(ctx, x, y, z, u, v, size, seed, depth);
      for (const g of grass) {
        if (!g.lit) continue;
        const age = time - g.at, left = g.end - time;
        push(g.x, g.y, g.z, 0, 0, age < 0.15 || left < 0.45 ? 0 : g.size > 1 && (age < 0.4 || left < 0.9) ? 1 : g.size, g.seed, g.x + g.y);
      }
      for (const b of burning.values()) {
        const { e } = b, s = e.sprite, p = at ? at.at(e) : e, heat = e.burning ?? 0, z = p.z ?? 0;
        if (!s) continue;
        if (e.kind === 'villager') { push(p.x, p.y, z, 0, 2, heat > 0.5 ? 1 : 0, 0.3, p.x + p.y + 0.02); continue; }
        // the wood under the flames goes black as it burns
        const want = b.t > 1.2 ? charred(game.renderer.lut) : undefined;
        if (want || b.lutted) { e.lut = want; b.lutted = !!want; }
        const front = e.kind === 'building' ? (e.fw ?? 1) * 0.5 + 0.02 : 0.02;
        for (const q of seatsOf(s, e.id)) {
          if (q.late * 0.8 > heat + 0.1) continue;
          const big = e.kind === 'building' ? 2 : s.h > 20 ? 2 : 1;
          const size = Math.max(0, Math.min(3, Math.round(big * Math.min(1, heat * 1.15) + (q.late > 0.75 ? 1 : 0) - (heat < 0.35 ? 1 : 0))));
          push(p.x, p.y, z, q.u, q.v, size, q.late, p.x + p.y + front);
        }
      }
    },

    /** A warm haze over the hottest places, on top of the world: the night glow. */
    drawOver(ctx, night) {
      night = (night - 0.3) / 0.7; // only once the sun is well down
      if (night < 0.05) return;
      const n = lights.length / 5, a0 = (0.62 * night) / Math.sqrt(n / 4 + 1);
      for (let i = 0; i < lights.length; i += 5) {
        const r = Math.round(lights[i + 2] * 1.15), a = a0 * lights[i + 3];
        glow(ctx, lights[i], lights[i + 1] - 12, r, r, 120 * a, 52 * a, 12 * a);
      }
    },
    hiss, smoke, ember,
  };

  /** Fires close together on screen throw one light between them: a wood of thirty burning trees costs
   * a handful of glows, not thirty. */
  function shine(vx, vy, r, heat) {
    const key = ((vx + 512) >> 6) * 4096 + ((vy + 512) >> 5), c = cells.get(key);
    if (!c) cells.set(key, { x: vx, y: vy, n: 1, r, heat });
    else { c.x += vx; c.y += vy; c.n++; c.heat += heat; if (r > c.r) c.r = r; }
  }
  function ember(x, y, z, v = 6, wide = 5) {
    motes.make({ x, y, z, u: (motes.rnd(5) - 0.5) * wide * 2, v, du: (motes.rnd(6) - 0.4) * 16, dv: 22 + motes.rnd(7) * 30, drag: 0.5, sway: 2, life: 0.9 + motes.rnd(8), colors: COLORS.ember, trail: motes.rnd(9) > 0.6 });
  }
  function smoke(x, y, z, v, size, colors) {
    motes.make({ x, y, z, u: (motes.rnd(5) - 0.5) * size * 2, v, du: 6 + motes.rnd(6) * 7, dv: 15 + motes.rnd(7) * 10, life: 1.5 + motes.rnd(8) * 1.1, size: size - 1 + Math.round(motes.rnd(9) * 2), look: 'puff', alpha: 120, colors, depth: 0.3 });
  }
  /** Steam where water meets fire. */
  function hiss(x, y, count, wide) {
    if (!motes.seen(x, y, world.heightAt(x, y))) return;
    for (let i = 0; i < count; i++) motes.make({ x, y, u: (motes.rnd(5) - 0.5) * wide, v: 4 + motes.rnd(6) * wide * 0.6, du: (motes.rnd(7) - 0.3) * 10, dv: 26 + motes.rnd(8) * 16, drag: 0.8, life: 0.9 + motes.rnd(9) * 0.7, size: 5, look: 'puff', alpha: 190, colors: COLORS.steam, depth: 0.4, wait: i * 0.03 });
  }
  return api;
}
