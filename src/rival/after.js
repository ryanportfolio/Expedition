// The other god once its village is won. While the evening is filmed (src/voyage/feast.js) it goes and does
// what the scene says: it bows, crosses the bridge, sulks and dances. Then it packs a bag and walks to the
// player's jetty, where it waits, waves, sulks and sleeps while the ship is built. When the ship sails it
// follows in a washtub, and it is on the next island first, with a village of its own again.
import { jettyTile } from '../scenery/wild.js';
import { isDark } from '../village/day.js';
import { RIVAL as R } from './tuning.js';
import { WATER } from './colors.js';

export function createAfter(c) {
  const { game, world } = c;
  function begin() {
    const s = c.s;
    s.job = s.prank = s.route = s.hold = s.cue = null;
    s.pour = 0; // whatever it was watering
    c.go('film');
  }
  /** What the scene wants of it from now on: { x, y, pose, h: how high, hold, face, speed, jump: be there at once }. */
  function cue(q) {
    const s = c.s;
    if (s.mode === null || s.mode === 'gone') return;
    if (s.mode !== 'film') begin();
    if (s.pose !== q.pose) s.t = 0;
    s.cue = q; s.pose = q.pose; s.hold = q.hold ?? null; s.th = q.h ?? 0;
    if (q.jump) { s.x = s.px = q.x; s.y = s.py = q.y; s.vx = s.vy = 0; s.h = s.th; s.z = s.pz = world.heightAt(q.x, q.y) + s.h; }
  }
  function film(dt) {
    const s = c.s, q = s.cue;
    s.t += dt;
    if (!game.systems.voyage?.feast.state) { stay(); return; }
    if (!q) { c.halt(dt); return; }
    c.to(q.x, q.y, q.speed ?? 5, dt);
    if (q.face) s.face = q.face;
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
  return { begin, cue, film, stay, guest, sail, sailing };
}
