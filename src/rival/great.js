// The other god's two great moves, each once an island, soon after belief first passes R.great.at.
//
//   flame   half their people are going over, so it steals the fire off the player's temple and carries it home
//           in its bowl. No fire, no worship. It clings to the bowl: three flicks, a rock and a flick, a pull by
//           hand or the giant get it back. The fire then finds its own way home, or the hand carries it there. Home
//           with it, the thief loses the player's temple its shine (belief), but the fire can still be fetched; left
//           there it burns out and the player's people light a new one
//   big     the last stand: it blows itself up like a balloon, floats over and bounces on the town. Every bounce
//           costs hearts. Flicks, rocks, miracles and the giant let its air out, and its cord can be pulled; when it
//           is empty it goes off round the sky and into the water
//
// Neither comes while a tale is being played or a miracle is coming down, and neither harms anything of the
// player's. Left alone each costs some belief and ends by itself. State: s.great { flame, big: made?, in: s until
// the next }, s.out: the temple is dark, s.flame { id, at: 'carried' | 'loose' | 'theirs', t, handled, lost },
// s.grip: how well it still holds the bowl, s.big { phase, t, hp, size, n, holes, calm, quiet, cord, pull, squash },
// s.tamed: it has lost its last stand, and its heart is not in it any more.
//
// Events out: `rival-great { what, how, x, y }`: how is 'begins', 'won' or 'lost'.
import { RIVAL } from './tuning.js';
import { getSprite } from '../art/registry.js';
import { GOLD, VIOLET, DUST, SOOT, STEAM } from './colors.js';

