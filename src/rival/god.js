// The other god, as the sim knows it: a velvet glove that looks after its own village and comes over to
// tease the player's. What it gets up to there is in pranks.js, what it does at home in home.js, how it shields
// its village from the player's miracles in shield.js, how it hits back in answer.js, how it looks in draw.js,
// its two great moves in great.js, the numbers in tuning.js.
//
//   home    potters about its village (home.js) until the next visit is due
//   come    runs along the road, then goes on tiptoe; stands stock still when the hand comes near
//   prank   at it (pranks.js)
//   leave   off home again, slowly at first when it has something
//   tug     the player has hold of what it holds: neither lets go
//   shy     startled: throws itself up, drops everything, runs
//   stun    swatted: tumbles through the air and lies there. For that long it is a thing in the world
//           (kind 'glove') the hand can pick up and throw
//   big     blown up like a balloon, its last stand (great.js)
//   film, guest, sail   its village is won (after.js)
//
// All of it is plain data in `s`, so a save is a copy of it. Random draws come from a stream of its own,
// seeded without a draw from game.rng, so a game without it plays out the same. It only stirs while
// game.state.screen is 'play'.
//
// It never kills, never sets anything on fire and never takes more than one thing a visit.
//
// Events out: `rival-come { x, y, prank }` as it reaches the town, `rival-beaten { x, y, how }`,
// `rival-away { x, y, what }` when it got home with something, `rival-act { x, y, what }` for the sounds of
// what it does (snap, bolt, frog, tug, laugh, grumble, bow, baa, squeeze, creak, pump, leak, boing, raspberry,
// whoosh), `rival-great { what, how, x, y }` for its great moves.
import { createRng } from '../engine/rng.js';
import { getSprite } from '../art/registry.js';
import { RIVAL as R } from './tuning.js';
import { createPranks } from './pranks.js';
import { createHome } from './home.js';
import { createAfter } from './after.js';
import { createShield } from './shield.js';
import { createAnswer } from './answer.js';
import { createGreat } from './great.js';
import { GOLD, VIOLET, DUST, WATER } from './colors.js';

const fresh = () => ({
  mode: null, t: 0, clock: 0, seed: 0,
  x: 0, y: 0, h: 0, z: 0, vx: 0, vy: 0, th: 0, face: 1, pose: 'hover', beat: 0, tilt: 0,
  px: 0, py: 0, pz: 0,
  next: R.first, held: 0, visits: 0, beaten: 0, got: 0, met: 0, grudge: 0, sting: 0, paidAt: -999, last: [],
  prank: null, job: null, route: null, ri: 0, told: [], froze: 0, freeze: 0, giantT: 0, burden: 0,
  loot: null, lootKind: null, body: null, spin: 0, wet: 0, soot: 0, effort: 0,
  guard: null, dome: 0, spent: 0, spentAll: 0, catching: null, caught: 0, wary: false, answer: null, answered: -999, lastAnswer: null, storm: null, leavers: null, cameAt: 0, hitAt: -99, greeted: false, hushed: 0, rope: null, basket: null,
  great: { flame: 0, big: 0, in: R.great.wait }, out: false, flame: null, grip: 0, stagger: 0, big: null, tamed: false, turn: 0,
  strays: [], dark: [], cloud: 0, spark: 0, zap: null, hold: null, sneak: false, vh: 0, rude: false,
});

const loot = (what) => () => getSprite('rival-loot', { what });
/** The things it leaves about, by `part`. */
const PICTURE = { tile: loot('tile'), rope: loot('rope'), flame: loot('bowl'), cord: loot('cork'), basket: () => getSprite('rival-basket') };

