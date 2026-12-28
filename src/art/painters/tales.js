// Tale painters: the people, animals and things of the little stories (src/tales/), the scroll that
// marks one, the small pictures in their thought bubbles and the keepsakes they leave in the town.
//
// People are villagers in other clothes: the villager painter draws them and the cloth ramp is swapped,
// so they walk and lift their arms like everyone else. Pure and deterministic; light from the upper
// left; the usual dark outline. Anchors are the middle of the thing's feet.
import { idx } from '../palette.js';
import { clone, createSprite, ellipse, get, isoBox, line, mirror, outline, polygon, px, rect, sphereShade, stamp, trim } from '../sprite.js';
import { sprites as folk } from './villagers.js';

const INK = idx('ink', 0);
const WHITE = idx('plaster', 7), CREAM = idx('plaster', 6), SHADE = idx('plaster', 4);
const RED = idx('tile', 4), REDD = idx('tile', 2), GOLD = idx('fire', 5), GOLDL = idx('fire', 6), GOLDD = idx('fire', 3);
const WOOD = (s) => idx('bark', s), LEAF = (s) => idx('foliage', s), ROCK = (s) => idx('rock', s);
const finish = (s, ink = INK) => outline(trim(s), ink);

/** One row per string, top to bottom; the anchor is column ax of the last row. */
function fromMap(rows, key, ax) {
  const map = typeof rows === 'string' ? rows.split('/') : rows;
  const s = createSprite(Math.max(...map.map((r) => r.length)), map.length, ax, map.length - 1);
  map.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return s;
}

// ---- people ------------------------------------------------------------------------------------
const LOOKS = {
  farmer: { job: 'farmer', cloth: 'tile' }, mother: { job: 'breeder', cloth: 'rose' }, fisher: { job: 'idle', cloth: 'fire' },
  keeper: { job: 'idle', cloth: 'bark' }, lady: { job: 'breeder', cloth: 'heal' }, bride: { job: 'worshipper', cloth: 'plaster', up: 1 },
  groom: { job: 'idle', cloth: 'ink' }, red: { job: 'idle', cloth: 'tile' }, green: { job: 'idle', cloth: 'copper' }, violet: { job: 'breeder', cloth: 'lightning' },
  old: { job: 'idle', cloth: 'ui-parchment', white: true },
};
function person({ look = 'red', pose = 'idle', frame = 0, facing = 'se', soot = false } = {}) {
  const L = LOOKS[look] ?? LOOKS.red;
  const s = clone(folk.villager({ job: L.job, pose, frame, facing, owner: 'player' }));
  const from = idx('cloth-player', 0), to = idx(soot ? 'ink' : L.cloth, 0);
  for (let i = 0; i < s.data.length; i++) {
    const v = s.data[i];
    if (v >= from && v < from + 8) s.data[i] = to + Math.min(7, v - from + (soot ? -1 : L.up ?? 0));
    else if (L.white && i < s.w * 5 && (v === idx('ui-ink', 3) || v === idx('ui-ink', 4))) s.data[i] = CREAM;
    else if (soot && v === idx('skin', 5)) s.data[i] = idx('skin', 2);
  }
  return s;
}

const KID = { h: idx('fire', 3), H: idx('fire', 2), s: idx('skin', 6), z: idx('skin', 4), R: idx('fire', 6), r: idx('fire', 5), n: idx('ui-ink', 3), t: idx('water', 6), k: idx('ink', 1) };
const KIDS = {
  idle: ['hhhh./Hhss./Hhsz./.RRr./sRRrs/.n.n.'],
  walk: ['hhhh./Hhss./Hhsz./.RRr./.RRs./n..n.', 'hhhh./Hhss./Hhsz./.RRr./.sRr./.nn..'],
  cheer: ['hhhh.s/Hhss.s/shszs./.RRr../.RRr../.n.n..', 'hhhh../Hhss../Hhsz../sRRrs./.RRr../n..n..'],
  cry: ['....../hhhh../Hhss../Hsszt./.RRs../.RRnnn', '....../hhhh../Hhsst./Hssz../.RRs.t/.RRnnn'],
};
function child({ pose = 'idle', frame = 0, facing = 'se' } = {}) {
  const set = KIDS[pose] ?? KIDS.idle, s = finish(fromMap(set[frame % set.length], KID, 2));
  return facing.endsWith('w') ? mirror(s) : s;
}

