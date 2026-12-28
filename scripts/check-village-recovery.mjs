// Village recovery check: ten minutes of chaos, fires through the real fire system, lost buildings coming
// back without blocking the player's own, on many seeds. Node only. Exits 1 and prints each failing check.
//
//   node scripts/check-village-recovery.mjs
import { liveRocks } from '../src/systems/terrain.js';
import { VILLAGE } from '../src/village/config.js';
import { check, MIN, newGame, villagers, buildings, spotNear, runChaos, finish } from './lib/village-check.mjs';

// Recovery alone: people who also build for themselves (check-village-lives.mjs) would muddle the counts.
VILLAGE.patience = Infinity;

// ---------------------------------------------------------------------------------------------
// 11. Chaos: 10 sim minutes of what the hand and miracles may do, from a seeded stand-in for the
// player (the procedure above). Throws villagers anywhere (water sinks them, as the hand does), some
// throws lethal, wrecks buildings, casts fire on buildings and lightning on villagers through the
// real miracles system whenever worship has paid for them (fire spreads, wrecks and burns out on its
// own), rain, blueprints, trees burnt away. The village must not throw, must keep positions finite
// and steps legal, fire each death and destruction once, survive, and rebuild 2+ lost buildings.
{
  const { game, world, vs, log, sampler, threw, nan, ticks, ignitions, longestEmpty, casts, fizzles } = runChaos(3, 99);
  check(!threw, `chaos: no exception in ${ticks} ticks${threw ? `: ${threw.stack || threw}` : ''}`);
  check(nan === 0, `chaos: no NaN positions (${nan})`);
  check(sampler.bad === 0 && sampler.steps > 1000, `chaos: ${sampler.steps} walking steps, all on walkable ground within 1 height${sampler.first ? ` (first bad: ${sampler.first})` : ''}`);
  const died = log['villager-died'], des = log['building-destroyed'];
  check(died.length > 0 && new Set(died.map((p) => p.id)).size === died.length, `chaos: villager-died fired once per villager (${died.length} deaths)`);
  check(died.every((p) => !world.get(p.id)), 'chaos: every dead villager was removed');
  check(des.length > 0 && new Set(des.map((p) => p.buildingId)).size === des.length, `chaos: building-destroyed fired once per building (${des.length})`);
  check(log['building-complete'].length > 0, `chaos: blueprints still get built (${log['building-complete'].length})`);
  check(ignitions > 0, `chaos: the real fire system lit buildings (${ignitions} ignitions)`);
  const st = vs.stats();
  check(st.player.population > 0, `chaos: the player village survives (${st.player.population} villagers, ${st.player.buildings} buildings, ${st.player.wrecked} wrecks)`);
  check(longestEmpty <= (VILLAGE.settlerInterval + 1) * 30,
    `chaos: the player village is never empty for longer than one settler interval (longest ${(longestEmpty / 30).toFixed(1)} s, limit ${VILLAGE.settlerInterval + 1} s)`);
  const rebuilt = buildings(game, 'player').filter((b) => b.auto && b.stage === 'done').length;
  check(rebuilt > 0, `chaos: the village rebuilt lost buildings itself (${rebuilt} re-placed and finished)`);
  check(rebuilt >= 2, `chaos: with margin, 2+ lost buildings re-placed and finished at the end (${rebuilt})`);
  const stuck = villagers(game).filter((v) => v.hp > 0 && !v.held && !vs.sim.paths.walkable(Math.floor(v.x), Math.floor(v.y)));
  console.log(`  chaos end: player ${JSON.stringify(st.player)}; ${stuck.length} live villagers off walkable ground; longest empty ${(longestEmpty / 30).toFixed(1)} s; ${rebuilt} rebuilt; ` +
    `paid casts fire ${casts.fire}, lightning ${casts.lightning} (fizzled ${fizzles.fire}, ${fizzles.lightning}); ${ignitions} building ignitions`);
}

