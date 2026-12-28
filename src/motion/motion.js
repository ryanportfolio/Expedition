// Motion layer: everything about how things move on screen that the sim does not need to know.
//
// The sim ticks 30 times a second and walks everyone in straight lines from tile centre to tile
// centre. This layer draws that at the display rate and makes it look alive: positions between
// ticks, rounded corners, eased starts and stops, steps tied to the distance walked, falling trees,
// dust, smoke, swaying trees, a swinging load in the hand.
//
// It only reads the sim. Nothing here moves an entity, draws from game.rng or changes a timing, so a
// seed plays out the same with it on or off. It is on only in the real-time loop (game.start()):
// scenarios and node checks render exact sim positions, as before, unless they enable it.
//
// Order: beginTick() and endTick(dt) wrap one sim tick; frame(alpha, realDt) runs once before each
// render, with alpha the share of the next tick already elapsed. Then at(e) is where e is drawn.
import { pickSurface, worldToScreen } from '../world/iso.js';
import { createParticles } from './particles.js';
import { createFelled } from './felled.js';
import { HAND, heftOf } from '../hand/tunables.js';
import { bakedHand } from '../hand/draw.js';
import { between as inBetween, resting, stroking, STEPS, RIPPLE } from '../hand/morph.js';
import { SHRINK, nearHand, sized, backOff } from '../hand/shy.js';
import { sortOf } from '../hand/pick.js';
import { createImpact } from './impact.js';
import { createIdle } from '../hand/idle.js';
import { ROT_STEP, rotateSprite, squashSprite, stretchSprite, swaySprite } from './sprite-fx.js';

const FAST_FRAME = 1 / 75; // s: screens this fast draw three or more frames a tick, room to spread the effects over
const JUMP = 2.5; // tiles: a longer move in one tick is a teleport, shown at once
/** Seconds of each of the two smoothing stages, per kind. Twice this is how far the drawn body trails. */
const TAU = { villager: 0.06, creature: 0.15 };
const TAU_PANIC = 0.02; // fleeing or burning: sharp turns, and the flames sit on the sim position
const STRIDE = 14; // screen px a villager covers in one four-frame step cycle
const MOVING = { villager: 5, creature: 5 }; // px/s: slower counts as standing
const TURN_HOLD = { villager: 0.1, creature: 0.16 }; // s between two changes of facing
const SWING = { gain: 0.0035, max: 0.75, stiff: 95, damp: 6 }; // load in the hand: rad per px/s, rad, 1/s^2, 1/s
const HAND_LIFT_RATE = [24, 9]; // 1/s: how fast the hand closes on its new height after a grab or drop: empty or light, heavy
const GRIP = [0.92, 0.62]; // share of the held load's lag behind the hand that is taken out, light and heavy; the swing shows the rest
const POSE_STEP = 0.017; // s each in-between frame of a change of pose shows
const RIPPLE_STEP = 0.19; // s each frame of the resting fingers shows
const SHY = new Set(['tale', 'person', 'beast', 'orb']); // what the open hand draws itself in for (sortOf in src/hand/pick.js)
const SHRINK_TIME = 0.13, GROW_TIME = 0.08, SHY_HOLD = 0.3; // s to draw in, to grow back, and that it stays small after leaving someone
const REST = [2, 1], REST_RATE = 20; // view px the open hand waits back, to its own side and down, reaching in when there is something to take; 1/s
const POP_TIME = 0.17; // s: a thing snatched up is squashed, then stretched
const LET_GO = 0.08; // s: how fast a released thing closes on its real path
const SQUASH_TIME = 0.26;
const JOLT_TIME = 0.2; // s a tree shivers after an axe blow
const SMOKE_EVERY = 0.42; // s between puffs of one chimney
const NOTICE = 2.6; // tiles: idle villagers this close to the hand turn to it
const STANDING = new Set(['idle', 'work', 'pray']);
const FEELING = { cheer: 5.5, kneel: 2.2, point: 3, wave: 7, cower: 9, dizzy: 5, angry: 8, folded: 3 }; // reactions (src/village/react.js): frames a second

