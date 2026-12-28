// Creature painter: the giant, a hill that got up one morning. A few big shapes that read at any zoom:
// a round boulder of a body, a wide head with two lit eyes, long arms ending in heavy fists, short
// thick legs. Moss lies over its head and shoulders, and one sprout grows from its crown: it stands up
// when the giant is pleased and hangs when it is not. `lean` runs in whole steps from -5 to 5. Kind: the
// moss spreads and flowers open one after another, in the end the sprout's too. Cruel: the moss dries and
// goes, the sprout is a twig, cracks open, then glow.
//
//   creature { pose, ph | frame, facing: 'se'|'sw'|'ne'|'nw', lean: -5..5, size: 0|1|2,
//              fresh: 1|2 (what this lean brought just opens, or stands in full flame), tool: 'pot'|'mallet',
//              fine (the tool it has earned), gift: 'flower'|'stone', load: 'rock'|'stone'|'bread', ride, face,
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
  ready: 4, twirl: 8, proud: 4, tada: 4, hide: 4, peek: 4, duck: 4, sit: 4, present: 4, pick: 4, mourn: 4, five: 4, peekaboo: 8, guard: 4, eager: 4, marvel: 4,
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
  poleA: [-1, 0.2], poleB: [1, 0.2], eyes: 'open', mouth: 'calm', brow: 0, sprout: 0.6, front: '', prop: null, k: 0, look: null, blush: false, seat: false, ang: 0, toss: 0,
};
const wave = (ph, n, off = 0) => Math.sin(((ph / n) + off) * TAU);

