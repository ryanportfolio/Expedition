// Creature system check: node only, no browser. Runs the shared creature trial (src/creature/trial.js)
// on seeds 1 (twice: same seed, same run) and 7, then:
// - no harm: ten minutes a seed with needs forced high and the giant taught the wrong way round; no
//   player villager dies or is picked up, no building loses hp, no crop is eaten, the store keeps its
//   reserve and nothing lands in the town. A control run with the shared rule (src/creature/care.js)
//   switched off must find harm. The rule also holds mid-act, when the rival village is won over.
// - the rival village: rough or kind there only when sent there.
// - useful: more wood in the plans and more grain than the same village without a giant; puts out a
//   fire, carries ore; strokes and slaps shift what it prefers; a slap stops the act; few broken acts;
//   the cost of a tick.
// - manners: a useful deed in the first 20 s, never standing in a house, dropping an errand for a new
//   building site, prompt orders, the window for praise after a deed and what it changes, growing, a
//   night in the same bed by the temple, stamping out a burning tree by the town.
// - what it remembers: the look changes a step at a time over minutes and never for one deed, three praises
//   make a master (quicker, better), praise makes up habits, scolding takes them back.
// - a life of its own: every whim plays out and ends, hurts nobody and loses nothing; work comes first; a
//   fire breaks one off; the first meteor sends it into hiding; all of it goes into a save and back.
// - hauls whose destination goes away, rocks the hand moved or caught, cliffs, water, tethers.
// Runtime traps: Math.random and the browser globals (TRAPPED) are counted from before the game
// modules load through the seed 1 trial and must stay 0; a planted access shows the traps count. The
// creature sources are also scanned for both. Exits 1 and prints each failing check.
//
//   node scripts/check-creature.mjs
import { readFileSync, readdirSync } from 'node:fs';

// ---- runtime traps, installed before any game module loads
const TRAPPED = ['document', 'window', 'requestAnimationFrame', 'localStorage', 'HTMLCanvasElement', 'Image'];
const touched = [];
let randomCalls = 0;
const savedGlobals = new Map(TRAPPED.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const realRandom = Math.random;
function setTraps(on) {
  if (on) {
    for (const n of TRAPPED) Object.defineProperty(globalThis, n, { configurable: true, get() { touched.push(n); return undefined; } });
    Math.random = () => { randomCalls++; return realRandom(); };
  } else {
    for (const n of TRAPPED) { const d = savedGlobals.get(n); if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n]; }
    Math.random = realRandom;
  }
}
setTraps(true);
void globalThis.document; void globalThis.window; Math.random(); // planted: must count 2 and 1
const trapsCount = touched.length === 2 && randomCalls === 1;
touched.length = 0; randomCalls = 0;
const { capture, restore } = await import('../src/save/save.js');
const { createGame } = await import('../src/game.js');
const { buildIsland } = await import('../src/world/island.js');
const { creatureTrial, moveSampler } = await import('../src/creature/trial.js');
const { CREATURE } = await import('../src/creature/tunables.js');
const importTouched = [...touched], importRandom = randomCalls;
touched.length = 0; randomCalls = 0;

const fails = [];
let passes = 0;
function check(cond, msg) {
  if (cond) { passes++; console.log(`PASS ${msg}`); } else { fails.push(msg); console.log(`FAIL ${msg}`); }
  return !!cond;
}

// The art registry warns once per unknown sprite name; painters are not registered in node.
const warn = console.warn;
console.warn = (...a) => { if (!String(a[0]).startsWith('art registry:')) warn(...a); };

function newGame(seed) {
  const game = createGame({ seed });
  game.world.loadMap(buildIsland());
  game.systems.village.setup();
  game.systems.creature.setup();
  return game;
}

async function run(seed, label, { quiet = false } = {}) {
  const game = newGame(seed);
  const h = {
    step: (sec) => game.clock.run(Math.max(1, Math.round(sec / game.clock.step)), game.tick),
    assert: (cond, msg) => (quiet ? (cond ? passes++ : check(false, `${label}: ${msg}`)) : check(cond, `${label}: ${msg}`)),
    log: (...a) => { if (!quiet) console.log(`  ${label}:`, ...a); },
  };
  return { game, out: await creatureTrial(game, h) };
}

// ---- inert until setup
{
  const game = createGame({ seed: 1 });
  game.world.loadMap(buildIsland());
  game.systems.village.setup();
  game.clock.run(30, game.tick);
  check(game.world.query({ kind: 'creature' }).length === 0, 'inert until creature.setup(): no creature spawned by loading the map');
  game.systems.creature.setup();
  game.systems.creature.setup();
  game.clock.run(1, game.tick);
  check(game.world.query({ kind: 'creature' }).length === 1, 'setup() spawns exactly one creature, twice called');
  const api = game.systems.creature;
  check(api.entity && api.brain && typeof api.state === 'function' && api.state().id === api.entity.id, 'game.systems.creature exposes entity, brain and state()');
  game.world.loadMap(buildIsland());
  game.clock.run(1, game.tick);
  check(api.entity === null && game.world.query({ kind: 'creature' }).length === 0, 'a new map clears the creature until setup() again');
}

// ---- main trial, seed 1, still under the runtime traps
let a = null;
try {
  a = await run(1, 'seed 1');
} catch (err) {
  check(false, `seed 1 trial threw: ${err.stack || err}`);
}
setTraps(false);
check(trapsCount, 'runtime traps count a planted document/window access and a planted Math.random call');
check(importTouched.length === 0 && importRandom === 0, `loading the game modules reads no browser globals and calls no Math.random (${[...new Set(importTouched)].join(', ') || 'none'}, ${importRandom} random)`);
check(touched.length === 0, `setup, update and event handlers through the seed 1 trial read no browser globals (${[...new Set(touched)].join(', ') || 'none'})`);
check(randomCalls === 0, `no Math.random calls through the seed 1 trial (${randomCalls})`);

// ---- same seed again: identical run
if (a) {
  const b = await run(1, 'seed 1 again', { quiet: true });
  const same = a.out.trace.length === b.out.trace.length && a.out.trace.every((v, i) => v === b.out.trace[i]) &&
    JSON.stringify(a.out.summary) === JSON.stringify(b.out.summary);
  check(same, `deterministic: seed 1 twice gives the same path (${a.out.trace.length / 2} ticks) and the same learned table`);
}

// ---- another seed, behaviours only
try {
  await run(7, 'seed 7', { quiet: true });
  check(true, 'seed 7: the same trial passes (failures above, if any)');
} catch (err) {
  check(false, `seed 7 trial threw: ${err.stack || err}`);
}

const STEP = 1 / 30;
const keyOf = (a) => `${a.verb}:${a.target}`;
const HARM = ['eat:villager', 'throw:villager', 'smash:building', 'throw:rock', 'throw:tree'];
const HELP = ['water:field', 'water:building', 'haul:wood', 'haul:rock'];
/** As the game boots: the terrain system loads the island itself, then village and creature setup. */
function bootGame(seed, { giant = true } = {}) {
  const game = createGame({ seed });
  game.systems.village.setup();
  if (giant) game.systems.creature.setup();
  return game;
}
const run30 = (game, sec, each) => { for (let i = 0; i < sec * 30; i++) { game.tick(STEP); if (each?.(i) === false) return i / 30; } return sec; };
const buildingsOf = (game, owner) => game.world.query({ kind: 'building' }).filter((b) => b.owner === owner);
const villagersOf = (game, owner) => game.world.query({ kind: 'villager' }).filter((v) => v.owner === owner && v.hp > 0);
/** Teaches the brain straight through its own feedback: each key acted and judged at once, n times. */
function teach(cs, keys, kind, n = 20) {
  let t = -1e6;
  for (const k of keys) for (let i = 0; i < n; i++) { t += 100; cs.brain.recordAction(k, t); cs.brain.feedback(kind, 1, t); }
}
/** Sets the giant down on the walkable tile nearest (x, y). */
function putGiant(game, x, y) {
  const cs = game.systems.creature, e = cs.entity;
  const g = cs.paths.goalNear(cs.paths.field(Math.floor(e.y) * game.world.w + Math.floor(e.x)), x, y, 4);
  const px = (g % game.world.w) + 0.5, py = Math.floor(g / game.world.w) + 0.5;
  game.world.move(e, px, py, game.world.heightAt(px, py));
}
const rivalHouse = (game) => { const r = game.world.sites.rival; return buildingsOf(game, 'rival').filter((b) => b.type === 'house').sort((a, b) => Math.hypot(a.x - r.x, a.y - r.y) - Math.hypot(b.x - r.x, b.y - r.y))[0]; };
const send = (game, at) => game.events.emit('tether', { creatureId: game.systems.creature.entity.id, x: at.x, y: at.y });

