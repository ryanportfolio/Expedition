// The evening a village is won: a film of three shots, 23 seconds, that plays by itself.
//
//   theirs   their temple square, close. People stand round the other god, who takes off its cuff and bows; they
//            go down on their knees, and house by house the roofs turn to the player's colours
//   coming   the bridge, or the best stretch of road on an island without one: families run over with bundles
//   feast    the player's square after sundown, everybody round the giant. A kind god gets a dance, lanterns
//            and fireworks, and the other god, who sulked, joins in; a cruel one a burning sky and a crowd on
//            its knees. One line is said
//   (over)   the player's zoom and panels come back, and the people go home when they have had enough
//
// Between the shots there is a cut, and whoever is wanted in the next one is simply there. A press ends the
// film: everybody is at the feast at once. The same goes for a game loaded in the middle of it. Places are
// chosen so that no house, tree or wonder stands in front (shots.js). The people and the giant are moved by
// the sim's own means; the sky and the lights are only drawn.
import { DAY } from '../render/daylight.js';
import { clearing, hidden, scaleFor, things, wider } from './shots.js';

const THEIRS = 5.4, COMING = 4.2, SCENE = 13.4, FEAST = 30; // seconds of each shot; the feast goes on without the camera
const LINE = 9.2, WIDE = 6; // seconds into the feast: the line is said; the camera draws back for the fireworks
const TURN_AT = 1.5, TURN_SPEED = 4.6; // when the roofs begin to turn, and tiles a second from the temple out
const SULK = 4.4; // seconds the other god sulks
const REACH = 9; // tiles round the square where people find a place
const CROWD = 110; // people at most who dance; the rest of a big town looks on from where they are
const FEW = 14; // people their square needs; neighbours who went over earlier make up the number
const BEAT = 0.9; // seconds
const GOLDEN = 0.03; // hour of the second shot when it is not night already
const DUSK = { awe: 0.19, fear: 0.105 }; // hour of the feast, as a share of a day: the first stars, or sundown
const RED = [1.62, 0.8, 0.56]; // the light under a burning sky, as shares of the hour's own
const MOON = [1.5, 1.42, 1.18];
const G_BRIDGE = 6;

const ease = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

