// The other god check: node only, no browser. When it comes and how often, that every prank can be
// answered (swat, tug of war, a throw, a miracle, the giant) and leaves nothing broken when it is not, that it
// never kills, that it keeps away from tales and feasts, bows at the win and turns up on the next island, that
// it survives a save in the middle of anything; and that kind and cruel deeds weigh alike, tire alike, count
// only when somebody sees them, and count by night. Exits 1 and prints each failing check.
// Also its shield (every miracle caught, feints, waiting, might), its three answers and its two great moves
// (the stolen fire, the last stand), won and lost.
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
  for (const type of ['rival-come', 'rival-beaten', 'rival-away', 'rival-great', 'belief-lost', 'unseen', 'villager-died']) game.events.on(type, (p) => game.seen.push({ type, at: game.clock.time, ...p }));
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
  check(come.length >= 6 && come.length <= 9, `${come.length} visits in 16 minutes`);
  check(come[0]?.at > RIVAL.first && come[0].prank === 'hello', `the first is only a look round, at ${come[0]?.at.toFixed(0)} s`);
  check(come[0].at < 200 && come.filter((e) => e.at < 720).length >= 5, `five of them in the first twelve minutes (${come.map((e) => (e.at / 60).toFixed(1)).join(', ')})`);
  check(Math.min(...gaps) > 60, `never hard on the heels of the last (${gaps.map((g) => g.toFixed(0)).join(', ')})`);
  check(come.every((e, i) => i === 0 || e.prank !== come[i - 1].prank), `never the same thing twice running (${come.map((e) => e.prank).join(', ')})`);
  check(!game.seen.some((e) => e.type === 'villager-died'), 'nobody died of it');
  check(game.world.query({ kind: 'building' }).every((b) => b.owner !== 'player' || b.hp > 0.7), 'no building is worse than a tile short');
  const quiet = newGame({ seed: 3 });
  run(quiet, RIVAL.first - 1);
  quiet.state.tales.open = [{ id: 'x', on: true }];
  run(quiet, RIVAL.hush - 1);
  check(S(quiet).mode === 'home', 'a tale under way keeps it at home');
  run(quiet, 60);
  check(count(quiet, 'rival-come') === 1, 'but not for ever');
  const off = newGame({ seed: 3, play: false });
  run(off, 100);
  check(S(off).mode === null, 'and sleeps unless the game is being played');
}

