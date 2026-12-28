// What miracles do to the sky: the rain cloud and its rain, the rainbow after it, the dark before a
// bolt or a meteor. Looks only.
//
// Rain is worked out from the time alone, so it needs no memory: drop i falls again and again, each
// time on another spot of the circle, and lands on the ground that is really there.
import { FRAMES, FPS, BASE, cloudFrame, cloudPart } from './rain-cloud.js';
import { hash, mix, dim, hex } from './paint.js';
import { GROUND } from '../terrain/cache.js';

const GATHER = 1.5, PART = 1.3; // seconds the cloud takes to form and to go
const DROPS = 760, FALL = 0.42, SPLASH = 0.14; // drops in the air at once, seconds of a fall and of its splash
const SLANT = 0.17; // px sideways per px down
const FRONT = 1e5; // sort depth over everything standing
const NEAR = hex('#d6eaf6'), FAR = hex('#8fb4cf'), CROWN = hex('#eef8ff');
const BOW = ['#ff7a6e', '#ffb15e', '#ffe777', '#8fdc7a', '#6fbff0', '#a58af0'].map(hex);
const BANK = [[-88, -16, 5], [92, -10, 9], [6, -34, 3]]; // the clouds behind a mighty one: px to the side and up, and how far on each is
const BOW_R = 104, BOW_TIME = 6.5;

