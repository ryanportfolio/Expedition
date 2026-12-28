// What the other god gets up to in the player's town. Each prank takes one thing or makes one mess, gives
// the player several seconds to answer, and leaves nothing broken for long.
//
//   hello   it only looks round, shows off its ring and goes: how the player meets it
//   sack    lifts a sack of grain out of a store        tile    a tile off the newest roof
//   sheep   a sheep from the meadow, kicking            tempt   leads somebody off with a cake, then snatches them
//   cloud   wrings a rain cloud out over the houses     dark    snaps out the lamps, by night
//   frogs   drops frogs at the tavern                   bolt    a small lightning, for one of the player's
//   basket  an answer (answer.js): a hamper for some neighbours, who then move in with it
//   dare    an answer: a rope held out by the bridge, and a tug of war for whoever takes it
//   flame   the first of its great moves (great.js): the fire off the player's temple
//   gift    near the end: a flower and a purse at the temple, on its knees
//
// PRANKS[id] = { from: how bold it has to be, when(): the target or null, start(p), step(p, dt) }. A
// target is { x, y, ... } of plain data and ids, and becomes `s.prank`.
import { RIVAL as R } from './tuning.js';
import { getSprite } from '../art/registry.js';
import { isDark } from '../village/day.js';
import { GOLD, VIOLET, WATER, DUST } from './colors.js';

const LEAD = 4.5; // tiles of rope from its fingers to the flag

