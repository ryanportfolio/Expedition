// Trims: the small things a player sets about the town by hand, for nothing. Paths are laid into the ground
// (streets.js paves the tile); a tree is a tree of the island; flowers, benches, lamps and hedges, and the
// odd things a trader leaves (ODD), are entities of kind 'decor'. The hand can pick those up and set them
// down somewhere else. People sit on the benches, and a lamp lights the ground round it at night.
//
// Set down at once: nobody builds them. Setting a path on a path takes it up again.
import { KINDS } from './config.js';

/** Things from over the sea, in the order they come. */
export const ODD = ['odd-head', 'odd-palm', 'odd-bell', 'odd-shell', 'odd-tub', 'odd-globe', 'odd-cheese', 'odd-goose'];
export const isTrim = (kind) => KINDS[kind]?.tab === 'trim';
/** The most hand-set things that still add to a town's beauty: after that they are only pretty. */
export const COUNTED = 40;

export function createTrims(game, S) {
  const { world, events } = game;

  const at = (x, y) => world.query({ kind: 'decor', x: x + 0.5, y: y + 0.5, r: 0.8 }).filter((e) => Math.floor(e.x) === x && Math.floor(e.y) === y && !e.held);

  /** { ok, reason } for a trim of `type` on tile (x, y). */
  function validate(type, x, y) {
    if (!world.inBounds(x, y)) return { ok: false, reason: 'outside the map' };
    const g = world.ground[y * world.w + x];
    if (g <= 1) return { ok: false, reason: 'water' };
    if (g === 5) return { ok: false, reason: 'bare rock' };
    if (g > 5) return { ok: false, reason: 'not buildable ground' };
    if (!S.inRange('player', x + 0.5, y + 0.5)) return { ok: false, reason: 'out of range (outside the village influence)' };
    if (S.buildingOn(x, y)) return { ok: false, reason: 'overlaps a building' };
    const here = (e) => Math.floor(e.x) === x && Math.floor(e.y) === y && !e.held;
    if (world.query({ kind: 'rock', x: x + 0.5, y: y + 0.5, r: 1 }).some(here)) return { ok: false, reason: 'a rock is in the way' };
    if (type !== 'path' && world.query({ kind: 'tree', x: x + 0.5, y: y + 0.5, r: 1 }).some(here)) return { ok: false, reason: 'trees are in the way' };
    if (type !== 'path' && at(x, y).length) return { ok: false, reason: 'overlaps a building' };
    return { ok: true, reason: null, ox: x, oy: y };
  }

  function put(type, x, y) {
    const n = world.query({ kind: 'decor' }).length;
    return world.spawn('decor', {
      x, y, z: world.heightAt(x, y), vx: 0, vy: 0, vz: 0, type, look: n % 3, casts: type !== 'flowers', grabbable: true, flammable: false, burning: 0, madeBy: 'village',
    });
  }

  return {
    validate, put, at,
    /** Sets one down on tile (x, y). Returns its id (0 for a path, which is ground). */
    place(type, x, y) {
      events.emit('trim', { type, x: x + 0.5, y: y + 0.5 });
      if (type === 'path') { S.streets.pave(y * world.w + x); S.relay(); return 0; }
      if (type === 'tree') { const t = S.plantSapling(x + 0.5, y + 0.5, ['broad', 'pine', 'blossom'][(x * 7 + y * 3) % 3]); t.growth = 0.55; return t.id; }
      return put(type, x + 0.5, y + 0.5).id;
    },
    /** Clears tiles a building goes up on. */
    clear(ox, oy, fw, fh) {
      for (const e of world.query({ kind: 'decor' })) if (!e.held && e.x >= ox && e.x < ox + fw && e.y >= oy && e.y < oy + fh) world.remove(e.id);
    },
    count: () => world.query({ kind: 'decor' }).length,
    /** Lit lamps, as the light pass takes them. */
    lamps: () => world.query({ kind: 'decor' }).filter((e) => e.type === 'lamp' && !e.held).map((e) => ({ x: e.x, y: e.y, z: e.z, h: 14 })),
  };
}
