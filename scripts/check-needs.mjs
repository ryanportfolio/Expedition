// Needs check: node only, no browser. What life throws up in the other village (src/village/needs.js): every
// trouble and every merry moment finds a place there, is answered by its own right answer and by no other,
// wins two plain deeds or more however tired they are of the miracle, and settles itself with nobody the
// worse for it. Also how often they come and how they vary, the hand's answers, fire on a cold hearth doing no
// harm, a save in the middle of each, and the same seed playing the same. Exits 1 and prints each failing check.
//
//   node scripts/check-needs.mjs
import { createGame } from '../src/game.js';
import { islandMap } from '../src/world/islands.js';
import { capture, restore } from '../src/save/save.js';
import { ASKS, NEEDS } from '../src/village/needs.js';

const warn = console.warn;
console.warn = (...a) => { if (!String(a[0]).startsWith('art registry')) warn(...a); }; // painters load only in the browser
const fails = [];
let passes = 0;
const check = (ok, msg) => { if (ok) passes++; else { fails.push(msg); console.log(`FAIL ${msg}`); } return !!ok; };
const KINDS = Object.keys(ASKS), HOUR = { cold: 0.09, march: 0.18 };

/** A game a while in. `only`: nothing opens by itself, only deeds move belief and the other god stays away. */
function newGame({ seed = 1, island = 0, only = true, hour = 0.62 } = {}) {
  const game = createGame({ seed });
  game.display.setDevice(1920, 1080, 1);
  game.world.loadMap(islandMap(island));
  game.systems.village.setup();
  game.state.screen = 'play';
  game.camera.edgePan = false;
  game.systems.tales.update = () => {};
  game.seen = [];
  for (const type of ['need-open', 'need-met', 'need-over', 'villager-died', 'building-destroyed']) game.events.on(type, (p) => game.seen.push({ type, at: game.clock.time, ...p }));
  Object.assign(NEEDS.gap, only ? { kind: [1e9, 1e9], cruel: [1e9, 1e9] } : GAP);
  if (only) {
    game.systems.rival.update = () => {};
    game.systems.alignment.tuning.splendourPull = 0;
    NEEDS.first.kind = NEEDS.first.cruel = 1e9;
    game.systems.village.sim.needs.clear();
    NEEDS.first.kind = FIRST.kind; NEEDS.first.cruel = FIRST.cruel;
    run(game, 4);
    game.systems.village.sim.setDay(hour);
    run(game, 2);
  }
  return game;
}
const FIRST = { ...NEEDS.first }, GAP = { ...NEEDS.gap };
const run = (game, s, until = null) => { for (let i = 0; i < s * 30; i++) { if (until?.()) return true; game.clock.run(1, game.tick); } return !!until?.(); };
const N = (game) => game.systems.village.sim.needs;
const count = (game, type) => game.seen.filter((e) => e.type === type).length;
const theirs = (game) => game.world.query({ kind: 'villager' }).filter((v) => v.owner === 'rival' && v.hp > 0);
/** A game with need `kind` open and everybody in place. */
function open(kind, opts = {}) {
  const game = newGame({ hour: HOUR[kind] ?? 0.62, ...opts }), n = N(game).start(kind);
  if (n) run(game, 30, () => !n.climb && n.t > NEEDS.sign);
  return { game, n };
}
const cast = (game, m, x, y) => game.systems.miracles.cast(m, x, y, { free: true });
const put = (game, kind, x, y, more) => { // set down gently by the hand
  const e = game.world.spawn(kind, { x, y, z: game.world.heightAt(x, y) + 2, vx: 0, vy: 0, vz: 0, grabbable: true, hp: 1, ...more });
  game.systems.hand.launch(e, 0, 0, 0, false);
  return e;
};
/** Nobody left in a pose, on a roof or in a scene that is over, and nothing left lying. */
function tidy(game, n) {
  const { world } = game;
  return !world.query({ kind: 'villager' }).some((v) => v.perch || v.task?.kind === 'need') && !world.query({ kind: 'building' }).some((b) => b.dry || b.sick) && !(n.rock && world.get(n.rock)) && !N(game).list.length;
}
const plainWorth = (m) => { const game = newGame(), r = game.systems.alignment.ring(), b = game.state.belief; cast(game, m, r.x, r.y); run(game, 3); return game.state.belief - b; };

