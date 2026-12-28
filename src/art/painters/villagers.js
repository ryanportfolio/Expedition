// Villager painter: `villager { job, pose, frame, facing, owner, glow, off, lamp, hue }`, about 11 px tall standing.
//
// A villager is assembled from parts on a small grid: head (5 x 4, big enough to
// carry two eyes), torso (3 wide, belt, hem),
// legs from a per-pose set, and two arms drawn as 1 px lines from the shoulders to per-frame hand
// points, so every pose is a short table of hand positions instead of a hand-drawn frame. The
// figure is drawn facing se (screen down-right); ne turns the head (back of the head, no face);
// sw and nw are mirrors. The back arm (screen left) is drawn behind the torso, the front arm and
// the job's tool in front of it. The body gets an ink outline; tools are drawn after the outline
// so a 1 px handle stays 1 px.
//
// Jobs read at a glance by tool and dress: farmer = straw hat + hoe, forester = rolled sleeves
// + axe, miner = dark cap + pick, builder = leather apron + mallet, worshipper = coloured hood and long pale
// robe, idle = plain. A child is a head shorter with a big head, in one of three bright smocks (`hue`).
// `off`: time off, so the tool stays at home. `lamp`: a lantern in the free hand (watchmen at night).
// `glow` (a job set by the hand, step 4 of docs/gameplay-spec.md): the outline is drawn in the job's
// colour (JOB_GLOW) instead of ink. Every glow ramp is one that does not shift with alignment, so a
// job's colour reads the same in a good and an evil town.
// The player's people wear their job's colour (TUNIC), so a glance at the square tells who does what;
// the rival's all wear `cloth-rival`, so whose they are is never in doubt. Everything else uses ramps
// that do not shift with alignment, so the rival never changes with the player.
//
// Reactions (src/village/react.js): cheer (hops, arms up), kneel, point, wave, cower, dizzy, angry.
// Off the job (src/village/lives.js): sit, sip, dance, chat, fish, sweep, water, plant, bucket (running with
// one), douse (throwing it), mourn, stretch, reach (a hand up), doze.
// In trouble (src/village/needs.js): cough, beg (an empty bowl held out), shiver, heave (at a boulder).
//
// `breath` (idle only): the shoulders and head sink a pixel, the low half of a breath.
//
// Carry pose: both hands up at head height. The carried log or sack is its own entity, drawn by
// the village system just above the carrier's head, so the villager sprite never draws the load.

import { idx } from '../palette.js';
import { createSprite, line, mirror, outline, px, trim } from '../sprite.js';

const JOBS = ['farmer', 'forester', 'miner', 'builder', 'worshipper', 'idle', 'child'];

/** Outline colour [ramp, shade] of a villager whose job the hand set, by job. */
export const JOB_GLOW = Object.freeze({
  farmer: ['fire', 5], forester: ['heal', 4], miner: ['lightning', 3], builder: ['fire', 3], worshipper: ['lightning', 5],
});
const POSES = ['idle', 'walk', 'work', 'carry', 'pray', 'flee', 'dead', 'cheer', 'kneel', 'point', 'wave', 'cower', 'dizzy', 'angry', 'folded',
  'sit', 'sip', 'dance', 'chat', 'fish', 'sweep', 'water', 'plant', 'bucket', 'douse', 'mourn', 'stretch', 'reach', 'doze', 'cough', 'beg', 'shiver', 'heave'];
const FACINGS = ['se', 'sw', 'ne', 'nw'];

// Canvas: body grid (0, 0) = top-left of the head row when standing; feet on row 9.
const CW = 26, CH = 26, OX = 10, OY = 10;

// ---- body parts ------------------------------------------------------------------------------

// Head rows, x 2..6, y -1..2. se shows the face turned to the right, ne the back of the head.
const HEAD = {
  se: ['.hhh.', 'hhhhH', 'hesez', 'Hssz.'],
  ne: ['.hhh.', 'hhhhH', 'hhhHH', '.HzH.'],
};
// Torso rows 3..6, x 3..5: tunic lit on the left, belt, hem.
const TORSO = [['c5', 'c4', 'c3'], ['c5', 'c4', 'c3'], ['b', 'b', 'b'], ['c4', 'c3', 'c2']];