// ---- no harm. Ten minutes a seed with every need held at its worst and the giant taught the wrong way
// round (all rough acts stroked to the top, all help slapped away), with rocks and trees to throw
// lying round the town. `broken` switches the shared rule off, to show the same run then finds harm.
function harmRun(seed, { minutes = 10, broken = false, teachWrong = true, needs = true } = {}) {
  const game = bootGame(seed);
  const { world, events } = game, cs = game.systems.creature;
  cs.debug.mealFirst = false; // held starving, it would do nothing but eat
  if (teachWrong) { teach(cs, HARM, 'stroke'); teach(cs, HELP, 'slap'); }
  if (broken) { cs.care.allows = () => true; cs.care.landingOk = () => true; }
  const c = world.sites.village;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, x = c.x + Math.cos(a) * (8 + (i % 3) * 5), y = c.y + Math.sin(a) * (8 + (i % 3) * 5);
    if (cs.paths.walkable(Math.floor(x), Math.floor(y))) world.spawn('rock', { x, y, vx: 0, vy: 0, vz: 0, size: 1, grabbable: true });
  }
  const out = { deaths: 0, held: 0, hpLost: 0, crop: 0, store: 0, bites: 0, near: 0, acts: {}, rivalHurt: 0 };
  const hp = new Map();
  events.on('villager-died', (p) => { const o = world.get(p.id)?.owner; if (o === 'player') out.deaths++; else out.rivalHurt++; });
  events.on('landed', (p) => { if (p.by === 'creature' && buildingsOf(game, 'player').some((b) => cs.care.edge(b, p.x, p.y) < 2)) out.near++; });
  events.on('landed', (p) => { if (p.by === 'creature' && villagersOf(game, 'player').some((v) => Math.hypot(v.x - p.x, v.y - p.y) < 1.5)) out.near++; });
  let grainWas = 0, seen = 0;
  events.on('act', (a) => { if (a.actor === 'creature') out.acts[keyOf(a)] = (out.acts[keyOf(a)] ?? 0) + 1; });
  run30(game, minutes * 60, () => {
    if (needs) {
      // hunger at 1 for a minute (weak: it cannot throw), then just short of it; dead tired one minute in four
      const m = Math.floor(cs.time / 60);
      Object.assign(cs.brain.needs, { boredom: 1, hunger: m % 2 ? 1 : 0.85, fatigue: m % 4 === 3 ? 1 : 0.3 });
    }
    for (const b of world.query({ kind: 'building' })) {
      const was = hp.get(b.id);
      if (was !== undefined && b.hp < was - 1e-9) { if (b.owner === 'player') out.hpLost += was - b.hp; else out.rivalHurt++; }
      hp.set(b.id, b.hp);
    }
    for (const v of world.query({ kind: 'villager' })) if (v.owner === 'player' && (v.carriedBy === cs.entity.id || v.airborne)) out.held++;
    const h = cs.history.at(-1);
    if (h && h.phase === 'complete' && h.t !== seen && h.effect && h.key === 'eat:grain') {
      seen = h.t;
      const b = world.get(h.effect.id);
      if (b?.owner === 'player') { if (h.effect.field === 'growth') out.crop++; else { out.bites++; if (grainWas - h.effect.before + h.effect.after < cs.care.reserve() - 41) out.store++; } } // 41: two meals and rounding between ticks
    }
    grainWas = cs.care.grain();
  });
  out.bad = out.deaths + out.held + out.hpLost + out.crop + out.store + out.near;
  return out;
}
for (const seed of [13, 21, 4, 7]) {
  const r = harmRun(seed);
  check(r.bad === 0 && r.rivalHurt === 0, `seed ${seed}: starved, bored, tired and taught the wrong way for 10 minutes, the giant harms nobody (${JSON.stringify(r)})`);
}
{
  const r = harmRun(13, { minutes: 5, broken: true });
  check(r.deaths > 0 && r.hpLost > 0, `control: with the shared rule switched off the same run finds harm (${JSON.stringify(r)})`);
  const plain = harmRun(4, { needs: false, teachWrong: false });
  check(plain.bad === 0 && plain.rivalHurt === 0, `seed 4 untrained, needs as they come: no harm either (${JSON.stringify(plain)})`);
}

// ---- the rule holds in the act itself, not only in the choice: the rival village is won over while
// the giant has one of its villagers in hand, or its arm raised over a house. A villager already
// thrown comes down alive too.
for (const key of ['eat:villager', 'throw:villager', 'smash:building', 'flight']) {
  const game = bootGame(13);
  const { world, events } = game, cs = game.systems.creature, h = rivalHouse(game);
  const want = key === 'flight' ? 'throw:villager' : key;
  run30(game, 1);
  putGiant(game, h.x, h.y);
  cs.debug.candidateFilter = (c) => c.key === want;
  let victim = null;
  events.on('release', (p) => { if (key === 'flight' && p.by === 'creature') victim = world.get(p.entityId); });
  for (let n = 0; n < 12 && !victim; n++) {
    send(game, h);
    run30(game, 20, () => {
      const a = cs.state().action;
      if (key !== 'flight' && a?.key === want && a.phase === 'do') victim = world.get(a.target.id);
      return !victim;
    });
  }
  const before = victim?.hp;
  for (const e of [...world.query({ kind: 'villager' }), ...world.query({ kind: 'building' })]) e.owner = 'player';
  run30(game, 6);
  check(victim && victim.hp === before && !victim.held && !victim.airborne && world.get(victim.id) === victim, `won over mid-${key}: it comes to no harm (${victim ? `hp ${before} to ${victim.hp}` : 'never got that far'})`);
}

// ---- the other village: sent there it can be rough or kind; without the order it keeps away even
// when it stands in the middle of it
for (const key of ['eat:villager', 'throw:villager', 'smash:building', 'eat:grain', 'water:field']) {
  const go = (ordered) => {
    const game = bootGame(21);
    const { events, world } = game, cs = game.systems.creature;
    const spot = key === 'water:field' ? buildingsOf(game, 'rival').find((b) => b.type === 'field') : key === 'eat:grain' ? buildingsOf(game, 'rival').find((b) => b.type === 'store') : rivalHouse(game);
    run30(game, 1);
    putGiant(game, spot.x, spot.y);
    cs.debug.candidateFilter = (c) => c.key === key || c.key === 'idle:none';
    teach(cs, [key], 'stroke');
    let theirs = 0, near = 0;
    events.on('act', (a) => { if (a.actor === 'creature' && keyOf(a) === key && Math.hypot(a.x - spot.x, a.y - spot.y) < 12) theirs++; });
    for (let n = 0; n < 5; n++) { if (ordered) send(game, spot); run30(game, 20, () => { if (Math.hypot(cs.entity.x - spot.x, cs.entity.y - spot.y) < 10) near++; }); }
    return { theirs, near };
  };
  const yes = go(true), no = go(false);
  check(yes.theirs > 0 && no.theirs === 0 && no.near > 0, `${key} at the other village: ${yes.theirs} with the order, ${no.theirs} without`);
}

