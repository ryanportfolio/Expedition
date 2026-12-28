// Pictures for the turns of life (src/village/signs.js draws them):
//
//   goose { f, load }   a white goose in flight, f 0-3 beats its wings; `load`: a child's bundle in its bill
//   grave { kid, n }    a small stone in the grass, with up to three flowers laid by it
//   bonfire { f }       the evening fire of a village: a bigger blaze than the campfire, f 0-3
import { idx } from '../palette.js';
import { createSprite, outline, px } from '../sprite.js';

const INK = idx('ink', 0);
function fromMap(rows, key, ax, ay) {
  const s = createSprite(Math.max(...rows.map((r) => r.length)), rows.length, ax, ay);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return s;
}

// Flying to the right: bill, long neck, round body, tail; the wing is the only part that moves.
const BODY = [
  '................ww..',
  '...............wWeoo',
  '..............wWw...',
  'w...........wWw.....',
  'wwwwwwwwwwwwWw......',
  '.sWWWWWWWWWWw.......',
  '...sssWWWWs.........',
];
const WINGS = [
  ['.....gg.........', '.....gwwg.......', '......wwwg......', '......wwwwg.....', '.......wwwww....', '.......wwwwww...'],
  ['................', '................', '...ggggwww......', '....gwwwwwww....', '......wwwwwww...', '................'],
  [],
  ['................', '................', '...ggggwww......', '....gwwwwwww....', '......wwwwwww...', '................'],
];
const DOWN = ['......swwwww....', '......swwww.....', '.....gswww......', '.....ggww.......'];
function goose({ f = 0, load = false } = {}) {
  const key = { w: idx('plaster', 7), W: idx('plaster', 6), s: idx('plaster', 4), g: idx('rock', 4), e: idx('ink', 1), o: idx('fire', 5) };
  const s = createSprite(24, 26, 9, 11);
  BODY.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y + 6, key[ch]); }));
  if (f === 2) DOWN.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y + 11, key[ch]); }));
  else WINGS[f & 3].forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y + 5, key[ch]); }));
  if (load) bundle(s, 19, 8);
  return outline(s, INK);
}
/** A cloth tied at the top with somebody small in it, hanging from (x, y). */
function bundle(s, x, y) {
  const c = idx('rose', 7), d = idx('rose', 5), e = idx('rose', 6);
  px(s, x, y, d); px(s, x, y + 1, d); px(s, x - 1, y + 1, e); px(s, x + 1, y + 1, d);
  const rows = [[-1, 1], [-2, 2], [-2, 2], [-2, 2], [-1, 1]];
  rows.forEach(([a, b], k) => { for (let i = a; i <= b; i++) px(s, x + i, y + 2 + k, i > 0 || k > 3 ? d : i === a ? c : e); });
  px(s, x, y + 4, idx('skin', 6)); px(s, x + 1, y + 4, idx('skin', 5)); px(s, x, y + 5, idx('skin', 6)); // a face
}

function grave({ kid = false, n = 0 } = {}) {
  const key = { a: idx('rock', 7), b: idx('rock', 6), c: idx('rock', 4), d: idx('rock', 3), m: idx('moss', 4), e: idx('dirt', 4), E: idx('dirt', 3), g: idx('grass', 4) };
  const rows = kid
    ? ['.......', '.......', '..abb..', '..bbc..', '.gbdcg.', '.eEEEe.', '..eee..']
    : ['..abb..', '.abbbc.', '.adddc.', '.dbbdc.', '.adddc.', 'gmbbcdg', '.eEEEEe', '..eeee.'];
  const s = outline(fromMap(rows, key, 3, rows.length - 2), INK);
  const pots = [['heart', 6], ['fire', 6], ['heart', 7]];
  for (let k = 0; k < Math.min(3, n); k++) { const x = s.ax - 3 + k * 3, y = s.ay + (k % 2); px(s, x, y, idx(...pots[k])); px(s, x + 1, y, idx(...pots[k])); px(s, x, y - 1, idx(...pots[k])); px(s, x, y + 1, idx('heal', 3)); }
  return s;
}

function bonfire({ f = 0 } = {}) {
  const s = createSprite(19, 25, 9, 20), key = { l: idx('bark', 3), L: idx('bark', 5), s: idx('rock', 4), S: idx('rock', 6), d: idx('rock', 2), r: idx('fire', 2), R: idx('fire', 3), o: idx('fire', 4), y: idx('fire', 5), w: idx('fire', 7) };
  ['...SsS..Ss.......', '.Ss.........SsS..', 'Ss.............ss', 'sd.............sd', '.dsS.........Ssd.', '...dsSs.dsSsd....'].forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x + 1, 16 + y, key[ch]); }));
  for (let k = -5; k <= 5; k++) { px(s, 9 + k, 19 + (k >> 1), key.l); px(s, 9 + k, 18 + (k >> 1), key.L); px(s, 9 + k, 19 - (k >> 1), key.l); px(s, 9 + k, 18 - (k >> 1), key.L); }
  const lean = [0, 1, 0, -1][f & 3], tall = [14, 12, 15, 13][f & 3];
  for (let y = 0; y < tall; y++) {
    const u = y / tall, half = u < 0.25 ? 3.4 + u * 6 : 4.9 * ((1 - u) / 0.75) ** 0.8, sway = Math.round(Math.sin(u * 5 + f * 1.6) * 1.3 * u + lean * u);
    for (let x = -Math.round(half); x <= Math.round(half); x++) {
      const e = Math.abs(x) / (half + 0.01) + u * 0.75;
      px(s, 9 + x + sway, 18 - y, e < 0.45 ? key.w : e < 0.85 ? key.y : e < 1.25 ? key.o : key.R);
    }
  }
  for (const [x, y] of [[[5, 5], [13, 3]], [[12, 6], [6, 2]], [[4, 3], [14, 7]], [[13, 5], [7, 1]]][f & 3]) px(s, x, y, key.y);
  return outline(s, INK);
}

export const sprites = { goose, grave, bonfire };
export const previews = {
  goose: [0, 1, 2, 3].flatMap((f) => [{ f, load: true }, { f }]), grave: [0, 1, 2, 3].flatMap((n) => [{ n }, { n, kid: true }]), bonfire: [0, 1, 2, 3].map((f) => ({ f })),
};