// Leg sets: [x, y, tag] with N = near (front) leg, F = far leg, f = foot.
const LEGS = {
  stand: [[3, 7, 'F'], [3, 8, 'F'], [5, 7, 'N'], [5, 8, 'N'], [3, 9, 'f'], [5, 9, 'f'], [6, 9, 'f']],
  walk: [
    // contact, near leg forward
    [[3, 7, 'F'], [2, 8, 'F'], [5, 7, 'N'], [6, 8, 'N'], [2, 9, 'f'], [6, 9, 'f'], [7, 9, 'f']],
    // passing, near leg planted, far foot lifted
    [[4, 7, 'F'], [3, 8, 'F'], [5, 7, 'N'], [5, 8, 'N'], [3, 9, 'f'], [5, 9, 'f'], [6, 9, 'f']],
    // contact, far leg forward
    [[3, 7, 'N'], [2, 8, 'N'], [5, 7, 'F'], [6, 8, 'F'], [2, 9, 'f'], [6, 9, 'f'], [7, 9, 'f']],
    // passing, far leg planted, near foot lifted
    [[3, 7, 'F'], [3, 8, 'F'], [4, 7, 'N'], [5, 8, 'N'], [3, 9, 'f'], [4, 9, 'f'], [6, 8, 'f']],
  ],
  run: [
    [[3, 7, 'F'], [2, 8, 'F'], [1, 8, 'f'], [5, 7, 'N'], [6, 8, 'N'], [7, 9, 'f'], [8, 9, 'f']],
    [[4, 7, 'F'], [3, 8, 'F'], [2, 8, 'f'], [5, 7, 'N'], [5, 8, 'N'], [5, 9, 'f'], [6, 9, 'f']],
    [[3, 7, 'N'], [2, 8, 'N'], [1, 8, 'f'], [5, 7, 'F'], [6, 8, 'F'], [7, 9, 'f'], [8, 9, 'f']],
    [[4, 7, 'N'], [3, 8, 'N'], [2, 8, 'f'], [5, 7, 'F'], [5, 8, 'F'], [5, 9, 'f'], [6, 9, 'f']],
  ],
  // Kneeling (body lowered 2): shins flat behind, near knee forward under the hem.
  // Sitting on the ground (body lowered 3), knees up in front.
  sit: [[3, 9, 'F'], [4, 9, 'F'], [5, 9, 'N'], [6, 8, 'N'], [7, 8, 'N'], [8, 9, 'N'], [9, 9, 'f'], [7, 9, 'F']],
  kneel: [[1, 9, 'f'], [2, 9, 'F'], [3, 9, 'F'], [4, 9, 'N'], [5, 9, 'N'], [6, 9, 'N'], [6, 8, 'N']],
};

// ---- poses -----------------------------------------------------------------------------------
// Each frame: { legs, dy (body drop), lean (head shift), back: [x, y] hand, front: [x, y] hand,
// grip: tool grip point, angle (deg, 0 = right, 90 = up), toolLen }.
// Hands are in body grid coordinates before dy is applied; shoulders sit at (2, 3) and (6, 3).

const standHands = { back: [2, 5], front: [6, 5] };

function walkFrame(f) {
  return {
    legs: LEGS.walk[f],
    back: [[3, 5], [2, 5], [1, 5], [2, 5]][f],
    front: [[5, 5], [6, 5], [7, 5], [6, 5]][f],
    dy: f % 2 ? 0 : 1, // contact frames sink a pixel (legs spread), passing frames stand tall
  };
}

// Tool held while standing or walking, by job: grip and angle relative to the body.
const HOLD = {
  farmer: { idle: { front: [6, 5], grip: [6, 5], angle: 90, len: 9 }, walk: { front: [7, 4], grip: [7, 4], angle: 80, len: 9 } },
  forester: { idle: { front: [6, 5], grip: [6, 5], angle: -75, len: 4 }, walk: { front: [6, 5], grip: [6, 5], angle: -65, len: 4 } },
  miner: { idle: { front: [6, 5], grip: [6, 5], angle: -80, len: 5 }, walk: { front: [6, 4], grip: [6, 4], angle: 120, len: 5 } },
  builder: { idle: { front: [7, 3], grip: [7, 3], angle: 105, len: 4 }, walk: { front: [7, 3], grip: [7, 3], angle: 115, len: 4 } },
};

// Work swings: both hands on the handle (grip and one step down the handle).
const SWING = {
  // Overhead chop or hammer blow: wind up behind, over the top, strike forward, follow through.
  chop: [
    { grip: [3, -1], angle: 150, lean: 0 },
    { grip: [5, -2], angle: 85, lean: 0 },
    { grip: [8, 2], angle: 5, lean: 1 },
    { grip: [7, 4], angle: -50, lean: 1 },
  ],
  // Hoe: raise to the chest, lift, bite the soil ahead, drag it back.
  hoe: [
    { grip: [6, 2], angle: 115, lean: 0 },
    { grip: [7, 1], angle: 70, lean: 0 },
    { grip: [7, 4], angle: -35, lean: 1 },
    { grip: [6, 4], angle: -30, lean: 1 },
  ],
};
const TOOL = {
  farmer: { kind: 'hoe', swing: 'hoe', len: 8 },
  forester: { kind: 'axe', swing: 'chop', len: 6 },
  miner: { kind: 'pick', swing: 'chop', len: 5 },
  builder: { kind: 'mallet', swing: 'chop', len: 4 },
};

