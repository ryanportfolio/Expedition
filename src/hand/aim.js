// What the hand shows before the player lets go: the arc of a throw, the circle a miracle will cover
// and the things in it that it would change. Drawn only; nothing here touches the sim.
import { idx } from '../art/palette.js';
import { TUNING } from '../miracles/tuning.js';

/** Palette ramp each miracle's circle and outlines are drawn in: the colour of its orb. */
export const MIRACLE_RAMP = { rain: 'water', heal: 'heal', fire: 'fire', lightning: 'lightning', bounty: 'grain', meteor: 'fire' };

/** Tiles a miracle covers round where it lands. */
export function areaOf(miracle) {
  const t = TUNING[miracle];
  return t?.radius ?? t?.damageRadius ?? 2;
}

/** Would `miracle` change entity e? The same rules as src/miracles/effects.js and fire.js, for show. */
export function affects(miracle, e, d) {
  if (e.held || e.dying) return false;
  const alive = typeof e.hp !== 'number' || e.hp > 0;
  switch (miracle) {
    case 'rain': return e.burning > 0 || (typeof e.growth === 'number' && e.growth < 1);
    case 'heal': return (e.kind === 'villager' || e.kind === 'creature' || e.kind === 'building' || e.kind === 'tree') && e.hp > 0 && e.hp < 1;
    case 'meteor':
    case 'fire': return alive && (e.kind === 'villager' || e.kind === 'building' || e.kind === 'tree');
    case 'lightning': return alive && (e.kind === 'building' || e.kind === 'tree' || (e.kind === 'villager' && d <= (TUNING.lightning.killRadius ?? 1)));
    default: return false;
  }
}

const SEGMENTS = 40;
/** Draw method of one dash of the circle (`this` is the list item). */
function paintDash(ctx) {
  const c = ctx.game.renderer.lut[this.color], ink = ctx.game.renderer.lut[idx('ink', 0)];
  const steps = Math.max(5, Math.ceil(this.r * 3));
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i <= steps; i++) {
    const a = this.a0 + ((this.a1 - this.a0) * i) / steps;
    const x = this.cx + Math.cos(a) * this.r, y = this.cy + Math.sin(a) * this.r;
    const v = ctx.toView(x, y, ctx.world.heightAt(x, y));
    // a dark row under a light one: reads on grass, sand and water alike
    dot(ctx, v.vx, v.vy + (pass ? 0 : 2), pass ? c : ink, 2, pass ? 2 : 1);
  }
}
function dot(ctx, x, y, c, w = 1, h = 1) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const X = x + i, Y = y + j;
    if (X >= 0 && Y >= 0 && X < ctx.w && Y < ctx.h) ctx.buf[Y * ctx.w + X] = c;
  }
}

/** Reused draw-list items for one circle on the ground, one dash each, so houses in front of the
 * circle hide the part behind them. */
export function createCircle() {
  const items = Array.from({ length: SEGMENTS / 2 }, (_, i) => ({ x: 0, y: 0, z: 0, id: 0, i, a0: 0, a1: 0, cx: 0, cy: 0, r: 0, color: 0, draw: paintDash }));
  return {
    /** Puts the circle in the list, turned by `turn` radians. */
    push(list, world, cx, cy, r, ramp, turn = 0) {
      const n = r < 1 ? 5 : items.length;
      for (let i = 0; i < n; i++) {
        const it = items[i], a = (i / n) * Math.PI * 2 + turn;
        it.a0 = a; it.a1 = a + (Math.PI * 2 * 0.58) / n;
        it.cx = cx; it.cy = cy; it.r = r; it.color = idx(ramp, 6);
        it.x = cx + Math.cos(a) * r; it.y = cy + Math.sin(a) * r;
        it.z = world.heightAt(it.x, it.y);
        list.push(it);
      }
    },
  };
}

/** The spot the open hand points at: a spark on the ground, for when there is nothing there to outline. */
export function drawTip(ctx, hand) {
  const lut = ctx.game.renderer.lut, ink = lut[idx('ink', 0)], c = lut[idx('hand-glow', 7)];
  const p = ctx.toView(hand.x, hand.y, hand.z);
  dot(ctx, p.vx - 2, p.vy, ink, 5, 1); dot(ctx, p.vx, p.vy - 2, ink, 1, 5); dot(ctx, p.vx - 1, p.vy - 1, ink, 3, 3);
  dot(ctx, p.vx - 1, p.vy, c, 3, 1); dot(ctx, p.vx, p.vy - 1, c, 1, 3);
}

/**
 * Dots along the flight of something let go at (x, y, z) with velocity v, spaced evenly in time and
 * sliding forward with `time`, from the hand to the landing point ({ t } from predictLanding).
 */
export function drawArc(ctx, x, y, z, v, landing, g, time) {
  const lut = ctx.game.renderer.lut, ink = lut[idx('ink', 0)], c = lut[idx('hand-glow', 7)];
  const gap = 0.055, end = Math.min(landing.t, 2.5);
  for (let t = gap * (0.6 + ((time * 6) % 1)); t < end; t += gap) {
    const p = ctx.toView(x + v.vx * t, y + v.vy * t, z + v.vz * t - 0.5 * g * t * t);
    const big = t < end * 0.6 ? 2 : 1;
    dot(ctx, p.vx - 1, p.vy, ink, big + 2, big); dot(ctx, p.vx, p.vy - 1, ink, big, big + 2);
    dot(ctx, p.vx, p.vy, c, big, big);
  }
}
