// The other god over its own village when the player comes with a miracle. It sees the orb in the hand, flies
// to the spot under it, spreads its fingers and holds a dome over whatever stands there. A miracle that
// comes down inside the dome is caught: an umbrella for the rain, a patting-out for the fire, singed
// fingers for the bolt, and for the meteor two hands it has not got.
//
// All of it can be seen before the player lets go, and all of it can be got round:
//   feint   it needs a moment to notice that the hand has gone elsewhere, and it flies slower than a throw
//   wait    it cannot hold the dome for long: it trembles, then the fingers give way
//   tire    one catch and it hangs there spent for 20 to 30 seconds
//   might   a mighty miracle goes straight through and takes it along
//   away    while it is out teasing the player's town nobody looks after its own
// The first miracle its village ever sees takes it by surprise (s.wary). And it is no hero: until it has caught
// something cheap it shrinks from a bolt, a meteor or a feast, so the first catch never costs the player much,
// and is the one it takes longest to get over.
//
// A catch is a show nobody can miss: time drags for half a second, it holds up what it has got, blows on its
// fingers and bows to its people; the ground keeps the mark, and some worship floats back to the player.
//
// State: s.guard { x, y, t, lag } the spot it has settled on; s.dome 0..1; s.spent seconds; s.catching
// { miracle, x, y, t }. A caught miracle still counts for a little (R.guard.share): they did see it.
import { RIVAL as R } from './tuning.js';
import { TUNING } from '../miracles/tuning.js';
import { FX } from '../miracles/fx.js';
import { GOLD, VIOLET, DUST, WATER, EMBER, SOOT, PINK, STEAM } from './colors.js';

/** Seconds it is busy with each before it takes its bow; when in them the catch itself is; how wide the mark. */
const LASTS = { rain: 3.6, fire: 2, lightning: 1.8, meteor: 4.4, heal: 1.8, bounty: 2.8 };
const CATCH = { lightning: TUNING.lightning.strokes[0], meteor: TUNING.meteor.fall };
const SCORCH = { fire: 1.6, lightning: 1.4, meteor: 2.6 };
const BLOW = 1, BOW = 1.5;

