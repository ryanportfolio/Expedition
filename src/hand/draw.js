// Hand drawing: ground shadows, hover and selection outlines, the carried object and the hand
// itself. Every picture comes from getSprite() by name or from the entity's own sprite; nothing
// here holds art. Runs in draw(ctx) only, never on sim ticks.
import { getSprite, listSprites } from '../art/registry.js';
import { idx } from '../art/palette.js';
import { blendLut, makeLut } from '../art/lut.js';
import { drawText, measure, panel } from '../ui/draw.js';
import { createSprite } from '../art/sprite.js';
import { HAND } from './tunables.js';
import { blitThin } from './aside.js';

const SHADOWS = ['shadow-s', 'shadow-m', 'shadow-l'];
const PINCH = 26; // px: a held sprite no larger than this either way is drawn over the hand
const RING = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const rings = new WeakMap(); // sprite -> Map(palette index -> its outline as a sprite)
const STEP_LUTS = Array.from({ length: 17 }, (_, i) => makeLut((i - 8) / 8)); // alignment -1..1 in steps of 1/8
// What the hand wears at each of them: evil at -1, half and half at -0.5, good from 0 up.
const HAND_LUTS = STEP_LUTS.map((lut, i) => (i >= 8 ? STEP_LUTS[16] : i === 0 ? lut : blendLut(i / 8)));

/**
 * LUT the hand is drawn with, given the world's LUT. The world keeps a little of the evil look at
 * alignment 0, which in the hand would be crimson in icy cyan. The god's hand keeps its icy good look until the player actually leans evil, then turns
 * evenly with each step below 0, so the hand is the half blend at alignment -0.5 and full crimson-ash at -1. Any LUT that is not one
 * of the alignment LUTs (test LUTs, a LUT someone else set) is used as it is.
 */
export function handLut(lut) {
  const i = STEP_LUTS.indexOf(lut);
  if (i < 0) return lut;
  return HAND_LUTS[i];
}

/**
 * Blit that skips indices whose LUT color is fully transparent. renderer.lut starts all zero until the
 * alignment system installs a palette LUT, and test LUTs cover only a few ramps; the engine's blit
 * would write those zeros as holes in the view buffer. Same anchor and flipX rules as render/blit.js.
 */
export function blitOpaque(ctx, sprite, x, y, lut, flipX = false) {
  const { w, h, ax, ay, data } = sprite;
  const dst = ctx.buf, dw = ctx.w, dh = ctx.h;
  x |= 0; y |= 0;
  const top = y - ay, dir = flipX ? -1 : 1, base = x - dir * ax;
  for (let r = Math.max(0, -top); r < Math.min(h, dh - top); r++) {
    const drow = (top + r) * dw;
    for (let c = 0; c < w; c++) {
      const v = data[r * w + c];
      if (!v) continue;
      const dx = base + dir * c, col = lut[v];
      if (dx >= 0 && dx < dw && col >>> 24) dst[drow + dx] = col;
    }
  }
}

/** Just the outline round a sprite: 1 px of palette index `color`, and 1 px of ink outside it so the
 * line stands out on pale grain and on dark leaves alike. */
export function ringSprite(sprite, color) {
  let m = rings.get(sprite);
  if (!m) rings.set(sprite, (m = new Map()));
  let out = m.get(color);
  if (out) return out;
  const { w, h, data } = sprite, W = w + 4, H = h + 4, ink = idx('ink', 0);
  out = createSprite(W, H, sprite.ax + 2, sprite.ay + 2);
  const solid = (x, y) => x >= 2 && y >= 2 && x < w + 2 && y < h + 2 && data[(y - 2) * w + x - 2] !== 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!solid(x, y) && RING.some(([dx, dy]) => solid(x + dx, y + dy))) out.data[y * W + x] = color;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (out.data[y * W + x] || solid(x, y)) continue;
    if (RING.some(([dx, dy]) => { const X = x + dx, Y = y + dy; return X >= 0 && Y >= 0 && X < W && Y < H && out.data[Y * W + X] === color; })) out.data[y * W + x] = ink;
  }
  m.set(color, out);
  return out;
}

function colorOf(ctx, ramp, shade) {
  try { return ctx.lut[idx(ramp, shade)]; } catch { return ctx.lut[idx('ink', 7)]; }
}

/** Shadow size for an object of this sprite width, one size smaller when it is high up. */
export function shadowFor(e, above) {
  const w = e.sprite?.w ?? (e.kind === 'tree' ? 24 : 8);
  let i = w <= 10 ? 0 : w <= 20 ? 1 : 2;
  if (above > 4) i = Math.max(0, i - 1);
  return SHADOWS[i];
}

