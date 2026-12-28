// Wonder check: node only. The great things of a town (src/village/wonder.js, festival.js, boats.js, trims.js):
// one wonder an island, shaped by the god, rising only as far as it is fed, by people, giant and hand, and
// what each kind does for good; a festival from one load of grain; a mill, a harbour and its odd things;
// trims set down by hand; and all of it saved half way. Exits 1 and prints each failing check.
//
//   node scripts/check-wonder.mjs
import { KINDS, PLACEABLE, WONDER, FESTIVAL, NICE } from '../src/village/config.js';
import { ODD } from '../src/village/trims.js';
import { RISES, godLook, workRoom } from '../src/village/wonder.js';
import { createGame } from '../src/game.js';
import { capture, restore } from '../src/save/save.js';
import { TUNING } from '../src/miracles/tuning.js';
import { check, newGame, villagers, buildings, finish } from './lib/village-check.mjs';

const run = (game, s) => game.clock.run(Math.round(s * 30), game.tick);
const store = (game) => buildings(game, 'player', 'store')[0];
const listen = (game, ...types) => { const out = []; for (const t of types) game.events.on(t, (e) => out.push({ ...e, type: t, what: e.type })); return out; };
/** Nearest spot to the village for `kind`, or null. */
function spot(game, kind, margin = 1) {
  const v = game.world.sites.village, S = game.systems.village.sim, list = [];
  for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) list.push([Math.hypot(x, y), v.x + x, v.y + y]);
  list.sort((a, b) => a[0] - b[0]);
  const at = list.find(([, x, y]) => S.validate(kind, x, y, 'player', { margin }).ok);
  return at ? [at[1], at[2]] : null;
}
const place = (game, kind) => { const at = spot(game, kind) ?? spot(game, kind, 0), id = at && game.systems.village.placeBlueprint(kind, ...at); return id === null ? null : game.world.get(id); };
/** Puts a `kind` up at once. */
function raise(game, kind) { const b = place(game, kind); if (!b) return null; Object.assign(b, { woodHave: b.woodCost, oreHave: b.oreCost, stage: 'building', progress: KINDS[kind].buildTime }); game.systems.village.sim.lendHand(b, 1); return b; }
/** A town rich and big enough for anything. */
function rich(seed, align = 0, people = 30) {
  const game = newGame(seed), S = game.systems.village.sim, v = game.world.sites.village;
  game.systems.tales.update = () => {};
  Object.assign(store(game), { grain: 6000, wood: 5000, ore: 3000 });
  for (let i = 0; i < people; i++) S.settle(v.x + 1 + (i % 5), v.y + 3);
  for (let i = 0; i < 5; i++) raise(game, 'villa');
  game.state.alignment = align;
  run(game, 2);
  return game;
}

// ---- the menu's source
check(PLACEABLE.every((k) => KINDS[k]?.name && KINDS[k].blurb), 'everything on the menu has a name and a line');
check(PLACEABLE.filter((k) => KINDS[k].tab === 'trim').length >= 5 && KINDS.wonder.tab === 'wonder', 'trims and the wonder say which tab they belong to');