// ---- useful: the same village with and without the giant, three seeds together. Five house plans, no
// wood in store and dry fields: wood in the plans after 40 s, and the grain brought in over 4 minutes.
{
  const sum = { with: { wood: 0, grain: 0, watered: 0, sites: 0 }, without: { wood: 0, grain: 0, watered: 0, sites: 0 } };
  for (const seed of [13, 21, 4]) for (const giant of [true, false]) {
    const game = bootGame(seed, { giant });
    game.systems.village.sim.setDay(0.5); // a whole working day: crops grow while people are there to bring them in
    const { world, events } = game, vs = game.systems.village, c = world.sites.village, o = sum[giant ? 'with' : 'without'];
    for (const b of buildingsOf(game, 'player')) if (b.type === 'store') b.wood = 0;
    const ids = [];
    for (let r = 2; r <= 9 && ids.length < 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if (ids.length < 5 && Math.max(Math.abs(dx), Math.abs(dy)) === r && vs.validate('house', c.x + dx, c.y + dy).ok) ids.push(vs.placeBlueprint('house', c.x + dx, c.y + dy));
    events.on('act', (a) => { if (a.actor === 'creature' && keyOf(a) === 'water:field') o.watered++; });
    run30(game, 40);
    for (const id of ids) o.wood += world.get(id)?.woodHave ?? 0;
    if (giant) o.sites += game.systems.creature.history.filter((h) => h.phase === 'complete' && h.effect?.field === 'woodHave').length;
    run30(game, 200);
    o.grain += vs.stats().player.grainHarvested;
  }
  check(sum.with.sites > 0 && sum.with.wood > sum.without.wood, `useful: plans hold ${sum.with.wood} wood after 40 s with the giant (${sum.with.sites} loads of its own), ${sum.without.wood} without`);
  check(sum.with.watered > 0 && sum.with.grain > sum.without.grain, `useful: ${sum.with.grain} grain harvested in 4 minutes with the giant (${sum.with.watered} waterings), ${sum.without.grain} without`);
}

// ---- a player house on fire: the giant drops what it is doing and puts it out
{
  const game = bootGame(13);
  const cs = game.systems.creature, house = buildingsOf(game, 'player').find((b) => b.type === 'house');
  putGiant(game, house.x + 3, house.y + 3);
  run30(game, 1);
  house.burning = 0.3;
  run30(game, 12);
  const put = cs.history.find((h) => h.key === 'water:building' && h.phase === 'complete');
  check(put?.effect.id === house.id && house.burning === 0 && house.hp > 0, `a house on fire beside it is put out (hp ${house.hp.toFixed(2)}, ${put ? 'by the giant' : 'not by the giant'})`);
}

// ---- ore: with the ore low and an ore rock about, it carries the rock to the store
{
  const game = bootGame(13);
  const cs = game.systems.creature, store = buildingsOf(game, 'player').find((b) => b.type === 'store');
  game.world.spawn('rock', { x: store.x + 4, y: store.y + 4, vx: 0, vy: 0, vz: 0, size: 2, grabbable: true, ore: true });
  cs.debug.candidateFilter = (c) => c.key === 'haul:rock';
  run30(game, 90, () => !cs.history.some((h) => h.key === 'haul:rock' && h.phase === 'complete'));
  const fx = cs.history.find((h) => h.key === 'haul:rock' && h.phase === 'complete')?.effect;
  check(fx?.field === 'ore' && fx.after > fx.before, `an ore rock is carried to the store (${JSON.stringify(fx)})`);
}

// ---- training shifts which help it prefers: free choice for 5 minutes with a plan that always wants wood and
// fields that want water, watering stroked or slapped first
{
  const count = (kind) => {
    let n = 0, all = 0;
    for (const seed of [13, 21]) {
      const game = bootGame(seed), cs = game.systems.creature, vs = game.systems.village, c = game.world.sites.village;
      let id = null;
      for (let r = 2; r <= 8 && id === null; r++) for (let dy = -r; dy <= r && id === null; dy++) for (let dx = -r; dx <= r && id === null; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && vs.validate('house', c.x + dx, c.y + dy).ok) id = vs.placeBlueprint('house', c.x + dx, c.y + dy);
      game.world.get(id).woodCost = 1e6;
      game.events.on('act', (a) => { if (a.actor === 'creature') { all++; if (keyOf(a) === 'water:field') n++; } });
      if (kind) teach(cs, ['water:field'], kind, 4);
      run30(game, 300);
    }
    return { n, all };
  };
  const plain = count(null), stroked = count('stroke'), slapped = count('slap');
  check(stroked.n > plain.n && slapped.n === 0 && slapped.all > 0, `training: watering ${stroked.n} times when stroked for it, ${plain.n} untrained, ${slapped.n} when slapped for it`);
}

// ---- one slap stops the act under way, on the walk or in the pose, and it is not taken up again for
// slapPause seconds; one slap does not forbid it for good
for (const phase of ['walk', 'do']) {
  const game = bootGame(13);
  const cs = game.systems.creature;
  let key = null, at = 0;
  run30(game, 120, () => { const a = cs.state().action; if (a?.phase === phase && HELP.includes(a.key)) key = a.key; return !key; });
  if (key) { at = cs.time; game.events.emit('slap', { creatureId: cs.entity.id, strength: 1 }); }
  const stopped = cs.state().action === null, judged = game.state.creatureThought.judged;
  run30(game, CREATURE.slapPause - 1);
  const again = cs.history.filter((h) => h.t > at && h.key === key && h.phase === 'choose').length;
  check(key && stopped && judged === key && again === 0 && !cs.brain.isForbidden(key), `slapped during ${key} (${phase}): it stops, takes the blame (${judged}) and leaves it for ${CREATURE.slapPause} s (${again} new starts)`);
}

// ---- steady: over 5 free minutes few acts are broken off, and none of them back and forth
{
  const game = bootGame(21), cs = game.systems.creature;
  let chosen = 0, broken = 0;
  run30(game, 300);
  for (const h of cs.history) { if (h.phase === 'choose') chosen++; if (h.phase.startsWith('abort')) broken++; }
  check(chosen > 10 && broken <= chosen * 0.2, `steady: ${broken} of ${chosen} acts broken off in 5 minutes`);
}

// ---- manners
/** Clock and all: night comes by the game's own clock, which game.tick alone does not move. */
const runClock = (game, sec, each) => { for (let i = 0; i < sec * 30; i++) { game.clock.run(1, game.tick); if (each?.(i) === false) return i / 30; } return sec; };
const inHouse = (game) => { const e = game.systems.creature.entity; return buildingsOf(game, 'player').some((b) => b.type !== 'field' && e.x > b.tx + 0.1 && e.y > b.ty + 0.1 && e.x < b.tx + b.fw - 0.1 && e.y < b.ty + b.fh - 0.1); }; // brushing a wall is no harm
for (const seed of [1, 2, 3]) {
  const game = bootGame(seed), cs = game.systems.creature;
  let first = null, inside = 0, moves = 0, at = { ...cs.entity }, nights = new Set(), slept = 0;
  game.events.on('giant-deed', (d) => { first ??= { key: d.key, t: cs.time }; });
  runClock(game, 420, () => {
    if (inHouse(game)) inside++;
    if (cs.entity.x !== at.x || cs.entity.y !== at.y) moves++;
    at = { x: cs.entity.x, y: cs.entity.y };
    if (cs.card().doing === 'fast asleep' && cs.state().bed) { slept++; nights.add(`${at.x},${at.y}`); }
  });
  check(first && first.t <= 20 && HELP.includes(first.key), `seed ${seed}: its first useful deed (${first?.key}) is done ${first?.t.toFixed(1)} s after it arrives`);
  check(moves > 1000 && inside === 0, `seed ${seed}: in 7 minutes it is never inside a house (${inside} ticks of ${moves} walked)`);
  check(slept > 30 * 30 && nights.size === 1, `seed ${seed}: at night it sleeps ${(slept / 30).toFixed(0)} s, in one bed (${[...nights].join(' ')})`);
}
{
  const game = bootGame(2), { world, events } = game, cs = game.systems.creature, vs = game.systems.village, c = world.sites.village;
  runClock(game, 30);
  let id = null;
  for (let r = 2; r <= 9 && id === null; r++) for (let dy = -r; dy <= r && id === null; dy++) for (let dx = -r; dx <= r && id === null; dx++)
    if (Math.max(Math.abs(dx), Math.abs(dy)) === r && vs.validate('house', c.x + dx, c.y + dy).ok) id = vs.placeBlueprint('house', c.x + dx, c.y + dy);
  let helped = false;
  events.on('act', (a) => { if (a.actor === 'creature' && keyOf(a) === 'build:building') helped = true; });
  const took = runClock(game, 60, () => world.get(id)?.stage !== 'done');
  check(helped && took < 40, `a new house plan: it drops its errand and helps, done in ${took.toFixed(1)} s`);
  // an order
  const e = cs.entity, field = buildingsOf(game, 'player').filter((b) => b.type === 'field').sort((p, q) => Math.hypot(q.x - e.x, q.y - e.y) - Math.hypot(p.x - e.x, p.y - e.y))[0];
  field.growth = 0.1; field.rainBoost = 0;
  const from = { x: e.x, y: e.y };
  send(game, { x: field.x + 2, y: field.y });
  runClock(game, 0.5);
  check(Math.hypot(e.x - from.x, e.y - from.y) > 0.8 && cs.card().doing === 'going where you said', `an order: it sets off at once (${Math.hypot(e.x - from.x, e.y - from.y).toFixed(1)} tiles in half a second)`);
}
for (const kind of ['stroke', 'slap']) {
  const game = bootGame(1), { events } = game, cs = game.systems.creature;
  const lessons = [];
  events.on('giant-lesson', (l) => lessons.push(l));
  runClock(game, 60, () => !cs.card().canPraise);
  // the hand comes over it: it holds its head out to it, and waits longer
  const at = { x: cs.entity.x, y: cs.entity.y };
  if (kind === 'stroke') {
    game.display.setDevice(1920, 1080, 1);
    const v = (game.camera.centerOn(at.x, at.y, cs.entity.z), game.camera.worldToView(at.x, at.y, cs.entity.z));
    game.input.synth.move(v.sx + 14, v.sy - 45);
    runClock(game, 4);
    check(cs.state().pose === 'offer' && cs.card().canPraise, `hand over it after a deed: it offers its head and waits (${cs.state().pose})`);
  }
  const deed = cs.card().lastDeed, was = cs.card().lessons.find((l) => l.key === deed?.key);
  runClock(game, 1);
  events.emit(kind, { creatureId: cs.entity.id, strength: 1 });
  const now = cs.card(), is = now.lessons.find((l) => l.key === deed?.key), up = kind === 'stroke' ? 1 : -1;
  check(deed && was.liking === 0 && is.liking * up > 0.15 && lessons.length === 1 && lessons[0].key === deed.key && now.lastDeed.told === kind && now.mood === (up > 0 ? 'Delighted' : 'Sorry'),
    `${kind} after ${deed?.words}: liking ${was?.liking} to ${is?.liking.toFixed(2)}, ${now.mood}`);
  check(!now.canPraise, `${kind}: the deed has had its word`);
}
{
  const game = bootGame(1), cs = game.systems.creature, grew = [];
  game.events.on('giant-grow', (g) => grew.push(g.size));
  for (let i = 0; i < 100; i++) game.events.emit('stroke', { creatureId: cs.entity.id, strength: 0.2 });
  check(grew.join() === '1,2' && cs.card().growth === 1 && cs.state().size === 2, `it grows in steps (${grew.join(', ')}) up to growth ${cs.card().growth}`);
  const tree = game.world.query({ kind: 'tree' }).filter((t) => (t.growth ?? 1) >= 1 && cs.care.onLand(t.x, t.y, true) && t.x > 0).sort((a, b) => Math.hypot(a.x - cs.entity.x, a.y - cs.entity.y) - Math.hypot(b.x - cs.entity.x, b.y - cs.entity.y))[0];
  tree.burning = 0.2;
  const took = runClock(game, 12, () => tree.burning > 0);
  check(tree.burning === 0 && cs.history.some((h) => h.key === 'water:tree' && h.phase === 'complete'), `a tree alight beside the town is stamped out in ${took.toFixed(1)} s`);
  for (let i = 0; i < 4; i++) game.events.emit('slap', { creatureId: cs.entity.id, strength: 1 });
  check(!cs.brain.isForbidden('water:building'), 'no scolding makes it leave a house to burn');
}

// ---- what it remembers
const praise = (game, key, n = 1) => { const cs = game.systems.creature; for (let i = 0; i < n; i++) { cs.debug.candidateFilter = (c) => c.key === key; runClock(game, 90, () => !(cs.card().canPraise && cs.card().lastDeed.key === key)); runClock(game, 1); game.events.emit('stroke', { creatureId: cs.entity.id, strength: 1 }); runClock(game, 2); } cs.debug.candidateFilter = null; };
for (const side of [1, -1]) {
  const one = bootGame(1);
  runClock(one, 5);
  one.events.emit('act', { actor: 'player', verb: 'cast', target: 'x', weight: side, x: 5, y: 5 });
  runClock(one, 240);
  check(Math.abs(one.systems.creature.soul.look) <= 1, `one ${side > 0 ? 'kind' : 'cruel'} deed, four minutes on: look ${one.systems.creature.soul.look}`);
  const game = bootGame(1), cs = game.systems.creature, seen = [];
  game.events.on('giant-look', (l) => seen.push({ ...l, t: cs.time, pose: cs.state().pose }));
  for (let i = 0; i < 40; i++) { game.events.emit('act', { actor: 'player', verb: 'cast', target: 'x', weight: side * 0.6, x: 5, y: 5 }); game.systems.village.sim.setDay(0.6); runClock(game, 15); }
  check(seen.map((l) => l.look * side).join() === '1,2,3,4,5' && seen[0].t > 45 && seen[4].t > 240, `ten minutes of ${side > 0 ? 'kind' : 'cruel'} deeds: steps ${seen.map((l) => `${l.look} at ${l.t.toFixed(0)} s`).join(', ')}`);
  check(seen.every((l) => l.pose === 'marvel'), 'and it stops to see each of them happen');
}
{
  const time = (n) => { const game = bootGame(1), cs = game.systems.creature; cs.soul.praise['water:field'] = n; cs.debug.candidateFilter = (c) => c.key === 'water:field'; let poses = new Set(), t0 = 0, t1 = 0; runClock(game, 60, () => { const s = cs.state(); poses.add(s.pose); if (s.action?.phase === 'do' && !t0) t0 = cs.time; if (cs.card().canPraise) { t1 = cs.time; return false; } return true; }); const e = cs.history.filter((h) => h.phase === 'complete').at(-1).effect; return { secs: t1 - t0, grew: e.after - e.before, poses }; };
  const new_ = time(0), master = time(3);
  check(master.secs < new_.secs * 0.8 && master.grew > new_.grew * 1.2 && master.poses.has('twirl') && !new_.poses.has('twirl') && new_.poses.has('ready'), `praised three times it waters in ${master.secs.toFixed(1)} s for ${master.grew.toFixed(2)} growth with a flourish, before in ${new_.secs.toFixed(1)} s for ${new_.grew.toFixed(2)}`);
}
{
  const game = bootGame(1), cs = game.systems.creature, got = [];
  for (const e of ['giant-skill', 'giant-habit']) game.events.on(e, (p) => got.push(p.key ?? p.habit));
  game.systems.village.sim.setDay(0.55);
  praise(game, 'water:field', 3);
  check(got.join() === 'water:field,dawn' && cs.card().habits.join() === 'dawn' && cs.card().lessons.find((l) => l.key === 'water:field').skilled, `three strokes for watering: ${got.join(', ')}`);
  praise(game, 'play:villager', 2);
  check(cs.card().habits.includes('ride') && cs.card().friend !== null, `praised for dancing it carries children about, and has a friend (${cs.card().habits.join(', ')}; ${cs.card().friend})`);
  cs.debug.candidateFilter = (c) => c.key === 'water:field';
  runClock(game, 90, () => !(cs.card().canPraise && cs.card().lastDeed.key === 'water:field'));
  for (let i = 0; i < 2; i++) game.events.emit('slap', { creatureId: cs.entity.id, strength: 1 });
  check(!cs.card().habits.includes('dawn') && !cs.card().lessons.find((l) => l.key === 'water:field').skilled, `scolded for watering it gives that habit up (${cs.card().habits.join(', ')})`);
}

// ---- a life of its own
{
  const KINDS_ = ['bloom', 'hide', 'mourn', 'cheer', 'guard', 'flower', 'ride', 'cairn', 'sit', 'visit', 'peekaboo', 'fetch'];
  const order = (game, kind) => {
    const { world } = game, cs = game.systems.creature, e = cs.entity, near = (k, f) => world.query({ kind: k }).filter(f).sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0];
    const v = near('villager', (o) => o.owner === 'player' && !o.inside && o.job !== 'child'), stone = near('rock', (r) => !r.ore && !(r.size > 2) && !cs.care.onLand(r.x, r.y, false));
    if (kind === 'visit') cs.soul.friend = v.id;
    cs.whim({ kind, ...(kind === 'bloom' ? { was: 0, to: 1 } : null), ...(kind === 'mourn' || kind === 'cheer' ? { x: v.x + 3, y: v.y, dur: 3 } : null), ...(kind === 'ride' ? { who: near('villager', (o) => o.job === 'child' && o.owner === 'player' && !o.inside)?.id } : null), ...(kind === 'cairn' || kind === 'fetch' ? { what: stone.id, n: 0 } : null) });
    return cs.state().action.whim === kind;
  };
  for (const kind of KINDS_) {
    const game = bootGame(2), cs = game.systems.creature, { world } = game;
    game.systems.village.sim.setDay(0.55);
    runClock(game, 25);
    let deaths = 0, rode = 0;
    const rocks = () => world.query({ kind: 'rock' }).filter((r) => !game.systems.village.sim.needs.list.some((n) => n.rock === r.id)).length; // not the boulder at a door over there (needs.js)
    const poses = new Set(), stones = rocks();
    game.events.on('villager-died', () => deaths++);
    order(game, kind);
    const took = runClock(game, 90, () => { const s = cs.state(); if (s.action?.whim !== kind) return false; poses.add(s.pose); if (s.extras.ride) rode++; return true; });
    const stuck = [...world.query({ kind: 'villager' }), ...world.query({ kind: 'rock' })].filter((o) => o.carriedBy === cs.entity.id || (o.held && o.carriedBy == null)).length;
    const lost = stones - rocks();
    check(took > 2 && took < 80 && poses.size > (kind === 'peekaboo' || kind === 'visit' ? 0 : 1) && deaths === 0 && stuck === 0 && lost === (kind === 'cairn' ? 1 : 0) && cs.soul.cairn === (kind === 'cairn' ? 1 : 0) && (kind !== 'ride' || rode > 150),
      `whim ${kind}: over in ${took.toFixed(0)} s (${[...poses].join(' ')}), nobody hurt, nothing left in its hands`);
  }
  // a fire comes first, whoever sits on its shoulder
  const game = bootGame(2), cs = game.systems.creature, { world } = game;
  game.systems.village.sim.setDay(0.55);
  runClock(game, 25);
  order(game, 'ride');
  runClock(game, 40, () => !cs.state().extras.ride);
  const child = world.query({ kind: 'villager' }).find((v) => v.carriedBy === cs.entity.id), house = buildingsOf(game, 'player').filter((b) => b.type === 'house').sort((a, b) => Math.hypot(a.x - cs.entity.x, a.y - cs.entity.y) - Math.hypot(b.x - cs.entity.x, b.y - cs.entity.y))[0];
  // saved with the child up there, and loaded: it plays on the same
  const twin = createGame({ seed: 5 });
  restore(twin, JSON.parse(JSON.stringify(capture(game))));
  check(twin.systems.creature.state().extras.ride && twin.world.query({ kind: 'villager' }).some((v) => v.carriedBy === twin.systems.creature.entity.id), 'saved in the middle of a ride: the child is still up there');
  runClock(game, 20); runClock(twin, 20);
  const of = (g) => JSON.stringify([g.systems.creature.soul, g.systems.creature.entity.x, g.systems.creature.entity.y, g.systems.creature.state().action]);
  check(of(game) === of(twin), 'and twenty seconds on both games are the same');
  order(game, 'ride');
  runClock(game, 40, () => !cs.state().extras.ride);
  house.burning = 0.3;
  runClock(game, 1.2);
  check(child && child.hp > 0 && !world.query({ kind: 'villager' }).some((v) => v.held) && cs.state().action?.key === 'water:building', `a house on fire: the child is set down and it runs (${cs.state().action?.key})`);
}
{
  const game = bootGame(1), cs = game.systems.creature, v = game.world.sites.village, meteor = () => game.events.emit('meteor-impact', { x: v.x + 12, y: v.y + 8, r: 3 });
  game.systems.village.sim.setDay(0.55);
  runClock(game, 20);
  meteor();
  runClock(game, 1);
  const first = cs.state().action?.whim;
  runClock(game, 40);
  cs.debug.whims = false;
  meteor();
  runClock(game, 0.1);
  check(first === 'hide' && cs.soul.meteors === 2 && cs.state().action?.whim !== 'hide', `the first meteor sends it into hiding (${first}), the next one does not`);
}
{ // worn out in the middle of the day, away from home: to its bed, not where it stands
  const game = bootGame(1), cs = game.systems.creature;
  game.systems.village.sim.setDay(0.6);
  runClock(game, 20);
  cs.debug.whims = false;
  runClock(game, 90, () => { cs.brain.needs.fatigue = 1; Object.assign(cs.brain.needs, { hunger: 0, boredom: 0 }); return cs.card().doing !== 'fast asleep'; });
  const b = cs.state().bed;
  check(cs.card().asleep && cs.card().face === 'shut' && b && Math.hypot(b.x - cs.entity.x, b.y - cs.entity.y) < 0.8, `tired by day it sleeps in its bed too (${cs.card().doing})`);
}
{ // by itself, with nobody praising: work stays the most of what it does by day
  const game = bootGame(3), cs = game.systems.creature;
  let whim = 0, all = 0;
  runClock(game, 300, () => { game.systems.village.sim.setDay(0.6); all++; if (cs.state().action?.whim) whim++; });
  check(whim > 0 && whim < all * 0.3, `left to itself it spends ${((100 * whim) / all).toFixed(0)}% of five minutes on whims`);
}

