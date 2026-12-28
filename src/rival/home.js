// The other god at home. It fusses over its village all day: waters a field, knocks in a nail, mends what
// the player broke, pats heads, polishes its ring, and at night curls up on its temple's roof. The player's
// hand over its village gets a wagging finger, then a fist. A miracle thrown at it makes it flinch, and
// afterwards it goes round comforting people. A kindness from the player it takes as an insult, and waters
// something itself.
//
// Its help is real but small: a field grows a little faster, a site goes up a little sooner.
import { RIVAL as R } from './tuning.js';
import { KINDS } from '../village/config.js';
import { isDark } from '../village/day.js';
import { GOLD, WATER, DUST, VIOLET } from './colors.js';

export function createHome(c) {
  const { game, world, rng } = c;
  const theirs = (fits) => world.query({ kind: 'building' }).filter((b) => b.owner === 'rival' && fits(b));
  const some = (list) => (list.length ? rng.pick(list) : null);
  const job = (k, t, o) => { c.s.job = { k, t, n: t, ...o }; };
  const beside = (b, d = 0.9) => ({ x: b.x + (b.fw ?? 1) / 2 + d, y: b.y + (b.fh ?? 1) / 2 + d });

  function choose() {
    const h = c.spot('rival'), t = c.sim().village('rival')?.temple;
    if (isDark(c.sim().day) && t && t.hp > 0) { job('sleep', 20, { x: t.x + 0.4, y: t.y + 0.4 }); return; }
    const hurt = some(theirs((b) => b.stage === 'done' && b.hp < 0.95 && !(b.burning > 0)));
    if (hurt) { job('mend', 6, { id: hurt.id }); return; }
    const site = some(theirs((b) => b.stage === 'building' && b.hp > 0));
    if (site && rng.next() < 0.75) { job('build', 6, { id: site.id }); return; }
    const roll = rng.next();
    if (roll < 0.35) { const f = some(theirs((b) => b.type === 'field' && b.stage === 'done' && b.growth < 0.95)); if (f) { job('water', 5.5, { id: f.id }); return; } }
    if (roll < 0.7) { const v = some(c.folk(h.x, h.y, 11, 'rival').filter((o) => !o.react)); if (v) { job('pat', 5, { id: v.id }); return; } }
    if (roll < 0.85) { job('preen', 4); return; }
    const a = rng.next() * 6.283, d = 2 + rng.next() * 6;
    job('stroll', 5, { x: h.x + Math.cos(a) * d, y: h.y + Math.sin(a) * d });
  }

  const JOBS = {
    /** Anybody can see that this is going to be a storm. */
    brew(j, dt) {
      const s = c.s, v = c.spot('rival');
      c.to(v.x, v.y, 5, dt); s.pose = 'fist'; s.th = 7; s.hold = 'cloud'; s.brew = 1 - Math.max(0, j.t) / j.n;
      if (Math.floor(j.t * 2) !== Math.floor((j.t + dt) * 2)) { c.say('squeeze'); c.puff(4, VIOLET, { z: s.z + 2, speed: 40 }); }
      if (j.t <= 0) { s.brew = 0; s.hold = null; c.say('laugh'); c.loose(); s.job = { k: 'gloat', t: 3 }; }
    },
    stroll(j, dt) { c.s.pose = 'walk'; c.s.th = 0; if (c.to(j.x, j.y, 2.2, dt) < 0.4) j.t = Math.min(j.t, 0.4), (c.s.pose = 'hover'); },
    preen(j, dt) { const s = c.s; c.halt(dt); s.pose = 'wave'; s.th = 2; if (Math.floor(j.t * 1.2) !== Math.floor((j.t + dt) * 1.2)) c.sparkle(4, GOLD, { z: s.z + 4, up: 30, wide: 20 }); },
    gloat(j, dt) { const s = c.s; c.halt(dt); s.pose = Math.floor(j.t * 1.5) & 1 ? 'wave' : 'snap'; s.th = 2 + Math.abs(Math.sin(j.t * 7)); },
    wring(j, dt) { const s = c.s; c.halt(dt); s.pose = 'fist'; s.th = 2.4; s.tilt = Math.sin(j.t * 18) * 0.2; if (Math.floor(j.t * 7) !== Math.floor((j.t + dt) * 7)) c.sparkle(2, WATER, { up: 10, wide: 20, v: 6 }); },
    pat(j, dt) {
      const s = c.s, v = world.get(j.id);
      if (!v || !c.live(v) || v.held || v.inside || !(v.hp > 0)) { s.job = null; return; }
      s.pose = 'pat';
      if (c.to(v.x + 0.15, v.y + 0.15, 4.5, dt) > 0.7) { s.th = 3; j.t = Math.max(j.t, 2.5); return; }
      s.th = 1.7;
      if (v.flee > 0) v.flee = 0.01;
      if (!v.react && !j.done) { j.done = true; c.sim().feel(v, s.x, s.y, [['cheer', 2, 'heart']]); }
    },
    mend(j, dt) { const b = fixing(j, dt); if (b && b.stage === 'done' && !(b.burning > 0)) b.hp = Math.min(1, b.hp + 0.03 * dt); },
    build(j, dt) { const b = fixing(j, dt); if (b && b.stage === 'building') b.progress = Math.min((KINDS[b.type]?.buildTime ?? 1) - 0.5, b.progress + 0.8 * dt); },
    water(j, dt) {
      const s = c.s, b = world.get(j.id);
      if (!b || b.stage !== 'done') { s.job = null; return; }
      s.pose = 'pinch'; s.hold = 'can'; s.th = 3.2;
      const k = j.n - j.t;
      if (c.to(b.x + Math.sin(k * 1.3) * 1.1, b.y - Math.sin(k * 1.3) * 1.1, 4.5, dt) > 1.6) { j.t = Math.max(j.t, 4); return; }
      b.growth = Math.min(1, b.growth + 0.012 * dt);
      s.pour = 0.2;
    },
    sleep(j, dt) {
      const s = c.s;
      if (!isDark(c.sim().day)) { s.job = null; return; }
      j.t = 20;
      if (c.to(j.x, j.y, R.homeSpeed, dt) > 0.4) { s.pose = 'hover'; s.th = 9; return; }
      s.pose = 'sleep'; s.th = 6.6;
    },
    /** Startled at home: up go the fingers and it backs off from (x, y). */
    flinch(j, dt) {
      const s = c.s, dx = s.x - j.x, dy = s.y - j.y, d = Math.hypot(dx, dy) || 1;
      s.pose = 'shy'; s.th = 3; c.to(s.x + (dx / d) * 2, s.y + (dy / d) * 2, d < 7 ? 4 : 0.5, dt); c.look(j.x, j.y);
      s.tilt = Math.sin(j.t * 34) * 0.07;
      if (j.t - dt <= 0) { job('rage', 1.8); c.say('grumble'); }
    },
    rage(j, dt) { const s = c.s, h = game.systems.hand.state; c.halt(dt); s.pose = 'fist'; s.th = 3.4; c.look(h.x, h.y); if (j.t - dt <= 0) { s.job = null; s.comfort = 4; } },
    /** The player's hand is over its village. */
    taunt(j, dt) {
      const s = c.s, h = game.systems.hand.state, v = c.spot('rival');
      if (!c.handNear(v.x, v.y, 11)) { s.job = null; return; }
      j.t = 1;
      j.for = (j.for ?? 0) + dt;
      // it puts itself between the hand and its people, and keeps out of reach
      const dx = v.x - h.x, dy = v.y - h.y, d = Math.hypot(dx, dy) || 1;
      c.to(h.x + (dx / d) * 3.4, h.y + (dy / d) * 3.4, 6, dt);
      s.th = 3; s.pose = j.for % 5 < 2.6 ? 'wag' : 'fist'; c.look(h.x, h.y);
      if (j.for > 14) { s.job = null; s.bored = 16; }
      if (Math.floor(j.for / 5) !== Math.floor((j.for - dt) / 5)) c.say('grumble');
    },
  };
  function fixing(j, dt) {
    const s = c.s, b = world.get(j.id);
    if (!b || !(b.hp > 0)) { s.job = null; return null; }
    const at = beside(b);
    s.pose = 'pinch'; s.hold = 'hammer';
    if (c.to(at.x, at.y, 4.5, dt) > 0.6) { s.th = 4; j.t = Math.max(j.t, 3); return null; }
    const k = (j.t * 2.2) % 1; // up slowly, down at once
    s.th = 2.4 + (k > 0.25 ? k * 1.2 : 0); s.tilt = k > 0.25 ? -0.3 * k : 0.15;
    if (Math.floor(j.t * 2.2) !== Math.floor((j.t + dt) * 2.2)) { c.puff(3, DUST, { x: b.x + 0.6, y: b.y + 0.6, z: (b.z ?? 0) + 1.5, speed: 16 }); game.systems.audio?.hit?.('hammer', b.x, b.y); }
    return b;
  }

  return {
    update(dt) {
      const s = c.s, v = c.spot('rival');
      if (!v) return;
      s.hold = null; s.pour = Math.max(0, (s.pour ?? 0) - dt); s.bored = Math.max(0, (s.bored ?? 0) - dt);
      const j = s.job;
      // those who are frightened come first
      if (s.comfort > 0 && j?.k !== 'brew' && (!j || j.k !== 'pat')) {
        const o = world.query({ kind: 'villager', x: v.x, y: v.y, r: 13 }).filter((q) => q.owner === 'rival' && !q.inside && !q.held && q.hp > 0 && (q.flee > 0 || q.react?.steps?.some((x) => x[0] === 'cower')))[0] ?? some(c.folk(v.x, v.y, 11, 'rival'));
        s.comfort--;
        if (o) job('pat', 3.6, { id: o.id });
      } else if (j?.k !== 'brew' && j?.k !== 'taunt' && j?.k !== 'flinch' && j?.k !== 'rage' && !s.bored && c.handNear(v.x, v.y, 9)) job('taunt', 1);
      if (!s.job) choose();
      const now = s.job;
      now.t -= dt;
      JOBS[now.k](now, dt);
      if (s.job === now && now.t <= 0) s.job = null;
    },
    miracle(name, x, y, near) {
      const v = c.spot('rival');
      if (!v || Math.hypot(v.x - x, v.y - y) > 15) return;
      if (c.s.job?.k === 'brew') { c.say('yelp'); return; } // now more than ever
      if (name === 'fire' || name === 'lightning' || name === 'meteor') { job('flinch', name === 'meteor' ? 2.6 : 1.7, { x, y }); c.say('yelp'); return; }
      c.s.comfort = 0;
      if (name === 'rain' && near < 4.5) c.s.wet = 10;
      const f = some(theirs((b) => b.type === 'field' && b.stage === 'done'));
      if (f) job('water', 6, { id: f.id }); else job('taunt', 3);
      c.say('grumble');
    },
  };
}
