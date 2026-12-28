// Hand system: the player's divine hand. It floats over the terrain under the pointer, picks up,
// carries and throws things, draws grain, wood and ore out in bulk, strokes and slaps the creature, and
// points the creature somewhere.
//
// What a press will do is always shown: pressTarget() picks it, the outline is drawn round it, and
// leftDown acts on that same pick. Small things are caught from a way off, those of a tale first, then
// people, and win over the tree, field or store they stand by (pickReach in src/hand/pick.js). Once picked
// out one stays so for HAND.hold seconds after the pointer slips off it, unless the pointer has clearly
// gone to something else. A press on a tree must move HAND.pull px before it comes up.
//
// Input map (user decisions): left press on a grabbable thing grabs it; dragging carries it and
// letting go releases it with the pointer's speed (slow = drop, fast = throw). Left-drag back and
// forth over the creature strokes it. Left click (no drag) on the creature selects it; a right click
// on the ground then sends it there (tether, on letting the button go). Right click on the creature
// slaps it. A right drag anywhere else pulls the land along, as a middle drag does anywhere; a double
// click on empty ground travels there. Wheel zoom and edge pan belong to the camera.
//
// The hand in bulk (gameplay spec step 1):
// - Drawing. Holding the left button (past drawDelay, so a click takes nothing) on one of the
//   player's fields draws its grain; on a store, the resource under the pointer: its left third (the
//   ore heap) ore, the middle (the barn) grain, the right third (the log stack) wood (storeKindAt).
//   On a tree or an ore rock, a press held still for treeDrawDelay draws the tree's wood or the
//   rock's ore (one drained empty is gone), while a press that moves picks it up as before. The amount grows faster the longer the button is held (HAND.draw) and rides in the hand
//   as one grain, wood or ore pile. While the button stays down the hand keeps drawing from every source
//   of that resource it passes over (stores only when the press began on a store).
// - Dropping a pile, a tree or an ore rock slowly on a player store puts it in stock, as much as the
//   store has room for (VILLAGE.storeCap of each resource); wood or a tree on a blueprint short of
//   wood pays wood in, the rest is left beside it.
// - Pouring. Holding a wood pile over a player site for pourDelay pours it in and god-builds the site
//   (godBuild in src/village/sim.js: the whole job costs VILLAGE.godBuildFactor x the wood).
// - Multi pick-up (HAND.multiPickup). Sweeping across villagers or trees with the button down after
//   grabbing one of them adds every tree the hand passes over and every villager it rests on for sweepRest,
//   once the pointer has moved sweepStart from the press. Letting go always empties the hand: all of
//   it is set down when slow and thrown when fast.
// - Shaking the hand (shakeReversals fast direction changes) or Escape (unless a building is picked
//   for placing) empties it: everything held
//   drops where the hand is and an orb is cancelled (it vanishes uncast; its pedestal refills).
//   Letting go of an orb over an interface panel cancels it too.
// - Over a panel the empty hand is not drawn (nor its shadow or the hover outline): the pointer is
//   the interface's there.
//
// Throws and landings. Someone thrown rolls on from where they come down (slideFrom) and is put where they
// end up at once; src/motion/impact.js draws the tumble there. A small stone thrown flat at water skips, a
// flying rock bowls people over, a rock set down on another stays on top of it (e.on) until that one goes,
// and a thrown tree lies on its side (e.lying). An empty hand moved quickly to and fro over someone tickles.
//
// Events (spec): grab { entityId, kind, miracle, x, y, z, vx, vy, vz }, release (the same, plus
// thrown and shaken: a villager dropped slowly takes the job of the place it lands by, a shaken one
// loses a job set by hand; src/village/sim.js), landed { entityId,
// speed, kind, x, y, z, water, thrown, from { vx, vy } }, skip { entityId, x, y, z, n }, bounce { entityId, x,
// y, z, speed, vx, vy }, hit { entityId, buildingId, x, y, z, speed }, stroke / slap { creatureId, strength }, tether { creatureId, x, y },
// act { actor: 'player', verb: 'throw'|'drop'|'uproot', target, weight, x, y } (plus owner, the
// victim's, when a landing killed a villager), shake { count, kind },
// pour { buildingId, amount }. A drawn pile is announced with grab when it first appears.
// Entity fields written: held (while carried), airborne (while flying), sinking, uprooted (trees),
// wood (trees drawn from), amount (piles), hp (villagers killed by a landing, buildings hit by
// rocks), x/y/z/vx/vy/vz.
// Shared state: game.state.selectedCreature (creature id or null).
//
// Pointer presses arrive as events between ticks and are handled at once, so a click (press and
// release with no tick between) works. update(dt) moves the hand, the carried objects and every
// flight; it never touches the DOM. draw(ctx) only reads.
import * as splash from 'pixelfx/fx/water/splash';
import { HAND, isGrabbable, releaseVelocity, bulkRate, heftOf, PILE_KINDS } from '../hand/tunables.js';
import { stepBody, predictLanding } from '../hand/flight.js';
import { hitsEntity, pickEntity, pickReach, sortOf, distanceTo } from '../hand/pick.js';
import { MIRACLE_RAMP, areaOf, affects, createCircle, drawArc, drawTip } from '../hand/aim.js';
import { TUNING } from '../miracles/tuning.js';
import { createAside } from '../hand/aside.js';
import { createStrokeTracker } from '../hand/stroke.js';
import { shadowFor, shadowItem, drawOutline, drawTop } from '../hand/draw.js';
import { getSprite, listSprites } from '../art/registry.js';
import { woodIn, oreIn } from '../village/config.js';
import { removeTree } from '../village/sim.js';
import '../hand/placeholder-art.js';

export { HAND };

const CARD_CLICK = 0.4; // seconds: a shorter press on a miracle card is a click
const DOUBLE_CLICK = 0.35, DOUBLE_PX = 5; // s and view px between the two clicks that travel
const LIT_MAX = 60; // things outlined at once inside a miracle's circle
/** What a villager set down somewhere will do there, by job: { text, icon }. */
const JOB_TAG = {
  worshipper: { text: 'pray', sprite: ['ui-mark', { kind: 'glow' }] },
  farmer: { text: 'farm', sprite: ['ui-target', { target: 'field' }] },
  forester: { text: 'chop', sprite: ['ui-target', { target: 'tree' }] },
  builder: { text: 'build', sprite: ['ui-target', { target: 'building' }] },
  miner: { text: 'mine', sprite: ['ui-target', { target: 'rock' }] },
  home: { text: 'home', sprite: ['want', { need: 'homes' }] },
};
const STILL = Object.freeze({ vx: 0, vy: 0, vz: 0, speed: 0, thrown: false });

