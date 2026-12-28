// Tales check: node only, no browser. The little stories (src/tales/): when they come and how many at
// once, that the first hangs near the town, that a seed gives the same tales, that every ending of every
// tale can be reached with the hand's own flight and the miracles, pays what it says and is told once,
// that nothing a tale does by itself touches the town, and that no tale breaks when what it needs is
// missing or dies. Exits 1 and prints each failing check.
//
//   node scripts/check-tales.mjs
import { createGame } from '../src/game.js';
import { buildIsland } from '../src/world/island.js';
import { STORIES } from '../src/tales/stories.js';
import { PACE } from '../src/tales/director.js';

const warn = console.warn;
console.warn = (...a) => { if (!String(a[0]).startsWith('art registry')) warn(...a); }; // painters load only in the browser
const fails = [];
let passes = 0;
function check(cond, msg) {
  if (cond) passes++;
  else { fails.push(msg); console.log(`FAIL ${msg}`); }
  return !!cond;
}
const DT = 1 / 30;

function newGame({ seed = 1, giant = true, play = true } = {}) {
  const game = createGame({ seed });
  game.display.setDevice(1920, 1080, 1);
  game.world.loadMap(buildIsland());
  game.systems.village.setup();
  if (giant) game.systems.creature.setup();
  if (play) game.state.screen = 'play';
  game.camera.edgePan = false;
  game.tick(DT);
  const seen = game.seen = { 'tale-open': [], 'tale-begin': [], 'tale-done': [], reaction: [] };
  for (const type of Object.keys(seen)) game.events.on(type, (p) => seen[type].push(p));
  return game;
}
const run = (game, s, until = () => false) => { for (let i = 0; i < s / DT && !until(); i++) game.tick(DT); };
/** Lifts e and lets it go at (x, y), gently or with velocity v, through the hand's own flight. */
function put(game, e, x, y, v = null) {
  const { world, events } = game;
  events.emit('grab', { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z });
  if (!world.get(e.id)) return;
  world.move(e, x, y, world.heightAt(x, y) + 1.5);
  events.emit('release', { entityId: e.id, kind: e.kind, x, y, z: e.z, thrown: !!v, shaken: false });
  game.systems.hand.launch(e, v?.x ?? 0, v?.y ?? 0, v ? Math.hypot(v.x, v.y) : 0, !!v);
}
const cast = (game, m, e) => game.systems.miracles.cast(m, e.x, e.y, { free: true });
const dir = (d, k) => ({ x: d.x * k, y: d.y * k });

// ---- pace, place, safety, over a long game nobody plays
{
  const game = newGame({ seed: 5 }), T = game.systems.tales;
  game.systems.rival.update = () => {}; // the other god does take a roof tile (check-rival.mjs)
  let most = 0, firstAt = null;
  const hp = () => game.world.query({ kind: 'building' }).filter((b) => b.owner === 'player' && b.stage === 'done').every((b) => b.hp >= 1);
  let whole = true;
  for (let s = 0; s < 1500; s++) {
    run(game, 1);
    most = Math.max(most, game.state.tales.open.length);
    if (firstAt === null && game.state.tales.open.length) firstAt = s;
    whole &&= hp();
  }
  check(Math.abs(firstAt - PACE.first) <= 3, `the first tale comes about ${PACE.first} s into play (${firstAt} s)`);
  const first = game.seen['tale-open'][0], home = T.director.stage.home;
  check(first.id === 'sheep' && Math.hypot(first.x - home.x, first.y - home.y) <= 16, `it hangs near the town (${first.id}, ${Math.hypot(first.x - home.x, first.y - home.y).toFixed(1)} tiles)`);
  check(most === 2, `never more than two open, and sometimes two (most ${most})`);
  check(new Set(game.seen['tale-open'].map((p) => p.id)).size === STORIES.length, 'every tale is offered in a long game');
  check(whole, 'tales nobody plays never hurt a building of the town');
  check(game.seen['tale-done'].length === 0, 'a tale nobody touches has no ending');
  check(game.world.query({ kind: 'relic' }).length + game.world.query({ kind: 'guest' }).length < 40, 'scenes nobody took are cleared away');
}
{
  const a = newGame({ seed: 9 }), b = newGame({ seed: 9 }), key = (g) => JSON.stringify(g.seen['tale-open']);
  run(a, 260); run(b, 260);
  check(a.seen['tale-open'].length >= 2 && key(a) === key(b), 'the same seed gives the same tales in the same places');
  const idle = newGame({ play: false });
  const draws = idle.rng.next();
  check(Number.isFinite(draws) && (run(idle, 120), idle.seen['tale-open'].length === 0), 'nothing happens before play begins');
}

