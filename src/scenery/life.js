// Life: animals and small moving things that make the island feel lived in. Sheep and goats graze,
// ducks paddle, songbirds burst up when the hand or a miracle comes near, gulls circle over the sea,
// fish jump, butterflies visit flowers, fireflies come out after dark, petals and leaves blow off the
// trees. Looks only: nothing here is a world entity, draws from game.rng or changes the sim, and it
// has its own seeded generator. Only what is near the view is moved.
import { getSprite } from '../art/registry.js';
import { idx } from '../art/palette.js';
import { packRGBA } from '../art/lut.js';
import { GROUND } from '../terrain/cache.js';
import { COVER } from '../world/island.js';

const FIRST_ID = -6000000;
const SHY = 2.4; // tiles: animals run from the hand this close
const BIRD_SHY = 3.6;
const SUDDEN = 130; // view px/s: a hand faster than this frightens animals
const PAT = 0.45, PAT_REST = 2.2; // s of slow stroking until an animal shows it likes it, and until it does so again
const HERDS = { // kind of landmark -> its animals
  sheep: { sprite: 'life-sheep', shy: SHY, walk: 0.45, run: 2.6, swims: false },
  goats: { sprite: 'life-goat', shy: SHY, walk: 0.5, run: 3.2, swims: false },
  ducks: { sprite: 'life-duck', shy: 1.8, walk: 0.35, run: 1.8, swims: true },
};
const FLOCKS = 3, GULLS = 5, BUTTERFLIES = 7, FIREFLIES = 70;
const FIREFLY = packRGBA(255, 232, 120);
/** Trees that shed colour on the wind: palette index by species. */
const SHEDS = { blossom: idx('heart', 7), gold: idx('grain', 5), birch: idx('grass', 5) };

