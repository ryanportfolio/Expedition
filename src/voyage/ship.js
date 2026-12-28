// The ship to the next island, from its keel to its landing.
//
//   building   people come down to the jetty by themselves, a few at a time, and hammer at it, and the giant
//              lends a hand when it has nothing on. Any wood or rock the hand puts down at it, or throws
//              there, flies on as planks: with the player's help it is done in under a minute
//   ready      the sail is set and glows, its bell rings now and then, somebody on the jetty holds up a map and
//              the giant waves its way. The player may take as long as they like: villagers set down on
//              the ship go aboard, and a click on it, or the giant sent there, calls everybody
//   boarding   people run out along the jetty, the giant drops everything, comes at a run and leaps over;
//              another click hurries them. Whoever is not there after CALL_MAX seconds simply is. Esc, or
//              the cross on its card, calls it off
//   leaving    it sails out while those who stay wave; then the view goes dark (crossing.js)
//   arriving   the new island: it comes in while the view flies ahead over the land
//   landing    everybody is on the beach already; the giant leaps after them, they cheer, a flag goes up
//   gone       it sails off
//
// People aboard are no longer in the world: `aboard` keeps what is worth keeping of each (KEPT). The sim
// is only asked to walk them to the beach (send); the jetty and the deck are this module's.
import { getSprite } from '../art/registry.js';
import { glow } from '../miracles/paint.js';
import { oreIn, woodIn } from '../village/config.js';
import { DECK, GIANT_AT, MAST_AT, beam } from '../art/painters/ship.js';
import { spriteInView } from '../render/renderer.js';
import { findHarbour, BERTH } from './harbour.js';
import { clearing } from './shots.js';
import { removeTree } from '../village/sim.js';

const BUILD = 88; // seconds with enough hands
const LOAD = 800; // wood that builds all of it, when the player brings it
const STONE = 45; // what a rock without ore counts for: ballast
const PLANK = 0.75; // seconds a plank flies
const HELP = 13, AGAIN = 9; // seconds the giant works at it at a time, and until it comes back
const CREW = 6, SHIFT = 11; // carpenters at a time, and seconds each hammers before going home
export const SEATS = 26; // settlers it takes
const WALK = 1.7, RUN = 3, GATE = 0.3; // tiles/s on the jetty, and when called; seconds between two setting foot on it
const CALL_MAX = 20; // seconds of boarding after which everybody is aboard
const LEAP = 0.95, OUT = 7; // seconds: the giant's leap, sailing out
export const IN = 5.2, LANDING = 5.6; // seconds: coming in, and the scene on the beach
const BELL = 15, WAVE = 24, SHOW = 45; // seconds between two rings of the bell, two waves of the giant; and that one person holds the map
/** Fields of a villager that go along; ids among them are mended on landing. */
const KEPT = ['name', 'age', 'sex', 'look', 'trait', 'hunger', 'mate', 'mum', 'dad', 'job'];
const ID = -9600000;
const WARM = [255, 214, 130];

