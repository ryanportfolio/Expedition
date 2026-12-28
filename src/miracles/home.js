// Miracles that know where they fall. Each of these is a joke the player finds alone: nothing explains
// them, everything shows. They do no harm, whatever the miracle would do elsewhere, and hearts come of it.
//
//   rain       on a garden, or a field by a windmill    the fields near turn golden: a record harvest
//   heal       on a tavern                              the whole town sings and dances
//   lightning  on a windmill                            its sails race for a minute and grind double
//   fire       on the town's hearth, or a festival      lanterns rise
//   bounty     by a harbour                             the bay jumps, and lands on the quay by the basket
//   meteor     into the sea                             a great wave, fish on the beach, both villages gasp
//   fire       on the other village's cold hearth       it only lights the fire they sit round (village/needs.js)
//
// find(miracle, x, y) says which one a cast would be, or null; play(joke) does it when the thing lands.
// What it changes is sim (random only from game.rng); the pictures are show.js and what already draws the
// thing: fields (`b.golden`), the mill's sails (`b.whirl`: the sim time until which they race).
//
// Emits `delight { what, x, y, r }`.
import { GROUND } from '../terrain/cache.js';
import { getSprite } from '../art/registry.js';

const GOLD_R = 9; // tiles from a garden in the rain within which fields turn golden
const WHIRL = 60; // seconds the mill races
const QUAY_R = 4.5; // tiles from a harbour that count as in it
const FISH = 70, FISH_MIGHTY = 1.6; // food in a basket or heap of fish
const WAVE_R = 16; // tiles a wave carries
const LIFTS = { golden: 0.3, song: 0.4, whirl: 0.25, lanterns: 0.3, catch: 0.4, wave: 0.15, hearth: 0.4 }; // the good each does the player's name

