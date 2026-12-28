// The islands after home, as data for buildIsland (island.js says what a definition holds). Besides its
// shape each has:
//   name, coast   what it is called, and its outline from the sea (src/voyage/crossing.js)
//   mood          colours that take the place of a palette ramp's (src/art/lut.js): the ground, the woods
//                 and the look of the other village
//   flora         small plants by cover, where they differ from home (src/scenery/wild.js)
//   sky           what drifts through its air: 'snow', 'dust' or 'ash' (src/voyage/weather.js)
//   nature        the thing that happens there now and then (src/voyage/nature.js)
//   start         how the other village begins (village setup): bigger and finer from island to island
import { COVER, HIGH, LOW, near } from './island.js';

const { MEADOW, WOOD, DRY, FLOWERS, LUSH, GOLD, HEATH } = COVER;

// Twelve points round the unit circle, literal so that every engine builds the same bytes.
const DIRS = [[1, 0], [0.866, 0.5], [0.5, 0.866], [0, 1], [-0.5, 0.866], [-0.866, 0.5], [-1, 0], [-0.866, -0.5], [-0.5, -0.866], [0, -1], [0.5, -0.866], [0.866, -0.5]];
/** A round-ish shore about (x, y): the distance to it in each of the twelve directions, from +x toward +y. */
const blob = (x, y, r) => DIRS.map(([dx, dy], i) => { const k = Array.isArray(r) ? r[i] : r; return [x + dx * k, y + dy * k]; });
const wood = (x, y, r, density, mix, name) => ({ x, y, r, density, mix, name });
const place = (kind, x, y, r, foot, rest) => ({ kind, x, y, r, foot, ...rest });
const herd = (kind, x, y, n, r) => ({ kind, x, y, n, r, foot: -1 });

