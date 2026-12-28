// Miracles system: rain, heal, bounty, fire, lightning and meteor, paid for with worship power (game.state.power).
//
// The player takes a miracle orb from its pedestal at the temple with the hand and casts by dropping
// or throwing it (src/miracles/orbs.js). What each miracle does to the world is in
// src/miracles/effects.js, the fire that fire and lightning start in src/miracles/fire.js, numbers in
// src/miracles/tuning.js. How it all looks is in src/miracles/show.js, with the pixelfx effects in fx.js.
// MIRACLE_LIST in tuning.js names every miracle with its cost, kindness and one-line description.
//
// Events out: `miracle-cast { miracle, x, y, force, mighty, joke, amends }`, `mighty { x, y }` when the bar
// fills, `delight { what, x, y, r }` (home.js), `act { actor: 'player', verb: 'cast', target, weight,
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
import { createAmends } from '../miracles/amends.js';
import { createHome } from '../miracles/home.js';
import { createEffects } from '../miracles/effects.js';
import { createOrbs } from '../miracles/orbs.js';
import { add } from '../miracles/paint.js';
import { createShow } from '../miracles/show.js';

const HEARTH = 6; // tiles from which a fire meant for their cold hearth finds it
const FLASH = { r: 190, g: 176, b: 220 }; // light added by a flash of strength 1

