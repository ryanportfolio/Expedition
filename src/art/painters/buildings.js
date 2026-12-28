// Building painters: `house`, `villa`, `field`, `store`, `tavern`, `garden`, `statue`, `shrine`, `mine`
// and `temple`, each with { owner: 'player'|'rival', stage: 'blueprint'|'building'|'done'|'wrecked',
// growth (fields), empty (a worked-out mine), look (LOOK_COUNT in src/village/config.js), rise (0-2, how
// far a site has got), fed (0-3, what a blueprint was brought), mood (the player's statue) }; and the
// ground tiles of the `street` and the `bundle` people carry when they move house.
//
// Every building is modelled as flat faces in world space (x, y in tiles from the footprint
// center, z in pixels up) and rasterized with the shared iso projection, so walls, roofs and
// footprints line up with the terrain grid exactly: a 2 x 2 footprint is 64 px wide, 3 x 3 is
// 96 px. Each face is shaded by a material function of its own surface coordinates (u along the
// face in screen px, v up the face in px), which is how timber frames, stone courses, planks,
// and roof tiles stay straight on slanted iso faces.
//
// Layers: ground apron (the footprint, trodden earth / paving / tilled soil), a cast shadow to
// the bottom-right (light from the top-left), the building mass with an ink outline, then thin
// details that must stay 1 px (scaffold poles). The anchor is the footprint center on the ground.
//
// Stages, shared by all kinds:
//   done      the finished building.
//   building  the same model clipped to the lower walls, with scaffold poles, ledgers, a ladder
//             and a lumber stack.
//   blueprint a faint ghost: the done model's silhouette and edges in the pale parchment ramp,
//             a few dots of fill, dashed footprint outline. No ink.
//             `hurt` 1: holes in the roof, broken panes. `hurt` 2: a corner fallen in as well.
//   wrecked   `ruin` 'shell' (burnt out): the model clipped at half height with a ragged top, charred to
//             soot. `ruin` 'rubble' (struck down): clipped at the ankles under a heap of its own blocks.
//             Both with fallen beams on a scorched apron.
// Player style: timber frame, cream plaster, terracotta tiles, stone footings, chimneys; houses come in
// four looks (opt `look` 0..3, LOOKS). Rival style: sandstone walls, copper domes and vaults, arched doors.
// Every window pane is painted with the 'glass' ramp, which the light pass lights up after dark. Rival buildings use only
// ramps that never shift with alignment (parchment-tone sandstone, clay, ink), so the player's
// alignment never repaints the rival village; the player's buildings shift through the LUT.

import { idx, RAMP, SHADES } from '../palette.js';
import { createSprite, ellipse, line, outline, polygon, px, stamp, trim } from '../sprite.js';
import { KINDS, LOOK_COUNT } from '../../village/config.js';
import { MIRACLES, TUNING } from '../../miracles/tuning.js';

const STAGES = ['blueprint', 'building', 'done', 'wrecked'];
const INK = idx('ink', 0);

// ---- small helpers -----------------------------------------------------------------------------

function hash(a, b = 0, c = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return (h ^ (h >>> 16)) >>> 0;
}
const clampShade = (s) => Math.max(0, Math.min(SHADES - 1, Math.round(s)));
const C = (ramp, shade) => idx(ramp, clampShade(shade));
const rampOfIndex = (v) => Math.floor((v - 1) / SHADES);
const shadeOfIndex = (v) => (v - 1) % SHADES;

/** Canvas for a footprint: anchor at the footprint center, `up` px of headroom above the top corner. */
function canvas(fw, fh, up = 64, down = 10) {
  const half = (fw + fh) * 4;
  const w = (fw + fh) * 16 + 12;
  return createSprite(w, up + half * 2 + down, w / 2, up + half);
}

/** World point (tiles, tiles, px up) to sprite pixel coordinates (pixel corners). */
const P = (s, x, y, z = 0) => [s.ax + (x - y) * 16, s.ay + (x + y) * 8 - z];

// ---- face rasterizer ---------------------------------------------------------------------------
//
// A drawing context g = { s, clip, jag } paints into sprite s. Faces above `clip` (px) are cut,
// with a jagged edge of up to `jag` px, for half-built and wrecked stages.

function ctx(s) { return { s, clip: Infinity, jag: 0, mask: new Uint8Array(s.w * s.h) }; }

/**
 * Fills a planar face given by origin O and edge vectors A, B (world: tiles, tiles, px). With
 * tri = true the face is the triangle O, O+A, O+B, else the parallelogram. `paint` is a palette
 * index or (u, v, f, x, y) => index (0 = skip) where u, v are the face's own coordinates in px
 * (u along A measured in screen x, or along the screen length when A is vertical; v along B in
 * screen length) and f = { lu, lv } their full lengths.
 */
function face(g, O, A, B, paint, tri = false) {
  const { s } = g;
  const corner = (k) => P(s, O[0] + k[0] * A[0] + k[1] * B[0], O[1] + k[0] * A[1] + k[1] * B[1], O[2] + k[0] * A[2] + k[1] * B[2]);
  const pts = tri ? [corner([0, 0]), corner([1, 0]), corner([0, 1])] : [corner([0, 0]), corner([1, 0]), corner([1, 1]), corner([0, 1])];
  const SA = [(A[0] - A[1]) * 16, (A[0] + A[1]) * 8 - A[2]];
  const SB = [(B[0] - B[1]) * 16, (B[0] + B[1]) * 8 - B[2]];
  const det = SA[0] * SB[1] - SA[1] * SB[0];
  if (Math.abs(det) < 1e-6) return;
  const lu = Math.abs(SA[0]) > 0.5 ? Math.abs(SA[0]) : Math.hypot(SA[0], SA[1]);
  const lv = Math.hypot(SB[0], SB[1]);
  const f = { lu, lv };
  const m = { w: s.w, h: s.h, data: g.mask };
  polygon(m, pts, 1);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1);
  x1 = Math.min(s.w - 1, Math.ceil(x1) + 1); y1 = Math.min(s.h - 1, Math.ceil(y1) + 1);
  const S0 = pts[0];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * s.w + x;
    if (!g.mask[i]) continue;
    g.mask[i] = 0;
    const dx = x + 0.5 - S0[0], dy = y + 0.5 - S0[1];
    const u = (dx * SB[1] - dy * SB[0]) / det, v = (SA[0] * dy - SA[1] * dx) / det;
    const z = O[2] + u * A[2] + v * B[2];
    if (z > g.clip + (g.jag ? (hash(x >> 1, 7) % (g.jag + 1)) - g.jag / 2 : 0)) continue;
    const c = typeof paint === 'function' ? paint(u * lu, v * lv, f, x, y) : paint;
    if (c) s.data[i] = c;
  }
}

/** Axis box from (x0, y0, z0) to (x1, y1, z1); visible faces only: front (+y), side (+x), top. */
function box(g, x0, y0, x1, y1, z0, z1, { front, side, top }) {
  const h = z1 - z0;
  // Cut open (half built or wrecked): the inner faces of the back walls show above the floor.
  if (z1 > g.clip && z0 < g.clip && h > 6) {
    if (front) face(g, [x0, y0, z0], [x1 - x0, 0, 0], [0, 0, h], typeof front === 'function' ? shadeShift(front, -2) : front);
    if (side) face(g, [x0, y1, z0], [0, y0 - y1, 0], [0, 0, h], typeof side === 'function' ? shadeShift(side, 1) : side);
  }
  if (front) face(g, [x0, y1, z0], [x1 - x0, 0, 0], [0, 0, h], front);
  if (side) face(g, [x1, y1, z0], [0, y0 - y1, 0], [0, 0, h], side);
  // Floors and ledges of an unfinished or ruined building sit in shadow.
  const t = g.clip < Infinity && typeof top === 'function' ? shadeShift(top, -2) : g.clip < Infinity && top ? 1 + rampOfIndex(top) * SHADES + clampShade(shadeOfIndex(top) - 2) : top;
  if (t && z1 <= g.clip) face(g, [x0, y0, z1], [x1 - x0, 0, 0], [0, y1 - y0, 0], t);
}

/** Wraps a paint function so its result is n shades lighter (or darker for n < 0). */
function shadeShift(paint, n) {
  return (...a) => {
    const v = paint(...a);
    return v ? 1 + rampOfIndex(v) * SHADES + clampShade(shadeOfIndex(v) + n) : v;
  };
}

// ---- materials ---------------------------------------------------------------------------------
// Each returns paint(u, v, f, x, y). `b` is the base shade of the face (front faces lit, side
// faces two shades darker, tops brightest).

const mat = {
  /** Fieldstone: a flat wall with a few single stones picked out, a shaded foot. */
  fieldstone: (b, ramp = 'stone') => (u, v, f) => {
    if (v < 1 && f.lv > 5) return C(ramp, b - 1);
    const row = Math.floor(v / 3), col = Math.floor((u + (row % 2) * 3) / 6);
    const n = hash(col, row, 3) % 7;
    return C(ramp, b + (n === 0 ? -1 : n === 1 ? 1 : 0));
  },
  /** Cut stone: flat, with one quiet course line every h px and a rare darker block. */
  blocks: (b, ramp, h = 5, w = 8) => (u, v) => {
    const row = Math.floor(v / h), off = row % 2 ? w / 2 : 0;
    const n = hash(Math.floor((u + off) / w), row, 5) % 6;
    if (v % h < 1 && row > 0) return C(ramp, b - (n < 3 ? 1 : 0));
    return C(ramp, b - (n === 0 ? 1 : 0));
  },
  /** Lime plaster in a timber frame: corner and middle posts, sill, top plate, a mid rail and a brace. */
  timberFrame: (b) => (u, v, f, x, y) => {
    const wood = C('bark', b - 2);
    if (u < 1.2 || u > f.lu - 1.2 || v > f.lv - 1.4) return wood;
    return C('plaster', v > f.lv - 3 ? b - 1 : b);
  },
  /** Vertical boards with quiet seams. */
  planks: (b, w = 4) => (u, v, f) => {
    if (v > f.lv - 1) return C('bark', b - 1);
    return C('bark', b - (u % w < 1 ? 1 : 0));
  },
  /** Player roof tiles: clean courses down the slope, a lit ridge, a shaded eave. */
  tiles: (b) => (u, v, f) => {
    if (v < 1.2) return C('tile', b + 2);
    if (v > f.lv - 1.2) return C('tile', b - 2);
    return C('tile', b - (v % 4 < 1 ? 1 : 0));
  },
  /** Terracotta roof tile courses (barrel vaults). */
  clayTiles: (b) => (u, v) => {
    return C('copper', b - (u % 4 < 1 ? 1 : 0));
  },
  /** Flat roof or paving: a lit surface with a shaded rim. */
  slab: (b, ramp) => (u, v, f) => C(ramp, b - (u < 1 || v < 1 ? 1 : 0)),
};

const STONE_R = 'ui-parchment'; // rival sandstone (never shifts with alignment)

// ---- ground aprons -----------------------------------------------------------------------------

/** World (x, y) on the ground plane under sprite pixel (px, py). */
function groundAt(s, x, y) {
  const a = (x + 0.5 - s.ax) / 16, b = (y + 0.5 - s.ay) / 8;
  return [(a + b) / 2, (b - a) / 2];
}

/** Fills the footprint diamond (inset by `inset` tiles) with paint(wx, wy, x, y). */
function apron(s, fw, fh, paint, inset = 0) {
  const hx = fw / 2 - inset, hy = fh / 2 - inset;
  const pts = [P(s, -hx, -hy), P(s, hx, -hy), P(s, hx, hy), P(s, -hx, hy)];
  const m = createSprite(s.w, s.h);
  polygon(m, pts, 1);
  for (let i = 0; i < m.data.length; i++) {
    if (!m.data[i]) continue;
    const x = i % s.w, y = (i - x) / s.w;
    const [wx, wy] = groundAt(s, x, y);
    const c = paint(wx, wy, x, y, Math.min(hx - Math.abs(wx), hy - Math.abs(wy)));
    if (c) s.data[i] = c;
  }
  return s;
}

/** A softly wavering border: true where the apron gives way to the grass round it. */
const frayed = (wx, wy, edge, by = 0.1) => edge < by + 0.07 * Math.sin(wx * 9 + 1) * Math.sin(wy * 8 + 2);

/** Paving: big flat flags with quiet joints. */
const paving = (ramp, b, cell) => (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => {
  if (edge < 0.05) return C(ramp, b - 2);
  const cu = ((wx + 6) / cell) % 1, cv = ((wy + 6) / cell) % 1, w = 0.0625 / cell;
  return C(ramp, b - (cu < w || cv < w ? 1 : 0));
}, 0.06);

const aprons = {
  /** Trodden earth with a soft edge into the grass. */
  yard: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => (frayed(wx, wy, edge) ? 0 : C('dirt', 5))),
  /** Villa court: earth with a paved front. */
  court: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => {
    if (frayed(wx, wy, edge)) return 0;
    if (wy > 0.46 && edge > 0.08) return C('stone', ((wx + 6) / 0.5) % 1 < 0.125 || ((wy + 6) / 0.5) % 1 < 0.125 ? 4 : 5);
    return C('dirt', 5);
  }),
  /** Mown lawn crossed by two gravel paths. */
  lawn: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => {
    if (frayed(wx, wy, edge, 0.03)) return 0;
    if (Math.abs(wx) < 0.17 || Math.abs(wy) < 0.17) return C('sand', 5);
    return C('grass', Math.floor((wx + 6) * 4) % 2 ? 4 : 5);
  }),
  /** Rival paving: pale sandstone flags. */
  cobbles: (s, fw, fh) => paving(STONE_R, 4, 0.5)(s, fw, fh),
  /** Temple court: big stone flags. */
  flags: (s, fw, fh) => paving('stone', 4, 0.75)(s, fw, fh),
};

/** Darkens apron pixels that lie down-right of the building mass (cast shadow, light top-left). */
function castShadow(ground, mass) {
  const { w, h } = ground;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const v = ground.data[i];
    if (!v || mass.data[i]) continue;
    const near = (dx, dy) => { const xx = x - dx, yy = y - dy; return xx >= 0 && yy >= 0 && xx < w && yy < h && mass.data[yy * w + xx]; };
    if (near(2, 1) || near(4, 2) || near(5, 1)) ground.data[i] = 1 + rampOfIndex(v) * SHADES + Math.max(0, shadeOfIndex(v) - 2);
  }
}

// ---- reusable parts ----------------------------------------------------------------------------

/** Gable roof with the ridge along world y (ridge at x = xm). */
function gableY(g, x0, x1, y0, y1, ze, zr, mf, mb, edge) {
  const xm = (x0 + x1) / 2, L = y1 - y0;
  face(g, [x0, y0, ze], [0, L, 0], [xm - x0, 0, zr - ze], mb);
  face(g, [x0, y1, ze], [xm - x0, 0, zr - ze], [0, 0, -2], edge);
  face(g, [xm, y1, zr], [x1 - xm, 0, ze - zr], [0, 0, -2], edge);
  face(g, [xm, y0, zr], [0, L, 0], [x1 - xm, 0, ze - zr], mf);
  face(g, [x1, y0, ze], [0, L, 0], [0, 0, -2], edge);
}

