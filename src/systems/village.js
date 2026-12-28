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
import { createSigns } from '../village/signs.js';
import { createNeedsArt } from '../village/needs-draw.js';
import { createMarvels } from '../village/marvels.js';
import { godLook } from '../village/wonder.js';
import { isDark, isLate, pick } from '../village/day.js';
import { KINDS } from '../village/config.js';
import { getSprite } from '../art/registry.js';
import { split } from '../miracles/sprouts.js';
import { conditionOf } from '../village/ruin.js';
import { spriteInView } from '../render/renderer.js';
import { idx, SHADES } from '../art/palette.js';

/** Px round the view inside which sprites are picked afresh: more than any village sprite grows by
 * between two picks (a blueprint becoming a building, a villager changing pose). */
const SPRITE_PAD = 64;

/** How far along a building site is, 0 (footings) to 2 (walls up), for its sprite. */
const riseOf = (b) => Math.min(2, Math.floor((3 * b.progress) / (KINDS[b.type]?.buildTime || 1)));
/** How much of its wood and ore a blueprint has, 0 to 3, for the pile on its plot. */
const fedOf = (b) => { const need = b.woodCost + b.oreCost; return need > 0 ? Math.ceil((3 * (b.woodHave + b.oreHave)) / need) : 0; };
/** A building of a village won over keeps its shape and takes the player's colours: roof, cloth and flags. */
const TURNS = new Uint8Array(256).map((_, i) => i);
for (const [from, to] of [['copper', 'tile'], ['cloth-rival', 'cloth-player']]) for (let s = 0; s < 8; s++) TURNS[idx(from, s)] = idx(to, s);
const turned = new WeakMap(); // sprite -> the same in the player's colours
export function inOurColours(s) {
  let t = turned.get(s);
  if (!t) turned.set(s, (t = { ...s, data: s.data.map((v) => TURNS[v]) }));
  return t;
}

/** A house with something going round in it: walls and roof gone a queasy green. */
const QUEASY = new Uint8Array(256).map((_, i) => i);
for (const [from, down] of [['plaster', 2], ['clay', 0], ['copper', 0], ['sand', 1], ['stone', 2], ['thatch', 0], ['tile', 0]]) for (let s = 0; s < 8; s++) QUEASY[idx(from, s)] = idx(from === 'copper' ? 'moss' : 'heal', Math.max(0, Math.min(from === 'copper' ? 7 : 6, s - down)));
const ill = new WeakMap();
function sickly(s) {
  let q = ill.get(s);
  if (!q) ill.set(s, (q = { ...s, data: s.data.map((v) => QUEASY[v]) }));
  return q;
}

/** A home's sprite with nobody up: its panes in plain dark glass, which lamplight does not touch. */
const GLASS = idx('glass', 0), PANE = idx('ink', 0);
const unlit = new WeakMap();
function darkened(s) {
  let d = unlit.get(s);
  if (!d) unlit.set(s, (d = { ...s, data: s.data.map((c) => (c >= GLASS && c < GLASS + SHADES ? PANE + Math.min(3, (c - GLASS) >> 1) : c)) }));
  return d;
}

/** A building by moonlight: its upper edges catch the light, so one roof stands out from the next. */
const mooned = new WeakMap(), FIRE = idx('fire', 0);
function moonlit(s) {
  let m = mooned.get(s);
  if (m) return m;
  const { w, data } = s, out = data.slice(), dark = (i) => i < 0 || !data[i] || data[i] <= SHADES; // nothing there, or outline ink
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!v || v <= SHADES || (v >= GLASS && v < GLASS + SHADES) || (v >= FIRE && v < FIRE + SHADES)) continue; // what glows by itself needs no moon
    const lift = dark(i - w) ? 3 : dark(i - 2 * w) || dark(i - 1) ? 2 : 0;
    if (lift) out[i] = v - ((v - 1) % SHADES) + Math.min(SHADES - 1, ((v - 1) % SHADES) + lift);
  }
  mooned.set(s, (m = { ...s, data: out }));
  return m;
}

