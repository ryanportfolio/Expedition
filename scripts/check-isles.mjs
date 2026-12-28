// Checks the islands after home (src/world/isles.js and the variations src/world/islands.js makes of them):
// what a player needs to be there on each one. Node only. Exits 1 and prints each failing check.
//
//   node scripts/check-isles.mjs              the three authored ones and the next ten
//   node scripts/check-isles.mjs --only 2,7   just those
//
// The islands are shared out over worker threads. The check also breaks a copy of an island in several
// ways and fails when a rule misses the break it is meant to catch.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { islandMap, islandInfo } from '../src/world/islands.js';
import { COVER, SCALE } from '../src/world/island.js';
import { createGame } from '../src/game.js';
import { createWorld } from '../src/world/world.js';
import { findHarbour, BERTH } from '../src/voyage/harbour.js';
import { HALF } from '../src/art/painters/ship.js';
import { VILLAGE } from '../src/village/config.js';

const W = 64 * SCALE, N = W * W, WALK = (g) => g >= 2 && g <= 7 && g !== 5, WET = (g) => g <= 1;
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], D8 = [...D4, [1, 1], [1, -1], [-1, 1], [-1, -1]];
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < W;
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Everything wrong with map m by itself: a list of problems. */
export function mapProblems(m) {
  const p = [], s = m.sites, at = (x, y) => y * W + x, say = (id, msg) => { if (p.filter((q) => q.id === id).length < 3) p.push({ id, msg }); };
  let land = 0;
  const lake = m.ground.some((g, i) => WET(g) && m.height[i] > m.seaLevel); // home's shape: check-island.mjs knows its fresh water
  for (let i = 0; i < N; i++) {
    const x = i % W, y = (i - x) / W, g = m.ground[i], h = m.height[i];
    if (g > 7 || h > 30 || !(m.cover[i] <= Math.max(...Object.values(COVER)))) say('codes', `tile ${x},${y}: ground ${g}, height ${h}, cover ${m.cover[i]}`);
    if (Math.min(x, y, W - 1 - x, W - 1 - y) <= 4) { if (!WET(g)) say('border', `land at the map's edge (${x},${y})`); continue; }
    if (WET(g)) { if (h > m.seaLevel && !lake) say('sea', `water above the sea at ${x},${y}`); continue; }
    if (g !== 6) land++;
    if (h <= m.seaLevel) say('sea', `land under water at ${x},${y}`);
    if (!lake && g !== 6 && g !== 2 && g !== 7 && D8.some(([a, b]) => WET(m.ground[at(x + a, y + b)]))) say('shore', `no beach at ${x},${y} (ground ${g})`);
  }
  if (land < N * 0.18 || land > N * 0.65) say('size', `${((100 * land) / N).toFixed(1)}% of the map is land`);
  // Everywhere people can stand can be walked to from the village.
  const seen = new Int32Array(N).fill(-1), q = [at(s.village.x, s.village.y)];
  seen[q[0]] = 0;
  for (let k = 0; k < q.length; k++) for (const [a, b] of D4) {
    const x = (q[k] % W) + a, y = Math.floor(q[k] / W) + b, j = at(x, y);
    if (!inside(x, y) || seen[j] >= 0 || !WALK(m.ground[j]) || Math.abs(m.height[j] - m.height[q[k]]) > 1) continue;
    seen[j] = seen[q[k]] + 1; q.push(j);
  }
  const lost = m.ground.reduce((n, g, i) => n + (WALK(g) && seen[i] < 0 ? 1 : 0), 0), walk = seen[at(s.rival.x, s.rival.y)];
  if (lost > 60) say('reach', `${lost} tiles cannot be walked to from the village`);
  if (walk < 0) say('path', 'no way between the villages'); else if (walk > 330) say('path', `the walk between the villages is ${walk} steps`);
  if (far(s.village, s.rival) < 28 * SCALE) say('path', `the villages are only ${far(s.village, s.rival).toFixed(0)} tiles apart`);
  for (const k of ['village', 'rival']) {
    const c = s[k];
    for (let y = c.y - c.r; y <= c.y + c.r; y++) for (let x = c.x - c.r; x <= c.x + c.r; x++) if (far({ x, y }, c) <= c.r && (!WALK(m.ground[at(x, y)]) || Math.abs(m.height[at(x, y)] - m.height[at(c.x, c.y)]) > 1)) say('floor', `the ${k}'s ground is not level at ${x},${y}`);
    const trees = m.trees.filter((t) => far(t, c) <= 12).length;
    if (trees < 15) say('trees', `${trees} trees by the ${k}`);
    if (m.trees.concat(m.rocks).some((o) => far(o, c) < c.r - 0.8)) say('floor', `something stands on the ${k}'s ground`);
  }
  if (m.height[at(s.temple.x, s.temple.y)] <= m.height[at(s.village.x, s.village.y)]) say('floor', 'the temple does not stand above the village');
  if (m.trees.length < 800) say('trees', `${m.trees.length} trees on the island`);
  if (m.rocks.length < 180) say('rocks', `${m.rocks.length} rocks on the island`);
  // The jetty, water under the whole ship, and a clear way out to sea.
  const world = createWorld(), h = findHarbour(world.loadMap(m));
  if (!h) say('harbour', 'no harbour'); else {
    if (seen[at(h.x, h.y)] < 0) say('harbour', 'nobody can walk to the harbour');
    for (let u = -HALF + 0.6; u <= HALF + 7; u += 0.5) for (const v of [-0.7, 0, 0.9]) { const x = Math.floor(h.x + BERTH.x + u), y = Math.floor(h.y + BERTH.y + v); if (!WET(m.ground[at(x, y)])) say('harbour', `the ship runs aground at ${x},${y}`); }
  }
  return p;
}

