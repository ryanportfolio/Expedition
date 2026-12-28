// Guide check: node only, no browser. Checks the two advisors (src/guide/): the text rules on every
// line, the order of the first steps against the real island, village, miracles and hand rules,
// steps already taken staying unspoken, the minimum time a line stays, done and dismissed lines not
// coming straight back, urgent lines cutting in, the later lines appearing from live state, hints
// off, that a guided game runs exactly like an unguided one (game.rng untouched), and no throw on a
// bare game, missing systems or a map without a rival. Exits 1 and prints each failing check.
//
//   node scripts/check-guide.mjs
import { createGame } from '../src/game.js';
import { buildIsland } from '../src/world/island.js';
import { createGuide } from '../src/guide/guide.js';
import { ADVICE, URGENT } from '../src/guide/advice.js';
import { VILLAGE } from '../src/village/config.js';

const fails = [];
let passes = 0;
function check(cond, msg) {
  if (cond) passes++;
  else { fails.push(msg); console.log(`FAIL ${msg}`); }
  return !!cond;
}
const DT = 1 / 30;

/** A real island with villages and miracles; the giant only when asked. */
function newGame({ seed = 1, giant = false, rival = true } = {}) {
  const game = createGame({ seed });
  game.display.setDevice(1920, 1080, 1);
  game.world.loadMap(buildIsland());
  game.systems.village.setup();
  if (giant) game.systems.creature.setup();
  if (!rival) delete game.world.sites.rival;
  const t = game.world.sites.temple;
  game.camera.edgePan = false;
  game.camera.centerOn(t.x, t.y, game.world.heightAt(t.x, t.y));
  game.tick(DT);
  return game;
}
/** Runs only the guide, so the game stays as the test set it. */
const think = (guide, seconds) => { const n = Math.round(seconds / DT); for (let i = 0; i < n; i++) guide.update(DT); };
const ids = (guide) => { const c = guide.current(); return { lamb: c.lamb?.id ?? null, crow: c.crow?.id ?? null }; };
const said = (guide) => JSON.stringify(ids(guide));
const own = (game, kind, owner = 'player') => game.world.query({ kind }).filter((e) => e.owner === owner);
const building = (game, type) => own(game, 'building').find((b) => b.type === type);
const pick = (game, v) => { v.held = true; game.events.emit('grab', { entityId: v.id, kind: 'villager', x: v.x, y: v.y, z: v.z }); };
function put(game, v, x, y, thrown = false) {
  v.held = false;
  game.world.move(v, x, y, game.world.heightAt(x, y));
  const p = { entityId: v.id, kind: 'villager', x, y, z: v.z, thrown };
  game.events.emit('release', { ...p, vx: 0, vy: 0, vz: 0, shaken: false });
  game.events.emit('landed', { ...p, speed: 1, water: false });
}
function pray(game) {
  const v = own(game, 'villager')[0], t = building(game, 'temple');
  pick(game, v);
  put(game, v, t.x, t.y + 1);
}
/** Takes every first step and leaves the village fed and stocked, so a test sees only the trouble it makes. */
function settle(game) {
  pray(game);
  const r = game.systems.alignment.ring();
  game.systems.miracles.cast('rain', r.x, r.y, { free: true });
  game.clock.run(40, game.tick); // it counts once the first drops fall
  game.events.emit('building-placed', { kind: 'house', owner: 'player' });
  game.events.emit('stroke', {});
  game.state.power = 50;
  Object.assign(building(game, 'store'), { grain: 3000, wood: 2000 });
}

