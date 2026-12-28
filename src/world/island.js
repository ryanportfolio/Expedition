// Builds an island from authored data, deterministically. HOME below is the first one; the others are in
// isles.js, written the same way (see "What a definition holds"), and islands.js puts them in order.
//
// Home is a crescent round a wide bay that opens toward the viewer. The player's village lies
// on the bay's west shore, under a long escarpment with a lake on it whose water falls past the
// village and runs out under a bridge. The rival village stands on a dry mesa above the east shore.
// A valley with meadows, an old tree, standing stones, a hot spring, a ruined shrine and a wreck
// joins the two.
//
// Shape comes from the named control data below. Hash-based value noise only roughens outlines.
//
// Determinism: no Math.random, no shared RNG state, and only +, -, *, /, sqrt, floor and imul (no
// sin/cos/exp/pow, whose last bits may differ between engines), so node checks and every browser
// build the same bytes.
//
// Coordinates: tile (x, y), index y * W + x. On screen x runs down-right and y runs down-left. The
// data below is written in screen terms instead, [d, s]: d = x - y runs right (1 = 16 px), s = x + y
// runs down (1 = 8 px), so a list of points reads like the picture. at(d, s) turns one into tiles.
//
// Heights. Lowland and highland are flat terraces with smooth outlines. Where a terrace (MESAS) ends
// the ground drops several steps at once: a cliff, which nobody can walk. A RAMP opens a cliff: inside
// its circle the ground slopes one step a tile. Everywhere else neighbouring tiles differ by one step
// at most, and those steps are drawn as grass banks (src/terrain/cache.js).
//
// Ground: the codes below. Bridges and KEPT ground (under a landmark, drawn as what lies round it) are
// walkable and never built on.

export const SCALE = 3; // the map is 64 * SCALE tiles a side
const W = 64 * SCALE;
const H = 64 * SCALE;
const N = W * H;
const SEA = 2;
const MAX_H = 12;
const BORDER = 4; // tiles with min(x, y, W - 1 - x, H - 1 - y) <= BORDER stay water
const DEEP_H = 1;
const SHALLOW_H = SEA;
export const LOW = 4; // the lowland
export const HIGH = 7; // the escarpment and the rival's mesa
const TARN = 6; // water level of the lake on the escarpment

const G_DEEP = 0;
const G_SHALLOW = 1;
const G_SAND = 2;
const G_GRASS = 3;
const G_DIRT = 4;
const G_ROCK = 5;
const G_BRIDGE = 6;
const G_KEPT = 7;

/** What grows on a tile (map.cover): it colours the ground and decides the small plants there. */
export const COVER = Object.freeze({ MEADOW: 0, WOOD: 1, DRY: 2, FLOWERS: 3, LUSH: 4, GOLD: 5, HEATH: 6 });

// ---------------------------------------------------------------------------
// Authored layout
// ---------------------------------------------------------------------------

/** Screen terms to tiles. */
export const at = (d, s) => ({ x: (s + d) / 2, y: (s - d) / 2 });
export const spot = (d, s, rest) => ({ ...at(d, s), ...rest });
export const path = (pts) => pts.map(([d, s, ...rest]) => { const p = at(d, s); return [p.x, p.y, ...rest]; });

// Player village on the bay's west shore; the temple on a knoll behind it, under the escarpment.
const VILLAGE = { x: 60, y: 120, r: 6, floor: LOW };
const TEMPLE = { x: VILLAGE.x - 7, y: VILLAGE.y - 6, top: LOW + 2 };
const CREATURE_START = { x: VILLAGE.x + 6, y: VILLAGE.y + 6 };
// Where the opening view looks: right of the houses, so the shore, the bridge and the falls are in it.
const VIEW = { x: 59, y: 115 };

// Rival village on the mesa across the bay.
const RIVAL = { x: 135, y: 60, r: 7, floor: HIGH };
const RIVAL_TEMPLE = { x: RIVAL.x + 2, y: RIVAL.y - 2 };

/** Town-scale feature `dx, dy` tiles from village `v`. */
export const near = (v, dx, dy, rest) => ({ x: v.x + dx, y: v.y + dy, ...rest });

// The shore, clockwise from the west tip.
const OUTLINE = path([
  [-164, 198], [-148, 178], [-122, 160], [-116, 146], [-98, 130], [-82, 112], [-72, 90], // west shore, Wester Bight
  [-46, 74], [-22, 60], [4, 64], [24, 52], [46, 60], [64, 82], [84, 100], [106, 120], [128, 142], // north shore
  [138, 166], [128, 182], [136, 202], [124, 224], [104, 242], [82, 240], [66, 226], // Eastern Sound, east cape
  [57, 211], [48, 197], [38, 187], [24, 182], [8, 185], [-4, 190], [-14, 193], [-20, 187], [-30, 180], // the bay's head
  [-40, 177], [-47, 183], [-48, 198], [-55, 210], [-51, 226], [-54, 246], [-66, 266], [-84, 278], [-102, 270], // the bay's west shore
  [-120, 254], [-138, 236], [-156, 214],
]);

// Terraces standing HIGH above the lowland. Their fronts are the island's cliffs.
const MESAS = [
  { name: 'The Longscar', level: HIGH, pts: path([
    [-96, 146], [-84, 155], [-72, 159], [-60, 161], [-49, 160.5], [-40, 159], [-31, 153], [-20, 144], [-4, 137], [14, 134],
    [34, 138], [52, 142], [68, 134], [76, 116], [60, 92], [30, 76], [0, 76], [-34, 88], [-62, 106], [-80, 124], [-96, 136]]) },
  // In tiles: its fronts run along the tile rows, so the cliffs are long and straight.
  { name: 'Copper Mesa', level: HIGH, pts: [[126, 69], [132, 72.5], [147, 72.5], [151, 69], [152, 48], [147, 43], [128, 43], [125, 50]] },
];
// Slopes through the cliffs.
const RAMPS = [
  { name: 'Shepherd\'s Stair', ...at(-88, 151), r: 6 },
  { name: 'Middle Stair', ...at(-22, 146), r: 6 },
  { name: 'Eastern Stair', ...at(44, 141), r: 6 },
];