export function createPranks(c) {
  const { game, world, rng } = c;
  const mine = (type) => world.query({ kind: 'building' }).filter((b) => b.owner === 'player' && (b.home ?? 'player') === 'player' && b.stage === 'done' && b.hp > 0.5 && !(b.burning > 0) && (!type || type.includes(b.type)));
  const front = (b, more) => ({ x: b.x + (b.fw ?? 1) / 2 + 0.6, y: b.y + (b.fh ?? 1) / 2 + 0.6, of: b.id, ...more });
  const night = () => isDark(c.sim().day);
  const home = () => c.spot('player');
  const phase = (p, n) => { p.phase = n; p.t = 0; };
  /** Near the end its heart is not in it: it stops, looks at what it is doing, and puts it back. */
  const sorry = () => c.s.tamed && c.belief() > R.softFrom && rng.next() < (c.belief() - R.softFrom) * 2.2;
  /** Hovers at (x, y), h up. True once there. */
  function hover(x, y, h, dt, speed = R.fly) { const s = c.s; s.th = h; return c.to(x, y, speed, dt) < 0.35 && Math.abs(s.h - h) < 0.5; }

  // ---------------------------------------------------------------- the tug of war
  /** Some of the player's people come running to watch. */
  function crowd() {
    const p = c.s.prank, S = c.sim(), h = home();
    if (p.fans) return;
    p.fans = c.folk(h.x, h.y, 22).filter((v) => v.job !== 'child' && !v.byHand && !v.task && !v.leaving && v.job !== 'worshipper').sort((a, b) => c.dist(a, p.mx, p.my) - c.dist(b, p.mx, p.my) || a.id - b.id).slice(0, 7).map((v) => v.id);
    p.fans.forEach((id, i) => { const v = world.get(id), k = i % 2 ? 1 : -1, d = 2 + (i >> 1) * 0.9, at = c.ashore(p.mx + p.dx * (4 + i * 0.4) - p.dy * k * d, p.my + p.dy * (4 + i * 0.4) + p.dx * k * d); v.path = null; v.work = null; S.send(v, c.tile(at.x, at.y)); });
  }
  const fans = (p, steps) => { for (const id of p.fans ?? []) { const v = world.get(id); if (v && c.free(v) && !v.react && !v.path) c.sim().feel(v, c.s.x, c.s.y, steps, (id % 4) * 0.12); } };
  /** The rope with a flag on it, and marks on the ground: whoever has the flag over theirs has won. The hand
   * pulls as hard as it is far from the flag; pulling hard while the glove heaves frays the rope. */
  function dare(p, dt) {
    const s = c.s, Q = R.rope;
    p.t += dt; p.all += dt; s.hold = null;
    let e = s.rope === null ? null : world.get(s.rope);
    const at = (a) => p.t >= a && p.t - dt < a;
    const stand = () => { c.to(p.mx + p.dx * (p.f * Q.reach - LEAD), p.my + p.dy * (p.f * Q.reach - LEAD), 9, dt); c.look(s.x + p.dx * 3, s.y + p.dy * 3); };
    if (p.phase === 2) { // it won: a bow, a kiss for the crowd, and off with the rope
      c.halt(dt); s.th = 0; s.pose = p.t < 1.5 ? 'kneel' : 'wave';
      if (at(0.05)) { c.say('bow'); c.yield(R.answer.costs.dare, s.x, s.y, 'dare'); c.sparkle(24, GOLD, { up: 110, wide: 110 }); fans(p, [['cower', 1.2, 'shout'], ['angry', 1.4, 'anger']]); }
      if (at(1.6)) { s.th = 1.2; c.say('laugh'); }
      if (p.t > 3) c.end();
      return;
    }
    if (p.phase === 3) { // the rope broke: it sits there, then it ties a knot in it
      s.pose = p.t < 1.3 ? 'limp' : 'pinch'; s.th = p.t < 1.3 ? 0 : 1; if (p.t < 0.4) c.to(s.x - p.dx * 2, s.y - p.dy * 2, 6, dt); else stand();
      if (at(1.3)) c.say('grumble');
      if (p.t < 2.6) return;
      p.f = Math.min(p.f, 0) * 0.5; p.strain = 0; p.begun = 0; p.all = 0; phase(p, 0);
      return;
    }
    if (!e) {
      const g = c.ashore(p.mx + p.dx * (p.f * Q.reach + 1.6), p.my + p.dy * (p.f * Q.reach + 1.6));
      e = c.spawn('relic', g.x, g.y, { part: 'rope', firm: true, sprite: getSprite('rival-loot', { what: 'rope' }), heft: 0.2 }); s.rope = e.id; c.say('laugh');
    }
    if (p.phase === 0) { // the rope lies there; it beckons
      p.power = 0; p.heave = false; p.strain = Math.max(0, p.strain - Q.mends * dt);
      if (e.held) { phase(p, 1); if (!p.begun) p.begun = 0.001; c.say('tug'); return; }
      stand();
      if (Math.floor(p.t * 1.3) !== Math.floor((p.t - dt) * 1.3)) c.sparkle(3, GOLD, { x: e.x, y: e.y, z: e.z, up: 34, wide: 24 });
      if (p.begun) { // the player let go: hand over hand it takes the rope in
        s.pose = 'pinch'; s.th = 1.4;
        if (p.t > 0.8) { p.f -= 0.1 * dt; if (!e.airborne) world.move(e, e.x - p.dx * 0.3 * dt, e.y - p.dy * 0.3 * dt, world.heightAt(e.x, e.y)); }
        if (Math.floor(p.t * 1.5) !== Math.floor((p.t - dt) * 1.5)) c.say('tug');
        if (p.f <= -1) { reel(); phase(p, 2); }
        return;
      }
      s.pose = p.t % 5 < 2.4 ? 'wag' : p.t % 5 < 4 ? 'wave' : 'pinch'; s.th = 1;
      if (p.all > R.answer.waits) { reel(); c.say('laugh'); c.end(); } // nobody dares; that is an answer too
      return;
    }
    if (!e.held) { phase(p, 0); return; }
    p.begun += dt;
    const beat = p.t % Q.beat, len = Math.hypot(e.x - s.x, e.y - s.y) || 1, away = ((e.x - s.x) * p.dx + (e.y - s.y) * p.dy) / len, fresh = Math.max(0.15, 1 - p.begun / Q.tires);
    p.heave = beat < Q.heaves;
    p.power = Math.max(0, Math.min(1, (len - LEAD - Q.slack) / Q.full)) * (away > 0.3 ? 1 : 0.4);
    p.f += (p.power * Q.pull - (p.heave ? Q.heave : Q.lean) * fresh) * dt;
    p.strain = Math.max(0, p.strain + (p.heave && p.power > 0.45 ? ((p.power - 0.45) / 0.55) * Q.frays * 1.4 : -Q.mends * (p.power < 0.45 ? 1.6 : 1)) * dt);
    s.pose = 'pinch'; s.tilt = (p.heave ? -0.5 : -0.15) * s.face; s.th = 1.2 + (p.heave ? 0 : 0.6);
    stand();
    if (Math.floor(p.t * 5) !== Math.floor((p.t - dt) * 5)) {
      c.sparkle(2, WATER, { up: 50, wide: 40, v: 30 }); if (p.heave) c.puff(2, DUST, { speed: 24 });
      if (Math.floor(p.t * 2.5) !== Math.floor((p.t - dt) * 2.5)) c.say(p.strain > 0.45 ? 'creak' : 'tug');
      if (p.strain > 0.45) c.sparkle(2, GOLD, { x: e.x, y: e.y, z: e.z + 0.8, up: 40, wide: 50 });
    }
    fans(p, [['cheer', 1.2, 'note']]);
    if (p.f >= 1) { // over the river it goes
      const wet = c.water(p.mx - p.dx * 2, p.my - p.dy * 2, 26) ?? { x: s.x + p.dx * 9, y: s.y + p.dy * 9 };
      reel(); fans(p, [['cheer', 2.4, 'heart']]);
      c.beat('dare', p.dx, p.dy, 1.7);
      c.fling(wet.x, wet.y, 17);
      game.events.emit('rival-great', { what: 'dare', how: 'won', x: p.mx, y: p.my });
      c.sparkle(34, GOLD, { x: p.mx, y: p.my, z: world.heightAt(p.mx, p.my) + 2, up: 140, wide: 140 });
      game.systems.miracles.show.sky.rainbow(p.mx, p.my);
      return;
    }
    if (p.f <= -1) { reel(); phase(p, 2); return; }
    if (p.strain < 1) return;
    p.snaps++; c.say('snap'); c.puff(10, DUST, { x: e.x, y: e.y, z: e.z }); c.sparkle(16, GOLD, { x: e.x, y: e.y, z: e.z, up: 90, wide: 110 });
    if (game.motion.enabled) game.motion.shake(1.6, e.x, e.y, e.z);
    reel(); phase(p, p.snaps > 1 ? 2 : 3); if (p.phase === 3) c.say('bonk');
  }

  /** Up over building p.of, down with two fingers, up with what comes out. `lift()` makes the thing. */
  function pinch(p, dt, up, lift) {
    const s = c.s, b = world.get(p.of);
    if (!b || !(b.hp > 0)) { c.end(); return; }
    p.t += dt;
    if (p.phase === 0) { s.pose = 'hover'; if (hover(b.x, b.y, up + 2, dt) || p.t > 3) phase(p, 1); return; }
    if (p.phase === 1) { // it cracks its knuckles first
      s.pose = 'snap'; c.halt(dt);
      if (p.t > 1.1) phase(p, 2);
      return;
    }
    if (p.phase === 2) {
      s.pose = 'pinch'; s.th = up; c.halt(dt);
      s.tilt = Math.sin(p.t * 26) * 0.12; // it is stuck; it is not; it is
      if (p.t < 1.5) return;
      const e = lift(b);
      if (!e) { c.end(); return; }
      c.take(e.e, e.kind); c.say('laugh'); phase(p, 3);
      return;
    }
    s.pose = 'pinch'; s.th = up + 1.5; c.halt(dt);
    if (p.t > 0.9 && p.phase === 3) { if (sorry()) phase(p, 4); else c.leave(); return; }
    if (p.phase === 4) regret(p, dt);
  }
  function regret(p, dt) {
    const s = c.s;
    c.halt(dt); s.th = 1; s.pose = p.t < 1.2 ? 'pinch' : 'wave';
    if (p.t < 2 && p.t + dt >= 2) { const e = c.drop(); if (e) back(e, s.lootKind); s.lootKind = null; c.say('grumble'); }
    if (p.t > 3.2) c.end();
  }

  const PRANKS = {
    hello: {
      from: 9,
      when() { // where the player is looking, if that is on dry land
        const h = home(), d = game.display, at = d.w > 0 ? game.input.toWorld(d.w >> 1, Math.round(d.h * 0.58)) : null;
        const g = at && (world.tile(Math.floor(at.x), Math.floor(at.y))?.ground ?? 0) >= 2 ? c.plain(at.x, at.y) : c.plain(h.x + 4.5, h.y + 3);
        return { x: g.x, y: g.y };
      },
      step(p, dt) {
        const s = c.s, h = home();
        p.t += dt; c.halt(dt);
        const at = (a) => p.t >= a && p.t - dt < a;
        if (p.t < 1) { s.pose = 'walk'; s.th = 0; c.look(h.x, h.y); } else if (p.t < 3.6) { // the ring, please note the ring
          s.pose = 'wave'; s.th = 1.2;
          if (at(1)) c.say('laugh');
          if (at(1.8) || at(2.6)) c.sparkle(7, GOLD, { z: s.z + 5 });
        } else if (p.t < 6) { s.pose = 'wag'; s.th = 1; if (at(3.6)) c.say('grumble'); } else c.end();
      },
    },
    sack: {
      from: 0,
      when() { const b = mine(['store']).filter((o) => o.grain >= 50); return b.length ? front(rng.pick(b)) : null; },
      step: (p, dt) => pinch(p, dt, 2.6, (b) => {
        const n = Math.floor(Math.min(R.sack, b.grain * 0.4));
        if (n < 1) return null;
        b.grain -= n;
        c.puff(6, DUST);
        return { e: c.spawn('grain', b.x, b.y, { amount: n, sprite: getSprite('grain') }), kind: 'sack' };
      }),
    },
    tile: {
      from: 0.05,
      when() { const b = mine(['house', 'villa', 'tavern']).filter((o) => o.hp > 0.97).sort((a, q) => q.id - a.id)[0]; return b ? front(b) : null; },
      step: (p, dt) => pinch(p, dt, 5, (b) => {
        b.hp = Math.min(b.hp, 0.78);
        c.sparkle(12, DUST, { up: 80, wide: 60 });
        c.say('snap');
        return { e: c.spawn('relic', b.x, b.y, { part: 'tile', of: b.id, sprite: getSprite('rival-loot', { what: 'tile' }), heft: 0.1 }), kind: 'tile' };
      }),
    },
    sheep: {
      from: 0.12,
      when() { const h = home(), m = (world.landmarks ?? []).filter((o) => o.kind === 'sheep' && Math.hypot(o.x - h.x, o.y - h.y) < 42).sort((a, b) => c.dist(a, h.x, h.y) - c.dist(b, h.x, h.y))[0]; return m ? { x: m.x + 0.5, y: m.y + 0.5, mx: m.x, my: m.y } : null; },
      step(p, dt) {
        const s = c.s;
        p.t += dt; s.pose = 'pinch';
        if (p.phase === 0) { if (hover(p.mx, p.my, 1.4, dt) || p.t > 2.5) phase(p, 1); return; }
        if (p.phase === 1) {
          c.halt(dt); s.th = 0.6;
          if (p.t < 0.8) return;
          c.take(c.spawn('beast', s.x, s.y, { part: 'sheep', sprite: getSprite('tale-sheep', {}), heft: 0.4 }), 'sheep');
          c.say('baa'); c.puff(6, DUST);
          const h = home(); // the way home goes through the town: it wants to be seen with it
          c.plan(h.x + 3, h.y + 3);
          phase(p, 2);
          return;
        }
        s.th = 2; s.burden = R.loadedFor;
        const h = home(), left = c.along(h.x + 3, h.y + 3, 4.4, dt);
        if (Math.floor(p.t * 0.45) !== Math.floor((p.t - dt) * 0.45)) c.say('baa');
        if (left < 2 || p.t > 25) { if (sorry()) { c.scare('sorry'); return; } c.leave(); }
      },
    },
    tempt: {
      from: 0.2,
      when() {
        if (night()) return null;
        const h = home(), list = c.folk(h.x, h.y, 16).filter((v) => v.job !== 'child' && !v.byHand && !v.task && !v.carry && v.job !== 'worshipper');
        if (list.length < 6) return null;
        const v = rng.pick(list);
        return { x: v.x + 1.6, y: v.y + 1.6, v: v.id };
      },
      follow(p) { const v = world.get(p.v); if (v) { p.x = v.x + 1.4; p.y = v.y + 1.4; } },
      step(p, dt) {
        const s = c.s, v = world.get(p.v), S = c.sim(), h = home();
        p.t += dt; s.pose = 'pinch'; s.hold = 'cake';
        if (!v || !(v.hp > 0) || v.dying > 0 || v.migrant || v.inside || v.flee > 0) { c.end(); return; }
        if (v.held) { c.scare('scare'); return; } // the player has them
        if (p.phase === 0) { // under their nose
          hover(v.x + 1, v.y + 1, 1.6 + Math.sin(p.t * 5) * 0.25, dt); c.look(v.x, v.y);
          v.path = null; v.wait = Math.max(v.wait, 0.5);
          if (p.t - dt <= 0) { v.work = null; S.feel(v, s.x, s.y, [['point', 0.9, 'wonder'], ['cheer', 1.1, 'heart']]); }
          if (p.t > 2) {
            const r = c.spot('rival'), all = S.paths.find(c.tile(v.x, v.y), S.village('rival').gate ?? c.tile(c.ashore(r.x, r.y).x, c.ashore(r.x, r.y).y));
            if (!all?.length) { c.end(); return; }
            const out = all.findIndex((i) => Math.hypot((i % world.w) - h.x, Math.floor(i / world.w) - h.y) > R.lure);
            p.goal = all[out < 0 ? all.length - 1 : out];
            phase(p, 1);
          }
          return;
        }
        if (p.phase === 1) { // step by step, the cake always just out of reach
          if (!v.path && !v.react && !S.send(v, p.goal) ) { c.end(); return; }
          const at = c.tile(v.x, v.y) === p.goal || Math.hypot(v.x - h.x, v.y - h.y) > R.lure || p.t > 26;
          const i = v.path?.[Math.min(v.path.length - 1, v.pi + 2)] ?? p.goal;
          s.th = 1.5 + Math.sin(p.t * 6) * 0.3;
          c.to((i % world.w) + 0.5, Math.floor(i / world.w) + 0.5, 3, dt); c.look(v.x, v.y);
          if (Math.floor(p.t / 1.6) !== Math.floor((p.t - dt) / 1.6)) c.sign(v, 'heart', { life: 1.1 });
          if (!at) return;
          if (sorry()) { s.hold = null; S.feel(v, s.x, s.y, [['cheer', 1.6, 'heart']]); c.end(); return; } // here, have the cake
          phase(p, 2);
          return;
        }
        v.path = null; v.wait = Math.max(v.wait, 0.4);
        s.hold = null;
        if (hover(v.x, v.y, 1.2, dt, 9) || p.t > 1.2) { c.take(v, 'person'); s.burden = R.loadedFor + 2; c.say('help'); c.puff(6, DUST); c.leave(); }
      },
    },
    cloud: {
      from: 0.1,
      when() { const b = mine(['house', 'villa']); return b.length ? front(rng.pick(b)) : null; },
      step(p, dt) {
        const s = c.s, b = world.get(p.of);
        p.t += dt;
        if (!b) { c.end(); return; }
        if (p.phase === 0) { s.pose = 'pinch'; s.hold = 'cloud'; if (hover(b.x + 1.2, b.y + 1.2, 7, dt) && p.t > 1.6) { phase(p, 1); c.say('squeeze'); } return; }
        if (sorry() && p.phase === 1 && p.t - dt <= 0) { s.hold = null; c.end(); return; }
        s.pose = 'fist'; s.cloud = 1; s.th = 7;
        c.to(b.x + 1.2 + Math.sin(p.t * 0.9) * 2, b.y + 1.2 - Math.sin(p.t * 0.9) * 2, 3, dt);
        if (Math.floor(p.t * 1.4) !== Math.floor((p.t - dt) * 1.4)) {
          c.say('squeeze');
          for (const v of c.folk(s.x, s.y, 3.4).slice(0, 5)) if (!v.react) c.sim().feel(v, s.x, s.y, [['angry', 1.4, 'anger']], (v.id % 4) * 0.1);
        }
        if (p.t > R.cloud) { s.cloud = 0; s.hold = null; c.say('laugh'); c.end(); }
      },
    },
    dark: {
      from: 0.1,
      when() {
        if (!night()) return null;
        const h = home(), list = mine(['house', 'villa', 'tavern']).sort((a, b) => c.dist(a, h.x, h.y) - c.dist(b, h.x, h.y));
        if (list.length < 3) return null;
        const a = list[rng.int(Math.min(4, list.length))], near = list.sort((p, q) => c.dist(p, a.x, a.y) - c.dist(q, a.x, a.y)).slice(0, 4);
        return front(a, { ids: near.map((b) => b.id), i: 0 });
      },
      step(p, dt) {
        const s = c.s, b = world.get(p.ids[p.i]);
        p.t += dt;
        if (p.i >= p.ids.length) { s.pose = 'wave'; c.halt(dt); if (p.t > 1.4) { c.say('laugh'); c.end(); } return; }
        if (!b) { p.i++; p.t = 0; return; }
        const there = hover(b.x + 1.5, b.y + 1.5, 3.4, dt, 5.5);
        if (p.phase === 0) { s.pose = 'hover'; if (there) phase(p, 1); return; }
        s.pose = 'snap';
        if (p.t > 1.1 && !p.done) { p.done = true; s.dark.push({ x: b.x, y: b.y, r: 2.6, t: R.dark }); c.say('snap'); c.puff(5, DUST, { x: b.x, y: b.y, z: (b.z ?? 0) + 2, speed: 20 }); }
        if (p.t > 1.7) { p.done = false; p.i++; phase(p, 0); }
      },
    },
    frogs: {
      from: 0.25,
      when() { const b = mine(['tavern'])[0] ?? mine(['garden'])[0]; return b ? front(b) : null; },
      step(p, dt) {
        const s = c.s, b = world.get(p.of);
        p.t += dt;
        if (!b) { c.end(); return; }
        s.pose = 'pinch'; s.hold = 'frog';
        if (p.phase === 0) { if ((hover(b.x + 1, b.y + 1, 6, dt) && p.t > 1.4) || p.t > 4) phase(p, 1); return; }
        if (sorry() && p.phase === 1 && p.t - dt <= 0) { s.hold = null; c.end(); return; }
        c.halt(dt);
        const n = Math.floor(p.t / 0.45);
        if (n !== Math.floor((p.t - dt) / 0.45) && n <= R.frogs) {
          const a = rng.next() * 6.283, at = c.ashore(b.x + 1.6 + Math.cos(a), b.y + 1.6 + Math.sin(a)), e = c.spawn('beast', at.x, at.y, { part: 'frog', sprite: getSprite('rival-loot', { what: 'frog' }), heft: 0 });
          world.move(e, at.x, at.y, s.z - 1);
          c.stray(e, { what: 'frog', drop: -2 });
          c.say('frog');
          for (const v of c.folk(at.x, at.y, 3).slice(0, 4)) if (!v.react) c.sim().feel(v, at.x, at.y, [['cower', 1, 'shout'], ['angry', 1.2, 'anger']], (v.id % 4) * 0.1);
        }
        if (p.t > 0.45 * R.frogs + 1.2) { s.hold = null; c.say('laugh'); c.end(); }
      },
    },
    bolt: {
      from: 9,
      when() {
        const h = home(), t = world.query({ kind: 'tree', x: h.x, y: h.y, r: 15 }).filter((o) => (o.growth ?? 1) >= 1 && !o.struck && !o.held).sort((a, b) => c.dist(a, h.x, h.y) - c.dist(b, h.x, h.y));
        const o = t.length ? t[rng.int(Math.min(6, t.length))] : null;
        return o ? { x: o.x + 1.4, y: o.y + 1.4, of: o.id, bx: o.x, by: o.y } : null;
      },
      step(p, dt) {
        const s = c.s;
        p.t += dt;
        if (p.phase === 0) { s.pose = 'fist'; if (hover(p.bx + 1.4, p.by + 1.4, 6, dt) || p.t > 3) { phase(p, 1); c.say('grumble'); } return; }
        if (p.phase === 1) { // it winds up, and everybody can see what for
          s.pose = 'fist'; s.spark = Math.min(1, p.t / R.charge); s.th = 7;
          s.tilt = Math.sin(p.t * 24) * 0.05 * s.spark; c.halt(dt);
          for (const v of c.folk(p.bx, p.by, 3)) if (!v.react) c.sim().feel(v, p.bx, p.by, [['point', 0.4, 'shout'], ['run', 0]]);
          if (p.t < R.charge) return;
          s.spark = 0; s.zap = { x: p.bx, y: p.by, t: 0.28 };
          const e = world.get(p.of);
          if (e && !e.held) { if (e.sprite) game.systems.miracles.show.splitTree(e); e.hp = Math.min(e.hp ?? 1, 0.7); }
          c.sparkle(20, VIOLET, { x: p.bx, y: p.by, z: world.heightAt(p.bx, p.by), up: 110, wide: 80 });
          if (game.motion.enabled) game.motion.shake(1.8, p.bx, p.by, world.heightAt(p.bx, p.by));
          s.sting = 0; c.say('bolt');
          phase(p, 2);
          return;
        }
        s.pose = 'wag'; s.th = 3; c.halt(dt);
        if (p.t > 1.6) { c.say('laugh'); c.end(); }
      },
    },
    basket: {
      from: 9,
      when() {
        const h = home(), list = c.folk(h.x, h.y, 18).filter((v) => v.job !== 'child' && !v.byHand && !v.task && !v.leaving);
        if (list.length < 8) return null;
        const v = rng.pick(list), g = c.plain(v.x + 1, v.y + 1);
        return { x: g.x, y: g.y };
      },
      step(p, dt) {
        const s = c.s, S = c.sim();
        p.t += dt;
        if (p.phase === 0) { // look what I have here
          s.pose = 'pinch'; s.hold = 'basket'; s.th = 1; c.halt(dt);
          if (p.t < 1.6) return;
          s.hold = null;
          const at = c.ashore(s.x + 0.8, s.y + 0.8), e = c.spawn('relic', at.x, at.y, { part: 'basket', sprite: getSprite('rival-basket'), heft: 0.3 });
          s.basket = e.id; c.say('bow'); c.sparkle(12, GOLD, { x: e.x, y: e.y, z: e.z });
          p.ids = c.folk(e.x, e.y, 12).filter((v) => v.job !== 'child' && !v.byHand && !v.task).sort((a, b) => c.dist(a, e.x, e.y) - c.dist(b, e.x, e.y) || a.id - b.id).slice(0, 3).map((v) => v.id);
          for (const id of p.ids) { const v = world.get(id); S.wake(v, 90); S.feel(v, e.x, e.y, [['point', 0.6, 'wonder'], ['cheer', 0.8, 'heart']]); }
          phase(p, 1);
          return;
        }
        const e = s.basket === null ? null : world.get(s.basket);
        if (p.phase === 1) { // they come and look
          if (!e || e.held || e.airborne) { c.scare('scare'); return; } // the player has the hamper
          s.pose = p.t < 2.6 ? 'wave' : 'pat'; s.th = 1.6; c.halt(dt); c.look(e.x, e.y);
          for (const id of p.ids) { const v = world.get(id); if (v && c.free(v) && !v.react && !v.path && c.dist(v, e.x, e.y) > 1.8) S.send(v, c.tile(c.ashore(e.x + (id % 3) - 1, e.y + 0.6).x, c.ashore(e.x + (id % 3) - 1, e.y + 0.6).y)); }
          if (p.t < 6.5) return;
          const ids = p.ids.filter((id) => { const v = world.get(id); return v && c.free(v); });
          world.remove(e.id); s.basket = null; c.pile('grain', 30, e.x, e.y);
          if (ids.length) { // sold: they pack and go
            for (const id of ids) { const v = world.get(id); v.leaving = true; v.path = null; v.work = null; S.feel(v, s.x, s.y, [['cheer', 1.1, 'heart'], ['wave', 0.9, null]], (id % 3) * 0.4); }
            c.lure(ids); c.say('laugh');
          }
          phase(p, 2);
          return;
        }
        s.pose = 'wave'; s.th = 1.6; c.halt(dt);
        if (p.t > 1.6) c.end();
      },
    },
    dare: {
      from: 9,
      when() {
        const h = home(), r = c.spot('rival'), way = c.way(h.x, h.y, r.x, r.y);
        if (way.length < 30) return null;
        // by the bridge when there is one on the way, else a stretch down the road
        let k = way.findIndex((i, n) => n > 9 && n < 46 && world.ground[i] === 6);
        if (k < 0) k = 20; else while (world.ground[way[k + 1]] === 6 && k < way.length - 2) k++;
        const i = way[Math.min(way.length - 1, k + 2)], b = way[Math.max(0, k - 2)];
        const x = (i % world.w) + 0.5, y = Math.floor(i / world.w) + 0.5, dx = (b % world.w) + 0.5 - x, dy = Math.floor(b / world.w) + 0.5 - y, d = Math.hypot(dx, dy) || 1;
        return { x, y, mx: x + (dx / d) * LEAD, my: y + (dy / d) * LEAD, dx: dx / d, dy: dy / d, f: 0, strain: 0, power: 0, heave: false, begun: 0, snaps: 0, all: 0 };
      },
      follow() { crowd(); },
      step: (p, dt) => dare(p, dt),
    },
    flame: {
      from: 9,
      when() { const t = c.sim().village('player')?.temple; return t && !c.s.out ? front(t) : null; },
      step(p, dt) {
        const s = c.s;
        if (p.phase === 0 && p.t === 0) { c.say('laugh'); p.seen = 0; }
        pinch(p, dt, 5.2, () => { const e = c.steal(); return e && { e, kind: 'flame' }; });
        if (p.phase < 3 && (p.seen = (p.seen ?? 0) + dt) > 1.1) { p.seen = 0; for (const v of c.folk(p.x, p.y, 9).slice(0, 12)) if (!v.react) c.sim().feel(v, s.x, s.y, [['point', 1.2, 'shouts']], (v.id % 5) * 0.1); }
      },
    },
    gift: {
      from: 9,
      when() { const t = c.sim().village('player').temple; return t ? c.plain(t.x + 3, t.y + 3) : null; },
      step(p, dt) {
        const s = c.s;
        p.t += dt; c.halt(dt); s.th = 0;
        if (p.phase === 0) { s.pose = p.t < 1.4 ? 'pinch' : 'kneel'; s.hold = p.t < 1.4 ? 'flower' : null; if (p.t < 1.4) s.th = 0.6; if (p.t > 1.4) { phase(p, 1); c.say('bow'); const at = c.ashore(s.x + 0.9, s.y); c.pile('grain', R.purse * 2, at.x, at.y); c.sparkle(12, GOLD); c.cheer(s.x, s.y, 9, 'player', 14); } return; }
        s.pose = p.t < 3.4 ? 'kneel' : 'wave'; if (p.t >= 3.4) s.th = 1;
        if (p.t > 4.8) c.end();
      },
    },
  };

  // ---------------------------------------------------------------- what becomes of things
  /** Something it took is on the loose again. */
  function back(e, kind) {
    if (kind === 'flame' && c.s.flame) Object.assign(c.s.flame, { at: 'loose', t: 0, handled: false });
    if (kind === 'sheep') c.stray(e, { what: 'sheep' });
    if (kind === 'tile') c.stray(e, { what: 'tile' });
  }
  /** It got home with e. */
  function keep(e, kind) {
    if (kind === 'flame') { c.keepFlame(e); return; }
    if (kind === 'person') {
      const at = c.ashore(c.s.x, c.s.y);
      e.taken = false; e.airborne = false; e.owner = 'rival'; e.home = null; e.mate = null; e.byHand = false;
      world.move(e, at.x, at.y, world.heightAt(at.x, at.y));
      c.sim().feel(e, c.s.x, c.s.y, [['dizzy', 1.4, 'spark'], ['cheer', 1.4, 'note']]);
      return;
    }
    if (kind === 'sack') { const b = world.query({ kind: 'building' }).find((o) => o.owner === 'rival' && o.type === 'store' && o.stage === 'done'); if (b) b.grain += e.amount ?? 0; }
    world.remove(e.id);
  }
  /** One tick of a stray; true when it has gone where it belongs. */
  function stray(e, o, dt) {
    const g = world.heightAt(e.x, e.y);
    if (e.z > g + 0.05) { world.move(e, e.x, e.y, Math.max(g, e.z + (o.drop = (o.drop ?? 0) - 26 * dt) * dt)); if (e.z <= g + 0.05) o.drop = 0; return false; }
    if (o.what === 'basket') { world.remove(e.id); c.pile('grain', 60, e.x, e.y); return true; } // set down again: help yourselves
    if (o.what === 'tile') { // it hops back onto its roof when the player brings it near, or builders fetch it
      const b = world.get(e.of);
      if (!b || !(b.hp > 0)) return true;
      const near = Math.hypot(b.x - e.x, b.y - e.y) < 3.2;
      if (!near && o.t < 6) return false;
      b.hp = 1; b.worn = 0;
      c.sparkle(10, GOLD, { x: b.x, y: b.y, z: (b.z ?? 0) + 4 });
      if (near) c.cheer(b.x, b.y, 5, 'player', 5);
      return true;
    }
    if (o.what === 'sheep') { // straight back to the others
      const m = (world.landmarks ?? []).filter((q) => q.kind === 'sheep').sort((a, b) => c.dist(a, e.x, e.y) - c.dist(b, e.x, e.y))[0];
      if (!m) return o.t > 8;
      const dx = m.x - e.x, dy = m.y - e.y, d = Math.hypot(dx, dy) || 1, k = 2.4 * dt;
      world.move(e, e.x + (dx / d) * k, e.y + (dy / d) * k, world.heightAt(e.x + (dx / d) * k, e.y + (dy / d) * k));
      e.sprite = getSprite('tale-sheep', { pose: 'walk', frame: Math.floor(o.t * 6) & 1, facing: dx - dy >= 0 ? 'se' : 'sw' });
      return d < 1.5 || o.t > 40;
    }
    // frogs: hop, sit, hop
    if (o.hop > 0) {
      o.hop -= dt;
      const k = Math.max(0, o.hop), x = e.x + o.hx * dt, y = e.y + o.hy * dt, ok = c.sim().paths.walkable(Math.floor(x), Math.floor(y));
      const px = ok ? x : e.x, py = ok ? y : e.y;
      o.lift = k > 0 ? Math.sin((1 - k / 0.4) * Math.PI) * 0.045 : 0;
      world.move(e, px, py, world.heightAt(px, py) + o.lift);
      return false;
    }
    if (o.t > R.frogTime) { c.puff(4, WATER, { x: e.x, y: e.y, z: g, speed: 16 }); return true; }
    if (rng.next() < dt * 1.3) { const a = rng.next() * 6.283; o.hop = 0.4; o.hx = Math.cos(a) * 2.2; o.hy = Math.sin(a) * 2.2; if (rng.next() < 0.3) game.events.emit('rival-act', { x: e.x, y: e.y, what: 'frog' }); }
    return false;
  }

  /** The rope is pulled in. */
  function reel() {
    const s = c.s, e = s.rope === null ? null : world.get(s.rope), hand = game.systems.hand;
    s.rope = null;
    if (!e) return;
    if (e.held && hand.state.held.includes(e.id)) hand.shake();
    world.remove(e.id);
  }
  /** Beaten in the middle of it: what it had begun is undone. */
  function undo() {
    const s = c.s;
    s.hold = null;
    reel();
    if (s.basket !== null) { const e = world.get(s.basket); s.basket = null; if (e && !e.held) { world.remove(e.id); c.pile('grain', 60, e.x, e.y); } else if (e) c.stray(e, { what: 'basket' }); }
    if (s.prank?.id === 'dark' || s.dark.length) { for (const d of s.dark) c.sparkle(5, GOLD, { x: d.x, y: d.y, z: world.heightAt(d.x, d.y) + 2 }); s.dark = []; }
    const v = s.prank?.v !== undefined ? world.get(s.prank.v) : null;
    if (v && c.free(v)) { v.path = null; c.sim().feel(v, s.x, s.y, [['dizzy', 1, 'spark'], ['cheer', 1.4, 'heart']]); }
  }

  /** The next prank: the one asked for, else one it is bold enough for and has not just done. */
  function choose(id, bold) {
    const s = c.s, make = (k) => { const t = PRANKS[k]?.when(); return t ? { ...t, id: k, phase: 0, t: 0 } : null; };
    if (id) return make(id);
    if (!s.greeted) return make('hello');
    if (c.s.tamed && c.belief() > R.bowFrom && rng.next() < 0.8) { const g = make('gift'); if (g) return g; }
    if (s.sting > 0 && s.last[0] !== 'bolt') { const b = make('bolt'); if (b) return b; }
    const list = Object.keys(PRANKS).filter((k) => PRANKS[k].from <= bold && !s.last.slice(0, 2).includes(k));
    while (list.length) { const k = list.splice(rng.int(list.length), 1)[0], t = make(k); if (t) return t; }
    return make('sack') ?? make('hello');
  }

  return {
    list: Object.keys(PRANKS), choose, keep, back, undo, stray, reel,
    grabbed() {},
    follow(p) { PRANKS[p.id].follow?.(p); },
    step(dt) { const p = c.s.prank; PRANKS[p.id].step(p, dt); },
  };
}
