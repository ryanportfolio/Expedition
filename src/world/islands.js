// The islands of the voyage, in order. islandMap(n) gives the map of the n-th (0 is home).
import { buildIsland } from './island.js';

let last = null; // the map built last: a boot asks for the same one twice, and loadMap copies it

/** What is known of island `n` before it is seen: its name and how its coast looks from the sea. */
export function islandInfo(n = 0) {
  return { name: 'A new shore', coast: 'hills' };
}

/** The map of island `n`: the format world.loadMap takes. Callers must not edit it. */
export function islandMap(n = 0) {
  if (last?.island !== n) last = { ...buildIsland(), island: n };
  return last;
}
