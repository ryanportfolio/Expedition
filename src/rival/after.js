// The other god once its village is won. It kneels before its temple, packs a bag, and walks to the
// player's jetty, where it waits, waves, sulks and sleeps while the ship is built. When the ship sails it
// follows in a washtub, and it is on the next island first, with a village of its own again.
import { jettyTile } from '../scenery/wild.js';
import { isDark } from '../village/day.js';
import { RIVAL as R } from './tuning.js';
import { WATER } from './colors.js';

const BOW = 10.5; // s on its knees: their village turns to the player's colours meanwhile

export function createAfter(c) {
  const { game, world } = c;
  function begin() {
    const s = c.s, t = world.sites.rivalTemple ?? world.sites.rival, at = c.ashore(t.x + 3.4, t.y + 3.4);
    s.job = s.prank = s.route = null; s.hold = null;
    s.goal = { x: at.x, y: at.y };
    if (Math.hypot(s.x - at.x, s.y - at.y) > 16) { s.x = s.px = at.x + 4; s.y = s.py = at.y + 4; s.h = 3; }
    c.go('bow');
  }
  function bow(dt) {
    const s = c.s;
    s.t += dt;
    if (c.to(s.goal.x, s.goal.y, 7, dt) > 0.6 && s.t < 4) { s.pose = 'hover'; s.th = 2; return; }
    if (s.t < BOW) { if (s.pose !== 'kneel') { s.pose = 'kneel'; c.say('bow'); } s.th = 0; c.halt(dt); return; }
    if (s.t < BOW + 2) { s.pose = 'wave'; s.th = 1; c.halt(dt); return; }
    stay();
  }
  /** Off to the jetty with its bag. */
  function stay() {
    const s = c.s, j = jettyTile(world), v = c.spot('player') ?? world.sites.village;
    const at = c.ashore(j ? j.x - 1.5 : v.x + 5, j ? j.y + 2.5 : v.y + 5);
    s.goal = { x: at.x, y: at.y };
    c.plan(at.x, at.y);
    s.hold = 'bag';
    c.go('guest');
  }
  function guest(dt) {
    const s = c.s;
    s.t += dt;
    const left = s.route ? c.along(s.goal.x, s.goal.y, R.walk * 1.5, dt) : 0;
    if (s.route && left > 0.8) { s.pose = 'walk'; s.th = 0; s.hold = 'bag'; return; }
    s.route = null; s.hold = 'bag-down'; c.halt(dt);
    const night = c.sim()?.ready && isDark(c.sim().day), k = s.t % 19;
    s.pose = night ? 'sleep' : k < 3 ? 'wave' : k < 8 ? 'hover' : k < 10 ? 'wag' : k < 15 ? 'kneel' : 'hover';
    s.th = night || s.pose === 'kneel' ? 0 : 0.8;
    const h = game.systems.hand.state;
    if (c.handNear(s.x, s.y, 6)) c.look(h.x, h.y);
  }
  const WAKE = 4.5; // tiles beside the ship, on the open side
  const wet = (x, y) => (world.tile(Math.floor(x), Math.floor(y))?.ground ?? 0) <= 1;
  /** How far out along the ship there is water to float a tub in. */
  function afloat(p) { for (let ox = -2; ox < 16; ox++) if (wet(p.x + ox, p.y + WAKE) && wet(p.x + ox - 1, p.y + WAKE) && wet(p.x + ox, p.y + WAKE + 1)) return ox; return 0; }
  function sail() {
    const s = c.s, p = game.systems.voyage?.ship.spot();
    s.route = null; s.job = null;
    if (p) { s.off = afloat(p); s.x = s.px = p.x + s.off; s.y = s.py = p.y + WAKE; s.vx = s.vy = 0; s.h = 0.4; s.z = s.pz = world.seaLevel + 0.4; }
    c.go('sail');
    c.say('splash');
  }
  /** Behind the ship, paddling like mad. */
  function sailing(dt) {
    const s = c.s, p = game.systems.voyage?.ship.spot();
    s.t += dt;
    s.hold = 'tub'; s.pose = 'wave'; s.th = 0.35 + Math.sin(s.t * 5) * 0.15; s.face = 1;
    if (!p) { c.go('gone'); return; }
    c.to(p.x + (s.off ?? 0), p.y + WAKE, 3.4, dt); s.face = 1;
    if (Math.floor(s.t * 5) !== Math.floor((s.t - dt) * 5)) c.puff(3, WATER, { z: world.seaLevel, speed: 14 });
  }
  return { begin, bow, stay, guest, sail, sailing };
}