function frameSpec(job, pose, f, off = false) {
  const tool = off ? null : TOOL[job];
  switch (pose) {
    case 'walk': {
      const w = walkFrame(f);
      const hold = tool && HOLD[job].walk;
      return hold ? { ...w, front: hold.front, tool: { ...tool, grip: hold.grip, angle: hold.angle, len: hold.len } } : w;
    }
    case 'carry': {
      const w = walkFrame(f);
      return { ...w, back: [2, 0], front: [6, 0], dy: (f % 2 ? 0 : 1) };
    }
    case 'flee':
      return {
        legs: LEGS.run[f], lean: 1, dy: f % 2 ? 0 : 1,
        back: [[1, -1], [1, 0], [1, -1], [2, -1]][f], front: [[7, 0], [8, -1], [7, -1], [8, 0]][f],
      };
    case 'pray':
      if (f < 2) return { legs: LEGS.kneel, dy: 2, lean: f, back: [6, 5 + f], front: [7, 5 + f] };
      return { legs: LEGS.kneel, dy: 2, lean: 0, back: [[1, 0], [1, -1]][f - 2], front: [[7, 0], [7, -1]][f - 2] };
    case 'work': {
      if (job === 'worshipper') return frameSpec(job, 'pray', f);
      const sw = SWING[tool?.swing ?? 'hoe'][f];
      const t = tool ? { ...tool, grip: sw.grip, angle: sw.angle } : null;
      // Second hand one step down the handle from the grip.
      const a = (sw.angle * Math.PI) / 180;
      const second = [Math.round(sw.grip[0] - Math.cos(a) * 2), Math.round(sw.grip[1] + Math.sin(a) * 2)];
      return { legs: f >= 2 ? LEGS.walk[0] : LEGS.stand, lean: sw.lean, back: second, front: sw.grip, tool: t };
    }
    case 'kneel':
      return frameSpec(job, 'pray', f);
    case 'cheer':
      return f % 2 ? { legs: LEGS.walk[0], hop: 3, back: [0, -1], front: [8, -1] } : { legs: LEGS.stand, dy: 1, back: [0, 0], front: [8, 0] };
    case 'point':
      return { legs: LEGS.stand, ...standHands, front: f % 2 ? [9, -1] : [9, 0] };
    case 'wave':
      return { legs: LEGS.stand, ...standHands, front: [[8, -1], [9, 0], [8, -1], [7, -2]][f] };
    case 'cower':
      return { legs: LEGS.kneel, dy: 3, lean: f % 2, back: [1, 0], front: [7, 0] };
    case 'dizzy':
      return { legs: f % 2 ? LEGS.stand : LEGS.walk[1], lean: [-1, 0, 1, 0][f], back: [1, 1], front: [7, 5] };
    case 'folded': // arms crossed, a foot tapping
      return { legs: f % 2 ? LEGS.stand : LEGS.walk[1], back: [5, 4], front: [3, 4] };
    case 'angry':
      return { legs: LEGS.stand, lean: f % 2, back: [1, 5], front: f % 2 ? [8, 1] : [8, -1] };
    case 'sit':
      return { legs: LEGS.sit, dy: 3, lean: [0, 0, 1, 0][f], back: [[3, 5], [3, 5], [4, 5], [2, 1]][f], front: [[7, 4], [7, 4], [7, 4], [8, 2]][f] };
    case 'doze':
      return { legs: LEGS.sit, dy: 3, lean: 1, bow: f > 1 ? 1 : 0, back: [4, 5], front: [6, 5] };
    case 'sip':
      return { legs: LEGS.stand, lean: f === 2 ? -1 : 0, back: [2, 5], front: [[7, 4], [7, 3], [6, 1], [7, 3]][f], mug: true };
    case 'dance':
      return [
        { legs: LEGS.walk[0], dy: 1, back: [0, 1], front: [8, -1] }, { legs: LEGS.stand, hop: 2, back: [0, -1], front: [8, -1] },
        { legs: LEGS.walk[2], dy: 1, back: [0, -1], front: [8, 1] }, { legs: LEGS.stand, hop: 1, back: [1, 4], front: [7, 4] }][f];
    case 'chat':
      return { legs: LEGS.stand, lean: f === 2 ? 1 : 0, back: [[2, 5], [2, 5], [2, 5], [1, 3]][f], front: [[6, 5], [8, 3], [8, 2], [7, 4]][f] };
    case 'fish':
      return { legs: LEGS.stand, lean: f === 3 ? -1 : 0, back: [5, 4], front: [7, 4], rod: f };
    case 'sweep':
      return { legs: f % 2 ? LEGS.stand : LEGS.walk[1], lean: f === 2 ? 1 : 0, back: [[4, 3], [5, 3], [6, 3], [5, 3]][f], front: [[6, 5], [7, 5], [8, 5], [7, 5]][f], broom: [-128, -92, -56, -84][f] };
    case 'water':
      return { legs: LEGS.stand, lean: 0, back: [2, 5], front: [8, f % 2 ? 4 : 3], can: f };
    case 'plant':
      return { legs: LEGS.kneel, dy: 2, lean: 1, back: [[6, 5], [6, 6], [7, 6], [6, 6]][f], front: [[7, 5], [8, 6], [8, 5], [7, 6]][f] };
    case 'bucket':
      return { legs: LEGS.run[f], lean: 1, dy: f % 2 ? 0 : 1, back: [[1, 1], [2, 0], [1, 1], [0, 2]][f], front: [7, 5], pail: 'full' };
    case 'douse':
      return [
        { legs: LEGS.stand, dy: 1, back: [1, 5], front: [2, 6], pail: 'full' }, { legs: LEGS.walk[0], dy: 1, lean: 1, back: [6, 3], front: [8, 2], pail: 'throw' },
        { legs: LEGS.walk[0], dy: 1, lean: 1, back: [7, 1], front: [9, 1], pail: 'gone' }, { legs: LEGS.stand, back: [2, 5], front: [7, 5], pail: 'empty' }][f];
    case 'mourn':
      return { legs: LEGS.stand, bow: 1, lean: 1, back: [4, 5], front: f === 3 ? [6, 1] : [5, 5] };
    case 'stretch':
      return { legs: LEGS.stand, lean: [0, -1, -1, 0][f], back: [[1, 1], [0, -1], [0, -2], [1, 1]][f], front: [[7, 1], [8, -1], [8, -2], [7, 1]][f] };
    case 'cough': // doubled up, a hand to the mouth, then a breath
      return { legs: LEGS.stand, dy: f < 2 ? 1 : 0, lean: [2, 1, 2, 0][f], bow: f === 3 ? 0 : 1, back: [5, 5], front: f === 3 ? [7, 5] : [7, 1] };
    case 'beg':
      return { legs: LEGS.stand, dy: f === 1 ? 1 : 0, back: [7, 4], front: f === 1 ? [8, 2] : [8, 3], bowl: true };
    case 'shiver':
      return { legs: LEGS.stand, dy: 1, lean: f % 2, bow: 1, back: [5, 4], front: [3, 4] };
    case 'heave':
      return { legs: f % 2 ? LEGS.walk[0] : LEGS.walk[2], dy: 1, lean: f < 2 ? 2 : 1, back: [7, 2], front: [8, 3] };
    case 'reach':
      return { legs: LEGS.walk[0], dy: 1, lean: 1, back: [2, 5], front: f % 2 ? [9, 5] : [9, 6] };
    default: {
      const hold = tool && HOLD[job].idle;
      const base = { legs: LEGS.stand, ...standHands };
      return hold ? { ...base, front: hold.front, tool: { ...tool, grip: hold.grip, angle: hold.angle, len: hold.len } } : base;
    }
  }
}

