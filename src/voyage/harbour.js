// Where the player's village meets the sea: a jetty running out along +x from the beach, with open water
// in front of it. The jetty is drawn by src/scenery/wild.js; the ship lies beside it (ship.js).
import { GROUND } from '../terrain/cache.js';

/** Middle of the ship at its berth and the end of the jetty, in tiles from the harbour's beach tile. */
export const BERTH = { x: 5.9, y: 2.5 }, JETTY = { x: 0.7, y: 0.35, long: 3 };
const kept = new WeakMap(); // ground array -> what was found on it

/** The beach tile { x, y } the jetty starts from, or null: the nearest to the village with five tiles of
 * open water before it and room beside. */
export function findHarbour(world) {
  const { ground, w } = world, v = world.sites?.village;
  if (!v) return null;
  if (kept.has(ground)) return kept.get(ground);
  let best = null, roomy = null; // roomy: with water under the whole ship as well
  for (let y = v.y - 1; y <= v.y + 9; y++) for (let x = v.x; x < v.x + 24; x++) {
    if (ground[y * w + x] !== GROUND.SAND || ground[y * w + x + 1] > GROUND.SHALLOW) continue;
    let open = true;
    for (let k = 1; k <= 5; k++) for (let q = -1; q <= 2; q++) if (k > 1 || q === 0) open &&= ground[(y + q) * w + x + k] <= GROUND.SHALLOW;
    const near = (o) => !o || x + Math.abs(y - v.y) < o.x + Math.abs(o.y - v.y);
    let afloat = open;
    for (let k = 2; k <= 16 && afloat; k++) for (let q = 1; q <= 3; q++) afloat &&= ground[(y + q) * w + x + k] <= GROUND.SHALLOW;
    if (afloat && near(roomy)) roomy = { x, y };
    if (open && (!best || x + Math.abs(y - v.y) < best.x + Math.abs(best.y - v.y))) best = { x, y };
    break;
  }
  kept.set(ground, roomy ?? best);
  return roomy ?? best;
}
