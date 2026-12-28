// The other god: a plump velvet glove with a lace cuff, gold buttons and one ring too big for it. Where the
// player's hand is ice and light with an arm that dissolves, this one is cloth, and it is vain about it. It
// goes on two fingers when it thinks nobody looks, and its thumb is as good as a nose.
//
//   rival-hand { pose, f, wet, soot }
//     walk      tiptoe on two fingers, f 0-3             run    the same in a hurry, f 0-3
//     freeze    caught: stock still on tiptoe            kneel  down on two knuckles
//     hover     hanging loose, fingers idling, f 0-1     pinch  finger and thumb together, holding something
//     pat       flat, palm down, f 0-1                   fist   shaken at someone, f 0-1
//     wag       one finger, no no no, f 0-1              shy    thrown up against what is coming, f 0-1
//     wave      fingers up, f 0-1                        limp   knocked silly, flat on its back, f 0-1
//     cup       spread out over something it guards    droop  worn out, folded over its own cuff, f 0-1
//     sleep     curled up on its side, f 0-1             snap   two fingers snapped, f 0-1
//     doff      takes its cuff off like a hat and bows, f 0-3
//     sulk      sat down with its back to it all, one finger drumming, f 0-1
//   rival-bag     its travelling bag                     rival-loot { what }  tile, cake, frog, pot, flower, purse
//   rival-balloon { size 1-8, sq, f, holes, sad }  itself, blown up tight, with a face; anchored at the stopper
//   rival-mark    the small round picture of it for the view's edge
//
// The velvet is painted in the `lightning` ramp; src/rival/draw.js draws it with a LUT where that ramp is
// plum. Anchors: walk, run, freeze, kneel, limp and sleep stand on their fingertips or side; hover, pinch,
// pat and snap hang from the sky and are anchored at the fingertips; fist, wag, shy and wave rise from the
// cuff. All face right.
import { idx } from '../palette.js';
import { createSprite, ellipse, outline, px, rect, trim } from '../sprite.js';

const INK = idx('ink', 0);
const V = (s) => idx('lightning', Math.max(0, Math.min(7, s)));
const GOLD = (s) => idx('fire', s), LACE = (s) => idx('ui-parchment', s), GEM = (s) => idx('heal', s);

/** A round limb from (x0, y0) r0 to (x1, y1) r1, lit from the upper left, with a dark seam round it so
 * that fingers in front of each other stay apart. */