// ---- colors ----------------------------------------------------------------------------------

const HAIR = {
  farmer: ['ui-ink', 2], forester: ['ink', 1], miner: ['ink', 2], builder: ['skin', 1], worshipper: ['ui-ink', 2], idle: ['ui-ink', 3], child: ['ui-parchment', 3],
};

/** Tunic of the player's people by job: [ramp, shade of its lit side]. Warm and pale colours stand out
 * on grass; the ramps other than the player's cloth hold still when the land turns good or evil. */
const TUNIC = {
  farmer: ['cloth-player', 5], forester: ['clay', 5], miner: ['lightning', 7], builder: ['fire', 7], worshipper: ['ui-parchment', 7], idle: ['cloth-player', 6],
};
/** Children's smocks, by `hue`: yellow, rose, green. The rival's children wear their own cloth, lighter. */
const SMOCK = [['fire', 6], ['rose', 6], ['heal', 5]];

function palette(job, owner, hue = 0) {
  const [cloth, top] = owner === 'rival' ? ['cloth-rival', job === 'child' ? 7 : 6] : job === 'child' ? SMOCK[hue % 3] : TUNIC[job] ?? TUNIC.idle;
  const [hr, hs] = HAIR[job] ?? HAIR.idle;
  return {
    h: idx(hr, hs + 1), H: idx(hr, hs),
    s: idx('skin', 6), z: idx('skin', 4), e: idx('ink', 1),
    c5: idx(cloth, top), c4: idx(cloth, top - 1), c3: idx(cloth, top - 2), c2: idx(cloth, top - 3),
    b: idx('ui-ink', 1),
    N: idx('ui-ink', 4), F: idx('ui-ink', 2), f: idx('ui-ink', 1),
    armBack: idx(cloth, top - 3), armFront: idx(cloth, top - 1),
    handBack: idx('skin', 4), handFront: idx('skin', 6),
    // dress
    hat: idx('thatch', 6), hatS: idx('thatch', 4), hatD: idx('thatch', 3),
    cap: idx('ui-ink', 4), capS: idx('ui-ink', 2), lamp: idx('fire', 6),
    straw: idx('thatch', 6), strawS: idx('thatch', 4), drop: idx('hand-glow', 6), dropHi: idx('hand-glow', 7), foam: idx('ui-parchment', 7), ale: idx('fire', 5),
    line: idx('ui-parchment', 5), flame: idx('fire', 6), flameHi: idx('fire', 7), brass: idx('fire', 3),
    hood: idx(owner === 'rival' ? 'cloth-rival' : 'cloth-player', 6), hoodS: idx(owner === 'rival' ? 'cloth-rival' : 'cloth-player', 4),
    robe: idx(cloth, top - 1), robeS: idx(cloth, top - 3),
    apron: idx('ui-parchment', 3), apronS: idx('ui-parchment', 2),
    // tools
    wood: idx('bark', 4), woodS: idx('bark', 2), iron: idx('ink', 5), ironHi: idx('ink', 7), ironS: idx('ink', 3),
    malletHead: idx('bark', 5), malletS: idx('bark', 3),
  };
}