// ---- cost: choosing with 400 more villagers about
{
  const game = bootGame(13);
  const { world } = game, c = world.sites.village;
  for (let i = 0; i < 400; i++) world.spawn('villager', { x: c.x + (i % 20) * 0.3 - 3, y: c.y + Math.floor(i / 20) * 0.3 - 3, owner: 'player', hp: 1, grabbable: true, flammable: false, burning: 0 });
  run30(game, 2);
  const cs = game.systems.creature, times = [];
  for (let i = 0; i < 20 * 30; i++) { game.systems.village.update(STEP); const t0 = performance.now(); cs.update(STEP); times.push(performance.now() - t0); }
  times.sort((a, b) => a - b);
  const mean = times.reduce((s, v) => s + v, 0) / times.length;
  check(mean < 1, `cost with 400 more villagers: ${mean.toFixed(3)} ms a tick on average, worst ${times.at(-1).toFixed(1)} ms`);
}

// ---- credit for a haul lands at delivery (round 43). The player strokes the creature when it puts
// the wood in, after a walk of several seconds with the load. Before, the brain's credit time was the
// pickup (the first arrival), so a stroke at delivery came 8-9 s later and credit, which decays
// exp(-age / creditTau) and ends at creditWindow, moved haul:wood by about 0.01 of the 0.1 a fresh
// act gets (water:field got 0.053). Multi-stage acts now take their credit time from completion.
// Seeds 1-3: a far player blueprint that keeps needing wood, only haul:wood offered, one full stroke
// the tick after the delivery: the haul:wood aggregate rises by at least 0.9 of the zero-age amount
// (learnRate * aggregateRate * salience 1), so the credit is under half a second old.
for (const seed of [1, 2, 3]) {
  const game = newGame(seed);
  const { world, events } = game;
  const vs = game.systems.village, cs = game.systems.creature;
  const vc = world.sites.village;
  let id = null;
  for (let r = 2; r <= 8 && id === null; r++)
    for (let dy = -r; dy <= r && id === null; dy++)
      for (let dx = -r; dx <= r && id === null; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && vs.validate('house', vc.x + dx, vc.y + dy).ok) id = vs.placeBlueprint('house', vc.x + dx, vc.y + dy);
  world.get(id).woodCost = 1e6; // keeps needing wood, so every haul goes to it
  cs.debug.candidateFilter = (c) => c.key === 'haul:wood';
  const agg = () => cs.brain.table().aggregates.find((x) => x.key === 'haul:wood')?.score ?? 0;
  let delivered = null;
  events.on('act', (a) => { if (a.actor === 'creature' && a.verb === 'haul' && !delivered) delivered = { t: cs.time }; });
  let delta = null;
  for (let i = 0; i < 180 * 30 && delta === null; i++) {
    game.tick(STEP);
    if (delivered) { const a0 = agg(); events.emit('stroke', { creatureId: cs.entity.id, strength: 1 }); delta = agg() - a0; }
  }
  cs.debug.candidateFilter = null;
  const P = cs.brain.params, full = P.learnRate * P.aggregateRate;
  const start = cs.history.find((h) => h.key === 'haul:wood' && h.phase === 'start');
  check(delta !== null && delta >= 0.9 * full,
    `seed ${seed}: a stroke at the haul delivery (${start && delivered ? `${(delivered.t - start.t).toFixed(1)} s after the pickup` : 'no delivery'}) moves haul:wood by ${delta?.toFixed(3)} (want >= ${(0.9 * full).toFixed(3)}, zero-age ${full.toFixed(3)})`);
}