function limb(s, x0, y0, r0, x1, y1, r1, lift = 0) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1, R = Math.max(r0, r1) + 1;
  for (let y = Math.floor(Math.min(y0, y1) - R); y <= Math.max(y0, y1) + R; y++) for (let x = Math.floor(Math.min(x0, x1) - R); x <= Math.max(x0, x1) + R; x++) {
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L)), r = r0 + (r1 - r0) * t;
    const ox = x - x0 - dx * t, oy = y - y0 - dy * t, d = Math.hypot(ox, oy);
    if (d > r + 0.25) continue;
    const nx = ox / r, ny = oy / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const lit = -0.5 * nx - 0.62 * ny + 0.6 * nz;
    px(s, x, y, d > r - 0.55 && lit < 0.55 ? V(1) : V(Math.round(2.4 + lift + lit * 3.6)));
  }
}
/** A finger through its points [[x, y], ...]. */
function finger(s, pts, r = 3.4, lift = 0) { for (let i = 1; i < pts.length; i++) limb(s, pts[i - 1][0], pts[i - 1][1], r + 0.2 - i * 0.1, pts[i][0], pts[i][1], r - i * 0.25, lift); }
/** The ring, across a finger at (x, y); `up`: the finger runs up and down. */
function ring(s, x, y, up = true) {
  if (up) { rect(s, x - 3, y, 7, 2, GOLD(5)); rect(s, x - 3, y + 1, 7, 1, GOLD(3)); px(s, x - 3, y, GOLD(7)); } else { rect(s, x, y - 3, 2, 7, GOLD(5)); rect(s, x + 1, y - 2, 1, 6, GOLD(3)); }
  rect(s, x - 1, y - 1, 3, 3, GEM(4)); px(s, x - 1, y - 1, GEM(7)); px(s, x + 1, y + 1, GEM(2)); px(s, x, y - 1, GEM(6));
}
/** The lace cuff at (x, y), opening in direction (dx, dy) (away from the hand), with its gold band. */
function cuff(s, x, y, dx, dy, w = 8) {
  const d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d, vx = -uy, vy = ux;
  // lace in soft folds that fans out from the wrist to a scalloped hem, then the band
  for (let o = 2; o <= 11; o += 0.4) for (let q = -w * 1.75; q <= w * 1.75; q += 0.4) {
    const half = w * (0.86 + (o - 2) * 0.09), k = q / half, fold = Math.sin(k * 9.5);
    if (Math.abs(k) > 1 || o > 9.3 + 1.5 * Math.abs(fold)) continue;
    const lit = (vx + vy > 0 ? -k : k) * 0.9, hem = o > 8.1 && o < 8.9;
    px(s, x + ux * o + vx * q, y + uy * o + vy * q, LACE(hem ? 4 : Math.max(3, Math.min(7, Math.round(6 + lit + (fold > 0.55 ? 0.9 : fold < -0.75 ? -1.4 : 0))))));
  }
  for (let q = -w * 0.86; q <= w * 0.86; q += 0.4) for (let o = -0.5; o <= 2.5; o += 0.5) px(s, x + ux * o + vx * q, y + uy * o + vy * q, GOLD(o > 1.6 ? 3 : q * (vx + vy) < 0 ? 6 : 5));
  for (const q of [-w * 0.45, w * 0.1, w * 0.62]) px(s, x + ux + vx * q, y + uy + vy * q, GOLD(2));
}
/** Three stitched seams down the back of the glove from (x, y) along (dx, dy). */
function seams(s, x, y, dx, dy, n = 6) { for (const k of [-1, 0, 1]) for (let i = 0; i < n - Math.abs(k); i++) px(s, x + k * 4 * Math.abs(dy) + dx * i, y + k * 4 * Math.abs(dx) + dy * i, V(i % 2 ? 6 : 2)); }

// ---- on two fingers: the palm rides high, the thumb points where it goes
const STEPS = {
  walk: [
    [[[27, 27], [31, 34], [30, 43]], [[20, 28], [17, 35], [11, 41]], 0],
    [[[27, 27], [28, 35], [26, 43]], [[20, 28], [21, 34], [16, 38]], -1],
    [[[27, 27], [25, 35], [19, 42]], [[20, 28], [24, 34], [25, 43]], 0],
    [[[27, 27], [32, 32], [32, 38]], [[20, 28], [20, 36], [18, 43]], -1],
  ],
  run: [
    [[[27, 26], [35, 31], [41, 38]], [[19, 27], [11, 32], [3, 34]], -2],
    [[[27, 26], [31, 34], [27, 42]], [[19, 27], [18, 34], [10, 38]], 0],
    [[[27, 26], [20, 33], [10, 35]], [[20, 27], [29, 32], [36, 39]], -2],
    [[[27, 26], [24, 34], [17, 39]], [[20, 27], [25, 35], [23, 43]], 0],
  ],
  freeze: [[[[27, 27], [30, 35], [29, 43]], [[20, 28], [18, 35], [18, 43]], -2], [[[27, 27], [30, 35], [29, 43]], [[20, 28], [18, 35], [18, 43]], -2]],
  kneel: [[[[28, 32], [37, 36], [31, 42]], [[20, 33], [27, 39], [18, 42]], 5]],
};
function legs(pose, f) {
  const set = STEPS[pose], [front, back, dy] = set[f % set.length], s = createSprite(50, 50, 24, 45), run = pose === 'run', bow = pose === 'kneel';
  const at = (pts) => pts.map(([x, y], i) => [x + 1, y + 1 + (i === 0 ? dy : 0)]);
  const X = run ? 3 : 0, cx = bow ? 9 : 17 - X, cy = bow ? 13 : 9 + dy;
  cuff(s, cx + 1, cy + 2, bow ? -0.85 : run ? -0.75 : -0.35, bow ? -0.4 : -1);
  finger(s, at(back), 3.5, -1);
  limb(s, 15, 24 + dy, 4, 13, 27 + dy, 3.4, -1); // two more, tucked up behind
  limb(s, 23, 19 + dy, 10, 22, 22 + dy, 9.4);
  if (bow) limb(s, 13, 18, 7, 23, 24, 9);
  limb(s, 17, 26 + dy, 3.8, 16, 30 + dy, 3);
  finger(s, at(front), 3.7, 0.4);
  ring(s, Math.round(at(front)[1][0]), Math.round((at(front)[0][1] + at(front)[1][1]) / 2) + 1);
  // the thumb: a nose, sniffing ahead; straight up when caught
  if (pose === 'freeze') finger(s, [[31, 17 + dy], [36, 14 + dy], [36, 7 + dy]], 3.3, 0.6);
  else finger(s, bow ? [[31, 26], [36, 31]] : [[31, 18 + dy], [38, 17 + dy + (f & 1)], [42, 20 + dy + (f & 1)]], 3.4, 0.6);
  seams(s, 20 - X, 14 + dy + (bow ? 6 : 0), 0.35, 1, 5);
  return s;
}