// ---- Whitecap: snow, black pines, a fjord and hot springs -----------------------------------------
const W1 = { x: 86, y: 128, r: 6, floor: LOW }, W2 = { x: 96, y: 36, r: 7, floor: HIGH };
const D = (d, s) => [(s + d) / 2, (s - d) / 2];
export const WHITECAP = {
  name: 'Whitecap', coast: 'peaks', sky: 'snow', nature: 'blizzard', salt: 1000, maxH: 24,
  village: W1, temple: { x: W1.x - 7, y: W1.y - 6, top: LOW + 2 }, creatureStart: { x: W1.x + 5, y: W1.y + 6 }, view: { x: W1.x - 1, y: W1.y - 4 },
  rival: W2, rivalTemple: { x: W2.x + 2, y: W2.y - 2 },
  outline: [[-146, 192], [-134, 162], [-110, 144], [-94, 124], [-70, 104], [-40, 88], [-8, 72], [20, 60], [44, 74], [74, 104], [94, 122], [114, 142], [130, 168], [128, 190], [134, 212], [118, 236], [96, 256], [72, 270], [50, 264], [40, 248],
    [30, 226], [20, 208], [4, 196], [-10, 194], [-21, 200], [-27, 214], [-28, 232], [-31, 252], [-30, 270], [-42, 286], [-58, 292], [-76, 280], [-94, 262], [-116, 238], [-138, 214]].map(([d, s]) => D(d, s)),
  mesas: [
    { name: 'The Shelf', level: HIGH, pts: [[80, 32], [84, 26], [106, 26], [112, 31], [112, 47], [107, 52], [86, 52], [80, 46]] },
    { name: 'Long Step', level: HIGH, pts: [[-126, 200], [-116, 178], [-96, 164], [-78, 168], [-72, 184], [-80, 198], [-98, 210], [-114, 216]].map(([d, s]) => D(d, s)) },
  ],
  ramps: [{ name: 'Sledge Run', x: 88, y: 53, r: 6 }, { name: 'Goat Steps', x: D(-76, 196)[0], y: D(-76, 196)[1], r: 6 }],
  hills: [{ x: D(96, 214)[0], y: D(96, 214)[1], r: 16, amp: 2.6 }, { x: D(-80, 254)[0], y: D(-80, 254)[1], r: 12, amp: 2.4 }, { x: D(6, 172)[0], y: D(6, 172)[1], r: 10, amp: 1.8 }],
  cones: [{ x: D(-24, 118)[0], y: D(-24, 118)[1], r: 14, top: 23 }, { x: D(-56, 132)[0], y: D(-56, 132)[1], r: 11, top: 18 }, { x: D(6, 104)[0], y: D(6, 104)[1], r: 10, top: 16 }, { x: D(112, 150)[0], y: D(112, 150)[1], r: 9, top: 14 }],
  road: [[[86, 128], D(-44, 200), D(-44, 184), D(-28, 172), D(-2, 164), D(18, 156), [88, 62], [88, 48], [96, 36]]],
  forests: [
    wood(W1.x - 13, W1.y + 2, 6, 0.9, { pine: 6, birch: 1 }, 'Lee Pines'), wood(W1.x - 6, W1.y + 12, 5.5, 0.85, { pine: 5, birch: 2 }, 'Lower Pines'), wood(W1.x + 1, W1.y - 12, 4.6, 0.8, { pine: 4, birch: 1 }, 'Stair Pines'),
    wood(W2.x - 11, W2.y + 2, 4.6, 0.85, { pine: 1 }, 'Shelf Pines'), wood(W2.x + 3, W2.y + 12, 5, 0.85, { pine: 5, birch: 1 }, 'Shelf Foot'), wood(W2.x + 11, W2.y - 3, 4, 0.8, { pine: 1 }, 'East Shelf'),
    ...[[-104, 246, 12], [-60, 274, 8], [-120, 214, 9], [-100, 186, 9], [-88, 150, 10], [-60, 162, 8], [-30, 148, 8], [28, 134, 9], [56, 178, 9], [92, 176, 11], [116, 200, 10], [84, 232, 10], [66, 256, 8], [96, 122, 9], [30, 196, 6], [-12, 180, 5.5], [-54, 252, 7]].map(([d, s, r]) => wood(...D(d, s), r, 0.82, { pine: 7, birch: 1 })),
  ],
  patches: [{ x: D(56, 210)[0], y: D(56, 210)[1], r: 12, cover: HEATH }, { x: D(-70, 236)[0], y: D(-70, 236)[1], r: 9, cover: LUSH }],
  beaches: [{ x: W1.x + 12, y: W1.y + 3, r: 8 }, { x: D(-50, 284)[0], y: D(-50, 284)[1], r: 10 }],
  boulders: [{ x: D(-24, 138)[0], y: D(-24, 138)[1], r: 7, density: 0.35 }, { x: D(-56, 150)[0], y: D(-56, 150)[1], r: 6, density: 0.35 }, { x: D(96, 160)[0], y: D(96, 160)[1], r: 7, density: 0.35 }, { x: D(20, 118)[0], y: D(20, 118)[1], r: 6, density: 0.3 }, { x: D(76, 246)[0], y: D(76, 246)[1], r: 6, density: 0.3 }],
  landmarks: [
    place('spring', ...D(-70, 232), 3, 1), place('spring', ...D(-78, 240), 3, 1), place('spring', ...D(-64, 242), 3, 1), place('spring', ...D(2, 180), 3, 1),
    place('stones', ...D(92, 206), 4, 2), place('oldtree', ...D(-6, 156), 4, 1), place('shrine', ...D(44, 218), 3, 1), place('wreck', ...D(-42, 272), 3, 1),
    place('stack', ...D(6, 232), 0, -1, { variant: 0 }), place('stack', ...D(10, 236), 0, -1, { variant: 1 }), place('stack', ...D(0, 262), 0, -1, { variant: 2 }),
    herd('goats', ...D(-96, 194), 6, 6), herd('goats', ...D(56, 200), 5, 6), herd('sheep', ...D(-82, 250), 7, 6), herd('goats', ...D(100, 236), 4, 5),
  ],
  trees: 1500, rocks: 230,
  mood: {
    grass: ['#33466a', '#4a6188', '#6c89ad', '#9ab6cf', '#bdd2e2', '#d6e5ee', '#ebf4f8', '#fdffff'],
    foliage: ['#0c1d26', '#143038', '#1f4748', '#2f6159', '#4b7f72', '#7fa89c', '#b9d2cc', '#eef7f6'],
    moss: ['#1a2a3a', '#2f465a', '#4c687e', '#7290a4', '#96b0c0', '#b8ccd8', '#d6e3ea', '#f2f8fa'],
    sand: ['#3c4358', '#545e76', '#727e96', '#94a0b4', '#b2bccb', '#cdd5df', '#e3e9ee', '#f7fafb'],
    dirt: ['#2c2732', '#443c48', '#625764', '#837683', '#a2959f', '#bdb2b9', '#d5cdd1', '#ebe6e8'],
    rock: ['#1f2233', '#33384c', '#4c5268', '#6f778f', '#a3adc0', '#cad3df', '#e8eef4', '#fcfdfe'],
    water: ['#0c2c4e', '#134269', '#1f5c86', '#3179a2', '#4f99bb', '#82bdd2', '#badde6', '#f0fafb'],
    heart: ['#3a1a2a', '#5a2c42', '#7e4460', '#a0617f', '#bd829c', '#d3a4b8', '#e6c6d3', '#f6e6ec'],
    copper: ['#10172f', '#1b2848', '#2a3f68', '#3d5b8a', '#5a7ca9', '#829fc4', '#aec3dc', '#dbe6f1'],
    clay: ['#22120e', '#3a221a', '#573628', '#745039', '#8f6b4f', '#a98a6d', '#c5ac92', '#e2d2bf'],
  },
  flora: { [MEADOW]: { tuft: 0.04, bush: 0.006 }, [WOOD]: { fern: 0.05, bush: 0.03, log: 0.018 }, [HEATH]: { heather: 0.1, scrub: 0.05 }, [LUSH]: { reeds: 0.16, fern: 0.12, blooms: 0.05 } },
  start: { rival: { pop: 22, wood: 700, grain: 800, ore: 500, layout: [['store', 1.5], ['house', 4.5], ['house', 4.5], ['house', 4.5], ['house', 5], ['villa', 5.5], ['tavern', 5.5], ['garden', 5], ['statue', 4], ['field', 8], ['field', 8], ['mine', 10]] } },
};