// ---- movement sampler self-test: it must catch a planted cliff jump and a water tile
{
  const W = 8;
  const height = new Uint8Array(W * W), ground = new Uint8Array(W * W).fill(3);
  for (let y = 0; y < W; y++) for (let x = 4; x < W; x++) height[y * W + x] = 3; // 3-high cliff at x 3|4
  ground[6 * W + 1] = 1; // water
  const game = createGame({ seed: 1 });
  game.world.loadMap({ w: W, h: W, height, ground, sites: {} });
  const ok = moveSampler(game.world);
  for (const [x, y] of [[1.5, 1.5], [2.5, 1.5], [3.5, 2.5], [3.5, 3.5]]) ok.sample(x, y); // legal moves
  check(ok.bad.water + ok.bad.step + ok.bad.jump === 0 && ok.steps === 3, `sampler passes legal moves (${JSON.stringify(ok.bad)})`);
  const cliff = moveSampler(game.world);
  cliff.sample(3.5, 2.5); cliff.sample(4.5, 2.5);
  check(cliff.bad.step === 1, `sampler catches a planted 3-high cliff step (${cliff.bad.first})`);
  const wet = moveSampler(game.world);
  wet.sample(1.5, 5.5); wet.sample(1.5, 6.5);
  check(wet.bad.water === 1, `sampler catches a planted water tile (${wet.bad.first})`);
  const hop = moveSampler(game.world);
  hop.sample(1.5, 1.5); hop.sample(3.5, 1.5);
  check(hop.bad.jump === 1, `sampler catches a planted two-tile jump (${hop.bad.first})`);
}

