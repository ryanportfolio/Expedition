// Prop painters: the small things people keep round their homes (flowers, fences, lamps, a cart, a
// washing line, a market stall). Placed by src/scenery/scenery.js; they are scenery only.
//
// Pure and deterministic; light from the top-left; a dark outline like the trees'. The anchor is the
// middle of the prop's ground footprint. Lantern panes use the 'glass' ramp, which the light pass
// turns into lamplight after dark. Options: `axis` 'x' or 'y' (the world axis a long prop runs
// along), `owner` 'rival' for copper and sandstone trim that never shifts with the alignment, `hue`
// 0-2 (rose, white, blue) for flowers.

import { idx } from '../palette.js';
import { createSprite, ellipse, isoBox, line, outline, polygon, px, get, rect, sphereShade, stamp, trim } from '../sprite.js';

const INK = idx('ink', 0);
const LEAF = (s) => idx('foliage', s);
const WOOD = (s) => idx('bark', s);
/** Sawn timber: warmer and lighter than bark. */
const PLANK = (s) => idx('dirt', s);

/** Blossom colours per hue (rose, white, blue): [light, mid]. */
const HUES = [
  [idx('heart', 7), idx('heart', 5)],
  [idx('plaster', 7), idx('grain', 5)],
  [idx('cloth-player', 7), idx('cloth-player', 5)],
];
const hueOf = (h) => HUES[(h | 0) % HUES.length] ?? HUES[0];

/** Roof, awning and post colours of each side. */
const trimOf = (owner) => (owner === 'rival'
  ? { roof: 'copper', pale: 'ui-parchment', wall: 'ui-parchment', post: (s) => idx('ui-parchment', s - 1) }
  : { roof: 'tile', pale: 'plaster', wall: 'stone', post: WOOD });

/** Offset of a ground point (tiles from the anchor, z px up) in sprite pixels. */
const P = (s, x, y, z = 0) => [s.ax + (x - y) * 16, s.ay + (x + y) * 8 - z];
const canvas = () => createSprite(48, 48, 24, 34);
const finish = (s, ink = INK) => outline(trim(s), ink);

/** One row per string, top to bottom; the anchor is column ax of the last row. */
function fromMap(map, key, ax) {
  const s = createSprite(map[0].length, map.length, ax, map.length - 1);
  map.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return s;
}

function blossom(s, x, y, [light, mid]) {
  rect(s, x, y, 2, 2, mid); px(s, x, y, light);
}

// ---- plants ------------------------------------------------------------------------------------

/** A low round patch of flowers. */
function flowers({ hue = 0 } = {}) {
  const s = createSprite(15, 9, 7, 5);
  ellipse(s, 7, 5, 6, 3, LEAF(3));
  ellipse(s, 6, 4, 4.4, 1.8, LEAF(4));
  for (const [x, y] of [[2, 4], [5, 2], [9, 2], [11, 5], [6, 5], [8, 7]]) blossom(s, x, y, hueOf(hue));
  return finish(s, LEAF(1));
}

/** A strip of flowers one tile long. */
function flowerbed({ hue = 0, axis = 'x' } = {}) {
  const s = createSprite(26, 18, 13, 9), dir = axis === 'y' ? -1 : 1;
  for (let k = -7; k <= 7; k++) {
    const x = 13 + k, y = 9 + Math.floor((k * dir) / 2);
    rect(s, x, y - 2, 1, 4, LEAF(4));
    px(s, x, y - 2, LEAF(5));
    px(s, x, y + 1, LEAF(2));
  }
  for (const [k, d] of [[-6, -2], [-3, 0], [0, -2], [3, -1], [6, -2]]) blossom(s, 13 + k, 9 + Math.floor((k * dir) / 2) + d, hueOf(hue));
  return finish(s, LEAF(1));
}

