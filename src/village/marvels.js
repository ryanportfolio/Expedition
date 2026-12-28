// What moves on and round the great things of a town: the wonder's water, birds, fire and rings and the crane
// while it goes up, the light when it is done, a windmill's sails, a bathhouse's steam and bathers, the
// pier and its boats, and the tables and lights of a festival. Looks only: nothing here touches the sim or
// draws from game.rng. Still pictures are in src/art/painters/marvels.js.
import { getSprite } from '../art/registry.js';
import { HUB } from '../art/painters/marvels.js';
import { idx } from '../art/palette.js';
import { glow, hash, hex, mix } from '../miracles/paint.js';

const ID = -7000000, TAU = Math.PI * 2;
const DONE = 7; // seconds the light of a finished wonder lasts
const FLAME = ['#fff6cf', '#ffd75e', '#f49c24', '#e06f00', '#9d2300', '#46000c'].map(hex);
const HOMELY = new Set(['house', 'villa', 'tavern']);
const LIGHT = { kind: [255, 226, 140], calm: [150, 200, 255], cruel: [255, 96, 36] };
const TOPS = { kind: 138, calm: 137, cruel: 121 }; // px over the ground at which each has its light
const STRING = ['#ffd75e', '#ff8fa8', '#8fe0f0', '#ffb05a', '#b6e86a'].map(hex); // paper lanterns, lit from inside