// ---- animals -----------------------------------------------------------------------------------
const BEAST = {
  W: WHITE, w: CREAM, d: SHADE, k: idx('ink', 1), K: idx('ink', 2), e: WHITE, o: idx('fire', 5), O: idx('fire', 4), g: GOLD, G: GOLDL, b: GOLDD,
};
const SHEEP = [
  ['...wWWWWw..../..wWWWWWWwKK./.wWWWWWWWwKeK/.wWWWWWWwwKKK/.dwWWWWwwd.K./..ddwwwwdd.../..k.k..k.k..', '...wWWWWw..../..wWWWWWWwKK./.wWWWWWWWwKeK/.wWWWWWWwwKKK/.dwWWWWwwd.K./..ddwwwwdd.../...kk..kk...'],
  ['...wWWWWw..../..wWWWWWWwKK./.wWWWWWWWwKeK/.wWWWWWWwwKKK/kdwWWWWwwdkK./.kddwwwwddk../k.........k.'],
];
function sheep({ pose = 'idle', frame = 0, facing = 'se', soot = false, gold = false } = {}) {
  const set = pose === 'fly' ? SHEEP[1] : SHEEP[0];
  const key = gold ? { ...BEAST, W: GOLDL, w: GOLD, d: GOLDD, K: GOLDD, k: GOLDD, e: GOLDL } : soot ? { ...BEAST, W: idx('ink', 3), w: idx('ink', 2), d: idx('ink', 1) } : BEAST;
  const s = finish(fromMap(set[pose === 'walk' ? frame % 2 : 0], key, 5));
  return facing.endsWith('w') ? mirror(s) : s;
}
const GOOSE = {
  idle: ['........ww../........wkoo/........ww../........ww../d.wwwwwWw../wwWWWWWWw../.dwWWWWw.../..dwwww..../...o..o....'],
  walk: ['........ww../........wkoo/........ww../........ww../d.wwwwwWw../wwWWWWWWw../.dwWWWWw.../..dwwww..../...o...o...', '........ww../........wkoo/........ww../........ww../d.wwwwwWw../wwWWWWWWw../.dwWWWWw.../..dwwww..../....oo.....'],
  honk: ['WW.........../.WWw......oo./..WWww..wwko../d.wWWwwwww.oo./wwWWWWWWw..../.dwWWWWw...../..dwwww....../..o....o.....', '............../..........oo./W.....wwwko../WWwwwwwww.oo./wwWWWWWWw..../.dwWWWWw...../..dwwww....../....oo.......'],
};
function goose({ pose = 'idle', frame = 0, facing = 'se', soot = false } = {}) {
  const set = GOOSE[pose] ?? GOOSE.idle;
  const s = finish(fromMap(set[frame % set.length], soot ? { ...BEAST, W: idx('ink', 4), w: idx('ink', 3), d: idx('ink', 2) } : BEAST, 5));
  return facing.endsWith('w') ? mirror(s) : s;
}

// ---- things ------------------------------------------------------------------------------------
/** The scroll that marks a tale: rolled at both ends, a red seal. */
function scroll() {
  return finish(fromMap([
    '.666666666.', '64444444443', '.555555555.', '..7777777..', '..7k7kk77..', '..7777777..', '..7kk7k77..', '..7777777..', '..77kk777..', '..7777rr7..',
    '..6666rR6..', '.666666666.', '64444444443', '.555555555.',
  ], { 7: idx('ui-parchment', 7), 6: idx('ui-parchment', 6), 5: idx('ui-parchment', 4), 4: idx('ui-parchment', 5), 3: idx('ui-parchment', 3), k: idx('ui-ink', 4), r: RED, R: REDD }, 5));
}

/** A pole with a pennant: the mark a throw has to pass. */
function flag({ frame = 0 } = {}) {
  const s = createSprite(17, 26, 3, 25);
  rect(s, 3, 1, 1, 25, WOOD(6)); rect(s, 4, 2, 1, 24, WOOD(3)); px(s, 3, 0, GOLD);
  const wave = [[0, 0, 1, 1, 1, 0, 0, 1, 1, 0], [0, 1, 1, 0, 0, 1, 1, 1, 0, 0]][frame % 2];
  for (let i = 0; i < 10; i++) { const h = 8 - Math.floor(i * 0.7); rect(s, 5 + i, 2 + wave[i] + Math.floor(i * 0.35), 1, h, idx('tile', i % 4 === 3 ? 3 : 4)); px(s, 5 + i, 2 + wave[i] + Math.floor(i * 0.35), idx('tile', 5)); }
  return finish(s);
}

