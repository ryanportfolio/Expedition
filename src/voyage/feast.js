// The evening a village is won, as a scene that plays by itself.
//
//   theirs   the view goes to the other village and the panels step aside. Its people go down on their
//            knees, and house by house its roofs and flags turn to the player's colours
//   coming   they run over, all of them; the view goes along and the day turns to evening
//   feast    everybody gathers in the square round the giant. A kind god gets a dance, lanterns and
//            fireworks under the stars; a cruel one a burning sky and a crowd on its knees
//   (over)   a small banner, the panels come back, and the people go home when they have had enough
//
// The player may walk off at any time: moving the view or pressing anything gives the panels and the
// camera back, and the feast goes on without them. The people and the giant are moved by the sim's own
// means (send, feel, dance); the sky and the lights are only drawn.
import { DAY } from '../render/daylight.js';

const THEIRS = 9, TURN_AT = 2.2, TURN_SPEED = 3.2; // seconds in their village; when its colours start to turn, and tiles a second from the temple out
const COMING_MAX = 80; // seconds after which the feast starts, whoever is still on the road
const SCENE = 25, FEAST = 38; // seconds of feast with the camera on it, and in all
const REACH = 9; // tiles round the square where people find a place
const CROWD = 110; // people at most who dance; the rest of a big town looks on from where they are
const BEAT = 0.9; // seconds
const DUSK = { awe: 0.235, fear: 0.105 }; // hour of the feast, as a share of a day: blue night, or sundown
const RED = [1.62, 0.8, 0.56]; // the light under a burning sky, as shares of the hour's own

const MOON = [1.5, 1.42, 1.18];

const ease = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