export function createMarvels(game, sim) {
  const { world, events } = game;
  const items = [];
  let used = 0, shown = null; // { x, y, z, god, t0 }: the light over a wonder just finished
  let rocketAt = 0, leave = false, leading = false;

  function push(ctx, x, y, z, depth, draw, a = null) {
    const it = items[used] ?? (items[used] = { id: ID - used });
    used++;
    Object.assign(it, { x, y, z, sortDepth: depth, draw, a, sprite: null });
    ctx.list.push(it);
  }
  const still = (sprite, flip = false) => function (ctx, vx, vy) { ctx.blit(sprite, vx, vy, flip); };
  const near = (ctx, x, y, z, pad) => { const p = ctx.toView(x, y, z); return p.vx > -pad && p.vy > -pad && p.vx < ctx.w + pad && p.vy < ctx.h + pad; };
  const calm = () => game.motion.reduced || !game.settings.effects;
  const now = () => game.clock.time;

  // ---- the moment a wonder is done: the view goes there, unless the player has something else to do
  const stop = () => { leave = true; };
  events.on('pointer-down', stop); events.on('key-down', stop);
  events.on('wonder-done', ({ x, y, god }) => {
    shown = { x, y, z: world.heightAt(x, y), god, t0: now() };
    leave = false;
    if (!game.motion.enabled || game.state.screen !== 'play' || game.state.scene || game.systems.hand.state.held.length) return;
    leading = true;
    game.camera.follow(() => ({ x, y, z: world.heightAt(x, y) + 7 }), 1.5);
  });

  // ---- the wonder

  function water(ctx, vx, vy) { // the fall beside the trunk, its spray, and what floats on the pool
    const { buf, w, h, lut } = ctx, t = now();
    const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) buf[y * w + x] = lut[c]; };
    for (let k = 0; k < 7; k++) for (let y = 0; y < 60; y++) {
      const n = hash(k, Math.floor((y - t * 46 + k * 17) / 5), 3);
      put(vx + 24 + k + (y < 4 ? -1 : 0), vy - 64 + y, idx('water', n > 0.66 ? 7 : n > 0.3 ? 6 : 5));
    }
    for (let k = 0; k < 12; k++) { const u = (t * 1.3 + k * 0.37) % 1, d = Math.sin(k * 2.4) * (4 + u * 9); put(vx + 28 + d, vy - 6 - Math.sin(u * Math.PI) * 6 + u * 4, idx('water', 7)); }
    for (let k = 0; k < 2; k++) { const u = (t * 0.5 + k * 0.5) % 1; for (let a = 0; a < 26; a++) put(vx + 28 + Math.cos((a / 26) * TAU) * 14 * u, vy - 3 + Math.sin((a / 26) * TAU) * 6 * u, idx('water', 6)); }
  }
  function sun(ctx, vx, vy) { // shafts of light through the crown, and gold dust
    const t = now(), k = 1 + 0.12 * Math.sin(t * 0.9), night = game.renderer.light.now.lamps;
    glow(ctx, vx, vy - 128, 60, 44, (52 * k + 40 * night) | 0, (42 * k + 26 * night) | 0, (16 * k) | 0);
    if (night > 0.3) { glow(ctx, vx, vy - 44, 40, 26, (60 * night) | 0, (40 * night) | 0, (14 * night) | 0); glow(ctx, vx, vy - 74, 34, 22, (50 * night) | 0, (34 * night) | 0, (12 * night) | 0); }
    if (calm()) return;
    for (let q = 0; q < 14; q++) {
      const u = (t * 0.09 + hash(q, 5)) % 1, x = Math.round(vx - 52 + hash(q, 6) * 104 + Math.sin(t + q) * 4), y = Math.round(vy - 118 + u * 112);
      if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h && Math.sin(t * 3 + q * 2) > -0.4) mix(ctx.buf, y * ctx.w + x, FLAME[u < 0.6 ? 0 : 1], Math.round(230 * Math.sin(u * Math.PI)));
    }
  }
  function birds(ctx, vx, vy) {
    const t = now();
    for (let k = 0; k < 7; k++) {
      const a = t * (0.34 + k * 0.03) + k * 0.9, r = 46 + (k % 3) * 15, x = Math.round(vx + Math.cos(a) * r), y = Math.round(vy - 128 - (k % 4) * 9 + Math.sin(a) * r * 0.32), beat = Math.floor(t * 6 + k) & 1, c = ctx.lut[idx('plaster', 7)], d = ctx.lut[idx('ink', 1)];
      for (const [dx, dy, q] of beat ? [[-3, -2, c], [-2, -1, c], [-1, 0, c], [0, 0, d], [1, 0, c], [2, -1, c], [3, -2, c]] : [[-3, 1, c], [-2, 0, c], [-1, 0, c], [0, 0, d], [1, 0, c], [2, 0, c], [3, 1, c]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < ctx.w && Y < ctx.h) ctx.buf[Y * ctx.w + X] = q; }
    }
  }
  /** The fire between the claws: a ball that boils, tongues over it, light on everything, and its chains. */
  function fire(ctx, vx, vy) {
    const { buf, w, h, lut } = ctx, t = now(), cx = vx, cy = vy - 121 + Math.round(Math.sin(t * 1.1) * 2), b = this.a, k = 0.85 + 0.15 * Math.sin(t * 9) * Math.sin(t * 5.3);
    for (const [ox, oy] of [[-1.95, 1.95], [1.95, -1.95]]) {
      const p = ctx.toView(b.x + ox, b.y + oy, b.z + 6), n = Math.round(Math.hypot(cx - p.vx, cy - p.vy)), sag = 13 + Math.sin(t * 1.4 + ox) * 2;
      for (let q = 0; q < n * (1 - 11 / n); q++) { const u = q / n, x = Math.round(p.vx + (cx - p.vx) * u), y = Math.round(p.vy + (cy - p.vy) * u + sag * 4 * u * (1 - u)); if (x >= 0 && y >= 0 && x < w && y + 1 < h) { buf[y * w + x] = lut[idx('ink', q % 4 < 2 ? 5 : 2)]; if (q % 4 === 1) buf[(y + 1) * w + x] = u > 0.7 ? FLAME[3] : lut[idx('ink', 4)]; } }
    }
    glow(ctx, cx, cy, 70, 60, (120 * k) | 0, (44 * k) | 0, (10 * k) | 0);
    glow(ctx, vx, vy, 90, 44, (46 * k) | 0, (14 * k) | 0, 2);
    for (let y = -24; y <= 12; y++) for (let x = -12; x <= 12; x++) {
      const up = y < 0 ? -y : 0, wide = 11.5 - up * 0.36, d = Math.hypot(x + Math.sin(t * 7 + y * 0.35) * up * 0.12, y < 0 ? Math.min(y * 0.52, 0) : y) / Math.max(1, wide);
      const n = hash((x + 40) >> 1, (y - Math.floor(t * 22) + 4000) >> 1, 8) * 0.42, v = d + n * (0.4 + up * 0.05);
      if (v > 1.05) continue;
      const X = cx + x, Y = cy + y;
      if (X >= 0 && Y >= 0 && X < w && Y < h) buf[Y * w + X] = FLAME[Math.min(5, Math.floor(v * 5.2))];
    }
    if (!calm()) for (let q = 0; q < 10; q++) { const u = (t * 0.5 + hash(q, 15)) % 1, x = Math.round(cx + (hash(q, 16) - 0.5) * 30 + Math.sin(t * 2 + q) * 6), y = Math.round(cy - 6 - u * 52); if (x >= 0 && y >= 0 && x < w && y < h) buf[y * w + x] = FLAME[1 + Math.floor(u * 4)]; }
  }
  function stars(ctx, vx, vy) {
    const t = now(), night = game.renderer.light.now.lamps, k = 0.8 + 0.2 * Math.sin(t * 1.2);
    glow(ctx, vx, vy - 137, 40, 34, ((26 + 40 * night) * k) | 0, ((34 + 44 * night) * k) | 0, ((50 + 60 * night) * k) | 0);
    ctx.blit(getSprite('star-rings', { f: Math.floor(t * 4) % 24 }), vx, vy - 137);
    // what it gathers runs down to the temple
    const temple = sim.village('player')?.temple;
    if (!temple || calm()) return;
    const p = ctx.toView(temple.x, temple.y, temple.z + 6);
    for (let q = 0; q < 6; q++) { const u = (t * 0.16 + q / 6) % 1, x = Math.round(vx + (p.vx - vx) * u), y = Math.round(vy - 137 + (p.vy - vy + 137) * u - 40 * 4 * u * (1 - u)); glow(ctx, x, y, 4, 4, 60, 90, 130); if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h) ctx.buf[y * ctx.w + x] = 0xffffffff; }
  }
  /** The crane over a wonder on its way up, with a load that swings as it rises. */
  function crane(ctx, vx, vy) {
    const { buf, w, h, lut } = ctx, b = this.a, t = now(), tall = 40 + (b.rise ?? 0) * 15, wood = lut[idx('bark', 4)], dark = lut[idx('bark', 2)];
    const dot = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < w && y < h) buf[y * w + x] = c; };
    const beam = (x0, y0, x1, y1, c) => { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))); for (let k = 0; k <= n; k++) { dot(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, c); dot(x0 + ((x1 - x0) * k) / n + 1, y0 + ((y1 - y0) * k) / n, dark); } };
    const mx = vx + 78, my = vy - 2, turn = Math.sin(t * 0.32), jx = mx - 62 - turn * 16, jy = my - tall - 26 + turn * 5;
    beam(mx, my, mx, my - tall - 14, wood); beam(mx + 3, my + 1, mx + 1, my - tall - 14, wood);
    for (let z = 6; z < tall + 10; z += 9) beam(mx, my - z, mx + 3, my - z - 5, dark);
    beam(mx + 14, my - tall - 6, jx, jy, wood); beam(mx, my - tall - 24, mx, my - tall - 14, wood);
    beam(mx, my - tall - 24, jx + 6, jy + 1, dark); beam(mx, my - tall - 24, mx + 13, my - tall - 6, dark);
    for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) dot(mx + 11 + x, my - tall - 6 + y, lut[idx('rock', y < 2 ? 5 : 3)]);
    const u = (t * 0.11) % 1, drop = u < 0.6 ? (1 - u / 0.6) * (tall + 12) : 6, swing = Math.sin(t * 1.7) * drop * 0.05;
    beam(jx, jy, jx + swing, jy + 6 + drop, dark);
    if (u < 0.75) for (let y = 0; y < 7; y++) for (let x = -6; x < 6; x++) dot(jx + swing + x, jy + 6 + drop + y, lut[y === 0 ? idx('ink', 1) : u * 7 % 1 < 2 && b.god === 'cruel' ? idx('ink', y < 3 ? 4 : 2) : idx('stone', y < 3 ? 7 : x > 3 ? 4 : 5)]);
  }
  /** The light when it is done: a pillar, and rings that run out over the land. */
  function moment(ctx, vx, vy) {
    const { god, t0 } = this.a, t = now() - t0, [r, g, b] = LIGHT[god], { buf, w, h } = ctx, k = Math.min(1, t / 0.4) * Math.max(0, 1 - t / DONE), c = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    const wide = 10 + 26 * Math.min(1, t * 1.4) * k + 3 * Math.sin(t * 12);
    for (let x = Math.max(0, Math.ceil(vx - wide)); x <= Math.min(w - 1, vx + wide); x++) { const q = Math.round(190 * k * (1 - Math.abs(x - vx) / wide)); if (q > 4) for (let y = 0; y < Math.min(h, vy - 6); y++) mix(buf, y * w + x, c, y & 1 ? q : Math.max(0, q - 14)); }
    glow(ctx, vx, vy - TOPS[god], 130, 96, (r * 0.62 * k) | 0, (g * 0.62 * k) | 0, (b * 0.62 * k) | 0);
    for (let n = 0; n < 4; n++) {
      const u = t * 0.5 - n * 0.34;
      if (u <= 0 || u > 1) continue;
      const R = 40 + u * 520, q = Math.round(230 * (1 - u));
      for (let a = 0; a < R * 5; a++) { const x = Math.round(vx + Math.cos((a / (R * 5)) * TAU) * R), y = Math.round(vy + Math.sin((a / (R * 5)) * TAU) * R * 0.5); if (x >= 0 && y >= 1 && x < w && y < h) { mix(buf, y * w + x, c, q); mix(buf, (y - 1) * w + x, c, q >> 1); } }
    }
  }

  // ---- the others

  /** The warmth round lit windows. */
  function windows(ctx, vx, vy) { const k = game.renderer.light.now.lamps * this.a; glow(ctx, vx - 4, vy - 5, 20, 12, (60 * k) | 0, (35 * k) | 0, (9 * k) | 0); }

  function sails(ctx, vx, vy) {
    const fast = this.a.whirl > now(); // struck by lightning: they race (src/miracles/home.js)
    if (fast) glow(ctx, vx + HUB.dx, vy + HUB.dy, 34, 34, 60, 44, 110);
    ctx.blit(getSprite('mill-sails', { f: Math.floor(now() * (game.motion.reduced ? 1 : fast ? 29 : 7) + this.a.id) & 7 }), vx + HUB.dx, vy + HUB.dy);
  }
  const puffs = (n, w, up, seed) => function (ctx, vx, vy) {
    const t = now();
    for (let k = 0; k < n; k++) {
      const u = (t * 0.22 + hash(k, seed)) % 1, x = Math.round(vx - w + hash(k, seed + 1) * 2 * w + Math.sin(t * 0.8 + k) * 3), y = Math.round(vy - u * up), r = 2 + u * 5, q = Math.round(150 * Math.sin(u * Math.PI));
      for (let dy = -Math.ceil(r * 0.7); dy <= r * 0.7; dy++) for (let dx = -Math.ceil(r); dx <= r; dx++) if ((dx / r) ** 2 + (dy / (r * 0.7)) ** 2 <= 1) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < ctx.w && Y < ctx.h) mix(ctx.buf, Y * ctx.w + X, 0xffffffff, q); }
    }
  };
  const steam = puffs(9, 30, 30, 21);
  /** Heads over the water: people having a good soak. */
  function bathers(ctx, vx, vy) {
    const t = now(), { lut, buf, w, h } = ctx;
    for (let k = 0; k < this.a; k++) {
      const u = -0.85 + hash(k, 31) * 1.7, v = 0.2 + hash(k, 32) * 0.8, x = Math.round(vx + (u - v) * 16), y = Math.round(vy + (u + v) * 8 - 6 + Math.sin(t * 1.5 + k * 2)), hair = idx(['bark', 'grain', 'ink', 'heart'][k & 3], 3);
      const put = (dx, dy, c) => { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) buf[Y * w + X] = lut[c]; };
      for (let dx = -2; dx < 2; dx++) { put(dx, -4, hair); put(dx, -3, dx < 0 ? hair : idx('skin', 5)); put(dx, -2, idx('skin', dx < 0 ? 6 : 5)); put(dx, -1, idx('skin', 4)); }
      for (let dx = -4; dx < 4; dx++) put(dx, 0, idx('water', dx < -2 || dx > 1 ? 7 : 6));
    }
  }

  function piers(ctx, b) {
    const q = b.quay;
    if (!q) return;
    for (let k = 0; k < 3; k++) {
      const x = q.x + 0.5 + q.dx * (q.n + k), y = q.y + 0.5 + q.dy * (q.n + k), z = world.seaLevel + 0.9;
      if (near(ctx, x, y, z, 40)) push(ctx, x, y, z, x + y - 0.4, still(getSprite('pier', { end: k === 2 }), !!q.dy));
    }
  }
  function boat(ctx, o) {
    const far = o.phase === 'in' ? 1 - o.t / 9 : o.phase === 'out' ? o.t / 9 : 0, d = 13 * far * far, bob = Math.round(Math.sin(now() * 1.6 + o.x)) / 8;
    const x = o.x + o.dx * d, y = o.y + o.dy * d, z = world.seaLevel + bob;
    if (!near(ctx, x, y, z, 90)) return;
    // it comes in with its bow to the land, and goes out the other way about: a small boat rows round
    push(ctx, x, y, z, x + y + 0.2, still(getSprite('trade-boat', { kind: o.kind === 'trade' ? 'trade' : 'people', sail: o.phase !== 'dock', flap: Math.floor(now() * 2) % 3 }), !!o.dy));
    if (o.phase === 'dock') return;
    push(ctx, x, y, z, x + y - 0.6, function (c, vx, vy) { for (let k = 0; k < 9; k++) { const u = (now() * 0.8 + k / 9) % 1, s = k & 1 ? 1 : -1, X = Math.round(vx - (o.dx ? 1 : -1) * (14 + u * 34) * 0.9 + s * (4 + u * 7)), Y = Math.round(vy - (14 + u * 34) * 0.45 + s * 3); if (X >= 0 && Y >= 0 && X < c.w && Y < c.h) mix(c.buf, Y * c.w + X, 0xffffffff, Math.round(170 * (1 - u))); } });
  }

  function feast(ctx, f) {
    const z = world.heightAt(f.x, f.y), end = Math.min(1, f.t / 3, (f.dur - f.t) / 2), night = Math.max(0.6, game.renderer.light.now.lamps), t = now();
    f.tables.forEach((o, k) => {
      const tz = world.heightAt(o.x, o.y);
      if (!near(ctx, o.x, o.y, tz, 60) || f.t < 1 + k * 0.4) return;
      push(ctx, o.x, o.y, tz, o.x + o.y, still(getSprite('feast-table', { v: k & 1 }), !!(k & 2)));
      push(ctx, o.x, o.y, tz, o.x + o.y + 0.1, function (c, vx, vy) { const q = night * end * (0.9 + 0.1 * Math.sin(t * 8 + k * 3)); glow(c, vx, vy - 8, 30, 18, (70 * q) | 0, (44 * q) | 0, (14 * q) | 0); });
    });
    if (!near(ctx, f.x, f.y, z, 160)) return;
    // strings of lanterns from the fountain out over the tables, like the spokes of a wheel
    push(ctx, f.x, f.y, z, f.x + f.y + 6, function (c, vx, vy) {
      const { buf, w, h, lut } = c, hub = vy - 46, n = 7;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU + 0.25, ex = vx + Math.cos(a) * 104 * end, ey = vy - 20 + Math.sin(a) * 50 * end, len = 26;
        for (let q = 0; q <= len * 4; q++) { const u = q / (len * 4), x = Math.round(vx + (ex - vx) * u), y = Math.round(hub + (ey - hub) * u + 14 * 4 * u * (1 - u)); if (x >= 0 && y >= 0 && x < w && y < h) buf[y * w + x] = lut[idx('ink', 2)]; }
        for (let q = 1; q < 7; q++) {
          const u = q / 7, x = Math.round(vx + (ex - vx) * u), y = Math.round(hub + (ey - hub) * u + 14 * 4 * u * (1 - u) + Math.sin(t * 2 + q + k) * 0.8), col = STRING[(q + k) % 5];
          glow(c, x, y + 3, 13, 11, (74 * night) | 0, (50 * night) | 0, (20 * night) | 0);
          for (let dy = 1; dy < 6; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) < 2 || (dy > 1 && dy < 5)) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) buf[Y * w + X] = dx === 0 && dy < 5 && dy > 1 ? FLAME[0] : col; }
        }
        if (k === 0) for (let y = hub; y < vy - 20; y++) if (vx >= 0 && y >= 0 && vx < w && y < h) buf[y * w + vx] = lut[idx('bark', 3)];
      }
    });
    if (!game.motion.enabled || calm()) return;
    if (f.t > 9 && f.t < f.dur - 6 && t > rocketAt) { rocketAt = t + 1.6 + hash(Math.floor(t * 10), 2) * 2.4; const a = hash(Math.floor(t * 10), 3) * TAU; game.systems.voyage?.lights.rocket(f.x + Math.cos(a) * 7 - 2, f.y + Math.sin(a) * 7 - 2, 84 + hash(Math.floor(t * 10), 4) * 60); }
    if (f.t > f.dur * 0.45 && f.t < f.dur - 8 && hash(Math.floor(t * 30), 5) < 0.05) { const s = f.seats[Math.floor(hash(Math.floor(t * 30), 6) * f.seats.length)]; if (s) game.systems.voyage?.lights.lantern(s.x, s.y); }
  }

  return {
    draw(ctx) {
      used = 0;
      if (leading && (leave || !shown || now() - shown.t0 > DONE - 1)) { leading = false; if (!game.state.scene) game.camera.follow(null); }
      const t = now(), day = sim.day, night = game.renderer.light.now.lamps;
      let green = false;
      for (const b of world.query({ kind: 'building' })) {
        if (b.hp <= 0) continue;
        if (b.type === 'harbour' && b.stage === 'done') { b.quay ??= sim.boats.shoreOf(b.tx, b.ty, b.fw, b.fh); piers(ctx, b); continue; }
        if (night > 0.3 && !b.dark && b.stage === 'done' && HOMELY.has(b.type) && near(ctx, b.x, b.y, b.z, 16)) push(ctx, b.x, b.y, b.z, b.x + b.y + 0.015, windows, b.type === 'tavern' ? 1.5 : 1);
        if (b.type !== 'wonder' && b.type !== 'windmill' && b.type !== 'bathhouse') continue;
        if (b.type === 'wonder') { if (b.stage === 'done' && b.god === 'kind') green = true; if (!near(ctx, b.x, b.y, b.z, 200)) continue; } else if (!near(ctx, b.x, b.y, b.z, 90)) continue;
        const D = b.x + b.y;
        if (b.type === 'windmill') { if (b.stage === 'done') push(ctx, b.x, b.y, b.z, D + 0.02, sails, b); continue; }
        if (b.type === 'bathhouse') {
          if (b.stage !== 'done') continue;
          const open = day > 0.5 || day < 0.24;
          if (open) push(ctx, b.x, b.y, b.z, D + 0.02, bathers, 3 + (b.id % 3));
          if (night > 0.3) push(ctx, b.x, b.y, b.z, D + 0.021, (c, vx, vy) => glow(c, vx, vy + 4, 44, 24, (20 * night) | 0, (60 * night) | 0, (70 * night) | 0));
          push(ctx, b.x, b.y, b.z, D + 0.03, function (c, vx, vy) { steam.call(this, c, vx - 4, vy + 4); });
          continue;
        }
        if (b.stage === 'building') { push(ctx, b.x, b.y, b.z, D + 0.02, crane, b); continue; }
        if (b.stage !== 'done') continue;
        if (b.god === 'kind') { push(ctx, b.x, b.y, b.z, D + 0.01, water); push(ctx, b.x, b.y, b.z, D + 0.02, sun); push(ctx, b.x, b.y, b.z, D + 4, birds); }
        else if (b.god === 'cruel') push(ctx, b.x, b.y, b.z, D + 0.02, fire, b);
        else push(ctx, b.x, b.y, b.z, D + 0.02, stars);
      }
      if (!calm()) for (const b of world.query({ kind: 'building' })) if ((green || b.golden) && b.type === 'field' && b.owner === 'player' && b.stage === 'done' && near(ctx, b.x, b.y, b.z, 50)) {
        const beat = t * 0.6 + hash(b.id, 1), u = beat % 1, n = Math.floor(beat) * 7 + b.id;
        if (u < 0.4) push(ctx, b.x - 1.2 + hash(n, 2) * 2.4, b.y - 1.2 + hash(n, 3) * 2.4, b.z + 0.8, b.x + b.y + 1, still(getSprite('glint', { f: Math.floor(u * 7.4) })));
      }
      for (const o of sim.boats.list) boat(ctx, o);
      if (sim.festival.state) feast(ctx, sim.festival.state);
      if (shown) { if (t - shown.t0 > DONE || t < shown.t0) shown = null; else push(ctx, shown.x, shown.y, shown.z, shown.x + shown.y + 8, moment, shown); }
    },
  };
}
