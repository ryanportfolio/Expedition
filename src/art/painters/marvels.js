// Marvel painters: the great and the odd things of a town. `wonder` (opt `mood`: 'kind' a tree with a
// temple in its crown, 'cruel' a black spire with a fire on chains, 'calm' a tower of the stars; `rise` 0-9
// while it goes up), `windmill`, `bathhouse`, `harbour`, the trims a player sets down (`flowers`, `hedge`,
// `bench`, `lamp`, `path`), the odd things traders leave (`odd-...`), and what moves round them: `mill-sails`,
// `trade-boat`, `pier`, `feast-table`. What moves on a building (water, fire, sails, steam) is drawn by
// src/village/marvels.js; opt `bare` leaves its still picture out.
//
// Modelled like the buildings, with their kit (buildings.js): world tiles from the footprint's middle, px up,
// light from the upper left.
import { idx } from '../palette.js';
import { createSprite, ellipse, line, outline, polygon, px, trim } from '../sprite.js';
import { kit, sprites as town } from './buildings.js';
import { sprites as props } from './props.js';

const { C, P, hash, box, face, dome, crag, barrel, sack, decal, shrub, lumber, hipX, mat, aprons, apron, context, building, GLASS, PANE, TALL } = kit;
const INK = idx('ink', 0);

// ---- round things ------------------------------------------------------------------------------

/** A round tower tapering from r0 to r1 px between heights z0 and z1 at world (x, y). `skin(nx, z, shade)`
 * may give a pixel another colour (nx -1..1 across the front). */
function tower(g, x, y, z0, z1, r0, r1, ramp, b, skin = null) {
  const { s } = g, [ox, oy] = P(s, x, y, 0);
  for (let z = z0; z <= Math.min(z1, g.clip); z++) {
    const r = r0 + ((r1 - r0) * (z - z0)) / Math.max(1, z1 - z0), ry = r / 2, last = z === z1;
    for (let dy = last ? -Math.floor(ry) : 0; dy <= ry; dy++) for (let dx = -Math.floor(r); dx <= r; dx++) {
      const nx = dx / r;
      if (nx * nx + (dy / ry) ** 2 > 1) continue;
      const lit = last ? b + 1 : b - nx * 1.5 - (Math.abs(nx) > 0.86 ? 1 : 0);
      const c = skin && !last ? skin(nx, z - Math.round(dy * 0) , lit) : 0;
      px(s, ox + dx, oy - z + dy, c || C(ramp, lit));
    }
  }
}
/** A ball of leaves (or fire) with its middle z px over the ground at screen offset dx. */
function blob(g, dx, z, r, ramp, b, { flat = 0.82, speck = null } = {}) {
  const { s } = g, cx = s.ax + dx, cy = s.ay - z, ry = r * flat;
  for (let y = -Math.ceil(ry); y <= ry; y++) for (let x = -Math.ceil(r); x <= r; x++) {
    const nx = x / r, ny = y / ry, wob = (hash((cx + x) >> 1, (cy + y) >> 1, 41) % 5) * 0.035;
    if (nx * nx + ny * ny > 1 - wob || z - y > g.clip) continue;
    const n = hash((cx + x) >> 1, (cy + y) >> 1, 43) % 9, lam = -0.62 * nx - 0.72 * ny;
    let c = C(ramp, b + lam * 1.9 + (n === 0 ? 1 : n === 1 ? -1 : 0));
    if (speck && hash(cx + x, cy + y, 47) % 37 === 0 && lam > -0.3) c = speck;
    px(s, cx + x, cy + y, c);
  }
}
/** A round balcony at height z: a lit floor, a rim, and a rail with lamps. */
function balcony(g, z, r, ramp, lamps = 3) {
  const { s } = g;
  if (z > g.clip) return;
  const cx = s.ax, cy = s.ay - z;
  ellipse(s, cx, cy + 2, r, r / 2, C(ramp, 3)); ellipse(s, cx, cy, r, r / 2, C(ramp, 6)); ellipse(s, cx, cy - 0.5, r - 2, r / 2 - 1.4, C(ramp, 5));
  return () => {
    for (let k = 0; k <= 16; k++) {
      const a = (k / 16) * Math.PI, x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * (r / 2));
      if (k % 2 === 0) line(s, x, y, x, y - 3, C(ramp, 4));
      px(s, x, y - 4, C(ramp, 7)); px(s, x + 1, y - 4, C(ramp, 7)); px(s, x - 1, y - 4, C(ramp, 6));
    }
    for (let k = 0; k < lamps; k++) { const a = ((k + 0.5) / lamps) * Math.PI, x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * (r / 2)); px(s, x, y + 3, C('glass', 6)); px(s, x, y + 4, C('glass', 5)); px(s, x, y + 2, C('ink', 1)); }
  };
}
const slots = (every, from, ramp, on) => (nx, z, lit) => { const k = Math.round((Math.asin(Math.max(-1, Math.min(1, nx))) * every) / 1.6), at = Math.asin(Math.max(-1, Math.min(1, nx))) * every / 1.6 - k; return on(z - from) && Math.abs(at) < 0.2 ? C(ramp, 4 - nx) : 0; };

// ---- the wonder ----------------------------------------------------------------------------------

const TOP = 150;

