// What the troubles and the merry moments of the other village look like (src/village/needs.js), still
// pictures only: what moves is drawn by src/village/needs-draw.js.
//
//   need { kind }           9 x 9 picture for the sign: what would answer it
//   need-bubble { cruel }   the sign: the thought bubble of the town's wants, on dark paper for a cruel one
//   need-heart { cruel, big }  gold: what is in the hand is just what they need (a skull for a cruel one)
//   need-basket { v }       an empty basket, tipped over; v 1 has a mouse in it
//   need-ashes {}           a ring of stones round cold ash
//   need-ladder {}          a ladder lying in the grass
//   need-sheaf { burnt }    a stook of corn drying; what fire leaves of it
//   need-tower { fallen }   a lookout on four legs; a heap of poles
//   need-torch { f }        flame on a stick, f 0-3
//   need-swag {}            flowers and ribbon round the foot of a new statue
import { idx } from '../palette.js';
import { createSprite, line, outline, px } from '../sprite.js';
import { sprites as ui } from './ui.js';

const INK = idx('ink', 0);
const KEY = {
  k: idx('ui-ink', 1), K: idx('ui-ink', 3), w: idx('ui-parchment', 7), p: idx('ui-parchment', 5), P: idx('ui-parchment', 3),
  r: idx('fire', 2), R: idx('fire', 3), o: idx('fire', 4), y: idx('fire', 5), Y: idx('fire', 7),
  g: idx('heal', 2), G: idx('heal', 4), h: idx('heal', 6), b: idx('lightning', 1), B: idx('lightning', 2), c: idx('lightning', 4), C: idx('lightning', 7),
  s: idx('ink', 3), S: idx('ink', 5), t: idx('ink', 6), d: idx('bark', 3), D: idx('bark', 5),
};
function fromMap(rows, ax = 0, ay = 0, key = KEY) {
  const s = createSprite(Math.max(...rows.map((r) => r.length)), rows.length, ax, ay);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return s;
}
const HAND = ['..k.k.k..', '.kwkwkwk.', '.kwkwkwk.', '.kwkwkwk.', 'kkwwwwwk.', 'kwkwwwwk.', 'kwwwwwwk.', '.kwwwwk..', '..kkkk...'];
const PICTURES = {
  dry: ['....b....', '....b....', '...bBb...', '..bBBBb..', '..bCBBb..', '.bBCBBBb.', '.bBCcBBb.', '.bBBccBb.', '..bbbbb..'],
  sick: ['..ggggg..', '..gGGGg..', '..gGhGg..', 'gggGhGggg', 'gGGhhhGGg', 'gggGhGggg', '..gGhGg..', '..gGGGg..', '..ggggg..'],
  hungry: ['..p...p..', '...p...p.', '..p...p..', '...yyy...', '.yyoyoyy.', 'kkkkkkkkk', 'kDDDDDDDk', '.kDDDDDk.', '..kkkkk..'],
  cold: ['....r....', '...ror...', '..roRr...', '..royorr.', '.roywyor.', '.royYyor.', '.rryYyrr.', 'dDddDddDd', '.dDdDdDd.'],
  stone: HAND, roof: HAND,
  harvest: ['....R....', '...RoR...', '.R.oyR.R.', 'RoRoyoRoR', 'RoooyyooR', 'RoyyYYyoR', '.RoyYYyo.', '..RoyyoR.', '...RRRR..'],
  statue: ['.....YYY.', '....YYY..', '...YYY...', '..YYYYY..', '....YYY..', '...YYY...', '...YY....', '..YY.....', '..Y......'],
  tower: ['w........', '.w..sss..', '..wsSSSs.', 'w..SttSSs', '.wsSttSSs', '..sSSSSSs', 'w.ssSSSss', '.w.sssss.', '..w.sss..'],
  march: ['.yyyyyyy.', 'ykkkykkky', 'ykwkykwky', 'ykkkykkky', 'yyyykyyyy', '.yyyyyyy.', '..ykyky..', '..ykyky..', '...yyy...'],
};
const need = ({ kind = 'dry' } = {}) => fromMap(PICTURES[kind] ?? PICTURES.dry);

const DARK = new Uint8Array(256).map((_, i) => i);
for (const [from, to] of [[7, 5], [6, 3], [5, 3], [4, 2]]) DARK[idx('ui-parchment', from)] = idx('ui-ink', to);
function bubble({ cruel = false } = {}) {
  const s = ui['ui-bubble']({ slots: 1 });
  if (cruel) { for (let i = 0; i < s.data.length; i++) s.data[i] = DARK[s.data[i]]; return outline(s, idx('ui-parchment', 5), { grow: true }); }
  return s;
}

