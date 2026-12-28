// Village simulation check: node only, no browser. Runs the island with seed 1 and checks setup,
// jobs, hauling, harvest, worship power, blueprints and construction, hand-drop reassignment,
// pathing safety, blueprint validation reasons, worship scaling, rival growth, death and wrecks,
// and determinism; then wreck clearing, pathfinding on a synthetic cliff and water map, a dropped
// wood load, the same core behaviour for seeds 2-12, and a 10-minute chaos run of hand and miracle
// abuse; recovery after fire (a rock dropped on a lost building's spot; no re-placed blueprint
// covers a rock), settlers, fire on the village every 60 s, and stone temples. Round 39: placement
// tests live rocks (a moved rock frees its map tile and blocks its new one), and villagers never
// pick up wood or fell trees that are airborne or sinking. Round 43: temples survive lightning and
// fire and worship resumes, wood or grain the hand takes from a carrier is picked up again, and
// unbuilt blueprints do not extend the village influence. Step 3: the one store and its cap, the mine
// and its miners, replanting, sapling growth, forest spread, rain seeding, ore salvage. Exits 1 and
// prints each failing check.
//
//   node scripts/check-village.mjs
import { createGame } from '../src/game.js';
import { createWorld } from '../src/world/world.js';
import { createPaths } from '../src/village/path.js';
import { HAND } from '../src/hand/tunables.js';
import { CREATURE } from '../src/creature/tunables.js';
import { buildIsland } from '../src/world/island.js';
import { VILLAGE, KINDS } from '../src/village/config.js';
import { check, WALK, MIN, W, newGame, villagers, buildings, stepSampler, spotNear, record, finish } from './lib/village-check.mjs';