function treeTemple() {
  const gold = (n) => C('creature-accent', n), bark = (nx, z, lit) => ((Math.round(nx * 9 + Math.sin(z * 0.11) * 1.4) % 3 + 3) % 3 === 0 ? C('bark', lit - 1) : 0);
  return {
    up: 172, top: TOP, body: [-2.2, -2.2, 2.2, 2.2, 90],
    apron: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => (edge < 0.08 + 0.06 * Math.sin(wx * 7) * Math.sin(wy * 6) ? 0 : Math.abs(wx + wy - 3.2) < 0.9 && Math.abs(wx - wy) < 1.3 ? C('sand', 5) : C('grass', Math.floor((wx + 9) * 2) % 2 ? 4 : 5))),
    draw(g) {
      const { s } = g;
      [[2.05, 0], [1.72, 4]].forEach(([r, z]) => box(g, -r, -r, r, r, z, z + 4, { front: C('stone', 5), side: C('stone', 3), top: mat.slab(6, 'stone') }));
      // the pool the water falls in, right of the trunk
      basinAt(g, 27, 4, 15);
      // roots and trunk, two balconies on the way up
      for (const [x, y, r] of [[-1.2, 0.5, 7], [0.4, 1.25, 8], [-0.4, 1.15, 6], [1.0, -0.5, 6]]) tower(g, x, y, 8, 15, r, 2, 'bark', 4, bark);
      tower(g, 0, 0, 8, 38, 25, 14, 'bark', 4, bark);
      const door = [s.ax - 8, s.ay + 5];
      if (g.clip > 26) for (let y = 0; y < 13; y++) for (let x = -4; x <= 4; x++) if (y > 3 || x * x + (y - 4) ** 2 <= 17) px(s, door[0] + x, door[1] - 19 + y + ((x + 4) >> 1), Math.abs(x) === 4 || y === 0 ? gold(4) : C('glass', 5 - (Math.abs(x) > 2 ? 1 : 0)));
      const r1 = balcony(g, 40, 23, 'stone', 4);
      tower(g, 0, 0, 40, 66, 13, 12, 'bark', 4, bark);
      if (g.clip > 56) for (const [x, y] of [[-6, 50], [4, 55]]) for (let k = 0; k < 5; k++) { px(s, s.ax + x, s.ay - y + k + 4, C('glass', 5)); px(s, s.ax + x + 1, s.ay - y + k + 4, C('glass', 4)); }
      r1?.();
      const r2 = balcony(g, 66, 20, 'stone', 3);
      tower(g, 0, 0, 66, 92, 12, 17, 'bark', 4, bark);
      r2?.();
      // the crown, from the back to the front, a white temple standing in it
      const bloom = C('heart', 6), sun = C('grain', 7);
      blob(g, -30, 104, 25, 'foliage', 2); blob(g, 31, 104, 25, 'foliage', 2); blob(g, 0, 122, 31, 'foliage', 2.4);
      blob(g, -43, 95, 17, 'foliage', 3, { speck: bloom }); blob(g, 44, 96, 17, 'foliage', 2.6, { speck: bloom });
      blob(g, -22, 128, 19, 'foliage', 3.4, { speck: sun }); blob(g, 24, 127, 18, 'foliage', 3, { speck: sun });
      if (g.clip > 118) {
        box(g, -0.62, -0.62, 0.62, 0.62, 112, 116, { front: C('stone', 6), side: C('stone', 4), top: C('stone', 7) });
        box(g, -0.36, -0.36, 0.36, 0.36, 116, 132, { front: C('stone', 5), side: C('stone', 3), top: C('stone', 6) });
        decal(g, 'y', 0.36, 0, 116, ['.fff.', 'fGGGf', 'fGGGf', 'fgGgf', 'fgGgf', 'fgggf', 'fgggf', 'fgggf', 'fgggf'], { ...GLASS, f: gold(4) });
        for (const [x, y] of [[-0.52, 0.52], [0.52, 0.52], [0.52, -0.52]]) box(g, x - 0.06, y - 0.06, x + 0.06, y + 0.06, 116, 132, { front: C('stone', 7), side: C('stone', 4), top: C('stone', 7) });
        box(g, -0.64, -0.64, 0.64, 0.64, 132, 135, { front: gold(5), side: gold(3), top: C('stone', 6) });
        dome(g, 0, 0, 135, 0.5, 13, 'creature-accent');
      }
      blob(g, -17, 101, 21, 'foliage', 4, { speck: bloom }); blob(g, 19, 100, 20, 'foliage', 3.5, { speck: bloom }); blob(g, 1, 95, 17, 'foliage', 4.2, { speck: sun });
      blob(g, -36, 112, 13, 'foliage', 4.4, { speck: bloom }); blob(g, 37, 112, 12, 'foliage', 3.8, { speck: sun });
      if (g.clip > 90) for (const [x, z, n] of [[-34, 82, 9], [-20, 80, 12], [-6, 80, 8], [22, 80, 11], [38, 84, 8]]) { line(s, s.ax + x, s.ay - z, s.ax + x, s.ay - z + n, C('bark', 2)); for (let k = 0; k < 6; k++) px(s, s.ax + x - 1 + (k % 3), s.ay - z + n + 1 + (k > 2 ? 1 : 0), C('glass', k % 3 === 1 ? 7 : 5)); }
      if (g.clip > 74) for (let k = 0; k < 7; k++) { px(s, s.ax + 24 + k, s.ay - 66 + (k >> 2), C('water', 6)); px(s, s.ax + 24 + k, s.ay - 65 + (k >> 2), C('stone', 4)); } // the lip it runs over
      if (g.clip > 70) for (let z = 8; z < 65; z++) for (let k = 0; k < 6; k++) if (hash(k, z >> 2, 3) % 5) px(s, s.ax + 25 + k, s.ay - z + 2, C('water', 4 + (hash(k, z >> 1, 5) % 3)));
      for (const [x, y] of [[-1.9, 1.85], [-0.6, 1.95], [1.95, -1.3]]) shrub(g, x, y);
    },
  };
}
function basinAt(g, dx, z, r) {
  const { s } = g, cx = s.ax + dx, cy = s.ay + 2 - z;
  ellipse(s, cx, cy + 2, r + 2, r / 2 + 1, C('stone', 3)); ellipse(s, cx, cy, r + 2, r / 2 + 1, C('stone', 7)); ellipse(s, cx, cy + 0.6, r, r / 2, C('water', 3)); ellipse(s, cx - 1, cy + 1, r - 3, r / 2 - 1.6, C('water', 4));
}