/** Its cuff comes off as a hat does: up from the wrist, round in the thumb, and down low with a bow. */
function doffing(pose, f) {
  const s = createSprite(64, 58, 26, 53), low = f === 3, dy = 8 + [0, -1, 2, 6][f], bend = f > 1;
  const at = (pts) => pts.map(([x, y], i) => [x + 2, y + 9 + (i === 0 ? dy - 8 : 0)]);
  const [front, back] = low || bend ? [[[28, 31], [36, 36], [31, 42]], [[20, 32], [26, 38], [17, 42]]] : [[[27, 27], [30, 35], [29, 43]], [[20, 28], [18, 35], [17, 43]]];
  if (f === 0) cuff(s, 18, 9, -0.25, -1);
  finger(s, at(back), 3.5, -1);
  limb(s, 17, 25 + dy, 4, 15, 28 + dy, 3.4, -1);
  limb(s, 25, 19 + dy, 10, 24, 22 + dy, 9.4);
  // the bare wrist: a rolled hem round a dark hole
  const [wx, wy] = low ? [13, 21] : bend ? [15, 15] : [20, 9 + dy];
  limb(s, wx + 1, wy + 2, 6, 23, 19 + dy, 8.5);
  ellipse(s, wx, wy, 6, low ? 4 : 3, V(1), V(6)); ellipse(s, wx, wy, 4, low ? 2 : 1, V(0), V(0));
  limb(s, 19, 26 + dy, 3.8, 18, 30 + dy, 3);
  finger(s, at(front), 3.7, 0.4);
  ring(s, Math.round(at(front)[1][0]), Math.round((at(front)[0][1] + at(front)[1][1]) / 2) + 1);
  const [tx, ty] = [[34, 14], [40, 13], [47, 27], [50, 40]][f];
  if (f) cuff(s, tx + (f === 1 ? 0 : 3), ty - (f === 1 ? 2 : 0), f === 1 ? 0.2 : 0.8, f === 1 ? -1 : f === 2 ? -0.35 : 0.25, 7);
  finger(s, [[33, 20 + dy], [(33 + tx) / 2 + 2, (20 + dy + ty) / 2 + (f > 1 ? 2 : 0)], [tx, ty]], 3.4, 0.6);
  seams(s, 22, 15 + dy + (bend ? 5 : 0), 0.35, 1, 5);
  return s;
}
/** Sat on its wrist with the fingers folded over and one of them drumming. */
function sulking(pose, f) {
  const s = createSprite(54, 40, 25, 36), up = f & 1;
  cuff(s, 14, 28, -1, 0.35);
  limb(s, 20, 25, 8, 27, 20, 10.4);
  finger(s, [[31, 12], [39, 14], [40, 22]], 3.5, -0.4);
  finger(s, [[33, 17], [42, 19 - up * 3], [45, up ? 25 : 32]], 3.4, 0.2);
  finger(s, [[29, 22], [38, 26], [33, 32]], 3.6, 0.5);
  finger(s, [[22, 28], [30, 32]], 3.5, 0.7);
  ring(s, 38, 23, false);
  seams(s, 21, 19, 1, -0.4, 5);
  return s;
}

