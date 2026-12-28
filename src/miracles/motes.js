// Particles and little signs for the miracles: motes of light, sparks, drops, steam, smoke, and the
// hearts, notes and shouts over people's heads. Looks only: they never touch game.rng.
//
// Unlike the dust and chimney smoke of the motion layer, these carry their own light: sparks and signs
// keep their colours at night. Each one is a draw-list item, so it sorts with what stands round it.
// Records are reused, and past CAP the oldest one goes.
import { hex, mix, add, hash } from './paint.js';

const CAP = 460, FIRST_ID = -3000000;

// ---- signs: 1 = outline, letters = colours below
const INK = { 1: '#2a1a24' };
const SIGNS = {
  heart: { c: { a: '#ff6f8d', b: '#ffc2cf', d: '#d23a62' }, m: ['.11.11.', '1ba1aa1', '1aaaad1', '1aaaad1', '.1aad1.', '..1d1..', '...1...'] },
  note: { c: { a: '#ffe27a', b: '#fff7cf' }, m: ['...111.', '..1bba1', '..1a1a1', '..1a1a1', '111a1a1', '1aa11a1', '1aa1111', '.11....'] },
  spark: { c: { a: '#ffd75e', b: '#fffbe0' }, m: ['...1...', '..1a1..', '.11b11.', '1abbba1', '.11b11.', '..1a1..', '...1...'] },
  shout: { c: { a: '#ff5a3c', b: '#ffd0a8' }, m: ['.111...', '1bba1..', '1baa1..', '1baa1..', '.1a1...', '.111...', '.1a1...', '.111...'] },
  shouts: { c: { a: '#ff5a3c', b: '#ffd0a8' }, m: ['.11..11.', '1ba11ba1', '1ba11ba1', '1ba11ba1', '.1a1.1a1', '.11..11.', '1ba11ba1', '.11..11.'] },
  wonder: { c: { a: '#fff4cf', b: '#ffffff' }, m: ['.111.', '1bba1', '1baa1', '1baa1', '.1a1.', '.111.', '.1a1.', '.111.'] },
  unseen: { c: { a: '#c9cfe0', b: '#8b93ad' }, m: ['1111.........1111', '1aa11.......11aa1', '.11aa1111111aa11.', '...11aaaaaaa11...', '..1a1.1a1a1.1a1..', '..11..11.11..11..'] },
  fish: { c: { a: '#7cc4d8', b: '#dff6fa', d: '#3f86a4' }, m: ['...1111..11', '.11bbba11a1', '1b1aaaaaaa1', '1aaaaaad1d1', '.11ddd11.11', '...111.....'] },
  anger: { c: { a: '#e8442e', b: '#ff9a6a' }, m: ['.11.11.', '1a1.1a1', '11a.a11', '..111..', '11a.a11', '1a1.1a1', '.11.11.'] },
};
const signs = {};
for (const [name, { c, m }] of Object.entries(SIGNS)) {
  const w = Math.max(...m.map((r) => r.length)), data = new Uint32Array(w * m.length);
  m.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') data[y * w + x] = hex(INK[ch] ?? c[ch]); }));
  signs[name] = { w, h: m.length, data };
}

// Round puffs by size: half width of each row.
const PUFF = [null, [0], [1, 1], [1, 1, 1], [1, 2, 2, 1], [1, 2, 2, 2, 1], [1, 2, 3, 3, 2, 1], [1, 3, 3, 3, 3, 3, 1]];