function blackSpire() {
  const R = 'ink', slab = (b) => (u, v) => C(R, b - (Math.floor(v / 6) % 2 && u % 9 < 1 ? 1 : 0) + (v % 6 < 1 ? -1 : 0));
  const ribs = (nx, z, lit) => ((Math.round(nx * 6) % 2 + 2) % 2 === 0 ? C(R, lit - 1) : z % 9 === 0 ? C(R, lit - 1) : 0);
  const lit = (from, tall) => (nx, z, l) => { const q = (z - from) % 18; return q > 4 && q < 4 + tall && (Math.abs(nx + 0.38) < 0.07 || Math.abs(nx - 0.3) < 0.06) ? C('fire', q < 6 ? 3 : 5) : ribs(nx, z, l); };
  return {
    up: 172, top: TOP, body: [-2.2, -2.2, 2.2, 2.2, 90],
    apron: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => {
      if (edge < 0.1 + 0.08 * Math.sin(wx * 6 + 1) * Math.sin(wy * 7)) return 0;
      const crack = Math.abs(Math.sin(wx * 2.1 + Math.sin(wy * 2.7)) + Math.sin(wy * 1.9 + Math.sin(wx * 3.1) * 0.8));
      return crack < 0.07 ? C('fire', 5) : crack < 0.16 ? C('fire', 2) : C('ink', hash(x >> 1, y, 9) % 6 ? 1 : 2);
    }),
    draw(g, o) {
      const { s } = g;
      const pylon = (x, y) => { box(g, x - 0.2, y - 0.2, x + 0.2, y + 0.2, 0, 6, { front: slab(2.4), side: slab(1.4), top: C(R, 3) }); box(g, x - 0.12, y - 0.12, x + 0.12, y + 0.12, 6, 44, { front: slab(3), side: slab(1.4), top: C(R, 4) }); spike(g, x, y, 44, 3, 12); if (g.clip > 40) { const [a, b] = P(s, x, y, 40); for (let k = -1; k < 2; k++) px(s, a + k, b, C('fire', 4)); } };
      pylon(-1.95, -1.95);
      crag(g, -1.7, -1.5, -0.2, 0.2, 0, 26, 0.3, R, 1); crag(g, -0.1, -1.7, 1.6, -0.1, 0, 22, 0.3, R, 1);
      pylon(1.95, -1.95); pylon(-1.95, 1.95);
      // fins that hold it up, then the shaft in three lengths, each with a collar of thorns
      for (const [d, a, h] of [[-1, 34, 62], [1, 34, 58]]) if (g.clip > 8) for (let k = 0; k < 13; k++) line(s, s.ax + d * (a - k * 1.4), s.ay + 6 - k * 0.4, s.ax + d * (12 - k * 0.2), s.ay - Math.min(g.clip, h - k * 2.4), C(R, d < 0 ? (k % 4 ? 2 : 4) : k % 4 ? 1 : 2));
      tower(g, 0, 0, 0, 52, 22, 14, R, 2.3, lit(8, 9));
      collar(g, 52, 18, R);
      tower(g, 0, 0, 55, 88, 12, 8, R, 2.5, lit(55, 8));
      collar(g, 88, 13, R);
      tower(g, 0, 0, 91, 100, 8, 10, R, 2.6, ribs);
      crag(g, -0.9, 0.7, 0.5, 1.8, 0, 14, 0.22, R, 2); crag(g, 0.7, 0.4, 1.8, 1.5, 0, 17, 0.25, R, 2);
      // the claw that holds nothing: the fire hangs between its fingers on four chains
      if (g.clip > 104) for (const [d, reach, tall] of [[-1, 17, 42], [1, 17, 42], [-1, 7, 33], [1, 7, 33]]) for (let k = 0; k <= tall; k++) {
        const t = k / tall, x = d * (3 + reach * Math.sin(t * 2.5)), w = Math.max(1, Math.round(4 * (1 - t)));
        if (100 + k > g.clip) break;
        for (let q = 0; q < w; q++) px(s, s.ax + x + q - w / 2, s.ay - 100 - k + (reach < 10 ? 3 : 0), C(R, d < 0 ? 4 - q : 2 - q));
      }
      if (!o.bare && g.clip > 128) fireball(s, s.ax, s.ay - 121, 11);
      if (!o.bare && g.clip >= TOP) for (const [x, y] of [[-1.95, 1.95], [1.95, -1.95]]) chain(s, ...P(s, x, y, 48), s.ax, s.ay - 121, 11, 0);
      pylon(1.95, 1.95);
    },
  };
}
function fireball(s, cx, cy, r) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = Math.hypot(x + 1.5, y + 1.5) / r + (hash(x >> 1, y >> 1, 77) % 4) * 0.05; if (Math.hypot(x, y) <= r) px(s, cx + x, cy + y, C('fire', d < 0.35 ? 7 : d < 0.62 ? 6 : d < 0.9 ? 5 : d < 1.1 ? 4 : 3)); }
}
/** Links from (x0, y0) to the rim of a ball of radius r at (x1, y1), hanging a little. */
function chain(s, x0, y0, x1, y1, r) {
  const n = Math.round(Math.hypot(x1 - x0, y1 - y0)), stop = 1 - r / n;
  for (let k = 0; k < n * stop; k++) { const t = k / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t + 12 * 4 * t * (1 - t); px(s, x, y, C('ink', k % 4 < 2 ? 5 : 2)); if (k % 4 === 1) px(s, x, y + 1, C('ink', 4)); }
}
function spike(g, x, y, z, r, h) {
  const { s } = g, [a, b] = P(s, x, y, z);
  for (let k = 0; k < h; k++) if (z + k <= g.clip) { const w = Math.round(r * (1 - k / h)); for (let q = -w; q <= w; q++) px(s, a + q, b - k, C('ink', q < 0 ? 4 : 1)); }
}
function collar(g, z, r, ramp) {
  const { s } = g;
  if (z + 3 > g.clip) return;
  ellipse(s, s.ax, s.ay - z + 1, r, r / 2, C(ramp, 1)); ellipse(s, s.ax, s.ay - z - 2, r, r / 2, C(ramp, 3));
  for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI, x = s.ax + Math.cos(a) * r, y = s.ay - z + Math.sin(a) * (r / 2); for (let q = 0; q < 6; q++) px(s, x + Math.cos(a) * q * 0.7, y - q, C(ramp, k > 4 ? 4 : 2)); }
}