// ---- every prank, with nobody to stop it
const TAKES = new Set(['sack', 'tile', 'sheep', 'tempt']);
for (const id of R(newGame()).god.pranks.filter((k) => k !== 'flame')) {
  const game = prank(id), people = folk(game, 'player').length;
  let frogs = 0, dark = 0;
  check(run(game, 110, () => { frogs = Math.max(frogs, game.world.query({ kind: 'beast' }).length); dark = Math.max(dark, S(game).dark.length); return atHome(game); }), `${id}: it goes home again`);
  if (TAKES.has(id)) check(count(game, 'rival-away') === 1, `${id}: it gets away with something`);
  if (id === 'frogs') check(frogs === RIVAL.frogs, `${frogs} frogs`);
  if (id === 'dark') check(dark >= 3, `${dark} homes in the dark`);
  if (id === 'tempt') check(folk(game, 'player').length >= people - 1, 'one person at most');
  run(game, RIVAL.dark);
  if (id === 'dare') check(game.state.belief === 0 && S(game).rope === null, 'a dare nobody takes costs nothing');
  check(game.world.query({ kind: 'beast' }).length === 0 && S(game).dark.length === 0 && S(game).strays.length === 0, `${id}: and in a minute nothing is left of it`);
  run(game, 60, () => !S(game).leavers); // those a hamper won over are a while on the road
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

// ---- the shield
{
  const HOLD = 1.4;
  /** A game with an orb of `m` in the hand over their village at (dx, dy) from its middle, for `secs`. */
  function aim(m, { power = 70, secs = HOLD, dx = 0, dy = 0, wary = true, caught = 1 } = {}) {
    const game = newGame({ seed: 6 }), r = game.world.sites.rival;
    game.input.now = () => game.clock.time * 1000;
    run(game, 25);
    game.systems.village.sim.setDay(0.62);
    game.systems.alignment.tuning.splendourPull = 0;
    S(game).wary = wary; S(game).next = 999; S(game).caught = caught;
    game.state.power = power;
    game.camera.centerOn(r.x, r.y, game.world.heightAt(r.x, r.y));
    run(game, 0.1);
    move(game, dx, dy, 1);
    check(game.systems.hand.takeOrb(m), `${m}: the orb is in the hand`);
    run(game, secs);
    return game;
  }
  function move(game, dx, dy, n = 4) {
    const r = game.world.sites.rival, p = game.input.pointer, a = p.sx, b = p.sy, v = game.camera.worldToView(r.x + dx, r.y + dy, game.world.heightAt(r.x + dx, r.y + dy));
    for (let i = 1; i <= n; i++) { game.input.synth.move(Math.round(a + ((v.sx - a) * i) / n), Math.round(b + ((v.sy - b) * i) / n)); run(game, 1 / 30); }
  }
  const drop = (game) => { game.input.synth.down(0); game.input.synth.up(0); run(game, 0.1); };
  for (const m of ['rain', 'heal', 'bounty', 'fire', 'lightning', 'meteor']) {
    const game = aim(m), hp = () => game.world.query({ kind: 'building' }).filter((b) => b.owner === 'rival').reduce((n, b) => n + b.hp, 0), before = hp();
    let landed = 0, caught = 0;
    game.events.on('miracle-cast', () => landed++); game.events.on('miracle-caught', () => caught++);
    check(S(game).pose === 'cup' && S(game).dome === 1, `${m}: it holds its dome there before anything falls (${S(game).pose})`);
    const paid = game.state.power;
    drop(game);
    check(caught === 1 && landed === 0, `${m} is caught`);
    run(game, 2.2);
    const back = game.state.power - paid + MIRACLES.costs[m];
    check(back >= Math.round(MIRACLES.costs[m] * RIVAL.guard.refund) && back < MIRACLES.costs[m] * 0.6, `${m}: ${back.toFixed(0)} of its ${MIRACLES.costs[m]} worship comes back`);
    check(m !== 'meteor' || game.systems.miracles.show.ground.tiles.size > 0, 'the ground keeps the mark');
    run(game, 6);
    check(hp() >= before - 1e-6 && S(game).spent > 10 && S(game).pose === 'droop', `${m}: nothing is harmed, and it is worn out (${S(game).spent.toFixed(0)} s)`);
    check(game.state.belief > 0 && game.state.belief < 0.02, `${m}: they saw a little of it (${(game.state.belief * 100).toFixed(1)}%)`);
    game.state.power = 70;
    game.systems.hand.takeOrb(m); run(game, HOLD); drop(game);
    check(landed === 1, `${m}: the next one gets through`);
  }
  // no hero at first
  for (const [m, dares] of [['rain', true], ['heal', true], ['fire', true], ['lightning', false], ['bounty', false], ['meteor', false]]) {
    const game = aim(m, { caught: 0 });
    check(dares ? S(game).pose === 'cup' : S(game).pose === 'shy' && S(game).dome === 0, `${m}: before its first catch it ${dares ? 'dares' : 'hides from'} that (${S(game).pose})`);
    if (m !== 'rain') continue;
    drop(game);
    run(game, 10, () => S(game).spent > 0);
    check(S(game).spent > RIVAL.guard.recover[1], `and its first catch wears it out longest (${S(game).spent.toFixed(0)} s)`);
  }
  const casts = (game) => { const n = { landed: 0, caught: 0 }; game.events.on('miracle-cast', () => n.landed++); game.events.on('miracle-caught', () => n.caught++); return n; };
  const feint = aim('fire'), f = casts(feint);
  move(feint, 7, 0); run(feint, 0.12); drop(feint);
  check(f.landed === 1 && f.caught === 0, 'a feint: it guards one place and the other burns');
  const slow = aim('fire'), g = casts(slow);
  move(slow, 7, 0, 10); run(slow, 2); drop(slow);
  check(g.caught === 1, 'too slow, and it is there first');
  const wait = aim('fire', { secs: RIVAL.guard.holds + 1.6 }), w = casts(wait);
  check(S(wait).spent > 5, 'it cannot hold the dome for ever');
  drop(wait);
  check(w.landed === 1, 'and then nothing is in the way');
  const might = aim('fire', { power: 100 }), k = casts(might);
  might.state.power = might.state.powerCap ?? 100;
  drop(might);
  check(k.landed === 1 && S(might).mode === 'stun', `a mighty one goes through and takes it along (${S(might).mode})`);
  const first = aim('fire', { wary: false }), o = casts(first);
  drop(first);
  check(o.landed === 1 && S(first).wary, 'the very first takes it by surprise');
  const away = newGame();
  run(away, 20); R(away).visit('cloud'); run(away, 40, () => S(away).mode === 'prank');
  away.systems.miracles.cast('fire', away.world.sites.rival.x, away.world.sites.rival.y, { free: true });
  run(away, 1);
  check(S(away).mode === 'leave' && S(away).loot === null, 'struck at home while it is out, it drops everything and runs back');
}

// ---- its answers
{
  /** A game at 40% in which nothing else moves belief, with that answer under way. */
  function answer(kind, belief = 0.4) {
    const game = newGame({ seed: 5 });
    run(game, 30);
    game.systems.alignment.tuning.splendourPull = 0;
    game.systems.village.sim.setDay(0.6);
    game.state.belief = belief;
    run(game, 1);
    S(game).next = 999;
    check(R(game).answerWith(kind), `${kind}: it sets about it`);
    return game;
  }
  const storm = answer('storm');
  check(run(storm, 10, () => S(storm).storm), 'it brews a storm and lets it go');
  const from = Math.hypot(S(storm).storm.x - storm.world.sites.rival.x, S(storm).storm.y - storm.world.sites.rival.y);
  const seenAt = (game, x, y, far) => { const f = R(game).focus(); return !!f && Math.hypot(f.x - x, f.y - y) < far; };
  check(from < 6 && seenAt(storm, S(storm).storm.x, S(storm).storm.y, 0.5), 'which starts from its village, with the marker on the storm');
  check(run(storm, 40, () => S(storm).storm.phase === 'rage'), 'and drifts to the town');
  run(storm, 20, () => !S(storm).storm);
  check(Math.abs(storm.state.belief - (0.4 - RIVAL.answer.costs.storm)) < 1e-9 && storm.world.query({ kind: 'building' }).every((b) => b.owner !== 'player' || b.hp > 0.7), `left alone it costs a few hearts and tiles, no more (${storm.state.belief.toFixed(3)})`);
  const edge = answer('storm', 0.51);
  run(edge, 60, () => S(edge).storm); run(edge, 60, () => !S(edge).storm);
  check(Math.abs(edge.state.belief - 0.5) < 1e-9, `never past the last quarter reached (${edge.state.belief})`);
  const blown = answer('storm');
  run(blown, 10, () => S(blown).storm); run(blown, 6);
  for (let i = 0; i < 8 && S(blown).storm; i++) {
    const q = S(blown).storm, z = blown.world.heightAt(q.x, q.y);
    blown.camera.centerOn(q.x, q.y, z);
    const v = blown.camera.worldToView(q.x, q.y, z + 8), s = blown.input.synth;
    s.move(Math.round(v.sx - 90), Math.round(v.sy)); run(blown, 0.6);
    for (let n = 1; n <= 4; n++) { s.move(Math.round(v.sx - 90 + 45 * n), Math.round(v.sy)); run(blown, 1 / 30); }
  }
  check(!S(blown).storm && blown.state.belief > 0.4, 'the hand can blow it apart, and that pays');
  const rained = answer('storm');
  run(rained, 10, () => S(rained).storm); run(rained, 3);
  rained.systems.miracles.cast('rain', S(rained).storm.x, S(rained).storm.y, { free: true });
  run(rained, 0.2);
  check(!S(rained).storm, 'and any miracle ends it');

  const lured = answer('basket');
  check(run(lured, 60, () => S(lured).leavers), 'a hamper wins some neighbours over');
  const last = S(lured).leavers.ids.map((id) => lured.world.get(id));
  check(last.some((v) => seenAt(lured, v.x, v.y, 0.5)), 'the marker is on one of the walkers');
  const n = S(lured).leavers.ids.length, people = folk(lured, 'player').length;
  check(n >= 1 && n <= 3, `${n} of them`);
  check(run(lured, 150, () => !S(lured).leavers), 'they walk there');
  check(folk(lured, 'player').length >= people - n && lured.state.belief < 0.4 && lured.state.belief >= 0.4 - 3 * RIVAL.answer.costs.each - 1e-9, `and take a few hearts along (${lured.state.belief.toFixed(3)})`);
  const kept = answer('basket');
  run(kept, 60, () => S(kept).leavers); run(kept, 8);
  for (const id of [...S(kept).leavers.ids]) kept.world.get(id).held = true;
  run(kept, 0.2);
  check(!S(kept).leavers && kept.state.belief >= 0.4, 'picked up on the way, they stay');
  const better = answer('basket');
  run(better, 60, () => S(better).leavers); run(better, 5);
  const h = better.world.sites.village;
  better.systems.miracles.cast('bounty', h.x, h.y, { free: true });
  run(better, 0.2);
  check(!S(better).leavers, 'and so they do for a better present');
  const taken = answer('basket');
  run(taken, 60, () => S(taken).basket !== null);
  taken.world.get(S(taken).basket).held = true;
  run(taken, 0.2);
  check(S(taken).mode === 'shy' && !S(taken).leavers, 'take the hamper away and nobody goes');

  for (const how of ['careful', 'slack', 'mad', 'dropped']) {
    const won = how === 'careful';
    const dare = answer('dare');
    run(dare, 60, () => S(dare).rope !== null);
    check(seenAt(dare, S(dare).x, S(dare).y, 4) && seenAt(dare, dare.world.get(S(dare).rope).x, dare.world.get(S(dare).rope).y, 4), 'the marker is on the rope between them');
    const p = S(dare).prank, e = dare.world.get(S(dare).rope), hand = dare.systems.hand.state;
    e.held = true; hand.held = [e.id];
    dare.systems.hand.update = () => {};
    const before = dare.state.belief;
    let strain = 0, least = 0, t = 0;
    for (; t < 1800 && S(dare).prank?.id === 'dare' && p.phase !== 2; t++) {
      strain = Math.max(strain, p.strain); least = Math.min(least, p.f);
      const end = dare.world.get(S(dare).rope);
      if (end && !end.held && how !== 'dropped') { end.held = true; hand.held = [end.id]; }
      if (end && how === 'dropped' && t === 60) { end.held = false; hand.held = []; }
      const pull = how === 'slack' ? 4.6 : how === 'mad' || !p.heave ? 11 : 7;
      if (end?.held) dare.world.move(end, S(dare).x + p.dx * pull, S(dare).y + p.dy * pull, end.z);
      run(dare, 1 / 30);
    }
    if (won) {
      check(S(dare).mode === 'stun' && dare.state.belief > before && t < 600, `a tug of war: ease off when it heaves, pull when it rests, and it is won in ${(t / 30).toFixed(0)} s (strain ${strain.toFixed(2)})`);
      check(run(dare, 4, () => S(dare).wet > 0), 'and into the water it goes');
      check(dare.seen.some((q) => q.type === 'rival-great' && q.what === 'dare'), 'and that is announced');
    } else {
      check(p.phase === 2 && dare.state.belief === before, `${how}: it wins, and first it bows (after ${(t / 30).toFixed(0)} s)`);
      if (how === 'mad') check(p.snaps === 2 && strain > 0.9, `pulled like mad the rope frays and breaks (${p.snaps} times)`);
      run(dare, 1);
      check(dare.state.belief < before && S(dare).pose === 'kneel', `${how}: that costs a few hearts (${dare.state.belief.toFixed(3)})`);
    }
  }
  // it does answer by itself, in time
  const hit = newGame({ seed: 5 });
  run(hit, 30);
  hit.systems.miracles.cast('meteor', hit.world.sites.rival.x, hit.world.sites.rival.y, { free: true });
  const t0 = hit.clock.time;
  check(run(hit, 80, () => count(hit, 'rival-come') > 0) && hit.clock.time - t0 > 15, `struck, it answers after ${(hit.clock.time - t0).toFixed(0)} s (${hit.seen.find((e) => e.type === 'rival-come')?.prank})`);
}

// ---- its two great moves
{
  /** A game at `belief` in which nothing else moves it, with the great move `what` under way. */
  function great(what, belief, opts = {}) {
    const game = newGame({ seed: 5, ...opts });
    run(game, 30);
    game.systems.alignment.tuning.splendourPull = 0;
    game.systems.village.sim.setDay(0.6);
    game.state.belief = belief;
    check(R(game).answerWith(what), `${what}: it sets about it`);
    return game;
  }
  const told = (game, what, how) => game.seen.some((q) => q.type === 'rival-great' && q.what === what && q.how === how);
  const temple = (game) => game.systems.village.sim.village('player').temple;
  const stolen = (opts) => { const game = great('flame', 0.52, opts); check(run(game, 60, () => S(game).mode === 'leave'), 'it takes the fire off the temple'); return game; };
  const hold = (game, e) => { game.systems.hand.update = () => {}; e.held = true; game.systems.hand.state.held = [e.id]; game.events.emit('grab', { entityId: e.id, kind: e.kind }); };

  // by itself, once each, in time
  const due = newGame({ seed: 5 });
  run(due, 30);
  due.systems.alignment.tuning.splendourPull = 0;
  due.state.belief = 0.51;
  due.state.tales.open = [{ id: 'x', on: true }];
  run(due, 40);
  check(!told(due, 'flame', 'begins'), 'not while a tale is played');
  due.state.tales.open = [];
  check(run(due, 40, () => told(due, 'flame', 'begins')), 'past half it comes for the fire');
  run(due, 240, () => S(due).mode === 'home' && !S(due).out);
  due.state.belief = 0.81;
  check(run(due, 150, () => told(due, 'big', 'begins')), 'past four fifths it blows itself up');
  run(due, 400);
  check(due.seen.filter((q) => q.type === 'rival-great' && q.how === 'begins').length === 2, 'and each comes once');

  const lost = stolen(), p0 = lost.state.power = 10;
  check(R(lost).flameless, 'the temple is dark');
  const t0 = lost.clock.time;
  check(run(lost, 70, () => told(lost, 'flame', 'lost')) && lost.clock.time - t0 > 20, `nobody stops it: home after ${(lost.clock.time - t0).toFixed(0)} s`);
  check(lost.state.power === p0, 'and no prayer is heard meanwhile');
  check(Math.abs(lost.state.belief - (0.52 - RIVAL.great.flame.costs)) < 1e-9, `that costs ${((0.52 - lost.state.belief) * 100).toFixed(1)} points, past the quarter`);
  check(run(lost, RIVAL.great.flame.theirs + 5, () => !R(lost).flameless), 'they light a new fire in the end');
  run(lost, 20);
  check(lost.state.power > p0, 'and are heard again');

  const flicked = stolen(), flicks = [];
  for (let i = 0; i < 8 && S(flicked).loot !== null; i++) { sweep(flicked, true); flicks.push(S(flicked).mode); run(flicked, 0.8); }
  check(flicks.length === RIVAL.great.flame.grip && S(flicked).loot === null, `${flicks.length} flicks make it drop the bowl`);
  check(run(flicked, 60, () => told(flicked, 'flame', 'won')) && flicked.state.belief > 0.52, `the fire finds its way home, and that pays (${flicked.state.belief.toFixed(3)})`);
  check(!R(flicked).flameless && !flicked.world.query({ kind: 'relic' }).length, 'the temple burns and the bowl is gone');

  const pulled = stolen(), bowl = pulled.world.get(S(pulled).loot);
  hold(pulled, bowl);
  check(S(pulled).mode === 'tug' && run(pulled, 4, () => S(pulled).mode === 'stun'), 'held on to, it comes out of its fist');
  pulled.world.move(bowl, temple(pulled).x + 1.5, temple(pulled).y + 1.5, bowl.z);
  run(pulled, 0.2);
  check(told(pulled, 'flame', 'won') && !pulled.systems.hand.state.held.length && pulled.state.belief >= 0.52 + RIVAL.great.flame.byHand, `and put back by hand it pays more (${pulled.state.belief.toFixed(3)})`);

  const rained = stolen();
  for (let i = 0; i < 2; i++) { rained.systems.miracles.cast('rain', S(rained).x, S(rained).y, { free: true }); run(rained, 1); }
  check(S(rained).loot === null, 'two showers do it too');
  const raid = stolen();
  run(raid, 70, () => told(raid, 'flame', 'lost'));
  const back = raid.world.get(S(raid).flame.id), low = raid.state.belief;
  hold(raid, back); run(raid, 0.1);
  raid.world.move(back, temple(raid).x + 1.5, temple(raid).y + 1.5, back.z); run(raid, 0.2);
  check(raid.state.belief > low && !R(raid).flameless, 'fetched from their village it still pays');
  const sent = stolen({ giant: true }), g = sent.systems.creature.entity;
  sent.world.move(g, S(sent).x + 1, S(sent).y + 1, g.z);
  run(sent, 0.3);
  check(S(sent).loot !== null, 'the giant only looks on');
  sent.events.emit('tether', { creatureId: g.id, x: S(sent).x, y: S(sent).y });
  sent.world.move(g, S(sent).x + 1, S(sent).y + 1, g.z);
  check(run(sent, 3, () => S(sent).loot === null), 'until the player sends it');

  const big = great('big', 0.82);
  check(run(big, 60, () => S(big).big?.phase === 'loom'), 'it floats over');
  run(big, 60, () => told(big, 'big', 'lost'));
  const cost = 0.82 - big.state.belief;
  check(cost > 0.06 && cost < 0.1, `left alone its bounces cost ${(cost * 100).toFixed(1)} points`);
  check(run(big, 90, () => atHome(big)) && !big.world.query({ kind: 'relic' }).length, 'then it goes home, and nothing is left of it');
  check(!big.seen.some((q) => q.type === 'villager-died') && big.world.query({ kind: 'building' }).every((b) => b.owner !== 'player' || b.hp > 0.7), 'nobody and nothing is hurt');
  big.systems.alignment.impress(0.5);
  check(big.state.won, 'and the village can still be won');

  /** The pointer goes through the balloon. */
  const flick = (game) => { const s = S(game), z = s.z; game.camera.centerOn(s.x, s.y, z); const v = game.camera.worldToView(s.x, s.y, z), y = Math.round(v.sy - 14 - s.big.size * 50), i = game.input.synth; i.move(Math.round(v.sx - 90), y); run(game, 0.5); for (let n = 1; n <= 4; n++) { i.move(Math.round(v.sx - 90 + 45 * n), y); run(game, 1 / 30); } };
  const popped = great('big', 0.82);
  run(popped, 60, () => S(popped).big?.phase === 'drift'); run(popped, 5);
  let n = 0;
  for (; n < 25 && S(popped).big?.phase !== 'pop' && S(popped).big; n++) flick(popped);
  check(told(popped, 'big', 'won') && n >= 6 && n <= 14, `${n} flicks let its air out`);
  check(popped.state.belief > 0.88 && run(popped, 10, () => S(popped).wet > 0), `off it goes into the water, and belief jumps (${popped.state.belief.toFixed(3)})`);
  const struck = great('big', 0.82);
  run(struck, 60, () => S(struck).big?.phase === 'drift'); run(struck, 3);
  for (let i = 0; i < 3; i++) { struck.systems.miracles.cast('heal', S(struck).x, S(struck).y, { free: true }); run(struck, 1); }
  check(told(struck, 'big', 'won'), 'three miracles do it');
  const cork = great('big', 0.82);
  run(cork, 60, () => S(cork).big?.phase === 'drift'); run(cork, 3);
  const air = S(cork).big.hp, c = cork.world.get(S(cork).big.cord);
  hold(cork, c);
  for (let i = 0; i < 200 && S(cork).big?.hp === air; i++) { cork.world.move(c, S(cork).x + 6, S(cork).y, c.z); run(cork, 1 / 30); }
  check(S(cork).big.hp <= air - RIVAL.great.big.stopper + 1, `a long pull on its cord takes the stopper out (${S(cork).big.hp.toFixed(1)} of ${air})`);
}

// ---- saved in the middle of anything
for (const id of ['tempt', 'frogs', 'dark', 'basket', 'dare', 'storm', 'flame', 'big']) {
  const a = id === 'storm' || id === 'big' ? newGame() : prank(id);
  if (id === 'big') { run(a, 20); R(a).answerWith('big'); run(a, 25); }
  if (id === 'flame') run(a, 12);
  if (id === 'storm') { run(a, 20); R(a).answerWith('storm'); run(a, 9); }
  run(a, id === 'tempt' ? 14 : id === 'basket' ? 20 : 3);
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
  S(game).great = { flame: 1, big: 1, in: 0 }; S(game).tamed = true; // its great moves are behind it
  let gifts = 0;
  for (let i = 0; i < 6; i++) { run(game, 90, () => atHome(game)); S(game).answer = null; S(game).next = 0; S(game).visits = 5; S(game).greeted = true; run(game, 3); if (S(game).prank?.id === 'gift') gifts++; }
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
  check(run(game, 120, () => S(game).mode === 'come') && S(game).wary, 'and up to its tricks again, and on its guard');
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