// ---------------------------------------------------------------------------------------------
// 12. Recovery after a fire, through the real fire system. Seeds 1-6: fire miracles on the player
// village (the centre first, then standing buildings) until 3+ buildings are wrecked. Within 6 sim
// minutes of the first cast the village clears the wrecks, re-places at least 2 of the lost
// buildings near their old spots and finishes them, population is at least its pre-fire level minus
// 2, no type ends with more buildings than before the fire, and no footprints overlap. The rival
// village recovers from a fire the same way, in its own buildings.
function fireUntilLost(game, owner, centre, minLost) {
  const M = game.systems.miracles;
  const lost = [];
  game.events.on('building-destroyed', (p) => {
    const b = game.world.get(p.buildingId);
    if (b?.owner === owner) lost.push({ id: b.id, type: b.type, x: b.x, y: b.y });
  });
  // Gardens and statues do not burn, so a fire is set on the nearest thing that does.
  const near = (o) => Math.hypot(o.x - centre.x, o.y - centre.y);
  let casts = 0, at = buildings(game, owner).filter((b) => b.flammable && b.type !== 'temple').sort((a, b) => near(a) - near(b) || a.id - b.id)[0];
  while (at && casts < 4) {
    M.cast('fire', at.x, at.y, { free: true });
    casts++;
    game.clock.run(40 * 30, game.tick);
    if (lost.length >= minLost) break;
    at = buildings(game, owner).find((b) => b.stage === 'done' && b.type !== 'temple' && b.flammable && b.hp > 0.5 && !(b.burning > 0));
  }
  return { lost, casts };
}
/** Re-placed buildings of `owner`, finished, each matched to a different lost building of its type
 * whose old centre is within rebuildRadius + 1 tiles. */
