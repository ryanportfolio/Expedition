// Creature painter: the giant, a hill that got up one morning. A few big shapes that read at any zoom:
// a round boulder of a body, a wide head with two lit eyes, long arms ending in heavy fists, short
// thick legs. Moss lies over its head and shoulders, and one sprout grows from its crown: it stands up
// when the giant is pleased and hangs when it is not. Kind (`lean` 1): thick moss, flowers, a sprout in
// bloom. Cruel (-1): bare stone, glowing cracks, a burnt twig.
//
//   creature { pose, ph | frame, facing: 'se'|'sw'|'ne'|'nw', lean: -1|0|1, size: 0|1|2,
//              look: [x, y], blink, night, dir?, to?, toPh?, toDir?, mix?, arms?, armsPh?, bare? }
//   dung     {}                          what it leaves behind; feeds fields
//   giant-bed { lean }                   the nest of straw and moss it sleeps in
//   giant-note { kind }  what floats by its head: 'want' (hollow heart: it hopes for a stroke), 'heart', 'frown',
//              'up', 'down', 'spark' when it is taught, 'grow'
//
//   ph      position in the pose, 0 to CREATURE_FRAMES[pose], fractional (`frame` is the same, whole)
//   night   eyes and cracks shine like lit windows
//   size    how far it has grown; look: where the eyes point, each -1, 0 or 1
//   dir     walking poses: screen heading. 'a' along a tile axis (2:1, default), 'h' level, 'v' up or down
//   to, toPh, toDir, mix   blend from pose at ph (mix 0) to `to` at toPh (mix 1)
//   arms, armsPh           arms and face of another pose over these legs (petted while walking)
//   bare    leave out what the hands hold
// Every distinct set of options is one more sprite in the registry's cache, so callers round ph and mix.
//
// The anchor sits on the ground row midway between the feet (`contact` 'feet'), or under the body when
// it lies curled up asleep ('seat'). `se` shows the face, `ne` the back; `sw` and `nw` are mirrors.
import { idx } from '../palette.js';
import { createSprite, mirror } from '../sprite.js';
import { W, H, OX, OY, STONE, GLOW, lerp, add, reach, newCanvas, put, mark, ownerAt, boulder, limb, stroke, ring } from './creature-body.js';

export const CREATURE_FRAMES = Object.freeze({
  idle: 4, walk: 8, eat: 5, throw: 5, smash: 5, haul: 8, water: 4, play: 6, sleep: 4, poop: 3, weak: 8, happy: 4, hurt: 3,
  think: 4, ask: 4, offer: 4, wave: 4, scratch: 4, watch: 8, build: 4, uproot: 4, stomp: 4, dance: 8, load: 2, grump: 4, stretch: 4,
});
export const CREATURE_CONTACT = Object.freeze(Object.fromEntries(Object.keys(CREATURE_FRAMES).map((p) => [p, p === 'sleep' ? 'seat' : 'feet'])));
/** How big it is drawn at each size. It is born small and grows with good work. */
export const CREATURE_SIZES = Object.freeze([0.82, 0.92, 1.03]);
const FACINGS = ['se', 'sw', 'ne', 'nw'];
const TAU = Math.PI * 2;
const sizeOf = (s) => CREATURE_SIZES[Math.max(0, Math.min(2, Math.round(Number(s) || 0)))];

// ---- measurements, in px at scale 1 (about 76 px from soles to crown)
const BODY = { y: -34, rx: 20, ry: 18.5 }, HEAD = { up: 28, rx: 16.5, ry: 13.5 };
const SHOULDER = { x: 17.5, y: -8 }, UPPER = 14, FORE = 13, HIP = { x: 9, y: 12 };
const ID = { legA: 1, legB: 2, footA: 3, footB: 4, body: 5, head: 6, armA: 7, armB: 8, handA: 9, handB: 10, prop: 11, sprout: 12, air: 64 };

// ---- poses: rig targets in `se` terms (+x forward, up negative). Hands: rA / rB are measured from the
// shoulder, hA / hB from the ground.
const BASE = {
  root: [0, 0], lean: 0.06, head: [0, 0], tilt: 0, rA: [-8, 24], rB: [7, 24], hA: null, hB: null, fA: [-10, 0], fB: [10, 0],
  poleA: [-1, 0.2], poleB: [1, 0.2], eyes: 'open', mouth: 'calm', brow: 0, sprout: 0.6, front: '', prop: null, k: 0, look: null, blush: false, seat: false,
};
const wave = (ph, n, off = 0) => Math.sin(((ph / n) + off) * TAU);