export function createFeast(game, lights) {
  const { world, camera } = game;
  /** { phase, t, how, turn, places: Map(villager id -> { ring, i, there }), rings, spot, shown } or null */
  let s = null;
  let scene = false; // the view and the panels are ours
  let leave = false; // the player wants them back

  const sim = () => (game.systems.village?.ready ? game.systems.village.sim : null);
  const home = () => { const v = world.sites?.village; return v ? { x: v.x + 0.5, y: v.y + 0.5 } : null; };
  const give = () => { if (!scene) return; scene = false; game.state.scene = null; camera.follow(null); };
  game.events.on('pointer-down', () => { if (scene) leave = true; });
  game.events.on('key-down', () => { if (scene) leave = true; });

  /** Middle of those out in front, on their way over. */
  let front = null;
  function lookOut() {
    const h = home(), list = world.query({ kind: 'villager' }).filter((v) => v.migrant).map((v) => ({ v, d: Math.hypot(v.x - h.x, v.y - h.y) })).sort((a, b) => a.d - b.d).slice(0, 6);
    if (!list.length) return;
    const x = list.reduce((n, o) => n + o.v.x, 0) / list.length, y = list.reduce((n, o) => n + o.v.y, 0) / list.length;
    front = { x, y, z: world.heightAt(x, y) };
  }

  function begin(how) {
    if (!sim()) return;
    let turn = DUSK[how] - sim().day;
    if (how === 'awe' && turn < 0 && turn > -0.16) turn = 0; // it is night already
    if (turn < -0.5) turn += 1; else if (turn > 0.5) turn -= 1; // the shorter way round
    s = { phase: 'theirs', t: 0, how, turn: turn * DAY, places: new Map(), rings: [], spot: null, shown: false };
    front = null; leave = false;
    if (game.state.screen !== 'play') return;
    scene = true;
    game.state.scene = 'win';
    const r = world.sites.rival, x = r.x + 0.5, y = r.y + 0.5;
    camera.follow(() => (s?.phase === 'theirs' || !front ? { x, y, z: world.heightAt(x, y) + 2 } : front), 1.9);
  }

  /** In their village: they kneel, and the colours change from the temple outward. */
  function turnOver(dt) {
    const S = sim(), r = world.sites.rival, kind = s.how === 'awe';
    if (s.t <= dt * 1.5) for (const v of world.query({ kind: 'villager', x: r.x, y: r.y, r: 22 })) {
      if (!(v.hp > 0) || v.held || v.airborne || v.migrant) continue;
      if (v.inside) { // out of bed and in front of the door
        const b = world.get(v.inside);
        S.wake(v, 60);
        const spots = b?.tx === undefined ? [] : [[b.tx + (v.id % b.fw), b.ty + b.fh], [b.tx + b.fw, b.ty + (v.id % b.fh)]].filter(([x, y]) => open(x, y));
        if (spots.length) { const [x, y] = spots[v.id % spots.length]; world.move(v, x + 0.3 + (v.id % 3) * 0.2, y + 0.3 + (v.id % 4) * 0.15, world.heightAt(x + 0.5, y + 0.5)); }
      } else S.wake(v, 60);
      v.flee = 0; v.path = null; v.work = null; v.plan = null;
      const d = Math.hypot(v.x - r.x, v.y - r.y), late = 0.5 + d * 0.09 + (v.id % 4) * 0.12;
      const end = THEIRS - late - (kind ? 2.4 : 0.6);
      S.feel(v, r.x + 0.5, r.y + 0.5, kind ? [['point', 0.6, 'wonder'], ['kneel', end - 0.6, null], ['cheer', 2.4, v.id % 3 ? 'heart' : 'spark']] : [['cower', 1.4, 'shout'], ['kneel', end - 1.4, null], ['cower', 0.6, null]], late);
    }
    const from = world.sites.rivalTemple ?? r, near = (s.t - dt - TURN_AT) * TURN_SPEED, far = (s.t - TURN_AT) * TURN_SPEED;
    if (far > 0) for (const b of world.query({ kind: 'building', x: from.x, y: from.y, r: far })) {
      if (b.home !== 'rival' || b.flagged || Math.hypot(b.x - from.x, b.y - from.y) < near - 1) continue;
      b.flagged = true;
      if (!game.motion.enabled) continue;
      if (kind) game.systems.miracles.show.mended(b, false); else for (let k = 0; k < 9; k++) lights.ember(b.x, b.y);
    }
    if (s.t < THEIRS) return;
    for (const b of world.query({ kind: 'building' })) if (b.home === 'rival') b.flagged = true;
    S.migrate({ how: s.how, all: true });
    s.phase = 'coming'; s.t = 0;
    lookOut();
  }

  /** A place for everybody: circles round the open spot where the giant stands. A circle with nothing
   * in its way goes round, each the other way from the one inside it; the rest sway where they are. */
  function gather() {
    const S = sim(), h = home(), R = 6;
    let best = null, bs = Infinity;
    for (let y = Math.floor(h.y) - R; y <= h.y + R; y++) for (let x = Math.floor(h.x) - R; x <= h.x + R; x++) {
      const px = x + 0.5, py = y + 0.5;
      if (!open(px, py)) continue;
      let clear = 0;
      while (clear < 5 && round(px, py, clear + 1)) clear++;
      const score = Math.hypot(px - h.x, py - h.y) - 2.2 * clear - 0.1 * (px + py - h.x - h.y);
      if (score < bs) { bs = score; best = { x: px, y: py }; }
    }
    const g = s.spot = best ?? { ...h }, folk = guests();
    s.rings = [];
    for (let r = 2.3, k = 0; r < REACH; r += 1.35, k++) s.rings.push({ r, turns: round(g.x, g.y, r) ? (k % 2 ? -1 : 1) * 0.62 / r : 0, n: Math.floor((r * 6.2832) / 1.05), a: k * 0.4 });
    // seats from the inside out; everybody to the nearest one still free
    const seats = s.rings.flatMap((q, ring) => Array.from({ length: q.n }, (_, i) => ({ ring, i })).filter((o) => { const p = at(o); return open(p.x, p.y); })).slice(0, folk.length);
    for (const v of folk) seat(v, seats);
    game.systems.creature?.dance?.(g.x, g.y, FEAST - 3);
  }
  const open = (x, y) => sim().paths.walkable(Math.floor(x), Math.floor(y)) && !sim().buildingOn(Math.floor(x), Math.floor(y));
  /** Is the whole circle of radius r round (x, y) open and level? */
  function round(x, y, r) {
    const z = world.heightAt(x, y), n = Math.ceil(r * 8);
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (!open(px, py) || Math.abs(world.heightAt(px, py) - z) > 1) return false; }
    return true;
  }
  /** Where a seat ({ ring, i }) is now. */
  function at(o) {
    const q = s.rings[o.ring], a = q.a + (o.i / q.n) * 6.2832;
    return { x: s.spot.x + Math.cos(a) * q.r, y: s.spot.y + Math.sin(a) * q.r };
  }
  /** Gives v the nearest of `seats` and sends them there. */
  function seat(v, seats) {
    let k = -1, bd = Infinity;
    seats.forEach((o, i) => { const p = at(o), d = Math.hypot(p.x - v.x, p.y - v.y); if (d < bd) { bd = d; k = i; } });
    if (k < 0) return;
    const [o] = seats.splice(k, 1), p = at(o);
    if (sim().send(v, Math.floor(p.y) * world.w + Math.floor(p.x))) s.places.set(v.id, { ...o, there: false });
  }
  const guests = () => world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.job !== 'child' && v.hp > 0 && !(v.dying > 0) && !v.held && !v.airborne && !v.migrant && !(v.flee > 0) && !s.places.has(v.id)).slice(0, CROWD - s.places.size);

  /** Newcomers find a place while the feast lasts. */
  function seatLate() {
    const late = guests().slice(0, 6);
    if (!late.length) return;
    const taken = new Set([...s.places.values()].map((p) => p.ring * 1000 + p.i)), seats = [];
    for (let ring = 0; ring < s.rings.length && seats.length < late.length; ring++) for (let i = 0; i < s.rings[ring].n; i++) { const p = at({ ring, i }); if (!taken.has(ring * 1000 + i) && open(p.x, p.y)) seats.push({ ring, i }); }
    for (const v of late) seat(v, seats);
  }

  /** One tick of the crowd: those who have found their place dance or kneel, all in time. */
  function crowd(dt) {
    const S = sim(), g = s.spot, was = Math.floor((s.t - dt) / BEAT), beat = Math.floor(s.t / BEAT), kind = s.how === 'awe', over = s.t > FEAST - 4;
    if (kind && s.t > 6 && !over) for (const q of s.rings) q.a += q.turns * dt;
    for (const [id, o] of s.places) {
      const v = world.get(id);
      if (!v || !(v.hp > 0) || v.held || v.airborne || v.flee > 0) { s.places.delete(id); continue; }
      v.wait = Math.max(v.wait, 0.5); // whatever they were at can wait
      if (v.path) continue;
      const p = at(o), far = Math.hypot(v.x - p.x, v.y - p.y), q = s.rings[o.ring];
      if (!o.there && far > 1.6) { if (beat !== was && !S.send(v, Math.floor(p.y) * world.w + Math.floor(p.x))) s.places.delete(id); continue; }
      o.there = true;
      if (over && !v.react) { s.places.delete(id); v.wait = (id % 9) * 0.4; continue; } // home, a few at a time
      // two steps to one side, two to the other, or round with the ring
      const side = kind && !q.turns ? Math.sin((s.t / BEAT) * Math.PI * 0.5) * 0.2 * (o.ring % 2 ? 1 : -1) : 0, tx = p.x + side, ty = p.y - side, k = Math.min(1, (dt * 1.8) / Math.max(0.001, Math.hypot(tx - v.x, ty - v.y)));
      const x = v.x + (tx - v.x) * k, y = v.y + (ty - v.y) * k;
      world.move(v, x, y, world.heightAt(x, y));
      if (kind) {
        if ((beat === was && v.react) || over) continue;
        const turn = (beat + o.ring) % 4, sign = (id * 7 + beat) % 23 === 0 ? 'heart' : (id * 5 + beat) % 29 === 0 ? 'note' : null;
        S.feel(v, g.x, g.y, [[turn === 3 ? 'wave' : 'cheer', BEAT, sign]]);
      } else if (!v.react && !over) S.feel(v, g.x, g.y, [['kneel', 3.4 + (id % 5) * 0.3, null], ['cower', 0.8, null]], q.r * 0.07); // it runs outward through them
    }
  }

  function sky(dt) {
    const at = (t) => (s.phase === 'theirs' ? 0 : s.phase === 'coming' ? ease(t / 24) : 1), k = at(s.t), before = at(s.t - dt);
    if (k !== before) sim().shiftDay(s.turn * (k - before));
    if (!game.motion.enabled) return;
    const show = game.systems.miracles.show.sky;
    // won in the dark, their village lies in a good moon, or nobody would see it turn
    if (s.phase === 'theirs' && sim().day > 0.13 && sim().day < 0.45) { const m = Math.min(1, s.t / 1.5, (THEIRS - s.t) / 1.5); show.hold = MOON.map((c) => 1 + (c - 1) * Math.max(0, m)); return; }
    if (s.how === 'awe') { show.hold = null; return; }
    const red = Math.min(k, ease((FEAST - s.t) / 5));
    show.hold = red > 0.02 ? RED.map((c) => 1 - (1 - c) * red) : null;
  }

  let rocketIn = 0;
  function lightUp(dt) {
    if (!game.motion.enabled) return;
    const g = s.spot, R = game.systems.miracles.show.motes.rnd;
    if (s.how === 'awe') {
      if (s.t > 2 && s.t < FEAST - 10 && R(1) < dt * 5) { // from the crowd, wherever somebody stands
        const all = [...s.places.values()], o = all[Math.floor(R(2) * all.length)], p = o && at(o);
        if (p) lights.lantern(p.x, p.y);
      }
      if (game.motion.reduced || s.t < 4 || s.t > FEAST - 8 || (rocketIn -= dt) > 0) return;
      rocketIn = s.t > SCENE - 7 && s.t < SCENE ? 0.28 + R(3) * 0.3 : 0.7 + R(3) * 0.8; // the last ones come thick
      const a = R(4) * 6.28, d = 5 + R(5) * 6;
      lights.rocket(g.x + Math.cos(a) * d - 2, g.y + Math.sin(a) * d - 2, 88 + R(6) * 74);
    } else if (s.t < FEAST - 6) {
      if (R(1) < dt * (game.motion.reduced ? 6 : 48)) { const a = R(2) * 6.28, d = R(3) * 10; lights.ember(g.x + Math.cos(a) * d, g.y + Math.sin(a) * d); }
      if ((rocketIn -= dt) <= 0) { // fires round the square, on bare ground and out of everybody's way
        rocketIn = 1.1;
        for (let k = 0; k < 9; k++) for (const r of [6.4, 7.4, 8.4]) {
          const a = k * 0.698 + 0.3, x = g.x + Math.cos(a) * r, y = g.y + Math.sin(a) * r;
          if (!open(x, y) || world.tile(Math.floor(x), Math.floor(y)).ground > 4 || world.query({ kind: 'building', x, y, r: 2.2 }).length) continue;
          game.systems.miracles.show.blaze.spill(x, y, 0.6, 0);
          break;
        }
      }
    }
  }

  return {
    get state() { return s; },
    get scene() { return scene; },
    begin,
    /** Stops at once: a new island, a loaded game. */
    clear() { give(); s = null; lights.clear(); const show = game.systems.miracles?.show?.sky; if (show) show.hold = null; },
    save: () => s,
    load(v) { s = v; },
    /** Returns true on the tick the scene is over. */
    update(dt) {
      if (!s || !sim()) return false;
      if (scene && (leave || !camera.leading)) give();
      leave = false;
      s.t += dt;
      sky(dt);
      if (s.phase === 'theirs') { turnOver(dt); return false; }
      if (s.phase === 'coming') {
        if (scene) lookOut();
        if (s.t > 3 && (!sim().travellers || s.t > COMING_MAX)) {
          s.phase = 'feast'; s.t = 0; rocketIn = 0;
          gather();
          if (scene) { const g = s.spot; camera.follow(() => ({ x: g.x, y: g.y, z: world.heightAt(g.x, g.y) + (s?.how === 'awe' ? 6 : 1) }), 0.8); }
          game.events.emit('feast', { x: s.spot.x, y: s.spot.y, how: s.how });
        }
        return false;
      }
      if (Math.floor(s.t) !== Math.floor(s.t - dt) && s.t < FEAST - 8) seatLate();
      crowd(dt);
      lightUp(dt);
      let told = false;
      if (!s.shown && s.t >= SCENE) { s.shown = true; told = true; give(); }
      if (s.t >= FEAST) { s = null; game.systems.miracles.show.sky.hold = null; }
      return told;
    },
  };
}
