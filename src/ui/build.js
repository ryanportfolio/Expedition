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
import { glow } from '../miracles/paint.js';
import { godLook } from '../village/wonder.js';

/** People a town must once have had before a building is on offer; one its people ask for comes sooner.
 * A newcomer meets four, and the rest arrive one by one as the town grows. */
export const FROM = Object.freeze({ tavern: 18, shrine: 20, villa: 24, windmill: 27, statue: 30, bathhouse: 33, wonder: 36, harbour: 40 });
/** The tray's two tabs: what is built, and what is set down for looks. */
export const TABS = Object.freeze(['build', 'trim']);
/** Tray order; the number keys pick them in this order. */
export const BUILD_KINDS = Object.freeze([...PLACEABLE]);
export const BUILD_KEYS = Object.freeze(Object.fromEntries(BUILD_KINDS.slice(0, 9).flatMap((_, i) => [[`Digit${i + 1}`, i], [`Numpad${i + 1}`, i]])));

/** Price and words of a kind, read from the village's building definitions. */
export const costOf = (kind) => KINDS[kind]?.cost ?? 0;
export const priceOf = (kind) => ({ wood: KINDS[kind]?.cost ?? 0, ore: KINDS[kind]?.ore ?? 0 });
const WORDS = { house: ['Home', 'More beds, more people.'], field: ['Field', 'Grows the grain your people eat.'], store: ['Store', 'Keeps grain, wood and ore.'] };
export const tabOf = (kind) => (KINDS[kind]?.tab === 'trim' ? 'trim' : 'build');
/** Set down at once and one after another while the button is held (src/village/trims.js). */
export const isTrim = (kind) => KINDS[kind]?.tab === 'trim';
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
  [/^something from a tale/, 'something already stands here'],
  [/^a rock/, 'a rock is in the way'],
  [/^trees/, 'trees are in the way'],
  [/^outside the map/, 'off the island'],
  [/^needs the shore/, 'put it by the sea'],
  [/^one wonder/, 'one is enough'],
  [/^needs a town/, 'your town is too small yet'],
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
function tinted(kind, ok, mood) {
  const src = getSprite(kind, { owner: 'player', stage: 'done', ...(mood && (kind === 'wonder' || kind === 'statue') ? { mood } : null) });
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

/** A building the plan would help, or that would help it: it glows, and light runs to it from the plan. */
function touched(ctx, b, fp, heightAt) {
  const t = ctx.game.clock.time, k = 0.75 + 0.25 * Math.sin(t * 4), gold = col(ctx, 'fire', 6), pale = col(ctx, 'fire', 7), { buf, w, h } = ctx;
  const dot = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) buf[y * w + x] = c; };
  const p = ctx.toView(b.x, b.y, b.z ?? heightAt(b.x, b.y)), q = ctx.toView(fp.cx, fp.cy, heightAt(fp.cx, fp.cy));
  glow(ctx, p.vx, p.vy - (b.type === 'field' ? 0 : 8), b.fw * 15, b.fw * 10, (120 * k) | 0, (84 * k) | 0, (20 * k) | 0);
  const c = [[b.tx, b.ty], [b.tx + b.fw, b.ty], [b.tx + b.fw, b.ty + b.fh], [b.tx, b.ty + b.fh]];
  for (let e = 0; e < 4; e++) for (let i = 0, n = 24 * Math.max(b.fw, b.fh); i <= n; i++) {
    const x = c[e][0] + ((c[(e + 1) % 4][0] - c[e][0]) * i) / n, y = c[e][1] + ((c[(e + 1) % 4][1] - c[e][1]) * i) / n, v = ctx.toView(x, y, b.z ?? 0);
    if ((i + Math.floor(t * 14)) % 8 < 5) dot(v.vx, v.vy, gold);
  }
  for (let i = 0; i < 5; i++) { const u = (t * 0.9 + i / 5) % 1, x = Math.round(q.vx + (p.vx - q.vx) * u), y = Math.round(q.vy + (p.vy - q.vy) * u - 14 * 4 * u * (1 - u)); dot(x, y, pale); dot(x + 1, y, gold); dot(x, y + 1, gold); }
}

/** The edge of the land a town may build on: points round the circles `areas` ([x, y, r] each), without
 * those another circle covers. */
export function townEdge(areas) {
  const out = [];
  for (const [x, y, r] of areas) {
    const n = Math.round(r * 150);
    for (let i = 0; i < n; i++) {
      if (i % 16 > 9) continue; // dashes
      const px = x + Math.cos((i / n) * 2 * Math.PI) * r, py = y + Math.sin((i / n) * 2 * Math.PI) * r;
      if (!areas.some((a) => (a[0] - px) ** 2 + (a[1] - py) ** 2 < a[2] * a[2] - 0.02)) out.push([px, py]);
    }
  }
  return out;
}
/** Draws it as a dashed line on the ground while a building is in hand. */
export function drawEdge(ctx, points, heightAt) {
  const lit = col(ctx, 'ui-parchment', 7), dark = col(ctx, 'ui-ink', 1), { buf, w, h } = ctx;
  for (const [x, y] of points) {
    const p = ctx.toView(x, y, heightAt(x, y));
    if (p.vx < 1 || p.vy < 1 || p.vx >= w - 1 || p.vy >= h - 1) continue;
    const i = p.vy * w + p.vx;
    buf[i] = lit;
    if (buf[i + w] !== lit) buf[i + w] = dark;
  }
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
  if (ok) for (const b of ctx.game?.systems?.village?.sim?.touches?.(hover.kind, fp.ox, fp.oy) ?? []) touched(ctx, b, fp, heightAt);
  const sprite = tinted(hover.kind, ok, godLook(ctx.game?.state?.alignment ?? 0));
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
    if (!hover.told) text(ctx, label, lx, ly, col(ctx, 'fire', 7), { outline: col(ctx, 'ui-ink', 0) });
    labelRect = { x: lx, y: ly, w: tw, h: 9 };
  }
  return { rect: { x: x0, y: y0, w: sprite.w, h: sprite.h }, drawn, label, labelRect, ramp };
}
