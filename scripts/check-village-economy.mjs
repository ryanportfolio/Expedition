// Village economy check: one store for grain, wood and ore with a cap on each, the mine and its miners,
// forests that regrow, ore salvage, jobs set by hand. Node only. Exits 1 and prints each failing check.
//
//   node scripts/check-village-economy.mjs
import { removeTree } from '../src/village/sim.js';
import { getSprite } from '../src/art/registry.js';
import { VILLAGE, KINDS } from '../src/village/config.js';
import { check, MIN, W, newGame, villagers, buildings, finish } from './lib/village-check.mjs';

// ---------------------------------------------------------------------------------------------
// 19. Step 3 economy (docs/gameplay-spec.md): one store for grain, wood and ore with a cap on each;
// a finite mine near each village that miners work while the ore stock is under oreTarget;
// foresters replant; saplings grow; forests spread back toward their starting size; rain seeds
// saplings and the rain miracle grows them; a store wreck salvages its ore; the same seed replays
// the same forests and stocks.
{
  const game = newGame(1);
  const vs = game.systems.village, { world } = game;
  const mine = buildings(game, 'player', 'mine')[0];
  const playerOreCarried = () => world.query({ kind: 'ore' }).filter((it) => world.get(it.carriedBy)?.owner === 'player').reduce((s, it) => s + it.amount, 0);
  buildings(game, 'player', 'store')[0].ore = 0;
  game.clock.run(1 * MIN, game.tick);
  const s2 = vs.stats().player;
  check(s2.jobs.miner >= 1 && s2.ore > 0 && VILLAGE.mineOre - mine.ore === s2.oreMined && s2.ore + playerOreCarried() === s2.oreMined,
    `miners carry ore from the mine to the store (${s2.jobs.miner} miners, store ore ${s2.ore} + ${playerOreCarried()} carried, mine ${mine.ore} of ${VILLAGE.mineOre}, mined ${s2.oreMined})`);
  game.clock.run(6 * MIN, game.tick);
  const s8 = vs.stats().player;
  check(s8.ore >= VILLAGE.oreTarget && s8.ore <= VILLAGE.oreTarget + VILLAGE.minersPerMine * VILLAGE.oreLoad && s8.jobs.miner === 0,
    `with nothing to spend ore on, mining stops at oreTarget (ore ${s8.ore}, target ${VILLAGE.oreTarget}, ${s8.jobs.miner} miners)`);
  // A villager dropped at the mine becomes a miner.
  const v = villagers(game, 'player').find((u) => u.hp > 0 && u.job !== 'miner');
  world.move(v, mine.x, mine.y, world.heightAt(mine.x, mine.y));
  game.events.emit('landed', { entityId: v.id, speed: 0.5 });
  check(v.job === 'miner' && v.byHand, `a villager dropped at the mine mines (${v.job}, by hand ${v.byHand})`);
  // The mine is no finished building of the town: it does not widen where the player may build.
  // Spots within 3 tiles of it that neither temple nor any other finished building reaches stay out
  // of range.
  const others = world.query({ kind: 'building' }).filter((b) => b.stage === 'done' && b.type !== 'mine');
  const temples = others.filter((b) => b.type === 'temple');
  const reached = (x, y) => temples.some((t) => Math.hypot(t.x - x, t.y - y) <= VILLAGE.influenceR) ||
    others.some((b) => Math.hypot(b.x - x, b.y - y) <= VILLAGE.buildingInfluenceR);
  const spots = [];
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (!reached(mine.x + dx, mine.y + dy)) spots.push([mine.x + dx, mine.y + dy]);
  const widened = spots.filter(([x, y]) => vs.sim.inTown(x, y));
  check(spots.length >= 5 && widened.length === 0, `the mine does not extend the village influence (${widened.length} of ${spots.length} spots beside it count as town)`);
}
{
  // The mine runs out: its last ore goes to the store, it says so once, and no one mines it after.
  const game = newGame(2);
  const vs = game.systems.village, { world } = game;
  const mine = buildings(game, 'player', 'mine')[0];
  mine.ore = 250;
  buildings(game, 'player', 'store')[0].ore = 0;
  let empties = 0;
  game.events.on('mine-empty', (p) => { if (p.buildingId === mine.id) empties++; });
  game.clock.run(4 * MIN, game.tick);
  const s = vs.stats().player;
  check(mine.ore === 0 && empties === 1 && s.ore === 250 && s.jobs.miner === 0,
    `a mine worked out: ore ${mine.ore} left, ${empties} mine-empty event, all 250 in the store (${s.ore}), ${s.jobs.miner} miners after`);
  // Loose ore in the village is still brought in once the mine is worked out (Codex review, PR #9:
  // only miners take loose ore, and none were dealt without ore in a mine).
  const store = buildings(game, 'player', 'store').find((b) => b.stage === 'done');
  const at = { x: store.x + 3, y: store.y + 2 };
  const pile = world.spawn('ore', { x: at.x, y: at.y, z: world.heightAt(at.x, at.y), vx: 0, vy: 0, vz: 0, amount: 250, grabbable: true, carriedBy: null, madeBy: 'village' });
  const o0 = vs.stats().player.ore;
  game.clock.run(2 * MIN, game.tick);
  check(!world.get(pile.id) && vs.stats().player.ore === o0 + 250, `with the mine worked out, a 250-ore pile in the village is carried to the store (${world.get(pile.id) ? 'still lying' : 'taken'}, store ${o0} -> ${vs.stats().player.ore})`);
  // Ore within workRadius of the village centre but outside the influence (beside the mine, which
  // stands outside it) is brought in as well.
  const vill = vs.sim.village('player');
  let byMine = null;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(mine.x) + dx + 0.5, y = Math.floor(mine.y) + dy + 0.5;
    if (!byMine && Math.hypot(x - vill.cx, y - vill.cy) <= VILLAGE.workRadius && !vs.sim.inTown(x, y) && vs.sim.paths.walkable(Math.floor(x), Math.floor(y))) byMine = { x, y };
  }
  const minePile = byMine && world.spawn('ore', { x: byMine.x, y: byMine.y, z: world.heightAt(byMine.x, byMine.y), vx: 0, vy: 0, vz: 0, amount: 100, grabbable: true, carriedBy: null, madeBy: 'village' });
  const oM = vs.stats().player.ore;
  if (minePile) game.clock.run(2 * MIN, game.tick);
  check(minePile && !world.get(minePile.id) && vs.stats().player.ore === oM + 100,
    `a 100-ore pile by the mine, outside the influence, is carried in (${!minePile ? 'no spot found' : world.get(minePile.id) ? 'still lying' : 'taken'}, store ${oM} -> ${vs.stats().player.ore})`);
  // Ore by an outlying store, past workRadius of the village centre but inside the influence, is
  // brought in too (Codex review, PR #9: only ore within workRadius of the centre was). Stores are
  // placed outward, each counted as finished, until one stands more than 2 tiles past workRadius.
  const R = VILLAGE.workRadius + 12;
  let edge = null;
  for (let n = 0; n < 6 && !edge; n++) {
    let far = null;
    for (let ty = Math.floor(vill.cy) - R; ty <= vill.cy + R; ty++) for (let tx = Math.floor(vill.cx) - R; tx <= vill.cx + R; tx++) {
      const d = Math.hypot(tx + 0.5 - vill.cx, ty + 0.5 - vill.cy);
      if ((!far || d > far.d) && vs.validate('store', tx, ty).ok) far = { tx, ty, d };
    }
    if (!far) break;
    const b = world.get(vs.placeBlueprint('store', far.tx, far.ty));
    b.stage = 'done';
    if (far.d > VILLAGE.workRadius + 2) edge = b;
  }
  let spot = null;
  for (let dy = -3; dy <= 3 && edge; dy++) for (let dx = -3; dx <= 3; dx++) {
    const x = Math.floor(edge.x) + dx + 0.5, y = Math.floor(edge.y) + dy + 0.5;
    const d = Math.hypot(x - vill.cx, y - vill.cy);
    if (d > VILLAGE.workRadius + 1 && vs.sim.inTown(x, y) && vs.sim.paths.walkable(Math.floor(x), Math.floor(y)) && (!spot || d > spot.d)) spot = { x, y, d };
  }
  const outer = spot && world.spawn('ore', { x: spot.x, y: spot.y, z: world.heightAt(spot.x, spot.y), vx: 0, vy: 0, vz: 0, amount: 250, grabbable: true, carriedBy: null, madeBy: 'village' });
  const o1 = vs.stats().player.ore;
  if (outer) game.clock.run(3 * MIN, game.tick);
  check(outer && !world.get(outer.id) && vs.stats().player.ore === o1 + 250,
    `a 250-ore pile by an outlying store ${spot?.d.toFixed(1) ?? '?'} tiles from the village centre is carried in (${!outer ? 'no outlying spot found' : world.get(outer.id) ? 'still lying' : 'taken'}, store ${o1} -> ${vs.stats().player.ore})`);
  // Ore past workRadius and outside the influence stays where it lies: no miner is dealt for it.
  let beyond = null;
  for (let dy = -8; dy <= 8 && edge; dy++) for (let dx = -8; dx <= 8; dx++) {
    const x = Math.floor(edge.x) + dx + 0.5, y = Math.floor(edge.y) + dy + 0.5;
    const d = Math.hypot(x - edge.x, y - edge.y);
    if (Math.hypot(x - vill.cx, y - vill.cy) > VILLAGE.workRadius + 1 && !vs.sim.inTown(x, y) && vs.sim.paths.walkable(Math.floor(x), Math.floor(y)) && (!beyond || d < beyond.d)) beyond = { x, y, d };
  }
  const away = beyond && world.spawn('ore', { x: beyond.x, y: beyond.y, z: world.heightAt(beyond.x, beyond.y), vx: 0, vy: 0, vz: 0, amount: 250, grabbable: true, carriedBy: null, madeBy: 'village' });
  let maxMiners = 0;
  for (let t = 0; away && t < 3 * MIN; t++) { game.tick(1 / 30); maxMiners = Math.max(maxMiners, vs.stats().player.jobs.miner); }
  check(away && world.get(away.id) && maxMiners === 0,
    `a 250-ore pile outside the influence and past workRadius stays (${!away ? 'no spot found' : world.get(away.id) ? 'still lying' : 'taken'}, ${beyond?.d.toFixed(1) ?? '?'} tiles from the edge store, at most ${maxMiners} miners)`);
}
{
  // The store's cap: grain beyond storeCap is not taken in, and with every store full of grain no one
  // farms (the crop waits in the fields).
  const game = newGame(3);
  const vs = game.systems.village, { world } = game;
  const store = buildings(game, 'player', 'store')[0];
  store.grain = VILLAGE.storeCap - 30;
  let most = 0;
  for (let i = 0; i < 3 * MIN; i++) { game.tick(1 / 30); most = Math.max(most, store.grain); }
  const s = vs.stats().player;
  check(most <= VILLAGE.storeCap && store.grain >= VILLAGE.storeCap - 30 - 400 && s.jobs.farmer === 0,
    `a store never holds more than storeCap grain (most ${most}, cap ${VILLAGE.storeCap}), and a full store sends no one to farm (${s.jobs.farmer} farmers)`);
}
{
  // Foresters replant: every tree felled outside town land has a sapling of its kind where it stood;
  // trees felled on town land (either village's influence) leave it clear for building, as before
  // step 3. Saplings grow 1/treeGrowTime a second.
  const game = newGame(1);
  const { world } = game;
  const vs = game.systems.village;
  const before = new Map(world.query({ kind: 'tree' }).map((t) => [t.id, { x: t.x, y: t.y, species: t.species, town: vs.sim.inTown(t.x, t.y) }]));
  for (const owner of ['player', 'rival']) buildings(game, owner, 'store')[0].wood = 0;
  const gone = []; // judged as each tree falls: a town grows, and its land with it
  game.events.on('tree-felled', ({ tree: t }) => { if (before.has(t.id)) gone.push({ x: t.x, y: t.y, species: t.species, town: vs.sim.inTown(t.x, t.y) }); });
  // Two minutes: a sapling is half grown after that, and may be felled again itself.
  for (let m = 0; m < 2; m++) { for (const owner of ['player', 'rival']) buildings(game, owner, 'store')[0].wood = 0; game.clock.run(MIN, game.tick); }
  const now = world.query({ kind: 'tree' });
  const sapling = (t) => now.some((n) => !before.has(n.id) && n.species === t.species && Math.abs(n.x - t.x) < 1e-9 && Math.abs(n.y - t.y) < 1e-9);
  const wild = gone.filter((t) => !t.town), town = gone.filter((t) => t.town);
  check(wild.length >= 2 && wild.every(sapling), `foresters replant: ${wild.filter(sapling).length} of ${wild.length} trees felled outside town land have a sapling of their kind on their spot`);
  check(town.length >= 2 && !town.some(sapling), `trees felled on town land are not replanted (${town.filter(sapling).length} of ${town.length})`);
  const young = now.filter((t) => !before.has(t.id) && t.growth < 0.4);
  const g0 = new Map(young.map((t) => [t.id, t.growth]));
  game.clock.run(60 * 30, game.tick);
  const grew = young.filter((t) => world.get(t.id) && Math.abs(t.growth - g0.get(t.id) - 60 / VILLAGE.treeGrowTime) < 0.01);
  check(young.length > 0 && grew.length === young.filter((t) => world.get(t.id)).length,
    `saplings grow ${(60 / VILLAGE.treeGrowTime).toFixed(2)} a minute (${grew.length} of ${young.length})`);
  // A sapling the hand moves keeps growing where it is set down; a moved grown tree felled by a
  // forester is not replanted where it lay.
  const s0 = young.find((t) => world.get(t.id));
  s0.held = true; game.tick(1 / 30); s0.held = false; s0.uprooted = true;
  const g1 = s0.growth;
  game.clock.run(30 * 30, game.tick);
  check(s0.growth > g1 + 0.1, `a sapling picked up and set down keeps growing (${g1.toFixed(3)} -> ${s0.growth.toFixed(3)})`);
}
/** Clears up to n trees far from both villages (a wild wood), as the hand would, and returns them. */
function clearWood(game, n) {
  const { world } = game;
  const far = (t) => Math.min(Math.hypot(t.x - world.sites.village.x, t.y - world.sites.village.y), Math.hypot(t.x - world.sites.rival.x, t.y - world.sites.rival.y));
  const list = world.query({ kind: 'tree' }).filter((t) => far(t) > 30).sort((a, b) => a.y - b.y || a.x - b.x).slice(0, n);
  for (const t of list) removeTree(world, t);
  return list;
}
function forestRun(seed) {
  const game = newGame(seed);
  const vs = game.systems.village, { world } = game;
  const cap = vs.stats().treeCap;
  const cleared = clearWood(game, 60);
  const known = new Set(world.query({ kind: 'tree' }).map((t) => t.id));
  // Spots of the trees standing now: a new tree on one of them is a forester's replanting, not spread.
  const spot = (t) => `${t.x},${t.y}`;
  const stood = new Set(world.query({ kind: 'tree' }).map(spot));
  const fresh = [];
  let most = 0, bad = [];
  for (let i = 0; i < 6 * MIN; i++) {
    game.tick(1 / 30);
    if (i % 30) continue;
    const trees = world.query({ kind: 'tree' });
    most = Math.max(most, trees.length);
    for (const t of trees) {
      if (known.has(t.id)) continue;
      known.add(t.id);
      if (stood.has(spot(t))) continue; // replanted
      fresh.push(t);
      const tx = Math.floor(t.x), ty = Math.floor(t.y);
      const nearB = buildings(game, 'player').concat(buildings(game, 'rival')).some((b) => Math.max(0, Math.hypot(Math.max(b.tx - t.x, 0, t.x - (b.tx + b.fw)), Math.max(b.ty - t.y, 0, t.y - (b.ty + b.fh)))) <= VILLAGE.spreadClear);
      if (world.ground[ty * W + tx] !== 3 || nearB || vs.sim.inTown(t.x, t.y)) bad.push(`${t.x.toFixed(1)},${t.y.toFixed(1)}`);
    }
  }
  return { game, cap, cleared, fresh, most, bad, trees: world.query({ kind: 'tree' }).map((t) => `${t.x.toFixed(3)},${t.y.toFixed(3)},${t.species},${t.growth.toFixed(4)}`).join(';'), stats: JSON.stringify(vs.stats()) };
}
{
  const a = forestRun(4), b = forestRun(4);
  const spread = a.fresh.filter((t) => !a.cleared.some((c) => Math.abs(c.x - t.x) < 1e-9 && Math.abs(c.y - t.y) < 1e-9));
  check(spread.length >= 10 && a.most <= a.cap, `forests spread back: ${spread.length} saplings seeded in 6 minutes after 60 trees were cleared, never more than the ${a.cap} the island started with (most ${a.most})`);
  check(a.bad.length === 0, `seeded saplings stand on grass, clear of buildings and off town land${a.bad.length ? ` (${a.bad.slice(0, 5).join(' ')})` : ''}`);
  check(a.trees === b.trees && a.stats === b.stats, 'the same seed replays the same forests, stocks and jobs');
}
{
  // A rock anywhere on a tile keeps saplings off it, wherever on the tile the seed lands (Codex
  // review, PR #9: from a corner point the old radius-1 search missed a rock in the opposite corner).
  const game = newGame(1);
  const vs = game.systems.village, { world } = game;
  let tile = null;
  for (let ty = 20; ty < W - 20 && !tile; ty++) for (let tx = 20; tx < W - 20 && !tile; tx++)
    if (vs.sim.seedable(tx + 0.5, ty + 0.5) && vs.sim.seedable(tx + 0.01, ty + 0.01)) tile = { tx, ty };
  const rock = world.spawn('rock', { x: tile.tx + 0.99, y: tile.ty + 0.99, vx: 0, vy: 0, vz: 0, size: 1, grabbable: true, hp: 1 });
  check(!vs.sim.seedable(tile.tx + 0.01, tile.ty + 0.01) && !vs.sim.seedable(tile.tx + 0.5, tile.ty + 0.5),
    `no sapling on a tile with a rock in its far corner (tile ${tile.tx},${tile.ty}, rock at +0.99)`);
  world.remove(rock.id);
  check(vs.sim.seedable(tile.tx + 0.01, tile.ty + 0.01), 'the same tile takes a sapling once the rock is gone');
}
{
  // Rain seeds saplings on free grass under the cloud, and the rain miracle grows them. Three seeds
  // together: how many take root in one short rain is a matter of luck.
  const all = [], early = [];
  let cast = true, over = 0, parentless = 0;
  for (const seed of [5, 6, 7]) {
    const game = newGame(seed);
    const vs = game.systems.village, { world } = game;
    const c = clearWood(game, 80)[40];
    const ids = new Set(world.query({ kind: 'tree' }).map((t) => t.id));
    const fresh = () => world.query({ kind: 'tree', x: c.x, y: c.y, r: 4 }).filter((t) => !ids.has(t.id));
    game.state.power = VILLAGE.powerCap;
    cast = game.systems.miracles.cast('rain', c.x, c.y) && cast;
    game.clock.run(5 * 30, game.tick);
    early.push(...fresh());
    game.clock.run(5 * 30, game.tick);
    const sprouts = fresh();
    all.push(...sprouts);
    parentless += sprouts.filter((t) => !world.query({ kind: 'tree', x: t.x, y: t.y, r: 2.9 }).some((o) => o !== t && ids.has(o.id))).length;
    if (vs.stats().trees > vs.stats().treeCap) over++;
  }
  check(cast && all.length >= 6, `rain seeds saplings under the cloud (${all.length} in 3 rains of 10 s, ${parentless} with no grown tree beside them)`);
  // Saplings there by mid-rain have 5 s of it left: 5 x growthRate (0.08/s) on top of treeGrowTime.
  check(early.length && early.every((t) => t.growth > 0.35), `the rain miracle grows its saplings (${early.length} sprouted in the first 5 s, growth ${early.map((t) => t.growth.toFixed(2)).join(' ')} at 10 s)`);
  check(over === 0, 'rain never grows the island past its starting tree count');
}
{
  // A blueprint placed over a store wreck sets down the wreck's salvage, as clearing it would.
  const game = newGame(2);
  const vs = game.systems.village, { world } = game;
  const store = buildings(game, 'player', 'store')[0];
  Object.assign(store, { grain: 1000, ore: 400 });
  const wood = Math.floor((store.woodHave + store.wood) * VILLAGE.salvageShare);
  store.hp = 0;
  game.tick(1 / 30);
  const at = { x: store.x, y: store.y };
  const id = vs.placeBlueprint('store', store.tx + 1, store.ty + 1);
  const piles = (kind) => world.query({ kind, x: at.x, y: at.y, r: 0.5 }).reduce((s, it) => s + it.amount, 0);
  check(id !== null && !world.get(store.id) && piles('grain') === 750 && piles('ore') === 300 && piles('wood') === wood,
    `a blueprint over a store wreck leaves its salvage (grain ${piles('grain')}, ore ${piles('ore')}, wood ${piles('wood')})`);
}
{
  // A store wreck: clearing it salvages salvageShare of its ore as a pile on its spot.
  const game = newGame(1);
  const { world } = game;
  const store = buildings(game, 'player', 'store')[0];
  store.ore = 1000;
  store.hp = 0;
  game.tick(1 / 30);
  const at = { x: store.x, y: store.y };
  let pile = null;
  for (let i = 0; i < 5 * MIN && !pile; i++) {
    game.tick(1 / 30);
    if (!world.get(store.id)) pile = world.query({ kind: 'ore', x: at.x, y: at.y, r: 0.5 })[0] ?? 'none';
  }
  check(pile && pile !== 'none' && pile.amount === Math.floor(1000 * VILLAGE.salvageShare),
    `clearing a store wreck leaves its ore salvage on the spot (${pile === 'none' ? 'none' : pile?.amount ?? 'wreck not cleared'}, want ${Math.floor(1000 * VILLAGE.salvageShare)})`);
}