/** Dome on a circle of radius r (tiles) at world (cx, cy, z), height h px, terracotta courses. */
function dome(g, cx, cy, z, r, h, ramp = 'copper') {
  const { s } = g;
  if (z + 1 > g.clip) return;
  const [ox, oy] = P(s, cx, cy, z);
  const rx = r * 16 * Math.SQRT2, ry = rx / 2;
  const x0 = Math.floor(ox - rx - 1), x1 = Math.ceil(ox + rx + 1);
  const y0 = Math.floor(oy - h - 1), y1 = Math.ceil(oy + ry + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
    const nx = (x + 0.5 - ox) / rx;
    const yc = y + 0.5 - oy;
    const ny = yc < 0 ? yc / h : yc / ry;
    const d = nx * nx + ny * ny;
    if (d > 1) continue;
    if (oy - (y + 0.5) > g.clip - z + (g.jag ? hash(x, 9) % (g.jag + 1) : 0)) continue;
    // Lambert on a sphere normal, light from the top-left.
    const nz = Math.sqrt(Math.max(0, 1 - d));
    const lam = Math.max(0, -0.55 * nx - 0.5 * (yc < 0 ? ny : 0.3) + 0.67 * nz);
    let shade = 1.4 + 5.2 * lam;
    // Tile courses: rings every quarter of the height, and seams down the sides.
    const ring = yc < 0 ? (-yc / h) * 5 : 0;
    if (yc < 0 && ring % 1 < 0.22) shade -= 1.2;
    if (Math.abs((Math.asin(Math.max(-1, Math.min(1, nx))) * 7) % 1) < 0.12 && yc < 0) shade -= 0.8;
    if (d > 0.82) shade = Math.min(shade, 2);
    s.data[y * s.w + x] = C(ramp, shade);
  }
  // Finial knob.
  if (z + h + 3 <= g.clip) {
    px(s, ox - 0.5, oy - h - 1, C(ramp, 5));
    px(s, ox - 0.5, oy - h - 2, C(ramp, 6));
    px(s, ox - 1.5, oy - h - 1, C(ramp, 3));
  }
}

/** Upright cylinder (barrel, jar body, stump): radius r px, from z0 to z1 at world (x, y). */
function barrel(g, x, y, z0, z1, ramp, shades = [2, 3, 5]) {
  const { s } = g;
  const [cx, cy] = P(s, x, y, z0);
  const r = 2;
  for (let yy = Math.round(cy - (z1 - z0)); yy <= Math.round(cy); yy++)
    for (let xx = Math.round(cx - r); xx < Math.round(cx + r); xx++) {
      const k = xx - Math.round(cx - r);
      px(s, xx, yy, C(ramp, k === 0 ? shades[2] : k === 2 * r - 1 ? shades[0] : shades[1]));
    }
  for (let xx = Math.round(cx - r) + 1; xx < Math.round(cx + r) - 1; xx++) px(s, xx, Math.round(cy - (z1 - z0)) - 1, C(ramp, shades[2] + 1));
  // Hoops.
  if (ramp === 'bark') for (let xx = Math.round(cx - r); xx < Math.round(cx + r); xx++) {
    px(s, xx, Math.round(cy - 1), C('ink', 2));
    px(s, xx, Math.round(cy - (z1 - z0) + 1), C('ink', 2));
  }
}

/**
 * Pixel drawing on a wall: `rows` (top to bottom, '.' = skip) laid on the front wall y = at
 * (axis 'y', centered on world x = c) or the side wall x = at (axis 'x', centered on world y = c),
 * bottom row z0 px up. Columns step down the wall's 2:1 slope, so every pane keeps its size.
 * A drawing with glass in it is left out while the wall is cut below its top: no half windows.
 */
function decal(g, axis, at, c, z0, rows, key) {
  const { s } = g;
  const w = rows[0].length, h = rows.length;
  if (z0 + h > g.clip && rows.some((r) => r.includes('g'))) return;
  const [cx] = axis === 'y' ? P(s, c, at) : P(s, at, c);
  const X0 = Math.round(cx - w / 2);
  for (let i = 0; i < w; i++) {
    const d = (X0 + i + 0.5 - s.ax) / 16;
    const foot = Math.round(s.ay + (axis === 'y' ? d + 2 * at : 2 * at - d) * 8 - z0);
    for (let j = 0; j < h; j++) {
      const v = key[rows[h - 1 - j][i]];
      if (v && z0 + j < g.clip) px(s, X0 + i, foot - 1 - j, v);
    }
  }
}

// Window panes are always the 'glass' ramp: the light pass turns it into lamplight after dark.
const GLASS = { g: C('glass', 3), G: C('glass', 5) };
const PANE = ['fffff', 'fGggf', 'fgggf', 'fgggf', 'fffff'];
const SHUTTERED = ['.fffff.', 'SfGggfS', 'SfgggfS', 'SfgggfS', '.fffff.'].map((r) => r[0] + r + r[6]);
const TALL = ['.fff.', 'fGggf', 'fgggf', 'fgggf', 'fgggf', 'fgggf', 'fffff'];
const ARCHED = ['.fff.', 'fGggf', 'fgggf', 'fgggf', 'fffff'];

/** Hanging lantern: a 3 x 3 pane in a dark cage. */
function lantern(g, axis, at, c, z0) {
  decal(g, axis, at, c, z0, ['..f..', 'fffff', 'fgggf', 'fgggf', 'fgggf', 'fffff'], { ...GLASS, f: C('ink', 1) });
}

/** Clay amphora: rounded body, neck, lip. */
function jar(g, x, y, z = 0) {
  const { s } = g;
  const [cx, cy] = P(s, x, y, z);
  const X = Math.round(cx), Y = Math.round(cy);
  const map = ['.33.', '.44.', '5544', '5443', '5443', '.43.'];
  map.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, X - 2 + c, Y - map.length + r, C('clay', Number(ch))); }));
}

/** Burlap sack sitting on the ground. */
function sack(g, x, y) {
  const { s } = g;
  const [cx, cy] = P(s, x, y, 0);
  const X = Math.round(cx), Y = Math.round(cy);
  const map = ['.3.', '544', '5443', '5433'];
  map.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, X - 2 + c, Y - map.length + r, C('sand', Number(ch))); }));
}

/** One log lying along world y from y0 to y1 (cut end at y1 facing front-left), radius 1.5 px. */
function log(g, x, y0, y1, z, char = false) {
  const { s } = g;
  const steps = Math.max(2, Math.round((y1 - y0) * 24));
  const body = char ? C('ink', 2) : C('bark', 3);
  for (let k = 0; k <= steps; k++) {
    const [cx, cy] = P(s, x, y0 + ((y1 - y0) * k) / steps, z);
    ellipse(s, cx - 0.5, cy - 0.5, 2, 1.6, body);
    px(s, cx - 1, cy - 2.5, char ? C('ink', 3) : C('bark', 5));
    px(s, cx, cy - 2.5, char ? C('ink', 3) : C('bark', 4));
  }
  const [ex, ey] = P(s, x, y1, z);
  ellipse(s, ex - 0.5, ey - 0.5, 2, 1.6, char ? C('ink', 1) : C('sand', 5));
  if (!char) { px(s, ex - 0.5, ey - 0.5, C('sand', 3)); px(s, ex - 0.5, ey + 1, C('sand', 4)); }
}

/** Pyramid stack of logs (3, 2, 1) along world y, centered at (x, y). */
function logStack(g, x, y, len = 0.62, char = false) {
  const rows = [[-0.3, 0, 0.3], [-0.15, 0.15], [0]];
  rows.forEach((xs, r) => {
    for (const dx of xs) log(g, x + dx, y - len / 2, y + len / 2, 2 + r * 3.6, char);
  });
}

// ---- building models ---------------------------------------------------------------------------
// Each model: { fw, fh, apron, body: [x0, y0, x1, y1, top] (scaffold frame), draw(g, o) } where
// o = { owner, char } and draw paints the mass. Back-to-front order inside draw.

/** The four player houses: same walls and height, their own shutters, roof shade, chimney side and extra. */
const LOOKS = [
  { shutter: ['cloth-player', 4], roof: 4, chimney: -0.36, extra: 'flowers' },
  { shutter: ['foliage', 4], roof: 3, chimney: 0.3, extra: 'awning' },
  { shutter: ['heart', 3], roof: 5, chimney: -0.36, extra: 'porch' },
  { shutter: ['grain', 4], roof: 4, chimney: 0.3, extra: 'bush' },
];

/** Homes past the first four looks: the ridge runs the other way (4, 5) or the house stands two floors tall (6). */
function gabledHouse(look) {
  const tall = look === 6;
  const x0 = tall ? -0.5 : -0.58, x1 = tall ? 0.5 : 0.58, y0 = -0.66, y1 = 0.6, zw = tall ? 25 : 16;
  const roof = look === 5 ? 'thatch' : 'tile', b = look === 5 ? 5 : look === 6 ? 3 : 5;
  const courses = (n) => (u, v, f) => C(roof, n + (v < 1.2 ? 1 : 0) - (v > f.lv - 1.2 ? 2 : 0) - (v % 4 < 1 ? 1 : 0));
  const shut = [['tile', 4], ['cloth-player', 4], ['foliage', 4]][look - 4];
  const S = (n) => C(shut[0], shut[1] + n);
  const zr = zw + (tall ? 13 : 14);
  return {
    apron: aprons.yard, body: [x0, y0, x1, y1, zw],
    draw(g) {
      box(g, x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04, -2, 3, { front: mat.fieldstone(4), side: mat.fieldstone(3), top: C('stone', 5) });
      box(g, x0, y0, x1, y1, 3, zw, { front: mat.timberFrame(6), side: mat.timberFrame(4) });
      if (tall) { // the floor between the storeys: a beam that catches the light
        box(g, x0 - 0.05, y0, x1 + 0.05, y1 + 0.05, 14, 16, { front: C('bark', 4), side: C('bark', 2), top: C('bark', 5) });
        box(g, x0 - 0.03, y0, x1 + 0.03, y1 + 0.03, 16, zw, { front: mat.timberFrame(6), side: mat.timberFrame(4) });
      }
      const dx = x0 + 0.3, wx = x1 - 0.32, yf = y1 + (tall ? 0.03 : 0), xf = x1 + (tall ? 0.03 : 0);
      decal(g, 'y', y1, dx, 1, ['.ffff.', 'fddddf', 'fdDddf', 'fdDddf', 'fdDdkf', 'fdDddf', 'fdDddf', 'tttttt'],
        { f: C('bark', 1), d: S(0), D: S(-1), k: C('grain', 6), t: C('stone', 6) });
      decal(g, 'y', y1, wx, 5, PANE, { ...GLASS, f: C('bark', 2) });
      for (const y of [0.26, -0.3]) decal(g, 'x', x1, y, 5, tall ? PANE : SHUTTERED, { ...GLASS, f: C('bark', 1), S: S(-1) });
      if (tall) {
        decal(g, 'y', yf, 0, 17, SHUTTERED, { ...GLASS, f: C('bark', 2), S: S(1) });
        for (const y of [0.26, -0.3]) decal(g, 'x', xf, y, 17, PANE, { ...GLASS, f: C('bark', 1) });
      }
      // The gable end faces the front, with a little pane under the ridge.
      face(g, [x0, yf, zw], [x1 - x0, 0, 0], [(x1 - x0) / 2, 0, zr - zw - 2], (u, v) => C('plaster', v < 1 ? 4 : 6), true);
      const rx = x1 + 0.12;
      box(g, 0.2, -0.5, 0.42, -0.28, zw + 2, zr + 7, { front: C('stone', 4), side: C('stone', 3) });
      box(g, 0.17, -0.53, 0.45, -0.25, zr + 7, zr + 9, { front: C('stone', 5), side: C('stone', 4), top: C('ink', 1) });
      gableY(g, -rx, rx, y0 - 0.12, y1 + 0.14, zw - 2, zr, courses(b - 1), courses(b), C(roof, 1));
      decal(g, 'y', yf + 0.02, 0, zw + 1, ['.fff.', 'fGggf', 'fgggf', 'fffff'], { ...GLASS, f: C('bark', 2) });
      if (look === 4) { sack(g, x1 - 0.1, y1 + 0.26); barrel(g, x1 + 0.22, 0.1, 0, 5, 'bark'); }
      if (look === 5) decal(g, 'y', y1 + 0.06, wx, 2, ['.rlrlr.', 'lrlrlrl', 'bbbbbbb'], { l: C('foliage', 4), r: C('grain', 6), b: C('bark', 4) });
      if (look === 6) shrub(g, wx + 0.05, y1 + 0.24);
    },
  };
}

function playerHouse({ look = 0 } = {}) {
  if (look > 3) return gabledHouse(look);
  const x0 = -0.66, x1 = 0.66, y0 = -0.52, y1 = 0.52, zw = 17;
  const L4 = LOOKS[look];
  const shut = (n) => C(L4.shutter[0], L4.shutter[1] + n);
  return {
    apron: aprons.yard, body: [x0, y0, x1, y1, zw],
    draw(g) {
      const { s } = g;
      // Stone plinth, plastered walls with timber corners.
      box(g, x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04, -2, 3, { front: mat.fieldstone(4), side: mat.fieldstone(3), top: C('stone', 5) });
      box(g, x0, y0, x1, y1, 3, zw, { front: mat.timberFrame(6), side: mat.timberFrame(4) });
      // Gable end under the roof on the +x side.
      face(g, [x1, y1, zw], [0, y0 - y1, 0], [0, (y0 + y1) / 2 - y1, 12], (u, v) => C('plaster', v < 1 ? 3 : 4), true);
      // Door, shuttered windows, a pane up in the gable.
      const dx = x0 + 0.33, wx = x1 - 0.41;
      decal(g, 'y', y1, dx, 1, ['.ffff.', 'fddddf', 'fdDddf', 'fdDddf', 'fdDdkf', 'fdDddf', 'fdDddf', 'fdDddf', 'tttttt'],
        { f: C('bark', 1), d: C('bark', 4), D: C('bark', 3), k: C('grain', 6), t: C('stone', 6) });
      decal(g, 'y', y1, wx, 5, SHUTTERED, { ...GLASS, f: C('bark', 2), S: shut(1) });
      decal(g, 'x', x1, 0, 6, SHUTTERED, { ...GLASS, f: C('bark', 1), S: shut(0) });
      decal(g, 'x', x1, 0, 17, PANE, { ...GLASS, f: C('bark', 1) });
      if (L4.extra === 'flowers') {
        decal(g, 'y', y1 + 0.06, wx + 0.06, 3, ['.rlrlrlr.', 'lrlrlrlrl', 'bbbbbbbbb'], { l: C('foliage', 4), r: C('heart', 5), b: C('bark', 4) });
      }
      // Roof: back slope, chimney through it, front slope.
      const rx0 = x0 - 0.1, rx1 = x1 + 0.1, ry0 = y0 - 0.16, ry1 = y1 + 0.16, ze = 16, zr = 30;
      const L = rx1 - rx0, ym = 0, r = L4.roof, rim = C('tile', 1);
      face(g, [rx0, ry0, ze], [L, 0, 0], [0, ym - ry0, zr - ze], mat.tiles(r - 1));
      face(g, [rx1, ry0, ze], [0, ym - ry0, zr - ze], [0, 0, -2], rim);
      const c = L4.chimney, top = c > 0 ? 39 : 34; // the right end lies lower on screen: a taller stack keeps the height
      box(g, c - 0.11, -0.34, c + 0.11, -0.12, 26, top, { front: C('stone', 4), side: C('stone', 3) });
      box(g, c - 0.14, -0.37, c + 0.14, -0.09, top, top + 2, { front: C('stone', 5), side: C('stone', 4), top: C('ink', 1) });
      face(g, [rx1, ym, zr], [0, ry1 - ym, ze - zr], [0, 0, -2], rim);
      face(g, [rx0, ym, zr], [L, 0, 0], [0, ry1 - ym, ze - zr], mat.tiles(r));
      face(g, [rx0, ry1, ze], [L, 0, 0], [0, 0, -2], rim);
      // The extra by the door.
      if (L4.extra === 'awning' && g.clip > 14) {
        const stripe = (u) => (Math.floor(u / 2) % 2 ? C('plaster', 7) : shut(1));
        face(g, [dx - 0.28, y1, 13], [0.56, 0, 0], [0, 0.36, -3], stripe);
        face(g, [dx - 0.28, y1 + 0.36, 10], [0.56, 0, 0], [0, 0, -2], (u) => (Math.floor(u / 2) % 2 ? C('plaster', 5) : shut(-1)));
      } else if (L4.extra === 'porch' && g.clip > 14) {
        const px0 = dx - 0.3, px1 = dx + 0.3, py = y1 + 0.38;
        for (const x of [px0 + 0.05, px1 - 0.05]) line(s, ...P(s, x, py - 0.04, 0), ...P(s, x, py - 0.04, 10), C('bark', 3));
        face(g, [px0, y1, 15], [px1 - px0, 0, 0], [0, py - y1, -5], mat.tiles(r - 1));
        face(g, [px0, py, 10], [px1 - px0, 0, 0], [0, 0, -1], rim);
      } else if (L4.extra === 'bush') {
        shrub(g, wx, y1 + 0.2);
      }
      if (L4.extra === 'flowers' || L4.extra === 'awning') barrel(g, x1 + 0.2, y0 + 0.14, 0, 5, 'bark');
    },
  };
}

