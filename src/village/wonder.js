// The wonder: one enormous thing an island, and what it does once it stands. Part of the sim.
//
// Which one it is follows from who the player is when the first stone goes down (b.god): a kind god's
// tree with a temple in its crown, a cruel god's black spire with a fire on chains, or, for one the world
// has not made up its mind about, a tower that turns with the stars.
//
// Building. Unlike a house it rises from the first day, as high as what has been brought allows: people,
// the giant and the hand carry to it and hammer at it at the same time, and every tenth of the way shows
// (wonderRise). It is the last thing a builder with a house to finish turns to, but a good part of the
// town works on it (sim.js).
//
// Done. `wonder-done { buildingId, god, x, y }`: everybody who sees it stops, theirs across the bay too,
// which wins belief at once. Then it goes on for good: a kind one keeps the fields green and brings
// people from over the sea (boats.js), a cruel one halves the price of every cruel miracle
// (priceShare), the third gathers worship by itself.
import { KINDS, WONDER as C } from './config.js';

export const RISES = 10; // pictures it goes through on its way up
/** What the god is like, as three looks: the statues and the wonder show it. */
export const godLook = (a) => (a > 0.25 ? 'kind' : a < -0.25 ? 'cruel' : 'calm');
/** Share of its wood and ore a wonder has. */
export const fedShare = (b) => Math.min(1, (b.woodHave + b.oreHave) / (b.woodCost + b.oreCost || 1));
/** Seconds of work that can be put into it with what is there. */
export const workRoom = (b) => KINDS[b.type].buildTime * fedShare(b);
/** Which of its pictures a wonder going up shows, 0 to RISES - 1. */
export const wonderRise = (b) => Math.min(RISES - 1, Math.floor((RISES * b.progress) / KINDS.wonder.buildTime));

export function createWonders(game, S) {
  const { world, events } = game;
  let stareT = 0, turn = 0;

  const standing = () => world.query({ kind: 'building' }).find((b) => b.type === 'wonder' && b.stage === 'done' && b.hp > 0 && b.owner === 'player') ?? null;

  function crowd(b) {
    const cruel = b.god === 'cruel';
    for (const v of world.query({ kind: 'villager' })) {
      if (v.job === undefined || !(v.hp > 0) || v.dying > 0 || v.held || v.airborne || v.migrant) continue;
      const theirs = v.owner === 'rival', d = Math.hypot(v.x - b.x, v.y - b.y);
      if (v.inside) S.wake(v, 25);
      if (v.flee > 0) continue;
      const wait = Math.min(3, d * 0.035) + (v.id % 5) * 0.12;
      S.feel(v, b.x, b.y, theirs
        ? [['point', 1.6, 'wonder'], [cruel ? 'cower' : 'kneel', 5 + (v.id % 4) * 0.6, null], ['point', 1.5, null]]
        : cruel ? [['point', 1, 'wonder'], ['kneel', 4 + (v.id % 3), null], ['cheer', 1.4, null]] : [['point', 0.8, 'wonder'], ['cheer', 2, 'heart'], ['dance', 4 + (v.id % 4) * 0.7, v.id % 2 ? 'note' : 'spark']], wait);
    }
  }

  events.on('building-complete', ({ buildingId, kind } = {}) => {
    const b = S.ready() && kind === 'wonder' ? world.get(buildingId) : null;
    if (!b) return;
    crowd(b);
    events.emit('wonder-done', { buildingId: b.id, god: b.god, x: b.x, y: b.y });
    game.systems.alignment?.impress?.(C.belief, b.god === 'cruel' ? 'scare' : 'impress');
  });

  return {
    standing,
    /** Is the wonder of a `god` like this one standing? */
    of: (god) => standing()?.god === god,
    /** What share of its price a cruel or kind miracle costs now. */
    priceShare(kind) { return !kind && standing()?.god === 'cruel' ? C.cruelPrice : 1; },
    clear() { stareT = 0; turn = 0; },
    save: () => ({ stareT, turn }),
    load(s) { stareT = s?.stareT ?? 0; turn = s?.turn ?? 0; },
    /** Once a second. */
    update(dt) {
      const b = standing();
      if (!b) return;
      if (b.god === 'calm') game.state.power = Math.min(game.state.powerCap ?? 100, (game.state.power ?? 0) + C.calmPower * dt);
      // Theirs stop at their work and look over, now one, now another.
      if (game.state.won || (stareT -= dt) > 0) return;
      stareT = C.stare;
      turn++;
      const list = world.query({ kind: 'villager' }).filter((v) => v.owner === 'rival' && v.hp > 0 && !v.inside && !v.held && !v.migrant && !(v.flee > 0) && !v.react && !v.guest);
      for (let k = 0; k < Math.min(3, list.length); k++) S.feel(list[(turn * 7 + k * 5) % list.length], b.x, b.y, [['point', 1.4, 'wonder'], [b.god === 'cruel' ? 'cower' : 'kneel', 2.4, null]], k * 0.3);
    },
  };
}