function starTower() {
  const gold = (n) => C('creature-accent', n);
  const drum = (from, win) => slots(5, from, 'glass', (q) => q > 6 && q < 6 + win);
  const cornice = (g, z, r) => { if (z + 4 > g.clip) return; ellipse(g.s, g.s.ax, g.s.ay - z + 1, r + 3, (r + 3) / 2, C('stone', 3)); ellipse(g.s, g.s.ax, g.s.ay - z - 2, r + 3, (r + 3) / 2, C('stone', 7)); ellipse(g.s, g.s.ax, g.s.ay - z - 2, r + 1, (r + 1) / 2, C('stone', 5)); };
  return {
    up: 172, top: TOP, body: [-2.2, -2.2, 2.2, 2.2, 90],
    apron: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => { const d = Math.hypot(wx, wy), a = Math.atan2(wy, wx); return edge < 0.05 ? C('stone', 2) : Math.abs(d - 2.2) < 0.07 ? gold(4) : d > 1.6 && Math.abs(Math.sin(a * 6)) < 0.08 ? gold(4) : C('stone', 4); }, 0.04),
    draw(g, o) {
      const { s } = g;
      [[1.9, 0], [1.6, 4], [1.32, 8]].forEach(([r, z]) => tower(g, 0, 0, z, z + 4, r * 22.6 * 0.86, r * 22.6 * 0.86, 'stone', 5));
      tower(g, 0, 0, 12, 46, 24, 23, 'stone', 5, drum(12, 17)); cornice(g, 46, 23);
      tower(g, 0, 0, 49, 78, 19, 18, 'stone', 5.4, drum(49, 14)); cornice(g, 78, 18);
      tower(g, 0, 0, 81, 100, 14, 13, 'stone', 5.6, drum(81, 8)); cornice(g, 100, 13);
      if (g.clip > 40) { const x = s.ax - 6, y = s.ay + 7; for (let q = 0; q < 15; q++) for (let k = -4; k <= 4; k++) if (q > 3 || k * k + (q - 4) ** 2 <= 17) px(s, x + k, y - 22 + q + ((k + 4) >> 2), Math.abs(k) === 4 || q === 0 ? gold(4) : C('bark', k === 0 ? 2 : 4)); }
      if (g.clip > 112) dome(g, 0, 0, 102, 0.6, 14, 'cloth-player');
      if (g.clip > 118) for (const [a, c] of [[0, 6], [1, 4]]) line(s, s.ax + a - 1, s.ay - 117, s.ax + a - 1, s.ay - 121, gold(c));
      if (!o.bare && g.clip > 138) { rings(s, s.ax, s.ay - 137, 0, gold); }
      for (const [x, y] of [[-2.0, 2.0], [2.0, 2.0], [2.0, -2.0]]) { box(g, x - 0.13, y - 0.13, x + 0.13, y + 0.13, 0, 12, { front: C('stone', 6), side: C('stone', 4), top: C('stone', 7) }); if (g.clip > 18) { const [a, b] = P(s, x, y, 15); ellipse(s, a, b, 2.6, 2.6, gold(5)); px(s, a - 1, b - 1, gold(7)); } }
    },
  };
}
/** Globe and rings of the star tower at turn t (0..1). */
function rings(s, cx, cy, t, gold) {
  const ring = (r, tilt, spin, c, back) => { for (let k = 0; k < 90; k++) { const a = (k / 90) * 6.2832, x = Math.cos(a) * r, z = Math.sin(a) * r, X = x * Math.cos(spin) - z * Math.sin(spin) * 0.25, Y = x * Math.sin(tilt) * 0.9 + z * 0.34 * Math.cos(tilt); if ((Math.sin(a) < 0) === back) { px(s, cx + X, cy + Y, gold(c)); if (k % 3 === 0) px(s, cx + X, cy + Y + 1, gold(c - 2)); } } };
  const sets = [[19, 0.9 + t * 6.2832, 0, 6], [15, -0.7 + t * 6.2832, 0.6, 5], [19, t * -6.2832, 0.2, 5]];
  for (const [r, tilt, spin, c] of sets) ring(r, tilt, spin, c - 1, true);
  for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y <= 66) { const land = Math.sin((x + t * 60) * 0.5 + Math.sin(y * 0.6) * 2) > 0.45; px(s, cx + x, cy + y, C(land ? 'heal' : 'cloth-player', 4 - (x + y) * 0.16)); }
  for (const [r, tilt, spin, c] of sets) ring(r, tilt, spin, c, false);
}