/** A standing stone of the skittle alley; fallen it lies to the right or left. */
function pin({ down = false, side = 0, v = 0 } = {}) {
  const s = createSprite(9, 17, 4, 16);
  const w = [2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4];
  w.forEach((n, y) => { const l = 4 - (n >> 1) - (y > 8 ? 0 : v % 2); rect(s, l, y + 1, n + 1, 1, ROCK(5)); px(s, l, y + 1, ROCK(7)); px(s, l + n, y + 1, ROCK(3)); });
  rect(s, 3 - (v % 2), 5, 4, 1, idx('tile', 4)); // a painted band
  px(s, 3, 14, idx('moss', 4)); px(s, 4, 15, idx('moss', 5)); px(s, 2 + (v % 3), 11, ROCK(4));
  if (!down) return finish(s);
  const f = createSprite(17, 9, 8, 7);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const c = get(s, x, y); if (c) px(f, side ? y : 16 - y, x, c); }
  return finish(f);
}
/** The round stone that is thrown at them, and the big one that rolls at the hut. `turn` 0-7. */
function ball({ r = 5, turn = 0 } = {}) {
  const s = createSprite(2 * r + 1, 2 * r + 1, r, 2 * r - Math.floor(r / 3));
  ellipse(s, r, r, r - 0.9, r - 0.9, ROCK(4));
  sphereShade(s, 'rock', { lo: 2, hi: 7 });
  for (let k = 0; k < (r > 8 ? 9 : 4); k++) {
    // marks that go over the top as it rolls
    const a = (turn / 8) * Math.PI * 2 + k * 2.4, d = r * (0.25 + 0.6 * ((k * 0.37) % 1));
    const x = Math.round(r + Math.cos(a) * d), y = Math.round(r + Math.sin(a) * d);
    if (!get(s, x, y)) continue;
    px(s, x, y, ROCK(2)); if (get(s, x + 1, y)) px(s, x + 1, y, r > 8 ? ROCK(2) : ROCK(3)); if (r > 8 && get(s, x, y + 1)) px(s, x, y + 1, k % 3 ? ROCK(3) : idx('moss', 4));
  }
  return finish(s);
}

const DIGITS = ['###/#.#/#.#/#.#/###', '.#./##./.#./.#./###', '###/..#/###/#../###', '###/..#/.##/..#/###', '#.#/#.#/###/..#/..#', '###/#../###/..#/###', '###/#../###/#.#/###', '###/..#/.#./.#./.#.', '###/#.#/###/#.#/###', '###/#.#/###/..#/###'];
/** The alley's board: how many fell last, and the best with a gold star. */
function board({ now = 0, best = 0 } = {}) {
  const s = createSprite(27, 25, 13, 24);
  rect(s, 5, 12, 2, 13, WOOD(4)); rect(s, 20, 12, 2, 13, WOOD(3));
  rect(s, 0, 0, 27, 15, idx('dirt', 4)); rect(s, 0, 0, 27, 1, idx('dirt', 6)); rect(s, 0, 14, 27, 1, idx('dirt', 2)); rect(s, 1, 1, 25, 13, WOOD(1));
  const digit = (n, x, y, c, k = 1) => DIGITS[n % 10].split('/').forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') rect(s, x + i * k, y + j * k, k, k, c); }));
  digit(now, 4, 3, WHITE, 2);
  digit(best, 20, 7, GOLDL);
  for (const [x, y] of [[21, 2], [20, 3], [21, 3], [22, 3], [21, 4], [20, 5], [22, 5]]) px(s, x, y, GOLD);
  rect(s, 14, 3, 1, 9, WOOD(4));
  return finish(s);
}

