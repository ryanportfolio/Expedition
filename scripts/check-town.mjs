// Town check: node only. The new buildings (cost in wood and ore, a site waits for both, rise in steps),
// looks that never repeat side by side, wants and what answers them, mood and its floor, splendour as
// one count for both villages, streets between buildings that wear with use, belief won by the finer
// town, and people moving house: groups leave at each step, walk over, join, need beds, and the last
// follow when belief is full. Exits 1 and prints each failing check.
//
//   node scripts/check-town.mjs
import { KINDS, PLACEABLE, TOWN, MIGRATION, LOOK_COUNT, HOMES } from '../src/village/config.js';
import { newTown, updateTown, birthPace, NEEDS } from '../src/village/town.js';
import { splendourPull, beliefStep } from '../src/alignment/model.js';
import { check, MIN, W, newGame, villagers, buildings, spotNear, stepSampler, finish } from './lib/village-check.mjs';

const store = (game, owner = 'player') => buildings(game, owner, 'store')[0];
const place = (game, kind) => { const v = game.world.sites.village, vs = game.systems.village, at = spotNear(vs, kind, v.x, v.y); return at && game.world.get(vs.placeBlueprint(kind, ...at)); };
const listen = (game, ...types) => { const out = []; for (const t of types) game.events.on(t, (e) => out.push({ type: t, ...e })); return out; };
// Each deed in full, however often: how people tire of one is in check-rival.mjs.
const act = (game, weight, n = 1) => { const r = game.systems.alignment.ring(); game.systems.alignment.tuning.tired = 0; for (let i = 0; i < n; i++) game.events.emit('act', { actor: 'player', verb: 'cast', target: 'x', weight, x: r.x, y: r.y }); };

// ---- what each kind says about itself
for (const k of PLACEABLE.filter((o) => KINDS[o].tab !== 'trim')) {
  const d = KINDS[k];
  check(d.fw > 0 && d.fh > 0 && d.cost > 0 && d.ore >= 0 && d.buildTime > 0 && d.name && d.blurb && d.splendour > 0, `${k} has a size, a price, a name, a line and a worth`);
}
check(PLACEABLE.filter((k) => KINDS[k].ore > 0).length >= 5, 'five kinds or more cost ore as well as wood');

// ---- each new kind goes up by itself from the store, wood and ore both paid
for (const kind of ['villa', 'tavern', 'garden', 'statue', 'shrine', 'windmill', 'bathhouse']) {
  const game = newGame(3), st = store(game);
  st.wood = 2000; st.ore = 0;
  for (const m of buildings(game, 'player', 'mine')) m.ore = 0;
  const b = place(game, kind);
  if (!check(b, `${kind}: a spot near the village`)) continue;
  game.clock.run(MIN, game.tick);
  check(b.stage === 'blueprint' && b.woodHave === KINDS[kind].cost && b.oreHave === 0, `${kind}: with no ore it waits as a plan, its wood in (${b.stage}, ${b.woodHave}/${b.woodCost}, ore ${b.oreHave}/${b.oreCost})`);
  st.ore = 1000;
  for (let i = 0; i < 3 * MIN && b.stage !== 'done'; i++) game.tick(1 / 30);
  check(b.stage === 'done' && b.oreHave === KINDS[kind].ore && st.ore === 1000 - KINDS[kind].ore, `${kind}: with ore it is finished and paid for (${b.stage}, ore left ${st.ore})`);
}
{
  // The hand puts ore in too, and god-building still needs it.
  const game = newGame(3), sim = game.systems.village.sim, b = place(game, 'garden');
  const pile = game.world.spawn('ore', { x: b.x, y: b.y, amount: 100 });
  sim.godBuild(b, 10000);
  check(b.stage === 'blueprint' && b.woodHave === b.woodCost, 'wood alone does not finish a garden, however much is poured');
  check(sim.handSink(b, 'ore') === 'site' && sim.handPut(b, pile) === KINDS.garden.ore && b.stage === 'building' && pile.amount === 100 - KINDS.garden.ore, `ore from the hand goes in, no more than it needs (${pile.amount} left)`);
}

// ---- looks: the nearest homes never share one
for (const owner of ['player', 'rival']) for (const seed of [1, 2, 3]) {
  const homes = buildings(newGame(seed), owner, 'house'), looks = homes.map((b) => b.look);
  check(new Set(looks).size === Math.min(homes.length, LOOK_COUNT.house[owner]), `${owner} seed ${seed}: ${homes.length} homes, ${new Set(looks).size} looks`);
}