/** A clipped shrub; variant 1 carries a few blossoms. */
function bush({ variant = 0 } = {}) {
  const s = createSprite(14, 11, 7, 9);
  const ball = (cx, cy, rx, ry, hi) => {
    const t = createSprite(s.w, s.h);
    ellipse(t, cx, cy, rx, ry, LEAF(4));
    sphereShade(t, 'foliage', { lo: 2, hi });
    stamp(s, t, 0, 0);
  };
  ball(9, 6, 3, 2.6, 5);
  ball(5, 5, 4, 3.6, 6);
  if (variant) for (const [x, y] of [[3, 4], [6, 2], [7, 6], [10, 5]]) blossom(s, x, y, HUES[0]);
  return finish(s, LEAF(0));
}

/** A small garden tree: a round olive or a slim cypress. */
function gardenTree({ kind = 'olive' } = {}) {
  if (kind === 'cypress') {
    const s = createSprite(9, 22, 4, 21);
    rect(s, 4, 18, 1, 4, WOOD(3));
    for (let y = 0; y < 19; y++) {
      const half = y < 3 ? 0 : y < 7 ? 1 : y > 17 ? 1 : 2;
      for (let x = -half; x <= half; x++) px(s, 4 + x, y, LEAF(x < 0 ? 4 : x === 0 ? 3 : 2));
      if (half && y % 4 === 0) px(s, 4 - half + 1, y, LEAF(5));
      if (half > 1 && y % 4 === 2) px(s, 5, y, LEAF(2));
    }
    return finish(s, LEAF(0));
  }
  const s = createSprite(15, 18, 7, 17);
  line(s, 7, 10, 7, 17, WOOD(4)); line(s, 8, 11, 8, 17, WOOD(2));
  px(s, 6, 17, WOOD(3));
  for (const [cx, cy, rx, ry, hi] of [[10, 7, 3, 2.6, 4], [4, 7, 3.4, 2.8, 5], [7, 4, 4, 3.4, 6]]) {
    const t = createSprite(s.w, s.h);
    ellipse(t, cx, cy, rx, ry, idx('moss', 4));
    sphereShade(t, 'moss', { lo: 2, hi });
    stamp(s, t, 0, 0);
  }
  return finish(s, idx('moss', 0));
}

/** Two clay pots with plants. */
function pots() {
  const map = [
    '..rl......',
    '.lmll..l..',
    '.lldl.lbl.',
    '..dd..lld.',
    '.5443..d..',
    '.4432.543.',
    '..32..432.',
  ];
  const key = {
    l: LEAF(5), m: LEAF(4), d: LEAF(2), r: idx('tile', 6), b: idx('plaster', 7),
    5: idx('clay', 6), 4: idx('clay', 5), 3: idx('clay', 4), 2: idx('clay', 2),
  };
  return finish(fromMap(map, key, 5));
}

// ---- fences and lamps --------------------------------------------------------------------------

/** Picket fence one tile long. Rival side: a low sandstone kerb with copper caps. */
function fence({ axis = 'x', owner } = {}) {
  const s = canvas(), dir = axis === 'y' ? -1 : 1, rival = owner === 'rival';
  const lit = axis === 'x'; // the face toward the light
  const pale = rival ? (n) => idx('ui-parchment', n) : (n) => idx('plaster', n);
  for (let k = -8; k <= 7; k++) {
    const x = s.ax + k, y = s.ay + Math.floor((k * dir) / 2);
    if (rival) {
      rect(s, x, y - 3, 1, 4, pale(lit ? 4 : 3));
      px(s, x, y - 3, pale(6));
      if ((k + 8) % 8 === 0) { rect(s, x, y - 5, 2, 5, pale(lit ? 5 : 4)); rect(s, x, y - 6, 2, 1, idx('copper', 5)); }
      continue;
    }
    px(s, x, y - 1, pale(3)); // rails
    px(s, x, y - 3, pale(lit ? 5 : 4));
    if ((k + 8) % 3 === 0) rect(s, x, y - 5, 1, 6, pale(lit ? 7 : 5));
  }
  return finish(s, rival ? INK : idx('bark', 1));
}

/** Px from the ground to the middle of a lamp's flame. */
export const LAMP_FLAME = 10;

