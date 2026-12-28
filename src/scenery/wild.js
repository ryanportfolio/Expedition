// The wild: small plants that follow the ground cover, and the landmarks (map.landmarks), each with a
// small answer to the hand. Looks only: nothing here is a world entity, draws from game.rng or changes
// the sim. Plants are laid out once per map from position hashes; a building hides those under it.
//
// What the landmarks do when the hand comes near: the old tree lets leaves fall, the standing stones
// light up one after another, the spring boils, the shrine's brazier takes light, the wreck's sail
// flaps and a crab runs for the sea.
import { getSprite } from '../art/registry.js';
import { PLANTS } from '../art/painters/nature.js';
import { idx } from '../art/palette.js';
import { packRGBA } from '../art/lut.js';
import { hash01 } from '../terrain/noise.js';
import { GROUND, surfaceHeights } from '../terrain/cache.js';
import { COVER } from '../world/island.js';
import { swaySprite } from '../motion/sprite-fx.js';
import { findHarbour, JETTY } from '../voyage/harbour.js';
import { hex, noise, glow as light, mix as mixInto } from '../miracles/paint.js';

const LAVA = ['#4a0f0c', '#8c1d0c', '#d1400f', '#f5841f', '#ffd35c'].map(hex), SMOKE = ['#3a323c', '#574c57', '#786c74', '#a8502c'].map(hex);

const VIEW_PAD = 60; // px round the view inside which things are drawn
const FIRST_ID = -4000000;
const S_PICK = 401, S_X = 403, S_Y = 407, S_VAR = 409;

/** Chance of each plant on a tile, by cover. Shares of one roll, so they add up. */
const GROWS = {
  [COVER.MEADOW]: { tuft: 0.07, bush: 0.012, blooms: 0.012 },
  [COVER.WOOD]: { fern: 0.13, bush: 0.05, shroom: 0.03, log: 0.012 },
  [COVER.DRY]: { scrub: 0.07, tuft: 0.02, blooms: 0.006 },
  [COVER.FLOWERS]: { blooms: 0.17, tuft: 0.05, bush: 0.01 },
  [COVER.LUSH]: { reeds: 0.34, fern: 0.08, blooms: 0.05 },
  [COVER.GOLD]: { wheat: 0.3, blooms: 0.02 },
  [COVER.HEATH]: { heather: 0.16, scrub: 0.03 },
};
const BEACH = { driftwood: 0.012, shell: 0.03 }, DUNE = 0.3, LILY = 0.2;
const SWAYS = new Set(['reeds', 'blooms', 'wheat', 'dune', 'tuft', 'scrub']);

/** The seven standing stones: tiles from the middle of the ring, and the shape of each. */
const RING = [[-2, -0.6, 0], [-1, -1.9, 1], [0.8, -2, 2], [2.1, -0.7, 0], [1.9, 1.1, 1], [0.3, 2.1, 3], [-1.5, 1.4, 2]];
/** Draws a lit stone: the sprite, then its carving again in colours the night does not dim. */
const RUNE_LO = idx('hand-glow', 0), RUNE_HI = idx('hand-glow', 7);
function shining(ctx, vx, vy) {
  const s = this.sprite, lut = ctx.game.renderer.lut;
  ctx.blit(s, vx, vy);
  for (let i = 0; i < s.data.length; i++) {
    if (s.data[i] < RUNE_LO || s.data[i] > RUNE_HI) continue;
    const x = vx - s.ax + (i % s.w), y = vy - s.ay + Math.floor(i / s.w);
    if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h) ctx.buf[y * ctx.w + x] = lut[s.data[i]];
  }
}
const FLAME = [packRGBA(255, 246, 203), packRGBA(244, 156, 36), packRGBA(224, 111, 0), packRGBA(194, 70, 0)];

/** The beach tile by the player's village where the jetty stands, with open water in front, or null. */
export const jettyTile = findHarbour;