/** A little fishing boat. `sink` rows are under water; `crew` 0-2 waves (frame); `state` 'wreck' is broken. */
function boat({ sink = 0, crew = 0, frame = 0, state = 'sail' } = {}) {
  const s = createSprite(40, 40, 20, 37), wreck = state === 'wreck';
  // sail and mast
  if (!wreck) {
    rect(s, 20, 5, 2, 24, WOOD(5)); rect(s, 21, 5, 1, 24, WOOD(3));
    polygon(s, [[23, 6], [34, 23], [23, 25]], idx('plaster', 6)); polygon(s, [[23, 16], [30, 17], [34, 23], [23, 25]], idx('plaster', 5));
    rect(s, 25, 17, 3, 3, RED); polygon(s, [[18, 8], [18, 24], [9, 24]], idx('plaster', 5));
  } else { line(s, 20, 28, 28, 14, WOOD(4)); line(s, 21, 28, 29, 14, WOOD(3)); polygon(s, [[28, 14], [36, 22], [27, 22]], idx('plaster', 4)); }
  // crew, behind the side of the hull
  for (let i = 0; i < crew; i++) {
    const p = person({ look: i ? 'green' : 'fisher', pose: 'carry', frame: 1 + 2 * ((frame + i) % 2), facing: i ? 'sw' : 'se' });
    stamp(s, p, (i ? 28 : 12) - (p.w >> 1), 31 - p.h - ((frame + i) % 2));
  }
  // hull: a curved side of planks
  for (let y = 0; y < 10; y++) {
    const cut = Math.round((y * y) / 11), l = 3 + cut, w = 34 - 2 * cut, c = y < 2 ? idx('tile', 4) : y % 3 === 1 ? idx('dirt', 3) : idx('dirt', 4);
    rect(s, l, 28 + y, w, 1, c); px(s, l, 28 + y, idx('dirt', 6)); rect(s, l + w - 5, 28 + y, 5, 1, idx('dirt', 2));
  }
  rect(s, 3, 28, 34, 1, idx('tile', 6)); px(s, 2, 27, idx('tile', 5)); px(s, 37, 27, idx('tile', 3)); px(s, 1, 26, idx('tile', 5)); px(s, 38, 26, idx('tile', 3));
  if (wreck) for (const [x, y] of [[13, 30], [14, 31], [13, 32], [14, 33], [15, 34], [15, 31], [24, 29], [25, 30], [24, 31]]) px(s, x, y, INK);
  if (!sink) return finish(s);
  const cut = createSprite(40, 38 - sink, 20, 37 - sink);
  cut.data.set(s.data.subarray(0, 40 * (38 - sink)));
  const o = finish(cut);
  // foam along the waterline
  for (let x = 1; x < o.w - 1; x++) if (get(o, x, o.h - 2) && get(o, x, o.h - 2) !== INK) px(o, x, o.h - 1, idx('water', (x + frame * 2) % 5 < 3 ? 7 : 6));
  return o;
}

/** The old man's hut: one room, a thatch far too big for it, smoke hole and a crooked door. */
function hut({ state = 'fine' } = {}) {
  const s = createSprite(60, 60, 30, 46);
  const T = (n) => idx('thatch', n), P = (n) => idx('plaster', n);
  if (state === 'flat') {
    for (const [x, y, w, c] of [[-20, -3, 40, T(3)], [-17, -5, 33, T(4)], [-12, -7, 22, T(5)], [-16, -1, 34, T(2)], [-9, 1, 20, P(4)]]) rect(s, 30 + x, 46 + y, w, 2, c);
    for (const [a, b, c, d] of [[-22, 0, -10, -6], [18, 1, 9, -8], [-4, 2, 6, -4], [12, 3, 22, 0]]) line(s, 30 + a, 46 + b, 30 + c, 46 + d, WOOD(5));
    rect(s, 38, 27, 5, 14, idx('stone', 4)); rect(s, 38, 27, 2, 14, idx('stone', 5)); rect(s, 37, 26, 7, 2, idx('stone', 6)); // only the chimney stands
    return finish(s);
  }
  isoBox(s, 30, 24, 10, 10, 13, { top: P(3), left: P(6), right: P(4) });
  for (const k of [0, 10, 19]) { line(s, 11 + k, 35 + (k >> 1), 11 + k, 46 + (k >> 1), WOOD(3)); line(s, 48 - k, 35 + (k >> 1), 48 - k, 46 + (k >> 1), WOOD(2)); }
  // door in the lit wall, a window in the other
  polygon(s, [[16, 40], [23, 43], [23, 54], [16, 50]], WOOD(2)); polygon(s, [[17, 41], [22, 43], [22, 53], [17, 50]], idx('tile', 3)); px(s, 21, 48, GOLD);
  polygon(s, [[37, 42], [43, 39], [43, 44], [37, 47]], WOOD(2)); polygon(s, [[38, 42], [42, 40], [42, 43], [38, 45]], idx('glass', 5));
  // roof: two faces of straw in courses, hanging well over the walls
  const roof = createSprite(60, 60);
  polygon(roof, [[30, 8], [3, 35], [30, 49]], T(5)); polygon(roof, [[30, 8], [30, 49], [57, 35]], T(3));
  for (let y = 8; y < 50; y++) for (let x = 0; x < 60; x++) {
    if (!get(roof, x, y)) continue;
    const lit = x < 30, course = y - Math.floor((30 - Math.abs(x - 30)) / 2); // rows that run along the eaves
    const edge = !get(roof, x, y + 3) || !get(roof, x, y + 1);
    px(s, x, y, T((lit ? 5 : 3) + (edge ? -1 : ((course % 6) + 6) % 6 === 0 ? -1 : (x * 7 + y * 3) % 11 === 0 ? 1 : 0) + (x === 29 ? 1 : 0)));
  }
  rect(s, 37, 8, 4, 10, idx('stone', 4)); rect(s, 37, 8, 1, 10, idx('stone', 6)); rect(s, 36, 7, 6, 2, idx('stone', 5));
  return finish(s);
}