/** Round flowering bush at the foot of a wall. */
function shrub(g, x, y) {
  const { s } = g;
  const [cx, cy] = P(s, x, y, 0);
  const X = Math.round(cx), Y = Math.round(cy);
  const map = ['..566...', '.56r65..', '5665556.', '56r55r54', '45555544', '.344443.'];
  map.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, X - 4 + c, Y - map.length + r + 1, ch === 'r' ? C('heart', 6) : C('foliage', Number(ch) - 1)); }));
}

const RIVAL_PANE = { ...GLASS, f: C('clay', 4) };
const RIVAL_PANE_SIDE = { ...GLASS, f: C('clay', 3) };

/** Rival homes: a domed cube (0), a flat roof with a sun sail (1), two stepped cubes (2), a long vault (3). */
function rivalHouse({ look = 0 } = {}) {
  const x0 = -0.6, x1 = 0.6, y0 = -0.6, y1 = 0.6, zw = look === 2 ? 11 : look === 1 ? 14 : 15;
  const band = [['copper', 4], ['clay', 4], ['copper', 4], ['clay', 5]][look];
  const wall = (b, d) => (u, v, f, x, y) => (v > f.lv - 2 ? C(band[0], band[1] - d) : mat.blocks(b, STONE_R)(u, v, f, x, y));
  return {
    apron: aprons.cobbles, body: [x0, y0, x1, y1, zw],
    draw(g) {
      const { s } = g;
      box(g, x0, y0, x1, y1, 0, zw, { front: wall(5, 0), side: wall(3, 2), top: mat.slab(6, STONE_R) });
      // Arched door, arched panes.
      arch(g, 'y', y1, -0.3, 0.36, 0, 10);
      decal(g, 'y', y1, 0.24, 4, ARCHED, RIVAL_PANE);
      for (const y of [0.27, -0.27]) decal(g, 'x', x1, y, 4, ARCHED, RIVAL_PANE_SIDE);
      if (look === 0) {
        dome(g, 0, 0, zw, 0.42, 10);
        jar(g, 0.12, y1 + 0.2);
      } else if (look === 1) {
        // A roof terrace: low parapet, pots, a striped sail on poles.
        for (const [a, b, c, d] of [[x0, y0, x1, y0 + 0.08], [x0, y0, x0 + 0.08, y1]]) box(g, a, b, c, d, zw, zw + 3, { front: C(STONE_R, 5), side: C(STONE_R, 3), top: C(STONE_R, 7) });
        jar(g, 0.36, -0.3, zw);
        if (g.clip > zw + 12) {
          for (const [x, y] of [[-0.44, -0.4], [-0.44, 0.36], [0.2, 0.36]]) line(s, ...P(s, x, y, zw), ...P(s, x, y, zw + 9), C('clay', 2));
          face(g, [-0.5, -0.46, zw + 11], [0.78, 0, -1], [0, 0.9, -3], (u) => (Math.floor(u / 3) % 2 ? C('ui-parchment', 7) : C('copper', 5)));
        }
        for (const [a, b, c, d] of [[x0, y1 - 0.08, x1, y1], [x1 - 0.08, y0, x1, y1]]) box(g, a, b, c, d, zw, zw + 3, { front: C(STONE_R, 5), side: C(STONE_R, 3), top: C(STONE_R, 7) });
        jar(g, 0.14, y1 + 0.2);
        jar(g, 0.34, y1 + 0.24);
      } else if (look === 2) {
        // An upper room set back, with its own small dome and an outside stair.
        box(g, -0.5, -0.5, 0.2, 0.2, zw, zw + 12, { front: wall(5, 0), side: wall(3, 2), top: mat.slab(6, STONE_R) });
        decal(g, 'y', 0.2, -0.15, zw + 3, ARCHED, RIVAL_PANE);
        decal(g, 'x', 0.2, -0.15, zw + 3, ARCHED, RIVAL_PANE_SIDE);
        dome(g, -0.15, -0.15, zw + 12, 0.27, 7);
        jar(g, 0.42, 0.1, zw);
        for (let k = 0; k < 4; k++) box(g, x1, 0.4 - k * 0.2, x1 + 0.2, 0.6 - k * 0.2, 0, 2 + k * 3, { front: C(STONE_R, 5), side: C(STONE_R, 4), top: C(STONE_R, 7) });
      } else {
        // A vaulted roof in clay tiles, the ridge along x.
        const N = 8, r = 0.62, hv = 9;
        const segs = Array.from({ length: N }, (_, k) => [Math.PI * (k / N), Math.PI * ((k + 1) / N)]).sort((p, q) => Math.cos(p[0]) - Math.cos(q[0])).reverse();
        segs.sort((p, q) => -Math.cos(p[0]) + Math.cos(q[0]));
        for (const [a0, a1] of segs) {
          const ya = -Math.cos(a0) * r, yb = -Math.cos(a1) * r, za = Math.sin(a0) * hv, zb = Math.sin(a1) * hv;
          const lit = 2.6 + 3.2 * Math.max(0, 0.8 * Math.sin((a0 + a1) / 2) - 0.35 * Math.cos((a0 + a1) / 2));
          face(g, [x0 - 0.04, ya, zw + za], [x1 - x0 + 0.08, 0, 0], [0, yb - ya, zb - za], (u) => C('clay', lit + 1 - (u % 5 < 1 ? 1 : 0)));
        }
        if (zw + 4 <= g.clip) {
          const pts = Array.from({ length: N + 1 }, (_, k) => P(s, x1 + 0.04, -Math.cos(Math.PI * (k / N)) * (r - 0.04), zw + Math.sin(Math.PI * (k / N)) * (hv - 1)));
          polygon(s, pts, C(STONE_R, 3));
          decal(g, 'x', x1 + 0.04, 0, zw + 1, ARCHED, RIVAL_PANE_SIDE);
        }
        jar(g, 0.5, y1 + 0.18);
      }
    },
  };
}

/** Arched opening on a wall plane: axis 'y' = front wall at y = at, 'x' = side wall at x = at. */
function arch(g, axis, at, c, w, z0, h) {
  const paint = (u, v, f) => {
    const r = f.lu / 2, dx = u - r, top = f.lv - r * 0.9;
    if (v > top && dx * dx + ((v - top) / 0.9) ** 2 > r * r) return 0;
    const edge = Math.abs(dx) > r - 1 || (v > top && dx * dx + ((v - top) / 0.9) ** 2 > (r - 1) ** 2);
    return edge ? C('clay', 4) : C('ink', 1);
  };
  if (axis === 'y') face(g, [c - w / 2, at + 0.001, z0], [w, 0, 0], [0, 0, h], paint);
  else face(g, [at + 0.001, c + w / 2, z0], [0, -w, 0], [0, 0, h], paint);
}

/** Heap of ore lumps on the ground round world (x, y): grey stone streaked rust-red, back to front. */
function oreHeap(g, x, y, stone = 'rock') {
  const { s } = g;
  const lumps = [[-0.12, -0.12, 4], [0.1, -0.1, 4], [-0.18, 0.08, 2], [0.02, 0.02, 7], [0.16, 0.1, 2], [-0.05, 0.18, 1], [0.12, 0.22, 0]];
  lumps.forEach(([dx, dy, z], k) => {
    const [cx, cy] = P(s, x + dx, y + dy, z);
    const ore = k % 2 === 0;
    ellipse(s, cx - 0.5, cy - 1.5, 2.2, 1.7, ore ? C('clay', 3) : C(stone, 3));
    px(s, cx - 1, cy - 3, ore ? C('clay', 6) : C(stone, 5));
    px(s, cx, cy - 3, ore ? C('clay', 5) : C(stone, 4));
    px(s, cx + 1, cy - 1, ore ? C('clay', 2) : C(stone, 2));
  });
}

// The store (step 3 of docs/gameplay-spec.md) holds grain, wood and ore, and shows all three so the
// hand can tell them apart (src/systems/hand.js storeKindAt draws by the third of the sprite under
// the pointer): the ore heap on the left (low x, high y), the barn with its grain sacks in the
// middle, the log stack on the right (high x, low y).
function playerStore() {
  const x0 = -0.78, x1 = 0.22, y0 = -0.82, y1 = 0.2, zw = 12;
  return {
    apron: aprons.yard, body: [x0, y0, x1, y1, zw],
    draw(g, o) {
      const { s } = g;
      box(g, x0 - 0.05, y0 - 0.05, x1 + 0.05, y1 + 0.05, -3, 3, { front: mat.fieldstone(4), side: mat.fieldstone(3), top: C('stone', 5) });
      box(g, x0, y0, x1, y1, 3, zw, { front: mat.planks(5), side: mat.planks(3) });
      // Plank gable on the front (+y) end.
      face(g, [x0, y1, zw], [x1 - x0, 0, 0], [(x1 - x0) / 2, 0, 10], mat.planks(5), true);
      // Wide double door standing open, sacks inside.
      face(g, [x0 + 0.22, y1 + 0.001, 3], [0.56, 0, 0], [0, 0, 9], (u, v, f) => {
        if (u < 1 || u > f.lu - 1 || v > f.lv - 1) return C('bark', 1);
        if (v < 4 && u > 3 && u < 7) return C('sand', v > 2.5 ? 4 : 3);
        return C('ink', 1);
      });
      const rx0 = x0 - 0.18, rx1 = x1 + 0.18, ry0 = y0 - 0.1, ry1 = y1 + 0.12;
      gableY(g, rx0, rx1, ry0, ry1, 9, 24, mat.tiles(3), mat.tiles(4), C('tile', 1));
      decal(g, 'y', y1, (x0 + x1) / 2, 13, PANE, { ...GLASS, f: C('bark', 1) });
      // Wood on the right: the log stack between its posts.
      for (const [x, y] of [[0.36, -0.86], [0.86, -0.86]]) line(s, ...P(s, x, y, 0), ...P(s, x, y, 11), C('bark', 2));
      logStack(g, 0.62, -0.5, 0.62, o.char);
      for (const [x, y] of [[0.36, -0.12], [0.86, -0.12]]) {
        const [a, b] = P(s, x, y, 0), [c, d] = P(s, x, y, 11);
        line(s, a, b, c, d, C('bark', 3));
        px(s, c, d, C('bark', 5));
      }
      // Ore on the left: a heap in a plank bin, a pick leaning on it.
      box(g, -0.92, 0.3, -0.84, 0.9, 0, 4, { front: C('bark', 3), side: C('bark', 2), top: C('bark', 5) });
      oreHeap(g, -0.55, 0.6);
      const [hx, hy] = P(s, -0.22, 0.86, 0);
      line(s, hx, hy, hx - 2, hy - 7, C('bark', 4));
      line(s, hx - 4, hy - 7, hx, hy - 8, C('ink', 5));
      // Grain in the middle, by the door.
      sack(g, 0.0, 0.5);
      sack(g, 0.2, 0.58);
      barrel(g, 0.4, 0.3, 0, 6, 'bark');
    },
  };
}

function rivalStore() {
  const x0 = -0.8, x1 = 0.25, y0 = -0.8, y1 = 0.15, zw = 11;
  return {
    apron: aprons.cobbles, body: [x0, y0, x1, y1, zw],
    draw(g, o) {
      box(g, x0, y0, x1, y1, 0, zw, { front: mat.blocks(5, STONE_R), side: mat.blocks(3, STONE_R) });
      // Barrel vault along x: half cylinder of clay tiles, back segments first.
      const N = 10, rv = (y1 - y0) / 2 + 0.04, hv = 8, yc = (y0 + y1) / 2;
      const segs = [];
      for (let k = 0; k < N; k++) {
        const a0 = Math.PI * (k / N), a1 = Math.PI * ((k + 1) / N);
        segs.push({ a0, a1, ny: Math.cos((a0 + a1) / 2) });
      }
      segs.sort((p, q) => p.ny - q.ny);
      for (const sg of segs) {
        const ya = yc - Math.cos(sg.a0) * rv, za = Math.sin(sg.a0) * hv, yb = yc - Math.cos(sg.a1) * rv, zb = Math.sin(sg.a1) * hv;
        const lit = 2.5 + 3.5 * Math.max(0, 0.75 * Math.sin((sg.a0 + sg.a1) / 2) + 0.45 * sg.ny);
        face(g, [x0 - 0.04, ya, zw + za], [x1 - x0 + 0.08, 0, 0], [0, yb - ya, zb - za], mat.clayTiles(lit));
      }
      const { s } = g;
      const pts = [];
      for (let k = 0; k <= N; k++) { const a = Math.PI * (k / N); pts.push([x1, yc - Math.cos(a) * (rv - 0.04), zw + Math.sin(a) * (hv - 1)]); }
      if (zw + 2 <= g.clip) polygon(s, pts.map(([x, y, z]) => P(s, x, y, z)), C(STONE_R, 3));
      arch(g, 'y', y1, -0.42, 0.36, 0, 9);
      decal(g, 'y', y1, 0.02, 4, ARCHED, RIVAL_PANE);
      decal(g, 'x', x1, yc, 9, ARCHED, RIVAL_PANE_SIDE);
      // Wood on the right in a low sandstone bay.
      box(g, 0.34, -0.9, 0.9, -0.8, 0, 8, { front: mat.blocks(4, STONE_R, 3, 5), side: mat.blocks(3, STONE_R, 3, 5), top: C(STONE_R, 6) });
      logStack(g, 0.62, -0.5, 0.6, o.char);
      // Ore on the left in a sandstone bin.
      box(g, -0.92, 0.28, -0.82, 0.9, 0, 5, { front: mat.blocks(4, STONE_R, 3, 5), side: mat.blocks(3, STONE_R, 3, 5), top: C(STONE_R, 6) });
      oreHeap(g, -0.55, 0.6, 'ink');
      // Grain in the middle: jars and a sack by the door.
      jar(g, 0.05, 0.45);
      jar(g, 0.25, 0.55);
      sack(g, 0.45, 0.32);
    },
  };
}

// ---- the finer buildings: villa, tavern, garden, statue, shrine ----------------------------------

