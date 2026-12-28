// What the giant looks like while the visual motion layer (game.motion) is on: turns the sim's pose
// and action clock into the in-between opts of the 'creature' sprite (src/art/painters/creature.js,
// opts with `ph`), blends from one pose to the next, and reports footfalls and smash blows to the
// motion layer. It also gives the giant its small life while the sim has it standing about: it breathes,
// blinks, scratches, stretches, watches a butterfly (or stands and sulks, raised cruel), and its eyes
// follow the hand. It only reads the sim: nothing here is read back, and it draws no random numbers.
//
// The drawn body trails the sim by about 0.3 s, so an action's first LAG seconds are still spent
// walking up to the target. Action times below count from the sim's start of the pose, and their
// last entry is the tick on which finish() applies the effect (the object leaves the hand, the
// building loses hp).
import { CREATURE as T } from './tunables.js';
import { lightAt } from '../render/daylight.js';
import { creatureHand, plantOffset, strideLength, CREATURE_SIZES } from '../art/painters/creature.js';

const LAG = 0.3, LAG_TICKS = 9;
const WALK_STEPS = 24; // sprites per stride cycle (about 1.2 px of ground each)
const STOP = 0.05; // smaller sim moves per tick than this many px count as standing

// [seconds, keyframe, ease]: ease is how the pose arrives at that keyframe. 'in' = accelerating.
const ONCE = {
  throw: { of: 1.2, keys: [[0.4, 0], [0.92, 1], [1.07, 1.2], [1.2, 3, 'in']] },
  // Smash keys run past 5 (= 0 again) for the second blow. Blows land on key 3 and key 8.
  smash: { of: 2, keys: [[0.4, 0], [0.68, 1], [0.78, 1.1], [0.93, 3, 'in'], [1.12, 3.5], [1.62, 5], [1.76, 6], [1.85, 6.1], [2, 8, 'in']] },
  eat: { of: 1.5, keys: [[0.55, 0], [0.9, 1], [1.15, 2], [1.35, 3]] },
};
const FIRST_BLOW = 0.93;
const LIFT = { of: 1, keys: [[0.6, 0], [0.95, 1]] }, LOWER = { of: 1, keys: [[0.4, 1], [0.95, 0]] };
// Follow-through once the act is over in the sim (its 1.5 s pause covers it).
const AFTER = {
  throw: { pose: 'throw', keys: [[0, 3], [0.12, 4, 'out'], [0.24, 4]] },
  smash: { pose: 'smash', keys: [[0, 3], [0.2, 3.25], [0.5, 4]] },
  eat: { pose: 'eat', keys: [[0, 3], [0.3, 4]] },
  haul: { pose: 'load', keys: [[0, 0], [0.15, 0]] },
};
const UPROOT = { of: 1.3, keys: [[0.35, 0], [0.6, 1], [0.95, 2], [1.12, 3, 'in'], [1.3, 3]] };
// Stamps twice; the foot lands on key 2.
const STOMP = { of: 2.5, keys: [[0.3, 0], [0.6, 1], [0.74, 2, 'in'], [1, 2], [1.35, 4], [1.6, 5], [1.74, 6, 'in'], [2.1, 6], [2.5, 7]] };
const STAMPS = [0.74, 1.74];
// What it does with a quiet moment: [pose, seconds]. One is picked every FIDGET seconds, by the clock.
const FIDGET = 6.5;
const KIND = [['watch', 5.6], ['scratch', 2.4], ['stretch', 2.2], ['idle', 0], ['wave', 2]];
const CRUEL = [['grump', 5], ['scratch', 2.4], ['grump', 5], ['idle', 0], ['stretch', 2.2]];
const EYES = 14; // tiles: the hand is watched this close
const HURT = [[0, 0], [0.25, 0.25], [0.6, 1], [0.95, 2]];
// Looping poses: keyframes, seconds per loop, sprites per keyframe.
const LOOP = {
  idle: [4, 3.6, 2], sleep: [4, 4.4, 4], water: [4, 1, 3], play: [6, 1.6, 4], poop: [3, 1.2, 2], happy: [4, 0.9, 3],
  ready: [4, 0.7, 4], twirl: [8, 0.8, 2], proud: [4, 1.4, 3], tada: [4, 1, 4], hide: [4, 1.2, 4], peek: [4, 3, 4], duck: [4, 1.2, 4], sit: [4, 4.4, 2],
  present: [4, 1.5, 4], pick: [4, 1, 4], mourn: [4, 4.4, 2], five: [4, 1.2, 4], peekaboo: [8, 3.2, 3], guard: [4, 1.6, 3], eager: [4, 1.1, 4], marvel: [4, 2.2, 2],
  think: [4, 1.8, 2], ask: [4, 1.5, 4], offer: [4, 1.1, 4], wave: [4, 1, 4], scratch: [4, 1.6, 4], watch: [8, 5.6, 3], stretch: [4, 2.2, 3], grump: [4, 1.6, 2], dance: [8, 1.7, 3], build: [4, 0.9, 6],
};
const GAITS = new Set(['walk', 'haul', 'weak']);
const STEP = { id: 'step', pose: 'walk', ph: 6.5, dir: 'h' }; // one foot lifted: a turn on the spot