// ---- from above: the arm comes out of the sky
function hanging(pose, f) {
  const s = createSprite(52, 52, 26, 46), w = f & 1;
  cuff(s, 23, 9, -0.1, -1);
  if (pose === 'pinch' || pose === 'snap') {
    finger(s, [[15, 24], [10, 29], [13, 35 - w]], 3.3, -1); finger(s, [[19, 26], [14, 33], [18, 39 - w]], 3.4, -0.6);
    limb(s, 23, 18, 9.6, 23, 23, 9.2);
    finger(s, pose === 'snap' && w ? [[29, 24], [36, 30], [31, 36]] : [[29, 23], [34, 32], [27, 43]], 3.6, 0.3);
    finger(s, pose === 'snap' && w ? [[24, 27], [18, 34], [25, 40]] : [[22, 27], [20, 35], [25, 43]], 3.6, 0.6);
    ring(s, 21, 32);
  } else if (pose === 'pat') {
    const y = 29 + w * 2;
    s.ay = 38;
    finger(s, [[17, 25], [10, y + 4]], 3.4, -1);
    limb(s, 22, 18, 9.2, 24, 24, 9);
    for (const [a, b, l] of [[31, -3, -0.6], [29, 1, 0], [26, 5, 0.5]]) finger(s, [[a - 3, 23 + b * 0.6], [a + 5, y + b * 0.6 - 1], [a + 12, y + b + 1]], 3.4, l);
    ring(s, 35, Math.round(y + 2), false);
  } else if (pose === 'cup') { // every finger as far out as it goes
    s.ay = 40;
    finger(s, [[30, 20], [40, 22], [47, 31 + w]], 3.5, -0.6); finger(s, [[16, 20], [7, 23], [2, 32 - w]], 3.5, -0.4);
    limb(s, 23, 17, 10, 23, 21, 10);
    finger(s, [[17, 25], [12, 32], [11, 40 + w]], 3.6, 0.1); finger(s, [[29, 25], [35, 32], [37, 40 - w]], 3.6, 0.3); finger(s, [[23, 26], [23, 34], [24, 42 + w]], 3.7, 0.5);
    ring(s, 23, 33);
  } else { // hover: a lazy, elegant droop
    finger(s, [[30, 22], [37, 26], [38, 33 + w]], 3.3, -0.6);
    finger(s, [[15, 23], [11, 31], [13, 38 - w]], 3.1, -1);
    limb(s, 23, 18, 9.8, 23, 23, 9.4);
    finger(s, [[17, 27], [15, 35], [18, 42 - w]], 3.4, -0.2);
    finger(s, [[23, 28], [23, 36], [25, 44 + w]], 3.5, 0.2);
    finger(s, [[29, 27], [30, 34], [32, 41 - w]], 3.4, 0.4);
    ring(s, 23, 34);
  }
  seams(s, 23, 14, 0, 1, 6);
  return s;
}

// ---- from below: the arm stands up and has its say
function rising(pose, f) {
  const s = createSprite(50, 52, 24, 49), w = f & 1, k = w ? 1 : -1;
  cuff(s, 24, 40, 0, 1);
  if (pose === 'fist' || pose === 'wag') {
    limb(s, 24, 33, 9, 24, 26, 10.4);
    if (pose === 'wag') finger(s, [[27, 21], [28 + k * 3, 12], [28 + k * 6, 4]], 3.6, 0.3);
    for (const [x, l] of [[32, -0.4], [26, 0], [20, 0.3], [15, 0.6]].slice(pose === 'wag' ? 1 : 0)) limb(s, x, 18 + (x < 17 ? 2 : 0), 3.9, x, 25, 3.6, l);
    finger(s, [[33, 30], [28, 30], [21, 28]], 3.7, 0.8);
    ring(s, 20, 20);
  } else { // wave, shy: a palm held up
    const spread = pose === 'shy' ? 1.35 : 1, tip = pose === 'shy' ? 2 * w : 0, lean = pose === 'wave' ? k * 2.5 : 0;
    limb(s, 24, 33, 9, 24 + lean * 0.3, 27, 9.8);
    for (const [a, h, l] of [[10, 9, -0.4], [4, 4, 0], [-3, 4, 0.2], [-9, 8, 0.5]]) finger(s, [[24 + a * 0.75, 23], [24 + a * spread + lean * 0.7, 15 + tip], [24 + a * spread * 1.25 + lean * 1.4, h + tip]], 3.3, l);
    finger(s, [[17, 31], [9, 27 - (pose === 'shy' ? 3 : 0)], [6 + lean, 21]], 3.5, 0.6);
    ring(s, Math.round(24 - 4 + lean * 0.5), 13 + tip);
  }
  seams(s, 24, 28, 0, 1, 6);
  return s;
}

