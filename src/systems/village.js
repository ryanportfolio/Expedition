// village system: both villages' simulation (internals in src/village/). update(dt) runs on sim
// ticks and never touches the DOM, canvas or window; draw(ctx) only picks sprites by name, and only
// for entities near the view (SPRITE_PAD): the rest keep their last sprite until they come near,
// which they do before they show, since the renderer culls by the same sprite.
//
// The system is inert until setup() is called after world.loadMap() with a map that has sites:
//   game.world.loadMap(buildIsland()); game.systems.village.setup();
// API: setup(), placeBlueprint(kind, tx, ty[, owner]) -> building id or null (reason in
// lastReason), validate(kind, tx, ty[, owner]) -> { ok, reason }, stats().
import { createVillageSim } from '../village/sim.js';
import { createSigns, HAPPY } from '../village/signs.js';
import { KINDS } from '../village/config.js';
import { getSprite } from '../art/registry.js';
import { spriteInView } from '../render/renderer.js';

/** Px round the view inside which sprites are picked afresh: more than any village sprite grows by
 * between two picks (a blueprint becoming a building, a villager changing pose). */
const SPRITE_PAD = 64;

/** How far along a building site is, 0 (footings) to 2 (walls up), for its sprite. */
const riseOf = (b) => Math.min(2, Math.floor((3 * b.progress) / (KINDS[b.type]?.buildTime || 1)));
/** How much of its wood and ore a blueprint has, 0 to 3, for the pile on its plot. */
const fedOf = (b) => { const need = b.woodCost + b.oreCost; return need > 0 ? Math.ceil((3 * (b.woodHave + b.oreHave)) / need) : 0; };
/** What the player's statues show: a kind god, a cruel one, or one not sure yet. */
const godLook = (a) => (a > 0.25 ? 'kind' : a < -0.25 ? 'cruel' : 'calm');