/** Wedding arch. state: 'plain', 'bloom' (covered in flowers) or 'burnt'. */
function arch({ state = 'plain' } = {}) {
  const s = createSprite(36, 36, 18, 34), burnt = state === 'burnt';
  const c = burnt ? (n) => idx('ink', Math.max(1, n - 2)) : (n) => WOOD(n);
  for (const x of [5, 29]) { rect(s, x, 13, 3, 22, c(5)); rect(s, x + 2, 13, 1, 22, c(3)); }
  for (let a = 0; a <= 60; a++) {
    const t = Math.PI * (a / 60), x = 18 - Math.cos(t) * 12, y = 14 - Math.sin(t) * 11;
    rect(s, Math.round(x) - 1, Math.round(y) - 1, 3, 3, burnt ? idx('ink', a % 7 ? 2 : 3) : LEAF(a % 5 < 3 ? 4 : 3));
  }
  if (burnt) { for (const [x, y] of [[8, 9], [18, 3], [27, 8], [6, 20]]) px(s, x, y, idx('fire', 4)); return finish(s); }
  const n = state === 'bloom' ? 26 : 8, hues = [idx('rose', 7), idx('rose', 5), WHITE, GOLDL];
  for (let i = 0; i < n; i++) {
    const t = Math.PI * ((i + 0.5) / n), side = i % 2;
    const x = Math.round(18 - Math.cos(t) * (12 + side)), y = Math.round(14 - Math.sin(t) * (11 + side));
    rect(s, x - 1, y - 1, 2, 2, hues[i % 4]);
    if (state === 'bloom' && i % 3 === 0) px(s, x, y + 2, LEAF(5));
  }
  if (state === 'bloom') for (const x of [4, 28]) for (let y = 15; y < 33; y += 3) { rect(s, x + (y % 2) * 2, y, 2, 2, hues[(y + x) % 4]); px(s, x + 1, y + 2, LEAF(4)); }
  return finish(s);
}
/** A cloth on the ground with food on it, or the wedding table with its cake. */
function table({ kind = 'cake', eaten = false } = {}) {
  if (kind === 'picnic') {
    const s = createSprite(34, 18, 17, 9);
    for (let y = 0; y < 18; y++) for (let x = 0; x < 34; x++) if (Math.abs(x - 16.5) / 2 + Math.abs(y - 8.5) <= 8.6) px(s, x, y, (Math.floor((x + 2 * y) / 7) + Math.floor((x - 2 * y + 42) / 7)) % 2 ? WHITE : RED);
    if (!eaten) { rect(s, 13, 6, 5, 3, GOLD); rect(s, 13, 6, 5, 1, GOLDL); rect(s, 19, 8, 3, 3, idx('heal', 4)); px(s, 19, 8, idx('heal', 6)); rect(s, 15, 11, 4, 2, idx('dirt', 5)); }
    else for (const [x, y] of [[13, 7], [19, 9], [16, 12], [22, 7]]) px(s, x, y, GOLDD);
    return finish(s, idx('tile', 1));
  }
  const s = createSprite(20, 24, 10, 22);
  isoBox(s, 10, 9, 4, 4, 6, { top: WHITE, left: CREAM, right: SHADE });
  for (const [y, r] of [[11, 4], [7, 3], [4, 2]]) { rect(s, 10 - r, y - 2, 2 * r + 1, 4, WHITE); rect(s, 10 + r - 1, y - 2, 2, 4, CREAM); rect(s, 10 - r, y, 2 * r + 1, 1, idx('rose', 6)); }
  px(s, 9, 1, RED); px(s, 11, 1, RED); px(s, 10, 2, RED);
  return finish(s);
}