function rebuiltFor(game, owner, lost) {
  const free = [...lost];
  let n = 0;
  for (const b of buildings(game, owner).filter((u) => u.auto && u.stage === 'done')) {
    const i = free.findIndex((l) => l.type === b.type && Math.hypot(l.x - b.x, l.y - b.y) <= VILLAGE.rebuildRadius + 1);
    if (i >= 0) { free.splice(i, 1); n++; }
  }
  return n;
}
const standingByType = (game, owner) => {
  const m = {};
  for (const b of buildings(game, owner)) if (b.stage !== 'wrecked') m[b.type] = (m[b.type] ?? 0) + 1;
  return m;
};
const overlaps = (game) => {
  const all = game.world.query({ kind: 'building' });
  const clash = [];
  for (const p of all) for (const q of all)
    if (p.id < q.id && p.tx < q.tx + q.fw && q.tx < p.tx + p.fw && p.ty < q.ty + q.fh && q.ty < p.ty + p.fh) clash.push(`${p.type}#${p.id}/${q.type}#${q.id}`);
  return clash;
};
{
  const rows = [];
  for (let seed = 1; seed <= 6; seed++) {
    const game = newGame(seed);
    const vs = game.systems.village;
    game.clock.run(MIN, game.tick);
    const pop0 = vs.stats().player.population;
    const before = standingByType(game, 'player');
    const t0 = vs.sim.time;
    const site = game.world.sites.village;
    vs.placeBlueprint('house', 3, 3); // in the sea: sets the player's lastReason to 'water'
    const reason0 = vs.lastReason;
    // Watch every write to lastReason. A re-placement that went through placeBlueprint would write null
    // just before its 'building-placed' event. The value itself need not stay 'water': the rival's
    // growth plan places through placeBlueprint too.
    let reason = vs.sim.lastReason, nullWrite = false, autoPlaced = 0, autoTouched = 0, onRock = 0;
    const rocks = liveRocks(game.world).length;
    Object.defineProperty(vs.sim, 'lastReason', { configurable: true, enumerable: true, get: () => reason, set: (v) => { reason = v; if (v === null) nullWrite = true; } });
    game.events.on('building-placed', (p) => {
      const nb = game.world.get(p.buildingId);
      if (nb?.auto) {
        autoPlaced++; if (nullWrite) autoTouched++;
        const inside = (q) => q.x >= nb.tx && q.x < nb.tx + nb.fw && q.y >= nb.ty && q.y < nb.ty + nb.fh;
        if (liveRocks(game.world).some(inside)) onRock++; // the rocks validate() tests
      }
      nullWrite = false;
    });
    // A rock lands on the first lost building's spot as it falls: its re-placed blueprint must avoid it.
    let rocked = false;
    game.events.on('building-destroyed', (p) => {
      const b = game.world.get(p.buildingId);
      if (rocked || b?.owner !== 'player') return;
      rocked = true;
      game.world.spawn('rock', { x: b.x, y: b.y, z: game.world.heightAt(b.x, b.y), vx: 0, vy: 0, vz: 0, size: 1, grabbable: true, hp: 1 });
    });
    const { lost, casts } = fireUntilLost(game, 'player', { x: site.x + 0.5, y: site.y + 0.5 }, 3);
    let firstTwo = null;
    while (vs.sim.time - t0 < 6 * 60) {
      game.tick(1 / 30);
      if (firstTwo === null && rebuiltFor(game, 'player', lost) >= 2) firstTwo = vs.sim.time - t0;
    }
    const after = standingByType(game, 'player');
    const extra = Object.keys(after).filter((k) => after[k] > (before[k] ?? 0)).map((k) => `${k} ${before[k] ?? 0} -> ${after[k]}`);
    rows.push({
      seed, casts, lost: lost.length, types: lost.map((l) => l.type).join('/'), rebuilt: rebuiltFor(game, 'player', lost), firstTwo,
      pop0, pop: vs.stats().player.population, wrecks: vs.stats().player.wrecked, extra, clash: overlaps(game),
      reason0, autoPlaced, autoTouched, rocks, onRock,
    });
  }
  for (const r of rows) console.log(`  info: recovery seed ${r.seed}: ${r.casts} casts, lost ${r.lost} (${r.types}), rebuilt ${r.rebuilt}, 2 finished after ${r.firstTwo?.toFixed(0)} s, population ${r.pop0} -> ${r.pop}, ${r.wrecks} wrecks left`);
  check(rows.every((r) => r.lost >= 3), `recovery: fire wiped 3+ player buildings on every seed (${rows.map((r) => `${r.seed}: ${r.lost}`).join(', ')})`);
  check(rows.every((r) => r.firstTwo !== null && r.firstTwo <= 6 * 60), `recovery: 2+ lost buildings re-placed near their old spots and finished within 6 sim minutes (${rows.map((r) => `${r.seed}: ${r.rebuilt}`).join(', ')})`);
  check(rows.every((r) => r.pop >= r.pop0 - 2), `recovery: population back to at least its pre-fire level minus 2 (${rows.map((r) => `${r.seed}: ${r.pop0} -> ${r.pop}`).join(', ')})`);
  check(rows.every((r) => r.extra.length === 0), `recovery: no building type ends above its pre-fire count${rows.some((r) => r.extra.length) ? ` (${rows.filter((r) => r.extra.length).map((r) => `${r.seed}: ${r.extra.join(', ')}`).join('; ')})` : ''}`);
  check(rows.every((r) => r.clash.length === 0), `recovery: no footprints overlap${rows.some((r) => r.clash.length) ? ` (${rows.map((r) => r.clash.join(', ')).join('; ')})` : ''}`);
  check(rows.every((r) => r.wrecks === 0), `recovery: every wreck was cleared away (${rows.map((r) => `${r.seed}: ${r.wrecks}`).join(', ')})`);
  check(rows.every((r) => r.rocks > 0 && r.onRock === 0),
    `recovery: rocks stand on the island and no re-placed blueprint covers one (${rows.map((r) => `${r.seed}: ${r.rocks} rocks, ${r.onRock} of ${r.autoPlaced} on a rock`).join(', ')})`);
  check(rows.every((r) => r.reason0 === 'water' && r.autoPlaced > 0 && r.autoTouched === 0),
    `recovery: the village's own re-placements never write lastReason (${rows.map((r) => `${r.seed}: ${r.autoTouched} of ${r.autoPlaced}`).join(', ')})`);

  // The rival village, in its own buildings.
  const game = newGame(1);
  const vs = game.systems.village;
  game.clock.run(MIN, game.tick);
  const before = standingByType(game, 'rival');
  const t0 = vs.sim.time;
  const rs = game.world.sites.rival;
  const { lost } = fireUntilLost(game, 'rival', { x: rs.x + 0.5, y: rs.y + 0.5 }, 3);
  game.clock.run(Math.max(0, Math.round((6 * 60 - (vs.sim.time - t0)) * 30)), game.tick);
  const n = rebuiltFor(game, 'rival', lost);
  const re = buildings(game, 'rival').filter((b) => b.auto);
  const after = standingByType(game, 'rival');
  // The rival also grows by its own plan, so its count may rise by the buildings that plan added.
  check(lost.length >= 3 && n >= 2 && re.length >= n && re.every((b) => b.owner === 'rival'),
    `recovery: the rival village re-places and finishes its own lost buildings (lost ${lost.length}: ${lost.map((l) => l.type).join('/')}; rebuilt ${n})`);
  console.log(`  info: rival recovery: before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
}

// ---------------------------------------------------------------------------------------------
// 13. Recovery never blocks or duplicates the player's own blueprints: a house placed on a fresh
// wreck takes the lost house's place (no second house comes back), and a house placed over a
// re-placed blueprint that has no wood yet succeeds and replaces it (again one house, not two).
// With three houses lost and recovery under way, six player blueprints placed in a row are all
// accepted (no cap on the player's own sites), keep every lost house on its rebuild path, and both
// a re-placed house and a player blueprint get finished.
{
  const game = newGame(1);
  const vs = game.systems.village;
  game.clock.run(MIN, game.tick);
  const houses0 = buildings(game, 'player', 'house').filter((b) => b.stage !== 'wrecked').length;
  const [a, b] = buildings(game, 'player', 'house').filter((h) => h.stage === 'done');
  const centre = (h) => [h.tx + ((h.fw - 1) >> 1), h.ty + ((h.fh - 1) >> 1)];
  a.hp = 0;
  game.tick(1 / 30);
  const idA = vs.placeBlueprint('house', ...centre(a));
  check(idA !== null && vs.lastReason === null, `a house placed on a fresh wreck is accepted (${vs.lastReason})`);
  check(vs.sim.village('player').lost.every((r) => r.type !== 'house'), 'the placed house takes the lost house\'s place on the rebuild list');

  b.hp = 0;
  let auto = null;
  const off = game.events.on('building-placed', (p) => { const e = game.world.get(p.buildingId); if (e?.auto && e.type === 'house') auto ??= e; });
  for (let i = 0; i < 3 * MIN && !auto; i++) game.tick(1 / 30);
  off();
  check(auto && auto.stage === 'blueprint' && !(auto.woodHave > 0) && auto.tx === b.tx && auto.ty === b.ty,
    `the lost house comes back as a blueprint on its old footprint once its wreck is cleared (${auto ? `${auto.stage}, wood ${auto.woodHave}, at ${auto.tx},${auto.ty} vs ${b.tx},${b.ty}` : 'none'})`);
  const idB = auto ? vs.placeBlueprint('house', ...centre(auto)) : null;
  check(idB !== null && auto && !game.world.get(auto.id), `the player may place a house over a re-placed blueprint with no wood yet (${vs.lastReason})`);
  game.clock.run(4 * MIN, game.tick);
  const houses = buildings(game, 'player', 'house').filter((h) => h.stage !== 'wrecked');
  check(houses.length === houses0 && houses.every((h) => !h.auto), `no house is rebuilt twice (${houses0} houses before, ${houses.length} after, ${houses.filter((h) => h.auto).length} re-placed)`);
  check(game.world.get(idA)?.stage === 'done' && game.world.get(idB)?.stage === 'done', 'both player-placed houses got built');
  check(overlaps(game).length === 0, `no footprints overlap (${overlaps(game).join(', ')})`);

  // The player's own blueprints and recovery do not block each other. Three houses are lost; once
  // recovery has re-placed one (a re-placed blueprint open, the others waiting), six player
  // blueprints of other kinds placed in a row, none of them built yet, are all accepted (no cap on
  // the player's own sites); they leave the rebuild of all three houses in place (each lost house is
  // still waiting or re-placed: one placed over a re-placed blueprint with no wood yet sends that
  // house back to waiting, as above); and within 4 sim minutes the village finishes both a
  // re-placed house and one of the player's six.
  const site = game.world.sites.village;
  const isSite = (u) => (u.stage === 'blueprint' || u.stage === 'building') && u.hp > 0;
  const autoHouses = () => buildings(game, 'player', 'house').filter((u) => u.auto && u.stage !== 'wrecked');
  const lostHouses = () => vs.sim.village('player').lost.filter((r) => r.type === 'house').length;
  const doomed = buildings(game, 'player', 'house').filter((u) => u.stage === 'done').slice(0, 3);
  for (const h of doomed) h.hp = 0;
  for (let i = 0; i < 2 * MIN && !autoHouses().some(isSite); i++) game.tick(1 / 30);
  const autoBefore = autoHouses().filter(isSite).length, lostBefore = lostHouses();
  check(doomed.length === 3 && autoBefore >= 1 && lostBefore >= 1 && autoBefore + lostBefore === 3,
    `recovery is under way when the player starts placing (${doomed.length} houses lost: ${autoBefore} re-placed and open, ${lostBefore} waiting)`);
  const ownOpen = () => buildings(game, 'player').filter((u) => !u.auto && isSite(u)).length;
  const own0 = ownOpen();
  const kinds = ['store', 'field', 'store', 'store', 'field', 'store'];
  const ids = [];
  const got = kinds.map((kind, i) => {
    const at = spotNear(vs, kind, site.x + [-3, 3, 0, 0, -3, 3][i], site.y + [0, 0, -3, 3, 3, -3][i]);
    const id = at ? vs.placeBlueprint(kind, at[0], at[1]) : null;
    if (id !== null) ids.push(id);
    return id !== null ? 'ok' : `${kind} refused: ${at ? vs.lastReason : 'no valid spot'}`;
  });
  check(got.every((g) => g === 'ok') && ownOpen() === own0 + kinds.length,
    `six player blueprints in a row are all accepted beside recovery (${got.join(', ')}; player sites open ${own0} -> ${ownOpen()})`);
  const autoAfter = autoHouses().length, lostAfter = lostHouses();
  check(autoAfter + lostAfter === 3, `the player's six blueprints leave the rebuild of all 3 lost houses in place (${autoAfter} re-placed, ${lostAfter} waiting)`);
  game.clock.run(4 * MIN, game.tick);
  const autoDone = autoHouses().filter((u) => u.stage === 'done').length;
  const ownDone = ids.filter((id) => game.world.get(id)?.stage === 'done').length;
  check(autoDone >= 1 && ownDone >= 1,
    `4 sim minutes later both paths moved: ${autoDone} re-placed houses finished, ${ownDone} of the player's six finished (re-placed open ${autoHouses().filter(isSite).length}, still lost ${lostHouses()})`);
  check(overlaps(game).length === 0, `no footprints overlap after recovery and the player's six (${overlaps(game).join(', ')})`);
}

// ---------------------------------------------------------------------------------------------
// 15. Fire on the player village every 60 s for 10 sim minutes (seed 4), each cast on the most
// central standing building that is not the temple: the village ends with at least settlerMinPop
// villagers and still finishes 2+ buildings in the last 5 minutes.
{
  const game = newGame(4);
  const vs = game.systems.village;
  const site = game.world.sites.village;
  const done = [];
  game.events.on('building-complete', (p) => { if (p.owner === 'player') done.push(vs.sim.time); });
  const t0 = vs.sim.time;
  let casts = 0, destroyed = 0;
  game.events.on('building-destroyed', () => destroyed++);
  for (let m = 0; m < 10; m++) {
    const b = buildings(game, 'player').filter((u) => u.type !== 'temple' && u.flammable && u.stage === 'done' && u.hp > 0)
      .sort((a, c) => Math.hypot(a.x - site.x, a.y - site.y) - Math.hypot(c.x - site.x, c.y - site.y) || a.id - c.id)[0];
    if (b && game.systems.miracles.cast('fire', b.x, b.y, { free: true })) casts++;
    game.clock.run(MIN, game.tick);
  }
  const pop = vs.stats().player.population;
  const late = done.filter((t) => t - t0 > 5 * 60).length;
  console.log(`  info: fire every 60 s: ${casts} casts, ${destroyed} destroyed, population ${pop}, ${late} of ${done.length} completions in the last 5 minutes`);
  check(casts === 10 && pop >= VILLAGE.settlerMinPop && late >= 2,
    `fire every 60 s for 10 minutes: ${casts} casts, ${destroyed} destroyed, ${pop} villagers left (floor ${VILLAGE.settlerMinPop}), ${late} of ${done.length} completions in the last 5 minutes (want 2+)`);
}

// ---------------------------------------------------------------------------------------------
// 17. Recovery sweep: the section 11 chaos procedure on 10 more seeds (SWEEP: game seed g with chaos
// seed 1000 + g, g = 1..10), everything measured at the end of the 10 chaos minutes (no calm period
// after). In every seed: the player village never has more than VILLAGE.rebuildSites re-placed
// (lost-building) sites open at once; it finishes 2+ re-placed lost buildings while the chaos runs
// and has 2+ of them standing finished at the end; at the end its stores hold wood
// or grain (only standing, finished stores count; the temple holds no stock); it has 3+ villagers;
// the chaos god cast at least one paid fire or lightning (so a run where every cast fizzled, an
// easy run, fails); and every walking step was legal throughout.
{
  const SWEEP = [[1, 1001], [2, 1002], [3, 1003], [4, 1004], [5, 1005], [6, 1006], [7, 1007], [8, 1008], [9, 1009], [10, 1010]];
  const isOpen = (b) => (b.stage === 'blueprint' || b.stage === 'building') && b.hp > 0;
  const rows = [];
  for (const [g, c] of SWEEP) {
    let maxAuto = 0, autoDone = 0;
    const r = runChaos(g, c, {
      init: (game) => game.events.on('building-complete', (p) => {
        const b = game.world.get(p.buildingId);
        if (b?.auto && b.owner === 'player') autoDone++;
      }),
      each: (game) => { maxAuto = Math.max(maxAuto, buildings(game, 'player').filter((b) => b.auto && isOpen(b)).length); },
    });
    const pb = buildings(r.game, 'player');
    const stores = pb.filter((b) => b.type === 'store' && b.stage === 'done' && b.hp > 0);
    const wood = stores.reduce((s, b) => s + (b.wood ?? 0), 0), grain = stores.reduce((s, b) => s + (b.grain ?? 0), 0);
    const standing = pb.filter((b) => b.auto && b.stage === 'done').length;
    const own = pb.filter((b) => !b.auto && isOpen(b)).length;
    rows.push({ g, c, threw: r.threw, bad: r.sampler.bad, first: r.sampler.first, maxAuto, autoDone, standing, own, wood, grain,
      pop: r.vs.stats().player.population, casts: r.casts });
  }
  for (const r of rows) {
    console.log(`  info: sweep ${r.g}/${r.c}: ${r.pop} villagers, wood ${r.wood}, grain ${r.grain}, ${r.standing} re-placed standing, ${r.autoDone} re-placed finished, ` +
      `most re-placed sites open ${r.maxAuto}, ${r.own} other sites open; paid casts fire ${r.casts.fire}, lightning ${r.casts.lightning}`);
  }
  const per = (f) => rows.map((r) => `${r.g}/${r.c}: ${f(r)}`).join(', ');
  check(rows.every((r) => !r.threw), `sweep: no exception${rows.some((r) => r.threw) ? ` (${rows.filter((r) => r.threw).map((r) => `${r.g}/${r.c}: ${r.threw.stack || r.threw}`).join('; ')})` : ''}`);
  check(rows.every((r) => r.maxAuto <= VILLAGE.rebuildSites), `sweep: never more than ${VILLAGE.rebuildSites} re-placed sites open (most: ${per((r) => r.maxAuto)})`);
  check(rows.every((r) => r.autoDone >= 2), `sweep: 2+ re-placed lost buildings finished during the chaos (${per((r) => r.autoDone)})`);
  check(rows.every((r) => r.standing >= 2), `sweep: 2+ re-placed lost buildings standing finished at the end of the chaos (${per((r) => r.standing)})`);
  // One seed may have its last store on fire at the very moment the chaos stops.
  check(rows.filter((r) => r.wood > 0 || r.grain > 0).length >= rows.length - 1, `sweep: wood or grain in the stores at the end of the chaos (${per((r) => `wood ${r.wood} grain ${r.grain}`)})`);
  check(rows.every((r) => r.pop >= 3), `sweep: 3+ villagers at the end of the chaos (${per((r) => r.pop)})`);
  check(rows.every((r) => r.casts.fire + r.casts.lightning > 0), `sweep: the chaos god cast paid miracles in every seed (${per((r) => `fire ${r.casts.fire} lightning ${r.casts.lightning}`)})`);
  check(rows.every((r) => r.bad === 0), `sweep: every walking step legal${rows.some((r) => r.bad) ? ` (${rows.filter((r) => r.bad).map((r) => `${r.g}/${r.c}: ${r.first}`).join('; ')})` : ''}`);
}

finish('check-village-recovery');
