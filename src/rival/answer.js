// What the other god does back. After a miracle or a big gift at its village, or once some of its people have
// gone over, it broods for 20 to 50 seconds and then makes one of three moves. Each is announced, takes
// its time and can be stopped; one that succeeds wins a few hearts back (alignment.yield: never past the
// last quarter the player reached). From R.answer.from on it makes one of them every other visit anyway.
//
//   storm    it brews a cloud over its village and blows it down the road to the player's town, where it
//            tears off a tile or two and puts lamps out. Three flicks of the hand blow it apart, any miracle
//            or giant's worth of rock thrown through it helps, a miracle ends it at once
//   basket   (a prank, pranks.js) it sets a hamper before some neighbours, who then walk off to live with it.
//            Take the hamper, pick the walkers up, or give them something better: they come back
//   dare     (a prank) it waits by the bridge with a rope. Pull hard and away
//
// State: s.answer { why, in }, s.storm { x, y, px, py, hp, t, phase, route, ri, vx, vy, torn, calm }, s.leavers
// { ids, t, home }. The storm and the walkers go on whatever the glove itself is doing.
import { RIVAL as R } from './tuning.js';
import { GOLD, DUST, VIOLET } from './colors.js';

/** What it likes to do about what. The first that it did not do last time, if it can. */
const LIKES = { harm: ['storm', 'dare', 'basket'], gift: ['basket', 'storm', 'dare'], loss: ['dare', 'basket', 'storm'] };