// ---- each one: opens, wrong answer, right answer, or none at all
const HAND = {
  stone: (game, n) => game.events.emit('grab', { entityId: n.rock, kind: 'rock' }),
  roof: (game, n) => { const v = game.world.get(n.who); game.events.emit('grab', { entityId: v.id, kind: 'villager' }); game.systems.hand.launch(v, 1.5, 1.5, 0, false); },
  tower: (game, n) => { const e = game.world.spawn('rock', { x: n.x, y: n.y - 1.5, z: n.z + 4, vx: 0, vy: 0, vz: 0, size: 2, grabbable: true, hp: 1 }); game.systems.hand.launch(e, 0, 8, 0, true); },
};
const plain = { rain: plainWorth('rain'), heal: plainWorth('heal') };
for (const kind of KINDS) {
  const { side, cast: right } = ASKS[kind];
  {
    const { game, n } = open(kind), al = game.systems.alignment;
    if (!check(n && n.state === 'on' && !n.climb, `${kind}: it opens`)) continue;
    const v = game.world.sites.village, r = game.world.sites.rival;
    check(Math.hypot(n.x - r.x, n.y - r.y) < Math.hypot(n.x - v.x, n.y - v.y) && Math.hypot(n.x - r.x, n.y - r.y) < 16, `${kind}: in their village`);
    check(kind === 'tower' || n.folk.length >= 2, `${kind}: ${n.folk.length} people in the scene`);
    if (n.who) check(game.world.get(n.who).perch && game.world.get(n.who).z > n.z + 2, `${kind}: somebody is up there`);
    // the wrong one, twice over
    const wrong = side === 'kind' ? ['heal', 'rain'].find((m) => !right.includes(m)) : 'rain';
    cast(game, wrong, n.x, n.y);
    run(game, 3);
    check(n.state === 'on' && count(game, 'need-met') === 0, `${kind}: ${wrong} is no answer`);
  }
  {
    const { game, n } = open(kind), al = game.systems.alignment;
    if (right.length) for (let i = 0; i < 4; i++) game.events.emit('act', { actor: 'player', verb: 'cast', target: right[0], weight: side === 'kind' ? 0.3 : -0.3, x: al.ring().x, y: al.ring().y }); // they are sick of it
    const b = game.state.belief, a = game.state.alignment, tired = al.state().tired[right[0]] ?? 0;
    check(n.state === 'on', `${kind}: an act alone changes nothing`);
    if (HAND[kind]) HAND[kind](game, n); else cast(game, right[0], n.x + 1, n.y);
    run(game, 3, () => n.state === 'met');
    run(game, 0.2);
    const won = game.state.belief - b;
    check(n.state === 'met' && count(game, 'need-met') === 1, `${kind}: the right answer (${n.state})`);
    check(won > 2 * plain.rain && won > 1.7 * plain.heal && won < 0.12, `${kind}: wins ${(won * 100).toFixed(1)}% (a first rain ${(plain.rain * 100).toFixed(1)}%, a first heal ${(plain.heal * 100).toFixed(1)}%)`);
    check((al.state().tired[right[0]] ?? 0) <= tired, `${kind}: and does not tire them`);
    check(side === 'kind' ? game.state.alignment > a : game.state.alignment < a, `${kind}: it counts as ${side}`);
    run(game, 0.6);
    const moved = theirs(game).filter((v) => (side === 'kind' ? v.react : v.flee > 0 || v.react)).length;
    check(moved >= 5, `${kind}: ${moved} of them take it to heart`);
    if (kind === 'cold') check(!game.world.query({}).some((e) => e.burning > 0) && count(game, 'villager-died') === 0, 'cold: fire on the hearth burns nothing else');
    run(game, 60);
    const m = n.kind === 'stone' ? { ...n, rock: 0 } : n; // the boulder is the player's to keep
    check(tidy(game, m), `${kind}: answered, the scene clears away`);
  }
  {
    const { game, n } = open(kind), people = theirs(game).length, b = game.state.belief;
    run(game, 130, () => n.state !== 'on');
    check(n.state === 'over' && count(game, 'need-over') === 1, `${kind}: left alone it settles itself`);
    run(game, 15);
    check(tidy(game, n), `${kind}: and leaves nothing behind`);
    check(theirs(game).length >= people && count(game, 'villager-died') === 0 && count(game, 'building-destroyed') === 0 && game.state.belief === b, `${kind}: nobody is the worse for it`);
  }
}

