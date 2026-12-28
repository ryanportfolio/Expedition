// CPU cost of a frame, stage by stage, on a machine that is busy with other things (no browser).
//
//   node scripts/perf-stages.mjs [--root <name>=<dir>[,<name>=<dir>...]] [--rounds <n>] [--frames <n>]
//                                [--groups open,town,storm,crowd] [--minutes <n>] [--jobs <n>] [--json <file>]
//
// Frame timing in Chrome (scripts/perf-check.mjs) moves with whatever else the machine is doing. This
// tool runs the same seeded frames several times in fresh node processes, the versions given with
// --root taking turns, and keeps the quickest run of each single frame. Work the frame really does is
// there in every run; a pause caused by another program is not. The figures are then the median, the
// 95th percentile and the largest of those per-frame minimums.
//
// Every version draws the same frames of the same seed, so the tool also compares the pictures: a hash
// of the game view and of the interface layer for every frame, against the version listed before it.
// `frames differ` must be 0 for a change that should not show. Versions whose sims differ are not
// comparable that way, and the count says so.
//
// Groups of scenes: first (a new player's first minute in a fresh page, nothing warmed up beyond what the
// game warms itself: title, start, click, zoom steps, each miracle, dusk), open (the first view), town (after --minutes of play, default 16: scale 2, 3 and 6,
// night, 2880x1620, panning, a jump across the island, zoom steps), storm (the same town with rain, fire
// and a meteor, at 1920x1080 and 2880x1620), city (720 people in view, quiet and in the same storm),
// crowd (sim ticks only, with 100, 300 and 720 people). --jobs processes run side by side (default 3):
// the quickest run of each frame is what counts, so a few at once do not change the figures much.
//
// To profile one version without the hashing in the way:
//   node --cpu-prof scripts/perf-stages.mjs --child . --group city --pics 0 --json .tmp/x.json
// Not covered: copying the finished picture to the canvas (put a browser on that) and anything the
// page does outside game.frame(). To compare with an older commit, export it first:
//   git archive <commit> | tar -x -C .tmp/old
//   node scripts/perf-stages.mjs --root old=.tmp/old,now=.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const o = { root: 'now=.', rounds: 3, frames: 120, groups: 'first,open,town,storm,city,crowd', minutes: 16, jobs: 3, json: null, child: null, group: null, probe: 0, pics: 1 };
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i].replace(/^--/, ''), v = process.argv[i + 1];
  if (!(k in o) || v === undefined) throw new Error(`bad argument ${process.argv[i]}`);
  o[k] = typeof o[k] === 'number' ? Number(v) : v;
}
const pct = (l, p) => { const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };

if (o.child) await child();
else await parent();

