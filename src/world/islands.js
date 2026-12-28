// The islands of the voyage, in order: home, the three of isles.js, and after them the same shapes again
// under other skies, each with its own shore, woods and colours, for as long as the player sails.
// islandMap(n) builds the n-th (0 is home); the same n is always the same island, so a save keeps only
// its number.
import { buildIsland, HOME } from './island.js';
import { WHITECAP, RED_ISLES, GRUMBLEPEAK } from './isles.js';

const FIRST = { ...HOME, name: 'Home', coast: 'hills' };
const AUTUMN = {
  grass: ['#33260f', '#523c16', '#735620', '#94742c', '#b0913d', '#c9ad56', '#e0cb80', '#f2e6b2'],
  foliage: ['#34110a', '#591d0e', '#823012', '#ad4a19', '#cf6a27', '#e58f3f', '#f2b768', '#fbdc9e'],
  moss: ['#231a0a', '#3b2d12', '#58451c', '#77602a', '#937a3c', '#ae9656', '#c9b47c', '#e2d3a8'],
  copper: ['#171a2b', '#272e49', '#3b466b', '#54628d', '#7282ab', '#96a5c6', '#bec9df', '#e4eaf4'],
};
const DUSKY = {
  grass: ['#1c2440', '#2a3b5a', '#3b5a70', '#527c80', '#74a08c', '#9fc09c', '#cadcb6', '#eef2d6'],
  foliage: ['#24123a', '#3b1f58', '#573376', '#774c92', '#986cab', '#b891c3', '#d6b8da', '#f0def0'],
  moss: ['#1b1a34', '#2d2f50', '#454b6c', '#606c86', '#7f8d9e', '#a0adb6', '#c2cbce', '#e3e8e4'],
  copper: ['#3a1208', '#5c200e', '#853418', '#ad4e26', '#cd6f3c', '#e3965e', '#f1bd8b', '#fbe3c2'],
};
/** What the endless part of the voyage goes round and round, and the names it draws from. */
const ROUND = [{ ...FIRST, mood: AUTUMN, sky: 'leaves', nature: 'dryWind' }, WHITECAP, RED_ISLES, { ...FIRST, mood: DUSKY, sky: 'ash', nature: 'blizzard' }, GRUMBLEPEAK];
const NAMES = ['Rustwood', 'Second Helping', 'Elbow Island', 'Far Enough', 'Old Kettle', 'Biscuit Rock', 'The Long Way Round', 'Nearly There', 'Mistake Bay', 'Lord Knows Where'];
/** What waits for settlers: the bare bones of a town, with beds for most of them and food for a while. */
const LANDING = { grain: 700, wood: 700, layout: [['garden', 0], ['store', 4], ['house', 3.5], ['house', 3.5], ['house', 4], ['house', 4.5], ['house', 5], ['house', 5.5], ['field', 7], ['field', 7], ['mine', 10]] };
const AUTHORED = [FIRST, WHITECAP, RED_ISLES, GRUMBLEPEAK];

/** The definition of island n, without its map. `tries` moves the dice when a shore came out impossible. */
function define(n, tries = 0) {
  if (n < AUTHORED.length) return AUTHORED[n];
  const k = n - AUTHORED.length, base = ROUND[k % ROUND.length], pop = Math.min(50, 34 + 2 * k), rich = GRUMBLEPEAK.start.rival;
  return {
    ...base, name: k < NAMES.length ? NAMES[k] : `${NAMES[k % NAMES.length]} ${Math.floor(k / NAMES.length) + 1}`,
    salt: (base.salt ?? 0) + 7919 * (n + 1) + 104729 * tries, rough: Math.max(0.35, (base.rough ?? 1) * (tries < 6 ? 1.15 : 0.6)),
    // Some of the wild woods are gone and others thicker; those by the villages stay.
    forests: base.forests.map((f, i) => (i < 7 ? f : { ...f, r: f.r * (0.75 + 0.12 * ((i * 7 + n * 5) % 5)) })),
    trees: Math.min(base.trees ?? 1300, 1300), rocks: 200,
    start: { rival: { ...rich, pop, wood: rich.wood + 60 * k, grain: rich.grain + 60 * k } },
  };
}

/** What is known of island `n` before it is seen: its name and how its coast looks from the sea. */
export function islandInfo(n = 0) {
  const { name, coast } = define(n);
  return { name, coast };
}

let last = null; // the map built last: a boot asks for the same one twice, and loadMap copies it

/** The map of island `n`: the format world.loadMap takes. Callers must not edit it. */
export function islandMap(n = 0) {
  if (last?.island === n) return last;
  for (let tries = 0; ; tries++) {
    const def = define(n, tries);
    try {
      const { name, sky = null, nature = null, mood = null, flora = null, start = null } = def;
      return (last = { ...buildIsland(def), island: n, name, sky, nature, mood, flora, start: n ? { player: LANDING, ...start } : start });
    } catch (err) {
      if (n < AUTHORED.length || tries > 14) throw err; // a shore the dice made impossible: throw them again
    }
  }
}