// Gentle hills on top of the terraces (amp in height steps, r in tiles).
const HILLS = [
  spot(3, 153, { name: 'Oldtree Hill', r: 9, amp: 2.6 }),
  spot(-112, 194, { name: 'West Down', r: 17, amp: 2.6 }),
  spot(-80, 254, { name: 'Southrise', r: 11, amp: 1.9 }),
  spot(114, 186, { name: 'Cape Hill', r: 12, amp: 2.6 }),
  spot(100, 226, { name: 'Lantern Rise', r: 9, amp: 1.8 }),
  spot(6, 108, { name: 'Greyspine Foot', r: 24, amp: 2.6 }),
];

// Rock ridge across the back of the island. [d, s, half-width, crest height].
const RIDGE = path([[-40, 107, 2.5, 9], [-20, 99, 5, 11], [-2, 100, 7, 12], [14, 96, 8, 12], [32, 104, 6, 12], [50, 116, 3, 9]]);

// The lake on the Longscar and the river it feeds. Water stands at TARN above the falls and at sea
// level below them. [d, s, half-width]
const LAKE = path([[-64, 143, 3.2], [-57, 142, 4.6], [-50, 147, 3]]);
const FALLS = { x0: 55, x1: 57, y: 104 }; // the lip: water tiles at TARN in row y, the drop on the side toward +y
const RIVER_UP = [[52, 99, 1.4], [56, 101, 1.6], [56, 104, 1.6]];
const RIVER_DOWN = [[56, 106, 1.9], [59, 108, 1.7], [64, 108.5, 1.8], [68, 109.5, 2.4], [73, 112, 3.4]];
const BRIDGE = { x0: 62, x1: 63 }; // tiles of the lower river in these columns carry the road

// Dirt road from the player village over the bridge and along the valley to the rival village.
const ROAD = [
  [60, 120], [62, 115], [62.5, 111], [62.5, 104], [66, 101], [74, 95], [82, 84], [92, 75], [104, 69], ...path([[48, 180], [58, 180], [66, 186]]), [135, 60],
];

// Woods: density is the tree chance at the centre, falling to 0 at r. mix: share of each species.
// The villages' woods are within the foresters' workRadius; the wild ones lie between them.
const FORESTS = [
  near(VILLAGE, -13, 1, { name: 'Templewood', r: 5.5, density: 0.9, mix: { broad: 6, birch: 2, pine: 1 } }),
  near(VILLAGE, -8, 10, { name: 'Bluffwood', r: 5, density: 0.85, mix: { broad: 5, birch: 1 } }),
  near(VILLAGE, 2, 13, { name: 'Meadow End', r: 4.6, density: 0.85, mix: { broad: 3, birch: 2, blossom: 1 } }),
  near(RIVAL, -7, -9, { name: 'Olive Yard', r: 5, density: 0.75, mix: { olive: 5, cypress: 2 } }),
  near(RIVAL, 3, -12, { name: 'Rookery Wood', r: 5, density: 0.85, mix: { pine: 3, cypress: 2, olive: 1 } }),
  near(RIVAL, 10, 3, { name: 'Brackenwood', r: 4, density: 0.75, mix: { cypress: 3, olive: 3 } }),
  near(RIVAL, -10, 4, { name: 'Westerholt', r: 3.6, density: 0.7, mix: { olive: 4, cypress: 1 } }),
  spot(-68, 150, { name: 'Scarwood', r: 7, density: 0.8, mix: { pine: 5, broad: 2, birch: 1 } }),
  spot(-38, 146, { name: 'Tarnwood', r: 6.5, density: 0.8, mix: { pine: 4, birch: 2 } }),
  spot(-20, 128, { name: 'Ridgefoot Pines', r: 9, density: 0.8, mix: { pine: 1 } }),
  spot(26, 122, { name: 'Greywood', r: 9, density: 0.8, mix: { pine: 6, birch: 1 } }),
  spot(-58, 120, { name: 'Farwood', r: 9, density: 0.75, mix: { pine: 4, broad: 2 } }),
  spot(-14, 171, { name: 'Goldleaf Grove', r: 5.5, density: 0.85, mix: { gold: 5, birch: 2 } }),
  spot(20, 160, { name: 'Stonewood', r: 5, density: 0.75, mix: { broad: 3, gold: 1, birch: 1 } }),
  spot(38, 158, { name: 'Springwood', r: 5, density: 0.8, mix: { birch: 3, broad: 2 } }),
  spot(-8, 183, { name: 'Shrine Blossoms', r: 3.6, density: 0.75, mix: { blossom: 1 } }),
  spot(-34, 82, { name: 'Backwood', r: 9, density: 0.8, mix: { pine: 5, birch: 1 } }),
  spot(-4, 78, { name: 'Shoalwood', r: 8, density: 0.75, mix: { pine: 4, birch: 2 } }),
  spot(38, 78, { name: 'Highpines', r: 10, density: 0.8, mix: { pine: 5, broad: 1 } }),
  spot(66, 112, { name: 'Ridge End', r: 8, density: 0.75, mix: { pine: 4, gold: 1 } }),
  spot(-88, 132, { name: 'Overwood', r: 8, density: 0.8, mix: { pine: 3, broad: 3, birch: 1 } }),
  spot(108, 142, { name: 'Bracken Edge', r: 6, density: 0.75, mix: { pine: 3, broad: 1 } }),
  spot(-112, 164, { name: 'Bightwood', r: 8, density: 0.8, mix: { broad: 4, pine: 2 } }),
  spot(-138, 204, { name: 'Westwood', r: 7, density: 0.8, mix: { broad: 4, birch: 1 } }),
  spot(-108, 238, { name: 'Covewood', r: 7, density: 0.75, mix: { broad: 3, gold: 1, birch: 1 } }),
  spot(-62, 246, { name: 'Point Blossoms', r: 4, density: 0.7, mix: { blossom: 2, broad: 1 } }),
  spot(112, 166, { name: 'Sound Pines', r: 7, density: 0.8, mix: { pine: 3, olive: 1 } }),
  spot(88, 138, { name: 'Northwood', r: 9, density: 0.75, mix: { pine: 4, broad: 1 } }),
  spot(98, 224, { name: 'Lantern Grove', r: 6, density: 0.75, mix: { olive: 3, cypress: 2 } }),
  spot(60, 218, { name: 'Bayfoot Olives', r: 3.5, density: 0.6, mix: { olive: 1 } }),
];
const SCATTER_TREES = 0.012;
/** Species of a lone tree away from the woods, by cover. */
const LONE = { [COVER.DRY]: 'olive', [COVER.LUSH]: 'willow', [COVER.FLOWERS]: 'blossom', [COVER.HEATH]: 'pine' };
const WILLOWS = 0.16; // chance of a willow on a river bank

