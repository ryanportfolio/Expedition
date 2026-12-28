// What a throw looks like from the hand to the ground, and after: speed streaks, a mark where it will
// come down, the tumble (somersaults, a bounce, a slide), the thud with its ring of dust, scars in the
// ground, rings on the water, tiles off a roof, a fence knocked flying, and the soul of someone killed
// rising where they fell. The view eases over when a landing would be missed, and a heavy one stops
// time for a blink and shakes the ground.
//
// Looks only: it listens to the hand's events and never moves an entity. The sim puts someone thrown
// down where they come to rest at once (src/systems/hand.js, `slide`); the tumble there is drawn here.
import { idx } from '../art/palette.js';
import { getSprite } from '../art/registry.js';
import { createCircle } from '../hand/aim.js';
import { heftOf } from '../hand/tunables.js';
import { COLORS } from '../miracles/motes.js';
import { hex, mix } from '../miracles/paint.js';
import { ROT_STEP, rotateSprite, squashSprite, turnSprite } from './sprite-fx.js';

const FAST = 9; // tiles/s from which a thing streaks
const HEAVY = 15; // landing speed from which time stops for a blink
const TRAIL = 7; // ticks of a streak
const SCARS = 28, SCAR_LIFE = 40; // how many scars the ground keeps, and for how many seconds
const TURN = 7.5; // radians a second in the air at full speed
const FIRST_ID = -7000000;
const STREAK = [hex('#ffffff'), hex('#e6f6ff'), hex('#bfe4f7')];
const SOUL = hex('#e8f8ff'), SOUL_LIT = hex('#ffffff');
const DIRT = [idx('dirt', 2), idx('dirt', 4)], WATER = idx('water', 7);