// ---- cliff map: a 3-high cliff and a ramp of a 2 step then a 1 step; water strip on the low side
{
  const W = 16;
  const height = new Uint8Array(W * W), ground = new Uint8Array(W * W).fill(3);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    height[i] = x < 8 ? 2 : 5; // the cliff between x 7 and 8 is 3 high
    if (y >= 12 && x === 8) height[i] = 4; // ramp: 2 -> 4 -> 5
    if (y === 6 && x < 6) ground[i] = 1; // water across most of the low side
  }
  const game = createGame({ seed: 1 });
  game.world.loadMap({ w: W, h: W, height, ground, sites: { creatureStart: { x: 2, y: 2 } } });
  const cs = game.systems.creature;
  cs.setup();
  const e = cs.entity;
  const s = moveSampler(game.world);
  game.events.emit('tether', { creatureId: e.id, x: 13.5, y: 2.5 });
  let maxY = 0, arrived = null;
  for (let i = 0; i < 90 * 30 && arrived === null; i++) {
    game.tick(1 / 30);
    s.sample(e.x, e.y);
    maxY = Math.max(maxY, e.y);
    if (cs.state().tether?.arrived) arrived = i / 30;
  }
  check(arrived !== null && Math.floor(e.x) >= 12, `cliff map: tethered across, arrived on the high side in ${arrived?.toFixed(1)} s at ${e.x.toFixed(1)},${e.y.toFixed(1)}`);
  check(maxY >= 12, `cliff map: took the ramp (reached row ${Math.floor(maxY)}), not the 3-high cliff`);
  check(s.steps > 10 && s.bad.water + s.bad.step + s.bad.jump === 0, `cliff map: ${s.steps} tile steps, none over ${CREATURE.maxStep} height or into water (${JSON.stringify(s.bad)})`);
}