export function createAnswer(c) {
  const { game, world, rng } = c, A = R.answer;
  const push = (amount, x, y, why, count, deep) => { const lost = game.systems.alignment.yield?.(amount, x, y, why, count, deep) ?? 0; if (lost > 0) c.say('laugh'); return lost; };

  /** Something the player did calls for an answer: 'harm', 'gift' or 'loss'. */
  function provoke(why) {
    const s = c.s;
    if (s.answer || s.storm || s.leavers || s.big || s.out || game.state.won || s.clock - s.answered < A.rest) return;
    s.answer = { why, in: rng.range(...A.broods) };
  }
  function begin(kind) {
    const s = c.s;
    if (kind === 'storm') { s.job = { k: 'brew', t: A.brew, n: A.brew }; c.say('grumble'); return true; }
    return c.visit(kind);
  }
  /** The next of the three in turn, for nothing in particular. True when it has set about it. */
  function any() {
    const s = c.s, all = ['storm', 'basket', 'dare'].filter((k) => k !== s.lastAnswer);
    if (s.storm || s.leavers || s.clock - s.answered < A.quiet) return false;
    if (rng.next() < 0.5) all.reverse();
    for (const k of all) if (begin(k)) { s.lastAnswer = k; s.answered = s.clock; s.next = Math.max(s.next, A.quiet); return true; }
    return false;
  }
  /** Called at home with nothing better to do. True when it has set about it. */
  function due() {
    const s = c.s;
    if (!s.answer || s.answer.in > 0) return false;
    const list = LIKES[s.answer.why].filter((k) => k !== s.lastAnswer);
    s.answer = null;
    for (const k of list) if (begin(k)) { s.lastAnswer = k; s.answered = s.clock; s.next = Math.max(s.next, A.quiet); return true; }
    return false;
  }

  // ---------------------------------------------------------------- the storm
  /** It lets go of the cloud it has brewed. */
  function loose() {
    const s = c.s, h = c.spot('player');
    s.storm = { x: s.x, y: s.y, px: s.x, py: s.y, hp: A.hp, t: 0, phase: 'drift', route: c.way(s.x, s.y, h.x, h.y), ri: 0, vx: 0, vy: 0, torn: 0, calm: 0 };
    game.events.emit('rival-come', { x: s.x, y: s.y, prank: 'storm' });
  }
  function stepStorm(dt) {
    const s = c.s, q = s.storm, h = c.spot('player');
    q.px = q.x; q.py = q.y; q.t += dt; q.calm = Math.max(0, q.calm - dt);
    q.vx *= Math.exp(-2.2 * dt); q.vy *= Math.exp(-2.2 * dt);
    let tx = h.x + Math.sin(q.t * 0.7) * 4, ty = h.y - Math.cos(q.t * 0.5) * 4;
    if (q.phase === 'drift') {
      while (q.ri < q.route.length && Math.hypot((q.route[q.ri] % world.w) - q.x, Math.floor(q.route[q.ri] / world.w) - q.y) < 2.5) q.ri++;
      if (q.ri < q.route.length) { tx = (q.route[q.ri] % world.w) + 0.5; ty = Math.floor(q.route[q.ri] / world.w) + 0.5; }
      if (Math.hypot(h.x - q.x, h.y - q.y) < 5) { q.phase = 'rage'; q.t = 0; c.say('bolt'); }
    }
    const d = Math.hypot(tx - q.x, ty - q.y) || 1, v = q.calm > 0 ? 0 : q.phase === 'drift' ? A.drift : 1.6;
    q.x = Math.max(1, Math.min(world.w - 1, q.x + ((tx - q.x) / d * v + q.vx) * dt)); q.y = Math.max(1, Math.min(world.h - 1, q.y + ((ty - q.y) / d * v + q.vy) * dt));
    if (Math.floor(q.t * 0.8) !== Math.floor((q.t - dt) * 0.8)) for (const v2 of c.folk(q.x, q.y, 6).slice(0, 8)) if (!v2.react) c.sim().feel(v2, q.x, q.y, q.phase === 'rage' ? [['cower', 1.6, 'shout']] : [['point', 1.4, 'shouts']], (v2.id % 5) * 0.1);
    if (q.phase !== 'rage') return;
    if (Math.floor(q.t / 2.6) !== Math.floor((q.t - dt) / 2.6)) {
      c.say('squeeze');
      const roofs = world.query({ kind: 'building', x: q.x, y: q.y, r: 6 }).filter((b) => b.owner === 'player' && b.stage === 'done' && b.hp > 0.97 && ['house', 'villa', 'tavern'].includes(b.type));
      if (roofs.length && q.torn < A.tiles) { const b = rng.pick(roofs); q.torn++; b.hp = 0.78; c.say('snap'); c.sparkle(16, DUST, { x: b.x, y: b.y, z: (b.z ?? 0) + 4, up: 110, wide: 90 }); s.dark.push({ x: b.x, y: b.y, r: 3, t: 20 }); }
    }
    if (q.t < A.rages) return;
    push(A.costs.storm, q.x, q.y, 'storm');
    c.puff(18, DUST, { x: q.x, y: q.y, z: world.heightAt(q.x, q.y) + 7, speed: 60 });
    s.storm = null;
  }
  /** The hand, a stone or a miracle goes through the cloud, toward (dx, dy). */
  function buffet(n, dx = 0, dy = 0) {
    const s = c.s, q = s.storm;
    if (!q || q.calm > 0) return;
    const d = Math.hypot(dx, dy) || 1, z = world.heightAt(q.x, q.y) + 8;
    q.hp -= n; q.calm = 0.45; q.vx = (dx / d) * 9; q.vy = (dy / d) * 9;
    c.say('squeeze'); c.puff(12, VIOLET, { x: q.x, y: q.y, z, speed: 80 });
    if (q.hp > 0) return;
    s.storm = null; s.beaten++;
    game.events.emit('rival-beaten', { x: q.x, y: q.y, how: 'blown' });
    c.pay(R.pay.storm, q.x, q.y);
    c.sparkle(24, GOLD, { x: q.x, y: q.y, z, up: 90, wide: 120 });
    game.systems.miracles.show.sky.rainbow(q.x, q.y);
    c.cheer(q.x, q.y, 9, 'player', 14);
  }

  // ---------------------------------------------------------------- those it has won over
  function lure(ids) { c.s.leavers = { ids, t: 0, went: 0 }; game.events.emit('rival-lure', { count: ids.length }); }
  function stay(v, why) {
    const L = c.s.leavers;
    v.leaving = false; v.path = null; v.wait = 0;
    L.ids = L.ids.filter((id) => id !== v.id);
    if (!v.held) c.sim().feel(v, v.x + 1, v.y, [['cheer', 1.8, 'heart']]); else c.sign(v, 'heart', { life: 2 });
    L.kept = (L.kept ?? 0) + 1;
    if (why) c.sparkle(8, GOLD, { x: v.x, y: v.y, z: v.z });
  }
  function stepLeavers(dt) {
    const s = c.s, L = s.leavers, r = c.spot('rival'), S = c.sim();
    L.t += dt;
    for (const id of [...L.ids]) {
      const v = world.get(id);
      if (!v || !(v.hp > 0) || v.dying > 0 || v.owner !== 'player') { L.ids = L.ids.filter((i) => i !== id); continue; }
      if (v.held) { stay(v, true); continue; }
      if (v.airborne || v.react || v.flee > 0) continue;
      if (Math.hypot(v.x - r.x, v.y - r.y) < 8) {
        v.leaving = false; v.owner = 'rival'; v.home = null; v.mate = null; v.byHand = false;
        S.feel(v, r.x, r.y, [['cheer', 1.6, 'heart']]);
        L.ids = L.ids.filter((i) => i !== id); L.went++;
        L.x = v.x; L.y = v.y;
        continue;
      }
      if (!v.path && !S.send(v, S.village('rival').gate ?? c.tile(...Object.values(c.ashore(r.x, r.y))))) stay(v, false);
      else if (Math.floor((L.t + id) / 2.4) !== Math.floor((L.t + id - dt) / 2.4)) c.sign(v, 'heart', { life: 1 });
    }
    if (L.ids.length) return;
    s.leavers = null;
    if (L.went) push(A.costs.each * L.went, L.x, L.y, 'left', L.went);
    else if (L.kept) { game.events.emit('rival-beaten', { x: c.spot('player').x, y: c.spot('player').y, how: 'kept' }); c.pay(R.pay.kept, c.spot('player').x, c.spot('player').y); }
  }
  /** A better present, at (x, y): the walkers in sight of it turn round. */
  function outGift(x, y, r) {
    const L = c.s.leavers, h = c.spot('player');
    if (!L) return;
    const home = Math.hypot(h.x - x, h.y - y) < 12; // or anything handsome at home: word gets about
    for (const id of [...L.ids]) { const v = world.get(id); if (v && (home || Math.hypot(v.x - x, v.y - y) < r)) stay(v, true); }
  }

  return {
    provoke, due, any, loose, buffet, lure, outGift, push,
    update(dt) {
      const s = c.s;
      if (s.answer) s.answer.in -= dt;
      if (s.storm) stepStorm(dt);
      if (s.leavers) stepLeavers(dt);
    },
    /** Its village is won: whatever was under way is over. */
    clear() { const s = c.s; s.answer = s.storm = null; for (const id of s.leavers?.ids ?? []) { const v = world.get(id); if (v) v.leaving = false; } s.leavers = null; },
  };
}