export function createSky(game) {
  const { world } = game;
  let clouds = [], bows = [], darks = [];
  let time = 0, level = 0;
  const color = [1, 1, 1];
  const ground = (x, y) => (world.inBounds(Math.floor(x), Math.floor(y)) ? game.surface.get().surf[Math.floor(y) * world.w + Math.floor(x)] : 0);

  const api = {
    get clouds() { return clouds; },
    get bows() { return bows; },
    /** A colour that stays over the day ([r, g, b] shares) until it is set to null: a scene's sky. */
    hold: null,
    clear() { clouds = []; bows = []; darks = []; level = 0; },

    /** A cloud over (x, y) that rains on r tiles until `secs` from now. */
    rain(x, y, r, secs, big = false) {
      const c = { big, x, y, r, t: 0, end: secs, z: ground(x, y), f: -1, pic: null, seed: Math.round(x * 7 + y * 13) };
      clouds.push(c);
      return c;
    },
    /** A rainbow with its feet round (x, y); `double`: a second, fainter one over it, its colours turned about. */
    rainbow(x, y, double = false) { bows = [{ x, y, z: ground(x, y), t: 0, double }]; },
    /** Darkens the day to `left` (r, g, b shares), over `rise` s, for `hold` s, and back over `fall` s. */
    darken(left, rise, hold, fall) { darks.push({ left, t: 0, rise, hold, fall }); },
    /** How hard it rains from cloud c now, 0..1. */
    pour: (c) => Math.max(0, Math.min(1, (c.t - GATHER * 0.45) / 0.7, (c.end - c.t + 0.5) / 0.9)),

    update(dt) {
      time += dt;
      for (const c of clouds) c.t += dt;
      for (const b of bows) b.t += dt;
      for (const d of darks) d.t += dt;
      if (clouds.some((c) => c.t >= c.end + PART)) clouds = clouds.filter((c) => c.t < c.end + PART);
      if (bows.length && bows[0].t > BOW_TIME) bows = [];
      if (darks.some((d) => d.t >= d.rise + d.hold + d.fall)) darks = darks.filter((d) => d.t < d.rise + d.hold + d.fall);
      // the darkest of them counts
      for (let i = 0; i < 3; i++) color[i] = api.hold ? api.hold[i] : 1;
      const soft = game.settings.effects ? 1 : 0.5;
      for (const d of darks) {
        const k = soft * (d.t < d.rise ? d.t / d.rise : d.t < d.rise + d.hold ? 1 : 1 - (d.t - d.rise - d.hold) / d.fall);
        for (let i = 0; i < 3; i++) color[i] = Math.min(color[i], 1 - (1 - d.left[i]) * k);
      }
      // in sixteenths: each step is one more recoloured palette
      for (let i = 0; i < 3; i++) color[i] = Math.round(color[i] * 16) / 16;
      level = Math.abs(1 - color[1]);
      game.renderer.light.weather(color.some((c) => c !== 1) ? color : null);
    },

    /** The cloud's shadow, on the bare ground. */
    drawGround(ctx) {
      for (const c of clouds) {
        const k = Math.min(1, c.t / GATHER, (c.end + PART - c.t) / PART), rx = Math.round((c.r + 0.7) * 22.6 * (0.5 + 0.5 * k)), ry = rx >> 1;
        const cx = Math.round((c.x - c.y) * 16 - ctx.camX), cy = Math.round((c.x + c.y) * 8 - c.z * 8 - ctx.camY), left = 256 - Math.round(52 * k);
        const blue = Math.min(256, left + 20);
        for (let y = Math.max(0, cy - ry); y <= Math.min(ctx.h - 1, cy + ry); y++) {
          const v = ((y - cy) / ry) ** 2, half = Math.round(Math.sqrt(1 - v) * rx), solid = v < 0.74 ? Math.round(Math.sqrt(0.74 - v) * rx) : -1;
          for (let x = Math.max(0, cx - half), end = Math.min(ctx.w - 1, cx + half); x <= end; x++) {
            if (Math.abs(x - cx) > solid && ((x + y) & 1)) continue; // a dithered rim
            dim(ctx.buf, y * ctx.w + x, left, left, blue);
          }
        }
      }
    },

    draw(ctx) {
      for (const b of bows) ctx.list.push({ x: b.x, y: b.y, z: b.z, id: -9000001, sortDepth: b.x + b.y - 4.5, draw: (c, vx, vy) => { rainbow(c, vx, vy, b.t); if (b.double) rainbow(c, vx, vy, b.t - 0.5, BOW_R + 30, 0.7, true); } });
      for (const c of clouds) {
        ctx.list.push({ x: c.x, y: c.y, z: c.z, id: -9000002, sortDepth: FRONT, draw: (q) => pourDown(q, c) });
        ctx.list.push({ x: c.x, y: c.y, z: c.z, id: -9000003, sortDepth: FRONT + 1, draw: (q, vx, vy) => { if (c.big) for (const [dx, dy, late] of BANK) body(q, c, vx + dx, vy + dy, late); body(q, c, vx, vy); } });
      }
    },
  };

  function body(ctx, c, vx, vy, late = 0) {
    if (vx < -130 || vx > ctx.w + 130 || vy + BASE < -10 || vy - 170 > ctx.h) return;
    const f = Math.floor(c.t * FPS + c.seed + late) % FRAMES;
    const k = c.t < GATHER ? c.t / GATHER : c.t > c.end ? 1 - (c.t - c.end) / PART : 1;
    if (k >= 1) c.pic = cloudFrame(f);
    else { // new pictures as it forms: 15 a second are plenty
      const step = Math.floor(c.t * 15);
      if (step !== c.f || !c.pic) { c.f = step; c.pic = cloudPart(f, k); }
    }
    const { pic } = c, { buf, w, h } = ctx, [r, g, b] = game.renderer.light.shade();
    const kr = Math.min(256, Math.round(256 * r)), kg = Math.min(256, Math.round(256 * g)), kb = Math.min(256, Math.round(128 * (b + g))), plain = kr + kg + kb >= 766;
    const left = vx - pic.ax, top = vy - pic.ay;
    for (let y = Math.max(0, -top), end = Math.min(pic.h, h - top); y < end; y++) {
      const src = y * pic.w, out = (top + y) * w + left;
      for (let x = Math.max(0, -left), stop = Math.min(pic.w, w - left); x < stop; x++) {
        const px = pic.data[src + x];
        if (!px) continue;
        buf[out + x] = px;
        if (!plain) dim(buf, out + x, kr, kg, kb);
      }
    }
  }

  function pourDown(ctx, c) {
    const hard = api.pour(c);
    if (hard <= 0) return;
    const lit = 0.4 + 0.6 * Math.min(1, game.renderer.light.shade()[1]); // rain has no light of its own
    const { buf, w, h } = ctx, n = Math.round(DROPS * hard * (c.r / 4) ** 2), life = FALL + SPLASH;
    for (let i = 0; i < n; i++) {
      const t = c.t / life + hash(i, 1, c.seed), turn = Math.floor(t), age = (t - turn) * life;
      const a = hash(i, turn, 2) * 6.2832, d = Math.sqrt(hash(i, turn, 3)) * c.r;
      const x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d;
      const lx = (x - y) * 16;
      // sheets: bands of heavier rain that sweep across
      if (hash(i, turn, 4) > 0.42 + 0.58 * Math.max(0, Math.sin((lx) * 0.055 - c.t * 5.2))) continue;
      const z = ground(x, y), gx = Math.round(lx - ctx.camX), gy = Math.round((x + y) * 8 - z * 8 - ctx.camY);
      if (gx < -30 || gx > w + 30 || gy < 0 || gy > h + 110) continue;
      if (age < FALL) {
        const up = Math.round((1 - age / FALL) * (-BASE + (c.z - z) * -8)), len = 7 + (i % 4) * 2, col = i % 3 ? FAR : NEAR, k = ((i % 3 ? 150 : 200) * lit) | 0;
        for (let s = 0; s < len; s++) {
          const Y = gy - up - s, X = gx + Math.round((up + s) * SLANT);
          if (X >= 0 && Y >= 0 && X < w && Y < h) mix(buf, Y * w + X, col, s > len - 3 ? k >> 1 : k);
        }
      } else {
        const water = world.ground[Math.floor(y) * world.w + Math.floor(x)] <= GROUND.SHALLOW, s = 1 + Math.floor(((age - FALL) / SPLASH) * 3);
        spot(buf, w, h, gx - s, gy - (s === 2 ? 2 : 1)); spot(buf, w, h, gx + s, gy - (s === 2 ? 2 : 1));
        if (s === 1 || water) spot(buf, w, h, gx, gy);
      }
    }
  }
  function spot(buf, w, h, x, y) { if (x >= 0 && y >= 0 && x < w && y < h) mix(buf, y * w + x, CROWN, 190); }

  function rainbow(ctx, vx, vy, t, R = BOW_R, share = 1, back = false) {
    const k = Math.min(1, t / 1.2, (BOW_TIME - t) / 1.8) * 140 * share, { buf, w, h } = ctx;
    if (k <= 0) return;
    const seen = Math.min(1, t / 1.6); // it draws itself from the left foot over to the right
    for (let y = -R; y <= 0; y++) {
      const Y = vy + y;
      if (Y < 0 || Y >= h) continue;
      for (let x = -R; x <= R; x++) {
        const d = R - Math.hypot(x, y * 1.12), i = d >> 1, X = vx + x;
        if (d < 0 || i >= BOW.length || X < 0 || X >= w || (x + R) / (2 * R) > seen) continue;
        const foot = Math.min(1, -y / 34); // the feet melt into the grass
        mix(buf, Y * w + X, BOW[back ? BOW.length - 1 - i : i], Math.round(k * foot));
      }
    }
  }
  return api;
}