/** The giant's friend, built up from rocks: `n` 0-3 stones; hair: a tree stuck on top; ghost: only the dotted shape of what is missing. */
function friend({ n = 3, hair = false, ghost = false, rubble = false } = {}) {
  const s = createSprite(44, 60, 22, 57);
  if (rubble) {
    for (const [x, y, r] of [[13, 51, 6], [30, 52, 5], [22, 48, 5], [23, 54, 4], [36, 55, 3]]) { const t = createSprite(44, 60); ellipse(t, x, y, r, r * 0.8, ROCK(4)); sphereShade(t, 'rock', { lo: 2, hi: 6 }); stamp(s, outline(t, INK, { grow: false }), 0, 0); }
    rect(s, 21, 47, 1, 2, INK); rect(s, 24, 47, 1, 2, INK); line(s, 21, 51, 24, 51, INK);
    return trim(s);
  }
  const parts = [[22, 47, 13, 10], [22, 32, 10, 9], [22, 19, 7.5, 7]];
  const blob = ([x, y, rx, ry]) => {
    const t = createSprite(44, 60);
    ellipse(t, x, y, rx, ry, ROCK(4)); sphereShade(t, 'rock', { lo: 2, hi: 7 });
    return t;
  };
  if (ghost) {
    parts.forEach((p, i) => {
      if (i < n) return;
      const o = outline(blob(p), 1, { grow: false }), b = blob(p);
      for (let y = 0; y < 60; y++) for (let x = 0; x < 44; x++) if (get(o, x, y) && !get(b, x, y) && (x + y) % 3) px(s, x, y, idx('hand-glow', i === n ? 7 : 5));
    });
    return s;
  }
  if (hair) n = 3; // the tree went in as a head: it gets a face too
  for (let i = 0; i < Math.min(n, 3); i++) {
    const t = blob(parts[i]);
    if (i === 0) { ellipse(t, 13, 54, 4, 3, ROCK(4)); ellipse(t, 31, 54, 4, 3, ROCK(3)); }
    if (i === 1) { for (const [x, y] of [[18, 30], [26, 30]]) px(t, x, y, idx('moss', 4)); ellipse(t, 10, 33, 3, 5, ROCK(5)); ellipse(t, 34, 33, 3, 5, ROCK(3)); rect(t, 20, 30, 4, 3, idx('creature-accent', 5)); rect(t, 21, 31, 2, 1, idx('creature-accent', 7)); }
    if (i === 2) { rect(t, 19, 17, 2, 3, idx('creature-accent', 6)); rect(t, 25, 17, 2, 3, idx('creature-accent', 6)); for (const [x, y] of [[19, 22], [20, 23], [21, 24], [22, 24], [23, 24], [24, 23], [25, 22]]) px(t, x, y, INK); }
    stamp(s, outline(t, INK, { grow: false }), 0, 0);
  }
  if (hair) {
    const t = createSprite(44, 60);
    for (const [x, y, r] of [[16, 11, 4], [22, 8, 5], [28, 11, 4]]) ellipse(t, x, y, r, r - 1, LEAF(4));
    sphereShade(t, 'foliage', { lo: 2, hi: 6 });
    stamp(s, outline(t, INK, { grow: false }), 0, 0);
  }
  return s;
}

/** Footprints: a ghost trail to follow. */
function prints({ axis = 0 } = {}) {
  const s = createSprite(14, 10, 7, 5), c = idx('fire', 6);
  // a left and a right foot, one ahead of the other along the way walked
  const [a, b] = [[[2, 1], [8, 6]], [[8, 1], [2, 6]], [[3, 1], [8, 5]]][axis % 3];
  for (const [x, y] of [a, b]) { rect(s, x, y + 1, 3, 1, c); rect(s, x + (axis === 1 ? 1 : 0), y, 2, 1, c); px(s, x + 1, y + 2, idx('fire', 5)); }
  return outline(s, idx('ink', 1), { grow: false });
}