// ---- assembly --------------------------------------------------------------------------------

/** Figure as a grid map key "x,y" -> tag, before colors. Later writes win. */
function assemble(job, pose, f, facing, breath, off) {
  const spec = frameSpec(job, pose, f, off);
  const small = job === 'child' ? 2 : 0; // a child: two rows less body, one less leg to stand on
  const dy = (spec.dy ?? 0) + (breath ? 1 : 0) + small, lean = spec.lean ?? 0, bow = spec.bow ?? 0;
  const back = facing === 'ne';
  const parts = { back: [], body: [], front: [] };
  const put = (layer, x, y, tag) => parts[layer].push([x, y, tag]);

  // Back arm (behind the torso).
  armLine(parts.back, [2, 3 + dy], spec.back, 'armBack', 'handBack', dy);
  // Legs (not lowered: they reach the ground), torso and head (lowered by dy).
  for (const [x, y, t] of spec.legs) if (y > 6 + small / 2) put('body', x, y, t);
  (small ? [TORSO[0], TORSO[3]] : TORSO).forEach((row, r) => row.forEach((t, c) => put('body', 3 + c, 3 + r + dy, t)));
  (back ? HEAD.ne : HEAD.se).forEach((row, r) => [...row].forEach((t, c) => { if (t !== '.') put('body', 2 + c + lean, r - 1 + dy + bow, t); }));
  // Front arm (over the torso), then the tool.
  armLine(parts.front, [6, 3 + dy], spec.front, 'armFront', 'handFront', dy);
  return { spec, parts, dy, lean };
}

function armLine(out, shoulder, hand, armTag, handTag, dy) {
  const [hx, hy0] = hand;
  const hy = hy0 + dy;
  const tmp = createSprite(40, 40);
  line(tmp, shoulder[0] + 15, shoulder[1] + 15, hx + 15, hy + 15, 1);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (tmp.data[y * 40 + x]) out.push([x - 15, y - 15, armTag]);
  out.push([hx, hy, handTag]);
}

