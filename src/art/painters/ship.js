// The ship that takes people to the next island, lying along +x with its bow down the screen to the
// right. It comes in two halves so that whoever is aboard stands between them: 'ship' is the far side,
// the deck, the mast and the sail; 'ship-near' the near side of the hull and its rail.
//
// opts: stage 0 to 4 (keel and ribs, planks, deck, mast, ready), sail (the sail is set), flap 0-2,
// mark 'kind', 'cruel' or 'calm' (what is painted on the sail).
//
// Points are [u, v, h]: tiles along the hull from its middle, tiles across it, px up from the water.
import { idx } from '../palette.js';
import { createSprite, px, outline, line } from '../sprite.js';

const W = 212, H = 196, AX = 106, AY = 128;
export const HALF = 4; // half the length, tiles
export const DECK = 11; // px of the deck over the water
/** Where the giant and the mast stand, tiles from the middle. */
export const GIANT_AT = -2.0, MAST_AT = 1.5;
const D = (n) => idx('bark', n), T = (n) => idx('thatch', n), P = (n) => idx('plaster', n), INK = idx('ink', 0);
const TILE = (n) => idx('tile', n), GOLD = (n) => idx('grain', n), RED = (n) => idx('fire', n), ROPE = idx('sand', 3);

const at = (u, v, h) => [AX + (u - v) * 16, AY + (u + v) * 8 - h];
const hash = (a, b) => { let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** Half width of the hull at u, and the height of its rail: full amidships, drawn in and swept up at the ends. */
export const beam = (u) => { const t = Math.abs(u) / HALF; return t >= 1 ? 0 : 1.18 * Math.sqrt(1 - t ** (u > 0 ? 2.1 : 3.4)); };
const rail = (u) => 18 + 15 * Math.max(0, Math.abs(u) / HALF - 0.45) ** 2 * (u > 0 ? 3.2 : 2.6);

const STEP = 1 / 24;
function dot(s, u, v, h, c) { const [x, y] = at(u, v, h); px(s, Math.round(x), Math.round(y), c); }

/** One side of the hull, v = side * beam. `inner`: the face seen from inside, over the deck. */
function side(s, sign, stage, from, to, inner) {
  for (let u = -HALF; u <= HALF; u += Math.abs(u) > 2.8 ? STEP / 24 : STEP) { // finer where the hull closes in
    const v = sign * beam(u), top = rail(u), rib = Math.abs(((u + 40) % 0.8) - 0.4) < 0.05;
    for (let h = from; h <= top; h++) {
      const plank = Math.floor((top - h) / 4), seam = (top - h) % 4 >= 3;
      if (stage === 0 && !rib && h > 1) continue; // the bones
      if (stage === 1 && plank < 2 + (hash(Math.floor(u * 1.3 + 9), 3) > 0.5 ? 1 : 0) && !rib) continue; // planked from the keel up
      if (h > to(u)) continue;
      let n = inner ? 3 : u > 2.6 ? 6 : 5;
      if (seam) n -= 2;
      else if (hash(Math.floor(u * 1.7 + plank * 3.1 + 60), plank) < 0.25) n -= 1;
      if (rib && stage < 2) n = inner ? 4 : 6;
      if (h < 3) n = Math.min(n, 2); // wet
      dot(s, u, v, h, !inner && stage >= 2 && plank === 1 ? TILE(seam ? 2 : u > 2.6 ? 5 : 4) : D(Math.max(1, n)));
    }
    if (stage >= 2 && top <= to(u)) { dot(s, u, v, top + 1, T(inner ? 5 : 7)); dot(s, u, v, top, T(inner ? 3 : 5)); }
  }
}

function far(opts) {
  const { stage = 4, sail = false, flap = 0, mark = 'calm' } = opts, s = createSprite(W, H, AX, AY), any = () => 99;
  side(s, -1, stage, 0, any, true);
  // the stern board, closing the back end
  if (stage >= 1) for (let v = -0.5; v <= 0.5; v += STEP) for (let h = 0; h < rail(-HALF) - (stage === 1 ? 9 : 0); h++) dot(s, -HALF + 0.12, v * 0.9, h, D(h % 4 === 3 ? 2 : 4));
  if (stage >= 2) for (let u = -HALF + 0.1; u < HALF - 0.1; u += STEP / 2) { // deck
    const b = beam(u) - 0.05;
    for (let v = -b; v <= b; v += STEP / 2) { const board = Math.floor((v + 4) * 4); dot(s, u, v, DECK, T(Math.abs((v + 4) * 4 - board) < 0.18 ? 3 : hash(board, Math.floor(u * 0.9 + 20 + board * 0.37)) < 0.3 ? 5 : 6)); }
  } else { // the keel, seen through the bones
    for (let u = -HALF; u < HALF; u += STEP) for (let k = -1; k <= 1; k++) dot(s, u, k * 0.05, 2, D(k ? 3 : 5));
    for (let u = -3.2; u < 3.4; u += 0.8) for (let v = -beam(u); v <= beam(u); v += STEP) dot(s, u, v, 2 + 7 * (Math.abs(v) / (beam(u) || 1)) ** 2, D(4));
  }
  if (stage >= 3) {
    // cargo, then the mast
    for (const [u, v, n] of [[0.2, -0.4, 6], [0.45, 0.35, 5], [-0.2, 0.5, 4]]) crate(s, u, v, n);
    const [mx, my] = at(MAST_AT, 0, DECK), top = 112;
    for (let h = 0; h < top; h++) { const w = h < 40 ? 4 : 3; for (let k = 0; k < w; k++) px(s, mx - 2 + k, my - h, D(k === 0 ? 7 : k === w - 1 ? 3 : 5)); }
    const yard = 96;
    for (let v = -1.95; v <= 1.95; v += STEP) for (let k = 0; k < 3; k++) dot(s, MAST_AT + 0.1, v, DECK + yard + k, D(k === 2 ? 7 : k ? 5 : 3));
    for (const u of [-HALF + 0.25, HALF - 0.1]) { const [x, y] = at(u, 0, rail(u)); for (let k = 0; k < 1; k++) line(s, mx, my - top + 3, x, y, ROPE); }
    if (stage >= 4 && sail) canvas(s, yard, flap, mark);
    else for (let v = -1.7; v <= 1.7; v += STEP) for (let k = 0; k < 7; k++) { const hang = 5 + Math.round(1.6 * Math.abs(Math.sin(v * 5))); if (k <= hang) dot(s, MAST_AT + 0.2, v, DECK + yard - 1 - k, k === hang ? P(3) : P(Math.abs(Math.sin(v * 5)) < 0.3 ? 3 : 6 - (k >> 1))); } // furled
    // a pennant at the top
    for (let k = 0; k < 13; k++) for (let q = 0; q < 6 - (k >> 1); q++) px(s, mx + 2 + k, my - top + 1 + q + (k >> 2) + Math.round(Math.sin((k + flap * 4) * 0.55)), mark === 'cruel' ? RED(q ? 2 : 3) : TILE(q ? 4 : 5));
  }
  return s;
}
function crate(s, u, v, n) {
  const [x, y] = at(u, v, DECK);
  for (let q = -n; q <= n; q++) { const k = Math.abs(q) >> 1; for (let h = 0; h < n + 3; h++) px(s, x + q, y - k + (n >> 1) - h, T(h === n + 2 ? 7 : q < 0 ? (h === (n >> 1) + 1 ? 3 : 5) : h === (n >> 1) + 1 ? 2 : 3)); for (let h = 0; h < n - k * 2; h++) px(s, x + q, y - k + (n >> 1) - n - 3 - h, T(6)); }
}

/** The sail, full of wind: it bellies toward the bow. */
function canvas(s, yard, flap, mark) {
  const tall = 62, half = 1.85;
  for (let q = 0; q <= tall; q += 0.5) {
    const t = q / tall, w = half * (1 - 0.1 * Math.sin(t * Math.PI));
    for (let v = -w; v <= w; v += 1 / 34) {
      const r = v / w, belly = Math.sin(t * Math.PI * 0.86 + 0.2) * (1 - r * r) * 0.95 + (flap - 1) * 0.05 * Math.sin(t * 5 + r * 3);
      const [x, y] = at(MAST_AT + 0.25 + belly, v, DECK + yard - q);
      // light from the upper left falls on the left half; seams run down
      let c = P(r > 0.35 ? 7 : r > -0.3 ? 6 : 5);
      if (t > 0.8) c = P(r > 0 ? 5 : 4);
      if (Math.abs(((r + 1) * 3) % 1) < 0.06) c = P(4);
      if (t < 0.09 || t > 0.94) c = mark === 'cruel' ? RED(1) : TILE(4);
      const dx = r * 1.12, dy = (t - 0.48) * 2.05, d = Math.hypot(dx, dy);
      if (mark === 'cruel') { // a slit eye
        if (d < 0.5 && Math.abs(dy) < 0.3 * (1 - (dx / 0.52) ** 2)) c = Math.abs(dx) < 0.07 ? INK : RED(Math.abs(dx) < 0.22 ? 3 : 2);
      } else if (d < 0.3) c = RED(dx + dy < -0.1 ? 6 : 5); // a sun
      else if (d > 0.38 && d < 0.56 && Math.abs(((Math.atan2(dy, dx) / 6.2832) * 8 + 8.5) % 1 - 0.5) < 0.2) c = RED(5);
      px(s, Math.round(x), Math.round(y), c);
    }
  }
}

function near({ stage = 4 }) {
  const s = createSprite(W, H, AX, AY);
  side(s, 1, stage, 0, () => 99, false);
  // the stem, where both sides meet at the bow
  for (let h = 0; h < rail(HALF) + 5; h++) for (let k = 0; k < 2; k++) dot(s, HALF - 0.02 + k * 0.06 + (h > 20 ? (h - 20) * 0.012 : 0), 0, h, D(h < 3 ? 2 : k ? 4 : 7));
  if (stage >= 2) for (const u of [-2.6, -1.3, 0, 1.3]) { const [x, y] = at(u, beam(u), rail(u) - 1); for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (i * i + j * j < 12) px(s, x + i, y + 4 + j, i * i + j * j < 2 ? GOLD(5) : i * i + j * j > 7 ? D(2) : (i + j < 0) === (Math.round(u * 10) % 2 === 0) ? P(6) : TILE(4)); } // shields along the rail
  if (stage < 2) for (const u of [-2.4, 0.2, 2.4]) { const [x, y] = at(u, beam(u) + 0.25, 0); for (let h = 0; h < 26; h++) { px(s, x, y - h, D(6)); px(s, x + 1, y - h, D(3)); } for (let k = -9; k < 9; k++) px(s, x + k, y - 14 + (k >> 1), D(5)); } // staging round the bones
  return s;
}

/** The flag of a landing: a pole in a heap of stones, and the cloth on its way up. rise 0-1 in eighths; flap 0-2. */
function landingFlag({ rise = 8, flap = 0, mark = 'calm' }) {
  const s = createSprite(38, 72, 9, 67), top = Math.round(48 - rise * 5.5);
  for (const [x, y, r] of [[5, 66, 3], [12, 67, 3], [8, 68, 4]]) for (let j = -r; j <= 1; j++) for (let i = -r; i <= r; i++) if (i * i + j * j * 1.6 <= r * r) px(s, x + i, y + j, P(i + j < -1 ? 6 : i + j < 2 ? 4 : 3));
  for (let y = 3; y < 66; y++) { px(s, 8, y, D(6)); px(s, 9, y, D(3)); }
  for (let k = -1; k <= 2; k++) { px(s, 8 + k, 2, GOLD(6)); px(s, 8 + k, 1, GOLD(k < 1 ? 7 : 5)); }
  for (let x = 0; x < 25; x++) {
    const wave = Math.round(Math.sin(x * 0.42 + flap * 2.1) * (x / 25) * 2.4), slope = Math.cos(x * 0.42 + flap * 2.1);
    for (let y = 0; y < 17; y++) {
      if (x > 20 && Math.abs(y - 8) < (x - 20) * 1.6) continue; // a swallowtail
      const dx = x - 9, dy = y - 8, d = Math.hypot(dx, dy);
      let c = mark === 'cruel' ? RED(slope > 0.3 ? 3 : 2) : TILE(slope > 0.3 ? 6 : slope > -0.5 ? 5 : 4);
      if (mark === 'cruel') { if (Math.abs(dy) < 4 * (1 - (dx / 8) ** 2)) c = Math.abs(dx) < 2 ? INK : GOLD(6); } else if (d < 3.6) c = GOLD(dx + dy < 0 ? 7 : 6); else if (d > 4.6 && d < 6.6 && Math.abs(((Math.atan2(dy, dx) / 6.2832) * 8 + 8.5) % 1 - 0.5) < 0.24) c = GOLD(6);
      px(s, 10 + x, top + 2 + y + wave, c);
    }
  }
  return s;
}
/** The map to the next island, held up in both hands: a coast, a dotted way, a cross. */
function seaMap() {
  const s = createSprite(19, 13, 9, 12), rows = ['ppppppppppppppppppp', 'pwwwwwwwwwwwwwwwwwp', 'pwggwwwwwwwwwwwwwwp', 'pgGGgwwwwwwwwrwrwwp', 'pwgGgwwwwwwwwwrwwwp', 'pwwgwrwwwwwwwrwrwwp', 'pwwwwwwrwwrwwwwwwwp', 'pwwwwwwwwwwwwwwwwwp', 'pwbbwwwwwwwwwwbbwwp', 'pwwwbbwwwwwwbbwwwwp', 'pPPPPPPPPPPPPPPPPPp'];
  const key = { p: P(5), P: P(4), w: P(7), g: idx('grass', 4), G: idx('grass', 5), r: RED(3), b: idx('water', 5) };
  rows.forEach((row, y) => [...row].forEach((ch, x) => px(s, x, y + 1, key[ch])));
  return s;
}

const finish = (s) => { const o = outline(s, INK); return { ...o, ax: o.ax, ay: o.ay }; };
/** Both halves in one, for the outline round the whole of it. */
function whole(o) { const s = far(o), n = near(o); n.data.forEach((v, i) => { if (v) s.data[i] = v; }); return s; }
/** A plank on its way to the hull, turning over. f 0-3 */
function plank({ f = 0 }) {
  const s = createSprite(17, 17, 8, 8), [dx, dy] = [[7, 2], [5, -5], [1, -7], [6, 5]][f & 3];
  line(s, 8 - dx, 8 - dy, 8 + dx, 8 + dy, D(6)); line(s, 8 - dx, 9 - dy, 8 + dx, 9 + dy, D(4)); line(s, 8 - dx + 1, 8 - dy - 1, 8 + dx, 8 + dy - 1, D(7));
  return s;
}
/** A ball of snow, about knee high to a giant. */
function snowball() {
  const s = createSprite(15, 14, 7, 13);
  for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) { const d = Math.hypot(x, y); if (d > 6.3) continue; const lit = -x * 0.5 - y * 0.7; px(s, 7 + x, 7 + y, P(lit > 2.5 ? 7 : lit > -1.5 ? 6 : lit > -3.8 ? 5 : 4)); }
  for (const [x, y] of [[5, 4], [9, 7], [6, 9], [10, 4]]) px(s, x, y, P(5));
  return s;
}

export const sprites = { 'ship-whole': (o = {}) => finish(whole(o)), 'ship-plank': (o = {}) => finish(plank(o)), snowball: () => finish(snowball()), ship: (o = {}) => finish(far(o)), 'ship-near': (o = {}) => finish(near(o)), 'landing-flag': (o = {}) => finish(landingFlag(o)), 'sea-map': () => finish(seaMap()) };
export const previews = {
  ship: [{ stage: 0 }, { stage: 1 }, { stage: 2 }, { stage: 3 }, { stage: 4, sail: true, mark: 'kind' }, { stage: 4, sail: true, mark: 'cruel', flap: 2 }],
  'ship-near': [{ stage: 0 }, { stage: 1 }, { stage: 4 }],
  'ship-plank': [0, 1, 2, 3].map((f) => ({ f })),
  'landing-flag': [{ rise: 0 }, { rise: 5, flap: 1 }, {}, { mark: 'cruel', flap: 2 }],
};