// ---------------------------------------------------------------- 1. every line
{
  const ruleBreaks = (text) => [
    [text.length > 0 && text.length <= 40, `40 characters at most (${text.length})`],
    [/^[A-Za-z0-9 .,'!?:/-]+$/.test(text), 'plain characters only'],
    [/^[A-Z]/.test(text) && /[.!?]$/.test(text) && !/undefined|NaN|null/.test(text), 'a whole sentence'],
    [!/\b(HUD|meter|belief|alignment|creature|mana|blood|gore|kill|rival)\b/i.test(text), 'the words the panels use'],
    // The giant never harms the player's own village, so no line may say or hint that it does.
    [!/giant/i.test(text) || !/\b(hurt|harm|broke|break|smash|wreck|eat|ate|attack|crush|destroy|throw|threw)\w*/i.test(text), 'the giant harms nothing of yours'],
  ].filter(([ok]) => !ok).map(([, why]) => why);
  for (const bad of ['', 'x', `A${'a'.repeat(40)}.`, 'A dash \u2014 here.', 'Watch the meter.', 'The giant broke your house!', 'A bored giant breaks things.'])
    check(ruleBreaks(bad).length > 0, `the text rules reject: ${bad}`);

  const seen = new Set();
  for (const e of ADVICE) {
    check(!seen.has(e.id) && e.id.startsWith(`${e.who}-`) && ['lamb', 'crow'].includes(e.who), `${e.id}: one id, named after its advisor`);
    seen.add(e.id);
    check(Number.isFinite(e.priority) && ['when', 'done', 'point'].every((k) => typeof e[k] === 'function'), `${e.id}: has a priority, when, done and point`);
    // every wording a line can take, at the longest values the game can put in it
    const texts = new Set();
    for (const wonHow of ['impress', 'scare']) for (const miracle of ['rain', 'lightning']) {
      const s = { wonHow, fizzle: { miracle, cost: 100, had: 99 }, home: { fullOf: 'grain' }, costs: { rain: 100, fire: 100 } };
      texts.add(typeof e.text === 'function' ? e.text(s) : e.text);
    }
    for (const text of texts) { const why = ruleBreaks(text); check(!why.length, `${e.id}: ${why.join(', ')}: ${text}`); }
  }
}

// ---------------------------------------------------------------- 2. the first steps, in order
{
  const game = newGame();
  const guide = createGuide(game);
  check(guide.current().lamb === null && guide.current().crow === null, 'silent before the first tick');
  game.state.power = 0;
  think(guide, 1.1);
  check(said(guide) === '{"lamb":"lamb-lift","crow":"crow-lift"}', `first: lift a villager (${said(guide)})`);
  const v = game.world.get(guide.current().lamb?.point?.entityId);
  check(v?.kind === 'villager' && v.owner === 'player', 'the first arrow is over a villager of yours');
  think(guide, 120);
  check(ids(guide).lamb === 'lamb-lift', 'a first step waits as long as the player likes');

  pick(game, v);
  think(guide, 0.1);
  check(said(guide) === '{"lamb":"lamb-pray","crow":"crow-pray"}', `then: the temple, at once (${said(guide)})`);
  const t = building(game, 'temple');
  check(guide.current().lamb?.point?.entityId === t.id, 'the arrow is over the temple');
  put(game, v, t.x, t.y + 1, true);
  think(guide, 1.1);
  check(!v.byHand && ids(guide).lamb === 'lamb-pray', 'a villager thrown at the temple does not pray, and the line stays');
  pick(game, v);
  put(game, v, t.x, t.y + 1);
  check(v.job === 'worshipper' && v.byHand, 'a villager set down at the temple becomes a worshipper');
  think(guide, 0.1);
  check(said(guide) === '{"lamb":"lamb-wait","crow":"crow-wait"}', `no worship yet: wait for it (${said(guide)})`);

  const costs = game.systems.miracles.costs();
  const overOrb = (who) => game.world.get(guide.current()[who]?.point?.entityId)?.miracle;
  game.state.power = costs.rain;
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-orb' && game.world.get(guide.current().lamb?.point?.entityId)?.type === 'field', `worship for rain: drag it onto the field the arrow is over (${said(guide)})`);
  game.state.power = costs.fire;
  think(guide, 1.1);
  check(ids(guide).crow === 'crow-orb' && overOrb('crow') === 'fire', `worship for fire: the fire orb (${said(guide)})`);

  const f = building(game, 'field'), r = game.world.sites.rival;
  game.systems.miracles.cast('rain', f.x, f.y);
  think(guide, 0.1);
  check(said(guide) === '{"lamb":"lamb-build","crow":"crow-build"}', `then: give them what they want (${said(guide)})`);
  game.events.emit('building-placed', { kind: 'house', owner: 'rival' });
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-build', 'a plan of the other village is not the player\'s');
  game.events.emit('building-placed', { kind: 'house', owner: 'player' });
  think(guide, 0.1);
  check(said(guide) === '{"lamb":"lamb-visit","crow":"crow-visit"}', `then: go and see the other village (${said(guide)})`);
  const at = guide.current().lamb?.point;
  check(at && Math.hypot(at.x - r.x, at.y - r.y) < 1 && Number.isFinite(at.z), 'the arrow is at the other village');

  game.camera.centerOn(r.x, r.y, game.world.heightAt(r.x, r.y));
  game.state.power = 0;
  think(guide, 1.1);
  check(said(guide) === '{"lamb":null,"crow":"crow-act-throw"}', `there with no worship: the crow has a free idea, the lamb said wait already (${said(guide)})`);
  check(game.world.get(guide.current().crow?.point?.entityId)?.owner === 'rival', 'the crow points at one of theirs');
  game.state.power = 100;
  think(guide, 7);
  check(said(guide) === '{"lamb":"lamb-act","crow":"crow-act-fire"}', `there with worship: a miracle (${said(guide)})`);
  const before = game.state.belief;
  game.systems.miracles.cast('rain', r.x, r.y);
  game.clock.run(40, game.tick); // it counts once the first drops fall
  check(game.state.belief > before, 'rain on their village does win belief, as the line says');
  think(guide, 0.1);
  check(!/act|visit|orb|pray|lift|wait/.test(said(guide)), `the first steps are over (${said(guide)})`);
}
{ // steps taken early are never spoken
  const game = newGame(), guide = createGuide(game), heard = new Set(), r = game.world.sites.rival;
  const listen = (s) => { for (let i = 0; i < s * 30; i++) { guide.update(DT); for (const id of Object.values(ids(guide))) heard.add(id); } };
  pray(game);
  game.camera.centerOn(r.x, r.y, game.world.heightAt(r.x, r.y));
  game.state.power = 100;
  listen(3);
  game.systems.miracles.cast('fire', r.x, r.y);
  listen(3);
  check(heard.has('lamb-orb'), 'the one step left is spoken');
  for (const id of heard) check(!/lift|pray|visit|act/.test(id), `${id}: already done, never heard`);
}
{ // the village runs behind the title: the first step starts at play
  const game = newGame(), guide = createGuide(game);
  pray(game);
  game.events.emit('miracle-cast', { miracle: 'rain', x: 1, y: 1 });
  for (const v of own(game, 'villager')) v.byHand = false;
  game.events.emit('game-start', {});
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-lift', `play starts at the first step whatever happened before (${said(guide)})`);
}

// ---------------------------------------------------------------- 3. hold, done, dismissed
{
  const game = newGame(), guide = createGuide(game);
  settle(game);
  think(guide, 8);
  check(said(guide) === '{"lamb":null,"crow":null}', `nothing wrong, nothing said (${said(guide)})`);

  const h = building(game, 'house'), stats = () => game.systems.village.stats().player;
  while (stats().population < stats().cap - 1) game.world.spawn('villager', { x: h.x, y: h.y, owner: 'player', hp: 1, job: 'idle', grabbable: true, byHand: false });
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-beds-few', `one bed left (${said(guide)})`);
  building(game, 'store').grain = 0;
  think(guide, 3);
  check(ids(guide).lamb === 'lamb-beds-few', 'a line stays about 6 seconds even when a better one waits');
  think(guide, 4);
  check(said(guide) === '{"lamb":"lamb-grain","crow":"crow-grain"}', `then the more important line takes over (${said(guide)})`);

  const f = building(game, 'field'), v = own(game, 'villager').find((o) => !o.byHand);
  pick(game, v);
  put(game, v, f.x, f.y);
  check(v.job === 'farmer' && v.byHand, 'a villager set down on a field becomes a farmer, as the line says');
  think(guide, 0.1);
  check(ids(guide).lamb !== 'lamb-grain', 'a line leaves as soon as its aim is done');
  v.byHand = false; // the reason is back at once
  think(guide, 30);
  check(ids(guide).lamb !== 'lamb-grain', 'a done line does not come straight back');

  guide.dismiss('crow');
  check(ids(guide).crow === null, 'dismissed: gone at once');
  think(guide, 200);
  check(ids(guide).crow !== 'crow-grain', 'and it stays away while nothing has changed');
}
{ // dismissing a first step: quiet until the next one, which is news
  const game = newGame(), guide = createGuide(game);
  think(guide, 1.1);
  guide.dismiss('lamb');
  think(guide, 200);
  check(said(guide) === '{"lamb":null,"crow":"crow-lift"}', `a dismissed step stays away, the other advisor goes on (${said(guide)})`);
  pick(game, own(game, 'villager')[0]);
  think(guide, 0.1);
  check(ids(guide).lamb === 'lamb-pray', 'the next step is something new to say');
  guide.dismiss('nobody');
  guide.dismiss();
  check(ids(guide).lamb === 'lamb-pray', 'dismissing nobody changes nothing');
}

// ---------------------------------------------------------------- 4. urgent lines
{
  const game = newGame(), guide = createGuide(game);
  think(guide, 1.1);
  const cost = String(game.systems.miracles.costs().lightning);
  const fail = () => { game.state.power = 12.6; game.systems.miracles.cast('lightning', 10, 10); think(guide, 0.1); };
  fail();
  const { lamb, crow } = guide.current();
  check(lamb?.id === 'lamb-fizzle' && lamb.text.includes(cost), `a failed miracle cuts in: what it takes (${lamb?.text})`);
  check(!crow || !crow.text.includes('costs'), 'the crow does not repeat it');
  game.state.power = 100;
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-lift', 'with enough worship the line leaves and the step returns');
  fail();
  check(ids(guide).lamb === 'lamb-fizzle', 'a second failure is news');
  guide.dismiss('lamb');
  fail();
  think(guide, 3);
  check(ids(guide).lamb !== 'lamb-fizzle', 'a dismissed urgent line rests even when it happens again');
  Object.assign(game.state, { belief: 1, won: true, wonHow: 'impress' });
  game.events.emit('village-converted', { village: 'rival', how: 'impress' });
  think(guide, 0.1);
  check(said(guide) === '{"lamb":"lamb-won","crow":"crow-won"}', `the win takes the stage from an urgent line (${said(guide)})`);
  fail();
  think(guide, 5);
  check(said(guide) === '{"lamb":"lamb-won","crow":"crow-won"}', 'and keeps it for its first 10 seconds');
  check(ADVICE.every((e) => e.priority < URGENT || !e.sticky), 'no urgent line stays for good');
}

// ---------------------------------------------------------------- 5. later lines, from live state
/** A settled game with one thing changed; returns every line heard in the next `secs` seconds. */
function heardAfter(change, { secs = 20, each = null, giant = false } = {}) {
  const game = newGame({ giant }), guide = createGuide(game), heard = new Set();
  settle(game);
  think(guide, 1.1);
  change(game);
  for (let i = 0; i < secs * 30; i++) {
    each?.(game, i / 30);
    guide.update(DT);
    for (const l of Object.values(guide.current())) if (l) heard.add(l.id);
  }
  return heard;
}
{
  const giantDid = (g, weight, target) => g.events.emit('act', { actor: 'creature', verb: 'x', target, weight, x: 1, y: 1 });
  const need = (name) => [(g) => { g.systems.creature.brain.needs[name] = 0.9; }, { giant: true }];
  const cases = [
    ['nothing wrong', [], () => {}],
    ['homes full', ['lamb-beds-full', 'crow-beds-full'], (g) => { for (const h of own(g, 'building').filter((b) => b.type === 'house').slice(1)) h.hp = 0; }],
    ['no field', ['lamb-no-field', 'crow-grain'], (g) => { building(g, 'store').grain = 0; for (const f of own(g, 'building').filter((b) => b.type === 'field')) f.hp = 0; }],
    ['store nearly full', ['lamb-store', 'crow-store'], (g) => { building(g, 'store').wood = VILLAGE.storeCap; }],
    ['a plan short of wood', ['lamb-wood', 'crow-wood'], (g) => {
      building(g, 'store').wood = 0;
      const t = building(g, 'temple');
      for (let d = 2; d < 10; d++) for (let a = 0; a < 40; a++) if (g.systems.village.placeBlueprint('house', Math.round(t.x + d * Math.cos(a)), Math.round(t.y + d * Math.sin(a))) !== null) return;
      check(false, 'found a spot for a house');
    }],
    ['no one praying', ['lamb-no-prayer'], (g) => { g.state.power = 0; for (const v of own(g, 'villager')) Object.assign(v, { job: 'idle', byHand: false }); }],
    ['nearly won', ['lamb-almost', 'crow-almost'], (g) => { g.state.belief = 0.9; }],
    ['won', ['lamb-won', 'crow-won'], (g) => Object.assign(g.state, { belief: 1, won: true, wonHow: 'scare' })],
    ['hungry giant', ['crow-giant-hungry'], ...need('hunger')],
    ['bored giant', ['lamb-giant-bored', 'crow-giant-bored'], ...need('boredom')],
    ['tired giant', ['lamb-giant-tired', 'crow-giant-tired'], ...need('fatigue')],
    ['a good deed', ['lamb-giant-kind'], (g) => giantDid(g, 0.6, 'wood'), { giant: true }],
    ['a rough deed', [], (g) => { giantDid(g, -1, 'villager'); giantDid(g, -0.8, 'building'); }, { giant: true }],
    ['their village forgetting', ['lamb-slip', 'crow-slip'], () => {}, { each: (g, s) => { g.state.belief = 0.4 - 0.002 * s; }, secs: 30 }],
  ];
  for (const [name, want, change, opts] of cases) {
    const heard = heardAfter(change, opts);
    check(want.length === heard.size && want.every((id) => heard.has(id)), `${name}: hears ${want.join(', ') || 'nothing'} (heard ${[...heard].join(', ') || 'nothing'})`);
  }
}

// ---------------------------------------------------------------- 6. hints off
{
  const game = newGame();
  game.settings = { hints: true };
  const guide = createGuide(game);
  think(guide, 1.1);
  check(guide.current().lamb !== null, 'hints on: a line');
  game.settings.hints = false;
  check(said(guide) === '{"lamb":null,"crow":null}', 'hints off: both silent at once');
  pick(game, own(game, 'villager')[0]);
  think(guide, 5);
  game.settings.hints = true;
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-pray', 'a step taken with hints off still counts');
}

// ---------------------------------------------------------------- 7. the guide changes nothing
function session(guided) {
  const game = newGame({ seed: 7, giant: true });
  // The interface holds a guide of its own; the one tested here is run by hand on top.
  const guide = guided ? createGuide(game) : null, lines = [];
  for (let i = 0; i < 60 / DT; i++) {
    game.tick(DT);
    if (i === 600) pray(game);
    if (!guide) continue;
    guide.update(DT);
    const l = JSON.stringify(guide.current());
    if (l !== lines.at(-1)) lines.push(l);
  }
  return { world: game.world.query({}).map((e) => `${e.id},${e.x},${e.y},${e.hp},${e.job}`).join(';'), next: game.rng.next(), lines };
}
{
  const a = session(true), b = session(true), plain = session(false);
  check(a.lines.length >= 2 && a.lines.join() === b.lines.join(), `the same seed gives the same advice (${a.lines.length} and ${b.lines.length} changes: ${a.lines.find((l, i) => l !== b.lines[i]) ?? a.lines.join(' | ')})`);
  check(a.world === plain.world && a.next === plain.next, 'a guided game runs exactly like an unguided one');
}

// ---------------------------------------------------------------- 8. nothing to go on
{
  const runs = (name, make, silent) => {
    try {
      const guide = createGuide(make());
      think(guide, 10);
      if (silent) check(said(guide) === '{"lamb":null,"crow":null}', `${name}: silent (${said(guide)})`);
      guide.dismiss('lamb');
      think(guide, 5);
      check('lamb' in guide.current(), `${name}: answers`);
    } catch (e) { check(false, `${name}: no throw (${e.stack})`); }
  };
  runs('an empty object', () => ({}), true);
  runs('no game', () => undefined, true);
  runs('no map', () => createGame({ seed: 1 }), true);
  runs('no villages', () => { const g = createGame({ seed: 1 }); g.world.loadMap(buildIsland()); return g; }, true);
  for (const name of ['village', 'creature', 'miracles', 'alignment']) runs(`no ${name} system`, () => { const g = newGame({ giant: true }); delete g.systems[name]; return g; });

  const game = newGame({ rival: false }), guide = createGuide(game);
  pray(game);
  game.state.power = 100;
  think(guide, 2);
  game.systems.miracles.cast('rain', 10, 10);
  think(guide, 20);
  check(!/visit|act|slip/.test(said(guide)), `no other village on the map: no word about one (${said(guide)})`);
  for (const type of ['grab', 'release', 'act', 'miracle-cast', 'miracle-fizzle', 'slap', 'stroke', 'game-start']) for (const bad of [null, undefined, {}, { entityId: 'x' }, { actor: 'creature' }, { actor: 'player' }]) {
    const handlers = [];
    try {
      const g = createGuide({ ...game, events: { on: (t, fn) => { if (t === type) handlers.push(fn); } } });
      for (const fn of handlers) fn(bad);
      think(g, 1.1);
      check(handlers.length > 0, `the guide listens to ${type}`);
    } catch (e) { check(false, `${type} with ${JSON.stringify(bad)}: no throw (${e.message})`); }
  }
  game.world.loadMap(buildIsland());
  game.systems.village.setup();
  think(guide, 1.1);
  check(ids(guide).lamb === 'lamb-lift', 'a new map starts the first steps again');
}

console.log(`check-guide: ${passes} passed, ${fails.length} failed`);
if (fails.length) process.exitCode = 1;
