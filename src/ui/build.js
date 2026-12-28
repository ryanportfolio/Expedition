// What the player may build, and the placement ghost. While a kind is picked on the build card
// (src/ui/panels.js), a dithered ghost of that building follows the pointer in the world, snapped
// to the tile under it, with its footprint outlined on the ground: green where the village would
// accept the plan, red (and the reason underneath) where it would not.
//
// Pure drawing and lookups: no game object, no DOM. The ui system owns the state and the input.
import { getSprite } from '../art/registry.js';
import { idx } from '../art/palette.js';
import { KINDS, PLACEABLE } from '../village/config.js';
import { col } from './draw.js';
import { text, textWidth } from './theme.js';

/** Tray order; the number keys pick them in this order. */
export const BUILD_KINDS = Object.freeze([...PLACEABLE]);
export const BUILD_KEYS = Object.freeze(Object.fromEntries(BUILD_KINDS.slice(0, 9).flatMap((_, i) => [[`Digit${i + 1}`, i], [`Numpad${i + 1}`, i]])));

/** Price and words of a kind, read from the village's building definitions. */
export const costOf = (kind) => KINDS[kind]?.cost ?? 0;
export const priceOf = (kind) => ({ wood: KINDS[kind]?.cost ?? 0, ore: KINDS[kind]?.ore ?? 0 });
const WORDS = { house: ['Home', 'More beds, more people.'], field: ['Field', 'Grows the grain your people eat.'], store: ['Store', 'Keeps grain, wood and ore.'] };
export const nameOf = (kind) => KINDS[kind]?.name ?? WORDS[kind]?.[0] ?? kind;
export const blurbOf = (kind) => KINDS[kind]?.blurb ?? WORDS[kind]?.[1] ?? '';

/** Footprint origin (top-left tile) for a kind centred on tile (tx, ty): the village's own rule
 * (even sizes extend toward +x / +y). */
export function footprint(kind, tx, ty) {
  const k = KINDS[kind];
  if (!k) return null;
  const ox = tx - ((k.fw - 1) >> 1), oy = ty - ((k.fh - 1) >> 1);
  return { ox, oy, fw: k.fw, fh: k.fh, cx: ox + k.fw / 2, cy: oy + k.fh / 2 };
}

// Village reasons are written for code; the player sees these. Unknown reasons show as they are.
const REASON_TEXT = [
  [/^water/, 'cannot build on water'],
  [/^bare rock/, 'cannot build on bare rock'],
  [/^not buildable/, 'cannot build on this ground'],
  [/^too steep/, 'ground too steep'],
  [/^out of range/, 'too far from your village'],
  [/^overlaps/, 'something already stands here'],
  [/^a rock/, 'a rock is in the way'],
  [/^trees/, 'trees are in the way'],
  [/^outside the map/, 'off the island'],
];
export function reasonText(reason) {
  if (!reason) return '';
  for (const [re, text] of REASON_TEXT) if (re.test(reason)) return text;
  return String(reason).replace(/["()]/g, '');
}

// ---------------------------------------------------------------- ghost
const TINT = { ok: 'heal', bad: 'fire' };
const ghostCache = new Map();

/** The building's finished player sprite recoloured into one ramp: green (heal) when ok, shades
 * lifted so the darkest outline still reads on dark ground; red when not, kept to the fire ramp's
 * low shades (its high shades turn orange and yellow). */
function tinted(kind, ok) {
  const src = getSprite(kind, { owner: 'player', stage: 'done' });
  const key = `${kind}|${ok}`;
  const hit = ghostCache.get(key);
  if (hit && hit.src === src) return hit.sprite;
  const ramp = ok ? TINT.ok : TINT.bad;
  const data = new Uint8Array(src.data.length);
  for (let i = 0; i < data.length; i++) {
    const v = src.data[i];
    if (!v) continue;
    const shade = (v - 1) % 8;
    data[i] = idx(ramp, ok ? Math.min(7, 1 + Math.round(shade * 0.85)) : 1 + Math.round(shade * 0.45));
  }
  const sprite = { w: src.w, h: src.h, ax: src.ax, ay: src.ay, data };
  ghostCache.set(key, { src, sprite });
  return sprite;
}

/**
 * Draws the placement ghost for hover { kind, tx, ty, ok, reason } and returns what it drew:
 * { rect (sprite bounds in view px), drawn (pixels written), label (reason text or null),
 * labelRect (the label's text box in view px, outline not included, or null) }.
 * The sprite goes down in a checkerboard (every other view pixel), except its darkest outline
 * shades, so the ground shows through; the footprint is outlined solid on the terrain.
 */
export function drawGhost(ctx, hover, heightAt) {
  const fp = footprint(hover.kind, hover.tx, hover.ty);
  if (!fp) return null;
  const { buf, w: W, h: H, lut } = ctx;
  const ok = !!hover.ok;
  const ramp = ok ? TINT.ok : TINT.bad;
  // footprint outline: the four edges of the tile rectangle, following the ground's height
  const edge = col(ctx, ramp, ok ? 6 : 3), edgeDark = col(ctx, ramp, ok ? 2 : 1);
  const corners = [[fp.ox, fp.oy], [fp.ox + fp.fw, fp.oy], [fp.ox + fp.fw, fp.oy + fp.fh], [fp.ox, fp.oy + fp.fh]];
  for (let e = 0; e < 4; e++) {
    const [ax, ay] = corners[e], [bx, by] = corners[(e + 1) % 4];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) * 24));
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, y = ay + ((by - ay) * i) / n;
      const p = ctx.toView(x, y, heightAt(x, y));
      if (p.vx >= 0 && p.vy >= 0 && p.vx < W && p.vy < H) buf[p.vy * W + p.vx] = edge;
      if (p.vx >= 0 && p.vy + 1 >= 0 && p.vx < W && p.vy + 1 < H) buf[(p.vy + 1) * W + p.vx] = edgeDark;
    }
  }
  // dithered sprite
  const sprite = tinted(hover.kind, ok);
  const at = ctx.toView(fp.cx, fp.cy, heightAt(fp.cx, fp.cy));
  const x0 = at.vx - sprite.ax, y0 = at.vy - sprite.ay;
  let drawn = 0;
  for (let sy = 0; sy < sprite.h; sy++) {
    const vy = y0 + sy;
    if (vy < 0 || vy >= H) continue;
    for (let sx = 0; sx < sprite.w; sx++) {
      const v = sprite.data[sy * sprite.w + sx];
      if (!v) continue;
      const vx = x0 + sx;
      if (vx < 0 || vx >= W) continue;
      const outline = (v - 1) % 8 <= 1;
      if (!outline && ((vx + vy) & 1)) continue;
      buf[vy * W + vx] = lut[v];
      drawn++;
    }
  }
  let label = null, labelRect = null;
  if (!ok && hover.reason) {
    label = reasonText(hover.reason);
    const tw = textWidth(label);
    const lx = Math.max(2, Math.min(W - tw - 3, Math.round(at.vx - tw / 2)));
    const ly = Math.max(2, Math.min(H - 11, y0 - 12)); // over the roof, clear of the pointer
    // small text straight over the world: a 1 px ink outline keeps it readable on sand, grass and water
    text(ctx, label, lx, ly, col(ctx, 'fire', 7), { outline: col(ctx, 'ui-ink', 0) });
    labelRect = { x: lx, y: ly, w: tw, h: 9 };
  }
  return { rect: { x: x0, y: y0, w: sprite.w, h: sprite.h }, drawn, label, labelRect, ramp };
}