const LOOPS = {
  idle(p) { const b = 0.5 - 0.5 * wave(p, 4, 0.25); return { root: [0, 0.8 - 1.6 * b], head: [0, -0.6 * b], rA: [-8 - b, 24], rB: [7 + b, 24], mouth: 'smile' }; },
  // chin on fist, looking at what it means to do
  think(p) { return { head: [2, 1], tilt: 0.1, hB: [15, -46], poleB: [0.3, 1], front: 'B', mouth: 'flat', brow: 1, sprout: 0.5 + 0.4 * wave(p, 4), look: [1, 0], rA: [-2, 21] }; },
  // stoops with its hands on its knees and holds out its head, eyes up, sprout wagging: was that good?
  ask(p) { const b = Math.abs(wave(p, 4)); return { root: [-2, 7 - b], lean: 0.34, head: [3, 6 - b], tilt: 0.12 + 0.05 * wave(p, 4), hA: [-10, -15], hB: [19, -16], poleA: [-1, -0.3], poleB: [1, -0.3], front: 'AB', eyes: 'wide', look: [0, -1], mouth: 'smile', sprout: 0.55 + 0.45 * wave(p, 1), fA: [-13, 0], fB: [10, 0] }; },
  // the hand is close: shuts its eyes and pushes its head into it
  offer(p) { const b = wave(p, 4); return { root: [0, 8], lean: 0.42, head: [5 + b, 4 - 1.2 * Math.abs(b)], tilt: 0.2 + 0.09 * b, hA: [-8, -14], hB: [21, -15], poleA: [-1, -0.3], poleB: [1, -0.3], front: 'AB', eyes: 'glad', mouth: 'smile', sprout: 0.5 + 0.5 * wave(p, 1), blush: true, fA: [-13, 0], fB: [10, 0] }; },
  wave(p) { return { lean: -0.04, tilt: 0.1, hB: [30 + 5 * wave(p, 2), -66 + 1.5 * wave(p, 1)], poleB: [1, 0.4], eyes: 'glad', mouth: 'grin', sprout: 1, blush: true }; },
  scratch(p) { return { head: [-1, 0], tilt: -0.14, hA: [-16 + 2 * wave(p, 1), -63 + 1.5 * wave(p, 1, 0.25)], poleA: [-1, 0.2], front: 'A', eyes: 'half', mouth: 'flat', sprout: 0.4 + 0.4 * wave(p, 1) }; },
  // a butterfly dances round it and settles on its raised fist
  watch(p) {
    const near = p > 4 && p < 7, x = near ? 26 : 22 + 12 * wave(p, 4), y = near ? -56 : -66 - 7 * wave(p, 2.66);
    return { hB: [26, near || p > 3 ? -47 : -30], poleB: [1, 0.5], tilt: near ? 0.1 : -0.05, eyes: near ? 'wide' : 'open', mouth: near ? 'o' : 'smile', look: [1, near ? 0 : -1], fly: [x, y, p], sprout: 0.9 };
  },
  stretch(p) { const u = Math.sin((p / 4) * Math.PI); return { root: [0, -1.5 * u], lean: -0.1 * u, head: [0, -u], hA: [-24 - 4 * u, -40 - 30 * u], hB: [24 + 4 * u, -40 - 32 * u], poleA: [-1, 0], poleB: [1, 0], eyes: u > 0.4 ? 'shut' : 'half', mouth: u > 0.4 ? 'o' : 'flat', sprout: 1 }; },
  // arms folded, foot tapping: what it does with its spare time when raised cruel
  grump(p) { return { head: [0, 1], hA: [8, -35], hB: [-7, -31], poleA: [-1, 1], poleB: [1, 1], front: 'AB', eyes: 'half', mouth: 'frown', brow: 2, sprout: 0.2, fB: [11, Math.min(0, -2.5 * wave(p, 2))] }; },
  sleep(p) { const b = 0.5 - 0.5 * wave(p, 4, 0.25); return { seat: true, root: [-4, 11 - b * 1.2], lean: 0.35, head: [12, 27 - b * 0.5], tilt: 0.3, hA: [13, -9], hB: [24, -10], poleA: [-1, 1], poleB: [1, -0.5], front: 'A', fA: [-15, 0], fB: [2, 0], eyes: 'shut', mouth: 'smile', sprout: 0.1 + 0.2 * b, z: p }; },
  water(p) { const s = wave(p, 4); return { lean: 0.14, head: [2, 1.5], tilt: 0.1, hA: [-24, -31], poleA: [-1, -0.2], hB: [31, -38 + s], poleB: [0.4, 1], front: 'B', prop: 'pot', k: p, look: [1, 1], mouth: 'smile' }; },
  // fists on the site, one after the other
  build(p) {
    // 0 down on the work, 1 raised high
    const blow = (q) => { q = ((q % 4) + 4) % 4; return q < 2 ? lerp(0.3, 1, Math.sin((q / 2) * Math.PI / 2)) : q < 2.4 ? 1 - ((q - 2) / 0.4) ** 2 : lerp(0, 0.3, (q - 2.4) / 1.6); };
    const a = blow(p), b = blow(p + 2);
    return { root: [2, 1 + (Math.min(a, b) < 0.15 ? 1.5 : 0)], lean: 0.2, head: [2, 1], tilt: 0.08, hA: [lerp(7, -19, a), lerp(-19, -68, a)], hB: [lerp(34, 27, b), lerp(-16, -70, b)], poleA: [-1, 0.2], poleB: [1, 0], front: a < 0.6 ? 'A' : '', look: [1, 1], mouth: 'flat', brow: 1, fA: [-12, 0], fB: [10, 0] };
  },
  play(p) { const s = wave(p, 6); return { root: [0, -1], tilt: 0.08 * s, hA: [-18, -48 - 9 * s], hB: [22, -48 + 9 * s], front: 'AB', eyes: 'glad', mouth: 'grin', prop: 'ball', k: p, sprout: 1, blush: true }; },
  dance(p) {
    const s = wave(p, 4), up = Math.abs(wave(p, 4)), side = p < 4 ? 1 : -1;
    return { root: [3 * s, -2.5 * up], lean: 0.1 * s, tilt: -0.14 * s, hA: [-27 + 3 * s, side > 0 ? -64 : -34], hB: [28 + 3 * s, side > 0 ? -34 : -64], poleA: [-1, 0.4], poleB: [1, 0.4], fA: [-10, s > 0.2 ? -5 * s : 0], fB: [10, s < -0.2 ? 5 * s : 0], eyes: 'glad', mouth: 'grin', sprout: 0.6 + 0.4 * s, blush: true };
  },
  happy(p) { const u = Math.abs(wave(p, 4)); return { root: [0, -2.5 * u], lean: -0.05, head: [0, -1 - u], tilt: 0.1 * wave(p, 4), hA: [-22, -48 - 7 * u], hB: [24, -48 - 7 * u], poleA: [-1, 0.6], poleB: [1, 0.6], eyes: 'glad', mouth: 'grin', sprout: 1, blush: true }; },
  poop(p) { const d = 0.5 + 0.5 * wave(p, 3); return { root: [-2, 11 + d], lean: 0.12, hA: [-13, -20], hB: [16, -20], front: 'AB', eyes: 'shut', mouth: 'flat', brow: 1, sprout: 0.4 + 0.4 * d, fA: [-13, 0], fB: [12, 0] }; },
};