// ---------------------------------------------------------------------------------------------
// 1. Setup
{
  const game = newGame();
  const { world } = game;
  const s = game.systems.village.stats();
  const temple = buildings(game, 'player', 'temple')[0];
  const rTemple = buildings(game, 'rival', 'temple')[0];
  check(temple && Math.hypot(temple.x - (world.sites.temple.x + 0.5), temple.y - (world.sites.temple.y + 0.5)) <= 2, 'player temple at sites.temple');
  check(rTemple && Math.hypot(rTemple.x - (world.sites.rivalTemple.x + 0.5), rTemple.y - (world.sites.rivalTemple.y + 0.5)) <= 2, 'rival temple at sites.rivalTemple');
  for (const owner of ['player', 'rival']) {
    const count = (t) => buildings(game, owner, t).length;
    check(count('house') >= 3 && count('store') >= 1 && count('field') >= 2 && count('mine') === 1,
      `${owner} start buildings: ${count('house')} houses, ${count('store')} store, ${count('field')} fields, ${count('mine')} mine`);
    const mine = buildings(game, owner, 'mine')[0];
    check(mine && mine.stage === 'done' && mine.ore === VILLAGE.mineOre && Math.hypot(mine.x - world.sites[owner === 'player' ? 'village' : 'rival'].x, mine.y - world.sites[owner === 'player' ? 'village' : 'rival'].y) < 16,
      `${owner} mine stands near the village holding ${mine?.ore} ore (want ${VILLAGE.mineOre})`);
    const st0 = buildings(game, owner, 'store')[0];
    check(st0 && st0.wood === VILLAGE.startWood[owner] && st0.grain === VILLAGE.startGrain[owner] && st0.ore === VILLAGE.startOre[owner],
      `${owner} store starts with the village's wood, grain and ore (${st0?.wood}, ${st0?.grain}, ${st0?.ore})`);
    check(s[owner].population === VILLAGE.startPop[owner] && s[owner].population >= 12 && s[owner].population <= 20, `${owner} starts with ${VILLAGE.startPop[owner]} villagers, a small place (${s[owner].population})`);
    for (const b of buildings(game, owner)) {
      let lo = 99, hi = -1, okGround = true;
      for (let y = b.ty; y < b.ty + b.fh; y++) for (let x = b.tx; x < b.tx + b.fw; x++) {
        const g = world.ground[y * W + x], h = world.height[y * W + x];
        if (g < 2 || g > 4) okGround = false;
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      check(okGround && hi - lo <= 1, `${owner} ${b.type} #${b.id} on walkable flat ground`);
      const treeIn = world.query({ kind: 'tree' }).some((t) => t.x >= b.tx && t.x < b.tx + b.fw && t.y >= b.ty && t.y < b.ty + b.fh);
      const rockIn = world.rocks.some((r) => r.x >= b.tx && r.x < b.tx + b.fw && r.y >= b.ty && r.y < b.ty + b.fh);
      check(!treeIn && !rockIn, `${owner} ${b.type} #${b.id} has no tree or rock in its footprint`);
      check(b.owner === owner && b.hp === 1 && b.flammable === !['mine', 'garden', 'statue'].includes(b.type) && b.grabbable === false, `${owner} ${b.type} carries owner/hp/flammable/grabbable (stone and gardens never burn)`);
    }
    for (const v of villagers(game, owner))
      check(v.owner === owner && v.hp === 1 && v.grabbable === true && typeof v.job === 'string', `villager #${v.id} carries owner/hp/grabbable/job`);
  }
}

// ---------------------------------------------------------------------------------------------
// 2. Five sim minutes with seed 1: movement, wood, grain, power, path safety; house blueprint.
{
  const game = newGame();
  const { world } = game;
  const vs = game.systems.village;
  const start = new Map(villagers(game).map((v) => [v.id, { x: v.x, y: v.y }]));
  const sampler = stepSampler(game);
  const s0 = vs.stats();
  for (let i = 0; i < 5 * MIN; i++) { game.tick(1 / 30); sampler.tick(); }
  const s1 = vs.stats();
  const moved = villagers(game).filter((v) => start.has(v.id) && Math.hypot(v.x - start.get(v.id).x, v.y - start.get(v.id).y) > 2).length;
  check(moved >= 6, `villagers moved (${moved} moved more than 2 tiles)`);
  check(s1.player.woodDelivered > 0 && s1.player.wood > s0.player.wood, `player wood went up (delivered ${s1.player.woodDelivered}, stock ${s0.player.wood} -> ${s1.player.wood})`);
  check(s1.player.grainHarvested > 0, `player grain harvested (${s1.player.grainHarvested})`);
  check(s0.power === 20 && s0.power === VILLAGE.startPower && s0.power >= game.systems.miracles.costs().rain, `a new game starts with 20 worship, enough for a first rain (${s0.power})`);
  check(s1.power > s0.power, `worship adds power (${s0.power} -> ${s1.power.toFixed(2)})`);
  const jobsSeen = Object.entries(s1.player.jobs).filter(([j, n]) => n > 0 && j !== 'idle').length;
  check(jobsSeen >= 3, `player has at least 3 working jobs (${JSON.stringify(s1.player.jobs)})`);
  check(sampler.steps > 200 && sampler.bad === 0, `pathing: ${sampler.steps} tile steps, none onto water/rock, none over 1 height, none skipping a tile${sampler.first ? ` (first bad: ${sampler.first})` : ''}`);

  // House blueprint near the village: placed, hauled, built.
  const placed = [], complete = [];
  game.events.on('building-placed', (p) => placed.push(p));
  game.events.on('building-complete', (p) => complete.push(p));
  const site = world.sites.village;
  const at = spotNear(vs, 'house', site.x, site.y);
  const id = at ? vs.placeBlueprint('house', at[0], at[1]) : null;
  check(id !== null, `house blueprint placed at ${at}`);
  const house = world.get(id);
  check(house && house.stage === 'blueprint' && house.woodCost > 0, 'new house starts as a blueprint with a wood cost');
  check(placed.length === 1 && placed[0].buildingId === id && placed[0].kind === 'house', 'building-placed emitted once');
  const spent0 = vs.stats().player.woodSpent;
  let sawBuilding = false, t = 0;
  while (t < 4 * MIN && house.stage !== 'done') { game.tick(1 / 30); t++; if (house.stage === 'building') sawBuilding = true; }
  check(house.stage === 'done', `house completes within 4 sim minutes (${(t / 30).toFixed(0)} s)`);
  check(sawBuilding, 'house went blueprint -> building -> done');
  check(house.woodHave >= house.woodCost && vs.stats().player.woodSpent - spent0 >= house.woodCost, `wood hauled from the store (${vs.stats().player.woodSpent - spent0} >= cost ${house.woodCost})`);
  check(complete.some((p) => p.buildingId === id && p.kind === 'house'), 'building-complete emitted for the house');

  // Hand drop next to the temple: becomes a worshipper.
  const temple = buildings(game, 'player', 'temple')[0];
  const v = villagers(game, 'player').find((u) => u.job !== 'worshipper' && u.hp > 0);
  const dx = temple.tx + temple.fw + 0.5, dy = temple.ty + 1.5;
  game.events.emit('grab', { entityId: v.id, x: v.x, y: v.y, z: v.z });
  v.held = true; game.tick(1 / 30);
  v.held = false;
  world.move(v, dx, dy, world.heightAt(dx, dy));
  game.events.emit('release', { entityId: v.id, kind: 'villager', x: dx, y: dy, z: v.z, vx: 0, vy: 0, vz: 0 });
  game.events.emit('landed', { entityId: v.id, speed: 0.5 });
  game.clock.run(MIN / 2, game.tick);
  check(v.job === 'worshipper', `villager dropped by the temple becomes a worshipper (job ${v.job})`);
  check(v.pose === 'pray' || v.path, `dropped worshipper prays or walks to pray (pose ${v.pose})`);

  // Drop next to a field: farmer; next to a tree: forester.
  for (const [what, job] of [['field', 'farmer'], ['tree', 'forester']]) {
    const tgt = what === 'field' ? buildings(game, 'player', 'field').find((f) => f.stage === 'done')
      : world.query({ kind: 'tree', x: site.x, y: site.y, r: 12 })[0];
    const u = villagers(game, 'player').find((w) => w.job !== job && w.job !== 'worshipper' && w.hp > 0);
    if (!check(tgt && u, `found a ${what} and a villager to drop`)) continue;
    world.move(u, tgt.x + 0.6, tgt.y + 0.6);
    game.events.emit('release', { entityId: u.id, kind: 'villager', x: u.x, y: u.y, z: u.z, vx: 0, vy: 0, vz: 0 });
    game.events.emit('landed', { entityId: u.id, speed: 0.5 });
    game.clock.run(MIN / 2, game.tick);
    check(u.job === job, `villager dropped by a ${what} becomes a ${job} (job ${u.job})`);
  }
}

// ---------------------------------------------------------------------------------------------
// 3. Blueprint validation reasons.
{
  const game = newGame();
  const vs = game.systems.village;
  const { world } = game;
  const temple = buildings(game, 'player', 'temple')[0];
  const found = {};
  for (let ty = 2; ty < W - 2; ty++) for (let tx = 2; tx < W - 2; tx++) {
    const r = vs.validate('house', tx, ty);
    if (!r.ok) found[r.reason] ??= [tx, ty];
  }
  const want = {
    water: 'water',
    steep: 'too steep (height varies by more than 1)',
    overlap: 'overlaps a building',
    range: 'out of range (outside the village influence)',
  };
  for (const [k, reason] of Object.entries(want)) check(found[reason], `validation rejects ${k} with "${reason}" (e.g. ${found[reason]})`);
  const st = buildings(game, 'player', 'store')[0];
  const r1 = vs.placeBlueprint('house', st.tx, st.ty);
  check(r1 === null && vs.lastReason === want.overlap, `placing on the store returns null + "${vs.lastReason}"`);
  const r2 = vs.placeBlueprint('house', 3, 3);
  check(r2 === null && vs.lastReason === want.water, `placing in the sea returns null + "${vs.lastReason}"`);
  const [fx, fy] = found[want.range];
  check(vs.placeBlueprint('house', fx, fy) === null && Math.hypot(fx - temple.x, fy - temple.y) > VILLAGE.influenceR, 'out-of-range spot is beyond the temple influence');
  check(vs.placeBlueprint('castle', world.sites.village.x, world.sites.village.y) === null && /unknown/.test(vs.lastReason), `unknown kind rejected ("${vs.lastReason}")`);
  const unknownReason = vs.lastReason;
  check(vs.placeBlueprint('temple', world.sites.village.x, world.sites.village.y) === null && /cannot be placed/.test(vs.lastReason) && vs.lastReason !== unknownReason,
    `temple is not placeable, with its own reason ("${vs.lastReason}")`);
  const [sx, sy] = found[want.steep];
  let lo = 99, hi = -1;
  for (let y = sy; y < sy + 2; y++) for (let x = sx; x < sx + 2; x++) { lo = Math.min(lo, world.height[y * W + x]); hi = Math.max(hi, world.height[y * W + x]); }
  check(hi - lo > 1, `steep spot really has a height step over 1 (${lo}..${hi})`);
}

// ---------------------------------------------------------------------------------------------
// 4. Worship power scales with worshipper count (share 0 so only dropped villagers pray).
function worshipIncome(n) {
  const share = VILLAGE.worshipShare;
  VILLAGE.worshipShare = 0;
  try {
    const game = newGame();
    const temple = buildings(game, 'player', 'temple')[0];
    const spots = [];
    for (let y = temple.ty - 1; y <= temple.ty + temple.fh; y++)
      for (let x = temple.tx - 1; x <= temple.tx + temple.fw; x++)
        if (game.systems.village.sim.paths.walkable(x, y) && (x < temple.tx || y < temple.ty || x >= temple.tx + temple.fw || y >= temple.ty + temple.fh)) spots.push([x + 0.5, y + 0.5]);
    const list = villagers(game, 'player').slice(0, n);
    list.forEach((v, i) => {
      const [x, y] = spots[i % spots.length];
      game.world.move(v, x, y, game.world.heightAt(x, y));
      game.events.emit('release', { entityId: v.id, kind: 'villager', x, y, z: v.z, vx: 0, vy: 0, vz: 0 });
      game.events.emit('landed', { entityId: v.id, speed: 0.3 });
    });
    game.state.power = 0;
    game.clock.run(MIN, game.tick);
    return { power: game.state.power, worshippers: game.systems.village.stats().player.jobs.worshipper };
  } finally {
    VILLAGE.worshipShare = share;
  }
}
{
  const a = worshipIncome(2), b = worshipIncome(6);
  check(a.worshippers === 2 && b.worshippers === 6, `forced worshippers 2 and 6 (got ${a.worshippers}, ${b.worshippers})`);
  check(a.power > 0 && b.power >= 2.5 * a.power, `power over 60 s: 6 worshippers ${b.power.toFixed(2)} vs 2 worshippers ${a.power.toFixed(2)} (want >= 2.5x)`);
}

// ---------------------------------------------------------------------------------------------
// 5. Rival growth over 10 minutes, death, wreck, determinism.
function longRun(seed) {
  const game = newGame(seed);
  const rival0 = buildings(game, 'rival').filter((b) => b.stage === 'done').length;
  const rivalPlaced = [];
  game.events.on('building-placed', (p) => { if (p.owner === 'rival') rivalPlaced.push(p); });
  game.clock.run(10 * MIN, game.tick);
  const rival1 = buildings(game, 'rival').filter((b) => b.stage === 'done').length;
  const fp = villagers(game).map((v) => `${v.id}:${v.x.toFixed(4)},${v.y.toFixed(4)},${v.job},${v.pose}`).join('|');
  return { game, rival0, rival1, rivalPlaced, stats: game.systems.village.stats(), fp };
}
{
  const a = longRun(1);
  check(a.rival1 >= a.rival0 + 1, `rival village gains a building in 10 sim minutes (${a.rival0} -> ${a.rival1})`);
  check(a.rivalPlaced.length >= 1 && buildings(a.game, 'rival').every((b) => b.owner === 'rival'), `rival places its own blueprints (${a.rivalPlaced.map((p) => p.kind).join(', ')})`);
  const all = a.game.world.query({ kind: 'building' });
  const clash = [];
  for (const p of all) for (const q of all)
    if (p.id < q.id && p.tx < q.tx + q.fw && q.tx < p.tx + p.fw && p.ty < q.ty + q.fh && q.ty < p.ty + p.fh) clash.push(`${p.type}#${p.id}/${q.type}#${q.id}`);
  check(clash.length === 0, `no two building footprints overlap after 10 minutes (${all.length} buildings${clash.length ? `; ${clash.join(', ')}` : ''})`);
  check(a.stats.power <= VILLAGE.powerCap, `power capped at ${VILLAGE.powerCap} (${a.stats.power.toFixed(2)})`);
  const b = longRun(1);
  check(JSON.stringify(a.stats) === JSON.stringify(b.stats) && a.fp === b.fp, 'same seed twice gives identical stats and villager state');
  const c = longRun(2);
  check(c.fp !== a.fp, 'a different seed gives a different run');

  const game = a.game;
  const died = [], destroyed = [];
  game.events.on('villager-died', (p) => died.push(p));
  game.events.on('building-destroyed', (p) => destroyed.push(p));
  const v = villagers(game, 'player')[0];
  v.hp = 0;
  game.tick(1 / 30);
  check(died.length === 1 && died[0].id === v.id && typeof died[0].cause === 'string', `villager-died fired once (${JSON.stringify(died)})`);
  check(v.pose === 'dead' && game.world.get(v.id), 'dead villager lies in pose "dead" briefly');
  game.clock.run((VILLAGE.dyingTime + 1) * 30, game.tick);
  check(!game.world.get(v.id) && died.length === 1, 'dead villager removed, event not repeated');
  check(!game.systems.village.stats().player.population || villagers(game, 'player').every((u) => u.id !== v.id), 'dead villager not counted');

  const house = buildings(game, 'player', 'house').find((h) => h.stage === 'done');
  const cap0 = game.systems.village.stats().player.cap;
  house.hp = 0;
  game.clock.run(30, game.tick);
  check(house.stage === 'wrecked', `building with hp 0 becomes wrecked (${house.stage})`);
  check(destroyed.length === 1 && destroyed[0].buildingId === house.id && destroyed[0].kind === 'house', `building-destroyed fired once (${JSON.stringify(destroyed)})`);
  check(game.systems.village.stats().player.cap === cap0 - KINDS.house.cap, 'wrecked house no longer raises the population cap');

  // Burning store stops working; nearby villagers flee from it and from a strike.
  const st = buildings(game, 'player', 'store')[0];
  st.burning = 1;
  const near = villagers(game, 'player').filter((u) => u.hp > 0 && Math.hypot(u.x - st.x, u.y - st.y) < 2);
  game.tick(1 / 30);
  check(near.every((u) => u.pose === 'flee' || u.held), `villagers near a burning building flee (${near.length})`);
  st.burning = 0;
  const target = villagers(game, 'rival').find((u) => u.hp > 0);
  game.events.emit('strike', { x: target.x + 0.5, y: target.y, r: 1, power: 1 });
  game.tick(1 / 30);
  check(target.pose === 'flee' && target.flee > 0, 'villager near a strike flees');
  game.clock.run(5 * 30, game.tick);
  check(target.flee <= 0 && target.pose !== 'flee', 'fear wears off after a few seconds');
}

// ---------------------------------------------------------------------------------------------
// 6. Hungry villagers slow down instead of dying; rain speeds field growth.
{
  const game = newGame();
  for (const st of game.world.query({ kind: 'building' })) if (st.type === 'store') st.grain = 0;
  for (const v of villagers(game)) v.hunger = 1;
  for (const f of game.world.query({ kind: 'building' })) if (f.type === 'store') f.hp = 0; // no food at all
  game.clock.run(MIN, game.tick);
  check(villagers(game).length > 0 && villagers(game).every((v) => v.hp > 0), 'no starvation deaths');
  const f1 = buildings(game, 'player', 'field')[0], f2 = buildings(game, 'player', 'field')[1];
  // nobody tends or harvests: a farmer caught mid-tend keeps tending until its work is cleared too
  for (const v of villagers(game)) { v.job = 'idle'; v.byHand = true; v.work = null; v.path = null; }
  f1.growth = 0; f2.growth = 0;
  game.events.emit('rain', { x: f1.x, y: f1.y, r: 1, dt: 1 / 30 });
  game.clock.run(10 * 30, game.tick);
  check(f1.growth > f2.growth * 1.5, `rain speeds field growth (${f1.growth.toFixed(3)} vs ${f2.growth.toFixed(3)})`);
}

// ---------------------------------------------------------------------------------------------
// 7. Wrecks: a new blueprint on a wrecked building clears the wreck; a temple set to hp 0 stands.
{
  const game = newGame();
  const vs = game.systems.village;
  const log = record(game);
  const house = buildings(game, 'player', 'house')[0];
  const cx = house.tx + ((house.fw - 1) >> 1), cy = house.ty + ((house.fh - 1) >> 1);
  check(vs.validate('house', cx, cy).reason === 'overlaps a building', 'a standing house blocks a blueprint on its spot');
  house.hp = 0;
  game.tick(1 / 30);
  check(house.stage === 'wrecked' && vs.stats().player.wrecked === 1, `house with hp 0 is wrecked (${house.stage})`);
  check(vs.validate('house', cx, cy).ok, `a blueprint may go on the wreck (${vs.validate('house', cx, cy).reason})`);
  const id = vs.placeBlueprint('house', cx, cy);
  const nb = id !== null && game.world.get(id);
  check(nb && nb.stage === 'blueprint' && nb.tx === house.tx && nb.ty === house.ty, 'new house blueprint sits on the old footprint');
  check(!game.world.get(house.id) && vs.stats().player.wrecked === 0, 'the wreck is cleared away');
  game.clock.run(30, game.tick);
  check(log['building-destroyed'].length === 1, `clearing a wreck does not fire building-destroyed again (${log['building-destroyed'].length})`);

  // Round 43 changed this rule. Before, a temple set to hp 0 was wrecked like any building and this
  // check asserted that the wreck still blocked blueprints. Nothing ever repaired a temple, so a wreck
  // ended worship for good. Now every hp write on a temple stops at VILLAGE.templeMinHp (stoneHp in
  // src/village/sim.js): hp 0 leaves it standing at the floor, and it still blocks blueprints.
  const temple = buildings(game, 'player', 'temple')[0];
  temple.hp = 0;
  game.tick(1 / 30);
  const tx = temple.tx + 1, ty = temple.ty + 1;
  check(temple.stage === 'done' && Math.abs(temple.hp - VILLAGE.templeMinHp) < 1e-9 && vs.validate('house', tx, ty).reason === 'overlaps a building' && game.world.get(temple.id),
    `a temple set to hp 0 stands at the floor (${temple.stage}, hp ${temple.hp}) and still blocks blueprints (${vs.validate('house', tx, ty).reason})`);
}

// ---------------------------------------------------------------------------------------------
// 8. Pathfinding on a small synthetic map that needs the height rule: a 2-high cliff with one ramp
// and a water channel with one ford. The island itself has no walkable cliffs to test against.
{
  const S = 14;
  const make = (ramp, ford) => {
    const height = new Uint8Array(S * S), ground = new Uint8Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      ground[i] = 3;
      height[i] = x < 7 ? 2 : 4; // cliff between x = 6 and x = 7
      if (ramp && y === 11 && (x === 6 || x === 7)) height[i] = 3;
      if (y === 4 && x < 7 && !(ford && x === 1)) { ground[i] = 1; height[i] = 1; } // water, one height below the land
    }
    return { w: S, h: S, seaLevel: 1, height, ground, trees: [], rocks: [], sites: {} };
  };
  const pathsFor = (map) => {
    const game = createGame({ seed: 1, worldSize: S });
    game.world.loadMap(map);
    return { world: game.world, paths: createPaths(game.world) };
  };
  const walk = (g) => WALK.includes(g);
  const stepProblems = (world, path) => {
    const bad = [];
    for (let k = 1; k < path.length; k++) {
      const a = world.tile(path[k - 1] % S, (path[k - 1] / S) | 0), b = world.tile(path[k] % S, (path[k] / S) | 0);
      if (Math.max(Math.abs(a.tx - b.tx), Math.abs(a.ty - b.ty)) !== 1) bad.push(`jump ${a.tx},${a.ty} -> ${b.tx},${b.ty}`);
      if (!walk(b.ground)) bad.push(`onto ground ${b.ground} at ${b.tx},${b.ty}`);
      if (Math.abs(a.height - b.height) > 1) bad.push(`step ${a.height} -> ${b.height} at ${b.tx},${b.ty}`);
      if (a.tx !== b.tx && a.ty !== b.ty) for (const c of [world.tile(a.tx, b.ty), world.tile(b.tx, a.ty)])
        if (!walk(c.ground) || Math.abs(c.height - a.height) > 1 || Math.abs(c.height - b.height) > 1) bad.push(`corner cut past ${c.tx},${c.ty}`);
    }
    return bad;
  };
  {
    const { world, paths } = pathsFor(make(true, true));
    const start = 1 * S + 1, goal = 1 * S + 12;
    const path = paths.find(start, goal);
    const tiles = (path ?? []).map((i) => [i % S, (i / S) | 0]);
    check(path && path[0] === start && path[path.length - 1] === goal, 'synthetic map: a route exists over the ramp and through the ford');
    check(path && tiles.some(([x, y]) => x === 1 && y === 4) && !tiles.some(([x, y]) => y === 4 && x < 7 && x !== 1), 'synthetic map: the route crosses the water only at the ford');
    check(path && tiles.some(([x, y]) => y === 11 && (x === 6 || x === 7)), 'synthetic map: the route climbs the cliff only at the ramp');
    const bad = path ? stepProblems(world, path) : ['no path'];
    check(bad.length === 0, `synthetic map: every step is on land, at most 1 height, never cuts a corner (${path?.length} tiles${bad.length ? `; ${bad.slice(0, 3).join(', ')}` : ''})`);
  }
  check(pathsFor(make(false, true)).paths.find(1 * S + 1, 1 * S + 12) === null, 'synthetic map: with no ramp the top of the cliff is unreachable (null)');
  check(pathsFor(make(true, false)).paths.find(1 * S + 1, 8 * S + 1) === null, 'synthetic map: with no ford the far bank of the water is unreachable (null)');
}
// A search runs only as far as the starts asked of it and resumes for the next (src/village/path.js):
// on the island, paths and distances from searches resumed start by start must equal those read off
// searches first run to the end, for near and far starts, unreachable ones and repeat goals; and the
// fields run to the end must equal a plain whole-map Dijkstra written here (array heap, live canStep:
// the search as it was before the typed heap and step masks), so a bug both share still shows.
{
  const world = createWorld().loadMap(buildIsland());
  const lazy = createPaths(world), full = createPaths(world);
  const reference = (goal) => {
    const W = world.w, dist = new Float64Array(W * world.h).fill(Infinity), heap = [];
    if (!full.walkable(goal % W, (goal / W) | 0)) return dist;
    dist[goal] = 0; heap.push([0, goal]);
    while (heap.length) {
      let m = 0;
      for (let k = 1; k < heap.length; k++) if (heap[k][0] < heap[m][0] || (heap[k][0] === heap[m][0] && heap[k][1] < heap[m][1])) m = k;
      const [d, i] = heap.splice(m, 1)[0];
      if (d > dist[i]) continue;
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of full.D8) {
        if (!full.canStep(x, y, dx, dy)) continue;
        const j = (y + dy) * W + x + dx, nd = d + (dx && dy ? Math.SQRT2 : 1);
        if (nd < dist[j]) { dist[j] = nd; heap.push([nd, j]); }
      }
    }
    return dist;
  };
  const N = world.w * world.h, walk = [];
  for (let i = 0; i < N; i++) if (WALK.includes(world.ground[i])) walk.push(i);
  let seed = 11;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  const goals = Array.from({ length: 12 }, () => walk[(rnd() * walk.length) | 0]);
  let fieldBad = 0;
  for (const g of goals.slice(0, 3)) { const a = full.field(g), b = reference(g); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) fieldBad++; }
  check(fieldBad === 0, `paths: the whole field to a goal equals a plain Dijkstra over the island (3 goals, ${fieldBad} differing tiles)`);
  for (const g of goals) full.field(g); // run to the end
  let same = 0, unreachable = 0;
  const pairs = 600;
  for (let k = 0; k < pairs; k++) {
    const g = goals[(rnd() * goals.length) | 0], s = k % 20 === 0 ? (rnd() * N) | 0 : walk[(rnd() * walk.length) | 0];
    const a = lazy.find(s, g), b = full.find(s, g);
    if (JSON.stringify(a) === JSON.stringify(b) && lazy.distance(s, g) === full.distance(s, g)) same++;
    if (!b) unreachable++;
  }
  check(same === pairs && unreachable > 0 && unreachable < pairs / 2, `paths: searches resumed per start match searches run to the end (${same}/${pairs} pairs, ${unreachable} unreachable)`);
}