/** Worn out: the wrist stands, the rest of it has given up. */
function drooping(pose, f) {
  const s = createSprite(56, 50, 20, 46), w = f & 1;
  cuff(s, 17, 37, 0, 1);
  limb(s, 17, 32, 7.6, 20, 21 + w, 8.4);
  finger(s, [[33, 17 + w], [42, 22 + w], [44, 33 + w]], 3.4, -0.7);
  limb(s, 21, 18 + w, 8.6, 31, 17 + w, 8.2);
  finger(s, [[36, 21 + w], [40, 28 + w], [39, 40]], 3.5, -0.2); finger(s, [[31, 23 + w], [34, 31 + w], [32, 42 + w]], 3.5, 0.2); finger(s, [[26, 24 + w], [27, 31 + w], [25, 38 + w]], 3.4, 0.5);
  ring(s, 33, 32 + w);
  // its tongue hangs out between thumb and palm
  const M = (k) => idx('rose', k), long = 15 + w * 3;
  ellipse(s, 13, 21 + w, 5, 2, INK, INK);
  for (let y = 0; y <= long; y++) {
    const half = y > long - 2 ? 1 : y > long - 4 ? 2 : 3, X = 13 - (y > 5 ? 1 : 0) - (y > 11 ? 1 : 0);
    for (let x = -half - 1; x <= half + 1; x++) px(s, X + x, 21 + w + y, Math.abs(x) > half || y === long ? INK : x === 0 && y > 1 && y < long - 3 ? M(4) : x < -1 ? M(7) : M(6));
  }
  seams(s, 20, 14 + w, 1, 0.1, 5);
  return s;
}

/** Flat on its back, fingers in the air and twitching; or asleep on its side, curled like a cat. */
function lying(pose, f) {
  const s = createSprite(56, 36, 27, 31), w = f & 1;
  cuff(s, 13, 23, -1, 0.15);
  if (pose === 'sleep') {
    finger(s, [[36, 15], [44, 18], [45, 25]], 3.4, -0.6); finger(s, [[34, 14], [43, 21], [40, 28]], 3.5, 0);
    limb(s, 21, 22 - w, 8, 30, 21 - w, 9.2);
    finger(s, [[31, 22], [39, 25], [33, 29]], 3.5, 0.5); finger(s, [[21, 27], [28, 30]], 3.4, 0.6);
    ring(s, 37, 24, false);
  } else {
    limb(s, 21, 24, 7.6, 30, 24, 8.8);
    for (const [x0, y0, x1, y1, x2, y2, l] of [[36, 27, 44, 27, 50, 24 - w, -0.4], [35, 22, 43, 18, 47, 11 + w, 0], [32, 19, 37, 12, 36, 4 + w, 0.2], [27, 18, 27, 10, 22, 5 - w, 0.5]]) finger(s, [[x0, y0], [x1, y1], [x2, y2]], 3.4, l);
    finger(s, [[23, 27], [30, 31]], 3.4, 0.6);
    ring(s, 36, 13);
  }
  seams(s, 20, 22, 1, 0, 5);
  return s;
}

const KINDS = { cup: hanging, droop: drooping, doff: doffing, sulk: sulking, walk: legs, run: legs, freeze: legs, kneel: legs, hover: hanging, pinch: hanging, pat: hanging, snap: hanging, fist: rising, wag: rising, shy: rising, wave: rising, limp: lying, sleep: lying };
function hand({ pose = 'hover', f = 0, wet = false, soot = false } = {}) {
  const s = (KINDS[pose] ?? hanging)(pose, f);
  if (wet || soot) for (let i = 0; i < s.data.length; i++) { // drenched velvet hangs dark; a god struck by his own bolt is black
    const v = s.data[i];
    if (v >= V(0) && v <= V(7)) s.data[i] = soot ? idx('ink', Math.max(0, v - V(0) - 2)) : V(v - V(0) - 1);
    else if (soot && v >= LACE(0) && v <= LACE(7)) s.data[i] = idx('ink', Math.max(1, v - LACE(0) - 2));
  }
  return outline(trim(s), INK);
}