// One-shot poses: keyframes the caller plays through once.
const KEYS = {
  eat: [
    { lean: 0.3, root: [2, 4], hB: [30, -14], poleB: [1, -0.5], prop: 'leaves', look: [1, 1], mouth: 'calm' },
    { lean: 0.1, hB: [27, -38], front: 'B', prop: 'leaves', mouth: 'o', look: [1, 0] },
    { hB: [17, -50], poleB: [1, 0.8], front: 'B', prop: 'leaves', mouth: 'grin' },
    { hB: [16, -47], poleB: [1, 0.8], front: 'B', eyes: 'shut', mouth: 'munch', sprout: 0.9 },
    { hB: [14, -30], front: 'B', eyes: 'glad', mouth: 'munch', sprout: 1 },
  ],
  throw: [
    { lean: -0.05, hA: [-24, -46], hB: [22, -34], prop: 'stone', look: [1, 0] },
    { root: [-2, 1], lean: -0.2, hA: [-26, -66], hB: [26, -42], prop: 'stone', look: [1, -1], mouth: 'flat' },
    { lean: 0, hA: [-6, -78], hB: [24, -36], prop: 'stone', look: [1, -1], mouth: 'flat' },
    { root: [3, 1], lean: 0.22, hA: [28, -56], front: 'A', hB: [12, -28], look: [1, -1], mouth: 'o' },
    { root: [4, 2], lean: 0.28, hA: [26, -28], front: 'A', look: [1, 0], mouth: 'smile' },
  ].map((k) => ({ fA: [-12, 0], fB: [11, 0], ...k })),
  smash: [
    { lean: -0.12, hA: [-16, -72], hB: [16, -74], brow: 2, mouth: 'frown' },
    { root: [-1, -1], lean: -0.2, hA: [-14, -78], hB: [12, -80], brow: 2, mouth: 'o' },
    { root: [2, 3], lean: 0.2, hA: [18, -52], hB: [30, -52], front: 'AB', brow: 2, mouth: 'o' },
    { root: [4, 9], lean: 0.42, hA: [22, -8], hB: [34, -8], poleA: [0, -1], poleB: [1, -1], front: 'AB', brow: 2, mouth: 'frown', eyes: 'shut' },
    { root: [3, 7], lean: 0.36, hA: [22, -12], hB: [32, -12], front: 'AB', brow: 2, mouth: 'frown' },
  ].map((k) => ({ fA: [-12, 0], fB: [11, 0], ...k })),
  // wraps both arms round a trunk, heaves, and has it
  uproot: [
    { root: [3, 5], lean: 0.24, head: [2, 2], hA: [9, -22], hB: [33, -26], front: 'AB', look: [1, 0], mouth: 'flat' },
    { root: [0, 7], lean: 0.1, tilt: -0.1, hA: [8, -21], hB: [32, -25], front: 'AB', eyes: 'shut', mouth: 'flat', brow: 1, sprout: 0.3 },
    { root: [-3, 4], lean: -0.14, tilt: -0.16, hA: [6, -25], hB: [29, -29], front: 'AB', eyes: 'shut', mouth: 'grit', brow: 2, sprout: 0.9 },
    { root: [-2, 0], lean: -0.1, hA: [6, -36], hB: [26, -44], front: 'AB', eyes: 'wide', mouth: 'grin', sprout: 1 },
  ].map((k) => ({ fA: [-13, 0], fB: [10, 0], poleA: [-1, 1], poleB: [1, 1], ...k })),
  // a foot raised high and brought down flat
  stomp: [
    { root: [-3, 0], lean: -0.06, hA: [-28, -44], hB: [26, -46], fB: [16, -14], look: [1, 1], brow: 1, mouth: 'flat' },
    { root: [-4, -1], lean: -0.1, hA: [-29, -52], hB: [26, -54], fB: [18, -19], look: [1, 1], brow: 1, mouth: 'o' },
    { root: [2, 3], lean: 0.14, hA: [-26, -28], hB: [28, -26], fB: [17, 0], look: [1, 1], brow: 1, mouth: 'grit' },
    { root: [1, 1], lean: 0.08, fB: [16, 0], look: [1, 1], mouth: 'smile' },
  ],
  hurt: [
    { root: [-3, 1], lean: -0.14, head: [-1, 0], hA: [-4, -58], hB: [18, -56], front: 'AB', eyes: 'shut', mouth: 'o', sprout: 0 },
    { root: [-1, 3], lean: 0.14, head: [1, 4], tilt: 0.12, hA: [0, -26], hB: [9, -25], front: 'AB', eyes: 'sad', mouth: 'frown', look: [0, 1], sprout: -0.6 },
    { root: [0, 3], lean: 0.16, head: [1, 5], tilt: 0.14, hA: [0, -25], hB: [9, -24], front: 'AB', eyes: 'sad', mouth: 'frown', look: [0, 1], sprout: -0.8 },
  ],
  // bending for a load (0) and standing with it hugged to the belly (1)
  load: [
    { root: [3, 8], lean: 0.34, head: [2, 2], hA: [14, -9], hB: [32, -9], poleA: [-1, 0], poleB: [1, 0], front: 'AB', look: [1, 1], fA: [-12, 0], fB: [11, 0] },
    { root: [0, 1], lean: 0, hA: [-13, -29], hB: [22, -29], poleA: [-1, 0.6], poleB: [1, 0.6], front: 'AB', prop: 'load', mouth: 'smile', fA: [-11, 0], fB: [11, 0] },
  ],
};

// ---- walking
const PLANTED = 0.6; // share of a stride each foot spends on the ground
const CYCLE = 8; // ph per stride (two steps), the same for every walking pose
const GAIT = {
  walk: { reach: 1, lift: 7, sink: 2.4, roll: 2.4, swing: 8 },
  haul: { reach: 0.9, lift: 5, sink: 3, roll: 2.8, swing: 0 },
  weak: { reach: 0.6, lift: 2, sink: 1.2, roll: 1.4, swing: 3 },
};
// Half of the planted foot's way under the body, by heading, in screen px (for facing south).
const HEADING = { a: [10, 5], h: [12, 0], v: [2.4, 6.5] };

/** Screen px of ground one stride covers, so a planted foot stays where it is. */
export function strideLength(pose, dir = 'a', size = 0) {
  const [x, y] = HEADING[dir];
  return (2 * GAIT[pose].reach * sizeOf(size) * (dir === 'v' ? y : Math.hypot(x, y))) / PLANTED;
}

/** Where a foot lands, in screen px from the anchor. A lands at ph 0, B half a stride later. */
export function plantOffset(pose, dir, facing, side, size = 0) {
  const [x, y] = HEADING[dir], r = GAIT[pose].reach * sizeOf(size);
  const sx = (side === 'A' ? -7 : 7) * sizeOf(size) + x * r;
  return [facing[1] === 'w' ? -sx : sx, facing[0] === 'n' ? -y * r : y * r];
}