export function createGod(game) {
  const { world, events, input, camera } = game;
  let s = fresh(), mapRef = null, last = null;
  const rng = createRng(1);
  const st = () => game.state;
  const sim = () => (game.systems.village?.ready ? game.systems.village.sim : null);
  const live = (e) => !!e && world.get(e.id) === e;
  const dist = (a, x, y) => Math.hypot(a.x - x, a.y - y);
  const tile = (x, y) => Math.floor(y) * world.w + Math.floor(x);
  const spot = (o) => { const v = sim()?.village(o); return v ? { x: v.cx, y: v.cy } : null; };
  const belief = () => (Number.isFinite(st().belief) ? st().belief : 0);
  const show = () => game.systems.miracles.show;
  const say = (what, more) => events.emit('rival-act', { x: s.x, y: s.y, what, ...more });

  const c = {
    game, world, rng, sim, live, dist, tile, spot, belief, say,
    get s() { return s; },
    // ---------------------------------------------------------------- moving
    /** One tick toward (x, y) at `speed`; returns how far it still is. */
    to(x, y, speed, dt) {
      const dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy), v = Math.min(speed, d * 5), k = 1 - Math.exp(-9 * dt);
      s.vx += ((d > 1e-4 ? (dx / d) * v : 0) - s.vx) * k; s.vy += ((d > 1e-4 ? (dy / d) * v : 0) - s.vy) * k;
      s.x = Math.max(0.5, Math.min(world.w - 0.5, s.x + s.vx * dt)); s.y = Math.max(0.5, Math.min(world.h - 0.5, s.y + s.vy * dt));
      if (Math.abs(s.vx - s.vy) > 0.5) s.face = s.vx > s.vy ? 1 : -1;
      return Math.hypot(x - s.x, y - s.y);
    },
    /** Slows to a stand. */
    halt(dt) { const k = Math.exp(-9 * dt); s.vx *= k; s.vy *= k; s.x += s.vx * dt; s.y += s.vy * dt; },
    look(x, y) { const d = x - y - (s.x - s.y); if (Math.abs(d) > 0.3) s.face = d > 0 ? 1 : -1; },
    /** Plans the way to (x, y) by the roads and the bridge; a god can also just go straight. */
    plan(x, y) { s.route = c.way(s.x, s.y, x, y); s.ri = 0; },
    /** The tiles of the way from (fx, fy) to (x, y), or none. */
    way(fx, fy, x, y) {
      const S = sim(), p = S?.paths, near = (px, py) => { for (let r = 0; r < 5; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.max(Math.abs(i), Math.abs(j)) === r && p.walkable(Math.floor(px) + i, Math.floor(py) + j)) return tile(px + i, py + j); return -1; };
      const a = p ? near(fx, fy) : -1, b = p ? near(x, y) : -1;
      return a >= 0 && b >= 0 ? (p.find(a, b) ?? []) : [];
    },
    /** One tick along the planned way, then to (x, y); returns the tiles still to go, roughly. */
    along(x, y, speed, dt) {
      const r = s.route ?? [];
      while (s.ri < r.length && Math.hypot((r[s.ri] % world.w) + 0.5 - s.x, Math.floor(r[s.ri] / world.w) + 0.5 - s.y) < 1.6) s.ri++;
      if (s.ri >= r.length) return c.to(x, y, speed, dt);
      const i = r[s.ri];
      // full speed through the bends
      const tx = (i % world.w) + 0.5, ty = Math.floor(i / world.w) + 0.5, d = Math.hypot(tx - s.x, ty - s.y) || 1;
      c.to(s.x + ((tx - s.x) / d) * 3, s.y + ((ty - s.y) / d) * 3, speed, dt);
      return r.length - s.ri + Math.hypot(tx - x, ty - y) * 0.01;
    },

    // ---------------------------------------------------------------- people
    free: (v) => live(v) && v.kind === 'villager' && v.job !== undefined && v.hp > 0 && !(v.dying > 0) && !v.held && !v.airborne && !v.sinking && !v.inside && !v.migrant && !(v.flee > 0) && !v.taken,
    folk: (x, y, r, owner = 'player') => world.query({ kind: 'villager', x, y, r }).filter((v) => v.owner === owner && c.free(v)),
    /** Those near who have not seen it yet this visit stop and point. */
    alarm(r = 6.5) {
      for (const v of c.folk(s.x, s.y, r)) {
        if (v.react || v.task || s.told.includes(v.id)) continue;
        s.told.push(v.id);
        sim().feel(v, s.x, s.y, [['point', 1.6, 'shouts'], ...(v.id % 3 ? [] : [['angry', 1, 'anger']])], (v.id % 5) * 0.12);
      }
    },
    cheer(x, y, r, owner, n = 9) {
      for (const v of c.folk(x, y, r, owner).slice(0, n)) sim().feel(v, x, y, [['cheer', 1.6 + (v.id % 4) * 0.3, v.id % 3 ? 'heart' : 'note']], (v.id % 6) * 0.1);
    },

    // ---------------------------------------------------------------- things
    spawn(kind, x, y, more) {
      return world.spawn(kind, { x, y, z: world.heightAt(x, y), vx: 0, vy: 0, vz: 0, grabbable: true, carriedBy: null, madeBy: 'rival', ...more });
    },
    pile(kind, amount, x, y) { return amount > 0 ? c.spawn(kind, x, y, { amount, sprite: getSprite(kind) }) : null; },
    /** Takes hold of e. */
    take(e, kind) {
      s.loot = e.id; s.lootKind = kind; s.burden = R.loadedFor;
      if (e.kind === 'villager') { sim().wake(e, 60); e.path = null; e.work = null; e.react = null; e.taken = true; e.airborne = true; } else e.carriedBy = -1;
    },
    loot: () => { const e = s.loot === null ? null : world.get(s.loot); if (!e) s.loot = s.lootKind = null; return e; },
    /** Lets go of what it has, where it is, softly. */
    drop() {
      const e = c.loot();
      s.loot = null;
      if (!e) return null;
      if (e.held) { e.taken = false; e.carriedBy = null; return e; }
      const at = c.ashore(e.x, e.y);
      world.move(e, at.x, at.y, world.heightAt(at.x, at.y));
      e.airborne = false; e.carriedBy = null;
      if (e.kind === 'villager') { e.taken = false; e.path = null; e.wait = 0; sim().feel(e, s.x, s.y, [['dizzy', 1.2, 'spark'], ['cheer', 1.6, 'heart']]); }
      return e;
    },
    /** The nearest dry ground somebody can stand on. */
    ashore(x, y) {
      const p = sim().paths;
      for (let r = 0; r < 14; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.max(Math.abs(i), Math.abs(j)) === r && p.walkable(Math.floor(x) + i, Math.floor(y) + j) && !sim().buildingOn(Math.floor(x) + i, Math.floor(y) + j)) return r ? { x: Math.floor(x) + i + 0.5, y: Math.floor(y) + j + 0.5 } : { x, y };
      return spot('player');
    },
    /** Dry ground near (x, y) where it is seen whole, with no house or tree in front. */
    plain(x, y) {
      const st = game.systems.tales.director.stage;
      for (let r = 0; r < 9; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const px = Math.floor(x) + i + 0.5, py = Math.floor(y) + j + 0.5;
        if (Math.max(Math.abs(i), Math.abs(j)) === r && st.walkable(px, py) && st.toBuilding(px, py, 1.5) >= 1.5 && st.inView(px, py)) return { x: px, y: py };
      }
      return c.ashore(x, y);
    },
    /** The water nearest to (x, y), at most r tiles off, well inside it; or null. */
    water(x, y, r) {
      const X = Math.floor(x), Y = Math.floor(y), wet = (i, j) => world.inBounds(i, j) && (world.tile(i, j)?.ground ?? 9) <= 1;
      for (let q = 1; q <= r; q++) for (let j = -q; j <= q; j++) for (let i = -q; i <= q; i++) if (Math.max(Math.abs(i), Math.abs(j)) === q && wet(X + i, Y + j) && wet(X + i + 1, Y + j) && wet(X + i - 1, Y + j) && wet(X + i, Y + j + 1) && wet(X + i, Y + j - 1)) return { x: X + i + 0.5, y: Y + j + 0.5 };
      return null;
    },
    /** Through the air it goes, to come down at (x, y). `up`: how fast it rises. */
    fling(x, y, up) {
      s.h = Math.max(s.h, 0.6); s.vh = up;
      const T = (up + Math.sqrt(up * up + 52 * s.h)) / 26;
      s.vx = (x - s.x) / T; s.vy = (y - s.y) / T; s.spin = s.vx - s.vy >= 0 ? 1 : -1; s.mode = 'stun'; s.t = 0; s.route = null; s.prank = null; s.hold = null;
    },
    /** Something loose of its own that moves by itself: a sheep on its way back, a frog. */
    stray(e, o) { s.strays.push({ id: e.id, t: 0, hop: 0, ...o }); },

    // ---------------------------------------------------------------- looks (never read back by the sim)
    sparkle(n, colors, { x = s.x, y = s.y, z = s.z, up = 60, wide = 50, life = 0.9, v = 20 } = {}) {
      const m = show().motes;
      if (!m.seen(x, y, z)) return;
      for (let i = 0; i < n; i++) m.make({ x, y, z, v, du: (m.rnd(1) - 0.5) * 2 * wide, dv: up * (0.3 + m.rnd(2)), fall: 150, life: life * (0.6 + m.rnd(3) * 0.8), size: 2, look: i % 2 ? 'mote' : 'dot', colors, depth: 3 });
    },
    puff(n, colors, { x = s.x, y = s.y, z = s.z, speed = 40 } = {}) {
      const m = show().motes;
      if (!m.seen(x, y, z)) return;
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832; m.make({ x, y, z, u: Math.cos(a) * 6, v: 6 - Math.sin(a) * 3, du: Math.cos(a) * speed, dv: 8 - Math.sin(a) * speed * 0.5, drag: 2.6, life: 0.6 + m.rnd(1) * 0.5, size: 4 + Math.round(m.rnd(2) * 2), look: 'puff', alpha: 215, colors, depth: 1 }); }
    },
    sign: (e, name, o) => show().motes.sign(e, name, o),
    go(mode, t = 0) { s.mode = mode; s.t = t; },
    leave,
    /** Is the player's hand out over the world within r of (x, y)? */
    handNear(x, y, r) { const h = game.systems.hand.state; return input.pointer.inside && !st().uiCapture && Math.hypot(h.x - x, h.y - y) < r; },
    end, scare,
    pay: (amount, x, y) => pay(amount, x, y), visit: (id) => visit(id), beat: (...a) => beat(...a), provoke: (why) => answer.provoke(why), lure: (ids) => answer.lure(ids), yield: (...a) => answer.push(...a), loose: () => answer.loose(), answers: () => answer.any(),
    steal: () => great.steal(), keepFlame: (e) => great.keep(e),
    /** A mighty miracle at (x, y) takes it along. */
    blow: (x, y) => { s.spent = 0; beat('blown', s.x - x || 1, s.y - y || 0.3, 1.5); s.spent = R.guard.recover[0]; },
  };
  const pranks = createPranks(c), home = createHome(c), after = createAfter(c), shield = createShield(c), answer = createAnswer(c), great = createGreat(c);

  // ---------------------------------------------------------------- visits
  /** 0 a shy tease, 1 as bold as it gets. It grows with what it has lost, and wilts after its last stand. */
  function bold() { return Math.max(0, Math.min(1, s.visits * 0.09 + belief() * 0.6 + s.grudge * 0.5) - (s.tamed ? Math.max(0, belief() - R.softFrom) * 1.2 : 0)); }
  /** What is left of the time from one setting out to the next. */
  function wait() { return Math.max(s.visits < R.early && s.clock > R.first + s.visits * R.every ? R.least / 2 : R.least, s.cameAt + (s.visits < R.early ? R.every : R.later) + rng.range(-R.spread, R.spread) - s.clock); }
  /** A bad moment: a tale is being played, a feast, a scene, or the player has something in hand. */
  function busy() {
    const S = st();
    if (S.won || S.scene || game.systems.voyage?.feast?.state || S.tales?.open?.some((t) => t.on)) return 2;
    return game.systems.hand.state.held.length || game.systems.miracles.busy || (game.systems.hand.state.drawing ?? null) !== null ? 1 : 0;
  }
  function visit(id = null) {
    const p = pranks.choose(id, bold());
    if (!p) return false;
    if (s.body !== null || s.loot !== null) return false;
    s.prank = p; s.visits++; s.told = []; s.froze = 0; s.freeze = 0; s.giantT = 0; s.job = null; s.held = 0; s.t = 0; s.hold = null; s.pour = 0;
    s.last = [p.id, ...s.last].slice(0, 3); s.greeted ||= p.id === 'hello';
    c.plan(p.x, p.y);
    s.mode = 'come'; s.cameAt = s.clock; s.hushed = 0;
    s.told.push(-1); // until it has been announced
    return true;
  }

  function come(dt) {
    const p = s.prank;
    pranks.follow(p);
    s.th = 0;
    if (s.freeze > 0) { s.freeze -= dt; s.pose = 'freeze'; c.halt(dt); return; }
    const left = c.along(p.x, p.y, s.sneak ? R.walk : R.run, dt), d = dist(s, p.x, p.y);
    s.sneak = left < R.sneakFrom || d < R.sneakFrom * 0.8;
    s.pose = s.sneak ? 'walk' : 'run';
    if (s.sneak) {
      if (s.told[0] === -1) { s.told.shift(); events.emit('rival-come', { x: s.x, y: s.y, prank: p.id }); }
      c.alarm();
      // caught in the open: if it does not move, nobody will notice
      if (s.froze < 2 && d > 2.5 && c.handNear(s.x, s.y, 4.2)) { s.froze++; s.freeze = 1.5 + rng.next(); c.sign(anchor(), 'note', { up: 52, life: 1.4 }); }
    }
    if (d < 0.7 || (left < 1 && d < 1.2)) { s.route = null; s.mode = 'prank'; s.t = 0; p.phase = 0; p.t = 0; }
  }
  /** Something for a sign to float over. */
  function anchor() { return s; }

  /** Off home, with or without something. */
  function leave() {
    const h = spot('rival');
    s.cloud = s.spark = 0; s.hold = null;
    if (!h) { s.mode = 'home'; return; }
    s.mode = 'leave'; s.t = 0; s.prank = s.prank ? { id: s.prank.id } : null;
    c.plan(h.x, h.y);
  }
  function away(dt) {
    const h = spot('rival'), e = c.loot(), slow = e && s.burden > 0, bowl = e && s.lootKind === 'flame';
    if (s.stagger > 0) { s.stagger -= dt; s.pose = 'shy'; s.tilt = Math.sin(s.t * 30) * 0.12; c.halt(dt); return; } // it nearly dropped it
    if (slow) { s.burden -= dt; c.alarm(); }
    s.th = e ? (e.kind === 'villager' ? 2.6 : 1.9) : 0;
    s.pose = e ? 'pinch' : 'run';
    c.along(h.x, h.y, bowl ? R.great.flame.speed : slow ? R.loaded : e ? R.fly + 2 : R.flee, dt);
    if (e && slow && Math.floor(s.t * 0.7) !== Math.floor((s.t - dt) * 0.7) && rng.next() < 0.5) say(e.kind === 'villager' ? 'help' : e.part === 'sheep' ? 'baa' : 'laugh');
    if (dist(s, h.x, h.y) < 3) arrive(e);
  }
  function arrive(e) {
    if (e) {
      s.got++;
      const what = s.lootKind;
      pranks.keep(e, what);
      s.loot = s.lootKind = null;
      c.cheer(s.x, s.y, 8, 'rival');
      say('laugh');
      events.emit('rival-away', { x: s.x, y: s.y, what });
      s.job = { k: 'gloat', t: 4 };
    } else s.job = s.t > 0 && s.wet > 0 ? { k: 'wring', t: 4 } : null;
    s.mode = 'home'; s.route = null; s.prank = null;
    s.next = Math.max(s.next, wait());
  }
  /** The prank is over; it goes home when it is done being pleased with itself. */
  function end() { s.next = wait(); leave(); }

  // ---------------------------------------------------------------- being beaten
  const RUDE = new Set(['come', 'prank', 'leave']);
  function pay(amount, x = s.x, y = s.y) {
    if (st().won || s.clock - s.paidAt < R.rest) return;
    s.paidAt = s.clock;
    game.systems.alignment.nudge?.(amount, 'impress', x, y);
    st().power = Math.max(st().power ?? 0, Math.min(st().powerCap ?? 100, (st().power ?? 0) + R.worship));
    const at = c.ashore(x, y);
    c.pile('grain', R.purse, at.x, at.y);
    c.sparkle(14, GOLD, { x, y, up: 90 });
  }
  /** Drops what it has and makes the town laugh. */
  function lose(how) {
    s.beaten++;
    const e = c.drop();
    if (e) pranks.back(e, s.lootKind);
    s.lootKind = null;
    pranks.undo();
    s.cloud = s.spark = 0;
    s.next = Math.max(s.next, wait());
    events.emit('rival-beaten', { x: s.x, y: s.y, how });
    if (dist(s, spot('player').x, spot('player').y) < 26) c.cheer(s.x, s.y, 9, 'player', 14);
  }
  /** Knocked for six, toward (dx, dy) (any length). */
  function beat(how, dx, dy, power = 1) {
    if (s.mode === 'stun' || s.big || s.body !== null) return;
    if (great.clings(how, how === 'swat' ? 1 : 2)) return;
    const rude = RUDE.has(s.mode) || s.mode === 'tug';
    if (!rude && how === 'swat' && s.clock - s.hitAt < R.swatRest) return; // at home a passing hand bowls it over now and then, not all day
    s.hitAt = s.clock;
    if (s.prank?.id === 'bolt' && s.spark > 0) { s.soot = 9; say('bolt'); c.sparkle(24, VIOLET, { up: 120, wide: 90 }); }
    if (rude) { lose(how); pay(R.pay[how] ?? R.pay.swat); }
    const d = Math.hypot(dx, dy) || 1, v = 4.2 * power;
    s.mode = 'stun'; s.t = 0; s.route = null; s.job = null; s.guard = s.catching = null; s.dome = 0; s.hold = null;
    s.vx = (dx / d) * v; s.vy = (dy / d) * v; s.vh = 9; s.h = Math.max(s.h, 1); s.spin = dx - dy >= 0 ? 1 : -1;
    s.rude = rude;
    say('bonk');
    c.sparkle(12, GOLD, { up: 80, wide: 80 });
    if (game.motion.enabled) game.motion.shake(1.4, s.x, s.y, s.z);
  }
  /** Startled by `why`: up go the fingers, down comes the loot, and off. */
  function scare(why) {
    if (!RUDE.has(s.mode) && s.mode !== 'tug') return;
    if (s.mode === 'leave' && !c.loot() && s.t > 0.5) { return; }
    if (great.clings(why, why === 'giant' ? 3 : why === 'poke' ? 1 : 2)) return;
    lose(why); pay(R.pay.scare);
    s.mode = 'shy'; s.t = 0; s.route = null; s.rude = true;
    say('yelp');
  }
  function shy(dt) {
    s.t += dt; s.pose = 'shy'; s.th = 1.4;
    c.halt(dt);
    if (s.t > 0.8) leave();
  }
  function stun(dt) {
    s.t += dt;
    const e = s.body === null ? null : world.get(s.body);
    if (s.body === null) { // still in the air
      s.pose = 'limp';
      s.vh -= 26 * dt; s.h += s.vh * dt; s.th = s.h;
      s.x = Math.max(1, Math.min(world.w - 1, s.x + s.vx * dt)); s.y = Math.max(1, Math.min(world.h - 1, s.y + s.vy * dt));
      s.tilt += s.spin * dt * 13;
      if (s.h > 0) return;
      s.h = s.th = 0; s.tilt = 0;
      if (wetAt(s.x, s.y)) { soaked(); return; }
      if (s.vh < -5) { s.vh *= -0.38; s.h = 0.05; s.vx *= 0.5; s.vy *= 0.5; c.puff(8, DUST, { speed: 34 }); return; }
      const at = c.ashore(s.x, s.y);
      s.x = at.x; s.y = at.y; s.vx = s.vy = 0; s.t = 0;
      s.body = world.spawn('glove', { x: s.x, y: s.y, z: world.heightAt(s.x, s.y), vx: 0, vy: 0, vz: 0, grabbable: true, carriedBy: null, madeBy: 'rival', heft: 0.4 }).id;
      return;
    }
    if (!e) { s.body = null; soaked(); return; } // the sea has it
    s.x = e.x; s.y = e.y; s.z = e.z; s.h = e.z - world.heightAt(e.x, e.y); s.pose = 'limp';
    if (e.held || e.airborne || e.sinking) { s.t = Math.max(0, R.stun - 2.2); return; }
    if (s.t < R.stun) return;
    getUp(e);
  }
  function getUp(e) {
    world.remove(e.id);
    s.body = null; s.h = s.th = 0;
    s.mode = 'huff'; s.t = 0;
  }
  /** On its feet again: shakes a fist, thinks better of it, runs. */
  function huff(dt) {
    s.t += dt; s.th = 0.6; c.halt(dt);
    const h = game.systems.hand.state;
    c.look(h.x, h.y);
    if (s.t < 1.5) { if (s.pose !== 'fist') { s.pose = 'fist'; say('grumble'); } return; }
    const v = spot('rival');
    if (st().won) { after.stay(); return; }
    if (v && dist(s, v.x, v.y) < 14) { s.mode = 'home'; s.job = null; s.route = null; return; }
    leave();
  }
  const wetAt = (x, y) => (world.tile(Math.floor(x), Math.floor(y))?.ground ?? 0) <= 1;
  function soaked() {
    if (s.body !== null) { world.remove(s.body); s.body = null; }
    s.wet = 14; s.h = 1; s.vx = s.vy = 0;
    c.puff(26, WATER, { speed: 120 }); c.sparkle(46, WATER, { up: 210, wide: 110, life: 1.4 });
    say('splash');
    s.mode = 'huff'; s.t = 0;
  }

  // ---------------------------------------------------------------- tug of war
  function tug(dt) {
    const e = c.loot();
    if (!e) { leave(); return; }
    if (!e.held) { // the player let go first
      if (e.airborne && e.kind !== 'villager' ? true : game.systems.hand.state.flights.get(e.id)?.thrown) { lostGrip(e); return; }
      game.systems.hand.state.flights.delete(e.id);
      c.take(e, s.lootKind);
      s.mode = 'leave'; c.plan(spot('rival').x, spot('rival').y);
      say('laugh');
      return;
    }
    s.t += dt;
    const pull = Math.hypot(game.input.pointer.vsx ?? 0, game.input.pointer.vsy ?? 0), need = s.lootKind === 'flame' ? R.great.flame.tug : e.kind === 'villager' ? R.tug.person : R.tug.thing;
    s.effort += dt * (0.8 + Math.min(1.6, pull / 260));
    s.pose = 'pinch'; s.th = 1.8;
    // it hangs on, a step behind, and digs in
    const want = 1.1 + 0.5 * Math.sin(s.t * 21), h = spot('rival'), d = Math.hypot(h.x - e.x, h.y - e.y) || 1;
    c.to(e.x + ((h.x - e.x) / d) * want, e.y + ((h.y - e.y) / d) * want, 26, dt);
    c.look(e.x, e.y);
    s.tilt = -s.face * (0.35 + 0.12 * Math.sin(s.t * 30));
    if (Math.floor(s.t * 6) !== Math.floor((s.t - dt) * 6)) { c.sparkle(2, WATER, { up: 50, wide: 40, v: 34 }); if (Math.floor(s.t * 3) !== Math.floor((s.t - dt) * 3)) say('tug'); }
    if (s.effort >= need) lostGrip(e);
  }
  function lostGrip(e) {
    if (e.kind === 'villager') { e.taken = false; c.sign(e, 'heart', { life: 2.4 }); }
    const dx = s.x - e.x, dy = s.y - e.y;
    beat('tug', dx || 1, dy, 1.15);
  }

  // ---------------------------------------------------------------- what the player does
  events.on('grab', (p) => {
    if (s.mode === null || p?.entityId === undefined || p.by) return;
    if (p.entityId === s.loot && s.loot !== null) { s.mode = 'tug'; s.t = 0; s.effort = 0; s.route = null; say('tug'); return; }
    if (p.entityId === s.body) { say('yelp'); return; }
    pranks.grabbed(p.entityId);
  });
  events.on('release', (p) => { const e = p && world.get(p.entityId); if (s.leavers && e?.amount > 0 && !p.thrown) answer.outGift(p.x, p.y, 5); });
  events.on('landed', (p) => {
    if (s.mode === null || !p || p.by === 'creature') return;
    if (p.entityId === s.body) {
      if (!p.water) { c.puff(8, DUST); if (s.rude && !st().won) game.systems.alignment.nudge?.(R.pay.fling, 'impress', s.x, s.y); s.rude = false; say('bonk'); s.t = R.stun - 1.6; c.cheer(s.x, s.y, 8, 'player'); }
      return;
    }
    if (p.entityId !== s.loot && (p.speed ?? 0) > 12 && dist(s, p.x, p.y) < R.bangReach) scare('scare');
  });
  events.on('miracle-cast', ({ miracle, x, y, mighty } = {}) => {
    if (s.mode === null || !Number.isFinite(x)) return;
    const near = dist(s, x, y), bad = miracle === 'fire' || miracle === 'lightning' || miracle === 'meteor', h = spot('rival');
    if (h && Math.hypot(h.x - x, h.y - y) < 13) {
      s.wary = true; // from now on it looks out for them
      if (bad) { s.sting = R.sting; s.grudge = Math.min(1, s.grudge + 0.18); }
      if ((s.mode === 'come' || s.mode === 'prank') && s.told[0] !== -1 && s.prank?.id !== 'flame') { // while it was out! It drops everything and runs
        const e = c.drop();
      if (e) pranks.back(e, s.lootKind);
      s.lootKind = null; pranks.undo(); c.sign(anchor(), 'shouts', { up: 52, life: 1.6 }); say('yelp'); end(); return;
      }
    }
    if (!bad) answer.outGift(x, y, 8);
    if (s.storm && dist(s.storm, x, y) < 7) answer.buffet(9);
    if (s.big) { if (near < 7) great.hit(mighty || miracle === 'meteor' ? R.great.big.mighty : R.great.big.miracle, s.x - x, s.y - y); return; }
    if (RUDE.has(s.mode) || s.mode === 'tug') {
      if (near > (bad ? 5.5 : 4.5)) return;
      if (miracle === 'rain') s.wet = 14;
      if (miracle === 'heal' || miracle === 'bounty') { s.grudge = Math.max(0, s.grudge - 0.4); c.sign(anchor(), 'heart', { up: 50, life: 2 }); }
      if (miracle === 'lightning' && near < 1.6) { beat('hit', s.x - x || 1, s.y - y, 1.3); s.soot = 10; return; }
      scare('scare');
    } else if (s.mode === 'home') home.miracle(miracle, x, y, near);
  });
  events.on('belief-gain', (p) => { const h = spot('rival'); if (s.mode !== null && (p?.amount ?? 0) >= R.answer.big && h && Math.hypot(p.x - h.x, p.y - h.y) < 14) answer.provoke(p.how === 'scare' ? 'harm' : 'gift'); });
  events.on('migrants-leave', () => { if (s.mode !== null) answer.provoke('loss'); });
  events.on('belief-gain', (p) => { s.grudge = Math.min(1, s.grudge + (p?.how === 'scare' ? 1.6 : 0.8) * (p?.amount ?? 0)); });
  events.on('village-converted', () => { if (s.mode !== null) { if (c.loot()) c.drop(); if (s.body !== null) { world.remove(s.body); s.body = null; } s.cloud = s.spark = 0; s.wet = s.soot = 0; pranks.undo(); answer.clear(); great.clear(); s.guard = s.catching = null; s.spent = s.dome = 0; after.begin(); } });
  events.on('ship-sail', () => { if (s.mode !== null) after.sail(); });
  events.on('pointer-down', ({ button } = {}) => { // a poke does it too
    if (button || !RUDE.has(s.mode) || st().uiCapture || game.paused || game.systems.hand.state.held.length) return;
    const v = middle();
    if (v && Math.hypot(input.pointer.sx - v.x, input.pointer.sy - v.y) < R.swatReach * 0.75) scare('poke');
  });
  /** The glove's middle in view px. */
  function middle() { const v = camera.worldToView(s.x, s.y, s.z); return Number.isFinite(v.sx) ? { x: v.sx, y: v.sy - 22 } : null; }

  /** The hand flicked through it, something thrown into it, the giant come to see. */
  function watch(dt) {
    const p = input.pointer, was = last;
    last = p.inside ? { x: p.sx, y: p.sy } : null;
    if (s.storm && !st().uiCapture && !game.paused) {
      const q = s.storm, v = camera.worldToView(q.x, q.y, world.heightAt(q.x, q.y) + 8);
      if (was && last && Math.hypot(p.vsx, p.vsy) > R.answer.flick && Math.hypot((was.x + last.x) / 2 - v.sx, (was.y + last.y) / 2 - v.sy) < R.answer.reach) answer.buffet(1, p.vsx / 16 + p.vsy / 8, p.vsy / 8 - p.vsx / 16);
      for (const f of game.systems.hand.state.flights.values()) if (f.thrown && Math.hypot(f.x - q.x, f.y - q.y) < 2.6) answer.buffet(1, f.vx, f.vy);
    }
    if (s.big) {
      const B = R.great.big, q = s.big, v = camera.worldToView(s.x, s.y, s.z), r = 20 + q.size * 46;
      if (was && last && !st().uiCapture && !game.paused && !game.systems.hand.state.held.length && Math.hypot(p.vsx, p.vsy) > B.flick && Math.hypot((was.x + last.x) / 2 - v.sx, (was.y + last.y) / 2 - (v.sy - 14 - q.size * 50)) < r) great.hit(1, p.vsx / 16 + p.vsy / 8, p.vsy / 8 - p.vsx / 16);
      for (const [id, f] of game.systems.hand.state.flights) if (f.thrown && id !== q.cord && Math.hypot(f.x - s.x, f.y - s.y) < 1.4 + q.size * 2 && f.z < s.z + 4 + q.size * 12) { great.hit(B.rock, f.vx, f.vy); break; }
      return;
    }
    const open = RUDE.has(s.mode) || (s.mode === 'home' && !game.systems.hand.state.held.length) || s.mode === 'guest' || s.mode === 'shy';
    if (!open) return;
    if (was && last && !st().uiCapture && !game.paused && Math.hypot(p.vsx, p.vsy) > R.swatSpeed) {
      const m = s.prank?.id === 'dare' && world.get(s.rope)?.held ? null : middle(), dx = last.x - was.x, dy = last.y - was.y, L = dx * dx + dy * dy;
      if (m && L > 0) {
        const t = Math.max(0, Math.min(1, ((m.x - was.x) * dx + (m.y - was.y) * dy) / L));
        if (Math.hypot(was.x + dx * t - m.x, was.y + dy * t - m.y) < R.swatReach) { beat('swat', p.vsx / 16 + p.vsy / 8, p.vsy / 8 - p.vsx / 16); return; }
      }
    }
    for (const [id, f] of game.systems.hand.state.flights) if (f.thrown && id !== s.loot && Math.hypot(f.x - s.x, f.y - s.y) < R.hitReach && f.z - s.z > -1.5 && f.z - s.z < 6) { beat('hit', f.vx, f.vy); return; }
    if (!RUDE.has(s.mode)) return;
    const g = game.systems.creature, e = g?.entity;
    if (!live(e) || (s.mode === 'leave' && !c.loot())) return;
    const d = dist(e, s.x, s.y);
    if (s.mode === 'come' || s.prank?.id === 'gift' || s.prank?.id === 'hello' || s.prank?.id === 'dare') return;
    if (s.prank?.id === 'flame') { if (d < R.giantReach && g.state().tether) scare('giant'); return; } // it has to be sent after that one
    if (s.giantT >= 0) s.giantT += dt; // it takes the giant a moment to see what is going on
    if (d < R.giantReach && (s.giantT < 0 || s.giantT > R.giantAfter * 0.6)) { scare('giant'); g.rest?.(); return; }
    if (d > R.giantRange || s.giantT < R.giantAfter) return;
    s.giantT = -1; // once a visit
    const a = g.state();
    if (!a.tether && !a.action?.key?.startsWith('sleep') && !a.action?.key?.startsWith('water:building')) g.dance?.(s.x, s.y, 3);
  }

  // ---------------------------------------------------------------- strays
  function strays(dt) {
    for (const o of [...s.strays]) {
      const e = world.get(o.id);
      if (!e) { s.strays.splice(s.strays.indexOf(o), 1); continue; }
      if (e.held || e.airborne || e.sinking || e.carriedBy === -1) continue;
      o.t += dt;
      const gone = pranks.stray(e, o, dt);
      if (gone) { world.remove(e.id); s.strays.splice(s.strays.indexOf(o), 1); }
    }
  }

  const MODES = {
    come, tug, shy, stun, huff,
    home(dt) {
      if (s.sting > 0) s.sting -= dt;
      const b = busy();
      const S = st(), hold = b === 2 && (S.won || S.scene || (s.hushed += dt) < R.hush); // a tale may keep it a while, not for ever
      if (!hold) s.next -= dt;
      const due = great.wants();
      if (due && great.due(due, b !== 2 && !game.systems.miracles.busy && (!b || (s.held += dt) > R.patience), dt)) return;
      if (shield.update(dt)) return;
      if (!hold && !due && answer.due()) return;
      if (s.job?.k === 'brew') { home.update(dt); return; }
      if (hold || due || s.next > 0) { /* not yet */ }
      else if (!b || b === 2 || (b === 1 && (s.held += dt) > R.patience)) {
        if (s.greeted && belief() >= R.answer.from && belief() < R.bowFrom && (s.turn ^= 1) && answer.any()) return;
        if (!visit()) s.next = 20; else return;
      }
      home.update(dt);
    },
    prank(dt) { s.t += dt; if (!['hello', 'gift', 'dare', 'basket'].includes(s.prank.id)) c.alarm(); if (s.stagger > 0) { s.stagger -= dt; s.pose = 'shy'; c.halt(dt); } else pranks.step(dt); },
    leave(dt) { s.t += dt; away(dt); },
    big: great.step,
    film: after.film, bow: after.stay, guest: after.guest, sail: after.sailing, gone() {},
  };

  function wake() {
    const h = spot('rival');
    if (!h) return false;
    s.seed = (Math.imul(game.rng.state ^ 0x5bd1e995, 0x9e3779b1) >>> 0) || 7; // a look at the dice, not a draw
    rng.state = s.seed;
    s.x = s.px = h.x; s.y = s.py = h.y; s.h = 3; s.z = s.pz = world.heightAt(h.x, h.y) + 3;
    s.mode = st().won ? 'gone' : 'home';
    return true;
  }

  return {
    get state() { return s; },
    pranks: pranks.list,
    /** Sends it over now, for `id` or whatever it fancies. False when it cannot. */
    visit(id) { if (s.mode === null && !wake()) return false; if (s.mode !== 'home') return false; return visit(id); },
    /** What the scene of the win wants of it (after.js). */
    cue: after.cue,
    beat, scare,
    get bold() { return bold(); },
    middle,
    /** Has it put the light out at (x, y)? */
    snuffed: (x, y) => s.dark.some((d) => (d.x - x) ** 2 + (d.y - y) ** 2 < d.r * d.r),
    /** What it takes along to the next island: it has not forgotten. */
    /** Has it carried the fire of the player's temple off? Then nobody's prayers reach the player. */
    get flameless() { return s.out; },
    luggage: { get: () => ({ met: s.met + 1, beaten: s.beaten }), set(o) { s.met = o?.met ?? 0; s.beaten = o?.beaten ?? 0; s.next = 45; s.wary = s.met > 0; } },
    parry: shield.parry,
    /** Has it answer the player now with 'storm', 'basket' or 'dare', or make its great move 'flame' or 'big' (scenarios, checks). */
    answerWith(kind) { if (s.mode !== 'home') return false; s.answer = null; if (R.great[kind]) { s.great[kind] = 0; s.great.in = 0; return great.due(kind, true, 0); } if (kind !== 'storm') return visit(kind); s.job = { k: 'brew', t: R.answer.brew, n: R.answer.brew }; return true; },
    save: () => ({ ...JSON.parse(JSON.stringify(s)), dice: rng.state }),
    load(d) {
      s = fresh(); mapRef = world.height; last = null;
      if (!d) return;
      const { dice, ...rest } = d;
      Object.assign(s, rest);
      rng.state = dice ?? 1;
      for (const e of world.query({ kind: 'relic' })) if (e.madeBy === 'rival' && PICTURE[e.part]) e.sprite = PICTURE[e.part](); // a save keeps no pictures
      for (const e of world.query({ kind: 'beast' })) if (!e.sprite && e.part === 'frog') e.sprite = getSprite('rival-loot', { what: 'frog' }); else if (!e.sprite && e.part === 'sheep') e.sprite = getSprite('tale-sheep', {});
      if (s.mode === 'tug') { s.mode = 'leave'; s.route = null; } // the save has put down what the hand held
      if (s.mode === 'sail') s.mode = 'guest';
    },
    update(dt) {
      if (world.height !== mapRef) { const kept = s.mode === null && s.met ? { met: s.met, beaten: s.beaten, next: s.next, wary: s.wary } : null; s = fresh(); if (kept) Object.assign(s, kept); mapRef = world.height; last = null; }
      if (st().screen !== 'play' || !sim() || !world.sites?.rival) return;
      if (s.mode === null && !wake()) return;
      s.clock += dt; s.beat += dt;
      if (!['home', 'come', 'prank'].includes(s.mode)) s.next -= dt;
      s.px = s.x; s.py = s.y; s.pz = s.z;
      s.tilt *= s.mode === 'stun' ? 1 : Math.exp(-8 * dt);
      if (s.wet > 0) s.wet -= dt;
      if (s.soot > 0) s.soot -= dt;
      if (s.zap && (s.zap.t -= dt) <= 0) s.zap = null;
      s.grudge = Math.max(0, s.grudge - 0.0016 * dt);
      for (const d of s.dark) d.t -= dt;
      if (s.dark.length) s.dark = s.dark.filter((d) => d.t > 0);
      strays(dt);
      answer.update(dt);
      great.update(dt);
      watch(dt);
      MODES[s.mode](dt);
      if (s.body === null) {
        if (s.mode !== 'stun') s.h += (s.th - s.h) * (1 - Math.exp(-6 * dt));
        const g = Math.max(world.heightAt(s.x, s.y), world.seaLevel ?? 0), z = g + s.h;
        s.z += (z - s.z) * (s.mode === 'stun' ? 1 : 1 - Math.exp(-14 * dt));
        // what it holds hangs from its fingertips
        const e = c.loot();
        if (e && !e.held && s.mode !== 'come') world.move(e, s.x, s.y, s.z - (e.kind === 'villager' ? 1.2 : s.lootKind === 'flame' ? 1.5 : 0.9));
      }
    },
  };
}