// ---- keepsakes ---------------------------------------------------------------------------------
function onPole(top, dy = 0) {
  const s = createSprite(24, 44, 12, 42);
  isoBox(s, 12, 34, 3, 3, 3, { top: idx('stone', 6), left: idx('stone', 5), right: idx('stone', 3) });
  rect(s, 11, 16, 2, 22, WOOD(5)); rect(s, 12, 16, 1, 22, WOOD(3));
  const body = finish(s);
  const out = createSprite(28, 48, 14, 45);
  stamp(out, body, 14 - body.ax, 45 - body.ay);
  stamp(out, top, 14 - (top.w >> 1), 21 - top.h + dy);
  return trim(out);
}
function goldFarmer() {
  const s = clone(folk.villager({ job: 'idle', pose: 'flee', frame: 1, facing: 'se', owner: 'player' }));
  for (let i = 0; i < s.data.length; i++) if (s.data[i] && s.data[i] !== INK) s.data[i] = idx('fire', 3 + Math.min(3, ((s.data[i] - 1) & 7) >> 1));
  return s;
}
const HAND = { h: idx('hand-glow', 6), H: idx('hand-glow', 7), d: idx('hand-glow', 4) };
/** A wooden board a child has painted: the big hand and a small flyer, or the hand crossed out. */
function painting({ bad = false } = {}) {
  const s = createSprite(28, 34, 14, 32);
  rect(s, 7, 18, 2, 15, WOOD(4)); rect(s, 20, 18, 2, 15, WOOD(3));
  rect(s, 0, 0, 28, 21, idx('dirt', 5)); rect(s, 1, 1, 26, 19, bad ? idx('ui-parchment', 5) : idx('water', 6)); rect(s, 0, 20, 28, 1, idx('dirt', 3));
  if (!bad) { rect(s, 1, 16, 26, 4, idx('foliage', 5)); rect(s, 21, 3, 3, 3, GOLDL); }
  stamp(s, fromMap('.h.h.h./.h.h.h.h/.HhHhHhh/.HHHHHhh/hHHHHhh./hhHHhhd./.hhhhd..', HAND, 3), 5, bad ? 7 : 3);
  if (bad) for (let i = 0; i < 13; i++) { rect(s, 3 + i, 4 + i, 2, 1, RED); rect(s, 15 - i, 4 + i, 2, 1, RED); }
  stamp(s, fromMap(KIDS.idle[0], KID, 2), 18, bad ? 12 : 9);
  return finish(s);
}
function feather() {
  return onPole(finish(fromMap('....WW/...WWw/..WWkw/.WWkww/.Wkww./wkww../k...../', { W: WHITE, w: CREAM, k: SHADE }, 2)), 3);
}
function toy() { // a small stone giant with a child-made face
  return finish(fromMap('..5554../..5k5k4./..55544./.6555443/65455434/6.5554.3/..54.43./..55.43./.555.443', { 6: ROCK(6), 5: ROCK(5), 4: ROCK(4), 3: ROCK(3), k: idx('creature-accent', 7) }, 4));
}
const KEEP = {
  sheep: () => onPole(sheep({ gold: true })), farmer: () => onPole(goldFarmer()), painting: () => painting(), beware: () => painting({ bad: true }), feather, toy,
};
const keep = ({ what = 'sheep' } = {}) => (KEEP[what] ?? KEEP.sheep)();