export function createImpact(game, { particles }) {
  const { world, events, camera, display } = game;
  let time = 0, pause = 0, nextId = FIRST_ID;
  let trails = new Map(); // entity -> { p: [[x, y, z]...], land, T, t }
  let tumbles = new Map(); // entity -> { t, dur, from, to, h, turns, dir, dead }
  let scars = [], rings = [], souls = [], sunk = [];
  const marks = Array.from({ length: 4 }, createCircle);
  const motes = () => game.systems.miracles?.show?.motes;
  const calm = () => game.motion.reduced || !game.settings.effects;
  const sound = (name, x, y, z, gain, k) => game.systems.audio?.hit?.(name, x, y, z, gain, k);
  const wet = (x, y) => { const t = world.tile(Math.floor(x), Math.floor(y)); return !t || t.ground <= 1; };

  /** A ring of dust running out over the ground. */
  function thud(x, y, z, power, colors = COLORS.dust) {
    const m = motes();
    if (!m?.seen(x, y, z)) return;
    const n = 10 + Math.round(power * 10);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + m.rnd(1) * 0.3, s = (46 + 50 * power) * (0.8 + m.rnd(2) * 0.4);
      m.make({ x, y, z, u: Math.cos(a) * 3, v: -Math.sin(a) * 1.5 + 1, du: Math.cos(a) * s, dv: -Math.sin(a) * s * 0.5 + 5, drag: 4.2, life: 0.55 + m.rnd(3) * 0.35, look: 'puff', size: 3 + Math.round(power * 2 + m.rnd(4)), alpha: 215, colors, depth: Math.sin(a) > 0 ? 0.5 : -0.5 });
    }
    for (let i = 0; i < 4 + power * 9; i++) m.make({ x, y, z, u: (m.rnd(5) - 0.5) * 8, v: 2, du: (m.rnd(6) - 0.5) * 120, dv: 50 + m.rnd(7) * 80 * power, fall: 260, floor: -2, life: 0.9, size: m.rnd(8) < 0.4 ? 2 : 1, colors: COLORS.stone, depth: 0.5 });
  }
  /** Water thrown up, and rings spreading over it. */
  function plunge(x, y, z, power) {
    for (let k = 0; k < 2 + Math.round(power * 2); k++) rings.push({ x, y, z, t: -k * 0.2, life: 1.3 + power * 0.5, r: 12 + power * 20, id: nextId-- });
    const m = motes();
    if (!m?.seen(x, y, z)) return;
    for (let i = 0; i < 8 + power * 22; i++) m.make({ x, y, z, u: (m.rnd(1) - 0.5) * 8, v: 1, du: (m.rnd(2) - 0.5) * 80 * (0.6 + power), dv: 45 + m.rnd(3) * 110 * (0.4 + power * 0.6), fall: 250, floor: -1, life: 1.2, size: m.rnd(4) < 0.45 ? 2 : 1, colors: COLORS.water, depth: 0.6 });
  }
  /** Turf torn up where something came down (len 0) or slid along (dx, dy). */
  function scar(x, y, r, dx = 0, dy = 0) {
    if (wet(x, y)) return;
    if (scars.length >= SCARS) scars.shift();
    scars.push({ x, y, z: world.heightAt(x, y), r, dx: (dx - dy) * 16, dy: (dx + dy) * 8, t: 0, id: nextId--, draw: paintScar, sortDepth: x + y - 0.9 });
  }
  function paintScar(ctx, vx, vy) {
    const left = 1 - this.t / SCAR_LIFE, dark = ctx.lut[DIRT[0]], lit = ctx.lut[DIRT[1]], long = Math.max(1, Math.round(Math.hypot(this.dx, this.dy) / 3)), salt = this.id;
    for (let k = 0; k < long; k++) {
      const u = k / long, cx = vx + Math.round(this.dx * u), cy = vy + Math.round(this.dy * u), rx = Math.max(1, Math.round(this.r * (long > 1 ? 0.6 + 0.4 * u : 1))), ry = Math.max(1, rx >> 1);
      for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
        const X = cx + i, Y = cy + j, d = (i / (rx + 0.5)) ** 2 + (j / (ry + 0.5)) ** 2;
        if (d > 1 || X < 0 || Y < 0 || X >= ctx.w || Y >= ctx.h) continue;
        if (((Math.imul(X - vx + 91, 73) ^ Math.imul(Y - vy + 37, 151) ^ salt) & 15) / 15 > left * 1.6) continue; // grass grows back in tufts
        ctx.buf[Y * ctx.w + X] = j === ry || d > 0.8 && j > 0 ? lit : dark;
      }
    }
  }
  function paintRing(ctx, vx, vy) {
    if (this.t < 0) return;
    const u = this.t / this.life, r = 3 + this.r * (1 - (1 - u) ** 2), c = ctx.lut[WATER], n = Math.ceil(r * 3), k = Math.round(230 * (1 - u));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, X = vx + Math.round(Math.cos(a) * r), Y = vy + Math.round(Math.sin(a) * r * 0.5);
      if (X >= 0 && Y >= 0 && X < ctx.w && Y < ctx.h) mix(ctx.buf, Y * ctx.w + X, c, k);
    }
  }
  /** The soul: the person's own shape in pale light, hands together, going up and fading. */
  function paintSoul(ctx, vx, vy) {
    if (this.t < 0) return;
    const u = this.t / this.life, s = this.sprite, k = Math.round(200 * Math.min(1, u * 6) * Math.min(1, (1 - u) * 2.2));
    const x0 = vx - s.ax + Math.round(Math.sin(this.t * 2.2) * 3), y0 = vy - s.ay - Math.round(64 * u * u + 14 * u);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const X = x0 + x, Y = y0 + y;
      if (!s.data[y * s.w + x] || X < 0 || Y < 0 || X >= ctx.w || Y >= ctx.h) continue;
      const rim = !s.data[y * s.w + x - 1] || !s.data[(y - 1) * s.w + x];
      mix(ctx.buf, Y * ctx.w + X, rim ? SOUL_LIT : SOUL, rim ? Math.min(256, k + 40) : k >> 1);
    }
  }
  function soul(v, wait) {
    souls.push({ x: v.x, y: v.y, z: Math.max(v.z ?? 0, world.heightAt(v.x, v.y)), t: -wait, life: 3.6, id: nextId--, sortDepth: v.x + v.y + 40, draw: paintSoul, sprite: getSprite('villager', { job: v.job, pose: 'pray', frame: 0, facing: 'se', owner: v.owner, glow: false }) });
  }

  // ---------------------------------------------------------------- events
  events.on('release', ({ entityId, thrown, by }) => {
    const e = game.motion.enabled && thrown ? world.get(entityId) : null;
    if (!e || by === 'creature') return;
    tumbles.delete(e);
    const f = game.systems.hand.state.flights.get(e.id), land = f?.land;
    if (!land) return;
    trails.set(e, { p: [], land, T: land.t, t: 0, kind: e.kind });
    // a landing out of sight is half a throw: go and see it
    if (by !== 'rock' && !game.motion.reduced && game.state.screen !== 'title') camera.glimpse?.(land.x, land.y, land.z);
  });
  events.on('landed', ({ entityId, speed = 0, kind, x, y, z, water, by, from }) => {
    if (!game.motion.enabled || kind === 'orb' || by === 'ship') return;
    const e = world.get(entityId), power = Math.min(1, speed / 20);
    if (e) trails.delete(e);
    if (water) { plunge(x, y, z, Math.max(0.2, power)); if (e?.kind === 'villager') { sunk.push({ x, y, z, t: 0 }); } return; }
    if (e?.kind === 'villager' && from) { // rolls on to where the sim has already put them
      const far = Math.hypot(e.x - x, e.y - y), dir = Math.sign((from.vx - from.vy) || 1);
      tumbles.set(e, { t: 0, dur: 0.35 + far * 0.24, from: [x, y, z], to: [e.x, e.y, e.z], h: Math.min(1.8, speed * 0.075), dir, turns: Math.max(1, Math.round(far * 0.7)), hit: 0, dead: !(e.hp > 0) });
    }
    if (speed < 5) return;
    const heft = e ? heftOf(e) : 0.8;
    thud(x, y, z, power * (0.45 + 0.55 * heft));
    if (speed > 9) scar(x, y, 3 + Math.round(4 * power * (0.4 + heft)));
    if (kind === 'tree') { // limbs snap off and leaves come down
      const m = motes();
      if (m?.seen(x, y, z)) for (let i = 0; i < 16; i++) m.make({ x, y, z, u: (m.rnd(1) - 0.5) * 26, v: 4 + m.rnd(2) * 16, du: (m.rnd(3) - 0.5) * 150, dv: 40 + m.rnd(4) * 80, fall: 240, floor: 0, life: 1.3, size: 1 + (m.rnd(5) * 2.4 | 0), trail: true, colors: i % 3 ? COLORS.wood : COLORS.leaf, depth: 0.6 });
      particles.leaves(x, y, z + 3, { n: 14, ground: z });
    }
    if (kind === 'rock' || kind === 'tree') knockProps(x, y, 0.75 + power * 0.4, from);
    if (speed > HEAVY) heavy(x, y, z, power * (0.4 + 0.6 * heft));
  });
  /** A later bounce of a rock or a tree. */
  events.on('bounce', ({ entityId, x, y, z, speed, vx, vy }) => {
    if (!game.motion.enabled) return;
    thud(x, y, z, Math.min(0.5, speed / 30));
    scar(x, y, 3);
    knockProps(x, y, 0.7, { vx, vy });
    sound('landed-rock', x, y, z, 0.24, 0.2);
    const e = world.get(entityId);
    if (e) trails.delete(e);
  });
  events.on('skip', ({ entityId, x, y, z, n }) => {
    if (!game.motion.enabled) return;
    trails.delete(world.get(entityId));
    const f = game.systems.hand.state.flights.get(entityId);
    if (f && !game.motion.reduced) camera.glimpse?.(x + f.vx * 0.5, y + f.vy * 0.5, z); // keep it in sight as it goes
    plunge(x, y, z, 0.12);
    sound('splash', x, y, z, 0.34, Math.max(0.05, 0.4 - n * 0.06));
  });
  events.on('hit', ({ entityId, x, y, z, speed, buildingId }) => { // a rock against a house: tiles and plaster fly
    if (!game.motion.enabled) return;
    trails.delete(world.get(entityId)); // it comes down somewhere else now
    const m = motes(), power = Math.min(1, speed / 18), b = world.get(buildingId);
    if (m?.seen(x, y, z)) {
      for (let i = 0; i < 12 + power * 22; i++) m.make({ x, y, z, u: (m.rnd(1) - 0.5) * 10, v: m.rnd(2) * 8, du: (m.rnd(3) - 0.5) * 150, dv: 30 + m.rnd(4) * 110 * power, fall: 260, floor: -(z - world.heightAt(x, y)) * 8 - 6, life: 1.4, size: m.rnd(5) < 0.5 ? 2 : 1, trail: true, colors: b?.type === 'field' ? COLORS.dust : i % 3 ? COLORS.tile : COLORS.wood, depth: 3 });
      for (let i = 0; i < 6; i++) m.make({ x, y, z, u: (m.rnd(6) - 0.5) * 16, v: m.rnd(7) * 10, dv: 14, du: (m.rnd(8) - 0.5) * 30, drag: 1.5, life: 1, size: 6, alpha: 200, look: 'puff', colors: COLORS.dust, depth: 3 });
    }
    sound('building-destroyed', x, y, z, 0.3 + 0.3 * power, 0.4);
    heavy(x, y, z, power);
  });
  events.on('villager-died', ({ id }) => {
    const v = world.get(id);
    if (game.motion.enabled && v) soul(v, v.sinking || wet(v.x, v.y) ? 0.9 : 1.3);
  });

  let drag = 0, dragPace = 1; // real seconds for which time runs slowly, and how slowly
  /** Time holds its breath and the ground shakes. */
  function heavy(x, y, z, power) {
    if (calm() || !motes()?.seen(x, y, z, 0)) return;
    pause = Math.max(pause, 0.035 + 0.055 * power);
    game.motion.shake(1.6 + 2.4 * power, x, y, z);
  }
  function knockProps(x, y, r, v) {
    const down = game.scenery.knock?.(x, y, r, v?.vx ?? 0, v?.vy ?? 0) ?? 0;
    if (down) sound('landed-pile', x, y, world.heightAt(x, y), 0.4, 0.5);
  }

  return {
    clear() { trails = new Map(); tumbles = new Map(); scars = []; rings = []; souls = []; sunk = []; pause = drag = 0; },
    /** How fast time runs this frame: 0.04 during the blink after a heavy blow, less than 1 while it drags (slow), else 1. */
    pace(dt) { if (pause > 0) { pause -= dt; return 0.04; } if (drag > 0) { drag -= dt; return dragPace; } return 1; },
    /** Lets time run at `share` of its speed for `seconds`: for something at (x, y, z) that must not be missed.
     * The sim's ticks are the same ones, only later. */
    slow(share, seconds, x, y, z) { if (calm() || !motes()?.seen(x, y, z, 0)) return; dragPace = share; drag = seconds; },
    get souls() { return souls; }, get scars() { return scars; }, get rings() { return rings; },
    tumbling: (e) => tumbles.has(e),

    /** Where a tumbling e is drawn, or null. */
    at(e, alpha) {
      const q = tumbles.size ? tumbles.get(e) : null;
      if (!q) return null;
      const u = Math.min(1, (q.t + alpha / 30) / q.dur), s = 1 - (1 - u) * (1 - u);
      // two hops, the second lower, then the slide's end
      const hop = u < 0.5 ? 4 * (u / 0.5) * (1 - u / 0.5) : u < 0.8 ? 1.2 * ((u - 0.5) / 0.3) * (1 - (u - 0.5) / 0.3) : 0;
      const x = q.from[0] + (q.to[0] - q.from[0]) * s, y = q.from[1] + (q.to[1] - q.from[1]) * s;
      return { x, y, z: Math.max(world.heightAt(x, y), q.from[2] + (q.to[2] - q.from[2]) * s) + hop * q.h };
    },
    /** e's sprite in the air or rolling: whole somersaults about its middle. */
    sprite(e, alpha) {
      const q = tumbles.get(e);
      if (q) {
        const u = Math.min(1, (q.t + alpha / 30) / q.dur), hops = u < 0.05 || (u > 0.49 && u < 0.54);
        if (hops) return squashSprite(e.sprite, 2);
        return turnSprite(e.sprite, Math.round((q.dir * q.turns * 2 * Math.PI * (1 - (1 - u) ** 1.6)) / ROT_STEP));
      }
      const f = game.systems.hand.state.flights.get(e.id), speed = Math.hypot(e.vx ?? 0, e.vy ?? 0);
      if (!f?.thrown || speed < 1 || !e.sprite || e.kind === 'orb') return e.sprite;
      const dir = Math.sign(e.vx - e.vy) || 1, w = TURN * Math.min(1.2, 0.35 + speed / 14) * (e.kind === 'tree' ? 0.6 : 1);
      return turnSprite(e.sprite, Math.round((dir * w * ((f.t ?? 0) + alpha / 30)) / ROT_STEP));
    },
    /** A tree that was thrown lies where it fell. */
    lying: (e) => (e.lying && !e.held ? rotateSprite(e.sprite, e.lying * 11, 'anchor') : null),

    update(dt) {
      time += dt;
      for (const [e, q] of tumbles) {
        q.t += dt;
        const u = q.t / q.dur, x = q.from[0] + (q.to[0] - q.from[0]) * Math.min(1, 1 - (1 - u) ** 2), y = q.from[1] + (q.to[1] - q.from[1]) * Math.min(1, 1 - (1 - u) ** 2);
        if (!q.hit && u >= 0.5) { q.hit = 1; game.motion.dust(x, y, world.heightAt(x, y), { n: 6, power: 1 }); sound('landed-person', x, y, undefined, 0.2, 0.2); if (Math.hypot(q.to[0] - x, q.to[1] - y) > 0.3) scar(x, y, 2, (q.to[0] - x) * 0.8, (q.to[1] - y) * 0.8); }
        if (u > 0.8 && u < 1) game.motion.dust(x, y, world.heightAt(x, y), { n: 1, power: 0.6 });
        if (u >= 1 || world.get(e.id) !== e || e.held) tumbles.delete(e);
      }
      for (const [e, r] of trails) {
        r.t += dt;
        if (world.get(e.id) !== e || e.held || !e.airborne) { trails.delete(e); continue; }
        r.p.push([e.x, e.y, (e.z ?? 0) + (e.kind === 'tree' ? 2 : 0.6)]);
        if (r.p.length > TRAIL) r.p.shift();
      }
      for (const s of scars) s.t += dt;
      while (scars.length && scars[0].t > SCAR_LIFE) scars.shift();
      for (const r of rings) r.t += dt;
      rings = rings.filter((r) => r.t < r.life);
      for (const s of souls) s.t += dt;
      souls = souls.filter((s) => s.t < s.life);
      const m = motes();
      for (const s of souls) if (s.t > 0 && m && Math.floor(s.t * 9) !== Math.floor((s.t - dt) * 9)) m.make({ x: s.x, y: s.y, z: s.z, u: (m.rnd(1) - 0.5) * 12, v: 60 * (s.t / s.life) ** 2 + m.rnd(2) * 12, dv: 8, life: 0.9, look: 'mote', colors: COLORS.steam, depth: 41 });
      for (const s of sunk) { // bubbles and rings where someone went under
        const was = s.t;
        s.t += dt;
        if (Math.floor(s.t / 0.55) !== Math.floor(was / 0.55)) rings.push({ x: s.x, y: s.y, z: s.z, t: 0, life: 1.2, r: 9, id: nextId-- });
        if (m && Math.floor(s.t * 7) !== Math.floor(was * 7)) m.make({ x: s.x, y: s.y, z: s.z, u: (m.rnd(3) - 0.5) * 9, v: m.rnd(4) * 3, dv: 5, life: 0.4, size: m.rnd(5) < 0.5 ? 2 : 1, colors: COLORS.steam });
      }
      sunk = sunk.filter((s) => s.t < 4);
    },

    draw(ctx, alpha) {
      for (const s of scars) ctx.list.push(s);
      for (const r of rings) { r.sortDepth = r.x + r.y - 0.5; r.draw = paintRing; ctx.list.push(r); }
      for (const s of souls) ctx.list.push(s);
      let k = 0;
      for (const [e, r] of trails) {
        if (k < marks.length) { // closes in on the spot as the thing comes down
          const left = Math.max(0, 1 - (r.t + alpha / 30) / r.T);
          marks[k++].push(ctx.list, world, r.land.x, r.land.y, 0.4 + 1.1 * left, 'hand-glow', time * 2);
        }
        if (Math.hypot(e.vx ?? 0, e.vy ?? 0) < FAST || r.p.length < 2) continue;
        ctx.list.push({ x: e.x, y: e.y, z: e.z, id: nextId, sortDepth: e.x + e.y - 0.01, draw: (c) => streak(c, r.p, r.kind === 'tree' ? 9 : 4) });
      }
    },
  };

  /** Three lines of light dragged behind, thinning out toward the tail. */
  function streak(ctx, p, wide) {
    for (let k = 1; k < p.length; k++) {
      const a = ctx.toView(...p[k - 1]), b = ctx.toView(...p[k]), n = Math.max(1, Math.abs(b.vx - a.vx), Math.abs(b.vy - a.vy)), age = k / p.length;
      const len = Math.hypot(b.vx - a.vx, b.vy - a.vy) || 1, nx = -(b.vy - a.vy) / len, ny = (b.vx - a.vx) / len;
      for (const side of [-1, 0, 1]) {
        if (side && age < 0.45) continue;
        for (let i = 0; i < n; i++) {
          const X = Math.round(a.vx + ((b.vx - a.vx) * i) / n + nx * side * wide), Y = Math.round(a.vy + ((b.vy - a.vy) * i) / n + ny * side * wide);
          if (X >= 0 && Y >= 0 && X < ctx.w && Y < ctx.h) mix(ctx.buf, Y * ctx.w + X, STREAK[side ? 2 : age > 0.7 ? 0 : 1], Math.round(200 * age * (side ? 0.6 : 1)));
        }
      }
    }
  }
}