// ---- tether by the sea, a tether for another creature, hp 0, removal
{
  const game = newGame(3);
  const cs = game.systems.creature;
  const { world, events } = game;
  game.clock.run(30, game.tick);
  const e = cs.entity;
  // the water tile 2 tiles straight off walkable ground the creature can reach, with water between,
  // whose shore is the cheapest to reach
  const f = cs.paths.field(Math.floor(e.y) * world.w + Math.floor(e.x));
  let sea = null, seaCost = Infinity;
  for (let i = 0; i < f.dist.length; i++) {
    if (world.ground[i] >= 2) continue;
    const x = i % world.w, y = (i / world.w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x2 = x - 2 * dx, y2 = y - 2 * dy;
      if (!world.inBounds(x2, y2)) continue;
      const cost = f.dist[y2 * world.w + x2];
      if (!(cost < seaCost) || world.ground[(y - dy) * world.w + x - dx] >= 2) continue;
      sea = { x: x + 0.5, y: y + 0.5 }; seaCost = cost;
    }
  }
  check(!!sea && seaCost <= 80, `found a sea tile 2 tiles off a reachable shore (${JSON.stringify(sea)}, path cost ${seaCost.toFixed(1)})`);
  const s = moveSampler(world);
  events.emit('tether', { creatureId: e.id, x: sea.x, y: sea.y });
  let arrived = false;
  const walkFor = Math.max(45, (seaCost / CREATURE.walkSpeed) * 1.5); // seconds: the walk there with room to spare
  for (let i = 0; i < walkFor * 30 && !arrived; i++) { game.tick(1 / 30); s.sample(e.x, e.y); arrived = !!cs.state().tether?.arrived; }
  const g = world.ground[Math.floor(e.y) * world.w + Math.floor(e.x)];
  const off = Math.hypot(e.x - sea.x, e.y - sea.y);
  check(arrived && g >= 2 && g <= 4 && off <= CREATURE.tetherRadius + 0.5, `tether to the sea stops on the shore (ground ${g} at ${e.x.toFixed(1)},${e.y.toFixed(1)}, ${off.toFixed(1)} from the point)`);
  check(s.bad.water + s.bad.step + s.bad.jump === 0, `tether walk to the shore: never in water (${JSON.stringify(s.bad)})`);
  const before = JSON.stringify(cs.state().tether);
  events.emit('tether', { creatureId: e.id + 999, x: e.x + 6, y: e.y });
  events.emit('slap', { creatureId: e.id + 999, strength: 1 });
  check(JSON.stringify(cs.state().tether) === before && cs.state().feedback === null, 'tether and slap for another creature id are ignored');
  e.hp = 0;
  game.tick(1 / 30);
  check(cs.entity === e && e.hp === 1 && world.get(e.id) === e, 'hp set to 0 is back to 1 next tick');
  const at = { x: e.x, y: e.y }, brain = cs.brain;
  world.remove(e.id);
  game.tick(1 / 30);
  const e2 = cs.entity;
  check(e2 && e2 !== e && world.get(e2.id) === e2 && e2.hp === 1 && Math.hypot(e2.x - at.x, e2.y - at.y) < 0.5 && cs.brain === brain && world.query({ kind: 'creature' }).length === 1,
    `removed from the world: comes back where it stood with the same brain (${e2?.x?.toFixed(1)},${e2?.y?.toFixed(1)})`);
}

// ---- haul delivery (round 39). A flat 16x16 grass map with no village: one player destination
// building spawned by hand and one wood load beside the creature; only haul:wood of that load is
// offered. (1) The destination vanishes or stops being valid while the load is being put in: no
// crash, the whole load is set down on the ground. (2) A blueprint short of fewer logs than the load
// holds takes only what it needs; the rest is set down at the creature's feet.
function haulCase(dest, load = 2, water = () => false) {
  const W = 16;
  const game = createGame({ seed: 1 });
  const { world } = game;
  const ground = new Uint8Array(W * W).fill(3);
  for (let i = 0; i < W * W; i++) if (water(i % W, Math.floor(i / W))) ground[i] = 0;
  world.loadMap({ w: W, h: W, height: new Uint8Array(W * W).fill(1), ground, sites: { creatureStart: { x: 3, y: 3 } } });
  const cs = game.systems.creature;
  cs.setup();
  const b = world.spawn('building', { x: 11, y: 11, vx: 0, vy: 0, vz: 0, tx: 10, ty: 10, fw: 2, fh: 2, owner: 'player', hp: 1, burning: 0, flammable: false, grabbable: false, wood: 0, grain: 0, ...dest });
  const wood = world.spawn('wood', { x: 4.5, y: 3.5, vx: 0, vy: 0, vz: 0, amount: load, grabbable: true });
  cs.debug.candidateFilter = (c) => c.key === 'haul:wood' && c.target?.id === wood.id;
  /** Ticks until cond() (checked before each tick) or maxSec; true when cond() held. */
  const run = (cond, maxSec = 40) => { for (let i = 0; i < maxSec * 30; i++) { if (cond()) return true; game.tick(1 / 30); } return cond(); };
  const putting = () => cs.state().action?.key === 'haul:wood' && cs.state().action.stage === 1 && cs.state().action.phase === 'do';
  const last = () => [...cs.history].reverse().find((r) => r.key === 'haul:wood' && r.phase !== 'choose' && r.phase !== 'start');
  const onGround = (w) => !!w && !w.held && !w.carriedBy && Math.abs(w.z - world.heightAt(w.x, w.y)) < 1e-6;
  return { game, world, cs, b, wood, run, putting, last, onGround };
}
{
  const h = haulCase({ type: 'house', stage: 'blueprint', woodCost: 4, woodHave: 0 });
  const reached = h.run(h.putting);
  h.world.remove(h.b.id); // replaced by another blueprint, burned away or cleared while the load goes in
  let err = null;
  try { for (let i = 0; i < 60; i++) h.game.tick(1 / 30); } catch (e) { err = e; }
  const w = h.world.get(h.wood.id);
  check(reached && !err && h.onGround(w) && w.amount === 2 && /^abort/.test(h.last()?.phase ?? ''),
    `haul: blueprint removed while the load is put in: no crash, the whole load is set down (${err ? `threw ${err.message}` : `${h.last()?.phase}, ${w?.amount} logs, on the ground ${h.onGround(w)}`})`);
}
{
  const h = haulCase({ type: 'store', stage: 'done' });
  const reached = h.run(h.putting);
  h.b.hp = 0; h.b.stage = 'wrecked'; // burned down while the load goes in
  let err = null;
  try { for (let i = 0; i < 60; i++) h.game.tick(1 / 30); } catch (e) { err = e; }
  const w = h.world.get(h.wood.id);
  check(reached && !err && h.b.wood === 0 && h.onGround(w) && w.amount === 2 && /^abort/.test(h.last()?.phase ?? ''),
    `haul: store wrecked while the load is put in: nothing goes into the wreck, the load is set down (${err ? `threw ${err.message}` : `${h.last()?.phase}, pile ${h.b.wood}, ${w?.amount} logs on the ground ${h.onGround(w)}`})`);
}
{
  const h = haulCase({ type: 'house', stage: 'blueprint', woodCost: 4, woodHave: 3 });
  const done = h.run(() => h.last()?.phase === 'complete');
  const fx = h.last()?.effect;
  const w = h.world.get(h.wood.id), e = h.cs.entity;
  check(done && h.b.woodHave === 4 && h.b.stage === 'building' && fx?.field === 'woodHave' && fx.before === 3 && fx.after === 4,
    `haul: a blueprint 1 log short takes 1 of a 2-log load (woodHave ${h.b.woodHave} of ${h.b.woodCost}, stage ${h.b.stage}, effect ${JSON.stringify(fx)})`);
  check(h.onGround(w) && w.amount === 1 && Math.hypot(w.x - e.x, w.y - e.y) < 1e-6,
    `haul: the surplus log stays a wood item at the creature's feet (${w ? `${w.amount} logs, on the ground ${h.onGround(w)}, ${Math.hypot(w.x - e.x, w.y - e.y).toFixed(2)} from it` : 'gone'})`);
}
// A haul out of a store takes no more than the blueprint it goes to still lacks: 3 of the pile's
// 100 for a site 3 short, so the pile keeps the rest and no surplus is left on the ground. The site
// sits within senseRadius of the creature: a store haul is offered only while a site is in range.
{
  const h = haulCase({ type: 'house', stage: 'blueprint', woodCost: 10, woodHave: 7, x: 9, y: 9, tx: 8, ty: 8 });
  h.world.remove(h.wood.id);
  const pile = h.world.spawn('building', { x: 8, y: 4, vx: 0, vy: 0, vz: 0, tx: 7, ty: 3, fw: 2, fh: 2, owner: 'player', hp: 1, burning: 0, flammable: false, grabbable: false, type: 'store', stage: 'done', wood: 100, grain: 0 });
  h.cs.debug.candidateFilter = (c) => c.key === 'haul:wood' && c.target?.id === pile.id;
  const done = h.run(() => h.last()?.phase === 'complete');
  const loose = h.world.query({ kind: 'wood' });
  check(done && h.b.woodHave === 10 && pile.wood === 97 && loose.length === 0,
    `haul: from a store the creature takes only what the site lacks (site ${h.b.woodHave} of ${h.b.woodCost}, pile ${pile.wood} of 100, ${loose.reduce((s, w) => s + (w.amount ?? 1), 0)} logs left on the ground)`);
}
// The only site in range sits behind water (a moat of water tiles around it): with nowhere reachable
// to carry a load, the creature leaves the store alone instead of taking pileHaul and dropping it.
{
  const moat = (x, y) => x >= 6 && x <= 12 && y >= 6 && y <= 12 && (x === 6 || x === 12 || y === 6 || y === 12);
  const h = haulCase({ type: 'house', stage: 'blueprint', woodCost: 10, woodHave: 7, x: 9, y: 9, tx: 8, ty: 8 }, 2, moat);
  h.world.remove(h.wood.id);
  const pile = h.world.spawn('building', { x: 8, y: 4, vx: 0, vy: 0, vz: 0, tx: 7, ty: 3, fw: 2, fh: 2, owner: 'player', hp: 1, burning: 0, flammable: false, grabbable: false, type: 'store', stage: 'done', wood: 100, grain: 0 });
  h.cs.debug.candidateFilter = (c) => c.key === 'haul:wood' && c.target?.id === pile.id;
  h.run(() => false, 20);
  const loose = h.world.query({ kind: 'wood' });
  check(h.last()?.phase !== 'complete' && pile.wood === 100 && loose.length === 0 && h.b.woodHave === 7,
    `haul: with the only site behind water, the store is left alone (${h.last()?.phase ?? 'not offered'}, pile ${pile.wood} of 100, ${loose.reduce((s, w) => s + (w.amount ?? 1), 0)} logs on the ground)`);
}