/** Lamp post, 17 px tall with its outline. */
function lamp({ owner } = {}) {
  const map = [
    '..c..',
    '.ccd.',
    'ccddd',
    '.gGh.',
    '.gGh.',
    '.gGh.',
    '.ddd.',
    '..p..',
    '..p..',
    '..p..',
    '..p..',
    '..p..',
    '..p..',
    '..p..',
    '.pqq.',
  ];
  const cap = owner === 'rival' ? 'copper' : 'bark';
  const post = trimOf(owner).post;
  return finish(fromMap(map, {
    c: idx(cap, 5), d: idx(cap, 3), p: post(5), q: post(3),
    g: idx('glass', 6), G: idx('glass', 7), h: idx('glass', 5),
  }, 2));
}

// ---- yard and market ---------------------------------------------------------------------------

/** Hand cart with a load of hay, handles toward +x (axis 'x') or +y (axis 'y'). */
function cart({ axis = 'x' } = {}) {
  const map = [
    '....hHh...........',
    '..hHHghHh.........',
    '.hHghHgHhg........',
    '5555555555........',
    '4343434343........',
    '4343434343555.....',
    '..www43333..555...',
    '.wiiiw......3..55.',
    '.wiwiw......3.....',
    '.wiiiw......3.....',
    '..www.............',
  ];
  const s = fromMap(map, {
    h: idx('grain', 5), H: idx('grain', 6), g: idx('grain', 3),
    5: PLANK(5), 4: PLANK(4), 3: PLANK(2), w: PLANK(5), i: INK,
  }, 7);
  s.ay -= 2;
  if (axis === 'y') {
    const m = createSprite(s.w, s.h, s.w - 1 - s.ax, s.ay);
    stamp(m, s, 0, 0, { flipX: true });
    return finish(m);
  }
  return finish(s);
}

/** Washing line one tile long between two poles. */
function laundry({ axis = 'x' } = {}) {
  const s = canvas(), dir = axis === 'y' ? -1 : 1;
  const foot = (k) => s.ay + Math.floor((k * dir) / 2);
  const cloth = (k0, w, h, ramp, hi) => {
    for (let k = k0; k < k0 + w; k++) {
      const top = foot(k) - 11 + (Math.abs(k) < 5 ? 1 : 0);
      rect(s, s.ax + k, top, 1, h, idx(ramp, k === k0 + w - 1 ? hi - 2 : hi));
      px(s, s.ax + k, top + h - 1, idx(ramp, hi - 2));
    }
  };
  for (const k of [-8, 8]) { rect(s, s.ax + k, foot(k) - 13, 1, 14, WOOD(4)); px(s, s.ax + k, foot(k) - 13, WOOD(6)); }
  for (let k = -7; k <= 7; k++) px(s, s.ax + k, foot(k) - 12 + (Math.abs(k) < 5 ? 1 : 0), WOOD(5));
  cloth(-6, 4, 6, 'plaster', 7);
  cloth(-1, 3, 5, 'tile', 5);
  cloth(3, 4, 6, 'cloth-player', 5);
  return finish(s);
}

function barrelAt(s, x, y) {
  const map = ['.665.', '65443', 'iiiii', '54432', '54432', 'iiiii', '.432.'];
  map.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch !== '.') px(s, x - 2 + c, y - 6 + r, ch === 'i' ? idx('ink', 2) : PLANK(Number(ch) - 1));
  }));
}
function crateAt(s, x, y, size = 3, h = 5) {
  isoBox(s, x, y - h - size, size, size, h, { top: PLANK(6), left: PLANK(4), right: PLANK(2) });
  // Rim of the open top, and the gap between two boards.
  polygon(s, [[x, y - h - size + 1], [x + 2 * size - 2, y - h], [x, y - h + size - 1], [x - 2 * size + 2, y - h]], PLANK(3));
  line(s, x - 2 * size, y - (h >> 1), x - 1, y - (h >> 1) + size - 1, PLANK(3));
  line(s, x, y - (h >> 1) + size - 1, x + 2 * size - 1, y - (h >> 1), PLANK(1));
}