// ---- things ------------------------------------------------------------------------------------
function map(rows, key, ax, ay = rows.length - 1) {
  const s = createSprite(Math.max(...rows.map((r) => r.length)), rows.length, ax, ay);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return outline(s, INK);
}
const K = {
  r: idx('tile', 4), R: idx('tile', 5), d: idx('tile', 2), w: LACE(7), W: LACE(5), c: idx('rose', 6), C: idx('rose', 5), y: GOLD(5), Y: GOLD(6), o: GOLD(3),
  g: GEM(4), G: GEM(6), h: GEM(2), k: idx('ink', 1), b: idx('bark', 5), B: idx('bark', 3), l: idx('bark', 6), v: V(4), V: V(6), u: V(2),
};
const LOOT = {
  tile: [['....RRR.......', '...RrrrRR.....', '.RRRrrrrrRR...', 'RrrrRRrrrrrRR.', 'RrrrrrRRrrrrr.', 'drrrrrrrRRrrd.', '.ddrrrrrrrrd..', '...ddrrrrrd...', '.....ddddd....'], 6],
  cake: [['....c....', '...cCc...', '..wwwww..', '.wwcwwcw.', '.CcCcCcC.', '.wwwwwww.', '.WwWwWwW.', 'yyyyyyyyy', '.ooooooo.'], 4],
  frog: [['.GG..GG.', 'GkGggGkG', '.gggggg.', 'gGGGGGGg', 'ggwwwwgg', 'h.gggg.h', 'hh....hh'], 4],
  flower: [['..c.c..', '.cCcCc.', '..cYc..', '.cCcCc.', '..c.c..', '...h...', '.h.h...', '..hh.h.', '...hh..', '...h...'], 3],
  purse: [['..v.v..', '...v...', '..yyy..', '.vVvvu.', 'vVyvvvu', 'vvvyvvu', '.vvvuu.'], 3],
  can: [['..kkkk...', '.k....k..', 'yYYYYYy.y', 'yYYYyyooY', 'yYYyyyo..', 'yyyyyoo..', '.ooooo...'], 4],
  rope: [['...yyyy...', '..yYooyo..', '.yY....yo.', '.yo....yo.', '.yo....yo.', '..yo..yo..', '...yYyo...', '...oyYo...', '..yYoyo...', '...oyo....'], 5],
  bowl: [['yyyyyyyyyyy', 'YYYYYYYyyyo', '.yYYyyyyoo.', '..yyyyyoo..', '....yo.....', '...yyoo....', '..yYyyyoo..'], 5],
  cork: [['...yy...', '..y..o..', '..y..o..', '...yo...', '.llbbbB.', '.lbbbBB.', '.lbbbBB.', '..bbBB..'], 4],
  hammer: [['kkkkk.', 'WwwWk.', 'kkkkk.', '..b...', '..b...', '..b...', '..B...'], 2],
};
const loot = ({ what = 'tile' } = {}) => map(LOOT[what]?.[0] ?? LOOT.tile[0], K, LOOT[what]?.[1] ?? 4);
/** A big umbrella in its own colours, handle down. */
function umbrella() {
  const s = createSprite(62, 46, 31, 45);
  for (let y = 0; y < 21; y++) for (let x = 0; x < 62; x++) {
    const k = (x - 30.5) / 30, e = 1 - k * k - ((20 - y) / 20) ** 2, hem = 16 + 4 * Math.abs(Math.sin(k * Math.PI * 2.5));
    if (e < 0 || y > hem) continue;
    const part = Math.floor((Math.asin(Math.max(-1, Math.min(1, k / Math.sqrt(Math.max(0.05, 1 - ((20 - y) / 20) ** 2))))) / Math.PI + 0.5) * 6), lit = (k < -0.2 ? 1 : k > 0.45 ? -1 : 0) + (y < 7 ? 1 : 0) - (y > hem - 1.5 ? 2 : 0);
    px(s, x, y, part & 1 ? LACE(6 + Math.min(1, lit)) : V(4 + lit));
  }
  rect(s, 30, 0, 2, 3, GOLD(5)); rect(s, 30, 18, 2, 25, idx('bark', 5)); rect(s, 31, 18, 1, 25, idx('bark', 3));
  return outline(s, INK);
}
/** A hamper: a cloth, a bottle, a loaf, a bow on the handle. */
const basket = () => map([
  '......cCCc......', '....CC.cc.CC....', '...C...CC...C...', '..C..........C..', '..C.G..YyY...C..', '.wCwGwYyyyYwwCw.', 'wwwwhwwYyywwwwww', 'cwwcwwcwwcwwcwwc',
  'blbblbblbblbblbb', 'BbbBbbBbbBbbBbbB', '.blbblbblbblbbl.', '.BbbBbbBbbBbbBb.', '..bbbbbbbbbbbb..'], K, 8);