/** A slow rolling walk: the weight goes over onto each foot as it lands. */
function gait(pose, t, dir, back) {
  const g = GAIT[pose], vx = HEADING[dir][0] * g.reach, vy = HEADING[dir][1] * g.reach * (back ? -1 : 1);
  const foot = (t0, base) => {
    const p = t0 - Math.floor(t0);
    if (p < PLANTED) { const k = 1 - (2 * p) / PLANTED; return [base + vx * k, vy * k]; }
    const u = (p - PLANTED) / (1 - PLANTED), k = -1 + 2 * u * u * (3 - 2 * u);
    return [base + vx * k, vy * k - g.lift * Math.sin(Math.PI * u ** 0.8)];
  };
  const over = Math.cos((t - 0.2) * TAU), drop = 0.5 + 0.5 * Math.cos((t - 0.07) * 2 * TAU), c = Math.cos((t - 0.05) * TAU) * g.swing;
  const q = {
    ...BASE, root: [-over * g.roll * 0.6, g.sink * drop - 1], lean: 0.1 - 0.05 * over, tilt: 0.05 * over, head: [1, 0.8 * drop],
    fA: foot(t, -7), fB: foot(t + 0.5, 7), rA: [-6 - c, 23 - Math.abs(c) * 0.3], rB: [6 + c, 23 - Math.abs(c) * 0.3], mouth: 'smile', sprout: 0.5 + 0.35 * Math.cos((t - 0.2) * 2 * TAU),
  };
  if (pose === 'haul') { const dy = q.root[1]; Object.assign(q, { lean: -0.02 - 0.04 * over, hA: [-13, -29 + dy], hB: [22, -29 + dy], poleA: [-1, 0.6], poleB: [1, 0.6], front: 'AB', prop: 'load' }); }
  if (pose === 'weak') Object.assign(q, { root: [q.root[0], q.root[1] + 4], lean: 0.26, head: [3, 4], tilt: 0.16, rA: [0 - c, 23], rB: [8 + c, 23], eyes: 'half', mouth: 'frown', sprout: -0.5 });
  return q;
}

function sample(pose, ph, dir, back) {
  if (!CREATURE_FRAMES[pose]) pose = 'idle';
  const n = GAIT[pose] ? CYCLE : CREATURE_FRAMES[pose];
  let p = Number(ph) || 0;
  p -= Math.floor(p / n) * n;
  if (GAIT[pose]) return settle(gait(pose, p / n, HEADING[dir] ? dir : 'a', back));
  if (LOOPS[pose]) return settle({ ...BASE, ...LOOPS[pose](p) });
  const keys = KEYS[pose], i = Math.floor(p), u = p - i, a = settle({ ...BASE, ...keys[i] });
  return u ? blend(a, settle({ ...BASE, ...keys[(i + 1) % n] }), u) : a;
}

const turn = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const bodyAt = (q) => [q.root[0], BODY.y + q.root[1]];
const shoulders = (q) => [-1, 1].map((s) => add(bodyAt(q), turn([s * SHOULDER.x, SHOULDER.y], q.lean)));

/** Hands measured from the shoulder become points, so any two poses can be mixed. */
function settle(q) {
  const [A, B] = shoulders(q);
  return { ...q, hA: q.hA ?? add(A, q.rA), hB: q.hB ?? add(B, q.rB) };
}
const MIXED = ['root', 'lean', 'head', 'tilt', 'hA', 'hB', 'fA', 'fB', 'poleA', 'poleB', 'sprout'];
function blend(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = { ...(t < 0.5 ? a : b) }; // face, what it holds and what is in front come from the nearer pose
  for (const k of MIXED) out[k] = Array.isArray(a[k]) ? [lerp(a[k][0], b[k][0], t), lerp(a[k][1], b[k][1], t)] : lerp(a[k], b[k], t);
  return out;
}

function poseOf(o, back) {
  const pose = o.pose ?? 'idle', ph = o.ph ?? (((Math.floor(Number(o.frame) || 0) % (CREATURE_FRAMES[pose] ?? 4)) + 99 * (CREATURE_FRAMES[pose] ?? 4)) % (CREATURE_FRAMES[pose] ?? 4));
  let q = sample(pose, ph, o.dir, back);
  if (o.arms) {
    const a = sample(o.arms, o.armsPh, 'a', back), dy = q.root[1] - a.root[1];
    q = { ...q, hA: add(a.hA, [0, dy]), hB: add(a.hB, [0, dy]), poleA: a.poleA, poleB: a.poleB, front: a.front, eyes: a.eyes, mouth: a.mouth, sprout: a.sprout, blush: a.blush, look: a.look, prop: null };
  }
  if (o.to) q = blend(q, sample(o.to, o.toPh, o.toDir ?? o.dir, back), Math.min(1, Math.max(0, Number(o.mix) || 0)));
  if (o.bare) q = { ...q, prop: null };
  return q;
}

/** Middle of a hand in screen px from the anchor, for the opts of a drawn sprite. */
export function creatureHand(opts, side = 'A') {
  const k = sizeOf(opts.size), q = poseOf(opts, opts.facing?.[0] === 'n'), [A, B] = shoulders(q);
  const p = side === 'A' ? reach(A, q.hA, UPPER, FORE, q.poleA).end : reach(B, q.hB, UPPER, FORE, q.poleB).end;
  return [(opts.facing?.[1] === 'w' ? -p[0] : p[0]) * k, p[1] * k];
}

// ---- skins
const MOSS = (s) => idx('foliage', Math.max(1, Math.min(6, s)));
const FRINGE = [0.1, 0.24, 0.02, 0.3, 0.14, 0.2, 0, 0.26, 0.08, 0.22, 0.04, 0.16];
const hang = (u) => FRINGE[Math.floor((u + 1) * 7 + 12) % 12];
/** Moss from the top of a boulder down to `line` (v), hanging in tufts. */
const mossy = (line) => (u, v, t) => {
  const e = line + hang(u) - v;
  return e > 0 ? MOSS(e < 0.09 ? t - 1 : t) : undefined;
};
/** Glowing cracks across a boulder: [u, v] corners. */
const CRACKS = {
  body: [[[-0.75, -0.35], [-0.4, -0.1], [-0.5, 0.2], [-0.15, 0.5]], [[0.35, -0.75], [0.25, -0.4], [0.5, -0.15]], [[-0.5, 0.2], [-0.8, 0.35]]],
  head: [[[-0.45, -0.95], [-0.3, -0.6], [-0.5, -0.35]], [[0.35, -0.95], [0.25, -0.65]]],
};
const PITS = { body: [[-0.55, 0.42], [-0.45, 0.5], [0.6, 0.35], [-0.2, 0.72]], head: [[-0.72, 0.3], [-0.66, 0.42]] };

const LAMP = (s) => idx('glass', s); // the ramp the light pass lights up after dark
function flower(cv, x, y, kind) {
  const petal = idx(['plaster', 'rose', 'grain'][kind % 3], 6);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(cv, x + dx, y + dy, petal, ID.sprout);
  put(cv, x, y, idx('fire', 5), ID.sprout);
}

