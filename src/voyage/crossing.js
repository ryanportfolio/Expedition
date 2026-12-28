// The night at sea between two islands: no words, a ship under a big moon. Birds go ahead of it, a star
// falls, the sky warms, and an island comes up out of the haze. Painted whole over the game view, pixel
// by pixel in its own colours; nothing in the world is touched.
import { hex, mix, add, hash, noise } from '../miracles/paint.js';
import { getSprite } from '../art/registry.js';
import { rivalLut } from '../rival/look.js';

export const CROSSING = 15; // seconds
const DAWN = 8.5; // when the sky begins to turn
const NIGHT = ['#070b1e', '#0b1230', '#121d47', '#1d2f63', '#2f4b80', '#4a6c9a'].map(hex);
const MORNING = ['#27345f', '#4d4a7a', '#8a5f86', '#c97f7f', '#f0a877', '#ffd59a'].map(hex);
const SEA_N = ['#0a1533', '#0c1b40', '#10244f', '#0a1836'].map(hex), SEA_M = ['#3a4a74', '#4a5680', '#6a6587', '#2c3a60'].map(hex);
const GULL = [[[-3, -1], [-2, -2], [-1, -1], [0, 0], [1, -1], [2, -2], [3, -1]], [[-3, 0], [-2, 0], [-1, -1], [0, 0], [1, -1], [2, 0], [3, 0]], [[-3, 1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 1]]];
const ease = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const blend = (a, b, k) => { const j = 256 - k; return (0xff000000 | ((((a & 0xff00ff) * j + (b & 0xff00ff) * k) >>> 8) & 0xff00ff) | ((((a >>> 8) & 255) * j + ((b >>> 8) & 255) * k) & 0xff00)) >>> 0; };

/** Paints second `t` of the crossing. cast: { size of the giant 0-2, people, cruel, land: a kind of coast,
 * glove: the other god comes along in its washtub }. */
