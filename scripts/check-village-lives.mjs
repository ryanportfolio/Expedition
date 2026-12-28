// Village lives check: node only. Homes and couples, children, the hours of the day, errands (fire, a hand
// up, newcomers, the dead), and a town that looks after itself when nobody plays. Exits 1 and prints each
// failing check.
//
//   node scripts/check-village-lives.mjs
import { VILLAGE as T, KINDS, HOMES } from '../src/village/config.js';
import { check, MIN, newGame, villagers, buildings, spotNear, stepSampler, finish } from './lib/village-check.mjs';

const run = (game, s, each) => { for (let i = 0; i < s * 30; i++) { game.tick(1 / 30); if (each?.(i) === false) return i / 30; } return s; };
const ours = (game) => villagers(game, 'player');
const grown = (game) => ours(game).filter((v) => v.job !== 'child');
const sim = (game) => game.systems.village.sim;
const listen = (game, ...types) => { const out = Object.fromEntries(types.map((t) => [t, []])); for (const t of types) game.events.on(t, (e) => out[t].push(e)); return out; };
const near = (v, o) => Math.hypot(v.x - o.x, v.y - o.y);

// ---- homes, couples and children
{
  const game = newGame(1), { world } = game, log = listen(game, 'child-coming', 'child-born', 'child-grown');
  run(game, 2);
  const homes = new Map(buildings(game, 'player').filter((b) => HOMES.includes(b.type)).map((b) => [b.id, b]));
  check(ours(game).every((v) => homes.has(v.home)), 'everyone has a home');
  for (const [id, b] of homes) check(ours(game).filter((v) => v.home === id).length <= KINDS[b.type].cap, `no more people than beds in ${b.type} #${id}`);
  const wed = grown(game).filter((v) => v.mate);
  check(wed.length >= 6 && wed.every((v) => world.get(v.mate)?.mate === v.id && world.get(v.mate).home === v.home), `couples live together (${wed.length} of ${grown(game).length} are paired)`);
  check(ours(game).filter((v) => v.job === 'child').length === T.startKids.player, 'the first children are there');
  buildings(game, 'player', 'store')[0].grain = 5000;
  // A new home: two who lodged with others move in together, and before long there is a child.
  const at = spotNear(game.systems.village, 'house', world.sites.village.x, world.sites.village.y), b = world.get(game.systems.village.placeBlueprint('house', ...at));
  Object.assign(b, { stage: 'done', woodHave: b.woodCost, progress: 99 });
  run(game, 3);
  const there = grown(game).filter((v) => v.home === b.id);
  check(there.length === 2 && there[0].mate === there[1].id, `two people set up in the new home (${there.map((v) => v.id)})`);
  run(game, 200, () => log['child-born'].length < 1);
  const born = log['child-born'][0], kid = born && world.get(born.id);
  check(log['child-coming'].length >= 1 && kid?.job === 'child' && kid.home === born.buildingId && world.get(kid.mum)?.home === kid.home, 'a child is born to a couple, at their home');
  check(sim(game).dropPlace(kid, world.sites.temple.x, world.sites.temple.y) === null, 'a child takes no job');
  run(game, T.childhood + 2);
  check(kid.job !== 'child' && log['child-grown'].some((e) => e.id === kid.id), `and grown up ${T.childhood} s later (${kid.job})`);
  check(!Object.keys(game.systems.village.stats().player.jobs).includes('breeder'), 'nobody has the job of having children');
}
{
  // No bed, no birth; no grain, no birth.
  const game = newGame(2), log = listen(game, 'child-born');
  T.patience = Infinity;
  run(game, 240, () => { buildings(game, 'player', 'store')[0].grain = 0; });
  check(log['child-born'].filter((e) => e.owner === 'player').length === 0, 'no children while the store is empty');
  T.patience = 35;
}