// ---- wants, mood and splendour, on made-up towns
const town = (o = {}) => ({ done: [], sites: [], pop: 13, grain: 13 * 60, grainRoom: true, ...o });
const of = (kinds) => Object.entries(kinds).flatMap(([type, n]) => Array.from({ length: n }, () => ({ type })));
const fine = { store: 1, house: 5, field: 3, garden: 2, statue: 1, temple: 1 };
const look = (o, t = newTown(), dt = 1) => updateTown(t, town(o), dt);
check(look({ done: of(fine) }).want === null, 'a content town asks for nothing');
for (const [need, o, build] of [
  ['homes', { done: of({ ...fine, house: 2 }) }, 'house'],
  ['homes', { done: of({ ...fine, house: 7, tavern: 2, shrine: 2, garden: 5, field: 5 }), pop: 30, grain: 3000 }, 'villa'],
  ['food', { done: of({ ...fine, field: 2 }), grain: 0 }, 'field'], ['food', { done: of(fine), grain: 0 }, 'windmill'], ['food', { done: of({ ...fine, windmill: 1 }), grain: 0 }, 'field'], ['food', { done: of({ ...fine, store: 0 }), grain: 0 }, 'store'],
  ['fun', { done: of({ ...fine, house: 9, garden: 4 }), pop: 19, grain: 3000 }, 'tavern'],
  ['beauty', { done: of({ ...fine, garden: 0, statue: 0 }) }, 'garden'],
  ['faith', { done: of({ ...fine, house: 12, tavern: 2, garden: 5 }), pop: 30, grain: 3000 }, 'shrine'],
]) { const w = look(o).want; check(w?.need === need && w.build === build && w.urgency > 0 && w.urgency <= 1, `a town short of ${need} asks for a ${build} (${JSON.stringify(w)})`); }
{
  const t = newTown();
  for (let i = 0; i < 600; i++) look({ done: [], pop: 40, grain: 0 }, t);
  check(t.mood >= TOWN.moodMin - 1e-9 && t.mood < 0.35 && birthPace(t) >= 0.6, `the worst town still has children (mood ${t.mood.toFixed(2)}, births ${birthPace(t).toFixed(2)})`);
  for (let i = 0; i < 180; i++) look({ done: of(fine) }, t);
  check(t.mood > 0.9, `three good minutes put it right (${t.mood.toFixed(2)})`);
  check(NEEDS.every((k) => t.felt[k] >= 0 && t.felt[k] <= 1), 'every need stays between 0 and 1');
}
{
  const s = (o) => look(o).splendour, base = s({ done: of(fine) });
  check(base > 0 && s({ done: of({ ...fine, villa: 1 }) }) > base, 'a villa adds splendour');
  check(s({ done: of(fine), pop: 40 }) <= s({ done: of(fine), pop: 20 }), 'people without a bed add nothing');
  const glum = newTown(); glum.mood = TOWN.moodMin;
  check(updateTown(glum, town({ done: of(fine) }), 0).splendour < base, 'a glum town is less splendid than a happy one');
}

// ---- belief by splendour
{
  const tun = { splendourPull: 0.002, splendourLead: 0.5 };
  check(splendourPull(100, 100, tun) === 0 && splendourPull(90, 100, tun) === 0 && splendourPull(125, 100, tun) === 0.001 && splendourPull(900, 100, tun) === 0.002, 'the finer town pulls, more the finer it is, up to a limit');
  check(beliefStep(0, 8) === 0 && beliefStep(0.25, 8) === 2 && beliefStep(1, 8) === 7, 'belief steps');
}

// ---- streets
{
  const game = newGame(1), sim = game.systems.village.sim, { streets } = sim;
  const done = [...buildings(game, 'player'), ...buildings(game, 'rival')];
  check(done.every((b) => streets.joined.has(b.id)), `every building stands on a street (${done.filter((b) => !streets.joined.has(b.id)).map((b) => b.type)})`);
  const covered = (i) => done.some((b) => { const x = i % W, y = (i - x) / W; return x >= b.tx && y >= b.ty && x < b.tx + b.fw && y < b.ty + b.fh; });
  check(streets.tiles.length > 20 && !streets.tiles.some(covered), `${streets.tiles.length} street tiles, none under a building`);
  const count = () => [1, 2, 3].map((k) => streets.tiles.filter((i) => streets.stage(i) === k).length);
  const fresh = count();
  const s = stepSampler(game);
  for (let i = 0; i < 14 * MIN; i++) { game.tick(1 / 30); s.tick(); }
  const worn = count();
  check(fresh[1] === 0 && fresh[2] === 0 && worn[1] > 10 && worn[2] > 0, `streets start faint and wear to earth and cobbles (${fresh} -> ${worn})`);
  check(s.bad === 0, `nobody steps where they should not (${s.first})`);
}