/** Hipped roof over a rectangle, the ridge along x between `in` tiles from each end. */
function hipX(g, x0, x1, y0, y1, ze, zr, inset, ramp, b) {
  const ym = (y0 + y1) / 2;
  const slope = (n) => (u, v, f) => C(ramp, n - ((f.lv - v) % 4 < 1 ? 1 : 0) + (v > f.lv - 1.2 ? 1 : 0));
  const quad = (A, B, Ct, D, n) => { // eave A-B, ridge D-C: two triangles and the strip between
    face(g, A, B.map((k, i) => k - A[i]), D.map((k, i) => k - A[i]), slope(n), true);
    face(g, B, Ct.map((k, i) => k - B[i]), D.map((k, i) => k - B[i]), slope(n), true);
  };
  const R0 = [x0 + inset, ym, zr], R1 = [x1 - inset, ym, zr];
  quad([x0, y0, ze], [x1, y0, ze], R1, R0, b - 1);
  face(g, [x0, y0, ze], [0, y1 - y0, 0], R0.map((k, i) => k - [x0, y0, ze][i]), slope(b), true);
  face(g, [x1, y1, ze], [0, y0 - y1, 0], R1.map((k, i) => k - [x1, y1, ze][i]), slope(b - 2), true);
  // The front slope as rows, so its tile courses run straight from end to end.
  const N = Math.round(Math.hypot((y1 - ym) * 8, zr - ze));
  for (let k = 0; k < N; k++) {
    const t0 = k / N, t1 = (k + 1) / N, at = (t) => [x0 + inset * t, y1 + (ym - y1) * t, ze + (zr - ze) * t], end = (t) => x1 - inset * t;
    const A = at(t0), L = end(t0) - A[0];
    face(g, A, [L, 0, 0], [0, (ym - y1) * (t1 - t0) * 1.6, (zr - ze) * (t1 - t0) * 1.6], C(ramp, k % 4 === 3 ? b - 1 : k > N - 2 ? b + 1 : b));
  }
  face(g, [x0, y1, ze], [x1 - x0, 0, 0], [0, 0, -2], C(ramp, 1));
  face(g, [x1, y1, ze], [0, y0 - y1, 0], [0, 0, -2], C(ramp, 1));
}

/** The villa: two floors under a hipped roof, a columned porch and a lower wing with a roof terrace. */
function playerVilla({ look = 0 } = {}) {
  const roof = look ? 3 : 5, shut = look ? 'foliage' : 'cloth-player';
  return {
    apron: aprons.court, body: [-1.26, -0.72, 0.5, 0.5, 31],
    draw(g) {
      // Wing on the right, one floor, its roof a terrace.
      box(g, 0.3, -0.6, 1.24, 0.42, -2, 3, { front: mat.fieldstone(4), side: mat.fieldstone(3), top: C('stone', 5) });
      box(g, 0.34, -0.56, 1.2, 0.38, 3, 15, { front: mat.timberFrame(6), side: mat.timberFrame(4), top: mat.slab(5, 'tile') });
      for (const y of [0.12, -0.3]) decal(g, 'x', 1.2, y, 5, PANE, { ...GLASS, f: C('bark', 1) });
      decal(g, 'y', 0.38, 0.86, 5, SHUTTERED, { ...GLASS, f: C('bark', 2), S: C(shut, 5) });
      if (g.clip > 20) {
        shrub(g, 0.76, -0.16 - 0.9);
        rail3(g, [0.34, 0.38], [1.2, 0.38], 15); rail3(g, [1.2, 0.38], [1.2, -0.56], 15);
      }
      // Main house, two floors.
      box(g, -1.24, -0.76, 0.42, 0.46, -2, 3, { front: mat.fieldstone(4), side: mat.fieldstone(3), top: C('stone', 5) });
      box(g, -1.2, -0.72, 0.38, 0.42, 3, 31, { front: mat.timberFrame(7), side: mat.timberFrame(4) });
      box(g, -1.24, -0.72, 0.42, 0.46, 14, 16, { front: C('stone', 6), side: C('stone', 3), top: C('stone', 7) });
      for (const x of [-0.98, -0.41, 0.16]) decal(g, 'y', 0.42, x, 18, SHUTTERED, { ...GLASS, f: C('bark', 2), S: C(shut, 5) });
      decal(g, 'x', 0.38, -0.2, 18, SHUTTERED, { ...GLASS, f: C('bark', 1), S: C(shut, 3) });
      for (const x of [-0.98, 0.16]) decal(g, 'y', 0.42, x, 4, TALL, { ...GLASS, f: C('bark', 2) });
      // Porch: steps, a double door, two columns and a balcony over them.
      decal(g, 'y', 0.42, -0.41, 3, ['.ffffff.', 'fddDDddf', 'fdDddDdf', 'fdDddDdf', 'fdDkkDdf', 'fdDddDdf', 'fdDddDdf', 'fdDddDdf'], { f: C('stone', 6), d: C('bark', 4), D: C('bark', 3), k: C('grain', 6) });
      box(g, -0.78, 0.46, -0.04, 0.9, 0, 2, { front: C('stone', 5), side: C('stone', 3), top: mat.slab(6, 'stone') });
      for (const x of [-0.7, -0.12]) box(g, x - 0.05, 0.72, x + 0.05, 0.82, 2, 13, { front: C('stone', 7), side: C('stone', 4), top: C('stone', 7) });
      box(g, -0.8, 0.42, -0.02, 0.88, 13, 15, { front: C('stone', 6), side: C('stone', 4), top: C('stone', 6) });
      if (g.clip > 20) { rail3(g, [-0.8, 0.88], [-0.02, 0.88], 15); rail3(g, [-0.02, 0.88], [-0.02, 0.46], 15); }
      // Chimneys and roof.
      box(g, -1.02, -0.5, -0.82, -0.3, 31, 48, { front: C('stone', 4), side: C('stone', 3), top: C('ink', 1) });
      hipX(g, -1.3, 0.48, -0.82, 0.52, 31, 44, 0.55, 'tile', roof);
      box(g, 0.0, -0.32, 0.18, -0.14, 40, 49, { front: C('stone', 5), side: C('stone', 3), top: C('ink', 1) });
      // Planting along the front.
      shrub(g, -1.16, 0.72); shrub(g, 0.36, 0.66);
      for (const [x, y] of [[0.8, 0.66], [1.1, 0.6]]) flowerTuft(g, x, y, 'heart');
    },
  };
}

/** A low white balustrade between two points on a floor z px up. */
function rail3(g, a, b, z) {
  const { s } = g, n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 8));
  if (z + 4 > g.clip) return;
  for (let k = 0; k <= n; k += 1) { const [x, y] = P(s, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, z); if (k % 2 === 0) line(s, x, y - 1, x, y - 3, C('stone', 5)); }
  line(s, ...P(s, a[0], a[1], z + 4), ...P(s, b[0], b[1], z + 4), C('stone', 7));
}

/** Three blossoms on a bit of green. */
function flowerTuft(g, x, y, ramp, b = 6) {
  const { s } = g, [cx, cy] = P(s, x, y, 0), X = Math.round(cx), Y = Math.round(cy);
  ['.4r4.', 'r454r', '43r34'].forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, X - 2 + c, Y - 3 + r, ch === 'r' ? C(ramp, b) : C('foliage', Number(ch))); }));
}

/** A courtyard house: walls round a fountain court, a domed hall at the back, a watch turret. */
function rivalVilla({ look = 0 } = {}) {
  const band = look ? 'clay' : 'copper';
  const wall = (b, d) => (u, v, f, x, y) => (v > f.lv - 2 ? C(band, 4 - d) : mat.blocks(b, STONE_R)(u, v, f, x, y));
  return {
    apron: aprons.cobbles, body: [-1.3, -0.8, 0.7, 0.45, 20],
    draw(g) {
      // Hall at the back with its dome.
      box(g, -1.3, -0.8, 0.5, 0.45, 0, 20, { front: wall(5, 0), side: wall(3, 2), top: mat.slab(6, STONE_R) });
      arch(g, 'y', 0.45, -0.4, 0.42, 0, 13);
      for (const x of [-1.02, 0.18]) decal(g, 'y', 0.45, x, 6, TALL, RIVAL_PANE);
      for (const y of [0.12, -0.42]) decal(g, 'x', 0.5, y, 11, ARCHED, RIVAL_PANE_SIDE);
      dome(g, -0.4, -0.18, 20, 0.52, 13, band === 'clay' ? 'clay' : 'copper');
      for (const [x, y] of [[-1.12, 0.27], [0.32, 0.27], [0.32, -0.62]]) dome(g, x, y, 20, 0.14, 4, band === 'clay' ? 'clay' : 'copper');
      // Lower wing with a terrace and a sail.
      box(g, 0.5, -0.7, 1.26, 0.3, 0, 11, { front: wall(5, 0), side: wall(3, 2), top: mat.slab(6, STONE_R) });
      decal(g, 'y', 0.3, 0.9, 3, ARCHED, RIVAL_PANE);
      for (const y of [0.02, -0.4]) decal(g, 'x', 1.26, y, 3, ARCHED, RIVAL_PANE_SIDE);
      jar(g, 0.74, -0.42, 11); jar(g, 1.06, 0.06, 11);
      // Pots and cypress along the front.
      cypress(g, -1.2, 0.74); cypress(g, 0.42, 0.74);
      jar(g, -0.72, 0.68); jar(g, -0.08, 0.68);
    },
  };
}

/** A clipped cypress, `h` px tall. */
function cypress(g, x, y, h = 15) {
  const { s } = g, [cx, cy] = P(s, x, y, 0), X = Math.round(cx), Y = Math.round(cy);
  for (let k = 0; k < h; k++) {
    const w = k < 2 ? 0 : Math.round(2.4 * Math.sin((Math.PI * (k - 1)) / (h + 1)) + 0.3);
    for (let d = -w; d <= w; d++) px(s, X + d, Y - k, k < 2 ? C('bark', 2) : C('moss', d < 0 ? 5 : d > 0 ? 2 : 3 + (k % 3 === 0 ? 1 : 0)));
  }
}

/** Table with two mugs and a bench each side. */
function table(g, x, y, ramp = 'dirt') {
  const { s } = g;
  box(g, x - 0.2, y - 0.3, x + 0.2, y - 0.22, 0, 3, { front: C(ramp, 3), side: C(ramp, 2), top: C(ramp, 5) });
  box(g, x - 0.2, y - 0.12, x + 0.2, y + 0.12, 0, 5, { front: C(ramp, 3), side: C(ramp, 2), top: C(ramp, 6) });
  box(g, x - 0.2, y + 0.22, x + 0.2, y + 0.3, 0, 3, { front: C(ramp, 4), side: C(ramp, 2), top: C(ramp, 5) });
  for (const d of [-0.1, 0.08]) { const [a, b] = P(s, x + d, y, 6); px(s, a, b, C('grain', 6)); px(s, a, b + 1, C('clay', 4)); }
}

/** The tavern: a big thatched hall, a hanging sign, barrels, and tables out under a striped awning. */
function playerTavern() {
  const x0 = -1.3, x1 = 0.28, y0 = -0.74, y1 = 0.42, zw = 21;
  const thatch = (n) => (u, v, f) => C('thatch', n + (v < 2 ? 1 : 0) - (v > f.lv - 2 ? 2 : 0) - (hash(Math.floor(u / 2), Math.floor(v / 5), 4) % 6 === 0 ? 1 : 0));
  return {
    apron: aprons.yard, body: [x0, y0, x1, y1, zw],
    draw(g) {
      const { s } = g;
      box(g, x0 - 0.04, y0 - 0.04, x1 + 0.04, y1 + 0.04, -2, 4, { front: mat.fieldstone(4), side: mat.fieldstone(3), top: C('stone', 5) });
      const beams = (b) => (u, v, f) => (u < 1.2 || u > f.lu - 1.2 || v > f.lv - 1.4 || (u % 8 < 1.1 && b > 4) ? C('bark', b - 3) : C('plaster', b));
      box(g, x0, y0, x1, y1, 4, zw, { front: beams(6), side: beams(4) });
      face(g, [x1, y1, zw], [0, y0 - y1, 0], [0, (y0 + y1) / 2 - y1, 14], (u, v) => C('plaster', v < 1 ? 3 : 4), true);
      decal(g, 'x', x1, (y0 + y1) / 2, 23, PANE, { ...GLASS, f: C('bark', 1) });
      // A wide open door with the light on inside, broad low windows.
      decal(g, 'y', y1, -0.72, 1, ['.ffffff.', 'fggGGggf', 'fgGggGgf', 'fggggggf', 'fggggggf', 'fgddddgf', 'fgddddgf', 'tttttttt'], { ...GLASS, f: C('bark', 1), d: C('bark', 3), t: C('stone', 6) });
      for (const x of [-1.1, -0.26]) decal(g, 'y', y1, x, 6, ['fffffff', 'fGgfGgf', 'fggfggf', 'fggfggf', 'fffffff'], { ...GLASS, f: C('bark', 2) });
      decal(g, 'y', y1, 0.08, 6, PANE, { ...GLASS, f: C('bark', 2) });
      decal(g, 'x', x1, -0.42, 6, PANE, { ...GLASS, f: C('bark', 1) });
      const rx0 = x0 - 0.12, rx1 = x1 + 0.12, ry0 = y0 - 0.12, ry1 = y1 + 0.13, ym = (y0 + y1) / 2, ze = 20, zr = 38, L = rx1 - rx0;
      face(g, [rx0, ry0, ze], [L, 0, 0], [0, ym - ry0, zr - ze], thatch(4));
      face(g, [rx1, ry0, ze], [0, ym - ry0, zr - ze], [0, 0, -3], C('thatch', 1));
      box(g, -1.02, -0.5, -0.76, -0.24, 29, 45, { front: mat.fieldstone(4), side: mat.fieldstone(3) });
      box(g, -1.05, -0.53, -0.73, -0.21, 45, 47, { front: C('stone', 5), side: C('stone', 4), top: C('ink', 1) });
      face(g, [rx1, ym, zr], [0, ry1 - ym, ze - zr], [0, 0, -3], C('thatch', 2));
      face(g, [rx0, ym, zr], [L, 0, 0], [0, ry1 - ym, ze - zr], thatch(6));
      face(g, [rx0, ry1, ze], [L, 0, 0], [0, 0, -3], C('thatch', 2));
      // The sign: a foaming mug on a bracket.
      if (g.clip > 20) {
        const [a, b] = P(s, x1 + 0.04, y1 + 0.02, 16);
        line(s, a, b, a + 7, b, C('bark', 1));
        ['fffffff', 'fbWWWbf', 'fbymyof', 'fbyyyof', 'fbyyybf', 'fffffff'].forEach((row, r) => [...row].forEach((ch, c) => px(s, a + 2 + c, b + 2 + r, { f: C('bark', 1), b: C('cloth-player', 3), W: C('plaster', 7), y: C('grain', 5), m: C('grain', 6), o: C('plaster', 5) }[ch])));
      }
      // Barrels by the wall, tables out in the yard, an awning over the first.
      barrel(g, -1.16, y1 + 0.24, 0, 6, 'bark'); barrel(g, -1.0, y1 + 0.34, 0, 6, 'bark');
      table(g, 0.8, -0.44); table(g, 0.8, 0.42);
      if (g.clip > 20) {
        for (const [x, y] of [[0.46, -0.86], [1.18, -0.86], [0.46, 0.0], [1.18, 0.0]]) line(s, ...P(s, x, y, 0), ...P(s, x, y, 15), C('bark', 3));
        face(g, [0.4, -0.92, 19], [0.84, 0, -4], [0, 0.98, 0], (u) => (Math.floor(u / 3) % 2 ? C('plaster', 7) : C('heart', 4)));
        face(g, [0.4, 0.06, 19], [0.84, 0, -4], [0, 0, -2], (u) => (Math.floor(u / 3) % 2 ? C('plaster', 5) : C('heart', 2)));
      }
    },
  };
}