// ---- every ending, by hand
const home = (c) => c.home;
const PLAY = {
  sheep: {
    win: (g, t) => put(g, t.cast.sheep, t.x + t.d.x, t.y + t.d.y, dir(t.d, 12)),
    carried: (g, t) => put(g, t.cast.sheep, t.x + t.d.x * (t.far + 0.5), t.y + t.d.y * (t.far + 0.5)),
    farmer: (g, t) => put(g, t.cast.farmer, t.x, t.y, dir(t.d, 14)),
    soot: (g, t) => cast(g, 'fire', t.cast.sheep),
  },
  child: {
    home: (g, t) => put(g, t.cast.child, t.cast.mother.x + 1, t.cast.mother.y),
    catch: (g, t) => put(g, t.cast.child, t.cast.mother.x + 1.5, t.cast.mother.y, { x: -3, y: 0 }),
    nanny: (g, t, c) => (((p) => g.world.move(c.giant, p.x, p.y))(c.spot({ near: 14, far: 24, room: 2 })), g.systems.creature.debug.candidateFilter = (o) => o.key === 'idle:none', put(g, t.cast.child, c.giant.x + 1, c.giant.y)),
    air: (g, t) => put(g, t.cast.child, t.cast.child.x, t.cast.child.y, { x: 8, y: 0 }),
    swim: (g, t, c) => { const w = c.shore().water; put(g, t.cast.child, w.x, w.y); },
    scared: (g, t) => cast(g, 'lightning', t.cast.child),
  },
  goose: {
    fed: (g, t) => g.world.spawn('grain', { x: t.x + 1, y: t.y + 1, amount: 40, grabbable: true, carriedBy: null }),
    gone: (g, t) => put(g, t.cast.goose, t.x, t.y, { x: 8, y: 0 }),
    supper: (g, t) => cast(g, 'fire', t.cast.goose),
    gift: (g, t, c) => { const l = c.nearestLand(c.rival.x + 5, c.rival.y); put(g, t.cast.goose, l.x, l.y); },
  },
  stones: {
    many: (g, t) => { for (let i = 0; i < 40 && !t.ended; i++) { t.tries = 0; put(g, t.cast.ball, t.x, t.y, dir({ x: t.d.x + (i % 5 - 2) * 0.02, y: t.d.y }, 8 + (i % 4))); run(g, 9); } },
    few: (g, t) => { for (let i = 0; i < 5; i++) { put(g, t.cast.ball, t.x, t.y, dir({ x: -t.d.x, y: -t.d.y }, 5)); run(g, 9); } },
    person: (g, t) => put(g, t.cast.keeper, t.x + t.d.x * 4, t.y + t.d.y * 4, dir(t.d, 6)),
  },
  wedding: {
    rain: (g, t) => cast(g, 'rain', t), dance: (g, t) => cast(g, 'heal', t), fast: (g, t) => cast(g, 'lightning', t),
    tree: (g, t) => put(g, g.world.query({ kind: 'tree' })[0], t.x + 1, t.y + 1),
    swap: (g, t) => put(g, t.cast.groom, t.x, t.y, { x: 8, y: 0 }),
  },
  hut: {
    moved: (g, t) => { const r = t.cast.rock; put(g, r, r.x + t.d.x, r.y + t.d.y); },
    view: (g, t, c) => { const s = c.spot({ near: 12, far: 25 }); put(g, t.cast.hut, s.x, s.y); },
    bump: (g, t) => run(g, 150, () => t.ended),
    flat: (g, t) => put(g, t.cast.rock, t.x, t.y),
    dropped: (g, t) => put(g, t.cast.hut, t.x, t.y, { x: 8, y: 0 }),
    burnt: (g, t) => cast(g, 'fire', t.cast.hut),
  },
  friend: {
    friend: (g, t) => { for (let i = 0; i < 3; i++) { put(g, t.cast[`stone${i}`], t.x + 0.5, t.y); run(g, 1); } },
    hair: (g, t) => { for (let i = 0; i < 2; i++) { put(g, t.cast[`stone${i}`], t.x + 0.5, t.y); run(g, 1); } put(g, g.world.query({ kind: 'tree' })[0], t.x, t.y); },
    rubble: (g, t) => { put(g, t.cast.stone0, t.x, t.y); run(g, 1); cast(g, 'fire', t); },
  },
  boat: {
    saved: (g, t) => put(g, t.cast.boat, t.sand.x, t.sand.y),
    town: (g, t, c) => put(g, t.cast.boat, home(c).x, home(c).y),
    crash: (g, t) => put(g, t.cast.boat, t.sand.x, t.sand.y, { x: (t.sand.x - t.x) * 1.8, y: (t.sand.y - t.y) * 1.8 }),
    sunk: (g, t) => put(g, t.cast.boat, t.x, t.y, { x: (t.x - t.sand.x) * 1.8, y: (t.y - t.sand.y) * 1.8 }),
    burnt: (g, t) => cast(g, 'fire', t.cast.boat),
  },
};
for (const story of STORIES) {
  const kinds = new Set(Object.values(story.ends).map((e) => e.kind));
  check(kinds.has('kind') && kinds.has('cruel'), `${story.id} can be played kindly and cruelly`);
  for (const [name, end] of Object.entries(story.ends)) {
    const act = PLAY[story.id]?.[name];
    if (!check(act, `${story.id}: this check knows how to reach "${name}"`)) continue;
    const game = newGame({ seed: 3 }), T = game.systems.tales, c = T.director.stage;
    const t = T.start(story.id);
    if (!check(t, `${story.id} finds room on the island`)) continue;
    check(T.live[0].scroll && !t.on, `${story.id} waits with its scroll`);
    game.events.emit('grab', { entityId: t.scroll.id, kind: 'scroll' });
    check(t.on && !t.scroll && T.director.speech.length === 1, `${story.id}: taking the scroll begins it`);
    game.state.power = 0;
    const before = game.systems.village.stats().player;
    let paid = null;
    game.events.on('tale-done', () => { paid ??= { power: game.state.power, ...game.systems.village.stats().player }; });
    act(game, t, c);
    run(game, 6, () => t.ended);
    if (!check(t.ended === name, `${story.id} ends "${name}" (got ${t.ended})`)) continue;
    const done = game.seen['tale-done'];
    check(done.length === 1 && done[0].kind === end.kind && done[0].line.length > 4, `${story.id} ${name}: told once, as ${end.kind}`);
    check(!end.give?.worship || paid.power >= end.give.worship, `${story.id} ${name}: worship paid (${paid.power.toFixed(0)} of ${end.give?.worship})`);
    for (const k of ['grain', 'wood', 'ore']) if (end.give?.[k]) check(paid[k] - before[k] >= end.give[k] - 60, `${story.id} ${name}: ${k} in store (${paid[k] - before[k]} of ${end.give[k]})`);
    const pop = paid.population;
    run(game, 45);
    if (end.give?.people) check(game.systems.village.stats().player.population >= pop + end.give.people, `${story.id} ${name}: ${end.give.people} joined the town`);
    if (end.keep) { const k = game.world.query({ kind: 'keepsake' })[0]; check(k && c.toBuilding(k.x, k.y, 2) > 0 && k.tip?.[1], `${story.id} ${name}: a keepsake stands clear of the houses and has its line`); }
    check(!T.live.some((o) => o.id === story.id) && !game.world.query({ kind: 'guest' }).some((e) => e.tale === story.id && !e.leaving && !e.held), `${story.id} ${name}: everyone has gone home`);
    check(game.seen['tale-done'].filter((d) => d.id === story.id).length === 1 && game.state.tales.done.some((d) => d.id === story.id), `${story.id} ${name}: it stays told`);
  }
}