/** Scaffold round what stands of the wonder: poles, a gangway every so often on the two front sides, ladders. */
function works(g, clip) {
  const { s } = g, e = 2.25, top = clip + 9;
  const pole = (x, y) => { line(s, ...P(s, x, y, 0), ...P(s, x, y, top), C('bark', 3)); line(s, P(s, x, y, 0)[0] + 1, P(s, x, y, 0)[1], P(s, x, y, 0)[0] + 1, P(s, x, y, top)[1], C('bark', 5)); };
  for (let z = 16; z < top; z += 17) for (const [a, b] of [[[-e, e], [e, e]], [[e, e], [e, -e]]]) { line(s, ...P(s, ...a, z), ...P(s, ...b, z), C('bark', 5)); line(s, ...P(s, ...a, z - 1), ...P(s, ...b, z - 1), C('bark', 3)); }
  for (const [x, y] of [[-e, e], [0, e], [e, e], [e, 0], [e, -e]]) pole(x, y);
  for (let z = 0, k = 0; z + 17 < top; z += 17, k++) { const [a, b] = P(s, k % 2 ? 0.7 : -1.5, e, z), [c, d] = P(s, k % 2 ? 1.0 : -1.2, e, z + 17); line(s, a, b, c, d, C('bark', 4)); line(s, a + 3, b + 1, c + 3, d + 1, C('bark', 3)); for (let q = 2; q < 17; q += 3) { const x = a + ((c - a) * q) / 17, y = b + ((d - b) * q) / 17; line(s, x, y, x + 3, y + 1, C('bark', 5)); } }
  lumber(g, -1.7, 2.3); lumber(g, 2.3, 1.2);
}
const WONDERS = { kind: treeTemple, cruel: blackSpire, calm: starTower };
const wonder = () => (o) => ({ ...(WONDERS[o.mood] ?? starTower)(), works });

// ---- windmill, bathhouse, harbour ------------------------------------------------------------------

export const HUB = { dx: -6, dy: -41 }; // where a windmill's sails turn, px from its anchor

function windmill() {
  const wall = (nx, z, lit) => (z < 9 ? C('stone', lit - 1 - (z % 3 === 0 ? 1 : 0)) : 0);
  return {
    apron: aprons.yard, up: 84, body: [-0.6, -0.6, 0.6, 0.6, 40],
    draw(g, o) {
      const { s } = g;
      tower(g, 0, 0, 0, 40, 16, 10, 'plaster', 5.4, wall);
      if (g.clip > 16) { ellipse(s, s.ax, s.ay - 13, 18, 9, C('bark', 3)); ellipse(s, s.ax, s.ay - 15, 18, 9, C('bark', 5)); tower(g, 0, 0, 15, 40, 13, 10, 'plaster', 5.4); for (let k = 0; k <= 12; k++) { const a = (k / 12) * Math.PI, x = s.ax + Math.cos(a) * 18, y = s.ay - 15 + Math.sin(a) * 9; line(s, x, y, x, y - 4, C('bark', 4)); px(s, x, y - 5, C('bark', 6)); px(s, x + 1, y - 5, C('bark', 6)); } }
      for (let y = 0; y < 10; y++) for (let x = 0; x < 6; x++) if (y > 1 || (x && x < 5)) px(s, s.ax - 9 + x, s.ay - 5 + y + (x >> 1), x === 0 || x === 5 || y === 0 ? C('bark', 1) : C('bark', 4 - (x & 1)));
      if (g.clip > 32) for (const [a, b] of [[4, 27], [-2, 24]]) for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) px(s, s.ax + a + x, s.ay - b + y, x === 0 || y === 0 || x === 3 || y === 4 ? C('bark', 2) : C('glass', x === 1 && y === 1 ? 5 : 3));
      dome(g, 0, 0, 40, 0.53, 12, 'tile');
      if (g.clip > 50 && !o.bare) sails(s, s.ax + HUB.dx, s.ay + HUB.dy, 1);
      sack(g, 0.72, 0.5); sack(g, 0.55, 0.72); sack(g, 0.78, 0.72);
    },
  };
}
/** Four sails on the mill's front, turned by f eighths of a quarter. */
function sails(s, cx, cy, f) {
  for (let q = 0; q < 4; q++) {
    const a = (q + f / 8) * (Math.PI / 2), ux = Math.cos(a), uy = Math.sin(a);
    const at = (r, w) => { const u = ux * r - uy * w, v = uy * r + ux * w; return [cx + u * 0.94, cy - v + u * 0.42]; };
    for (let r = 7; r <= 29; r += 0.5) for (let w = 0.8; w <= 7; w += 0.5) { const grid = Math.floor(r) % 6 === 1 || w > 6.4; px(s, ...at(r, w), grid ? C('bark', 4) : r > 22 ? C('heart', uy * 0.6 - ux * 0.5 > 0 ? 5 : 4) : C('plaster', uy * 0.6 - ux * 0.5 > 0 ? 7 : 6)); }
    for (let r = 0; r <= 30; r += 0.5) { px(s, ...at(r, 0), C('bark', 2)); px(s, ...at(r, -0.7), C('bark', 3)); }
  }
  ellipse(s, cx, cy, 2.4, 2.4, C('bark', 2)); px(s, cx - 1, cy - 1, C('grain', 6)); px(s, cx, cy, C('grain', 4));
}
function millSails({ f = 0 } = {}) { const s = createSprite(76, 76, 38, 38); sails(s, 38, 38, f & 7); return outline(trim(s), INK); }