export function create(game) {
  const { world, events, input, camera } = game;
  const p = input.pointer;
  game.state ??= {};
  game.state.selectedCreature ??= null;

  const hand = {
    x: 0, y: 0, z: 0, ground: 0,
    petting: null, // id of the giant being stroked
    pose: 'hand-open',
    right: true, // it is drawn coming from the right
    heldId: null, // the first held entity (the one a single grab holds)
    held: [], // ids of everything in the hand, all of one kind
    stowed: false, // a group kept in the hand with the button up
    load: null, // { kind, count, amount } of what is held, for the label and checks
    pouring: null, // id of the site wood is being poured into this tick
    hoverId: null,
    drawing: null, // id of what is being drawn from this tick
    drop: null, // { job, place } or { sink } or { drown }: what letting go now would do
    escaped: false, // the last Esc dropped something or let go of the giant (the interface then does not pause)
    time: 0,
    flights: new Map(), // id -> { x, y, z, vx, vy, vz, bounces, landed, thrown, hit, fromX, fromY }
    sinking: new Map(), // id -> { t }
  };
  let carry = null; // lagged anchor the held objects ride round
  let grabT = 0, slapT = 0, strokeT = 0, strokedAt = -99;
  let gesture = null; // left press without a grab: { pressedId, creatureId, dragged, stroked, lastSx, lastSy }
  // left press with the hand at work: { mode: 'pending' (on a tree, undecided) | 'grab' | 'draw' |
  // 'put' (a stowed group) | 'shaken', t, ... }
  let press = null;
  let lastSx = 0, lastSy = 0;
  let order = null; // a right press on the ground with the giant picked out: { x, y }, sent when it comes up undragged
  let clicked = null; // { t, sx, sy } of the last click on empty ground
  let throwAim = null; // { vsx, vsy }: the pointer's speed, smoothed over frames, for the arc
  const circle = createCircle(), spot = createCircle(), aside = createAside();
  let stacked = null, stackedOn = null; // ids of rocks lying on another, and the map they are on
  const tickler = createStrokeTracker(HAND.tickle);
  let keep = { id: null, t: -99 }; // the small thing the pointer last picked out by itself, and when
  let tickled = { id: null, at: -99, sx: 0, sy: 0 };
  const tracker = createStrokeTracker({
    within: HAND.strokeWindow, need: HAND.strokeReversals, minTravel: HAND.strokeMinTravel, fullSpeed: HAND.strokeFullSpeed,
  });
  const shaker = createStrokeTracker({
    within: HAND.shakeWindow, need: HAND.shakeReversals, minTravel: HAND.shakeMinTravel, fullSpeed: HAND.shakeSpeed,
  });

  const near = () => (p.hit ? { x: p.x, y: p.y } : null);
  const canTouch = (e) => !e.sinking && !e.held && !e.inside && (e.kind === 'creature' || isGrabbable(e));
  /** Whatever a left press would act on now: { e } to take hold of (or the giant), else { b, kind } to
   * draw from, else {}. The same answer for the outline and for the press itself. */
  function pressTarget(now = pickNow()) {
    const e = keep.id != null && hand.time - keep.t <= HAND.hold ? world.get(keep.id) : null;
    if (!e || e === now.e || !canTouch(e)) return now;
    const { d } = distanceTo(e, p.sx, p.sy, camera, world, game.display.scale);
    if (d > HAND.holdReach) return now;
    // gone to something else: right on another small thing, one that is caught no later than this
    if (now.e && HAND.catch[sortOf(now.e)].reach && HAND.catch[sortOf(now.e)].late <= HAND.catch[sortOf(e)].late
      && distanceTo(now.e, p.sx, p.sy, camera, world, game.display.scale).d < 3) return now;
    return { e };
  }
  /** What the pointer picks out by itself, whatever was picked out before. */
  function pickNow() {
    const b = buildingUnder((o) => sim().handSource(o));
    const e = pickReach(world, camera, p.sx, p.sy, canTouch, near(), { scale: game.display.scale, keepId: hand.hoverId, crowdReach: b && b.type !== 'field' ? HAND.storeReach : Infinity });
    // close beside the giant a press is meant for him, unless somebody or something small is there
    const c = !e || !HAND.catch[sortOf(e)].reach ? giantNear() : null;
    if (c || e) return { e: c ?? e };
    if (!b) return {};
    const kind = b.type === 'store' ? sim().handSource(b, { kind: storeKindAt(b) }) : sim().handSource(b);
    return kind ? { b, kind } : {};
  }
  const pickCreature = () => pickEntity(world, camera, p.sx, p.sy, (e) => e.kind === 'creature', near());
  /** The giant, when the pointer is on him or within strokeNear screen px of him. */
  function giantNear() {
    const c = game.systems.creature?.entity ?? world.query({ kind: 'creature' })[0];
    if (!c || world.get(c.id) !== c || !p.hit) return null;
    return hitsEntity(c, p.sx, p.sy, camera, { ...HAND, pickPad: Math.round(HAND.strokeNear / game.display.scale) }, world.drawnAt?.(c) ?? c) ? c : null;
  }
  const isWater = (x, y) => {
    const t = world.tile(Math.floor(x), Math.floor(y));
    return !t || t.ground <= HAND.waterGround;
  };
  const act = (verb, target, weight, x, y, extra) => events.emit('act', { actor: 'player', verb, target, weight, x, y, ...extra });
  /** Is the pointer on an interface panel, not on the world? */
  const overPanel = () => !!game.systems.ui?.overPanel?.();
  /** The village sim once it is set up on this map, else null (the hand then only carries and throws). */
  const sim = () => (game.systems?.village?.ready ? game.systems.village.sim : null);
  /** The player building under the pointer that passes test(b): the one whose sprite is under it,
   * else the one whose footprint holds the hand's ground point (a house drawn over a field in front of
   * it does not hide the field). */
  /** The store resource under the pointer on store b: by the pointer's view x against the store's
   * centre, the left third ore, the middle grain, the right third wood, as the store is drawn. */
  function storeKindAt(b) {
    const v = camera.worldToView(b.x, b.y, b.z ?? world.heightAt(b.x, b.y));
    const third = ((b.fw ?? 2) + (b.fh ?? 2)) * 16 / 6;
    const dx = p.sx - v.sx;
    return dx < -third ? 'ore' : dx > third ? 'wood' : 'grain';
  }
  /** A press on a tree or an ore rock waits (pending) to see whether it draws or picks up. */
  const drawable = (e) => e?.kind === 'tree' || (e?.kind === 'rock' && oreIn(e) >= 1);
  function buildingUnder(test) {
    const s = sim();
    if (!s) return null;
    const b = pickEntity(world, camera, p.sx, p.sy, (e) => e.kind === 'building' && e.owner === 'player' && e.stage !== 'wrecked', near());
    if (b && test(b)) return b;
    const f = p.hit ? s.buildingAt(p.x, p.y) : null;
    return f && test(f) ? f : null;
  }

  // ---------------------------------------------------------------- pointer events
  events.on('pointer-down', ({ button }) => {
    if (game.state.uiCapture) return; // the interface has the pointer: no new grab, stroke, slap or tether
    if (button === 0) leftDown();
    else if (button === 2) rightDown();
    updatePose();
  });
  /** The pause menu is up: the hand does nothing behind it. */
  const covered = () => game.paused;
  let lateUp = false; // the button came up behind one of them: it counts at the next tick
  events.on('pointer-up', ({ button }) => {
    if (button === 0 && covered()) lateUp = !!(press || gesture || (hand.held.length && !hand.stowed)); // a click on the menu is not about the orb waiting in the hand
    else if (button === 0) leftUp();
    else if (button === 2) rightUp();
    updatePose();
  });
  events.on('drag-start', ({ button }) => {
    if (button === 2) order = null; // the land is being dragged: not an order
    if (button !== 0 || covered()) return;
    if (gesture) gesture.dragged = true;
  });
  events.on('key-down', ({ code }) => {
    if (code !== 'Escape') return;
    hand.escaped = false;
    if (covered()) return;
    if (game.systems?.ui?.build?.kind) return; // Esc puts a picked building away; the hand keeps what it holds
    hand.escaped = hand.held.length > 0 || game.state.selectedCreature != null;
    if (hand.held.length) shake();
    else game.state.selectedCreature = null;
  });

  function leftDown() {
    if (hand.held.length) {
      if (hand.stowed) press = { mode: 'put', t: 0, next: 0, put: false, sx: p.sx, sy: p.sy };
      return;
    }
    const { e = null, b, kind } = pressTarget();
    if (drawable(e)) { press = { mode: 'pending', id: e.id, src: e.kind, t: 0, sx: p.sx, sy: p.sy }; return; }
    if (e && e.kind !== 'creature') { grab(e); press = { mode: 'grab', t: 0, sx: p.sx, sy: p.sy }; return; }
    if (!e) {
      // the press may still turn out to be a rub across the creature or a click: it keeps a gesture
      if (kind) press = { mode: 'draw', t: 0, kind, trees: false, stores: b.type !== 'field' };
    }
    gesture = { pressedId: e ? e.id : null, creatureId: e ? e.id : null, dragged: false, stroked: false, on: e?.kind === 'creature', far: 0, lastSx: p.sx, lastSy: p.sy };
    tracker.reset();
  }

  /** How fast what the hand lets go of flies. A hand that has come to rest throws nothing, however fast it got there. */
  const letGoSpeed = () => (p.still >= HAND.rest ? STILL : releaseVelocity(p.vsx, p.vsy));

  function leftUp() {
    const pr = press, g = gesture;
    press = null;
    gesture = null;
    if (pr?.mode === 'shaken' || pr?.mode === 'pending') return; // a click on a tree or an ore rock does nothing
    if (pr?.mode === 'put') {
      // one click puts one out: dropped, or thrown when the click flicks
      if (!pr.put) { const e = heldList()[0]; if (e) releaseOne(e, Math.hypot(p.sx - pr.sx, p.sy - pr.sy) < HAND.flickMin ? STILL : letGoSpeed()); }
      return;
    }
    // a click on a miracle card, not a drag: the orb stays in the hand and the next click casts it
    if (pr?.card && pr.t < CARD_CLICK && overPanel() && heldList().length) { hand.stowed = true; return; }
    const list = heldList();
    // the same for an orb clicked on its pedestal: it never goes off where it was picked up
    if (list[0]?.kind === 'orb' && !hand.stowed && pr?.mode === 'grab' && pr.t < CARD_CLICK && Math.hypot(p.sx - pr.sx, p.sy - pr.sy) < 8) { hand.stowed = true; return; }
    if (list.length && !hand.stowed) {
      const v = letGoSpeed();
      // release speed decides for a group too: a flick throws everything held
      for (const e of list) releaseOne(e, v.thrown || list.length === 1 ? v : STILL);
      return;
    }
    if (!g || g.dragged || g.stroked) return;
    // a click: on the creature selects it, anywhere else clears the selection
    const had = game.state.selectedCreature;
    game.state.selectedCreature = g.pressedId;
    if (g.pressedId != null || pr || had != null || !p.hit) { clicked = null; return; }
    // the second of two quick clicks on empty ground travels there
    const t = input.now() / 1000;
    if (clicked && t - clicked.t < DOUBLE_CLICK && Math.hypot(p.sx - clicked.sx, p.sy - clicked.sy) <= DOUBLE_PX) {
      clicked = null;
      camera.glideTo(p.x, p.y, p.z);
    } else clicked = { t, sx: p.sx, sy: p.sy };
  }

  function rightDown() {
    if (hand.stowed && heldList()[0]?.kind === 'orb') { shake(); return; } // puts a clicked miracle back
    const c = pickCreature();
    if (c) {
      slapT = HAND.slapPose;
      events.emit('slap', { creatureId: c.id, strength: 1 });
      return;
    }
    order = game.state.selectedCreature != null && p.hit ? { x: p.x, y: p.y } : null;
    camera.grabLand(2, p.sx, p.sy);
  }

  /** The right button comes up: a press that did not drag the land sends the picked-out giant there. */
  function rightUp() {
    const to = order, sel = game.state.selectedCreature;
    order = null;
    if (!to || input.cancelling || covered() || sel == null || !world.get(sel)) return;
    events.emit('tether', { creatureId: sel, x: to.x, y: to.y });
    game.state.selectedCreature = null;
  }

  /**
   * Puts the orb of `miracle` in the hand at once, wherever the camera is: the interface calls this on
   * a press on a miracle card, so a drag starts there. `pointer` ({ sx, sy } in view px) defaults to
   * the live pointer. Letting go over a panel cancels it for free. Called with no button down (a key),
   * the orb stays in the hand until the next click. True when the hand now carries that orb; false
   * with the hand full, behind the menu, with no temple, or without the worship to pay for it (which
   * also reports `miracle-fizzle`, so the player hears why).
   */
  function takeOrb(miracle, pointer = null) {
    if (covered() || heldList().length || !(miracle in TUNING.costs)) return false;
    const at = pointer && Number.isFinite(pointer.sx) ? input.toWorld(pointer.sx, pointer.sy) : p.hit ? p : null;
    const x = at?.x ?? hand.x, y = at?.y ?? hand.y;
    const cost = game.systems.miracles.price(miracle), power = game.state.power ?? 0;
    if (power < cost) { events.emit('miracle-fizzle', { miracle, x, y, cost, power }); return false; }
    const e = game.systems.miracles.orbs.conjure(miracle);
    if (!e) return false;
    hand.x = x; hand.y = y; hand.ground = world.heightAt(x, y);
    world.move(e, x, y, hand.ground + HAND.carryZ);
    gesture = null;
    grab(e);
    if (p.buttons & 1) press = { mode: 'grab', t: 0, sx: p.sx, sy: p.sy, card: true };
    else { press = null; hand.stowed = true; }
    updatePose();
    return true;
  }

  function setHeld(ids) {
    hand.held = ids;
    hand.heldId = ids[0] ?? null;
    if (!ids.length) { carry = null; hand.stowed = false; }
  }

  /** Puts entity e in the hand (added to what it holds when `more`). */
  function grab(e, more = false) {
    if (!more) setHeld([]);
    setHeld([...hand.held, e.id]);
    hand.flights.delete(e.id);
    e.lying = 0; e.on = null;
    e.held = true;
    e.airborne = false;
    e.z ??= world.heightAt(e.x, e.y);
    e.vx = e.vy = e.vz = 0;
    carry ??= { x: e.x, y: e.y, z: e.z };
    grabT = HAND.grabPose;
    events.emit('grab', { entityId: e.id, kind: e.kind, miracle: e.miracle, x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0 });
    if (e.kind === 'tree' && !e.uprooted) {
      e.uprooted = true;
      act('uproot', 'tree', HAND.weights.uproot, e.x, e.y);
    }
  }

  /** Lets entity e out of the hand with launch velocity v ({ vx, vy, vz, thrown }). A slow drop of a
   * pile or tree over a player store or blueprint puts it in (unless shaken out). */
  function releaseOne(e, v, { shaken = false } = {}) {
    // the ground behind a panel is not where the player meant to cast
    if (e.kind === 'orb' && overPanel()) { cancelOrb(e); return; }
    setHeld(hand.held.filter((id) => id !== e.id));
    e.held = false;
    // what is held trails the hand a little: set down in a hurry it still goes where the hand points
    if (!v.thrown && !shaken && p.hit && !hand.held.length) world.move(e, p.x, p.y, Math.max(e.z, world.heightAt(p.x, p.y)));
    launch(e, v.vx, v.vy, v.vz, v.thrown);
    if (!v.thrown && !shaken) stackOn(e);
    events.emit('release', { entityId: e.id, kind: e.kind, miracle: e.miracle, x: e.x, y: e.y, z: e.z, vx: v.vx, vy: v.vy, vz: v.vz, thrown: !!v.thrown, shaken });
    // orbs report their own act when the miracle is cast
    if (e.kind !== 'orb') act(v.thrown ? 'throw' : 'drop', e.kind, v.thrown ? HAND.weights.throw : HAND.weights.drop, e.x, e.y);
    if (v.thrown || shaken || !world.get(e.id)) return;
    const b = sinkUnder(e.kind, e);
    if (b) sim().handPut(b, e);
  }

  /** The player building under the hand that takes a drop of `kind` (a pile kind, 'tree' or 'rock';
   * `e` the thing dropped, for a rock's ore), or null. */
  function sinkUnder(kind, e = null) {
    const s = sim();
    if (!s || !(PILE_KINDS.has(kind) || kind === 'tree' || kind === 'rock')) return null;
    return buildingUnder((b) => s.handSink(b, kind, e));
  }

  /** The held orb vanishes uncast; the orbs module drops it and its pedestal refills. */
  function cancelOrb(e) {
    setHeld(hand.held.filter((id) => id !== e.id));
    world.remove(e.id);
  }

  /** Empties the hand where it is: everything held falls, scattered a little; an orb is cancelled. */
  function shake() {
    const list = heldList();
    if (!list.length) return;
    events.emit('shake', { count: list.length, kind: list[0].kind });
    list.forEach((e, i) => {
      if (e.kind === 'orb') { cancelOrb(e); return; }
      const a = (i * 2.4) % (Math.PI * 2), k = list.length > 1 ? HAND.shakeScatter : 0;
      releaseOne(e, { vx: Math.cos(a) * k, vy: Math.sin(a) * k, vz: k, thrown: false }, { shaken: true });
    });
    setHeld([]);
    press = press ? { mode: 'shaken' } : null;
    gesture = null;
  }

  /** Puts entity e in flight from where it is with velocity (vx, vy, vz). Also used by checks. */
  function launch(e, vx, vy, vz, thrown = Math.hypot(vx, vy) > 0) {
    e.z ??= world.heightAt(e.x, e.y);
    hand.flights.set(e.id, { x: e.x, y: e.y, z: e.z, vx, vy, vz, bounces: 0, landed: false, thrown, hit: new Set(), fromX: e.x, fromY: e.y,
      t: 0, land: thrown ? predictLanding(e.x, e.y, e.z, vx, vy, vz, world.heightAt, HAND.gravity, world) : null });
    e.airborne = true;
    e.vx = vx; e.vy = vy; e.vz = vz;
  }

  // ---------------------------------------------------------------- bulk
  /** One step of a press with the button down. */
  function work(dt) {
    hand.pouring = hand.drawing = null;
    if (!press) return;
    press.t += dt;
    if (press.mode === 'pending') {
      // a press on a tree that is dragged pulls it up; a slip of a few px in a quick click does not
      const { id, sx, sy, t } = press, far = Math.hypot(p.sx - sx, p.sy - sy) * game.display.scale, { px, wait, far: off } = HAND.pull;
      if (far >= off || (far >= px && t >= wait)) {
        const e = world.get(id);
        press = null;
        if (!e || !canTouch(e)) return;
        grab(e);
        press = { mode: 'grab', t: 0, sx, sy };
      }
    }
    if (press.mode === 'pending' && press.t >= HAND.treeDrawDelay) {
      const rocks = press.src === 'rock';
      press = { mode: 'draw', t: 0, kind: rocks ? 'ore' : 'wood', trees: !rocks, rocks, stores: false, ready: true };
    }
    // a press on a field or store that reaches the creature before anything is drawn is a stroke
    if (press.mode === 'draw' && gesture?.creatureId != null && !hand.held.length) { press = null; return; }
    if (press.mode === 'grab') sweep();
    if ((press.mode === 'grab' || press.mode === 'draw') && !pour(dt)) drawFrom(dt);
    if (press.mode === 'put') putOut(dt);
  }

  /** Multi pick-up: adds one more thing of the held kind under the pointer, once the pointer has
   * moved sweepStart from the press (so a press on two overlapping villagers takes the front one). */
  function sweep() {
    if (Math.hypot(p.sx - press.sx, p.sy - press.sy) < HAND.sweepStart) return;
    const list = heldList();
    if (!HAND.multiPickup || !list.length || list.length >= HAND.multiMax || !HAND.multiKinds.includes(list[0].kind)) return;
    const kind = list[0].kind;
    const e = pickEntity(world, camera, p.sx, p.sy, (o) => o.kind === kind && canTouch(o), near());
    // one passed over on the way somewhere stays where it is: the hand has to rest on it a moment
    if ((e?.id ?? null) !== press.restId) { press.restId = e?.id ?? null; press.restAt = press.t; }
    if (e && (kind !== 'villager' || press.t - press.restAt >= HAND.sweepRest)) grab(e, true);
  }

  /** Draws resource into the hand's pile from the source under the pointer. */
  function drawFrom(dt) {
    // drawing from a building starts after drawDelay, so a click on a field takes nothing
    if (press.mode === 'draw' && !press.ready && press.t < HAND.drawDelay) return;
    const list = heldList();
    let pile = null, kind, trees = false, rocks = false, stores = false;
    if (press.mode === 'draw') {
      ({ kind, trees, stores } = press);
      rocks = !!press.rocks;
      if (list.length) { if (list.length > 1 || list[0].kind !== kind) return; pile = list[0]; }
    } else {
      // a pile picked up off the ground keeps filling over fields
      if (list.length !== 1 || !PILE_KINDS.has(list[0].kind)) return;
      pile = list[0]; kind = pile.kind;
    }
    if (!p.hit) return;
    let take = null, from = null;
    if (trees) {
      const tr = pickEntity(world, camera, p.sx, p.sy, (o) => o.kind === 'tree' && canTouch(o) && !o.airborne && !(o.burning > 0), near());
      from = tr;
      if (tr) take = (n) => drainTree(tr, n);
    } else if (rocks) {
      const r = pickEntity(world, camera, p.sx, p.sy, (o) => o.kind === 'rock' && canTouch(o) && !o.airborne && oreIn(o) >= 1, near());
      from = r;
      if (r) take = (n) => drainRock(r, n);
    } else {
      const s = sim(), b = s && buildingUnder((o) => s.handSource(o, { kind, stores }));
      from = b;
      if (b) take = (n) => s.handTake(b, kind, n);
    }
    if (!take) return;
    press.frac = (press.frac ?? 0) + bulkRate(HAND.draw, press.drawT ?? 0) * dt;
    press.drawT = (press.drawT ?? 0) + dt;
    const want = Math.floor(press.frac);
    if (want < 1) return;
    press.frac -= want;
    const got = take(want);
    if (got <= 0) return;
    hand.drawing = from.id;
    if (pile) { pile.amount = (pile.amount ?? 0) + got; return; }
    const sprite = listSprites().includes(kind) ? getSprite(kind) : undefined;
    const z = hand.ground + HAND.carryZ;
    grab(world.spawn(kind, { x: hand.x, y: hand.y, z, vx: 0, vy: 0, vz: 0, amount: got, grabbable: true, carriedBy: null, madeBy: 'hand', sprite }));
  }

  /** Takes up to n wood out of a tree; a tree drawn empty is gone (uprooted, unless it already was). */
  function drainTree(tr, n) {
    const left = woodIn(tr), got = Math.min(n, left);
    tr.wood = left - got;
    if (tr.wood <= 0) {
      removeTree(world, tr);
      // a tree pulled up earlier is not the player's uproot again: grab() counted it, and a tree the
      // creature threw was never the player's
      if (!tr.uprooted) act('uproot', 'tree', HAND.weights.uproot, tr.x, tr.y);
    }
    return got;
  }

  /** Takes up to n ore out of an ore rock; a rock drawn empty is gone. */
  function drainRock(r, n) {
    const left = oreIn(r), got = Math.min(n, left);
    r.oreLeft = left - got;
    if (r.oreLeft <= 0) world.remove(r.id);
    return got;
  }

  /** God-building: a wood pile held over a player site pours into it after pourDelay. True while the
   * hand is over a site it can pour into (no drawing meanwhile). */
  function pour(dt) {
    const list = heldList();
    const s = sim();
    const b = list.length === 1 && list[0].kind === 'wood' && s ? buildingUnder((o) => s.canGodBuild(o)) : null;
    if (!b) { press.overId = null; return false; }
    if (press.overId !== b.id) Object.assign(press, { overId: b.id, overT: 0, pourT: 0, pourFrac: 0 });
    press.overT += dt;
    if (press.overT < HAND.pourDelay) return true;
    const pile = list[0];
    press.pourFrac += bulkRate(HAND.pour, press.pourT) * dt;
    press.pourT += dt;
    const n = Math.min(pile.amount ?? 1, Math.floor(press.pourFrac));
    if (n < 1) return true;
    press.pourFrac -= n;
    const used = s.godBuild(b, n);
    if (used <= 0) return true;
    hand.pouring = b.id;
    pile.amount = (pile.amount ?? 1) - used;
    events.emit('pour', { buildingId: b.id, amount: used });
    if (pile.amount <= 0) { setHeld([]); world.remove(pile.id); }
    return true;
  }

  /** A stowed group with the button held: one thing out every pourInterval, where the hand is. */
  function putOut(dt) {
    if (press.t < HAND.pourDelay) return;
    press.put = true;
    press.next -= dt;
    if (press.next > 0) return;
    press.next = HAND.pourInterval;
    const e = heldList()[0];
    if (e) releaseOne(e, STILL);
  }

  // ---------------------------------------------------------------- flight
  function settle(e, f) {
    hand.flights.delete(e.id);
    world.move(e, f.x, f.y, f.floor ?? world.heightAt(f.x, f.y));
    e.vx = e.vy = e.vz = 0;
    e.airborne = false;
    if (f.on != null) { e.on = f.on; stacked?.add(e.id); }
  }

  /** A rock set down on another goes on top of it. */
  function stackOn(e) {
    if (e.kind !== 'rock' || e.tale || sinkUnder('rock', e)) return;
    const { reach, most } = HAND.stack, still = (r) => r !== e && !r.held && !r.airborne && !r.sinking && !r.tale && r.carriedBy == null;
    let base = null;
    for (const r of world.query({ kind: 'rock', x: e.x, y: e.y, r: reach })) if (still(r) && (!base || r.z > base.z)) base = r;
    if (!base) return;
    let high = 1;
    for (let r = base; r?.on != null && high < 20; r = world.get(r.on)) high++;
    if (high >= most) return;
    const f = hand.flights.get(e.id), tall = Math.max(3, (base.sprite?.ay ?? 7) * 0.62) / 8;
    f.on = base.id; f.floor = base.z + tall;
    f.x = base.x; f.y = base.y; f.z = Math.max(e.z, f.floor + 0.3);
  }
  /** Rocks whose support has gone come down. */
  function topple() {
    if (!stacked || stackedOn !== world.height) {
      stackedOn = world.height;
      stacked = new Set(world.query({ kind: 'rock' }).filter((r) => r.on != null).map((r) => r.id));
    }
    for (const id of stacked) {
      const e = world.get(id), b = e?.on != null ? world.get(e.on) : null;
      if (!e || e.held || e.on == null) { stacked.delete(id); continue; }
      if (b && !b.held && !b.airborne && b.carriedBy == null && Math.hypot(b.x - e.x, b.y - e.y) < 0.2) continue;
      stacked.delete(id);
      e.on = null;
      launch(e, ((id * 7) % 5 - 2) * 0.4, ((id * 3) % 5 - 2) * 0.4, 1, false);
    }
  }
  /** Where someone who comes down at (f.x, f.y) with that speed stops rolling: short of water, walls and steps. */
  function slideFrom(f) {
    const v = Math.hypot(f.vx, f.vy), far = f.thrown ? Math.min(HAND.slideMax, v * HAND.slide) : 0;
    let x = f.x, y = f.y;
    for (let d = 0.15; d <= far; d += 0.15) {
      const nx = f.x + (f.vx / v) * d, ny = f.y + (f.vy / v) * d;
      if (isWater(nx, ny) || Math.abs(world.heightAt(nx, ny) - world.heightAt(x, y)) > 0.25) break;
      const b = sim()?.buildingAt(nx, ny);
      if (b && b.type !== 'field') break;
      x = nx; y = ny;
    }
    return { x, y };
  }
  /** A rock in flight knocks people off their feet. */
  function bowl(e, f) {
    if (e.kind !== 'rock' || !f.thrown) return;
    const { reach, speed, share, up } = HAND.bowl;
    if (Math.hypot(f.vx, f.vy) < speed) return;
    for (const v of world.query({ kind: 'villager', x: f.x, y: f.y, r: reach })) {
      if (f.hit.has(v.id) || v.held || v.airborne || v.inside || v.sinking || !(v.hp > 0) || v.dying > 0 || Math.abs(f.z - (v.z ?? 0)) > 1.6) continue;
      f.hit.add(v.id);
      const vx = f.vx * share, vy = f.vy * share;
      launch(v, vx, vy, up, true);
      events.emit('release', { entityId: v.id, kind: v.kind, miracle: undefined, x: v.x, y: v.y, z: v.z, vx, vy, vz: up, thrown: true, shaken: false, by: 'rock' });
    }
  }

  function sink(e, f) {
    hand.flights.delete(e.id);
    world.move(e, f.x, f.y, f.z);
    e.vx = e.vy = e.vz = 0;
    e.airborne = false;
    e.sinking = true;
    hand.sinking.set(e.id, { t: HAND.sinkTime });
    game.fx.spawn(splash, { x: f.x, y: f.y, z: f.z, seed: e.id, stone: false });
  }

  function onContact(e, f) {
    const speed = Math.hypot(f.vx, f.vy, f.vz);
    const water = f.on == null && isWater(f.x, f.y), flat = Math.hypot(f.vx, f.vy), from = f.thrown ? { vx: f.vx, vy: f.vy } : undefined;
    if (water && f.thrown && !f.landed && e.kind === 'rock' && (e.size ?? 1) <= 1 && flat > HAND.skip.speed && (f.skips ?? 0) < HAND.skip.most) {
      f.skips = (f.skips ?? 0) + 1;
      events.emit('skip', { entityId: e.id, x: f.x, y: f.y, z: f.z, n: f.skips });
      f.vz = Math.min(HAND.skip.rise, -f.vz * HAND.skip.up);
      f.vx *= HAND.skip.keep; f.vy *= HAND.skip.keep;
      f.z += 1e-3;
      return;
    }
    if (!f.landed) {
      f.landed = true;
      if (e.kind === 'tree' && f.thrown && !water) e.lying = Math.sign(f.vx - f.vy) || 1;
      const lethal = speed > HAND.lethalSpeed;
      const kills = e.kind === 'villager' && (e.hp ?? 1) > 0 && (lethal || water);
      if (kills) e.hp = 0;
      // Put the entity on the contact point before anyone hears of the landing: listeners read the
      // entity, not the payload (the orbs cast where the orb is, the village handles the landed
      // villager where it lies). The world otherwise still holds the last tick's position, up to
      // one tick of flight (0.4 tiles at throw speed) short of the contact.
      world.move(e, f.x, f.y, f.z);
      // Someone who lands is down: they are put where they end up before anyone hears of it, so whoever
      // runs to help goes to the right place.
      if (e.kind === 'villager' && !water) {
        const to = slideFrom(f), x = f.x, y = f.y, z = f.z;
        Object.assign(f, to);
        settle(e, f);
        events.emit('landed', { entityId: e.id, speed, kind: e.kind, x, y, z, water, thrown: !!f.thrown, from });
        if (kills) act(lethal || f.thrown ? 'throw' : 'drop', 'villager', HAND.weights.kill, x, y, { owner: e.owner });
        return;
      }
      events.emit('landed', { entityId: e.id, speed, kind: e.kind, x: f.x, y: f.y, z: f.z, water, thrown: !!f.thrown, from });
      // whose villager it was: the rival village hears of its dead wherever they land (alignment.js)
      if (kills) act(lethal || f.thrown ? 'throw' : 'drop', 'villager', HAND.weights.kill, f.x, f.y, { owner: e.owner });
      if (world.get(e.id) !== e) { hand.flights.delete(e.id); return; } // a listener removed it (an orb cast)
    } else if (!water && speed > 4) events.emit('bounce', { entityId: e.id, x: f.x, y: f.y, z: f.z, speed, vx: f.vx, vy: f.vy });
    if (water) { sink(e, f); return; }
    const rest = HAND.bounce[e.kind];
    if (rest && f.on == null && -f.vz > HAND.bounceMin && f.bounces < HAND.maxBounces) {
      f.vz = -f.vz * rest;
      f.vx *= HAND.friction;
      f.vy *= HAND.friction;
      f.bounces++;
      f.z += 1e-4;
      return;
    }
    settle(e, f);
  }

  function hitBuildings(e, f) {
    if (!HAND.damageKinds.includes(e.kind)) return;
    const speed = Math.hypot(f.vx, f.vy, f.vz);
    if (speed < HAND.damageSpeed) return;
    for (const b of world.query({ kind: 'building', x: f.x, y: f.y, r: HAND.buildingRadius + 3 })) {
      if (f.hit.has(b.id)) continue;
      if (Math.hypot(b.x - f.x, b.y - f.y) > (b.r ?? HAND.buildingRadius)) continue;
      if (f.z > (b.z ?? world.heightAt(b.x, b.y)) + HAND.buildingHeight) continue;
      f.hit.add(b.id);
      events.emit('hit', { entityId: e.id, buildingId: b.id, x: f.x, y: f.y, z: f.z, speed });
      const k = Math.min(1, Math.max(0.1, (speed - HAND.damageSpeed) / (HAND.fullDamageSpeed - HAND.damageSpeed)));
      b.hp = Math.max(0, (b.hp ?? 1) - HAND.rockDamage * k);
      f.vx *= -0.2;
      f.vy *= -0.2;
    }
  }

  function stepFlights(dt) {
    const bounds = { w: world.w, h: world.h };
    for (const [id, f] of hand.flights) {
      const e = world.get(id);
      if (!e || e.held) { hand.flights.delete(id); continue; }
      let left = dt;
      f.t = (f.t ?? 0) + dt;
      const floor = f.floor != null ? () => f.floor : world.heightAt;
      for (let guard = 0; guard < 8 && left > 1e-9 && hand.flights.has(id); guard++) {
        const c = stepBody(f, left, floor, HAND.gravity, bounds);
        hitBuildings(e, f);
        bowl(e, f);
        if (!c) break;
        left = c.left;
        onContact(e, f);
      }
      if (hand.flights.has(id)) {
        world.move(e, f.x, f.y, f.z);
        e.vx = f.vx; e.vy = f.vy; e.vz = f.vz;
      }
    }
    for (const [id, s] of hand.sinking) {
      const e = world.get(id);
      if (!e) { hand.sinking.delete(id); continue; }
      s.t -= dt;
      world.move(e, e.x, e.y, e.z - HAND.sinkRate * dt);
      if (s.t > 0) continue;
      hand.sinking.delete(id);
      // the village owns villager removal (hp is already 0); everything else the hand removes
      if (e.kind !== 'villager') world.remove(id);
    }
  }

  // ---------------------------------------------------------------- per tick
  /** Held entities still in the world (drops the ids of any removed meanwhile). */
  function heldList() {
    const list = [];
    for (const id of hand.held) { const e = world.get(id); if (e) list.push(e); }
    if (list.length !== hand.held.length) setHeld(list.map((e) => e.id));
    return list;
  }

  function updatePose() {
    hand.pose = slapT > 0 ? 'hand-slap'
      : strokeT > 0 ? 'hand-stroke'
        : grabT > 0 ? 'hand-grab'
          : hand.held.length ? 'hand-hold'
            : p.buttons & 1 || camera.dragging ? 'hand-grab'
              : game.state.selectedCreature != null ? 'hand-point'
                : 'hand-open';
  }

  /** Moves the held things after the hand: the anchor lags behind it, each thing at its spread offset. */
  function carryHeld(list, dt) {
    const [light, heavy] = HAND.followRate, heft = heftOf(list[0]);
    const k = 1 - Math.exp(-(light + (heavy - light) * heft) * dt); // heavy things trail
    carry.x += (hand.x - carry.x) * k;
    carry.y += (hand.y - carry.y) * k;
    const floor = world.heightAt(carry.x, carry.y);
    carry.z += (floor + HAND.carryZ - carry.z) * k;
    if (carry.z < floor) carry.z = floor;
    list.forEach((e, i) => {
      const [ox, oy] = HAND.spread[i] ?? HAND.spread[0];
      const x = carry.x + ox, y = carry.y + oy;
      const z = Math.max(carry.z, world.heightAt(x, y));
      const x0 = e.x, y0 = e.y, z0 = e.z;
      world.move(e, x, y, z);
      e.vx = (x - x0) / dt; e.vy = (y - y0) / dt; e.vz = (z - z0) / dt;
    });
    const top = list[0].sprite ? (list[0].sprite.ay + 1) / 8 : 1.25;
    hand.z = hand.ground + HAND.carryZ + top + HAND.gripGap;
  }

  function update(dt) {
    hand.time += dt;
    if (lateUp) {
      lateUp = false;
      // an orb let go over the menu or the card was not aimed at anything: it goes back uncast
      if (heldList()[0]?.kind === 'orb') { shake(); press = null; } else leftUp();
    }
    grabT = Math.max(0, grabT - dt);
    slapT = Math.max(0, slapT - dt);
    strokeT = Math.max(0, strokeT - dt);
    const sel = game.state.selectedCreature;
    if (sel != null && !world.get(sel)) game.state.selectedCreature = null;

    if (p.hit) { hand.x = p.x; hand.y = p.y; }
    hand.ground = world.heightAt(hand.x, hand.y);

    if (p.buttons & 1 && !covered()) work(dt);
    else hand.pouring = hand.drawing = null;

    let list = heldList();
    // shake: fast back-and-forth while holding anything empties the hand
    const dx = p.sx - lastSx, dy = p.sy - lastSy;
    lastSx = p.sx; lastSy = p.sy;
    if (!list.length || list[0].firm) shaker.reset(); // a rope somebody else is pulling at is not shaken off
    else if (dx || dy) {
      const r = shaker.move(dx, dy, hand.time, true);
      if (r && r.strength >= 1) { shake(); list = heldList(); }
    }

    if (list.length) {
      carry ??= { x: list[0].x, y: list[0].y, z: list[0].z };
      carryHeld(list, dt);
    } else {
      hand.z = hand.ground + HAND.hoverZ;
    }
    hand.load = list.length ? { kind: list[0].kind, count: list.length, amount: list.reduce((a, e) => a + (PILE_KINDS.has(e.kind) ? e.amount ?? 1 : e.kind === 'tree' ? woodIn(e) : e.kind === 'rock' ? oreIn(e) : 0), 0) } : null;

    // stroke: left held, nothing in the hand
    if (gesture && p.buttons & 1 && !list.length && !game.state.uiCapture) {
      const gx = p.sx - gesture.lastSx, gy = p.sy - gesture.lastSy;
      gesture.lastSx = p.sx;
      gesture.lastSy = p.sy;
      if (gx || gy) {
        const c = giantNear();
        if (c) { gesture.creatureId = c.id; strokeT = HAND.strokePose; }
        let r = tracker.move(gx, gy, hand.time, !!c);
        // a rub that starts on him counts from its first few px
        if (c || gesture.on) gesture.far += Math.hypot(gx, gy) * game.display.scale;
        if (!r && gesture.on && !gesture.stroked && gesture.far >= HAND.strokeFirst) r = { strength: Math.min(1, Math.max(0.2, Math.hypot(p.vsx, p.vsy) / HAND.strokeFullSpeed)) };
        if (r && hand.time - strokedAt >= HAND.strokeGap && gesture.creatureId != null && world.get(gesture.creatureId)) {
          gesture.stroked = true;
          strokedAt = hand.time;
          strokeT = HAND.strokePose;
          events.emit('stroke', { creatureId: gesture.creatureId, strength: r.strength });
        }
      }
    }

    topple();
    stepFlights(dt);

    if (list.length || !p.inside) { hand.hoverId = null; keep.id = null; } else {
      const now = pickNow(), { e } = pressTarget(now);
      if (e && e === now.e && HAND.catch[sortOf(e)].reach) keep = { id: e.id, t: hand.time };
      hand.hoverId = e?.id ?? null;
    }
    hand.drop = list.length ? dropHint(list[0]) : null;
    tickle();
    hand.petting = strokeT > 0 ? gesture?.creatureId ?? hand.petting : null;
    updatePose();
  }

  /** Quick little moves over someone with an empty hand: they giggle and hop. */
  function tickle() {
    const e = hand.hoverId != null && !p.buttons && !game.state.uiCapture ? world.get(hand.hoverId) : null;
    const dx = p.sx - tickled.sx, dy = p.sy - tickled.sy;
    tickled.sx = p.sx; tickled.sy = p.sy;
    if (e?.kind !== 'villager' || !(e.hp > 0) || e.dying > 0) { if (tickled.id !== null) tickler.reset(); tickled.id = null; return; }
    if (tickled.id !== e.id) { tickler.reset(); tickled.id = e.id; return; }
    if (!dx && !dy) return;
    if (!tickler.move(dx, dy, hand.time, true) || hand.time - tickled.at < HAND.tickle.rest || !sim()?.feel || e.react || e.flee > 0 || e.job === undefined) return;
    tickled.at = hand.time;
    sim().feel(e, hand.x, hand.y, [['cheer', 1.3, 'heart'], ['wave', 0.8, null]]);
    events.emit('tickle', { entityId: e.id, x: e.x, y: e.y });
  }

  /** What letting go of e here, gently, would do: { sink } (goes into that building), { job, place }
   * (the job a villager of ours takes), { drown }, or null. */
  function dropHint(e) {
    if (overPanel()) return null;
    if (e.kind === 'villager') {
      if (e.owner === 'player' && game.systems.voyage?.ship.over()) return { aboard: true };
      if (isWater(hand.x, hand.y)) return { drown: true };
      const to = e.owner === 'player' ? sim()?.dropPlace(e, hand.x, hand.y) : null;
      return to ? { job: to.job, place: to.place ?? null } : null;
    }
    if (game.systems.voyage?.ship.takes(e, hand.x, hand.y)) return { ship: true };
    const b = sinkUnder(e.kind, e);
    return b ? { sink: b.id } : null;
  }

  /** The entity a left press would act on this instant, or null: the one the outline is drawn round. */
  function target() {
    if (hand.held.length || !p.inside || camera.dragging || game.state.uiCapture || overPanel() || covered()) return null;
    if (hand.drawing != null) return world.get(hand.drawing) ?? null;
    const t = pressTarget();
    return t.e ?? t.b ?? null;
  }

  // ---------------------------------------------------------------- draw
  /** Text for the amount carried: a pile's amount, a group's count, or null for one thing. */
  function label(list, d) {
    if (!list.length) return null;
    const { kind } = list[0], n = list.length > 1 ? `x${list.length}` : '';
    if (PILE_KINDS.has(kind)) return { text: String(Math.floor(list[0].amount ?? 1)), icon: getSprite(kind) };
    if (d?.aboard) return { text: `${n} sail`.trim(), icon: null };
    if (d?.drown) return { text: `${n} drown`.trim(), icon: null, bad: true };
    const job = d?.job && JOB_TAG[d.job];
    if (job) return { text: `${n} ${job.text}`.trim(), icon: getSprite(...job.sprite) };
    if (d?.sink != null || d?.ship) return { text: `+${Math.floor(hand.load?.amount ?? 0)}`, icon: getSprite(kind === 'rock' ? 'ore' : 'wood') };
    return n ? { text: n, icon: null } : null;
  }

  function draw(ctx) {
    const list = hand.held.map((id) => world.get(id)).filter(Boolean);
    // In the real-time loop things are drawn where the motion layer puts them.
    const motion = game.motion?.enabled ? game.motion : null;
    const at = (e) => (motion ? motion.at(e) : e);
    const shadow = (e) => { const q = at(e); ctx.list.push(shadowItem(world, q.x, q.y, shadowFor(e, q.z - world.heightAt(q.x, q.y)), 0)); };
    const first = list.slice(0, HAND.spread.length);
    const shown = motion ? first.map((e) => { const q = at(e); return { x: q.x, y: q.y, z: q.z, sprite: motion.heldSprite(e), lut: e.lut, flipX: e.flipX }; }) : first;
    const drawn = motion ? motion.hand() : hand;
    first.forEach(shadow);
    for (const id of hand.flights.keys()) {
      const e = world.get(id);
      if (e) shadow(e);
    }
    // a scene plays without it; with a building picked, the building is what the player holds
    const visible = list.length > 0 || (p.inside && !overPanel() && !game.state.scene && !game.systems.ui?.build?.kind);
    // the hand is the pointer over the world; the arrow comes back over the interface
    const page = game.display?.canvas?.parentElement, arrow = visible && !overPanel() && !covered() ? 'none' : '';
    if (page && page.style.cursor !== arrow) page.style.cursor = arrow;
    if (visible && !list.length) ctx.list.push(shadowItem(world, drawn.x, drawn.y, 'shadow-s', 0));
    const look = (e) => (motion ? motion.item(e) : e);
    const marks = []; // [entity, ramp, shade]: outlines
    const sel = game.state.selectedCreature != null ? world.get(game.state.selectedCreature) : null;
    if (sel) marks.push([sel, 'lightning', 6]);
    const aimed = visible ? target() : null;
    if (aimed && aimed !== sel) marks.push([aimed, 'hand-glow', 7]);
    const arc = list.length ? throwArc(shown[0]) : null;
    // a throw gives no job and fills no store, so nothing promises one while the arc shows
    const into = arc ? null : world.get(hand.drop?.sink ?? hand.drop?.place ?? null);
    if (into) marks.push([into, 'hand-glow', 7]);
    const hull = list.length && !overPanel() ? game.systems.voyage?.ship.hull(list[0], hand.x, hand.y) : null; // the ship has a use for it
    if (hull) marks.push([hull, 'hand-glow', hand.drop?.ship ? 7 : 5, hull]);
    if (list[0]?.kind === 'orb' && !overPanel()) showArea(ctx, list[0].miracle, arc?.land ?? shown[0], marks);
    else if (arc) spot.push(ctx.list, world, arc.land.x, arc.land.y, 0.45, 'hand-glow');
    for (const [id, f] of hand.flights) {
      const e = f.land && !f.landed ? world.get(id) : null;
      if (e?.kind === 'orb') showArea(ctx, e.miracle, f.land, marks);
    }
    ctx.overlay((c) => {
      camera.zoomEase.apply(c);
      if (!camera.zoomEase.active) for (const [e, ramp, shade, at] of marks) drawOutline(c, e, ramp, shade, at ?? look(e));
      if (arc) drawArc(c, shown[0].x, shown[0].y, shown[0].z, arc.v, arc.land, HAND.gravity, motion?.time ?? hand.time);
    });
    // the hand goes over everything: queue an overlay that queues itself again, so it lands after
    // the overlays systems later in the order (ui) registered this frame
    const tag = label(list, arc ? null : hand.drop);
    const tip = visible && !list.length && !aimed && hand.pose === 'hand-open';
    ctx.keep = []; // what must stay in sight this frame: bubbles add theirs as they are drawn
    ctx.front = []; // what is painted again over a hand that strokes the giant's head: its notes and thought
    if (visible) ctx.overlay((c) => c.overlay((c2) => {
      if (tip) drawTip(c2, drawn);
      if (motion && drawn.sprite) {
        faces(c2);
        const v = c2.toView(drawn.x, drawn.y, drawn.z);
        aside.step(drawn.sprite, v.vx + (drawn.dx ?? 0), v.vy + (drawn.dy ?? 0), hand.pose === 'hand-stroke' ? [] : c2.keep, motion.frameTime, !list.length && (hand.pose === 'hand-open' || hand.pose === 'hand-point'));
        drawn.flip = hand.right = aside.flip; drawn.alpha = aside.alpha;
      }
      drawTop(c2, drawn, shown, tag);
      if (hand.pose === 'hand-stroke') for (const paint of c2.front) paint(c2);
    }));
  }

  /** The giant's face is worth seeing. */
  function faces(ctx) {
    const c = game.systems.creature?.entity, crown = c?.sprite?.crown;
    if (!crown || world.get(c.id) !== c) return;
    const q = game.motion.at(c), v = ctx.toView(q.x, q.y, q.z);
    ctx.keep.push([v.vx + crown[0] - 14, v.vy + crown[1] + 7, v.vx + crown[0] + 14, v.vy + crown[1] + 28]);
  }

  /** The circle miracle `m` would cover round `at`, with everything it would change outlined. */
  function showArea(ctx, m, at, marks) {
    const r = areaOf(m), ramp = MIRACLE_RAMP[m] ?? 'hand-glow';
    circle.push(ctx.list, world, at.x, at.y, r, ramp, hand.time * 0.5);
    let n = 0;
    for (const e of world.query({ x: at.x, y: at.y, r })) {
      if (n >= LIT_MAX) break;
      if (affects(m, e, Math.hypot(e.x - at.x, e.y - at.y))) { marks.push([e, ramp, 7]); n++; }
    }
  }

  /** Where letting go now would throw what is held: { v, land }, or null when it would only drop. */
  function throwArc(from) {
    if (hand.stowed || !from) { throwAim = null; return null; }
    throwAim ??= { vsx: 0, vsy: 0 };
    throwAim.vsx += (p.vsx - throwAim.vsx) * 0.3;
    throwAim.vsy += (p.vsy - throwAim.vsy) * 0.3;
    if (!releaseVelocity(p.vsx, p.vsy).thrown) return null;
    const v = releaseVelocity(throwAim.vsx, throwAim.vsy);
    if (!v.thrown) return null;
    const land = predictLanding(from.x, from.y, from.z, v.vx, v.vy, v.vz, world.heightAt, HAND.gravity, world);
    return land && { v, land };
  }

  return {
    update,
    draw,
    takeOrb,
    /** The entity a press would act on now, or null. */
    get target() { return target(); },
    /** Live hand state (read-only for other systems): position, pose, heldId, held, stowed, load, hoverId, flights. */
    state: hand,
    launch,
    /** What is in the air or going under. What it holds is not kept: src/save/save.js sets that down. */
    save: () => ({ flights: hand.flights, sinking: hand.sinking }),
    load(s) {
      setHeld([]);
      press = gesture = order = clicked = null;
      lateUp = false; keep.id = tickled.id = null;
      game.state.selectedCreature = null;
      hand.flights.clear(); hand.sinking.clear();
      for (const [id, f] of s?.flights ?? []) hand.flights.set(id, f);
      for (const [id, f] of s?.sinking ?? []) hand.sinking.set(id, f);
    },
    /** Empties the hand as a shake does. */
    shake,
    get held() { return heldList()[0] ?? null; },
  };
}