// Ground that is not plain meadow. First match wins; woods, water banks and heath are worked out.
const PATCHES = [
  spot(26, 152, { name: 'Stone Meadow', r: 8, cover: COVER.FLOWERS }),
  spot(-30, 168, { name: 'Bridge Meadow', r: 5.5, cover: COVER.FLOWERS }),
  spot(3, 156, { name: 'Oldtree Hill', r: 7, cover: COVER.FLOWERS }),
  spot(-112, 194, { name: 'West Down', r: 11, cover: COVER.FLOWERS }),
  spot(-74, 206, { name: 'Bluff Meadow', r: 5, cover: COVER.FLOWERS }),
  spot(8, 172, { name: 'Barley Flat', r: 7, cover: COVER.GOLD }),
  spot(-98, 202, { name: 'Westfield', r: 8, cover: COVER.GOLD }),
  spot(44, 168, { name: 'Roadside', r: 6, cover: COVER.GOLD }),
  spot(-84, 256, { name: 'Southrise', r: 9, cover: COVER.GOLD }),
  spot(79, 187, { name: 'Copper Mesa', r: 23, cover: COVER.DRY }),
  spot(108, 200, { name: 'East Cape', r: 24, cover: COVER.DRY }),
];

// Where the sand runs up to three tiles deep instead of one.
const WIDE_BEACHES = [
  spot(8, 182, { name: 'Wreck Strand', r: 10 }),
  spot(-46, 190, { name: 'Village Strand', r: 7 }),
  spot(-88, 274, { name: 'Southrise Strand', r: 11 }),
  spot(-158, 206, { name: 'West Tip', r: 9 }),
  spot(92, 238, { name: 'Lantern Strand', r: 10 }),
  spot(50, 202, { name: 'Mesa Strand', r: 6 }),
];

// Loose rock objects: density is the chance at the centre, falling to 0 at r.
const BOULDER_FIELDS = [
  spot(-78, 163, { name: 'Longscar Fall', r: 4.5, density: 0.3 }), // under the escarpment, near the village
  spot(-34, 160, { name: 'Falls Rubble', r: 4, density: 0.3 }),
  spot(-8, 144, { name: 'Middle Rubble', r: 5, density: 0.3 }),
  spot(30, 143, { name: 'Eastern Rubble', r: 5, density: 0.3 }),
  spot(76, 219, { name: 'Mesa Fall', r: 5, density: 0.35 }),
  spot(98, 209, { name: 'Cape Stones', r: 4.5, density: 0.35 }),
  spot(-24, 108, { name: 'Greyspine Scree', r: 6, density: 0.3 }),
  spot(40, 116, { name: 'Greyspine Tail', r: 6, density: 0.3 }),
  spot(-128, 186, { name: 'Bight Stones', r: 5, density: 0.25 }),
];
const ROCK_NEAR_CLIFF = 0.22;
const SCATTER_ROCKS = 0.004; // lone stones anywhere else

// Things worth finding, drawn by src/scenery/. r: tiles kept clear of trees and rocks; foot: half the
// side of the square nobody builds on (KEPT), or -1 for none.
const LANDMARKS = [
  spot(3, 153, { kind: 'oldtree', r: 4, foot: 1 }),
  spot(26, 152, { kind: 'stones', r: 4, foot: 2 }),
  spot(48, 158, { kind: 'spring', r: 3, foot: 1 }),
  spot(-10, 184, { kind: 'shrine', r: 3, foot: 1 }),
  spot(12, 179, { kind: 'wreck', r: 3, foot: 1 }),
  // Rocks standing in the bay.
  spot(-33, 203, { kind: 'stack', variant: 0, r: 0, foot: -1 }),
  spot(-30, 205, { kind: 'stack', variant: 1, r: 0, foot: -1 }),
  spot(-34, 207, { kind: 'stack', variant: 2, r: 0, foot: -1 }),
  spot(26, 203, { kind: 'stack', variant: 1, r: 0, foot: -1 }),
  spot(30, 205, { kind: 'stack', variant: 0, r: 0, foot: -1 }),
  spot(34, 210, { kind: 'stack', variant: 2, r: 0, foot: -1 }),
  spot(-6, 216, { kind: 'stack', variant: 2, r: 0, foot: -1 }),
  // Where animals graze and swim: n of them within r tiles.
  spot(-28, 166, { kind: 'sheep', n: 6, r: 4, foot: -1 }),
  spot(-10, 157, { kind: 'sheep', n: 7, r: 6, foot: -1 }),
  spot(-112, 196, { kind: 'sheep', n: 9, r: 8, foot: -1 }),
  spot(-78, 200, { kind: 'sheep', n: 5, r: 5, foot: -1 }),
  spot(-53, 154, { kind: 'goats', n: 3, r: 3, foot: -1 }),
  spot(112, 190, { kind: 'goats', n: 6, r: 7, foot: -1 }),
  spot(84, 176, { kind: 'goats', n: 3, r: 4, foot: -1 }),
  spot(-44, 174, { kind: 'ducks', n: 5, r: 3, foot: -1 }),
  spot(-57, 143, { kind: 'ducks', n: 5, r: 4, foot: -1 }),
];

// Trees and rocks sit up to this far off their tile centre so the iso view
// does not show them on a grid. Below 0.5, so each stays on its own tile.
const JITTER = 0.3;

/**
 * What a definition holds. Places are tiles; at(), spot() and path() turn screen terms into them.
 *   village { x, y, r, floor }, temple { x, y, top }, rival, rivalTemple, creatureStart, view
 *   outline   the shore; or outlines, a list of shores for an island in several pieces
 *   mesas, ramps, hills, ridge; cones: rock hills { x, y, r, top, crater } with a hollow top
 *   lake, falls, riverUp, riverDown, bridge: fresh water, all or none
 *   road      polylines (a list of them) kept walkable. causeway: they cross the sea on bridges
 *   forests, patches, beaches, boulders, landmarks
 *   salt      moves every roll of the dice; rough: how far the shore wanders
 *   trees, rocks: at least this many of each on the island
 */
