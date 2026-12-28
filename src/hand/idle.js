// Small things that answer an empty hand passing over them, with no word said about it: a tree it brushes
// shakes, drops leaves and may let go a few birds; water ripples behind it and a fish may jump; ripe crops
// give off chaff; the bell by the temple rings. (Sheep that let themselves be patted are in
// src/scenery/life.js, tickling is in src/systems/hand.js, stones that skip and stack in its flights.)
// Looks and sounds only: nothing here touches the sim or game.rng.
import { createRng } from '../engine/rng.js';
import { getSprite } from '../art/registry.js';
import { createSprite, px } from '../art/sprite.js';
import { idx } from '../art/palette.js';
import { COLORS } from '../miracles/motes.js';
import { rotateSprite } from '../motion/sprite-fx.js';

const FIRST_ID = -8000000;
const BRUSH = 0.32, BIRDS = 14, FISH = 5; // s before the same tree shakes again, before more birds, before another fish
const BELL = { x: 1.78, y: 2.2, near: 9, up: 11 }; // tiles from the temple's middle; px round the bell that touch it; px from its foot to its middle

let bellSprite = null, frameSprite = null;
/** A little bronze bell; its anchor is the ring it hangs by. */
function bell() {
  if (bellSprite) return bellSprite;
  const rows = ['...k...', '..kGk..', '.kWGgk.', '.kWGgk.', '.kGGgk.', 'kWGGggk', 'kkkkkkk', '...g...'], c = { k: idx('ink', 0), W: idx('grain', 7), G: idx('grain', 5), g: idx('grain', 3) };
  bellSprite = createSprite(7, rows.length, 3, 0);
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (c[ch]) px(bellSprite, x, y, c[ch]); }));
  return bellSprite;
}
/** The two posts and the beam it hangs from; anchor at the foot. */
function frame() {
  if (frameSprite) return frameSprite;
  const s = (frameSprite = createSprite(15, 19, 7, 18)), k = idx('ink', 0), b = idx('bark', 4), l = idx('bark', 6);
  for (const x of [1, 12]) for (let y = 2; y < 19; y++) { px(s, x - 1, y, k); px(s, x, y, x === 1 ? l : b); px(s, x + 1, y, b); if (x + 2 < 15) px(s, x + 2, y, k); }
  for (let x = 0; x < 15; x++) { px(s, x, 0, k); px(s, x, 1, l); px(s, x, 2, b); px(s, x, 3, x > 2 && x < 12 ? k : b); }
  return s;
}

