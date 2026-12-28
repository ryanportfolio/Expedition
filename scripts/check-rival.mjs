// The other god check: node only, no browser. When it comes and how often, that every prank can be
// answered (swat, tug of war, a throw, a miracle, the giant) and leaves nothing broken when it is not, that it
// never kills, that it keeps away from tales and feasts, bows at the win and turns up on the next island, that
// it survives a save in the middle of anything; and that kind and cruel deeds weigh alike, tire alike, count
// only when somebody sees them, and count by night. Exits 1 and prints each failing check.
//
//   node scripts/check-rival.mjs
import { createGame } from '../src/game.js';
import { islandMap } from '../src/world/islands.js';
import { capture, restore } from '../src/save/save.js';
import { TUNING as MIRACLES } from '../src/miracles/tuning.js';
import { RIVAL } from '../src/rival/tuning.js';

const warn = console.warn;
console.warn = (...a) => { if (!String(a[0]).startsWith('art registry')) warn(...a); }; // painters load only in the browser
const fails = [];
let passes = 0;
const check = (ok, msg) => { if (ok) passes++; else { fails.push(msg); console.log(`FAIL ${msg}`); } return !!ok; };

function newGame({ seed = 1, giant = false, play = true } = {}) {
  const game = createGame({ seed });
  game.display.setDevice(1920, 1080, 1);
  game.world.loadMap(islandMap(0));
  game.systems.village.setup();
  if (giant) game.systems.creature.setup();
  game.systems.tales.update = () => {};
  if (play) game.state.screen = 'play';
  game.camera.edgePan = false;
  game.seen = [];
  for (const type of ['rival-come', 'rival-beaten', 'rival-away', 'unseen', 'villager-died']) game.events.on(type, (p) => game.seen.push({ type, at: game.clock.time, ...p }));
  return game;
}
const run = (game, s, until = null) => { for (let i = 0; i < s * 30; i++) { if (until?.()) return true; game.clock.run(1, game.tick); } return !!until?.(); };
const R = (game) => game.systems.rival, S = (game) => R(game).state;
const count = (game, type) => game.seen.filter((e) => e.type === type).length;
const folk = (game, owner) => game.world.query({ kind: 'villager' }).filter((v) => v.owner === owner && v.hp > 0);
const atHome = (game) => S(game).mode === 'home';
/** A game with the prank `id` under way. */
function prank(id, opts = {}) {
  const game = newGame(opts);
  run(game, 20);
  game.systems.village.sim.setDay(id === 'dark' ? 0.22 : 0.62);
  run(game, 1);
  check(R(game).visit(id), `${id}: it sets out`);
  check(run(game, 40, () => S(game).mode === 'prank'), `${id}: it gets there (${S(game).mode})`);
  return game;
}

// ---- pace: nobody answers it for 16 minutes
{
  const game = newGame({ seed: 3 });
  run(game, 960);
  const come = game.seen.filter((e) => e.type === 'rival-come'), gaps = come.slice(1).map((e, i) => e.at - come[i].at);
  check(come.length >= 4 && come.length <= 8, `${come.length} visits in 16 minutes`);
  check(come[0]?.at > RIVAL.first && come[0].prank === 'hello', `the first is only a look round, at ${come[0]?.at.toFixed(0)} s`);
  check(Math.min(...gaps) > 120, `never sooner than two minutes after the last (${gaps.map((g) => g.toFixed(0)).join(', ')})`);
  check(come.every((e, i) => i === 0 || e.prank !== come[i - 1].prank), `never the same thing twice running (${come.map((e) => e.prank).join(', ')})`);
  check(!game.seen.some((e) => e.type === 'villager-died'), 'nobody died of it');
  check(game.world.query({ kind: 'building' }).every((b) => b.owner !== 'player' || b.hp > 0.7), 'no building is worse than a tile short');
  const quiet = newGame({ seed: 3 });
  quiet.state.tales.open = [{ id: 'x', on: true }];
  run(quiet, 200);
  check(count(quiet, 'rival-come') === 0, 'it stays at home while a tale is played');
  const off = newGame({ seed: 3, play: false });
  run(off, 100);
  check(S(off).mode === null, 'and sleeps unless the game is being played');
}

