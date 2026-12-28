// What an island does by itself now and then (map.nature). It strikes both villages alike, gives a
// warning first and never breaks anything outright: a god who looks after people has something to do.
//
//   blizzard   snow drives across the island: fires die, crops stand still, people huddle
//   dryWind    a hot wind parches the fields that have had no rain; a rain cast by a village ends it
//   eruption   the mountain rumbles and smokes, then throws glowing rocks: most into the wild, some to a
//              town's edge, where they set trees alight. Each leaves a lump of ore. Rain puts it all out
//
// Whoever comes ashore gets a taste of it at once (foretaste): it blows across the beach, or the mountain
// throws two rocks beside the town. That does no harm to the crops. A snowy shore has snowballs on it, for the hand: they burst
// where they land, and put out what burns there.
//
// Part of the sim: draws from game.rng and is saved. Events out: `nature { kind, phase }`, phase 'warn',
// 'on' or 'over'.
import { getSprite } from '../art/registry.js';

const KINDS = {
  blizzard: { wait: [150, 240], warn: 5, on: 24 },
  dryWind: { wait: [150, 230], warn: 5, on: 24 },
  eruption: { wait: [170, 260], warn: 8, on: 13, rocks: 7 },
};
const TASTE = 9; // seconds the first taste lasts
const FALL = 1.6; // seconds a glowing rock is in the air