// ---- near counts, late by a breath counts, and nothing is lost for good
{
  const go = (id, seed = 3) => { const g = newGame({ seed }), T = g.systems.tales, t = T.start(id); T.begin(id); run(g, 0.2); return { g, T, t, c: T.director.stage }; };
  const ends = (o, name, what, secs = 12) => { run(o.g, secs, () => o.t.ended); check(o.t.ended === name, `${what}: "${name}" (got ${o.t.ended})`); };
  let o = go('child');
  const m = o.t.cast.mother, side = [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, -3]].find(([x, y]) => o.c.walkable(m.x + x, m.y + y));
  const mx = m.x, my = m.y;
  put(o.g, o.t.cast.child, m.x + side[0], m.y + side[1]);
  ends(o, 'home', 'set down four tiles from his mother');
  check(Math.hypot(m.x - mx, m.y - my) > 0.3, 'she runs to meet him');
  o = go('child'); put(o.g, o.t.cast.child, o.t.cast.mother.x + 2.2, o.t.cast.mother.y, { x: 3.5, y: 0 });
  ends(o, 'home', 'a hand that was not quite still is no cruelty');
  o = go('sheep'); { const { t } = o, reach = t.far - 1 - 1.3, v = Math.sqrt((reach * 36) / 2); put(o.g, t.cast.sheep, t.x + t.d.x, t.y + t.d.y, dir(t.d, v * 0.86)); }
  ends(o, 'win', 'a sheep that falls just short paddles over');
  o = go('goose'); put(o.g, o.g.world.spawn('grain', { x: o.t.x + 9, y: o.t.y, amount: 40, grabbable: true, carriedBy: null }), o.t.x + 5.5, o.t.y);
  ends(o, 'fed', 'grain five tiles from the picnic is near enough for the goose');
  o = go('goose'); {
    const { g, t } = o, bag = g.world.spawn('grain', { x: t.x + 6, y: t.y, amount: 40, grabbable: true, carriedBy: null });
    g.systems.hand.launch(bag, -4, 0, 9, true);
    const a = t.a; run(g, 0.3);
    check(t.a === a, 'the goose stands still while grain is on its way');
  }
  o = go('friend'); for (let i = 0; i < 3; i++) { put(o.g, o.t.cast[`stone${i}`], o.t.x + 3, o.t.y, { x: -1, y: 0 }); run(o.g, 1); }
  ends(o, 'friend', 'stones let go three tiles off roll into place');
  o = go('boat'); put(o.g, o.t.cast.boat, o.t.sand.x + (o.t.x - o.t.sand.x) * 0.6, o.t.sand.y + (o.t.y - o.t.sand.y) * 0.6);
  ends(o, 'saved', 'a boat set down in the shallows rows the last bit');
  o = go('wedding'); cast(o.g, 'rain', { x: o.t.x + 4.8, y: o.t.y });
  ends(o, 'rain', 'rain beside the wedding wets the wedding');
  // the candle is out while the sheep is in the air
  o = go('sheep'); o.t.left = 0.2; put(o.g, o.t.cast.sheep, o.t.x + o.t.d.x, o.t.y + o.t.d.y, dir(o.t.d, 12)); run(o.g, 0.5);
  ends(o, 'win', 'late by a breath still counts');
  // the candle is out while the child is in the hand: they wait for it, but not for ever
  o = go('child'); o.t.left = 0.2; o.t.cast.child.held = true; o.g.systems.hand.state.held = [o.t.cast.child.id];
  run(o.g, 6); check(!o.t.ended, 'nobody packs up while the child is in the hand');
  run(o.g, 8); check(o.t.ended === 'missed', 'but not for ever');
  o = go('wedding'); o.t.left = 0.1; run(o.g, 4);
  check(o.t.ended === 'missed' && o.g.seen['tale-done'].length === 0, 'a wedding nobody helped is put off');
  run(o.g, 1); const T = o.T.director; for (const t of T.live) { t.ended = 'missed'; t.after = 0; }
  run(o.g, 1); check(T.start('wedding'), 'it comes round again'); T.begin(T.live.find((t) => t.id === 'wedding'));
  check(T.speech.some((s) => s.line.startsWith('We waited')), 'with another word on the bride\'s lips');
}