export function create(game) {
  const sim = createVillageSim(game);
  const signs = createSigns(game, sim), needs = createNeedsArt(game, sim), marvels = createMarvels(game, sim);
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
    validate: (kind, tx, ty, owner) => { const r = sim.validate(kind, tx, ty, owner, { fell: owner === 'player' }); return { ok: r.ok, reason: r.reason }; },
    stats: sim.stats,
    sim,
    save: sim.save,
    load: sim.load,
    update(dt) { sim.update(dt); },
    draw(ctx) {
      if (!sim.ready) return;
      const night = isDark(sim.day), late = isLate(sim.day), today = sim.lives.dayNumber();
      const near = (e) => !ctx?.cull || !e.sprite || spriteInView(e, ctx.camX, ctx.camY, ctx.w, ctx.h, SPRITE_PAD);
      // getSprite serializes its options into a sorted key on every call; with hundreds of villagers
      // in view that was most of this draw, so the sprite is looked up again only when what it is
      // picked by changes (picked: entity -> the options last looked up, as a plain string).
      const same = (e, k) => { if (picked.get(e) === k && e.sprite) return true; picked.set(e, k); return false; };
      // A villager's look is kept field by field: hundreds of them, and a string for each every frame
      // cost more than the rest of this draw.
      const sameLook = (e, pose, frame, facing, glow, breath, off, lamp, hue) => {
        let w = worn.get(e);
        if (!w) worn.set(e, (w = { pose: null, frame: 0, facing: null, job: null, owner: null, glow: false, breath: 0, off: undefined, lamp: undefined, hue: undefined }));
        else if (e.sprite && w.pose === pose && w.frame === frame && w.facing === facing && w.job === e.job && w.owner === e.owner && w.glow === glow && w.breath === breath && w.off === off && w.lamp === lamp && w.hue === hue) return true;
        w.pose = pose; w.frame = frame; w.facing = facing; w.job = e.job; w.owner = e.owner; w.glow = glow; w.breath = breath; w.off = off; w.lamp = lamp; w.hue = hue;
        return false;
      };
      const motion = game.motion?.enabled ? game.motion : null;
      for (const e of game.world.entities.values()) {
        if (e.kind === 'villager' && e.job !== undefined) {
          if (e.inside) { if (e.sprite) { e.sprite = null; picked.delete(e); } continue; } // at home, behind a lit window
          // glow: a job the hand set shows its colour (step 4).
          const glow = !!e.byHand;
          if (!near(e)) continue;
          e.sortDepth = e.perch ? e.perch.x + e.perch.y + 1.6 : undefined; // up on a roof (src/village/needs.js)
          if ((e.migrant || e.leaving || (e.shift && !e.task && e.path)) && ctx?.list) carryBundle(ctx, e);
          // In the real-time loop the motion layer picks the pose: steps follow the drawn path.
          const { pose, frame, facing, breath } = motion ? motion.villagerLook(e) : e;
          // Time off: the tools stay at home. The watchman carries a lantern.
          const off = e.rest || undefined, lamp = (e.watch && night && (pose === 'walk' || pose === 'idle')) || undefined, hue = e.job === 'child' ? e.id % 3 : undefined;
          if (sameLook(e, pose, frame, facing, glow, breath || 0, off, lamp, hue)) continue;
          e.sprite = getSprite('villager', { job: e.job, pose, frame, facing, owner: e.owner, glow, breath: breath || undefined, off, lamp, hue });
        } else if (e.kind === 'building' && e.madeBy === 'village') {
          if (!near(e)) continue;
          const opts = { owner: e.owner, stage: e.stage };
          // A village won over keeps the houses it was built with.
          if (e.home && e.home !== e.owner) opts.owner = e.home;
          if (e.look) opts.look = e.look;
          if (e.stage === 'done' && e.hp < 1) opts.hurt = conditionOf(e) || undefined;
          if (e.stage === 'wrecked') opts.ruin = e.ruin;
          if (e.stage === 'building') opts.rise = riseOf(e);
          if (e.stage === 'blueprint') opts.fed = fedOf(e);
          if (e.type === 'statue' && opts.owner === 'player') opts.mood = godLook(game.state.alignment ?? 0);
          if (e.type === 'wonder') { opts.mood = e.god; opts.rise = e.rise ?? 0; }
          if (e.stage === 'done' && (e.type === 'wonder' || e.type === 'windmill' || e.type === 'bathhouse')) opts.bare = true; // what moves is drawn apart (marvels.js)
          if (e.type === 'mine') opts.empty = !(e.ore >= 1); // a worked-out mine is boarded up
          if (e.type === 'field') {
            opts.growth = Math.floor(e.growth * 4) / 4;
            if (e.golden) opts.golden = true; // blessed (src/miracles/home.js)
            if (e.dry) opts.dry = true; // cracked in the sun (src/village/needs.js)
            // A field is a flat footprint, not an upright sprite: sort it by its back corner so the
            // villagers working on it draw over it (depthKey in src/world/iso.js has the why). Just
            // under the corner, so a villager standing exactly on it still draws on top.
            e.sortDepth = e.tx + e.ty - 1e-3;
          }
          // The windows light up as people come home, and some go out late at night.
          e.dark = night && e.stage === 'done' && (e.type === 'house' || e.type === 'villa') && (!(e.indoors > 0) || (late && pick(e.id, today) < 0.4) || game.systems.rival?.snuffed(e.x, e.y));
          if (same(e, `${e.type}|${opts.owner}|${opts.stage}|${opts.growth}|${opts.golden}|${opts.dry}|${e.sick}|${opts.empty}|${opts.look}|${opts.rise}|${opts.fed}|${opts.mood}|${opts.hurt}|${opts.ruin}|${e.dark}|${e.flagged ?? 0}|${night}`)) continue;
          e.sprite = getSprite(e.type, opts);
          if (e.flagged) e.sprite = inOurColours(e.sprite);
          if (e.sick) e.sprite = sickly(e.sprite);
          if (e.dark) e.sprite = darkened(e.sprite);
          if (night && e.stage === 'done' && e.type !== 'field') e.sprite = moonlit(e.sprite);
        } else if (e.kind === 'tree' && e.madeBy === 'village') {
          // Saplings grow (step 3): the sprite follows the growth stage the painter draws (quarters).
          // A plain number compare first: the island holds over a thousand trees, nearly all grown.
          const g = Math.floor((e.growth ?? 1) * 4) / 4;
          if ((e.sprite && e.spriteGrowth === g) || !near(e)) continue;
          e.spriteGrowth = g;
          const whole = getSprite('tree', { species: e.species, growth: g, variant: e.id & 3 });
          e.split = !!e.struck; // lightning has been at it (src/miracles/show.js)
          e.sprite = e.struck ? split(whole) : whole;
        } else if (e.kind === 'decor') {
          if (!e.sprite) e.sprite = getSprite(e.type, { look: e.look });
        } else if (e.madeBy === 'village' && !e.sprite) {
          e.sprite = getSprite(e.heap ?? e.kind); // heap: melons, fish
        }
      }
      if (ctx?.list && ctx.toView) { marvels.draw(ctx); needs.draw(ctx); signs.draw(ctx); } // last: they read the sprites just picked
    },
  };
}