export function create(game) {
  const sim = createVillageSim(game);
  const signs = createSigns(game, sim);
  const picked = new WeakMap(), worn = new WeakMap();
  // Streets lie on the ground: after the land, under everything that stands on it.
  game.renderer?.addTerrainPass((ctx) => { if (sim.ready) sim.streets.draw(ctx, sim.time); });
  /** The bundle on the back of someone moving house. */
  const bundles = new WeakMap();
  function carryBundle(ctx, v) {
    const at = game.world.drawnAt?.(v) ?? v, z = Number.isFinite(at.z) ? at.z : v.z;
    let b = bundles.get(v);
    if (!b) bundles.set(v, (b = { x: 0, y: 0, z: 0, id: v.id, sprite: getSprite('bundle', { v: v.id % 3 }), sortDepth: 0 }));
    // On the side turned away from where they walk; behind them when they face the view.
    const side = (v.facing[1] === 'w' ? 5 : -5) / 32, front = v.facing[0] === 's' ? -0.02 : 0.02;
    b.x = at.x + side; b.y = at.y - side; b.z = z + 0.6; b.sortDepth = at.x + at.y + front;
    ctx.list.push(b);
  }

  return {
    get ready() { return sim.ready; },
    get lastReason() { return sim.lastReason; },
    setup: sim.setup,
    placeBlueprint: sim.placeBlueprint,
    validate: (kind, tx, ty, owner) => { const r = sim.validate(kind, tx, ty, owner); return { ok: r.ok, reason: r.reason }; },
    stats: sim.stats,
    sim,
    update(dt) { sim.update(dt); },
    draw(ctx) {
      if (!sim.ready) return;
      const happy = { player: sim.village('player').town.mood >= HAPPY, rival: sim.village('rival').town.mood >= HAPPY };
      const near = (e) => !ctx?.cull || !e.sprite || spriteInView(e, ctx.camX, ctx.camY, ctx.w, ctx.h, SPRITE_PAD);
      // getSprite serializes its options into a sorted key on every call; with hundreds of villagers
      // in view that was most of this draw, so the sprite is looked up again only when what it is
      // picked by changes (picked: entity -> the options last looked up, as a plain string).
      const same = (e, k) => { if (picked.get(e) === k && e.sprite) return true; picked.set(e, k); return false; };
      // A villager's look is kept field by field: hundreds of them, and a string for each every frame
      // cost more than the rest of this draw.
      const sameLook = (e, pose, frame, facing, glow, breath) => {
        let w = worn.get(e);
        if (!w) worn.set(e, (w = { pose: null, frame: 0, facing: null, job: null, owner: null, glow: false, breath: 0 }));
        else if (e.sprite && w.pose === pose && w.frame === frame && w.facing === facing && w.job === e.job && w.owner === e.owner && w.glow === glow && w.breath === breath) return true;
        w.pose = pose; w.frame = frame; w.facing = facing; w.job = e.job; w.owner = e.owner; w.glow = glow; w.breath = breath;
        return false;
      };
      const motion = game.motion?.enabled ? game.motion : null;
      for (const e of game.world.entities.values()) {
        if (e.kind === 'villager' && e.job !== undefined) {
          // glow: a job the hand set shows its colour (step 4).
          const glow = !!e.byHand;
          if (!near(e)) continue;
          if (e.migrant && ctx?.list) carryBundle(ctx, e);
          // In the real-time loop the motion layer picks the pose: steps follow the drawn path.
          let { pose, frame, facing, breath } = motion ? motion.villagerLook(e) : e;
          // Music at the tavern: a happy town dances, arms up and round about.
          if (e.visit && pose === 'idle' && !e.path && happy[e.owner] && game.world.get(e.visit)?.type === 'tavern') {
            const beat = Math.floor(game.clock.time * 3 + e.id * 0.37);
            pose = beat & 1 ? 'pray' : 'idle'; frame = beat & 3; facing = beat & 2 ? 'se' : 'sw'; breath = 0;
          }
          if (sameLook(e, pose, frame, facing, glow, breath || 0)) continue;
          e.sprite = getSprite('villager', { job: e.job, pose, frame, facing, owner: e.owner, glow, breath: breath || undefined });
        } else if (e.kind === 'building' && e.madeBy === 'village') {
          if (!near(e)) continue;
          const opts = { owner: e.owner, stage: e.stage };
          // A village won over keeps the houses it was built with.
          if (e.home && e.home !== e.owner) opts.owner = e.home;
          if (e.look) opts.look = e.look;
          if (e.stage === 'building') opts.rise = riseOf(e);
          if (e.stage === 'blueprint') opts.fed = fedOf(e);
          if (e.type === 'statue' && opts.owner === 'player') opts.mood = godLook(game.state.alignment ?? 0);
          if (e.type === 'mine') opts.empty = !(e.ore >= 1); // a worked-out mine is boarded up
          if (e.type === 'field') {
            opts.growth = Math.floor(e.growth * 4) / 4;
            // A field is a flat footprint, not an upright sprite: sort it by its back corner so the
            // villagers working on it draw over it (depthKey in src/world/iso.js has the why). Just
            // under the corner, so a villager standing exactly on it still draws on top.
            e.sortDepth = e.tx + e.ty - 1e-3;
          }
          if (same(e, `${e.type}|${opts.owner}|${opts.stage}|${opts.growth}|${opts.empty}|${opts.look}|${opts.rise}|${opts.fed}|${opts.mood}`)) continue;
          e.sprite = getSprite(e.type, opts);
        } else if (e.kind === 'tree' && e.madeBy === 'village') {
          // Saplings grow (step 3): the sprite follows the growth stage the painter draws (quarters).
          // A plain number compare first: the island holds over a thousand trees, nearly all grown.
          const g = Math.floor((e.growth ?? 1) * 4) / 4;
          if ((e.sprite && e.spriteGrowth === g) || !near(e)) continue;
          e.spriteGrowth = g;
          e.sprite = getSprite('tree', { species: e.species, growth: g, variant: e.id & 3 });
        } else if (e.madeBy === 'village' && !e.sprite) {
          e.sprite = getSprite(e.kind);
        }
      }
      if (ctx?.list && ctx.toView) signs.draw(ctx); // last: it reads the sprites just picked
    },
  };
}