// ---------------------------------------------------------------------------------------------
// Step 4: jobs by hand on top of automatic. A slow drop sets a job for good; a shake clears it; a
// throw sets none; a job whose place is gone goes back to automatic; breeders bring births sooner.
{
  const game = newGame(1);
  const vs = game.systems.village, { world } = game;
  /** Lets villager v go at (x, y) as the hand reports it: `how` is 'drop', 'throw' or 'shake'. */
  const letGo = (v, x, y, how = 'drop') => {
    world.move(v, x, y, world.heightAt(x, y));
    game.events.emit('release', { entityId: v.id, kind: 'villager', x, y, z: v.z, vx: 0, vy: 0, vz: 0, thrown: how === 'throw', shaken: how === 'shake' });
    game.events.emit('landed', { entityId: v.id, speed: 0.5 });
  };
  const fields = buildings(game, 'player', 'field');
  const autoFarmers = Math.min(fields.length, villagers(game, 'player').length);
  // Four villagers dropped on the fields: more farmers than automatic assignment deals (one per field).
  const four = villagers(game, 'player').filter((v) => v.job !== 'farmer').slice(0, 4);
  four.forEach((v, i) => letGo(v, fields[i % fields.length].x, fields[i % fields.length].y));
  check(four.every((v) => v.job === 'farmer' && v.byHand), `dropped on a field: a farmer by hand (${four.map((v) => `${v.job}/${v.byHand}`).join(', ')})`);
  game.clock.run(3 * MIN, game.tick);
  const farmers = vs.stats().player.jobs.farmer;
  check(four.every((v) => v.job === 'farmer' && v.byHand) && farmers >= 4 && farmers > autoFarmers,
    `a job set by hand outlasts the old 90 s lock and automatic assignment (after 3 min: ${farmers} farmers, automatic deals ${autoFarmers}; ${four.map((v) => v.job).join(', ')})`);
  // The villagers show it: the village draws a hand-set villager with the glow, and only those.
  game.systems.village.draw({});
  const looks = (v, glow) => getSprite('villager', { job: v.job, pose: v.pose, frame: v.frame, facing: v.facing, owner: v.owner, glow });
  const plain = villagers(game, 'player').find((v) => !v.byHand);
  check(four[0].sprite === looks(four[0], true) && looks(four[0], true) !== looks(four[0], false) && plain.sprite === looks(plain, false),
    'the village draws a hand-set villager with its glow and the others without');

  // A shake clears the job and hands the villager back: landing by a field does not set it again.
  const shaken = four[0];
  letGo(shaken, fields[0].x, fields[0].y, 'shake');
  check(!shaken.byHand, `a shake clears a hand-set job (by hand ${shaken.byHand})`);
  game.clock.run(MIN, game.tick);
  check(!shaken.byHand, `the shaken villager stays under automatic assignment (job ${shaken.job}, by hand ${shaken.byHand})`);
  // A throw that lands by the mine sets no job.
  const mine = buildings(game, 'player', 'mine')[0];
  const thrown = villagers(game, 'player').find((v) => !v.byHand && v.job !== 'miner' && v.hp > 0);
  const before = thrown.job;
  letGo(thrown, mine.x, mine.y, 'throw');
  check(thrown.job === before && !thrown.byHand, `a throw sets no job (${before} -> ${thrown.job}, by hand ${thrown.byHand})`);
  // A job whose place is gone goes back to automatic assignment: a miner by hand at a worked-out mine.
  letGo(thrown, mine.x, mine.y);
  check(thrown.job === 'miner' && thrown.byHand, `a slow drop by the mine makes a miner by hand (${thrown.job}, ${thrown.byHand})`);
  // A fire on the mine is not the mine gone (Codex review: usable() cleared the job while it burned).
  mine.burning = 1;
  game.clock.run(3 * 30, game.tick);
  check(thrown.job === 'miner' && thrown.byHand, `a hand-set miner keeps the job while the mine burns (${thrown.job}, by hand ${thrown.byHand})`);
  mine.burning = 0;
  mine.ore = 0;
  game.clock.run(3 * 30, game.tick);
  check(!thrown.byHand, `a hand-set miner goes back to automatic once the mine is worked out (job ${thrown.job}, by hand ${thrown.byHand})`);
}
{
  // Breeders: dropped on a house, or next to another adult away from any building; births come sooner.
  const births = (breed) => {
    const game = newGame(1);
    const { world } = game;
    const store = buildings(game, 'player', 'store')[0];
    store.grain = 20000;
    const houses = buildings(game, 'player', 'house');
    const list = villagers(game, 'player').slice(0, breed);
    list.forEach((v, i) => {
      const h = houses[i % houses.length];
      world.move(v, h.x, h.y, world.heightAt(h.x, h.y));
      game.events.emit('release', { entityId: v.id, kind: 'villager', x: h.x, y: h.y, z: v.z, vx: 0, vy: 0, vz: 0, thrown: false, shaken: false });
    });
    const ok = list.every((v) => v.job === 'breeder' && v.byHand);
    const n0 = villagers(game, 'player').length;
    game.clock.run(MIN, game.tick);
    return { ok, born: villagers(game, 'player').length - n0, game };
  };
  const cap = KINDS.house.cap;
  KINDS.house.cap = 20; // room in the houses, so births are paced by the timer alone
  let base, bred;
  try { base = births(0); bred = births(4); } finally { KINDS.house.cap = cap; }
  check(bred.ok, 'villagers dropped on houses become breeders by hand');
  check(bred.born >= 2 * base.born + 2, `breeders bring births sooner (1 minute: ${bred.born} born with 4 breeders, ${base.born} with none)`);
  // Next to another adult, clear of every building and tree: a breeder too.
  const game = bred.game, { world } = game;
  const vs = game.systems.village;
  const all = villagers(game, 'player');
  const R = VILLAGE.dropRadius + 1;
  const clear = (x, y) => world.query({ kind: 'building' }).every((b) => Math.hypot(b.x - x, b.y - y) > R + 3) &&
    !world.query({ kind: 'tree', x, y, r: R + 1 }).length && vs.sim.paths.walkable(Math.floor(x), Math.floor(y));
  const st = buildings(game, 'player', 'temple')[0];
  let spot = null;
  for (let r = 4; r < 30 && !spot; r++) for (let a = 0; a < 16 && !spot; a++) {
    const x = st.x + Math.cos(a * Math.PI / 8) * r, y = st.y + Math.sin(a * Math.PI / 8) * r;
    if (clear(x, y) && clear(x + 0.6, y)) spot = { x, y };
  }
  const host = all.find((v) => !v.byHand), guest = all.find((v) => v !== host && !v.byHand);
  if (check(spot && host && guest, 'found open ground clear of buildings and trees, and two villagers')) {
    world.move(host, spot.x, spot.y, world.heightAt(spot.x, spot.y));
    world.move(guest, spot.x + 0.6, spot.y, world.heightAt(spot.x + 0.6, spot.y));
    game.events.emit('release', { entityId: guest.id, kind: 'villager', x: guest.x, y: guest.y, z: guest.z, vx: 0, vy: 0, vz: 0, thrown: false, shaken: false });
    check(guest.job === 'breeder' && guest.byHand, `dropped next to another adult: a breeder (${guest.job})`);
    // An adult still in the air (a group put out of the hand lands side by side) does not count.
    const third = all.find((v) => v !== host && v !== guest && !v.byHand);
    host.airborne = true;
    const before = third.job;
    world.move(third, spot.x - 0.6, spot.y, world.heightAt(spot.x - 0.6, spot.y));
    game.events.emit('release', { entityId: third.id, kind: 'villager', x: third.x, y: third.y, z: third.z, vx: 0, vy: 0, vz: 0, thrown: false, shaken: false });
    host.airborne = false;
    check(third.job === before && !third.byHand, `dropped next to an adult still in the air: no breeder (${before} -> ${third.job})`);
  }
  // A workplace in reach beats an adult standing closer: dropped 1.3 tiles off a field beside
  // another villager, a farmer.
  {
    const field = buildings(game, 'player', 'field').find((b) => b.hp > 0);
    const [x, y] = [field.tx + field.fw + 1.3, field.ty + 1.5];
    const [stand, drop] = all.filter((v) => !v.byHand && !v.dying).slice(-2);
    world.move(stand, x, y + 0.05, world.heightAt(x, y + 0.05));
    world.move(drop, x, y, world.heightAt(x, y));
    game.events.emit('release', { entityId: drop.id, kind: 'villager', x, y, z: drop.z, vx: 0, vy: 0, vz: 0, thrown: false, shaken: false });
    check(drop.job === 'farmer', `dropped by a field next to another adult: a farmer (${drop.job})`);
  }
  // A rival villager dropped by its temple takes the job, but under the rival's own automatic
  // assignment: the player's hand never freezes the rival's jobs.
  {
    const rt = buildings(game, 'rival', 'temple')[0];
    const rv = villagers(game, 'rival').find((v) => !v.dying && v.job !== 'worshipper');
    const [x, y] = [rt.tx + rt.fw + 0.5, rt.ty + 1.5];
    world.move(rv, x, y, world.heightAt(x, y));
    game.events.emit('release', { entityId: rv.id, kind: 'villager', x, y, z: rv.z, vx: 0, vy: 0, vz: 0, thrown: false, shaken: false });
    check(rv.job === 'worshipper' && !rv.byHand, `a rival villager dropped by its temple prays, not set by hand (${rv.job}, by hand ${rv.byHand})`);
  }
  // With no house left standing, breeders go back to automatic assignment.
  for (const h of buildings(game, 'player', 'house')) h.hp = 0;
  game.clock.run(3 * 30, game.tick);
  const left = villagers(game, 'player').filter((v) => v.job === 'breeder');
  check(left.length === 0, `breeders go back to automatic once no house stands (${left.length} breeders left)`);
}

finish('check-village-economy');