// ---- the face
const FACE = {
  smile: ['#.....#', '.#...#.', '..###..'],
  calm: ['.#...#.', '..###..'],
  flat: ['.#####.'],
  frown: ['..###..', '.#...#.'],
  o: ['..##..', '.#oo#.', '.#oo#.', '..##..'],
  grin: ['#######', '#ooooo#', '.#rrr#.', '..###..'],
  munch: ['.#####.', '#.....#', '.#####.'],
  grit: ['.#####.', '#w#w#w#', '.#####.'],
};
function mouth(cv, x, y, kind) {
  const rows = FACE[kind] ?? FACE.calm, w = rows[0].length, ink = STONE(0);
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch !== '.') mark(cv, x - (w >> 1) + i, y + j, ch === '#' ? ink : ch === 'r' ? idx('rose', 3) : ch === 'w' ? idx('plaster', 6) : idx('ink', 1), ID.head);
  }));
}
/** One eye, its middle at (x, y), w x h px. `out` is the side away from the nose: -1 or 1. */
function eye(cv, x, y, w, h, kind, look, out, lean, brow, shine) {
  const x0 = Math.round(x - w / 2), y0 = Math.round(y - h / 2), ink = STONE(0), dot = (dx, dy, c) => mark(cv, x0 + dx, y0 + dy, c, ID.head);
  if (kind === 'glad' || kind === 'shut') {
    const m = h >> 1;
    for (let i = -1; i <= w; i++) dot(i, kind === 'glad' ? m + (i < 1 || i >= w - 1 ? 1 : 0) + (i < 0 || i >= w ? 1 : 0) - 1 : m + (i < 1 || i >= w - 1 ? 0 : 1), ink);
    return;
  }
  const lid = kind === 'half' ? Math.round(h * 0.45) : lean < 0 && kind !== 'wide' ? 1 : 0;
  for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) {
    const edge = i < 0 || j < 0 || i >= w || j >= h, side = i <= 0 || i >= w - 1;
    if ((i < 0 || i >= w) && (j < 1 || j >= h - 1)) continue;
    // a round eye: the white stops a pixel short in its corners, under a dark upper lid
    if (!edge && side && (j === 0 || j === h - 1)) { dot(i, j, j ? STONE(2) : ink); continue; }
    if (edge) { if (j < 0 ? !side : true) dot(i, j, j < 0 ? ink : STONE(2)); continue; }
    dot(i, j, shine(j === h - 1 ? 6 : lean < 0 ? 6 : 7));
  }
  const pw = kind === 'wide' ? w - 2 : w - 2, ph = Math.min(h - 1, kind === 'wide' ? h - 2 : h - 2);
  const px = 1 + look[0], py = Math.max(0, Math.min(h - ph, 1 + look[1]));
  for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) if (px + i >= 0 && px + i < w) dot(px + i, py + j, lean < 0 ? idx('ink', 0) : idx('ink', j > ph - 2 ? 1 : 0));
  dot(Math.max(0, px), py, shine(7)); // the light in it
  for (let j = -1; j < lid; j++) for (let i = -1; i <= w; i++) dot(i, j, j === lid - 1 ? ink : STONE(4));
  // sad and angry lids slope across the eye
  const slope = kind === 'sad' ? out : brow > 1 || lean < 0 ? -out : 0;
  if (slope) for (let i = 0; i < w; i++) { const d = Math.round(((slope > 0 ? i : w - 1 - i) / (w - 1)) * 2); for (let j = -1; j < d; j++) dot(i, j, j === d - 1 ? ink : STONE(4)); }
}

/** A brow ridge: a lit ledge over the eyes. Raised (1) or drawn down (2). */
function drawFace(cv, c, q, o, k) {
  const at = (x, y) => add(c, turn([x * k, y * k], q.tilt)), look = q.look ?? o.look ?? [0, 0];
  const L = at(-2.5, 1.5), R = at(9, 1.5), w = k < 1 ? 5 : 6, h = k < 0.9 ? 6 : k < 1 ? 7 : 8;
  const kind = o.blink && (q.eyes === 'open' || q.eyes === 'wide' || q.eyes === 'sad') ? 'shut' : q.eyes;
  eye(cv, L[0], L[1], w, h, kind, look, -1, o.lean, q.brow, o.shine);
  eye(cv, R[0], R[1], w, h, kind, look, 1, o.lean, q.brow, o.shine);
  if (q.brow) for (const [p, s] of [[L, -1], [R, 1]]) for (let i = -3; i <= 3; i++) {
    const y = p[1] - h / 2 - 2.5 + (q.brow > 1 ? -s * i * 0.4 : s * i * 0.2) + (q.brow > 1 ? 1 : 0);
    mark(cv, p[0] + i, y, STONE(1), ID.head); mark(cv, p[0] + i, y - 1, STONE(6), ID.head);
  }
  if (q.blush && o.lean >= 0) for (const p of [at(-7.5, 6.5), at(13, 6.5)]) for (let i = 0; i < 3; i++) mark(cv, p[0] + i - 1, p[1], idx('rose', 5), ID.head);
  const m = at(3.4, 7.4);
  mouth(cv, Math.round(m[0]), Math.round(m[1]), o.lean < 0 && (q.mouth === 'smile' || q.mouth === 'calm') ? 'flat' : q.mouth);
}

/** The sprout on its crown. v 1: straight up; 0: leaning; -1: hanging. */
function drawSprout(cv, root, v, o, k) {
  const a = lerp(2.5, 0.12, (v + 1) / 2), L = 9 * k, pts = [root];
  for (let i = 1; i <= 4; i++) { const b = a * (i / 4) ** 0.8, p = pts[i - 1]; pts.push([p[0] + Math.sin(b) * (L / 4), p[1] - Math.cos(b) * (L / 4)]); }
  const tip = pts[4], burnt = o.lean < 0;
  stroke(pts, (x, y, i) => { put(cv, x, y, burnt ? idx('bark', 1) : idx('foliage', 4), ID.sprout); if (i < 4) put(cv, x + 1, y, burnt ? idx('bark', 2) : idx('foliage', 3), ID.sprout); });
  if (burnt) {
    stroke([pts[2], add(pts[2], [-3 * k, -3 * k])], (x, y) => put(cv, x, y, idx('bark', 1), ID.sprout));
    put(cv, tip[0], tip[1], GLOW(5), ID.sprout); put(cv, tip[0], tip[1] - 1, GLOW(6), ID.sprout);
    return;
  }
  const leaf = (p, dx, dy, len) => {
    const n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
    for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) {
      const t = (x * ux + y * uy) / len, s = (y * ux - x * uy) / (len * 0.36);
      if (t < 0 || t > 1 || Math.abs(s) > Math.sin(Math.PI * t ** 0.8)) continue;
      put(cv, p[0] + x, p[1] + y, idx('foliage', Math.abs(s) < 0.3 ? 5 : s * (ux > 0 ? 1 : -1) < 0 ? 7 : 6), ID.sprout);
    }
  };
  const d = 0.9 * v;
  leaf(tip, 1, -0.5 * d + 0.25, 7 * k); leaf(tip, -1, -0.5 * d + 0.25, 7 * k);
  if (o.lean > 0) flower(cv, Math.round(tip[0]), Math.round(tip[1] - 2), 1);
}

