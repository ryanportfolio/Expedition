// Sign painters: the small pictures that show how a town is doing (src/village/signs.js).
//
//   want { need }     9 x 9 picture for a thought bubble: homes, food, fun, beauty, faith
//   flag { owner, f } a flag on a pole, f 0-3 waves it; anchored at the pole's foot
//   glint { f }       a sparkle on a roof, f 0-2
//   note { v }        a note of music
//   campfire { f }    logs, stones and flames, f 0-3
//   bedroll { v }     someone's blanket on the grass
import { idx } from '../palette.js';
import { createSprite, outline, px } from '../sprite.js';

const INK = idx('ink', 0);
function fromMap(rows, key, ax, ay) {
  const s = createSprite(rows[0].length, rows.length, ax, ay);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return s;
}

const KEY = {
  k: idx('ui-ink', 1), r: idx('fire', 2), R: idx('fire', 3), o: idx('fire', 4), y: idx('fire', 5), w: idx('ui-parchment', 7), p: idx('ui-parchment', 5),
  g: idx('heal', 3), G: idx('heal', 4), b: idx('clay', 3), B: idx('clay', 5), m: idx('rose', 5), M: idx('rose', 6),
};
const WANTS = {
  homes: ['....k....', '...kRk...', '..kRRRk..', '.kRRRRRk.', 'kRRRRRRRk', '.kwwwwwk.', '.kwkkwwk.', '.kwkkwwk.', '.kkkkkkk.'],
  food: ['....y....', '.y.yoy.y.', '.oyoyoyo.', '..oyoyo..', '.y.oyo.y.', '..oyoyo..', '...oyo...', '....G....', '....G....'],
  fun: ['.wwwww...', 'wwwwwww..', 'kyyyyykk.', 'koyoyok.k', 'koyoyok.k', 'koyoyok.k', 'koyoyokk.', 'koyoyok..', '.kkkkk...'],
  beauty: ['..mm.mm..', '.mMMmMMm.', '.mMyyyMm.', '..myoym..', '.mMyyyMm.', '.mMMmMMm.', '..mmGmm..', '.gG.G.gG.', '..gGGGg..'],
  faith: ['....r....', '...ror...', '...roR...', '..royor..', '.rRoyoR..', '.roywyor.', '.RoywyoR.', '..kkkkk..', '...kbk...'],
};
const want = ({ need = 'homes' } = {}) => fromMap(WANTS[need] ?? WANTS.homes, KEY, 0, 0);

/** Cloth that ripples: the far end lags the pole by a beat. */
function flag({ owner = 'player', f = 0 } = {}) {
  const s = createSprite(12, 14, 1, 13), [ramp, b] = owner === 'rival' ? ['clay', 5] : ['creature-accent', 5];
  for (let y = 1; y < 14; y++) px(s, 1, y, idx(owner === 'rival' ? 'ui-ink' : 'bark', 3));
  px(s, 1, 0, idx(ramp, 7));
  for (let x = 0; x < 9; x++) {
    const dy = Math.round(Math.sin((x * 0.9) - (f * Math.PI) / 2) * (x / 7)), tall = x < 7 ? 5 : 5 - (x - 6) * 1;
    for (let y = 0; y < tall; y++) px(s, 2 + x, 2 + dy + y + (x < 7 ? 0 : (x - 6) >> 1), idx(ramp, b + (Math.sin(x * 0.9 - (f * Math.PI) / 2) > 0.3 ? 1 : 0) - (y === tall - 1 ? 2 : 0)));
  }
  return outline(s, INK);
}

function glint({ f = 0 } = {}) {
  const c = idx('fire', 7), d = idx('fire', 6);
  const s = createSprite(7, 7, 3, 3), r = [1, 3, 2][f] ?? 1;
  for (let k = -r; k <= r; k++) { px(s, 3 + k, 3, Math.abs(k) > 1 ? d : c); px(s, 3, 3 + k, Math.abs(k) > 1 ? d : c); }
  return s;
}

const note = ({ v = 0 } = {}) => outline(fromMap(v
  ? ['.kkkk', '.k..k', '.k..k', 'kk.kk', 'kk.kk'].map((r) => r.replaceAll('k', 'w'))
  : ['..w.', '..ww', '..w.', '.ww.', '.ww.'], KEY, 2, 4), KEY.k);

/** Flames leap a different way each frame over crossed logs in a ring of stones. */
function campfire({ f = 0 } = {}) {
  const flames = [
    ['....r....', '...ro....', '..royr...', '..oywor..', '.roywyor.', '.oywwwyo.'],
    ['.....r...', '....or...', '...royr..', '..rowyo..', '.roywyor.', '.oywwwyo.'],
    ['...r.....', '...ror...', '..ryor...', '..oywyr..', '.royywor.', '.oywwwyo.'],
    ['....r.r..', '....ro...', '...oyor..', '..rywyo..', '.rowyyor.', '.oywwwyo.'],
  ][f & 3];
  const key = { ...KEY, l: idx('bark', 3), L: idx('bark', 5), s: idx('rock', 4), S: idx('rock', 6), d: idx('rock', 2) };
  const s = createSprite(15, 14, 7, 10);
  ['...SsS.Ss......', '.Ss........Ss..', 'Ss..........ss.', '.sd...lL...sd..', '..dsS.....sd...', '....dsSsdS.....'].forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, 7 + y, key[ch]); }));
  for (let k = -4; k <= 4; k++) { px(s, 7 + k, 10 + (k >> 1), key.l); px(s, 7 + k, 9 + (k >> 1), key.L); px(s, 7 + k, 10 - (k >> 1), key.l); }
  flames.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, 3 + x, 3 + y, key[ch]); }));
  return outline(s, INK, { grow: true });
}

function bedroll({ v = 0 } = {}) {
  const [ramp, b] = [['heart', 4], ['cloth-player', 4], ['grain', 4]][v % 3];
  const key = { w: idx('plaster', 7), W: idx('plaster', 5), a: idx(ramp, b + 1), c: idx(ramp, b), d: idx(ramp, b - 2) };
  return outline(fromMap(['.ww........', 'wwWaa......', '.WaaaccC...', '...accccca.', '.....ccddaa', '.......ddd.'], key, 5, 4), INK);
}

export const sprites = { want, flag, glint, note, campfire, bedroll };
export const previews = {
  want: Object.keys(WANTS).map((need) => ({ need })),
  flag: ['player', 'rival'].flatMap((owner) => [0, 1, 2, 3].map((f) => ({ owner, f }))),
  glint: [0, 1, 2].map((f) => ({ f })), note: [{ v: 0 }, { v: 1 }], campfire: [0, 1, 2, 3].map((f) => ({ f })), bedroll: [0, 1, 2].map((v) => ({ v })),
};