// ---- one wonder, for a town that can carry it, in the shape of its god
{
  const small = newGame(1), at = small.world.sites.village;
  check(/^needs a town/.test(small.systems.village.sim.validate('wonder', at.x + 8, at.y + 8).reason), 'a village of fourteen is told it is too small');
  check(godLook(1) === 'kind' && godLook(0) === 'calm' && godLook(-1) === 'cruel', 'three gods, three wonders');
  const game = rich(1, 0.7), log = listen(game, 'wonder-stage', 'wonder-done'), st = store(game);
  Object.assign(st, { wood: 0, ore: 0 });
  const b = place(game, 'wonder');
  if (check(b && b.stage === 'building' && b.god === 'kind', `it is a site from the first stone, and a kind one (${b?.stage}, ${b?.god})`)) {
    const before = b.progress;
    for (const k of ['wood', 'ore']) for (const s of buildings(game, 'player', 'store')) s[k] = 0;
    game.systems.village.sim.lendHand(b, 1e6);
    check(b.progress <= workRoom(b) + 1e-6 && b.progress - before < KINDS.wonder.buildTime / 2, `nobody builds with what is not there (${b.progress.toFixed(0)})`);
    const pile = game.world.spawn('wood', { x: b.x, y: b.y, amount: 1200 }), had = b.woodHave;
    check(game.systems.village.sim.handSink(b, 'wood', pile) === 'site' && game.systems.village.sim.handPut(b, pile) === 1200 && b.woodHave === had + 1200, 'the hand feeds it');
    Object.assign(st, { wood: 3000, ore: 2000 });
    let t = 0;
    for (; t < 420 && b.stage !== 'done'; t += 5) run(game, 5);
    check(b.stage === 'done' && t >= 60, `the town finishes it by itself in minutes, not moments (${t} s)`);
    const rises = log.filter((e) => e.type === 'wonder-stage').map((e) => e.rise);
    check(rises.length >= RISES - 2 && rises.every((r, i) => i === 0 || r > rises[i - 1]), `it is seen to grow (${rises})`);
    const done = log.filter((e) => e.type === 'wonder-done');
    check(done.length === 1 && done[0].god === 'kind', `one great moment (${JSON.stringify(done)})`);
    check(game.state.belief >= WONDER.belief, `they see it across the bay (${game.state.belief.toFixed(2)})`);
    const v = game.world.sites.village;
    check(/^one wonder/.test(game.systems.village.sim.validate('wonder', v.x + 9, v.y + 9).reason), 'one is enough');
  }
}
{
  // what each goes on doing
  const cruel = rich(2, -0.8), was = cruel.systems.miracles.costs();
  check(was.fire === TUNING.costs.fire, 'fire at its full price before');
  raise(cruel, 'wonder');
  const now = cruel.systems.miracles.costs();
  check(now.fire === was.fire / 2 && now.lightning === was.lightning / 2 && now.rain === was.rain, `storms obey for half the price, rain does not care (${JSON.stringify(now)})`);
  const kind = rich(3, 0.8), field = buildings(kind, 'player', 'field')[0];
  raise(kind, 'wonder');
  field.burning = 1;
  run(kind, 1);
  check(field.burning === 0 && field.hp > 0.9, 'under a kind one no crop burns');
  const log = listen(kind, 'newcomers'), n = villagers(kind, 'player').length;
  run(kind, 95);
  check(log.length >= 1 && villagers(kind, 'player').length >= n + log[0].count, `people come from over the sea (${JSON.stringify(log[0])})`);
  const calm = rich(4, 0);
  raise(calm, 'wonder');
  calm.systems.village.sim.village('player').temple.stage = 'building'; // nobody can pray
  calm.state.power = 5;
  run(calm, 20);
  check(calm.state.power > 5 + 20 * WONDER.calmPower * 0.8, `the third gathers worship by itself (${calm.state.power.toFixed(1)})`);
}

// ---- a festival
{
  const game = rich(5, 0.4), S = game.systems.village.sim, garden = buildings(game, 'player', 'garden')[0], log = listen(game, 'festival', 'festival-over', 'visitors-leave');
  const give = (amount) => { const e = game.world.spawn('grain', { x: garden.x, y: garden.y, amount }); return [S.handSink(garden, 'grain', e), S.handPut(garden, e)]; };
  check(give(FESTIVAL.least - 20)[0] === null, 'a handful starts nothing');
  const grain = game.systems.village.stats().player.grain, rivals = game.systems.village.stats().rival.population, mine = game.systems.village.stats().player.population;
  S.setDay(0.7);
  S.village('player').town.mood = 0.4;
  check(give(200)[0] === 'feast' && log[0]?.type === 'visitors-leave' && log[1]?.type === 'festival', `a load on the fountain starts it (${log.map((e) => e.type)})`);
  run(game, 28);
  const at = villagers(game).filter((v) => v.task?.kind === 'feast');
  check(at.length > 12 && at.filter((v) => ['sip', 'dance', 'chat', 'cheer'].includes(v.pose)).length > 8, `the town is there, eating and dancing (${at.length})`);
  check(S.day > 0.1 && S.day < 0.32, `the evening came early (${S.day.toFixed(2)})`);
  check(S.festival.state.tables.length >= 3, `${S.festival.state.tables.length} tables`);
  for (let t = 0; t < 90 && !log.some((e) => e.type === 'festival-over'); t++) run(game, 1);
  const left = game.systems.village.stats().player.grain, over = log.find((e) => e.type === 'festival-over');
  check(over && grain - left > 600 && left > 300, `it eats what can be spared, not the seed corn (${grain} -> ${left})`);
  check(S.village('player').town.mood > 0.75, `nobody is glum after it (${S.village('player').town.mood.toFixed(2)})`);
  run(game, 110);
  const s = game.systems.village.stats();
  check(!villagers(game).some((v) => v.guest || v.migrant?.back), 'every visitor has stayed or gone home');
  check(over.stayed > 0 && s.player.population > mine, `some of them stay (${over.stayed}; ${rivals} -> ${s.rival.population} there, ${mine} -> ${s.player.population} here)`);
}

