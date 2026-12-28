// The stage the tales play on (src/tales/director.js): finds room for them on the live island, brings on
// their people, animals and things, walks them about, and hands out what a tale earns.
//
// Nobody in a tale is a villager until they join the town, so the village sim never feeds, counts or
// orders them. Their kinds are 'guest' (people), 'beast', 'relic' (things), 'keepsake' and 'scroll'; the
// hand lifts whatever has `grabbable`, as anywhere. `role` is their part, `tale` the id of the tale.
//
// Every place comes from the world as it is now: the town may have grown over any spot by the next tale.
// Random draws come from a stream of the stage's own, seeded by one draw from game.rng when the first
// tale begins, so a game without tales draws nothing.
import { createRng } from '../engine/rng.js';
import { VILLAGE as T, STOCK_KINDS } from '../village/config.js';
import { storeRoom } from '../village/sim.js';
import { liveRocks } from '../systems/terrain.js';
import { jettyTile } from '../scenery/wild.js';
import { COVER } from '../world/island.js';
import * as bloom from 'pixelfx/fx/ui/confetti';
import * as feathers from 'pixelfx/fx/holy/feather-burst';
import * as rays from 'pixelfx/fx/holy/heal-aoe';

const FX = { bloom, feathers, rays };
const DUST = { puff: { n: 8, power: 1 }, smoke: { n: 22, power: 1.9 } };
/** Landmarks that stand on the ground; the others are where animals live. */
const STANDS = new Set(['oldtree', 'stones', 'spring', 'shrine', 'wreck']);
const DIZZY = 2.6; // s someone thrown lies on the ground
const HARD = 9; // landing speed that knocks someone down
const WALK = 1.7;

