// What fills the sky on the night a village is won: paper lanterns and fireworks over a kind god's
// people, embers over a cruel one's. Looks only: it draws from its own hash, never from game.rng, and
// writes nothing to the world.
//
// Everything hangs from a world point and moves in px from there (u right, v up), like the motes of the
// miracles, and carries its own light.
import { hex, add, mix, glow, hash } from '../miracles/paint.js';

const ID = -9500000;
const FIRE = [
  ['#fff6cf', '#ffd75e', '#f29a2e', '#a8481c'], ['#fff0f4', '#ff9db4', '#e0486e', '#7a1f45'], ['#eafcff', '#8fe0f0', '#3f93cf', '#24427f'],
  ['#f4ffd8', '#b6e86a', '#5aa545', '#23563a'], ['#fbf0ff', '#d3a5ff', '#8a5fdc', '#40307f'],
].map((r) => r.map(hex));
const WHITE = hex('#ffffff');
const EMBER = ['#fff0a0', '#ffb23a', '#f0641e', '#a02a14', '#4a1410'].map(hex);
const PAPER = [['#fff3c0', '#ffd276', '#f0963a', '#a8501f'], ['#ffe6d0', '#ffb08a', '#e4694c', '#93342f'], ['#fffbe6', '#ffe9a6', '#f2bd58', '#ad7428']].map((r) => r.map(hex));
// A lantern: 0 clear, then PAPER from light to dark; its mouth glows.
const LANTERN = ['.2222.', '222222', '211122', '210012', '310013', '.3333.'];
const HEART = Array.from({ length: 34 }, (_, i) => { const t = (i / 34) * 6.2832; return [Math.sin(t) ** 3, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16]; });