/** Two barrels and a crate; variant 1: three crates, one of them full of fruit. */
function barrels({ variant = 0 } = {}) {
  const s = canvas(), { ax, ay } = s;
  if (variant) {
    crateAt(s, ax + 5, ay - 2);
    crateAt(s, ax - 4, ay);
    crateAt(s, ax + 5, ay - 7, 2, 4);
    for (const [x, y] of [[-6, -6], [-4, -7], [-3, -5], [-5, -5], [-7, -5], [-2, -6]]) px(s, ax + x, ay + y, idx('tile', y === -5 ? 4 : 6));
  } else {
    barrelAt(s, ax + 1, ay - 3);
    crateAt(s, ax + 6, ay);
    barrelAt(s, ax - 4, ay + 1);
  }
  return finish(s);
}

/** Bench one half tile long, its back to the wall behind it. */
function bench({ axis = 'x' } = {}) {
  const s = canvas(), dir = axis === 'y' ? -1 : 1;
  for (let k = -6; k <= 6; k++) {
    const x = s.ax + k, y = s.ay + Math.floor((k * dir) / 2);
    const back = x + dir, seat = x - dir;
    rect(s, back, y - 7, 1, 2, PLANK(4));
    px(s, back, y - 4, PLANK(2));
    rect(s, seat, y - 3, 1, 2, PLANK(5));
    px(s, seat, y - 1, PLANK(2));
    if (Math.abs(k) === 5) { rect(s, seat, y - 1, 1, 3, WOOD(2)); px(s, back, y - 5, PLANK(2)); }
  }
  return finish(s);
}

/** Market stall: a counter of fruit under a striped awning, open to the front-left. */
function stall({ owner } = {}) {
  const t = trimOf(owner), s = canvas();
  const X = 0.5, Y = 0.34;
  for (const x of [-X, X]) line(s, ...P(s, x, -Y), ...P(s, x, -Y, 23), t.post(3));
  // Counter.
  const c = P(s, -X, -0.12, 6);
  isoBox(s, c[0], c[1], 8, 5, 6, { top: PLANK(5), left: PLANK(4), right: PLANK(2) });
  const goods = [['tile', 5], ['grain', 6], ['foliage', 6], ['heart', 6]];
  for (let k = 0; k < 4; k++) {
    const [gx, gy] = P(s, -X + 0.14 + k * 0.23, 0.3, 6);
    rect(s, gx - 1, gy - 3, 3, 3, idx(goods[k][0], goods[k][1] - 2));
    rect(s, gx - 1, gy - 3, 2, 2, idx(...goods[k]));
  }
  for (const x of [-X, X]) { const [a, b] = P(s, x, Y); line(s, a, b, a, b - 17, t.post(5)); }
  // Awning: six stripes from the high back edge to the low front one, with a hanging hem.
  const N = 6, W = X + 0.08, back = -Y - 0.06, front = Y + 0.12;
  for (let k = 0; k < N; k++) {
    const x0 = -W + (2 * W * k) / N, x1 = -W + (2 * W * (k + 1)) / N, red = k % 2 === 0;
    polygon(s, [P(s, x0, back, 24), P(s, x1, back, 24), P(s, x1, front, 18), P(s, x0, front, 18)], red ? idx(t.roof, 4) : idx(t.pale, 7));
    polygon(s, [P(s, x0, front, 18), P(s, x1, front, 18), P(s, x1, front, red ? 15 : 16), P(s, x0, front, red ? 15 : 16)], red ? idx(t.roof, 3) : idx(t.pale, 5));
  }
  polygon(s, [P(s, W, back, 24), P(s, W, front, 18), P(s, W, front, 16)], idx(t.roof, 2));
  return finish(s);
}