/** A travelling bag, packed in a hurry: some lace hangs out. */
const bag = () => map(['....yyy....', '...y...y...', '.uvvvvvvvu.', 'uvVVVvvvvvu', 'yyyyyoyyyyy', 'uvvvvYvvvvu', 'uvvvvvvvvuu', '.uuuuuuuuw.', '........wWw'], K, 5);
/** A washtub, afloat. */
function tub() {
  const s = createSprite(42, 17, 20, 6);
  ellipse(s, 20, 5, 19, 4, idx('bark', 1), idx('bark', 6));
  for (let y = 5; y < 16; y++) {
    const half = 19 - Math.max(0, y - 7) * 0.7;
    for (let x = Math.ceil(20 - half); x <= 20 + half; x++) {
      const k = (x - 20) / half, foot = 5 + Math.sqrt(Math.max(0, 1 - k * k)) * 4;
      if (y < foot || y > foot + 6) continue;
      px(s, x, y, Math.abs(y - foot - 3) < 1 ? GOLD(k < 0 ? 4 : 3) : idx('bark', x % 5 === 0 ? 2 : k < -0.3 ? 6 : k < 0.4 ? 5 : 3));
    }
  }
  return outline(s, INK);
}
/** Blown up: a drum-tight ball of velvet with stubs for fingers, tied off at the wrist, and a face on it. Each
 * hole it has got wears a plaster. sq: flat (above 0) or tall. */