/** The rival's tavern: a vaulted hall open to the street through three arches, with a sail and cushions. */
function rivalTavern() {
  const x0 = -1.3, x1 = 0.3, y0 = -0.7, y1 = 0.36, zw = 16;
  return {
    apron: aprons.cobbles, body: [x0, y0, x1, y1, zw],
    draw(g) {
      const { s } = g;
      box(g, x0, y0, x1, y1, 0, zw, { front: (u, v, f, x, y) => (v > f.lv - 2 ? C('clay', 5) : mat.blocks(5, STONE_R)(u, v, f, x, y)), side: (u, v, f, x, y) => (v > f.lv - 2 ? C('clay', 3) : mat.blocks(3, STONE_R)(u, v, f, x, y)), top: mat.slab(6, STONE_R) });
      arch(g, 'y', y1, -0.98, 0.36, 0, 12);
      for (const x of [-0.5, -0.04]) decal(g, 'y', y1, x, 3, ['..fff..', '.fGggf.', 'fgGgggf', 'fgggggf', 'fgggggf', 'fgggggf', 'fffffff'], RIVAL_PANE);
      for (const y of [0.05, -0.38]) decal(g, 'x', x1, y, 5, ARCHED, RIVAL_PANE_SIDE);
      for (const x of [-0.98, -0.5, -0.02]) dome(g, x, -0.17, zw, 0.26, 8, 'clay');
      jar(g, -0.72, y1 + 0.2); jar(g, -0.24, y1 + 0.2); jar(g, 0.16, y1 + 0.2);
      table(g, 0.8, -0.4, 'clay'); table(g, 0.8, 0.44, 'clay');
      if (g.clip > 18) {
        for (const [x, y] of [[0.46, -0.84], [1.18, -0.84], [1.18, 0.1], [0.46, 0.1]]) line(s, ...P(s, x, y, 0), ...P(s, x, y, 14), C('clay', 2));
        face(g, [0.4, -0.9, 18], [0.84, 0, -4], [0, 1.06, 0], (u) => (Math.floor(u / 3) % 2 ? C('ui-parchment', 7) : C('cloth-rival', 4)));
        face(g, [0.4, 0.16, 18], [0.84, 0, -4], [0, 0, -2], (u) => (Math.floor(u / 3) % 2 ? C('ui-parchment', 5) : C('cloth-rival', 2)));
      }
    },
  };
}

/** Disc of water in a stone basin of radius r tiles, rim z px up, with a jet on a pillar. */
function basin(g, x, y, r, z, ramp, jet = 9) {
  const { s } = g, [cx, cy] = P(s, x, y, 0), R = r * 16 * Math.SQRT2;
  for (let k = 0; k <= z; k++) ellipse(s, cx, cy - k, R, R / 2, C(ramp, k === z ? 6 : k < 1 ? 2 : 3 + (k > z - 2 ? 1 : 0)));
  ellipse(s, cx, cy - z, R - 2, R / 2 - 1.2, C('water', 3));
  ellipse(s, cx - 1, cy - z + 0.4, R - 4, R / 2 - 2.4, C('water', 4));
  if (jet > g.clip) return;
  for (let k = 0; k < jet; k++) { px(s, cx - 1, cy - z - k, C(ramp, 6)); px(s, cx, cy - z - k, C(ramp, 4)); }
  ellipse(s, cx - 0.5, cy - z - jet, 3.4, 1.6, C(ramp, 5));
  ellipse(s, cx - 0.5, cy - z - jet - 1, 2.6, 1, C('water', 5));
  px(s, cx - 0.5, cy - z - jet - 3, C('water', 7)); px(s, cx - 0.5, cy - z - jet - 2, C('water', 6));
  for (const d of [-4, 3]) for (let k = 0; k < jet - 1; k += 2) px(s, cx + d, cy - z - jet + 1 + k, C('water', 6));
}

/** Hedge box: clipped green with a lit top. */
const hedge = (g, x0, y0, x1, y1, h = 5, ramp = 'foliage') => box(g, x0, y0, x1, y1, 0, h, {
  front: (u, v) => C(ramp, 4 - (hash(Math.floor(u / 2), Math.floor(v / 2), 6) % 4 === 0 ? 1 : 0)),
  side: (u, v) => C(ramp, 2 + (hash(Math.floor(u / 2), Math.floor(v / 2), 8) % 5 === 0 ? 1 : 0)),
  top: (u, v, f, x, y) => C(ramp, 5 + (hash(x >> 1, y >> 1, 9) % 5 === 0 ? 1 : 0)),
});

/** The garden: hedges round four flower beds and a fountain (0), or a pond with a bench and a tree (1). */
function garden(owner) {
  return ({ look = 0 } = {}) => {
    const rival = owner === 'rival', stone = rival ? STONE_R : 'stone', green = rival ? 'moss' : 'foliage';
    const bloom = rival ? [['clay', 6], ['copper', 6], ['ui-parchment', 7], ['clay', 7]] : [['heart', 6], ['grain', 6], ['cloth-player', 6], ['plaster', 7]];
    return {
      apron: rival ? aprons.cobbles : aprons.lawn, body: [-0.86, -0.86, 0.86, 0.86, 10],
      draw(g) {
        const { s } = g, e = 0.9, w = 0.12;
        hedge(g, -e, -e, e, -e + w, 5, green); hedge(g, -e, -e, -e + w, e, 5, green);
        const bed = (x, y, k) => {
          const [ramp, b] = bloom[k % 4];
          box(g, x - 0.24, y - 0.24, x + 0.24, y + 0.24, 0, 2, { front: C(rival ? stone : 'dirt', 4), side: C(rival ? stone : 'dirt', 2), top: C(green, 3) });
          for (let j = 0; j < 9; j++) {
            const [a, c] = P(s, x + ((j % 3) - 1) * 0.15, y + (Math.floor(j / 3) - 1) * 0.15, 4);
            px(s, a, c + 1, C(green, 4)); px(s, a - 1, c, C(ramp, b)); px(s, a, c, C(ramp, b - 1)); px(s, a - 1, c - 1, C(ramp, Math.min(7, b + 1)));
          }
        };
        if (look === 0) {
          bed(-0.46, -0.46, 0); bed(0.48, -0.46, 1); bed(-0.46, 0.48, 2);
          basin(g, 0, 0, 0.27, 4, stone);
          bed(0.48, 0.48, 3);
        } else {
          const [cx, cy] = P(s, -0.1, 0.1, 0);
          ellipse(s, cx, cy, 14, 7, C(stone, 5)); ellipse(s, cx, cy, 12.4, 5.8, C('water', 2)); ellipse(s, cx - 1, cy, 11, 4.6, C('water', 4));
          for (const [a, b] of [[-6, 1], [4, -2], [5, 2]]) { rect2(s, cx + a, cy + b, 3, C(green, 5)); px(s, cx + a + 1, cy + b - 1, C(bloom[0][0], 7)); }
          px(s, cx - 3, cy - 2, C('water', 7)); px(s, cx - 2, cy - 2, C('water', 7));
          bed(0.56, -0.5, 1); bed(-0.56, 0.6, 0);
          // A blossoming tree at the back.
          const [tx, ty] = P(s, -0.56, -0.56, 0);
          for (let k = 0; k < 9; k++) { px(s, tx, ty - k, C('bark', 3)); px(s, tx - 1, ty - k, C('bark', 4)); }
          for (const [a, b, r, n] of [[0, -14, 6, 4], [-3, -12, 4, 5], [3, -11, 4, 3], [-1, -17, 4, 6]]) ellipse(s, tx + a, ty + b, r, r * 0.8, C(rival ? 'moss' : 'heart', n));
          box(g, 0.5, 0.42, 0.62, 0.82, 0, 3, { front: C(stone, 5), side: C(stone, 4), top: C(stone, 7) });
        }
        // Low hedges in front, open in the middle.
        for (const [a, b] of [[-e, -0.24], [0.24, e]]) { hedge(g, a, e - w, b, e, 4, green); hedge(g, e - w, a, e, b, 4, green); }
      },
    };
  };
}
const rect2 = (s, x, y, w, c) => { for (let k = 0; k < w; k++) px(s, x + k, y, c); };

/** The statue: the player's god in stone on a stepped plinth. The figure follows how the god behaves:
 * 'kind' holds up a sun with open arms, 'cruel' is horned and holds a bolt, 'calm' stands with a staff. */
function playerStatue({ mood = 'calm' } = {}) {
  return statueOn('stone', FIGURES[mood] ?? FIGURES.calm, { l: C('stone', 7), m: C('stone', 5), d: C('stone', 3), k: C('stone', 1), g: C('creature-accent', 6), G: C('creature-accent', 4) }, aprons.flags);
}
/** The rival's: a robed star-gazer in copper gone green. */
const rivalStatue = () => statueOn(STONE_R, FIGURES.gazer, { l: C('copper', 6), m: C('copper', 4), d: C('copper', 2), k: C('copper', 1), g: C('clay', 7), G: C('clay', 5) }, aprons.cobbles);
function statueOn(ramp, rows, key, ground) {
  return {
    apron: ground, body: [-0.34, -0.34, 0.34, 0.34, 26],
    draw(g) {
      const { s } = g;
      box(g, -0.38, -0.38, 0.38, 0.38, 0, 3, { front: C(ramp, 5), side: C(ramp, 3), top: C(ramp, 6) });
      box(g, -0.26, -0.26, 0.26, 0.26, 3, 12, { front: C(ramp, 5), side: C(ramp, 3), top: C(ramp, 6) });
      box(g, -0.31, -0.31, 0.31, 0.31, 12, 14, { front: C(ramp, 6), side: C(ramp, 4), top: C(ramp, 7) });
      if (g.clip < 14) return;
      const [cx, cy] = P(s, 0, 0, 14), X = Math.round(cx) - (rows[0].length >> 1), Y = Math.round(cy) + 1;
      rows.forEach((row, r) => { if (rows.length - r + 14 <= g.clip) [...row].forEach((ch, c) => { if (key[ch]) px(s, X + c, Y - rows.length + r, key[ch]); }); });
    },
  };
}
const FIGURES = {
  kind: [
    '.......g.......',
    '....g.gGg.g....',
    '.....gGGGg.....',
    '....gGGlGGg....',
    '.....gGGGg.....',
    '.lm...gGg...md.',
    '.lm..g.l.g..md.',
    '.llm..lmd..mmd.',
    '..lm..lmd..md..',
    '..llm.lmd.mmd..',
    '...lllmmmmdd...',
    '....llmmmdd....',
    '.....lmmmd.....',
    '.....lmmmd.....',
    '.....llmmd.....',
    '....llmmmdd....',
    '....lmmmmdd....',
    '....lmmdmmd....',
    '...llmmdmmdd...',
    '...lmmmdmmmd...',
    '...lmmddmmmd...',
    '..llmmddmmmdd..',
    '..lmmmmmmmddd..',
  ],
  calm: [
    '...........gg..',
    '.....lll..gGGg.',
    '....llmmd.gGGg.',
    '....lkmkd..gg..',
    '....lmmmd..Gd..',
    '.....lmd...Gd..',
    '...lllmmdd.Gd..',
    '..llmmmmmdmmd..',
    '..lmlmmmmdmmd..',
    '..lmlmmmmd.Gd..',
    '..lmllmmmd.Gd..',
    '..llmlmmmd.Gd..',
    '...lmmmmmd.Gd..',
    '....lmmmdd.Gd..',
    '....lmmmdd.Gd..',
    '....lmdmmd.Gd..',
    '...llmdmmd.Gd..',
    '...lmmdmmdd....',
    '...lmmdmmmd....',
    '...lmmddmmd....',
    '..llmmddmmdd...',
    '..lmmmmmmmdd...',
  ],
  cruel: [
    '..k...........g',
    '..kd.....dk..gG',
    '..mkd...dkm.gG.',
    '...mkmmmkm.gGG.',
    '....lmmmd..gG..',
    '....gkmgd.gGg..',
    '....lmmmd.md...',
    '.....kkk.mmd...',
    '.llmmlmmdmd....',
    'llmmmmmmmdd....',
    'lm.lmmmmmd.....',
    'lm.lmmmmdd.....',
    'lmm.lmmmd......',
    '.lm.lmmmd......',
    '.kk.lmmdd......',
    '...llmmmdd.....',
    '...lmmkmmd.....',
    '..llmmkmmdd....',
    '..lmmdkdmmd....',
    '..lmmdkkmmdd...',
    '.llmmdkkdmmd...',
    '.lmmmmmmmmdd...',
  ],
  gazer: [
    '......g.....',
    '.....gGg....',
    '......g.....',
    '....m..md...',
    '....lm.md...',
    '.....lmmd...',
    '....llmdd...',
    '....lmmd....',
    '.....lmd....',
    '...lllmmdd..',
    '..llmmmmmd..',
    '..lmlmmmdd..',
    '...llmmmd...',
    '...lmmdmd...',
    '...lmmdmd...',
    '..llmdmmdd..',
    '..lmmdmmdd..',
    '..lmdmmdmd..',
    '.llmdmmdmdd.',
    '.lmmmmmmmdd.',
  ],
};

/** The shrine: a round open temple on steps, an ever-burning bowl inside, gold on the roof. */
function playerShrine() {
  const gold = (n) => C('creature-accent', n);
  return {
    apron: aprons.flags, body: [-0.7, -0.7, 0.7, 0.7, 29],
    draw(g) {
      const { s } = g;
      [0.8, 0.64].forEach((r, k) => box(g, -r, -r, r, r, k * 3, k * 3 + 3, { front: C('stone', 5), side: C('stone', 3), top: mat.slab(6, 'stone') }));
      const column = (x, y) => { box(g, x - 0.06, y - 0.06, x + 0.06, y + 0.06, 6, 27, { front: C('stone', 7), side: C('stone', 4), top: C('stone', 7) }); box(g, x - 0.09, y - 0.09, x + 0.09, y + 0.09, 6, 8, { front: C('stone', 6), side: C('stone', 4), top: C('stone', 7) }); };
      column(-0.4, -0.4);
      // The bowl of fire.
      box(g, -0.13, -0.13, 0.13, 0.13, 6, 12, { front: C('stone', 4), side: C('stone', 2), top: gold(5) });
      if (g.clip > 20) { const [a, b] = P(s, 0, 0, 13); ['..r..', '.rR..', '.RYr.', 'rYWR.', 'RYWYr', 'gggGG'].forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, a - 2 + c, b - 5 + r, { r: C('fire', 3), R: C('fire', 4), Y: C('fire', 5), W: C('fire', 7), g: gold(5), G: gold(3) }[ch]); })); }
      column(0.42, -0.4); column(-0.4, 0.42); column(0.42, 0.12); column(0.12, 0.42);
      box(g, -0.52, -0.52, 0.52, 0.52, 27, 30, { front: gold(5), side: gold(3), top: C('stone', 6) });
      dome(g, 0, 0, 30, 0.43, 11, 'tile');
      if (g.clip > 44) { const [a, b] = P(s, 0, 0, 44); ['.6.', '665', '554', '.4.'].forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, a - 1.5 + c, b - 2 + r, gold(Number(ch))); })); }
      for (const [x, y] of [[-0.68, 0.84], [0.84, -0.68]]) lantern(g, 'y', y, x, 0);
    },
  };
}

