// The giant's one rule about harm. Everything it may touch goes through allows(verb, thing), both when
// it lists what it could do and again at each step of doing it (src/systems/creature.js), and every
// throw goes through landingOk(). Nothing it has learned and no need it feels enters here.
//
// - The player's villagers and buildings: never eaten, thrown, smashed (it may dance with them). Grain comes out of a player's
//   store only while the village keeps plenty (reserve()); a field is never eaten.
// - The rival village (villagers, buildings, what lies or grows on its land) is left alone, unless the
//   player sent the giant to a spot at that village (the order); then only things near that spot.
// - Owner is read at the moment of asking, so a village that has been won over is the player's at once.
// - Thrown things land on dry, walkable ground, clear of the player's town and people, and of the
//   rival's too without an order.
// Pure reads of the world: no DOM, no random draws.
import { CREATURE as T } from './tunables.js';
import { VILLAGE, oreIn } from '../village/config.js';
import { isWalkGround } from '../village/path.js';

export function createCare(world, { order }) {
  const owned = (e) => e.kind === 'villager' || e.kind === 'building';
  const theirs = (e) => e.owner === 'rival';
  /** Anything with an owner that is not the rival's counts as the player's. */
  const ours = (e) => owned(e) && !theirs(e);

  /** Tiles from (x, y) to building b's footprint, 0 inside it. */
  function edge(b, x, y) {
    const x0 = b.tx ?? b.x, y0 = b.ty ?? b.y;
    return Math.hypot(Math.max(x0 - x, 0, x - x0 - (b.fw ?? 0)), Math.max(y0 - y, 0, y - y0 - (b.fh ?? 0)));
  }
  /** True when (x, y) is on the town land of a village: `mine` picks the player's or the rival's. */
  function onLand(x, y, mine) {
    for (const b of world.query({ kind: 'building', x, y, r: VILLAGE.influenceR + 3 })) {
      if (ours(b) === mine && edge(b, x, y) <= (b.type === 'temple' ? VILLAGE.influenceR : T.townEdge)) return true;
    }
    return false;
  }

  /** The player's order covers this point: it sent the giant to the rival village, by here. */
  function ordered(x, y) {
    const o = order();
    return !!o?.atRival && Math.hypot(x - o.x, y - o.y) <= T.orderRadius;
  }

  const grain = () => world.query({ kind: 'building' })
    .reduce((s, b) => s + (b.type === 'store' && ours(b) && b.stage === 'done' && b.hp > 0 ? b.grain ?? 0 : 0), 0);
  /** Grain the player's village keeps for itself before the giant may eat any. */
  const reserve = () => VILLAGE.birthReserve + VILLAGE.birthCost +
    0.5 * VILLAGE.mealGrain * world.query({ kind: 'villager' }).reduce((n, v) => n + (ours(v) && v.hp > 0 ? 1 : 0), 0);

  function allows(verb, e) {
    if (!e) return false;
    if (ours(e)) {
      if (e.kind === 'villager') return verb === 'play';
      if (verb === 'eat') return e.type === 'store' && e.stage === 'done' && e.hp > 0 && e.grain >= T.grainBite && grain() - T.grainBite >= reserve();
      return verb === 'haul' || verb === 'water' || verb === 'build';
    }
    if (owned(e)) return ordered(e.x, e.y);
    // trees, rocks, wood: what lies on the rival's land is the rival's
    if (onLand(e.x, e.y, false) && !ordered(e.x, e.y)) return false;
    // no playing with things in the player's town, nor with ore it could use
    return verb !== 'throw' || (!onLand(e.x, e.y, true) && !(oreIn(e) >= 1));
  }

  /** May a thing thrown now come down at (x, y) after t seconds? */
  function landingOk(x, y, t) {
    const tile = world.tile(Math.floor(x), Math.floor(y));
    if (!tile || !isWalkGround(tile.ground) || onLand(x, y, true)) return false;
    if (onLand(x, y, false) && !ordered(x, y)) return false;
    // people may walk (or run) toward the spot while it is in the air
    const r = T.peopleClear + VILLAGE.walkSpeed * VILLAGE.fleeSpeed * t;
    return !world.query({ kind: 'villager', x, y, r }).some((v) => ours(v) || !ordered(v.x, v.y));
  }

  return { allows, landingOk, onLand, ours, edge, grain, reserve };
}