export const HOME = {
  village: VILLAGE, temple: TEMPLE, rival: RIVAL, rivalTemple: RIVAL_TEMPLE, creatureStart: CREATURE_START, view: VIEW,
  outline: OUTLINE, mesas: MESAS, ramps: RAMPS, hills: HILLS, ridge: RIDGE,
  lake: LAKE, falls: FALLS, riverUp: RIVER_UP, riverDown: RIVER_DOWN, bridge: BRIDGE,
  road: [ROAD], forests: FORESTS, patches: PATCHES, beaches: WIDE_BEACHES, boulders: BOULDER_FIELDS, landmarks: LANDMARKS,
};

const MIN_TREES = 210 * SCALE * SCALE;
const MIN_TREES_NEAR = 18; // per village, within NEAR_R (check needs 15)
const NEAR_R = 12;
const MIN_ROCKS = 24 * SCALE * SCALE; // check needs 20 per 64 x 64 of map

// ---------------------------------------------------------------------------
// Deterministic helpers
// ---------------------------------------------------------------------------

const SALT_COAST = 11;
const SALT_RIDGE = 37;
const SALT_JIT_X = 59;
const SALT_JIT_Y = 61;
const SALT_TREE = 67;
const SALT_KIND = 71;
const SALT_ROCK = 83;
const SALT_SIZE = 97;
const SALT_MESA = 103;
const SALT_HILL = 107;
const SALT_EDGE = 109;

// Integer hash of (x, y, salt) -> [0, 1).
function hash2(x, y, salt) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Smooth value noise in [-1, 1] on a lattice of `cell` tiles.
function valueNoise(x, y, cell, salt) {
  const fx0 = x / cell;
  const fy0 = y / cell;
  const gx = Math.floor(fx0);
  const gy = Math.floor(fy0);
  const fx = fx0 - gx;
  const fy = fy0 - gy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(gx, gy, salt);
  const b = hash2(gx + 1, gy, salt);
  const c = hash2(gx, gy + 1, salt);
  const d = hash2(gx + 1, gy + 1, salt);
  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return (top + (bot - top) * sy) * 2 - 1;
}

// Smooth bump: 1 at the centre, 0 at radius r and beyond.
function bump(x, y, cx, cy, r) {
  const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
  if (d2 >= r * r) return 0;
  const t = 1 - d2 / (r * r);
  return t * t;
}

// Nearest point on a polyline of [x, y, ...extra] points. Returns the distance and the extras
// linearly interpolated along the nearest segment.
function nearestOnPolyline(x, y, pts) {
  let best = Infinity;
  let bi = 0;
  let bt = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0];
    const ay = pts[i][1];
    const dx = pts[i + 1][0] - ax;
    const dy = pts[i + 1][1] - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + dx * t - x;
    const py = ay + dy * t - y;
    const d2 = px * px + py * py;
    if (d2 < best) {
      best = d2;
      bi = i;
      bt = t;
    }
  }
  const p = pts[bi];
  const q = pts[bi + 1];
  const extra = [];
  for (let k = 2; k < p.length; k++) extra.push(p[k] + (q[k] - p[k]) * bt);
  return { d: Math.sqrt(best), extra };
}

/** Even-odd test: is (x, y) inside the polygon? */
function inPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** Is (x, y) in the band of [x, y, half-width] points? */
function inBand(x, y, pts) {
  const n = nearestOnPolyline(x, y, pts);
  return n.d <= n.extra[0];
}

/** How deep in wood or patch f tile (x, y) lies: 1 at its middle, 0 at its edge, which wanders. */
function within(x, y, f, salt = 0) {
  const d2 = dist2(x, y, f);
  if (d2 > 4 * f.r * f.r) return -1;
  return 1 - (d2 / (f.r * f.r)) * (1 + 0.75 * valueNoise(x, y, 6, SALT_EDGE + salt)) + 0.3 * valueNoise(x, y, 5, SALT_EDGE + 1 + salt);
}

function dist2(x, y, s) {
  return (x - s.x) * (x - s.x) + (y - s.y) * (y - s.y);
}

function inCircle(x, y, s, extra = 0) {
  const r = s.r + extra;
  return dist2(x, y, s) <= r * r;
}

function cheb(x, y, s) {
  return Math.max(Math.abs(x - s.x), Math.abs(y - s.y));
}

const landmarkTile = (m) => ({ x: Math.floor(m.x), y: Math.floor(m.y) });

// Placed position of an object on tile (x, y): tile centre plus a hashed offset
// in [-JITTER, JITTER) on each axis.
function objectPos(x, y, salt) {
  return {
    px: x + 0.5 + (hash2(x, y, SALT_JIT_X + salt) * 2 - 1) * JITTER,
    py: y + 0.5 + (hash2(x, y, SALT_JIT_Y + salt) * 2 - 1) * JITTER,
  };
}

const DX4 = [1, -1, 0, 0];
const DY4 = [0, 0, 1, -1];