// ---- every prank, with nobody to stop it
const TAKES = new Set(['sack', 'tile', 'sheep', 'tempt']);
for (const id of R(newGame()).god.pranks) {
  const game = prank(id), people = folk(game, 'player').length;
  let frogs = 0, dark = 0;
  check(run(game, 70, () => { frogs = Math.max(frogs, game.world.query({ kind: 'beast' }).length); dark = Math.max(dark, S(game).dark.length); return atHome(game); }), `${id}: it goes home again`);
  if (TAKES.has(id)) check(count(game, 'rival-away') === 1, `${id}: it gets away with something`);
  if (id === 'frogs') check(frogs === RIVAL.frogs, `${frogs} frogs`);
  if (id === 'dark') check(dark >= 3, `${dark} homes in the dark`);
  if (id === 'tempt') check(folk(game, 'player').length >= people - 1, 'one person at most');
  run(game, RIVAL.dark);
  check(game.world.query({ kind: 'beast' }).length === 0 && S(game).dark.length === 0 && S(game).strays.length === 0, `${id}: and in a minute nothing is left of it`);
  check(!game.seen.some((e) => e.type === 'villager-died') && !game.world.query({ kind: 'villager' }).some((v) => v.taken), `${id}: nobody hurt, nobody left hanging`);
}

// ---- answering it
/** The pointer goes through the glove, `fast` or slowly. */
function sweep(game, fast) {
  const g = S(game);
  game.camera.centerOn(g.x, g.y, g.z);
  const m = R(game).god.middle(), s = game.input.synth, n = fast ? 4 : 90;
  for (let i = 0; i <= n; i++) { s.move(Math.round(m.x - 80 + (160 * i) / n), Math.round(m.y)); game.clock.run(1, game.tick); }
}
{
  const game = prank('cloud');
  sweep(game, false);
  check(S(game).mode === 'prank', `a slow hand passes over it (${S(game).mode})`);
  const before = game.state.belief, power = game.state.power;
  sweep(game, true);
  check(S(game).mode === 'stun' && count(game, 'rival-beaten') === 1, `a fast one knocks it flying (${S(game).mode})`);
  check(game.state.belief > before && game.state.power > power && game.world.query({ kind: 'grain' }).some((e) => e.madeBy === 'rival'), 'that pays belief, worship and its purse');
  run(game, 3, () => S(game).body !== null);
  const e = game.world.get(S(game).body);
  if (check(e?.kind === 'glove' && e.grabbable, 'it lies there to be picked up')) {
    game.events.emit('grab', { entityId: e.id, kind: e.kind });
    game.systems.hand.launch(e, 6, 0, 8, true);
    check(run(game, 12, () => S(game).body === null) && S(game).mode !== 'stun', 'thrown, it gets up again');
  }
  check(run(game, 60, () => atHome(game)), 'and runs home');
}
for (const [id, kind] of [['sack', 'grain'], ['tempt', 'villager'], ['sheep', 'beast']]) {
  const game = prank(id), n = folk(game, 'player').length, hand = game.systems.hand.state;
  check(run(game, 60, () => S(game).mode === 'leave' && S(game).loot !== null), `${id}: it makes off with something`);
  const e = game.world.get(S(game).loot);
  check(e?.kind === kind, `${id}: that is a ${kind}`);
  e.held = true;
  hand.held = [e.id];
  game.events.emit('grab', { entityId: e.id, kind: e.kind });
  check(S(game).mode === 'tug', `${id}: the hand takes hold of it too`);
  check(run(game, 5, () => S(game).mode === 'stun'), `${id}: hold on, and it lets go`);
  e.held = false; hand.held = [];
  check(game.world.get(e.id) === e && !e.taken && e.carriedBy !== -1 && folk(game, 'player').length === n, `${id}: what it had is the player's again`);
}
{
  const thrown = prank('cloud');
  run(thrown, 1); // up over the roofs, where nothing else is in the way
  const s = S(thrown), rock = thrown.world.spawn('rock', { x: s.x - 3, y: s.y, z: s.z + 1, size: 1, grabbable: true, hp: 1 });
  thrown.systems.hand.launch(rock, 12, 0, 3, true);
  check(run(thrown, 1, () => S(thrown).mode === 'stun'), 'a rock knocks it over');
  for (const m of ['rain', 'fire', 'lightning']) {
    const game = prank('sack');
    game.systems.miracles.cast(m, S(game).x, S(game).y, { free: true });
    run(game, 0.2);
    check(['shy', 'stun'].includes(S(game).mode), `${m} at it scares it off (${S(game).mode})`);
  }
  const g = prank('cloud', { giant: true }), c = g.systems.creature.entity;
  g.world.move(c, S(g).x + 1.5, S(g).y + 1.5, c.z);
  S(g).giantT = RIVAL.giantAfter;
  run(g, 1);
  check(g.seen.some((e) => e.type === 'rival-beaten' && e.how === 'giant'), 'the giant shoos it when nobody else does');
}