function bathhouse() {
  return {
    apron: (s, fw, fh) => apron(s, fw, fh, (wx, wy, x, y, edge) => (edge < 0.05 ? C('stone', 2) : C('stone', (Math.floor(wx * 2 + 9) + Math.floor(wy * 2 + 9)) % 2 ? 5 : 4)), 0.05), up: 70, body: [-1.38, -1.38, 1.38, -0.42, 18],
    draw(g, o) {
      const { s } = g;
      // the hall at the back: white walls, a row of tall windows, a tiled roof, a warm dome at each end
      box(g, -1.4, -1.4, 1.4, -0.42, 0, 3, { front: C('stone', 4), side: C('stone', 3), top: C('stone', 6) });
      box(g, -1.34, -1.34, 1.34, -0.46, 3, 18, { front: (u, v, f) => C('plaster', v > f.lv - 3 ? 4 : 7), side: (u, v, f) => C('plaster', v > f.lv - 3 ? 3 : 5) });
      for (const x of [-1.0, -0.5, 0.5, 1.0]) decal(g, 'y', -0.46, x, 5, TALL, { ...GLASS, f: C('cloth-player', 4) });
      decal(g, 'y', -0.46, 0, 3, ['..ffff..', '.fGGGGf.', 'fGgggGgf', 'fgggggGf', 'fggggggf', 'fggggggf', 'fggggggf', 'fggggggf'], { ...GLASS, f: C('stone', 7) });
      decal(g, 'x', 1.34, -0.9, 7, PANE, { ...GLASS, f: C('cloth-player', 3) });
      hipX(g, -1.48, 1.48, -1.48, -0.32, 18, 29, 0.6, 'cloth-player', 5);
      dome(g, 0, -0.9, 27, 0.36, 12, 'creature-accent');
      // the pool: a stone rim, steps down, water with tiles showing through
      box(g, -1.3, -0.2, 1.3, 1.34, 0, 4, { front: C('stone', 6), side: C('stone', 4), top: C('stone', 7) });
      if (g.clip > 5) face(g, [-1.14, -0.04, 4], [2.28, 0, 0], [0, 1.22, 0], (u, v, f) => (v < 2 || u < 2 ? C('water', 2) : C('water', (Math.floor(u / 5) + Math.floor(v / 4)) % 2 ? 5 : 4)));
      for (const [x, y] of [[-1.22, -0.12], [1.22, -0.12], [-1.22, 1.26], [1.22, 1.26]]) { box(g, x - 0.08, y - 0.08, x + 0.08, y + 0.08, 4, 17, { front: C('stone', 7), side: C('stone', 4), top: C('stone', 7) }); box(g, x - 0.12, y - 0.12, x + 0.12, y + 0.12, 17, 19, { front: C('creature-accent', 5), side: C('creature-accent', 3), top: C('creature-accent', 6) }); }
      if (!o.bare && g.clip > 20) for (const [x, y, r] of [[-0.4, 0.4, 3], [0.5, 0.7, 4], [0.1, 0.1, 5]]) { const [a, b] = P(s, x, y, 12 + r * 2); ellipse(s, a, b, r, r * 0.7, C('plaster', 7)); }
    },
  };
}

function harbour() {
  return {
    apron: aprons.yard, up: 70, body: [-0.8, -0.86, 0.5, 0.3, 15],
    draw(g) {
      const { s } = g, x0 = -0.8, x1 = 0.44, y0 = -0.84, y1 = 0.24;
      for (const [x, y] of [[x0, y1], [x1, y1], [x1, y0], [-0.18, y1]]) box(g, x - 0.05, y - 0.05, x + 0.05, y + 0.05, 0, 4, { front: C('bark', 3), side: C('bark', 2) });
      box(g, x0, y0, x1, y1, 3, 5, { front: C('bark', 5), side: C('bark', 3), top: C('bark', 5) });
      box(g, x0 + 0.04, y0 + 0.04, x1 - 0.04, y1 - 0.04, 5, 17, { front: (u, v, f) => C(v > f.lv - 1 ? 'bark' : 'cloth-player', v > f.lv - 1 ? 2 : 5 - (u % 4 < 1 ? 1 : 0)), side: (u, v, f) => C('cloth-player', 3 - (u % 4 < 1 ? 1 : 0)) });
      decal(g, 'y', y1 - 0.04, -0.46, 5, ['ffffffff', 'fkkkkkkf', 'fkkkkkkf', 'fkkkkkkf', 'fkkkkkkf', 'fkkkkkkf', 'fkkkkkkf', 'fkkkkkkf'], { f: C('plaster', 7), k: C('ink', 1) });
      decal(g, 'y', y1 - 0.04, 0.16, 8, PANE, { ...GLASS, f: C('plaster', 7) }); decal(g, 'x', x1 - 0.04, -0.3, 8, PANE, { ...GLASS, f: C('plaster', 6) });
      kit.gableY(g, x0 - 0.1, x1 + 0.1, y0 - 0.06, y1 + 0.1, 15, 28, kit.mat.tiles(3), kit.mat.tiles(4), C('tile', 1));
      // a lifting arm, a net to dry, crates and barrels
      line(s, ...P(s, 0.74, 0.1, 0), ...P(s, 0.74, 0.1, 27), C('bark', 3)); line(s, ...P(s, 0.74, 0.1, 26), ...P(s, 0.74, 0.86, 31), C('bark', 4)); line(s, ...P(s, 0.74, 0.86, 31), ...P(s, 0.74, 0.86, 15), C('ink', 3));
      if (g.clip > 20) box(g, 0.62, 0.76, 0.86, 0.96, 9, 15, { front: C('bark', 5), side: C('bark', 3), top: C('bark', 6) });
      box(g, -0.86, 0.46, -0.56, 0.74, 0, 7, { front: C('bark', 5), side: C('bark', 3), top: C('bark', 6) }); box(g, -0.52, 0.56, -0.3, 0.78, 0, 5, { front: C('dirt', 5), side: C('dirt', 3), top: C('dirt', 6) });
      barrel(g, -0.1, 0.62, 0, 6, 'bark'); barrel(g, 0.1, 0.74, 0, 6, 'bark');
      if (g.clip > 14) for (let k = 0; k < 11; k++) for (let q = 0; q < 8; q++) { const [a, b] = P(s, 0.55, -0.8 + k * 0.07, 13 - q); if ((k + q) % 2 === 0) px(s, a, b, C('sand', 5)); }
    },
  };
}

const models = { wonder: wonder(), windmill: () => windmill(), bathhouse: () => bathhouse(), harbour: () => harbour() };

// ---- trims and odd things --------------------------------------------------------------------------