function isBorder(x, y) {
  return Math.min(x, y, W - 1 - x, H - 1 - y) <= BORDER;
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** The map of the island that `def` describes (HOME when left out), in world.loadMap's format. Throws when
 * the data contradicts itself. */
export function buildIsland(def = HOME) {
  const { village: VILLAGE, temple: TEMPLE, rival: RIVAL, rivalTemple: RIVAL_TEMPLE, creatureStart: CREATURE_START, view: VIEW } = def;
  const { mesas: MESAS = [], ramps: RAMPS = [], hills: HILLS = [], ridge: RIDGE = null, cones: CONES = [] } = def;
  const { lake: LAKE = null, falls: FALLS = null, riverUp: RIVER_UP = null, riverDown: RIVER_DOWN = null, bridge: BRIDGE = null } = def;
  const { road: ROADS, forests: FORESTS, patches: PATCHES = [], beaches: WIDE_BEACHES = [], boulders: BOULDER_FIELDS = [], landmarks: LANDMARKS = [] } = def;
  const OUTLINES = def.outlines ?? [def.outline], SALT = def.salt ?? 0, ROUGH = def.rough ?? 1, WANT_TREES = def.trees ?? MIN_TREES, WANT_ROCKS = def.rocks ?? MIN_ROCKS;
  const hash2S = (x, y, salt) => hash2(x, y, salt + SALT), valueNoiseS = (x, y, cell, salt) => valueNoise(x, y, cell, salt + SALT);
  const objectPosS = (x, y, salt) => objectPos(x, y, salt + SALT), withinS = (x, y, f) => within(x, y, f, SALT);
  const roadDist = (x, y) => { let d = Infinity; for (const r of ROADS) d = Math.min(d, nearestOnPolyline(x, y, r).d); return d; };
  const onWideBeach = (x, y) => WIDE_BEACHES.some((q) => dist2(x, y, q) <= q.r * q.r);
  const onLand = (x, y) => OUTLINES.some((o) => inPolygon(x, y, o));
  const idx = (x, y) => y * W + x;
  const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const each = (fn) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fn(x, y, idx(x, y)); };

  // 1. Fresh water: 1 = the lake and the river above the falls, 2 = the river below them.
  const fresh = new Uint8Array(N);
  if (FALLS) each((x, y, i) => {
    if (x >= FALLS.x0 - 3 && x <= FALLS.x1 + 3 && y > FALLS.y - 3 && y <= FALLS.y) { // straight into the lip
      if (x >= FALLS.x0 && x <= FALLS.x1) fresh[i] = 1;
      return;
    }
    if (y <= FALLS.y && (inBand(x, y, LAKE) || inBand(x, y, RIVER_UP))) fresh[i] = 1;
    else if (y > FALLS.y && (inBand(x, y, RIVER_DOWN) || (y <= FALLS.y + 2 && x >= FALLS.x0 && x <= FALLS.x1))) fresh[i] = 2;
  });

  // 2. Land mask from the outline, its edge roughened by moving the point that is tested. Both
  //    village plateaus and the road corridor always stay land; the river cuts through the road.
  const forced = new Uint8Array(N);
  const land = new Uint8Array(N);
  each((x, y, i) => {
    if (isBorder(x, y)) return;
    if (!fresh[i] && (inCircle(x, y, VILLAGE, 2) || inCircle(x, y, RIVAL, 3) || (!def.causeway && roadDist(x, y) <= 1.5))) forced[i] = 1;
    const wx = 3.2 * ROUGH * valueNoiseS(x, y, 11, SALT_COAST) + 1.1 * valueNoiseS(x, y, 4, SALT_COAST + 1);
    const wy = 3.2 * ROUGH * valueNoiseS(x, y, 11, SALT_COAST + 2) + 1.1 * valueNoiseS(x, y, 4, SALT_COAST + 3);
    if (forced[i] || (!fresh[i] && onLand(x + 0.5 + wx, y + 0.5 + wy))) land[i] = 1;
  });
  cleanLandMask(land, forced);

  // Chebyshev distance to any water, and to the sea alone (the river's banks are not a shore).
  const dW = chebyshevDistanceToWater(land);
  const dry = land.slice();
  for (let i = 0; i < N; i++) if (fresh[i]) dry[i] = 1;
  const dSea = chebyshevDistanceToWater(dry);
  const waterLevel = (i) => (fresh[i] === 1 ? TARN : SEA);

  // 3. Terraces: which one a tile stands on (0 = lowland), with a smoothed outline.
  const mesa = new Uint8Array(N);
  each((x, y, i) => {
    if (dSea[i] < 3) return;
    const wx = 1.8 * valueNoiseS(x, y, 10, SALT_MESA);
    const wy = 1.8 * valueNoiseS(x, y, 10, SALT_MESA + 1);
    MESAS.forEach((m, k) => { if (inPolygon(x + 0.5 + wx, y + 0.5 + wy, m.pts)) mesa[i] = k + 1; });
    if (inCircle(x, y, VILLAGE, 3) || cheb(x, y, TEMPLE) <= 3) mesa[i] = 0;
    if (FALLS && x >= FALLS.x0 - 2 && x <= FALLS.x1 + 2 && y > FALLS.y - 6 && y < FALLS.y + 5) mesa[i] = y <= FALLS.y ? 1 : 0;
    if (fresh[i]) mesa[i] = fresh[i] === 1 ? 1 : 0;
  });
  for (let pass = 0; pass < 8; pass++) {
    const was = mesa.slice();
    let changed = false;
    each((x, y, i) => {
      if (isBorder(x, y) || fresh[i] || (FALLS && cheb(x, y, { x: FALLS.x0 + 1, y: FALLS.y }) <= 4)) return;
      for (let k = 0; k < 4; k++) {
        const v = was[idx(x + DX4[k], y + DY4[k])];
        let n = 0;
        for (let q = 0; q < 4; q++) if (was[idx(x + DX4[q], y + DY4[q])] === v) n++;
        if (n >= 3 && v !== was[i]) { mesa[i] = v; changed = true; return; }
      }
    });
    if (!changed) break;
  }
  const ramp = new Uint8Array(N);
  each((x, y, i) => { if (RAMPS.some((r) => inCircle(x + 0.5, y + 0.5, r))) ramp[i] = 1; });
  // Edge tiles of a terrace whose edge looks toward the viewer or sideways, found from where the
  // terrace lies in the tiles around them.
  const front = new Uint8Array(N);
  each((x, y, i) => {
    if (!mesa[i] || x < 5 || y < 5 || x > W - 6 || y > H - 6) return;
    let gx = 0, gy = 0;
    for (let oy = -5; oy <= 5; oy++) for (let ox = -5; ox <= 5; ox++) if (mesa[idx(x + ox, y + oy)] !== mesa[i]) { gx += ox; gy += oy; }
    if (gx + gy > -0.5 * Math.sqrt(gx * gx + gy * gy)) front[i] = 1;
  });
  /** May the ground drop several steps between neighbours i and j? Only at a terrace's front; its back
   * slopes away, so hardly a walker is ever hidden behind a cliff. */
  const cliff = (i, j) => {
    if (mesa[i] === mesa[j] || (ramp[i] && ramp[j])) return false;
    return !!(front[i] || front[j]);
  };

  // 4. Rock: the ridge, kept 3+ tiles from water.
  const rock = new Uint8Array(N);
  const rockTarget = new Float64Array(N);
  each((x, y, i) => {
    if (!land[i] || dW[i] < 3) return;
    for (const c of CONES) { // ledges all the way up, and a hollow at the top
      const d = Math.sqrt(dist2(x + 0.5, y + 0.5, c)) + 1.1 * valueNoiseS(x, y, 5, SALT_RIDGE);
      if (d >= c.r) continue;
      rock[i] = 1;
      const out = Math.max(0, (d - (c.crater ?? 0)) / (c.r - (c.crater ?? 0))), steep = 1 - out; // gentle at the foot, steep under the top
      rockTarget[i] = d < (c.crater ?? 0) ? c.top - 4 : LOW + 1 + (c.top - LOW - 1) * steep * (0.35 + 0.65 * steep);
    }
    if (rock[i] || !RIDGE) return;
    const n = nearestOnPolyline(x, y, RIDGE);
    const jag = valueNoiseS(x, y, 5, SALT_RIDGE);
    const w = n.extra[0] + 1.2 * jag;
    if (n.d >= w) return;
    rock[i] = 1;
    // Broad ledges, not a spike: the crest falls two steps at a time toward the edge.
    rockTarget[i] = n.extra[1] - 2 * Math.floor((2.4 * n.d) / w + 0.4 * jag);
  });

  // 5. Walkable heights: flat terraces with gentle hills, then pins (village floors, temple top) and
  //    the water bound the result, and a lowering pass makes every step at most 1 except down a cliff.
  const target = new Float64Array(N);
  const pin = new Int16Array(N).fill(-1);
  each((x, y, i) => {
    if (!land[i] || rock[i]) return;
    let t = mesa[i] ? MESAS[mesa[i] - 1].level : LOW;
    for (const h of HILLS) t += h.amp * bump(x, y, h.x, h.y, h.r);
    t = Math.floor(t + 0.5 + 0.25 * valueNoiseS(x, y, 14, SALT_HILL));
    if (dSea[i] <= 3 && onWideBeach(x, y)) t = SEA + 1; // flat strand
    if (cheb(x, y, TEMPLE) <= 1) pin[i] = t = TEMPLE.top;
    if (inCircle(x, y, VILLAGE)) pin[i] = t = VILLAGE.floor;
    if (inCircle(x, y, RIVAL)) pin[i] = t = RIVAL.floor;
    target[i] = t;
  });
  smoothTargets();
  for (const s of [VILLAGE, RIVAL, TEMPLE]) {
    const i = idx(s.x, s.y);
    if (!land[i] || rock[i]) throw new Error(`island: authored site (${s.x},${s.y}) is not walkable land`);
  }

  const height = new Uint8Array(N);
  solveWalkableHeights(land, rock, pin, target, height);

  // Rock heights: authored ridge profile, always above every walkable neighbour.
  each((x, y, i) => {
    if (!rock[i]) return;
    let mx = SEA + 1;
    for (let k = 0; k < 4; k++) {
      const j = idx(x + DX4[k], y + DY4[k]);
      if (land[j] && !rock[j] && height[j] > mx) mx = height[j];
    }
    height[i] = Math.min(def.maxH ?? MAX_H, Math.max(mx + 1, Math.floor(rockTarget[i] + 0.5)));
  });

  // 6. Ground.
  const ground = new Uint8Array(N);
  each((x, y, i) => {
    if (!land[i]) {
      if ((BRIDGE && fresh[i] === 2 && x >= BRIDGE.x0 && x <= BRIDGE.x1) || (def.causeway && !isBorder(x, y) && roadDist(x, y) <= 0.75)) {
        ground[i] = G_BRIDGE;
        height[i] = SEA + 1;
        return;
      }
      const shallow = hasNeighbor8(land, x, y, 1);
      ground[i] = shallow ? G_SHALLOW : G_DEEP;
      height[i] = fresh[i] === 1 ? TARN : shallow ? SHALLOW_H : DEEP_H;
      return;
    }
    if (rock[i]) {
      ground[i] = G_ROCK;
      return;
    }
    if (dSea[i] === 1 || (dW[i] === 1 && dSea[i] <= 4 && height[i] === SEA + 1) || (dSea[i] <= 3 && height[i] === SEA + 1 && !mesa[i] && onWideBeach(x, y))) {
      ground[i] = G_SAND;
      return;
    }
    const square = dist2(x, y, VILLAGE) <= 3.3 * 3.3 || dist2(x, y, RIVAL) <= 3.3 * 3.3;
    ground[i] = square || roadDist(x, y) <= 0.85 ? G_DIRT : G_GRASS;
  });
  for (const m of LANDMARKS) {
    const c = landmarkTile(m);
    for (let y = c.y - m.foot; y <= c.y + m.foot; y++) for (let x = c.x - m.foot; x <= c.x + m.foot; x++) {
      if (!land[idx(x, y)]) throw new Error(`island: the ${m.kind} stands in the water`);
      ground[idx(x, y)] = G_KEPT;
    }
  }

  // 7. Trees and rock objects.
  const blocked = new Uint8Array(N); // tiles no object may use
  each((x, y, i) => {
    if (
      inCircle(x, y, VILLAGE, 1) ||
      inCircle(x, y, RIVAL, 1) ||
      cheb(x, y, TEMPLE) <= 2 ||
      cheb(x, y, RIVAL_TEMPLE) <= 1 ||
      cheb(x, y, CREATURE_START) <= 1 ||
      roadDist(x, y) <= 1.6 ||
      ground[i] >= G_BRIDGE ||
      LANDMARKS.some((m) => m.foot >= 0 && dist2(x + 0.5, y + 0.5, m) <= m.r * m.r) ||
      onLedge(x, y, i)
    ) {
      blocked[i] = 1;
    }
  });

  const occupied = new Uint8Array(N);
  const rocks = placeRocks(ground, rock, blocked, occupied, height);
  const cover = coverOf();
  const trees = placeTrees(ground, blocked, occupied, cover);

  return {
    w: W,
    h: H,
    seaLevel: SEA,
    height,
    ground,
    cover,
    trees,
    rocks,
    sites: {
      temple: { x: TEMPLE.x, y: TEMPLE.y },
      village: { x: VILLAGE.x, y: VILLAGE.y, r: VILLAGE.r },
      rival: { x: RIVAL.x, y: RIVAL.y, r: RIVAL.r },
      rivalTemple: { x: RIVAL_TEMPLE.x, y: RIVAL_TEMPLE.y },
      creatureStart: { x: CREATURE_START.x, y: CREATURE_START.y },
      ...(VIEW ? { view: { x: VIEW.x, y: VIEW.y } } : null),
    },
    landmarks: LANDMARKS.map((m) => { const c = landmarkTile(m); const { kind, variant, n, r } = m; return { kind, x: c.x + 0.5, y: c.y + 0.5, ...(variant === undefined ? null : { variant }), ...(n ? { n, r } : null) }; }),
  };

  // --- local helpers (closures over idx) ---

  function hasNeighbor8(mask, x, y, value) {
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox;
        const ny = y + oy;
        if (inMap(nx, ny) && mask[idx(nx, ny)] === value) return true;
      }
    }
    return false;
  }

  function hasRock4(mask, x, y) {
    for (let k = 0; k < 4; k++) {
      const nx = x + DX4[k];
      const ny = y + DY4[k];
      if (inMap(nx, ny) && mask[idx(nx, ny)]) return true;
    }
    return false;
  }

  /** Next to a drop of more than one step. Heights blend between tile centres, so anything standing off
   * the centre there would hang in the air or sink into the edge. */
  function onLedge(x, y, i) {
    if (!land[i]) return false;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const j = idx(x + ox, y + oy);
      if (Math.abs(height[i] - height[j]) > 1 && !rock[j]) return true;
    }
    return false;
  }

  /** Straightens the target heights: a tile that three neighbours on its terrace disagree with joins them. */
  function smoothTargets() {
    for (let pass = 0; pass < 6; pass++) {
      const was = target.slice();
      let changed = false;
      each((x, y, i) => {
        if (!land[i] || rock[i] || pin[i] >= 0) return;
        for (let k = 0; k < 4; k++) {
          const v = was[idx(x + DX4[k], y + DY4[k])];
          if (!v || v === was[i]) continue;
          let n = 0;
          for (let q = 0; q < 4; q++) {
            const j = idx(x + DX4[q], y + DY4[q]);
            if (land[j] && !rock[j] && mesa[j] === mesa[i] && was[j] === v) n++;
          }
          if (n >= 3) { target[i] = v; changed = true; return; }
        }
      });
      if (!changed) return;
    }
  }

  /** What grows where (COVER). */
  function coverOf() {
    const out = new Uint8Array(N);
    each((x, y, i) => {
      if (!land[i]) return;
      if (dW[i] <= 2 && dSea[i] > 4) { out[i] = COVER.LUSH; return; }
      for (const f of FORESTS) if (f.density * withinS(x, y, f) > 0.12) { out[i] = COVER.WOOD; return; }
      for (const p of PATCHES) if (withinS(x, y, p) > 0) { out[i] = p.cover; return; }
      if (height[i] >= HIGH + 1 || hasRock4(rock, x, y)) out[i] = COVER.HEATH;
    });
    return out;
  }

  function cleanLandMask(mask, keep) {
    // Smooth: drop land spits (<= 1 land 4-neighbour), fill 1-tile notches.
    for (let pass = 0; pass < 24; pass++) {
      let changed = false;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (isBorder(x, y)) continue;
          const i = idx(x, y);
          let n = 0;
          for (let k = 0; k < 4; k++) n += mask[idx(x + DX4[k], y + DY4[k])];
          if (mask[i] && !keep[i] && n <= 1) {
            mask[i] = 0;
            changed = true;
          } else if (!mask[i] && n >= 3) {
            mask[i] = 1;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
    // Fill lakes: water not 4-connected to the map edge becomes land.
    const seen = new Uint8Array(N);
    const queue = [];
    for (let i = 0; i < N; i++) {
      const x = i % W;
      const y = (i / W) | 0;
      if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && !mask[i]) {
        seen[i] = 1;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      const x = i % W;
      const y = (i / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + DX4[k];
        const ny = y + DY4[k];
        if (!inMap(nx, ny)) continue;
        const j = idx(nx, ny);
        if (!seen[j] && !mask[j]) {
          seen[j] = 1;
          queue.push(j);
        }
      }
    }
    for (let i = 0; i < N; i++) if (!mask[i] && !seen[i]) mask[i] = 1;
    // Keep only the largest 4-connected landmass.
    const comp = new Int32Array(N).fill(-1);
    const sizes = [];
    for (let s = 0; s < N; s++) {
      if (!mask[s] || comp[s] >= 0) continue;
      const id = sizes.length;
      const stack = [s];
      comp[s] = id;
      let size = 0;
      while (stack.length) {
        const i = stack.pop();
        size++;
        const x = i % W;
        const y = (i / W) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX4[k];
          const ny = y + DY4[k];
          if (!inMap(nx, ny)) continue;
          const j = idx(nx, ny);
          if (mask[j] && comp[j] < 0) {
            comp[j] = id;
            stack.push(j);
          }
        }
      }
      sizes.push(size);
    }
    let main = 0;
    for (let c = 1; c < sizes.length; c++) if (sizes[c] > sizes[main]) main = c;
    for (let i = 0; i < N; i++) {
      if (mask[i] && comp[i] !== main && !(OUTLINES.length > 1 && sizes[comp[i]] >= 60)) {
        if (keep[i]) throw new Error('island: a forced land tile is cut off from the main island');
        mask[i] = 0;
      }
    }
  }

  function chebyshevDistanceToWater(mask) {
    const d = new Int16Array(N).fill(-1);
    const queue = [];
    for (let i = 0; i < N; i++) {
      if (!mask[i]) {
        d[i] = 0;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      const x = i % W;
      const y = (i / W) | 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = x + ox;
          const ny = y + oy;
          if (!inMap(nx, ny)) continue;
          const j = idx(nx, ny);
          if (d[j] < 0) {
            d[j] = d[i] + 1;
            queue.push(j);
          }
        }
      }
    }
    return d;
  }

  // Heights for non-rock land. Graph = non-rock land tiles, 4-neighbours; water tiles border it at
  // their surface. Pairs across a cliff do not bound each other. U = water and pin upper bound,
  // L = pin lower bound; both change by at most 1 per step, so if L <= U everywhere the lowering pass
  // ends with pins exact, shores one step above their water and every step <= 1.
  function solveWalkableHeights(isLand, isRock, pins, tgt, out) {
    const walk = (i) => isLand[i] && !isRock[i];
    const U = new Int16Array(N);
    const L = new Int16Array(N);
    for (let i = 0; i < N; i++) {
      U[i] = !isLand[i] ? waterLevel(i) : pins[i] >= 0 ? pins[i] : 99;
      if (dSea[i] === 1) U[i] = SEA + 1; // the whole shore is low, corners too
      L[i] = pins[i] >= 0 ? pins[i] : SEA + 1;
    }
    relax((i, j) => {
      // upper bound flows from water and pins
      if (!walk(i) || !(walk(j) || !isLand[j]) || cliff(i, j)) return false;
      if (U[j] + 1 < U[i]) {
        U[i] = U[j] + 1;
        return true;
      }
      return false;
    });
    relax((i, j) => {
      if (!walk(i) || !walk(j) || cliff(i, j)) return false;
      if (L[j] - 1 > L[i]) {
        L[i] = L[j] - 1;
        return true;
      }
      return false;
    });
    for (let i = 0; i < N; i++) {
      if (!walk(i)) continue;
      if (L[i] > U[i]) {
        throw new Error(
          `island: height pins unsatisfiable at (${i % W},${(i / W) | 0}): needs >= ${L[i]}, water allows <= ${U[i]}`,
        );
      }
      out[i] = Math.max(L[i], Math.min(Math.floor(tgt[i] + 0.5), U[i], MAX_H));
    }
    for (let i = 0; i < N; i++) if (!isLand[i]) out[i] = waterLevel(i);
    relax((i, j) => {
      if (!walk(i) || !(walk(j) || !isLand[j]) || cliff(i, j)) return false;
      if (out[j] + 1 < out[i]) {
        out[i] = out[j] + 1;
        return true;
      }
      return false;
    });
    for (let i = 0; i < N; i++) {
      if (walk(i) && (out[i] < L[i] || out[i] > U[i])) throw new Error('island: height solve left its bounds');
    }
  }

  // Repeat forward and backward sweeps of fn(i, neighbour) until nothing changes.
  function relax(fn) {
    for (let pass = 0; pass < 512; pass++) {
      let changed = false;
      for (let s = 0; s < N * 2; s++) {
        const i = s < N ? s : 2 * N - 1 - s;
        const x = i % W;
        const y = (i / W) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX4[k];
          const ny = y + DY4[k];
          if (inMap(nx, ny) && fn(i, idx(nx, ny))) changed = true;
        }
      }
      if (!changed) return;
    }
    throw new Error('island: height relaxation did not converge');
  }

  function placeRocks(gr, isRock, block, occ, ht) {
    const out = [];
    const spare = [];
    each((x, y, i) => {
      const g = gr[i];
      if (block[i] || g < G_SAND || g >= G_ROCK) return;
      const { px, py } = objectPosS(x, y, 100);
      if (inCircle(px, py, VILLAGE) || inCircle(px, py, RIVAL)) return;
      const nearRock = hasRock4(isRock, x, y);
      let field = 0;
      for (const b of BOULDER_FIELDS) {
        const d = b.density * (1 - dist2(x, y, b) / (b.r * b.r));
        if (d > field) field = d;
      }
      const chance = nearRock ? ROCK_NEAR_CLIFF : Math.max(field, SCATTER_ROCKS);
      const roll = hash2S(x, y, SALT_ROCK);
      const s = hash2S(x, y, SALT_SIZE);
      const size = nearRock ? (s < 0.45 ? 3 : 2) : field > 0 ? (s < 0.2 ? 3 : s < 0.6 ? 2 : 1) : ht[i] >= HIGH ? (s < 0.5 ? 2 : 1) : 1;
      const cand = { x, y, px, py, size, score: (nearRock ? 1 : 0) + 4 * field + (1 - roll) };
      if (roll < chance) {
        out.push(cand);
        occ[i] = 1;
      } else {
        spare.push(cand);
      }
    });
    // Top up deterministically if the authored chances fall short: in the boulder fields and by the rock first.
    spare.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
    for (const c of spare) {
      if (out.length >= WANT_ROCKS) break;
      out.push(c);
      occ[idx(c.x, c.y)] = 1;
    }
    if (out.length < WANT_ROCKS) throw new Error(`island: only ${out.length} rock spots available`);
    out.sort((a, b) => a.y - b.y || a.x - b.x);
    return out.map((c) => ({ x: c.px, y: c.py, size: c.size }));
  }

  /** A species drawn from the shares in `mix` by a number u in [0, 1). */
  function speciesOf(mix, u) {
    let total = 0;
    for (const k in mix) total += mix[k];
    let left = u * total;
    for (const k in mix) if ((left -= mix[k]) < 0) return k;
    return 'broad';
  }

  function placeTrees(gr, block, occ, cov) {
    const picked = [];
    const spare = [];
    each((x, y, i) => {
      const g = gr[i];
      if (block[i] || occ[i] || (g !== G_GRASS && g !== G_DIRT)) return;
      const { px, py } = objectPosS(x, y, 0);
      if (inCircle(px, py, VILLAGE) || inCircle(px, py, RIVAL)) return;
      const u = hash2S(x, y, SALT_KIND);
      let density = SCATTER_TREES;
      let kind = LONE[cov[i]] ?? (u < 0.25 ? 'birch' : 'broad');
      if (cov[i] === COVER.LUSH) density = WILLOWS;
      if (cov[i] === COVER.GOLD) density = 0;
      for (const f of FORESTS) {
        const fall = Math.min(1, withinS(x, y, f));
        // Clumps with small clearings between them, thinning out at the edge.
        const d = f.density * fall * (0.75 + 0.5 * valueNoiseS(x, y, 4, SALT_TREE + 1));
        if (d > density) {
          density = d;
          kind = speciesOf(f.mix, u);
        }
      }
      if (g === G_DIRT) density = 0;
      const roll = hash2S(x, y, SALT_TREE);
      const cand = { x, y, px, py, kind, score: density - roll };
      if (roll < density) picked.push(cand);
      else if (density > SCATTER_TREES) spare.push(cand); // only woods are topped up, never open ground
    });
    spare.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
    const take = (want) => {
      for (const c of spare) {
        if (want(picked)) return;
        if (c.taken) continue;
        if (!c.ok || c.ok(c)) {
          c.taken = true;
          picked.push(c);
        }
      }
    };
    // Guarantee wood near both villages, then the island-wide total.
    for (const v of [VILLAGE, RIVAL]) {
      // Measured from the tree's placed (jittered) position, as the check does.
      const close = (c) => dist2(c.px, c.py, v) <= NEAR_R * NEAR_R;
      for (const c of spare) c.ok = close;
      take((p) => p.filter(close).length >= MIN_TREES_NEAR);
      if (picked.filter(close).length < MIN_TREES_NEAR) throw new Error('island: not enough tree spots near a village');
    }
    for (const c of spare) c.ok = null;
    take((p) => p.length >= WANT_TREES);
    if (picked.length < WANT_TREES) throw new Error(`island: only ${picked.length} tree spots available`);
    for (const c of picked) occ[idx(c.x, c.y)] = 1;
    picked.sort((a, b) => a.y - b.y || a.x - b.x);
    return picked.map((c) => ({ x: c.px, y: c.py, kind: c.kind }));
  }
}