// ---------------------------------------------------------------- one process: one version, one group
async function child() {
  const at = (p) => import(pathToFileURL(path.resolve(o.child, p)).href);
  console.warn = () => {};
  // Enough of a page for the game to think it has a canvas.
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  const canvas = () => ({ style: {}, width: 0, height: 0, getContext: () => ({ putImageData() {} }), setAttribute() {}, after() {}, ownerDocument: { createElement: canvas } });
  // Vite registers the painters in a build; without them every sprite is the same small placeholder.
  const { registerPainters } = await at('src/art/registry.js');
  const art = path.resolve(o.child, 'src/art/painters');
  for (const f of fs.readdirSync(art).filter((n) => n.endsWith('.js')).sort()) registerPainters(await import(pathToFileURL(path.join(art, f)).href));
  const { createGame } = await at('src/game.js');
  const game = createGame({ seed: 1, canvas: canvas(), store: null });
  const out = {};

  // ---- time by stage: each stage's own time, without the stages it calls
  const stack = [];
  let own = {};
  const timed = (label, fn) => function (...args) {
    const f = { label, t: performance.now(), inner: 0 };
    stack.push(f);
    try { return fn.apply(this, args); } finally {
      stack.pop();
      const d = performance.now() - f.t;
      own[label] = (own[label] ?? 0) + d - f.inner;
      if (stack.length) stack[stack.length - 1].inner += d;
    }
  };
  const wrap = (obj, name, label) => { if (typeof obj?.[name] === 'function') obj[name] = timed(label, obj[name]); };
  function instrument() {
    const { systems, motion, renderer, fx, camera } = game, { light, list } = renderer;
    for (const n of game.systemOrder) {
      wrap(systems[n], 'update', `tick ${n}`);
      const draw = systems[n].draw;
      systems[n].draw = timed(`draw ${n}`, function (ctx) {
        if (!ctx.staged) { ctx.staged = true; const add = ctx.overlay; ctx.overlay = (fn) => add(timed(`over ${ctx.stage}`, fn)); }
        ctx.stage = n;
        return draw.call(this, ctx);
      });
    }
    wrap(game, 'tick', 'tick rest');
    wrap(motion, 'endTick', 'tick motion');
    wrap(game.scenery, 'update', 'tick scenery');
    wrap(motion, 'frame', 'motion frame');
    wrap(renderer, 'render', 'render rest');
    wrap(systems.village.sim?.streets, 'draw', 'streets');
    wrap(motion, 'draw', 'draw motion');
    wrap(light, 'shadows', 'shadows'); wrap(light, 'pools', 'lamplight'); wrap(light, 'clouds', 'clouds'); wrap(light, 'vignette', 'edges');
    wrap(fx, 'draw', 'effects'); wrap(fx, 'update', 'tick effects');
    wrap(list, 'draw', 'sprites');
    wrap(systems.ui.layer, 'draw', 'interface');
    wrap(camera.zoomEase, 'apply', 'zoom ease');
    wrap(systems.miracles.show?.ground, 'draw', 'miracle ground');
    const frame = game.frame;
    game.frame = (dt) => {
      own = {};
      const t = performance.now();
      frame(dt);
      const all = performance.now() - t;
      const ground = systems.terrain.stats.lastMs; // the ground pass times itself
      own.ground = ground; own['render rest'] -= ground;
      const done = own;
      done.frame = all;
      own = {}; // ticks run between frames must not count toward this one
      return done;
    };
  }

  const hash = (h, d) => { if (d?.length) h.update(new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); };
  /** Runs `n` frames at 60 a second after `warm` unrecorded ones; `before(i)` runs ahead of each. */
  function scene(name, { n = o.frames, warm = 40, before = null } = {}) {
    const frames = [], pics = [];
    let sprites = 0, area = 0, alloc = 0, allocs = 0;
    for (let i = -warm; i < n; i++) {
      before?.(i);
      const m0 = o.probe ? process.memoryUsage().heapUsed : 0;
      const f = game.frame(1 / 60);
      if (i < 0) continue;
      if (o.probe) {
        const d = process.memoryUsage().heapUsed - m0;
        if (d >= 0) { alloc += d; allocs++; } // a drop is a collection
        for (const it of game.renderer.list.items) if (it.sprite) { sprites++; area += it.sprite.w * it.sprite.h; }
      }
      frames.push(f);
      if (!o.pics) continue;
      const h = createHash('md5');
      hash(h, game.renderer.view.data); hash(h, game.systems.ui.layer?.data);
      pics.push(h.digest('hex').slice(0, 12));
    }
    out[name] = { frames, pics, ...(o.probe ? { sprites: Math.round(sprites / n), area: Math.round(area / n), alloc: allocs ? Math.round(alloc / allocs) : null } : null) };
  }

  const { display, camera, world, systems, motion } = game;
  const DAY = 480, home = () => world.sites.village;
  const window = (w, h, scale) => { display.setDevice(w, h, 1); display.setScale(scale); };
  const look = (x, y) => { camera.centerOn(x, y, world.heightAt(x, y)); camera.clamp(); };
  const lookHome = () => look(home().x + 0.5, home().y + 0.5);
  const hour = (share) => motion.setDayTime(share * DAY);
  const start = () => {
    game.state ??= {};
    window(1920, 1080, 3);
    systems.village.setup();
    game.state.screen = 'play';
    game.events.emit('game-start', {});
    systems.creature.setup();
    motion.enable();
    lookHome();
    game.input.synth?.leave?.();
  };

  if (o.group === 'crowd') {
    const { buildTown } = await at('src/dev/town.js');
    for (const pop of [100, 300, 720]) {
      const g = createGame({ seed: 1 });
      g.state ??= {};
      g.systems.village.setup(); g.systems.creature.setup(); g.state.screen = 'play';
      g.motion.enable();
      buildTown(g, 'player', Math.round(pop * 0.8), () => false);
      buildTown(g, 'rival', Math.round(pop * 0.2), () => false);
      for (let i = 0; i < 300; i++) g.tick(1 / 30);
      const by = {};
      let ticks = [];
      for (const n of [...g.systemOrder, 'motion']) {
        const obj = n === 'motion' ? g.motion : g.systems[n], k = n === 'motion' ? 'endTick' : 'update', fn = obj[k];
        obj[k] = function (dt) { const t = performance.now(); fn.call(this, dt); by[`tick ${n}`] = performance.now() - t; };
      }
      for (let i = 0; i < 300; i++) { const t = performance.now(); g.tick(1 / 30); ticks.push({ ...by, frame: performance.now() - t }); }
      const pic = createHash('md5').update(JSON.stringify([...world.entities.values()].map((e) => [e.id, e.x, e.y]))).update(JSON.stringify([...g.world.entities.values()].map((e) => [e.id, e.x, e.y, e.job, e.hp]))).digest('hex').slice(0, 12);
      out[`tick, ${pop} people`] = { frames: ticks, pics: [pic], people: g.world.query({ kind: 'villager' }).length };
    }
  } else {
    if (o.group === 'first') { // as main.js boots
      window(1920, 1080, 3);
      systems.village.setup();
      lookHome();
      game.state ??= {};
      game.state.screen = 'title';
      motion.enable();
      if (fs.existsSync(path.resolve(o.child, 'src/render/warm.js'))) game.warm = (await at('src/render/warm.js')).createWarmUp(game);
      instrument();
      wrap(game.warm, 'step', 'warming up');
      const M = systems.miracles, s = game.input.synth, one = { warm: 0, n: 60 };
      const cast = (m, dx, dy) => { try { M.cast(m, home().x + dx, home().y + dy, { free: true }); } catch { /* not in this version */ } };
      const once = (fn) => ({ ...one, before: (i) => { if (i === 0) fn(); } });
      scene('first: load to the first picture', { warm: 0, n: 2 });
      scene('first: title', { warm: 0, n: 240 });
      scene('first: start', once(() => { game.state.screen = 'play'; game.events.emit('game-start', {}); systems.creature.setup(); lookHome(); }));
      scene('first: hand and click', { ...one, before: (i) => { if (i === 0) s.move(320, 180); if (i === 20) s.down(); if (i === 24) s.up(); } });
      scene('first: zoom steps', { warm: 0, n: 90, before: (i) => { if (i % 15 === 0) s.wheel(i < 15 || i > 60 ? 100 : -100); } });
      window(1920, 1080, 3); lookHome();
      for (const [m, x, y] of [['rain', 3, 3], ['fire', -4, 5], ['heal', 0, 1], ['bounty', 2, -3], ['lightning', 6, 5], ['meteor', -6, -6]]) scene(`first: ${m}`, { warm: 0, n: 100, before: (i) => { if (i === 0) cast(m, x, y); } });
      scene('first: dusk', once(() => hour(0.15)));
      fs.writeFileSync(o.json, JSON.stringify(out));
      return;
    }
    start();
    instrument();
    const M = systems.miracles, cast = (m, x, y) => { try { return M.cast(m, x, y, { free: true }); } catch { return false; } };
    const storm = () => {
      const v = home();
      cast('rain', v.x + 4, v.y + 3); cast('fire', v.x - 5, v.y + 5); cast('fire', v.x + 7, v.y - 4);
      cast('meteor', v.x - 6, v.y - 6);
    };
    if (o.group === 'open') scene('opening view');
    else if (o.group === 'city') {
      const { buildTown } = await at('src/dev/town.js');
      buildTown(game, 'player', 600, () => false);
      buildTown(game, 'rival', 120, () => false);
      for (let i = 0; i < 300; i++) game.tick(1 / 30);
      hour(0.05); window(1920, 1080, 2); lookHome(); scene('720 people, scale 2');
      storm(); scene('720 people in a storm, scale 2', { n: 180, warm: 10 });
    } else {
      for (let i = 0; i < o.minutes * 1800; i++) game.tick(1 / 30);
      out.people = world.query({ kind: 'villager' }).length;
      out.buildings = world.query({ kind: 'building' }).length;
      hour(0.05);
      if (o.group === 'town') {
        lookHome(); scene('town, scale 3');
        window(1920, 1080, 2); lookHome(); scene('town, scale 2');
        window(1920, 1080, 6); lookHome(); scene('town, scale 6');
        window(1920, 1080, 2); lookHome();
        hour(0.12); scene('town at dusk, scale 2');
        hour(0.28); scene('town at night, scale 2');
        hour(0.05); window(2880, 1620, 3); lookHome(); scene('town, 2880x1620 scale 3');
        window(2880, 1620, 2); lookHome(); scene('town, 2880x1620 scale 2');
        window(1920, 1080, 3); lookHome();
        scene('panning', { before: (i) => { camera.x += Math.floor(i / 60) & 1 ? -5 : 5; camera.y += 1; } });
        const r = world.sites.rival ?? home();
        scene('jumping between towns', { n: 40, before: (i) => { if (i % 10 === 0) look(...((i / 10) & 1 ? [r.x, r.y] : [home().x, home().y])); } });
        lookHome();
        scene('zoom steps', { before: (i) => { if (((i % 15) + 15) % 15 === 0) game.input.synth.wheel(((i / 30) | 0) & 1 ? -100 : 100); } });
      } else {
        for (const [name, w, h, s] of [['storm, scale 3', 1920, 1080, 3], ['storm, scale 2', 1920, 1080, 2], ['storm, 2880x1620 scale 3', 2880, 1620, 3]]) {
          window(w, h, s); hour(0.05); lookHome(); storm();
          scene(name, { n: 240, warm: 20 });
          for (let i = 0; i < 300; i++) game.tick(1 / 30);
        }
      }
    }
  }
  fs.writeFileSync(o.json, JSON.stringify(out));
}