// ---- The Red Isles: sandstone islands joined by long bridges ----------------------------------------
const R1 = { x: 62, y: 137, r: 6, floor: LOW }, R2 = { x: 124, y: 45, r: 7, floor: HIGH };
export const RED_ISLES = {
  name: 'The Red Isles', coast: 'mesas', sky: 'dust', nature: 'dryWind', salt: 2000, rough: 0.7, causeway: true,
  village: R1, temple: { x: R1.x - 7, y: R1.y - 6, top: LOW + 2 }, creatureStart: { x: R1.x + 5, y: R1.y + 6 }, view: { x: R1.x + 1, y: R1.y - 4 },
  rival: R2, rivalTemple: { x: R2.x + 2, y: R2.y - 2 },
  outlines: [
    blob(60, 138, [17, 25, 28, 27, 29, 31, 31, 30, 28, 25, 27, 26]), blob(82, 97, [15, 14, 13, 12, 13, 14, 15, 14, 13, 13, 14, 15]), blob(120, 98, [15, 16, 15, 14, 14, 14, 15, 15, 14, 14, 15, 16]),
    blob(125, 45, [30, 29, 27, 25, 27, 30, 32, 30, 29, 27, 29, 31]), blob(38, 88, [14, 13, 13, 14, 15, 15, 14, 14, 15, 16, 15, 14]), blob(165, 100, [13, 14, 16, 17, 15, 13, 13, 12, 13, 14, 14, 13]), blob(118, 146, [16, 15, 14, 13, 14, 16, 17, 15, 14, 14, 15, 16]),
  ],
  mesas: [
    { name: 'The Table', level: HIGH, pts: [[106, 34], [112, 27], [138, 27], [145, 33], [145, 54], [139, 61], [112, 61], [106, 55]] },
    { name: 'Red Step', level: HIGH, pts: [[42, 121], [52, 116], [70, 116], [74, 121], [69, 126], [60, 124], [48, 130], [42, 128]] },
    { name: 'The Anvil', level: HIGH, pts: [[111, 90], [118, 87], [128, 88], [131, 93], [128, 101], [118, 102], [111, 98]] },
    { name: 'Far Table', level: HIGH, pts: [[158, 94], [166, 91], [173, 96], [172, 108], [164, 112], [157, 106]] },
  ],
  ramps: [{ x: 120.5, y: 61, r: 6 }, { x: 72, y: 124, r: 5 }, { x: 117, y: 103, r: 5 }, { x: 157, y: 100, r: 5 }],
  hills: [{ x: 38, y: 86, r: 10, amp: 2.4 }, { x: 118, y: 146, r: 11, amp: 2.6 }, { x: 44, y: 150, r: 9, amp: 1.8 }],
  cones: [{ x: 82, y: 93, r: 5.5, top: 9 }, { x: 146, y: 46, r: 5, top: 11 }, { x: 40, y: 80, r: 5, top: 9 }],
  // Over the water each stretch runs along the tiles, so the planks lie straight.
  road: [
    [[62, 137], [76, 132], [80.5, 124], [80.5, 104], [88, 103.5], [118, 103.5], [120.5, 96], [120.5, 84], [120.5, 52], [124, 45]],
    [[62, 137], [50, 126], [44.5, 118], [44.5, 88], [38, 88]],
    [[120.5, 97], [128, 99.5], [152, 99.5], [164, 100]],
    [[118.5, 100], [118.5, 146]],
  ],
  forests: [
    wood(R1.x - 13, R1.y + 1, 5.5, 0.85, { olive: 4, broad: 1 }, 'Bowl Grove'), wood(R1.x - 8, R1.y + 12, 5, 0.85, { olive: 3, cypress: 1 }, 'Low Grove'), wood(R1.x + 3, R1.y + 13, 5, 0.85, { olive: 4, cypress: 2 }, 'Shore Grove'),
    wood(R2.x - 11, R2.y + 3, 4.6, 0.8, { cypress: 3, olive: 2 }, 'Table Cypresses'), wood(R2.x + 9, R2.y + 8, 4.6, 0.85, { cypress: 3, olive: 3 }, 'East Table'), wood(R2.x - 2, R2.y - 13, 4.6, 0.8, { olive: 3, cypress: 2 }, 'Back Table'),
    ...[[36, 98, 8], [30, 88, 7], [76, 104, 5], [90, 92, 6], [106, 106, 5], [130, 106, 6], [114, 152, 9], [124, 138, 8], [108, 142, 7], [168, 112, 7], [160, 88, 6], [36, 144, 9], [60, 160, 8], [98, 44, 7], [122, 22, 6], [150, 58, 6]].map(([x, y, r]) => wood(x, y, r, 0.72, { olive: 4, cypress: 2, gold: 1 })),
  ],
  patches: [{ x: 62, y: 137, r: 15, cover: MEADOW }, { x: 118, y: 146, r: 9, cover: GOLD }, { x: 38, y: 92, r: 7, cover: FLOWERS }, { x: 100, y: 92, r: 130, cover: DRY }],
  beaches: [{ x: R1.x + 15, y: R1.y + 3, r: 8 }, { x: 82, y: 108, r: 7 }, { x: 118, y: 158, r: 8 }, { x: 40, y: 164, r: 9 }, { x: 166, y: 116, r: 8 }],
  boulders: [{ x: 52, y: 131, r: 5, density: 0.25 }, { x: 112, y: 66, r: 6, density: 0.35 }, { x: 134, y: 66, r: 6, density: 0.35 }, { x: 118, y: 107, r: 5, density: 0.3 }, { x: 44, y: 78, r: 6, density: 0.35 }, { x: 160, y: 112, r: 5, density: 0.3 }],
  landmarks: [
    place('stones', 118, 150, 4, 2), place('shrine', 34, 94, 3, 1), place('wreck', 88, 99, 3, 1), place('spring', 167, 101, 3, 1), place('oldtree', 78, 98, 4, 1),
    place('stack', 96, 122, 0, -1, { variant: 0 }), place('stack', 99, 124, 0, -1, { variant: 1 }), place('stack', 100, 70, 0, -1, { variant: 0 }), place('stack', 146, 122, 0, -1, { variant: 2 }), place('stack', 62, 102, 0, -1, { variant: 1 }),
    herd('goats', 40, 100, 5, 5), herd('goats', 122, 106, 4, 4), herd('goats', 108, 50, 5, 5), herd('sheep', 44, 148, 7, 6), herd('goats', 120, 140, 5, 6),
  ],
  trees: 900, rocks: 210,
  mood: {
    grass: ['#3d2410', '#5f3c18', '#85591f', '#a7792c', '#c2983f', '#d8b459', '#e9cf82', '#f6e9b6'],
    foliage: ['#1d1f0c', '#303413', '#494c1c', '#666628', '#858238', '#a49f50', '#c3bd76', '#e0dba4'],
    sand: ['#5a2114', '#82351d', '#a84f2b', '#c76d3f', '#dc8e59', '#eaaf80', '#f4cda8', '#fce9d2'],
    dirt: ['#3a120c', '#5c2013', '#81321c', '#a34a2a', '#bd6840', '#d18a60', '#e2ad89', '#f1d2b8'],
    rock: ['#33100f', '#561f19', '#7b3324', '#9c4b32', '#b96a48', '#d08d67', '#e4b48f', '#f5dcc0'],
    moss: ['#2a1c0c', '#463114', '#66491f', '#86652e', '#a38342', '#bda05c', '#d6be80', '#ecdcac'],
    water: ['#0a4a63', '#0f6b80', '#168c99', '#27acae', '#52c6bf', '#8adcd0', '#bdeee2', '#ecfbf5'],
    copper: ['#101b3e', '#1a2e63', '#284889', '#3b68ad', '#5b8cca', '#87aedf', '#b5d0ee', '#e2eefa'],
    clay: ['#4a4038', '#6d6054', '#938473', '#b5a693', '#d1c4b0', '#e5dbc9', '#f2ebde', '#fdfaf3'],
  },
  flora: { [MEADOW]: { tuft: 0.08, scrub: 0.03, bush: 0.01, blooms: 0.01 }, [DRY]: { scrub: 0.1, tuft: 0.03 }, [WOOD]: { scrub: 0.08, bush: 0.03, log: 0.012 } },
  start: { rival: { pop: 27, wood: 900, grain: 1000, ore: 700, layout: [['store', 1.5], ['house', 4.5], ['house', 4.5], ['house', 4.5], ['house', 5], ['villa', 5], ['villa', 6], ['tavern', 5.5], ['garden', 5], ['statue', 4], ['shrine', 6], ['field', 8], ['field', 8], ['field', 9], ['mine', 10]] } },
};

