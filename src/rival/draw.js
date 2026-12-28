// How the other god is drawn: its shadow, the glove in its pose, what dangles from its fingers, the cloud it
// wrings, the spark it winds up, stars round its head. Reads the state (god.js) and writes nothing but
// sprites of its own things.
import { getSprite } from '../art/registry.js';
import { rotateSprite } from '../motion/sprite-fx.js';
import { shadowItem } from '../hand/draw.js';
import { glow, hash, hex, mix, add } from '../miracles/paint.js';
import { rivalLut } from './look.js';

/** Frames a second of each pose. */
const PACE = { walk: 7, run: 12, hover: 1.6, pat: 3.4, fist: 9, wag: 4.5, shy: 9, wave: 4, limp: 5, sleep: 0.8, snap: 2, pinch: 3, sulk: 2.6 };
const FRAMES = { walk: 4, run: 4, freeze: 1, kneel: 1 };
const DOFF = [0.35, 0.7, 1.05]; // s after which it is on to the next frame of taking its cuff off
const HOP = 0.45; // s from one hop of its dance to the next
const ID = -9700000, STEP = (Math.PI * 2) / 64; // of rotateSprite
const STAR = hex('#ffe27a'), STARD = hex('#e8a53a'), DROP = hex('#a8d4ee'), WHITE = hex('#ffffff'), PINK = hex('#f3a0e0'), ZED = hex('#f6ead2');
const CLOUD = [hex('#3b2148'), hex('#5a3868'), hex('#7d5a8c')], RAIN = [hex('#c9b6ea'), hex('#8f7cc4')];

