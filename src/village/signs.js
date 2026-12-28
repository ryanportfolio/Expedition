// How a town shows what it is like to live in, drawn on the map with no words (looks only: nothing here
// touches the sim or draws from game.rng).
//
//   wants      a few of the player's people think of the thing they miss, in a picture bubble; more
//              of them the more they miss it
//   homeless   a campfire near the middle, with a bedroll for each person without a bed (up to six)
//   happy      strings of pennants from roof to roof, more the happier; notes rising from the taverns,
//              where people dance (src/systems/village.js picks their pose)
//   evenings   a bonfire where people sit; a pool of light round it and under each watchman's lantern
//   a birth    a goose flies in with a bundle, sets it down at the door and leaves; hearts over the roof
//   a death    a stone in the grass behind the temple, with the flowers people lay there
//   proud      the town that outshines the other flies flags from its finest roofs, which glint
import { getSprite } from '../art/registry.js';
import { BUBBLE } from '../art/painters/ui.js';
import { hash32 } from '../terrain/noise.js';
import { idx } from '../art/palette.js';
import { isDark } from './day.js';
import { COLORS } from '../miracles/motes.js';

/** Mood from which a town puts up pennants and dances. */
export const HAPPY = 0.75;
const MAX_STRINGS = 12, MAX_THINKERS = 2, THINK = 6; // seconds a thought lasts, with a pause at its end
const LAYOUT_EVERY = 1; // seconds between looks at the buildings
const TALL = new Set(['temple', 'villa', 'tavern', 'shrine']);
const ROOFED = new Set(['house', 'villa', 'tavern']);
const HEAD = 18; // px from a villager's feet to the bubble over their head
const EAVES = 23, REACH = 0.55; // where a string is tied: px up, and tiles from the middle of the house
const OWNERS = ['player', 'rival'];
const FLAGS = {
  player: [idx('heart', 5), idx('grain', 6), idx('cloth-player', 5), idx('plaster', 7)],
  rival: [idx('copper', 5), idx('ui-parchment', 7), idx('clay', 6), idx('copper', 3)],
};