export function createStage(game) {
  const { world, events } = game;
  const folk = new Set(); // everyone and everything of a tale that moves by itself
  let rng = null;

  const sim = () => (game.systems.village?.ready ? game.systems.village.sim : null);
  const live = (e) => !!e && world.get(e.id) === e;
  const free = (e) => live(e) && !e.held && !e.airborne && !e.sinking;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ground = (x, y) => world.heightAt(x, y);
  const isWater = (x, y) => { const t = world.tile(Math.floor(x), Math.floor(y)); return !t || t.ground <= 1; };
  const walkable = (x, y) => !!sim()?.paths.walkable(Math.floor(x), Math.floor(y));
  const tileOf = (x, y) => Math.floor(y) * world.w + Math.floor(x);

  const c = {
    game, world, folk, live, free, dist, ground, isWater, walkable, sim,
    get rng() { return (rng ??= createRng(1 + game.rng.int(0x7ffffffe))); },
    /** Where the stage's own dice stand, or null before the first roll. */
    get dice() { return rng?.state ?? null; },
    set dice(v) { rng = null; if (Number.isInteger(v)) { rng = createRng(1); rng.state = v; } },
    /** The middle of the player's town. */
    get home() { const v = sim()?.village('player'); return v ? { x: v.cx, y: v.cy } : null; },
    get giant() { const e = game.systems.creature?.entity; return live(e) ? e : null; },
    /** The rival village's middle while it is still the rival's, else null. */
    get rival() {
      const v = sim()?.village('rival');
      return v && !game.state.won && world.query({ kind: 'villager' }).some((o) => o.owner === 'rival') ? { x: v.cx, y: v.cy } : null;
    },

    // ---------------------------------------------------------------- places
    /** Tiles from (x, y) to the nearest building's edge, looking `r` tiles round. */
    toBuilding(x, y, r = 6) {
      let d = Infinity;
      for (const b of world.query({ kind: 'building', x, y, r: r + 3 })) {
        const tx = b.tx ?? b.x, ty = b.ty ?? b.y;
        d = Math.min(d, Math.hypot(Math.max(tx - x, 0, x - tx - (b.fw ?? 0)), Math.max(ty - y, 0, y - ty - (b.fh ?? 0))));
      }
      return d;
    },
    /** Open ground: walkable, `build` tiles off every building, `room` off every tree, rock and thing of a tale. */
    open(x, y, { build = 2, room = 1 } = {}) {
      if (!walkable(x, y) || world.ground[tileOf(x, y)] > 4 || c.toBuilding(x, y, build) < build) return false;
      if (world.query({ kind: 'tree', x, y, r: room }).length || liveRocks(world).some((r) => Math.hypot(r.x - x, r.y - y) < room)) return false;
      for (const m of world.landmarks ?? []) if (STANDS.has(m.kind) && Math.hypot(m.x - x, m.y - y) < room + 2.2) return false;
      for (const kind of ['relic', 'keepsake', 'guest']) if (world.query({ kind, x, y, r: room }).length) return false;
      return true;
    },
    /** Not behind a tree or a house as the player sees it: nothing tall stands close in front. */
    inView(x, y) {
      for (const o of world.query({ x, y, r: 8 })) {
        if (o.kind !== 'tree' && o.kind !== 'building') continue;
        const down = o.x - x + o.y - y, side = Math.abs(o.x - x - (o.y - y));
        const [deep, wide] = o.kind === 'tree' ? (o.species === 'willow' ? [5.6, 2] : [4.6, 1.4]) : o.type === 'temple' ? [10, 3.4] : [6.4, 2.8];
        if (o.type !== 'field' && o.type !== 'garden' && down > 0 && down < deep && side < wide) return false;
      }
      return true;
    },
    /** The first of `offs` ([dx, dy] from p) where someone can stand in plain sight on p's level, else p. */
    beside(p, offs, room = 0.7) {
      for (const [dx, dy] of offs) {
        const x = p.x + dx, y = p.y + dy;
        if (c.open(x, y, { build: 0.8, room }) && Math.abs(ground(x, y) - ground(p.x, p.y)) <= 1 && c.inView(x, y)) return { x, y };
      }
      return { x: p.x, y: p.y };
    },
    /** Grass all round, no road or sand. */
    /** No reeds here nor just in front, as the player sees it: a small animal would be lost in them. */
    bare: (x, y) => [[0, 0], [1, 0], [0, 1], [1, 1]].every(([a, b]) => world.cover?.[tileOf(x + a, y + b)] !== COVER.LUSH),
    onGrass(x, y, r = 1) {
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (world.ground[tileOf(x + i, y + j)] !== 3) return false;
      return true;
    },
    /** A lane from (x, y) along unit vector d, tiles `from`..`to`, open and nearly level. */
    lane(x, y, d, from, to, o) {
      const z = ground(x, y);
      for (let k = from; k <= to; k++) {
        const px = x + d.x * k, py = y + d.y * k;
        if (!c.open(px, py, o) || Math.abs(ground(px, py) - z) > 1.2) return false;
      }
      return true;
    },
    /** A random open spot `near`..`far` tiles from `from` (the town) that people can walk to and that
     * passes fits(x, y), or null. Never on the rival's land. */
    spot({ from = c.home, near = 5, far = 12, build = 2, room = 1, fits = null, tries = 500 } = {}) {
      const s = sim(), h = c.home;
      if (!s || !from || !h) return null;
      const r = s.village('rival'), gate = c.gate();
      if (gate === null) return null;
      for (let i = 0; i < tries; i++) {
        const a = c.rng.next() * Math.PI * 2, d = near + (far - near) * Math.sqrt(c.rng.next());
        const x = Math.floor(from.x + Math.cos(a) * d) + 0.5, y = Math.floor(from.y + Math.sin(a) * d) + 0.5;
        if (r && Math.hypot(r.cx - x, r.cy - y) < 16) continue;
        if (!c.open(x, y, { build, room }) || !c.inView(x, y) || (fits && !fits(x, y))) continue;
        if (Number.isFinite(s.paths.distance(tileOf(x, y), gate))) return { x, y };
      }
      return null;
    },
    /** Share of the tiles within r of (x, y) that have `cover` (a COVER name). */
    covered(x, y, cover, r = 2) {
      let n = 0, all = 0;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { all++; if (world.cover?.[tileOf(x + i, y + j)] === COVER[cover]) n++; }
      return n / all;
    },
    /** The nearest places to `from` (the town), `near`..`far` tiles off, that pass `is(x, y)` (a quick
     * test of the lie of the land), are open and can be walked to: one of the first few, or null. */
    nearest({ from = c.home, near = 4, far = 40, is, build = 2, room = 1, fits = null, few = 8 }) {
      const h = c.home, found = [], r = sim()?.village('rival');
      if (!h || !from) return null;
      const gate = c.gate();
      if (gate === null) return null;
      const cx = Math.floor(from.x), cy = Math.floor(from.y);
      const ring = [];
      for (let q = Math.ceil(-far); q <= far; q++) for (let p = Math.ceil(-far); p <= far; p++) { const d = Math.hypot(p, q); if (d >= near && d <= far && world.inBounds(cx + p, cy + q)) ring.push([d, p, q]); }
      ring.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
      for (const [, p, q] of ring) {
        const x = cx + p + 0.5, y = cy + q + 0.5;
        if (!is(x, y) || (r && Math.hypot(r.cx - x, r.cy - y) < 16)) continue;
        if (!c.open(x, y, { build, room }) || !c.inView(x, y) || (fits && !fits(x, y))) continue;
        if (Number.isFinite(sim().paths.distance(tileOf(x, y), gate))) found.push({ x, y });
        if (found.length >= few) break;
      }
      return found.length ? found[c.rng.int(found.length)] : null;
    },
    /** A tile in the middle of town that every walkable place is reached from, or null. */
    gate() {
      const h = c.home;
      for (let ring = 0; ring < 5; ring++) for (let k = 0; k < 8; k++) {
        const x = h.x + Math.cos(k * 0.785) * ring, y = h.y + Math.sin(k * 0.785) * ring;
        if (walkable(x, y)) return tileOf(x, y);
      }
      return null;
    },
    /** Is (x, y) in the picture the game opens with, clear of the panels round it? */
    opening(x, y, wide = 15) {
      const v = world.sites?.view ?? c.home, d = x - y - (v.x - v.y), s = x + y - v.x - v.y;
      return Math.abs(d) < wide && s > -13 && s < 13;
    },
    /** Free ground nearest (x, y). */
    nearestLand(x, y, R = 30) {
      for (let r = 0; r <= R; r++) for (let k = 0; k < Math.max(1, r * 6); k++) {
        const a = (k / Math.max(1, r * 6)) * Math.PI * 2, px = Math.floor(x + Math.cos(a) * r) + 0.5, py = Math.floor(y + Math.sin(a) * r) + 0.5;
        if (walkable(px, py)) return { x: px, y: py };
      }
      return null;
    },
    /** Open water off a beach, beside the jetty if the town has one: { water: {x, y}, sand: {x, y} } or null. */
    shore() {
      const h = c.home, j = jettyTile(world), gate = c.gate();
      if (!h || gate === null) return null;
      const from = j ? { x: j.x + 0.5, y: j.y + 0.5 } : h;
      let best = null, bd = Infinity;
      for (let y = 4; y < world.h - 4; y++) for (let x = 4; x < world.w - 4; x++) {
        if (world.ground[tileOf(x, y)] !== 2) continue;
        const d = Math.hypot(x + 0.5 - from.x, y + 0.5 - from.y);
        if (d >= bd || (j && d < 5)) continue;
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [-1, 1], [1, -1], [-1, -1]]) {
          if (![2, 3, 4, 5].every((k) => isWater(x + dx * k, y + dy * k)) || !walkable(x - dx, y - dy)) continue;
          const water = { x: x + 0.5 + dx * 3.6, y: y + 0.5 + dy * 3.6 }, sand = { x: x + 0.5 - dx * 0.5, y: y + 0.5 - dy * 0.5 };
          if (c.toBuilding(sand.x, sand.y, 3) < 2.5 || !c.inView(water.x, water.y) || !c.inView(sand.x, sand.y)) continue;
          if (!Number.isFinite(sim().paths.distance(tileOf(x, y), gate))) continue;
          best = { water, sand };
          bd = d;
          break;
        }
      }
      return best;
    },

    // ---------------------------------------------------------------- the cast
    /** Brings something on. opts.art = [sprite name, options] for a thing that keeps one picture. */
    add(t, role, kind, x, y, opts = {}) {
      const e = world.spawn(kind, {
        x, y, z: opts.z ?? ground(x, y), vx: 0, vy: 0, vz: 0, tale: t?.id ?? null, role, part: role, grabbable: true, flammable: false,
        post: { x, y }, facing: 'se', mood: 'idle', dizzy: 0, gait: 0, moving: false, path: null, soot: false, ...opts,
      });
      e.baseZ ??= e.z;
      if (kind === 'scroll') e.sortDepth = 1e6; // drawn over, and pressed before, whatever stands in front
      if (t) t.cast[role] = e;
      folk.add(e);
      return e;
    },
    remove(e) { if (e) { folk.delete(e); if (world.get(e.id) === e) world.remove(e.id); } }, // after a load its number may be somebody else's
    /** The same one again, somewhere else: what fell in the sea is on its way to being removed by the hand. */
    again(t, e, x, y, z = undefined) {
      const { id, _cell, kind, ...rest } = e;
      c.remove(e);
      const n = world.spawn(kind, { ...rest, x, y, z: z ?? ground(x, y), vx: 0, vy: 0, vz: 0, held: false, airborne: false, sinking: false, path: null });
      n.baseZ = n.z;
      if (t) t.cast[e.role] = n;
      folk.add(n);
      return n;
    },
    /** Sends e walking (over land it can walk on); `then` runs when it arrives. */
    go(e, x, y, { speed = WALK, then = null, direct = false } = {}) {
      const s = sim(), way = [];
      if (!direct && s && Math.hypot(x - e.x, y - e.y) > 1.5 && walkable(e.x, e.y) && walkable(x, y)) {
        const p = s.paths.find(tileOf(e.x, e.y), tileOf(x, y));
        if (p) for (let i = 1; i < p.length - 1; i++) way.push([(p[i] % world.w) + 0.5, ((p[i] / world.w) | 0) + 0.5]);
      }
      way.push([x, y]);
      e.path = { way, i: 0, speed, then };
    },
    face(e, x, y) { const dx = x - e.x, dy = y - e.y; if (Math.abs(dx) + Math.abs(dy) > 0.05) e.facing = (dx + dy >= 0 ? 's' : 'n') + (dx - dy >= 0 ? 'e' : 'w'); },
    /** Off home: into the nearest of the town's doors, then gone. */
    leave(e, speed = WALK) {
      if (!live(e)) return;
      e.leaving = true; e.mood = 'idle'; e.grabbable = false;
      let door = null, bd = Infinity;
      for (const b of world.query({ kind: 'building' })) if (b.owner === 'player' && b.type === 'house' && b.stage === 'done' && dist(b, e) < bd) { bd = dist(b, e); door = b; }
      const to = door ?? c.home;
      if (!to || !walkable(e.x, e.y)) { c.poof(e); return; }
      c.go(e, Math.floor(to.x) + 0.5, Math.floor(to.y) + 0.5, { speed, then: () => c.remove(e) });
    },
    poof(e) { c.fx('puff', e.x, e.y, e.z); c.remove(e); },
    /** e becomes one of the player's people. */
    settle(e) {
      const at = walkable(e.x, e.y) ? e : c.nearestLand(e.x, e.y) ?? c.home;
      c.remove(e);
      return c.settler(at.x, at.y);
    },
    settler: (x, y) => world.spawn('villager', { x, y, vx: 0, vy: 0, vz: 0, owner: 'player', hp: 1, flammable: false, grabbable: true, burning: 0 }),

    /** One tick of everything on stage. */
    step(dt) {
      for (const e of folk) {
        if (!live(e)) { folk.delete(e); continue; }
        if (e.held || e.airborne || e.sinking) { e.path = null; e.moving = false; continue; }
        if (e.bob && e.afloat) { world.move(e, e.x, e.y, e.baseZ + Math.sin(game.clock.time * 2.1) * 0.16); continue; }
        if (e.dizzy > 0) { e.dizzy -= dt; e.moving = false; if (e.dizzy <= 0) e.onUp?.(); continue; }
        const p = e.path;
        e.moving = !!p;
        if (p) {
          const [x, y] = p.way[p.i], dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy), step = p.speed * dt;
          c.face(e, x, y);
          e.gait += step;
          if (d <= step) { world.move(e, x, y, ground(x, y)); if (++p.i >= p.way.length) { e.path = null; p.then?.(); } }
          else { const nx = e.x + (dx / d) * step, ny = e.y + (dy / d) * step; world.move(e, nx, ny, ground(nx, ny)); }
        } else if (e.mood === 'cheer' && e.look === 'child') {
          world.move(e, e.x, e.y, ground(e.x, e.y) + Math.abs(Math.sin(game.clock.time * 7 + e.id)) * 0.55);
        } else if (e.hop) { world.move(e, e.x, e.y, ground(e.x, e.y)); e.hop = false; }
        if (e.mood === 'cheer' && e.look === 'child') e.hop = true;
      }
    },
    /** What happens to anyone the hand lets go of, unless their tale has other plans: knocked flat by a
     * hard landing, then back to their place. */
    comeBack(t, e, p) {
      if (p.water) { const at = c.nearestLand(e.x, e.y); if (at) e = c.again(t, e, at.x, at.y); else return; }
      if (e.kind !== 'guest' && e.kind !== 'beast') return;
      const back = () => {
        c.go(e, e.post.x, e.post.y);
        if (e.path.way.length <= 18) return; // the long way round a river or a cliff: it is simply back
        e.path = null; c.fx('puff', e.x, e.y); world.move(e, e.post.x, e.post.y, ground(e.post.x, e.post.y)); c.fx('puff', e.x, e.y);
      };
      if (p.thrown && p.speed > HARD) { e.dizzy = DIZZY; e.onUp = back; } else back();
    },

    // ---------------------------------------------------------------- show and reward
    fx(name, x, y, z = ground(x, y)) {
      if (DUST[name]) game.motion?.enabled && game.motion.dust(x, y, z, DUST[name]);
      else if (FX[name]) game.fx.spawn(FX[name], { x, y, z, seed: c.rng.int(1e6) });
    },
    /** Puts n of a resource in the fullest-hearted store with room, else in a pile at (x, y). */
    stock(kind, n, x, y) {
      if (!STOCK_KINDS.includes(kind)) return;
      const b = world.query({ kind: 'building' }).find((o) => o.type === 'store' && o.owner === 'player' && o.stage === 'done' && o.hp > 0 && storeRoom(o, kind) >= n);
      if (b) { b[kind] += n; return; }
      const at = isWater(x, y) ? c.nearestLand(x, y) : { x, y };
      if (at) world.spawn(kind, { x: at.x, y: at.y, vx: 0, vy: 0, vz: 0, amount: n, grabbable: true, carriedBy: null, madeBy: 'village' });
    },
    worship(n) { game.state.power = Math.min(T.powerCap, (game.state.power ?? 0) + n); },
    /** A free spot by the town square for something to keep. */
    square() { return c.spot({ near: 2.5, far: 7, build: 1.3, room: 1.4 }) ?? c.spot({ near: 5, far: 14, build: 1, room: 1 }); },
    keepsake(what, tip) {
      const at = c.square();
      if (!at) return null;
      const e = c.add(null, 'keepsake', 'keepsake', at.x, at.y, { art: ['tale-keep', { what }], tip });
      c.fx('rays', at.x, at.y);
      return e;
    },
    /** A thing of a tale that is over stays where it is, for good. */
    keep(e, tip) { if (live(e)) { e.tale = null; e.role = 'keepsake'; e.tip = tip; e.grabbable = true; } },
    /** Keepsakes stay out of the sea and out from under new buildings. */
    tidy() {
      for (const e of folk) {
        if (e.role !== 'keepsake' || !free(e) || e.afloat) continue;
        if (c.toBuilding(e.x, e.y, 1) > 0 && !isWater(e.x, e.y)) continue;
        const at = c.square();
        if (at) world.move(e, at.x, at.y, ground(at.x, at.y));
      }
    },
    reset() { folk.clear(); rng = null; },
    emit: (type, p) => events.emit(type, p),
  };
  return c;
}