/** The rival's shrine: a slim minaret and a small domed cell round a well of still water. */
function rivalShrine() {
  const wall = (b, d) => (u, v, f, x, y) => (v > f.lv - 2 ? C('copper', 4 - d) : mat.blocks(b, STONE_R)(u, v, f, x, y));
  return {
    apron: aprons.cobbles, body: [-0.7, -0.7, 0.5, 0.36, 15],
    draw(g) {
      box(g, -0.82, -0.82, -0.46, -0.46, 0, 34, { front: wall(5, 0), side: wall(3, 2), top: mat.slab(6, STONE_R) });
      decal(g, 'y', -0.46, -0.64, 25, ARCHED, RIVAL_PANE); decal(g, 'x', -0.46, -0.64, 25, ARCHED, RIVAL_PANE_SIDE);
      dome(g, -0.64, -0.64, 34, 0.17, 6);
      box(g, -0.5, -0.7, 0.62, 0.3, 0, 15, { front: wall(5, 0), side: wall(3, 2), top: mat.slab(6, STONE_R) });
      arch(g, 'y', 0.3, 0.06, 0.44, 0, 12);
      decal(g, 'x', 0.62, -0.2, 5, TALL, RIVAL_PANE_SIDE);
      dome(g, 0.06, -0.2, 15, 0.44, 12);
      basin(g, 0.1, 0.68, 0.2, 2, STONE_R, 0);
      cypress(g, -0.66, 0.5, 13); cypress(g, 0.8, 0.5, 13);
    },
  };
}

/** A rock with leaning flat sides: front and side facets, each split by one slanting edge, and a lit top. */
function crag(g, x0, y0, x1, y1, z0, z1, lean, ramp, b) {
  const a = [x0, y1, z0], c = [x1, y1, z0], d = [x1, y0, z0];
  const A = [x0 + lean, y1 - lean, z1], B = [x1 - lean, y1 - lean, z1], D = [x1 - lean, y0 + lean / 2, z1], E = [x0 + lean, y0 + lean / 2, z1];
  const tri = (p, q, r, v) => face(g, p, q.map((k, i) => k - p[i]), r.map((k, i) => k - p[i]), v, true);
  tri(a, c, A, C(ramp, b)); tri(c, B, A, C(ramp, b + 1));
  tri(c, d, B, C(ramp, b - 2)); tri(d, D, B, C(ramp, b - 1));
  tri(A, B, D, C(ramp, b + 2)); tri(A, D, E, C(ramp, b + 2));
}

// The mine (step 3): a prebuilt adit into a rocky knoll, timbered, with rails running out to an ore
// heap. `empty` (worked out) boards the entrance and leaves the heap bare. Player: grey rock and
// timber; rival: sandstone, clay and ink only, as every rival building (the alignment never repaints it).
function mine(owner) {
  return () => {
    const rival = owner === 'rival';
    const stone = rival ? STONE_R : 'rock', timber = rival ? 'clay' : 'bark', soft = rival ? 0 : 1;
    return {
      apron: rival ? aprons.cobbles : aprons.yard,
      body: [-0.9, -0.9, 0.7, 0.1, 22],
      draw(g, o) {
        const { s } = g;
        // The knoll: a few big faceted rocks, highest at the back left, a shoulder on the right.
        crag(g, -0.75, -0.92, -0.05, -0.2, 0, 26, 0.16, stone, 4 - soft);
        crag(g, 0.0, -0.92, 0.78, -0.2, 0, 17, 0.16, stone, 5 - soft);
        crag(g, -0.95, -0.7, 0.3, 0.12, 0, 17, 0.12, stone, 4 - soft);
        crag(g, 0.22, -0.5, 0.8, 0.16, 0, 9, 0.12, stone, 5 - soft);
        if (!rival) for (const [x, y, z] of [[-0.5, -0.12, 17], [0.42, -0.6, 17], [0.55, -0.12, 9]]) { // grass on the ledges
          const [a, b] = P(s, x, y, z);
          for (let k = -2; k < 3; k++) px(s, a + k, b, C('grass', 4));
          for (let k = -1; k < 2; k++) px(s, a + k, b - 1, C('grass', 5));
        }
        // The adit in the front face: a dark mouth (boarded once worked out) in a timber frame whose
        // posts and lintel stand proud of the rock.
        const ax0 = -0.56, ax1 = -0.06, ay = 0.12, ah = 12;
        face(g, [ax0, ay + 0.001, 0], [ax1 - ax0, 0, 0], [0, 0, ah], (u, v, f) => {
          if (o.empty) return Math.floor(v / 2.5) % 2 ? C(timber, 3) : C(timber, 2);
          return C('ink', v > f.lv - 3 ? 1 : 0);
        });
        for (const x of [ax0, ax1]) box(g, x - 0.05, ay, x + 0.05, ay + 0.1, 0, ah + 1, { front: C(timber, 4), side: C(timber, 2), top: C(timber, 5) });
        box(g, ax0 - 0.1, ay, ax1 + 0.1, ay + 0.12, ah, ah + 3, { front: C(timber, 4), side: C(timber, 2), top: C(timber, 6) });
        // A lantern on the rock beside the frame; the worked-out mine keeps none.
        if (!o.empty) lantern(g, 'y', ay + 0.06, 0.17, 9);
        // Rails out of the adit to the front edge, on sleepers.
        for (let k = 0; k < 5; k++) { const yy = 0.28 + k * 0.15; line(s, ...P(s, -0.38, yy, 0), ...P(s, -0.1, yy, 0), C(timber, 2)); }
        for (const dx of [-0.34, -0.14]) line(s, ...P(s, dx, 0.22, 0), ...P(s, dx, 0.96, 0), C('ink', 4));
        if (!o.empty) {
          // A loaded cart on the rails and the ore heap beside them.
          box(g, -0.4, 0.5, -0.08, 0.76, 1, 6, { front: C(timber, 3), side: C(timber, 2), top: C('clay', 4) });
          oreHeap(g, 0.38, 0.5, rival ? 'ink' : 'rock');
          oreHeap(g, 0.56, 0.7, rival ? 'ink' : 'rock');
        }
      },
    };
  };
}

// Pedestal offsets (tiles from the temple center) where the miracles system floats its orbs,
// read from the miracles tuning so the stones always sit under the orbs. Sorted back to front.
const PEDESTALS = MIRACLES.map((m) => TUNING.orbs.pedestals[m]).sort((a, b) => a[0] + a[1] - (b[0] + b[1]));

function playerTemple() {
  const S = 0.47, Z0 = 12, Z1 = 27; // shrine half width, floor and wall top
  const gold = (n) => C('creature-accent', n); // gold for a good god, embers for an evil one
  const pedestal = (g, x, y) => {
    box(g, x - 0.1, y - 0.1, x + 0.1, y + 0.1, 0, 5, { front: C('stone', 5), side: C('stone', 3), top: C('stone', 5) });
    box(g, x - 0.14, y - 0.14, x + 0.14, y + 0.14, 5, 7, { front: C('stone', 6), side: C('stone', 4), top: C('stone', 7) });
  };
  return {
    apron: aprons.flags, body: [-1.12, -1.12, 1.12, 1.12, 26],
    draw(g) {
      const { s } = g;
      // Pedestals behind the shrine first.
      for (const [x, y] of PEDESTALS) if (x + y < 0) pedestal(g, x, y);
      // Three broad steps.
      [1.12, 0.92, 0.72].forEach((r, k) => box(g, -r, -r, r, r, k * 4, k * 4 + 4, { front: C('stone', 5), side: C('stone', 3), top: mat.slab(6, 'stone') }));
      // The shrine: white walls between corner pillars, a tall glazed door, two panes on the side.
      const wall = (b) => (u, v, f) => C('stone', b + (u < 2.5 || u > f.lu - 2.5 ? 2 : 0) - (v > f.lv - 1 ? 1 : 0));
      box(g, -S, -S, S, S, Z0, Z1, { front: wall(5), side: wall(3) });
      decal(g, 'y', S, 0, Z0, ['.fffff.', 'ffgggff', 'fgGgggf', ...Array(7).fill('fgggggf'), 'ttttttt'], { ...GLASS, f: C('stone', 2), t: C('stone', 7) });
      for (const y of [0.18, -0.18]) decal(g, 'x', S, y, Z0 + 3, ['.fff.', 'fGggf', 'fgggf', 'fgggf', 'fgggf', 'fgggf', 'fffff'], { ...GLASS, f: C('stone', 2) });
      // Gold band, tiled roof rising to a gold ball.
      const e = 0.56, ze = Z1 + 2, zr = ze + 12;
      box(g, -e, -e, e, e, Z1, ze, { front: gold(5), side: gold(3), top: C('tile', 2) });
      const slope = (A, B, b) => face(g, A, B, [-A[0], -A[1], zr - ze], (u, v) => C('tile', b - (v % 4 < 1 ? 1 : 0)), true);
      slope([e, -e, ze], [-2 * e, 0, 0], 2);
      slope([-e, -e, ze], [0, 2 * e, 0], 3);
      slope([-e, e, ze], [2 * e, 0, 0], 4);
      slope([e, e, ze], [0, -2 * e, 0], 2);
      if (zr <= g.clip) {
        const [cx, cy] = P(s, 0, 0, zr);
        ['.65.', '6654', '5543', '.43.', '.44.'].forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '.') px(s, cx - 2 + c, cy - 4 + r, gold(Number(ch))); }));
      }
      for (const [x, y] of PEDESTALS) if (x + y >= 0) pedestal(g, x, y);
    },
  };
}

function rivalTemple() {
  const H = 18;
  return {
    apron: aprons.cobbles, body: [-0.95, -0.95, 1.0, 1.0, H],
    draw(g) {
      // Bell tower at the back corner, then the hall, the great dome and the door.
      const tx0 = -1.42, tx1 = -0.86;
      box(g, tx0, tx0, tx1, tx1, 0, 42, {
        front: (u, v, f, x, y) => (v > f.lv - 2 ? C('copper', 4) : mat.blocks(5, STONE_R)(u, v, f, x, y)),
        side: (u, v, f, x, y) => (v > f.lv - 2 ? C('copper', 2) : mat.blocks(3, STONE_R)(u, v, f, x, y)),
        top: C(STONE_R, 6),
      });
      decal(g, 'y', tx1, (tx0 + tx1) / 2, 31, ARCHED, RIVAL_PANE);
      decal(g, 'x', tx1, (tx0 + tx1) / 2, 31, ARCHED, RIVAL_PANE_SIDE);
      dome(g, (tx0 + tx1) / 2, (tx0 + tx1) / 2, 42, 0.27, 6);
      box(g, -0.95, -0.95, 1.0, 1.0, 0, H, {
        front: (u, v, f, x, y) => (v > f.lv - 2 ? C('copper', 4) : mat.blocks(5, STONE_R)(u, v, f, x, y)),
        side: (u, v, f, x, y) => (v > f.lv - 2 ? C('copper', 2) : mat.blocks(3, STONE_R)(u, v, f, x, y)),
        top: mat.slab(6, STONE_R, 8),
      });
      arch(g, 'y', 1.0, 0.02, 0.36, 0, 12);
      for (const x of [-0.55, 0.6]) decal(g, 'y', 1.0, x, 6, TALL, RIVAL_PANE);
      for (const y of [0.6, 0.02, -0.55]) decal(g, 'x', 1.0, y, 6, TALL, RIVAL_PANE_SIDE);
      dome(g, 0.02, 0.02, H, 0.7, 16);
      jar(g, 0.55, 1.22);
      jar(g, -0.5, 1.22);
    },
  };
}

const MODELS = {
  house: { player: playerHouse, rival: rivalHouse },
  store: { player: playerStore, rival: rivalStore },
  villa: { player: playerVilla, rival: rivalVilla },
  tavern: { player: playerTavern, rival: rivalTavern },
  garden: { player: garden('player'), rival: garden('rival') },
  statue: { player: playerStatue, rival: rivalStatue },
  shrine: { player: playerShrine, rival: rivalShrine },
  mine: { player: mine('player'), rival: mine('rival') },
  temple: { player: playerTemple, rival: rivalTemple },
};

// ---- stages ------------------------------------------------------------------------------------

/** Recolors a painted mass as charred: wood and thatch to soot, stone and plaster blackened. */
function charMass(mass) {
  const soot = new Set(['bark', 'thatch', 'plaster', 'grain', 'sand', 'foliage', 'heart'].map((n) => RAMP[n]));
  for (let i = 0; i < mass.data.length; i++) {
    const v = mass.data[i];
    if (!v) continue;
    const r = rampOfIndex(v), sh = shadeOfIndex(v);
    const x = i % mass.w, y = (i - x) / mass.w;
    if (r === RAMP.glass) mass.data[i] = C('ink', 1); // no lamp burns in a ruin
    else if (soot.has(r)) mass.data[i] = C('ink', Math.max(1, sh - 3) + (hash(x, y, 81) % 4 === 0 ? 1 : 0));
    else mass.data[i] = 1 + r * SHADES + Math.max(1, sh - 3);
  }
}

/** Scaffold: corner poles, ledger planks at the cut height, a ladder, a lumber stack. */
function scaffold(g, body, cut) {
  const { s } = g;
  const [x0, y0, x1, y1, top] = body;
  const e = 0.1, zt = top + 5;
  const pole = (x, y, c) => line(s, ...P(s, x, y, 0), ...P(s, x, y, zt), c);
  const plank = (a, b, z) => {
    line(s, ...P(s, a[0], a[1], z), ...P(s, b[0], b[1], z), C('bark', 5));
    line(s, ...P(s, a[0], a[1], z - 1), ...P(s, b[0], b[1], z - 1), C('bark', 3));
  };
  const fl = [x0 - e, y1 + e], fr = [x1 + e, y1 + e], br = [x1 + e, y0 - e];
  pole(...fl, C('bark', 3));
  pole(...fr, C('bark', 3));
  pole(...br, C('bark', 2));
  plank(fl, fr, cut + 2);
  plank(fr, br, cut + 2);
  plank(fl, fr, zt - 1);
  // Ladder against the front face.
  const lx = x0 + (x1 - x0) * 0.7;
  const [a0, b0] = P(s, lx, y1 + e + 0.12, 0), [a1, b1] = P(s, lx - 0.05, y1 + e, cut + 3);
  line(s, a0, b0, a1, b1, C('bark', 4));
  line(s, a0 + 3, b0 + 1, a1 + 3, b1 + 1, C('bark', 3));
  for (let k = 2; k < cut + 2; k += 3) {
    const t = k / (cut + 3);
    const x = Math.round(a0 + (a1 - a0) * t), y = Math.round(b0 + (b1 - b0) * t);
    line(s, x, y, x + 3, y + 1, C('bark', 5));
  }
}

function lumber(g, x, y) {
  box(g, x - 0.18, y - 0.1, x + 0.18, y + 0.1, 0, 2, { front: C('bark', 4), side: C('bark', 2), top: C('bark', 6) });
  box(g, x - 0.14, y - 0.08, x + 0.16, y + 0.08, 2, 4, { front: C('bark', 3), side: C('bark', 2), top: C('bark', 5) });
}