// ---- what it holds and what is in the air round it
function drawLoad(cv, c, k, kind) {
  if (kind === 'rock') { boulder(cv, ID.prop, c[0], c[1] - 4 * k, 13 * k, 11 * k, { n: 2.8, rot: 0.2, skin: (u, v, t) => (Math.abs(u - 0.2 + v * 0.5) < 0.09 && v > -0.6 ? idx('copper', 5) : idx('rock', t)) }); return; }
  // a trunk with bark, a pale sawn end and a leafy stub
  const x0 = c[0] - 35 * k, x1 = c[0] + 33 * k, r = 7.4 * k, slope = -0.12;
  for (let x = Math.floor(x0); x <= x1; x++) for (let y = -11; y <= 11; y++) {
    const cy = c[1] + (x - c[0]) * slope, d = (Math.floor(cy) + y + 0.5 - cy) / r;
    if (Math.abs(d) > 1) continue;
    const Y = Math.floor(cy) + y, rim = Math.abs(d) > 1 - 1 / r;
    const line = (x + Math.floor(d * 3) * 5) % 9 === 0;
    put(cv, x, Y, idx('bark', rim ? 1 : line ? 2 : d < -0.3 ? 5 : d < 0.35 ? 4 : 3), ID.prop);
  }
  const ex = x1, ey = c[1] + (x1 - c[0]) * slope;
  for (let y = -8; y <= 8; y++) for (let x = -4; x <= 4; x++) {
    const d = Math.hypot((x + 0.5) / (3.4 * k), (y + 0.5) / r);
    if (d <= 1) put(cv, ex + x, ey + y, d > 0.75 ? idx('bark', 1) : idx('thatch', d > 0.45 ? 6 : d > 0.25 ? 5 : 7), ID.prop);
  }
  for (const [dx, dy, s] of [[-2, -8, 6], [-1, -9, 6], [0, -9, 5], [1, -8, 5], [-1, -8, 5], [0, -8, 4], [0, -7, 4], [-1, -7, 4]]) put(cv, x0 + 8 + dx, c[1] + 3 + dy, idx('foliage', s), ID.prop);
}
function drawPot(cv, c, k, ph, back) {
  const x = c[0], y = c[1];
  boulder(cv, ID.prop, x, y, 9.5 * k, 8.5 * k, { rot: 0.55, n: 2.3, skin: (u, v, t) => (v < -0.62 ? idx('clay', v < -0.8 ? 6 : 2) : v < -0.28 && v > -0.5 ? idx('plaster', t) : idx('clay', t)) });
  const lip = [x + 9.5 * k, y - 3 * k], ground = 2 * k + (back ? -6 : 2);
  for (let j = 0; j < 7; j++) { // water, falling in an arc in three strands
    const t0 = (j + ph) % 7 / 7;
    for (let s = 0; s < 4; s++) for (let e = 0; e < 5; e++) {
      const t = Math.min(1, t0 + e * 0.025 + s * 0.06), wx = lip[0] + (3 + s * 3.6) * t * k, wy = lip[1] + (ground - lip[1]) * t * t;
      put(cv, wx, wy, idx('water', e > 3 ? 7 : e > 1 ? 6 : 5), ID.air);
      if (e > 1) put(cv, wx + 1, wy, idx('water', e > 3 ? 6 : 4), ID.air);
    }
  }
  for (const [dx, s] of [[-2, 6], [2, 7], [7, 7], [12, 6], [15, 5]]) put(cv, lip[0] + dx * k, ground - ((Math.floor(ph * 2) + dx) & 1 ? 2 : 0), idx('water', s), ID.air);
}
function drawProp(cv, q, o, k, hands) {
  const [A, B] = hands, mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  if (q.prop === 'load') drawLoad(cv, [mid[0], mid[1] - 2 * k], k, o.load);
  else if (q.prop === 'pot') drawPot(cv, [B[0] + 6 * k, B[1] - 7 * k], k, q.k, o.back);
  else if (q.prop === 'leaves') {
    for (let y = -6; y <= 5; y++) for (let x = -7; x <= 7; x++) { const d = Math.hypot(x / 7, y / 6) + (((x * 5 + y * 3) & 3) ? 0 : 0.18); if (d < 1) put(cv, B[0] + (x + 2) * k, B[1] + (y - 7) * k, idx('foliage', d > 0.8 ? 1 : x + y < -4 ? 6 : x + y < 2 ? 5 : 3), ID.prop); }
  } else if (q.prop === 'stone') boulder(cv, ID.prop, A[0], A[1] - 8 * k, 6 * k, 5.5 * k, { skin: (u, v, t) => idx('rock', t) });
  else if (q.prop === 'ball') { // a hay ball tossed from hand to hand
    const t = (q.k % 3) / 3, back = q.k >= 3, x = lerp(A[0], B[0], back ? 1 - t : t), y = -64 * k - 18 * k * Math.sin(Math.PI * t);
    boulder(cv, ID.prop, x, y, 5 * k, 5 * k, { n: 2, skin: (u, v, t2) => (Math.abs(u + v * 0.4) < 0.16 ? idx('rose', 4) : idx('grain', t2)) });
  }
}
function drawAir(cv, q, k) {
  if (q.fly) { // a butterfly: wings open and shut
    const [x, y, p] = q.fly, open = Math.floor(p * 4) % 2 === 0, c = (s) => idx('rose', s);
    for (const [dx, dy, s] of open ? [[-2, -1, 6], [-1, -1, 5], [-2, 0, 5], [-1, 0, 6], [1, -1, 5], [2, -1, 6], [1, 0, 6], [2, 0, 5], [-1, 1, 4], [1, 1, 4]] : [[-1, -2, 6], [-1, -1, 6], [-1, 0, 5], [1, -1, 4]]) put(cv, Math.round(x * k) + dx, Math.round(y * k) + dy, c(s), ID.air);
    for (const dy of [-1, 0, 1]) put(cv, Math.round(x * k), Math.round(y * k) + dy, idx('ink', 0), ID.air);
  }
  if (q.z !== undefined) for (let i = 0; i < 2; i++) { // Zs drifting up
    const t = (q.z / 4 + i * 0.5) % 1, n = t < 0.4 ? 3 : 4, x = Math.round((26 + 7 * Math.sin(t * 5)) * k), y = Math.round((-34 - 26 * t) * k);
    if (t > 0.92) continue;
    for (let j = 0; j < n; j++) { put(cv, x + j, y, idx('plaster', 7), ID.air); put(cv, x + j, y + n - 1, idx('plaster', 7), ID.air); put(cv, x + n - 1 - j, y + j, idx('plaster', 7), ID.air); }
  }
}