export function createIdle(game, { jolt, particles }) {
  const { world, input, camera } = game;
  let rng = createRng(0x1d1e), time = 0, nextId = FIRST_ID, last = null, run = 0;
  let brushed = new Map(), birdsAt = -99, fishAt = -99, flocks = [];
  const swing = { a: 0, a0: 0, v: 0, at: -99 };
  let temple = null, lookT = 0;
  const rnd = (a, b) => rng.range(a, b);
  const motes = () => game.systems.miracles?.show?.motes;

  function birds(x, y, z) {
    birdsAt = time;
    const n = 2 + rng.int(3);
    for (let i = 0; i < n; i++) flocks.push({ x: x + rnd(-0.3, 0.3), y: y + rnd(-0.3, 0.3), z: z + rnd(2.5, 4), vx: rnd(1.5, 4) * (rng.next() < 0.5 ? -1 : 1), vz: rnd(4, 6.5), t: -rnd(0, 0.25), g: rnd(0, 3), it: { x: 0, y: 0, z: 0, id: nextId--, sprite: null, flipX: false, sortDepth: 1e6 } });
  }
  function bellAt() {
    if (temple && world.get(temple.id) === temple && temple.owner === 'player' && temple.hp > 0) return { x: temple.x + BELL.x, y: temple.y + BELL.y, z: world.heightAt(temple.x + BELL.x, temple.y + BELL.y) };
    return null;
  }
  function ring(at, push) {
    swing.v += push; swing.at = time;
    game.systems.audio?.hit?.('tale-open', at.x, at.y, at.z, 0.42, 0.6);
    const m = motes();
    if (!m) return;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; m.make({ ...at, u: Math.cos(a) * 5, v: BELL.up + Math.sin(a) * 5, du: Math.cos(a) * 34, dv: Math.sin(a) * 26, drag: 2, life: 0.7, look: 'mote', colors: COLORS.gold, depth: 1 }); }
    world.query({ kind: 'villager', x: at.x, y: at.y, r: 4 }).filter((v) => !v.inside && v.hp > 0).slice(0, 3).forEach((v, i) => m.sign(v, 'note', { wait: 0.15 + i * 0.2 }));
  }

  return {
    clear() { brushed = new Map(); flocks = []; last = null; temple = null; swing.a = swing.a0 = swing.v = 0; },
    get birds() { return flocks.length; }, bellAt,
    update(dt) {
      time += dt;
      // ---- what is already moving
      for (const b of flocks) { b.t += dt; if (b.t < 0) continue; b.x += b.vx * dt; b.y -= b.vx * dt; b.z += b.vz * dt; b.vz += (3.2 - b.vz) * dt; }
      flocks = flocks.filter((b) => b.t < 4.5);
      swing.a0 = swing.a;
      swing.v += (-swing.a * 70 - swing.v * 1.3) * dt; swing.a = Math.max(-0.9, Math.min(0.9, swing.a + swing.v * dt));
      if ((lookT -= dt) <= 0) { lookT = 1; temple = world.query({ kind: 'building' }).find((b) => b.type === 'temple' && b.owner === 'player' && b.stage === 'done') ?? null; }

      // ---- the hand
      const h = game.systems.hand.state, p = input.pointer, ui = game.systems.ui;
      const free = p.inside && p.hit && !p.buttons && !h.held.length && game.state.screen !== 'title' && !game.state.scene && !ui?.overPanel?.() && !ui?.build?.kind;
      const now = { sx: p.sx, sy: p.sy, x: h.x, y: h.y }, was = last;
      last = free ? now : null;
      if (!free || !was) return;
      const far = Math.hypot(now.sx - was.sx, now.sy - was.sy), step = Math.hypot(now.x - was.x, now.y - was.y);
      if (far < 1 || step > 6) return;
      const e = h.hoverId != null ? world.get(h.hoverId) : null, m = motes();
      if (e?.kind === 'tree' && !e.lying && (e.growth ?? 1) > 0.4 && far > 2 && time - (brushed.get(e.id) ?? -99) > BRUSH) {
        brushed.set(e.id, time);
        if (brushed.size > 60) brushed.delete(brushed.keys().next().value);
        jolt(e);
        particles.leaves(e.x, e.y, e.z + 3.2, { n: 2 + Math.min(4, far >> 2), ground: e.z });
        game.systems.audio?.hit?.('swing', e.x, e.y, e.z, 0.12, 0.1);
        if (time - birdsAt > BIRDS && rng.next() < 0.22) birds(e.x, e.y, e.z);
      }
      const tile = world.tile(Math.floor(h.x), Math.floor(h.y));
      run += step;
      if (tile && tile.ground <= 1 && !e) {
        if (run > 0.45) {
          run = 0;
          const wild = game.scenery.motes, z = world.seaLevel >= (tile.height ?? 0) ? world.seaLevel : tile.height;
          wild.add('ripple', h.x, h.y, z, { life: 1.2, size: 9, color: idx('water', 7) });
          if (far > 6 && m) for (let i = 0; i < 3; i++) m.make({ x: h.x, y: h.y, z, du: rnd(-26, 26), dv: rnd(20, 48), fall: 200, floor: 0, life: 0.6, colors: COLORS.water });
          if (time - fishAt > FISH && rng.next() < 0.16) { fishAt = time; game.scenery.life.leap?.(h.x + rnd(-0.8, 0.8), h.y + rnd(-0.8, 0.8)); }
        }
      } else if (run > 0.4 && !e && game.systems.village?.ready) {
        const b = game.systems.village.sim.buildingAt(h.x, h.y);
        if (b?.type === 'field' && b.growth > 0.35 && m) {
          run = 0;
          for (let i = 0; i < 4; i++) m.make({ x: h.x + rnd(-0.3, 0.3), y: h.y + rnd(-0.3, 0.3), z: b.z ?? 0, v: 3, du: (now.sx - was.sx) * 2.5 + rnd(-14, 14), dv: rnd(8, 26), fall: 40, drag: 1.5, life: rnd(0.6, 1.1), colors: b.growth > 0.8 ? COLORS.gold : COLORS.leaf });
        }
      }
      const at = bellAt();
      if (at && time - swing.at > 0.4) {
        const v = camera.worldToView(at.x, at.y, at.z), dx = now.sx - was.sx, mid = (now.sx + was.sx) / 2;
        if (Math.abs(mid - v.sx) < BELL.near + Math.abs(dx) / 2 && Math.abs((now.sy + was.sy) / 2 - (v.sy - BELL.up)) < BELL.near + Math.abs(now.sy - was.sy) / 2) ring(at, (Math.sign(dx) || 1) * Math.min(9, 3 + Math.abs(dx) * 0.4));
      }
    },
    draw(ctx, alpha) {
      for (const b of flocks) {
        if (b.t < 0) continue;
        Object.assign(b.it, { x: b.x, y: b.y, z: b.z, flipX: b.vx < 0, sprite: getSprite('life-songbird', { pose: 2 + (Math.floor(b.t * 14 + b.g) % 3) }) });
        ctx.list.push(b.it);
      }
      const at = bellAt();
      if (!at) return;
      const a = swing.a0 + (swing.a - swing.a0) * alpha;
      ctx.list.push({ ...at, id: FIRST_ID + 1, sprite: frame() });
      ctx.list.push({ ...at, id: FIRST_ID + 2, sortDepth: at.x + at.y + 0.01, draw: (c, vx, vy) => { const s = bell(); c.blit(rotateSprite(s, Math.round(a / (Math.PI / 24)), 'anchor'), vx, vy - 15); } });
    },
  };
}