const at = (w, h, ax, ay, draw) => { const s = createSprite(w, h, ax, ay); draw(s); return outline(trim(s), INK); };
/** One row per string; `key` char -> colour. The anchor is column ax of the last row. */
function fromMap(rows, key, ax) {
  const s = createSprite(rows[0].length, rows.length, ax, rows.length - 1);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (key[ch]) px(s, x, y, key[ch]); }));
  return outline(s, INK);
}
function hedge() {
  const s = createSprite(48, 48, 24, 34), g = context(s);
  const leaf = (b) => (u, v) => C('foliage', b - (hash(Math.floor(u / 2), Math.floor(v / 2), 6) % 4 === 0 ? 1 : 0));
  box(g, -0.42, -0.2, 0.42, 0.2, 0, 7, { front: leaf(4), side: leaf(2), top: (u, v, f, x, y) => C('foliage', 5 + (hash(x >> 1, y >> 1, 9) % 5 === 0 ? 1 : 0)) });
  return outline(trim(s), INK);
}
function path() { const t = town.street({ m: 0, st: 3, v: 0, owner: 'player' }); return { ...t, ay: 8 }; }

const G = (n) => C('rock', n), K = { 1: G(2), 2: G(3), 3: G(4), 4: G(5), 5: G(6), 6: G(7), k: C('ink', 1), a: C('creature-accent', 3), b: C('creature-accent', 4), c: C('creature-accent', 5), d: C('creature-accent', 7), r: C('rose', 4), s: C('rose', 5), t: C('rose', 6), u: C('rose', 7), y: C('grain', 4), z: C('grain', 5), Y: C('grain', 6), w: C('plaster', 7), v: C('plaster', 5), x: C('plaster', 4), g: C('heal', 3), h: C('heal', 4), l: C('cloth-player', 4), m: C('cloth-player', 5), n: C('cloth-player', 6), B: C('bark', 3), D: C('bark', 5), e: C('clay', 4), f: C('clay', 5), o: C('water', 5), p: C('water', 6) };
const ODDS = {
  'odd-head': [['..55444..', '.5554443.', '.5544433.', '555544333', '5kkk4kkk3', '55444k332', '554553332', '554553322', '554553322', '555544322', '55kkkk322', '.5444332.', '.5544332.', '..544322.', '.55443322', '554443322'], 4],
  'odd-palm': [['...hh..gg...', '.hhggh.hhgg.', 'hgg.ghhg..gg', 'g..hhBhgg..g', '..hg.D.ggh..', '..g..DB..g..', '.....DB.....', '.....BD.....', '.....DB.....', '....DB......', '..ffeeee....', '...ffee.....', '...ffee.....'], 5],
  'odd-bell': [['BDDDDDDDDDDB', '.D...cc...B.', '.D..dcbb..B.', '.D.ddcbba.B.', '.D.dccbba.B.', '.D.dccbba.B.', '.DddccbbaaB.', '.D...kk...B.', '.D...kk...B.', '.D........B.', 'DDB......DBB'], 6],
  'odd-shell': [['....uu.....', '..uttsu....', '.utusstsr..', '.tusstusrr.', 'utustssusrr', 'tsusstssrrr', '.wwvvvxxrr.', '..wvvvxx...'], 5],
  'odd-tub': [['..pp.........', '.pwwp.pp.....', 'wwwwwwwwwwwwx', 'wooppooppoovx', 'vwwwwwwwwvvxx', '.wwwwwwwvvvx.', '.vwwwwwvvvxx.', '..vvvvvxxxx..', '..c.......a..'], 6],
  'odd-globe': [['...cddc...', '..cmmhnc..', '.cmhhhmlb.', '.cmhhmmlb.', '.cmmhmllb.', '..bmhhlb..', '...bbba...', '....cb....', '....cb....', '..DDDBBB..', '.D......B.'], 5],
  'odd-cheese': [['...YYYYYY...', '.YYYzYYzYYz.', 'YYzYYYYYYyyy', 'zYYYzYYzyyyy', 'zzzzzzzyyyyy', 'zzkzzzzyykyy', '.zzzzkzyyyy.', '...zzzzyy...'], 6],
  'odd-goose': [['.dcc......', 'ddckcc....', '..dcb.....', '..dcb.....', '..dcb..cc.', '..dccccbba', '..cccccbba', '...ccbbba.', '....a.a...', '..555444..', '.55544433.', '.54443333.'], 5],
};
const odd = (name) => () => fromMap(ODDS[name][0], K, ODDS[name][1]);

// ---- boats, pier, table ------------------------------------------------------------------------------