function paint(ctx, vx, vy) {
  const { p } = this, { buf, w, h } = ctx, t = p.age / p.life;
  if (p.look === 'sign') {
    const s = p.sign, pop = p.age < 0.08 ? 2 : p.age < 0.16 ? -1 : 0; // drops in, overshoots, settles
    if (t > 0.82 && Math.floor(p.age * 20) & 1) return; // flickers out
    const x0 = vx - (s.w >> 1), y0 = vy - s.h + pop;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const c = s.data[y * s.w + x], X = x0 + x, Y = y0 + y;
      if (c && X >= 0 && Y >= 0 && X < w && Y < h) buf[Y * w + X] = c;
    }
    return;
  }
  const c = p.colors[Math.min(p.colors.length - 1, (t * p.colors.length) | 0)];
  if (p.look === 'puff') {
    const grow = t < 0.25 ? 0.45 + t * 2.2 : t < 0.7 ? 1 : 1 - (t - 0.7) * 1.6;
    const n = Math.max(1, Math.min(7, Math.round(p.size * grow))), rows = PUFF[n], k = Math.max(0, Math.min(256, Math.round(p.alpha * (t > 0.6 ? (1 - t) * 2.5 : 1)))); // past either end mix() runs one colour into the next
    for (let r = 0; r < n; r++) {
      const y = vy - (n >> 1) + r, half = n < 3 ? n - 1 : rows[r];
      if (y < 0 || y >= h) continue;
      for (let x = Math.max(0, vx - half); x <= Math.min(w - 1, vx + (n === 2 ? 0 : half)); x++) mix(buf, y * w + x, c, k);
    }
    return;
  }
  if (p.look === 'mote') { // a point of light with a cross that twinkles
    const tw = (Math.floor(p.age * 9 + p.seed * 7) & 3) === 0 && t < 0.8;
    dot(buf, w, h, vx, vy, c, 256);
    const k = tw ? 190 : 80;
    dot(buf, w, h, vx - 1, vy, c, k); dot(buf, w, h, vx + 1, vy, c, k); dot(buf, w, h, vx, vy - 1, c, k); dot(buf, w, h, vx, vy + 1, c, k);
    if (tw && p.size > 1) { dot(buf, w, h, vx - 2, vy, c, 90); dot(buf, w, h, vx + 2, vy, c, 90); dot(buf, w, h, vx, vy - 2, c, 90); dot(buf, w, h, vx, vy + 2, c, 90); }
    return;
  }
  for (let y = 0; y < p.size; y++) for (let x = 0; x < p.size; x++) dot(buf, w, h, vx + x, vy + y, c, 256);
  if (p.trail) dot(buf, w, h, vx - Math.sign(Math.round(p.du / 20)), vy + Math.sign(Math.round(p.dv / 20)), c, 130);
}
function dot(buf, w, h, x, y, c, k) { if (x >= 0 && y >= 0 && x < w && y < h) mix(buf, y * w + x, c, k); }