export function paintCrossing(ctx, t, cast, calm = false) {
  const { buf, w, h } = ctx, day = ease((t - DAWN) / 5), k = Math.round(day * 256), sea = Math.round(h * 0.64), time = calm ? 0 : t;
  const cruel = cast.cruel ? hex('#7a1c1c') : 0;
  // ---- sky: bands that meet in a scatter of pixels
  for (let y = 0; y < sea; y++) {
    const f = (y / sea) ** 1.25 * 5, b = Math.min(4, Math.floor(f)), part = f - b;
    let c0 = blend(NIGHT[b], MORNING[b], k), c1 = blend(NIGHT[b + 1], MORNING[b + 1], k);
    if (cruel) { c0 = blend(c0, cruel, 46 + b * 14); c1 = blend(c1, cruel, 60 + b * 14); }
    for (let x = 0; x < w; x++) buf[y * w + x] = part > BAYER[((y & 3) << 2) | (x & 3)] ? c1 : c0;
  }
  // ---- stars, and one that falls
  const dark = 1 - ease((t - DAWN + 1.5) / 4);
  if (dark > 0.02) for (let n = 0; n < 190; n++) {
    const x = Math.floor(hash(n, 1) * w), y = Math.floor(hash(n, 2) ** 1.5 * sea * 0.9), tw = 0.55 + 0.45 * Math.sin(time * (1 + hash(n, 3) * 3) + n), q = Math.round(256 * dark * tw * (0.35 + 0.65 * hash(n, 4)));
    mix(buf, y * w + x, STAR, q);
    if (hash(n, 5) > 0.93 && x > 0 && x < w - 1 && y > 0) { mix(buf, y * w + x - 1, STAR, q >> 1); mix(buf, y * w + x + 1, STAR, q >> 1); mix(buf, (y - 1) * w + x, STAR, q >> 1); mix(buf, (y + 1) * w + x, STAR, q >> 1); }
  }
  const fall = (t - 4.2) / 0.9;
  if (fall > 0 && fall < 1 && !calm) for (let q = 0; q < 34; q++) dot(ctx, Math.round(w * 0.2 + fall * w * 0.2 - q * 1.6), Math.round(h * 0.1 + fall * h * 0.16 - q * 0.8), STAR, Math.round((1 - q / 34) * 256 * (1 - fall)));
  // ---- the moon, sinking as the day comes
  const mx = Math.round(w * 0.6), my = Math.round(h * 0.27 + day * h * 0.3), mr = Math.round(Math.min(w, h) * 0.13), pale = Math.round(256 - day * 150);
  for (let y = -mr * 3; y <= mr * 3; y++) for (let x = -mr * 3; x <= mr * 3; x++) {
    const X = mx + x, Y = my + y, d = Math.hypot(x, y);
    if (X < 0 || Y < 0 || X >= w || Y >= sea) continue;
    if (d <= mr) { const spot = noise(x * 0.13 + 9, y * 0.13 + 4) + 0.4 * noise(x * 0.4, y * 0.4 + 20); mix(buf, Y * w + X, d > mr - 1.2 ? MOON[1] : spot > 0.86 ? MOON[2] : spot > 0.7 ? MOON[1] : MOON[0], pale); }
    else if (d < mr * 3) { const g = Math.ceil((1 - (d - mr) / (mr * 2)) ** 2 * 5) * 7 * (1 - day * 0.7); add(buf, Y * w + X, (g * 0.8) | 0, (g * 0.85) | 0, g | 0); }
  }
  // ---- clouds low over the sea
  for (let n = 0; n < 7; n++) {
    const cx = ((hash(n, 21) * w * 1.6 - time * (3 + n)) % (w * 1.6) + w * 1.6) % (w * 1.6) - w * 0.3, cy = sea * (0.62 + 0.3 * hash(n, 22)), rx = 40 + hash(n, 23) * 70, c = blend(blend(NIGHT[4], MORNING[5], k), cruel || NIGHT[4], cruel ? 60 : 0);
    for (let y = -5; y <= 3; y++) { const half = rx * Math.sqrt(Math.max(0, 1 - (y / 6) ** 2)) * (0.75 + 0.35 * noise(n * 9 + y * 0.7, n)); for (let x = Math.round(cx - half); x < cx + half; x++) dot(ctx, x, Math.round(cy + y), c, y < -2 ? 120 : 80); }
  }
  // ---- the island ahead
  const near = ease((t - DAWN - 0.5) / 5.5);
  if (near > 0) coast(ctx, sea, near, cast.land, blend(NIGHT[3], hex('#5b4a6e'), k));
  // ---- the sea, with the moon's road on it
  for (let y = sea; y < h; y++) {
    const v = (y - sea) / (h - sea), swell = Math.sin(y * 0.55 / (0.25 + v) + time * 1.3) * 4;
    for (let x = 0; x < w; x++) {
      const n = noise((x + swell - time * 14 * (0.3 + v)) * (0.075 / (0.3 + v)), y * (0.5 / (0.35 + v)) + time * 0.4), b = n > 0.62 ? 2 : n > 0.4 ? 1 : 0;
      let c = blend(SEA_N[b], SEA_M[b], k);
      if (n < 0.2) c = blend(SEA_N[3], SEA_M[3], k);
      if (cruel) c = blend(c, cruel, 50);
      buf[y * w + x] = c;
      const road = Math.abs(x - mx - swell) / (mr * (0.5 + v * 1.5));
      if (road < 1 && n > 0.5 + road * 0.28) add(buf, y * w + x, ((90 + day * 60) * (1 - road)) | 0, ((100 + day * 14) * (1 - road)) | 0, ((110 - day * 60) * (1 - road)) | 0);
    }
  }
  // ---- birds ahead of the bow, and the ship itself
  for (let n = 0; n < 7; n++) {
    const side = n % 2 ? 1 : -1, r = (n + 1) >> 1, x = Math.round(w * 0.52 + time * w * 0.018 - r * 13 + Math.sin(time * 0.6 + n) * 3), y = Math.round(h * 0.36 + side * r * 5 + Math.sin(time * 0.9 + n * 1.7) * 3), f = Math.floor(time * 5 + n * 1.3) % 4;
    if (t > 1.5) for (const [a, b] of GULL[f === 3 ? 1 : f]) dot(ctx, x + a, y + b, blend(hex('#cdd9ee'), hex('#4b3a55'), k), 256);
  }
  vessel(ctx, Math.round(w * (0.3 + 0.05 * ease(t / CROSSING))), sea + Math.round((h - sea) * 0.24), time, cast, day);
  if (cast.glove) washtub(ctx, Math.round(w * (0.075 + 0.055 * ease(t / CROSSING))), sea + Math.round((h - sea) * 0.52), time, day);
}
/** Behind them, nearer to us, the other god in its tub, paddling like mad: up to its hoop in the water. */
function washtub(ctx, x0, y0, time, day) {
  const S = Math.max(1, Math.round(ctx.h / 260)), lift = Math.round(Math.sin(time * 1.7) * 1.4), lean = Math.round(Math.sin(time * 1.7 + 0.8) * 1.2), lut = rivalLut();
  const glove = getSprite('rival-hand', { pose: 'wave', f: Math.floor(time * 4) & 1 }), tub = getSprite('rival-tub'), LINE = 10; // px of the tub over the water
  const night = hex('#101a3c'), dawn = hex('#7a4a5a'), q = Math.round(150 - day * 90);
  const put = (x, y, c, k = 256) => { for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) dot(ctx, x0 + x * S + a, y0 + y * S + b, c, k); };
  const stamp = (s, dx, dy, below) => { for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const v = s.data[y * s.w + x], Y = y - s.ay + dy; if (v && Y < below) put(x - s.ax + dx, Y, blend(lut[v], blend(night, dawn, Math.round(day * 256)), q)); } };
  // its picture in the water, broken by the waves
  for (let y = 1; y < 15; y++) for (let x = -17; x <= 17; x++) if (Math.abs(x) < 18 - y * 0.6 && hash(y, Math.floor(time * 4) + (x >> 2)) > 0.35) put(x + Math.round(Math.sin(y * 0.9 + time * 4) * 1.5), y, blend(hex('#2a1a3a'), hex('#5a3040'), Math.round(day * 256)), 150);
  stamp(glove, lean, lift - LINE + 5, lift - LINE + 1);
  stamp(tub, 0, lift - LINE, 0);
  const foam = blend(hex('#a9c0e6'), hex('#ffe9d0'), Math.round(day * 256));
  for (let x = -20; x <= 20; x++) if (hash(x, Math.floor(time * 6)) > 0.25) put(x, Math.abs(x) > 16 ? -1 : 0, foam, 220);
  for (let n = 0; n < 26; n++) { const a = hash(n, 41), x = -20 - a * 34 - ((time * 16 + n * 5) % 9), y = 1 + (n % 4) + a * 3; if (hash(n, Math.floor(time * 6)) > 0.4) put(Math.round(x), Math.round(y), foam, Math.round(190 * (1 - a))); }
  for (let n = 0; n < 7; n++) { const k = (time * 1.6 + n / 7) % 1, x = -14 - n * 2.4 - k * 7, y = -k * 17 + k * k * 18; put(Math.round(x), Math.round(y) - 1, foam, Math.round(230 * (1 - k))); } // splashes
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const STAR = hex('#eef4ff'), MOON = ['#fdf6df', '#e8ddc4', '#cfc2ac'].map(hex);
function dot(ctx, x, y, c, k = 256) { if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h) mix(ctx.buf, y * ctx.w + x, c, k); }

