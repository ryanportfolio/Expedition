// How the other village's troubles and merry moments look (needs.js): the scene itself, the one small sign
// over it, and the gold heart (or skull) that says what is in the hand is just the thing. Looks only:
// nothing here touches the sim or draws from game.rng. The dry field, the sick house and the people are drawn by
// src/systems/village.js, which reads `b.dry`, `b.sick` and their poses.
import { getSprite } from '../art/registry.js';
import { BUBBLE } from '../art/painters/ui.js';
import { COLORS } from '../miracles/motes.js';
import { glow } from '../miracles/paint.js';
import { NEEDS } from './needs.js';

const ID = -5600000;
/** Height units from the ground of the place to the tip of its sign. */
const HIGH = { dry: 1.6, sick: 4.6, hungry: 2.6, cold: 2.6, stone: 2.3, roof: 5, harvest: 2.8, statue: 5.2, tower: 6.2, march: 3 };
const GREEN = ['#eff7d5', '#c6dbaa', '#91c476', '#55ac55'].map((h) => { const n = parseInt(h.slice(1), 16); return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; });

export function createNeedsArt(game, sim) {
  const { world, events } = game, needs = sim.needs;
  const items = [];
  let used = 0, beat = 0;
  const motes = () => game.systems.miracles.show.motes;

  function push(ctx, x, y, z, depth, draw, a = null) {
    const it = items[used] ?? (items[used] = { id: ID - used });
    used++;
    Object.assign(it, { x, y, z, sortDepth: depth, draw, a });
    ctx.list.push(it);
  }
  function still(ctx, vx, vy) { ctx.blit(this.a, vx, vy); }
  function sign(ctx, vx, vy) {
    const { n, up } = this.a, s = getSprite('need-bubble', { cruel: n.side === 'cruel' }), y = vy + up, off = n.side === 'cruel' ? 1 : 0;
    ctx.blit(s, vx, y);
    ctx.keep?.push([vx - s.ax, y - s.ay, vx - s.ax + s.w, y - s.ay + s.h]);
    ctx.blit(getSprite('need', { kind: n.kind }), vx - s.ax + BUBBLE.pad + off, y - s.ay + BUBBLE.top + BUBBLE.pad + off);
  }
  function light(ctx, vx, vy) { const k = this.a; glow(ctx, vx, vy, 34, 22, (84 * k) | 0, (48 * k) | 0, (12 * k) | 0); }
  const here = (ctx, x, y, z, pad = 70) => { const p = ctx.toView(x, y, z); return p.vx > -pad && p.vy > -pad && p.vx < ctx.w + pad && p.vy < ctx.h + pad; };
  const drawnAt = (v) => (game.motion?.enabled ? game.motion.at(v) : v);

  // ---- the moment it is answered
  events.on('need-met', ({ kind, side, x, y }) => {
    const m = motes(), z = world.heightAt(x, y);
    if (side === 'kind') {
      for (let k = 0; k < 14; k++) { // hearts fly up all round, gold dust with them
        const a = k * 2.4, d = 0.5 + (k % 5) * 0.42, X = x + Math.cos(a) * d, Y = y + Math.sin(a) * d;
        m.sign({ x: X, y: Y, z }, 'heart', { life: 1.7, wait: 0.15 + k * 0.16, up: 20 + (k % 4) * 9 });
        for (let j = 0; j < 3; j++) m.make({ x: X, y: Y, z, u: (m.rnd(j) - 0.5) * 12, v: 6 + m.rnd(j + 4) * 20, dv: 16 + m.rnd(j + 8) * 16, life: 1.2 + m.rnd(j + 12), wait: k * 0.12, size: 2, look: 'mote', colors: COLORS.gold, depth: 2 });
      }
    } else for (let k = 0; k < 26; k++) m.make({ x, y, z, v: 10, du: (m.rnd(1) - 0.5) * 110, dv: 50 + m.rnd(2) * 90, fall: 190, floor: -5, life: 1 + m.rnd(3) * 0.6, size: 1 + (k & 1), colors: kind === 'tower' ? COLORS.wood : kind === 'statue' ? COLORS.stone : COLORS.ember, trail: true, depth: 1 });
  });
  events.on('need-over', ({ kind, x, y }) => {
    if (kind !== 'stone') return;
    const m = motes(), z = world.heightAt(x, y);
    for (let k = 0; k < 10; k++) m.make({ x, y, z, u: (m.rnd(1) - 0.5) * 10, v: 3, du: (m.rnd(2) - 0.5) * 40, dv: 10 + m.rnd(3) * 14, drag: 2, life: 0.9, size: 5, alpha: 200, look: 'puff', colors: COLORS.stone, depth: 1 });
  });

  /** Coughs, cold breath, dust off a dry field: a few motes now and then, only where they can be seen. */
  function breathe(n, tick) {
    const m = motes(), face = (v) => ({ x: v.x, y: v.y, z: v.z ?? 0 });
    if (n.kind === 'sick') {
      const b = world.get(n.b);
      if (b) m.make({ x: b.x, y: b.y, z: b.z ?? 0, u: (m.rnd(1) - 0.5) * 26, v: 18 + m.rnd(2) * 14, du: 3, dv: 9, sway: 3, life: 2.6, size: 7, alpha: 220, look: 'puff', colors: GREEN, depth: 2 });
    }
    n.folk.forEach((id, k) => {
      const v = world.get(id);
      if (!v || (tick + k * 2) % 5 || v.pose === 'walk') return;
      if (v.pose === 'cough') for (let j = 0; j < 2; j++) m.make({ ...face(v), u: 4, v: 9, du: 12 + j * 7, dv: 3 + j * 4, drag: 1.4, life: 0.9, wait: j * 0.12, size: 4 - j, alpha: 230, look: 'puff', colors: GREEN, depth: 0.4 });
      if (n.kind === 'cold') m.make({ ...face(v), u: 3, v: 9, du: 6, dv: 5, drag: 0.8, life: 1.2, size: 4, alpha: 200, look: 'puff', colors: COLORS.steam, depth: 0.4 });
      if (v.pose === 'heave' && n.state === 'on') m.make({ ...face(v), u: 0, v: 12, du: (m.rnd(5) - 0.5) * 24, dv: 26, fall: 120, life: 0.6, size: 1, colors: COLORS.water, depth: 0.4 });
    });
    if (n.kind === 'dry' && tick % 3 === 0) m.make({ x: n.x + (m.rnd(6) - 0.5) * 2.4, y: n.y + (m.rnd(7) - 0.5) * 2.4, z: n.z, v: 1, du: 9, dv: 4, sway: 2, life: 1.8, size: 4, alpha: 130, look: 'puff', colors: COLORS.dust, depth: 1.5 });
  }

  function scene(ctx, n, time) {
    const { x, y, z } = n, met = n.state === 'met', on = n.state === 'on' || n.state === 'held', lamps = game.renderer.light.now.lamps;
    const fire = (X, Y, s = 'bonfire', d = 0) => { const Z = world.heightAt(X, Y); if (lamps > 0.05) push(ctx, X, Y, Z, X + Y + 0.4, light, 1.2 * lamps); push(ctx, X, Y, Z, X + Y + d, still, getSprite(s, { f: Math.floor(time * 8 + X * 3) & 3 })); };
    if (n.kind === 'hungry' && !met) n.props.forEach((o) => { push(ctx, o.x, o.y, z, o.x + o.y, still, getSprite('need-basket', { v: 1 })); push(ctx, o.x - 0.55, o.y + 0.35, z, o.x + o.y - 0.2, still, getSprite('need-basket', { v: 0 })); });
    if (n.kind === 'cold') { if (met) fire(x, y); else if (on) push(ctx, x, y, z, x + y, still, getSprite('need-ashes')); }
    if (n.kind === 'roof' && !n.climb && n.state !== 'over') n.props.forEach((o) => push(ctx, o.x, o.y, world.heightAt(o.x, o.y), o.x + o.y - 0.6, still, getSprite('need-ladder')));
    if (n.kind === 'harvest') n.props.forEach((o, k) => {
      if (n.state === 'over' && n.since > 1 + k * 0.5) return; // carried in
      const burning = met && n.since > k * 0.25, gone = met && n.since > 4 + k * 0.3, Z = world.heightAt(o.x, o.y);
      push(ctx, o.x, o.y, Z, o.x + o.y, still, getSprite('need-sheaf', { burnt: gone }));
      if (burning && !gone) fire(o.x, o.y, 'bonfire', 0.05);
    });
    if (n.kind === 'statue') {
      if (!met) { push(ctx, x, y, z, x + y - 0.02, still, getSprite('statue', { owner: 'rival', stage: 'done' })); push(ctx, x, y, z, x + y + 0.02, still, getSprite('need-swag')); }
      else push(ctx, x, y, z, x + y, still, getSprite('statue', { owner: 'rival', stage: 'wrecked', ruin: 'rubble' }));
    }
    if (n.kind === 'tower' && !(n.state === 'over' && n.since > 3)) push(ctx, x, y, z, x + y + (met ? 0 : 0.2), still, getSprite('need-tower', { fallen: met }));
    if (n.kind === 'march') {
      if (on) for (const id of n.folk) {
        const v = world.get(id);
        if (!v || v.held || v.inside) continue;
        const q = drawnAt(v);
        if (lamps > 0.05) push(ctx, q.x, q.y, (q.z ?? 0) + 1.6, q.x + q.y + 0.3, light, 0.9 * lamps);
        push(ctx, q.x + 5 / 32, q.y - 5 / 32, (q.z ?? 0) + 1, q.x + q.y + 0.05, still, getSprite('need-torch', { f: Math.floor(time * 8 + id) & 3 }));
      }
      if (met && n.since < 5) n.way.forEach((o, k) => { if (k % 2 === 0 && n.since < 2.5 + k * 0.22) fire(o.x, o.y, 'campfire'); }); // the torches lie where they fell
    }
  }

  return {
    draw(ctx) {
      used = 0;
      if (!needs.list.length) return;
      const time = game.clock.time, tick = Math.floor(time * 6), fresh = tick !== beat;
      beat = tick;
      const held = world.get(game.systems.hand?.state?.heldId), right = held ? new Set(needs.answers(held.kind === 'orb' ? { miracle: held.miracle } : { kind: held.kind })) : null;
      const calm = game.state.screen === 'title' || game.state.scene;
      for (const n of needs.list) {
        if (!here(ctx, n.x, n.y, n.z, 200)) continue;
        scene(ctx, n, time);
        if (n.state !== 'on') continue;
        if (fresh && !calm) breathe(n, tick);
        if (calm || n.climb || n.t < NEEDS.sign) continue;
        const pop = n.t - NEEDS.sign, up = pop < 0.1 ? 4 : pop < 0.2 ? -2 : Math.floor(time * 2) % 2, z = n.z + HIGH[n.kind];
        push(ctx, n.x, n.y, z, n.x + n.y + 9, sign, { n, up });
        if (!right?.has(n)) continue;
        const near = Math.hypot(held.x - n.x, held.y - n.y) < n.r + 4;
        push(ctx, n.x, n.y, z + 3 + (Math.floor(time * (near ? 8 : 4)) % 2) / 4, n.x + n.y + 9.1, still, getSprite('need-heart', { cruel: n.side === 'cruel', big: near }));
      }
    },
  };
}