/** Round stone well under a small roof. */
function well({ owner } = {}) {
  const t = trimOf(owner), s = canvas(), { ax, ay } = s;
  const W = (n) => idx(t.wall, n);
  // Ring wall, its lit rim and the water in it.
  for (let y = 0; y <= 6; y++) ellipse(s, ax, ay + 1 - y, 7, 3, W(4));
  for (let y = ay - 9; y <= ay + 5; y++) for (let x = ax - 8; x <= ax + 8; x++) {
    if (!get(s, x, y)) continue;
    const joint = (y - ay + 20) % 3 === 0 || (x + (Math.floor((y - ay + 20) / 3) % 2) * 2 + 40) % 5 === 0;
    px(s, x, y, W((x < ax - 2 ? 5 : x < ax + 4 ? 4 : 3) - (joint ? 1 : 0)));
  }
  ellipse(s, ax, ay - 5, 7, 3, W(6));
  ellipse(s, ax, ay - 5, 5, 1.6, idx('ink', 1));
  rect(s, ax - 3, ay - 4, 6, 1, idx('water', 4));
  // Posts, windlass and bucket.
  rect(s, ax - 6, ay - 16, 1, 12, t.post(5)); rect(s, ax + 6, ay - 16, 1, 12, t.post(3));
  rect(s, ax - 5, ay - 12, 11, 1, WOOD(4));
  rect(s, ax, ay - 11, 1, 3, idx('sand', 5));
  rect(s, ax - 1, ay - 8, 3, 2, WOOD(5)); px(s, ax + 1, ay - 7, WOOD(3));
  // Roof.
  for (let k = 0; k < 6; k++) {
    const half = 3 + k;
    rect(s, ax - half, ay - 21 + k, half * 2 + 1, 1, idx(t.roof, k === 0 ? 6 : k === 5 ? 2 : k % 2 ? 4 : 5));
    rect(s, ax + half - 1, ay - 21 + k, 2, 1, idx(t.roof, 3));
  }
  return finish(s);
}

/** Straw beehive on a small stand. */
function beehive() {
  const map = [
    '...66...',
    '..6554..',
    '.655544.',
    '.444433.',
    '65555443',
    '44kk4433',
    '65kk5443',
    'wwwwwwww',
    '.v....v.',
    '.v....v.',
  ];
  return finish(fromMap(map, {
    6: idx('grain', 6), 5: idx('grain', 5), 4: idx('grain', 4), 3: idx('grain', 3), k: idx('ink', 1), w: PLANK(5), v: PLANK(2),
  }, 4));
}

/** Tied hay bale. */
function hay() {
  const s = canvas(), { ax, ay } = s;
  isoBox(s, ax, ay - 7, 4, 3, 4, { top: idx('grain', 6), left: idx('grain', 5), right: idx('grain', 3) });
  // Two cords round it: down the lit side and over the top.
  for (const k of [2, 5]) {
    const y = ay - 4 + (k >> 1);
    line(s, ax - 6 + k, y, ax - 6 + k, y + 3, idx('thatch', 3));
    line(s, ax - 5 + k, y - 1, ax - 1 + k, y - 3, idx('grain', 4));
  }
  return finish(s);
}

export const sprites = {
  'prop-flowers': flowers, 'prop-flowerbed': flowerbed, 'prop-bush': bush, 'prop-tree': gardenTree, 'prop-pots': pots,
  'prop-fence': fence, 'prop-lamp': lamp, 'prop-cart': cart, 'prop-laundry': laundry, 'prop-barrels': barrels,
  'prop-bench': bench, 'prop-stall': stall, 'prop-well': well, 'prop-beehive': beehive, 'prop-hay': hay,
};

const AXES = [{ axis: 'x' }, { axis: 'y' }], SIDES = [{}, { owner: 'rival' }], VARIANTS = [{ variant: 0 }, { variant: 1 }];
export const previews = {
  'prop-flowers': [{ hue: 0 }, { hue: 1 }, { hue: 2 }],
  'prop-flowerbed': [{ hue: 0, axis: 'x' }, { hue: 1, axis: 'y' }, { hue: 2, axis: 'x' }],
  'prop-bush': VARIANTS,
  'prop-tree': [{ kind: 'olive' }, { kind: 'cypress' }],
  'prop-pots': [{}],
  'prop-fence': [...AXES, ...AXES.map((a) => ({ ...a, owner: 'rival' }))],
  'prop-lamp': SIDES,
  'prop-cart': AXES,
  'prop-laundry': AXES,
  'prop-barrels': VARIANTS,
  'prop-bench': AXES,
  'prop-stall': SIDES,
  'prop-well': SIDES,
  'prop-beehive': [{}],
  'prop-hay': [{}],
};