export function createRivalDraw(game, god) {
  const { world } = game;
  const lut = rivalLut();
  const mixed = (a, b, k) => a + (b - a) * k;
  const glove = { id: ID, x: 0, y: 0, z: 0, sprite: null, flipX: false, lut, sortDepth: 0 };
  const extra = { id: ID - 1, x: 0, y: 0, z: 0, sprite: null, flipX: false, lut, sortDepth: 0 };
  const tubs = { id: ID - 2, x: 0, y: 0, z: 0, sprite: null, flipX: false, lut, sortDepth: 0 };
  const over = { id: ID - 3, x: 0, y: 0, z: 0, sortDepth: 0, draw: paintOver };

  function handSprite(s) {
    const n = FRAMES[s.pose] ?? 2, step = Math.floor(s.t / HOP);
    let pose = s.pose, f = Math.floor(s.beat * (PACE[pose] ?? 3)) % n;
    if (pose === 'doff') f = DOFF.filter((t) => s.t > t).length;
    if (pose === 'jig') { pose = step % 8 === 7 ? 'freeze' : 'run'; f = pose === 'run' ? step & 3 : 0; }
    const spr = getSprite('rival-hand', { pose, f, wet: s.wet > 0 || undefined, soot: s.soot > 0 || undefined });
    const turn = Math.round((s.tilt * s.face) / STEP);
    return turn ? rotateSprite(spr, turn, 'anchor') : spr;
  }

  function draw(ctx) {
    const s = god.state;
    if (s.mode === null || s.mode === 'gone' || !ctx.list) return;
    const T = game.motion?.enabled ? game.motion : null, k = T ? T.alpha : 1;
    const body = s.body === null ? null : world.get(s.body);
    if (body) { // the hand can take it: it is drawn like any other thing
      body.sprite = getSprite('rival-hand', { pose: 'limp', f: Math.floor(s.beat * (body.held ? 9 : 4)) & 1, soot: s.soot > 0 || undefined });
      body.lut = lut;
      if (!body.held && !body.airborne) { const p = ctx.toView(body.x, body.y, body.z); ctx.overlay((c) => stars(c, p.vx + 8, p.vy - 24, s.beat)); }
      return;
    }
    const x = mixed(s.px, s.x, k), y = mixed(s.py, s.y, k);
    let z = mixed(s.pz, s.z, k);
    const { w, h } = ctx, v = ctx.toView(x, y, z);
    if (v.vx < -90 || v.vy < -60 || v.vx > w + 90 || v.vy > h + 110) return;
    if (s.pose === 'hover' || s.pose === 'wave' || s.pose === 'pinch') z += Math.round(Math.sin(s.beat * 2.3) * 1.4) / 8;
    if (s.pose === 'jig') z += Math.abs(Math.sin((s.t / HOP) * Math.PI)) * 0.9;
    if (s.pose === 'fist') z += Math.abs(Math.sin(s.beat * 14)) * 0.35;
    if (s.mode !== 'sail') ctx.list.push(shadowItem(world, x, y, s.h > 5 ? 'shadow-m' : 'shadow-l', ID - 9));
    glove.x = x; glove.y = y; glove.z = z; glove.flipX = s.pose === 'jig' ? Math.floor(s.t / (HOP * 4)) % 2 === 1 : s.face < 0;
    glove.sprite = handSprite(s);
    glove.sortDepth = x + y + (s.h > 1 ? 3.2 : 0.7); // it reaches down in front of what it is at
    ctx.list.push(glove);
    held(ctx, s, x, y, z);
    if (s.cloud || s.hold === 'cloud' || s.spark > 0 || s.zap || s.pour > 0 || s.pose === 'sleep' || s.mode === 'stun') {
      over.x = x; over.y = y; over.z = z; over.sortDepth = glove.sortDepth + 1; over.s = s;
      ctx.list.push(over);
    }
  }

  function held(ctx, s, x, y, z) {
    if (!s.hold || s.hold === 'cloud') return;
    const down = s.hold === 'bag-down', it = s.hold === 'tub' ? tubs : extra;
    it.sprite = s.hold.startsWith('bag') ? getSprite('rival-bag') : s.hold === 'tub' ? getSprite('rival-tub') : getSprite('rival-loot', { what: s.hold });
    const side = down ? 26 : s.hold === 'bag' ? -20 : 0;
    it.x = x + side / 32; it.y = y - side / 32;
    it.z = down ? world.heightAt(it.x, it.y) : s.hold === 'bag' ? z + 2.4 : s.hold === 'tub' ? z - 0.5 : z - (s.hold === 'cake' ? 0.9 : 0.5);
    it.flipX = s.face < 0; it.sortDepth = x + y + 3.4;
    ctx.list.push(it);
  }

  function dot(c, x, y, col, q = 256) { if (x >= 0 && y >= 0 && x < c.w && y < c.h) mix(c.buf, y * c.w + x, col, q); }
  /** Little stars going round. */
  function stars(c, vx, vy, t) {
    for (let i = 0; i < 4; i++) {
      const a = t * 4 + i * 1.571, X = Math.round(vx + Math.cos(a) * 17), Y = Math.round(vy + Math.sin(a) * 5);
      const col = Math.sin(a) > 0 ? STAR : STARD;
      for (let q = -2; q <= 2; q++) { dot(c, X + q, Y, col); dot(c, X, Y + q, col); }
      dot(c, X, Y, WHITE);
    }
  }
  function paintOver(c, vx, vy) {
    const s = this.s, t = s.beat;
    if (s.mode === 'stun') stars(c, vx, vy - 22, t);
    if (s.pour > 0) for (let i = 0; i < 9; i++) { const q = (t * 2.4 + i * 0.37) % 1, X = Math.round(vx + s.face * (4 + q * 5 + (i % 3))), Y = Math.round(vy + 2 + q * 24); dot(c, X, Y, DROP); dot(c, X, Y + 1, DROP); }
    if (s.pose === 'sleep') for (let i = 0; i < 3; i++) { // z z z
      const q = (t * 0.35 + i / 3) % 1, X = Math.round(vx + 14 + q * 12 + Math.sin(q * 9) * 2), Y = Math.round(vy - 20 - q * 24), n = q > 0.5 ? 4 : 3;
      if (q < 0.9) for (let k = 0; k < n; k++) { dot(c, X + k, Y, ZED); dot(c, X + k, Y + n - 1, ZED); dot(c, X + n - 1 - k, Y + k, ZED); }
    }
    if (s.hold === 'cloud' || s.cloud) {
      const X0 = vx, Y0 = vy + (s.cloud ? 4 : 6), sq = s.cloud ? 1 + 0.12 * Math.sin(t * 14) : 1;
      if (s.cloud) for (let i = 0; i < 80; i++) {
        const q = (t * 1.7 + hash(i, 3)) % 1, X = Math.round(X0 + (hash(i, 1) - 0.5) * 58 - q * 7), Y = Math.round(Y0 + 9 + q * 76);
        for (let k = 0; k < 6; k++) dot(c, X - (k >> 2), Y + k, RAIN[i & 1]);
        if (q > 0.93) { dot(c, X - 2, Y + 4, RAIN[0]); dot(c, X + 2, Y + 4, RAIN[0]); }
      }
      for (const [dx, dy, r] of [[-24, 4, 7], [-14, 0, 10], [0, -4, 13], [14, 0, 11], [25, 4, 7]]) for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
        const d = Math.hypot(xx / sq, yy * sq);
        const edge = 9 + Math.round(1.6 * Math.sin((dx + xx) * 0.7)); // a ragged foot
        if (d <= r && dy + yy < edge) dot(c, Math.round(X0 + dx * sq + xx), Y0 + dy + yy, dy + yy > edge - 3 ? CLOUD[0] : (xx + yy * 1.4 < -r * 0.55 ? CLOUD[2] : CLOUD[1]));
      }
    }
    if (s.spark > 0) {
      const r = Math.round(10 + s.spark * 26);
      glow(c, vx, vy - 40, r, r, 150 * s.spark, 70 * s.spark, 150 * s.spark);
      for (let i = 0; i < 3 + s.spark * 8; i++) { let X = vx, Y = vy - 40; const a = hash(i, Math.floor(t * 18)) * 6.28; for (let k = 0; k < 5 + s.spark * 8; k++) { X += Math.cos(a + (hash(i, k, Math.floor(t * 18)) - 0.5) * 2) * 1.6; Y += Math.sin(a + (hash(k, i, Math.floor(t * 18)) - 0.5) * 2) * 1.6; dot(c, Math.round(X), Math.round(Y), k & 1 ? PINK : WHITE); } }
    }
    if (s.zap) { // the bolt, thin and spiteful
      const p = c.toView(s.zap.x, s.zap.y, world.heightAt(s.zap.x, s.zap.y)), n = 16, f = Math.floor(s.zap.t * 22);
      let X = vx, Y = vy - 40;
      for (let k = 1; k <= n; k++) {
        const nx = vx + ((p.vx - vx) * k) / n + (k < n ? (hash(k, f) - 0.5) * 16 : 0), ny = vy - 40 + ((p.vy - vy + 40) * k) / n;
        for (let q = 0; q <= 8; q++) { const a = Math.round(X + ((nx - X) * q) / 8), b = Math.round(Y + ((ny - Y) * q) / 8); dot(c, a, b, WHITE); dot(c, a + 1, b, PINK); dot(c, a - 1, b, PINK, 150); }
        X = nx; Y = ny;
      }
      glow(c, p.vx, p.vy, 40, 22, 190, 120, 190);
    }
  }
  return draw;
}