export function createLights(game) {
  const { world } = game;
  let rockets = [], sparks = [], lanterns = [], embers = [], flashes = [], n = 0;
  const rnd = (salt) => { n++; return hash(n, salt); };
  const calm = () => game.motion.reduced || !game.settings.effects;

  function burst(r) {
    const kind = Math.floor(rnd(1) * 5), c = FIRE[Math.floor(rnd(2) * FIRE.length)], c2 = FIRE[Math.floor(rnd(3) * FIRE.length)];
    const speed = 150 + rnd(4) * 60, dot = (du, dv, o) => sparks.push({ x: r.x, y: r.y, z: r.z, u: r.u, v: r.v, du, dv, t: 0, life: 1.7 + rnd(5) * 0.7, drag: 2, fall: 30, c, seed: n, ...o });
    if (kind === 0) for (const [a, b] of HEART) { dot(a * speed * 0.8, b * speed * 0.8, { c: FIRE[1], drag: 2.1, fall: 12, life: 2.1 }); if (n % 2) dot(a * speed * 0.44, b * speed * 0.44, { c: FIRE[1], drag: 2.1, fall: 12, life: 1.7 }); }
    else if (kind === 1) for (let i = 0; i < 60; i++) { const a = rnd(6) * 6.2832, s = speed * (0.55 + rnd(7) * 0.5); dot(Math.cos(a) * s, Math.sin(a) * s + 14, { c: FIRE[0], drag: 1.6, fall: 50, life: 2.6, trail: true }); } // a golden willow
    else for (let i = 0; i < 96; i++) {
      // even over a ball: many near its rim, as a real one looks from below
      const a = i * 2.39996, q = Math.sqrt(1 - (1 - (2 * (i + 0.5)) / 96) ** 2), s = speed * (0.35 + 0.65 * q);
      dot(Math.cos(a) * s, Math.sin(a) * s, { c: kind === 2 && i % 2 ? c2 : c, trail: kind === 3 });
    }
    if (!calm()) flashes.push({ ...r, t: 0, c });
    game.events.emit('firework', { x: r.x, y: r.y, z: r.z });
  }

  const api = {
    get count() { return sparks.length + lanterns.length + embers.length; },
    clear() { rockets = []; sparks = []; lanterns = []; embers = []; flashes = []; },
    /** A rocket from the ground at (x, y) that bursts `high` px up. */
    rocket(x, y, high) { rockets.push({ x, y, z: world.heightAt(x, y), u: 0, v: 8, high, bend: (rnd(8) - 0.5) * 26, t: 0 }); },
    /** Somebody at (x, y) lets a lantern go, or did so `ago` seconds ago. */
    lantern(x, y, ago = 0) { lanterns.push({ x, y, z: world.heightAt(x, y), u: 0, v: 13 + ago * 20, t: ago, life: 15 + rnd(9) * 7, up: 9 + rnd(10) * 7, seed: rnd(11), c: PAPER[Math.floor(rnd(12) * 3)] }); },
    /** An ember on the hot air over (x, y). */
    ember(x, y, wide = 30) { embers.push({ x, y, z: world.heightAt(x, y), u: (rnd(13) - 0.5) * wide, v: rnd(14) * 10, t: 0, life: 2.6 + rnd(15) * 3, up: 24 + rnd(16) * 34, seed: rnd(17) }); },

    update(dt) {
      for (const r of rockets) { r.t += dt; r.v += (r.high * 1.9 - r.v) * dt * 1.25; r.u = r.bend * (r.v / r.high) ** 2; }
      for (const r of rockets) if (r.v >= r.high) { r.done = true; burst(r); }
      if (rockets.some((r) => r.done)) rockets = rockets.filter((r) => !r.done);
      for (const p of sparks) {
        p.t += dt;
        const d = Math.max(0, 1 - p.drag * dt);
        p.du *= d; p.dv = p.dv * d - p.fall * dt;
        p.u += p.du * dt; p.v += p.dv * dt;
      }
      if (sparks.some((p) => p.t >= p.life)) sparks = sparks.filter((p) => p.t < p.life);
      for (const l of lanterns) { l.t += dt; l.v += l.up * dt * Math.min(1, l.t); l.u = 7 * Math.sin(l.t * 0.7 + l.seed * 6.28) + l.t * 1.6; }
      if (lanterns.some((l) => l.t >= l.life)) lanterns = lanterns.filter((l) => l.t < l.life);
      for (const e of embers) { e.t += dt; e.v += e.up * dt; e.u += Math.sin(e.t * 3 + e.seed * 9) * 9 * dt; }
      if (embers.some((e) => e.t >= e.life)) embers = embers.filter((e) => e.t < e.life);
      for (const f of flashes) f.t += dt;
      if (flashes.some((f) => f.t > 0.5)) flashes = flashes.filter((f) => f.t <= 0.5);
    },

    /** Runs with the systems' draws; the sky's lights go over everything that stands. */
    draw(ctx) {
      if (!rockets.length && !sparks.length && !lanterns.length && !embers.length) return;
      for (const f of flashes) { // the ground lights up under a burst
        const p = at(ctx, f), k = (1 - f.t / 0.5) ** 2, c = f.c[1];
        glow(ctx, p.sx, p.sy + Math.round(f.v), 190, 95, ((c & 255) * 0.34 * k) | 0, (((c >>> 8) & 255) * 0.34 * k) | 0, (((c >>> 16) & 255) * 0.34 * k) | 0);
      }
      ctx.list.push({ x: 0, y: 0, z: 0, id: ID, sortDepth: 9.5e5, draw: paint });
    },
  };
  const at = (ctx, p) => ({ sx: Math.round((p.x - p.y) * 16 + p.u - ctx.camX), sy: Math.round((p.x + p.y) * 8 - p.z * 8 - p.v - ctx.camY) });

  function paint(ctx) {
    const { buf, w, h } = ctx;
    const dot = (x, y, c, k = 256) => { if (x >= 0 && y >= 0 && x < w && y < h) mix(buf, y * w + x, c, k); };
    for (const l of lanterns) {
      const p = at(ctx, l);
      if (p.sx < -12 || p.sy < -12 || p.sx > w + 12 || p.sy > h + 12) continue;
      const end = l.life - l.t, k = Math.min(1, end / 3), flick = 0.86 + 0.14 * Math.sin(l.t * 7 + l.seed * 20);
      glow(ctx, p.sx, p.sy, 15, 12, (74 * k * flick) | 0, (42 * k * flick) | 0, (12 * k) | 0);
      LANTERN.forEach((row, y) => { for (let x = 0; x < 6; x++) if (row[x] !== '.') dot(p.sx - 3 + x, p.sy - 3 + y, l.c[+row[x]], Math.round(256 * k)); });
    }
    for (const e of embers) {
      const p = at(ctx, e), t = e.t / e.life, c = EMBER[Math.min(4, Math.floor(t * 5 + (Math.sin(e.t * 12 + e.seed * 30) > 0.6 ? 1 : 0)))];
      dot(p.sx, p.sy, c); if (e.seed > 0.5 && t < 0.6) { dot(p.sx + 1, p.sy, c); dot(p.sx, p.sy + 1, c, 150); }
    }
    for (const r of rockets) {
      const p = at(ctx, r);
      for (let k = 0; k < 9; k++) dot(p.sx - Math.round(((r.bend * k) / r.high) * 0.6) + (k > 3 && hash(n, k) > 0.5 ? 1 : 0), p.sy + k, EMBER[Math.min(4, k >> 1)], 256 - k * 22);
    }
    for (const s of sparks) {
      const t = s.t / s.life;
      if (t > 0.72 && Math.floor(s.t * 18 + s.seed) & 1) continue; // crackles out
      const p = at(ctx, s), c = s.c[Math.min(3, Math.floor(t * 4 + 0.6))];
      dot(p.sx, p.sy, c);
      if (t < 0.6) { dot(p.sx + 1, p.sy, c, 190); dot(p.sx + 1, p.sy + 1, c, 150); dot(p.sx - 1, p.sy, c, 150); dot(p.sx, p.sy + 1, c, 150); dot(p.sx, p.sy - 1, c, 150); }
      if (t < 0.4) { dot(p.sx + 2, p.sy, c, 130); dot(p.sx - 2, p.sy, c, 110); dot(p.sx, p.sy + 2, c, 110); dot(p.sx, p.sy - 2, c, 130); if (t < 0.2) dot(p.sx, p.sy, WHITE, 256 - Math.round(t * 1200)); }
      if (s.trail) for (let k = 1; k < 5; k++) dot(p.sx - Math.round(s.du * k * 0.02), p.sy + Math.round(s.dv * k * 0.02), s.c[Math.min(3, Math.floor(t * 4) + (k >> 1))], 220 - k * 40);
    }
    for (const f of flashes) if (f.t < 0.12) { const p = at(ctx, f); for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = p.sx + x, Y = p.sy + y; if (X >= 0 && Y >= 0 && X < w && Y < h) add(buf, Y * w + X, 200, 200, 180); } }
  }
  return api;
}
