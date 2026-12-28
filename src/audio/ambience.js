// The island's own sound: what the camera looks at, and how close. survey(game) reads the world and
// says how loud each thing is and on which side; createAmbience(mixer) follows it with slow fades and
// lets birds, owls, gulls and sheep speak now and then. Reads the game, never changes it.
import { screenToWorld, worldToScreen } from '../world/iso.js';
import { createRng } from '../engine/rng.js';
import { bankOf } from './bank.js';
import { closeness } from './queue.js';
import { LOOP_LEVEL } from './config.js';
import { NATURE } from './nature.js';

const COLS = 7, ROWS = 5; // points of the view that are looked at
const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** 0 at a, 1 at b, smooth between. */
const ramp = (v, a, b) => { const u = clamp01((v - a) / (b - a)); return u * u * (3 - 2 * u); };

/** How dark it is and how much of a morning, from the share p of the day (src/render/daylight.js). */
export function lightOf(p) {
  p = ((p % 1) + 1) % 1;
  return { night: ramp(p, 0.11, 0.2) * (1 - ramp(p, 0.4, 0.47)), dawn: ramp(p, 0.4, 0.46) * (1 - ramp(p, 0.54, 0.62)) };
}

/**
 * { close, night, dawn, sheep: [{ x, pan }], and for sea, wind, leaves, murmur, crickets, fire, rain:
 * { level 0..1, pan -1..1 } }. `view` = { cx, cy, halfW, halfH } in world px, `share` = share of the day.
 */
export function survey(game, view, share = 0) {
  const { world } = game, close = closeness(view), light = lightOf(share), n = COLS * ROWS;
  const sum = { sea: [0, 0], leaves: [0, 0], murmur: [0, 0], fire: [0, 0], rain: [0, 0] };
  const add = (k, v, nx) => { sum[k][0] += v; sum[k][1] += v * nx; };
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    const nx = (i / (COLS - 1)) * 2 - 1, ny = (j / (ROWS - 1)) * 2 - 1;
    const p = screenToWorld(view.cx + nx * view.halfW, view.cy + ny * view.halfH, 4), t = world.tile(Math.floor(p.x), Math.floor(p.y));
    if (!t || t.height <= world.seaLevel) add('sea', 1 / n, nx);
  }
  // everything within the view and a little past it; quieter toward the edge
  const c = screenToWorld(view.cx, view.cy, 4), reach = (view.halfW / 16 + view.halfH / 8) * 0.62;
  const heard = (x, y, z, each) => {
    const p = worldToScreen(x, y, z ?? 4), nx = (p.sx - view.cx) / view.halfW, ny = (p.sy - view.cy) / view.halfH, r = Math.max(Math.abs(nx), Math.abs(ny));
    if (r < 1.5) each(r <= 0.8 ? 1 : 1 - (r - 0.8) / 0.7, Math.max(-1, Math.min(1, nx)));
  };
  for (const e of world.query({ kind: 'tree', x: c.x, y: c.y, r: reach })) heard(e.x, e.y, e.z, (k, nx) => { add('leaves', k, nx); if (e.burning > 0) add('fire', k * e.burning, nx); });
  for (const e of world.query({ kind: 'villager', x: c.x, y: c.y, r: reach })) heard(e.x, e.y, e.z, (k, nx) => add('murmur', k, nx));
  for (const e of world.query({ kind: 'building', x: c.x, y: c.y, r: reach })) if (e.burning > 0) heard(e.x, e.y, e.z, (k, nx) => add('fire', k * e.burning * 1.6, nx));
  for (const r of game.systems.miracles?.effects?.rains ?? []) heard(r.x, r.y, null, (k, nx) => add('rain', k, nx));
  const sheep = [];
  for (const kind of ['sheep', 'animal']) for (const e of world.query({ kind, x: c.x, y: c.y, r: reach })) {
    if (kind === 'sheep' || e.type === 'sheep') heard(e.x, e.y, e.z, (k, nx) => { if (k > 0.3) sheep.push({ k, pan: nx }); });
  }
  const pan = (k) => (sum[k][0] > 0 ? sum[k][1] / sum[k][0] : 0), density = sum.leaves[0] / Math.max(6, (view.halfW * view.halfH) / 1500);
  const sea = sum.sea[0], far = 1 - close, wet = clamp01(sum.rain[0]);
  return {
    close, ...light, sheep, wood: clamp01(density * 1.5),
    sea: { level: clamp01(Math.sqrt(sea) * (0.55 + 0.45 * close) + 0.14 * far), pan: pan('sea') * (1 - sea) },
    wind: { level: clamp01(0.22 + 0.6 * far + 0.1 * light.night), pan: 0 },
    leaves: { level: clamp01(density * 1.5) * (0.25 + 0.75 * close), pan: pan('leaves') * 0.6 },
    murmur: { level: clamp01(Math.sqrt(sum.murmur[0] / 45)) * (0.15 + 0.85 * close) * (1 - 0.65 * light.night), pan: pan('murmur') * 0.7 },
    crickets: { level: light.night * (1 - 0.8 * Math.sqrt(sea)) * (0.35 + 0.65 * close) * (1 - wet), pan: 0 },
    fire: { level: clamp01(Math.sqrt(sum.fire[0] / 4)) * (0.35 + 0.65 * close), pan: pan('fire') * 0.8 },
    rain: { level: wet * (0.5 + 0.5 * close), pan: pan('rain') * 0.5 },
  };
}