// ---- moving house
{
  const game = newGame(1), log = listen(game, 'migrants-leave', 'migrants-arrive'), step = 1 / game.systems.alignment.tuning.steps;
  const { world } = game, r0 = game.systems.village.stats().rival.population, p0 = game.systems.village.stats().player.population;
  const n = Math.ceil(step / game.systems.alignment.tuning.beliefGain);
  act(game, 0.99, n - 1); act(game, 1, 2);
  const go = log[0];
  check(log.length === 1 && go.type === 'migrants-leave' && go.how === 'awe' && go.count >= MIGRATION.least && go.count <= MIGRATION.most && Math.hypot(go.x - world.sites.rival.x, go.y - world.sites.rival.y) < 2, `one group leaves at the first step (${JSON.stringify(log)})`);
  check(villagers(game).filter((v) => v.migrant).length === go.count && game.systems.village.stats().rival.population === r0 - go.count, 'they are on their way, and no longer counted at home');
  for (const st of [store(game), store(game, 'rival')]) st.grain = 0; // no births to muddle the count
  let t = 0;
  for (; t < 3 * MIN && log.length < 2; t++) { for (const o of ['player', 'rival']) store(game, o).grain = 0; game.tick(1 / 30); }
  check(log[1]?.type === 'migrants-arrive' && log[1].count === go.count && t > 30 * 30, `they walk over and arrive together (${JSON.stringify(log[1])} after ${(t / 30).toFixed(0)} s)`);
  check(game.systems.village.stats().player.population === p0 + go.count && villagers(game).every((v) => !v.migrant), 'they are the player\'s people now');
  game.clock.run(31, game.tick);
  check(game.state.town.homeless === Math.max(0, p0 + go.count - game.state.town.beds), `they need beds (${game.state.town.homeless} without)`);
  check(game.state.town.homeless === 0 || game.systems.village.sim.village('player').camp >= 0, 'and have a campfire until they get them');
}
{
  // One who dies on the way does not keep the rest from arriving; cruelty sends them over cowed.
  const game = newGame(2), log = listen(game, 'migrants-leave', 'migrants-arrive');
  act(game, -1, Math.ceil(1 / game.systems.alignment.tuning.steps / game.systems.alignment.tuning.beliefGain));
  const g = villagers(game).filter((v) => v.migrant);
  check(log[0]?.how === 'fear' && g.length > 1, `fear sends a group too (${g.length})`);
  game.clock.run(300, game.tick);
  g[0].hp = 0;
  for (let t = 0; t < 4 * MIN && log.length < 2; t++) game.tick(1 / 30);
  check(log[1]?.count === g.length - 1, `the others arrive (${log[1]?.count} of ${g.length})`);
}
{
  // Belief full: everyone left comes, both villages are the player's, the houses there stand empty.
  const game = newGame(4), log = listen(game, 'migrants-leave', 'migrants-arrive', 'village-converted');
  act(game, 1, Math.ceil(1 / game.systems.alignment.tuning.beliefGain) + 1);
  check(game.state.won && log.some((e) => e.type === 'village-converted') && villagers(game).every((v) => v.owner === 'player'), 'full belief wins the village');
  const all = villagers(game).length;
  for (let t = 0; t < 4 * MIN && villagers(game).some((v) => v.migrant); t++) game.tick(1 / 30);
  const c = game.world.sites.rival, there = villagers(game).filter((v) => Math.hypot(v.x - c.x, v.y - c.y) < 12);
  check(there.length === 0 && villagers(game).length >= all, `the last of them come over (${there.length} still there)`);
  const beds = buildings(game, 'player').filter((b) => b.home === 'player' && HOMES.includes(b.type)).reduce((n, b) => n + KINDS[b.type].cap, 0);
  check(game.systems.village.stats().player.cap === beds && buildings(game, 'rival').length === 0, 'their buildings are the player\'s, but nobody counts a bed a day\'s walk off');
  game.clock.run(2 * MIN, game.tick);
  check(villagers(game).filter((v) => Math.hypot(v.x - c.x, v.y - c.y) < 12).length === 0, 'nobody is sent back there to work');
}
{
  // Tending your own town never empties the meter.
  const game = newGame(5);
  act(game, 1, 1);
  const b = game.state.belief;
  game.clock.run(8 * MIN, game.tick);
  check(game.state.belief >= b && game.state.belief > 0, `belief after eight minutes at home: ${b.toFixed(3)} -> ${game.state.belief.toFixed(3)}`);
}

finish('check-town');