/** Poses people take when they are not at work (src/village/lives.js): frames a second. */
const LEISURE = { sit: 0.7, sip: 1.1, dance: 4.5, chat: 1.5, fish: 0, sweep: 3.2, water: 5, plant: 3, douse: 0, mourn: 0.5, stretch: 2.6, reach: 4, doze: 0.6, cough: 3.4, beg: 1.2, shiver: 10, heave: 2.4 };
const mix = (a, b, k) => a + (b - a) * k;
/** 0..1 from an entity id, so neighbours never move in step. */
function unit(id, salt = 0) {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function createMotion(game) {
  const { world, camera, display, events } = game;
  const particles = createParticles();
  const felled = createFelled(particles);
  const impact = createImpact(game, { particles });
  const idle = createIdle(game, { jolt: (t) => jolts.set(t, JOLT_TIME * 1.6), particles });
  let tracks = new WeakMap(); // villager or creature -> its drawn path
  let squashed = new Map(); // entity -> { t, level }
  let jolts = new Map(); // tree -> seconds left
  let items = new WeakMap(); // entity -> reused draw-list item
  const moved = new Map(); // entity -> [x, y, z] before this tick's first move
  const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let dayShift = 0;
  let mapRef = null, alpha = 1, realDt = 0;
  let cam = { x: 0, y: 0 };
  let shakeAmp = 0, lift = null, drawnHand = null;
  let grip = new Map(); // held or just released entity -> [dx, dy, dz, ease]: drawn this far off its sim position
  let fist = new WeakMap(); // thing in the giant's fist -> the same, as last drawn
  const swing = { a: 0, a0: 0, v: 0 };
  let pops = new Map(); // thing just picked up -> seconds left of its pop
  const pose = { name: null, from: null, k: STEPS, t: 0, dx: 0, dy: 0, reach: 0, shy: 0, shyT: 0 }; // shy: 0 full size .. 1 small // the pose shown, the one it comes from, steps done
  let crumbs = 0;

  const clockOfDay = () => { const v = game.systems.village; return v?.ready ? v.sim.dayTime() : motion.time; };
  const motion = {
    enabled: false,
    time: 0,
    particles,
    felled,
    impact,
    idle,
    /** True when the player's system asks for less movement; also stops flashes and camera glides. */
    get reduced() { return !!reduced?.matches; },
    get alpha() { return alpha; },
    /** Real seconds this frame took. */
    get frameTime() { return realDt; },
    /** Seconds into the first day, for the light (src/render/daylight.js): the village keeps the time, so the
     * light and what people do agree. */
    dayTime: () => clockOfDay() + dayShift,
    /** Moves the clock of the sky, not the game: dev and scenarios. */
    setDayTime(s) { dayShift = s - clockOfDay(); },

    enable(on = true) {
      motion.enabled = on;
      world.moved = on ? moved : null;
      world.drawnAt = on ? pickAt : null;
      game.fx.stagger = on ? 1 : 0;
      reset();
    },

    beginTick() {
      if (!motion.enabled) return;
      moved.clear();
    },

    endTick(dt) {
      if (!motion.enabled) return;
      if (world.height !== mapRef) reset();
      motion.time += dt;
      for (const v of world.query({ kind: 'villager' })) follow(v, dt);
      for (const c of world.query({ kind: 'creature' })) follow(c, dt);
      for (const [e, s] of squashed) if ((s.t -= dt) <= 0) squashed.delete(e);
      for (const [e, t] of jolts) if (t <= dt) jolts.delete(e); else jolts.set(e, t - dt);
      for (const [e, t] of pops) if (t <= dt) pops.delete(e); else pops.set(e, t - dt);
      stepSwing(dt);
      drawn(dt);
      shakeAmp = Math.max(0, shakeAmp - shakeAmp * 9 * dt - 0.6 * dt);
      strikes(dt);
      chimneys(dt);
      particles.update(dt);
      felled.update(dt);
      impact.update(dt);
      idle.update(dt);
      game.scenery.update();
    },

    /** Once per display frame, before the render. */
    frame(a, dt) {
      alpha = Math.min(1, Math.max(0, a));
      realDt = dt;
      game.fx.stagger = dt < FAST_FRAME ? 2 : 1;
      const t = motion.time + alpha / 30;
      const amp = Math.min(3, shakeAmp);
      cam = {
        x: Math.round(camera.x) + Math.round(amp * 0.6 * Math.sin(t * 71)),
        y: Math.round(camera.y) + Math.round(amp * Math.sin(t * 53)),
      };
      placeHand();
    },

    /** Camera position to render with: whole world pixels. */
    camera: () => cam,

    /** The drawn path of a villager or the creature: { gait, moving, speed, facing }, or null. */
    track: (e) => tracks.get(e) ?? null,

    /** Where e is drawn: { x, y, z }. Things that stand still return themselves. */
    at(e) {
      const roll = impact.at(e, alpha);
      if (roll) return roll;
      const p = between(e), g = grip.size ? grip.get(e) : null;
      return g ? { x: p.x + g[0], y: p.y + g[1], z: p.z + g[2] } : p;
    },

    /** The draw-list item for e: itself when it stands still, else a copy at its drawn position. */
    item(e) {
      if (e.kind === 'tree') return tree(e);
      if (e.kind === 'villager' && !e.held && !e.airborne && !grip.size && !squashed.size && e.carriedBy == null) { // the many, without the steps they do not need
        const t = tracks.get(e);
        if (t) {
          const it = slot(e);
          it.x = mix(t.px, t.x, alpha); it.y = mix(t.py, t.y, alpha); it.z = mix(t.pz, t.z, alpha) ?? 0;
          it.sprite = e.sprite;
          return it;
        }
      }
      const p = motion.at(e), sq = squashed.get(e);
      const inHand = e.held && e.carriedBy == null;
      if (p === e && !sq && !inHand) return e;
      const it = slot(e);
      it.x = p.x; it.y = p.y; it.z = p.z ?? 0;
      it.sprite = inHand ? motion.heldSprite(e) : e.airborne || impact.tumbling(e) ? impact.sprite(e, alpha) : sq ? landedSprite(e.sprite, sq) : e.sprite;
      return it;
    },

    /** Pose, frame and facing a villager is drawn with. */
    villagerLook,

    /** Where the hand is drawn this frame: { pose, x, y, z }. */
    hand: () => drawnHand ?? game.systems.hand.state,

    /** Sprite of something in the hand: it hangs from the grip and swings as the hand moves. */
    heldSprite(e) {
      if (!e.sprite || e.kind === 'orb') return e.sprite;
      const pop = pops.get(e), s = !pop ? e.sprite : pop > POP_TIME * 0.65 ? squashSprite(e.sprite, 1) : stretchSprite(e.sprite);
      return rotateSprite(s, Math.round(mix(swing.a0, swing.a, alpha) / ROT_STEP), 'top');
    },

    dust(x, y, z, o) { if (seen(x, y, z)) particles.dust(x, y, z, o); },
    /** Shakes the view for something that happens at world point (x, y, z), when that is in view and
     * the player has not turned effects off. */
    shake(power, x, y, z) {
      if (motion.reduced || !game.settings.effects || !seen(x, y, z)) return;
      shakeAmp = Math.min(3, Math.max(shakeAmp, power * 0.8));
    },
    draw(ctx) {
      particles.draw(ctx, alpha);
      felled.draw(ctx, alpha);
      impact.draw(ctx, alpha);
      idle.draw(ctx, alpha);
      game.scenery.draw(ctx);
    },
  };

  /** Where a click finds e: its drawn path as of the last tick, whatever share of the next one has
   * been shown since, so when a frame happened to be drawn never decides what is picked up. */
  function pickAt(e) {
    return tracks.get(e) ?? e;
  }

  /** Where e is between its last two ticks, before the hand's grip. */
  function between(e) {
    const by = e.carriedBy != null ? world.get(e.carriedBy) : null;
    if (by && tracks.has(by)) {
      const p = motion.at(by), o = by.kind === 'creature' ? game.systems.creature.handOffset?.() : null;
      if (o) { // in the giant's fist; the offset is kept for the moment he lets go
        const q = { x: p.x + o[0] / 32, y: p.y - o[0] / 32, z: p.z - o[1] / 8 };
        fist.set(e, [q.x - e.x, q.y - e.y, q.z - e.z, 1]);
        return q;
      }
      return { x: p.x + e.x - by.x, y: p.y + e.y - by.y, z: p.z + (e.z ?? 0) - (by.z ?? 0) };
    }
    const t = tracks.get(e);
    if (t) return { x: mix(t.px, t.x, alpha), y: mix(t.py, t.y, alpha), z: mix(t.pz, t.z, alpha) };
    const m = moved.get(e);
    if (!m || Math.hypot(e.x - m[0], e.y - m[1]) > JUMP) return e;
    return { x: mix(m[0], e.x, alpha), y: mix(m[1], e.y, alpha), z: mix(m[2], e.z, alpha) };
  }

  /** The hand sits exactly over the pointer as it is now, not as it was last tick, and what it holds
   * hangs from it. */
  function placeHand() {
    const hand = game.systems.hand.state, p = game.input.pointer, want = hand.z - hand.ground;
    const first = hand.held.length ? world.get(hand.held[0]) : null, heft = first ? heftOf(first) : 0;
    const k = 1 - Math.exp(-mix(...HAND_LIFT_RATE, heft) * realDt);
    lift = lift === null ? want : mix(lift, want, k);
    const hit = p.inside ? pickSurface(p.sx + cam.x + 0.5, p.sy + cam.y + 0.5, game.surface.get()) : null;
    const { x, y, z: ground } = hit ?? { x: hand.x, y: hand.y, z: hand.ground };
    settlePose(hand);
    drawnHand = { pose: hand.pose, sprite: handNow(hand), x, y, z: ground + lift, dx: Math.round(pose.dx), dy: Math.round(pose.dy) };
    const close = Math.exp(-realDt / LET_GO);
    for (const [e, g] of grip) {
      if (world.get(e.id) !== e) { grip.delete(e); continue; } // removed while held: a cancelled orb, a poured-out pile
      if (e.held) continue;
      for (let i = 0; i < 3; i++) g[i] *= close;
      if (Math.abs(g[0]) + Math.abs(g[1]) + Math.abs(g[2]) < 0.02) grip.delete(e);
    }
    if (!first) return;
    const hold = mix(...GRIP, heft);
    const q = between(first), off = [x - q.x, y - q.y, ground + HAND.carryZ - q.z];
    for (const id of hand.held) {
      const e = world.get(id);
      if (!e) continue;
      let g = grip.get(e);
      if (!g) grip.set(e, (g = [0, 0, 0, 0]));
      g[3] = mix(g[3], 1, k); // eases in, so a grab does not snap
      for (let i = 0; i < 3; i++) g[i] = off[i] * hold * g[3];
    }
    // a heavy load holds the hand back with it, so the fingers never leave what they grip
    const back = (1 - hold) * 0.8;
    drawnHand.x -= off[0] * back; drawnHand.y -= off[1] * back;
    drawnHand.z = world.heightAt(drawnHand.x, drawnHand.y) + lift;
  }

  /** Moves the hand on from one pose to the next, and to its place by the pointer. */
  function settlePose(hand) {
    if (hand.pose !== pose.name) {
      // turned round half way: go back by as many steps as were done
      const back = pose.from === hand.pose && pose.k < STEPS;
      pose.k = back ? STEPS - pose.k : pose.name ? 0 : STEPS;
      pose.from = pose.k < STEPS ? pose.name : null; pose.name = hand.pose; pose.t = 0;
    }
    if (pose.k < STEPS) {
      pose.t += realDt;
      while (pose.t >= POSE_STEP && pose.k < STEPS) { pose.t -= POSE_STEP; pose.k++; }
    }
    pose.reach = hand.pose === 'hand-open' && hand.hoverId != null ? Math.min(1, pose.reach + realDt / 0.07) : Math.max(0, pose.reach - realDt / 0.12);
    const back = hand.pose === 'hand-open' && hand.hoverId == null ? 1 : 0, k = 1 - Math.exp(-REST_RATE * realDt);
    const right = hand.right !== false, near = nearHand(display.scale), box = near && hand.pose === 'hand-open' ? shyOf(hand) : null;
    pose.shyT = box ? SHY_HOLD : hand.pose === 'hand-open' && !hand.held.length ? pose.shyT - realDt : 0;
    pose.shy = pose.shyT > 0 ? Math.min(1, pose.shy + realDt / SHRINK_TIME) : Math.max(0, pose.shy - realDt / GROW_TIME);
    let tx = REST[0] * back * (right ? 1 : -1), ty = REST[1] * back;
    if (near && pose.shyT > 0) { const o = backOff(near, right, display.scale, box?.length ? box : null); tx = o.dx; ty = o.dy; }
    const c = hand.pose === 'hand-stroke' && hand.petting != null ? world.get(hand.petting) : null, crown = c?.sprite?.crown;
    if (crown) { // along the top of its head, wherever on the body the pointer rubs: the face stays free
      const q = motion.at(c), at = camera.worldToView(q.x, q.y, q.z ?? 0), p = game.input.pointer;
      const over = Math.max(-13, Math.min(13, (p.sx - at.sx - crown[0]) * 0.8));
      tx = at.sx + crown[0] + over - p.sx; ty = at.sy + crown[1] - 3 + Math.round(over * over * 0.035) - p.sy;
    }
    pose.dx = mix(pose.dx, tx, k);
    pose.dy = mix(pose.dy, ty, k);
  }
  /** Who the empty open hand is small for: their box in view px from the pointer, or null. */
  function shyOf(hand) {
    const p = game.input.pointer, e = hand.hoverId != null ? world.get(hand.hoverId) : null;
    const it = e && SHY.has(sortOf(e)) ? motion.item(e) : e ? null : game.scenery.life.at?.(hand.x, hand.y);
    if (!it?.sprite) return null;
    const v = worldToScreen(it.x, it.y, it.z ?? 0), s = it.sprite;
    const x = Math.round(v.sx - cam.x) - p.sx, y = Math.round(v.sy - cam.y) - p.sy, x0 = x - (it.flipX ? s.w - 1 - s.ax : s.ax);
    return [x0 - 2, y - s.ay - 2, x0 + s.w + 1, y - s.ay + s.h + 1]; // with its outline
  }
  /** The hand's sprite this frame: at its size for now. */
  function handNow(hand) {
    if (pose.shy <= 0) return handFull(hand);
    const near = nearHand(display.scale), step = Math.ceil(pose.shy * SHRINK);
    if (step >= SHRINK && hand.pose === 'hand-open') return near;
    const full = handFull(hand), small = near ? near.w / full.w : 1;
    return sized(full, 1 - (1 - Math.max(0.5, small)) * (step / SHRINK));
  }
  /** A baked pose, one in between, or the fingers at rest. */
  function handFull(hand) {
    const small = display.scale >= 4, get = (p) => bakedHand(p, small), time = motion.time + alpha / 30;
    if (pose.k < STEPS && pose.from) return inBetween(pose.from, hand.pose, pose.k, small, get);
    if (hand.pose === 'hand-open') return pose.reach > 0.5 ? resting(0, true, small, get) : reduced?.matches ? get('hand-open') : resting(Math.floor(time / RIPPLE_STEP) % RIPPLE, false, small, get);
    if (hand.pose === 'hand-stroke') return stroking(Math.floor(time * 8) & 3, small, get);
    return get(hand.pose);
  }

  /** Flat where it hits, then a small spring back up. */
  function landedSprite(s, sq) {
    if (sq.t > SQUASH_TIME * 0.62) return squashSprite(s, sq.level);
    if (sq.t > SQUASH_TIME * 0.35) return squashSprite(s, 1);
    return sq.level > 1 || sq.t > SQUASH_TIME * 0.15 ? stretchSprite(s) : s;
  }

  /** Bits that fly while the hand draws grain, wood or ore out of something. */
  function drawn(dt) {
    const hand = game.systems.hand.state;
    if (hand.drawing == null) { crumbs = 0; return; }
    if ((crumbs -= dt) > 0) return;
    crumbs = 0.08;
    particles.chips(hand.x, hand.y, hand.ground + 0.4, { n: 2, kind: hand.load?.kind === 'ore' ? 'stone' : 'wood' });
  }

  function reset() {
    grip = new Map(); fist = new WeakMap(); drawnHand = null; pops = new Map(); pose.name = pose.from = null; pose.k = STEPS; pose.dx = pose.dy = pose.shy = pose.shyT = 0; impact.clear(); idle.clear();
    mapRef = world.height;
    tracks = new WeakMap(); items = new WeakMap(); squashed = new Map(); jolts = new Map();
    moved.clear(); particles.clear(); felled.clear(); game.scenery.clear();
    cam = { x: Math.round(camera.x), y: Math.round(camera.y) };
    shakeAmp = 0; lift = null; swing.a = swing.a0 = swing.v = 0;
  }

  function slot(e) {
    let it = items.get(e);
    if (!it) items.set(e, (it = { id: e.id, copyOf: e }));
    it.flipX = e.flipX; it.lut = e.lut; it.sortDepth = e.sortDepth;
    return it;
  }

  /** Is a world point in or just outside the view? */
  function seen(x, y, z) {
    const v = camera.worldToView(x, y, z);
    return v.sx > -48 && v.sy > -48 && v.sx < display.w + 48 && v.sy < display.h + 96;
  }

  // ---- walking
  function follow(e, dt) {
    let t = tracks.get(e);
    if (!t) {
      t = { x: e.x, y: e.y, z: e.z, ax: e.x, ay: e.y, az: e.z, px: e.x, py: e.y, pz: e.z, gait: unit(e.id) * STRIDE, speed: 0, moving: false, facing: e.facing ?? 'se', turnT: 0 };
      tracks.set(e, t);
    }
    t.px = t.x; t.py = t.y; t.pz = t.z;
    if (Math.hypot(e.x - t.x, e.y - t.y) > JUMP) { t.px = e.x; t.py = e.y; t.pz = e.z; }
    if (e.held || e.airborne || e.sinking || t.px === e.x && t.py === e.y && t.pz === e.z) {
      t.x = t.ax = e.x; t.y = t.ay = e.y; t.z = t.az = e.z;
    } else {
      const k = 1 - Math.exp(-dt / (e.flee > 0 || e.burning > 0 ? TAU_PANIC : TAU[e.kind]));
      t.ax += (e.x - t.ax) * k; t.ay += (e.y - t.ay) * k; t.az += (e.z - t.az) * k;
      t.x += (t.ax - t.x) * k; t.y += (t.ay - t.y) * k; t.z += (t.az - t.z) * k;
      if (Math.abs(e.x - t.x) + Math.abs(e.y - t.y) + Math.abs(e.z - t.z) < 0.004) { t.x = t.ax = e.x; t.y = t.ay = e.y; t.z = t.az = e.z; }
    }
    // The projected path on flat ground: what the feet have to keep up with.
    const sx = (t.x - t.px - t.y + t.py) * 16, sy = (t.x - t.px + t.y - t.py) * 8;
    const px = e.held || e.airborne ? 0 : Math.hypot(sx, sy);
    t.speed = px / dt;
    t.moving = t.speed > MOVING[e.kind];
    if (t.moving) t.gait += px;
    t.turnT -= dt;
    turn(t, e, sx, sy, px);
  }

  /** Facing from the drawn path. A step nearly along an axis keeps the side it had, and the creature
   * turns through the facing in between, never straight about. */
  function turn(t, e, sx, sy, px) {
    let ns, ew;
    if (t.moving) {
      ns = Math.abs(sy) < px * 0.12 ? t.facing[0] : sy > 0 ? 's' : 'n';
      ew = Math.abs(sx) < px * 0.2 ? t.facing[1] : sx > 0 ? 'e' : 'w';
    } else [ns, ew] = e.kind === 'creature' ? game.systems.creature.state().facing : e.facing ?? t.facing;
    if ((ns === t.facing[0] && ew === t.facing[1]) || t.turnT > 0) return;
    if (e.kind === 'creature' && ns !== t.facing[0] && ew !== t.facing[1]) ns = t.facing[0];
    t.facing = ns + ew;
    t.turnT = TURN_HOLD[e.kind];
  }

  // ---- villagers
  /** Work swing: a slow wind-up, a fast blow, a short rest. Returns the frame at cycle share c. */
  const swingFrame = (c) => (c < 0.42 ? 0 : c < 0.6 ? 1 : c < 0.7 ? 2 : 3);
  const workPeriod = (e) => 0.95 + 0.25 * unit(e.id, 3);
  const workCycle = (e, time) => (time / workPeriod(e) + unit(e.id, 1)) % 1;

  function villagerLook(e) {
    const t = tracks.get(e), time = motion.time, u = unit(e.id, 1);
    if (!t || e.pose === 'dead') return e;
    const look = { pose: e.pose, frame: 0, facing: t.facing, breath: 0 };
    if (e.held || e.airborne || impact.tumbling(e)) { // kicking in the air, arms out
      look.pose = 'flee';
      look.frame = Math.floor(time * 9 + u * 4) % 4;
      return look;
    }
    if (FEELING[e.pose]) { look.frame = Math.floor(time * FEELING[e.pose] + u * 4) % 4; look.facing = e.facing; return look; }
    if (t.moving) {
      if (STANDING.has(e.pose) || LEISURE[e.pose] !== undefined) look.pose = e.carry ? 'carry' : 'walk'; // still arriving
      look.frame = Math.floor((t.gait / STRIDE) * 4) % 4;
      return look;
    }
    const rate = LEISURE[e.pose];
    if (rate !== undefined) {
      if (e.pose === 'douse') look.frame = Math.max(0, Math.min(3, Math.floor((1 - (e.work?.t ?? 0) / 0.9) * 4))); // one throw
      else if (e.pose === 'fish') { const c = (time * 0.22 + u) % 1; look.frame = c < 0.45 ? 0 : c < 0.85 ? 1 : c < 0.93 ? 2 : 3; }
      else look.frame = Math.floor(time * rate + u * 4) % 4;
      return look;
    }
    if (e.pose === 'bucket') { look.frame = 1; return look; }
    if (e.pose === 'flee') { look.frame = Math.floor(time * 9 + u * 4) % 4; return look; } // cornered
    if (e.pose === 'carry') { look.frame = 1; return look; }
    if (e.pose === 'pray' || (e.pose === 'work' && e.job === 'worshipper')) { look.frame = Math.floor(time * 1.6 + u * 4) % 4; return look; }
    if (e.pose === 'work') { look.frame = swingFrame(workCycle(e, time)); return look; }
    // Standing: breathe, glance about, and turn to the hand when it is close.
    look.pose = 'idle';
    look.breath = (time * 0.55 + u) % 1 < 0.45 ? 1 : 0;
    const h = game.systems.hand?.state;
    if (h && game.input.pointer.inside && Math.hypot(h.x - e.x, h.y - e.y) < NOTICE) {
      const dx = h.x - e.x, dy = h.y - e.y;
      look.facing = (dx + dy >= 0 ? 's' : 'n') + (dx - dy >= 0 ? 'e' : 'w');
    } else if ((time * 0.17 + unit(e.id, 2)) % 1 > 0.72) look.facing = t.facing[0] + (t.facing[1] === 'e' ? 'w' : 'e');
    return look;
  }

  /** Chips, and a shiver of the tree, on the tick an axe, pick or mallet lands. */
  function strikes(dt) {
    for (const v of world.query({ kind: 'villager' })) {
      if (v.pose !== 'work' || v.held || !tracks.get(v) || tracks.get(v).moving) continue;
      if (v.job !== 'forester' && v.job !== 'builder' && v.job !== 'miner') continue;
      if (swingFrame(workCycle(v, motion.time)) < 2 || swingFrame(workCycle(v, motion.time - dt)) >= 2) continue;
      if (!seen(v.x, v.y, v.z)) continue;
      const side = tracks.get(v).facing[1] === 'e' ? 0.25 : -0.25;
      particles.chips(v.x + side, v.y - side, v.z + 0.6, { n: 2, kind: v.job === 'miner' ? 'stone' : 'wood' });
      const o = v.target != null ? world.get(v.target) : null;
      if (o?.kind === 'tree') jolts.set(o, JOLT_TIME);
      game.systems.audio?.hit?.(v.job === 'miner' ? 'pick' : v.job === 'forester' ? 'chop' : 'hammer', v.x, v.y, v.z);
    }
  }

  // ---- the world around them
  /** Trees lean with gusts that cross the island, and shiver when struck. */
  function tree(e) {
    const p = motion.at(e), sq = squashed.get(e), j = jolts.get(e);
    let k = 0;
    if (j) k = Math.floor(j * 20) % 2 ? 1 : -1;
    else if (!reduced?.matches && p === e && (e.growth ?? 1) >= 0.5) {
      const t = motion.time;
      const g = Math.sin(t * 0.8 - e.x * 0.22 - e.y * 0.1) + 0.6 * Math.sin(t * 1.9 + unit(e.id) * 6.28);
      k = g > 0.95 ? 1 : g < -1.25 ? -1 : 0;
    }
    const inHand = e.held && e.carriedBy == null, air = e.airborne, lying = impact.lying(e);
    if (lying && !air) { const it = slot(e); it.x = p.x; it.y = p.y; it.z = p.z ?? 0; it.sprite = lying; return it; }
    if (p === e && !k && !sq && !inHand) return e;
    const it = slot(e);
    it.x = p.x; it.y = p.y; it.z = p.z ?? 0;
    it.sprite = inHand ? motion.heldSprite(e) : air ? impact.sprite(e, alpha) : sq ? landedSprite(e.sprite, sq) : k ? swaySprite(e.sprite, k) : e.sprite;
    return it;
  }

  /** Smoke from the chimney of every finished house in view, each on its own beat. */
  function chimneys(dt) {
    for (const b of world.query({ kind: 'building' })) {
      if (b.type !== 'house' || b.dark || b.owner !== 'player' || b.stage !== 'done' || b.burning > 0 || !b.sprite) continue;
      const beat = motion.time / SMOKE_EVERY + unit(b.id);
      if (Math.floor(beat) === Math.floor(beat - dt / SMOKE_EVERY) || !seen(b.x, b.y, b.z)) continue;
      const c = chimneyTop(b.sprite);
      // The point (c.dx, c.dy) px from the anchor, kept at the house's own depth.
      particles.smoke(b.x + c.dx / 32, b.y - c.dx / 32, (b.z ?? 0) - c.dy / 8);
    }
  }
  const chimneyTops = new WeakMap();
  /** Topmost opaque pixels of a house sprite, relative to its anchor: the chimney stands highest. */
  function chimneyTop(s) {
    let c = chimneyTops.get(s);
    if (c) return c;
    c = { dx: 0, dy: -s.ay };
    for (let y = 0; y < s.h; y++) {
      const xs = [];
      for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x]) xs.push(x);
      if (xs.length) { c = { dx: (xs[0] + xs[xs.length - 1]) / 2 - s.ax, dy: y - s.ay }; break; }
    }
    chimneyTops.set(s, c);
    return c;
  }

  // ---- the hand
  function stepSwing(dt) {
    swing.a0 = swing.a;
    const id = game.systems.hand?.state.held[0], e = id != null ? world.get(id) : null;
    if (!e) { swing.a = swing.a0 = swing.v = 0; return; }
    const m = moved.get(e), vx = m ? ((e.x - m[0] - e.y + m[1]) * 16) / dt : 0;
    // The load trails: hand going right, the foot of the load hangs back to the left (clockwise).
    // Heavy loads swing slower and longer.
    const heft = heftOf(e), want = Math.max(-SWING.max, Math.min(SWING.max, vx * SWING.gain));
    swing.v += ((want - swing.a) * SWING.stiff * (1.2 - 0.7 * heft) - swing.v * SWING.damp * (1.1 - 0.4 * heft)) * dt;
    swing.a = Math.max(-SWING.max, Math.min(SWING.max, swing.a + swing.v * dt));
  }

  // ---- things that happen
  events.on('grab', ({ entityId }) => {
    const e = motion.enabled ? world.get(entityId) : null;
    if (!e || e.kind === 'orb') return;
    pops.set(e, POP_TIME);
    const z = world.heightAt(e.x, e.y);
    if (e.z - z > 1) return; // caught in the air: nothing leaves the ground
    motion.dust(e.x, e.y, z, { n: 3 + Math.round(6 * heftOf(e)), power: 0.6 + 0.5 * heftOf(e) });
    if (e.kind === 'tree') particles.leaves(e.x, e.y, z + 3, { n: 7, ground: z });
  });
  events.on('release', ({ entityId, by }) => {
    const e = by === 'creature' && motion.enabled ? world.get(entityId) : null, f = e && fist.get(e);
    if (f) { grip.set(e, f); fist.delete(e); } // it flies from the fist and closes on its real path
  });
  events.on('landed', ({ entityId, speed = 0, kind, x, y, z, water }) => {
    if (!motion.enabled || water || kind === 'orb') return;
    const e = world.get(entityId);
    if (e && speed > 4) squashed.set(e, { t: SQUASH_TIME, level: speed > 11 ? 2 : 1 });
    if (speed > 3) motion.dust(x, y, z, { n: Math.min(14, 2 + Math.round(speed / 1.6)), power: Math.min(2, speed / 10) });
  });
  events.on('tree-felled', ({ tree: o, by }) => {
    if (!motion.enabled || !o.sprite || !seen(o.x, o.y, o.z ?? 0)) return;
    const away = by ? (o.x - by.x) - (o.y - by.y) : 0;
    felled.fell({ sprite: o.sprite, x: o.x, y: o.y, z: o.z ?? 0, dir: Math.abs(away) > 0.05 ? Math.sign(away) : unit(o.id) < 0.5 ? -1 : 1 });
  });

  return motion;
}