/** Job dress applied to the assembled body parts (tags only). */
function dress(job, fig) {
  const { parts, dy, lean } = fig;
  const body = parts.body;
  const headTop = dy;
  if (job === 'farmer') {
    // Straw hat: brim over the hair row, one wider on each side; crown above.
    for (let x = 1; x <= 7; x++) body.push([x + lean, headTop, x === 7 ? 'hatD' : x > 4 ? 'hatS' : 'hat']);
    for (let x = 3; x <= 5; x++) body.push([x + lean, headTop - 1, x === 5 ? 'hatS' : 'hat'], [x + lean, headTop - 2, x === 5 ? 'hatD' : 'hat']);
  } else if (job === 'worshipper') {
    // Hood over the head and shoulders; long robe down to the feet.
    for (const p of body) {
      if (p[2] === 'h') p[2] = 'hood';
      else if (p[2] === 'H') p[2] = 'hoodS';
    }
    for (let x = 3; x <= 5; x++) body.push([x, 3 + dy, x === 5 ? 'hoodS' : 'hood']);
    const legRows = new Map();
    for (const p of body) {
      if (p[2] === 'N' || p[2] === 'F') {
        p[2] = p[2] === 'N' ? 'robe' : 'robeS';
        const r = legRows.get(p[1]) ?? [Infinity, -Infinity];
        legRows.set(p[1], [Math.min(r[0], p[0]), Math.max(r[1], p[0])]);
      }
    }
    for (const [y, [x0, x1]] of legRows) for (let x = x0 + 1; x < x1; x++) body.push([x, y, 'robe']);
  } else if (job === 'miner') {
    // Close cap pulled over the hair, a little lamp on the brow.
    for (let x = 2; x <= 6; x++) body.push([x + lean, headTop, x > 4 ? 'capS' : 'cap']);
    for (let x = 3; x <= 5; x++) body.push([x + lean, headTop - 1, x === 5 ? 'capS' : 'cap']);
    body.push([5 + lean, headTop, 'lamp']);
  } else if (job === 'builder') {
    // Leather apron down the front of the tunic.
    body.push([4, 4 + dy, 'apron'], [4, 5 + dy, 'apron'], [5, 5 + dy, 'apronS'], [4, 6 + dy, 'apron'], [5, 6 + dy, 'apronS']);
  } else if (job === 'forester') {
    // Rolled sleeves: forearms bare.
    for (const layer of [parts.back, parts.front]) {
      layer.forEach((p, i) => {
        if (i >= 2 && p[2] === 'armBack') p[2] = 'handBack';
        if (i >= 2 && p[2] === 'armFront') p[2] = 'handFront';
      });
    }
  }
}

