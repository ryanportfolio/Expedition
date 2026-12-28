// Saved games. A save is the whole state of the game as plain data: the number of the island, every
// entity, game.state, the clock, where the dice stand, and what each system keeps for itself (its save()
// and load(); a system without them starts fresh). Loading one builds the island again from its number,
// puts the entities back and hands each system its part. From there the sim plays on exactly as it would
// have (scripts/check-save.mjs compares the two).
//
//   capture(game) -> data          restore(game, data)
//   createSaves(game, store)       keeps one save in `store` (localStorage): load(), auto(), now(), peek()
//
// Not kept: a miracle still on its way down, what the hand holds (it is set down), and anything only
// drawn. A save of another version, or one that cannot be read, is no save.
//
// Change what a system's save() holds in a way an old load() result would break: raise VERSION.
import { pack, unpack, toTables, fromTables } from './codec.js';
import { islandMap } from '../world/islands.js';
import { rocksKnown } from '../systems/terrain.js';
import { getSprite, listSprites } from '../art/registry.js';
import { KINDS } from '../village/config.js';

export const VERSION = 2;
export const KEY = 'expedition-save';
/** Fields of entities that are only drawn, or put back by hand below. */
const SKIP = new Set(['kind', 'sprite', 'lut', 'spriteGrowth', 'split', 'flipX', 'sortDepth', 'src']);
/** Parts of game.state that belong to the visit, not to the game. */
const VISIT = new Set(['uiCapture', 'screen', 'selectedCreature', 'creatureThought', 'scene']);

/** What system `s` keeps, or undefined. */
const partOf = (s) => (typeof s?.save === 'function' ? s.save() : undefined);

export function capture(game) {
  const { world } = game, cast = game.systems.tales?.director?.stage?.folk; // a tale's people are in its own save
  const list = [...world.entities.values()].filter((e) => !cast?.has(e)).sort((a, b) => a.id - b.id);
  const isEntity = (e) => typeof e.id === 'number' && e.kind !== undefined && world.get(e.id) === e;
  const state = {};
  for (const k of Object.keys(game.state)) if (!VISIT.has(k)) state[k] = game.state[k];
  const systems = {};
  for (const name of game.systemOrder) { const part = partOf(game.systems[name]); if (part) systems[name] = part; }
  const body = pack({
    tables: toTables(list, SKIP), src: list.filter((e) => e.src).map((e) => [e.id, e.src.n]), state, systems,
  }, { isEntity });
  return {
    v: VERSION, island: world.island ?? 0, nextId: world.nextId, ticks: game.clock.ticks, rng: game.rng.state,
    people: world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.hp > 0).length, ...body,
  };
}

/** Throws unless `d` looks like a save this version can load. */
function vet(d) {
  const bad = (why) => { throw new Error(`save: ${why}`); };
  if (!d || typeof d !== 'object' || d.v !== VERSION) bad('another version');
  if (!Number.isInteger(d.island) || d.island < 0 || !Array.isArray(d.tables) || !d.state || !d.systems) bad('parts missing');
  if (![d.nextId, d.ticks, d.rng].every((n) => Number.isInteger(n) && n >= 0)) bad('no clock');
}

/** Puts the game into the state capture() took. Throws on data it cannot use, and the game is then in
 * no fit state: restore something else over it. */