// ---- things set down by hand
for (const [kind, thing, more] of [['hungry', 'grain', { amount: 60 }], ['cold', 'wood', { amount: 60 }], ['cold', 'tree', { species: 'broad', growth: 1 }]]) {
  const { game, n } = open(kind), e = put(game, thing, n.x + 0.5, n.y + 0.5, more);
  run(game, 4, () => n.state === 'met');
  check(n.state === 'met', `${kind}: ${thing} by hand will do (${n.state})`);
  if (kind === 'cold') check(!game.world.get(e.id), `${kind}: and the ${thing} goes on the fire`);
}
{
  const { game, n } = open('hungry');
  put(game, 'grain', n.x + 0.5, n.y + 0.5, { amount: 5 });
  run(game, 3);
  check(n.state === 'on', 'a crumb is no meal');
  const roof = open('roof'), v = roof.game.world.get(roof.n.who);
  roof.game.events.emit('grab', { entityId: v.id, kind: 'villager' });
  roof.game.events.emit('release', { entityId: v.id, kind: 'villager', x: v.x, y: v.y, thrown: true });
  check(roof.n.state === 'over' && count(roof.game, 'need-met') === 0, 'thrown off the roof is not helped down');
}

// ---- how they come: half an hour nobody answers, with belief held where it is
for (const seed of [1, 2]) {
  const game = newGame({ seed, only: false });
  game.systems.alignment.tuning.splendourPull = 0;
  let most = 0, late = 0;
  run(game, 900, () => { const on = N(game).list.filter((n) => n.state === 'on'); most = Math.max(most, on.length); if (on.filter((n) => n.side === 'kind').length > 1) late++; return false; });
  const all = game.seen.filter((e) => e.type === 'need-open'), kinds = (side) => all.filter((e) => e.side === side).map((e) => e.kind);
  check(all[0].side === 'kind' && all[0].at > 25 && all[0].at < 75, `seed ${seed}: the first after ${all[0].at.toFixed(0)} s, a kind one`);
  check(most === 2 && late === 0, `seed ${seed}: never more than two at once, one of a side (${most})`);
  check(new Set(kinds('kind')).size >= 4 && new Set(kinds('cruel')).size >= 3, `seed ${seed}: they vary (${kinds('kind').join(' ')} | ${kinds('cruel').join(' ')})`);
  for (const side of ['kind', 'cruel']) check(kinds(side).every((k, i, l) => k !== l[i - 1]), `seed ${seed}: never the same ${side} one twice running`);
  check(count(game, 'villager-died') === 0, `seed ${seed}: nobody dies of it`);
}

// ---- the same seed plays the same, and a save in the middle of any of them plays on
{
  const sum = (game) => JSON.stringify([game.rng.state, +game.state.belief.toFixed(9), N(game).list.map((n) => [n.kind, n.state, +n.t.toFixed(4)]), game.world.query({ kind: 'villager' }).map((v) => [v.id, +v.x.toFixed(6), +v.y.toFixed(6)])]);
  const a = newGame({ seed: 5, only: false }), b = newGame({ seed: 5, only: false });
  run(a, 150); run(b, 150);
  check(N(a).list.length > 0 && sum(a) === sum(b), 'the same seed, the same troubles');
  for (const kind of KINDS) {
    const { game, n } = open(kind), other = createGame({ seed: 9 });
    const data = JSON.parse(JSON.stringify(capture(game)));
    other.display.setDevice(1920, 1080, 1);
    restore(other, data);
    other.state.screen = 'play'; other.camera.edgePan = false;
    other.systems.tales.update = () => {}; other.systems.rival.update = () => {}; other.systems.alignment.tuning.splendourPull = 0;
    run(game, 20); run(other, 20);
    check(n.state === 'on' && N(other).list.some((o) => o.id === n.id) && sum(game) === sum(other), `${kind}: saved and loaded in the middle, it plays on the same`);
  }
}

// ---- winning ends them
{
  const { game, n } = open('sick');
  game.systems.alignment.impress(1);
  run(game, 60);
  check(game.state.won && n.state === 'over' && !N(game).list.length && !game.world.query({ kind: 'building' }).some((b) => b.sick), 'once the village is won its troubles are over');
}

console.log(fails.length ? `check-needs: ${fails.length} of ${passes + fails.length} checks failed` : `check-needs: all ${passes} checks passed`);
process.exitCode = fails.length ? 1 : 0;