/** Everything wrong with island n once people live there. */
function townProblems(n) {
  const p = [], game = createGame({ seed: 5, island: n }), { world } = game, vs = game.systems.village, start = world.start;
  vs.setup();
  const have = (o) => world.query({ kind: 'building' }).filter((b) => b.owner === o);
  for (const o of ['player', 'rival']) {
    const want = start[o].layout.length + 1;
    if (have(o).length < want) p.push(`only ${have(o).length} of the ${o}'s ${want} buildings found room`);
    if (!have(o).some((b) => b.type === 'mine')) p.push(`the ${o} has no mine`);
  }
  if (world.query({ kind: 'villager' }).filter((v) => v.owner === 'rival').length !== start.rival.pop) p.push(`the rival does not start with ${start.rival.pop} people`);
  // Room to grow: a dozen more buildings of every size round each village.
  for (const o of ['player', 'rival']) {
    let placed = 0;
    const c = vs.sim.village(o);
    for (const kind of ['house', 'villa', 'field', 'house', 'shrine', 'house', 'field', 'tavern', 'house', 'villa', 'house', 'house']) {
      let done = false;
      for (let r = 3; r <= 14 && !done; r++) for (let a = 0; a < 28 && !done; a++) done = vs.placeBlueprint(kind, Math.round(c.cx + Math.cos(a * 0.2244) * r), Math.round(c.cy + Math.sin(a * 0.2244) * r), o) !== null;
      if (done) placed++;
    }
    if (placed < 12) p.push(`room for only ${placed} of 12 more buildings by the ${o}`);
  }
  game.clock.run(30, game.tick);
  const ore = world.query({ kind: 'rock' }).filter((r) => r.ore).length;
  if (ore < 25) p.push(`only ${ore} rocks with ore`);
  game.clock.run(30 * 60, game.tick);
  const st = vs.stats();
  if (!(st.player.oreMined + st.player.ore > 0 && st.player.grain > 0)) p.push('the player\'s village does not get going');
  const off = world.query({ kind: 'villager' }).filter((v) => !vs.sim.paths.walkable(Math.floor(v.x), Math.floor(v.y))).length;
  if (off) p.push(`${off} people stand where nobody can walk`);
  if (Math.abs(st.player.population - VILLAGE.startPop.player) > 12) p.push(`population ${st.player.population} after a minute`);
  return p;
}

/** The island's own event does what it should, and hurts nobody and no building by itself. */
function natureProblems(n) {
  const p = [], game = createGame({ seed: 9, island: n }), { world } = game, kind = world.nature, N0 = game.systems.voyage.nature;
  if (!kind) return ['nothing ever happens there'];
  game.systems.village.setup();
  const seen = [], deaths = [];
  game.events.on('nature', (e) => seen.push(e.phase));
  game.events.on('villager-died', (e) => deaths.push(e));
  let landed = 0;
  game.events.on('landed', (e) => { if (e.by === 'nature') landed++; });
  const run = (s) => game.clock.run(Math.round(s * 30), game.tick), fields = () => world.query({ kind: 'building' }).filter((b) => b.type === 'field');
  run(20);
  const hp = world.query({ kind: 'building' }).reduce((s, b) => s + b.hp, 0);
  for (const f of fields()) f.growth = 0.7;
  N0.begin();
  run(9);
  if (kind === 'eruption') { run(13); if (landed < 4) p.push(`only ${landed} rocks came down`); } else {
    const before = fields().map((f) => f.growth);
    run(8);
    if (!fields().some((f, i) => f.growth < before[i] || before[i] === 0.7)) p.push(`the ${kind} does not touch the crops`);
    if (kind === 'dryWind') { const v = world.sites.village; game.systems.miracles.cast('rain', v.x, v.y, { free: true }); run(1); if (N0.state.phase !== 'calm') p.push('rain does not end the dry wind'); }
  }
  run(25);
  if (seen.join() !== 'warn,on,over') p.push(`phases ${seen.join()}`);
  if (deaths.length) p.push(`${deaths.length} people died of it`);
  const after = world.query({ kind: 'building' }).reduce((s, b) => s + b.hp, 0);
  if (after < hp - 1.01) p.push(`it broke buildings (${(hp - after).toFixed(2)} hp)`);
  return p;
}