export function createSigns(game, sim) {
  const { world } = game;
  let at = -1;
  let strings = { player: [], rival: [] }, tall = { player: [], rival: [] }, taverns = [];
  const items = [];
  let used = 0;

  /** A draw list item that paints itself, reused from frame to frame. */
  function push(ctx, x, y, z, depth, draw, a, b) {
    const it = items[used] ?? (items[used] = { id: -5000000 - used });
    used++;
    Object.assign(it, { x, y, z, sortDepth: depth, draw, a, b });
    ctx.list.push(it);
  }

  // ---- births and buckets: pictures started by an event, kept here only while they play
  const flights = []; // geese on the wing: { x, y, z, t0, dur, side }
  const motes = () => game.systems.miracles?.show?.motes;
  const AWAY = 3.2; // seconds a goose takes to leave
  game.events.on('child-coming', ({ buildingId, in: dur }) => {
    const b = world.get(buildingId);
    if (!b) return;
    if (flights.length > 12) flights.shift();
    flights.push({ x: b.x - 0.3, y: b.y + b.fh / 2 + 0.4, z: b.z ?? 0, t0: game.clock.time, dur, side: b.id & 1 ? 1 : -1 });
    for (let k = 0; k < 3; k++) motes()?.sign({ x: b.x + (k - 1) * 0.32, y: b.y - (k - 1) * 0.32, z: b.z ?? 0 }, 'heart', { life: 1.7, wait: 0.2 + k * 0.75, up: 30 + (k & 1) * 6 });
  });
  game.events.on('bucket', ({ x, y, z, tx, ty }) => {
    const m = motes();
    if (!m) return;
    const d = Math.hypot(tx - x, ty - y) || 1, ux = (tx - x) / d, uy = (ty - y) / d, du = (ux - uy) * 16, dv = -(ux + uy) * 8;
    for (let k = 0; k < 9; k++) m.make({ x, y, z, u: du * 0.5, v: 9 + m.rnd(1) * 3, du: du * (1.6 + m.rnd(2) * 2), dv: 38 + dv * 1.5 + m.rnd(4) * 26, fall: 150, floor: -4, life: 0.8, size: m.rnd(5) < 0.4 ? 2 : 1, colors: COLORS.water, depth: 1 });
    for (let k = 0; k < 4; k++) m.make({ x: tx, y: ty, z, u: (m.rnd(6) - 0.5) * 22, v: 10 + m.rnd(7) * 10, dv: 16, drag: 0.6, life: 1.2, wait: 0.35 + k * 0.08, size: 5, alpha: 190, look: 'puff', colors: COLORS.steam, depth: 2 });
  });

  /** Topmost pixel of a building's sprite, from its anchor. */
  const tops = new WeakMap();
  function topOf(s) {
    let t = tops.get(s);
    if (t) return t;
    t = { dx: 0, dy: -s.ay };
    for (let i = 0; i < s.data.length; i++) if (s.data[i]) { t = { dx: (i % s.w) - s.ax, dy: Math.floor(i / s.w) - s.ay }; break; }
    tops.set(s, t);
    return t;
  }

  /** Works out which roofs a string of pennants joins: near neighbours with nothing built between. */
  function layOut() {
    strings = { player: [], rival: [] }; tall = { player: [], rival: [] }; taverns = [];
    const all = world.query({ kind: 'building' }).filter((b) => b.stage === 'done' && b.hp > 0 && !(b.burning > 0) && b.tx !== undefined);
    const covered = (x, y, a, b) => all.some((o) => o !== a && o !== b && ROOFED.has(o.type) && x > o.tx && y > o.ty && x < o.tx + o.fw && y < o.ty + o.fh);
    for (const owner of OWNERS) {
      const vill = sim.village(owner);
      const mine = all.filter((b) => (b.home ?? b.owner) === owner);
      tall[owner] = mine.filter((b) => TALL.has(b.type));
      taverns.push(...mine.filter((b) => b.type === 'tavern'));
      const homes = mine.filter((b) => ROOFED.has(b.type)), ties = new Map(), pairs = [];
      for (let i = 0; i < homes.length; i++) for (let j = i + 1; j < homes.length; j++) {
        const a = homes[i], b = homes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 2.6 || d > 5.6 || Math.abs(a.z - b.z) > 1.5 || covered((a.x + b.x) / 2, (a.y + b.y) / 2, a, b)) continue;
        pairs.push({ a, b, near: Math.hypot((a.x + b.x) / 2 - vill.cx, (a.y + b.y) / 2 - vill.cy) });
      }
      pairs.sort((p, q) => p.near - q.near || p.a.id - q.a.id || p.b.id - q.b.id);
      for (const p of pairs) {
        if ((ties.get(p.a) ?? 0) > 1 || (ties.get(p.b) ?? 0) > 1 || strings[owner].length >= MAX_STRINGS) continue;
        ties.set(p.a, (ties.get(p.a) ?? 0) + 1); ties.set(p.b, (ties.get(p.b) ?? 0) + 1);
        strings[owner].push(p);
      }
    }
  }

  // ---- what each sign looks like: (ctx, vx, vy) at the item's own point

  /** Pennants on a sagging line; the item stands at the first end, `a` holds the way to the second. */
  function pennants(ctx, vx, vy) {
    const { dx, dy, owner, seed } = this.a, n = Math.max(6, Math.abs(dx)), step = Math.sign(dx) || 1;
    const line = ctx.lut[idx('ink', 2)], put = (x, y, c) => { if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h) ctx.buf[y * ctx.w + x] = c; };
    const wave = game.clock.time * 2 + seed;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = vx + k * step, y = Math.round(vy + dy * t + 6 * 4 * t * (1 - t));
      put(x, y, line);
      const m = k % 6;
      if (m > 3 || k < 2 || k > n - 3) continue;
      const c = ctx.lut[FLAGS[owner][(Math.floor(k / 6) + seed) & 3]], long = (m === 0 || m === 3 ? 2 : 5) + (Math.sin(wave + k * 0.4) > 0.5 ? 1 : 0);
      for (let d = 1; d <= long; d++) put(x, y + d, c);
    }
  }
  /** A flag on a short pole, waving. */
  function flag(ctx, vx, vy) {
    const { owner, seed } = this.a, f = Math.floor(game.clock.time * 5 + seed) & 3;
    ctx.blit(getSprite('flag', { owner, f }), vx, vy);
  }
  function glint(ctx, vx, vy) { ctx.blit(getSprite('glint', { f: this.a }), vx, vy); }
  function note(ctx, vx, vy) { ctx.blit(getSprite('note', { v: this.a }), vx, vy); }
  function bubble(ctx, vx, vy) {
    const s = getSprite('ui-bubble', { slots: 1 });
    ctx.blit(s, vx, vy);
    ctx.keep?.push([vx - s.ax, vy - s.ay, vx - s.ax + s.w, vy - s.ay + s.h]);
    ctx.blit(getSprite('want', { need: this.a }), vx - s.ax + BUBBLE.pad, vy - s.ay + BUBBLE.top + BUBBLE.pad);
  }
  function fire(ctx, vx, vy) { ctx.blit(getSprite('campfire', { f: Math.floor(game.clock.time * 7) & 3 }), vx, vy); }
  function bed(ctx, vx, vy) { ctx.blit(getSprite('bedroll', { v: this.a }), vx, vy); }

  function goose(ctx, vx, vy) {
    const { dx, dy, f, load, left } = this.a;
    ctx.blit(getSprite('goose', { f, load }), Math.round(vx + dx), Math.round(vy + dy), left);
  }
  function grave(ctx, vx, vy) { ctx.blit(getSprite('grave', { kid: this.a.kid, n: Math.min(3, this.a.flowers) }), vx, vy); }
  function bonfire(ctx, vx, vy) { ctx.blit(getSprite('bonfire', { f: Math.floor(game.clock.time * 8) & 3 }), vx, vy); }
  /** Warm light on the ground, in flat rings like the street lamps' (src/render/light.js). `a`: px wide, `b`: its strength. */
  function pool(ctx, vx, vy) {
    const { buf, w, h } = ctx, rx = this.a, ry = rx >> 1, k = this.b;
    for (let y = Math.max(0, vy - ry); y <= Math.min(h - 1, vy + ry); y++) {
      const v = (y - vy) / ry, half = Math.floor(Math.sqrt(Math.max(0, 1 - v * v)) * rx);
      for (let x = Math.max(0, vx - half), end = Math.min(w - 1, vx + half); x <= end; x++) {
        const u = (x - vx) / rx, n = Math.ceil((1 - Math.sqrt(u * u + v * v)) * 5) * k, i = y * w + x, c = buf[i];
        const R = (c & 255) + 20 * n, G = ((c >>> 8) & 255) + 12 * n, B = ((c >>> 16) & 255) + 3 * n;
        buf[i] = 0xff000000 | ((B > 255 ? 255 : B) << 16) | ((G > 255 ? 255 : G) << 8) | (R > 255 ? 255 : R);
      }
    }
  }

  const inView = (ctx, x, y, z, pad = 60) => { const p = ctx.toView(x, y, z); return p.vx > -pad && p.vy > -pad && p.vx < ctx.w + pad && p.vy < ctx.h + pad; };
  const px = (n) => n / 8; // px up, in height units

  /** People who think of what the town misses just now: a new few every THINK seconds. */
  function thinkers(vill, n) {
    const turn = Math.floor(game.clock.time / THINK);
    return world.query({ kind: 'villager', x: vill.cx, y: vill.cy, r: 14 })
      .filter((v) => v.owner === 'player' && !v.held && !v.inside && !v.airborne && !v.migrant && !(v.dying > 0) && !(v.flee > 0))
      .map((v) => ({ v, h: hash32(v.id, turn, 5) })).sort((a, b) => a.h - b.h || a.v.id - b.v.id).slice(0, n).map((o) => o.v);
  }

  let thinking = [], thinkTurn = -1;

  return {
    draw(ctx) {
      used = 0;
      const time = game.clock.time, day = sim.day, lamps = game.renderer.light.now.lamps;
      if (at < 0 || time < at || time - at >= LAYOUT_EVERY) { at = time; layOut(); }
      const towns = { player: sim.village('player')?.town, rival: sim.village('rival')?.town };
      if (!towns.player) return;
      for (const owner of OWNERS) {
        const t = towns[owner], other = towns[owner === 'player' ? 'rival' : 'player'], vill = sim.village(owner);
        // ---- happy
        const n = Math.ceil(strings[owner].length * Math.max(0, Math.min(1, (t.mood - HAPPY) / 0.2)));
        for (let k = 0; k < n; k++) {
          let { a, b } = strings[owner][k];
          if (a.x + a.y > b.x + b.y) [a, b] = [b, a]; // from the far roof to the near one
          if (!inView(ctx, a.x, a.y, a.z, 120)) continue;
          const d = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
          const p = ctx.toView(a.x + ux * REACH, a.y + uy * REACH, a.z + px(EAVES)), q = ctx.toView(b.x - ux * REACH, b.y - uy * REACH, b.z + px(EAVES));
          // Over the far house, behind the near one.
          push(ctx, a.x + ux * REACH, a.y + uy * REACH, a.z + px(EAVES), b.x + b.y - 0.02, pennants, { dx: q.vx - p.vx, dy: q.vy - p.vy, owner: a.flagged ? 'player' : owner, seed: a.id & 3 });
        }
        // ---- proud
        const proud = t.splendour > other.splendour && t.pop > 0;
        for (const b of tall[owner]) {
          if (!(proud || b.flagged) || !b.sprite || !inView(ctx, b.x, b.y, b.z, 80)) continue;
          const top = topOf(b.sprite), x = b.x + top.dx / 32, y = b.y - top.dx / 32, z = b.z - top.dy / 8, depth = b.x + b.y + 0.01;
          push(ctx, x, y, z, depth, flag, { owner: b.flagged ? 'player' : owner, seed: b.id });
          const beat = time * 0.45 + (hash32(b.id, 3, 9) & 255) / 256, part = beat % 1;
          if (part < 0.2) {
            const h = hash32(b.id, Math.floor(beat), 11), gx = (h % 25) - 12, gy = 8 + ((h >>> 8) % 12);
            push(ctx, x + gx / 32, y - gx / 32, z - px(gy), depth + 0.01, glint, Math.floor(part * 15));
          }
        }
        // ---- the evening fire
        if (vill.hearth >= 0 && !(owner === 'rival' && sim.needs.coldHearth) && (day > 0.02 && day < 0.36) && t.pop > 4) {
          const cx = (vill.hearth % world.w) + 0.5, cy = Math.floor(vill.hearth / world.w) + 0.5, z = world.heightAt(cx, cy);
          if (inView(ctx, cx, cy, z)) {
            if (lamps > 0.05) push(ctx, cx, cy, z, cx + cy - 1.6, pool, 58 + (Math.floor(time * 6) & 1), 1.1 * lamps);
            push(ctx, cx, cy, z, cx + cy, bonfire);
          }
        }
        if (vill.graves) for (const g of vill.graves) {
          const z = world.heightAt(g.x, g.y);
          if (sim.time >= g.at && inView(ctx, g.x, g.y, z)) push(ctx, g.x, g.y, z, g.x + g.y, grave, g);
        }
        // ---- homeless
        if (t.homeless > 0 && vill.camp >= 0) {
          const cx = (vill.camp % world.w) + 0.5, cy = Math.floor(vill.camp / world.w) + 0.5, z = world.heightAt(cx, cy);
          if (inView(ctx, cx, cy, z)) {
            if (!(day > 0.02 && day < 0.36)) push(ctx, cx, cy, z, cx + cy, fire);
            for (let k = 0; k < Math.min(6, t.homeless); k++) {
              const ang = 0.5 + (k * Math.PI) / 3, x = cx + Math.cos(ang) * 1.75, y = cy + Math.sin(ang) * 1.75;
              push(ctx, x, y, z, x + y, bed, k % 3);
            }
          }
        }
      }
      // ---- the goose: down to the door, then off over the roofs
      for (let k = flights.length - 1; k >= 0; k--) {
        const g = flights[k], at = time - g.t0, end = g.dur + AWAY;
        if (at < 0 || at > end) { flights.splice(k, 1); continue; }
        if (!inView(ctx, g.x, g.y, g.z, 240)) continue;
        const u = Math.min(1, at / g.dur), out = Math.max(0, (at - g.dur) / AWAY), ease = 1 - (1 - u) ** 1.6;
        const dx = -g.side * 210 * (1 - ease) + g.side * 230 * out ** 1.5, dy = -15 - 130 * (1 - u) ** 1.4 - 150 * out ** 1.2;
        const beat = Math.floor(time * (u > 0.8 && !out ? 13 : out ? 11 : 7)) & 3;
        push(ctx, g.x, g.y, g.z, g.x + g.y + 5, goose, { dx, dy, f: beat, load: at < g.dur - 0.12, left: g.side < 0 });
      }
      // ---- lanterns
      if (lamps > 0.05 && isDark(day)) for (const owner of OWNERS) for (const v of sim.village(owner).watchmen ?? []) {
        if (!v.watch || v.inside || v.held || !(v.hp > 0)) continue;
        const p = world.drawnAt?.(v) ?? v;
        if (inView(ctx, p.x, p.y, v.z)) push(ctx, p.x, p.y, Number.isFinite(p.z) ? p.z : v.z, p.x + p.y - 1.2, pool, 26, 0.8 * lamps);
      }
      // ---- music
      for (const b of taverns) {
        const t = towns[b.home ?? b.owner];
        if (t.mood < HAPPY || !(t.pop > 0) || !inView(ctx, b.x, b.y, b.z)) continue;
        for (let k = 0; k < 2; k++) {
          const p = (time * 0.35 + k * 0.5 + (b.id & 7) / 8) % 1;
          if (p > 0.85) continue;
          const sway = Math.sin(p * 9 + k * 2) * 3;
          push(ctx, b.x + (14 + sway) / 32, b.y - (14 + sway) / 32, b.z + px(26 + p * 22), b.x + b.y + 0.03, note, (Math.floor(time * 0.35 + k * 0.5) + k) & 1);
        }
      }
      // ---- wants
      const want = towns.player.want;
      if (!want || sim.festival.state || game.state.screen === 'title' || game.state.scene) return;
      const turn = Math.floor(time / THINK);
      if (turn !== thinkTurn) { thinkTurn = turn; thinking = thinkers(sim.village('player'), 1 + Math.round(want.urgency * (MAX_THINKERS - 1))); }
      if (time % THINK > THINK - 1.5) return;
      for (const v of thinking) {
        if (world.get(v.id) !== v || v.held || v.dying > 0 || !v.sprite) continue;
        const p = world.drawnAt?.(v) ?? v, z = Number.isFinite(p.z) ? p.z : v.z;
        if (inView(ctx, p.x, p.y, z)) push(ctx, p.x + 4 / 32, p.y - 4 / 32, z + px(HEAD), p.x + p.y + 3, bubble, want.need);
      }
    },
  };
}