// ---- putting it together
function paint(opts = {}) {
  const facing = FACINGS.includes(opts.facing) ? opts.facing : 'se', back = facing[0] === 'n';
  const o = { lean: Math.sign(Number(opts.lean) || 0), back, look: opts.look, blink: opts.blink, load: opts.load, shine: opts.night ? LAMP : GLOW }, k = sizeOf(opts.size);
  const q = poseOf(opts, back), cv = newCanvas(), G = -1; // G: the soles' row; the outline takes the one below
  const P = (p) => [p[0] * k, p[1] * k + G];
  const body = bodyAt(q), [SA, SB] = shoulders(q);
  const armA = reach(SA, q.hA, UPPER, FORE, q.poleA), armB = reach(SB, q.hB, UPPER, FORE, q.poleB);
  const head = add(add(body, turn([2, -HEAD.up], q.lean)), q.head);
  // se: the arm and leg on the left of the picture are nearer; ne: those on the right.
  const nearS = back ? 'B' : 'A', farS = back ? 'A' : 'B';
  const rough = (part, u, v) => PITS[part].some(([a, b]) => Math.abs(u - a) < 0.06 && Math.abs(v - b) < 0.06);

  const leg = (S) => {
    const f = P(S === 'A' ? q.fA : q.fB), hip = P(add(body, turn([(S === 'A' ? -1 : 1) * HIP.x, HIP.y], q.lean))), dark = S === farS ? 1 : 0;
    limb(cv, ID[`leg${S}`], hip, [f[0], f[1] - 6 * k], 7 * k, 7.2 * k, { dark });
    boulder(cv, ID[`foot${S}`], f[0] + 1.5 * k, f[1] - 4.6 * k, 9 * k, 4.8 * k, { n: 2.6, dark });
    if (!back) for (const t of [2.5, 6]) mark(cv, f[0] + t * k, f[1] - 2, STONE(1), ID[`foot${S}`]);
  };
  const arm = (S) => {
    const a = S === 'A' ? armA : armB, sh = P(S === 'A' ? SA : SB), j = P(a.joint), e = P(a.end), dark = S === farS ? 1 : 0, id = ID[`arm${S}`];
    limb(cv, id, sh, j, 6 * k, 5.4 * k, { dark });
    limb(cv, id, j, e, 5.4 * k, 6.6 * k, { dark });
    const dir = Math.atan2(e[1] - j[1], e[0] - j[0]), hid = ID[`hand${S}`];
    boulder(cv, hid, e[0], e[1], 8.2 * k, 7.4 * k, { n: 2.7, dark, rot: dir - Math.PI / 2 });
    // two creases make it a fist
    for (const s of [-2, 1.6]) for (let t = 2.2; t < 6; t += 0.7) mark(cv, e[0] + (Math.cos(dir) * t - Math.sin(dir) * s) * k, e[1] + (Math.sin(dir) * t + Math.cos(dir) * s) * k, STONE(1), hid);
    if (o.lean >= 0) for (let y = -7; y < 2; y++) for (let x = -7; x < 7; x++) if (Math.hypot(x, y + 2) < 4 + (x & 1) + o.lean) mark(cv, sh[0] + x * k, sh[1] + (y - 1) * k, MOSS(y < -4 ? 6 : y < -2 ? 5 : 4) - (dark ? 1 : 0), id);
  };
  const cracks = (part, c, rx, ry, rot) => {
    if (o.lean >= 0) return;
    for (const line of CRACKS[part]) stroke(line.map(([u, v]) => add(c, turn([u * rx, v * ry], rot))), (x, y, i) => { mark(cv, x, y, o.shine(6 - (i % 5 === 4 ? 1 : 0)), ID[part]); mark(cv, x, y + 1, o.shine(3), ID[part]); });
  };

  const front = back ? '' : q.front; // arms drawn over the face and body
  const hands = [P(armA.end), P(armB.end)];
  if (back) { if (q.prop) drawProp(cv, q, o, k, hands); if (q.front) { arm('A'); arm('B'); } }
  if (!(back && q.front) && !front.includes(farS)) arm(farS);
  leg(farS); leg(nearS);
  const bc = P(body), moss = o.lean > 0 ? (back ? 0.1 : -0.32) : o.lean < 0 ? -9 : back ? -0.2 : -0.52;
  boulder(cv, ID.body, bc[0], bc[1], BODY.rx * k, BODY.ry * k, { rot: q.lean, n: 2.7, taper: 0.09, skin: (u, v, t, x, y) => mossy(moss)(u, v, t, x, y) ?? (rough('body', u, v) ? STONE(2) : undefined) });
  cracks('body', bc, BODY.rx * k, BODY.ry * k, q.lean);
  if (!(back && q.front) && !front.includes(nearS)) arm(nearS);
  const hc = P(head), hm = o.lean > 0 ? (back ? 0.5 : -0.42) : o.lean < 0 ? -9 : back ? 0.1 : -0.55;
  // the shadow the head throws on what is under it
  for (let x = -14; x <= 14; x++) for (let y = 0; y < 3; y++) { const X = hc[0] + x * k + 2, Y = hc[1] + (HEAD.ry + y - Math.abs(x) * 0.25) * k; if (ownerAt(cv, X, Y) === ID.body) mark(cv, X, Y, STONE(2), ID.body); }
  boulder(cv, ID.head, hc[0], hc[1], HEAD.rx * k, HEAD.ry * k, { rot: q.tilt + q.lean * 0.3, n: 3, taper: -0.05, skin: (u, v, t, x, y) => mossy(hm)(u, v, t, x, y) ?? (!back && rough('head', u, v) ? STONE(3) : undefined) });
  cracks('head', hc, HEAD.rx * k, HEAD.ry * k, q.tilt);
  drawSprout(cv, add(hc, turn([-2 * k, -(HEAD.ry - 0.5) * k], q.tilt)), q.sprout, o, k);
  if (!back) drawFace(cv, hc, q, o, k);
  if (o.lean > 0) {
    const spots = back ? [[-9, -3, 0], [5, -8, 2], [9, 1, 1]] : [[-10, -9, 0], [9, -10, 2]];
    for (const [x, y, kind] of spots) { const p = add(hc, turn([x * k, y * k], q.tilt)); flower(cv, Math.round(p[0]), Math.round(p[1]), kind); }
    const s = add(P(SA), [-2 * k, -5 * k]); flower(cv, Math.round(s[0]), Math.round(s[1]), 1);
  }
  if (!back && q.prop && q.prop !== 'pot') drawProp(cv, q, o, k, hands);
  if (front.includes('B')) arm('B');
  if (!back && q.prop === 'pot') drawProp(cv, q, o, k, hands);
  if (front.includes('A')) arm('A');
  drawAir(cv, q, k);
  ring(cv);

  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (cv.data[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, s = createSprite(w, h, OX - x0, OY - 1 - y0);
  for (let y = 0; y < h; y++) s.data.set(cv.data.subarray((y + y0) * W + x0, (y + y0) * W + x1 + 1), y * w);
  const out = facing[1] === 'w' ? mirror(s) : s;
  out.contact = q.seat ? 'seat' : 'feet';
  // Where its crown is, from the anchor: what floats over it starts here (the raised arms come and go).
  out.crown = [(facing[1] === 'w' ? -1 : 1) * Math.round(hc[0]), Math.round(hc[1] - HEAD.ry * k)];
  return out;
}

/** What it leaves behind: a small dark heap with a shoot in it. */
function paintDung() {
  const s = createSprite(9, 7, 4, 6), key = { a: idx('dirt', 4), b: idx('dirt', 3), c: idx('bark', 2), k: idx('ink', 1), g: idx('foliage', 6) };
  ['....g....', '...gg.g..', '...kagk..', '..kabbk..', '.kabbcck.', 'kabbccck.', '.kkkkkk..'].forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) s.data[y * s.w + x] = key[ch]; }));
  return s;
}