const quant = (v, per) => Math.round(v * per) / per;
const smooth = (u) => u * u * (3 - 2 * u);

/** Keyframe position at time t on a list of [time, key, ease]. */
function keyAt(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, k1, ease] = keys[i], [t0, k0] = keys[i - 1];
    if (t >= t1) continue;
    const u = (t - t0) / (t1 - t0);
    return k0 + (k1 - k0) * (ease === 'in' ? u * u : ease === 'out' ? 1 - (1 - u) * (1 - u) : smooth(u));
  }
  return keys[keys.length - 1][1];
}

export function createLook(game) {
  let trail, stride, lastGait, moving, dir, clip, clipT, from, blendT, blendLen, after, lastAct, lastPhase, lastElapsed, stepped, turnT, facingWas, shown, walked, size = 0, lean = 0, resting = 0, clock = 0;

  function reset() {
    if (trail && !trail.length && !clip) return;
    trail = []; // sim positions of the last ticks: where the drawn body is now
    stride = 0.55; lastGait = null; moving = false; dir = 'a';
    clip = null; clipT = 0; from = null; blendT = 0; blendLen = 0;
    after = null; lastAct = null; lastPhase = null; lastElapsed = 0;
    stepped = 1; turnT = 0; facingWas = null; shown = null; walked = false;
  }
  reset();

  const phaseNow = () => (stride - Math.floor(stride)) * 8;

  /** Stride phase from the ground the drawn body has covered. Safe to call from draw and update. */
  function advance(track, gaitPose) {
    const d = lastGait == null ? 0 : track.gait - lastGait;
    lastGait = track.gait;
    if (track.moving && !moving) { stride = 0.55; stepped = 1; } // set off from standing, foot B in front
    moving = track.moving;
    if (moving && d > 0 && d < 64) stride += d / strideLength(gaitPose, dir, size);
  }

  const gaitPose = () => (clip && GAITS.has(clip.pose) ? clip.pose : 'walk');

  /** Heading of the drawn body on screen, from the ticks around where it is now. */
  function heading() {
    if (trail.length < 3) return;
    const a = trail[0], b = trail[2], dx = Math.abs(b.x - a.x - b.y + a.y) * 16, dy = Math.abs(b.x - a.x + b.y - a.y) * 8;
    if (dx + dy < STOP) return;
    dir = dy < dx * 0.25 ? 'h' : dx < dy * 0.8 ? 'v' : 'a';
  }

  const loop = (pose, t, extra) => {
    const [n, secs, per] = LOOP[pose];
    return { id: pose, pose, ph: quant((t / secs) * n, per) % n, ...extra };
  };

  /** Standing about: one small thing after another, in an order the clock settles. */
  function fidget() {
    const still = Math.floor(clock / FIDGET), t = clock - still * FIDGET - 0.5, list = lean <= -3 ? CRUEL : KIND;
    const n = Math.imul(still + 7, 2654435761) >>> 0, [pose, secs] = list[(n >>> 8) % list.length];
    if (resting > 1 && t > 0 && t < secs) return loop(pose, clip?.id === pose ? clipT : 0);
    return loop('idle', clip?.id === 'idle' ? clipT : 0);
  }

  /** The pose the giant should be in now. */
  function want(act, pose, weak) {
    const petted = pose === 'happy' || pose === 'hurt';
    const doing = act?.phase === 'do';
    if (moving) {
      const g = weak ? 'weak' : act?.verb === 'haul' && act.stage === 1 ? 'haul' : 'walk';
      const w = { id: `${g}:${dir}${petted ? pose : ''}`, pose: g, dir, gait: true };
      return petted ? { ...w, arms: pose, armsPh: pose === 'happy' ? 1 : 0 } : w;
    }
    if (petted) return pose === 'happy' ? loop('happy', clip?.id === 'happy' ? clipT : 0) : { id: 'hurt', pose, ph: quant(keyAt(HURT, clip?.id === 'hurt' ? clipT : 0), 4) };
    if (doing) {
      const { verb } = act, pulls = verb === 'haul' && !act.stage && act.c.target?.kind === 'tree';
      if (pulls) return { id: 'uproot', pose: 'uproot', ph: quant(keyAt(UPROOT.keys, elapsed(act) * (UPROOT.of / T.duration.haul)), 4) };
      if (act.key === 'water:tree') return { id: 'stomp', pose: 'stomp', ph: quant(keyAt(STOMP.keys, elapsed(act) * (STOMP.of / T.duration.water)), 4) % 4 };
      if (act.errand === 'ship') return loop('build', clip?.id === 'build' ? clipT : 0);
      if (act.key === 'play:villager') return loop(lean <= -3 ? 'grump' : 'dance', clip?.id === (lean <= -3 ? 'grump' : 'dance') ? clipT : 0);
      const once = verb === 'haul' ? (act.stage ? LOWER : LIFT) : ONCE[verb];
      if (once) {
        const ph = quant(keyAt(once.keys, elapsed(act) * (once.of / T.duration[verb])), 4);
        return { id: `${verb}${act.stage}`, pose: verb === 'haul' ? 'load' : verb, ph, bare: verb === 'throw' || act.holdId != null && verb === 'eat' };
      }
      if (LOOP[verb]) return loop(verb, clip?.id === verb ? clipT : 0);
    }
    if (pose !== 'idle' && !GAITS.has(pose) && LOOP[pose]) return loop(pose, clip?.id === pose ? clipT : 0);
    if (after) return { id: `after-${after.verb}`, pose: AFTER[after.verb].pose, ph: quant(keyAt(AFTER[after.verb].keys, after.t), 4), bare: true };
    if (turnT > 0) return STEP;
    return fidget();
  }

  const elapsed = (act) => (T.duration[act.verb] ?? 0) - act.t;

  function blendTime(a, b) {
    if (a.gait && b.gait) return 0.12;
    if (a.id === b.id || (b.id.startsWith('after-') && a.pose === b.pose)) return 0;
    if ([a.pose, b.pose].some((p) => p === 'sleep' || p === 'poop')) return 0.6;
    if (b.id === 'hurt') return 0.1;
    return b.id === 'step' ? 0.12 : a.pose === 'smash' ? 0.35 : 0.2;
  }

  function show(next, dt) {
    if (clip && clip.id !== next.id) {
      const len = blendTime(clip, next);
      // Blend from what is on screen; mid-blend that is whichever pose is nearer.
      const src = from && blendT < blendLen / 2 ? from : clip;
      from = len ? { ...src, ph: src.gait ? Math.round(phaseNow()) % 8 : src.ph } : null;
      blendT = 0; blendLen = len; clipT = 0;
    } else clipT += dt;
    clip = next;
    if (from && (blendT += dt) >= blendLen) from = null;
  }

  /** World point `px` screen pixels from the drawn body's feet. */
  function groundAt(entity, px) {
    const p = trail[0] ?? entity;
    const x = p.x + px[0] / 32 + px[1] / 16, y = p.y + px[1] / 16 - px[0] / 32;
    return [x, y, game.world.heightAt(x, y)];
  }

  function blow(entity, n) {
    const f = facingWas ?? 'se';
    const r = (n > 9 ? 24 : 17) * CREATURE_SIZES[size], at = groundAt(entity, [f[1] === 'w' ? -r : r, f[0] === 'n' ? -3 : 3]);
    game.motion.dust(...at, { n, power: 2 });
    game.motion.shake(n > 5 ? 3 : 1, ...at);
    game.systems.audio?.hit?.('landed-rock', ...at, 0.6, 0.6);
  }

  /** Once per sim tick, after the sim has moved on. */
  function update(dt, entity, act, pose, weak, grown = 0, leanStep = 0) {
    size = grown; lean = leanStep;
    clock += dt;
    resting = act || pose !== 'idle' || moving ? 0 : resting + dt;
    trail.push({ x: entity.x, y: entity.y });
    if (trail.length > LAG_TICKS + 1) trail.shift();
    const track = game.motion.track(entity);
    if (!track) return;
    const wasMoving = walked; // `moving` itself may have been moved on by opts() since the last tick
    heading();
    advance(track, gaitPose());

    // What the last tick was doing has ended: finish() ran (or the act was cut short).
    if (lastAct && lastPhase === 'do' && !(act === lastAct && act.phase === 'do')) {
      const { verb } = lastAct, done = lastAct.t <= 0;
      if (done && AFTER[verb] && (verb !== 'haul' || !act)) after = { verb, t: 0 };
      if (done && verb === 'smash' && !moving) blow(entity, 14);
    } else if (after) {
      after.t += dt;
      const keys = AFTER[after.verb].keys;
      if (after.t > keys[keys.length - 1][0]) after = null;
    }
    if (act?.phase === 'do') {
      const e = elapsed(act), at = FIRST_BLOW * (T.duration.smash / ONCE.smash.of);
      if (act.key === 'water:tree') for (const s of STAMPS) if (act === lastAct && lastElapsed < s && e >= s && !moving) blow(entity, 9);
      if (act.verb === 'build' && !moving && clip?.id === 'build' && Math.floor((clipT + 0.34) / 0.9) !== Math.floor((clipT + 0.34 + dt) / 0.9)) blow(entity, 5); // the mallet comes down
      if (act.verb === 'smash' && act === lastAct && lastElapsed < at && e >= at && !moving) blow(entity, 9);
      lastElapsed = e;
      after = null;
    } else lastElapsed = 0;
    lastAct = act; lastPhase = act?.phase ?? null;

    if (turnT > 0) turnT -= dt;
    if (facingWas && track.facing !== facingWas && !moving && clip?.id === 'idle') turnT = 0.2;
    facingWas = track.facing;

    show(want(act, pose, weak), dt);

    // Footfalls: foot A lands at each whole stride, foot B at each half.
    const steps = Math.floor(stride * 2);
    if (moving && steps > stepped) {
      const side = steps % 2 ? 'B' : 'A';
      const at = groundAt(entity, plantOffset(gaitPose(), dir, facingWas, side, size));
      game.motion.dust(...at, { n: weak ? 2 : 4, power: 0.6 });
      game.motion.shake(1, ...at);
      game.systems.audio?.hit?.('giant-step', ...at);
    } else if (wasMoving && !moving) game.motion.dust(...groundAt(entity, [0, 0]), { n: 3, power: 0.5 });
    stepped = steps;
    walked = moving;
  }

  /** Where its eyes point: at the hand while that is about, else about the place. [-1..1, -1..1]. */
  function gaze(entity, facing) {
    const h = game.systems.hand?.state, m = facing[1] === 'w' ? -1 : 1;
    if (h && game.input.pointer.inside && Math.hypot(h.x - entity.x, h.y - entity.y) < EYES) {
      const p = trail[0] ?? entity, sx = (h.x - p.x - h.y + p.y) * 16, sy = (h.x - p.x + h.y - p.y) * 8 - (h.z - entity.z) * 8 + 52;
      const step = (v, by) => (v > by ? 1 : v < -by ? -1 : 0);
      return [step(sx, 16) * m, step(sy, 20)];
    }
    const t = clock % 9;
    return t < 4 ? [0, 0] : t < 5.5 ? [1, 0] : t < 7 ? [-1, 0] : [0, 0];
  }

  /** Sprite opts for this display frame, or null before the first tick with the layer on. */
  function opts(entity, facing, lean, grown, load, extra) {
    const o = body(entity, facing, lean);
    if (!o) return null;
    o.size = grown; o.load = load;
    Object.assign(o, extra);
    if (lightAt(game.motion.dayTime()).lamps > 0.4) o.night = true;
    if (o.facing[0] === 's' && !(o.to && o.mix > 0)) { // in-between sprites are short-lived: no eyes of their own
      const [x, y] = gaze(entity, o.facing);
      if (x || y) o.look = [x, y];
      const t = clock % 3.7;
      if (t < 0.13 || (t > 0.3 && t < 0.4 && clock % 11.1 < 3.7)) { o.blink = true; delete o.look; }
    }
    return o;
  }
  function body(entity, facing, lean) {
    const track = game.motion.track(entity);
    if (!track || !clip) return (shown = null);
    advance(track, gaitPose());
    const o = { pose: clip.pose, facing: track.facing ?? facing, lean, bare: clip.bare || undefined };
    if (clip.gait) Object.assign(o, { ph: (Math.floor((stride - Math.floor(stride)) * WALK_STEPS) / WALK_STEPS) * 8, dir: clip.dir, arms: clip.arms, armsPh: clip.armsPh });
    else Object.assign(o, { ph: clip.ph, dir: clip.dir });
    if (from) {
      // Blends use coarser steps than the poses themselves: they are short and many pairs exist.
      const both = from.gait && clip.gait, slow = blendLen > 0.4 ? 8 : 4;
      const mix = both ? 0.5 : Math.min(slow, Math.floor((blendT / blendLen) * slow + 0.5)) / slow;
      const ph = Math.round((phaseNow() / 8) * 12) % 12 / 1.5;
      if (mix > 0 && mix < 1) {
        const toPh = both ? ph : clip.gait ? Math.round(phaseNow()) % 8 : clip.ph;
        shown = { pose: from.pose, ph: both ? ph : from.ph, dir: from.dir, to: clip.pose, toPh, toDir: clip.dir, mix, facing: o.facing, lean, arms: from.arms, armsPh: from.armsPh, bare: from.bare || clip.bare || undefined };
        return shown;
      }
      if (mix <= 0) return (shown = { ...o, pose: from.pose, ph: from.ph, dir: from.dir, arms: from.arms, armsPh: from.armsPh, bare: from.bare || undefined });
    }
    return (shown = o);
  }

  /** Where the hand holding a thrown (A) or eaten (B) thing is drawn, in screen px from the feet. */
  function handOffset(act) {
    if (!shown || act?.phase !== 'do' || act.holdId == null || (act.verb !== 'throw' && act.verb !== 'eat')) return null;
    return creatureHand(shown, act.verb === 'throw' ? 'A' : 'B');
  }

  return { update, opts, reset, handOffset };
}