/** A small round-bellied boat under a striped sail, sailing along +x; mirrored it sails along +y. */
function tradeBoat({ kind = 'trade', flap = 0, sail = true } = {}) {
  const s = createSprite(110, 84, 52, 58), g = context(s), hull = kind === 'trade' ? 'bark' : 'cloth-player', stripe = kind === 'trade' ? 'heart' : 'grain';
  const side = (u, v, f) => C(hull, v > f.lv - 2 ? 6 : 4 - (Math.floor(v / 3) % 2));
  face(g, [-1.35, 0.4, 0], [2.3, 0, 0], [0, 0.08, 9], side);
  polygon(s, [P(s, 0.95, 0.4, 0), P(s, 1.75, 0, 12), P(s, 0.95, 0.48, 9)], C(hull, 5));
  polygon(s, [P(s, 0.95, 0.4, 0), P(s, 1.3, -0.2, 2), P(s, 1.75, 0, 12)], C(hull, 2));
  polygon(s, [P(s, -1.35, 0.48, 9), P(s, 0.95, 0.48, 9), P(s, 1.75, 0, 12), P(s, 0.95, -0.44, 9), P(s, -1.35, -0.44, 9)], C('bark', 5));
  polygon(s, [P(s, -1.2, 0.34, 8), P(s, 0.9, 0.34, 8), P(s, 1.4, 0, 9), P(s, 0.9, -0.3, 8), P(s, -1.2, -0.3, 8)], C('bark', 3));
  box(g, -1.1, -0.2, -0.6, 0.24, 8, 14, { front: C('bark', 5), side: C('bark', 3), top: C('bark', 6) });
  if (kind === 'trade') { box(g, 0.5, -0.15, 0.8, 0.2, 8, 13, { front: C('dirt', 5), side: C('dirt', 3), top: C('dirt', 6) }); } else for (const [x, r] of [[0.45, 'heart'], [0.75, 'grain'], [-0.35, 'heal']]) { const [a, b] = P(s, x, 0.05, 10); for (let k = 0; k < 6; k++) for (let q = -2; q < 2; q++) px(s, a + q, b - k, k > 3 ? C('skin', q < 0 ? 5 : 4) : C(r, q < 0 ? 5 : 3)); }
  line(s, ...P(s, 0, 0, 8), ...P(s, 0, 0, 50), C('bark', 2)); line(s, P(s, 0, 0, 8)[0] + 1, P(s, 0, 0, 8)[1], P(s, 0, 0, 50)[0] + 1, P(s, 0, 0, 50)[1], C('bark', 4));
  if (sail) { const belly = [0, 0.1, 0.18][flap % 3]; for (let v = 0; v <= 1; v += 0.012) for (let u = 0; u <= 1; u += 0.012) { const x = -0.75 + u * 1.5, b = Math.sin(v * Math.PI) * (0.25 + belly) * Math.sin(u * Math.PI); px(s, ...P(s, x + b * 0.4, 0.06 + b, 17 + v * 30), Math.floor(u * 6) % 2 ? C('plaster', 7 - (b > 0.3 ? 0 : 1)) : C(stripe, 5 - (b > 0.3 ? 0 : 1))); } } else { for (let k = -12; k <= 12; k++) for (let q = 0; q < 3; q++) px(s, P(s, 0, 0, 45)[0] + k, P(s, 0, 0, 45)[1] + (k >> 1) + q, C('plaster', 6 - q)); }
  return outline(trim(s), INK);
}
/** One tile of pier along +x (mirrored: +y), on piles. */
function pier({ end = false } = {}) {
  const s = createSprite(64, 48, 32, 24), g = context(s);
  for (const x of end ? [-0.35, 0.42] : [-0.35]) for (const y of [-0.3, 0.34]) box(g, x - 0.05, y - 0.05, x + 0.05, y + 0.05, -8, y > 0 && end ? 6 : 1, { front: C('bark', 3), side: C('bark', 2), top: C('bark', 6) });
  box(g, -0.5, -0.36, 0.5, 0.36, 0, 2, { front: C('bark', 4), side: C('bark', 2), top: (u) => C('bark', Math.floor(u) % 5 === 0 ? 3 : 5) });
  return outline(trim(s), INK);
}
/** A laid table: white cloth, a roast, bread, fruit and jugs. */
function feastTable({ v = 0 } = {}) {
  const s = createSprite(56, 48, 28, 32), g = context(s);
  box(g, -0.5, -0.22, 0.5, 0.22, 0, 6, { front: (u, w) => C('plaster', w > 2 ? 7 : u % 6 < 3 ? 6 : 0) || C('plaster', 6), side: C('plaster', 5), top: C('plaster', 7) });
  const dish = (x, rows, key) => { const [a, b] = P(s, x, 0, 6); rows.forEach((row, y) => [...row].forEach((ch, k) => { if (key[ch]) px(s, a - (row.length >> 1) + k, b - rows.length + y + 1, key[ch]); })); };
  dish(-0.32, ['.efe.', 'effee', 'wwwww'], K); dish(0.02, v % 2 ? ['.Yz.', 'zYzy'] : ['.sg.', 'ssrr', 'wwww'], K); dish(0.32, ['.cb', 'dcb', 'ccb'], K);
  return outline(trim(s), INK);
}

export const sprites = {
  ...Object.fromEntries(Object.entries(models).map(([kind, model]) => [kind, (opts = {}) => building(kind, model, opts)])),
  'mill-sails': millSails, 'trade-boat': tradeBoat, pier, 'feast-table': feastTable, hedge, path,
  flowers: ({ look = 0 } = {}) => props['prop-flowers']({ hue: look % 3 }), bench: () => props['prop-bench']({ axis: 'x' }), lamp: () => props['prop-lamp']({}),
  'star-rings': ({ f = 0 } = {}) => at(48, 48, 24, 24, (s) => rings(s, 24, 24, f / 24, (n) => C('creature-accent', n))),
  ...Object.fromEntries(Object.keys(ODDS).map((k) => [k, odd(k)])),
};
const STAGE = (more = {}) => ['blueprint', 'building', 'done', 'wrecked'].map((stage) => ({ owner: 'player', stage, ...more }));
export const previews = {
  wonder: Object.keys(WONDERS).flatMap((mood) => [...STAGE({ mood }), ...[0, 3, 7, 9].map((rise) => ({ owner: 'player', stage: 'building', mood, rise }))]),
  windmill: [...STAGE(), { owner: 'player', stage: 'done', bare: true }], bathhouse: STAGE(), harbour: STAGE(),
  'mill-sails': [0, 3, 6].map((f) => ({ f })), 'trade-boat': [{}, { kind: 'people', flap: 2 }, { sail: false }], pier: [{}, { end: true }], 'feast-table': [{ v: 0 }, { v: 1 }],
  'star-rings': [0, 5, 11].map((f) => ({ f })), flowers: [0, 1, 2].map((look) => ({ look })), hedge: [{}], bench: [{}], lamp: [{}], path: [{}],
  ...Object.fromEntries(Object.keys(ODDS).map((k) => [k, [{}]])),
};