// ---- things that go missing
for (const story of STORIES) {
  let error = null;
  try {
    const game = newGame({ seed: 7 }), T = game.systems.tales, t = T.start(story.id);
    T.begin(story.id);
    run(game, 2);
    for (const v of game.world.query({ kind: 'villager' })) v.hp = 0; // both villages die
    game.state.won = true; // and the rival is no more
    run(game, 4);
    const teller = t.cast[story.teller];
    if (teller) game.world.remove(teller.id);
    run(game, 3);
    if (t.def.show && !t.ended) t.def.show(T.director.stage, t);
    for (const e of Object.values(t.cast)) if (e) game.world.remove(e.id);
    run(game, 12);
    game.world.loadMap(buildIsland()); // a new game under its feet
    run(game, 2);
    if (game.state.tales.open.length) error = 'tales left over on a new map';
  } catch (e) { error = e.stack; }
  check(!error, `${story.id}: survives losing its villagers, its cast and its map (${error})`);
}
{
  const game = newGame({ giant: false });
  check(game.systems.tales.start('friend') === null, 'no giant: nobody looks for a friend for him');
  delete game.world.sites.rival;
  let ok = true;
  try { run(game, 200); } catch (e) { ok = e.stack; }
  check(ok === true, `a map without a rival is fine (${ok})`);
}
{ // a house goes up on a keepsake: the keepsake moves over
  const game = newGame(), c = game.systems.tales.director.stage, k = c.keepsake('sheep', ['a', 'b']);
  const b = game.world.query({ kind: 'building' }).find((o) => o.type === 'house');
  game.world.move(k, b.x, b.y);
  run(game, 2);
  check(c.toBuilding(k.x, k.y, 2) > 0, 'a keepsake under a new building steps aside');
}