/** The next island as a shape in the haze: what kind of place it is shows in its outline. */
function coast(ctx, sea, near, land = 'hills', c) {
  const { w } = ctx, wide = w * (0.16 + 0.16 * near), cx = w * 0.86, tall = 14 + 44 * near;
  for (let x = Math.round(cx - wide); x < w; x++) {
    const u = (x - cx) / wide, base = Math.max(0, 1 - u * u);
    let y = base ** 0.7 * tall * (0.32 + 0.16 * noise(x * 0.06, 3) + 0.05 * noise(x * 0.3, 8));
    if (land === 'volcano') y = Math.max(y, Math.min(tall * 1.15, tall * 1.5 * (1 - Math.abs(u + 0.05) * 2)) - (Math.abs(u + 0.05) < 0.1 ? 3 : 0));
    if (land === 'peaks') y += Math.max(0, tall * 0.9 * (1 - Math.abs(((u * 2.6 + 9) % 1) - 0.5) * 2.4)) * base;
    if (land === 'mesas') y = Math.abs(((u * 2.2 + 9.1) % 1) - 0.5) < 0.33 ? tall * 0.62 * Math.ceil(base * 2) * 0.5 + 2 : 0;
    if (land === 'reeds') y = base * tall * 0.2 + (hash(x, 4) > 0.8 ? 5 * near : 0);
    for (let q = 0; q < y; q++) dot(ctx, x, sea - 1 - q, c, Math.round(210 * Math.min(1, near * 1.6)));
    if (land === 'peaks' && y > tall * 0.62) for (let q = 0; q < 3; q++) dot(ctx, x, sea - 1 - Math.round(y) + q, hex('#f4ecf4'), Math.round(200 * near));
  }
  if (land === 'volcano') for (let q = 0; q < 26; q++) { const s = q / 26; for (let k = -2 - q * 0.3; k < 2 + q * 0.3; k++) dot(ctx, Math.round(cx - wide * 0.05 + k + Math.sin(q * 0.5) * 3 - q * 0.8), Math.round(sea - tall * 1.15 - q), c, Math.round(150 * near * (1 - s))); }
}