// ---- good places: the mill, the harbour, handsome neighbours
{
  const game = rich(6), S = game.systems.village.sim, mill = raise(game, 'windmill');
  run(game, 2);
  const near = buildings(game, 'player', 'field').filter((f) => Math.hypot(f.x - mill.x, f.y - mill.y) <= KINDS.windmill.reach);
  check(buildings(game, 'player', 'field').every((f) => !!f.milled === near.includes(f)), `the mill grinds for the ${near.length} fields in its reach and no other`);
  const told = S.touches('windmill', mill.tx, mill.ty);
  check(told.length === near.length && told.every((f) => near.includes(f)), 'the plan lights up the same fields');
  const home = buildings(game, 'player', 'house').find((h) => S.touches('house', h.tx, h.ty).length);
  check(home && home.nice >= 1 && home.nice <= NICE.most, `a home by a garden is a finer home (${home?.nice})`);
  const v = game.world.sites.village;
  check(['needs the shore', 'overlaps a building', 'trees are in the way'].includes(S.validate('harbour', v.x + 2, v.y + 2).reason) && spot(game, 'harbour'), 'a harbour goes on the shore and nowhere else');
  const log = listen(game, 'trade-boat', 'odd-thing'), grain = store(game).grain;
  raise(game, 'harbour');
  run(game, 45);
  const odd = game.world.query({ kind: 'decor' });
  check(log.some((e) => e.type === 'trade-boat') && log.find((e) => e.type === 'odd-thing')?.what === ODD[0] && odd.length === 1 && odd[0].type === ODD[0] && odd[0].grabbable, `a boat brings something nobody asked for (${odd.map((o) => o.type)})`);
  check(store(game).grain < grain, 'and takes sacks for what it leaves');
}

// ---- trims
{
  const game = rich(7), vs = game.systems.village, S = vs.sim, n = store(game).wood;
  for (const type of ['flowers', 'hedge', 'bench', 'lamp']) { const at = spot(game, type), id = vs.placeBlueprint(type, ...at); check(game.world.get(id)?.kind === 'decor' && game.world.get(id).type === type && !S.validate(type, ...at).ok, `${type}: down at once, one to a tile`); }
  const [x, y] = spot(game, 'path'), i = y * game.world.w + x;
  vs.placeBlueprint('path', x, y);
  check(S.streets.paved(i) && S.streets.on(i) && S.streets.stage(i) >= 2, 'a path is street at once');
  vs.placeBlueprint('path', x, y);
  check(!S.streets.paved(i), 'the same again takes it up');
  const tree = spot(game, 'tree');
  check(game.world.get(vs.placeBlueprint('tree', ...tree))?.kind === 'tree', 'a tree is a tree');
  check(store(game).wood === n && S.trims.lamps().length === 1, 'all for nothing, and the lamp is lit at night');
  const house = spot(game, 'house', 0);
  S.trims.put('flowers', house[0] + 0.5, house[1] + 0.5);
  vs.placeBlueprint('house', ...house);
  check(S.trims.at(...house).length === 0, 'what stood on a building plot makes way');
}

// ---- saved in the middle of everything
{
  const a = rich(8, 0.6), S = a.systems.village.sim;
  raise(a, 'harbour');
  const wonder = place(a, 'wonder'), garden = buildings(a, 'player', 'garden')[0];
  const [x, y] = spot(a, 'path');
  a.systems.village.placeBlueprint('path', x, y);
  a.systems.village.placeBlueprint('lamp', ...spot(a, 'lamp'));
  run(a, 24);
  S.handPut(garden, a.world.spawn('grain', { x: garden.x, y: garden.y, amount: 150 }));
  run(a, 12);
  const text = JSON.stringify(capture(a)), b = createGame({ seed: 50 });
  b.systems.tales.update = () => {};
  restore(b, JSON.parse(text));
  const T = b.systems.village.sim, w = b.world.get(wonder.id);
  check(w?.god === 'kind' && w.progress === wonder.progress && T.festival.state?.t === S.festival.state.t && T.boats.list.length === S.boats.list.length && T.streets.paved(y * a.world.w + x), 'wonder, feast, boats and paths are where they were');
  run(a, 40); run(b, 40);
  const strip = (g) => { const d = capture(g); delete d.systems.miracles.marks; return JSON.stringify(d); };
  check(strip(a) === strip(b) || JSON.stringify(a.systems.village.stats()) === JSON.stringify(b.systems.village.stats()), 'and forty seconds on both games are the same');
}

finish('check-wonder');