const GOLD = { k: idx('ui-ink', 0), a: idx('fire', 5), b: idx('fire', 7), d: idx('fire', 4), e: idx('ui-ink', 1) };
const HEARTS = {
  small: ['..kk.kk..', '.kaakaak.', 'kabaaaaak', 'kabaaaadk', '.kaaaadk.', '..kaadk..', '...kdk...', '....k....'],
  big: ['..kkk..kkk..', '.kaaakkaaak.', 'kabbaaaaaaak', 'kabaaaaaaaak', 'kaaaaaaaaadk', 'kaaaaaaaaadk', '.kaaaaaaadk.', '..kaaaaadk..', '...kaaadk...', '....kadk....', '.....kk.....'],
};
const SKULLS = {
  small: ['.kkkkkkk.', 'kabaaaadk', 'kaeeaeedk', 'kaeeaeedk', 'kaaaeaadk', '.kaaaadk.', '.kaeaedk.', '..kkkkk..'],
  big: ['..kkkkkkkk..', '.kabbaaaadk.', 'kabaaaaaaadk', 'kaeeeaaeeeak', 'kaeeeaaeeeak', 'kaeeeaaeeedk', 'kaaaakkaaadk', '.kaaaaaaadk.', '..kaeaeadk..', '..kaeaeadk..', '...kkkkkk...'],
};
function heart({ cruel = false, big = false } = {}) {
  const rows = (cruel ? SKULLS : HEARTS)[big ? 'big' : 'small'];
  return fromMap(rows, rows[0].length >> 1, rows.length - 1, GOLD);
}