/** Draw-list item: a shadow on the terrain at (x, y), sorted just before things standing there. */
export function shadowItem(world, x, y, name, id) {
  const sprite = getSprite(name);
  return { x, y, z: world.heightAt(x, y) - 0.01, id, draw: (ctx, vx, vy) => blitOpaque(ctx, sprite, vx, vy, ctx.lut) };
}

/** Draws the outline round entity e where it is drawn (`at`), over the finished world, so it shows
 * even where a tree or a house stands in front. */
export function drawOutline(ctx, e, ramp, shade, at = e) {
  const sprite = at.sprite ?? e.sprite;
  if (!sprite) return;
  const v = ctx.toView(at.x, at.y, at.z ?? 0);
  blitOpaque(ctx, ringSprite(sprite, idx(ramp, shade)), v.vx, v.vy, handLut(ctx.lut), !!e.flipX);
}

const small = new Map(); // pose -> has a small version
/** The hand's sprite for a pose: the smaller one at the two closest zooms, so it never fills the screen. */
export const handSprite = (pose, scale = 3) => bakedHand(pose, scale >= 4);
/** The baked sprite of a pose, full size or small. */
export function bakedHand(pose, little) {
  if (!little) return getSprite(pose);
  const name = `${pose}-s`;
  if (!small.has(name)) small.set(name, listSprites().includes(name));
  return getSprite(small.get(name) ? name : pose);
}

/**
 * Screen overlay drawn after the world and effects: the carried objects again, back to front (so
 * nothing in front of them in the world hides what is in the hand), then the hand sprite for the
 * current pose (hand.sprite when the motion layer bent one; shifted by hand.dx, dy view px; hand.flip: from
 * the other side; hand.alpha of 256: thin), then `tag`
 * ({ text, icon, bad } or null): the amount carried or what letting go would do, to the hand's right
 * (its left when it would run past the view's right edge), with the sprite `icon` before it.
 */
export function drawTop(ctx, hand, held, tag = null) {
  const list = (Array.isArray(held) ? held : held ? [held] : []).filter((e) => e.sprite);
  list.sort((a, b) => a.x + a.y - (b.x + b.y) || (a.z ?? 0) - (b.z ?? 0));
  const load = () => {
    for (const e of list) {
      const v = ctx.toView(e.x, e.y, e.z);
      blitOpaque(ctx, e.sprite, v.vx, v.vy, e.lut ?? ctx.lut, !!e.flipX);
    }
  };
  // small things are pinched in front of the hand, where they can be seen; big ones are held by the top
  const pinched = list.length > 0 && list.every((e) => e.sprite.w <= PINCH && e.sprite.h <= PINCH);
  if (!pinched) load();
  const v = ctx.toView(hand.x, hand.y, hand.z);
  const sprite = hand.sprite ?? handSprite(hand.pose, ctx.game?.display.scale), flip = !!hand.flip, alpha = hand.alpha ?? 256;
  const hx = v.vx + (flip ? -1 : 1) * (hand.dx ?? 0), hy = v.vy + (hand.dy ?? 0);
  if (alpha >= 256) blitOpaque(ctx, sprite, hx, hy, handLut(ctx.lut), flip);
  else if (alpha > 0) blitThin(ctx, sprite, hx, hy, handLut(ctx.lut), flip, Math.round(alpha));
  if (pinched) load();
  if (!tag) return;
  const ic = tag.icon ?? null;
  // a paper chip with its drop shadow (1 px) round the icon and the text
  const inner = (ic ? ic.w + 2 : 0) + measure(tag.text), h = Math.max(ic?.h ?? 0, 5) + 6, width = inner + 7;
  const left = v.vx - (flip ? sprite.w - 1 - sprite.ax : sprite.ax);
  let x = left + sprite.w + HAND.labelGap;
  // near the right edge of the view the label goes on the hand's left instead
  if (x + width > ctx.w) x = left - HAND.labelGap - width;
  const y = v.vy - sprite.ay + Math.floor(sprite.h / 2) - (h >> 1);
  panel(ctx, { x, y, w: width - 1, h }, { body: 6 });
  x += 3;
  if (ic) {
    blitOpaque(ctx, ic, x + ic.ax, y + ((h - ic.h) >> 1) + ic.ay, ctx.lut);
    x += ic.w + 2;
  }
  drawText(ctx, tag.text, x, y + ((h - 5) >> 1), tag.bad ? colorOf(ctx, 'fire', 2) : colorOf(ctx, 'ui-ink', 1));
}