/** Breaks a copy of map m; every rule must notice. Returns what was missed. */
function selfTest(m) {
  const copy = () => ({ ...m, height: m.height.slice(), ground: m.ground.slice(), trees: [...m.trees], rocks: [...m.rocks], sites: structuredClone(m.sites) }), v = m.sites.village, r = m.sites.rival;
  const cases = [
    ['border', (c) => { c.ground[2 * W + 50] = 3; c.height[2 * W + 50] = 4; }], ['shore', (c) => { c.ground[c.ground.indexOf(2)] = 3; }], ['sea', (c) => { c.height[c.ground.indexOf(3)] = 1; }],
    ['path', (c) => { for (let y = r.y - 10; y <= r.y + 10; y++) for (let x = r.x - 10; x <= r.x + 10; x++) if (Math.max(Math.abs(x - r.x), Math.abs(y - r.y)) === 10) c.ground[y * W + x] = 5; }],
    ['trees', (c) => { c.trees = c.trees.filter((t) => far(t, v) > 12); }], ['rocks', (c) => { c.rocks.length = 20; }], ['floor', (c) => { c.height[v.y * W + v.x + 2] += 3; }],
    ['harbour', (c) => { for (let i = 0; i < N; i++) if (WET(c.ground[i]) && Math.abs((i % W) - v.x) < 30 && Math.abs(i / W - v.y) < 14) { c.ground[i] = 2; c.height[i] = 3; } }], ['size', (c) => { c.ground.fill(0); }],
  ];
  return cases.filter(([id, mut]) => { const c = copy(); mut(c); let found; try { found = mapProblems(c); } catch { return false; } return !found.some((q) => q.id === id); }).map(([id]) => id);
}

if (!isMainThread) {
  const out = [];
  for (const n of workerData.islands) {
    const line = { n, name: islandInfo(n).name, problems: [] };
    try {
      const m = islandMap(n);
      line.problems.push(...mapProblems(m).map((q) => `${q.id}: ${q.msg}`), ...townProblems(n), ...natureProblems(n));
      if (n === 1) line.problems.push(...selfTest(m).map((id) => `a planted break of rule "${id}" went unnoticed`));
      const again = createHash(islandMapFresh(n)), was = createHash(m);
      if (again !== was) line.problems.push('built twice, it comes out different');
    } catch (err) { line.problems.push(String(err.stack ?? err)); }
    out.push(line);
  }
  parentPort.postMessage(out);
} else {
  const only = process.argv[process.argv.indexOf('--only') + 1], islands = process.argv.includes('--only') ? only.split(',').map(Number) : Array.from({ length: 13 }, (_, i) => i + 1);
  const n = Math.min(islands.length, 6, Math.max(1, availableParallelism() - 2)), shares = Array.from({ length: n }, (_, k) => islands.filter((_, i) => i % n === k));
  const lines = (await Promise.all(shares.map((s) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: { islands: s }, stderr: true }); w.once('message', ok); w.once('error', no); })))).flat().sort((a, b) => a.n - b.n);
  let bad = 0;
  for (const l of lines) { console.log(`${l.problems.length ? 'FAIL' : 'PASS'}  ${l.n} ${l.name}`); for (const q of l.problems) console.log(`      ${q}`); bad += l.problems.length; }
  console.log(`check-isles: ${lines.length} islands, ${bad} failed`);
  process.exitCode = bad ? 1 : 0;
}

/** Another build of island n: islandMap keeps the last one, so another is asked for in between. */
function islandMapFresh(n) { islandMap(0); return islandMap(n); }
function createHash(m) {
  let h = 2166136261;
  const put = (v) => { h = Math.imul(h ^ (v & 255), 16777619); };
  for (let i = 0; i < N; i++) { put(m.height[i]); put(m.ground[i]); put(m.cover[i]); }
  for (const o of [...m.trees, ...m.rocks]) { put(Math.round(o.x * 1000)); put(Math.round(o.y * 1000)); }
  return h >>> 0;
}
