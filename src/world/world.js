// World model: tile grid (height, ground) plus an entity store with a uniform spatial grid.
// Heights are stored per tile and sampled at tile centers: heightAt(x, y) blends the four tile
// centers around (x, y) bilinearly (edges clamp). Move entities with world.move so the spatial
// grid stays correct. Entities are also indexed by kind (an entity's kind never changes after
// spawn), so query({ kind }) with no circle walks that kind alone: with hundreds of villagers and
// thousands of trees on the island of step 2, a full scan per call was a large share of the tick.

const CELL = 4; // spatial grid cell size in tiles

export function createWorld({ w = 64, h = 64 } = {}) {
  let nextId = 1;
  const entities = new Map();
  const byKind = new Map(); // kind -> Set of its entities, in spawn (ascending id) order
  let grid = [];
  let gw = 0, gh = 0;

  const world = {
    w, h,
    seaLevel: 0,
    height: new Uint8Array(w * h),
    ground: new Uint8Array(w * h),
    trees: [],
    rocks: [],
    sites: {},
    /** What grows on each tile (COVER in island.js), or null; and landmarks { kind, x, y }. Looks only. */
    cover: null,
    landmarks: [],
    entities,
    /** Set by the motion layer (src/motion/motion.js) while it runs, else null. moved: entity ->
     * position before its first move this tick; drawnAt(e): where e is drawn, which picking follows. */
    moved: null,
    drawnAt: null,

    /** Island map format: { w, h, seaLevel, height, ground, trees, rocks, sites, cover?, landmarks? }. Clears entities. */
    loadMap(map) {
      const n = map.w * map.h;
      if (map.height.length !== n || map.ground.length !== n) throw new Error('loadMap: height/ground length must be w*h');
      world.w = map.w;
      world.h = map.h;
      world.seaLevel = map.seaLevel ?? 0;
      world.island = map.island ?? 0;
      world.name = map.name ?? null;
      world.sky = map.sky ?? null; world.nature = map.nature ?? null; // src/voyage/weather.js, nature.js
      world.mood = map.mood ?? null; world.flora = map.flora ?? null; // its own colours (art/lut.js) and plants
      world.start = map.start ?? null; // how its villages begin (village setup)
      world.height = Uint8Array.from(map.height);
      world.ground = Uint8Array.from(map.ground);
      world.trees = (map.trees ?? []).map((t, n) => ({ ...t, n })); // n: which of the map's trees it is, for a saved game
      world.rocks = (map.rocks ?? []).map((r) => ({ ...r }));
      world.sites = structuredClone(map.sites ?? {});
      world.cover = map.cover ? Uint8Array.from(map.cover) : null;
      world.landmarks = (map.landmarks ?? []).map((m) => ({ ...m }));
      entities.clear();
      byKind.clear();
      resetGrid();
      return world;
    },

    inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < world.w && ty < world.h; },

    /** { tx, ty, height, ground } or null outside the map. */
    tile(tx, ty) {
      if (!world.inBounds(tx, ty)) return null;
      const i = ty * world.w + tx;
      return { tx, ty, height: world.height[i], ground: world.ground[i] };
    },

    heightAt(x, y) {
      const fx = Math.min(Math.max(x - 0.5, 0), world.w - 1);
      const fy = Math.min(Math.max(y - 0.5, 0), world.h - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(x0 + 1, world.w - 1), y1 = Math.min(y0 + 1, world.h - 1);
      const ax = fx - x0, ay = fy - y0, H = world.height, W = world.w;
      const top = H[y0 * W + x0] * (1 - ax) + H[y0 * W + x1] * ax;
      const bot = H[y1 * W + x0] * (1 - ax) + H[y1 * W + x1] * ax;
      return top * (1 - ay) + bot * ay;
    },

    // ---- entities
    spawn(kind, props = {}) {
      const e = { x: 0, y: 0, ...props, id: nextId++, kind };
      if (e.z === undefined) e.z = world.heightAt(e.x, e.y);
      entities.set(e.id, e);
      let set = byKind.get(kind);
      if (!set) byKind.set(kind, (set = new Set()));
      set.add(e);
      e._cell = cellIndex(e.x, e.y);
      grid[e._cell].add(e);
      return e;
    },
    remove(id) {
      const e = entities.get(id);
      if (!e) return false;
      grid[e._cell].delete(e);
      entities.delete(id);
      byKind.get(e.kind)?.delete(e);
      return true;
    },
    /** The id the next entity gets. */
    get nextId() { return nextId; },
    set nextId(v) { nextId = v; },
    get(id) { return entities.get(id); },
    /** Set an entity's position and keep the spatial grid in step. */
    move(e, x, y, z = e.z) {
      if (world.moved && !world.moved.has(e)) world.moved.set(e, [e.x, e.y, e.z]);
      e.x = x; e.y = y; e.z = z;
      const c = cellIndex(x, y);
      if (c !== e._cell) { grid[e._cell].delete(e); grid[c].add(e); e._cell = c; }
    },
    /** query({ kind, x, y, r }): kind filter and/or circle (tile units). Ascending id order. */
    query({ kind, x, y, r } = {}) {
      const out = [];
      const test = (e) => (kind === undefined || e.kind === kind) &&
        (r === undefined || (e.x - x) ** 2 + (e.y - y) ** 2 <= r * r);
      if (r === undefined) {
        if (kind !== undefined) return [...(byKind.get(kind) ?? [])];
        for (const e of entities.values()) if (test(e)) out.push(e);
        return out;
      }
      const cx0 = clampC(Math.floor((x - r) / CELL), gw), cx1 = clampC(Math.floor((x + r) / CELL), gw);
      const cy0 = clampC(Math.floor((y - r) / CELL), gh), cy1 = clampC(Math.floor((y + r) / CELL), gh);
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++)
          for (const e of grid[cy * gw + cx]) if (test(e)) out.push(e);
      return out.sort((a, b) => a.id - b.id);
    },
  };

  function clampC(c, n) { return Math.min(Math.max(c, 0), n - 1); }
  function cellIndex(x, y) {
    return clampC(Math.floor(y / CELL), gh) * gw + clampC(Math.floor(x / CELL), gw);
  }
  function resetGrid() {
    gw = Math.ceil(world.w / CELL);
    gh = Math.ceil(world.h / CELL);
    grid = Array.from({ length: gw * gh }, () => new Set());
  }
  resetGrid();
  return world;
}