export function createWild(game, motes) {
  const plants = [], marks = [];
  const near = { camX: 0, camY: 0, w: 0, h: 0, of: null, plants: [] }; // the plants in view, until the view moves
  let mapHeight = null, taken = new Uint8Array(0), builtSum = -1, wait = 0, time = 0, nextId = FIRST_ID;

  const item = (x, y, z, name, opts, more) => ({ x, y, z, id: nextId--, sprite: getSprite(name, opts), flipX: false, casts: false, ...more });

  // ---- laying out

  function layOut(world) {
    plants.length = marks.length = 0;
    nextId = FIRST_ID;
    const { w, h, ground, height, cover } = world;
    if (!cover) return;
    const surf = surfaceHeights(world), busy = new Set();
    for (const o of [...world.trees, ...world.rocks]) busy.add(Math.floor(o.y) * w + Math.floor(o.x));
    for (const m of world.landmarks) if (HOLDS[m.kind]) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) busy.add((Math.floor(m.y) + y) * w + Math.floor(m.x) + x);
    const near = (x, y, g) => ground[y * w + x - 1] === g || ground[y * w + x + 1] === g || ground[(y - 1) * w + x] === g || ground[(y + 1) * w + x] === g;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, g = ground[i];
      if (busy.has(i) || g === GROUND.DEEP || g === GROUND.ROCK || g === GROUND.DIRT || g >= GROUND.BRIDGE) continue;
      let r = hash01(x, y, S_PICK), kind = null;
      if (g === GROUND.SHALLOW) kind = r < LILY && near(x, y, GROUND.GRASS) && !near(x, y, GROUND.SAND) && !near(x, y, GROUND.BRIDGE) ? 'lily' : null;
      else if (g === GROUND.SAND && near(x, y, GROUND.GRASS)) kind = r < DUNE ? 'dune' : null;
      else {
        const table = g === GROUND.SAND ? BEACH : world.flora?.[cover[i]] ?? GROWS[cover[i]];
        for (const k in table) if ((r -= table[k]) < 0) { kind = k; break; }
      }
      if (!kind) continue;
      // Near a drop the blended height is off the drawn ground, so stand in the tile's middle there.
      const flat = height[i - 1] === height[i] && height[i + 1] === height[i] && height[i - w] === height[i] && height[i + w] === height[i], j = flat ? 0.8 : 0.3;
      const px = x + 0.5 + (hash01(x, y, S_X) - 0.5) * j, py = y + 0.5 + (hash01(x, y, S_Y) - 0.5) * j;
      const variant = Math.floor(hash01(kind === 'blooms' ? x >> 2 : x, kind === 'blooms' ? y >> 2 : y, S_VAR) * PLANTS[kind]);
      const p = item(px, py, surf[i], 'wild-plant', { kind, variant }, { tile: i, kind: null, plant: kind, sways: SWAYS.has(kind), flipX: hash01(x, y, S_VAR + 1) < 0.5, casts: kind === 'bush' });
      p.still = p.sprite;
      if (kind === 'lily') p.sortDepth = x + y;
      plants.push(p);
    }
    for (const m of world.landmarks) if (MAKE[m.kind]) marks.push(MAKE[m.kind](m, world));
    bridges(world);
    jetty(world);
  }

  function bridges({ ground, w, height }) {
    const items = [];
    for (let i = 0; i < ground.length; i++) if (ground[i] === GROUND.BRIDGE) {
      const x = i % w, y = (i - x) / w, z = height[i];
      if (ground[i - 1] <= GROUND.SHALLOW) items.push(item(x + 0.05, y + 0.5, z, 'wild-rail', {}));
      if (ground[i + 1] <= GROUND.SHALLOW) items.push(item(x + 0.95, y + 0.5, z, 'wild-rail', {}, { sortDepth: x + y + 1.7 }));
      if (ground[i - w] <= GROUND.SHALLOW) items.push(item(x + 0.5, y + 0.05, z, 'wild-rail', {}, { flipX: true })); // a bridge along x
      if (ground[i + w] <= GROUND.SHALLOW) items.push(item(x + 0.5, y + 0.95, z, 'wild-rail', {}, { flipX: true, sortDepth: x + y + 1.7 }));
    }
    if (items.length) marks.push({ x: items[0].x, y: items[0].y, r: 0, items });
  }

  /** A jetty with a boat at it, where the beach by the player's village has open water in front. The
   * boat makes room once a ship lies there (src/voyage/ship.js). */
  function jetty(world) {
    const { seaLevel } = world, best = findHarbour(world);
    if (!best) return;
    const boat = item(best.x + 3, best.y + 1.7, seaLevel, 'wild-boat', {}), planks = item(best.x + JETTY.x, best.y + JETTY.y, seaLevel + 1, 'wild-jetty', {}, { sortDepth: best.x + best.y + 0.6 });
    const both = [planks, boat], alone = [planks];
    const mark = {
      x: best.x + 2, y: best.y + 0.5, r: 2, items: both,
      update() {
        mark.items = game.systems.voyage?.ship.state ? alone : both;
        boat.z = seaLevel + (Math.sin(time * 1.5) > 0.2 ? 0.125 : 0); boat.x = best.x + 3 + 0.05 * Math.sin(time * 0.6);
      },
    };
    marks.push(mark);
  }

  // ---- landmarks: { x, y, r (tiles within which the hand is near), items, update(dt, near, m) }

  const glow = (r, g, b) => packRGBA(r, g, b);
  const rnd = (a, b) => a + (b - a) * motes.rng.next();

  const MAKE = {
    oldtree(m, world) {
      const z = world.heightAt(m.x, m.y);
      let shed = 0;
      return {
        ...m, r: 3.2, items: [item(m.x, m.y, z, 'wild-oldtree', {}, { casts: true })],
        update(dt, near) {
          shed += dt * (near ? 9 : 0.5);
          for (; shed > 1; shed--) motes.add('petal', m.x, m.y, z, {
            u: rnd(-40, 40), v: rnd(42, 74), dv: -rnd(11, 17), life: 4.5, color: idx('foliage', near && rnd(0, 1) < 0.3 ? 7 : 5), phase: rnd(0, 4),
            drift: (p) => { p.du = 9 * Math.sin(p.age * 3 + p.phase) + 3; if (p.v < 1) { p.v = 1; p.du = p.dv = 0; } },
          });
        },
      };
    },
    stones(m, world) {
      const items = RING.map(([dx, dy, variant]) => item(m.x + dx, m.y + dy, world.heightAt(m.x + dx, m.y + dy), 'wild-monolith', { variant }, { casts: true, variant }));
      items.push(item(m.x, m.y, world.heightAt(m.x, m.y), 'wild-altar', {}, { casts: true }));
      let level = 0, rise = 0;
      return {
        ...m, r: 4, items,
        update(dt, near) {
          level = Math.max(0, Math.min(RING.length, level + dt * (near ? 6 : -1.2)));
          RING.forEach((_, k) => { const lit = k < Math.floor(level); items[k].sprite = getSprite('wild-monolith', { variant: items[k].variant, lit }); items[k].draw = lit ? shining : undefined; });
          if (level < RING.length) return;
          rise += dt * 14;
          for (; rise > 1; rise--) {
            const s = items[Math.floor(rnd(0, items.length))];
            motes.add('spark', s.x, s.y, s.z, { u: rnd(-5, 5), v: rnd(2, 18), dv: rnd(14, 26), life: rnd(0.7, 1.4), color: glow(150, 226, 250), glow: true });
          }
        },
      };
    },
    spring(m, world) {
      const z = world.heightAt(m.x, m.y);
      let puff = 0, pop = 0;
      return {
        ...m, r: 2.4, items: [item(m.x, m.y, z, 'wild-spring', {}, { sortDepth: m.x + m.y - 1.4 })],
        update(dt, near) {
          puff += dt * (near ? 12 : 5);
          for (; puff > 1; puff--) motes.add('steam', m.x, m.y, z, { u: rnd(-24, 24), v: rnd(-7, 5), dv: rnd(9, near ? 20 : 13), du: rnd(1, 5), life: rnd(1.6, 2.8), size: rnd(0, 1) < 0.5 ? 1 : 2, color: idx('plaster', 7) });
          pop += dt * (near ? 12 : 1.4);
          for (; pop > 1; pop--) motes.add('ripple', m.x, m.y, z, { u: rnd(-22, 22), v: rnd(-8, 3), life: 0.6, size: 3, color: idx('water', 7) });
        },
      };
    },
    shrine(m, world) {
      const z = world.heightAt(m.x, m.y), up = 6; // px from the anchor to the brazier
      let level = 0;
      const flame = {
        x: m.x, y: m.y, z, id: nextId--, sortDepth: m.x + m.y + 0.5,
        draw(ctx, vx, vy) { // tongues of fire that keep their own light
          const h = Math.round(level * 16);
          for (let c = -3; c <= 3; c++) {
            const len = Math.round((h - Math.abs(c) * 2.4) * (0.75 + 0.25 * Math.sin(time * 11 + c * 2.3)));
            for (let q = 0; q < len; q++) {
              const x = vx + c + (q > 5 ? Math.round(Math.sin(time * 9 + q)) : 0), y = vy - up - q;
              if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h) ctx.buf[y * ctx.w + x] = FLAME[Math.min(3, Math.floor(((q + Math.abs(c) * 1.6) / (h + 1)) * 4))];
            }
          }
        },
      };
      let rise = 0;
      const mark = {
        ...m, r: 3, items: [item(m.x, m.y, z, 'wild-shrine', {}, { casts: true, sortDepth: m.x + m.y - 0.6 })],
        update(dt, near) {
          const night = game.renderer.light.now.lamps > 0.5;
          level = Math.max(0, Math.min(1, level + dt * (near ? 3 : night ? 0.6 : -0.7)));
          mark.items.length = 1;
          if (level > 0.1) mark.items.push(flame);
          mark.lamp = level > 0.4 ? { x: m.x, y: m.y, z, h: 0 } : null;
          rise += dt * level * 5;
          for (; rise > 1; rise--) motes.add('spark', m.x, m.y, z, { u: rnd(-3, 3), v: up + 8, dv: rnd(16, 30), du: rnd(-4, 6), life: rnd(0.6, 1.3), color: glow(255, 190, 80), glow: true, over: true });
        },
      };
      return mark;
    },
    wreck(m, world) {
      const z = world.heightAt(m.x, m.y), hull = item(m.x, m.y, z, 'wild-wreck', {}, { casts: true });
      const crab = item(m.x + 1.2, m.y + 1.6, z, 'life-crab', {});
      let run = 0, dir = 1;
      const mark = {
        ...m, r: 3, items: [hull, crab],
        update(dt, near) {
          hull.sprite = getSprite('wild-wreck', { flap: Math.floor(time * (near ? 9 : 2.5)) % 3 });
          run = near ? 1.6 : run - dt;
          if (run > 0) crab.x += dir * dt * 1.7;
          else if (Math.sin(time * 0.7) > 0.8) crab.x += dir * dt * 0.5;
          if (crab.x > m.x + 2.1) dir = -1; else if (crab.x < m.x - 1) dir = 1;
          crab.sprite = getSprite('life-crab', { pose: run > 0 ? Math.floor(time * 10) & 1 : 0 });
        },
      };
      return mark;
    },
    /** The mouth of a mountain that smokes: a pool of fire down in it, and a column that thickens and
     * reddens when it is angry (src/voyage/nature.js). */
    crater(m, world) {
      const z = world.height[Math.floor(m.y) * world.w + Math.floor(m.x)], anger = () => game.systems.voyage?.nature.anger ?? 0;
      let spit = 0;
      const pool = { x: m.x, y: m.y, z, id: nextId--, sortDepth: m.x + m.y - 3, draw(ctx, vx, vy) {
        const k = anger(), rx = 84, ry = 40;
        for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) {
          const d = Math.hypot(x / rx, y / ry), X = vx + x, Y = vy + y;
          if (d > 1 || X < 0 || Y < 0 || X >= ctx.w || Y >= ctx.h || y > 47 * Math.sqrt(1 - (x / 98) ** 2) - 36) continue; // the near rim hides the rest
          const n = noise(x * 0.07 + time * 0.25, y * 0.15 - time * 0.1) + 0.35 * noise(x * 0.2 - time * 0.4, y * 0.4), heat = n * 1.05 - d * 0.55 + 0.3 * k;
          ctx.buf[Y * ctx.w + X] = LAVA[heat > 0.72 ? 4 : heat > 0.52 ? 3 : heat > 0.34 ? 2 : heat > 0.16 ? 1 : 0];
        }
        light(ctx, vx, vy - 14, 118, 66, Math.round(56 + 60 * k), Math.round(20 + 14 * k), 6);
      } };
      const smoke = { x: m.x, y: m.y, z, id: nextId--, sortDepth: 9.3e5, draw(ctx, vx, vy) {
        const k = anger(), n = 26 + Math.round(20 * k), life = 11 - 4 * k;
        for (let i = n - 1; i >= 0; i--) {
          const t = (time / life + i / n) % 1, turn = Math.floor(time / life + i / n), up = t * (190 + 110 * k), side = t * t * 90 + Math.sin(t * 6 + i * 1.7 + turn) * 9 * t, r = Math.round(4 + t * 19 + hash01(i, turn, 5) * (6 + 6 * k)), off = (hash01(i, turn, 6) - 0.5) * (26 + 30 * k) * (0.5 + t);
          const x0 = vx + Math.round(side + off), y0 = vy - 12 - Math.round(up + hash01(i, turn, 7) * 14), a = Math.round((t < 0.1 ? t * 10 : 1 - (t - 0.1) / 0.9) * (96 + 44 * k)), hot = Math.max(0, 1 - t * (5 - 2.5 * k));
          for (let y = -r; y <= r; y++) { const half = Math.round(Math.sqrt(r * r - y * y)), Y = y0 + y; if (Y < 0 || Y >= ctx.h) continue; const c = hot > 0.45 && y > 0 ? SMOKE[3] : y < -r * 0.25 ? SMOKE[2] : y < r * 0.4 ? SMOKE[1] : SMOKE[0]; for (let X = Math.max(0, x0 - half); X <= Math.min(ctx.w - 1, x0 + half); X++) mixInto(ctx.buf, Y * ctx.w + X, c, a); }
        }
      } };
      return {
        ...m, r: 0, items: [pool, smoke],
        update(dt) {
          spit += dt * (1.2 + 26 * anger());
          for (; spit > 1; spit--) motes.add('spark', m.x, m.y, z, { u: rnd(-30, 30), v: rnd(0, 12), du: rnd(-20, 20), dv: rnd(40, 90 + 60 * anger()), life: rnd(0.8, 1.7), color: glow(255, 170, 60), glow: true, over: true });
        },
      };
    },
    stack(m, world) {
      return { ...m, r: 0, items: [item(m.x, m.y, world.seaLevel, 'wild-stack', { variant: m.variant ?? 0 })] };
    },
  };

  // ---- running

  /** Marks the tiles under buildings: no plants show there. */
  function readBuildings(world) {
    const list = world.query({ kind: 'building' });
    let sum = list.length;
    for (const b of list) sum = (Math.imul(sum, 31) + b.id * 7 + Math.floor(b.x) * 193 + Math.floor(b.y)) | 0;
    if (sum === builtSum && taken.length === world.w * world.h) return;
    builtSum = sum;
    if (taken.length !== world.w * world.h) taken = new Uint8Array(world.w * world.h);
    else taken.fill(0);
    for (const b of list) {
      const x0 = b.tx ?? Math.floor(b.x), y0 = b.ty ?? Math.floor(b.y);
      for (let y = y0; y < y0 + (b.fh ?? 1); y++) for (let x = x0; x < x0 + (b.fw ?? 1); x++) if (world.inBounds(x, y)) taken[y * world.w + x] = 1;
    }
  }

  const inView = (ctx, it, pad) => {
    const vx = (it.x - it.y) * 16 - ctx.camX, vy = (it.x + it.y - it.z) * 8 - ctx.camY;
    return vx > -pad && vy > -pad && vx < ctx.w + pad && vy < ctx.h + pad;
  };

  return {
    plants, marks,
    /** Lights among the landmarks, like the lamps of a town: { x, y, z, h }. */
    lamps: () => marks.filter((m) => m.lamp).map((m) => m.lamp),
    /** True where a building stands. */
    taken: (x, y) => taken[Math.floor(y) * game.world.w + Math.floor(x)] === 1,
    clear() { plants.length = marks.length = 0; mapHeight = null; builtSum = -1; wait = 0; },
    update(dt) {
      const { world } = game;
      time += dt;
      if (world.height !== mapHeight) { mapHeight = world.height; layOut(world); builtSum = -1; wait = 0; }
      if (--wait <= 0) { wait = 15; readBuildings(world); }
      const hand = game.systems.hand.state, there = game.input.pointer.inside, d = game.display, c = game.camera;
      for (const m of marks) {
        if (!m.update) continue;
        const v = c.worldToView(m.x, m.y, 0);
        if (v.sx < -140 || v.sy < -200 || v.sx > d.w + 140 || v.sy > d.h + 200) continue;
        m.update(dt, there && Math.hypot(hand.x - m.x, hand.y - m.y) < m.r);
      }
    },
    draw(ctx) {
      if (game.world.height !== mapHeight) return;
      const still = game.motion.reduced, hand = game.systems.hand.state, there = game.input.pointer.inside;
      const { camX, camY, w, h } = ctx;
      if (near.camX !== camX || near.camY !== camY || near.w !== w || near.h !== h || near.of !== plants[0]) { // thousands of plants, a few hundred in view
        Object.assign(near, { camX, camY, w, h, of: plants[0] });
        near.plants = plants.filter((p) => inView(ctx, p, 20));
      }
      for (const p of near.plants) {
        if (taken[p.tile]) continue;
        if (p.sways && !still) {
          let k = Math.sin(time * 1.1 - p.x * 0.3 - p.y * 0.14) > 0.72 ? 1 : 0;
          const dx = p.x - hand.x, dy = p.y - hand.y;
          if (there && dx * dx + dy * dy < 1.4) k = dx - dy > 0 ? 1 : -1; // brushed aside
          p.sprite = k ? swaySprite(p.still, k) : p.still;
        }
        ctx.list.push(p);
      }
      const m = ctx.margin;
      for (const mark of marks) for (const it of mark.items) {
        if (inView(ctx, it, 120)) ctx.list.push(it);
        else if (it.casts && inView(ctx, it, 120 + Math.max(m.left, m.right, m.top))) ctx.outside.push(it);
      }
    },
  };
}

/** Landmarks that plants keep clear of. */
const HOLDS = { oldtree: 1, stones: 1, spring: 1, shrine: 1, wreck: 1 };
