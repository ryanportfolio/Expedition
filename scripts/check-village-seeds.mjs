// Village check over many seeds: the core behaviour (jobs, wood, grain, power, a house built, the rival
// growing, safe steps) on seeds 2-12. Node only. Exits 1 and prints each failing check.
//
//   node scripts/check-village-seeds.mjs
import { check, MIN, newGame, villagers, buildings, stepSampler, spotNear, record, finish } from './lib/village-check.mjs';

// ---------------------------------------------------------------------------------------------
// 10. Seeds 2-12: the same core behaviour as seed 1 (jobs, wood, grain, power, a house built, rival
// growth, safe steps, nobody dies without a cause).
for (let seed = 2; seed <= 12; seed++) {
  const game = newGame(seed);
  const vs = game.systems.village;
  const log = record(game);
  const sampler = stepSampler(game);
  const rival0 = buildings(game, 'rival').filter((b) => b.stage === 'done').length;
  const jobs = new Set();
  let s5 = null, id = null, placedAt = 0, builtIn = null;
  for (let i = 1; i <= 10 * MIN; i++) {
    game.tick(1 / 30);
    sampler.tick();
    if (i <= 5 * MIN) for (const v of villagers(game, 'player')) if (v.job !== 'idle') jobs.add(v.job);
    if (i === 5 * MIN) s5 = vs.stats();
    if (i === MIN) {
      const at = spotNear(vs, 'house', game.world.sites.village.x, game.world.sites.village.y);
      id = at ? vs.placeBlueprint('house', at[0], at[1]) : null;
      placedAt = i;
    }
    if (id !== null && builtIn === null && game.world.get(id)?.stage === 'done') builtIn = (i - placedAt) / 30;
  }
  const rival1 = buildings(game, 'rival').filter((b) => b.stage === 'done').length;
  const good = jobs.size >= 3 && s5.player.woodDelivered > 0 && s5.player.grainHarvested > 0 && s5.power > 0 &&
    builtIn !== null && builtIn <= 240 && rival1 > rival0 && sampler.bad === 0 && sampler.steps > 200 && log['villager-died'].length === 0;
  check(good, `seed ${seed}: jobs ${[...jobs].join('/')}, wood +${s5.player.woodDelivered}, grain +${s5.player.grainHarvested}, power ${s5.power.toFixed(2)}, ` +
    `house ${id === null ? 'not placed' : builtIn === null ? 'never built' : `built in ${builtIn.toFixed(0)} s`}, rival ${rival0} -> ${rival1}, ` +
    `steps ${sampler.steps} (${sampler.bad} bad${sampler.first ? `: ${sampler.first}` : ''}), deaths ${log['villager-died'].length}`);
}

finish('check-village-seeds');