function drawTool(s, tool, ox, oy, dy, c) {
  const a = (tool.angle * Math.PI) / 180;
  const dx = Math.cos(a), dyv = -Math.sin(a);
  const gx = tool.grip[0] + ox, gy = tool.grip[1] + dy + oy;
  const ex = Math.round(gx + dx * tool.len), ey = Math.round(gy + dyv * tool.len);
  // Butt one pixel behind the grip, handle to the head.
  px(s, Math.round(gx - dx), Math.round(gy - dyv), c.woodS);
  line(s, gx, gy, ex, ey, c.wood);
  // Blade side: the swing direction (clockwise), i.e. the handle direction turned 90 deg right.
  const bx = Math.round(Math.sin(a)), by = Math.round(Math.cos(a));
  const sx = Math.sign(bx) || 0, sy = Math.sign(by) || 0;
  if (tool.kind === 'axe') {
    px(s, ex, ey, c.ironS);
    px(s, ex + sx, ey + sy, c.iron);
    px(s, ex + 2 * sx, ey + 2 * sy, c.ironHi);
    // Second row of the head, one step back down the handle.
    const hx = Math.round(ex - dx), hy = Math.round(ey - dyv);
    px(s, hx + sx, hy + sy, c.iron);
    px(s, hx + 2 * sx, hy + 2 * sy, c.ironHi);
  } else if (tool.kind === 'pick') {
    // Pick: a curved iron head across the handle end, a point on each side.
    px(s, ex, ey, c.ironS);
    px(s, ex + sx, ey + sy, c.iron);
    px(s, ex + 2 * sx, ey + 2 * sy, c.ironHi);
    px(s, ex - sx, ey - sy, c.iron);
    px(s, Math.round(ex - 2 * sx - dx), Math.round(ey - 2 * sy - dyv), c.ironS);
  } else if (tool.kind === 'hoe') {
    px(s, ex, ey, c.ironS);
    px(s, ex + sx, ey + sy, c.iron);
    px(s, ex + 2 * sx, ey + 2 * sy, c.ironHi);
  } else if (tool.kind === 'mallet') {
    // Square-cut wooden head across the handle end: 3 x 2, or 2 x 3 when the handle is level.
    const level = Math.abs(dx) > Math.abs(dyv);
    const w = level ? 2 : 3, h = level ? 3 : 2;
    const x0 = level ? ex + (dx > 0 ? 0 : -1) : ex - 1, y0 = level ? ey - 1 : ey + (dyv > 0 ? 0 : -1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px(s, x0 + x, y0 + y, x === 0 || y === 0 ? c.malletHead : c.malletS);
  }
}

/** What is in the hands when it is no tool of a trade: a mug, a rod, a broom, a can, a pail. */
function drawThing(s, spec, dy, c) {
  const at = (x, y, col) => px(s, x + OX, y + OY + dy, col), [hx, hy] = spec.front;
  if (spec.bowl) { for (let k = 0; k <= 3; k++) at(hx + k, hy - 1, k % 3 ? c.woodS : c.malletHead); for (let k = 0; k <= 3; k++) at(hx + k, hy, c.malletHead); at(hx + 1, hy + 1, c.malletS); at(hx + 2, hy + 1, c.malletS); }
  if (spec.mug) { at(hx + 1, hy - 1, c.foam); at(hx + 2, hy - 1, c.foam); at(hx + 1, hy, c.ale); at(hx + 2, hy, c.wood); at(hx + 1, hy + 1, c.wood); at(hx + 2, hy + 1, c.woodS); }
  if (spec.rod !== undefined) {
    const up = spec.rod === 3; // a bite: the rod goes up
    line(s, hx - 1 + OX, hy + 1 + OY, hx + (up ? 5 : 7) + OX, hy - (up ? 9 : 5) + OY, c.wood);
    const tx = hx + (up ? 5 : 7), ty = hy - (up ? 9 : 5), len = up ? 9 : 13 + (spec.rod === 1 ? 1 : 0);
    for (let k = 1; k <= len; k += 1) if (k % 2 || k === len) at(tx + (k > 3 ? 1 : 0), ty + k, c.line);
    at(tx + 1, ty + len, c.flame);
  }
  if (spec.broom !== undefined) {
    const a = (spec.broom * Math.PI) / 180, [bx, by] = spec.back;
    const ex = Math.round(hx + Math.cos(a) * 3), ey = Math.min(9, Math.round(hy - Math.sin(a) * 3));
    line(s, bx - Math.sign(ex - hx) + OX, by - 2 + OY, ex + OX, ey - 1 + OY, c.wood);
    for (let k = -1; k <= 1; k++) { at(ex + k, ey, c.straw); at(ex + k, ey + 1, k ? c.strawS : c.straw); }
  }
  if (spec.can !== undefined) {
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) at(hx + x, hy + y, y === 0 ? c.ironHi : x === 2 ? c.ironS : c.iron);
    at(hx + 3, hy, c.iron); at(hx + 4, hy - 1, c.ironHi);
    for (let k = 0; k < 3; k++) { const d = (spec.can + k * 2) % 5; at(hx + 5 + (k & 1), hy + d, d % 2 ? c.drop : c.dropHi); }
  }
  if (spec.pail) {
    const gone = spec.pail === 'gone' || spec.pail === 'empty', x = hx - 1, y = hy + 1;
    if (spec.pail === 'throw' || spec.pail === 'gone') { // on its side, and the water on its way
      for (let k = 0; k < 3; k++) { at(hx, hy - 1 + k, c.wood); at(hx + 1, hy - 1 + k, c.malletHead); at(hx + 2, hy - 1 + k, c.woodS); }
      const w = gone ? [[6, -4], [8, -4], [9, -3], [7, -2], [10, -1], [11, 0]] : [[3, -1], [4, -2], [5, -3], [4, 0], [6, -3], [5, -1], [7, -2]];
      w.forEach(([dx, dyy], k) => { at(hx + dx, hy + dyy, k % 2 ? c.drop : c.dropHi); at(hx + dx, hy + dyy + 1, c.drop); });
    } else {
      at(x, y - 1, c.ironS); at(x + 3, y - 1, c.ironS);
      for (let k = 0; k < 4; k++) { at(x + k, y, gone ? c.woodS : k % 2 ? c.drop : c.dropHi); at(x + k, y + 1, k < 2 ? c.malletHead : c.wood); }
      for (let k = 0; k < 3; k++) at(x + k + (k > 1 ? 0 : 0), y + 2, c.woodS);
    }
  }
}
/** A lantern held out in front, low enough to light the feet. */
function drawLantern(s, spec, dy, c) {
  const x = 8 + OX, y = 4 + dy + OY;
  px(s, 7 + OX, y - 1, c.handFront); px(s, x, y - 1, c.brass);
  px(s, x - 1, y, c.brass); px(s, x, y, c.flameHi); px(s, x + 1, y, c.brass);
  px(s, x - 1, y + 1, c.flame); px(s, x, y + 1, c.flameHi); px(s, x + 1, y + 1, c.flame);
  px(s, x - 1, y + 2, c.brass); px(s, x, y + 2, c.brass); px(s, x + 1, y + 2, c.brass);
}

