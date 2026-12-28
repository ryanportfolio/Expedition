// Saving check: a game that is saved, put away and loaded again is the same game. Node only.
// Exits 1 and prints each failing check.
//
//   node scripts/check-save.mjs
import { createGame } from '../src/game.js';
import { capture, restore, createSaves, KEY, VERSION } from '../src/save/save.js';
import { pack, unpack } from '../src/save/codec.js';
import { islandMap } from '../src/world/islands.js';

let passes = 0;
const fails = [];
const check = (ok, msg) => { if (ok) passes++; else { fails.push(msg); console.log(`FAIL ${msg}`); } return !!ok; };
const run = (game, seconds) => game.clock.run(Math.round(seconds * 30), game.tick);
const save = (game) => JSON.stringify(capture(game));
/** The whole state of the sim as text: any difference in it is a difference in the game. What only the eye
 * sees (soot, flowers, craters) fades by its own clock and is compared by itself below. */
const hash = (game) => { const d = capture(game); delete d.systems.miracles.marks; return JSON.stringify(d); };
/** Tales come at their own time and put their cast back under new numbers: they have their own check. */
const untold = (game) => { game.systems.tales.update = () => {}; return game; };
/** First place two states differ, for the message. */
function differs(a, b, path = '') {
  if (Object.is(a, b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return `${path}: ${JSON.stringify(a)?.slice(0, 60)} / ${JSON.stringify(b)?.slice(0, 60)}`;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = differs(a[k], b[k], `${path}.${k}`); if (d) return d; }
  return null;
}
const same = (a, b, msg) => { const x = hash(a), y = hash(b), d = x === y ? null : differs(JSON.parse(x), JSON.parse(y)); return check(!d, `${msg}${d ? ` (${d})` : ''}`); }; // the order fields are written in does not matter

function newGame(seed) {
  const game = createGame({ seed });
  game.world.loadMap(islandMap(0));
  game.systems.village.setup();
  game.systems.creature.setup();
  return game;
}
const people = (game, owner = 'player') => game.world.query({ kind: 'villager' }).filter((v) => v.owner === owner);
const buildings = (game, owner = 'player') => game.world.query({ kind: 'building' }).filter((b) => b.owner === owner);

// ---- the codec
{
  const shared = { n: 1 }, ent = { id: 7, kind: 'tree' }, loop = { a: 1 };
  loop.self = loop;
  const v = { shared, again: [shared], m: new Map([['k', shared], [3, NaN]]), s: new Set([1, 'b']), t: Float32Array.of(0, 0, 1.5, 0), inf: -Infinity, ent, f: { done() {} }, no: undefined, loop, list: [null, undefined, 2] };
  const o = unpack(JSON.parse(JSON.stringify(pack(v, { isEntity: (e) => e === ent }))), { entity: (id) => (id === 7 ? ent : null) });
  check(o.shared === o.again[0] && o.m.get('k') === o.shared, 'codec: one object held three times is one object again');
  check(Number.isNaN(o.m.get(3)) && o.inf === -Infinity && o.s.has('b') && o.ent === ent && o.loop.self === o.loop, 'codec: NaN, infinity, sets, entities and loops come back');
  check(o.t instanceof Float32Array && o.t.length === 4 && o.t[2] === 1.5, 'codec: typed arrays come back');
  check(!('f' in o) && !('no' in o) && o.list.length === 3, 'codec: what holds a function is left out');
}

// ---- a town with everything going on, saved at several moments
for (const [seed, warm] of [[1, 30], [2, 200], [5, 420]]) {
  const a = newGame(seed), { world } = a, M = a.systems.miracles;
  run(a, warm);
  // fires, rain, a wreck, a site, people moving house, a lesson for the giant
  const site = world.sites.village, vs = a.systems.village;
  for (let r = 4, done = false; r < 12 && !done; r++) for (let q = -r; q <= r && !done; q++) done = vs.placeBlueprint('house', site.x + q, site.y + r) !== null;
  const house = buildings(a).find((b) => b.type === 'house' && b.stage === 'done');
  M.cast('fire', house.x, house.y, { free: true });
  M.cast('rain', site.x + 8, site.y, { free: true });
  a.state.belief = 0.35;
  a.events.emit('act', { actor: 'player', verb: 'cast', target: 'heal', weight: 1, x: world.sites.rival.x, y: world.sites.rival.y });
  a.events.emit('act', { actor: 'player', verb: 'cast', target: 'heal', weight: 1, x: world.sites.rival.x, y: world.sites.rival.y });
  run(a, 4);
  a.events.emit('stroke', { creatureId: a.systems.creature.entity.id, strength: 1 });
  run(a, 1);
  while (M.busy) run(a, 0.1);
  const text = save(a), before = hash(a);
  const b = createGame({ seed: 99 });
  let threw = null;
  try { restore(b, JSON.parse(text)); } catch (err) { threw = err; }
  if (!check(!threw, `seed ${seed}: the save loads${threw ? `: ${threw.stack}` : ''}`)) continue;
  check(people(b).length === people(a).length && people(b).length > 5, `seed ${seed}: the same ${people(a).length} people`);
  check(b.systems.village.sim.travellers === a.systems.village.sim.travellers && a.systems.village.sim.travellers > 0, `seed ${seed}: ${a.systems.village.sim.travellers} people still on their way over`);
  same(a, b, `seed ${seed}: same state after loading`);
  run(a, 1); run(b, 1);
  same(a, b, `seed ${seed}: same state one second on`);
  run(a, 59); run(b, 59);
  same(a, b, `seed ${seed}: same state sixty seconds on`);
  check(hash(a) !== before, `seed ${seed}: the state did change meanwhile`);
  const temple = b.systems.village.sim.village('player').temple;
  temple.hp = 0;
  check(temple.hp > 0, `seed ${seed}: a loaded temple is still stone`);
  console.log(`  seed ${seed}: ${Math.round(text.length / 1024)} KB, ${world.entities.size} entities`);
}

// ---- lives: homes, couples, children and their age, the hour, damage, and the marks on the ground
{
  const a = untold(newGame(11)), { world } = a, sim = a.systems.village.sim, M = a.systems.miracles, r = world.sites.rival;
  a.state.screen = 'play';
  run(a, 90);
  const mid = world.sites.village;
  M.cast('heal', mid.x + 9, mid.y + 2, { free: true });
  M.cast('meteor', r.x + 4, r.y + 4, { free: true });
  run(a, 6);
  const temple = sim.village('rival').temple;
  temple.hp = 0.001; temple.blasted = true;
  const hurt = buildings(a, 'player').find((b) => b.type === 'house');
  hurt.hp = 0.6;
  sim.setDay(0.24); // night: people go home to bed
  run(a, 40);
  while (M.busy) run(a, 0.1);
  const b = untold(createGame({ seed: 2 }));
  b.state.screen = 'play';
  restore(b, JSON.parse(save(a)));
  const kids = (g) => g.world.query({ kind: 'villager' }).filter((v) => v.job === 'child').map((v) => [v.id, v.age, v.mum, v.dad, v.home].join());
  const homes = (g) => g.world.query({ kind: 'villager' }).map((v) => [v.id, v.home, v.mate, v.inside].join());
  check(kids(a).length > 1 && kids(a).join(';') === kids(b).join(';'), `${kids(a).length} children, with their age, parents and home`);
  check(homes(a).join(';') === homes(b).join(';') && people(b).some((v) => v.mate) && people(b).some((v) => v.inside), 'everybody\'s home and partner, and who is asleep indoors');
  check(b.systems.village.sim.day === sim.day && b.motion.dayTime() === a.motion.dayTime(), `the hour (${b.systems.village.sim.day.toFixed(3)})`);
  check(b.world.get(hurt.id).hp === hurt.hp && b.world.get(hurt.id).worn === hurt.worn && b.world.get(temple.id).stage === temple.stage, `damage (a house at ${hurt.hp.toFixed(2)}, their temple ${temple.stage})`);
  const marks = (g) => { const s = g.systems.miracles.show; return [s.sprouts.craters.length, s.sprouts.flowers.length, s.ground.tiles.size]; };
  check(marks(a).join() === marks(b).join() && marks(a).every((n) => n > 0), `craters, flowers and scorched ground (${marks(b).join(', ')})`);
  const worn = (g) => g.systems.village.sim.streets.tiles.map((i) => `${i}:${g.systems.village.sim.streets.stage(i)}`).join();
  check(worn(a) === worn(b) && worn(a).length > 50, 'streets, and how worn they are');
  same(a, b, 'the same state at night');
  run(a, 120); run(b, 120);
  same(a, b, 'and two minutes later, into the morning');
}

// ---- a tale on stage
{
  const a = newGame(12);
  a.state.screen = 'play';
  run(a, 40);
  let t = null;
  for (const id of ['child', 'goose', 'singer', 'thief', 'beast', 'doctor']) if ((t = a.systems.tales.start(id))) break;
  t ??= a.systems.tales.live[0] ?? null;
  if (check(t, 'a tale can be started')) {
    a.systems.tales.begin(t.id);
    run(a, 3);
    const cast = a.systems.tales.director.stage.folk.size, b = createGame({ seed: 3 });
    b.state.screen = 'play';
    run(b, 1);
    restore(b, JSON.parse(save(a)));
    check(b.systems.tales.live.some((o) => o.id === t.id) && Math.abs(b.systems.tales.director.stage.folk.size - cast) <= 1, `the tale "${t.id}" is still on, with its cast of ${cast} (${b.systems.tales.director.stage.folk.size})`);
    check(people(b).length === people(a).length, 'and nobody is there twice');
    restore(b, JSON.parse(save(b))); // over itself: numbers are used again
    check(people(b).length === people(a).length && b.world.query({ kind: 'building' }).length === a.world.query({ kind: 'building' }).length, 'loading over a running game loses nobody');
    run(b, 20);
  }
}

// ---- saving with the hand full
{
  const a = newGame(3);
  run(a, 5);
  const v = people(a)[0];
  v.held = true;
  a.world.move(v, 2, 2, 3); // over the sea
  const b = createGame({ seed: 1 });
  restore(b, JSON.parse(save(a)));
  const w = b.world.get(v.id);
  check(!w.held && b.world.tile(Math.floor(w.x), Math.floor(w.y)).ground >= 2, 'someone held over the sea when the game was saved stands on dry land after loading');
}

// ---- a village won in the dead of night: its people come out of their houses to kneel
{
  const a = untold(newGame(8)), r = a.world.sites.rival;
  a.state.screen = 'play';
  run(a, 20);
  a.systems.village.sim.setDay(0.26);
  run(a, 50);
  const near = () => a.world.query({ kind: 'villager', x: r.x, y: r.y, r: 22 }).filter((v) => v.job !== 'child'), asleep = near().filter((v) => v.inside).length;
  a.state.belief = 1;
  run(a, 3.6);
  const down = near().filter((v) => v.pose === 'kneel').length;
  check(asleep >= 5 && down >= near().length * 0.7, `${down} of ${near().length} kneel, ${asleep} of them had been asleep`);
}

// ---- saved in the middle of the feast: it goes on, with the panels back
{
  const a = untold(newGame(6));
  run(a, 5);
  a.state.screen = 'play';
  a.state.belief = 1;
  const f = a.systems.voyage.feast;
  for (const [secs, phase] of [[2, 'theirs'], [5, 'coming']]) { // saved while it is filmed: the loaded game is at the feast, with everybody there
    run(a, secs);
    check(f.state?.phase === phase && a.state.scene === 'win', `${secs} s on it is ${phase} (${f.state?.phase})`);
    const c = untold(createGame({ seed: 1 }));
    c.state.screen = 'play';
    restore(c, JSON.parse(save(a)));
    run(c, 0.5);
    const at = c.systems.voyage.feast.state;
    check(at?.phase === 'feast' && at.places.size > 8 && c.systems.village.sim.travellers === 0 && !c.state.scene, `loaded there, the feast is on (${at?.phase}, ${at?.places.size} guests)`);
  }
  for (let i = 0; i < 60 && f.state?.phase !== 'feast'; i++) run(a, 1);
  run(a, 8);
  check(f.state?.phase === 'feast' && f.state.places.size > 8, `the feast is on (${f.state?.phase}, ${f.state?.places.size} guests)`);
  a.events.emit('key-down', { code: 'KeyQ' });
  run(a, 0.1);
  const b = untold(createGame({ seed: 1 }));
  b.state.screen = 'play';
  restore(b, JSON.parse(save(a)));
  check(!b.state.scene, 'a loaded game shows its panels');
  same(a, b, 'a feast is saved with every guest in place');
  run(a, 45); run(b, 45);
  same(a, b, 'and ends the same way');
  const busy = new Set();
  for (let i = 0; i < 20; i++) { run(b, 0.5); for (const v of people(b)) if (v.path || v.work) busy.add(v.id); }
  check(b.systems.voyage.feast.state === null && busy.size >= people(b).length * 0.6, `after it people go back to what they were at (${busy.size} of ${people(b).length}, ${b.systems.voyage.feast.state?.phase})`);
}

// ---- the ship: built, boarded, saved half full, and sailed to the next island with everybody and everything
{
  const a = untold(newGame(7)), V = a.systems.voyage, cs = a.systems.creature;
  run(a, 20);
  a.state.screen = 'play';
  a.state.won = true; a.state.belief = 1;
  run(a, 1);
  V.feast.clear();
  run(a, 16);
  check(V.ship.state?.phase === 'building', `after the feast people begin a ship by themselves (${V.ship.state?.phase})`);
  for (let i = 0; i < 40 && !V.ship.state.hands.some((o) => o.step === 2); i++) run(a, 1);
  check(V.ship.state.hands.some((o) => o.step === 2), 'carpenters hammer on the jetty');
  { // what the hand puts down or throws there goes into it, and the giant comes to help
    const p = V.ship.spot(), was = V.ship.state.progress, [t, u, far] = a.world.query({ kind: 'tree' }).filter((o) => (o.growth ?? 1) >= 1);
    a.world.move(t, p.x, p.y, 3);
    check(V.ship.takes(t, p.x, p.y) && !V.ship.takes(t, p.x - 14, p.y), 'the ship takes a tree held over it, and not from afar');
    a.events.emit('release', { entityId: t.id, kind: 'tree', x: p.x, y: p.y, z: 3, thrown: false });
    a.events.emit('landed', { entityId: u.id, kind: 'tree', x: p.x + 2, y: p.y, z: 0, speed: 9, water: true, thrown: true });
    a.events.emit('landed', { entityId: far.id, kind: 'tree', x: p.x - 14, y: p.y, z: 0, speed: 9, water: false, thrown: true });
    run(a, 2);
    check(!a.world.get(t.id) && !a.world.get(u.id) && a.world.get(far.id) && V.ship.state.progress > was + 0.18, `two trees make the bar jump (${was.toFixed(2)} to ${V.ship.state.progress.toFixed(2)})`);
    let helped = false;
    for (let i = 0; i < 60 && !helped && V.ship.state.phase === 'building'; i++) { cs.rest(); run(a, 1); helped = cs.errand === 'ship'; }
    check(helped, 'the giant lends a hand when it is idle');
  }
  let secs = 0;
  while (V.ship.state.phase === 'building' && secs < 400) { run(a, 5); secs += 5; }
  check(V.ship.state.phase === 'ready' && secs >= 10 && secs <= 160, `it is ready in a few minutes (${secs} s)`);
  run(a, 20);
  check(V.ship.state.phase === 'ready' && people(a).length > 20, 'and waits for as long as the player likes');
  for (let i = 0; i < 4; i++) cs.brain.recordAction('water:field', cs.time);
  for (let i = 0; i < 12; i++) { cs.brain.recordAction('water:field', cs.time); cs.brain.feedback('stroke', 1, cs.time); }
  cs.luggage.grown = 30;
  a.state.alignment = 0.5;
  const liked = cs.brain.liking('water:field'), size = cs.state().size, before = people(a).length;
  V.ship.call();
  run(a, 12);
  const b = untold(createGame({ seed: 1 }));
  b.state.screen = 'play';
  restore(b, JSON.parse(save(a)));
  same(a, b, `saved while boarding (${V.ship.state.aboard.length} aboard)`);
  run(a, 4); run(b, 4);
  same(a, b, 'and boarding goes on the same');
  let sails = 0;
  while (!V.atSea && sails < 60) { run(a, 1); sails++; }
  check(16 + sails <= 29, `it is off within 20 s of the call, whoever dawdles, and out of sight 7 s later (${16 + sails} s)`);
  check(V.atSea && a.state.screen === 'crossing', 'it sails');
  run(a, 1);
  const aboard = V.ship.state.aboard.length;
  check(aboard >= Math.min(20, before - 6), `with ${aboard} people of ${before}`);
  check(a.world.island === 1 && !a.state.won && a.state.belief === 0, 'to the next island, which has not been won');
  check(!a.saves.now(), 'nothing is saved at sea');
  let blew = 0;
  for (let i = 0; i < 70 && (V.atSea || a.state.scene); i++) { run(a, 1); blew = Math.max(blew, V.nature.storm); }
  check(blew > 0.8 && a.world.query({ kind: 'rock' }).some((r) => r.snow), `the first thing they meet is the weather, and snowballs (${blew.toFixed(2)})`);
  check(people(a).length >= aboard && people(a).every((v) => a.systems.village.sim.paths.walkable(Math.floor(v.x), Math.floor(v.y))), `everybody is ashore on dry land (${people(a).length})`);
  const g = cs.entity;
  check(g && a.systems.village.sim.paths.walkable(Math.floor(g.x), Math.floor(g.y)), 'the giant too');
  check(cs.brain.liking('water:field') === liked && liked > 0.1 && cs.state().size === size && size > 0, `it is as big and knows as much as before (${size}, ${liked.toFixed(2)})`);
  check(Math.abs(a.state.alignment - 0.5) < 0.1, `and the world still thinks the same of the player (${a.state.alignment.toFixed(2)})`);
  const c = untold(createGame({ seed: 1 }));
  c.state.screen = 'play';
  restore(c, JSON.parse(save(a)));
  run(a, 20); run(c, 20);
  same(a, c, 'the new island saves and loads like the first');
}

// ---- the store
{
  const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const a = newGame(4), saves = createSaves(a, store);
  run(a, 2);
  check(saves.peek() === null, 'no save: nothing to go on with');
  check(!saves.now() && !mem.size, 'nothing is saved while the title is up');
  a.state.screen = 'play';
  check(!saves.auto(30) && saves.auto(61) && mem.has(KEY), 'the first save comes after a minute');
  check(!saves.auto(100) && saves.auto(122), 'and one a minute from then on');
  check(saves.peek()?.people === people(a).length, `the title can tell how many people wait (${saves.peek()?.people})`);
  for (const [what, text] of [['cut short', mem.get(KEY).slice(0, 5000)], ['not a save', '{"v":1}'], ['another version', mem.get(KEY).replace(`"v":${VERSION}`, '"v":999')], ['noise', '%%%'], ['a number', '4']]) {
    mem.set(KEY, text);
    check(saves.peek() === null, `a save that is ${what} counts as none`);
  }
  const full = createSaves(a, { getItem: () => null, setItem() { throw new Error('full'); } });
  check(full.now() === false && full.error === 'full', 'a full store does not stop the game');
  const off = JSON.parse(JSON.stringify(capture(a)));
  const t = off.tables.find((q) => q.kind === 'villager'), k = t.keys.indexOf('x');
  t.rows[0][k] = 9999;
  let threw = false;
  try { restore(createGame({ seed: 1 }), off); } catch { threw = true; }
  check(threw, 'a save with someone off the map is refused');
  check(createSaves(newGame(1)).now() === false, 'without a store nothing is kept');
}

// ---- moments that used to come back wrong
{
  // two people in the hand at the very edge of the map: the second hangs over it
  const a = newGame(3), [p, q] = people(a);
  for (const e of [p, q]) e.held = true;
  a.world.move(p, 40.5, 0.015, 3); a.world.move(q, 40.7, -0.184, 3);
  const b = newGame(3);
  let ok = true;
  try { restore(b, JSON.parse(save(a))); } catch { ok = false; }
  check(ok && [p, q].every((e) => { const v = b.world.get(e.id); return v && !v.held && b.world.inBounds(Math.floor(v.x), Math.floor(v.y)); }), 'someone held over the edge of the map is set down on it');
}
{
  // a lost child in the air, and the dice of the tales
  const a = newGame(1);
  a.state.screen = 'play';
  run(a, 5);
  const t = a.systems.tales.start('child');
  if (check(t, 'the lost child is on stage')) {
    const k = t.cast.child, z = k.z;
    a.systems.tales.director.stage.rng.next();
    a.world.move(k, k.x, k.y, z + 8);
    a.systems.hand.launch(k, 2, 0, 0, true);
    run(a, 0.1);
    const b = newGame(1);
    restore(b, JSON.parse(save(a)));
    b.state.screen = 'play';
    check(a.world.nextId === b.world.nextId && b.world.get(k.id)?.role === 'child', 'the cast of a tale keeps its numbers, and so does whoever is born next');
    const k2 = b.systems.tales.live.find((o) => o.id === 'child')?.cast.child;
    check(Number.isInteger(b.systems.tales.director.stage.dice) && a.systems.tales.director.stage.dice === b.systems.tales.director.stage.dice, 'the dice of the tales stand where they stood');
    for (let i = 0; i < 20; i++) { run(a, 1 / 30); run(b, 1 / 30); }
    check(k2 && k2.z < z + 7 && Math.abs(k2.z - k.z) < 0.01, `the child goes on falling (${k.z.toFixed(2)}, loaded ${k2?.z.toFixed(2)})`);
  }
}
{
  // the count of the other village, a struck tree, and a departure that waits behind the title
  const a = newGame(2);
  a.state.screen = 'play';
  run(a, 2.5);
  for (const v of people(a, 'rival').slice(1)) a.world.remove(v.id);
  const tree = a.world.query({ kind: 'tree' })[0];
  tree.struck = true;
  const b = newGame(2);
  restore(b, JSON.parse(save(a)));
  check(a.systems.alignment.last === b.systems.alignment.last && b.world.get(tree.id).struck === true, 'the head count and a tree struck by lightning are kept');
  b.state.won = true;
  b.systems.voyage.ship.begin();
  b.state.screen = 'title';
  const phase = b.systems.voyage.ship.state.phase, progress = b.systems.voyage.ship.state.progress;
  run(b, 5);
  check(b.systems.voyage.ship.state.phase === phase && b.systems.voyage.ship.state.progress === progress, 'nothing is built or sails behind the title');
}

console.log(`${passes} passed, ${fails.length} failed`);
process.exitCode = fails.length ? 1 : 0;