export function restore(game, data) {
  vet(data);
  const { world } = game, map = islandMap(data.island);
  world.loadMap(map);
  // Entities first, bare, so that what points at one of them finds it.
  const order = [];
  fromTables(data.tables, (kind, props) => { order.push({ kind, props }); });
  order.sort((a, b) => a.props.id - b.props.id);
  for (const m of order) {
    const { id, type } = m.props;
    let { x, y } = m.props;
    // what the hand held, or what was in the air, may have hung a little over the edge
    if (Number.isFinite(x) && Number.isFinite(y) && (m.props.held || m.props.airborne)) {
      x = m.props.x = Math.max(0.01, Math.min(world.w - 0.01, x));
      y = m.props.y = Math.max(0.01, Math.min(world.h - 0.01, y));
    }
    if (!Number.isInteger(id) || !Number.isFinite(x) || !Number.isFinite(y) || !world.inBounds(Math.floor(x), Math.floor(y))) throw new Error('save: an entity off the map');
    if (m.kind === 'building' && !KINDS[type]) throw new Error('save: an unknown building');
    world.nextId = id;
    m.e = world.spawn(m.kind, { x, y });
  }
  const body = unpack({ props: order.map((m) => m.props), state: data.state, systems: data.systems }, { entity: (id) => world.get(id) });
  order.forEach(({ e }, i) => { Object.assign(e, body.props[i]); e.sprite = spriteOf(e); });
  world.nextId = data.nextId;
  // Which of the map's own trees still stand.
  const own = new Map(world.trees.map((t) => [t.n, t]));
  world.trees = data.src.map(([id, n]) => { const t = own.get(n), e = world.get(id); if (e && t) e.src = t; return t; }).filter(Boolean);
  rocksKnown(world);

  const { state } = game;
  for (const k of Object.keys(state)) if (!VISIT.has(k)) delete state[k];
  Object.assign(state, body.state);
  state.selectedCreature = null;
  state.creatureThought = null;
  state.scene = null;
  game.clock.ticks = data.ticks;
  for (const name of game.systemOrder) game.systems[name].load?.(body.systems[name] ?? null);
  setDown(game);
  game.rng.state = data.rng;
}

/** Things made by others than the village carry their own picture. */
function spriteOf(e) {
  if (e.kind === 'rock') return e.snow ? getSprite('snowball') : getSprite('rock', { size: e.size, ore: e.ore });
  if (e.kind === 'orb') return getSprite('orb', { miracle: e.miracle });
  if (['wood', 'grain', 'ore', 'dung'].includes(e.kind) && e.madeBy !== 'village' && listSprites().includes(e.kind)) return getSprite(e.kind);
  return undefined;
}

/** What the player's hand held when the game was saved is put on the ground, on dry land. */
function setDown(game) {
  const { world } = game, giant = game.systems.creature?.entity?.id;
  for (const e of [...world.entities.values()]) {
    if (!e.held || (giant !== undefined && e.carriedBy === giant)) continue;
    e.held = false;
    if (e.kind === 'orb') { world.remove(e.id); continue; }
    let { x, y } = e;
    const dry = (tx, ty) => (world.tile(tx, ty)?.ground ?? 0) >= 2;
    if (!dry(Math.floor(x), Math.floor(y))) { const v = world.sites.village; x = v.x + 0.5; y = v.y + 0.5; }
    world.move(e, x, y, world.heightAt(x, y));
    e.vx = e.vy = e.vz = 0;
  }
}

/** Seconds between two saves, and how much longer one waits for a quiet moment. */
const EVERY = 60, PATIENCE = 20;

export function createSaves(game, store = null) {
  let at = 0, quiet = false;
  const saves = {
    /** Why the last load or save did not work, or null. */
    error: null,
    /** How long the last save took, ms, and its length. */
    last: { ms: 0, size: 0 },
    /** The kept save as data, or null. */
    peek() {
      try {
        const d = JSON.parse(store?.getItem(KEY) ?? 'null');
        if (!d) return null;
        vet(d);
        return d;
      } catch (err) { saves.error = String(err?.message ?? err); return null; }
    },
    now(seconds = 0) {
      if (!store || quiet || game.state.screen !== 'play') return false;
      const t0 = performance.now();
      at = seconds;
      try {
        const text = JSON.stringify(capture(game));
        store.setItem(KEY, text);
        saves.last = { ms: performance.now() - t0, size: text.length };
        saves.error = null;
        return true;
      } catch (err) { saves.error = String(err?.message ?? err); return false; } // full or blocked: the older save stands
    },
    /** Called every few seconds of real time; saves when it is time to. */
    auto(seconds) {
      const since = seconds - at;
      if (since < EVERY || (since < EVERY + PATIENCE && (game.systems.miracles.busy || game.systems.hand.state.held.length))) return false;
      return saves.now(seconds);
    },
    /** Saves at the next look instead of in a minute. */
    soon() { at = -EVERY; },
    /** While true nothing is saved (between two islands). */
    set quiet(v) { quiet = !!v; },
    get quiet() { return quiet; },
  };
  return saves;
}