// ---- saved in the middle of anything
for (const id of ['tempt', 'frogs', 'dark']) {
  const a = prank(id);
  run(a, id === 'tempt' ? 14 : 3);
  const b = createGame({ seed: 9 });
  b.systems.tales.update = () => {};
  restore(b, JSON.parse(JSON.stringify(capture(a))));
  b.state.screen = 'play';
  const same = () => { const [p, q] = [a, b].map((g) => JSON.stringify(capture(g).systems.rival)); return p === q; };
  check(same(), `saved during ${id}: it is where it was`);
  run(a, 25); run(b, 25);
  check(same(), `saved during ${id}: and goes on just the same`);
}

// ---- the end, and the next island
{
  const game = newGame({ seed: 4 });
  run(game, 30);
  game.state.belief = 0.93;
  let gifts = 0;
  for (let i = 0; i < 6; i++) { run(game, 90, () => atHome(game)); S(game).next = 0; S(game).visits = 5; run(game, 3); if (S(game).prank?.id === 'gift') gifts++; }
  check(gifts >= 3, `near the end it mostly comes with flowers (${gifts} of 6)`);
  game.state.belief = 1;
  run(game, 1);
  check(S(game).mode === 'film' && ['freeze', 'doff', 'shy'].includes(S(game).pose), `won: it bows (${S(game).mode})`);
  check(run(game, 60, () => S(game).mode === 'guest'), 'and comes to stay by the jetty');
  const kept = createGame({ seed: 2 });
  restore(kept, JSON.parse(JSON.stringify(capture(game))));
  check(S(kept).mode === 'guest', 'still there after loading');
  game.moveTo(1, (fresh) => { fresh.systems.rival.luggage.set(R(game).luggage.get()); });
  game.state.screen = 'play';
  check(run(game, 60, () => atHome(game)) && S(game).met === 1, 'on the next island it is there first');
  check(run(game, 120, () => S(game).mode === 'come'), 'and up to its tricks again');
}