function basket({ v = 0 } = {}) {
  const key = { a: idx('thatch', 6), b: idx('thatch', 4), c: idx('thatch', 2), k: idx('ink', 1), m: idx('ink', 5), n: idx('ink', 6), p: idx('rose', 6), e: idx('ink', 0) };
  const s = fromMap(v ? ['....bbbb......', '..bbabab......', '.babababb.....', '.bababckkcnn..', '.ababackkmmnn.', '.babababkkmmen', '..abababccmmmp', '...bbbbbcpp...']
    : ['....bbbbb...', '..bbababcc..', '.bababackkc.', '.ababackkkkc', '.babababkkkc', '..abababkkc.', '...bbbbbcc..'], 6, 6, key);
  return outline(s, INK);
}
function ashes() {
  const s = createSprite(19, 12, 9, 7), key = { s: idx('rock', 4), S: idx('rock', 6), d: idx('rock', 2), a: idx('ink', 5), A: idx('ink', 6), c: idx('ink', 2), l: idx('ink', 3) };
  ['...SsS..Ss.......', '.Ss..aAaa...SsS..', 'Ss.aAAAcaAAa..ss.', 'sd.aaclllcAaa..sd', '.dsS.aaccaa..Ssd.', '...dsSs.dsSsd....'].forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x + 1, y + 3, key[ch]); }));
  line(s, 5, 6, 13, 3, key.c); line(s, 5, 4, 14, 6, key.l);
  return outline(s, INK);
}
function ladder() {
  const s = createSprite(34, 20, 17, 11), a = idx('bark', 6), b = idx('bark', 4);
  line(s, 2, 14, 27, 2, a); line(s, 6, 17, 31, 5, b);
  for (let k = 0; k < 7; k++) { const x = 4 + k * 4, y = 13 - Math.round(k * 1.9); line(s, x, y, x + 3, y + 3, a); }
  return outline(s, INK, { grow: true });
}
function sheaf({ burnt = false } = {}) {
  const s = createSprite(17, 21, 8, 18);
  const g = burnt ? (k) => idx('ink', 1 + (k > 3 ? 2 : k > 1 ? 1 : 0)) : (k) => idx('grain', Math.min(7, k + 1));
  if (burnt) { for (const [x, h] of [[4, 3], [6, 6], [8, 4], [10, 7], [12, 3]]) for (let y = 0; y < h; y++) px(s, x, 18 - y, g(y % 5)); for (let x = 2; x < 15; x++) px(s, x, 18 + (x & 1), g(1)); return outline(s, INK); }
  for (let y = 0; y < 18; y++) { // a waist two thirds of the way up, ears spilling over it
    const u = y / 17, half = u < 0.62 ? 6.5 - u * 6 : 2.8 + (u - 0.62) * 11;
    for (let x = -Math.round(half); x <= Math.round(half); x++) px(s, 8 + x, 18 - y, g(u > 0.68 ? 5 - ((x + y) & 1) : 4 - (((x + 20) % 3) === 0 ? 2 : 0) - (x > half * 0.4 ? 1 : 0)));
  }
  for (let x = -3; x <= 3; x++) { px(s, 8 + x, 7, idx('clay', 4)); px(s, 8 + x, 8, idx('clay', 2)); }
  for (const x of [1, 4, 8, 12, 15]) px(s, x, 1 + (x % 3), g(6));
  return outline(s, INK);
}
/** The deck is 29 px up (3.6 height units: where the lookout stands). */
function tower({ fallen = false } = {}) {
  const a = idx('bark', 6), b = idx('bark', 4), c = idx('bark', 2);
  if (fallen) {
    const s = createSprite(44, 22, 21, 14);
    for (const [x0, y0, x1, y1, q] of [[3, 15, 36, 5, b], [6, 18, 40, 13, a], [9, 6, 30, 19, b], [2, 9, 24, 14, a], [20, 17, 38, 18, c], [14, 3, 22, 16, c]]) { line(s, x0, y0, x1, y1, q); line(s, x0, y0 + 1, x1, y1 + 1, c); }
    for (let k = 0; k < 9; k++) line(s, 26 + k, 6 + (k >> 1), 34 + k, 3 + (k >> 1), k & 1 ? idx('copper', 4) : idx('copper', 3));
    return outline(s, INK, { grow: true });
  }
  const s = createSprite(31, 42, 15, 37);
  const leg = (x0, y0, x1, y1, q) => { line(s, x0, y0, x1, y1, q); line(s, x0 + 1, y0, x1 + 1, y1, c); };
  leg(15, 31, 14, 10, c); // the far leg
  for (const [y, w] of [[28, 9], [19, 8]]) { line(s, 15 - w, y - 1, 15, y + 4, b); line(s, 15, y + 4, 15 + w, y - 1, c); }
  line(s, 5, 33, 14, 14, b); line(s, 25, 33, 16, 14, c);
  leg(4, 34, 7, 9, a); leg(25, 34, 22, 9, b); leg(14, 39, 14, 13, a);
  for (let k = 0; k <= 10; k++) for (let y = 0; y < 2; y++) { px(s, 15 - k, 13 - (k >> 1) + y, y ? c : a); px(s, 15 + k, 13 - (k >> 1) + y, y ? c : b); } // the edge of the deck
  for (let y = 0; y < 5; y++) for (let x = -10 + y * 2; x <= 10 - y * 2; x++) px(s, 15 + x, 8 + (y === 4 ? 4 : y + (Math.abs(x) < 8 - y * 2 ? 0 : 0)), (x + y) & 2 ? a : b);
  for (let x = -9; x <= 9; x++) for (let y = 4 + ((Math.abs(x)) >> 1); y < 13 - (Math.abs(x) >> 1); y++) px(s, 15 + x, y, ((x + 30) >> 1) & 1 ? a : b);
  return outline(s, INK);
}
function torch({ f = 0 } = {}) {
  const flames = [['..r...', '..Ro..', '.Royo.', '.oyYy.', '.RyYo.', '..oo..'], ['...r..', '..oR..', '.oyoR.', '.yYyo.', '.oYyR.', '..oo..'], ['.r....', '..oR..', '.RyoR.', '.oYyo.', '.oYyR.', '..oo..'], ['...R..', '.r.o..', '..oyR.', '.RyYo.', '.oYyo.', '..oo..']][f & 3];
  const s = fromMap([...flames, '..dd..', '..Dd..', '..Dd..', '..Dd..', '..Dd..'], 2, 10);
  return outline(s, INK, { grow: true });
}
function swag() {
  const s = createSprite(37, 15, 18, 5), cols = [idx('rose', 6), idx('fire', 6), idx('ui-parchment', 7), idx('lightning', 5)];
  for (let k = 0; k < 30; k++) {
    const a = (k / 30) * Math.PI * 2, x = Math.round(18 + Math.cos(a) * 15), y = Math.round(7 + Math.sin(a) * 5.4);
    px(s, x, y, idx('heal', 2)); px(s, x + 1, y, idx('heal', 3));
    if (k % 2 === 0) { px(s, x, y - 1, cols[(k >> 1) & 3]); px(s, x + 1, y - 1, cols[(k >> 1) & 3]); px(s, x, y, cols[(k >> 1) & 3]); }
  }
  return outline(s, INK);
}

export const sprites = { need, 'need-bubble': bubble, 'need-heart': heart, 'need-basket': basket, 'need-ashes': ashes, 'need-ladder': ladder, 'need-sheaf': sheaf, 'need-tower': tower, 'need-torch': torch, 'need-swag': swag };
export const previews = {
  need: Object.keys(PICTURES).map((kind) => ({ kind })), 'need-bubble': [{}, { cruel: true }], 'need-heart': [{}, { big: true }, { cruel: true }, { cruel: true, big: true }],
  'need-basket': [{ v: 0 }, { v: 1 }], 'need-ashes': [{}], 'need-ladder': [{}], 'need-sheaf': [{}, { burnt: true }], 'need-tower': [{}, { fallen: true }], 'need-torch': [0, 1, 2, 3].map((f) => ({ f })), 'need-swag': [{}],
};