export function createHome(game, { later, getShow }) {
  const { world, events } = game;
  const sim = () => game.systems.village?.sim;
  const mine = (type, x, y, r) => world.query({ kind: 'building', x, y, r: r + 3 }).filter((b) => b.type === type && b.owner === 'player' && b.stage === 'done' && b.hp > 0 && edge(b, x, y) <= r);
  const edge = (b, x, y) => Math.hypot(Math.max(0, b.tx - x, x - b.tx - b.fw), Math.max(0, b.ty - y, y - b.ty - b.fh));
  const groundAt = (x, y) => (world.inBounds(Math.floor(x), Math.floor(y)) ? world.ground[Math.floor(y) * world.w + Math.floor(x)] : GROUND.DEEP);
  const wet = (x, y) => groundAt(x, y) <= GROUND.SHALLOW;
  /** Open sea: deep all round, so no puddle or river counts. */
  const sea = (x, y) => [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].every(([a, b]) => wet(x + a, y + b)) && groundAt(x, y) === GROUND.DEEP;

  function fieldsFor(x, y, r) {
    const milled = mine('field', x, y, r).filter((f) => f.milled);
    const garden = mine('garden', x, y, Math.min(r, 2.5))[0];
    if (garden) for (const f of mine('field', garden.x, garden.y, GOLD_R)) if (!milled.includes(f)) milled.push(f);
    return milled;
  }

  function find(miracle, x, y, r = 4, need = null) {
    if (miracle === 'fire' && need?.kind === 'cold') return { what: 'hearth', x: need.x, y: need.y, r: 9 };
    if (miracle === 'meteor') return sea(x, y) ? { what: 'wave', x, y, r: 18 } : null; // the sea is everybody's
    const S = sim();
    if (!S?.ready) return null;
    if (miracle === 'rain') { const f = fieldsFor(x, y, r); return f.length ? { what: 'golden', x, y, r: 6, on: f.map((b) => b.id) } : null; }
    if (miracle === 'heal') { const b = mine('tavern', x, y, 0.6)[0]; return b ? { what: 'song', x: b.x, y: b.y, r: 12, on: [b.id] } : null; }
    if (miracle === 'lightning') { const b = mine('windmill', x, y, 0.5)[0]; return b ? { what: 'whirl', x: b.x, y: b.y, r: 7, on: [b.id] } : null; }
    if (miracle === 'bounty') { const b = mine('harbour', x, y, QUAY_R)[0]; return b ? { what: 'catch', x: b.x, y: b.y, r: 9, on: [b.id] } : null; }
    if (miracle === 'fire') {
      const f = S.festival?.state, h = S.village('player')?.hearth ?? -1, hx = (h % world.w) + 0.5, hy = Math.floor(h / world.w) + 0.5;
      if (f && Math.hypot(f.x - x, f.y - y) < 5) return { what: 'lanterns', x: f.x, y: f.y, r: 12 };
      if (h >= 0 && Math.hypot(hx - x, hy - y) < 1.5) return { what: 'lanterns', x: hx, y: hy, r: 9 };
    }
    return null;
  }

  function fish(x, y, amount) {
    world.spawn('grain', { x, y, z: world.heightAt(x, y), vx: 0, vy: 0, vz: 0, amount: Math.round(amount), grabbable: true, carriedBy: null, madeBy: 'village', heap: 'fish-heap', sprite: getSprite('fish-heap') });
  }
  /** Dry open tiles by the water within r of (x, y), nearest first. */
  function beach(x, y, r) {
    const out = [];
    for (let ty = Math.floor(y - r); ty <= y + r; ty++) for (let tx = Math.floor(x - r); tx <= x + r; tx++) {
      const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
      if (d > r || wet(tx, ty) || !world.inBounds(tx, ty) || groundAt(tx, ty) === GROUND.ROCK || !(wet(tx + 1, ty) || wet(tx - 1, ty) || wet(tx, ty + 1) || wet(tx, ty - 1))) continue;
      if (!world.query({ kind: 'building', x: tx + 0.5, y: ty + 0.5, r: 3 }).some((b) => b.tx !== undefined && edge(b, tx + 0.5, ty + 0.5) < 0.2)) out.push({ x: tx + 0.5, y: ty + 0.5, d });
    }
    return out.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  }

  const PLAY = {
    golden(j) {
      for (const id of j.on) { const f = world.get(id); if (f) { f.golden = true; f.growth = Math.min(1, Math.max(f.growth, 0.5) + 0.25); getShow().gild(f); } }
    },
    song(j, big) {
      const town = sim().village('player').town;
      town.mood = Math.min(1, town.mood + (big ? 0.12 : 0.07));
      town.grief = 0;
      getShow().sing(j.x, j.y, big ? 12 : 8);
    },
    whirl(j, big) {
      const b = world.get(j.on[0]);
      if (b) b.whirl = game.clock.time + WHIRL * (big ? 2 : 1);
      getShow().whirl(j.x, j.y);
    },
    hearth(j) { getShow().bless(j.x, j.y, 2); },
    lanterns(j, big) { getShow().lanterns(j.x, j.y, big ? 34 : 18); },
    catch(j, big) {
      const b = world.get(j.on[0]) ?? j, quay = beach(b.x, b.y, 7);
      for (let i = 0; i < 4; i++) later(0.9 + i * 0.35, () => {
        const at = quay.length ? quay[Math.min(quay.length - 1, i * 2 + game.rng.int(2))] : { x: b.x + 1.6, y: b.y + 1.6 };
        getShow().flop(at.x, at.y);
        fish(at.x, at.y, FISH * (big ? FISH_MIGHTY : 1));
      });
      getShow().shoal(j.x, j.y, 7, big ? 26 : 16);
    },
    wave(j, big) {
      getShow().wave(j.x, j.y, WAVE_R);
      const sand = beach(j.x, j.y, WAVE_R), n = Math.min(big ? 9 : 5, sand.length);
      for (let i = 0; i < n; i++) {
        const at = sand[Math.floor(((i + game.rng.next()) / n) * Math.min(sand.length, 26))];
        later(0.5 + at.d * 0.16, () => { getShow().flop(at.x, at.y); fish(at.x, at.y, FISH); });
      }
    },
  };

  return {
    find,
    /** The good it does the player's name, in place of the miracle's own weight. */
    weight: (j) => LIFTS[j.what],
    play(j, big) {
      PLAY[j.what](j, big);
      events.emit('delight', { what: j.what, x: j.x, y: j.y, r: j.r });
    },
  };
}