// ---- Grumblepeak: black sand and jungle round a mountain that smokes --------------------------------
const G1 = { x: 60, y: 134, r: 6, floor: LOW }, G2 = { x: 140, y: 52, r: 7, floor: HIGH };
export const PEAK = { x: 94, y: 82, r: 21, top: 28, crater: 4.5 };
export const GRUMBLEPEAK = {
  name: 'Grumblepeak', coast: 'volcano', sky: 'ash', nature: 'eruption', salt: 3000, maxH: 28,
  village: G1, temple: { x: G1.x - 7, y: G1.y - 6, top: LOW + 2 }, creatureStart: { x: G1.x + 5, y: G1.y + 6 }, view: { x: G1.x + 1, y: G1.y - 5 },
  rival: G2, rivalTemple: { x: G2.x + 2, y: G2.y - 2 },
  outline: [[28, 116], [32, 92], [44, 68], [62, 48], [86, 34], [112, 22], [142, 22], [164, 36], [172, 60], [164, 86], [150, 106], [132, 120], [112, 124], [96, 121], [84, 119], [77, 125], [75, 135], [77, 146], [71, 157], [56, 163], [40, 155], [30, 136]],
  mesas: [
    { name: 'The Lookout', level: HIGH, pts: [[126, 40], [132, 36], [152, 36], [157, 42], [157, 61], [152, 66], [131, 66], [126, 60]] },
    { name: 'Cinder Bench', level: HIGH, pts: [[44, 104], [52, 98], [64, 104], [66, 112], [58, 117], [46, 116]] },
  ],
  ramps: [{ x: 136, y: 67, r: 6 }, { x: 65, y: 114, r: 5.5 }],
  hills: [{ x: 48, y: 148, r: 10, amp: 2 }, { x: 146, y: 88, r: 12, amp: 2.4 }, { x: 60, y: 66, r: 12, amp: 2.4 }],
  cones: [PEAK, { x: 124, y: 98, r: 7, top: 9 }, { x: 54, y: 78, r: 6, top: 9 }],
  road: [[[60, 134], [70, 122], [76, 115], [96, 114], [116, 112], [134, 98], [137, 82], [136, 62], [140, 52]]],
  forests: [
    wood(G1.x - 13, G1.y + 1, 6, 0.95, { broad: 6, willow: 1 }, 'Black Grove'), wood(G1.x - 6, G1.y + 13, 5.5, 0.9, { broad: 4, blossom: 1 }, 'Shore Jungle'), wood(G1.x + 5, G1.y + 13, 4.4, 0.85, { broad: 3, blossom: 2 }, 'Point Blossoms'),
    wood(G2.x - 11, G2.y - 3, 4.4, 0.85, { broad: 3, cypress: 2 }, 'Lookout Wood'), wood(G2.x + 10, G2.y + 5, 4.6, 0.85, { broad: 3, cypress: 2 }, 'East Lookout'), wood(G2.x + 1, G2.y - 14, 5, 0.85, { broad: 3, cypress: 1 }, 'Back Wood'),
    ...[[40, 128, 8], [36, 108, 8], [46, 88, 9], [62, 56, 9], [84, 44, 9], [110, 34, 10], [122, 58, 7], [160, 76, 9], [150, 98, 9], [128, 112, 7], [106, 118, 5.5], [84, 113, 5], [58, 152, 6], [56, 100, 6], [70, 66, 6], [118, 74, 6]].map(([x, y, r], i) => wood(x, y, r, 0.9, i % 4 === 3 ? { blossom: 2, broad: 3 } : { broad: 7, willow: 1 })),
  ],
  patches: [{ x: 60, y: 134, r: 13, cover: FLOWERS }, { x: 148, y: 88, r: 9, cover: FLOWERS }, { x: 94, y: 82, r: 36, cover: HEATH }],
  beaches: [{ x: G1.x + 14, y: G1.y + 2, r: 8 }, { x: 50, y: 160, r: 9 }, { x: 166, y: 48, r: 8 }, { x: 120, y: 122, r: 9 }],
  boulders: [{ x: 94, y: 111, r: 7, density: 0.4 }, { x: 122, y: 84, r: 7, density: 0.4 }, { x: 68, y: 92, r: 7, density: 0.4 }, { x: 88, y: 54, r: 7, density: 0.35 }, { x: 112, y: 58, r: 6, density: 0.35 }],
  landmarks: [
    place('crater', PEAK.x, PEAK.y, 5, -1), place('spring', 74, 108.5, 3, 1), place('spring', 117, 107, 3, 1), place('stones', 148, 88, 4, 2), place('shrine', 50, 144, 3, 1), place('wreck', 108, 122, 3, 1), place('oldtree', 48, 108, 4, 1),
    place('stack', 92, 140, 0, -1, { variant: 1 }), place('stack', 95, 142, 0, -1, { variant: 0 }), place('stack', 104, 150, 0, -1, { variant: 2 }),
    herd('goats', 146, 84, 5, 6), herd('sheep', 46, 150, 6, 5), herd('goats', 64, 72, 5, 6),
  ],
  trees: 1500, rocks: 260,
  mood: {
    grass: ['#0d2a1c', '#134026', '#1f5c2d', '#357c35', '#569a41', '#83b654', '#b4d077', '#dfe9ad'],
    foliage: ['#081c14', '#0d2f1e', '#15482a', '#226534', '#3b8540', '#66a44f', '#9bc26c', '#cfdf98'],
    sand: ['#0e0d15', '#1c1a25', '#2e2b38', '#42404e', '#5a5766', '#76727f', '#96929c', '#bab6bd'],
    dirt: ['#1c0f10', '#30191a', '#482826', '#613a35', '#7b5048', '#956a5f', '#b08a7d', '#cdb0a3'],
    rock: ['#100d17', '#1f1a28', '#322b3c', '#473f51', '#5f5668', '#7c7282', '#9f94a0', '#c7bcc4'],
    moss: ['#0f1d12', '#1c3119', '#2f4a22', '#48652e', '#66803e', '#889b58', '#adb67e', '#d2d3aa'],
    water: ['#07304a', '#0b4a62', '#13687c', '#1f8894', '#3fa7a6', '#74c4b8', '#aedfd0', '#e4f6ec'],
    copper: ['#1c0f2e', '#331b4d', '#4d2b6d', '#6c418e', '#8d60ab', '#af87c5', '#d0b3dc', '#ecdff1'],
    clay: ['#17121b', '#2a222e', '#413642', '#5a4d58', '#756671', '#92838b', '#b3a6aa', '#d6ccce'],
  },
  flora: { [MEADOW]: { fern: 0.06, tuft: 0.05, bush: 0.02, blooms: 0.02 }, [WOOD]: { fern: 0.2, bush: 0.07, shroom: 0.03, log: 0.012 }, [HEATH]: { scrub: 0.05, tuft: 0.02 } },
  start: { rival: { pop: 32, wood: 1100, grain: 1300, ore: 900, layout: [['store', 1.5], ['house', 4.5], ['house', 4.5], ['house', 4.5], ['house', 5], ['villa', 5], ['villa', 5.5], ['villa', 6.5], ['tavern', 5.5], ['garden', 5], ['garden', 6], ['statue', 4], ['statue', 5], ['shrine', 6], ['field', 8], ['field', 8], ['field', 9], ['mine', 10]] } },
};