/** The nest it sleeps in: a ring of straw and moss on worn ground, flowers in it when it is kind. */
function paintBed({ lean = 0 } = {}) {
  const s = createSprite(82, 43, 41, 21);
  for (let y = 0; y < 43; y++) for (let x = 0; x < 82; x++) {
    const a = Math.atan2((y - 21) * 2, x - 41), d = Math.hypot((x - 40.5) / 40, (y - 21) / 20.5) + 0.05 * Math.sin(a * 9) + 0.03 * Math.sin(a * 23);
    if (d > 1) continue;
    const n = (x * 7 + y * 13 + (x ^ y) * 3) % 11;
    let c;
    if (d < 0.68) c = idx('thatch', n < 2 ? 4 : n < 5 ? 6 : 5);
    else if (d > 0.95) c = idx(lean < 0 ? 'bark' : 'foliage', 1);
    else c = lean < 0 ? idx('bark', n < 4 ? 2 : 3) : idx(n < 3 ? 'thatch' : 'foliage', n < 3 ? 6 : y < 14 ? 6 : n < 7 ? 5 : 4);
    if (d >= 0.68 && d < 0.73) c = idx('thatch', 2);
    s.data[y * 82 + x] = c;
  }
  if (lean >= 0) for (const [x, y, p] of [[10, 15, 'plaster'], [27, 5, 'rose'], [60, 6, 'plaster'], [73, 26, 'rose'], [18, 34, 'grain'], [49, 38, 'plaster']]) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s.data[(y + dy) * 82 + x + dx] = idx(p, 6);
    s.data[y * 82 + x] = idx('fire', 5);
  }
  return s;
}

const NOTES = {
  heart: ['.kkk.kkk.', 'kHhkkhhhk', 'kHhhhhhhk', 'khhhhhhdk', '.khhhhdk.', '..khhdk..', '...kdk...', '....k....'],
  frown: ['..kkkkk..', '.kbbbbbk.', 'kbbbbbbck', 'kbkbbkbck', 'kbbbbbbck', 'kbbkkkbck', 'kbkbbbkck', '.kcccck..', '..kkkk...'],
  up: ['....k....', '...kgk...', '..kGggk..', '.kGgggdk.', 'kkkGgdkkk', '..kGgdk..', '..kGgdk..', '..kkkkk..'],
  down: ['..kkkkk..', '..kRrsk..', '..kRrsk..', 'kkkRrskkk', '.kRrrrsk.', '..kRrsk..', '...ksk...', '....k....'],
  want: ['.kkk.kkk.', 'kwwkkwwwk', 'kw.....wk', 'kw.....wk', '.kw...wk.', '..kw.wk..', '...kwk...', '....k....'],
  spark: ['.k.k.', 'khkhk', 'khhhk', '.khk.', '..k..'],
  grow: ['....k....', '...kyk...', '...kyk...', 'kkkkyykkk', 'kyyyyyyyk', '.kyyyyyk.', '..kyyyk..', '.kyykyyk.', '.kkk.kkk.'],
};
const NOTE_KEY = { k: ['ui-ink', 0], H: ['rose', 7], h: ['rose', 5], d: ['rose', 3], b: ['lightning', 5], c: ['lightning', 3], G: ['heal', 6], g: ['heal', 5], R: ['fire', 5], r: ['fire', 3], s: ['fire', 2], y: ['fire', 6], w: ['rose', 7] };
NOTE_KEY.d = ['rose', 3];
function paintNote({ kind = 'heart' } = {}) {
  const rows = NOTES[kind], w = rows[0].length, s = createSprite(w, rows.length, w >> 1, rows.length - 1);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { const c = kind === 'up' && ch === 'd' ? ['heal', 3] : NOTE_KEY[ch]; if (c) s.data[y * w + x] = idx(...c); }));
  return s;
}

export const sprites = { creature: paint, dung: paintDung, 'giant-bed': paintBed, 'giant-note': paintNote };
export const previews = {
  creature: [
    ...Object.keys(CREATURE_FRAMES).map((pose) => ({ pose, frame: 1, facing: 'se', lean: 0 })),
    ...[-1, 1].flatMap((lean) => ['se', 'ne'].map((facing) => ({ pose: 'idle', frame: 0, facing, lean }))),
    ...[1, 2].map((size) => ({ pose: 'idle', frame: 0, facing: 'se', lean: 0, size })),
  ],
  'giant-bed': [{ lean: 0 }, { lean: -1 }],
  'giant-note': Object.keys(NOTES).map((kind) => ({ kind })),
};