// ---- a day and a night
{
  const game = newGame(3), s = sim(game), { world } = game, share = (list, f) => list.filter(f).length / list.length;
  const sampler = stepSampler(game), tick = game.tick;
  game.tick = (dt) => { tick(dt); sampler.tick(); };
  s.setDay(0.6); run(game, 20);
  check(ours(game).every((v) => !v.inside), 'by day nobody is indoors');
  s.setDay(0.24); run(game, 25);
  const asleep = ours(game).filter((v) => v.inside);
  check(share(ours(game), (v) => v.inside) > 0.45, `at night most are at home (${asleep.length} of ${ours(game).length})`);
  check(asleep.every((v) => v.inside === v.home && v.grabbable === false), 'in their own homes, out of the hand\'s reach');
  check(ours(game).some((v) => v.watch && !v.inside) && ours(game).some((v) => v.work?.praying), 'a watchman and some who pray stay up');
  // A miracle outside gets them up; so does the morning.
  const h = world.get(asleep[0].home);
  game.systems.miracles.cast('heal', h.x, h.y, { free: true }); run(game, 1);
  check(!asleep[0].inside && asleep[0].grabbable, 'a miracle by the house gets them out of bed');
  run(game, 40); s.setDay(0.5); run(game, 10);
  check(ours(game).every((v) => !v.inside), 'and the morning gets everyone up');
  check(sampler.bad === 0, `nobody steps where they should not (${sampler.first})`);
  // Someone the hand sets to work at night gets on with it. A site keeps its builders up.
  s.setDay(0.24); run(game, 25);
  const v = grown(game).find((o) => !o.inside), f = buildings(game, 'player', 'field')[0];
  world.move(v, f.x, f.y, world.heightAt(f.x, f.y));
  game.events.emit('release', { entityId: v.id, kind: 'villager', x: f.x, y: f.y, z: v.z, thrown: false, shaken: false });
  game.events.emit('landed', { entityId: v.id, speed: 0.3 });
  run(game, 12);
  check(v.job === 'farmer' && !v.inside && (v.pose === 'work' || v.pose === 'carry'), `set down on a field at night, they farm (${v.job}, ${v.pose})`);
  buildings(game, 'player', 'store')[0].wood = 2000;
  const b = world.get(game.systems.village.placeBlueprint('house', ...spotNear(game.systems.village, 'house', world.sites.village.x, world.sites.village.y)));
  const took = run(game, 80, () => b.stage !== 'done');
  check(b.stage === 'done' && s.day < 0.45, `a house asked for at night is built that night (${took.toFixed(0)} s, ${b.stage}, hour ${s.day.toFixed(2)})`);
}
{
  // The same seed lives the same days.
  const story = () => { const game = newGame(5); run(game, 300); return ours(game).map((v) => [v.id, v.x, v.y, v.job, v.home, v.mate, v.inside].join()).join('|'); };
  check(story() === story(), 'a seed replays the same lives');
}

// ---- errands
{
  // A fire next door: water comes, and what a direct hit would burn down is lost all the same.
  let saved = 0, lost = 0, buckets = 0;
  for (const seed of [1, 2, 3, 4]) for (const direct of [false, true]) {
    const game = newGame(seed), h = buildings(game, 'player', 'house')[1];
    game.events.on('bucket', () => buckets++);
    run(game, 5);
    game.systems.miracles.ignite(h, direct ? 1 : 0.1);
    run(game, 25);
    if (direct ? h.stage === 'wrecked' : h.stage === 'done') direct ? lost++ : saved++;
  }
  check(buckets >= 8, `people carry water to a fire (${buckets} buckets over 8 fires)`);
  console.log(`  info: small fires put out ${saved} of 4, houses lost to a full blaze ${lost} of 4`);
}
{
  const game = newGame(1), { world } = game, log = listen(game, 'villager-died');
  run(game, 5);
  const [v] = grown(game).filter((o) => o.mate), mate = world.get(v.mate);
  v.hp = 0;
  const vill = sim(game).village('player');
  let mourned = false;
  run(game, 45, () => { mourned ||= mate.work?.pose === 'mourn'; });
  check(log['villager-died'].length === 1 && vill.graves.length === 1 && mourned && vill.graves[0].flowers > 0, `their other half lays a flower on the grave (${JSON.stringify(vill.graves)})`);
  // Thrown and dizzy: somebody comes to help them up.
  const d = grown(game).find((o) => !o.task && !o.inside && o !== mate), others = grown(game).filter((o) => o !== d && near(o, d) < 9);
  game.events.emit('landed', { entityId: d.id, speed: 8 });
  check(others.length === 0 || others.some((o) => o.task?.kind === 'help'), 'someone near goes to help a dizzy neighbour up');
}
{
  const game = newGame(1), log = listen(game, 'migrants-arrive');
  run(game, 2);
  sim(game).migrate({ how: 'awe', steps: 2 });
  let met = false;
  run(game, 150, () => { met ||= ours(game).some((v) => v.task?.kind === 'greet' && v.work?.pose === 'wave'); return !log['migrants-arrive'].length; });
  check(met && log['migrants-arrive'].length === 1, 'newcomers are waved in');
}

// ---- nobody plays: the town houses and feeds itself, one plain building at a time, and does not pile up wood
for (const seed of [1, 2]) {
  const game = newGame(seed), placed = listen(game, 'building-placed')['building-placed'], vs = game.systems.village;
  let full = 0, stuck = 0, most = 0, paced = false;
  run(game, 12 * 60, (i) => {
    if (i % 30) return;
    const s = vs.stats().player;
    full = s.population >= s.cap && !s.sites && s.wood >= KINDS.house.cost ? full + 1 : 0;
    stuck = Math.max(stuck, full);
    most = Math.max(most, buildings(game, 'player').filter((b) => b.self && b.stage !== 'done').length);
    paced ||= ours(game).some((v) => v.task?.kind === 'stake');
  });
  const s = vs.stats().player, mine = placed.filter((e) => e.owner === 'player');
  check(s.population >= 25 && stuck <= 75, `seed ${seed}: left alone for 12 minutes the town grows to ${s.population}, never full with timber to spare for longer than ${stuck} s`);
  check(paced && most === 1 && mine.length >= 3 && mine.every((e) => ['house', 'field', 'store'].includes(e.kind)), `seed ${seed}: plots paced out, one plain building at a time (${mine.map((e) => e.kind)}, at most ${most})`);
  check(s.wood < T.woodPlenty * 2, `seed ${seed}: no heap of wood nobody needs (${s.wood})`);
}

finish('check-village-lives');
