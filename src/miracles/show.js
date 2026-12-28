// How a miracle looks: the pieces of the show and the order they come in. Looks only: it runs on sim
// ticks so every replay looks the same, but it never writes to the world or draws from game.rng.
//
//   ground.js   soot, embers, wet earth        blaze.js    flames, smoke, firelight
//   sky.js      clouds, rain, rainbow, dark    sprouts.js  flowers, stumps, craters
//   motes.js    sparks, steam, signs
import { TUNING } from './tuning.js';
import { FX } from './fx.js';
import { getSprite } from '../art/registry.js';
import { createGround } from './ground.js';
import { createMotes, COLORS } from './motes.js';
import { createBlaze } from './blaze.js';
import { createSky } from './sky.js';
import { createSprouts, split } from './sprouts.js';
import { add, dim, glow, hash, hex, mix, rgb } from './paint.js';
import { GROUND } from '../terrain/cache.js';

const HEAL_TIME = 3.6, BEAM_TIME = 3.2, DROP_TIME = 0.62;
const DROP_FROM = 150; // px
const COMET = { u: 210, v: 330 }; // where a meteor comes from, px from its mark
const TOP = 43, FOAM = 4.2; // px from the temple's foot to its flame; seconds a wave runs
const PX = 22.627; // px a tile of radius spans to each side on screen