export function createNature(game) {
  const { world, events } = game;
  /** { kind, phase: 'calm' | 'warn' | 'on', t: seconds left, level, falling: [{ x, y, t }], next } or null */
  let s = null;
  const sim = () => (game.systems.village?.ready ? game.systems.village.sim : null);
  const crater = () => world.landmarks.find((m) => m.kind === 'crater') ?? null;
  const wait = () => { const [a, b] = KINDS[s.kind].wait; return a + (b - a) * game.rng.next(); };
  const phase = (p, t) => { s.phase = p; s.t = t; events.emit('nature', { kind: s.kind, phase: p === 'calm' ? 'over' : p }); };

  events.on('rain', ({ x, y } = {}) => {
    if (s?.kind !== 'dryWind' || s.phase === 'calm') return;
    const v = world.sites.village, r = world.sites.rival;
    if (Math.min(Math.hypot(x - v.x, y - v.y), Math.hypot(x - r.x, y - r.y)) < 15) phase('calm', wait());
  });

  /** People who are out in it: `share` of them stop for `steps`. */
  function folk(share, x, y, steps) {
    for (const v of world.query({ kind: 'villager' })) {
      if (v.react || v.held || v.airborne || v.inside || !(v.hp > 0) || v.flee > 0 || ((v.id * 13 + Math.floor(s.t)) % 100) / 100 >= share) continue;
      sim().feel(v, x ?? v.x + 1, y ?? v.y + 1, steps, (v.id % 6) * 0.12);
    }
  }
  const fields = (fn) => { for (const f of world.query({ kind: 'building' })) if (f.type === 'field' && f.stage === 'done' && f.growth < 1) fn(f); };

  /** Where the next rock comes down: land clear of every building and person. */
  function aim() {
    const c = crater(), town = game.rng.next() < 0.4 ? (game.rng.next() < 0.5 ? world.sites.village : world.sites.rival) : null;
    for (let i = 0; i < 30; i++) {
      const a = game.rng.next() * Math.PI * 2, d = town ? 9 + game.rng.next() * 6 : 28 + game.rng.next() * 26, o = town ?? c;
      const x = o.x + Math.cos(a) * d, y = o.y + Math.sin(a) * d, t = world.tile(Math.floor(x), Math.floor(y));
      if (!t || t.ground < 2 || t.ground > 4 || !sim().paths.walkable(t.tx, t.ty)) continue;
      if (world.query({ kind: 'building', x, y, r: 5 }).some((b) => Math.hypot(Math.max(b.tx - x, 0, x - b.tx - b.fw), Math.max(b.ty - y, 0, y - b.ty - b.fh)) < 2.6)) continue;
      if (world.query({ kind: 'villager', x, y, r: 3 }).length || world.query({ kind: 'creature', x, y, r: 3 }).length) continue;
      return { x, y, t: FALL };
    }
    return null;
  }
  function land(r) {
    const M = game.systems.miracles;
    M.show.fire(r.x, r.y);
    for (const e of world.query({ x: r.x, y: r.y, r: 1.7 })) if (e.kind === 'tree') M.ignite(e, 1);
    for (const v of world.query({ kind: 'villager', x: r.x, y: r.y, r: 6 })) if (v.hp > 0 && !v.held) sim().feel(v, r.x, r.y, [['point', 0.4, 'shout'], ['run', 0]], (v.id % 5) * 0.06);
    if (!world.query({ kind: 'building', x: r.x, y: r.y, r: 4 }).length) world.spawn('rock', { x: r.x, y: r.y, vx: 0, vy: 0, vz: 0, size: 1, grabbable: true, hp: 1, ore: true, sprite: getSprite('rock', { size: 1, ore: true }) });
    events.emit('landed', { entityId: -1, speed: 14, kind: 'rock', x: r.x, y: r.y, z: world.heightAt(r.x, r.y), water: false, by: 'nature' });
  }

  // ---- the first minute ashore

  const dry = (x, y) => { const t = world.tile(Math.floor(x), Math.floor(y)); return !!t && t.ground >= 2 && t.ground <= 4 && sim().paths.walkable(t.tx, t.ty) && !sim().buildingOn(t.tx, t.ty); };
  /** An open spot between `from` and `to` tiles from (x, y), clear of everybody by `room`, or null. `behind`: up the
   * screen from it, where the view has it in full. */
  function beside(x, y, from, to, room, behind = false) {
    for (let i = 0; i < 40; i++) {
      const a = game.rng.next() * 6.2832, d = from + game.rng.next() * (to - from), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if ((behind && px + py > x + y + 1) || !dry(px, py) || world.query({ kind: 'building', x: px, y: py, r: 2 + room }).length || world.query({ kind: 'villager', x: px, y: py, r: room }).length || world.query({ kind: 'creature', x: px, y: py, r: room + 0.6 }).length) continue;
      return { x: px, y: py };
    }
    return null;
  }
  function foretaste({ x, y }) {
    if (!KINDS[world.nature] || !sim()) return;
    s = { kind: world.nature, phase: 'calm', t: 0, level: 0, falling: [], next: 0, taste: TASTE, at: { x, y } };
    s.t = wait();
    events.emit('nature', { kind: s.kind, phase: 'taste' });
    if (world.sky === 'snow') for (let i = 0; i < 5; i++) {
      const p = beside(x, y, 3, 6.5, 0.6);
      if (p) world.spawn('rock', { ...p, z: world.heightAt(p.x, p.y), vx: 0, vy: 0, vz: 0, size: 1, grabbable: true, hp: 1, snow: true, sprite: getSprite('snowball') });
    }
  }
  function tasting(dt) {
    const was = s.taste, past = (t) => TASTE - was < t && TASTE - s.taste >= t;
    s.taste = Math.max(0, was - dt);
    if (s.kind !== 'eruption') { if (past(4.6)) folk(0.6, null, null, [['cower', 1.4, null], ['cheer', 1, null]]); return; }
    if (past(0.8) || past(3.4)) game.motion.shake(1.2, s.at.x, s.at.y, 0);
    for (const t of [1.6, 4.4]) if (past(t)) {
      const p = beside(s.at.x, s.at.y, 4.5, 8.5, 2.2, true);
      if (p) { s.falling.push({ ...p, t: FALL }); game.systems.miracles.show.meteor(p.x, p.y, FALL); }
    }
  }
  events.on('landed', ({ entityId, x, y, speed = 0 } = {}) => { // a snowball bursts
    const e = world.get(entityId);
    if (!e?.snow || speed < 4) return;
    world.remove(e.id);
    game.motion.dust(x, y, world.heightAt(x, y), { n: 9, power: 1.2 });
    for (const o of world.query({ x, y, r: 2.6 })) if (o.burning > 0) o.burning = 0;
    for (const v of world.query({ kind: 'villager', x, y, r: 3 })) if (v.hp > 0 && !v.held && !v.inside && sim()) sim().feel(v, x, y, [['point', 0.4, 'shout'], ['cheer', 1.4, v.id % 2 ? 'heart' : 'note']], (v.id % 4) * 0.1);
  });

  return {
    foretaste,
    get state() { return s; },
    /** How hard it blows, 0 to 1, for the weather. */
    get storm() { return s && s.kind !== 'eruption' ? s.level : 0; },
    /** How angry the mountain is, 0 to 1. */
    get anger() { return s?.kind === 'eruption' ? s.level : 0; },
    /** Starts it now (checks, and to look at it). */
    begin() { if (s && s.phase === 'calm') phase('warn', KINDS[s.kind].warn); },
    save: () => s,
    load(v) { s = v; },
    /** `quiet`: nothing new begins (a feast, a ship leaving). */
    update(dt, quiet) {
      const kind = KINDS[world.nature] ? world.nature : null;
      if (!kind || !sim()) { s = null; return; }
      if (s?.kind !== kind) { s = { kind, phase: 'calm', t: 0, level: 0, falling: [], next: 0 }; s.t = wait(); }
      const K = KINDS[kind], was = s.t;
      if (!(quiet && s.phase === 'calm')) s.t -= dt;
      if (s.taste > 0) tasting(dt);
      const goal = s.phase === 'on' ? 1 : s.taste > 2.5 ? 0.95 : s.phase === 'warn' ? 0.35 : 0;
      s.level += Math.max(-dt / 5, Math.min(dt / 3, goal - s.level));
      for (const r of s.falling) if ((r.t -= dt) <= 0) land(r);
      if (s.falling.some((r) => r.t <= 0)) s.falling = s.falling.filter((r) => r.t > 0);
      const second = Math.floor(was) !== Math.floor(s.t);
      if (s.phase === 'warn' && kind === 'eruption') {
        const c = crater(), p = game.camera;
        if (second) { // felt wherever the player looks
          const v = p.viewToWorldPx(game.display.w >> 1, game.display.h >> 1), x = (v.sx / 16 + v.sy / 8) / 2, y = (v.sy / 8 - v.sx / 16) / 2;
          game.motion.shake(1.1, x, y, 0);
          folk(0.3, c.x, c.y, [['point', 1.6, 'wonder']]);
        }
      }
      if (s.phase === 'on') {
        if (kind === 'blizzard') {
          fields((f) => { f.growth = Math.max(0, f.growth - (dt / 45) * 1.05); });
          for (const e of world.entities.values()) if (e.burning > 0) e.burning = Math.max(0, e.burning - dt / 5);
          if (second && Math.floor(s.t) % 3 === 0) folk(0.4, null, null, [['cower', 1.3, null]]);
        } else if (kind === 'dryWind') {
          fields((f) => { if (!(f.rainBoost > 0)) f.growth = Math.max(0, f.growth - dt * 0.034); });
          if (second && Math.floor(s.t) % 4 === 0) folk(0.25, null, null, [['cower', 1, null]]);
        } else if ((s.next -= dt) <= 0) {
          s.next = K.on / K.rocks;
          const r = aim();
          if (r) { s.falling.push(r); game.systems.miracles.show.meteor(r.x, r.y, FALL); }
        }
      }
      if (s.t > 0) return;
      if (s.phase === 'calm') phase('warn', K.warn);
      else if (s.phase === 'warn') { s.next = 0; phase('on', K.on); }
      else phase('calm', wait());
    },
  };
}