const LOOPS = {
  idle(p) { const b = 0.5 - 0.5 * wave(p, 4, 0.25); return { root: [0, 0.8 - 1.6 * b], head: [0, -0.6 * b], rA: [-8 - b, 24], rB: [7 + b, 24], mouth: 'smile' }; },
  // the tool goes up where everybody can see it: off to work
  ready(p) { const b = Math.abs(wave(p, 4)); return { root: [0, -2 * b], lean: -0.08, head: [0, -1], hA: [-25, -31], poleA: [-1, -0.1], hB: [29, -60 - 3 * b], poleB: [1, 0.5], eyes: 'glad', mouth: 'grin', sprout: 1, prop: 'tool', ang: -0.35 }; },
  // what it is praised for it starts with a spin of the tool, up in the air
  twirl(p) { const b = Math.abs(wave(p, 8)); return { root: [0, -4 * b], lean: -0.1 * wave(p, 8), tilt: 0.12 * wave(p, 8), hA: [-30, -46], poleA: [-1, 0.4], hB: [24, -66], poleB: [1, 0.3], fB: [13, -5 * b], eyes: 'glad', mouth: 'grin', sprout: 1, blush: true, prop: 'tool', ang: (p / 8) * TAU * 2 - 0.35, toss: 8 * b }; },
  // done: fists on its hips, chest out, a slow nod
  proud(p) { const b = Math.abs(wave(p, 8)); return { root: [0, -1], lean: -0.13, head: [0, -1 + 2.5 * b], hA: [-26, -28], hB: [26, -28], poleA: [-1, -0.2], poleB: [1, -0.2], eyes: 'shut', mouth: 'grin', sprout: 1 }; },
  tada(p) { const b = Math.abs(wave(p, 4)); return { root: [0, -3 * b], lean: -0.08, tilt: 0.1 * wave(p, 4), hA: [-38, -58 - 3 * b], hB: [39, -58 - 3 * b], poleA: [-1, 0.6], poleB: [1, 0.6], fB: [16, 0], eyes: 'glad', mouth: 'grin', sprout: 1, blush: true }; },
  // a shaking ball with its arms over its head
  hide(p) { const j = wave(p, 1) * 0.8; return { root: [j, 14], lean: 0.2, head: [-1, 9], tilt: 0.1, hA: [-9, -52], hB: [14, -53], poleA: [-1, -0.2], poleB: [1, -0.2], front: 'AB', eyes: 'shut', mouth: 'grit', brow: 1, sprout: -0.9, fA: [-13, 0], fB: [12, 0] }; },
  // one look round the corner
  peek(p) { const u = Math.max(0, wave(p, 4, -0.1)) ** 0.5; return { root: [7 * u, 14 - 6 * u], lean: 0.12 + 0.24 * u, head: [2 + 5 * u, 7 - 6 * u], tilt: 0.24 * u, hA: [2, -26], hB: [20, -30], front: 'AB', eyes: 'wide', look: [1, 0], mouth: 'o', brow: 1, sprout: lerp(-0.8, 0.9, u), fA: [-13, 0], fB: [12, 0] }; },
  duck(p) { const j = wave(p, 1) * 0.7; return { root: [j, 6], lean: 0.1, head: [0, 4], hA: [-13, -60], hB: [18, -61], poleA: [-1, 0.2], poleB: [1, 0.2], front: 'AB', eyes: 'shut', mouth: 'grit', brow: 1, sprout: -0.7 }; },
  sit(p) { const s = wave(p, 4); return { root: [-2, 12], lean: -0.14, head: [0, 1.5], tilt: 0.05 * s, hA: [-29, -8], hB: [26, -9], poleA: [-1, -0.3], poleB: [1, -0.3], fA: [-13, 6], fB: [15, 5], out: true, eyes: 'half', mouth: 'smile', sprout: 0.7 + 0.2 * s }; },
  // holds something out to the player, both eyes on them
  present(p) { const b = Math.abs(wave(p, 4)); return { root: [2, 3 - b], lean: 0.16, head: [2, 1], tilt: 0.12, hA: [-13, -25], hB: [38, -53 - 3 * b], poleB: [0.6, 1], front: 'B', eyes: 'wide', look: [1, -1], mouth: 'smile', sprout: 0.6 + 0.4 * wave(p, 1), blush: true, prop: 'gift', fA: [-12, 0], fB: [11, 0] }; },
  pick(p) { const s = wave(p, 4); return { root: [3, 9], lean: 0.42, head: [3, 3], tilt: 0.1, hA: [15 + s, -9], hB: [32 - s, -8], poleA: [-1, 0], poleB: [1, 0], front: 'AB', look: [1, 1], mouth: 'flat', fA: [-13, 0], fB: [10, 0] }; },
  mourn(p) { const s = wave(p, 4); return { root: [0.8 * s, 4], lean: 0.18, head: [2, 7], tilt: 0.16, hA: [0, -25], hB: [9, -24], front: 'AB', eyes: 'shut', mouth: 'frown', sprout: -0.9 }; },
  // palm up: go on, slap it
  five(p) { const b = wave(p, 2); return { root: [1, -Math.abs(wave(p, 4)) * 2], lean: 0.05, tilt: 0.1, hA: [-25, -29], poleA: [-1, -0.2], hB: [33, -60 + b], poleB: [1, 0.5], eyes: 'wide', look: [1, -1], mouth: 'grin', sprout: 0.7 + 0.3 * wave(p, 1), prop: 'palm', blush: true }; },
  // where has it gone? THERE it is
  peekaboo(p) {
    const open = p > 4.6 && p < 7.6, u = open ? Math.min(1, (p - 4.6) * 3) : 0;
    return { root: [0, lerp(4, -2, u)], lean: 0.04, head: [0, lerp(3, -1, u)], tilt: open ? 0 : 0.07 * wave(p, 1.5), hA: [lerp(-1, -25, u), lerp(-55, -64, u)], hB: [lerp(12, 31, u), lerp(-56, -64, u)], poleA: [-1, 0.4], poleB: [1, 0.4], front: u < 0.7 ? 'AB' : '', eyes: open ? 'wide' : 'shut', mouth: 'grin', look: [0, 0], sprout: open ? 1 : 0.2, blush: open };
  },
  // nobody gets past
  guard(p) { const b = 0.5 + 0.5 * wave(p, 4); return { root: [0, 3 + b], lean: 0.02, hA: [-40, -36 - b * 2], hB: [41, -36 - b * 2], poleA: [-1, 0.5], poleB: [1, 0.5], eyes: 'open', mouth: 'grit', brow: 2, sprout: 0.8, fA: [-16, 0], fB: [16, 0] }; },
  // crouched on its toes, fists bouncing: throw it, throw it!
  eager(p) { const b = Math.abs(wave(p, 2)); return { root: [2, 8 - 4 * b], lean: 0.24, head: [3, 1 - b], hA: [-7, -32 - 5 * b], hB: [19, -33 - 5 * b], poleA: [-1, 0.5], poleB: [1, 0.5], front: 'AB', eyes: 'wide', look: [1, 0], mouth: 'grin', sprout: 0.4 + 0.6 * b, fA: [-14, 0], fB: [12, 0] }; },
  // something has happened to its shoulder
  marvel(p) { const s = wave(p, 4); return { root: [0, 0], lean: -0.04, head: [-2, 0], tilt: -0.2, hA: [-31, -34], poleA: [-1, 0.4], hB: [20, -34 + s], eyes: 'wide', look: [-1, 1], mouth: 'o', brow: 1, sprout: 0.9 }; },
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
  water(p) { const s = wave(p, 4); return { lean: 0.14, head: [2, 1.5], tilt: 0.1, hA: [-24, -31], poleA: [-1, -0.2], hB: [32, -46 + 2 * s], poleB: [0.4, 1], front: 'B', prop: 'pot', k: p, look: [1, 1], mouth: 'smile' }; },
  // a mallet as long as a man, up over its shoulder and down
  build(p) {
    // 0 down on the work, 1 raised high
    const u = p < 2 ? lerp(0.1, 1, Math.sin((p / 2) * Math.PI / 2)) : p < 2.5 ? 1 - ((p - 2) / 0.5) ** 2 : lerp(0, 0.1, (p - 2.5) / 1.5);
    return { root: [lerp(4, -3, u), lerp(4, -1, u)], lean: lerp(0.32, -0.14, u), head: [2, 1], tilt: lerp(0.12, -0.08, u), hA: [lerp(6, -26, u), lerp(-24, -34, u)], hB: [lerp(33, 28, u) + 8 * Math.sin(u * Math.PI), lerp(-24, -68, u)], poleA: [-1, 0.2], poleB: [1, 0.3], front: u < 0.4 ? 'AB' : 'B', look: [1, 1], mouth: u < 0.2 ? 'grit' : 'flat', brow: 1, prop: 'mallet', ang: lerp(1.8, -0.45, u), fA: [-14, 0], fB: [12, 0] };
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
  // bending for a load (0) and standing with it across the shoulders (1)
  load: [
    { root: [3, 8], lean: 0.34, head: [2, 2], hA: [14, -9], hB: [32, -9], poleA: [-1, 0], poleB: [1, 0], front: 'AB', look: [1, 1], fA: [-12, 0], fB: [11, 0] },
    { root: [0, 1], lean: 0, hA: [-25, -57], hB: [27, -60], poleA: [-1, -0.1], poleB: [1, -0.1], front: 'AB', prop: 'load', mouth: 'smile', fA: [-11, 0], fB: [11, 0] },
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
  if (pose === 'haul') { const dy = q.root[1]; Object.assign(q, { lean: -0.02 - 0.04 * over, hA: [-25, -57 + dy], hB: [27, -60 + dy], poleA: [-1, -0.1], poleB: [1, -0.1], front: 'AB', prop: 'load' }); }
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
const MIXED = ['root', 'lean', 'head', 'tilt', 'hA', 'hB', 'fA', 'fB', 'poleA', 'poleB', 'sprout', 'ang', 'toss'];
function blend(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = { ...(t < 0.5 ? a : b) }; // face, what it holds and what is in front come from the nearer pose
  for (const k of MIXED) out[k] = Array.isArray(a[k]) ? [lerp(a[k][0], b[k][0], t), lerp(a[k][1], b[k][1], t)] : lerp(a[k], b[k], t);
  return out;
}

/** Faces that go over any pose (the portrait in the panel). */
const FACES = {
  shut: { eyes: 'shut', mouth: 'smile', sprout: 0, brow: 0 }, glad: { eyes: 'glad', mouth: 'grin', sprout: 1, blush: true },
  sad: { eyes: 'sad', mouth: 'frown', sprout: -0.7 }, wide: { eyes: 'wide', mouth: 'o', sprout: 1 },
};
function poseOf(o, back) {
  const pose = o.pose ?? 'idle', ph = o.ph ?? (((Math.floor(Number(o.frame) || 0) % (CREATURE_FRAMES[pose] ?? 4)) + 99 * (CREATURE_FRAMES[pose] ?? 4)) % (CREATURE_FRAMES[pose] ?? 4));
  let q = sample(pose, ph, o.dir, back);
  if (o.arms) {
    const a = sample(o.arms, o.armsPh, 'a', back), dy = q.root[1] - a.root[1];
    q = { ...q, hA: add(a.hA, [0, dy]), hB: add(a.hB, [0, dy]), poleA: a.poleA, poleB: a.poleB, front: a.front, eyes: a.eyes, mouth: a.mouth, sprout: a.sprout, blush: a.blush, look: a.look, prop: null };
  }
  if (o.to) q = blend(q, sample(o.to, o.toPh, o.toDir ?? o.dir, back), Math.min(1, Math.max(0, Number(o.mix) || 0)));
  if (o.load === 'rock' && q.prop === 'load') q = { ...q, hA: [-19, -66 + q.root[1]], hB: [21, -66 + q.root[1]] }; // on its head
  if (o.tool && !q.prop && pose === 'walk' && !o.arms && !o.to) { // takes the tool along
    const [, B] = shoulders(q);
    q = o.tool === 'mallet' ? { ...q, hB: add(B, [9, 5]), poleB: [1, 0.6], prop: 'tool', ang: back ? -0.5 : 0.5 } : { ...q, hB: add(B, [9, 8]), poleB: [1, 0.8], prop: 'tool', front: 'B' };
  }
  if (o.ride) { const [A] = shoulders(q); q = { ...q, hA: add(A, [-9, -13]), poleA: [-1, 0], eyes: q.eyes === 'open' ? 'glad' : q.eyes, mouth: 'grin', front: '' }; } // a hand up to whoever sits there
  if (o.face) q = { ...q, ...FACES[o.face] };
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
const MOSS = (s, dry) => idx(dry ? 'moss' : 'foliage', Math.max(1, Math.min(6, s)));
/** What grows on it, by lean from -5 to 5: how far the moss comes down over the body and the head, seen
 * from the front and from behind (-9: none). Flowers come one by one from 1 up, cracks from -2 down. */
const GROWTH = {
  body: [-9, -9, -9, -0.88, -0.7, -0.52, -0.42, -0.34, -0.25, -0.14, 0], head: [-9, -9, -9, -0.92, -0.72, -0.55, -0.5, -0.46, -0.43, -0.41, -0.39],
  bodyBack: [-9, -9, -9, -0.7, -0.45, -0.2, -0.1, 0, 0.12, 0.26, 0.42], headBack: [-9, -9, -9, -0.6, -0.25, 0.1, 0.2, 0.32, 0.42, 0.52, 0.62],
};
/** [step it comes with, where ('head', 'body', 'A', 'B': a shoulder), x, y, colour], front and back. */
const FLOWERS = {
  front: [[1, 'head', -10, -9, 0], [2, 'A', -2, -5, 1], [3, 'head', 9, -10, 2], [3, 'body', -11, -11, 0], [4, 'B', 3, -5, 0], [4, 'head', -14, -4, 1], [5, 'body', 3, -8, 2], [5, 'head', 4, -12, 1], [5, 'body', 13, -7, 1]],
  back: [[1, 'head', -9, -3, 0], [2, 'A', -2, -5, 1], [3, 'head', 5, -8, 2], [3, 'body', -8, -5, 0], [4, 'B', 3, -5, 0], [4, 'head', 9, 1, 1], [5, 'body', 4, 1, 2], [5, 'head', -2, 4, 1], [5, 'body', 11, -4, 1]],
};
const FRINGE = [0.1, 0.24, 0.02, 0.3, 0.14, 0.2, 0, 0.26, 0.08, 0.22, 0.04, 0.16];
const hang = (u) => FRINGE[Math.floor((u + 1) * 7 + 12) % 12];
/** Moss from the top of a boulder down to `line` (v), hanging in tufts. */
const mossy = (line, dry) => (u, v, t) => {
  const e = line + hang(u) - v;
  return e > 0 ? MOSS(e < 0.09 ? t - 1 : t, dry) : undefined;
};
/** Cracks across a boulder: the step they come with, then [u, v] corners. */
const CRACKS = {
  body: [[-2, [-0.75, -0.35], [-0.4, -0.1], [-0.5, 0.2], [-0.15, 0.5]], [-3, [0.35, -0.75], [0.25, -0.4], [0.5, -0.15]], [-4, [-0.5, 0.2], [-0.8, 0.35]], [-4, [0.5, -0.15], [0.35, 0.2], [0.6, 0.5]], [-5, [-0.15, 0.5], [0.1, 0.65], [0.05, 0.9]], [-5, [0.35, 0.2], [0.02, 0.12], [-0.12, -0.15]]],
  head: [[-3, [-0.45, -0.95], [-0.3, -0.6], [-0.5, -0.35]], [-4, [0.35, -0.95], [0.25, -0.65]], [-5, [-0.5, -0.35], [-0.85, -0.1], [-0.75, 0.3]], [-5, [0.8, -0.7], [0.72, -0.35], [0.9, -0.1]]],
};
/** Light in the cracks by step: none at first, then embers, then fire. */
const HEAT = { 2: 0, 3: 3, 4: 5, 5: 7 };
const PITS = { body: [[-0.55, 0.42], [-0.45, 0.5], [0.6, 0.35], [-0.2, 0.72]], head: [[-0.72, 0.3], [-0.66, 0.42]] };

const LAMP = (s) => idx('glass', s); // the ramp the light pass lights up after dark
function flower(cv, x, y, kind, size = 1) {
  if (!size) { put(cv, x, y, idx('foliage', 6), ID.sprout); put(cv, x, y - 1, idx(['plaster', 'rose', 'grain'][kind % 3], 5), ID.sprout); return; } // a bud
  if (size > 1) for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 1], [-2, -1], [2, -1], [-2, 1], [1, 2], [-1, 2], [1, -2], [-1, -2]]) put(cv, x + dx, y + dy, idx(['plaster', 'rose', 'grain'][kind % 3], 7), ID.sprout);
  const petal = idx(['plaster', 'rose', 'grain'][kind % 3], 6);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) put(cv, x + dx, y + dy, dx + dy > 0 ? petal - 1 : petal, ID.sprout);
  for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) put(cv, x + dx, y + dy, petal, ID.sprout);
  put(cv, x, y, idx('fire', 5), ID.sprout); put(cv, x, y - 1, idx('fire', 6), ID.sprout);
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
  const hard = o.lean <= -3 ? -1 : 0;
  const kind = o.blink && (q.eyes === 'open' || q.eyes === 'wide' || q.eyes === 'sad') ? 'shut' : q.eyes;
  eye(cv, L[0], L[1], w, h, kind, look, -1, hard, q.brow, o.shine);
  eye(cv, R[0], R[1], w, h, kind, look, 1, hard, q.brow, o.shine);
  if (q.brow) for (const [p, s] of [[L, -1], [R, 1]]) for (let i = -3; i <= 3; i++) {
    const y = p[1] - h / 2 - 2.5 + (q.brow > 1 ? -s * i * 0.4 : s * i * 0.2) + (q.brow > 1 ? 1 : 0);
    mark(cv, p[0] + i, y, STONE(1), ID.head); mark(cv, p[0] + i, y - 1, STONE(6), ID.head);
  }
  if (q.blush && !hard) for (const p of [at(-7.5, 6.5), at(13, 6.5)]) for (let i = 0; i < 3; i++) mark(cv, p[0] + i - 1, p[1], idx('rose', 5), ID.head);
  const m = at(3.4, 7.4);
  mouth(cv, Math.round(m[0]), Math.round(m[1]), hard && (q.mouth === 'smile' || q.mouth === 'calm') ? 'flat' : q.mouth);
}