export function createLife(game, motes, wild) {
  const { events } = game, rng = motes.rng;
  const herds = [], flocks = [], gulls = [], perches = [], shedders = [];
  let mapHeight = null, time = 0, nextId = FIRST_ID, fishIn = 2, leafIn = 0, butterflyIn = 0, sea = null, seaIn = 0;
  const scares = []; // { x, y, r, t }: where something loud just happened

  const rnd = (a, b) => rng.range(a, b);
  const ground = (x, y) => (game.world.inBounds(Math.floor(x), Math.floor(y)) ? game.world.ground[Math.floor(y) * game.world.w + Math.floor(x)] : 0);
  const land = (x, y) => { const g = ground(x, y); return g >= GROUND.SAND && g <= GROUND.DIRT && !wild.taken(x, y); };
  const water = (x, y) => ground(x, y) <= GROUND.SHALLOW;
  /** Height things on tile (x, y) stand at: the water's face, or the ground. */
  function floor(x, y) {
    const { world } = game;
    return water(x, y) ? Math.max(world.seaLevel, world.height[Math.floor(y) * world.w + Math.floor(x)]) : world.heightAt(x, y);
  }
  const animal = (x, y, more) => ({ x, y, z: 0, id: nextId--, sprite: null, flipX: false, walks: true, casts: false, px: x, py: y, pz: 0, gx: x, gy: y, wait: rnd(0, 4), graze: false, gait: rnd(0, 9), fast: 0, ...more });

  // ---- setting out

  function layOut(world) {
    herds.length = flocks.length = gulls.length = perches.length = shedders.length = 0;
    nextId = FIRST_ID;
    if (!world.cover) return;
    for (const m of world.landmarks) {
      const o = HERDS[m.kind];
      if (o) {
        const fits = o.swims ? water : land, list = [];
        for (let tries = 0; list.length < m.n && tries < 300; tries++) {
          const x = m.x + rnd(-m.r, m.r), y = m.y + rnd(-m.r, m.r);
          if (fits(x, y)) list.push(animal(x, y, { black: o.sprite === 'life-sheep' && list.length === 3 }));
        }
        for (const a of list) a.z = a.pz = floor(a.x, a.y);
        herds.push({ ...o, x: m.x, y: m.y, r: m.r, fits, list });
      }
      if (m.kind === 'stack') perches.push({ x: m.x, y: m.y + 0.01, h: [40, 21, 12][m.variant ?? 0], away: 0 });
      if (m.kind === 'wreck') perches.push({ x: m.x + 0.31, y: m.y - 0.3, h: 63, away: 0 });
    }
    for (const p of perches) p.item = { x: p.x, y: p.y, z: floor(p.x, p.y) + p.h / 8, id: nextId--, sprite: getSprite('life-gull', { pose: 3 }), flipX: rng.next() < 0.5, sortDepth: p.x + p.y + 0.3 };
    for (const t of world.trees) if (SHEDS[t.kind]) shedders.push(t);
    for (let k = 0; k < FLOCKS; k++) flocks.push({ x: 0, y: 0, gone: true, up: false, birds: Array.from({ length: 5 + rng.int(4) }, () => ({ ...animal(0, 0), walks: false, dx: 0, dy: 0, t: 0, from: null, to: null })) });
    for (let k = 0; k < GULLS; k++) gulls.push({ ...animal(0, 0), walks: false, a: rnd(0, 6.28), r: rnd(3, 7), w: rnd(0.25, 0.42) * (k & 1 ? 1 : -1), h: rnd(9, 14), cx: null, cy: 0 });
  }

  // ---- what frightens them

  const loud = (r) => ({ x, y }) => { if (Number.isFinite(x) && Number.isFinite(y)) scares.push({ x, y, r, t: 1.2 }); };
  events.on('strike', loud(12));
  events.on('miracle-cast', loud(8));
  events.on('landed', (e) => { if (e.speed > 6) loud(5)(e); });
  events.on('tree-felled', loud(5));

  /** The nearest thing to flee from (x, y), within its reach, or null. */
  function threat(x, y, shy) {
    const h = game.systems.hand.state;
    const p = game.input.pointer;
    if (p.inside && Math.hypot(h.x - x, h.y - y) < shy && (h.held.length || Math.hypot(p.vsx, p.vsy) > SUDDEN)) return h; // a slow, empty hand frightens nobody
    for (const s of scares) if (Math.hypot(s.x - x, s.y - y) < s.r) return s;
    const c = game.systems.creature?.entity;
    return c && Math.hypot(c.x - x, c.y - y) < 2 ? c : null;
  }

  // ---- herds

  function moveHerd(herd, dt) {
    for (const a of herd.list) {
      a.px = a.x; a.py = a.y; a.pz = a.z;
      const from = threat(a.x, a.y, herd.shy);
      if (from && a.fast <= 0.4) {
        const d = Math.hypot(a.x - from.x, a.y - from.y) || 1, turn = rnd(-0.7, 0.7), ux = (a.x - from.x) / d, uy = (a.y - from.y) / d;
        a.gx = a.x + (ux - uy * turn) * 4; a.gy = a.y + (uy + ux * turn) * 4;
        a.fast = 1.2; a.wait = 0; a.graze = false;
      }
      a.fast -= dt;
      a.hop = Math.max(0, (a.hop ?? 0) - dt);
      const h = game.systems.hand.state, p = game.input.pointer;
      if (!from && p.inside && !p.buttons && Math.hypot(h.x - a.x - 0.2, h.y - a.y - 0.2) < 0.8) { // it stands still to be patted
        a.wait = Math.max(a.wait, 0.8); a.graze = false;
        if (Math.hypot(p.vsx, p.vsy) > 8) a.pat = (a.pat ?? 0) + dt;
        if (a.pat > PAT) { a.pat = -PAT_REST; a.hop = 0.28; game.systems.miracles?.show?.motes.sign(a, 'heart', { up: 14 }); pats++; }
      } else if (a.pat > 0) a.pat = 0; else if (a.pat < 0) a.pat = Math.min(0, a.pat + dt);
      if (a.wait > 0) { a.wait -= dt; pose(herd, a, false); continue; }
      const dx = a.gx - a.x, dy = a.gy - a.y, d = Math.hypot(dx, dy), step = (a.fast > 0 ? herd.run : herd.walk) * dt;
      const nx = a.x + (dx / (d || 1)) * step, ny = a.y + (dy / (d || 1)) * step;
      if (d < step * 2 || !herd.fits(nx + (dx / (d || 1)) * 0.3, ny + (dy / (d || 1)) * 0.3) || Math.abs(floor(nx, ny) - a.z) > 0.6) {
        // Arrived, or the way is blocked: stop and crop the grass, then on to somewhere near the others.
        a.wait = a.fast > 0 ? 0.1 : rnd(1.5, 7);
        a.graze = rng.next() < 0.75;
        a.gx = herd.x + rnd(-herd.r, herd.r); a.gy = herd.y + rnd(-herd.r, herd.r);
        const far = Math.hypot(a.gx - a.x, a.gy - a.y);
        if (far > 2.5) { a.gx = a.x + ((a.gx - a.x) / far) * 2.5; a.gy = a.y + ((a.gy - a.y) / far) * 2.5; }
        pose(herd, a, false);
        continue;
      }
      if (Math.abs(dx - dy) > 0.1 * d) a.flipX = dx - dy < 0;
      a.x = nx; a.y = ny; a.z = floor(nx, ny);
      a.gait += step * 7;
      pose(herd, a, true);
      if (herd.swims && rng.next() < dt * (a.fast > 0 ? 6 : 0.8)) motes.add('ripple', a.x, a.y, a.z, { life: 0.9, size: 5, color: idx('water', 6) });
    }
  }
  function pose(herd, a, walking) {
    const opts = herd.swims ? { dive: !walking && a.graze && a.wait > 0.5 && a.wait % 3 < 1 } : { pose: walking ? 1 + (Math.floor(a.gait) & 1) : a.graze ? 3 : 0, ...(a.black ? { black: true } : null) };
    a.sprite = getSprite(herd.sprite, opts);
  }

  // ---- songbirds

  /** Open ground within `far` of (x, y) but not within `near`, or null. */
  function perchNear(x, y, near, far) {
    for (let k = 0; k < 30; k++) {
      const a = rnd(0, 6.28), d = rnd(near, far), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (land(px, py) && ground(px, py) === GROUND.GRASS && game.world.cover[Math.floor(py) * game.world.w + Math.floor(px)] !== COVER.WOOD && !threat(px, py, BIRD_SHY + 2)) return { x: px, y: py };
    }
    return null;
  }
  function fly(flock, to) {
    flock.up = true; flock.x = to.x; flock.y = to.y;
    for (const b of flock.birds) {
      b.from = [b.x, b.y, b.z];
      b.to = [to.x + rnd(-1.4, 1.4), to.y + rnd(-1.4, 1.4), 0];
      if (!land(b.to[0], b.to[1])) { b.to[0] = to.x; b.to[1] = to.y; }
      b.to[2] = floor(b.to[0], b.to[1]);
      b.t = -rnd(0, 0.35); b.time = Math.hypot(b.to[0] - b.x, b.to[1] - b.y) / rnd(5.5, 7); b.high = rnd(5, 9); b.bend = rnd(-2, 2);
    }
  }
  function moveFlock(flock, dt, mid) {
    if (flock.gone || (!flock.up && Math.hypot(flock.x - mid.x, flock.y - mid.y) > mid.reach * 2)) {
      // Far from what the player looks at: come down somewhere they can see, from off the view.
      const to = perchNear(mid.x, mid.y, 5, mid.reach);
      if (!to) return;
      const side = rng.next() < 0.5 ? 1 : -1;
      for (const b of flock.birds) { b.x = to.x + side * mid.reach * 1.6 + rnd(-2, 2); b.y = to.y - side * mid.reach * 1.2 + rnd(-2, 2); b.z = 14; }
      if (flock.gone) for (const b of flock.birds) { b.x = to.x + rnd(-1.4, 1.4); b.y = to.y + rnd(-1.4, 1.4); b.z = floor(b.x, b.y); }
      const was = flock.gone;
      flock.gone = false;
      if (!was) fly(flock, to); else { flock.x = to.x; flock.y = to.y; }
    }
    if (!flock.up && (threat(flock.x, flock.y, BIRD_SHY) || rng.next() < dt * 0.02)) {
      const to = perchNear(flock.x, flock.y, 9, 18);
      if (to) fly(flock, to);
    }
    let flying = false;
    for (const b of flock.birds) {
      b.px = b.x; b.py = b.y; b.pz = b.z;
      if (flock.up && b.to) {
        b.t += dt;
        const u = Math.min(1, Math.max(0, b.t / b.time)), e = u * u * (3 - 2 * u), arc = 4 * u * (1 - u);
        const nx = b.from[0] + (b.to[0] - b.from[0]) * e + b.bend * arc, ny = b.from[1] + (b.to[1] - b.from[1]) * e - b.bend * arc;
        if (u > 0 && u < 1) b.flipX = nx - ny < b.x - b.y;
        b.x = nx; b.y = ny; b.z = b.from[2] + (b.to[2] - b.from[2]) * e + b.high * Math.sqrt(arc);
        b.sortDepth = u > 0 && u < 1 ? 1e6 : undefined;
        if (u < 1) { flying = true; b.sprite = getSprite('life-songbird', { pose: u > 0 ? 2 + (Math.floor(b.t * 14 + b.gait) % 3) : 0 }); continue; }
        b.to = null;
      }
      const c = (time * 0.7 + b.gait) % 3;
      b.sprite = getSprite('life-songbird', { pose: c < 1 && Math.floor(c * 6) & 1 ? 1 : 0 });
      if (c > 2.9 && rng.next() < 0.3) { const hop = rnd(-0.2, 0.2); if (land(b.x + hop, b.y - hop)) { b.x += hop; b.y -= hop; b.z = floor(b.x, b.y); b.flipX = hop < 0; } }
    }
    if (flock.up && !flying) flock.up = false;
  }

  // ---- the sea

  /** Somewhere on open sea in or near the view, or null. */
  function seaInView(mid) {
    let best = null;
    for (let k = 0; k < 24; k++) {
      const x = mid.x + rnd(-1, 1) * mid.reach, y = mid.y + rnd(-1, 1) * mid.reach;
      if (ground(x, y) === GROUND.DEEP && game.world.inBounds(Math.floor(x), Math.floor(y)) && (!best || Math.hypot(x - mid.x, y - mid.y) < Math.hypot(best.x - mid.x, best.y - mid.y))) best = { x, y };
    }
    return best;
  }
  function moveGulls(dt, mid) {
    if ((seaIn -= dt) <= 0) { seaIn = 1.5; sea = seaInView(mid); }
    for (const g of gulls) {
      g.px = g.x; g.py = g.y; g.pz = g.z;
      if (g.cx === null) { if (!sea) continue; g.cx = sea.x + rnd(-14, 14); g.cy = sea.y - rnd(-14, 14); }
      else if (sea) { g.cx += (sea.x - g.cx) * dt * 0.12; g.cy += (sea.y - g.cy) * dt * 0.12; }
      g.a += g.w * dt;
      g.x = g.cx + Math.cos(g.a) * g.r; g.y = g.cy + Math.sin(g.a) * g.r;
      g.z = 2 + g.h + Math.sin(time * 0.5 + g.gait) * 1.2;
      const right = (-Math.sin(g.a) - Math.cos(g.a)) * g.w; // screen direction of the turn
      g.flipX = right < 0;
      const flap = (time * 0.35 + g.gait) % 1 < 0.45;
      g.sprite = getSprite('life-gull', { pose: flap ? [0, 1, 2, 1][Math.floor(time * 8 + g.gait) & 3] : 1 });
      g.sortDepth = 1e6;
    }
    for (const p of perches) {
      if (p.away > 0) { p.away -= dt; continue; }
      if (!threat(p.x, p.y, 2.6)) continue;
      p.away = 14;
      const g = gulls[rng.int(gulls.length)]; // it joins the ones in the air
      if (g) { g.x = g.px = p.x; g.y = g.py = p.y; g.z = g.pz = p.item.z; g.cx = p.x + 3; g.cy = p.y - 3; }
    }
  }
  function fish(dt, mid) {
    if ((fishIn -= dt) > 0) return;
    fishIn = rnd(1.5, 5);
    const at = seaInView(mid);
    if (at) leap(at.x, at.y);
  }
  const jumps = [];
  let pats = 0;
  /** A fish jumps at (x, y), when that is water. */
  function leap(x, y) {
    if (!water(x, y)) return;
    const z = floor(x, y), dir = rng.next() < 0.5 ? 1 : -1, ring = (u) => motes.add('ripple', x, y, z, { u, life: 1.1, size: 7, color: idx('water', 7) });
    ring(0);
    jumps.push({ x, y, z, t: 0, dir, ring, item: { x: 0, y: 0, z: 0, id: nextId--, sprite: null, flipX: dir < 0 } });
  }
  function moveFish(dt) {
    for (const j of jumps) {
      j.t += dt / 0.75;
      const e = j.t * 0.9 * j.dir * 0.5;
      j.item.x = j.x + e; j.item.y = j.y - e; j.item.z = j.z + 6 * j.t * (1 - j.t);
      j.item.sprite = getSprite('life-fish', { pose: j.t < 0.36 ? 0 : j.t < 0.64 ? 1 : 2 });
      if (j.t >= 1) j.ring(j.dir * 15);
    }
    while (jumps.length && jumps[0].t >= 1) jumps.shift();
  }

  // ---- in the air

  function air(dt, mid, inView) {
    const night = game.renderer.light.now.lamps;
    if ((leafIn -= dt) <= 0) {
      leafIn = 0.16;
      for (let k = 0; k < 12; k++) {
        const t = shedders[rng.int(shedders.length || 1)];
        if (!t || !inView(t, 0)) continue;
        if (!game.world.query({ kind: 'tree', x: t.x, y: t.y, r: 0.3 }).length) continue; // felled
        motes.add('petal', t.x, t.y, game.world.heightAt(t.x, t.y), {
          u: rnd(-8, 8), v: rnd(14, 24), dv: -rnd(5, 9), life: 5, color: SHEDS[t.kind], phase: rnd(0, 4),
          drift: (p) => { p.du = 11 + 8 * Math.sin(p.age * 2.4 + p.phase); if (p.v < 0) { p.v = 0; p.du = p.dv = 0; } },
        });
        break;
      }
    }
    if ((butterflyIn -= dt) <= 0) {
      butterflyIn = 0.3;
      if (night < 0.4 && motes.count('butterfly') < BUTTERFLIES && wild.plants.length) for (let k = 0; k < 40; k++) {
        const f = wild.plants[rng.int(wild.plants.length)];
        if (f.plant !== 'blooms' || !inView(f, 0) || wild.taken(f.x, f.y)) continue;
        motes.add('butterfly', f.x, f.y, f.z, {
          v: 12, life: rnd(8, 16), color: rng.pick([idx('plaster', 7), idx('grain', 6), idx('cloth-player', 6), idx('tile', 5)]), phase: rnd(0, 6),
          drift: (p) => { p.du = 13 * Math.sin(p.age * 1.3 + p.phase) + 9 * Math.sin(p.age * 3.7); p.dv = 8 * Math.cos(p.age * 2.1 + p.phase) + (p.v < 6 ? 12 : p.v > 24 ? -10 : 0); },
        });
        break;
      }
      if (night > 0.6) for (let k = 0; k < 9 && motes.count('firefly') < FIREFLIES; k++) {
        const x = mid.x + rnd(-1, 1) * mid.reach, y = mid.y + rnd(-1, 1) * mid.reach;
        if (!land(x, y) || ground(x, y) !== GROUND.GRASS) continue;
        motes.add('firefly', x, y, floor(x, y), { v: rnd(3, 16), life: rnd(5, 10), color: FIREFLY, glow: true, phase: rnd(0, 6), drift: (p) => { p.du = 6 * Math.sin(p.age * 0.9 + p.phase); p.dv = 4 * Math.cos(p.age * 1.2 + p.phase); } });
      }
    }
  }

  return {
    herds, flocks, gulls, leap,
    /** The grazing or paddling animal within reach of a hand at (x, y), or null. */
    at(x, y) {
      let best = null, bd = 1.1;
      for (const h of herds) for (const a of h.list) { const d = Math.hypot(a.x - x, a.y - y); if (d < bd) { bd = d; best = a; } }
      return best;
    },
    /** How many animals have been patted. */
    get pats() { return pats; },
    clear() { herds.length = flocks.length = gulls.length = perches.length = shedders.length = jumps.length = scares.length = 0; mapHeight = null; sea = null; seaIn = 0; },
    update(dt) {
      const { world, camera, display } = game;
      time += dt;
      if (world.height !== mapHeight) { mapHeight = world.height; layOut(world); }
      if (!world.cover) return;
      // The ground in the middle of the view, and how many tiles reach its edge.
      const s = (camera.y + display.h / 2) / 8 + 4, d = (camera.x + display.w / 2) / 16;
      const mid = { x: (s + d) / 2, y: (s - d) / 2, reach: Math.max(display.w / 32, display.h / 16) };
      const inView = (o, pad) => { const v = camera.worldToView(o.x, o.y, 4); return v.sx > -pad && v.sy > -pad && v.sx < display.w + pad && v.sy < display.h + pad; };
      for (const herd of herds) if (inView(herd, herd.r * 24)) moveHerd(herd, dt);
      for (const f of flocks) moveFlock(f, dt, mid);
      moveGulls(dt, mid);
      fish(dt, mid);
      moveFish(dt);
      air(dt, mid, inView);
      for (const sc of scares) sc.t -= dt;
      while (scares.length && scares[0].t <= 0) scares.shift();
    },
    draw(ctx, alpha) {
      if (game.world.height !== mapHeight) return;
      const put = (a) => {
        if (!a.sprite) return;
        const x = a.px + (a.x - a.px) * alpha, y = a.py + (a.y - a.py) * alpha, z = a.pz + (a.z - a.pz) * alpha + (a.hop > 0 ? 0.6 * Math.sin((a.hop / 0.28) * Math.PI) : 0);
        const vx = (x - y) * 16 - ctx.camX, vy = (x + y - z) * 8 - ctx.camY;
        if (vx < -20 || vy < -20 || vx > ctx.w + 20 || vy > ctx.h + 20) return;
        const it = a.item ?? (a.item = { id: a.id, walks: a.walks });
        it.x = x; it.y = y; it.z = z; it.sprite = a.sprite; it.flipX = a.flipX; it.sortDepth = a.sortDepth;
        ctx.list.push(it);
      };
      for (const h of herds) for (const a of h.list) put(a);
      for (const f of flocks) if (!f.gone) for (const b of f.birds) put(b);
      for (const g of gulls) if (g.cx !== null) put(g);
      for (const p of perches) if (p.away <= 0) ctx.list.push(p.item);
      for (const j of jumps) if (j.item.sprite) ctx.list.push(j.item);
    },
  };
}
