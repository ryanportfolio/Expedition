// Miracles system: rain, heal, bounty, fire, lightning and meteor, paid for with worship power (game.state.power).
//
// The player takes a miracle orb from its pedestal at the temple with the hand and casts by dropping
// or throwing it (src/miracles/orbs.js). What each miracle does to the world is in
// src/miracles/effects.js, the fire that fire and lightning start in src/miracles/fire.js, numbers in
// src/miracles/tuning.js. How it all looks is in src/miracles/show.js, with the pixelfx effects in fx.js.
// MIRACLE_LIST in tuning.js names every miracle with its cost, kindness and one-line description.
//
// Events out: `miracle-cast { miracle, x, y }`, `act { actor: 'player', verb: 'cast', target, weight,
// x, y, awe }` when it lands, `rain { x, y, r, dt }` each tick while raining, `heal { x, y, r, amount }`,
// `strike { x, y, r, power }` (a bolt, or a meteor with power 2), `meteor-impact { x, y, r }`,
// `bounty { x, y, r }` once everything has landed, `villager-saved { id, x, y }` when a heal brings
// back the dying, and `miracle-fizzle { miracle, x, y, cost, power }` when an orb lands
// without enough power (for UI and audio feedback).
//
// API: game.systems.miracles.cast(miracle, x, y, { free }) and .costs().
// update(dt) touches only game state; draw(ctx) pushes the orb glows into the draw list and paints the
// lightning flash over the view buffer (not when game.settings.effects is off or the system asks for
// reduced motion).
import { TUNING, MIRACLES, MIRACLE_LIST } from '../miracles/tuning.js';
import { createFire } from '../miracles/fire.js';
import { createEffects } from '../miracles/effects.js';
import { createOrbs } from '../miracles/orbs.js';
import { add } from '../miracles/paint.js';
import { createShow } from '../miracles/show.js';

const FLASH = { r: 190, g: 176, b: 220 }; // light added by a flash of strength 1

export function create(game) {
  game.state ??= {};
  const effects = createEffects(game, { getFire: () => fire, getShow: () => show });
  const show = createShow(game, { isWet: effects.isWet });
  const fire = createFire(game, { isWet: effects.isWet, show });

  const KIND = Object.fromEntries(MIRACLE_LIST.map((m) => [m.id, m.kind]));
  /** Worship a miracle costs now: a cruel god's wonder makes the cruel ones cheaper (src/village/wonder.js). */
  const price = (m) => Math.round(TUNING.costs[m] * (game.systems.village?.sim?.wonders?.priceShare(KIND[m]) ?? 1));

  /** Casts `miracle` at (x, y). Pays its cost unless `free`; without enough power the cast fizzles
   * (a small puff, no effect) and returns false. `force` 0..1: how fast the orb was thrown; a hard throw
   * makes a bigger show and counts for a little more. Throws on an unknown miracle name. */
  function cast(miracle, x, y, { free = false, z, force = 0 } = {}) {
    if (!MIRACLES.includes(miracle)) throw new Error(`miracles.cast: unknown miracle "${miracle}"`);
    const cost = price(miracle);
    const power = Number.isFinite(game.state.power) ? game.state.power : 0;
    if (!free && power < cost) {
      effects.spawnFizzle(x, y, z ?? game.world.heightAt(x, y));
      game.events.emit('miracle-fizzle', { miracle, x, y, cost, power });
      return false;
    }
    if (!free) game.state.power = power - cost;
    show.sync();
    const { at, awe } = effects.apply[miracle](x, y);
    if (force > 0.15) show.flare(miracle, x, y, force);
    game.events.emit('miracle-cast', { miracle, x, y, force });
    // Belief and alignment answer when the thing lands, not when the orb breaks.
    effects.later(at, () => game.events.emit('act', {
      actor: 'player', verb: 'cast', target: miracle, weight: TUNING.weights[miracle], x, y,
      awe: Math.min(TUNING.awe.max, awe() + TUNING.awe.thrown * force),
    }));
    return true;
  }

  game.events.on('unseen', ({ x, y } = {}) => show.unseen(x, y));
  const orbs = createOrbs(game, { resolve: (miracle, x, y, z, force) => cast(miracle, x, y, { z, force }), show });

  return {
    cast,
    costs: () => Object.fromEntries(MIRACLE_LIST.map((m) => [m.id, price(m.id)])),
    price,
    ignite: (e, amount) => fire.ignite(e, amount),
    isRaining: (x, y) => effects.isWet(x, y),
    orbs,
    fire,
    effects,
    show,
    /** True while a cast is still coming down: a bad moment to save, since what is on its way is not kept. */
    get busy() { return effects.pending > 0; },
    save: () => ({ orbs: orbs.save(), effects: effects.save(), fire: fire.save(), marks: show.save() }),
    load(s) {
      game.fx.clear();
      show.sync();
      show.clear();
      show.load(s?.marks);
      orbs.load(s?.orbs);
      effects.load(s?.effects);
      fire.load(s?.fire);
    },
    update(dt) {
      orbs.update(dt);
      effects.update(dt);
      fire.update(dt);
      show.update(dt);
    },
    draw(ctx) {
      show.draw(ctx);
      orbs.draw(ctx);
      const k = effects.flash();
      if (k <= 0 || !game.settings.effects || game.motion.reduced) return;
      ctx.overlay(({ buf }) => {
        const r = FLASH.r * k | 0, g = FLASH.g * k | 0, b = FLASH.b * k | 0;
        for (let i = 0; i < buf.length; i++) add(buf, i, r, g, b);
      });
    },
  };
}