export function create(game) {
  game.state ??= {};
  const effects = createEffects(game, { getFire: () => fire, getShow: () => show, blame: (e) => amends.blame(e) });
  const amends = createAmends(game);
  const show = createShow(game, { isWet: effects.isWet });
  const fire = createFire(game, { isWet: effects.isWet, show, blame: (e) => amends.blame(e) });
  const home = createHome(game, { later: effects.later, getShow: () => show });
  let wasMighty = false;

  /** True while worship is at its cap in a game under way: the next miracle paid for is mighty. */
  const isMighty = () => !!game.systems.village?.ready && (game.state.power ?? 0) >= (game.state.powerCap ?? Infinity) - 0.01;

  const KIND = Object.fromEntries(MIRACLE_LIST.map((m) => [m.id, m.kind]));
  /** Worship a miracle costs now: a cruel god's wonder makes the cruel ones cheaper (src/village/wonder.js). */
  const price = (m) => Math.round(TUNING.costs[m] * (game.systems.village?.sim?.wonders?.priceShare(KIND[m]) ?? 1));

  /** Casts `miracle` at (x, y). Pays its cost unless `free`; without enough power the cast fizzles
   * (a small puff, no effect) and returns false. `force` 0..1: how fast the orb was thrown; a hard throw
   * makes a bigger show and counts for a little more. With the bar full, one
   * that is paid for is mighty (`mighty` forces it, for checks). Throws on an unknown miracle name. */
  function cast(miracle, x, y, { free = false, z, force = 0, mighty = !free && isMighty() } = {}) {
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
    if (game.systems.rival?.parry(miracle, x, y, mighty)) return true; // their god has caught it (src/rival/shield.js)
    const { radius } = MIRACLE_LIST.find((m) => m.id === miracle);
    const needs = game.systems.village?.sim?.needs, hearth = miracle === 'fire' && needs?.list?.find((n) => n.kind === 'cold' && n.state === 'on' && Math.hypot(n.x - x, n.y - y) < HEARTH);
    if (hearth) { x = hearth.x; y = hearth.y; } // a fire brought to people who sit in the cold never burns their roofs
    const need = needs?.match(miracle, x, y, radius * (mighty ? TUNING.mighty.reach : 1));
    const joke = home.find(miracle, x, y, radius, need), due = !joke && !need && KIND[miracle] && amends.due(x, y, radius);
    const { at, awe } = effects.apply[miracle](x, y, { big: mighty, joke: !!joke, due });
    if (force > 0.15) show.flare(miracle, x, y, force);
    if (mighty) show.might(miracle, x, y);
    if (joke) effects.later(at, () => home.play(joke, mighty));
    game.events.emit('miracle-cast', { miracle, x, y, force, mighty, joke: joke?.what ?? null, amends: due });
    // Belief and alignment answer when the thing lands, not when the orb breaks.
    // Making good what the player did to them is worth half (amends.js); a joke does no harm (home.js).
    // What their village needed just now (src/village/needs.js) counts for far more.
    effects.later(at, () => game.events.emit('act', {
      actor: 'player', verb: 'cast', target: miracle, need: (need && needs.meet(need.id, miracle)) ?? undefined, weight: due ? TUNING.weights[miracle] * TUNING.amends : joke ? home.weight(joke) : TUNING.weights[miracle], x, y,
      awe: Math.min(mighty ? TUNING.awe.most : TUNING.awe.max, (awe() + TUNING.awe.thrown * force) * (mighty ? TUNING.mighty.awe : 1)),
    }));
    return true;
  }

  /** Belief a miracle would win in the other village if it fell at (x, y) now, about: what it breaks is only guessed. */
  function outlook(miracle, x, y) {
    const { radius } = MIRACLE_LIST.find((o) => o.id === miracle), big = isMighty(), needs = game.systems.village?.sim?.needs;
    const need = !!needs?.match(miracle, x, y, radius * (big ? TUNING.mighty.reach : 1)) || (miracle === 'fire' && !!needs?.list?.some((n) => n.kind === 'cold' && n.state === 'on' && Math.hypot(n.x - x, n.y - y) < HEARTH));
    const due = !need && KIND[miracle] && amends.due(x, y, radius);
    const awe = Math.min(big ? TUNING.awe.most : TUNING.awe.max, effects.impression(miracle, x, y, radius) * (big ? TUNING.mighty.awe : 1));
    return game.systems.alignment?.expect?.(miracle, TUNING.weights[miracle] * (due ? TUNING.amends : 1), x, y, { awe, need }) ?? 0;
  }

  game.events.on('unseen', ({ x, y } = {}) => show.unseen(x, y));
  const orbs = createOrbs(game, { resolve: (miracle, x, y, z, force) => cast(miracle, x, y, { z, force }), show });

  return {
    cast,
    outlook,
    costs: () => Object.fromEntries(MIRACLE_LIST.map((m) => [m.id, price(m.id)])),
    price,
    ignite: (e, amount) => fire.ignite(e, amount),
    isRaining: (x, y) => effects.isWet(x, y),
    orbs,
    fire,
    effects,
    show,
    home,
    amends,
    /** The bar is full: the temple flame roars, the orbs blaze, and the next miracle is mighty. */
    get mighty() { return isMighty(); },
    /** True while a cast is still coming down: a bad moment to save, since what is on its way is not kept. */
    get busy() { return effects.pending > 0; },
    save: () => ({ orbs: orbs.save(), effects: effects.save(), fire: fire.save(), marks: show.save(), amends: amends.save() }),
    load(s) {
      game.fx.clear();
      show.sync();
      show.clear();
      show.load(s?.marks);
      orbs.load(s?.orbs);
      effects.load(s?.effects);
      fire.load(s?.fire);
      amends.load(s?.amends);
      wasMighty = isMighty();
    },
    update(dt) {
      orbs.update(dt);
      effects.update(dt);
      fire.update(dt);
      amends.update(dt);
      const now = isMighty();
      if (now !== wasMighty) {
        wasMighty = now;
        const t = game.systems.village.sim.village('player')?.temple;
        if (now && t) { show.kindle(t); game.events.emit('mighty', { x: t.x, y: t.y }); }
      }
      if (now && game.motion.enabled && !game.systems.rival?.flameless) { const t = game.systems.village.sim.village('player')?.temple; if (t) show.crackle(t); }
      show.update(dt);
    },
    draw(ctx) {
      show.draw(ctx, effects.twisters);
      if (isMighty() && !game.systems.rival?.flameless) show.blazeUp(ctx, game.systems.village.sim.village('player')?.temple, orbs.pedestals);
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