// ---------------------------------------------------------------- the runs and the table
async function parent() {
  const roots = o.root.split(',').map((r) => { const i = r.indexOf('='); return { name: r.slice(0, i), dir: path.resolve(r.slice(i + 1)) }; });
  const tmp = path.resolve('.tmp/perf-stages', String(process.pid)), groups = o.groups.split(',');
  fs.mkdirSync(tmp, { recursive: true });
  const queue = [], got = {};
  // One round is every group with every version once; the order of versions turns round each time.
  for (let r = 0; r <= o.rounds; r++) for (const g of groups) for (const root of r & 1 ? [...roots].reverse() : roots) queue.push({ r, g, root }); // the last round counts sprites and memory
  const total = queue.length, t0 = Date.now();
  let done = 0;
  const run = ({ r, g, root }) => new Promise((resolve, reject) => {
    const file = path.join(tmp, `${root.name}-${g}-${r}.json`), probe = r === o.rounds;
    const p = spawn(process.execPath, [SELF, '--child', root.dir, '--group', g, '--frames', o.frames, '--minutes', o.minutes, '--json', file, '--probe', probe ? 1 : 0].map(String), { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
    p.on('exit', (code) => {
      if (code) return reject(new Error(`${root.name} ${g} exited ${code}`));
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [scene, s] of Object.entries(d)) if (s.frames) {
        const slot = ((got[scene] ??= {})[root.name] ??= { runs: [], pics: s.pics, people: s.people ?? d.people, steady: true });
        if (slot.pics.join() !== s.pics.join()) slot.steady = false; // the same version drew something else
        if (probe && g !== 'crowd') Object.assign(slot, { sprites: s.sprites, area: s.area, alloc: s.alloc }); else slot.runs.push(s.frames);
      }
      if (!(++done % 4) || done === total) console.log(`[perf-stages] ${done}/${total} runs, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      resolve();
    });
  });
  const worker = async () => { while (queue.length) await run(queue.shift()); };
  await Promise.all(Array.from({ length: Math.max(1, o.jobs) }, worker));
  fs.rmSync(tmp, { recursive: true, force: true });

  const report = {};
  for (const [scene, by] of Object.entries(got)) {
    console.log(`\n${scene}`);
    let first = null, s = null;
    for (const { name } of roots) {
      first = s ?? first; // the version listed before this one
      s = by[name];
      if (!s) continue;
      const keys = new Set(s.runs.flatMap((r) => r.flatMap((f) => Object.keys(f))));
      const n = s.runs[0].length, stat = {};
      for (const k of keys) {
        const best = Array.from({ length: n }, (_, i) => Math.min(...s.runs.map((r) => r[i][k] ?? 0)));
        stat[k] = { median: pct(best, 50), p95: pct(best, 95), max: Math.max(...best), mean: best.reduce((a, b) => a + b, 0) / n };
      }
      const differ = !first || first.pics.length !== s.pics.length ? null : s.pics.filter((p, i) => p !== first.pics[i]).length;
      (report[scene] ??= {})[name] = { stat, people: s.people, sprites: s.sprites, area: s.area, alloc: s.alloc, differ, steady: s.steady };
      const f = stat.frame, t = (v) => v.toFixed(2);
      const parts = Object.entries(stat).filter(([k, v]) => k !== 'frame' && v.mean > 0.03).sort((a, b) => b[1].mean - a[1].mean).map(([k, v]) => `${k} ${t(v.mean)}/${t(v.max)}`);
      console.log(`  ${name.padEnd(7)} median ${t(f.median)}  p95 ${t(f.p95)}  max ${t(f.max)} ms` + (s.sprites ? `; ${s.sprites} sprites, ${(s.area / 1000).toFixed(0)}k px, ${(s.alloc / 1024).toFixed(0)} KB a frame` : '') + `; ${s.people ?? '?'} people` + (differ === null ? '' : `; frames differ: ${differ} of ${s.pics.length}`) + (s.steady ? '' : '; NOT REPEATABLE'));
      console.log(`          mean/max by stage: ${parts.join(', ')}`);
      const cost = (i, k) => Math.min(...s.runs.map((r) => r[i][k] ?? 0));
      const worst = Array.from({ length: n }, (_, i) => i).sort((a, b) => cost(b, 'frame') - cost(a, 'frame')).slice(0, 3);
      console.log(`          slowest frames: ${worst.map((i) => `#${i} ${t(cost(i, 'frame'))} (${[...keys].filter((k) => k !== 'frame').map((k) => [k, cost(i, k)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${t(v)}`).join(', ')})`).join('; ')}`);
    }
  }
  if (o.json) { fs.mkdirSync(path.dirname(path.resolve(o.json)), { recursive: true }); fs.writeFileSync(o.json, JSON.stringify(report, null, 1)); }
}