/** The sprout on its crown. v 1: straight up; 0: leaning; -1: hanging. */
function drawSprout(cv, root, v, o, k) {
  if (o.lean === -1) v -= 0.5;
  const a = lerp(2.5, 0.12, (v + 1) / 2), L = 9 * k, pts = [root];
  for (let i = 1; i <= 4; i++) { const b = a * (i / 4) ** 0.8, p = pts[i - 1]; pts.push([p[0] + Math.sin(b) * (L / 4), p[1] - Math.cos(b) * (L / 4)]); }
  const tip = pts[4], burnt = o.lean < -1, dry = o.lean === -1;
  stroke(pts, (x, y, i) => { put(cv, x, y, burnt ? idx('bark', 1) : idx('foliage', 4), ID.sprout); if (i < 4) put(cv, x + 1, y, burnt ? idx('bark', 2) : idx('foliage', 3), ID.sprout); });
  if (burnt) {
    stroke([pts[2], add(pts[2], [-3 * k, -3 * k])], (x, y) => put(cv, x, y, idx('bark', 1), ID.sprout));
    if (o.lean < -2) { put(cv, tip[0], tip[1], GLOW(5), ID.sprout); put(cv, tip[0], tip[1] - 1, GLOW(6), ID.sprout); }
    return;
  }
  const leaf = (p, dx, dy, len) => {
    const n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n;
    for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) {
      const t = (x * ux + y * uy) / len, s = (y * ux - x * uy) / (len * 0.36);
      if (t < 0 || t > 1 || Math.abs(s) > Math.sin(Math.PI * t ** 0.8)) continue;
      put(cv, p[0] + x, p[1] + y, idx(dry ? 'grain' : 'foliage', Math.abs(s) < 0.3 ? 5 : s * (ux > 0 ? 1 : -1) < 0 ? 7 : 6), ID.sprout);
    }
  };
  const d = 0.9 * v;
  leaf(tip, 1, -0.5 * d + 0.25, 7 * k); leaf(tip, -1, -0.5 * d + 0.25, 7 * k);
  if (o.lean > 3) flower(cv, Math.round(tip[0]), Math.round(tip[1] - 2), 1, o.lean > 4 ? 2 : o.fresh === 1 ? 0 : 1);
}

