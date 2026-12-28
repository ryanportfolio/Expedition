// What damage does to a building and how a village gets over it.
//
// A standing building shows its hp in three conditions: whole, battered (holes in the roof, broken
// panes) and broken (a corner gone). src/art/painters/buildings.js draws them. A worse one is worth less
// to the town (town.js), so a blow is felt in its splendour until it is mended. People mend their own
// buildings by themselves, slowly, once things have been quiet for a while.
//
// A temple is stone and never falls by accident: every blow on the player's stops at templeMinHp, broken
// but standing, because without it worship would end. The other village's does fall. It lies in ruins for a
// time, then its builders raise it again on the same spot, scaffold and all, over a few minutes.
import { VILLAGE as T, KINDS } from './config.js';

export const RUIN = {
  battered: 0.8, broken: 0.5, // hp under which a building looks, and counts, as such
  worth: [1, 0.6, 0.25], // share of its splendour left, by condition
  quiet: 20, // seconds without a new blow before mending starts
  mend: 360, // seconds to mend from nothing to whole
  whole: 0.97, // hp at which a battered building is as good as new again: half a repair does not show
  temple: 35, // seconds a fallen temple lies there before they start on it
};

/** 0 whole, 1 battered, 2 broken. */
export const conditionOf = (b) => Math.max(b.worn ?? 0, !(b.hp < RUIN.battered) ? 0 : b.hp > RUIN.broken ? 1 : 2);
/** Share of its splendour a finished building still has. */
export const worthOf = (b) => RUIN.worth[conditionOf(b)];
/** The lowest hp a blow can leave stone building b with. */
export const floorOf = (b) => (b.type === 'temple' && b.owner === 'rival' ? 0 : T.templeMinHp);

/** One tick of building b's recovery. The sim calls it for each building before it looks for wrecks. */
export function tendDamage(b, dt) {
  if (b.hp <= 0) {
    // burnt out it stands as a black shell; struck down it is a heap
    if (b.stage !== 'wrecked') { b.ruin = b.burning > 0 && !b.blasted ? 'shell' : 'rubble'; b.fallen = 0; }
    else if (b.type === 'temple' && !(b.burning > 0) && (b.fallen += dt) >= RUIN.temple) {
      b.stage = 'building'; b.progress = 0; b.hp = 0.3; b.blasted = false;
    }
    return;
  }
  if (b.stage === 'building' && b.type === 'temple') { b.hp = Math.max(b.hp, 0.3 + 0.7 * Math.min(1, b.progress / KINDS.temple.buildTime)); return; }
  // It gets worse at a blow and better only when a repair is finished.
  b.worn = b.stage !== 'done' || b.hp >= RUIN.whole ? 0 : b.hp >= RUIN.battered ? Math.min(1, conditionOf(b)) : conditionOf(b);
  if (b.stage !== 'done' || b.hp >= 1) { b.hpWas = b.hp; return; }
  if (b.burning > 0 || b.hp < (b.hpWas ?? 1) - 1e-6) b.quiet = 0;
  else b.quiet = (b.quiet ?? 0) + dt;
  if (b.quiet >= RUIN.quiet) b.hp = Math.min(1, b.hp + dt / RUIN.mend);
  b.hpWas = b.hp;
}