/** The ship from the side, dark against the sky, its lamps lit: giant astern, people along the rail. */
function vessel(ctx, x0, y0, time, cast, day) {
  const roll = Math.sin(time * 1.1) * 0.035, lift = Math.round(Math.sin(time * 1.1 + 1) * 1.6), S = Math.max(1, Math.round(ctx.h / 260));
  const C = (n, d) => blend(hex(n), hex(d), Math.round(day * 256));
  const HULL = C('#141226', '#3b2430'), TRIM = C('#3b2f4a', '#8a4a3a'), SAIL = cast.cruel ? C('#5a2030', '#a83a30') : C('#8492b4', '#ffe2b4'), SHADE = cast.cruel ? C('#3a1626', '#7a2626') : C('#5d6a92', '#e0a27e'), BODY = C('#1c1a30', '#4a3a42'), EDGE = C('#6a7ba6', '#ffcf96');
  const put = (x, y, c) => { const X = x0 + Math.round((x - y * roll) * S), Y = y0 + lift + Math.round((y + x * roll) * S); for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) dot(ctx, X + a, Y + b, c); };
  const L = 46;
  // sail and mast
  for (let y = -78; y < -12; y++) put(12, y, HULL), put(13, y, HULL);
  for (let y = -72; y <= -22; y += 0.5) { const t = (y + 72) / 50, belly = Math.sin(t * Math.PI * 0.9 + 0.15) * 13, wide = 5 + 9 * Math.sin(t * 2.6 + 0.3); for (let x = 0; x < wide + belly; x += 0.5) put(14 + x, y, x > wide + belly - 1.5 ? EDGE : (x + y * 0.4) % 9 < 1 || x < 4 ? SHADE : SAIL); }
  for (let k = 0; k < 9; k++) for (let q = 0; q < 4 - (k >> 1); q++) put(14 + k, -80 + q + Math.round(Math.sin(k * 0.8 + time * 6)), TRIM);
  // the giant sits astern
  const g = [1, 1.13, 1.28][cast.size ?? 0], gx = -24, breathe = Math.sin(time * 1.6) * 0.5;
  const blob = (cx, cy, rx, ry) => { for (let y = -ry; y <= ry; y += 0.7) for (let x = -rx; x <= rx; x += 0.7) if ((x / rx) ** 2 + (y / ry) ** 2 <= 1) put(cx + x, cy + y, x / rx + -y / ry > 1.12 ? EDGE : BODY); };
  if (cast.giant !== false) {
    blob(gx, -20 * g - 4, 13 * g, 13 * g); blob(gx + 2, -40 * g - 3 + breathe, 10.5 * g, 9 * g); blob(gx + 13 * g, -14 * g, 4.5 * g, 8 * g); blob(gx - 11 * g, -13 * g, 4 * g, 8 * g);
    for (const e of [5, 9]) { put(gx + e * g, -41 * g - 3 + breathe, cast.cruel ? hex('#ffb23a') : hex('#eaf6ff')); put(gx + e * g, -40 * g - 3 + breathe, cast.cruel ? hex('#ffb23a') : hex('#eaf6ff')); }
    put(gx + 1, -50 * g - 4, BODY); put(gx + 1, -51 * g - 4, BODY); put(gx + 2, -52 * g - 4, EDGE); put(gx, -52 * g - 4, EDGE);
  }
  // people along the rail
  const n = Math.min(9, cast.people ?? 0);
  for (let i = 0; i < n; i++) { const px = [32, 27, 22, 36, 4, 8, -1, 18, 40][i], up = -13 - (px > 30 ? 3 : 0) + (Math.sin(time * 2 + i * 2) > 0.8 ? -1 : 0); for (let y = 0; y < 7; y++) for (let x = 0; x < 3; x++) if (!(y === 0 && x !== 1)) put(px + x, up + y - 1, y < 3 ? TRIM : BODY); }
  // hull: low amidships, swept up at both ends
  for (let x = -L; x <= L; x += 0.5) {
    const t = x / L, top = -8 - 16 * Math.max(0, Math.abs(t) - 0.5) ** 2 * 4, foot = 5 - 9 * t * t * t * t;
    for (let y = Math.round(top); y <= foot; y++) put(x, y, y < top + 1.5 ? EDGE : y < top + 4 ? TRIM : HULL);
  }
  // lamps, and their light on the water
  for (const [lx, ly] of [[-L + 1, -27], [L - 1, -27]]) {
    const X = x0 + Math.round((lx - ly * roll) * S), Y = y0 + lift + Math.round((ly + lx * roll) * S), f = 0.85 + 0.15 * Math.sin(time * 9 + lx), k = 1 - day * 0.8;
    for (let y = -14 * S; y <= 14 * S; y++) for (let x = -14 * S; x <= 14 * S; x++) { const q = 1 - Math.hypot(x, y) / (14 * S), i = (Y + y) * ctx.w + X + x; if (q > 0 && X + x >= 0 && X + x < ctx.w && Y + y >= 0 && Y + y < ctx.h) { const v = Math.ceil(q * q * 6) / 6; add(ctx.buf, i, (150 * v * f * k) | 0, (92 * v * f * k) | 0, (30 * v * f * k) | 0); } }
    put(lx, ly, hex('#fff1b8')); put(lx + 1, ly, hex('#ffd76a')); put(lx, ly + 1, hex('#ffd76a')); put(lx + 1, ly + 1, hex('#ffb23a'));
    for (let q = 0; q < 26 * S; q += 2) if (hash(q, Math.floor(time * 7) + lx) > 0.45) for (let x = -1; x <= 1; x++) dot(ctx, X + x * S + Math.round(Math.sin(q * 0.5 + time * 3) * 2), y0 + 8 * S + q, hex('#ffb85a'), Math.round(170 * k * (1 - q / (26 * S))));
  }
  // foam at the bow and a wake behind
  for (let q = 0; q < 90; q++) { const a = hash(q, 7), x = L - 4 - a * (L * 2 + 60), y = 4 + hash(q, 8) * 5 + (x < -L ? (-x - L) * 0.1 : 0); if (hash(q, Math.floor(time * 5)) > 0.4) put(x - ((time * 20 + q * 7) % 14), y, blend(hex('#9fb6dc'), hex('#ffe7cf'), Math.round(day * 256))); }
}