export function createShip(game, { onGone, onSail, onLanded }) {
  const { world, camera, events } = game;
  /** { phase, t, progress, off, hands: [{ id, slot, step, t }], aboard: [record], queue: [{ id, step }],
   * gate, giant: null | 'called' | 'leap' | 'aboard' | 'down', leap: { t, x, y, z } } or null */
  let s = null;

  const sim = () => (game.systems.village?.ready ? game.systems.village.sim : null);
  const giant = () => game.systems.creature?.entity ?? null;
  const harbour = () => findHarbour(world);
  const sea = () => world.seaLevel;
  const spot = () => { const h = harbour(); return h && { x: h.x + BERTH.x + (s?.off ?? 0), y: h.y + BERTH.y }; };
  const beach = (h) => ({ x: h.x + 0.5, y: h.y + 0.5, i: h.y * world.w + h.x });
  const planks = () => sea() + 1.3; // height of the jetty's top
  const stage = () => (s.progress >= 1 ? 4 : Math.floor(s.progress * 4));
  const free = (v) => v.owner === 'player' && v.hp > 0 && !(v.dying > 0) && !v.held && !v.airborne && !v.migrant && !(v.flee > 0) && !v.inside;

  // ---- people on the way out to it and back

  /** Moves v toward (x, y) on the jetty; true once there. */
  function step(v, x, y, dt, pace = WALK) {
    const dx = x - v.x, dy = y - v.y, d = Math.hypot(dx, dy), k = pace * dt;
    v.wait = 1; v.path = null; v.react = null;
    v.pose = 'walk';
    v.facing = (dx + dy >= 0 ? 's' : 'n') + (dx - dy >= 0 ? 'e' : 'w');
    const h = harbour(), nx = d <= k ? x : v.x + (dx / d) * k, ny = d <= k ? y : v.y + (dy / d) * k;
    world.move(v, nx, ny, nx > h.x + 0.9 ? planks() : world.heightAt(nx, ny));
    return d <= k;
  }
  /** Sends v to the beach by the jetty. True on arrival, null when there is no way. */
  function toBeach(v, o) {
    const b = beach(harbour());
    v.wait = 1;
    if (v.path) return false;
    if (Math.hypot(v.x - b.x, v.y - b.y) < 0.7) return true;
    if (o.sent > 40) return null; // jobs being dealt stop them on the way: they are sent on, but not for ever
    o.sent = (o.sent ?? 0) + 1;
    return sim().send(v, b.i) ? false : null;
  }
  const letGo = (v) => { v.wait = 0; v.pose = 'idle'; };

  function carpenters(dt) {
    const h = harbour(), b = beach(h);
    let busy = 0;
    s.hands = s.hands.filter((o) => {
      const v = world.get(o.id);
      if (!v || !free(v)) return false;
      if (o.step === 0) { const there = toBeach(v, o); if (there === null) { letGo(v); return false; } if (there) o.step = 1; return true; }
      if (o.step === 1) { if (step(v, h.x + 1.2 + o.slot * 0.48, b.y, dt)) { o.step = 2; o.t = SHIFT * (0.8 + 0.1 * (o.id % 5)); } return true; }
      if (o.step === 2) {
        busy++;
        v.wait = 1; v.react = null; v.pose = 'work'; v.facing = 'sw';
        if ((o.t -= dt) <= 0) o.step = 3;
        return true;
      }
      if (!step(v, b.x, b.y, dt)) return true;
      letGo(v);
      return false;
    });
    if (s.phase === 'ready') showMap(dt);
    if (s.phase === 'building' && s.hands.length < CREW && (s.gate -= dt) <= 0) {
      s.gate = 1;
      const taken = new Set(s.hands.map((o) => o.slot)), slot = [0, 1, 2, 3, 4, 5].find((k) => !taken.has(k)), on = new Set(s.hands.map((o) => o.id));
      const rank = (v) => Math.hypot(v.x - b.x, v.y - b.y) + (v.job === 'idle' ? 0 : v.job === 'builder' ? 6 : 14);
      const v = world.query({ kind: 'villager', x: b.x, y: b.y, r: 40 }).filter((o) => free(o) && !o.byHand && !o.carry && o.job !== 'child' && !on.has(o.id)).sort((p, q) => rank(p) - rank(q) || p.id - q.id)[0];
      if (v) s.hands.push({ id: v.id, slot, step: 0, t: 0 });
    }
    return busy;
  }

  /** While it waits, somebody stands on the jetty with the map to the next island over their head. */
  function showMap(dt) {
    const h = harbour(), b = beach(h), o = s.crier, v = o && world.get(o.id);
    if (v && free(v)) {
      if (o.step === 0) { const there = toBeach(v, o); if (there === null) { letGo(v); s.crier = null; } else if (there) o.step = 1; return; }
      if (o.step === 1) { if (step(v, h.x + 1.7, b.y, dt)) o.step = 2; return; }
      v.wait = 1; v.react = null; v.pose = 'cheer'; v.facing = Math.floor(o.t / 4) % 2 ? 'sw' : 'se';
      if ((o.t += dt) < SHOW) return;
      s.hands.push({ id: v.id, slot: 9, step: 3, t: 0 });
      s.crier = null;
      return;
    }
    s.crier = null;
    if ((s.gate -= dt) > 0) return;
    s.gate = 3;
    const next = world.query({ kind: 'villager', x: b.x, y: b.y, r: 40 }).filter((q) => free(q) && !q.carry && !q.byHand && q.job !== 'child' && !s.hands.some((o) => o.id === q.id)).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y) || p.id - q.id)[0];
    if (next) s.crier = { id: next.id, step: 0, t: 0 };
  }

  // ---- what the player brings

  const LOADS = new Set(['wood', 'tree', 'rock', 'ore']);
  const worth = (e) => (e.kind === 'tree' ? woodIn(e) : e.kind === 'rock' ? Math.max(STONE, oreIn(e)) : e.amount ?? 1);
  const wants = (e) => s?.phase === 'building' && s.progress < 1 && LOADS.has(e?.kind) && !e.tale && !e.snow;
  const off = (x, y) => { const p = spot(); return Math.hypot(Math.max(0, Math.abs(x - p.x) - 4), Math.max(0, Math.abs(y - p.y) - 1)); }; // tiles from the hull
  /** Would letting go of e at (x, y) give it to the ship? Its mast and sail count as well as the water round it. */
  const takes = (e, x, y) => wants(e) && !!harbour() && (off(x, y) < 2 || hit(game.input.pointer.sx, game.input.pointer.sy));
  const outline = { x: 0, y: 0, z: 0, sprite: null, flipX: false };
  /** The whole ship as a thing to draw an outline round while the hand brings something it can use, or null. */
  function hullFor(e, x, y) {
    if (!wants(e) || !harbour() || (off(x, y) > 11 && !takes(e, x, y))) return null;
    const p = spot();
    return Object.assign(outline, { x: p.x, y: p.y, z: sea() + bob() / 8, sprite: getSprite('ship-whole', { stage: stage() }) });
  }
  /** e comes apart into planks that fly on; the bar jumps as they land, and whoever sees it cheers. */
  function load(e, x, y) {
    const p = spot(), amount = worth(e), n = Math.max(2, Math.min(7, Math.round(amount / 18))), z = Math.max(e.z ?? 0, sea()) + 1;
    if (e.kind === 'tree') removeTree(world, e); else world.remove(e.id);
    for (let k = 0; k < n; k++) s.planks.push({ x: x + ((k * 7) % 5 - 2) * 0.16, y: y - ((k * 7) % 5 - 2) * 0.16, z, u: p.x - 3.2 + ((k * 2.6 + s.brought * 1.3) % 6.4), t: -k * 0.09, share: amount / LOAD / n });
    s.brought++;
    game.motion.dust?.(x, y, z, { n: 5 });
    for (const v of world.query({ kind: 'villager', x: p.x, y: p.y, r: 13 })) if (free(v) && !v.react && !s.hands.some((o) => o.id === v.id && o.step === 1)) sim().feel(v, p.x, p.y, [['cheer', 1.3 + (v.id % 3) * 0.2, v.id % 3 ? null : 'heart']], 0.4 + (v.id % 5) * 0.1);
  }
  function fly(dt) {
    if (!s.planks.length) return;
    const p = spot(), was = stage();
    for (const q of s.planks) if ((q.t += dt) >= PLANK) {
      q.done = true;
      if (s.phase !== 'building') continue;
      s.progress = Math.min(1, s.progress + q.share);
      s.rock = Math.max(s.rock, 0.25);
      game.motion.dust?.(q.u, p.y, sea() + 1.4, { n: 2, power: 0.6 });
      events.emit('ship-plank', { x: q.u, y: p.y });
    }
    s.planks = s.planks.filter((q) => !q.done);
    if (stage() !== was && s.progress < 1) grew();
  }
  function grew() { const p = spot(); game.motion.dust?.(p.x - 2, p.y + 1, sea(), { n: 6 }); events.emit('ship-stage', { stage: stage(), ...p }); }
  // thrown there: caught before the water has it
  events.on('landed', ({ entityId, x, y } = {}) => { const e = world.get(entityId); if (e && wants(e) && harbour() && off(x, y) < 2.6) load(e, x, y); });

  /** The giant hammers along when it has nothing better to do. True while it does. */
  function giantHelps(dt) {
    const g = giant(), c = game.systems.creature;
    if (!g) return false;
    if (c.errand === 'ship') return c.dancing;
    const b = beach(harbour());
    if ((s.help -= dt) <= 0 && c.idle && s.progress < 0.95) { s.help = AGAIN + HELP; c.dance(b.x, b.y, HELP + Math.hypot(g.x - b.x, g.y - b.y) / 3, 'ship'); }
    return false;
  }

  // ---- aboard

  const record = (v) => { const r = { was: v.id }; for (const k of KEPT) if (v[k] !== undefined && (v[k] === null || typeof v[k] !== 'object')) r[k] = v[k]; return r; };
  function board(v) {
    if (s.aboard.length >= SEATS) return false;
    s.aboard.push(record(v));
    world.remove(v.id);
    events.emit('aboard', { x: v.x, y: v.y, count: s.aboard.length });
    return true;
  }
  /** Puts one of those aboard back into the world at (x, y). */
  function ashore(r, x, y, z) {
    const v = sim().settle(x, y, r.job === 'child', r.age ?? 0);
    for (const k of KEPT) if (r[k] !== undefined && k !== 'job') v[k] = r[k];
    world.move(v, x, y, z);
    v.was = r.was;
    return v;
  }
  /** Everybody goes ashore round the place where the flag will stand; the giant is still in the air. */
  function disembark() {
    const h = harbour(), b = beach(h), S = sim(), trees = world.query({ kind: 'tree', x: b.x, y: b.y, r: 14 });
    const open = (x, y) => S.paths.walkable(Math.floor(x), Math.floor(y)) && !S.buildingOn(Math.floor(x), Math.floor(y)) && !trees.some((t) => Math.hypot(t.x - x, t.y - y) < 0.7);
    const f = clearing(world, open, { x: b.x - 2.5, y: b.y }, 3, 5, 0.25), z0 = world.heightAt(f.x, f.y);
    const free = (x, y) => open(x, y) && Math.abs(world.heightAt(x, y) - z0) <= 2;
    s.flag = f;
    s.down = { x: f.x + 1.9, y: f.y - 1.9 };
    if (!free(s.down.x, s.down.y)) s.down = [[-1.9, 1.9], [0, -2.6], [-2.6, 0], [0, 0.9]].map(([x, y]) => ({ x: f.x + x, y: f.y + y })).find((p) => free(p.x, p.y)) ?? { ...b };
    const seats = [];
    for (let q = 1.5; q < 7 && seats.length < s.aboard.length; q += 0.9) for (let k = 0, n = Math.floor(q * 6); k < n; k++) {
      const a = 0.8 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (6.2832 / n), x = f.x + Math.cos(a) * q, y = f.y + Math.sin(a) * q; // the side toward the view first
      if (free(x, y) && Math.hypot(x - s.down.x, y - s.down.y) > 1.5) seats.push({ x, y });
    }
    const list = s.aboard.splice(0).map((r, k) => { const p = seats[k] ?? b; return ashore(r, p.x, p.y, world.heightAt(p.x, p.y)); });
    mend(list);
    for (const v of list) { v.wait = LANDING; S.feel(v, s.down.x, s.down.y, [['point', LEAP + 0.3, v.id % 4 ? null : 'wonder'], ['cheer', 2.2 + (v.id % 4) * 0.2, v.id % 3 ? null : 'heart'], ['wave', 2, v.id % 5 ? null : 'note']]); }
  }
  /** Families find each other again: who was whom, under the new ids. */
  function mend(list) {
    const now = new Map(list.map((v) => [v.was, v.id]));
    for (const v of list) { for (const k of ['mate', 'mum', 'dad']) if (v[k] != null) v[k] = now.get(v[k]) ?? null; delete v.was; }
  }

  function call() {
    const b = beach(harbour()), n = SEATS - s.aboard.length;
    s.phase = 'boarding'; s.t = 0; s.gate = 0;
    if (s.crier) { const v = world.get(s.crier.id); if (v && s.crier.step) s.hands.push({ id: v.id, slot: 9, step: 3, t: 0 }); s.crier = null; }
    s.queue = world.query({ kind: 'villager' }).filter((v) => free({ ...v, inside: 0 })).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y) || p.id - q.id).slice(0, n).map((v) => ({ id: v.id, step: 0 }));
    s.giant = 'called';
    if (giant()) game.systems.creature.dance(b.x, b.y, 90, 'board'); else s.giant = 'aboard';
    s.seats = Math.max(1, s.aboard.length + s.queue.length);
    events.emit('ship-call', { x: b.x, y: b.y });
  }
  /** Another click while they come: a ring of the bell, and there they are the sooner. */
  function hurryUp() { s.t = Math.max(s.t, Math.min(CALL_MAX - 1, s.t + 7)); events.emit('ship-bell', spot()); }
  function callOff() {
    const h = harbour(), b = beach(h), back = s.aboard.splice(0);
    mend(back.map((r, k) => ashore(r, h.x + 1 + (k % 6) * 0.4, b.y, planks())));
    for (const v of world.query({ kind: 'villager', x: h.x + 2, y: b.y, r: 3 })) if (v.x > h.x + 0.95 && v.y < h.y + 1) s.hands.push({ id: v.id, slot: 9, step: 3, t: 0 }); // off the jetty again
    if (s.giant === 'aboard' || s.giant === 'leap') setDown();
    s.queue = []; s.giant = null; s.phase = 'ready'; s.t = 0;
  }
  function setDown() {
    const g = giant(), b = beach(harbour());
    if (!g) return;
    g.sortDepth = undefined;
    world.move(g, b.x, b.y, world.heightAt(b.x, b.y));
    game.systems.creature.rest();
  }

  function people(dt) {
    const h = harbour(), b = beach(h);
    s.gate -= dt;
    s.queue = s.queue.filter((o) => {
      const v = world.get(o.id);
      if (!v || !(v.hp > 0) || v.held || v.airborne) return false;
      if (o.step === 0) {
        const there = toBeach(v, o);
        if (there === null) { letGo(v); return false; }
        if (there && s.gate <= 0) { o.step = 1; s.gate = GATE; }
        return true;
      }
      if (!step(v, h.x + 3.5, b.y, dt, RUN)) return true;
      if (!board(v)) s.hands.push({ id: v.id, slot: 9, step: 3, t: 0 });
      return false;
    });
  }
  /** The giant's leap from where it stands to `to`, in an arc. True once it is over. */
  function leap(dt, to) {
    const g = giant();
    if (!g) return true;
    s.leap.t += dt;
    const k = Math.min(1, s.leap.t / LEAP), f = s.leap;
    world.move(g, f.x + (to.x - f.x) * k, f.y + (to.y - f.y) * k, f.z + (to.z - f.z) * k + 7 * 4 * k * (1 - k));
    game.systems.creature.stay();
    if (k < 1) return false;
    s.rock = 1;
    game.motion.shake(1.6, to.x, to.y, to.z);
    events.emit('landed', { entityId: g.id, speed: 7, kind: 'creature', x: to.x, y: to.y, z: to.z, water: false, by: 'ship' });
    return true;
  }
  const seat = () => { const p = spot(); return { x: p.x + GIANT_AT, y: p.y, z: sea() + (DECK + bob()) / 8 }; };
  function rides() {
    const g = giant(), p = seat();
    if (!g) return;
    world.move(g, p.x, p.y, p.z);
    g.sortDepth = depth() + 0.03;
    game.systems.creature.stay();
  }
  const depth = () => { const p = spot(); return p.x + p.y; };
  /** Px the hull stands higher or lower on the swell now. */
  const bob = () => Math.round(Math.sin(game.clock.time * 1.3) * 0.8 + (s?.rock ?? 0) * 3 * Math.sin(game.clock.time * 11));

  // ---- the pointer on it

  const look = () => { const a = game.state.alignment ?? 0; return a > 0.25 ? 'kind' : a < -0.25 ? 'cruel' : 'calm'; };
  const near = { at: -1, k: false };
  /** Is view px (sx, sy) on the ship as drawn? */
  function hit(sx, sy) {
    const p = s && spot();
    if (!p) return false;
    const v = camera.worldToView(p.x, p.y, sea() + bob() / 8);
    return [ship(), hull()].some((q) => { const x = sx - v.sx + q.ax, y = sy - v.sy + q.ay; return x >= 0 && y >= 0 && x < q.w && y < q.h && q.data[y * q.w + x] !== 0; });
  }
  const waiting = () => s?.phase === 'ready' || s?.phase === 'boarding';
  function over() {
    if (!waiting() || !game.input.pointer.inside) return false;
    if (near.at !== game.clock.ticks) { near.at = game.clock.ticks; near.k = hit(game.input.pointer.sx, game.input.pointer.sy); }
    return near.k;
  }
  const flap = () => (game.motion.reduced ? 1 : Math.floor(game.clock.time * 2.2) % 3);
  const ship = () => getSprite('ship', stage() >= 3 ? { stage: stage(), sail: stage() === 4 && s.phase !== 'landing', mark: look(), flap: flap() } : { stage: stage() });
  const hull = () => getSprite('ship-near', { stage: stage() > 1 ? 4 : stage() });

  let pressed = false;
  events.on('pointer-down', ({ button }) => {
    pressed = button === 0 && waiting() && !game.state.uiCapture && !game.systems.hand.state.held.length && hit(game.input.pointer.sx, game.input.pointer.sy);
  });
  events.on('pointer-up', ({ button }) => {
    if (button !== 0 || !pressed) return;
    pressed = false;
    if (!waiting() || !hit(game.input.pointer.sx, game.input.pointer.sy)) return;
    if (s.phase === 'ready') call(); else if (s.t > 1) hurryUp();
  });
  events.on('tether', ({ x, y } = {}) => {
    const p = s?.phase === 'ready' ? spot() : null;
    if (p && (Math.hypot(x - p.x, y - p.y) < 4.5 || over())) call();
  });
  events.on('release', ({ entityId, by, thrown, shaken } = {}) => {
    const v = world.get(entityId);
    if (!by && v && !thrown && !shaken && takes(v, v.x, v.y)) { load(v, v.x, v.y); return; }
    if (by || !waiting()) return;
    if (v?.kind === 'villager' && v.owner === 'player' && v.hp > 0 && (near.at = -1, over())) board(v);
  });

  // ---- drawing

  const items = Array.from({ length: SEATS + 2 }, (_, k) => ({ id: ID - k, x: 0, y: 0, z: 0, sprite: null, sortDepth: 0, flipX: false }));
  const flown = Array.from({ length: 24 }, (_, k) => ({ id: ID - 100 - k, x: 0, y: 0, z: 0, sprite: null, sortDepth: 0, flipX: false }));
  const paper = { id: ID - 80, x: 0, y: 0, z: 0, sprite: null, sortDepth: 0, flipX: false };
  // places on the deck: along both rails, clear of the giant astern and of the sail
  const SPOTS = [];
  for (const u of [2.9, 2.2, 0.6, 0, -0.5]) for (const k of [0.62, -0.6, 0.1]) if (!(u === 0 && k === 0.1) && !(u === 0.6 && k !== 0.62)) SPOTS.push([u, k * beam(u)]);
  for (const u of [-3.5, -0.9, -1.1]) for (const k of [0.75, -0.8]) SPOTS.push([u, k * beam(u)]);

  function draw(ctx) {
    if (!s || !harbour()) return;
    const p = spot(), z = sea() + bob() / 8, D = depth(), probe = items[0];
    Object.assign(probe, { x: p.x, y: p.y, z, sprite: ship(), sortDepth: D });
    if (!spriteInView(probe, ctx.camX, ctx.camY, ctx.w, ctx.h, 40)) return;
    ctx.list.push(probe);
    Object.assign(items[1], { x: p.x, y: p.y, z, sprite: hull(), sortDepth: D + 0.9 });
    ctx.list.push(items[1]);
    s.aboard.slice(0, SPOTS.length).forEach((r, k) => {
      const [u, v] = SPOTS[k], it = items[k + 2], wave = s.phase === 'leaving' && s.t < 6 && (k + Math.floor(s.t * 1.5)) % 3 === 0;
      Object.assign(it, { x: p.x + u, y: p.y + v, z: z + DECK / 8, sortDepth: D + 0.05 + (u + v + 6) * 0.01, sprite: getSprite('villager', { job: r.job === 'child' ? 'child' : 'idle', pose: wave ? 'wave' : 'idle', frame: wave ? Math.floor(s.t * 7) & 3 : 0, facing: (k * 7) % 3 ? 'sw' : 'se', owner: 'player', glow: false }) });
      ctx.list.push(it);
    });
    const c = ctx.toView(p.x + MAST_AT, p.y, z), W = ctx.w, H = ctx.h;
    if (s.phase === 'ready' || s.phase === 'boarding') { // the sail glows, and glints run over it
      const k = game.motion.reduced ? 0.7 : 0.6 + 0.4 * Math.sin(game.clock.time * 2), hot = over() ? 1.5 : 1;
      ctx.list.push({ id: ID - 90, x: p.x, y: p.y, z, sortDepth: D + 0.02, draw: (q) => { glow(q, c.vx + 5, c.vy - 74, 42, 46, (WARM[0] * 0.52 * k * hot) | 0, (WARM[1] * 0.42 * k * hot) | 0, (WARM[2] * 0.24 * k * hot) | 0); } });
      ctx.list.push({ id: ID - 91, x: p.x, y: p.y, z, sortDepth: D + 0.95, draw: (q) => {
        for (let i = 0; i < 5; i++) {
          const beat = game.clock.time * 0.5 + i * 0.37, t = beat % 1, n = Math.floor(beat) * 7 + i * 13, x = c.vx - 26 + ((n * 17) % 60), y = c.vy - 108 + ((n * 29) % 62);
          if (t < 0.3 && x > 2 && y > 2 && x < W - 3 && y < H - 3) q.blit(getSprite('glint', { f: Math.floor(t * 10) }), x, y);
        }
      } });
    }
    for (let k = 0; k < s.planks.length && k < flown.length; k++) {
      const q = s.planks[k], f = Math.max(0, q.t / PLANK), it = flown[k];
      Object.assign(it, { x: q.x + (q.u - q.x) * f, y: q.y + (p.y - q.y) * f, z: q.z + (sea() + 1.6 - q.z) * f + 14 * f * (1 - f), sprite: getSprite('ship-plank', { f: Math.floor(f * 9 + k) & 3 }), sortDepth: D + 2 });
      ctx.list.push(it);
    }
    const crier = s.phase === 'ready' && s.crier?.step === 2 ? world.get(s.crier.id) : null;
    if (crier) { // the map, over the head of whoever holds it
      const e = game.motion.enabled ? game.motion.at(crier) : crier;
      Object.assign(paper, { x: e.x, y: e.y, z: e.z + 1.9 + Math.sin(game.clock.time * 5) * 0.12, sprite: getSprite('sea-map'), sortDepth: e.x + e.y + 0.6 });
      ctx.list.push(paper);
    }
    for (const x of [-3.2, 3.4]) ctx.list.push({ id: ID - 92 + x, x: p.x, y: p.y, z, sortDepth: D + 0.96, draw: (q) => { const l = q.toView(p.x + x, p.y + (x < 0 ? 0.6 : 0.2), z + 3.4), n = game.renderer.light.now.lamps; if (n > 0.05 && stage() >= 3) glow(q, l.vx, l.vy, 16, 13, (120 * n) | 0, (76 * n) | 0, (24 * n) | 0); } }); // lamps at both ends
  }

  // ---- the course of things

  const api = {
    get state() { return s; },
    get waiting() { return waiting(); },
    takes,
    hull: hullFor,
    /** Everybody back on the beach. False when nobody has been called. */
    callOff() { if (s?.phase !== 'boarding') return false; callOff(); return true; },
    over,
    spot,
    /** Lays the keel. False where there is no harbour. */
    begin() {
      if (s || !harbour()) return false;
      s = { phase: 'building', t: 0, progress: 0, off: 0, hands: [], aboard: [], queue: [], gate: 0, giant: null, leap: null, rock: 0, planks: [], brought: 0, help: 3, seats: SEATS };
      events.emit('ship-begin', spot());
      return true;
    },
    call() { if (s?.phase === 'ready') call(); },
    /** Enough of the way in: on to the beach. */
    hurry() { if (s?.phase === 'arriving') s.t = Math.max(s.t, IN); else if (s?.phase === 'landing') s.t = Math.max(s.t, LANDING); },
    /** Comes in to a new island with `aboard` and the giant on deck. */
    arrive(aboard) {
      s = { phase: 'arriving', t: 0, progress: 1, off: 11, hands: [], aboard, queue: [], gate: 0, giant: giant() ? 'aboard' : 'down', leap: null, rock: 0, planks: [], brought: 0, help: 0, seats: SEATS };
    },
    clear() { if (s && giant()) giant().sortDepth = undefined; s = null; },
    save: () => s,
    load(v) { s = v; if (s) { s.planks ??= []; s.brought ??= 0; s.help ??= 3; s.seats ??= SEATS; } },
    /** What the panels show of it: { progress, ready, aboard } or null. */
    view: () => (s && ['building', 'ready', 'boarding'].includes(s.phase) ? { progress: Math.floor(s.progress * 100) / 100, ready: s.phase !== 'building', aboard: s.aboard.length, seats: s.phase === 'boarding' ? s.seats : SEATS, boarding: s.phase === 'boarding', giant: !giant() ? null : s.giant === 'aboard' ? 'aboard' : s.giant ? 'coming' : 'ashore' } : null),

    update(dt) {
      if (!s || !sim() || !harbour()) return;
      s.t += dt;
      if (s.rock > 0) s.rock = Math.max(0, s.rock - dt * 1.4);
      fly(dt);
      const was = stage(), busy = carpenters(dt);
      if (s.phase === 'building') {
        // it gets there even if nobody can come, only slowly
        s.progress = Math.min(1, s.progress + (dt / BUILD) * (0.3 + 0.7 * Math.min(1.2, (busy + (giantHelps(dt) ? 4 : 0)) / 4)));
        if (stage() !== was) grew();
        if (s.progress >= 1 && !s.planks.length) {
          if (game.systems.creature?.errand === 'ship') game.systems.creature.rest();
          s.phase = 'ready'; s.t = 0; events.emit('ship-ready', spot()); }
      } else if (s.phase === 'ready') {
        const p = spot(), each = (n, from) => Math.floor((s.t - from) / n) !== Math.floor((s.t - dt - from) / n);
        if (each(BELL, 4)) events.emit('ship-bell', p);
        if (each(WAVE, 2)) game.systems.creature?.beckon?.(p.x, p.y, WAVE - 2);
      } else if (s.phase === 'boarding') {
        people(dt);
        const g = giant(), b = beach(harbour());
        if (s.giant === 'called' && g && ((Math.hypot(g.x - b.x, g.y - b.y) < 2.4 && game.systems.creature.dancing) || s.t > CALL_MAX - 2)) {
          if (Math.hypot(g.x - b.x, g.y - b.y) > 4) world.move(g, b.x, b.y, world.heightAt(b.x, b.y)); // it is simply there
          s.giant = 'leap'; s.leap = { t: 0, x: g.x, y: g.y, z: g.z }; }
        else if (s.giant === 'leap') { g.sortDepth = depth() + 0.95; if (leap(dt, seat())) s.giant = 'aboard'; }
        else if (s.giant === 'called' && g && !game.systems.creature.dancing && !game.systems.creature.coming && Math.floor(s.t) !== Math.floor(s.t - dt)) game.systems.creature.dance(b.x, b.y, 90, 'board');
        if (s.giant === 'aboard') rides();
        if (s.giant === 'aboard' && (!s.queue.length || s.t > CALL_MAX) && s.t > 3) {
          for (const o of s.queue) { const v = world.get(o.id); if (v && v.hp > 0 && !v.held && !v.airborne) board(v); } // the last of them: simply there
          s.queue = []; s.phase = 'leaving'; s.t = 0;
          const p = spot();
          for (const v of world.query({ kind: 'villager', x: p.x, y: p.y, r: 20 })) if (free(v)) sim().feel(v, p.x + 6, p.y, [['wave', 5 + (v.id % 4) * 0.5, v.id % 3 ? null : 'heart']], (v.id % 7) * 0.15);
          onSail();
        }
      } else if (s.phase === 'leaving') {
        s.off = s.t < 1 ? 0 : 0.24 * (s.t - 1) ** 2;
        rides();
        if (s.t >= OUT) onGone(s.aboard);
      } else if (s.phase === 'arriving') {
        const k = Math.min(1, s.t / IN);
        s.off = 11 * (1 - k) ** 2;
        rides();
        if (k >= 1) { s.phase = 'landing'; s.t = 0; disembark(); if (giant() && s.giant === 'aboard') { const g = giant(); s.giant = 'leap'; s.leap = { t: 0, x: g.x, y: g.y, z: g.z }; g.sortDepth = undefined; } events.emit('ashore', { ...s.flag }); }
      } else if (s.phase === 'landing') {
        if (s.giant === 'leap' && leap(dt, { ...s.down, z: world.heightAt(s.down.x, s.down.y) })) { s.giant = 'down'; if (giant()) game.systems.creature.dance(s.down.x, s.down.y, LANDING - 2); }
        if (s.t >= LANDING && s.giant === 'down') { s.phase = 'gone'; s.t = 0; onLanded(); }
      } else if (s.phase === 'gone') {
        s.off = 0.2 * s.t * s.t;
        if (s.off > 26) s = null;
      }
    },
    draw,
  };
  return api;
}