export function createShield(c) {
  const { game, world, rng } = c, G = R.guard;
  const show = () => game.systems.miracles.show;
  const at = (j, t, dt) => j.t >= t && j.t - dt < t;

  /** Where the player's orb is about to come down in its village, or null. */
  function threat() {
    const h = game.systems.hand.state, v = c.spot('rival'), e = h.held.length ? world.get(h.held[0]) : null;
    if (e?.kind !== 'orb' || !v || game.state.uiCapture || Math.hypot(h.x - v.x, h.y - v.y) > G.range) return null;
    return { x: h.x, y: h.y, miracle: e.miracle };
  }
  /** Does it dare to stand under that one? */
  const dares = (miracle) => (c.s.caught ?? 0) > 0 || c.s.met > 0 || TUNING.costs[miracle] < G.nerve;
  /** What stands nearest (x, y): that is what it covers. */
  function precious(x, y) {
    let best = null, bd = 2.2;
    for (const e of world.query({ x, y, r: 3 })) {
      if (e.owner !== 'rival' || (e.kind !== 'building' && e.kind !== 'villager') || !(e.hp > 0)) continue;
      const d = Math.hypot(e.x - x, e.y - y) + (e.kind === 'villager' ? 0.6 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best ? { x: best.x, y: best.y } : { x, y };
  }

  /** One tick at home. True while it has no time for anything else. */
  function update(dt) {
    const s = c.s;
    if (s.catching) { catching(s.catching, dt); return true; }
    if (s.spent > 0) {
      s.guard = null; s.dome = 0; s.job = null; s.hold = null;
      s.spent -= dt; s.pose = 'droop'; s.th = 0; c.halt(dt);
      if (Math.floor(s.spent * 1.4) !== Math.floor((s.spent + dt) * 1.4)) c.sparkle(2, WATER, { up: 34, wide: 34, v: 34, life: 0.7 });
      if (s.spent <= 0) { s.spent = 0; c.sparkle(10, GOLD, { up: 70 }); c.say('snap'); }
      return true;
    }
    const aim = s.wary && s.job?.k !== 'brew' ? threat() : null; // it cannot do both
    if (!aim) { s.guard = null; s.dome = Math.max(0, (s.dome ?? 0) - dt * 4); return false; }
    s.job = null; s.hold = null; s.pour = 0;
    if (!dares(aim.miracle)) { // not that one! It backs off and hides behind its fingers
      const d = Math.hypot(s.x - aim.x, s.y - aim.y) || 1;
      s.guard = null; s.dome = 0; s.pose = 'shy'; s.th = 1.2; s.tilt = Math.sin(s.beat * 30) * 0.08;
      if (d < 5) c.to(s.x + ((s.x - aim.x) / d) * 2, s.y + ((s.y - aim.y) / d) * 2, 5, dt); else c.halt(dt);
      c.look(aim.x, aim.y);
      if (Math.floor(s.beat) !== Math.floor(s.beat - dt)) c.sparkle(2, WATER, { up: 40, wide: 34, v: 30 });
      return true;
    }
    const g = s.guard ??= { ...precious(aim.x, aim.y), t: 0, lag: G.notice };
    // it makes up its mind about a spot, and takes a moment to change it
    if (Math.hypot(aim.x - g.x, aim.y - g.y) > G.cover * 0.75) { if ((g.lag -= dt) <= 0 || !g.set) { Object.assign(g, precious(aim.x, aim.y)); g.lag = G.notice; g.set = false; } } else g.lag = G.notice;
    const far = c.to(g.x, g.y, G.speed, dt), there = far < 1.1;
    s.th = 5.2; s.pose = there ? 'cup' : 'hover';
    c.look(aim.x, aim.y);
    if (there && s.dome === 0) c.say('snap');
    s.dome = Math.max(0, Math.min(1, (s.dome ?? 0) + (there ? dt * 5 : -dt * 6)));
    if (there) { g.t += dt; g.set = true; }
    const weak = (g.t - G.holds * 0.55) / (G.holds * 0.45);
    if (weak > 0) { s.tilt = Math.sin(g.t * 40) * 0.09 * weak; if (Math.floor(g.t * 3) !== Math.floor((g.t - dt) * 3)) { c.sparkle(2, WATER, { up: 40, wide: 30, v: 30 }); c.say('tug'); } }
    if (g.t > G.holds) { c.say('grumble'); c.puff(6, DUST); spend(G.slip); }
    return true;
  }
  /** Worn out for `secs`. */
  function spend(secs) { const s = c.s; s.spent = s.spentAll = secs; s.tilt = 0; s.guard = null; s.dome = 0; s.catching = null; s.hold = null; }

  /** The player's `miracle` comes down at (x, y). True when it is caught, and then nothing of it lands. */
  function parry(miracle, x, y, mighty) {
    const s = c.s;
    if (s.mode !== 'home' || !s.guard || !(s.dome > 0.5) || s.catching || Math.hypot(x - s.x, y - s.y) > G.cover) return false;
    if (mighty) { spend(G.recover[0]); c.blow(x, y); return false; }
    s.catching = { miracle, x: s.x, y: s.y, t: 0, first: !s.caught };
    s.guard = null; s.caught = (s.caught ?? 0) + 1;
    if (!CATCH[miracle]) drag();
    if (miracle === 'rain') show().rain(s.x, s.y, LASTS.rain);
    if (miracle === 'meteor') show().meteor(s.x, s.y, TUNING.meteor.fall);
    if (miracle === 'bounty') show().bounty(s.x, s.y);
    if (miracle === 'lightning') { const [mod, opts] = FX.lightning(rng.int(1e6)); game.fx.spawn(mod, { x: s.x, y: s.y, z: s.z, ...opts }); show().lightning(s.x, s.y, TUNING.lightning.strokes[0]); }
    if (miracle === 'fire' || miracle === 'heal') show().flare(miracle, s.x, s.y, 0.35);
    game.events.emit('miracle-caught', { miracle, x: s.x, y: s.y });
    return true;
  }

  /** Time drags where the player can see it. */
  function drag() { const s = c.s; game.motion.impact?.slow(...G.slow, s.x, s.y, s.z); c.sparkle(14, PINK, { up: 90, wide: 120, v: 30 }); }
  /** Part of what it cost floats back to the player. */
  function refund(miracle) {
    const st = game.state, back = Math.round(game.systems.miracles.price(miracle) * G.refund), had = st.power ?? 0;
    st.power = Math.max(had, Math.min(st.powerCap ?? 100, had + back));
    if (st.power > had) game.events.emit('worship-back', { x: c.s.x, y: c.s.y, amount: st.power - had });
  }
  /** It is done with what it caught: a blow on the fingers, a bow to its people, and then its strength is gone. */
  function gloat(j, k, dt) {
    const s = c.s, v = c.spot('rival');
    s.hold = null; s.th = 1; c.halt(dt);
    if (k < BLOW) {
      if (SCORCH[j.miracle]) s.soot = Math.max(s.soot, 0.1); // black fingers, until it has blown on them
      s.pose = 'snap'; s.tilt = -0.12; s.th = 1.6;
      if (Math.floor(k * 7) !== Math.floor((k - dt) * 7)) c.puff(3, STEAM, { z: s.z + 3.4, speed: 34 });
      if (k - dt <= 0) c.say('laugh');
      return;
    }
    s.pose = 'kneel'; s.th = 0; c.look(v.x + 0.1, v.y);
    if (k - dt < BLOW) { c.say('bow'); c.cheer(s.x, s.y, 11, 'rival', 18); }
    if (k < BLOW + BOW) return;
    c.sparkle(26, PINK, { up: 60, wide: 150, v: 24, life: 0.8 }); c.puff(10, DUST, { speed: 40 }); // that was all it had
    spend(j.first ? G.first : rng.range(...G.recover));
    c.say('grumble');
    c.provoke(TUNING.weights[j.miracle] > 0 ? 'gift' : 'harm');
  }

  /** It deals with what it has caught. */
  function catching(j, dt) {
    const s = c.s, end = LASTS[j.miracle];
    j.t += dt; s.dome = Math.max(0, s.dome - dt * 5);
    c.to(j.x, j.y, 4, dt); s.th = 1.6; s.tilt = 0;
    if (j.t > end) { gloat(j, j.t - end, dt); return; }
    const got = CATCH[j.miracle] ?? 0.3;
    if (at(j, got, dt)) {
      if (CATCH[j.miracle]) drag();
      const r = SCORCH[j.miracle];
      if (r) { show().ground.burn(j.x, j.y, r, 255, 8); show().sprouts.scorch(j.x, j.y, r); }
      if (r) for (let i = 0; i < 9; i++) { const a = i * 0.698; show().ground.burn(j.x + Math.cos(a) * r * 1.35, j.y + Math.sin(a) * r * 1.35, 0.3, 235, 4); }
      refund(j.miracle);
    }
    if (at(j, got + 0.5, dt)) { // hearts for it, a few for the player
      c.cheer(j.x, j.y, 8, 'rival', 10);
      game.events.emit('act', { actor: 'player', verb: 'cast', target: j.miracle, weight: TUNING.weights[j.miracle], x: j.x, y: j.y, awe: G.share });
    }
    if (j.miracle === 'rain') { s.pose = 'fist'; s.hold = 'umbrella'; s.th = 0.5; if (at(j, 1.4, dt) || at(j, 3.4, dt)) c.say('laugh'); }
    else if (j.miracle === 'fire') {
      s.pose = 'pat'; s.th = 1.6 + Math.abs(Math.sin(j.t * 9)) * 2.2;
      if (Math.floor(j.t * 5) !== Math.floor((j.t - dt) * 5)) { c.sparkle(5, EMBER, { v: 4, up: 70 }); c.puff(3, SOOT, { speed: 26 }); c.say('bonk'); }
      if (at(j, 1.2, dt)) s.soot = 6;
    } else if (j.miracle === 'lightning') {
      const hit = TUNING.lightning.strokes[0];
      s.pose = j.t < hit ? 'cup' : 'shy'; s.th = 3; if (j.t < hit) s.dome = 1;
      if (at(j, hit, dt)) { s.soot = 14; c.say('bolt'); c.sparkle(26, VIOLET, { up: 130, wide: 100 }); shake(2.4); }
      if (j.t > hit) { s.tilt = Math.sin(j.t * 44) * 0.16; if (at(j, hit + 0.3, dt)) c.say('yelp'); }
    } else if (j.miracle === 'meteor') {
      const hit = TUNING.meteor.fall;
      if (j.t < hit) { s.pose = 'cup'; s.th = 5.2; s.dome = 1; s.tilt = Math.sin(j.t * 30) * 0.05; } else { // it has got it. Now what?
        s.pose = 'fist'; s.hold = 'stone';
        const k = j.t - hit, sway = k < 1.3 ? 1 : 0.12; // it staggers, then it stands, and up goes the rock
        s.th = k < 1.3 ? 0.3 : 2.4; s.soot = Math.max(s.soot, 0.2);
        s.tilt = Math.sin(k * 5) * 0.32 * sway; s.x += Math.sin(k * 5) * 1.6 * sway * dt; s.y -= Math.sin(k * 5) * 1.6 * sway * dt;
        if (Math.floor(k * 6) !== Math.floor((k - dt) * 6)) c.puff(2, SOOT, { z: s.z + 8, speed: 14 });
        if (at(j, hit + 1.4, dt)) c.say('laugh');
        if (at(j, hit, dt)) { shake(3.4); c.puff(16, DUST, { speed: 90 }); c.sparkle(20, EMBER, { up: 120, wide: 90 }); c.say('bonk'); }
        if (k < 1.3 && Math.floor(k * 3) !== Math.floor((k - dt) * 3)) c.say('tug');
      }
    } else if (j.miracle === 'heal') { s.pose = 'wave'; s.th = 2; if (Math.floor(j.t * 4) !== Math.floor((j.t - dt) * 4)) c.sparkle(4, PINK, { z: s.z + 4, up: 40 }); if (at(j, 1.2, dt)) c.say('laugh'); }
    else { s.pose = 'pinch'; s.hold = 'basket'; s.th = 2.4; if (Math.floor(j.t * 3) !== Math.floor((j.t - dt) * 3)) c.sparkle(4, GOLD); if (at(j, 2.2, dt)) { c.say('laugh'); const b = world.query({ kind: 'building' }).find((o) => o.owner === 'rival' && o.type === 'store' && o.stage === 'done'); if (b) b.grain += 160; } }
    if (j.miracle === 'meteor' && at(j, end - 0.1, dt)) { c.puff(18, DUST, { x: s.x + 1, y: s.y - 1, speed: 70 }); shake(2); c.say('bonk'); } // over its shoulder with it
  }
  const shake = (k) => { const s = c.s; if (game.motion.enabled) game.motion.shake(k, s.x, s.y, s.z); };

  return { update, parry, spend, threat };
}