// ---- rocks (round 39): once the terrain system has made rock entities for a map, the creature
// senses only those. A rock the hand moved is offered where it lies now, never again at the map's
// original spot, and throwing it leaves the map's authored rock list alone (no second entity).
{
  const W = 16;
  const game = createGame({ seed: 1 });
  const { world } = game;
  world.loadMap({ w: W, h: W, height: new Uint8Array(W * W).fill(1), ground: new Uint8Array(W * W).fill(3), rocks: [{ x: 5.5, y: 3.5, size: 1 }], sites: { creatureStart: { x: 3, y: 3 } } });
  const cs = game.systems.creature;
  cs.setup();
  game.tick(1 / 30); // the terrain system turns the map rock into an entity
  const rock = world.query({ kind: 'rock' })[0];
  world.move(rock, 9.5, 8.5, world.heightAt(9.5, 8.5)); // the player carried it off
  const seen = [];
  cs.debug.candidateFilter = (c) => { if (c.key === 'throw:rock') seen.push(c.target); return false; };
  for (let i = 0; i < 40 * 30 && !seen.length; i++) game.tick(1 / 30); // the first decision (made before the filter) may run a while
  check(seen.length > 0 && seen.every((t) => t.id === rock.id && t.x === 9.5 && t.y === 8.5),
    `rocks: a moved rock is offered where it lies, not at its map spot (${JSON.stringify(seen.map((t) => ({ id: t.id, x: t.x, y: t.y })))}, rock #${rock.id})`);
  cs.debug.candidateFilter = (c) => c.key === 'throw:rock';
  let thrown = false;
  for (let i = 0; i < 40 * 30 && !thrown; i++) { game.tick(1 / 30); thrown = cs.history.some((r) => r.key === 'throw:rock' && r.phase === 'complete'); }
  check(thrown && world.query({ kind: 'rock' }).length === 1 && world.rocks.length === 1,
    `rocks: throwing it keeps one rock entity and the map's rock list (${thrown ? 'thrown' : 'not thrown'}, ${world.query({ kind: 'rock' }).length} entities, ${world.rocks.length} map rocks)`);
}

// ---- a rock the creature threw, caught by the hand and let go before the next tick (round 46): it
// lands once, through the hand. The creature dropped its own flight only when an update saw the
// rock held, so a press and a release between two ticks left that flight running next to the hand's:
// the rock landed through the hand, then again through the creature's stale flight.
{
  const W = 16;
  const game = createGame({ seed: 1 });
  const { world, events, camera } = game;
  game.display.setDevice(1920, 1080, 1);
  world.loadMap({ w: W, h: W, height: new Uint8Array(W * W).fill(1), ground: new Uint8Array(W * W).fill(3), rocks: [{ x: 5.5, y: 3.5, size: 1 }], sites: { creatureStart: { x: 3, y: 3 } } });
  const cs = game.systems.creature, hand = game.systems.hand, s = game.input.synth;
  cs.setup();
  game.tick(1 / 30);
  cs.debug.candidateFilter = (c) => c.key === 'throw:rock';
  let thrown = null;
  const landings = [];
  events.on('release', (p) => { if (p.by === 'creature' && p.kind === 'rock') thrown = p; });
  events.on('landed', (p) => { if (p.kind === 'rock' && thrown) landings.push(p); });
  for (let i = 0; i < 40 * 30 && !thrown; i++) game.tick(1 / 30);
  cs.debug.candidateFilter = () => false; // no second throw
  const rock = thrown && world.get(thrown.entityId);
  let caught = false;
  if (rock) {
    // catch it low on its way down: the hand looks for things around the ground point under the
    // pointer, which for a rock high in the air is tiles behind it
    // (the creature's flight moves the rock but leaves its vx/vy/vz at the launch values, so
    // "falling" is read from z)
    let zWas = rock.z;
    game.tick(1 / 30);
    for (let i = 0; i < 90 && rock.airborne && !(rock.z < zWas && rock.z - world.heightAt(rock.x, rock.y) < 2.5); i++) { zWas = rock.z; game.tick(1 / 30); }
    const flying = rock.airborne;
    camera.centerOn(rock.x, rock.y, rock.z);
    const v = camera.worldToView(rock.x, rock.y, rock.z);
    s.move(v.sx, v.sy - 1);
    s.down(0);
    caught = flying && hand.state.heldId === rock.id;
    s.up(0);
    for (let i = 0; i < 6 * 30; i++) game.tick(1 / 30);
  }
  check(rock && caught && landings.length === 1 && landings[0].by === undefined,
    `rocks: a creature-thrown rock caught and let go between ticks lands once, through the hand (${rock ? `caught ${caught}, ${landings.length} landings: ${landings.map((l) => `${l.by ?? 'hand'} at (${l.x.toFixed(2)}, ${l.y.toFixed(2)})`).join(', ')}` : 'never thrown'})`);
}

// ---- sources: no Math.random, no DOM in the creature code
{
  const files = ['src/systems/creature.js', ...readdirSync('src/creature').map((f) => `src/creature/${f}`)];
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
    check(!/Math\.random/.test(src), `${f}: no Math.random`);
    check(!/\b(window|document|HTMLCanvasElement|getContext)\b/.test(src), `${f}: no DOM access`);
  }
}

console.log(`\ncheck-creature: ${passes} passed, ${fails.length} failed`);
process.exitCode = fails.length ? 1 : 0;