/** What has been carried to a plot so far, by its front corner: planks, then logs, then cut stone. */
function delivered(g, fw, fh, fed) {
  const x = fw / 2 - 0.34, y = fh / 2 - 0.3;
  if (fw > 1) {
    if (fed > 1) logStack(g, x - 0.52, y - 0.1, 0.5);
    if (fed > 2) for (const [dx, dy, z] of [[0, -0.62, 0], [0.18, -0.5, 0], [0.08, -0.58, 4]]) box(g, x + dx - 0.12, y + dy - 0.1, x + dx + 0.1, y + dy + 0.1, z, z + 4, { front: C('stone', 5), side: C('stone', 3), top: C('stone', 7) });
  }
  lumber(g, x, y);
}

/** Fallen charred beams and scattered rubble over a wreck. */
function wreckage(g, body, seed) {
  const { s } = g;
  const [x0, y0, x1, y1] = body;
  const beams = [[[x0, y1 * 0.2, 9], [x1 * 0.6, y1 + 0.15, 1]], [[x0 * 0.4, y0, 8], [x1 + 0.1, y1 * 0.4, 2]], [[x1 * 0.2, y0 * 0.7, 6], [x0 * 0.2, y1 + 0.2, 0]]];
  for (const [a, b] of beams) {
    line(s, ...P(s, ...a), ...P(s, ...b), C('ink', 1));
    const [p, q] = P(s, ...a), [r, t] = P(s, ...b);
    line(s, p, q - 1, r, t - 1, C('bark', 1));
  }
  for (let k = 0; k < 12; k++) {
    const n = hash(k, seed, 91);
    const wx = x0 - 0.1 + ((n % 100) / 100) * (x1 - x0 + 0.2), wy = y0 + (((n >>> 8) % 100) / 100) * (y1 - y0 + 0.3);
    const [x, y] = P(s, wx, wy, 0);
    px(s, x, y - 1, C(k % 3 ? 'ink' : 'stone', k % 3 ? 2 : 2));
    if (k % 2) px(s, x + 1, y - 1, C('ink', 1));
  }
  // One dull ember left in the ash.
  const [ex, ey] = P(s, (x0 + x1) / 2, y1 * 0.5, 1);
  px(s, ex, ey, C('fire', 1));
}

/** Pale ghost of a finished sprite: silhouette and inner edges, sparse fill, dashed footprint. */
function ghost(done, mass, fw, fh) {
  const s = createSprite(done.w, done.h, done.ax, done.ay);
  const at = (x, y) => (x >= 0 && y >= 0 && x < mass.w && y < mass.h ? mass.data[y * mass.w + x] : 0);
  const hi = C('ui-parchment', 7), mid = C('ui-parchment', 6), lo = C('ui-parchment', 5);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const v = at(x, y);
    if (!v) continue;
    const sil = !at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1);
    const nb = [at(x + 1, y), at(x, y + 1)];
    const inner = nb.some((w) => w && shadeOfIndex(w) <= shadeOfIndex(v) - 2);
    if (sil) s.data[y * s.w + x] = hi;
    else if (inner) s.data[y * s.w + x] = mid;
    else if ((x + 2 * y) % 8 === 0 && y % 2 === 0) s.data[y * s.w + x] = lo;
  }
  // Dashed footprint outline and corner stakes.
  const hx = fw / 2, hy = fh / 2;
  const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  for (let k = 0; k < 4; k++) {
    const [a, b] = P(s, ...corners[k]), [c, d] = P(s, ...corners[(k + 1) % 4]);
    const n = Math.max(Math.abs(c - a), Math.abs(d - b));
    for (let i = 0; i <= n; i++) {
      if ((i >> 2) % 2) continue;
      const x = Math.floor(a + ((c - a) * i) / n), y = Math.floor(b + ((d - b) * i) / n);
      px(s, Math.min(s.w - 1, x), Math.min(s.h - 1, y), hi);
    }
  }
  for (const [cx, cy] of corners) {
    const [x, y] = P(s, cx * 0.92, cy * 0.92);
    px(s, x, y, mid); px(s, x, y - 1, hi); px(s, x, y - 2, hi);
  }
  return s;
}

/** Timber, sacks and rubble of the rival in ramps that never shift with the player's alignment. */
const RIVAL_RAMPS = new Map([['bark', 'ui-ink'], ['sand', STONE_R], ['stone', STONE_R]].map(([a, b]) => [RAMP[a], b]));
function holdRamps(s) {
  for (let i = 0; i < s.data.length; i++) {
    const v = s.data[i], to = v && RIVAL_RAMPS.get(rampOfIndex(v));
    if (to) s.data[i] = C(to, shadeOfIndex(v));
  }
}

/** Renders a model at a stage. Returns the trimmed sprite. */
function render(kind, model, opts) {
  const { fw, fh } = KINDS[kind];
  const stage = opts.stage;
  const s0 = canvas(fw, fh, model.up);
  const ground = createSprite(s0.w, s0.h, s0.ax, s0.ay);
  const mass = createSprite(s0.w, s0.h, s0.ax, s0.ay);
  const g = ctx(mass);
  model.apron(ground, fw, fh);
  // Footings, half the walls, all the walls: then the roof goes on and it is done.
  if (stage === 'building') { g.clip = model.top ? Math.round((model.top * (opts.rise + 0.7)) / 10) : Math.round((model.body[4] - 4) * [0.3, 0.65, 1][Math.min(2, opts.rise)]); g.jag = model.top ? 5 : opts.rise < 2 ? 2 : 0; }
  const shell = opts.ruin !== 'rubble';
  if (stage === 'wrecked') {
    const tall = model.body[4], stone = kind === 'temple';
    g.clip = shell ? Math.max(9, Math.round(tall * 0.62)) : stone ? 13 : 6;
    g.jag = shell ? 9 : stone ? 12 : 6;
  }
  model.draw(g, { owner: opts.owner, char: stage === 'wrecked', empty: !!opts.empty, bare: !!opts.bare });

  if (stage === 'blueprint') {
    const out = createSprite(s0.w, s0.h, s0.ax, s0.ay);
    stamp(out, ghost(ground, mass, fw, fh), 0, 0);
    if (opts.fed) delivered(ctx(out), fw, fh, opts.fed);
    if (opts.owner === 'rival') holdRamps(out);
    return trim(out);
  }
  if (stage === 'wrecked') {
    if (shell) charMass(mass); else dustMass(mass);
    apronAsh(ground);
  }
  const seed = KINDS[kind].fw * 7 + (opts.owner === 'rival' ? 1 : 0) + opts.look * 3;
  if (stage === 'done' && opts.hurt) batter(mass, opts.hurt, seed);
  castShadow(ground, mass);
  const out = createSprite(s0.w, s0.h, s0.ax, s0.ay);
  stamp(out, ground, 0, 0);
  stamp(out, outline(mass, INK, { grow: false }), 0, 0);
  const top = ctx(out);
  if (stage === 'building' && model.works) model.works(top, g.clip);
  else if (stage === 'building') {
    scaffold(top, model.body, g.clip);
    lumber(top, model.body[0] + 0.15, model.body[3] + 0.32);
  }
  if (stage === 'wrecked') {
    if (!shell) heap(top, model.body, kind, opts.owner, seed);
    wreckage(top, model.body, seed);
  }
  if (stage === 'done' && opts.hurt) crumbs(top, model.body, opts.hurt * 7, opts.owner, seed);
  if (opts.owner === 'rival') holdRamps(out);
  return trim(out);
}

/** Struck down, not burnt: dulled by dust, every light out. */
function dustMass(mass) {
  for (let i = 0; i < mass.data.length; i++) {
    const v = mass.data[i];
    if (!v) continue;
    const r = rampOfIndex(v);
    mass.data[i] = r === RAMP.glass ? C('ink', 1) : 1 + r * SHADES + Math.max(1, shadeOfIndex(v) - 1 - (hash(i, 17) % 3 === 0 ? 1 : 0));
  }
}

/** Knocks holes in a finished building's picture: `hurt` 1 the roof and the windows, 2 a corner too. */
function batter(mass, hurt, seed) {
  const { w, h, data } = mass, tops = new Int16Array(w).fill(-1);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[y * w + x]) {
    if (tops[x] < 0) tops[x] = y;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const W = x1 - x0 + 1, H = y1 - y0 + 1, dark = C('ink', 1), beam = C('bark', 3), rnd = (k, n) => (hash(k, seed, n) % 1000) / 1000;
  if (W < 12 || H < 12) return;
  for (let i = 0; i < data.length; i++) if (data[i] && rampOfIndex(data[i]) === RAMP.glass && (hurt > 1 || hash(i >> 2, seed) % 2)) data[i] = dark;
  // the corner that fell in: cut down to a broken edge, the wall's own core showing along it
  if (hurt > 1) {
    const right = seed & 1, reach = Math.round(W * 0.46);
    for (let q = 0; q < reach; q++) {
      const x = right ? x1 - q : x0 + q, t = 1 - q / reach;
      if (tops[x] < 0) continue;
      const cut = Math.round(y0 + H * (0.24 + 0.34 * t) + (hash(q >> 1, seed, 5) % 5) - 2);
      for (let y = tops[x]; y < cut; y++) data[y * w + x] = 0;
      for (let d = 0; d < 7; d++) {
        const i = (cut + d) * w + x;
        if (cut + d < h && data[i]) data[i] = d < 1 ? 1 + rampOfIndex(data[i]) * SHADES + clampShade(shadeOfIndex(data[i]) + 1) : (x + d) % 5 === 0 ? beam : dark;
      }
      if (q % 6 === 3 && cut > 6) for (let d = 1; d < 5 + (hash(q, seed) % 4); d++) if (cut - d > tops[x] - 3) data[(cut - d) * w + x] = d > 3 ? C('bark', 4) : beam; // a rafter left standing
    }
  }
  for (let k = 0; k < 1 + hurt; k++) {
    const cx = x0 + W * (0.24 + 0.52 * ((k + rnd(k, 1)) / (1 + hurt))), r = Math.max(2.5, W * (0.055 + 0.03 * rnd(k, 3)));
    const top = tops[Math.round(cx)], cy = top + r + 2 + H * 0.2 * rnd(k, 2);
    if (top < 0) continue;
    for (let y = Math.floor(cy - r - 3); y <= cy + r + 3; y++) for (let x = Math.floor(cx - r * 1.4 - 3); x <= cx + r * 1.4 + 3; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h || !data[y * w + x]) continue;
      const d = Math.hypot((x - cx) / 1.35, y - cy) + (hash(x >> 1, y >> 1, seed) % 3) * 0.6, i = y * w + x;
      if (d < r) data[i] = (x + 2 * y) % 7 === 0 ? beam : dark;
      else if (d < r + 1) data[i] = 1 + rampOfIndex(data[i]) * SHADES + clampShade(shadeOfIndex(data[i]) + 1);
      else if (d < r + 3) data[i] = 1 + rampOfIndex(data[i]) * SHADES + clampShade(shadeOfIndex(data[i]) - 2);
    }
  }
}

/** A heap of the building's own blocks. */
function heap(g, body, kind, owner, seed) {
  const [x0, y0, x1, y1] = body, big = kind === 'temple', wall = owner === 'rival' ? STONE_R : big ? 'stone' : 'plaster';
  const list = [];
  for (let k = 0; k < (big ? 34 : 15); k++) {
    const a = hash(k, seed, 11) / 4294967296 * 6.283, d = Math.sqrt(hash(k, seed, 12) / 4294967296);
    list.push([(x0 + x1) / 2 + Math.cos(a) * d * (x1 - x0) * 0.56, (y0 + y1) / 2 + Math.sin(a) * d * (y1 - y0) * 0.56, Math.round((1 - d) * (big ? 11 : 5)), k]);
  }
  list.sort((p, q) => p[0] + p[1] - q[0] - q[1]);
  for (const [x, y, z, k] of list) {
    const s = 0.07 + (hash(k, seed, 13) % 5) * (big ? 0.026 : 0.018), t = 3 + (hash(k, seed, 14) % 4), ramp = k % 5 === 0 ? (owner === 'rival' ? 'copper' : 'tile') : wall;
    box(g, x - s, y - s * 0.8, x + s, y + s * 0.8, z, z + t, { front: C(ramp, 4), side: C(ramp, 2), top: C(ramp, 6) });
  }
}

/** Bits that fell off, at the foot of the walls. */
function crumbs(g, body, n, owner, seed) {
  const { s } = g, [x0, y0, x1, y1] = body, ramp = owner === 'rival' ? STONE_R : 'stone';
  for (let k = 0; k < n; k++) {
    const t = (hash(k, seed, 21) % 100) / 100, side = k & 1, out = 0.08 + (hash(k, seed, 22) % 20) / 100;
    const [x, y] = P(s, side ? x1 + out : x0 + t * (x1 - x0), side ? y0 + t * (y1 - y0) : y1 + out, 0).map(Math.round), r = k % 4 === 0 ? (owner === 'rival' ? 'copper' : 'tile') : ramp;
    px(s, x, y, C(r, 3)); px(s, x + 1, y, C(r, 2)); px(s, x, y - 1, C(r, 6));
    if (k % 3 === 0) { px(s, x + 1, y - 1, C(r, 5)); px(s, x - 1, y, C('ink', 1)); }
  }
}

/** Scorches an apron: darker soil and ash flecks. */
function apronAsh(ground) {
  for (let i = 0; i < ground.data.length; i++) {
    const v = ground.data[i];
    if (!v) continue;
    const x = i % ground.w, y = (i - x) / ground.w;
    if (Math.sin(x * 0.35 + 1) + Math.sin(y * 0.8 + x * 0.2) > 0.5) ground.data[i] = C('ink', 2);
    else ground.data[i] = 1 + rampOfIndex(v) * SHADES + Math.max(0, shadeOfIndex(v) - 2);
  }
}

// ---- fields ------------------------------------------------------------------------------------