// ---- what it holds and what is in the air round it
function drawLoad(cv, c, k, kind) {
  if (kind === 'rock' || kind === 'stone') { boulder(cv, ID.prop, c[0], c[1] - (kind === 'rock' ? 12 : 9) * k, (kind === 'rock' ? 15 : 10) * k, (kind === 'rock' ? 12 : 8) * k, { n: 2.8, rot: 0.2, skin: (u, v, t) => (kind === 'rock' && Math.abs(u - 0.2 + v * 0.5) < 0.09 && v > -0.6 ? idx('copper', 5) : idx('rock', t)) }); return; }
  // a trunk with bark, a pale sawn end and a leafy stub
  const x0 = c[0] - 51 * k, x1 = c[0] + 47 * k, r = 9 * k, slope = -0.05;
  for (let x = Math.floor(x0); x <= x1; x++) for (let y = -13; y <= 13; y++) {
    const cy = c[1] + (x - c[0]) * slope, d = (Math.floor(cy) + y + 0.5 - cy) / r;
    if (Math.abs(d) > 1) continue;
    const Y = Math.floor(cy) + y, rim = Math.abs(d) > 1 - 1 / r;
    const line = (x + Math.floor(d * 3) * 5) % 9 === 0;
    put(cv, x, Y, idx('bark', rim ? 1 : line ? 2 : d < -0.3 ? 5 : d < 0.35 ? 4 : 3), ID.prop);
  }
  const ex = x1, ey = c[1] + (x1 - c[0]) * slope;
  for (let y = -10; y <= 10; y++) for (let x = -5; x <= 5; x++) {
    const d = Math.hypot((x + 0.5) / (4 * k), (y + 0.5) / r);
    if (d <= 1) put(cv, ex + x, ey + y, d > 0.75 ? idx('bark', 1) : idx('thatch', d > 0.45 ? 6 : d > 0.25 ? 5 : 7), ID.prop);
  }
  for (const [dx, dy, s] of [[-2, -8, 6], [-1, -9, 6], [0, -9, 5], [1, -8, 5], [-1, -8, 5], [0, -8, 4], [0, -7, 4], [-1, -7, 4]]) put(cv, x0 + 8 + dx, c[1] + 3 + dy, idx('foliage', s), ID.prop);
}
/** The big jug. fine: the one it earned, with a gold band. */
function jug(cv, x, y, k, rot, fine) {
  boulder(cv, ID.prop, x, y, 12 * k, 11 * k, { rot, n: 2.3, skin: (u, v, t) => (v < -0.66 ? idx('clay', v < -0.82 ? 6 : 1) : v < -0.28 && v > -0.5 ? idx(fine ? 'fire' : 'plaster', fine ? Math.min(6, t + 1) : t) : idx('clay', t)) });
}
/** A mallet from the grip at c, its head `ang` round from straight up. */
function mallet(cv, c, ang, k, fine) {
  const dx = Math.sin(ang), dy = -Math.cos(ang), head = [c[0] + dx * 27 * k, c[1] + dy * 27 * k];
  for (let i = -9; i <= 24; i += 0.5) for (const s of [-1.5, -0.5, 0.5, 1.5]) put(cv, c[0] + dx * i * k - dy * s, c[1] + dy * i * k + dx * s, idx('bark', Math.abs(s) > 1 ? 1 : s < 0 ? 5 : 4), ID.prop);
  boulder(cv, ID.prop, head[0], head[1], 13.5 * k, 8.5 * k, { rot: ang, n: 5, skin: (u, v, t) => (Math.abs(u) > 0.62 && Math.abs(u) < 0.8 ? idx(fine ? 'fire' : 'rock', fine ? Math.min(6, t + 1) : t) : idx(Math.abs(u) >= 0.8 ? 'thatch' : 'bark', t)) });
}
function drawPot(cv, c, k, ph, back, fine) {
  const x = c[0], y = c[1];
  jug(cv, x, y, k, 0.75, fine);
  const lip = [x + 11.5 * k, y - 2 * k], ground = 2 * k + (back ? -6 : 2);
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
  if (q.prop === 'tool') {
    if (o.tool === 'mallet') mallet(cv, [B[0], B[1] - q.toss * k], q.ang, k, o.fine);
    else if (o.tool === 'pot') jug(cv, B[0] + 3 * k, B[1] - (9 + q.toss) * k, k, q.ang + 0.35, o.fine);
    return;
  }
  if (q.prop === 'mallet') { mallet(cv, B, q.ang, k, o.fine); return; }
  if (q.prop === 'palm') { for (const [x, y] of [[-6, -9], [-0.5, -12], [5, -10]]) limb(cv, ID.prop, B, [B[0] + x * k, B[1] + y * k], 3.4 * k, 2.8 * k); limb(cv, ID.prop, B, [B[0] - 9 * k, B[1] - 1 * k], 3 * k, 2.6 * k); return; }
  if (q.prop === 'gift') {
    if (o.gift === 'stone') { boulder(cv, ID.prop, B[0] + 1, B[1] - 11 * k, 8 * k, 7 * k, { n: 2.6, skin: (u, v, t) => idx('rock', t) }); return; }
    stroke([[B[0], B[1] - 5 * k], [B[0] + 2 * k, B[1] - 20 * k]], (x, y) => { put(cv, x, y, idx('foliage', 4), ID.prop); put(cv, x + 1, y, idx('foliage', 2), ID.prop); });
    const fx = Math.round(B[0] + 2 * k), fy = Math.round(B[1] - 23 * k); // a flower as big as a cabbage
    for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) { const a = Math.atan2(y, x), d = Math.hypot(x, y), r = 5.2 + 1.7 * Math.cos(a * 5); if (d < r) put(cv, fx + x, fy + y, d < 2.2 ? idx('fire', x + y < 0 ? 6 : 5) : idx('rose', d > r - 1 ? 3 : x + y < -2 ? 7 : x + y < 4 ? 6 : 5), ID.prop); }
    return;
  }
  if (q.prop === 'leaves' && o.load === 'bread') { boulder(cv, ID.prop, B[0] + 2 * k, B[1] - 9 * k, 11 * k, 7 * k, { rot: -0.2, n: 2.4, skin: (u, v, t) => idx(Math.abs(((u + 1) * 2.5) % 1 - 0.5) < 0.12 && v < 0 ? 'thatch' : 'grain', Math.max(2, t - 1)) }); return; }
  if (q.prop === 'pot') drawPot(cv, [B[0] + 8 * k, B[1] - 9 * k], k, q.k, o.back, o.fine);
  else if (q.prop === 'leaves') {
    for (let y = -6; y <= 5; y++) for (let x = -7; x <= 7; x++) { const d = Math.hypot(x / 7, y / 6) + (((x * 5 + y * 3) & 3) ? 0 : 0.18); if (d < 1) for (const e of [0, 1]) for (const f of [0, 1]) put(cv, B[0] + x * 1.5 + 2 + e, B[1] + y * 1.5 - 10 + f, idx('foliage', d > 0.8 ? 1 : x + y < -4 ? 6 : x + y < 2 ? 5 : 3), ID.prop); }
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

const mid = ([A, B]) => [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];

// ---- putting it together
function paint(opts = {}) {
  const facing = FACINGS.includes(opts.facing) ? opts.facing : 'se', back = facing[0] === 'n';
  const o = { lean: Math.max(-5, Math.min(5, Math.round(Number(opts.lean) || 0))), fresh: opts.fresh, tool: opts.tool, gift: opts.gift, fine: opts.fine, back, look: opts.look, blink: opts.blink, load: opts.load, shine: opts.night ? LAMP : GLOW }, k = sizeOf(opts.size);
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
    if (o.lean > -2) for (let y = -7; y < 2; y++) for (let x = -7; x < 7; x++) if (Math.hypot(x, y + 2) < 4 + (x & 1) + Math.min(3, o.lean * 0.6)) mark(cv, sh[0] + x * k, sh[1] + (y - 1) * k, MOSS(y < -4 ? 6 : y < -2 ? 5 : 4, o.lean < 0) - (dark ? 1 : 0), id);
  };
  const cracks = (part, c, rx, ry, rot) => {
    if (o.lean > -2) return;
    for (const [step, ...line] of CRACKS[part]) {
      if (step < o.lean) continue;
      const hot = o.fresh && step === o.lean ? 7 : HEAT[-o.lean], pts = line.map(([u, v]) => add(c, turn([u * rx, v * ry], rot)));
      stroke(o.fresh === 1 && step === o.lean ? pts.slice(0, 2) : pts, (x, y, i) => {
        if (!hot) { mark(cv, x, y, STONE(1), ID[part]); return; }
        mark(cv, x, y, o.shine(hot - (i % 5 === 4 ? 1 : 0)), ID[part]); mark(cv, x, y + 1, hot > 3 ? o.shine(3) : STONE(1), ID[part]);
        if (hot > 6) mark(cv, x + 1, y, o.shine(5), ID[part]);
      });
    }
  };

  const front = back ? '' : q.front; // arms drawn over the face and body
  const hands = [P(armA.end), P(armB.end)];
  const load = q.prop === 'load'; // across its shoulders: seen from both sides
  if (back && !load) { if (q.prop) drawProp(cv, q, o, k, hands); if (q.front) { arm('A'); arm('B'); } }
  if (!load && !(back && q.front) && !front.includes(farS)) arm(farS);
  if (!q.out) { leg(farS); leg(nearS); }
  const bc = P(body), dry = o.lean < 0, moss = GROWTH[back ? 'bodyBack' : 'body'][o.lean + 5];
  boulder(cv, ID.body, bc[0], bc[1], BODY.rx * k, BODY.ry * k, { rot: q.lean, n: 2.7, taper: 0.09, skin: (u, v, t, x, y) => mossy(moss, dry)(u, v, t, x, y) ?? (rough('body', u, v) ? STONE(2) : undefined) });
  cracks('body', bc, BODY.rx * k, BODY.ry * k, q.lean);
  if (q.out) { leg(farS); leg(nearS); } // stretched out in front of it
  if (load && o.load !== 'rock' && o.load !== 'stone') { drawLoad(cv, [mid(hands)[0], mid(hands)[1] + 2 * k], k); arm(farS); arm(nearS); }
  else if (!load && !(back && q.front) && !front.includes(nearS)) arm(nearS);
  const hc = P(head), hm = GROWTH[back ? 'headBack' : 'head'][o.lean + 5];
  // the shadow the head throws on what is under it
  for (let x = -14; x <= 14; x++) for (let y = 0; y < 3; y++) { const X = hc[0] + x * k + 2, Y = hc[1] + (HEAD.ry + y - Math.abs(x) * 0.25) * k; if (ownerAt(cv, X, Y) === ID.body) mark(cv, X, Y, STONE(2), ID.body); }
  boulder(cv, ID.head, hc[0], hc[1], HEAD.rx * k, HEAD.ry * k, { rot: q.tilt + q.lean * 0.3, n: 3, taper: -0.05, skin: (u, v, t, x, y) => mossy(hm, dry)(u, v, t, x, y) ?? (!back && rough('head', u, v) ? STONE(3) : undefined) });
  cracks('head', hc, HEAD.rx * k, HEAD.ry * k, q.tilt);
  drawSprout(cv, add(hc, turn([-2 * k, -(HEAD.ry - 0.5) * k], q.tilt)), q.sprout, o, k);
  if (!back) drawFace(cv, hc, q, o, k);
  for (const [step, part, x, y, kind] of FLOWERS[back ? 'back' : 'front']) {
    if (step > o.lean) continue;
    const p = part === 'head' ? add(hc, turn([x * k, y * k], q.tilt)) : part === 'body' ? add(bc, turn([x * k, y * k], q.lean)) : add(P(part === 'A' ? SA : SB), [x * k, y * k]);
    if (part !== 'head' && ownerAt(cv, p[0], p[1]) === ID.head) continue; // the head is in front of it
    flower(cv, Math.round(p[0]), Math.round(p[1]), kind, o.fresh && step === o.lean ? (o.fresh === 1 ? 0 : 2) : 1);
  }
  if (load) { if (o.load === 'rock' || o.load === 'stone') { drawLoad(cv, [hc[0], hc[1] - HEAD.ry * k + 2], k, o.load); arm(farS); arm(nearS); } }
  else {
    const last = q.prop === 'pot' || q.prop === 'mallet' || (q.prop === 'tool' && o.tool === 'pot') || q.prop === 'palm' || q.prop === 'gift'; // in the hand, over the fingers
    if (!back && q.prop && !last) drawProp(cv, q, o, k, hands);
    if (front.includes('B')) arm('B');
    if (!back && last) drawProp(cv, q, o, k, hands);
    if (front.includes('A')) arm('A');
    if (back && q.prop === 'tool' && o.tool === 'mallet') { drawProp(cv, q, o, k, hands); arm('B'); } // over its shoulder
  }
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

/** The stones it stacks at its favourite spot, up to six; the last one gets a flower. */
function paintCairn({ n = 1 } = {}) {
  const cv = newCanvas(), R = [[13, 6.5], [11, 6], [9, 5.2], [7.4, 4.6], [6, 4], [4.4, 3.4]];
  let y = 0;
  for (let i = 0; i < Math.min(6, n); i++) { const [rx, ry] = R[i]; y -= ry; boulder(cv, ID.prop, [0, 1.5, -1, 1, -0.5, 0.5][i], y, rx, ry, { n: 2.6, rot: [0.03, -0.06, 0.07, -0.05, 0.08, 0][i], skin: (u, v, t) => (v < -0.3 && i < 2 && (Math.floor(u * 9) & 3) < 2 ? MOSS(t) : idx('rock', t)) }); y -= ry - 1.6; }
  if (n >= 6) flower(cv, 0, Math.round(y - 1), 1);
  ring(cv);
  const s = createSprite(34, 66, 17, 62);
  for (let j = 0; j < 66; j++) for (let i = 0; i < 34; i++) s.data[j * 34 + i] = cv.data[(OY - 62 + j) * W + OX - 17 + i];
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
  star: ['....k....', '...kyk...', 'kkkyYykkk', 'kyyYYYyyk', '.kyyYyyk.', '..kyyyk..', '.kyyyyyk.', '.kykkkyk.', '.kk...kk.'],
  idea: ['..kkkkk..', '.kyYYyyk.', 'kyYYyyyyk', 'kyYyyyyyk', 'kyyyyyyyk', '.kyyyyyk.', '..kyyyk..', '..kiiik..', '..kiiik..', '...kkk...'],
  tune: ['...kkkkk.', '...kyyyk.', '...kykyk.', '...kk.kyk', '..kkk.kyk', '.kyyk.kyk', 'kyyykkyyk', '.kkkkyyyk', '.....kkk.'],
  flower: ['..kk.kk..', '.khhkhhk.', '.khhyhhk.', 'khhyYyhhk', '.khhyhhk.', '.khhghhk.', '..kkgkk..', '...kgk...', '...kgk...'],
  spark: ['.k.k.', 'khkhk', 'khhhk', '.khk.', '..k..'],
  grow: ['....k....', '...kyk...', '...kyk...', 'kkkkyykkk', 'kyyyyyyyk', '.kyyyyyk.', '..kyyyk..', '.kyykyyk.', '.kkk.kkk.'],
};
const NOTE_KEY = { k: ['ui-ink', 0], H: ['rose', 7], h: ['rose', 5], d: ['rose', 3], b: ['lightning', 5], c: ['lightning', 3], G: ['heal', 6], g: ['heal', 5], R: ['fire', 5], r: ['fire', 3], s: ['fire', 2], y: ['fire', 6], Y: ['fire', 7], i: ['rock', 5], w: ['rose', 7] };
NOTE_KEY.d = ['rose', 3];
function paintNote({ kind = 'heart' } = {}) {
  const rows = NOTES[kind], w = rows[0].length, s = createSprite(w, rows.length, w >> 1, rows.length - 1);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { const c = kind === 'up' && ch === 'd' ? ['heal', 3] : NOTE_KEY[ch]; if (c) s.data[y * w + x] = idx(...c); }));
  return s;
}

export const sprites = { creature: paint, dung: paintDung, 'giant-bed': paintBed, 'giant-note': paintNote, 'giant-cairn': paintCairn };
export const previews = {
  creature: [
    ...Object.keys(CREATURE_FRAMES).map((pose) => ({ pose, frame: 1, facing: 'se', lean: 0 })),
    ...[-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].flatMap((lean) => ['se', 'ne'].map((facing) => ({ pose: 'idle', frame: 0, facing, lean }))),
    ...[1, 2].map((size) => ({ pose: 'idle', frame: 0, facing: 'se', lean: 0, size })),
  ],
  'giant-bed': [{ lean: 0 }, { lean: -1 }],
  'giant-cairn': [1, 2, 3, 4, 5, 6].map((n) => ({ n })),
  'giant-note': Object.keys(NOTES).map((kind) => ({ kind })),
};
