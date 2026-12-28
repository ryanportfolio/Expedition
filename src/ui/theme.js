// The interface's look: cream paper, terracotta ribbons, a mixed-case pixel font and small icons.
// Everything here draws into a layer context (src/ui/layer.js): { buf, w, h, lut, blit }.
//
// Panel colours are fixed (0xAABBGGRR), not palette ramps: the paper must look the same at every
// alignment and hour. Pictures of things in the game (the giant, buildings, orbs) come from the
// sprite registry through the frame's LUT, so they change with the world.
import { FONTS } from 'pixelfx';
import { rgba } from '../render/buffer.js';

const ramp = (...hex) => Object.freeze(hex.map(rgba));
/** Paper, dark to light; the panels' body is 6 and their lit edge 7. */
export const PAPER = ramp('#6b4a35', '#93694a', '#bf9670', '#d9b88f', '#e8cfa8', '#f3e0c0', '#fbeed6', '#fffaec');
/** Brown ink, dark to light. Text uses 1 (body) and 3 (quiet). */
export const INK = ramp('#2a1512', '#43241b', '#5c3526', '#754834', '#8d5f47');
/** Four-step colours: deep, dark, body, lit. */
export const CLAY = ramp('#5a1d14', '#8a2f1a', '#b8451f', '#ee8a4a');
export const GREEN = ramp('#24502c', '#3f7d3a', '#68a648', '#a3cc6a');
export const RED = ramp('#5e1420', '#9c2430', '#cf4238', '#f0806a');
export const GOLD = ramp('#7a4a12', '#b87a1c', '#e6ac36', '#ffdc7a');
export const BLUE = ramp('#1b2c55', '#2b4a86', '#4b7fc0', '#9cc8ec');
export const TEAL = ramp('#123c40', '#1f6461', '#3f958a', '#8accb6');
const SHADE = 0x73000000; // see-through black: the soft shadow under a panel

// ---------------------------------------------------------------- pixels
export function px(c, x, y, v) { if (x >= 0 && y >= 0 && x < c.w && y < c.h) c.buf[y * c.w + x] = v; }
export function rect(c, x, y, w, h, v) {
  const x0 = Math.max(0, x), x1 = Math.min(c.w, x + w), y1 = Math.min(c.h, y + h);
  if (x1 <= x0) return;
  for (let j = Math.max(0, y); j < y1; j++) c.buf.fill(v, j * c.w + x0, j * c.w + x1);
}
/** Columns cut from each end of row j of a rounded box h tall with corner radius r. */
function inset(j, h, r) {
  const b = Math.min(j, h - 1 - j);
  if (b >= r) return 0;
  const q = r - b - 0.5;
  return Math.max(0, Math.ceil(r - 0.5 - Math.sqrt(Math.max(0, r * r - q * q))));
}
export function round(c, x, y, w, h, r, v) {
  for (let j = 0; j < h; j++) { const k = inset(j, h, r); rect(c, x + k, y + j, w - 2 * k, 1, v); }
}
export function disc(c, cx, cy, r, v) {
  for (let j = -r; j <= r; j++) { const k = Math.floor(Math.sqrt(r * r + r * 0.6 - j * j)); rect(c, cx - k, cy + j, 2 * k + 1, 1, v); }
}