function deadFigure(job, owner) {
  // Lying flat on the back, head to the right (se). One row per string.
  // Face up, one arm flung above the head, legs apart: a person, not a log.
  const map = [
    'f.......aK..',
    '.FF.5c44.hh.',
    '..NNb433ahsz',
    '.fN.......k.',
  ];
  const c = palette(job, owner);
  const key = {
    h: job === 'worshipper' ? c.hood : c.h, s: c.s, z: c.z, 5: c.c5, 4: c.c4, 3: c.c3, c: c.c4, b: c.b,
    F: job === 'worshipper' ? c.robeS : c.F, N: job === 'worshipper' ? c.robe : c.N, f: c.f,
    a: c.armBack, K: c.handBack, k: c.handFront,
  };
  const s = createSprite(map[0].length, map.length + 1, 5, map.length);
  map.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return s;
}

function villager(opts = {}) {
  const job = JOBS.includes(opts.job) ? opts.job : 'idle';
  const pose = POSES.includes(opts.pose) ? opts.pose : 'idle';
  const facing = FACINGS.includes(opts.facing) ? opts.facing : 'se';
  const owner = opts.owner === 'rival' ? 'rival' : 'player';
  const f = ((Math.floor(Number(opts.frame) || 0) % 4) + 4) % 4;
  const c = palette(job, owner, Math.floor(Number(opts.hue) || 0));
  const glow = opts.glow && JOB_GLOW[job] ? idx(...JOB_GLOW[job]) : idx('ink', 0);
  const flip = facing === 'sw' || facing === 'nw';

  let s;
  if (pose === 'dead') {
    s = trim(outline(deadFigure(job, owner), idx('ink', 0))); // the dead lose their glow
  } else {
    const fig = assemble(job, pose, f, facing === 'nw' ? 'ne' : facing === 'sw' ? 'se' : facing, pose === 'idle' && opts.breath, !!opts.off || !!opts.lamp);
    dress(job, fig);
    const body = createSprite(CW, CH, OX + 4, OY + 10);
    const paint = (list) => { for (const [x, y, t] of list) px(body, x + OX, y + OY, c[t]); };
    paint(fig.parts.back);
    paint(fig.parts.body);
    paint(fig.parts.front);
    // Hands that reach behind the head stay visible; the outline wraps the whole figure.
    s = outline(body, glow, { grow: false });
    if (fig.spec.tool) drawTool(s, fig.spec.tool, OX, OY, fig.dy, c);
    drawThing(s, fig.spec, fig.dy, c);
    if (opts.lamp) drawLantern(s, fig.spec, fig.dy, c);
    s = trim(s);
    if (fig.spec.hop) s.ay += fig.spec.hop; // off the ground
  }
  return flip ? mirror(s) : s;
}

export const sprites = { villager };

// Every pose and frame for the farmer facing se (player), plus each job working and a few
// facings and the rival cloth, so the preview sheet shows the whole set.
const pv = [];
for (const pose of POSES) for (let frame = 0; frame < (pose === 'dead' || pose === 'idle' ? 1 : 4); frame++) pv.push({ job: 'farmer', pose, frame, facing: 'se', owner: 'player' });
for (const job of JOBS) for (let frame = 0; frame < 4; frame++) pv.push({ job, pose: 'work', frame, facing: 'se', owner: 'player' });
for (const job of JOBS) pv.push({ job, pose: 'idle', frame: 0, facing: 'se', owner: 'player' }, { job, pose: 'walk', frame: 0, facing: 'ne', owner: 'rival' });
for (const facing of FACINGS) pv.push({ job: 'forester', pose: 'walk', frame: 1, facing, owner: 'rival' });
for (let frame = 0; frame < 4; frame++) pv.push({ job: 'builder', pose: 'carry', frame, facing: 'sw', owner: 'player' });
for (const pose of ['cheer', 'kneel', 'point', 'wave', 'cower', 'dizzy', 'angry']) for (let frame = 0; frame < 4; frame++) pv.push({ job: 'idle', pose, frame, facing: 'se', owner: frame & 1 ? 'rival' : 'player' });
for (const pose of ['sit', 'sip', 'dance', 'chat', 'fish', 'sweep', 'water', 'plant', 'bucket', 'douse', 'mourn', 'stretch', 'reach', 'doze', 'cough', 'beg', 'shiver', 'heave']) for (let frame = 0; frame < 4; frame++) pv.push({ job: 'idle', pose, frame, facing: 'se', owner: 'player', off: true });
for (const pose of ['idle', 'walk', 'flee', 'cheer', 'sit', 'wave']) for (let frame = 0; frame < 4; frame++) pv.push({ job: 'child', pose, frame, facing: 'se', owner: frame === 3 ? 'rival' : 'player', hue: frame });
for (let frame = 0; frame < 4; frame++) pv.push({ job: 'idle', pose: 'walk', frame, facing: 'se', owner: 'player', lamp: true });
for (const job of Object.keys(JOB_GLOW)) pv.push({ job, pose: 'walk', frame: 1, facing: 'se', owner: 'player', glow: true });
export const previews = { villager: pv };