// ---- kind and cruel
{
  const at = (game) => game.world.sites.rival;
  /** A game at hour `day` in which only deeds move belief. */
  function still(day = 0.62, settle = 40) {
    const game = newGame({ seed: 6 });
    game.systems.rival.update = () => {};
    game.systems.alignment.tuning.splendourPull = 0;
    run(game, 15);
    game.systems.village.sim.setDay(day);
    run(game, settle);
    return game;
  }
  const cast = (game, m, dx = 2) => game.systems.miracles.cast(m, at(game).x + dx, at(game).y, { free: true });
  /** Belief won by each of `list`, cast at their village `gap` seconds apart. */
  function won(list, { day, gap = 8 } = {}) {
    const game = still(day, 5), out = [];
    for (const m of list) { const b = game.state.belief; cast(game, m); run(game, gap); out.push(game.state.belief - b); }
    return { game, out, sum: out.reduce((a, b) => a + b, 0) };
  }
  const cost = (list) => list.reduce((n, m) => n + MIRACLES.costs[m], 0);
  const kind = ['rain', 'heal', 'bounty', 'rain'], cruel = ['fire', 'lightning', 'fire'];
  const kp = (won(kind).sum / cost(kind)) * 1000, cp = (won(cruel).sum / cost(cruel)) * 1000;
  check(kp > 0 && cp > 0 && kp / cp > 0.6 && kp / cp < 1.7, `kind and cruel miracles win about the same for their worship (${kp.toFixed(2)} and ${cp.toFixed(2)} per 1000)`);
  const meteor = won(['meteor']).sum;
  check(meteor > 0.03 && meteor < 0.1, `one meteor is worth ${(meteor * 100).toFixed(1)}%`);
  for (const [a, b] of [['heal', 'rain'], ['lightning', 'fire']]) {
    const same = won([a, a, a, a]), mixed = won([a, b, a, b]);
    check(same.out[3] < same.out[0] * 0.75, `${a} four times over: the last counts less (${same.out.map((v) => v.toFixed(3)).join(', ')})`);
    const [worn, less] = [same, mixed].map((w) => w.game.systems.alignment.state().tired[a]);
    check(less < worn * 0.8, `${a} and ${b} in turn tire them less of ${a} than ${a} alone (${less.toFixed(2)}, ${worn.toFixed(2)})`);
    check(same.game.systems.alignment.jaded(a), `and their people have had enough of ${a}`);
  }
  const angry = won(['fire', 'fire', 'fire'], { gap: 3 }).game;
  cast(angry, 'fire', 5);
  run(angry, 1.2);
  const fists = folk(angry, 'rival').filter((v) => v.react?.steps?.[0]?.[0] === 'angry').length;
  check(fists >= 3, `${fists} of them shake their fists instead of running`);
  for (const m of ['rain', 'heal', 'bounty']) {
    const n = won([m], { day: 0.3 }).sum;
    check(n > 0.004, `${m} in the middle of the night counts (${n.toFixed(3)})`);
  }
  const night = still(0.25), indoors = () => folk(night, 'rival').filter((v) => v.inside).length, asleep = indoors();
  cast(night, 'heal', 0);
  run(night, 1.5);
  const up = folk(night, 'rival').filter((v) => v.react?.steps?.some((x) => x[2] === 'heart')).length;
  check(asleep > 5 && indoors() < asleep && up > 0, `${asleep} slept; they come out, ${up} with hearts`);
  // nobody there to see it
  const lone = still(0.62, 1);
  for (const v of folk(lone, 'rival')) lone.world.move(v, 60, 125, 4);
  const b0 = lone.state.belief;
  cast(lone, 'rain');
  run(lone, 2);
  check(lone.state.belief === b0 && count(lone, 'unseen') === 1, 'a gift nobody saw moves nothing, and says so');
  // a gift by hand
  const give = still(0.62, 1), sack = give.world.spawn('grain', { x: at(give).x + 1, y: at(give).y + 1, z: 6, amount: 120, grabbable: true });
  const drop = () => give.events.emit('release', { entityId: sack.id, kind: 'grain', x: sack.x, y: sack.y, z: sack.z, thrown: false, shaken: false });
  const g0 = give.state.belief;
  drop();
  const g1 = give.state.belief;
  drop();
  check(g1 > g0 && give.state.belief === g1, `a sack set down among them counts once (${((g1 - g0) * 100).toFixed(1)}%)`);
}

console.log(fails.length ? `check-rival: ${fails.length} of ${passes + fails.length} checks FAILED` : `check-rival: all ${passes} checks pass`);
process.exitCode = fails.length ? 1 : 0;