// ---------------------------------------------------------------------------------------------
// 9. Grabbing a wood carrier drops a loose, grabbable wood item that a forester takes to the store.
{
  const game = newGame();
  const { world } = game;
  const others = buildings(game, 'player').filter((b) => b.type !== 'store');
  const clearOf = (v) => others.every((b) => Math.hypot(Math.max(b.tx - v.x, 0, v.x - (b.tx + b.fw)), Math.max(b.ty - v.y, 0, v.y - (b.ty + b.fh))) > VILLAGE.dropRadius + 0.5);
  let v = null, item = null;
  for (let i = 0; i < 3 * MIN && !v; i++) {
    game.tick(1 / 30);
    item = world.query({ kind: 'wood' }).find((it) => {
      const c = it.carriedBy && world.get(it.carriedBy);
      return c && c.owner === 'player' && c.job === 'forester' && clearOf(c);
    });
    v = item ? world.get(item.carriedBy) : null;
  }
  if (check(v, 'found a player forester carrying wood away from other buildings')) {
    v.held = true;
    game.events.emit('grab', { entityId: v.id, x: v.x, y: v.y, z: v.z });
    game.tick(1 / 30);
    check(item.carriedBy === null && v.carry === null && world.get(item.id) === item, 'grabbing the carrier drops its wood');
    check(item.grabbable === true && item.amount > 0 && Math.abs(item.z - world.heightAt(item.x, item.y)) < 1e-6, `the dropped wood lies on the ground, grabbable, amount ${item.amount}`);
    v.held = false;
    game.events.emit('release', { entityId: v.id, kind: 'villager', x: v.x, y: v.y, z: v.z, vx: 0, vy: 0, vz: 0 });
    game.events.emit('landed', { entityId: v.id, speed: 0.5 });
    let pickedBy = null, lastPos = null, t = 0;
    for (; t < 2 * MIN && world.get(item.id); t++) {
      game.tick(1 / 30);
      if (!world.get(item.id)) break;
      if (item.carriedBy) pickedBy ??= world.get(item.carriedBy)?.job;
      lastPos = { x: item.x, y: item.y };
    }
    const pile = lastPos && nearestPile(game, lastPos);
    check(!world.get(item.id) && pickedBy === 'forester' && pile && pile.d <= 2,
      `a forester carries the loose wood to the store (picked by ${pickedBy}, gone after ${(t / 30).toFixed(0)} s, ${pile ? pile.d.toFixed(1) : '?'} tiles from a store)`);
  }
}
function nearestPile(game, p) {
  let best = null;
  for (const b of buildings(game, 'player', 'store')) {
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (!best || d < best.d) best = { b, d };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// 14. Settlers: with fewer than settlerMinPop villagers and a temple, settlers arrive at the temple
// one per settlerInterval until the village is back to settlerMinPop; none while it is that big.
{
  const game = newGame(1);
  const vs = game.systems.village;
  buildings(game, 'player', 'store')[0].grain = 0; // no births: everyone new is a settler
  const temple = buildings(game, 'player', 'temple')[0];
  const ring = (v) => Math.hypot(Math.max(temple.tx - v.x, 0, v.x - (temple.tx + temple.fw)), Math.max(temple.ty - v.y, 0, v.y - (temple.ty + temple.fh)));
  const known = new Set(villagers(game).map((v) => v.id));
  const keep = villagers(game, 'player')[0];
  for (const v of villagers(game, 'player')) if (v !== keep) v.hp = 0;
  const arrivals = [];
  let reachedAt = null;
  for (let i = 0; i < 2 * MIN; i++) {
    for (const st of buildings(game, 'player', 'store')) st.grain = 0;
    game.tick(1 / 30);
    for (const v of villagers(game, 'player')) if (!known.has(v.id)) { known.add(v.id); arrivals.push({ t: vs.sim.time, d: ring(v), pop: vs.stats().player.population }); }
    if (reachedAt === null && vs.stats().player.population >= VILLAGE.settlerMinPop) reachedAt = vs.sim.time;
  }
  const need = VILLAGE.settlerMinPop - 1;
  const limit = need * VILLAGE.settlerInterval + VILLAGE.dyingTime + 2;
  check(reachedAt !== null && reachedAt <= limit, `settlers bring a 1-villager village back to ${VILLAGE.settlerMinPop} within ${limit.toFixed(0)} s (at ${reachedAt?.toFixed(1)} s)`);
  const settlers = arrivals.filter((a) => a.d <= 1.5);
  check(settlers.length >= need && settlers.slice(0, need).every((a) => a.d <= 1.5), `settlers arrive beside the temple (${arrivals.map((a) => `${a.t.toFixed(0)} s at ${a.d.toFixed(1)} tiles`).join(', ')})`);
  check(settlers.length === need, `no settlers once the village has ${VILLAGE.settlerMinPop} (${settlers.length} arrived, ${need} needed)`);
  check(villagers(game, 'player').every((v) => v.hp > 0 && v.owner === 'player' && typeof v.job === 'string'), 'settlers are ordinary player villagers');

  // Once the rival is converted (alignment hands its villagers and buildings to the player), its
  // empty record gets no settlers and re-places nothing it lost before.
  const rb = buildings(game, 'rival').find((u) => u.type === 'house');
  rb.hp = 0;
  game.tick(1 / 30);
  for (const e of game.world.entities.values()) if ((e.kind === 'villager' || e.kind === 'building') && e.owner === 'rival') e.owner = 'player';
  game.clock.run(MIN, game.tick);
  const rivalNow = game.world.query({}).filter((e) => (e.kind === 'villager' || e.kind === 'building') && e.owner === 'rival');
  check(rivalNow.length === 0, `a converted rival village gets no settlers or re-placed buildings (${rivalNow.length} rival entities)`);
}

// ---------------------------------------------------------------------------------------------
// 16. The player's temple is safe (VILLAGE.templeMinHp): rocks thrown through the hand chip it but never
// wreck it. The rival's falls to them, lies in ruins and is raised again by its own people
// (src/village/ruin.js). The creature's smash never brings a temple down. Control: the
// same throws wreck a house. (No hp write takes the player's below the floor: hp 0 set
// directly in section 7, lightning and fire in "temples survive lightning and fire" below.)
{
  const game = newGame(2);
  const { world } = game;
  const log = record(game);
  const hand = game.systems.hand;
  /** Six rocks hurled down onto building b at full damage speed, 2 s apart; lowest hp seen. */
  const pelt = (b) => {
    let low = b.hp;
    for (let k = 0; k < 6; k++) {
      const rock = world.spawn('rock', { x: b.x, y: b.y, z: (b.z ?? world.heightAt(b.x, b.y)) + HAND.buildingHeight + 0.1, vx: 0, vy: 0, vz: 0, size: 1, grabbable: true, hp: 1 });
      hand.launch(rock, 0, 0, -HAND.fullDamageSpeed);
      for (let i = 0; i < 60; i++) { game.tick(1 / 30); low = Math.min(low, b.hp); }
      world.remove(rock.id);
    }
    return low;
  };
  const house = buildings(game, 'player', 'house')[0];
  pelt(house);
  game.tick(1 / 30);
  check(house.stage === 'wrecked', `control: six thrown rocks wreck a house (${house.stage}, hp ${house.hp.toFixed(2)})`);
  for (const owner of ['player', 'rival']) {
    const t = buildings(game, owner, 'temple')[0];
    const low = pelt(t);
    if (owner === 'player') check(t.hp < 1 && low >= VILLAGE.templeMinHp - 1e-9 && t.stage !== 'wrecked' && world.get(t.id) === t,
      `${owner} temple under six thrown rocks: chipped to ${t.hp.toFixed(2)}, lowest ${low.toFixed(2)} (floor ${VILLAGE.templeMinHp}), ${t.stage}`);
    else {
      check(low === 0 && world.get(t.id) === t && log['building-destroyed'].filter((p) => p.buildingId === t.id).length === 1, `the rival temple falls under six thrown rocks and its ruin stays (${t.stage})`);
      const poor = game.state.town.rivalSplendour;
      let work = 0, up = 0;
      for (let i = 0; i < 480 && !up; i++) { game.clock.run(30, game.tick); if (t.stage === 'building') work++; if (t.stage === 'done') up = i + 1; }
      game.clock.run(60, game.tick);
      check(up >= 60 && work >= 30 && t.hp > 0.9, `its people raise it again over minutes (${up} s, ${work} s of them under scaffold, hp ${t.hp.toFixed(2)})`);
      check(game.state.town.rivalSplendour >= poor + 20, `and its splendour comes back (${poor} -> ${game.state.town.rivalSplendour})`);
    }
  }

  // the creature, sent to the rival village (without that order it smashes nothing, and never anything
  // of the player's: check-creature), set on the temple there and offered only smash:building on it
  const cs = game.systems.creature;
  cs.setup();
  const t = buildings(game, 'rival', 'temple')[0], fell = log['building-destroyed'].length;
  t.hp = 1;
  const send = () => game.events.emit('tether', { creatureId: cs.entity.id, x: t.x, y: t.y });
  world.move(cs.entity, t.x, t.y, world.heightAt(t.x, t.y));
  send();
  let smashes = 0, low = t.hp, reset = false;
  game.events.on('act', (a) => { if (a.actor === 'creature' && a.verb === 'smash') smashes++; });
  cs.debug.candidateFilter = (c) => c.key === 'smash:building' && c.target?.id === t.id;
  for (let i = 0; i < 60 * 30; i++) {
    if (!cs.state().tether && !cs.state().action) send(); // the order runs out after a while
    // Room for one more smash: to the floor, not below. Set back on the temple only between actions:
    // a creature moved mid-walk walks on along its old path and decides far from the temple.
    if (!reset && i >= 30 * 30 && !cs.state().action) { reset = true; t.hp = 0.7; world.move(cs.entity, t.x, t.y, world.heightAt(t.x, t.y)); }
    game.tick(1 / 30);
    low = Math.min(low, t.hp);
  }
  cs.debug.candidateFilter = null;
  check(smashes >= 2 && low >= VILLAGE.templeMinHp - 1e-9 && t.stage !== 'wrecked',
    `creature sent to smash the rival temple: ${smashes} smashes, lowest hp ${low.toFixed(2)} (floor ${VILLAGE.templeMinHp}), ${t.stage}`);
  check(!log['building-destroyed'].slice(fell).some((p) => world.get(p.buildingId)?.type === 'temple'), 'the giant brought no temple down');
}

// ---------------------------------------------------------------------------------------------
// 18. Fleeing beside a rock corner (fleeStep). Flat synthetic map with an L of bare rock and a rock
// block. (a) A villager in the L's inner corner, scared by a strike in front of it, gets out and ends
// 1+ tile farther from the strike than it started, never on rock. (Before round 26 it stepped out
// toward the strike and straight back into the corner for the whole scare.) (b) A villager scared,
// then thrown mid-flee to the far side of the rock block, never steps onto rock. (Before, it walked
// from where it landed straight back to its old flee tile, through the block.)
{
  const S = 32;
  const rock = [[10, 18], [10, 19], [10, 20], [11, 20], [12, 20]];
  for (let y = 9; y <= 11; y++) for (let x = 20; x <= 21; x++) rock.push([x, y]);
  const height = new Uint8Array(S * S).fill(2), ground = new Uint8Array(S * S).fill(3);
  for (const [x, y] of rock) ground[y * S + x] = 5;
  const game = createGame({ seed: 1, worldSize: S });
  const { world } = game;
  world.loadMap({ w: S, h: S, seaLevel: 1, height, ground, trees: [], rocks: [],
    sites: { temple: { x: 4, y: 4 }, village: { x: 5, y: 8 }, rival: { x: 26, y: 26 }, rivalTemple: { x: 26, y: 22 } } });
  game.systems.village.setup();
  const onRock = (v) => ground[Math.floor(v.y) * S + Math.floor(v.x)] === 5;
  const [v1, v2] = villagers(game, 'player');
  const place = (v, x, y) => { world.move(v, x, y, world.heightAt(x, y)); v.path = null; v.work = null; v.wait = 0; };

  // (a) the inner corner of the L, the strike in front of it
  const strikeA = { x: 13.5, y: 16.5 };
  place(v1, 11.5, 19.5);
  place(v2, 24.5, 4.5);
  const d0 = Math.hypot(v1.x - strikeA.x, v1.y - strikeA.y);
  const samplerA = stepSampler(game, (v) => v !== v1), rockA = 0;
  game.events.emit('strike', { x: strikeA.x, y: strikeA.y, r: 1, power: 1 });
  const fled = v1.flee > 0;
  for (let i = 0; i < VILLAGE.fleeTime * 30; i++) { game.tick(1 / 30); samplerA.tick(); if (onRock(v1)) rockA++; }
  const d1 = Math.hypot(v1.x - strikeA.x, v1.y - strikeA.y);
  check(fled && d1 >= d0 + 1 && rockA === 0 && samplerA.bad === 0,
    `flee: a villager scared in a rock corner gets out (${fled ? 'fled' : 'never scared'}, ${d0.toFixed(1)} -> ${d1.toFixed(1)} tiles from the strike, ${rockA} ticks on rock, ${samplerA.bad} bad steps${samplerA.first ? `: ${samplerA.first}` : ''})`);

  // (b) scared, then thrown across the rock block mid-flee
  const strikeB = { x: 15.5, y: 10.5 };
  place(v2, 17.5, 10.5);
  let hold = false;
  const samplerB = stepSampler(game, (v) => v !== v2 || hold);
  game.events.emit('strike', { x: strikeB.x, y: strikeB.y, r: 1, power: 1 });
  game.tick(1 / 30); samplerB.tick();
  const to = v2.fleeTo, tx = (to % S) + 0.5, ty = ((to / S) | 0) + 0.5;
  const bx = 2 * 21 - tx, by = 2 * 10.5 - ty; // mirrored through the block's centre: the way back crosses it
  hold = true; samplerB.tick();
  v2.held = true; game.events.emit('grab', { entityId: v2.id, x: v2.x, y: v2.y, z: v2.z });
  v2.held = false; game.events.emit('release', { entityId: v2.id, kind: 'villager', x: v2.x, y: v2.y, z: v2.z + 2, vx: 0, vy: 0, vz: 0 });
  world.move(v2, bx, by, world.heightAt(bx, by));
  game.events.emit('landed', { entityId: v2.id, speed: 2 });
  samplerB.tick(); hold = false;
  let rockB = 0;
  for (let i = 0; i < VILLAGE.fleeTime * 30; i++) { game.tick(1 / 30); samplerB.tick(); if (onRock(v2)) rockB++; }
  check(to >= 0 && rockB === 0 && samplerB.bad === 0 && samplerB.steps > 0,
    `flee: a villager thrown mid-flee to ${bx.toFixed(1)},${by.toFixed(1)} keeps off the rock between it and its old flee tile ${tx},${ty} (${rockB} ticks on rock, ${samplerB.steps} steps, ${samplerB.bad} bad${samplerB.first ? `: ${samplerB.first}` : ''})`);
}

// ---- live rocks (round 39): placement tests the map's rock records only until the terrain system
// has turned them into rock entities; from then on only the entities count, so a tile a rock was
// carried off is free and the tile it was put down on is blocked.
{
  const game = createGame({ seed: 1 });
  const { world } = game;
  world.loadMap(buildIsland());
  const vs = game.systems.village;
  vs.setup();
  const opts = { setup: true }; // isolates the ground, building and rock rules from influence and trees (sim.validate: the system's validate takes no options)
  const rec = world.rocks.find((r) => vs.sim.validate('house', Math.floor(r.x), Math.floor(r.y), 'player', opts).reason === 'a rock is in the way');
  check(!!rec, `live rocks: before the first tick a map rock record blocks a house on its tile (${rec ? `${rec.x},${rec.y}` : 'none found'})`);
  game.tick(1 / 30);
  const tx = Math.floor(rec.x), ty = Math.floor(rec.y);
  const rock = world.query({ kind: 'rock' }).find((r) => r.x === rec.x && r.y === rec.y);
  check(!!rock && vs.sim.validate('house', tx, ty, 'player', opts).reason === 'a rock is in the way', 'live rocks: after the first tick its rock entity blocks the same tile');
  // somewhere free to put it down: the nearest tile a house fits on
  let to = null;
  for (let r = 3; r <= 12 && !to; r++)
    for (let dy = -r; dy <= r && !to; dy++)
      for (let dx = -r; dx <= r && !to; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && vs.sim.validate('house', tx + dx, ty + dy, 'player', opts).ok) to = { tx: tx + dx, ty: ty + dy };
  world.move(rock, to.tx + 0.5, to.ty + 0.5, world.heightAt(to.tx + 0.5, to.ty + 0.5)); // the hand carried it there
  const old = vs.sim.validate('house', tx, ty, 'player', opts), now = vs.sim.validate('house', to.tx, to.ty, 'player', opts);
  check(old.ok && now.reason === 'a rock is in the way',
    `live rocks: once moved, its old tile ${tx},${ty} takes a house (${old.reason ?? 'ok'}) and its new tile ${to.tx},${to.ty} does not (${now.reason ?? 'ok'})`);
  check(world.rocks.includes(rec), 'live rocks: the map keeps its authored rock records');
}

// ---- items and trees in flight (round 39): villagers never pick up wood that is airborne (thrown by
// the hand or the creature) or sinking, and never fell a tree that is.
{
  const game = newGame(1);
  const { world } = game;
  buildings(game, 'player', 'store')[0].wood = 0; // or nobody goes cutting
  game.clock.run(30 * 30, game.tick);
  const cutter = villagers(game, 'player').find((v) => v.job === 'forester' && !v.carry) ?? villagers(game, 'player').find((v) => v.job === 'forester');
  const at = (v) => ({ x: Math.floor(v.x) + 0.5, y: Math.floor(v.y) + 0.5 });
  const p = at(cutter);
  const flying = world.spawn('wood', { x: p.x, y: p.y, z: world.heightAt(p.x, p.y), vx: 0, vy: 0, vz: 0, amount: 2, grabbable: true, airborne: true });
  const sinking = world.spawn('wood', { x: p.x, y: p.y, z: world.heightAt(p.x, p.y), vx: 0, vy: 0, vz: 0, amount: 2, grabbable: true, sinking: true });
  let taken = 0;
  for (let i = 0; i < 20 * 30; i++) { game.tick(1 / 30); if (flying.carriedBy || sinking.carriedBy || !world.get(flying.id) || !world.get(sinking.id)) taken++; }
  check(taken === 0, `in flight: wood flagged airborne or sinking at a forester's feet is never picked up in 20 s (${taken} ticks taken)`);
  flying.airborne = false; // it landed
  let picked = false;
  for (let i = 0; i < 40 * 30 && !picked; i++) { game.tick(1 / 30); picked = !!flying.carriedBy || !world.get(flying.id); }
  check(picked, 'in flight: the same wood is picked up once it has landed (the check above can fail)');

  buildings(game, 'player', 'store')[0].wood = 0;
  game.systems.village.sim.setDay(0.5); // a morning, with the working day ahead
  const trees = () => world.query({ kind: 'tree' });
  const felled = (flag) => {
    const before = new Set(trees().map((t) => t.id));
    for (const t of trees()) t[flag] = true;
    for (let i = 0; i < 30 * 30; i++) game.tick(1 / 30);
    for (const t of trees()) t[flag] = false;
    return [...before].filter((id) => !world.get(id)).length;
  };
  const air = felled('airborne'), sink = felled('sinking');
  const before = new Set(trees().map((t) => t.id));
  for (let i = 0; i < 60 * 30; i++) game.tick(1 / 30);
  const control = [...before].filter((id) => !world.get(id)).length;
  check(air === 0 && sink === 0 && control > 0,
    `in flight: no tree felled while every tree is airborne (${air}) or sinking (${sink}) for 30 s; ${control} felled in the next 60 s once they are not`);
}

// ---- temples survive lightning and fire (round 43). Before, a temple at hp 0 was wrecked like any
// building and nothing repaired it; worshippers pray only at a usable temple, so power stopped for
// good. One lightning bolt (buildingDamage 0.5 plus the fire it lights) took a fresh temple to 0, and
// so did a fire on a temple one creature smash had chipped to 0.5. Every hp write on a temple now
// stops at VILLAGE.templeMinHp (stoneHp in src/village/sim.js). Seeds 1-3, both cases, free casts:
// the temple catches fire, never drops below the floor or wrecks, the fire goes out, and in the two
// minutes after that worship earns power again.
for (const seed of [1, 2, 3]) {
  for (const how of ['lightning', 'smash then fire']) {
    const game = newGame(seed);
    const log = record(game);
    const t = buildings(game, 'player', 'temple')[0];
    game.clock.run(30 * 30, game.tick);
    if (how === 'lightning') game.systems.miracles.cast('lightning', t.x, t.y, { free: true });
    else { t.hp = 1 - CREATURE.smashDamage; game.systems.miracles.cast('fire', t.x, t.y, { free: true }); }
    let low = t.hp, burnt = false;
    for (let i = 0; i < 40 * 30; i++) { game.tick(1 / 30); low = Math.min(low, t.hp); burnt ||= t.burning > 0; }
    const p0 = game.state.power;
    game.clock.run(2 * MIN, game.tick);
    const gain = game.state.power - p0;
    const wrecked = log['building-destroyed'].some((p) => p.buildingId === t.id);
    check(burnt && low >= VILLAGE.templeMinHp - 1e-9 && t.stage === 'done' && !wrecked && !(t.burning > 0) && gain > 0,
      `seed ${seed}, ${how} on the player temple: burnt ${burnt}, lowest hp ${low.toFixed(3)} (floor ${VILLAGE.templeMinHp}), ${t.stage}, fire out ${!(t.burning > 0)}, power +${gain.toFixed(2)} in the next 2 minutes`);
  }
}

// ---- the hand takes wood or grain out of a villager's arms (round 43). The item stops being
// carried (its carriedBy and the carrier's carry are cleared), so once it is set down a villager
// picks it up again. Before, carriedBy kept naming the old carrier, and villagers (looseNear,
// pickUp) and the creature skip any item with carriedBy set, so it lay there for good. Seeds 1-2.
for (const kind of ['wood', 'grain']) for (const seed of [1, 2]) {
  const game = newGame(seed);
  const { world, events } = game;
  let it = null;
  for (let i = 0; i < 5 * MIN && !it; i++) {
    game.tick(1 / 30);
    it = world.query({ kind }).find((w) => w.carriedBy && world.get(w.carriedBy)?.owner === 'player');
  }
  if (!check(it, `grab from arms (${kind}, seed ${seed}): found a player villager carrying ${kind}`)) continue;
  const carrier = world.get(it.carriedBy);
  it.held = true; it.airborne = false; // as hand.grab sets them before it emits grab
  events.emit('grab', { entityId: it.id, kind, x: it.x, y: it.y, z: it.z });
  const freed = it.carriedBy === null && carrier.carry === null;
  for (let i = 0; i < 15; i++) game.tick(1 / 30);
  // a gentle drop one tile toward the village centre, as hand.release does for a slow release
  const s = world.sites.village;
  const dx = Math.sign(s.x + 0.5 - it.x), dy = Math.sign(s.y + 0.5 - it.y);
  world.move(it, it.x + dx, it.y + dy, world.heightAt(it.x + dx, it.y + dy) + 0.5);
  it.held = false;
  game.systems.hand.launch(it, 0, 0, 0, false);
  events.emit('release', { entityId: it.id, kind, x: it.x, y: it.y, z: it.z, vx: 0, vy: 0, vz: 0 });
  // picked up: delivered (gone), or carried by a villager whose carry names it
  const picked = () => { const c = it.carriedBy && world.get(it.carriedBy); return !world.get(it.id) || (c?.kind === 'villager' && c.carry === it.id); };
  let t = 0;
  for (; t < 3 * MIN && !picked(); t++) game.tick(1 / 30);
  check(freed && picked(),
    `grab from arms (${kind}, seed ${seed}): taking it frees it (carriedBy ${it.carriedBy === null ? 'cleared' : it.carriedBy}, ${freed ? 'freed at the grab' : 'still carried after the grab'}) and a villager picks it up again (${picked() ? `after ${(t / 30).toFixed(0)} s` : 'not within 3 minutes'})`);
}

// ---- blueprints do not extend the village influence (round 43). A blueprint may go within
// buildingInfluenceR of a finished building of ours (or within influenceR of the temple), not of an
// unbuilt blueprint. Before, any building not wrecked counted, so blueprints placed one from the next
// chained across the island without anything being built (6 store blueprints reached 2.8 tiles
// from the rival centre). Seed 1: a store blueprint on the in-range spot farthest from the
// temple; a spot near it that was out of range stays out of range while it is a blueprint and is
// accepted once it counts as finished (stage set to 'done' for the test), so that spot fails only on
// influence.
{
  const game = newGame(1);
  const vs = game.systems.village;
  const { world } = game;
  const temple = buildings(game, 'player', 'temple')[0];
  let far = null;
  for (let ty = 1; ty < W - 1; ty++) for (let tx = 1; tx < W - 1; tx++) {
    const d = Math.hypot(tx + 0.5 - temple.x, ty + 0.5 - temple.y);
    if ((!far || d > far.d) && vs.validate('store', tx, ty).ok) far = { tx, ty, d };
  }
  const R = Math.ceil(VILLAGE.buildingInfluenceR);
  const out = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++)
    if (vs.validate('store', far.tx + dx, far.ty + dy).reason === 'out of range (outside the village influence)') out.push([far.tx + dx, far.ty + dy]);
  const b = world.get(vs.placeBlueprint('store', far.tx, far.ty));
  const reason = (p) => vs.validate('store', p[0], p[1]).reason;
  b.stage = 'done';
  const spot = out.find((p) => reason(p) === null);
  const whenDone = spot && reason(spot);
  b.stage = 'blueprint';
  const whenBlueprint = spot && reason(spot);
  check(b && spot && whenBlueprint === 'out of range (outside the village influence)' && whenDone === null,
    `blueprint influence: tile ${spot} beside a store blueprint ${far.d.toFixed(1)} tiles from the temple is "${whenBlueprint ?? 'ok'}" while it is a blueprint and "${whenDone ?? 'ok'}" once finished`);
}

finish('check-village');