export function createGreat(c) {
  const { game, world } = c, G = RIVAL.great, F = G.flame, B = G.big;
  const temple = () => c.sim()?.village('player')?.temple ?? null;
  const hand = () => game.systems.hand;
  const tell = (what, how, x = c.s.x, y = c.s.y) => game.events.emit('rival-great', { what, how, x, y });
  const each = (t, dt, every) => Math.floor(t / every) !== Math.floor((t - dt) / every);

  /** The one that is due by now, or null. */
  function wants() {
    const g = c.s.great, b = c.belief();
    if (game.state.won) return null;
    if (!g.flame) return b >= G.at[0] ? 'flame' : null;
    return !g.big && !c.s.out && b >= G.at[1] ? 'big' : null;
  }
  /** At home with nothing in the way: counts down and sets out. True when it has. */
  function due(what, free, dt) {
    const s = c.s, g = s.great;
    if (!free || s.storm || s.leavers || s.catching || s.job?.k === 'brew' || (g.in -= dt) > 0) return false;
    s.answer = null; s.spent = 0; s.guard = null; s.dome = 0;
    if (what === 'flame' ? !c.visit('flame') : !blowUp()) { g.in = 10; return false; }
    if (what === 'flame') s.grip = F.grip;
    g[what] = 1; g.in = G.apart;
    s.answered = s.clock; s.next = Math.max(s.next, G.after);
    tell(what, 'begins');
    return true;
  }
  /** Everybody who is up runs out and cheers, rockets go up, and belief jumps. */
  function joy(amount, x, y) {
    const h = c.spot('player'), show = game.systems.miracles.show, L = game.systems.voyage?.lights;
    game.systems.alignment.nudge?.(amount, 'impress', x, y);
    c.cheer(h.x, h.y, 20, 'player', 60);
    show.sky.rainbow(h.x, h.y);
    c.sparkle(40, GOLD, { x, y, z: world.heightAt(x, y) + 4, up: 150, wide: 150, life: 1.4 });
    for (let i = 0; i < 6; i++) L?.rocket(h.x + ((i * 5) % 9) - 4, h.y + ((i * 7) % 9) - 4, 90 + ((i * 37) % 60));
  }

  // ---------------------------------------------------------------- the fire of the temple
  /** The bowl with the fire in it comes off the temple. */
  function steal() {
    const s = c.s, t = temple();
    if (!t) return null;
    const e = c.spawn('relic', t.x, t.y, { part: 'flame', sprite: getSprite('rival-loot', { what: 'bowl' }), heft: 0.15 });
    s.flame = { id: e.id, at: 'carried', t: 0, handled: false, lost: false };
    s.out = true; s.grip = Math.max(1, s.grip);
    c.puff(12, SOOT, { x: t.x, y: t.y, z: (t.z ?? 0) + 5.4, speed: 30 });
    const S = c.sim();
    for (const v of c.folk(t.x, t.y, 12).slice(0, 20)) S.feel(v, t.x, t.y, [['point', 1.4, 'shouts'], ['angry', 1.6, 'anger']], (v.id % 6) * 0.12);
    return e;
  }
  /** It is home with it. */
  function keep(e) {
    const s = c.s, f = s.flame, r = c.spot('rival'), at = c.ashore(r.x + 2.4, r.y + 2.4);
    e.carriedBy = null; e.airborne = false;
    world.move(e, at.x, at.y, world.heightAt(at.x, at.y));
    if (!f) return;
    Object.assign(f, { at: 'theirs', t: 0, lost: true, handled: false });
    const h = c.spot('player');
    c.yield(F.costs, h.x, h.y, 'flame', 0, true);
    tell('flame', 'lost');
  }
  /** The temple burns again. how: 'hand' (the player brought it), 'self' (it found its way), 'new' (a fresh one). */
  function relight(how) {
    const s = c.s, f = s.flame, t = temple(), e = f && world.get(f.id);
    s.out = false; s.flame = null;
    if (s.loot !== null && s.loot === f?.id) s.loot = s.lootKind = null;
    if (e) { if (e.held && hand().state.held.includes(e.id)) hand().shake(); world.remove(e.id); }
    if (!t || game.state.won) return;
    game.systems.miracles.show.kindle(t);
    c.say('whoosh', { x: t.x, y: t.y });
    if (how === 'new') { c.cheer(t.x, t.y, 8, 'player', 9); return; }
    joy(f.lost ? F.late : how === 'hand' ? F.byHand : F.bySelf, t.x, t.y);
    tell('flame', 'won', t.x, t.y);
  }
  function tendFlame(dt) {
    const s = c.s, f = s.flame, t = temple();
    if (!f) { if (s.out) relight('new'); return; }
    const e = world.get(f.id);
    if (t && each(s.beat, dt, 0.5)) c.puff(2, SOOT, { x: t.x, y: t.y, z: (t.z ?? 0) + 5.4, speed: 9 });
    if (!e) { relight('new'); return; } // the sea has it; they strike a new one
    if (s.loot === f.id) return;
    if (t && Math.hypot(e.x - t.x, e.y - t.y) < F.near) { relight(f.handled || e.held ? 'hand' : 'self'); return; }
    if (e.held) { f.handled = true; f.at = 'loose'; f.t = 0; return; }
    if (e.airborne || e.sinking) return;
    f.t += dt;
    if (f.at === 'theirs') { if (f.t > F.theirs) { c.puff(8, SOOT, { x: e.x, y: e.y, z: e.z }); relight('new'); } return; }
    if (f.t < F.lies || !t) return;
    // nobody picks it up: it picks itself up
    const dx = t.x - e.x, dy = t.y - e.y, d = Math.hypot(dx, dy) || 1, x = e.x + (dx / d) * F.homing * dt, y = e.y + (dy / d) * F.homing * dt;
    f.handled = false;
    world.move(e, x, y, Math.max(world.heightAt(x, y), world.seaLevel ?? 0) + 1.6 + Math.sin(f.t * 5) * 0.35);
  }

  // ---------------------------------------------------------------- the last stand
  function blowUp() {
    const s = c.s;
    if (s.body !== null || s.loot !== null) return false;
    s.big = { phase: 'pump', t: 0, hp: B.hp, size: 0.1, n: 0, holes: 0, calm: 0, quiet: 0, cord: null, pull: 0, squash: 0, giant: 0 };
    s.job = s.prank = s.hold = s.route = null; s.told = []; s.pour = 0; s.mode = 'big'; s.t = 0;
    game.events.emit('rival-come', { x: s.x, y: s.y, prank: 'big' });
    return true;
  }
  const next = (q, phase) => { q.phase = phase; q.t = 0; };
  /** Somebody lets `n` of its air out, from the side (dx, dy) is heading away from. */
  function hit(n, dx = 0, dy = 0) {
    const s = c.s, q = s.big;
    if (!q || q.calm > 0 || q.phase === 'pop' || q.phase === 'bow') return false;
    const d = Math.hypot(dx, dy) || 1;
    q.hp -= n; q.holes++; q.calm = B.rest; q.quiet = 0; q.squash = 1;
    s.vx += (dx / d) * 11; s.vy += (dy / d) * 11;
    c.say('leak');
    c.puff(14, STEAM, { z: s.z + q.size * 6, speed: 110 });
    c.sparkle(10, VIOLET, { z: s.z + q.size * 6, up: 90, wide: 110 });
    c.cheer(s.x, s.y, 14, 'player', 6);
    if (game.motion.enabled) game.motion.shake(1.2, s.x, s.y, s.z);
    if (q.hp <= 0) pop();
    return true;
  }
  function pop() {
    const s = c.s, q = s.big, to = c.water(s.x, s.y, 26) ?? { x: s.x + 6, y: s.y };
    dropCord();
    next(q, 'pop');
    Object.assign(q, { fx: s.x, fy: s.y, tx: to.x, ty: to.y, from: q.size, high: s.h });
    s.beaten++; s.tamed = true;
    c.say('raspberry');
    game.events.emit('rival-beaten', { x: s.x, y: s.y, how: 'pop' });
    joy(B.wins, s.x, s.y);
    tell('big', 'won');
  }
  function dropCord() {
    const q = c.s.big, e = q?.cord == null ? null : world.get(q.cord);
    if (q) q.cord = null;
    if (!e) return;
    if (e.held && hand().state.held.includes(e.id)) hand().shake();
    hand().state.flights.delete(e.id);
    world.remove(e.id);
  }
  /** The cord under it: it hangs in reach, and whoever holds on long enough pulls the stopper. */
  function cord(q, dt) {
    const s = c.s;
    let e = q.cord === null ? null : world.get(q.cord);
    if (!e) { e = c.spawn('relic', s.x, s.y, { part: 'cord', firm: true, sprite: getSprite('rival-loot', { what: 'cork' }), heft: 0.1 }); q.cord = e.id; }
    if (!e.held) {
      hand().state.flights.delete(e.id); e.airborne = false;
      q.pull = Math.max(0, q.pull - dt * 0.6);
      world.move(e, s.x + 0.5, s.y + 0.5, Math.max(world.heightAt(s.x + 0.5, s.y + 0.5), s.z - B.cord + Math.sin(s.beat * 3) * 0.2));
      return;
    }
    const dx = e.x - s.x, dy = e.y - s.y, d = Math.hypot(dx, dy), k = Math.max(0, Math.min(1, (d - 1.5) / 3.5));
    q.pull += (k - 0.1) * dt; if (q.pull < 0) q.pull = 0;
    if (d > 1) { s.vx += (dx / d) * k * 26 * dt; s.vy += (dy / d) * k * 26 * dt; } // it is only air: it comes along
    if (each(s.beat, dt, 0.3) && k > 0.2) { c.say(q.pull > B.pull * 0.6 ? 'creak' : 'tug'); c.sparkle(2, DUST, { x: e.x, y: e.y, z: e.z + 1, up: 40, wide: 30 }); }
    if (q.pull < B.pull) return;
    q.pull = 0; q.calm = 0; dropCord();
    c.say('snap');
    hit(B.stopper, dx, dy);
  }
  /** It comes down on the town: a great soft thump. */
  function bounce(q) {
    const s = c.s, S = c.sim();
    q.n++; q.squash = 1.6;
    c.say('boing');
    c.puff(26, DUST, { z: world.heightAt(s.x, s.y) + 0.3, speed: 150 });
    if (game.motion.enabled) game.motion.shake(3, s.x, s.y, s.z);
    for (const v of c.folk(s.x, s.y, 8).slice(0, 18)) if (!v.react) S.feel(v, s.x, s.y, v.id % 3 ? [['cower', 1.4, 'shout'], ['run', 0]] : [['dizzy', 1.4, 'spark'], ['angry', 1.2, 'anger']], (v.id % 5) * 0.06);
    c.yield(B.costs, s.x, s.y, 'big', 0, true);
  }
  function step(dt) {
    const s = c.s, q = s.big, h = c.spot('player');
    if (!q || !h) { s.big = null; c.leave(); return; }
    q.t += dt; s.t += dt; q.calm = Math.max(0, q.calm - dt); q.quiet += dt; q.squash *= Math.exp(-5 * dt);
    s.pose = 'fist';
    if (q.phase !== 'pop' && q.phase !== 'bow') { // it blows itself up again when it is left in peace
      if (q.quiet > B.peace) q.hp = Math.min(B.hp, q.hp + B.regain * dt);
      const full = q.phase === 'pump' ? Math.min(1, Math.ceil(q.t / 0.62) / (B.pumps / 0.62)) : 1;
      q.size += (full * (0.5 + 0.5 * Math.max(0, q.hp / B.hp)) - q.size) * (1 - Math.exp(-9 * dt));
    }
    if (q.phase === 'pump') {
      const r = c.spot('rival');
      c.to(r.x, r.y, 4, dt); s.th = 1 + q.size * 4;
      if (each(q.t, dt, 0.62)) { c.say('pump'); q.squash = -0.8; }
      if (q.t < B.pumps + 0.8) return;
      next(q, 'drift'); c.plan(h.x, h.y); c.say('laugh');
      return;
    }
    if (q.phase === 'pop') { flyOff(q, dt); return; }
    if (q.phase === 'bow') { // it has had its fun: a bow, and then it lets its own air out, slowly
      c.halt(dt); s.th = q.t < 1.6 ? 1 : 2.5;
      q.squash = q.t < 1.6 ? Math.max(q.squash, Math.sin(q.t * 6) * 0.7) : q.squash;
      if (q.t > 1.6) { q.size = Math.max(0.1, q.size - dt * 0.42); if (each(q.t, dt, 0.35)) { c.say('leak'); c.puff(4, STEAM, { speed: 60 }); } }
      if (q.t > 3.8) { s.big = null; c.leave(); }
      return;
    }
    cord(q, dt);
    if (s.big !== q || q.phase === 'pop') return;
    if (each(s.beat, dt, 1.1)) for (const v of c.folk(s.x, s.y, 9).slice(0, 9)) if (!v.react) c.sim().feel(v, s.x, s.y, [['point', 1.2, 'shouts']], (v.id % 5) * 0.1);
    if (q.phase === 'drift') {
      s.th = 5.5 + Math.sin(q.t * 1.7) * 0.7;
      c.along(h.x, h.y, q.calm > 0 ? 0.5 : B.drift, dt);
      if (c.dist(s, h.x, h.y) < 4) { next(q, 'loom'); c.say('laugh'); }
      return;
    }
    // over the town: up, and up, and down
    const k = (q.t % B.beat) / B.beat, a = (q.n + 1) * 2.4;
    c.to(h.x + Math.cos(a) * 3.4, h.y + Math.sin(a) * 3.4, 3.2, dt);
    s.th = k < 0.55 ? 4 + k * 7 : k < 0.8 ? 0 : 3; if (k > 0.55 && k < 0.8) { s.h = Math.max(0, s.h - 26 * dt); s.th = s.h; }
    if (k >= 0.62 && (q.t - dt) % B.beat / B.beat < 0.62) bounce(q);
    giant(q, dt);
    if (s.big === q && q.phase === 'loom' && q.n >= B.bounces && k > 0.85) { dropCord(); next(q, 'bow'); c.say('bow'); tell('big', 'lost'); }
  }
  /** The giant comes and pokes at it: hard when the player sent it, a little when nobody did. */
  function giant(q, dt) {
    const s = c.s, g = game.systems.creature, e = g?.entity;
    if (!c.live(e) || e.held) return;
    const sent = !!g.state().tether;
    if (!q.giant && !sent) { q.giant = 0.01; if (!g.state().action?.key?.startsWith('water:building')) g.dance?.(s.x, s.y, 20); }
    if (c.dist(e, s.x, s.y) > 4.6) return;
    q.giant += dt;
    if (q.giant < 3) return;
    q.giant = 0.01; hit(sent ? B.giant : B.giantAlone, s.x - e.x, s.y - e.y);
  }
  /** Out of the stopper goes the air, and round and round goes the god. */
  function flyOff(q, dt) {
    const s = c.s, k = Math.min(1, q.t / B.flies), a = q.t * 7.5, wide = 7 * Math.sin(Math.PI * Math.min(1, k * 1.05)) + 0.01, x0 = s.x, y0 = s.y;
    s.x = Math.max(1, Math.min(world.w - 1, q.fx + (q.tx - q.fx) * k * k + Math.cos(a) * wide));
    s.y = Math.max(1, Math.min(world.h - 1, q.fy + (q.ty - q.fy) * k * k + Math.sin(a * 1.3) * wide));
    s.h = s.th = q.high * (1 - k) + 9 * Math.sin(Math.PI * k) + 0.6;
    s.vx = (s.x - x0) / dt; s.vy = (s.y - y0) / dt;
    s.tilt = q.t * 9; s.face = 1;
    q.size = Math.max(0.12, q.from * (1 - k * 0.95));
    q.squash = Math.sin(q.t * 40) * 0.5 * (1 - k);
    c.puff(2, STEAM, { z: s.z + 1, speed: 40 });
    if (k < 1) return;
    s.big = null; s.tilt = 0; s.rude = true;
    c.fling(q.tx, q.ty, 4);
  }

  return {
    wants, due, steal, keep, step, hit, joy,
    update(dt) { if (c.s.out || c.s.flame) tendFlame(dt); },
    /** Hits on the thief before it lets go of the bowl: true when it still has it. */
    clings(how, power) {
      const s = c.s;
      if (s.prank?.id !== 'flame' || how === 'tug') return false;
      if (s.clock - s.hitAt < 0.7) return true;
      const got = s.loot !== null;
      s.grip -= power; // the ones it takes on the way count too
      if (got && s.grip <= 0) return false;
      s.hitAt = s.clock; s.stagger = got ? 0.9 : 0.5;
      c.say('yelp');
      c.sparkle(got ? 18 : 8, GOLD, { up: 110, wide: 110 });
      if (game.motion.enabled) game.motion.shake(1, s.x, s.y, s.z);
      return true;
    },
    /** The village is won: whatever was under way is over. */
    clear() { const s = c.s; if (s.big) { dropCord(); s.big = null; } if (s.out || s.flame) relight('new'); },
  };
}