// ---- saved in the middle and put back
{
  const a = newGame({ seed: 11 }), A = a.systems.tales;
  for (const [id, act] of [['sheep', 'win'], ['stones', 'many'], ['friend', 'friend']]) { const t = A.start(id); A.begin(id); PLAY[id][act](a, t, A.director.stage); run(a, 20); }
  const child = A.start('child'), hut = A.start('hut');
  A.begin('child');
  run(a, 12);
  const text = JSON.stringify(A.save());
  check(text === JSON.stringify(A.save()), 'saving changes nothing');
  const b = newGame({ seed: 12 }), B = b.systems.tales;
  B.start('goose'); // what was going on there is gone after a load
  check(B.load(JSON.parse(text)) === true, 'a save loads');
  const back = B.save(), sent = JSON.parse(text);
  for (const d of [back, sent]) for (const e of d.folk) delete e.id; // another town: some of their numbers are taken there
  for (const k of Object.keys(sent)) check(JSON.stringify(back[k]) === JSON.stringify(sent[k]), `what comes back saves the same (${k})`);
  check(JSON.stringify(b.state.tales) === JSON.stringify(a.state.tales), 'open, done and the best score are back');
  const things = (g) => JSON.stringify([...g.systems.tales.director.stage.folk].filter((e) => e.role === 'keepsake').map((e) => JSON.stringify([e.part, e.x, e.y, e.tip])).sort());
  check(things(a) === things(b) && things(b).length > 40, 'the keepsakes stand where they stood');
  const c2 = B.live.find((t) => t.id === 'child'), h2 = B.live.find((t) => t.id === 'hut');
  check(c2.on && Math.abs(c2.left - child.left) < 0.01 && !h2.on && h2.scroll && Math.abs(h2.cast.rock.x - hut.cast.rock.x) < 1e-6, 'the child is still lost with the same candle, the hut still waits');
  run(b, 3);
  PLAY.child.home(b, c2);
  run(b, 4);
  check(c2.ended === 'home' && b.seen['tale-done'].at(-1)?.id === 'child', 'and can be carried home');
  const s2 = B.director.over.find((t) => t.id === 'stones'), tries = s2.tries;
  put(b, s2.cast.ball, s2.x, s2.y, dir(s2.d, 9)); run(b, 9);
  check(s2.tries === tries + 1, 'the alley still counts');
  check(B.load({ v: 2 }) === false && B.load(null) === false && B.live.length > 0, 'nonsense is refused and changes nothing');
}

console.log(`check-tales: ${passes} passed, ${fails.length} failed`);
process.exitCode = fails.length ? 1 : 0;