// ---- small pictures for the bubbles --------------------------------------------------------------
const PIC = {
  q: ['.kkk./kk.kk/...kk/..kk./..k../...../..k..', { k: idx('ui-ink', 2) }],
  bang: ['rr/rr/rr/rr/rr/../rr', { r: RED }],
  heart: ['.rr.rr./rRrrrrr/rrrrrrr/.rrrrr./..rrr../...r...', { r: RED, R: idx('tile', 6) }],
  no: ['rr....rr/rrr..rrr/.rrrrrr./..rrrr../..rrrr../.rrrrrr./rrr..rrr/rr....rr', { r: RED }],
  to: ['...k../...kk./kkkkkk/...kk./...k..', { k: idx('ui-ink', 3) }],
  up: ['..kkk..../.k...k.../k.....k../k.....k../k...kkkkk/.....kkk./......k..', { k: idx('ui-ink', 3) }],
  beach: ['......LLL.LL../.....L.LLL.L../....L..LWL..L./.......W....../.......W....../......WW....../ssssssWWsssss./sssssssssssssb/dddssssssssbbb/bbbbddddbbbbbb', { L: LEAF(4), W: WOOD(4), s: idx('sand', 6), d: idx('sand', 5), b: idx('water', 4) }],
  boat: ['.....m...../.....mw..../.....mww.../.....mwww../.....m...../rrrrrrrrrrr/.ddddddddd./..ddddddd..', { m: WOOD(3), w: idx('plaster', 5), r: RED, d: idx('dirt', 3) }],
  giant: ['...5554.../...5k5k.../...5554.../.65555443./6555aa5443/65.5aa4.43/65.5554.43/...54.43../..555.443.', { 6: ROCK(6), 5: ROCK(5), 4: ROCK(3), 3: ROCK(2), k: GOLD, a: GOLD }],
  flag: ['krrr..../krrrrrr./krrrrrrr/krrrrr../kr....../k......./k......./k.......', { k: WOOD(2), r: RED }],
  home: ['....r..../...rrr.../..rrrrr../.rrrrrrr./rrrrrrrrr/.wwwwwww./.wwkkwww./.wwkkwww.', { r: RED, w: idx('plaster', 5), k: WOOD(2) }],
};
const pic = ({ what = 'q' } = {}) => { const [m, k] = PIC[what] ?? PIC.q; const s = fromMap(m, k, 0); return outline(s, idx('ui-parchment', 5)); };

export const sprites = {
  'tale-person': person, 'tale-child': child, 'tale-sheep': sheep, 'tale-goose': goose, 'tale-scroll': scroll, 'tale-flag': flag, 'tale-pin': pin,
  'tale-ball': ball, 'tale-board': board, 'tale-boat': boat, 'tale-hut': hut, 'tale-arch': arch, 'tale-table': table, 'tale-friend': friend,
  'tale-prints': prints, 'tale-keep': keep, 'tale-pic': pic,
};

export const previews = {
  'tale-person': [...Object.keys(LOOKS).map((look) => ({ look })), { look: 'bride', pose: 'carry', frame: 1 }, { look: 'old', pose: 'walk', facing: 'sw' }, { look: 'groom', soot: true }],
  'tale-child': Object.keys(KIDS).flatMap((pose) => KIDS[pose].map((_, frame) => ({ pose, frame }))),
  'tale-sheep': [{}, { pose: 'walk', frame: 1 }, { pose: 'fly' }, { soot: true }, { gold: true }, { facing: 'sw' }],
  'tale-goose': [{}, { pose: 'walk', frame: 1 }, { pose: 'honk' }, { pose: 'honk', frame: 1 }, { soot: true }],
  'tale-scroll': [{}], 'tale-flag': [{ frame: 0 }, { frame: 1 }], 'tale-pin': [{}, { v: 1 }, { v: 2 }, { down: true }, { down: true, side: 1 }],
  'tale-ball': [{ r: 5 }, { r: 5, turn: 3 }, { r: 13 }, { r: 13, turn: 2 }], 'tale-board': [{ now: 7, best: 9 }],
  'tale-boat': [{}, { crew: 2 }, { crew: 2, frame: 1, sink: 4 }, { crew: 2, sink: 9 }, { state: 'wreck' }], 'tale-hut': [{}, { state: 'flat' }],
  'tale-arch': [{}, { state: 'bloom' }, { state: 'burnt' }], 'tale-table': [{}, { kind: 'picnic' }, { kind: 'picnic', eaten: true }],
  'tale-friend': [{ n: 0, ghost: true }, { n: 1 }, { n: 1, ghost: true }, { n: 2 }, { n: 3 }, { n: 2, hair: true }, { n: 3, hair: true }, { rubble: true }],
  'tale-prints': [{ axis: 0 }, { axis: 1 }, { axis: 2 }], 'tale-keep': Object.keys(KEEP).map((what) => ({ what })), 'tale-pic': Object.keys(PIC).map((what) => ({ what })),
};