const LOOP_IDS = ['wind', 'sea', 'leaves', 'murmur', 'crickets', 'fire', 'rain'];
const PAN = 0.6;

export function createAmbience(mixer, { seed = 1 } = {}) {
  const ctx = mixer.ctx, bank = bankOf(ctx), rng = createRng(seed), loops = {};
  let nextBird = 3, nextNight = 5, nextGull = 6, nextSheep = 2, calls = 0;

  /** The loop is made the first time it is needed and stops once it has been silent a while. */
  function follow(id, { level, pan }, now) {
    let l = loops[id];
    if (!l) {
      if (level < 0.01 || !bank.has(id)) return;
      const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
      src.buffer = bank.get(id);
      src.loop = true;
      g.gain.setValueAtTime(0, now);
      src.connect(g); g.connect(p); p.connect(mixer.ambience);
      src.start(now, rng.next() * src.buffer.duration);
      loops[id] = l = { src, g, p, quiet: null };
    }
    const quick = id === 'fire' || id === 'rain' ? 0.35 : 0.7;
    l.g.gain.setTargetAtTime(level * LOOP_LEVEL[id], now, quick);
    l.p.pan.setTargetAtTime(pan * PAN, now, quick);
    if (level >= 0.01) l.quiet = null;
    else if (l.quiet === null) l.quiet = now;
    else if (now - l.quiet > 6) { l.src.stop(now); l.p.disconnect(); delete loops[id]; }
  }
  function call(id, now, gain, pan, dull = 0.3) {
    const v = mixer.voice(mixer.ambience, { gain, pan: pan * PAN, wet: 0.5, dull });
    NATURE[id].play(ctx, v, { seed: rng.int(1e6), at: now + 0.02 });
    calls++;
  }
  const side = () => rng.next() * 1.8 - 0.9;

  return {
    get calls() { return calls; },
    get playing() { return Object.keys(loops); },
    /** Follow what survey() saw. Call a few times a second. */
    step(now, s) {
      for (const id of LOOP_IDS) follow(id, s[id], now);
      const day = 1 - s.night, dry = 1 - s.rain.level, near = 0.35 + 0.65 * s.close;
      if (now >= nextBird) {
        const wood = 0.25 + 0.75 * s.wood, busy = wood * day * dry * (1 - 0.8 * Math.sqrt(s.sea.level));
        if (rng.next() < busy + 0.7 * s.dawn) call(rng.pick(s.dawn > 0.4 ? ['fluter', 'fluter', 'warbler', 'caller'] : ['warbler', 'fluter', 'caller']), now, (0.1 + 0.12 * rng.next()) * near, side(), 0.15 + 0.5 * rng.next());
        nextBird = now + (1.5 + 6 * rng.next()) * (s.dawn > 0.4 ? 0.55 : 1);
      }
      if (now >= nextNight) {
        if (s.night > 0.6 && s.wood > 0.08) call('owl', now, (0.12 + 0.1 * rng.next()) * near, side(), 0.5);
        nextNight = now + 11 + 18 * rng.next();
      }
      if (now >= nextGull) {
        if (day > 0.5 && s.sea.level > 0.35) call('gull', now, 0.1 + 0.08 * rng.next(), s.sea.pan * 0.6 + side() * 0.4, 0.55);
        nextGull = now + 8 + 15 * rng.next();
      }
      if (now >= nextSheep) {
        const e = s.sheep.length ? rng.pick(s.sheep) : null;
        if (e && rng.next() > 0.7 * s.night) call('sheep', now, 0.24 * e.k * near, e.pan, 0.1);
        nextSheep = now + 3 + 8 * rng.next();
      }
    },
  };
}
