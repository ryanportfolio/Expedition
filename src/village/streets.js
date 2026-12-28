// Streets: the paths between a town's buildings, worked out from where its buildings stand and worn by
// the feet that use them.
//
// Layout. Each finished building has a doorstep (the free tile in front of it). The doorsteps of a
// village are joined one after another, oldest building first, by the shortest way over free land to
// the nearest street already there; a way that keeps straight beats one that turns, and one round a
// tree beats one through it. Nothing is stored between layouts but the wear, so the same buildings
// always give the same streets.
//
// Wear. Every villager who steps on a street tile adds to its wear. A fresh street is a faint line in
// the grass, then trodden earth, then cobbles where most people pass (WEAR). Villagers walk faster on
// a street and choose their way along it (factors(), used by path.js).
//
// draw() paints the tiles over the ground, before anything that stands on it.
import { surfaceHeights } from '../terrain/cache.js';
import { getSprite } from '../art/registry.js';

/** Footfalls at which a tile shows as trodden earth, and as cobbles. */
export const WEAR = { earth: 14, cobble: 150 };
/** What crossing a tile costs a walker, against plain ground. */
const FACTOR = { street: 0.62, dirt: 0.8, building: 2.6, field: 1.5 };
const MAX_COST = 60; // a doorstep farther than this from any street stays on its own
const TURN = 0.35, TREE = 5, ROCK = 9;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export function createStreets(world, paths) {
  let W = 0, N = 0, mapRef = null, surf = null;
  let on = new Uint8Array(0); // 0 none, 1 the player's, 2 the rival's
  let wear = new Float32Array(0), taken = new Uint8Array(0);
  let cost = new Float64Array(0), from = new Int32Array(0), dir = new Int8Array(0), seen = new Int32Array(0), mark = 0;
  let tiles = []; // street tile indices, back to front
  let looks = [], looksAt = -1; // each tile's sprite, picked afresh now and then
  let paved = new Set(); // tiles the player laid a path on
  const joined = new Set(); // ids of buildings whose doorstep is on a street

  function sync() {
    if (mapRef === world.height && N === world.w * world.h) return;
    mapRef = world.height; W = world.w; N = W * world.h; surf = surfaceHeights(world);
    on = new Uint8Array(N); wear = new Float32Array(N); taken = new Uint8Array(N);
    cost = new Float64Array(N); from = new Int32Array(N); dir = new Int8Array(N); seen = new Int32Array(N); mark = 0;
    tiles = []; joined.clear(); paved = new Set();
  }

  const free = (x, y) => paths.walkable(x, y) && !taken[y * W + x];
  const level = (a, b) => Math.abs(world.height[a] - world.height[b]) <= 1;

  /** The tile in front of building b's door, else the nearest free one round it going clockwise; -1 for none. */
  function doorstep(b) {
    const ring = [];
    for (let k = 0; k < b.fw; k++) ring.push([b.tx + k, b.ty + b.fh]);
    for (let k = b.fh - 1; k >= 0; k--) ring.push([b.tx + b.fw, b.ty + k]);
    for (let k = 0; k < b.fh; k++) ring.push([b.tx - 1, b.ty + k]);
    for (let k = 0; k < b.fw; k++) ring.push([b.tx + k, b.ty - 1]);
    for (const [x, y] of ring) if (free(x, y)) return y * W + x;
    return -1;
  }

  /** Lays a street from tile `start` to the nearest street of `who`. False when none is in reach. */
  function join(start, who, slow) {
    if (on[start] === who) return true;
    mark++;
    const open = [start];
    cost[start] = 0; from[start] = -1; dir[start] = -1; seen[start] = mark;
    while (open.length) {
      let m = 0;
      for (let k = 1; k < open.length; k++) if (cost[open[k]] < cost[open[m]] || (cost[open[k]] === cost[open[m]] && open[k] < open[m])) m = k;
      const i = open[m];
      open[m] = open[open.length - 1]; open.pop();
      if (on[i] === who) {
        for (let j = from[i]; j >= 0; j = from[j]) on[j] = who;
        return true;
      }
      const x = i % W, y = (i - x) / W;
      for (let k = 0; k < 4; k++) {
        const nx = x + D4[k][0], ny = y + D4[k][1], j = ny * W + nx;
        if (!free(nx, ny) || !level(i, j)) continue;
        const c = cost[i] + (world.ground[j] === 4 ? 0.8 : 1) + (slow.get(j) ?? 0) + (dir[i] >= 0 && dir[i] !== k ? TURN : 0);
        if (c > MAX_COST || (seen[j] === mark && cost[j] <= c + 1e-9)) continue;
        if (seen[j] !== mark || !open.includes(j)) open.push(j);
        cost[j] = c; from[j] = i; dir[j] = k; seen[j] = mark;
      }
    }
    return false;
  }

  /** Lays the streets of both villages afresh for the buildings standing now. */
  function lay(buildings) {
    sync();
    on.fill(0); taken.fill(0); joined.clear();
    for (const b of buildings) if (b.tx !== undefined && b.stage !== 'wrecked')
      for (let y = b.ty; y < b.ty + b.fh; y++) for (let x = b.tx; x < b.tx + b.fw; x++) taken[y * W + x] = b.type === 'field' ? 2 : 1;
    const slow = new Map();
    for (const t of world.query({ kind: 'tree' })) if (!t.held) slow.set(Math.floor(t.y) * W + Math.floor(t.x), TREE);
    for (const r of world.query({ kind: 'rock' })) if (!r.held) slow.set(Math.floor(r.y) * W + Math.floor(r.x), ROCK);
    for (const [who, owner] of [[1, 'player'], [2, 'rival']]) {
      let first = true;
      for (const b of buildings) {
        if ((b.home ?? b.owner) !== owner || b.stage !== 'done' || !(b.hp > 0) || b.tx === undefined) continue;
        const d = doorstep(b);
        if (d < 0) continue;
        if (first) { on[d] = who; first = false; joined.add(b.id); continue; }
        if (join(d, who, slow)) joined.add(b.id);
      }
    }
    looksAt = -1;
    for (const i of paved) if (!taken[i]) { on[i] = 1; wear[i] = Math.max(wear[i], WEAR.cobble * 2); } else paved.delete(i);
    tiles = [];
    for (let i = 0; i < N; i++) if (on[i]) tiles.push(i);
    tiles.sort((a, b) => (a % W) + Math.floor(a / W) - (b % W) - Math.floor(b / W) || a - b);
  }

  /** Per tile cost factors for the villagers' paths. */
  function factors() {
    const f = new Float32Array(N).fill(1);
    for (let i = 0; i < N; i++) if (on[i]) f[i] = FACTOR.street; else if (taken[i]) f[i] = taken[i] === 2 ? FACTOR.field : FACTOR.building; else if (world.ground[i] === 4) f[i] = FACTOR.dirt; // the old road
    return f;
  }

  /** 0 bare ground, 1 a faint line, 2 trodden earth, 3 cobbles. A tile takes half its wear from the
   * street tiles beside it, so a street changes along its length and not tile by tile. */
  function stage(i) {
    if (!on[i]) return 0;
    let sum = 0, n = 0;
    for (const [dx, dy] of D4) { const j = i + dy * W + dx; if (on[j]) { sum += wear[j]; n++; } }
    const w = n ? (wear[i] + sum / n) / 2 : wear[i];
    return w >= WEAR.cobble ? 3 : w >= WEAR.earth ? 2 : 1;
  }

  return {
    lay, factors, stage, joined,
    on: (i) => on[i] > 0,
    /** True when a house, or a site for one, stands on tile i (a field does not count). */
    field: (i) => taken[i] === 2,
    built: (i) => taken[i] === 1,
    step(i) { if (on[i]) wear[i]++; },
    get tiles() { return tiles; },
    /** Lays a path on tile i, or takes it up again. */
    pave(i) { sync(); if (paved.has(i)) { paved.delete(i); wear[i] = 0; } else paved.add(i); },
    paved: (i) => paved.has(i),
    clear() { mapRef = null; sync(); },
    save: () => ({ on, wear, taken, tiles, joined, paved }),
    load(s) {
      mapRef = null;
      sync();
      ({ on, wear, taken, tiles } = s);
      paved = s.paved ?? new Set();
      for (const id of s.joined) joined.add(id);
      looksAt = -1;
    },
    /** Draws the streets in view; `time` in sim seconds. Sprites are picked again every other second. */
    draw(ctx, time) {
      if (mapRef !== world.height) return;
      const beat = Math.floor(time / 2);
      if (beat !== looksAt || looks.length !== tiles.length) { looksAt = beat; looks = tiles.map(lookOf); }
      for (let k = 0; k < tiles.length; k++) {
        const i = tiles[k], x = i % W, y = (i - x) / W;
        const vx = (x - y) * 16 - ctx.camX, vy = (x + y - surf[i]) * 8 - ctx.camY;
        if (vx >= -16 && vx <= ctx.w + 16 && vy >= -16 && vy <= ctx.h) ctx.blit(looks[k], vx, vy);
      }
    },
  };

  /** The sprite of street tile i: how worn it is, and which tiles round it are street too. */
  function lookOf(i) {
    const x = i % W, y = (i - x) / W;
    let m = 0;
    for (let k = 0; k < 8; k++) {
      const j = i + AROUND[k][1] * W + AROUND[k][0];
      // Along the street a step up or down is fine; a yard's corner must be level.
      if (on[j] && (k < 4 ? level(i, j) : surf[j] === surf[i])) m |= 1 << k;
    }
    return getSprite('street', { m, st: stage(i), v: (x * 7 + y * 13) & 3, owner: on[i] === 2 ? 'rival' : 'player' });
  }
}
/** Neighbours in the order of the street sprite's bits: +x, +y, -x, -y, then the corners between them. */
const AROUND = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