export function createShow(game, { isWet }) {
  const { world } = game;
  const motes = createMotes(game), ground = createGround(game), sky = createSky(game), sprouts = createSprouts(game, { isWet });
  const blaze = createBlaze(game, { motes, ground, isWet });
  let rains = [], heals = [], beams = [], drops = [], comets = [], waves = [];
  let arcs = [], foams = []; // lightning from thing to thing; waves at sea
  let turns = []; // things that go on for a while: { left, every, next, fn }
  const often = (secs, every, fn) => turns.push({ left: secs, every, next: 0, fn });
  const calm = () => !game.motion?.enabled;
  let quakes = []; // aftershocks: { x, y, at, power }
  let blessed = []; // spots that glitter now and then: { x, y, left }
  let time = 0, mapRef = null, beat = 0;
  const surf = (x, y) => (world.inBounds(Math.floor(x), Math.floor(y)) ? game.surface.get().surf[Math.floor(y) * world.w + Math.floor(x)] : 0);
  const R = motes.rnd;
  const shake = (power, x, y) => game.motion?.enabled && game.motion.shake(power, x, y, world.heightAt(x, y));

  /** A ring of dust running outward. */
  function puffs(x, y, n, speed, colors = COLORS.dust, size = 5) {
    if (!motes.seen(x, y, surf(x, y))) return;
    for (let i = 0; i < n; i++) {
      const a = ((i + R(1) * 0.6) / n) * 6.2832, s = speed * (0.7 + R(2) * 0.6);
      motes.make({ x, y, z: surf(x, y), u: Math.cos(a) * 5, v: -Math.sin(a) * 2.5, du: Math.cos(a) * s, dv: -Math.sin(a) * s * 0.5 + 4, drag: 2.6, life: 0.7 + R(3) * 0.6, size: size + (R(4) > 0.5 ? 1 : 0), look: 'puff', alpha: 200, colors, depth: Math.sin(a) * 0.8 });
    }
  }
  function burst(x, y, n, { up = 90, wide = 60, colors = COLORS.ember, size = 1, z = surf(x, y), v = 3, life = 0.9 } = {}) {
    if (!motes.seen(x, y, z)) return;
    for (let i = 0; i < n; i++) motes.make({ x, y, z, v, du: (R(1) - 0.5) * 2 * wide, dv: up * (0.35 + R(2) * 0.75), fall: 190, floor: -6, life: life * (0.6 + R(3) * 0.7), size: size + (R(4) > 0.75 ? 1 : 0), colors, trail: true, depth: 0.5 });
  }
  /** Flowers over a circle, opening outward from the middle. */
  function bloom(x, y, r, n, per = 0.18, wait = 0.35) {
    for (let i = 0; i < n; i++) { const a = R(1) * 6.2832, d = Math.sqrt(R(2)) * r; sprouts.flower(x + Math.cos(a) * d, y + Math.sin(a) * d, wait + d * per); }
  }

  const show = {
    motes, ground, blaze, sky, sprouts,
    /** What stays on the ground: craters and ponds, flowers, scorched and greener grass. */
    save: () => ({ blessed, ground: ground.save(), sprouts: sprouts.save() }),
    load(s) { if (!s) return; blessed = s.blessed; ground.load(s.ground); sprouts.load(s.sprouts); },
    clear() { rains = []; heals = []; beams = []; drops = []; arcs = []; foams = []; turns = []; comets = []; waves = []; quakes = []; blessed = []; motes.clear(); ground.clear(); blaze.clear(); sky.clear(); sprouts.clear(); },
    /** Forgets everything when a new map has been loaded. Called before anything new is shown. */
    sync() { if (world.height !== mapRef) { mapRef = world.height; show.clear(); } },
    /** Which effects are on screen or on their way, for checks. */
    active: () => ({ rain: rains.length > 0, heal: heals.length > 0, bounty: beams.length > 0, fire: blaze.burning.size + blaze.grass.length > 0, meteor: comets.length > 0 }),

    rain(x, y, secs = TUNING.rain.duration, big = false) { const radius = TUNING.rain.radius * (big ? TUNING.mighty.reach : 1); rains.push({ x, y, r: radius, t: 0, end: secs, big, cloud: sky.rain(x, y, radius, secs, big), fields: new Map() }); },

    fire(x, y, big = false) {
      blaze.spill(x, y, TUNING.fire.radius * (big ? TUNING.mighty.reach : 1) + 0.7, 0.42);
      sprouts.scorch(x, y, TUNING.fire.radius + 0.4);
      burst(x, y, 34, { up: 130, wide: 70, v: 2 });
      puffs(x, y, 9, 46, COLORS.soot, 5);
      waves.push({ x, y, t: 0, life: 0.4, r: TUNING.fire.radius + 0.6, c: [255, 130, 30] });
      shake(0.9, x, y);
    },

    heal(x, y, big = false) {
      const r = TUNING.heal.radius * (big ? TUNING.mighty.reach : 1);
      heals.push({ x, y, t: 0, r });
      bloom(x, y, r, big ? 110 : 60);
      if (big) for (let k = 0; k < 3; k++) waves.push({ x, y, t: -0.35 - k * 0.7, life: 1, r: r + 1, c: [255, 210, 110] });
    },

    /** A mighty one: it lands with a burst of its own light, whatever it is. */
    might(miracle, x, y) { show.flare(miracle, x, y, 1); waves.push({ x, y, t: -0.1, life: 0.8, r: 8, c: [255, 224, 140] }); },
    /** The bar is full: the temple flame leaps up. */
    kindle(t) {
      const z = (t.z ?? 0) + TOP / 8;
      burst(t.x, t.y, 40, { z, up: 150, wide: 90, colors: COLORS.gold, size: 2, life: 1.3 });
      for (let k = 0; k < 3; k++) waves.push({ x: t.x, y: t.y, t: -k * 0.2, life: 0.8, r: 4 + k, c: [255, 210, 110] });
    },
    /** While it is full: a roaring flame on the temple, and fire round every waiting orb. */
    blazeUp(ctx, t, pedestals) {
      if (!t) return;
      const z = t.z ?? 0, d = t.x + t.y + 0.4, p = view(ctx, t.x, t.y, z + TOP / 8), beat = 0.85 + 0.15 * Math.sin(time * 9);
      if (p.vx < -160 || p.vy < -160 || p.vx > ctx.w + 160 || p.vy > ctx.h + 160) return;
      for (const [u, v, size, seed] of [[0, 0, 3, 0.1], [-6, -2, 2, 0.45], [7, -3, 2, 0.8], [0, 4, 2, 0.6]]) blaze.flame(ctx, t.x, t.y, z, u, TOP + v, size, seed, d + v * 0.001, true);
      ctx.list.push({ x: t.x, y: t.y, z, id: -9500100, sortDepth: d + 0.02, draw: (c, vx, vy) => glow(c, vx, vy - TOP - 14, 74, 60, (110 * beat) | 0, (84 * beat) | 0, (30 * beat) | 0) });
      for (const [i, o] of pedestals.entries()) {
        const e = o.orbId !== null ? world.get(o.orbId) : null;
        if (!e || e.held) continue;
        for (const [u, v, size] of [[0, 3, 2], [-7, 0, 1], [7, 0, 1]]) blaze.flame(ctx, e.x, e.y, e.z, u, v, size, (i * 0.17 + u * 0.05 + 1) % 1, o.x + o.y - 0.05, true); // behind it: the picture in the glass stays clear
      }
    },
    /** Every tick while it is full. */
    crackle(t) { if (R(1) < 0.5) blaze.ember(t.x, t.y, (t.z ?? 0) + TOP / 8, 8, 10); },

    /** Lightning leaps from one thing to the next. */
    arc(ax, ay, bx, by) { arcs.push({ ax, ay, bx, by, t: 0, seed: Math.round(ax * 31 + by * 17) }); },
    /** The foot of a fire tornado passes here. */
    singe(x, y) { ground.burn(x, y, 0.8, 235, 6); blaze.spill(x, y, 0.9, 0.3); burst(x, y, 5, { up: 170, wide: 60 }); },

    /** The crop of field f turns to gold. */
    gild(f) { for (let i = 0; i < 40; i++) { const x = f.tx + 0.2 + R(1) * (f.fw - 0.4), y = f.ty + 0.2 + R(2) * (f.fh - 0.4); motes.make({ x, y, z: surf(x, y), v: 2, dv: 50 + R(3) * 40, fall: 90, floor: 0, life: 1.2, size: 2, look: 'mote', colors: COLORS.gold, wait: R(4) * 0.5, depth: 0.3 }); } },
    /** Music pours out of the tavern. */
    sing(x, y, secs) { often(secs, 0.16, () => motes.sign({ x: x + (R(1) - 0.5) * 2.6, y: y + (R(2) - 0.5) * 2.6, z: surf(x, y) }, R(3) < 0.75 ? 'note' : 'heart', { life: 1.5 + R(4), up: 26 + R(5) * 18 })); },
    /** The mill takes the bolt and runs with it. */
    whirl(x, y) { const z = surf(x, y) + 5; burst(x, y, 40, { z, up: 90, wide: 130, colors: COLORS.violet, size: 2, life: 1.1 }); often(6, 0.12, () => burst(x, y, 2, { z, up: 50, wide: 120, colors: COLORS.gold })); },
    /** Paper lanterns go up, one after the other. */
    lanterns(x, y, n) { show.flare('fire', x, y, 0.25); often(n * 0.28, 0.28, () => { if (!calm()) game.systems.voyage?.lights?.lantern(x + (R(1) - 0.5) * 4, y + (R(2) - 0.5) * 4); }); },
    /** Fish leap all over the water within r of (x, y). */
    shoal(x, y, r, n) { often(n * 0.16, 0.16, () => { if (!calm()) for (let k = 0; k < 14; k++) { const a = R(1) * 6.2832, d = Math.sqrt(R(2)) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d; if (surfWet(px, py)) { game.scenery.life.leap?.(px, py); break; } } }); },
    /** A heap of fish slaps down. */
    flop(x, y) { burst(x, y, 14, { up: 90, wide: 60, colors: COLORS.water, size: 2 }); puffs(x, y, 5, 26, COLORS.steam, 3); },
    /** Something great went into the sea: a column of water, and a wave to the shores. */
    wave(x, y, r) {
      foams.push({ x, y, t: 0, r });
      shake(4, x, y);
      for (const [wait, power] of [[0.3, 3], [0.8, 2]]) quakes.push({ x, y, at: time + wait, power });
      burst(x, y, 70, { up: 300, wide: 110, colors: COLORS.water, size: 3, life: 1.9 });
      burst(x, y, 40, { up: 190, wide: 190, colors: COLORS.steam, size: 2, life: 1.6 });
      puffs(x, y, 26, 160, COLORS.steam, 7);
      often(1.4, 0.05, () => motes.make({ x, y, z: surf(x, y), u: (R(1) - 0.5) * 34, v: 2, dv: 150 + R(2) * 90, fall: 120, life: 1.7, size: 7, look: 'puff', alpha: 230, colors: COLORS.steam }));
    },
    /** Entity e has been mended (`saved`: from the very edge). */
    mended(e, saved) {
      const top = e.sprite?.ay ?? 14;
      for (let i = 0; i < (e.kind === 'building' ? 9 : 4); i++) motes.make({ x: e.x, y: e.y, z: e.z ?? 0, u: (R(1) - 0.5) * (e.sprite?.w ?? 10), v: R(2) * top * 0.7, dv: 14 + R(3) * 12, life: 1 + R(4), size: 2, look: 'mote', colors: COLORS.gold, wait: R(5) * 0.5, depth: 1.2 });
      if (saved) motes.sign(e, 'heart', { life: 2.4, wait: 0.5 });
    },

    /** Nobody saw it: a closed eye hangs over the spot, and what was given fades to grey. */
    unseen(x, y) {
      const z = surf(x, y);
      motes.sign({ x, y, z }, 'unseen', { life: 3.4, up: 34 });
      puffs(x, y, 12, 26, COLORS.steam, 5);
    },

    /** Where a kind miracle fell: the grass stays green and flowers stand in a ring, for minutes. */
    bless(x, y, r) {
      ground.green(x, y, r + 0.9);
      if (blessed.some((b) => Math.hypot(b.x - x, b.y - y) < 2)) return;
      sprouts.ring(x, y, 0.3);
      blessed.push({ x, y, left: 240 });
      if (blessed.length > 8) blessed.shift();
    },

    /** An orb thrown hard streaks: a tail of its own light. */
    trail(e, miracle, force) {
      if (!motes.seen(e.x, e.y, e.z)) return;
      const c = HUES[miracle] ?? COLORS.gold, n = 2 + Math.round(force * 5), z0 = e.z ?? 0;
      for (let i = 0; i < n; i++) {
        const back = (i / n) * 0.034;
        motes.make({ x: e.x - (e.vx ?? 0) * back, y: e.y - (e.vy ?? 0) * back, z: z0 - (e.vz ?? 0) * back, u: (R(1) - 0.5) * 5, v: 6 + (R(2) - 0.5) * 6, du: (R(3) - 0.5) * 12, dv: (R(4) - 0.5) * 12, life: 0.25 + force * 0.5 * (0.6 + R(5) * 0.6), size: 2 + Math.round(force * 3 * R(6)), look: i % 3 ? 'puff' : 'mote', alpha: 235, colors: c });
      }
    },
    /** It breaks where it hits: the harder the throw, the bigger the splash of light. */
    flare(miracle, x, y, force) {
      const c = HUES[miracle] ?? COLORS.gold, l = c[1];
      burst(x, y, Math.round(16 + 46 * force), { up: 90 + 130 * force, wide: 50 + 110 * force, colors: c, size: 1 + Math.round(force), v: 4, life: 0.8 + force * 0.5 });
      puffs(x, y, Math.round(6 + 12 * force), 50 + 90 * force, c, 4);
      for (let k = 0; k < 1 + Math.round(force * 2); k++) waves.push({ x, y, t: -k * 0.13, life: 0.5, r: 2 + 3.6 * force, c: [l & 255, (l >>> 8) & 255, (l >>> 16) & 255] });
      shake(1 + 2 * force, x, y);
    },

    bounty(x, y, big = false) { for (const [dx, dy] of big ? [[0, 0], [1.9, -1.9], [-1.9, 1.9]] : [[0, 0]]) beams.push({ x: x + dx, y: y + dy, z: surf(x + dx, y + dy), t: 0 }); },
    /** `kind` will land at (x, y) in `wait` seconds. */
    drop(kind, x, y, wait) { drops.push({ kind, x, y, z: surf(x, y), t: DROP_TIME - wait, item: null }); },

    lightning(x, y, first) { sky.darken([0.4, 0.42, 0.62], first * 0.7, 0.8, 1.6); },
    /** Stroke i has hit. */
    strike(x, y, i, harmless = false) {
      shake(i ? 1.4 : 3.4, x, y);
      if (i || harmless) return;
      ground.burn(x, y, 0.95, 255, 5);
      for (let k = 0; k < 6; k++) { // scorched fingers run out from the mark
        const a = hash(k, 3, Math.round(x * 9)) * 6.28;
        for (let d = 0.8; d < 1.9; d += 0.28) ground.burn(x + Math.cos(a + d * 0.35) * d, y + Math.sin(a + d * 0.35) * d, 0.24 - d * 0.05, 230, 3);
      }
      sprouts.scorch(x, y, 1.3);
      burst(x, y, 26, { up: 120, wide: 90, colors: COLORS.violet });
      puffs(x, y, 8, 50, COLORS.soot, 4);
    },
    /** Bolt or not, building b was hit right on the roof: tiles and sparks fly. */
    crack(b, x, y) {
      const z = (b.z ?? 0) + (b.sprite ? b.sprite.ay / 8 : 2) * 0.6;
      burst(b.x, b.y, 24, { z, up: 120, wide: 100, colors: b.owner === 'rival' ? COLORS.stone : COLORS.tile, size: 2, life: 1.2 });
      burst(b.x, b.y, 16, { z, up: 90, wide: 80, colors: COLORS.violet });
      blaze.smoulder(b.x, b.y, 14, 4, 0.4);
    },
    /** The blast from (x, y) hits building b: bits fly off the far side; `fell`: it comes down. */
    shatter(b, x, y, fell) {
      const z = (b.z ?? 0) + 1.2, c = b.owner === 'rival' ? COLORS.stone : COLORS.tile;
      burst(b.x, b.y, fell ? 40 : 14, { z, up: fell ? 170 : 90, wide: fell ? 130 : 80, colors: c, size: 2, life: fell ? 1.6 : 1.1 });
      if (!fell) return;
      const big = b.type === 'temple';
      puffs(b.x, b.y, big ? 30 : 18, big ? 150 : 100, COLORS.dust, 7);
      for (let i = 0; i < (big ? 26 : 10); i++) motes.make({ x: b.x, y: b.y, z: b.z ?? 0, u: (R(1) - 0.5) * (b.sprite?.w ?? 60) * 0.8, v: R(2) * (b.sprite?.ay ?? 30) * 0.7, du: (R(3) - 0.5) * 40, dv: 8 + R(4) * 26, drag: 0.9, life: 1.6 + R(5) * 1.4, size: 7, look: 'puff', alpha: 220, colors: COLORS.dust, wait: R(6) * 0.35, depth: 1.5 });
      blaze.smoulder(b.x, b.y, big ? 70 : 45, big ? 7 : 6, big ? 0.16 : 0.26);
      if (big) quakes.push({ x: b.x, y: b.y, at: time + 0.35, power: 4 }, { x: b.x, y: b.y, at: time + 0.8, power: 3 });
    },
    /** Tree e was hit: it cracks down the middle. */
    splitTree(e) {
      e.struck = true; // kept with the game; the picture (split) is made again after loading
      if (e.sprite && !e.split) { e.split = true; e.sprite = split(e.sprite); }
      burst(e.x, e.y, 16, { up: 110, wide: 80, colors: COLORS.wood, size: 2, v: 12, life: 1.1 });
    },

    /** `small`: one of a shower. */
    meteor(x, y, fall, small = false) {
      comets.push({ x, y, z: surf(x, y), t: 0, fall, small });
      if (!small) sky.darken([0.86, 0.56, 0.5], fall * 0.8, 0.5, 2);
    },
    impact(x, y, small = false) {
      const z = surf(x, y);
      if (small) {
        shake(2.4, x, y);
        ground.burn(x, y, 1.2, 255, 10);
        sprouts.scorch(x, y, 1.3);
        blaze.spill(x, y, 1.6, 0.3);
        blaze.smoulder(x, y, 26, 4, 0.4);
        puffs(x, y, 14, 100, COLORS.stone, 5);
        burst(x, y, 34, { up: 180, wide: 100, size: 2, life: 1.1 });
        burst(x, y, 14, { up: 150, wide: 90, colors: COLORS.stone, size: 2, life: 1.2 });
        waves.push({ x, y, t: 0, life: 0.45, r: 3, c: [255, 170, 90] });
        return;
      }
      shake(4, x, y);
      for (const [wait, power] of [[0.2, 3.6], [0.45, 2.8], [0.8, 2], [1.3, 1.2]]) quakes.push({ x, y, at: time + wait, power });
      blaze.smoulder(x, y, 60, 6, 0.24);
      ground.burn(x, y, 3.1, 255, 14);
      sprouts.scorch(x, y, 3.4);
      sprouts.crater(x, y, world.query({ kind: 'building', x, y, r: 3.5 }).some((b) => b.tx !== undefined && x > b.tx - 0.3 && y > b.ty - 0.3 && x < b.tx + b.fw + 0.3 && y < b.ty + b.fh + 0.3));
      blaze.spill(x, y, 3.7, 0.3);
      if (motes.seen(x, y, z, 200)) game.fx.spawn(...withPlace(FX.explosion(Math.round(x * 31 + y * 17)), x, y, z));
      puffs(x, y, 22, 150, COLORS.stone, 6);
      puffs(x, y, 14, 70, COLORS.soot, 6);
      burst(x, y, 44, { up: 210, wide: 120, size: 2, life: 1.3 });
      burst(x, y, 26, { up: 190, wide: 110, colors: COLORS.stone, size: 2, life: 1.5 });
      for (let i = 0; i < 12; i++) blaze.smoke(x, y, z, 10 + i * 5, 7, COLORS.soot);
      waves.push({ x, y, t: 0, life: 0.55, r: 5.4, c: [255, 170, 90] });
    },

    /** A tree burnt to nothing: a black stump until the sapling comes. */
    burnt(e, secs) {
      sprouts.stump(e.x, e.y, e.z ?? surf(e.x, e.y), secs, e.id);
      burst(e.x, e.y, 12, { up: 60, wide: 45, v: 10 });
      for (let i = 0; i < 5; i++) blaze.smoke(e.x, e.y, e.z ?? 0, 6 + i * 4, 5, COLORS.soot);
    },
    regrown(id, x, y) { sprouts.unstump(id); burst(x, y, 5, { up: 40, wide: 24, colors: COLORS.leaf }); },

    update(dt) {
      show.sync();
      time += dt; beat++;
      const slow = beat % 6 === 0;
      for (const r of rains) {
        r.t += dt;
        const hard = sky.pour(r.cloud);
        if (slow && hard > 0.2) {
          ground.soak(r.x, r.y, r.r + 0.2, Math.min(255, 90 + r.t * 70));
          for (const f of world.query({ kind: 'building', x: r.x, y: r.y, r: r.r + 1 })) {
            if (f.type !== 'field' || !(f.growth >= 0)) continue;
            const g = Math.floor(f.growth * 4), was = r.fields.get(f.id);
            r.fields.set(f.id, g);
            if (was !== undefined && g > was) leap(f);
          }
        }
        if (hard > 0.3 && R(1) < dt * TUNING.rain.flowers * 2) bloom(r.x, r.y, r.r, 1, 0, 0);
        if (r.t >= r.end) {
          const l = game.renderer.light.now;
          if (l.tint[1] > 0.8 && !rains.some((o) => o !== r && o.t < o.end)) sky.rainbow(r.x, r.y, r.big);
          if (r.big) for (let i = 0; i < 110; i++) { const a = R(1) * 6.2832, d = Math.sqrt(R(2)) * r.r; sprouts.flower(r.x + Math.cos(a) * d, r.y + Math.sin(a) * d, d * 0.15, { life: 420 }); } // they stand for a day
          else bloom(r.x, r.y, r.r, 9, 0.12, 0.2);
        }
      }
      rains = rains.filter((r) => r.t < r.end);
      for (const h of heals) {
        h.t += dt;
        if (h.t < HEAL_TIME - 1.2 && motes.seen(h.x, h.y, 0)) for (let i = 0; i < 2; i++) {
          const a = R(1) * 6.2832, d = Math.sqrt(R(2)) * h.r * Math.min(1, h.t * 1.6), x = h.x + Math.cos(a) * d, y = h.y + Math.sin(a) * d;
          motes.make({ x, y, z: surf(x, y), dv: 20 + R(3) * 16, sway: 3, life: 1.3 + R(4) * 0.9, size: 1 + Math.round(R(5)), look: 'mote', colors: R(6) > 0.72 ? COLORS.pink : COLORS.gold });
        }
      }
      heals = heals.filter((h) => h.t < HEAL_TIME);
      for (const b of beams) {
        b.t += dt;
        if (b.t < BEAM_TIME - 0.8 && motes.seen(b.x, b.y, b.z)) motes.make({ x: b.x, y: b.y, z: b.z, u: (R(1) - 0.5) * 70, v: 20 + R(2) * 130, dv: -26 - R(3) * 20, sway: 4, life: 1.2, size: 2, look: 'mote', colors: COLORS.gold, depth: 2 });
      }
      beams = beams.filter((b) => b.t < BEAM_TIME);
      for (const d of drops) {
        d.t += dt;
        if (d.t >= DROP_TIME) { puffs(d.x, d.y, 7, 34, COLORS.dust, 3); burst(d.x, d.y, 5, { up: 60, wide: 34, colors: d.kind === 'wood' ? COLORS.wood : d.kind === 'melon' ? COLORS.leaf : COLORS.gold }); }
      }
      drops = drops.filter((d) => d.t < DROP_TIME);
      for (const c of comets) {
        c.t += dt;
        const k = path(c);
        if (c.t < c.fall && motes.seen(c.x, c.y, c.z, 400)) for (let i = 0; i < (c.small ? 5 : 12); i++) {
          const back = i * 0.007, u = COMET.u * (k + back), v = COMET.v * (k + back);
          motes.make({ x: c.x, y: c.y, z: c.z, u: u + (R(1) - 0.5) * 12, v: v + (R(2) - 0.5) * 12, du: 26 + R(3) * 24, dv: 40 + R(4) * 30, drag: 1, life: 0.4 + R(5) * 0.55, size: (c.small ? 5 : 7) - (i >> 2), look: 'puff', alpha: 230, colors: i > 9 ? COLORS.soot : COLORS.ember, depth: 6 });
        }
      }
      comets = comets.filter((c) => c.t < c.fall);
      for (const q of quakes) if (time >= q.at) shake(q.power, q.x, q.y);
      quakes = quakes.filter((q) => time < q.at);
      for (const b of blessed) {
        b.left -= dt;
        if (R(1) < dt * 1.6 && motes.seen(b.x, b.y, 0)) { const a = R(2) * 6.2832; motes.make({ x: b.x + Math.cos(a) * 1.3, y: b.y + Math.sin(a) * 1.3, dv: 9, sway: 2, life: 1.8, size: 2, look: 'mote', colors: R(3) > 0.5 ? COLORS.gold : COLORS.pink }); }
      }
      if (blessed.length && blessed[0].left <= 0) blessed.shift();
      for (const w of arcs) w.t += dt;
      if (arcs.length && arcs[0].t > 0.5) arcs = arcs.filter((w) => w.t <= 0.5);
      for (const f of foams) f.t += dt;
      if (foams.length && foams[0].t > FOAM) foams.shift();
      for (const o of turns) { o.left -= dt; o.next -= dt; while (o.next <= 0 && o.left > 0) { o.next += o.every; o.fn(); } }
      if (turns.some((o) => o.left <= 0)) turns = turns.filter((o) => o.left > 0);
      for (const w of waves) w.t += dt;
      waves = waves.filter((w) => w.t < w.life);
      ground.update(dt); blaze.update(dt); sky.update(dt); sprouts.update(dt); motes.update(dt);
    },

    /** Runs with the systems' draws: after the terrain, before anything that stands on it. */
    draw(ctx, twisters = []) {
      const night = game.renderer.light.now.lamps, dusk = Math.max(night, 1 - game.renderer.light.shade()[1]);
      ground.draw(ctx, time);
      sprouts.drawGround(ctx);
      sky.drawGround(ctx);
      blaze.drawGround(ctx, dusk);
      for (const f of foams) foam(ctx, f);
      for (const h of heals) healGround(ctx, h);
      for (const w of waves) if (w.t > 0) ring(ctx, w.x, w.y, w.r * (1 - (1 - w.t / w.life) ** 2), 7, w.c, 1 - w.t / w.life);
      for (const b of beams) { const p = view(ctx, b.x, b.y, b.z), k = fadeOf(b.t, 0.4, BEAM_TIME, 0.9); glow(ctx, p.vx, p.vy, 62, 31, 110 * k, 86 * k, 30 * k); }
      for (const c of comets) cometGround(ctx, c);
      for (const d of drops) shadow(ctx, d);
      sprouts.draw(ctx, blaze.charred);
      blaze.draw(ctx);
      for (const t of twisters) twister(ctx, t);
      for (const a of arcs) ctx.list.push({ x: a.ax, y: a.ay, z: 0, id: -9250000, sortDepth: 1.5e5, draw: (q) => leapOf(q, a) });
      motes.draw(ctx);
      sky.draw(ctx);
      for (const d of drops) if (d.t > 0) {
        const it = d.item ??= { x: d.x, y: d.y, z: 0, id: -9100000 - drops.indexOf(d), sprite: getSprite(d.kind), sortDepth: d.x + d.y + 1.5 };
        it.z = d.z + (DROP_FROM * (1 - (d.t / DROP_TIME) ** 1.7)) / 8;
        ctx.list.push(it);
      }
      for (const b of beams) ctx.list.push({ x: b.x, y: b.y, z: b.z, id: -9200000, sortDepth: b.x + b.y - 3, draw: (c, vx, vy) => beam(c, vx, vy, fadeOf(b.t, 0.35, BEAM_TIME, 0.9)) });
      for (const c of comets) ctx.list.push({ x: c.x, y: c.y, z: c.z, id: -9300000, sortDepth: 2e5, draw: (q, vx, vy) => comet(q, vx + Math.round(COMET.u * path(c)), vy - Math.round(COMET.v * path(c)), c.small ? 6 : 11) });
      if (blaze.burning.size + blaze.grass.length) ctx.list.push({ x: 0, y: 0, z: 0, id: -9400000, sortDepth: 9e4, draw: (q) => blaze.drawOver(q, dusk) });
    },
  };

  const view = (ctx, x, y, z) => ({ vx: Math.round((x - y) * 16 - ctx.camX), vy: Math.round((x + y) * 8 - z * 8 - ctx.camY) });
  const fadeOf = (t, rise, end, fall) => Math.max(0, Math.min(1, t / rise, (end - t) / fall));
  const path = (c) => 1 - Math.min(1, c.t / c.fall) ** 1.35;

  /** The crop jumps a stage: green sparks along the rows. */
  function leap(f) {
    for (let i = 0; i < 16; i++) {
      const x = f.tx + 0.3 + R(1) * (f.fw - 0.6), y = f.ty + 0.3 + R(2) * (f.fh - 0.6);
      motes.make({ x, y, z: surf(x, y), v: 3, dv: 46 + R(3) * 26, fall: 95, floor: 0, life: 0.95, size: 2, look: 'mote', colors: COLORS.leaf, wait: R(4) * 0.25, depth: 0.3 });
    }
  }

  /** A flat ring of light on the ground, `wide` px across its band, following the terraces. */
  function ring(ctx, x, y, r, wide, [cr, cg, cb], k) {
    const { buf, w, h } = ctx, n = Math.max(24, Math.round(r * PX * 5.2));
    let lx = 1e9, ly = 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832, ca = Math.cos(a), sa = Math.sin(a);
      for (let q = 0; q < wide; q++) {
        const d = r - (q * 0.5) / 16;
        if (d <= 0) break;
        const gx = x + ca * d, gy = y + sa * d, X = Math.round((gx - gy) * 16 - ctx.camX), Y = Math.round((gx + gy) * 8 - surf(gx, gy) * 8 - ctx.camY);
        if (X === lx && Y === ly) continue;
        lx = X; ly = Y;
        const s = k * (1 - q / wide) * 0.6;
        if (X >= 0 && Y >= 0 && X < w && Y < h) add(buf, Y * w + X, (cr * s) | 0, (cg * s) | 0, (cb * s) | 0);
      }
    }
  }

  function healGround(ctx, h) {
    const p = view(ctx, h.x, h.y, surf(h.x, h.y)), k = fadeOf(h.t, 0.4, HEAL_TIME, 1.8), rx = Math.round(h.r * PX);
    glow(ctx, p.vx, p.vy, rx + 12, (rx + 12) >> 1, 96 * k, 70 * k, 20 * k);
  }

  function shadow(ctx, d) {
    if (d.t < 0) return;
    const p = view(ctx, d.x, d.y, d.z), n = 2 + Math.round((d.t / DROP_TIME) * 5);
    oval(ctx, p.vx, p.vy, n, n >> 1, 170);
  }
  function oval(ctx, cx, cy, rx, ry, left) {
    for (let y = -ry; y <= ry; y++) {
      const half = Math.round(Math.sqrt(Math.max(0, 1 - (y / (ry + 0.3)) ** 2)) * rx), Y = cy + y;
      if (Y < 0 || Y >= ctx.h) continue;
      for (let X = Math.max(0, cx - half), end = Math.min(ctx.w - 1, cx + half); X <= end; X++) dim(ctx.buf, Y * ctx.w + X, left, left, left);
    }
  }

  function beam(ctx, vx, vy, k) {
    const { buf, w, h } = ctx;
    for (let y = Math.max(0, vy - 260), end = Math.min(h - 1, vy + 14); y <= end; y++) {
      const up = Math.min(1, (vy + 14 - y) / 34), half = 26 + ((vy - y) >> 4);
      for (let q = -half; q <= half; q++) {
        const X = vx + q + ((vy - y) >> 3);
        if (X < 0 || X >= w) continue;
        const ray = 0.55 + 0.45 * Math.sin(q * 0.32 + 1.3) * Math.sin(q * 0.11 + time * 0.8), s = k * up * ray * (1 - Math.abs(q / half)) ;
        if (s > 0.03) add(buf, y * w + X, (74 * s) | 0, (60 * s) | 0, (22 * s) | 0);
      }
    }
  }

  /** A spinning column of flame, wide at the top, whipping about as it walks. */
  function twister(ctx, t) {
    const z = surf(t.x, t.y), grow = Math.min(1, (TUNING.mighty.twister - t.left) / 0.8, t.left / 0.7), n = Math.round(15 * grow), d = t.x + t.y;
    for (let k = 0; k < n; k++) {
      const wide = 2 + k * 1.35, a = time * 11 - k * 0.6, sway = Math.sin(time * 3.1 - k * 0.3) * k * 0.8;
      for (let q = 0; q < 3; q++) {
        const b = a + q * 2.094, behind = Math.sin(b) < 0;
        blaze.flame(ctx, t.x, t.y, z, Math.round(sway + Math.cos(b) * wide), Math.round(k * 6.2 - Math.sin(b) * wide * 0.4), k < 2 ? 0 : k < 13 ? 1 : 2, (k * 0.13 + q * 0.33) % 1, d + (behind ? -0.3 : 0.3) + k * 0.001);
      }
    }
    const p = view(ctx, t.x, t.y, z);
    glow(ctx, p.vx, p.vy, 80, 40, (150 * grow) | 0, (72 * grow) | 0, (16 * grow) | 0);
  }

  /** A jagged spark between two things, white at its heart. */
  function leapOf(ctx, a) {
    const k = 1 - a.t / 0.5, p = view(ctx, a.ax, a.ay, surf(a.ax, a.ay) + 1.2), q = view(ctx, a.bx, a.by, surf(a.bx, a.by) + 1.2), n = 9, { buf, w, h } = ctx, beat = Math.floor(a.t * 16);
    let x = p.vx, y = p.vy;
    for (let i = 1; i <= n; i++) {
      const u = i / n, off = i === n ? 0 : (hash(i, a.seed, beat) - 0.5) * 26, nx = Math.round(p.vx + (q.vx - p.vx) * u + off * 0.5), ny = Math.round(p.vy + (q.vy - p.vy) * u - Math.sin(u * Math.PI) * 26 + off);
      const steps = Math.max(Math.abs(nx - x), Math.abs(ny - y), 1);
      for (let s = 0; s <= steps; s++) {
        const X = Math.round(x + ((nx - x) * s) / steps), Y = Math.round(y + ((ny - y) * s) / steps);
        for (let g = -3; g <= 3; g++) if (X + g >= 0 && X + g < w && Y >= 0 && Y < h) { const c = Math.abs(g); add(buf, Y * w + X + g, (c < 1 ? 255 : c < 2 ? 190 : 60) * k | 0, (c < 1 ? 250 : c < 2 ? 150 : 34) * k | 0, (c < 1 ? 255 : c < 2 ? 255 : 120) * k | 0); }
      }
      x = nx; y = ny;
    }
  }

  const surfWet = (x, y) => world.inBounds(Math.floor(x), Math.floor(y)) && world.ground[Math.floor(y) * world.w + Math.floor(x)] <= GROUND.SHALLOW;
  /** A wave on the sea, running outward: a dark back, a white crest, and it breaks on the shore. */
  function foam(ctx, f) {
    const { buf, w, h } = ctx, k = Math.max(0, 1 - f.t / FOAM), r = f.r * Math.min(1, f.t / (FOAM * 0.8));
    for (const [late, share] of [[0, 1], [2.2, 0.6], [4.4, 0.35]]) {
      const R1 = r - late;
      if (R1 <= 0.2) continue;
      const n = Math.round(R1 * PX * 8);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.2832, wob = R1 + 0.22 * Math.sin(a * 9 + late);
        const x = f.x + Math.cos(a) * wob, y = f.y + Math.sin(a) * wob;
        if (!surfWet(x, y)) continue;
        const X = Math.round((x - y) * 16 - ctx.camX), Y = Math.round((x + y) * 8 - world.seaLevel * 8 - ctx.camY), q = Math.round(235 * k * share);
        for (let s = 0; s < 9; s++) if (X >= 0 && X < w && Y - 6 + s >= 0 && Y - 6 + s < h) mix(buf, (Y - 6 + s) * w + X, s < 5 ? CREST : BACK, s < 5 ? q : q >> 1);
      }
    }
  }

  function cometGround(ctx, c) {
    const p = view(ctx, c.x, c.y, c.z), k = c.t / c.fall;
    oval(ctx, p.vx, p.vy, Math.round(8 + 46 * k), Math.round(4 + 23 * k), 256 - Math.round(120 * k));
    ring(ctx, c.x, c.y, TUNING.meteor.killRadius + 0.6 * (1 - k), 4, [255, 80, 40], 0.4 + 0.5 * (Math.floor(c.t * 8) & 1));
  }
  function comet(ctx, vx, vy, big = 11) {
    glow(ctx, vx, vy, big * 6 + 4, big * 6 + 4, 190, 96, 30);
    const { buf, w, h } = ctx;
    for (let y = -big; y <= big; y++) for (let x = -big; x <= big; x++) {
      const d = Math.hypot(x, y) + hash(x >> 2, y >> 2, 4) * 2.4, X = vx + x, Y = vy + y;
      if (d > big + 0.5 || X < 0 || Y < 0 || X >= w || Y >= h) continue;
      // white hot below, where it meets the air, dark rock with glowing cracks above
      const face = (y - x) / (big * 1.36) + (hash((x + 40) >> 1, (y + 40) >> 1, 6) - 0.5) * 0.5;
      buf[Y * w + X] = d > big - 1 ? ROCK[0] : face > 0.55 ? ROCK[5] : face > 0.25 ? ROCK[4] : face > 0 ? ROCK[3] : hash((x + 40) >> 1, (y + 40) >> 1, 7) > 0.84 ? ROCK[3] : face > -0.4 ? ROCK[2] : ROCK[1];
    }
  }
  return show;
}
/** The light each miracle leaves behind it. */
const HUES = { rain: COLORS.water, heal: COLORS.pink, bounty: COLORS.gold, fire: COLORS.ember, lightning: COLORS.violet, meteor: COLORS.ember };
const CREST = hex('#f4fcff'), BACK = hex('#5fb0cc');
const withPlace = ([mod, opts], x, y, z) => [mod, { x, y, z, ...opts }];
const ROCK = [rgb(44, 14, 14), hex('#7a5f58'), hex('#5a4240'), hex('#d9481c'), hex('#ffac3a'), hex('#fff3b8')];