export function createMotes(game) {
  const live = [], free = [];
  let made = 0, n = 0;
  const rnd = (salt) => hash(n, salt);

  /** Is the point in or near the view? What is not is never made: nobody would see it. */
  function seen(x, y, z = 0, pad = 60) {
    const { camera, display } = game, sx = (x - y) * 16 - camera.x, sy = (x + y) * 8 - z * 8 - camera.y;
    return sx > -pad && sy > -pad && sx < display.w + pad && sy < display.h + pad * 2;
  }

  /** One particle at world (x, y, z). u, v: px right and up from there; du, dv px/s; fall px/s^2;
   * drag share of speed lost a second; sway px. */
  function make(o) {
    n++;
    let p;
    if (live.length >= CAP) p = live.shift();
    else p = free.pop() ?? { item: null };
    p.item ??= { x: 0, y: 0, z: 0, id: FIRST_ID - made++, draw: paint, p };
    p.x = o.x; p.y = o.y; p.z = o.z ?? game.world.heightAt(o.x, o.y);
    p.u = o.u ?? 0; p.v = o.v ?? 0; p.du = o.du ?? 0; p.dv = o.dv ?? 0;
    p.fall = o.fall ?? 0; p.drag = o.drag ?? 0; p.sway = o.sway ?? 0;
    p.life = o.life ?? 1; p.age = -(o.wait ?? 0); p.size = o.size ?? 1; p.alpha = o.alpha ?? 256;
    p.look = o.look ?? 'dot'; p.colors = o.colors ?? null; p.sign = o.sign ?? null; p.follow = o.follow ?? null;
    p.floor = o.floor ?? -Infinity; p.trail = !!o.trail; p.seed = rnd(3); p.depth = o.depth ?? 0;
    live.push(p);
    return p;
  }

  const api = {
    seen, make, rnd: (salt) => { n++; return rnd(salt); },
    get count() { return live.length; },
    clear() { while (live.length) free.push(live.pop()); },

    /** A sign over entity e's head. */
    sign(e, name, { life = 1.5, wait = 0, up = 17 } = {}) {
      if (!signs[name] || !seen(e.x, e.y, e.z)) return;
      for (const p of live) if (p.follow === e) p.life = Math.min(p.life, Math.max(0, p.age)); // one sign a head
      make({ x: e.x, y: e.y, z: e.z ?? 0, v: up, dv: 3, life, wait, look: 'sign', sign: signs[name], follow: e, depth: 0.6 });
    },

    update(dt) {
      let k = 0;
      for (let i = 0; i < live.length; i++) {
        const p = live[i];
        p.age += dt;
        if (p.age >= p.life || (p.v < p.floor && p.dv < 0)) { p.follow = null; free.push(p); continue; }
        if (p.age > 0) {
          if (p.drag) { const d = Math.max(0, 1 - p.drag * dt); p.du *= d; p.dv *= d; }
          p.dv -= p.fall * dt;
          p.u += p.du * dt; p.v += p.dv * dt;
        }
        live[k++] = p;
      }
      live.length = k;
    },

    draw(ctx) {
      const motion = game.motion?.enabled ? game.motion : null;
      for (const p of live) {
        if (p.age < 0) continue;
        if (p.follow) { const at = motion ? motion.at(p.follow) : p.follow; p.x = at.x; p.y = at.y; p.z = at.z ?? 0; }
        const u = p.u + (p.sway ? Math.sin(p.age * 3 + p.seed * 6.28) * p.sway : 0);
        const sx = (p.x - p.y) * 16 + u - ctx.camX, sy = (p.x + p.y) * 8 - p.z * 8 - p.v - ctx.camY;
        if (sx < -8 || sy < -8 || sx > ctx.w + 8 || sy > ctx.h + 12) continue;
        const it = p.item;
        it.x = p.x + u / 32; it.y = p.y - u / 32; it.z = p.z + p.v / 8;
        it.sortDepth = p.x + p.y + p.depth;
        ctx.list.push(it);
      }
    },
  };
  return api;
}

export const COLORS = {
  gold: ['#fffbe0', '#ffe89a', '#ffcf5a', '#e8a53a'].map(hex),
  pink: ['#fff0f4', '#ffc2cf', '#ff8fa8'].map(hex),
  leaf: ['#f2ffd0', '#c8ee86', '#8fce58', '#5f9e40'].map(hex),
  ember: ['#fff3a6', '#ffc23d', '#ff8a2a', '#c9401a', '#5a1a10'].map(hex),
  smoke: ['#4a4240', '#5a5250', '#6e6664'].map(hex),
  soot: ['#2a2424', '#3a3230', '#4c4442'].map(hex),
  steam: ['#f4fbff', '#dbe8ee', '#c2d2da'].map(hex),
  water: ['#e2f4ff', '#a8d4ee', '#7cb8dc'].map(hex),
  violet: ['#ffffff', '#e4d4ff', '#b08cf0', '#6f3cc0'].map(hex),
  stone: ['#8a7a70', '#6a5c56', '#4e4240'].map(hex),
  wood: ['#a47c52', '#7c5838', '#5a3c28'].map(hex),
  tile: ['#e07a4a', '#c0552c', '#8a3a20'].map(hex),
  dust: ['#d8c49a', '#c2a878', '#a88e64'].map(hex),
};