/** Crop rows for a growth step 0, 0.25, 0.5, 0.75 or 1 (bare soil to ripe grain). */
function field(opts) {
  const { fw, fh } = KINDS.field;
  const owner = opts.owner;
  const stage = opts.stage;
  const growth = Math.max(0, Math.min(1, Math.round((Number(opts.growth) || 0) * 4) / 4));
  const s = canvas(fw, fh, 20);
  const H = fw / 2 - 0.06;
  const ROWS = 8, rowW = (2 * H) / ROWS;
  const tilledTo = stage === 'building' ? 0.15 : H; // building: only the back part dug so far
  // Soil: furrows along world x (ridges lit on their upper edge).
  apron(s, fw, fh, (wx, wy, x, y, edge) => {
    if (wy > tilledTo) return edge < 0.05 ? 0 : C('dirt', 5);
    if (edge < 0.05) return C('dirt', 2);
    if (opts.dry) return parched(x, y);
    const t = ((wy + H) / rowW) % 1;
    return C('dirt', t < 0.5 ? 4 : 3);
  }, 0.0);
  const g = ctx(s);

  // Border: back edges first, crops, then front edges.
  const post = (x, y, h) => {
    const [a, b] = P(s, x, y, 0);
    if (owner === 'rival') {
      px(s, a, b - 1, C(STONE_R, 4)); px(s, a + 1, b - 1, C(STONE_R, 3)); px(s, a, b - 2, C(STONE_R, 5));
      return;
    }
    line(s, a, b, a, b - h, C('bark', 3));
    px(s, a, b - h, C('bark', 5));
  };
  const rail = (p, q, z) => {
    if (owner === 'rival') return;
    line(s, ...P(s, p[0], p[1], z), ...P(s, q[0], q[1], z), C('bark', 4));
  };
  const B = fw / 2 - 0.04;
  const edgePosts = (a, b, n) => { for (let k = 0; k <= n; k++) post(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, 5); };
  const fence = stage === 'done' || stage === 'wrecked';
  const stoneRun = (a, b) => { if (owner !== 'rival') return; for (let k = 0; k <= 24; k++) post(a[0] + ((b[0] - a[0]) * k) / 24, a[1] + ((b[1] - a[1]) * k) / 24, 2); };
  if (fence) {
    if (owner === 'rival') { stoneRun([-B, -B], [B, -B]); stoneRun([-B, -B], [-B, B]); }
    else { rail([-B, -B], [B, -B], 3); rail([-B, -B], [-B, B], 3); edgePosts([-B, -B], [B, -B], 4); edgePosts([-B, -B], [-B, B], 4); }
  }
  if (stage === 'done' && opts.dry) wither(s, H);
  else if (stage === 'done' && growth > 0) for (let r = 0; r < ROWS; r++) cropRow(s, -H + (r + 0.3) * rowW, H - 0.08, growth, r, opts.golden);
  if (fence) {
    if (owner === 'rival') { stoneRun([B, -B], [B, B]); stoneRun([-B, B], [B, B]); }
    else { rail([B, -B], [B, B], 3); rail([-B, B], [B, B], 3); edgePosts([B, -B], [B, B], 4); edgePosts([-B, B], [B, B], 4); }
  }
  if (stage === 'building') {
    // Stakes and a string line marking out the rest, a spade stuck in the soil.
    const cs = [[-B, -B], [B, -B], [B, B], [-B, B]];
    for (let k = 0; k < 4; k++) line(s, ...P(s, ...cs[k], 3), ...P(s, ...cs[(k + 1) % 4], 3), C('ui-parchment', 6));
    for (const c of cs) { const [a, b] = P(s, ...c, 0); line(s, a, b, a, b - 4, C('bark', 4)); }
    const [a, b] = P(s, 0.4, 0.2, 0);
    line(s, a, b, a + 1, b - 6, C('bark', 4));
    px(s, a, b, C('ink', 4)); px(s, a - 1, b, C('ink', 5));
  }
  if (stage === 'wrecked') {
    for (let i = 0; i < s.data.length; i++) {
      const v = s.data[i];
      if (!v) continue;
      const x = i % s.w, y = (i - x) / s.w, r = rampOfIndex(v);
      const ash = Math.sin(x * 0.2 + 1) + Math.sin(y * 0.4 + x * 0.1) > 1;
      s.data[i] = r === RAMP.dirt ? C('ink', ash ? 3 : shadeOfIndex(v) > 3 ? 2 : 1) : C('ink', 1);
    }
    // Burnt stubble.
    for (let k = 0; k < 36; k++) {
      const n = hash(k, 3, 109);
      const [x, y] = P(s, ((n % 1000) / 1000) * 2.6 - 1.3, (((n >>> 10) % 1000) / 1000) * 2.6 - 1.3, 0);
      px(s, x, y - 1, C('ink', 3)); if (k % 3 === 0) px(s, x, y - 2, C('ink', 2));
    }
    const [ex, ey] = P(s, 0.2, 0.3, 0);
    px(s, ex, ey, C('fire', 1));
  }
  if (stage === 'blueprint') {
    const plot = createSprite(s.w, s.h, s.ax, s.ay);
    apron(plot, fw, fh, () => C('dirt', 4));
    return trim(ghost(s, plot, fw, fh));
  }
  return trim(s);
}

/** Earth that has not seen rain: pale plates curling up at the edges, dark cracks between them. */
function parched(x, y) {
  let a = 1e9, b = 1e9, id = 0;
  const gx = Math.floor(x / 13), gy = Math.floor(y / 7);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const n = hash(gx + i, gy + j, 57), px0 = (gx + i + 0.15 + ((n & 255) / 255) * 0.7) * 13, py0 = (gy + j + 0.15 + (((n >>> 8) & 255) / 255) * 0.7) * 7;
    const d = Math.hypot(x - px0, (y - py0) * 2);
    if (d < a) { b = a; a = d; id = n; } else if (d < b) b = d;
  }
  return b - a < 1.5 ? C('dirt', 1) : b - a < 3 ? C('dirt', 4) : C('sand', 5 + ((id >>> 16) & 1));
}
/** What is left of the crop: bent brown stalks, far apart. */
function wither(s, H) {
  for (let r = 0; r < 5; r++) for (let k = 0; k < 6; k++) {
    const n = hash(r, k, 91), [x, y] = P(s, -H + 0.25 + k * 0.5 + (r & 1) * 0.2, -H + 0.3 + r * 0.58, 0), way = n & 1 ? 1 : -1;
    px(s, x, y, C('bark', 2)); px(s, x, y - 1, C('bark', 3)); px(s, x, y - 2, C('bark', 4)); px(s, x + way, y - 3, C('thatch', 4)); px(s, x + 2 * way, y - 3, C('thatch', 5)); px(s, x + 3 * way, y - 2, C('thatch', 3));
  }
}

/**
 * One row of crop along world x at y = wy, painted column by column so it reads as a clean strip:
 * spaced sprouts, a low green row, a tall row turning gold, then ripe grain with pale heads.
 */
function cropRow(s, wy, half, growth, r, golden = false) {
  const [a] = P(s, -half, wy), [b] = P(s, half, wy);
  for (let x = Math.ceil(a); x < b; x++) {
    const y = Math.floor(s.ay + ((x + 0.5 - s.ax) / 16 + 2 * wy) * 8);
    const k = (x + r * 2) % 4; // four columns to a plant: two full, one short, one gap
    // a blessed crop is gold from its first shoots, and stands a pixel taller
    const col = (shades) => { shades.forEach(([ramp, sh], i) => px(s, x, y - i, golden && i > 0 ? C('grain', Math.min(7, sh + 2)) : C(ramp, sh))); if (golden && shades.length > 2) px(s, x, y - shades.length, C('fire', k === 1 ? 7 : 6)); };
    if (growth <= 0.25) {
      if (k === 0) col([['foliage', 4], ['grass', 5]]);
      else if (k === 1) col([['foliage', 3]]);
    } else if (growth <= 0.5) {
      if (k === 0) col([['foliage', 3], ['foliage', 4], ['grass', 4]]);
      else if (k === 1) col([['foliage', 3], ['foliage', 4], ['grass', 4], ['grass', 5]]);
      else if (k === 2) col([['foliage', 3], ['foliage', 4], ['foliage', 5]]);
      else col([['foliage', 2], ['foliage', 3]]);
    } else if (growth <= 0.75) {
      if (k === 0) col([['foliage', 3], ['foliage', 4], ['grass', 3], ['grass', 4], ['grass', 5]]);
      else if (k === 1) col([['foliage', 3], ['foliage', 4], ['grass', 4], ['grass', 5], ['grain', 5]]);
      else if (k === 2) col([['foliage', 3], ['foliage', 4], ['grass', 3], ['grass', 4]]);
      else col([['foliage', 2], ['foliage', 3], ['foliage', 4]]);
    } else if (k === 0) col([['grain', 1], ['grain', 2], ['grain', 3], ['grain', 4], ['grain', 5]]);
    else if (k === 1) col([['grain', 1], ['grain', 3], ['grain', 4], ['grain', 5], ['grain', 5], ['grain', 6]]);
    else if (k === 2) col([['grain', 1], ['grain', 2], ['grain', 3], ['grain', 4], ['grain', 5]]);
    else col([['grain', 1], ['grain', 2], ['grain', 3], ['grain', 3]]);
  }
}

// ---- streets and bundles -----------------------------------------------------------------------

/** One tile of street, a ground diamond with its corner at the anchor. `m`: which neighbours are street
 * too (bits: +x, +y, -x, -y, then the corners +x+y, -x+y, -x-y, +x-y). `st` 1 a faint line, 2 trodden
 * earth, 3 cobbles. `v` 0-3 varies the wear. */
function street({ m = 0, st = 2, v = 0, owner = 'player' } = {}) {
  const s = createSprite(32, 16, 16, 0);
  const half = st === 1 ? 0.17 : st === 2 ? 0.31 : 0.36, rival = owner === 'rival';
  const bit = (k) => (m >> k) & 1;
  /** Distance inside the street's edge at tile point (a, b), both from the tile's middle; under 0 outside. */
  const inside = (a, b) => {
    let d = half - Math.hypot(a, b) * 0.92;
    if (bit(0) && a >= 0) d = Math.max(d, half - Math.abs(b));
    if (bit(2) && a <= 0) d = Math.max(d, half - Math.abs(b));
    if (bit(1) && b >= 0) d = Math.max(d, half - Math.abs(a));
    if (bit(3) && b <= 0) d = Math.max(d, half - Math.abs(a));
    // Four tiles in a square make a yard: the corner between them is filled too.
    for (const [k, p, q, i, j] of [[4, 1, 1, 0, 1], [5, -1, 1, 2, 1], [6, -1, -1, 2, 3], [7, 1, -1, 0, 3]])
      if (bit(k) && bit(i) && bit(j) && a * p >= 0 && b * q >= 0) d = Math.max(d, half);
    return d;
  };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    const p = (x + 0.5 - 16) / 16, q = (y + 0.5) / 8, a = (q + p) / 2 - 0.5, b = (q - p) / 2 - 0.5;
    if (Math.abs(a) > 0.5 || Math.abs(b) > 0.5) continue;
    const n = hash(x >> 1, y, 31 + v), d = inside(a, b) - (n % 5) * 0.014;
    if (d < 0) continue;
    let c;
    if (st === 1) c = hash(x >> 2, y >> 1, 77 + v) % 7 === 0 ? 0 : C('dirt', 5);
    else if (st === 2) c = d < 0.05 ? C('dirt', 4) : C('dirt', n % 17 === 0 ? 4 : n % 23 === 0 ? 6 : 5);
    else {
      // Cobbles: short rows of rounded stones, every other row set half a stone along.
      const row = Math.floor((a + 0.5) * 8), col = Math.floor((b + 0.5) * 6 + (row % 2) / 2), fr = ((a + 0.5) * 8) % 1, fc = ((b + 0.5) * 6 + (row % 2) / 2) % 1;
      const tone = hash(row, col, 57 + v) % 6, ramp = rival ? STONE_R : 'stone', base = rival ? 5 : 4;
      if (d < 0.04) c = rival ? C(STONE_R, 3) : C('dirt', 4);
      else if (fr < 0.2 || fc < 0.16) c = rival ? C(STONE_R, 4) : C('stone', 3);
      else c = C(ramp, base + (tone === 0 ? -1 : tone === 1 ? 1 : 0));
    }
    if (c) s.data[y * 32 + x] = c;
  }
  if (rival && st < 3) for (let i = 0; i < s.data.length; i++) if (s.data[i]) s.data[i] = C(STONE_R, shadeOfIndex(s.data[i]) - 1);
  return s;
}

/** The bundle on the back of someone moving house: a knotted cloth, a rolled blanket on top. */
function bundle({ v = 0 } = {}) {
  const [ramp, b] = [['cloth-rival', 4], ['clay', 5], ['ui-parchment', 5]][v % 3];
  const key = { l: C(ramp, b + 2), m: C(ramp, b), d: C(ramp, b - 2), k: C('ui-ink', 1), r: C('clay', 6), R: C('clay', 3) };
  const s = createSprite(8, 8, 4, 7);
  ['..kk....', '.rrrrR..', '.RrrRR..', '.llmmd..', 'llmkmmd.', 'lmmmmdd.', '.mmmmd..'].forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return outline(s, C('ui-ink', 0));
}

// ---- exports -----------------------------------------------------------------------------------

function normalize(opts = {}) {
  return {
    owner: opts.owner === 'rival' ? 'rival' : 'player',
    stage: STAGES.includes(opts.stage) ? opts.stage : 'done',
    growth: opts.growth,
    golden: opts.golden ? true : undefined,
    dry: opts.dry ? true : undefined,
    empty: opts.empty ? true : undefined,
    hurt: opts.hurt === 1 || opts.hurt === 2 ? opts.hurt : 0,
    ruin: opts.ruin === 'rubble' ? 'rubble' : 'shell',
    rise: Number.isInteger(opts.rise) ? Math.max(0, Math.min(9, opts.rise)) : 1,
    bare: opts.bare ? true : undefined,
    fed: Number.isInteger(opts.fed) ? Math.max(0, Math.min(3, opts.fed)) : 0,
    mood: FIGURES[opts.mood] ? opts.mood : 'calm',
    look: Number.isInteger(opts.look) ? Math.max(0, opts.look) : 0,
  };
}

/** What the painters of other files build with (marvels.js). */
export const kit = {
  C, P, hash, box, face, gableY, dome, crag, barrel, sack, basin, decal, cypress, shrub, lumber, hipX, mat, aprons, apron, context: ctx, GLASS, PANE, TALL,
  /** The sprite of a building of `kind`, all stages, from `model(opts)`. */
  building: (kind, model, opts) => { const o = normalize(opts); return render(kind, model(o), o); },
};

const building = (kind) => (opts) => {
  const o = normalize(opts);
  o.look %= LOOK_COUNT[kind]?.[o.owner] ?? 1;
  return render(kind, MODELS[kind][o.owner](o), o);
};

/** Temple pedestal offsets in tiles from the footprint center (for scenarios and checks). */
export const TEMPLE_PEDESTALS = PEDESTALS;

export const sprites = {
  house: building('house'),
  store: building('store'),
  mine: building('mine'),
  temple: building('temple'),
  villa: building('villa'),
  tavern: building('tavern'),
  garden: building('garden'),
  statue: building('statue'),
  shrine: building('shrine'),
  street,
  bundle,
  field: (opts) => field(normalize(opts)),
};

const allStages = [];
for (const owner of ['player', 'rival']) for (const stage of STAGES) allStages.push({ owner, stage });
const fieldPv = [];
for (const owner of ['player', 'rival']) {
  for (const growth of [0, 0.25, 0.5, 0.75, 1]) fieldPv.push({ owner, stage: 'done', growth });
  for (const stage of ['blueprint', 'building', 'wrecked']) fieldPv.push({ owner, stage, growth: 0 });
  fieldPv.push({ owner, stage: 'done', dry: true });
}
export const previews = {
  house: [...allStages, ...[1, 2, 3, 4, 5, 6].flatMap((look) => STAGES.map((stage) => ({ owner: 'player', stage, look }))), ...[1, 2, 3].map((look) => ({ owner: 'rival', stage: 'done', look }))],
  store: allStages, field: fieldPv,
  temple: [...allStages, ...['player', 'rival'].flatMap((owner) => [{ owner, stage: 'done', hurt: 1 }, { owner, stage: 'done', hurt: 2 }, { owner, stage: 'wrecked', ruin: 'rubble' }])],
  villa: [...allStages, { owner: 'player', stage: 'done', look: 1 }, { owner: 'rival', stage: 'done', look: 1 }, ...[0, 2].map((rise) => ({ owner: 'player', stage: 'building', rise })), { owner: 'player', stage: 'blueprint', fed: 3 }],
  tavern: allStages, shrine: allStages,
  garden: [...allStages, { owner: 'player', stage: 'done', look: 1 }, { owner: 'rival', stage: 'done', look: 1 }],
  statue: [...allStages, { owner: 'player', stage: 'done', mood: 'kind' }, { owner: 'player', stage: 'done', mood: 'cruel' }],
  street: ['player', 'rival'].flatMap((owner) => [1, 2, 3].flatMap((st) => [0b0101, 0b0011, 0b11111111].map((m) => ({ m, st, owner })))),
  bundle: [0, 1, 2].map((v) => ({ v })),
  mine: ['player', 'rival'].flatMap((owner) => [{ owner, stage: 'done' }, { owner, stage: 'done', empty: true }]),
};
