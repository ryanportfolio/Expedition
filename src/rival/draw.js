// How the other god is drawn: its shadow, the glove in its pose, what dangles from its fingers, the cloud it
// wrings, the spark it winds up, stars round its head, the rope of the tug of war, itself blown up, and the fire
// on the player's temple that it is after. Reads the state (god.js) and writes nothing but
// sprites of its own things.
import { getSprite } from '../art/registry.js';
import { rotateSprite } from '../motion/sprite-fx.js';
import { shadowItem, drawOutline } from '../hand/draw.js';
import { createCircle } from '../hand/aim.js';
import { RIVAL as R } from './tuning.js';
import { glow, hash, hex, mix, add } from '../miracles/paint.js';
import { rivalLut } from './look.js';

const LEAD = 4.5; // tiles from its fingers to the flag (pranks.js)
const ROOF = 41; // px from the temple's foot to its fire

/** Frames a second of each pose. */
const PACE = { walk: 7, run: 12, hover: 1.6, pat: 3.4, fist: 9, wag: 4.5, shy: 9, wave: 4, limp: 5, sleep: 0.8, snap: 2, pinch: 3, cup: 5, droop: 1.6, sulk: 2.6 };
const FRAMES = { walk: 4, run: 4, freeze: 1, kneel: 1 };
const DOFF = [0.35, 0.7, 1.05]; // s after which it is on to the next frame of taking its cuff off
const HOP = 0.45; // s from one hop of its dance to the next
const ID = -9700000, STEP = (Math.PI * 2) / 64; // of rotateSprite
const STAR = hex('#ffe27a'), STARD = hex('#e8a53a'), DROP = hex('#a8d4ee'), WHITE = hex('#ffffff'), PINK = hex('#f3a0e0'), ZED = hex('#f6ead2'), INKY = hex('#1c0f26'), SKY = hex('#6fd0f0'), RED = hex('#c23a2a'), HOT = hex('#ff7a45'), LINEN = hex('#cfd3e6');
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

  // ---- the fire on the temple, there all the time, so that it is missed when it is gone
  let ash = null, ashOf = null;
  /** The world's colours with the light gone out of them. */
  function cold(from) {
    if (ashOf === from) return ash;
    ashOf = from; ash = from.slice();
    for (let i = 0; i < ash.length; i++) { const v = ash[i], r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255, m = (r * 3 + g * 5 + b * 2) / 10; ash[i] = ((v & 0xff000000) | (((m * 0.4 + b * 0.28 + 10) | 0) << 16) | (((m * 0.36 + g * 0.24) | 0) << 8) | ((m * 0.34 + r * 0.24) | 0)) >>> 0; }
    return ash;
  }
  let grey = null; // the temple that is drawn in them
  const light = { id: ID - 7, x: 0, y: 0, z: 0, sortDepth: 0, u: 0, k: 1, draw(c, vx, vy) { const b = this.k * (0.85 + 0.15 * Math.sin(this.t * 9)); glow(c, vx, vy - this.u, 46, 38, (92 * b) | 0, (66 * b) | 0, (22 * b) | 0); } };
  function hearth(ctx, s) {
    const M = game.systems.miracles, t = game.systems.village?.ready ? game.systems.village.sim.village('player')?.temple : null, blaze = M.show.blaze;
    if (grey && (grey !== t || !s.out)) { delete grey.lut; grey = null; }
    if (!t || !(t.hp > 0)) return;
    if (s.out) { grey = t; t.lut = cold(ctx.lut); } else if (!M.mighty) {
      const d = t.x + t.y + 0.4;
      for (const [u, v, size, seed] of [[0, 0, 2, 0.1], [-4, -3, 1, 0.45], [4, -3, 1, 0.8]]) blaze.flame(ctx, t.x, t.y, t.z ?? 0, u, ROOF + v, size, seed, d + v * 0.001, true);
      Object.assign(light, { x: t.x, y: t.y, z: t.z ?? 0, u: ROOF + 8, k: 0.8, t: s.beat, sortDepth: d + 0.02 }); ctx.list.push(light);
    }
    const e = s.flame && world.get(s.flame.id);
    if (!e) return;
    const p = game.motion?.enabled ? game.motion.at(e) : e, d = p.x + p.y + (e.held ? 5 : s.loot === e.id ? 2.9 : 0.3), low = s.flame.at === 'theirs' && s.flame.t > R.great.flame.theirs * 0.7;
    for (const [u, v, size, seed] of low ? [[0, 5, 1, 0.1]] : s.loot === e.id ? [[0, 5, 3, 0.1], [-9, 7, 2, 0.45], [9, 7, 2, 0.8]] : [[0, 4, 3, 0.1], [-5, 4, 2, 0.45], [5, 4, 2, 0.8]]) blaze.flame(ctx, p.x, p.y, p.z ?? 0, u, v, size, seed, d - v * 0.001, true);
    Object.assign(light, { x: p.x, y: p.y, z: p.z ?? 0, u: 16, k: low ? 0.6 : 1.5, t: s.beat, sortDepth: d + 0.02 }); ctx.list.push(light);
    if (!e.held && s.loot !== e.id && (s.beat * 1.4) % 1 < 0.65) ctx.overlay((c) => drawOutline(c, e, 'hand-glow', 7, game.motion?.enabled ? game.motion.item(e) : e));
  }

  // ---- itself, blown up
  const big = { id: ID - 5, x: 0, y: 0, z: 0, sprite: null, flipX: false, lut, sortDepth: 0 };
  const under = { id: ID - 6, x: 0, y: 0, z: 0, sortDepth: 0, r: 0, draw(c, vx, vy) { const rx = this.r, ry = rx >> 1; for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x / rx) ** 2 + (y / ry) ** 2 <= 1) dot(c, vx + x, vy + y, INKY, 92); } };
  function balloon(ctx, s, x, y, z) {
    const q = s.big, B = R.great.big, size = Math.max(1, Math.min(8, Math.round(q.size * 8))), sad = q.phase === 'pop' || q.calm > 0 || q.hp < B.hp * 0.34 ? 1 : 0;
    const spr = getSprite('rival-balloon', { size, sq: Math.max(-2, Math.min(2, Math.round(q.squash * 2))), f: Math.floor(s.beat * 2.4) & 1, holes: Math.min(6, q.holes), sad });
    const turn = Math.round((q.phase === 'pop' ? s.tilt : Math.sin(s.beat * 1.9) * 0.08) / STEP);
    big.sprite = turn ? rotateSprite(spr, turn, 'anchor') : spr;
    under.x = x; under.y = y; under.z = world.heightAt(x, y); under.r = Math.round((14 + q.size * 34) * (1 - Math.min(0.5, s.h * 0.035))); under.sortDepth = x + y - 2;
    big.x = x; big.y = y; big.z = z; big.sortDepth = x + y + 4;
    ctx.list.push(under); ctx.list.push(big);
  }

  const ring = createCircle();
  const cloud = { id: ID - 4, x: 0, y: 0, z: 0, sortDepth: 0, draw: paintStorm, q: null, t: 0 };
  function draw(ctx) {
    const s = god.state;
    if (s.mode === null || !ctx.list) return;
    hearth(ctx, s);
    if (s.mode === 'gone') return;
    const T = game.motion?.enabled ? game.motion : null, k = T ? T.alpha : 1;
    if (s.storm) { const q = s.storm, x = mixed(q.px, q.x, k), y = mixed(q.py, q.y, k); Object.assign(cloud, { x, y, z: world.heightAt(x, y) + 9, sortDepth: x + y + 6, q, t: s.beat }); ctx.list.push(cloud); }
    const end = s.big ? world.get(s.big.cord) : s.rope === null ? null : world.get(s.rope);
    if (end) ctx.overlay((c) => { if (!end.held && (s.beat * 1.4) % 1 < 0.65) drawOutline(c, end, 'hand-glow', 7, T ? T.item(end) : end); });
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
    if (!end && (v.vx < -90 || v.vy < -60 || v.vx > w + 90 || v.vy > h + 190)) return;
    if (s.big) {
      balloon(ctx, s, x, y, z);
      if (end) { Object.assign(over, { x, y, z, s, end: T ? T.at(end) : end, sortDepth: x + y + 4.1 }); ctx.list.push(over); }
      return;
    }
    if (s.prank?.id === 'dare' && s.mode === 'prank') { marks(ctx, s.prank); if (end?.held && s.prank.strain > 0.02) ctx.overlay((c) => strainRing(c, T ? T.at(end) : end, s.prank, s.beat)); }
    if (s.pose === 'hover' || s.pose === 'wave' || s.pose === 'pinch') z += Math.round(Math.sin(s.beat * 2.3) * 1.4) / 8;
    if (s.pose === 'jig') z += Math.abs(Math.sin((s.t / HOP) * Math.PI)) * 0.9;
    if (s.pose === 'fist') z += Math.abs(Math.sin(s.beat * 14)) * 0.35;
    if (s.mode !== 'sail') ctx.list.push(shadowItem(world, x, y, s.h > 5 ? 'shadow-m' : 'shadow-l', ID - 9));
    glove.x = x; glove.y = y; glove.z = z; glove.flipX = s.pose === 'jig' ? Math.floor(s.t / (HOP * 4)) % 2 === 1 : s.face < 0;
    glove.sprite = handSprite(s);
    glove.sortDepth = x + y + (s.h > 1 ? 3.2 : 0.7); // it reaches down in front of what it is at
    ctx.list.push(glove);
    held(ctx, s, x, y, z);
    if (s.dome > 0.05) ring.push(ctx.list, world, x, y, R.guard.cover * Math.min(1, s.dome), 'rose', s.beat * 0.4);
    over.end = end ? (T ? T.at(end) : end) : null;
    if (end || s.pose === 'droop' || s.dome > 0.05 || s.cloud || s.hold === 'cloud' || s.spark > 0 || s.zap || s.pour > 0 || s.pose === 'sleep' || s.mode === 'stun') {
      over.x = x; over.y = y; over.z = z; over.s = s;
      over.sortDepth = end ? Math.max(glove.sortDepth, over.end.x + over.end.y) + 7 : glove.sortDepth + 1; // a rope runs over whatever lies between
      ctx.list.push(over);
    }
  }

  function held(ctx, s, x, y, z) {
    if (!s.hold || s.hold === 'cloud') return;
    const down = s.hold === 'bag-down', it = s.hold === 'tub' ? tubs : extra;
    it.sprite = s.hold.startsWith('bag') ? getSprite('rival-bag') : s.hold === 'tub' ? getSprite('rival-tub') : s.hold === 'basket' ? getSprite('rival-basket') : s.hold === 'umbrella' ? getSprite('rival-umbrella') : s.hold === 'stone' ? getSprite('rock', { size: 3, ore: true }) : getSprite('rival-loot', { what: s.hold });
    const side = down ? 26 : s.hold === 'bag' ? -20 : 0;
    it.x = x + side / 32; it.y = y - side / 32;
    it.z = down ? world.heightAt(it.x, it.y) : s.hold === 'bag' ? z + 2.4 : s.hold === 'tub' ? z - 0.5 : s.hold === 'umbrella' ? z + 3.2 : s.hold === 'stone' ? z + 4.3 : z - (s.hold === 'basket' ? 1.5 : s.hold === 'cake' ? 0.9 : 0.5);
    it.flipX = s.face < 0; it.sortDepth = x + y + 3.4;
    ctx.list.push(it);
  }

  function dot(c, x, y, col, q = 256) { if (x >= 0 && y >= 0 && x < c.w && y < c.h) mix(c.buf, y * c.w + x, col, q); }
  /** It gives in for now: a hankie on a stick, that sinks as its strength (share k spent) comes back. */
  function whiteFlag(c, vx, vy, t, k) {
    const x0 = vx - 22, foot = vy + 2, top = foot - 16 - Math.round(30 * k);
    for (let y = top; y <= foot; y++) { dot(c, x0 - 1, y, INKY); dot(c, x0, y, STARD); dot(c, x0 + 1, y, INKY); }
    for (let x = 0; x <= 22; x++) {
      const y0 = top + Math.round(Math.sin(x * 0.42 - t * 5) * (x / 9)), tall = 14;
      for (let y = -1; y <= tall; y++) dot(c, x0 - 2 - x, y0 + y, x === 22 || y < 0 || y === tall ? INKY : Math.sin(x * 0.42 - t * 5) < -0.35 ? LINEN : WHITE);
    }
  }
  /** Little stars going round. */
  function stars(c, vx, vy, t, n = 4) {
    for (let i = 0; i < n; i++) {
      const a = t * 4 + (i * 6.2832) / n, X = Math.round(vx + Math.cos(a) * 17), Y = Math.round(vy + Math.sin(a) * 5);
      const col = Math.sin(a) > 0 ? STAR : STARD;
      for (let q = -3; q <= 3; q++) for (let r = -1; r <= 1; r++) { dot(c, X + q, Y + r, INKY); dot(c, X + r, Y + q, INKY); }
      for (let q = -2; q <= 2; q++) { dot(c, X + q, Y, col); dot(c, X, Y + q, col); }
      dot(c, X, Y, WHITE);
    }
  }
  /** The dome: a shell of light over what it guards, that flickers as its strength goes. */
  function dome(c, vx, vy, s) {
    const tired = Math.max(0, ((s.guard?.t ?? 0) / R.guard.holds - 0.5) * 2), rx = Math.round(R.guard.cover * 22.6 * s.dome), ry = Math.round(66 * s.dome), foot = vy + Math.round(s.h * 8);
    if (tired > 0 && hash(Math.floor(s.beat * 16), 5) < tired * 0.45) return;
    for (let y = -ry; y <= rx >> 1; y++) {
      const half = y < 0 ? rx * Math.sqrt(1 - (y / ry) ** 2) : rx * Math.sqrt(Math.max(0, 1 - (y / (rx / 2)) ** 2)), Y = foot + y;
      if (Y < 0 || Y >= c.h) continue;
      for (let x = Math.max(-Math.floor(half), -vx); x <= half && vx + x < c.w; x++) {
        const edge = half - Math.abs(x), rim = edge < 2 || y < -ry + 2, shine = y < 0 && x < -half * 0.45 && x > -half * 0.62 && y > -ry * 0.8 && y < -ry * 0.25, i = Y * c.w + vx + x;
        if (rim) mix(c.buf, i, PINK, y > 0 ? 150 : 225); else if (shine) add(c.buf, i, 80, 50, 76); else add(c.buf, i, 26, 8, 24);
      }
    }
  }
  /** Its storm: a cloud with its own opinion of the player. It shrinks and worries as it is blown apart. */
  function paintStorm(c, vx, vy) {
    const q = this.q, t = this.t, big = 0.55 + 0.45 * Math.min(1, q.hp / R.answer.hp), jolt = q.calm > 0 ? Math.round(Math.sin(t * 60) * 3) : 0, X0 = vx + jolt, mad = q.phase === 'rage';
    const p = c.toView(q.x, q.y, world.heightAt(q.x, q.y));
    for (let y = -13; y <= 13; y++) for (let x = -40; x <= 40; x++) if ((x / 40) ** 2 + (y / 13) ** 2 <= big && (x + y) & 1) dot(c, p.vx + x, p.vy + y, CLOUD[0], 120);
    for (let i = 0; i < (mad ? 110 : 34); i++) {
      const f = (t * 1.8 + hash(i, 3)) % 1, X = Math.round(X0 + (hash(i, 1) - 0.5) * 92 * big - f * 9), Y = Math.round(vy + 8 + f * 76);
      for (let k = 0; k < 6; k++) dot(c, X - (k >> 2), Y + k, RAIN[i & 1]);
    }
    for (const [dx, dy, r0] of [[-40, 5, 10], [-25, -1, 15], [-5, -8, 20], [18, -4, 17], [36, 4, 11]]) {
      const r = Math.round(r0 * big + Math.sin(t * 2 + dx) * 0.8);
      for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
        const d = Math.hypot(xx, yy), foot = 13 * big + 1.8 * Math.sin((dx + xx) * 0.5 + t * 2);
        if (d <= r && dy * big + yy < foot) dot(c, Math.round(X0 + dx * big + xx), Math.round(vy + dy * big + yy), dy * big + yy > foot - 3 || d > r - 1 && yy > 0 ? CLOUD[0] : xx + yy * 1.4 < -r * 0.6 ? CLOUD[2] : CLOUD[1]);
      }
    }
    // the face: brows down while it is winning, up when it is not
    const worried = q.hp < R.answer.hp || q.calm > 0, blink = t % 3 < 0.12;
    for (const side of [-1, 1]) {
      const ex = X0 + side * 9 - 2;
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= 11 && !(blink && y !== 0)) dot(c, ex + x, vy - 3 + y, Math.abs(x - 1) < 2 && Math.abs(y - (worried ? -1 : 1)) < 2 ? INKY : WHITE);
      for (let x = -4; x <= 4; x++) { const y = Math.round((worried ? side * x : -side * x) * 0.45); dot(c, ex + x, vy - 8 + y, INKY); dot(c, ex + x, vy - 7 + y, INKY); }
    }
    for (let x = -4; x <= 4; x++) { const y = Math.round((worried ? -1 : 1) * (1 - (x / 4) ** 2) * -2); dot(c, X0 - 2 + x, vy + 6 + y, INKY); dot(c, X0 - 2 + x, vy + 7 + y, INKY); }
    if (mad && t % 1.7 < 0.12) glow(c, X0, vy + 4, 60, 34, 120, 70, 130);
  }
  // ---- the tug of war
  /** Three marks on the ground: its own, the middle, the player's. The one the flag is heading for lights up. */
  const lines = [-1, 0, 1].map((side) => ({ id: ID - 20 + side, x: 0, y: 0, z: 0, sortDepth: 0, side, on: false, ax: 0, ay: 0, draw(c) {
    const col = side < 0 ? PINK : side ? SKY : WHITE, n = side ? 34 : 22;
    for (let i = -n; i <= n; i++) {
      if (!side && (i + 40) % 8 > 4) continue;
      const X = this.x - (this.ay * i) / 22, Y = this.y + (this.ax * i) / 22, p = c.toView(X, Y, world.heightAt(X, Y));
      for (let q = -1; q <= 1; q++) { dot(c, p.vx + q, p.vy + 1, INKY, 170); dot(c, p.vx + q, p.vy, col, this.on ? 256 : 190); dot(c, p.vx + q, p.vy - 1, col, this.on ? 256 : 120); }
    }
    for (const e of side ? [-n, n] : []) { // a post at each end of a line, with a pennon
      const X = this.x - (this.ay * e) / 22, Y = this.y + (this.ax * e) / 22, p = c.toView(X, Y, world.heightAt(X, Y));
      for (let y = 0; y < 17; y++) { dot(c, p.vx - 1, p.vy - y, INKY); dot(c, p.vx, p.vy - y, LINEN); dot(c, p.vx + 1, p.vy - y, INKY); }
      for (let x = 1; x < 11; x++) for (let y = -(11 - x) >> 1; y <= (11 - x) >> 1; y++) dot(c, p.vx + x, p.vy - 13 + y, x === 10 || Math.abs(y) === (11 - x) >> 1 ? INKY : col);
    }
  } }));
  function marks(ctx, p) { for (const l of lines) { l.x = p.mx + p.dx * l.side * R.rope.reach; l.y = p.my + p.dy * l.side * R.rope.reach; l.ax = p.dx; l.ay = p.dy; l.z = world.heightAt(l.x, l.y); l.sortDepth = l.x + l.y - 1.4; l.on = l.side * p.f > 0.35; ctx.list.push(l); } }
  /** The rope with its flag; the more it frays, the redder and the hairier it gets, most of all by the hand. */
  function tugRope(c, vx, vy, end, p, t) {
    const e = c.toView(end.x, end.y, (end.z ?? 0) + 0.6), dx = e.vx - vx, dy = e.vy - vy, n = Math.max(Math.abs(dx), Math.abs(dy), 1), bad = Math.min(1, p.strain);
    const sag = p.phase === 1 ? Math.max(0, 14 * (1 - p.power * 3)) : 14, len = Math.hypot(end.x - over.x, end.y - over.y) || 1, F = Math.min(0.92, LEAD / len), hum = p.power > 0.3 ? 1 + bad * 1.6 : 0;
    const at = (k) => [vx + dx * k, vy + dy * k + Math.sin(k * Math.PI) * sag + Math.sin(k * 21 + t * 70) * Math.sin(k * Math.PI) * hum];
    for (let i = 0; i <= n; i++) {
      const k = i / n, [X0, Y0] = at(k), X = Math.round(X0), Y = Math.round(Y0), sore = bad > 0.3 && k > 1 - bad * 0.8, twist = (i >> 1) & 1;
      for (let q = -2; q <= 2; q++) dot(c, X, Y + q, Math.abs(q) === 2 ? INKY : sore ? (twist ? RED : HOT) : q < 0 ? STAR : twist ? STARD : STAR);
      if (sore && hash(i, 9) < bad * 0.4) { const up = hash(i, 4) < 0.5 ? -1 : 1, L = 3 + Math.round(hash(i, 5) * 4 * bad); for (let q = 1; q <= L; q++) dot(c, X + (q >> 1), Y + up * (2 + q), q === L ? INKY : STAR); }
    }
    const [fx, fy] = at(F).map(Math.round), win = p.f > 0 ? SKY : p.f < 0 ? PINK : WHITE; // the flag, in the colour of who is ahead
    for (let y = -3; y < 26; y++) { const half = y < 0 ? 4 : Math.round(9 * (1 - y / 26)) , sway = Math.round(Math.sin(t * 5 + y * 0.2) * (y / 12)); for (let x = -half - 1; x <= half + 1; x++) dot(c, fx + x + sway, fy + y, Math.abs(x) > half || y === -3 || y === 25 ? INKY : x < -half / 2 ? WHITE : win); }
  }
  /** How much more the rope will bear: a ring round the player's grip that fills up. */
  function strainRing(c, end, p, t) {
    const e = c.toView(end.x, end.y, (end.z ?? 0) + 0.6), bad = Math.min(1, p.strain);
    for (let i = 0; i < 80; i++) {
      const a = -Math.PI / 2 + (i / 80) * 6.2832, on = i / 80 < bad, col = on ? (bad > 0.7 && t % 0.24 < 0.12 ? WHITE : bad > 0.45 ? HOT : STAR) : INKY;
      for (let r = 17; r <= 22; r++) dot(c, Math.round(e.vx + Math.cos(a) * r), Math.round(e.vy - 6 + Math.sin(a) * r), r === 17 || r === 22 ? INKY : col, on || r === 17 || r === 22 ? 256 : 110);
    }
  }
  /** The rope from its fingers to the end (over there or in the player's hand): slack or taut. */
  function rope(c, vx, vy, end) {
    const p = c.toView(end.x, end.y, (end.z ?? 0) + 0.6), dx = p.vx - vx, dy = p.vy - vy, n = Math.max(Math.abs(dx), Math.abs(dy), 1), sag = Math.max(0, 16 - n * 0.12);
    for (let i = 0; i <= n; i++) { const k = i / n, X = Math.round(vx + dx * k), Y = Math.round(vy + dy * k + Math.sin(k * Math.PI) * sag); dot(c, X, Y - 1, STAR); dot(c, X, Y, (i >> 1) & 1 ? STARD : STAR); dot(c, X, Y + 1, INKY); }
  }
  function paintOver(c, vx, vy) {
    const s = this.s, t = s.beat;
    if (s.dome > 0.05) dome(c, vx, vy, s);
    if (this.end) { if (s.prank?.id === 'dare') tugRope(c, vx, vy, this.end, s.prank, t); else rope(c, vx, vy, this.end); }
    if (s.big) return;
    if (s.pose === 'droop') whiteFlag(c, vx, vy, t, s.spent / (s.spentAll || 1));
    if (s.pose === 'droop') stars(c, vx + s.face * 4, vy - 48, t * 0.8, Math.max(1, Math.ceil((s.spent / (s.spentAll || 1)) * 6)));
    if (s.mode === 'stun') stars(c, vx, vy - 22, t);
    if (s.pour > 0) for (let i = 0; i < 9; i++) { const q = (t * 2.4 + i * 0.37) % 1, X = Math.round(vx + s.face * (4 + q * 5 + (i % 3))), Y = Math.round(vy + 2 + q * 24); dot(c, X, Y, DROP); dot(c, X, Y + 1, DROP); }
    if (s.pose === 'sleep') for (let i = 0; i < 3; i++) { // z z z
      const q = (t * 0.35 + i / 3) % 1, X = Math.round(vx + 14 + q * 12 + Math.sin(q * 9) * 2), Y = Math.round(vy - 20 - q * 24), n = q > 0.5 ? 4 : 3;
      if (q < 0.9) for (let k = 0; k < n; k++) { dot(c, X + k, Y, ZED); dot(c, X + k, Y + n - 1, ZED); dot(c, X + n - 1 - k, Y + k, ZED); }
    }
    if (s.hold === 'cloud' || s.cloud) {
      const brew = s.brew > 0 ? s.brew : 0, X0 = vx, Y0 = vy + (s.cloud ? 4 : 6) - Math.round(brew * 44), sq = s.cloud ? 1 + 0.12 * Math.sin(t * 14) : brew ? 0.35 + brew : 1;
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