export function createFeast(game, lights) {
  const { world, camera } = game;
  /** { phase, t, how, night, places: Map(villager id -> { ring, i, there }), rings, spot, told } or null */
  let s = null;
  let scene = false; // the view and the panels are ours
  let leave = false; // the player wants them back
  let zoom = null; // the scale they had

  const sim = () => (game.systems.village?.ready ? game.systems.village.sim : null);
  const home = () => { const v = world.sites?.village; return v ? { x: v.x + 0.5, y: v.y + 0.5 } : null; };
  function give() {
    if (!scene) return;
    scene = false;
    game.state.scene = null;
    camera.follow(null);
  }
  game.events.on('pointer-down', () => { if (scene) leave = true; });
  game.events.on('key-down', () => { if (scene) leave = true; });
  const glove = (x, y, pose, more) => game.systems.rival?.god.cue({ x, y, pose, ...more });
  const smooth = (k) => k * k * (3 - 2 * k);

  /** Cuts to a shot that drifts from a to b ({ x, y, z }) in `seconds`. */
  function shoot(a, b, seconds, scale, melt = 0.2) {
    if (!scene) return;
    const from = s.t, at = () => { const k = smooth(Math.max(0, Math.min(1, ((s?.t ?? 1e9) - from) / seconds))); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k }; };
    camera.cut(a.x, a.y, a.z, scale, melt);
    camera.follow(at, 8);
  }
  const well = (v) => v.hp > 0 && !(v.dying > 0) && !v.held && !v.airborne && !v.sinking;
  /** v is up, has nothing on its mind and stands at (x, y). */
  function place(v, x, y) {
    sim().wake(v, 60);
    v.flee = 0; v.path = v.work = v.plan = v.react = null;
    world.move(v, x, y, world.heightAt(x, y));
  }
  /** Sets the clock on to `hour`, never back over a morning. */
  function setHour(hour) {
    let d = hour - sim().day;
    if (d < -0.5) d += 1; else if (d > 0.5) d -= 1;
    sim().shiftDay(d * DAY);
  }

  function begin(how) {
    if (!sim()) return;
    const day = sim().day;
    s = { phase: 'theirs', t: 0, how, night: day > 0.12 && day < 0.46, places: new Map(), rings: [], spot: null, told: false };
    leave = false;
    if (game.state.screen !== 'play') return;
    scene = true;
    zoom = game.display.scale;
    game.state.scene = 'win';
    kneeling();
  }

  // ---- shot 1: their square

  function kneeling() {
    const S = sim(), r = world.sites.rivalTemple ?? world.sites.rival, v0 = S.village('rival') ?? { cx: r.x, cy: r.y }, kind = s.how === 'awe';
    const g = s.spot = clearing(world, open, { x: r.x + 2, y: r.y + 2 }, 3, 8, 0.2);
    const near = (v) => Math.hypot(v.x - v0.cx, v.y - v0.cy);
    const all = world.query({ kind: 'villager' }).filter((v) => v.job !== undefined && well(v) && !v.migrant), folk = all.filter((v) => near(v) < 24).sort((a, b) => near(a) - near(b) || a.id - b.id);
    if (folk.length < FEW) folk.push(...all.filter((v) => !folk.includes(v) && v.job !== 'child').sort((a, b) => b.id - a.id).slice(0, FEW - folk.length));
    const trees = world.query({ kind: 'tree', x: g.x, y: g.y, r: 9 });
    let i = 0;
    for (let ring = 0, q = 2; q < 8 && i < folk.length; ring++, q += 1.05) {
      const n = Math.floor((q * 6.2832) / 1.1), seats = [];
      for (let k = 0; k < n; k++) {
        const a = ((k + ring * 0.5) / n) * 6.2832, x = g.x + Math.cos(a) * q, y = g.y + Math.sin(a) * q;
        if (open(x, y) && Math.abs(world.heightAt(x, y) - world.heightAt(g.x, g.y)) <= 1 && !trees.some((t) => Math.hypot(t.x - x, t.y - y) < 0.7)) seats.push([x, y]);
      }
      const m = Math.min(seats.length, folk.length - i);
      for (let k = 0; k < m; k++) {
        const v = folk[i++], [x, y] = seats[Math.floor((k * seats.length) / m)], late = 0.9 + ring * 0.28 + (v.id % 5) * 0.09;
        place(v, x, y);
        v.wait = THEIRS + 1;
        S.feel(v, g.x, g.y, kind
          ? [['point', late, v.id % 3 ? null : 'wonder'], ['kneel', THEIRS - 0.9 - late, null], ['cheer', 2, v.id % 3 ? 'heart' : 'spark']]
          : [['cower', late, v.id % 3 ? null : 'shout'], ['kneel', THEIRS + 1, null]]);
      }
    }
    glove(g.x, g.y, 'freeze', { jump: true, face: 1 });
    const z = world.heightAt(g.x, g.y), part = (k, up) => ({ x: g.x + (r.x - g.x) * k, y: g.y + (r.y - g.y) * k, z: z + up }); // the temple stays in the picture
    if (s.night) game.systems.miracles.show.sky.hold = MOON.slice();
    shoot(part(0.55, 3), part(0.25, 2), 2.2, scaleFor(game.display), 0.25);
  }

  /** The other god takes its cuff off and bows, and the colours run outward from the temple. */
  function turnOver(dt) {
    const g = s.spot, kind = s.how === 'awe', past = (t) => s.t >= t && s.was < t;
    if (past(0.5)) glove(g.x, g.y, kind ? 'doff' : 'shy', { face: 1 });
    if (past(1.5)) { if (!kind) glove(g.x, g.y, 'doff', { face: 1 }); game.events.emit('rival-act', { x: g.x, y: g.y, what: 'bow' }); }
    const from = world.sites.rivalTemple ?? world.sites.rival, far = (s.t - TURN_AT) * TURN_SPEED;
    if (far > 0) for (const b of world.query({ kind: 'building', x: from.x, y: from.y, r: far })) {
      if (b.home !== 'rival' || b.flagged) continue;
      b.flagged = true;
      if (!game.motion.enabled) continue;
      if (kind) game.systems.miracles.show.mended(b, false); else for (let k = 0; k < 9; k++) lights.ember(b.x, b.y);
    }
    if (s.t >= THEIRS) running();
  }

  // ---- shot 2: the way over

  function running() {
    const S = sim(), way = S.wayOver(), kind = s.how === 'awe';
    allTurned();
    S.migrate({ how: s.how, all: true });
    const team = world.query({ kind: 'villager' }).filter((v) => v.migrant && !v.migrant.back && well(v)).sort((a, b) => a.id - b.id);
    if (!way || way.length < 12 || !team.length) { gather(); return; }
    const at = (i) => { const t = way[Math.max(0, Math.min(way.length - 1, Math.round(i)))]; return { x: (t % world.w) + 0.5, y: Math.floor(t / world.w) + 0.5 }; };
    const mid = lookout(way, at), speed = kind ? 3.6 : 1.9, first = mid + 2 - speed * 1.4;
    team.forEach((v, k) => {
      const i = Math.round(first - k * (kind ? 0.95 : 1.15)), side = ((k * 7) % 5 - 2) * 0.13, p = at(i);
      if (i < 0) return; // still at home, and out of the picture
      place(v, p.x + side, p.y - side);
      v.migrant.met = true;
      v.wait = 0; v.path = way.slice(i); v.pi = Math.min(1, v.path.length - 1);
    });
    const p = at(mid), q = at(mid + (kind ? 3 : 1)), z = (o) => world.heightAt(o.x, o.y) + 1.5;
    s.phase = 'coming'; s.t = 0;
    if (!s.night) setHour(kind ? GOLDEN : 0.08);
    // the other god comes too: last and in a hurry, or in front with its bag, on foot
    s.trail = { i: kind ? first - 5 : first + 1.6, speed, way: null };
    s.trail.way = way;
    trail(0, true);
    shoot({ ...p, z: z(p) }, { ...q, z: z(q) }, COMING, scaleFor(game.display));
  }
  function trail(dt, jump = false) {
    const o = s.trail, kind = s.how === 'awe', i = Math.min(o.way.length - 1.01, Math.max(0, o.i + o.speed * s.t)), a = o.way[Math.floor(i)], b = o.way[Math.floor(i) + 1], k = i % 1;
    const x = (a % world.w) * (1 - k) + (b % world.w) * k + 0.5, y = Math.floor(a / world.w) * (1 - k) + Math.floor(b / world.w) * k + 0.5;
    glove(x, y, kind ? 'run' : 'walk', { jump, hold: 'bag', speed: 9 });
  }
  /** Which tile of the way is worth filming: the middle of a bridge, or an open stretch. */
  function lookout(way, at) {
    const m = at(way.length >> 1), all = things(world, m.x, m.y, world.w);
    let best = way.length >> 1, bs = Infinity;
    for (let i = 8; i < way.length - 6; i++) {
      const p = at(i), z = world.heightAt(p.x, p.y), run = [-1, 0, 1].filter((k) => world.tile(way[i + k] % world.w, Math.floor(way[i + k] / world.w)).ground === G_BRIDGE).length;
      const score = hidden(all.filter((e) => Math.abs(e.x - p.x) < 9 && Math.abs(e.y - p.y) < 9), p.x, p.y, z, 4) * 3 - run * 0.8 + Math.abs(i / way.length - 0.5) * 0.4;
      if (score < bs) { bs = score; best = i; }
    }
    return best;
  }
  function allTurned() { for (const b of world.query({ kind: 'building' })) if (b.home === 'rival') b.flagged = true; }

  // ---- shot 3: the feast

  /** A place for everybody: circles round the open spot where the giant stands. A circle with nothing
   * in its way goes round, each the other way from the one inside it; the rest sway where they are. */
  function gather() {
    const S = sim(), h = home();
    allTurned();
    S.migrate({ how: s.how, all: true }); // whoever has not set off yet
    const came = world.query({ kind: 'villager' }).filter((v) => v.migrant && !v.migrant.back && well(v));
    S.allOver();
    s.phase = 'feast'; s.t = 0; s.trail = null; rocketIn = 0;
    if (!s.night) setHour(DUSK[s.how]);
    const g = s.spot = clearing(world, open, h, 5, 9), folk = guests();
    // the other god sits it out at the left, where the camera sees it
    s.sulk = { x: g.x - 2, y: g.y + 2 };
    const near = things(world, g.x, g.y, 14);
    let least = Infinity;
    for (const r of [4.2, 5, 3.6]) for (const a of [2.36, 2.1, 2.7, 1.8, 3, -0.78, -0.5]) {
      const x = g.x + Math.cos(a) * r, y = g.y + Math.sin(a) * r, bad = open(x, y) ? hidden(near, x, y, world.heightAt(x, y), 1.5) + Math.abs(a - 2.36) * 0.05 : 9;
      if (bad < least) { least = bad; s.sulk = { x, y }; }
    }
    s.rings = [];
    for (let r = 2.3, k = 0; r < REACH; r += 1.35, k++) s.rings.push({ r, turns: round(g.x, g.y, r) ? (k % 2 ? -1 : 1) * 0.62 / r : 0, n: Math.floor((r * 6.2832) / 1.05), a: k * 0.4 });
    // seats from the inside out; everybody is at the nearest one still free
    // (the last circle is spread evenly when there are too few to close it)
    const seats = [], free = s.rings.map((q, ring) => Array.from({ length: q.n }, (_, i) => ({ ring, i })).filter((o) => { const p = at(o); return open(p.x, p.y) && Math.hypot(p.x - s.sulk.x, p.y - s.sulk.y) > 1.3; }));
    for (const list of free) {
      const m = Math.min(list.length, folk.length - seats.length);
      for (let k = 0; k < m; k++) seats.push(list[Math.floor((k * list.length) / m)]);
    }
    for (const v of folk) {
      const o = nearest(v, seats);
      if (!o) break;
      const p = at(o);
      place(v, p.x, p.y);
      v.wait = 1;
      s.places.set(v.id, { ...o, there: true });
    }
    // whoever came over and does not dance (children, the rest of a big crowd) looks on from behind
    const rest = came.filter((v) => !s.places.has(v.id));
    for (let q = 6, k = 0; q < 16 && k < rest.length; q += 0.9) for (let i = 0, n = Math.floor(q * 5); i < n && k < rest.length; i++) {
      const x = g.x + Math.cos((i / n) * 6.2832) * q, y = g.y + Math.sin((i / n) * 6.2832) * q;
      if (open(x, y)) place(rest[k++], x, y);
    }
    const giant = game.systems.creature?.entity;
    if (giant && !giant.held && !giant.airborne) { game.systems.creature.rest(); world.move(giant, g.x, g.y, world.heightAt(g.x, g.y)); }
    game.systems.creature?.dance?.(g.x, g.y, FEAST - 3);
    glove(s.sulk.x, s.sulk.y, s.how === 'awe' ? 'sulk' : 'kneel', { jump: true, face: s.sulk.x - s.sulk.y > g.x - g.y ? 1 : -1 });
    if (game.motion.enabled && s.how === 'awe') { const all = [...s.places.values()]; for (let k = 0; k < Math.min(9, all.length); k++) { const p = at(all[(k * 7) % all.length]); lights.lantern(p.x, p.y, 1 + (k % 4)); } }
    const z = world.heightAt(g.x, g.y);
    shoot({ ...g, z: z + 4 }, { ...g, z: z + (s.how === 'awe' ? 7.5 : 5) }, WIDE, scaleFor(game.display));
    game.events.emit('feast', { x: g.x, y: g.y, how: s.how });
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
  /** Takes the seat nearest to v out of `seats`. */
  function nearest(v, seats) {
    let k = -1, bd = Infinity;
    seats.forEach((o, i) => { const p = at(o), d = Math.hypot(p.x - v.x, p.y - v.y); if (d < bd) { bd = d; k = i; } });
    return k < 0 ? null : seats.splice(k, 1)[0];
  }
  /** Sends v to the nearest of `seats`. */
  function seat(v, seats) {
    const o = nearest(v, seats), p = o && at(o);
    if (p && sim().send(v, Math.floor(p.y) * world.w + Math.floor(p.x))) s.places.set(v.id, { ...o, there: false });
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
    if (kind && !over) for (const q of s.rings) q.a += q.turns * dt;
    for (const [id, o] of s.places) {
      const v = world.get(id);
      if (!v || !(v.hp > 0) || v.held || v.airborne || v.flee > 0) { s.places.delete(id); continue; }
      v.wait = Math.max(v.wait, 0.5); // whatever they were at can wait
      if (o.there) v.path = null; else if (v.path) continue; // no errands now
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

  function sky() {
    if (!game.motion.enabled) return;
    const show = game.systems.miracles.show.sky, feast = s.phase === 'feast';
    if (s.how === 'fear') { // it burns a little more with every shot
      const red = feast ? Math.min(0.9, 0.7 + s.t / 20) * ease((FEAST - s.t) / 5) : s.phase === 'theirs' ? 0.45 : 0.65;
      const lift = s.night && !feast ? 1.55 : 1; // and at night there is something to see by
      show.hold = red > 0.02 ? RED.map((c) => (1 - (1 - c) * red) * lift) : null;
    } else if (!feast) show.hold = s.night ? MOON : null; // won in the dark, there is a good moon, or nobody would see it
    else { const m = Math.min(1, (FEAST - s.t) / 5) * 0.8; show.hold = m > 0.02 ? MOON.map((c) => 1 + (c - 1) * m) : null; } // lanterns light the square
  }

  let rocketIn = 0;
  /** A place in the upper part of the view for a rocket to burst, as { x, y } on the ground and px over it. */
  function aim(R) {
    const g = s.spot, u = (R(4) - 0.5) * game.display.w * 0.72, up = game.display.h * (0.14 + R(5) * 0.16) + 34;
    return [g.x + u / 32 - 1, g.y - u / 32 - 1, up];
  }
  function lightUp(dt) {
    if (!game.motion.enabled) return;
    const g = s.spot, R = game.systems.miracles.show.motes.rnd;
    if (s.how === 'awe') {
      if (s.t < FEAST - 10 && R(1) < dt * 5) { // from the crowd, wherever somebody stands
        const all = [...s.places.values()], o = all[Math.floor(R(2) * all.length)], p = o && at(o);
        if (p) lights.lantern(p.x, p.y);
      }
      if (game.motion.reduced || s.t < 0.4 || s.t > FEAST - 8 || (rocketIn -= dt) > 0) return;
      rocketIn = s.t > WIDE && s.t < SCENE ? 0.3 + R(3) * 0.3 : 0.9 + R(3) * 0.8; // they come thick once the camera draws back
      lights.rocket(...aim(R));
      if (s.t > WIDE && R(7) < 0.4) lights.rocket(...aim(R));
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
      if (scene && (leave || !camera.leading)) { // enough: on to the feast, seen as they like it
        const here = s.phase === 'feast';
        give();
        if (!here) gather();
        const g = s.spot;
        if (here) camera.zoomTo(zoom, 0.4); else camera.cut(g.x, g.y, world.heightAt(g.x, g.y) + 2, zoom, 0.4);
      }
      leave = false;
      if (!scene && s.phase !== 'feast') gather();
      s.was = s.t;
      s.t += dt;
      sky();
      if (s.phase === 'theirs') { turnOver(dt); return false; }
      if (s.phase === 'coming') { trail(dt); if (s.t >= COMING) gather(); return false; }
      const past = (t) => s.t >= t && s.was < t;
      if (Math.floor(s.t) !== Math.floor(s.t - dt) && s.t < FEAST - 8) seatLate();
      crowd(dt);
      lightUp(dt);
      if (s.how === 'awe' && past(SULK)) glove(s.sulk.x, s.sulk.y, 'freeze');
      if (s.how === 'awe' && past(SULK + 0.7)) { const g = s.spot; glove(s.sulk.x + (g.x - s.sulk.x) * 0.3, s.sulk.y + (g.y - s.sulk.y) * 0.3, 'jig', { speed: 2.4 }); }
      if (scene && past(WIDE)) camera.zoomTo(wider(scaleFor(game.display)), 1.1);
      if (past(LINE)) game.events.emit('feast-line', { how: s.how });
      let done = false;
      if (!s.told && s.t >= SCENE) { s.told = done = true; if (scene) { give(); camera.zoomTo(zoom, 0.8); } }
      if (s.t >= FEAST) { s = null; game.systems.miracles.show.sky.hold = null; }
      return done;
    },
  };
}