function balloon({ size = 8, sq = 0, f = 0, holes = 0, sad = 0 } = {}) {
  const k = size / 8, rx = 43 * k * (1 + sq * 0.07), ry = 38 * k * (1 - sq * 0.09), R = 40 * k, cuffs = 6 + 7 * k;
  const W = Math.ceil(rx * 3 + 30), H = Math.ceil(ry * 2.9 + cuffs * 2 + 16), cx = W >> 1, by = H - 3, cy = by - cuffs - 5 - ry, s = createSprite(W, H, cx, by);
  cuff(s, cx, cy + ry - 1, 0, 1, cuffs * 0.8);
  limb(s, cx - rx * 0.72, cy + ry * 0.1, R * 0.27, cx - rx * 1.24, cy - ry * (0.2 + f * 0.05), R * 0.23, 0.5); // the thumb
  for (const [a, up, l] of [[0.66, 1.2, -0.7], [0.24, 1.46, -0.3], [-0.2, 1.48, 0], [-0.62, 1.26, 0.3]]) limb(s, cx + rx * a, cy - ry * 0.55, R * 0.29, cx + rx * a * 1.22, cy - ry * up, R * 0.235, l);
  ring(s, Math.round(cx - rx * 0.24), Math.round(cy - ry * 1.2));
  for (let y = Math.floor(-ry); y <= ry; y++) for (let x = Math.floor(-rx); x <= rx; x++) {
    const nx = x / rx, ny = y / ry, q = nx * nx + ny * ny;
    if (q > 1) continue;
    const lit = -0.5 * nx - 0.62 * ny + 0.6 * Math.sqrt(1 - q);
    let v = q > 0.965 && lit < 0.4 ? 1 : 2.3 + lit * 3.7;
    if (nx < -0.38 && nx > -0.62 && ny < -0.3 && ny > -0.62) v = 7; // a shine on it
    if (size > 3 && Math.abs(ny + 0.02) > 0.62 && Math.abs(nx) < 0.62 && Math.abs((nx * 6) % 2) < 0.24 && (y & 3) < 2) v = ny > 0 ? 1 : 6; // stitches under strain
    px(s, cx + x, cy + y, V(Math.round(v)));
  }
  const E = Math.max(2, Math.round(7 * k)), ink = idx('ink', 0), white = idx('ui-parchment', 7), ex = Math.round(15 * k), ey = Math.round(cy - 5 * k), T = Math.max(1, Math.round(2.6 * k));
  for (const d of [-1, 1]) {
    ellipse(s, cx + d * ex, ey, E, E + 1, white, ink);
    ellipse(s, cx + d * ex - Math.round(E * 0.2) * (sad ? 0 : 1), ey + Math.round(E * (sad ? -0.25 : 0.3)), Math.max(1, E >> 1), Math.max(1, E >> 1), ink, ink);
    for (let x = -E - 1; x <= E + 1; x++) rect(s, cx + d * ex + x, ey - E - Math.round(5 * k) + Math.round((sad ? d * x : -d * x) * 0.5), 1, T, ink);
  }
  const mw = Math.round(13 * k), my = Math.round(cy + 13 * k);
  if (sad) ellipse(s, cx, my + 2, Math.max(2, Math.round(5 * k)), Math.max(2, Math.round(6 * k)), ink, ink);
  else for (let x = -mw; x <= mw; x++) { const y = Math.round((1 - (x / mw) ** 2) * 9 * k); rect(s, cx + x, my, 1, y + 1, ink); if (y > 3 && x % 5) rect(s, cx + x, my + 1, 1, Math.max(1, Math.round(3 * k)), white); }
  if (size > 3) [[-0.62, 0.42], [0.6, -0.42], [0.55, 0.5], [-0.1, -0.68], [-0.75, -0.08], [0.82, 0.08]].slice(0, holes).forEach(([a, b], i) => {
    const X = Math.round(cx + rx * a * 0.92), Y = Math.round(cy + ry * b * 0.92), L = Math.round(6 * k), g = i & 1 ? 1 : -1;
    for (const w of [1, -1]) for (let q = -L; q <= L; q++) for (let r = -2; r <= 2; r++) px(s, X + q, Y + Math.round(q * 0.6) * g * w + r, idx('ui-parchment', Math.abs(q) < 2 ? 4 : r === 2 ? 5 : 7));
  });
  return outline(trim(s), INK);
}
/** Its face for the round marker at the view's edge: a small raised glove. */
const mark = () => { const s = marked(); for (let i = 0; i < s.data.length; i++) { const v = s.data[i] - V(0); if (v >= 0 && v < 8) s.data[i] = idx('rose', v); } return s; };
const marked = () => map(['..v.v.v...', '.vVvVvV.v.', '.vVvVvVvV.', '.vVvVvVvV.', 'v.vVvvvvV.', 'vVvvvvvvu.', '.vvvyvvvu.', '..vvvvvu..', '..yyyyyy..', '.wWwWwWw..'], K, 4, 9);

export const sprites = { 'rival-hand': hand, 'rival-balloon': balloon, 'rival-loot': loot, 'rival-bag': bag, 'rival-tub': tub, 'rival-umbrella': umbrella, 'rival-basket': basket, 'rival-mark': mark };
const F = { walk: 4, run: 4, freeze: 1, kneel: 1, doff: 4 };
export const previews = {
  'rival-hand': [...Object.keys(KINDS).flatMap((pose) => Array.from({ length: F[pose] ?? 2 }, (_, f) => ({ pose, f }))), { pose: 'limp', soot: true }, { pose: 'hover', wet: true }],
  'rival-balloon': [1, 3, 5, 8].flatMap((size) => [{ size }, { size, sad: 1, holes: 4 }]).concat({ size: 8, sq: 2 }, { size: 8, sq: -2 }),
  'rival-loot': Object.keys(LOOT).map((what) => ({ what })),
};