// ---------------------------------------------------------------- text
// Lower case for pixelfx's "big" capitals and digits: 5 px x-height, two rows of descender.
const LOWER = {
  a: '-/-/.##./...#/.###/#..#/.###', b: '#.../#.../###./#..#/#..#/#..#/###.', c: '-/-/.##/#../#../#../.##', d: '...#/...#/.###/#..#/#..#/#..#/.###',
  e: '-/-/.##./#..#/####/#.../.###', f: '.##/#../###/#../#../#../#..', g: '-/-/.###/#..#/#..#/#..#/.###/...#/.##.', h: '#.../#.../###./#..#/#..#/#..#/#..#',
  i: '#/./#/#/#/#/#', j: '.#/../.#/.#/.#/.#/.#/.#/#.', k: '#.../#.../#..#/#.#./##../#.#./#..#', l: '#/#/#/#/#/#/#', m: '-/-/####./#.#.#/#.#.#/#.#.#/#.#.#',
  n: '-/-/###./#..#/#..#/#..#/#..#', o: '-/-/.##./#..#/#..#/#..#/.##.', p: '-/-/###./#..#/#..#/#..#/###./#.../#...', q: '-/-/.###/#..#/#..#/#..#/.###/...#/...#',
  r: '-/-/#.#/##./#../#../#..', s: '-/-/.###/#.../.##./...#/###.', t: '.#./.#./###/.#./.#./.#./.##', u: '-/-/#..#/#..#/#..#/#..#/.###', v: '-/-/#...#/#...#/.#.#./.#.#./..#..',
  w: '-/-/#...#/#.#.#/#.#.#/#.#.#/.#.#.', x: '-/-/#..#/#..#/.##./#..#/#..#', y: '-/-/#..#/#..#/#..#/#..#/.###/...#/.##.', z: '-/-/####/...#/.##./#.../####',
  ',': '-/-/-/-/-/.#/.#/#.', '.': '-/-/-/-/-/-/#', "'": '#/#', ':': '-/-/#/-/-/#', '-': '-/-/-/###', '!': '#/#/#/#/#/./#', '?': '###./...#/...#/.##./.#../..../.#..',
};
const SPACE = 3;
const GLYPHS = new Map();
const parse = (rows) => ({ w: Math.max(...rows.map((r) => r.length)), rows: rows.map((r) => Array.from(r, (v) => v === '#')) });
for (const [ch, s] of Object.entries(LOWER)) GLYPHS.set(ch, parse(s.split('/').map((r) => (r === '-' ? '' : r))));
GLYPHS.set('/', parse(['..#', '..#', '.#.', '.#.', '.#.', '#..', '#..']));
function glyph(ch) {
  let g = GLYPHS.get(ch);
  if (!g) {
    const b = FONTS.big.glyphs[ch] ?? FONTS.big.glyphs['?'];
    GLYPHS.set(ch, (g = { w: b.w, rows: b.rows.map((r) => Array.from(r, (v) => !!v)) }));
  }
  return g;
}
export const LINE = 11;
export function textWidth(s, k = 1) {
  let w = 0;
  for (const ch of String(s)) w += (ch === ' ' ? SPACE : glyph(ch).w) + 1;
  return Math.max(0, w - 1) * k;
}
/** Text with its capitals' top at y. align: 'l', 'c' or 'r' of x. shadow and outline are colours. */
export function text(c, str, x, y, color, { k = 1, align = 'l', shadow = null, outline = null } = {}) {
  const s = String(str);
  if (align !== 'l') x -= align === 'c' ? Math.round(textWidth(s, k) / 2) : textWidth(s, k);
  const pass = (ox, oy, v) => {
    let cx = x + ox;
    for (const ch of s) {
      if (ch === ' ') { cx += (SPACE + 1) * k; continue; }
      const g = glyph(ch);
      g.rows.forEach((r, j) => r.forEach((on, i) => { if (on) rect(c, cx + i * k, y + oy + j * k, k, k, v); }));
      cx += (g.w + 1) * k;
    }
  };
  if (outline != null) for (const [a, b] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) pass(a, b, outline);
  if (shadow != null) pass(0, k, shadow);
  pass(0, 0, color);
}
/** Breaks a string into lines at most `max` px wide. */
export function wrap(str, max) {
  const lines = [];
  for (const word of String(str).split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && textWidth(`${last} ${word}`) <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

// ---------------------------------------------------------------- pieces
/** A cream card: soft shadow, brown edge, lit top, and a thin inner frame when `rule`. */
export function paper(c, { x, y, w, h }, { r = 4, rule = true } = {}) {
  round(c, x + 1, y + 2, w, h, r, SHADE);
  round(c, x, y, w, h, r, INK[2]);
  round(c, x + 1, y + 1, w - 2, h - 2, r - 1, PAPER[3]);
  round(c, x + 1, y + 1, w - 2, h - 3, r - 1, PAPER[7]);
  round(c, x + 1, y + 2, w - 2, h - 4, r - 1, PAPER[6]);
  if (!rule) return;
  const f = PAPER[4];
  rect(c, x + 6, y + 3, w - 12, 1, f); rect(c, x + 6, y + h - 5, w - 12, 1, f);
  rect(c, x + 3, y + 6, 1, h - 13, f); rect(c, x + w - 4, y + 6, 1, h - 13, f);
  for (const [a, b] of [[4, 5], [5, 4]]) for (const [m, n] of [[a, b], [w - 1 - a, b], [a, h - 2 - b], [w - 1 - a, h - 2 - b]]) px(c, x + m, y + n, f);
}
/** Terracotta ribbon with a title; its top-left at (x, y), 12 px tall (k = 1). Returns its width. */
export function ribbon(c, str, x, y, { k = 1, align = 'l' } = {}) {
  const w = textWidth(str, k) + 12 * k, h = 5 + 7 * k + (k > 1 ? 4 : 0);
  if (align === 'c') x -= w >> 1;
  round(c, x, y, w, h, 3, INK[1]);
  round(c, x + 1, y + 1, w - 2, h - 2, 2, CLAY[2]);
  rect(c, x + 3, y + 1, w - 6, 1, CLAY[3]);
  text(c, str, x + 6 * k, y + 3 + (k > 1 ? 1 : 0), PAPER[7], { k, shadow: CLAY[0] });
  return w;
}
/** A push button with a centred label. */
export function button(c, { x, y, w, h }, label, hot = false) {
  round(c, x, y, w, h, 4, INK[1]);
  round(c, x + 1, y + 1, w - 2, h - 2, 3, hot ? CLAY[1] : CLAY[2]);
  rect(c, x + 4, y + 1, w - 8, 1, CLAY[3]);
  text(c, label, x + (w >> 1), y + ((h - 7) >> 1), PAPER[7], { align: 'c', shadow: CLAY[0] });
}
/** A light tile inside a card. state: 'on', 'off' (can't be used now) or 'hot' (picked or hovered). */
export function tile(c, { x, y, w, h }, state = 'on') {
  if (state === 'hot') round(c, x - 1, y - 1, w + 2, h + 2, 4, CLAY[2]);
  else round(c, x, y, w, h, 3, PAPER[3]);
  round(c, x + 1, y + 1, w - 2, h - 2, 2, state === 'off' ? PAPER[5] : PAPER[7]);
}
/** A bar: rect r is its inside; parts [[px, colour ramp], ...] fill it from the left, from `from`. */
export function bar(c, r, parts, from = 0) {
  round(c, r.x - 1, r.y - 1, r.w + 2, r.h + 2, 2, INK[2]);
  rect(c, r.x, r.y, r.w, r.h, PAPER[3]);
  rect(c, r.x, r.y, r.w, 1, PAPER[2]);
  let x = r.x + from;
  for (const [n, col] of parts) {
    if (n <= 0) continue;
    rect(c, x, r.y, n, r.h, col[2]);
    rect(c, x, r.y, n, 1, col[3]);
    if (r.h > 3) rect(c, x, r.y + r.h - 1, n, 1, col[1]);
    x += n;
  }
}
export function knob(c, x, y) { round(c, x - 3, y, 7, 11, 2, INK[1]); round(c, x - 2, y + 1, 5, 9, 1, PAPER[7]); }
export function toggle(c, x, y, on) {
  round(c, x, y, 20, 10, 4, INK[2]);
  round(c, x + 1, y + 1, 18, 8, 3, on ? GREEN[2] : PAPER[3]);
  round(c, on ? x + 11 : x + 1, y + 1, 8, 8, 3, PAPER[7]);
}
/** Part of a sprite, crop = [x, y, w, h] in the sprite, its top-left at (x, y); mask(i, j) keeps px. */
export function picture(c, s, x, y, crop = [0, 0, s.w, s.h], { mask = null, lut = c.lut, k = 1 } = {}) {
  const [a, b, w, h] = crop;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (a + i < 0 || b + j < 0 || a + i >= s.w || b + j >= s.h) continue;
    const v = s.data[(b + j) * s.w + a + i];
    if (v && (!mask || mask(i, j))) rect(c, x + i * k, y + j * k, k, k, lut[v]);
  }
}
/** Sprite s in the middle of rect r, as large as it fits by halves. Each pixel takes the commonest colour of the four it
 * stands for, and the darkest when they tie, so outlines hold. Kept per sprite: it is drawn often. */
const halves = new WeakMap();
export function halved(s) {
  let o = halves.get(s);
  if (o) return o;
  const w = s.w >> 1, h = s.h >> 1, data = new Uint8Array(w * h);
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const q = [0, 1, s.w, s.w + 1].map((d) => s.data[j * 2 * s.w + i * 2 + d]);
    const solid = q.filter((v) => v);
    if (solid.length < 2) continue;
    data[j * w + i] = solid.sort((a, b) => solid.filter((v) => v === b).length - solid.filter((v) => v === a).length || ((a - 1) & 7) - ((b - 1) & 7))[0];
    x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
  }
  o = { w, h, data, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] };
  halves.set(s, o);
  return o;
}
/** The box round what is painted in s. */
const boxes = new WeakMap();
function boxOf(s) {
  let b = boxes.get(s);
  if (!b) {
    let x0 = s.w, x1 = -1, y0 = s.h, y1 = -1;
    for (let i = 0; i < s.data.length; i++) if (s.data[i]) { const x = i % s.w, y = (i / s.w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    boxes.set(s, (b = x1 < 0 ? [0, 0, s.w, s.h] : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]));
  }
  return b;
}
export function thumb(c, s, r) {
  // small things at full size, houses at half, a wonder at a quarter
  const full = boxOf(s), o = full[2] <= r.w && full[3] <= r.h ? { ...s, box: full } : r.h > 24 && full[3] > r.h * 3 ? halved(halved(s)) : halved(s), [bx, by, bw, bh] = o.box, w = Math.min(bw, r.w), h = Math.min(bh, r.h);
  // too tall: keep the roof; too wide: keep the middle
  picture(c, o, r.x + ((r.w - w) >> 1), r.y + ((r.h - h) >> 1), [bx + ((bw - w) >> 1), by, w, h]);
}
/** The frame's LUT with every colour turned to a shade of paper: pictures of what can't be used now. */
const fadedOf = new WeakMap();
export function faded(lut) {
  let out = fadedOf.get(lut);
  if (!out) {
    out = Uint32Array.from(lut, (v) => (v ? PAPER[Math.min(4, 1 + Math.round((((v & 255) + ((v >>> 8) & 255) + ((v >>> 16) & 255)) / 765) * 4))] : 0));
    fadedOf.set(lut, out);
  }
  return out;
}

// ---------------------------------------------------------------- icons
const W = PAPER[7], SKIN = rgba('#d99f78'), WOOL = rgba('#c79b7c'), EAR = rgba('#e2a79a');
const NIGHT = ramp('#0d0f1c', '#2a3350', '#46567f');
const ICONS = {
  person: [{ k: INK[1], s: SKIN, b: BLUE[2] }, '..kkk../.ksssk./.ksssk./..kkk../.kbbbk./kbbbbbk/kbbbbbk/kkkkkkk'],
  flame: [{ k: CLAY[0], o: CLAY[3], y: GOLD[2], w: GOLD[3] }, '....k..../...kok.../..kook.../..kooyk../.kooyyok./.koyyyok./.koywyok./..kywyk../...kkk...'],
  cold: [{ k: INK[2], o: PAPER[2], y: PAPER[3], w: PAPER[4] }, '....k..../...kok.../..kook.../..kooyk../.kooyyok./.koyyyok./.koywyok./..kywyk../...kkk...'],
  bowl: [{ k: INK[1], g: GOLD[2], c: CLAY[3], d: CLAY[2] }, '..g.g../.ggggg./kkkkkkk/kcccddk/.kccdk./..kkk..'],
  moon: [{ k: BLUE[0], w: BLUE[3] }, '..kkk../.kwwk../kwwk.../kwwk.../kwwwk.k/.kwwwk./..kkk..'],
  ball: [{ k: INK[1], r: RED[2], w: W }, '..kkk../.krrwk./krrwwrk/kwwwwrk/kwrrwwk/.krrwk./..kkk..'],
  sun: [{ k: GOLD[0], y: GOLD[2], w: GOLD[3] }, '...k.../.k.y.k./..yyy../kyywyyk/..yyy../.k.y.k./...k...'],
  skull: [{ k: RED[0], w: W }, '.kkkkk./kwwwwwk/kwkwkwk/kwwwwwk/.kwkwk./.kkkkk.'],
  roof: [{ k: INK[1], r: CLAY[2], w: W, d: INK[3] }, '....kk..../...krrk.../..krrrrk../.krrrrrrk./krrrrrrrrk/.kwwwwwwk./.kwwddwwk./.kwwddwwk./.kkkkkkkk.'],
  flower: [{ k: INK[1], p: RED[3], y: GOLD[3], g: GREEN[1] }, '...kkk..../.kkpppkk../kppkykppk./kppyyyppk./kppkykppk./.kkpppkk../...kkk..../....g.g.../....gg....'],
  star: [{ k: GOLD[0], y: GOLD[2], w: GOLD[3] }, '....k..../...kyk.../kkkkykkkk/kwyyyyyyk/.kyyyyyk./..kyyyk../.kyykyyk./.kkk.kkk.'],
  heart: [{ k: RED[0], r: RED[2], w: RED[3] }, '.kk.kk./kwrkrrk/krrrrrk/krrrrrk/.krrrk./..krk../...k...'],
  broken: [{ k: RED[0], r: RED[2], w: RED[3] }, '.kk...kk./kwrk.krrk/krrk.krrk/krk.krrrk/.krk.krk./..kk.kk../...k.k...'],
  heartlet: [{ k: RED[0], r: RED[2] }, '.k.k./krkrk/krrrk/.krk./..k..'],
  skullet: [{ k: RED[0], w: PAPER[4] }, '.kkk./kwwwk/kkwkk/.kwk./.kkk.'],
  pause: [{ k: INK[2] }, 'kk.kk/kk.kk/kk.kk/kk.kk/kk.kk/kk.kk/kk.kk'],
  sound: [{ k: INK[2] }, '...k..k/..kk.k./kkkk..k/kkkk..k/kkkk..k/..kk.k./...k..k'],
  mute: [{ k: INK[2], r: RED[2] }, '...k.../..kk.r.r/kkkk.r.r/kkkk..r./kkkk.r.r/..kk.r.r/...k...'],
  close: [{ k: INK[3] }, 'k...k/.k.k./..k../.k.k./k...k'],
  right: [{ k: CLAY[2] }, 'k.../kk../kkk./kkkk/kkk./kk../k...'],
  left: [{ k: CLAY[2] }, '...k/..kk/.kkk/kkkk/.kkk/..kk/...k'],
  down: [{ k: INK[1], w: GOLD[3], y: GOLD[2] }, '.kkkkk./.kwyyk./.kwyyk./kkwyykk/kwyyyyk/.kyyyk./..kyk../...k...'],
  mouse: [{ k: INK[1], w: W, l: CLAY[3], r: W }, '..kkkkk../.kllkrrk./kllLkrrrk/klllkrrrk/kkkkkkkkk/kwwwwwwwk/kwwwwwwwk/kwwwwwwwk/.kwwwwwk./..kkkkk..'.replace('L', 'l')],
  gloveOpen: [{ k: INK[0], w: W, s: PAPER[4] }, '.......kk......./.kk.kkkwwkkk..../kwwkkwwkwwkwwk../kwwkkwwkwwkwwkkk/.kwwkwwkwwkwwkwwk/.kwwkwwkwwkwwkwwk/..kwwwwwwwwwkwwk./kkkwwwwwwwwwwwsk./kwwkwwwwwwwwwwsk./kwwwwwwwwwwwwsk../.kwwwwwwwwwwwsk../..kwwwwwwwwwsk.../..kwwwwwwwwwsk.../...kwwwwwwwsk..../....kwwwwwssk..../....kkkkkkkkk....'],
  gloveGrab: [{ k: INK[0], w: W, s: PAPER[4] }, '....kk.kk.kk...../...kwwkwwkwwkk.../...kwwwwwwwwkwk../....kwwwwwwwwwk../..kkkwwwwwwwwwk../.kwwkwwwwwwwwsk../.kwwwwwwwwwwsk.../..kwwwwwwwwwsk.../...kwwwwwwwsk..../....kwwwwwssk..../....kwwwwwssk..../....kkkkkkkkk....'],
  glovePoint: [{ k: INK[0], w: W, s: PAPER[4] }, '.kk............./kwwk............/kwwwk.........../.kwwwk........../..kwwwkkkk....../...kwwwwwwkk..../..kkwwwwwwwwk.../.kwwkwwwwwwwwk../.kwwwwwwwwwwwk../..kkwwwwwwwwsk../....kwwwwwwsk.../.....kwwwwssk.../......kkkkkk....'],
  mouseUp: [{ k: INK[1], w: W, l: W, r: W }, '..kkkkk../.kllkrrk./klllkrrrk/klllkrrrk/kkkkkkkkk/kwwwwwwwk/kwwwwwwwk/kwwwwwwwk/.kwwwwwk./..kkkkk..'],
  mouseRight: [{ k: INK[1], w: W, l: W, r: CLAY[3] }, '..kkkkk../.kllkrrk./klllkrrrk/klllkrrrk/kkkkkkkkk/kwwwwwwwk/kwwwwwwwk/kwwwwwwwk/.kwwwwwk./..kkkkk..'],
  lamb: [{ k: INK[1], w: PAPER[6], W, f: WOOL, p: EAR, y: GOLD[2] },
    '.....kkkkkkk....../...kkwwwwwwwkk..../..kwwwWWwwwwwwk.../.kwwWWwwwwwwwwwk../.kwwwwwwwwwwwwwk../kkkwwffffffffwwkkk/kpfkfffffffffffkfp/.kkfffkffffkfffkk./...ffffffffffff.../...kffffffffffk.../....kfffkkfffk..../....kffffffffk..../.....kffffffk...../..kkkwkkkkkkwkkk../.kwwwwwwwwwwwwwwk./kwwWWwwwyyywwWWwwk/kwwwwwwwyyywwwwwwk'],
  crow: [{ k: NIGHT[0], b: NIGHT[1], B: NIGHT[2], w: W, r: RED[1], y: GOLD[2], Y: GOLD[1] },
    '.....kkkkkk......../...kkbbbbbbkk....../..kbBBbbbbbbbk...../.kbBBbbbbwwwbbk..../.kbBbbbbbwrwbbkyy../.kbbbbbbbwwwbkyyyy./.kbbbbbbbbbbbkyyyyy/.kbbbbbbbbbbbkYYYy./.kbbbbbbbbbbbkkYY../..kbbbbbbbbbbk...../..kbbbbbbbbbbk...../.kbbBbbbbbbbbbk..../kbbBBBbbbbbbbbk..../kbBBbBBbbbbbbbbk.../kbbBBbBBbbbbbbbk.../kbbbBBbBbbbbbbbk.../.kbbbBbbbbbbbbk....'],
};
const MAPS = Object.fromEntries(Object.entries(ICONS).map(([n, [leg, s]]) => [n, { leg, rows: s.split('/') }]));
export const iconSize = (n) => ({ w: Math.max(...MAPS[n].rows.map((r) => r.length)), h: MAPS[n].rows.length });
/** `r`: only what lies within that many px of the icon's middle (a portrait in a round frame). */
export function icon(c, n, x, y, r = 0) {
  const { leg, rows } = MAPS[n], mx = 9, my = 9;
  rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.' && (!r || (i - mx) ** 2 + (j - my) ** 2 <= r * r + r)) px(c, x + i, y + j, leg[row[i]]); });
}
