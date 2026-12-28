// What life throws up in the other village: one trouble at a time that asks for a kindness, and one moment
// at a time when a scare counts most. Each is seen in the world first and then under one small picture sign
// (needs-draw.js), and each has its own right answer:
//
//   kind    dry      a field cracks in the sun                      rain
//           sick     a house turns green, people cough              heal
//           hungry   the store is empty, people hold out bowls      bounty, or grain set down by hand
//           cold     the evening fire is out, people huddle         fire (it only lights the hearth), or wood or a tree
//           stone    a boulder has rolled against a front door      the hand lifts it
//           roof     the ladder fell, somebody is up on the roof    the hand takes them down gently
//   cruel   harvest  sheaves stand drying                           fire
//           statue   a feast round a new statue                     lightning
//           tower    a lone lookout on a tower                      a rock or tree thrown at it
//           march    a procession with torches, at night            any scare from the sky
//   A meteor does for every cruel one.
//
// The right answer wins far more than a plain deed (alignment tuning.needGain) and nobody tires of it. One left alone settles itself
// after a while and nobody is worse off. Nothing here ever touches the player's own town.
//
// Part of the sim: random only from game.rng. Every need is plain data, kept in the village's save:
//   { id, kind, side, x, y, z, r, t, dur, state: 'on' | 'held' | 'met' | 'over', since, b, rock, who, folk, seats, props, way }
//
// Emits `need-open { id, kind, side, x, y }`, `need-met { ..., by }`, `need-over { ... }`.
import { getSprite } from '../art/registry.js';
import { pick } from './day.js';

export const NEEDS = {
  first: { kind: 32, cruel: 100 }, // seconds of play before the first of each side
  gap: { kind: [34, 48], cruel: [30, 45] }, // seconds after one is answered or over before the next of its side
  lean: 1.6, // how much longer the side the player does not play waits, at full alignment
  retry: 6, // seconds before another look when there is no place for any
  last: 85, // seconds one goes on if nobody answers
  after: 9, // seconds the scene stays once it is answered
  sign: 2.5, // seconds of the scene alone before the sign
  crowd: 13, // tiles from which people come running, or run
  grain: 30, // grain in a heap that counts as a meal for them
  deed: 0.4, // weight of an answer by hand
  chores: { forester: ['wood', 4], miner: ['ore', 3], farmer: ['grain', 3] }, // a second: the neighbours see to the work of whoever is in the scene
};

/** What each asks for: `cast` miracles, `drop` kinds of thing set down there; `r` how near it must land. */
export const ASKS = {
  dry: { side: 'kind', cast: ['rain'], r: 1.8 },
  sick: { side: 'kind', cast: ['heal'], r: 1.6 },
  hungry: { side: 'kind', cast: ['bounty'], drop: ['grain'], r: 2.4 },
  cold: { side: 'kind', cast: ['fire'], drop: ['wood', 'tree'], r: 2 },
  stone: { side: 'kind', cast: [], r: 1 },
  roof: { side: 'kind', cast: [], r: 1 },
  harvest: { side: 'cruel', cast: ['fire', 'meteor'], r: 2.2 },
  statue: { side: 'cruel', cast: ['lightning', 'meteor'], r: 1.8 },
  tower: { side: 'cruel', cast: ['meteor'], hurl: ['rock', 'tree'], r: 1.4 },
  march: { side: 'cruel', cast: ['fire', 'lightning', 'meteor'], r: 3 },
};
const SIDES = ['kind', 'cruel'];
const DUSK = (p) => p > 0.03 && p < 0.42, NIGHT = (p) => p > 0.13 && p < 0.36, SUN = (p) => p > 0.52 && p < 0.97, UP = (p) => p > 0.5 || p < 0.12;

/** What some islands see more of: by the sky over them (src/world/isles.js). */
const LIKES = { snow: { cold: 4, stone: 2, dry: 0.3 }, dust: { dry: 3, hungry: 2, cold: 0.5 }, ash: { sick: 3, dry: 1.5, cold: 0.6 }, leaves: { hungry: 1.5, harvest: 2 } };

export function createNeeds(game, S) {
  const { world, events, rng } = game;
  let list = [], nextId = 1, wait = { ...NEEDS.first }, recent = { kind: [], cruel: [] };
  let due = []; // answers by hand, taken up on the next tick: the hand is not done with the thing yet

  const live = (n) => n.state === 'on' || n.state === 'held';
  const theirs = () => S.village('rival');
  const open = (x, y) => S.paths.walkable(x, y) && !S.buildingOn(x, y);
  const clear = (x, y, r = 0.9) => !world.query({ kind: 'tree', x: x + 0.5, y: y + 0.5, r }).length && !world.query({ kind: 'rock', x: x + 0.5, y: y + 0.5, r }).length;
  const standing = (b) => !!b && world.get(b.id) === b && b.stage === 'done' && b.hp > 0.5 && !(b.burning > 0);
  const apart = (x, y, d = 5) => list.every((n) => !live(n) || Math.hypot(n.x - x, n.y - y) >= d);
  const alive = (v) => !!v && world.get(v.id) === v && v.hp > 0 && !(v.dying > 0);
  const reachable = (x, y) => { const g = S.gate(theirs()); return g < 0 || Number.isFinite(S.paths.distance(y * world.w + x, g)); };
  /** Theirs of these types, in an order from the dice. */
  function some(...types) {
    const out = S.own('rival').filter((b) => types.includes(b.type) && standing(b) && apart(b.x, b.y));
    for (let i = out.length - 1; i > 0; i--) { const j = rng.int(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  /** Open tiles about `at` tiles from (x, y), the ones toward the view first: nobody stands behind a roof. */
  function round(x, y, at, wide = 1.3) {
    const out = [];
    for (let ty = Math.floor(y - at - wide); ty <= y + at + wide; ty++) for (let tx = Math.floor(x - at - wide); tx <= x + at + wide; tx++) {
      const dx = tx + 0.5 - x, dy = ty + 0.5 - y, off = Math.abs(Math.hypot(dx, dy) - at);
      if (off <= wide && open(tx, ty)) out.push({ tile: ty * world.w + tx, x: tx + 0.5, y: ty + 0.5, s: off - 0.35 * (dx + dy) + (seen(tx, ty) ? 0 : 1.6) });
    }
    return out.sort((a, b) => a.s - b.s || a.tile - b.tile);
  }
  /** `n` places round (x, y), turned to (fx, fy), in these poses. */
  const seats = (x, y, at, n, poses, fx = x, fy = y, wide = 1.3) => round(x, y, at, wide).slice(0, n).map((s, k) => ({ tile: s.tile, x: s.x, y: s.y, fx, fy, pose: poses[k % poses.length] }));
  /** No roof stands in front of tile (x, y), seen from the view. */
  const seen = (x, y, not = null) => !world.query({ kind: 'building', x: x + 0.5, y: y + 0.5, r: 6 }).some((b) => b !== not && b.tx !== undefined && b.type !== 'field' && b.tx + b.fw > x && b.ty + b.fh > y && b.tx < x + 4 && b.ty < y + 4 && Math.abs(b.x - b.y - x + y) < 2.6);
  const bare = (x, y) => world.query({ kind: 'tree', x: x + 1.4, y: y + 1.4, r: 1.6 }).length < 2;
  /** The open tile before house b, on a side that faces the view, with nothing in the way. */
  function front(b) {
    const mid = b.tx + Math.floor((b.fw - 1) / 2), side = b.ty + Math.floor((b.fh - 1) / 2);
    for (const [x, y, dx, dy] of [[mid, b.ty + b.fh, 0, 1], [b.tx + b.fw, side, 1, 0]]) if (open(x, y) && clear(x, y) && seen(x, y, b) && bare(x, y)) return { x: x + 0.5 - dx * 0.12, y: y + 0.5 - dy * 0.12 };
    return null;
  }
  /** Open ground with room round it, `from` to `to` tiles from the middle. */
  function room(from, to, r) {
    const { cx, cy } = theirs(), out = [];
    for (let y = Math.floor(cy - to); y <= cy + to; y++) for (let x = Math.floor(cx - to); x <= cx + to; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d >= from && d <= to && open(x, y)) out.push([x, y]);
    }
    for (let k = 0; k < 160 && out.length; k++) {
      const [x, y] = out.splice(rng.int(out.length), 1)[0], h = world.heightAt(x + 0.5, y + 0.5);
      let ok = apart(x, y) && clear(x, y, r + 0.6) && seen(x, y) && bare(x, y) && !world.query({ kind: 'building', x: x + 0.5, y: y + 0.5, r: 4 }).some((b) => Math.hypot(b.x - x - 0.5, b.y - y - 0.5) < 2.4 + (b.fw ?? 1) / 2 - 0.6);
      for (let dy = -1; ok && dy <= 1; dy++) for (let dx = -1; ok && dx <= 1; dx++) ok = open(x + dx, y + dy) && Math.abs(world.heightAt(x + dx + 0.5, y + dy + 0.5) - h) < 0.6;
      if (ok && reachable(x, y)) return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  }
  const at = (x, y, more) => ({ x, y, z: world.heightAt(x, y), ...more });
  /** Sends n.who to the foot of the thing first; step() has them up there once they arrive. */
  const climb = (v, foot, top) => ({ who: v.id, climb: { ...top, foot: { tile: Math.floor(foot.y) * world.w + Math.floor(foot.x), x: foot.x, y: foot.y } } });
  function down(v) {
    if (!v?.perch) return;
    const { x, y } = v.perch;
    v.perch = null;
    v.wait = 0;
    if (v.held || v.taken || v.airborne) return;
    const s = round(x, y, 1.5, 1.5).find((o) => o.x + o.y > x + y) ?? round(x, y, 2, 3)[0];
    if (s) world.move(v, s.x, s.y, world.heightAt(s.x, s.y));
  }
  /** Grown people of theirs who can be spared, nearest first: those with work to do only when there is nobody else. */
  const busy = (v) => (v.job === 'builder' ? 200 : NEEDS.chores[v.job] ? 100 : 0);
  const idle = (x, y, n) => world.query({ kind: 'villager', x, y, r: 26 })
    .filter((v) => v.owner === 'rival' && v.job && v.job !== 'child' && v.hp > 0 && !(v.dying > 0) && !v.held && !v.taken && !v.airborne && !v.sinking && !v.migrant && !v.guest && !v.task && !v.perch && !(v.flee > 0))
    .sort((a, b) => busy(a) + Math.hypot(a.x - x, a.y - y) - busy(b) - Math.hypot(b.x - x, b.y - y) || a.id - b.id).slice(0, n);

  // ---- how each begins, and what becomes of it when it is answered or settles itself ------------------
  // when(hour): is it the time for it. start(): the scene, or null when there is no place for it.
  const PLAY = {
    dry: {
      like: 1.4, when: UP,
      start() {
        for (const b of some('field')) {
          const seat = seats(b.x, b.y, 2.3, 4, ['reach', 'mourn', 'folded', 'reach'], b.x, b.y);
          if (seat.length < 2) continue;
          b.dry = true; b.golden = false; b.growth = 0.5;
          return at(b.x, b.y, { b: b.id, seats: seat });
        }
        return null;
      },
      met(n) { const b = world.get(n.b); if (b) { b.dry = false; b.golden = true; b.growth = 1; } },
      over(n) { const b = world.get(n.b); if (b) b.dry = false; },
    },
    sick: {
      like: 1, when: () => true,
      start() {
        for (const b of some('house', 'villa')) {
          const f = front(b), seat = f && seats(f.x, f.y, 0.9, 4, ['cough', 'cower', 'cough', 'cough'], f.x + 3, f.y + 3);
          if (!f || seat.length < 2) continue;
          b.sick = true;
          return at(b.x, b.y, { b: b.id, seats: seat });
        }
        return null;
      },
      met(n) { const b = world.get(n.b); if (b) { b.sick = false; b.hp = 1; } },
      over(n) { const b = world.get(n.b); if (b) b.sick = false; },
    },
    hungry: {
      like: 1, when: () => true,
      start() {
        for (const b of some('store')) {
          const spots = round(b.x, b.y, 2.4, 1.6), can = (o, far) => clear(Math.floor(o.x), Math.floor(o.y), far);
          const f = spots.find((o) => seen(o.tile % world.w, Math.floor(o.tile / world.w)) && bare(Math.floor(o.x), Math.floor(o.y)) && can(o, 0.9)) ?? spots.find((o) => can(o, 0.5)); // where the most can be seen
          if (!f) continue;
          const seat = seats(f.x, f.y, 1.3, 4, ['beg'], f.x + 2, f.y + 2, 1.8);
          if (seat.length < 3) continue;
          return at(f.x, f.y, { b: b.id, seats: seat, props: [{ x: f.x, y: f.y }] });
        }
        return null;
      },
    },
    cold: {
      like: 1, when: (p) => DUSK(p) || (world.sky === 'snow' && p > 0),
      start() {
        const h = theirs().hearth;
        if (!(h >= 0)) return null;
        const x = (h % world.w) + 0.5, y = Math.floor(h / world.w) + 0.5;
        if (!apart(x, y, 4)) return null;
        return at(x, y, { seats: Array.from({ length: 5 }, (_, k) => { const a = 0.35 + (k * Math.PI * 2) / 5, X = x + Math.cos(a) * 1.05, Y = y + Math.sin(a) * 1.05; return { tile: Math.floor(Y) * world.w + Math.floor(X), x: X, y: Y, fx: x, fy: y, pose: k & 1 ? 'shiver' : 'cower' }; }) });
      },
    },
    stone: {
      like: 1, when: UP,
      start() {
        for (const b of some('house', 'villa', 'tavern')) {
          const f = front(b);
          if (!f || world.query({ kind: 'villager', x: f.x, y: f.y, r: 0.8 }).length) continue;
          const seat = seats(f.x, f.y, 1.25, 3, ['heave', 'heave', 'folded']);
          if (seat.length < 2) continue;
          const snow = world.sky === 'snow';
          const e = world.spawn('rock', { x: f.x, y: f.y, z: world.heightAt(f.x, f.y), vx: 0, vy: 0, vz: 0, size: snow ? 1 : 3, grabbable: true, hp: 1, ...(snow ? { snow: true } : null), sprite: snow ? getSprite('snowball') : getSprite('rock', { size: 3 }) });
          return at(f.x, f.y, { b: b.id, rock: e.id, seats: seat });
        }
        return null;
      },
      over(n) { if (world.get(n.rock) && !world.get(n.rock).held) world.remove(n.rock); }, // they have chipped it away
    },
    roof: {
      like: 1, when: UP,
      start() {
        for (const b of some('house')) {
          const f = front(b), who = f && idle(b.x, b.y, 1)[0];
          if (!who) continue;
          const seat = seats(f.x, f.y, 1.4, 3, ['point', 'wave', 'cheer'], b.x, b.y);
          if (seat.length < 2) continue;
          return at(b.x, b.y, { b: b.id, ...climb(who, f, { x: b.x + 0.25, y: b.y + 0.25, z: b.z + 3.1 }), seats: seat, props: [{ x: f.x, y: f.y }] });
        }
        return null;
      },
      over(n) { down(world.get(n.who)); },
    },
    harvest: {
      like: 1.2, when: SUN,
      start() {
        for (const b of some('field')) {
          const spots = round(b.x, b.y, 2.8, 0.9).filter((s) => clear(Math.floor(s.x), Math.floor(s.y), 0.7) && bare(Math.floor(s.x), Math.floor(s.y))), props = [];
          for (const s of spots) if (props.length < 5 && props.every((o) => Math.hypot(o.x - s.x, o.y - s.y) > 1.3)) props.push({ x: s.x, y: s.y });
          if (props.length < 3) continue;
          const x = props.reduce((q, o) => q + o.x, 0) / props.length, y = props.reduce((q, o) => q + o.y, 0) / props.length;
          return at(x, y, { props, seats: seats(x, y, 1.6, 4, ['dance', 'chat', 'dance', 'sweep']) });
        }
        return null;
      },
    },
    statue: {
      like: 1, when: (p) => p > 0.5 || p < 0.14,
      start() {
        const p = room(2.5, 8.5, 1.2);
        return p && at(p.x, p.y, { seats: seats(p.x, p.y, 1.5, 5, ['dance', 'dance', 'kneel', 'dance', 'cheer']) });
      },
    },
    tower: {
      like: 1, when: () => true,
      start() {
        const p = room(7, 11, 1.2), who = p && idle(p.x, p.y, 1)[0];
        if (!who) return null;
        return at(p.x, p.y, climb(who, { x: p.x, y: p.y + 1 }, { x: p.x, y: p.y, z: world.heightAt(p.x, p.y) + 3.6 }));
      },
      met(n) { const v = world.get(n.who); down(v); },
      over(n) { down(world.get(n.who)); },
    },
    march: {
      like: 5, when: NIGHT, last: 75,
      start() {
        const { cx, cy } = theirs(), way = [];
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2, x = cx + Math.cos(a) * 5, y = cy + Math.sin(a) * 5;
          const s = round(x, y, 0, 2.2).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y) || p.tile - q.tile)[0];
          if (s && !way.some((o) => o.tile === s.tile) && reachable(Math.floor(s.x), Math.floor(s.y))) way.push({ tile: s.tile, x: s.x, y: s.y });
        }
        return way.length >= 5 ? at(way[0].x, way[0].y, { way, crew: 6 }) : null;
      },
    },
  };

  // ---- one tick at a time ---------------------------------------------------------------------------------

  /** Begins need `kind` now, wherever it finds room. Returns it, or null. */
  function start(kind) {
    const made = PLAY[kind].start();
    if (!made) return null;
    const n = { id: nextId++, kind, side: ASKS[kind].side, r: ASKS[kind].r, t: 0, dur: PLAY[kind].last ?? NEEDS.last, state: 'on', since: 0, b: 0, rock: 0, who: 0, climb: null, folk: [], seats: [], props: [], way: null, ...made };
    list.push(n);
    if (n.who) { const v = world.get(n.who); S.wake(v, 5); S.give(v, { kind: 'need', n: n.id, k: -1, step: 0 }); }
    gather(n);
    events.emit('need-open', tell(n));
    return n;
  }
  const tell = (n) => ({ id: n.id, kind: n.kind, side: n.side, x: n.x, y: n.y });

  /** Sees to it that everybody the scene needs is there. */
  function gather(n) {
    n.folk = n.folk.filter((id) => { const v = world.get(id); return alive(v) && v.task?.kind === 'need' && v.task.n === n.id && v.owner === 'rival'; });
    const most = n.way ? n.crew : n.seats.length, taken = new Set(n.folk.map((id) => world.get(id).task.k));
    if (n.folk.length >= most) return;
    const more = idle(n.x, n.y, most - n.folk.length);
    for (let k = 0; k < most && more.length; k++) {
      if (taken.has(k)) continue;
      const v = more.shift();
      S.wake(v, 5);
      S.give(v, { kind: 'need', n: n.id, k, step: 0 });
      n.folk.push(v.id);
    }
  }
  /** What somebody in the scene does next: a place to stand and a pose (lives.js), or null when it is done. */
  function turn(v, task) {
    const n = list.find((o) => o.id === task.n && (o.state === 'on' || o.state === 'held'));
    if (!n) return null;
    task.step++;
    if (v.id === n.who) return n.climb ? { ...n.climb.foot, fx: n.x, fy: n.y, pose: 'stretch', t: 1 } : null;
    if (n.way) {
      const w = n.way[(task.step - 1) % n.way.length];
      return { ...w, fx: n.way[task.step % n.way.length].x, fy: n.way[task.step % n.way.length].y, pose: 'idle', t: task.step === 1 ? 0.1 + task.k * 0.55 : 0.02 };
    }
    const s = n.seats[task.k % n.seats.length], lively = s.pose === 'dance' || s.pose === 'cheer' || s.pose === 'wave';
    return { ...s, t: 3 + pick(v.id, task.step) * 3, sign: lively && pick(v.id, task.step + 40) < 0.25 ? (n.side === 'cruel' ? 'note' : 'shout') : null };
  }
  function release(n) {
    for (const id of [...n.folk, n.who]) { const v = world.get(id); if (v?.task?.kind === 'need' && v.task.n === n.id) { v.task = null; v.work = null; v.plan = null; v.path = null; } }
    n.folk = [];
  }
  function close(n) {
    if (n.state !== 'on' && n.state !== 'held') return;
    n.state = 'over'; n.since = 0;
    PLAY[n.kind].over?.(n);
    if (n.who) down(world.get(n.who));
    release(n);
    rest(n.side);
    events.emit('need-over', tell(n));
  }
  /** The right answer has come, `by` a miracle or 'hand'. Returns the need's kind, or null when it came too late. */
  function meet(id, by) {
    const n = list.find((o) => o.id === id);
    if (!n || (n.state !== 'on' && n.state !== 'held')) return null;
    n.state = 'met'; n.since = 0;
    PLAY[n.kind].met?.(n);
    release(n);
    rest(n.side);
    events.emit('need-met', { ...tell(n), by });
    return n.kind;
  }
  function byHand(id, x, y) {
    const n = list.find((o) => o.id === id);
    if (!n || !meet(id, 'hand')) return;
    n.x = x ?? n.x; n.y = y ?? n.y;
    const kind = n.side === 'kind';
    events.emit('act', { actor: 'player', verb: kind ? 'help' : 'spite', target: n.kind, weight: kind ? NEEDS.deed : -NEEDS.deed, x: n.x, y: n.y, need: n.kind });
  }
  function rest(side) {
    const [a, b] = NEEDS.gap[side], lean = side === 'kind' ? -(game.state.alignment ?? 0) : game.state.alignment ?? 0;
    wait[side] = (a + rng.next() * (b - a)) * (1 + NEEDS.lean * Math.max(0, lean));
  }

  function choose(side) {
    const p = S.day(), likes = LIKES[world.sky] ?? {};
    const can = Object.keys(PLAY).filter((k) => ASKS[k].side === side && PLAY[k].when(p) && !recent[side].includes(k));
    while (can.length) {
      const weigh = (k) => PLAY[k].like * (likes[k] ?? 1);
      let r = rng.next() * can.reduce((s, k) => s + weigh(k), 0), i = 0;
      while (i < can.length - 1 && (r -= weigh(can[i])) > 0) i++;
      const kind = can.splice(i, 1)[0];
      if (start(kind)) { recent[side].push(kind); if (recent[side].length > (side === 'kind' ? 3 : 1)) recent[side].shift(); return; }
    }
    recent[side].shift();
    wait[side] = NEEDS.retry;
  }

  /** Did something thrown hit the tower? */
  function struck(n) {
    for (const [id, f] of game.systems.hand?.state?.flights ?? []) {
      if (f.thrown && ASKS[n.kind].hurl.includes(world.get(id)?.kind) && Math.hypot(f.x - n.x, f.y - n.y) < n.r && f.z - n.z < 5.5) return true;
    }
    return false;
  }
  function step(n, dt) {
    n.since += dt;
    if (n.state === 'met' || n.state === 'over') return;
    if (n.state === 'held') return; // somebody hangs from the hand: no hurry
    n.t += dt;
    if (n.t >= n.dur || (n.b && !standing(world.get(n.b)))) { close(n); return; }
    if (n.climb) {
      const v = world.get(n.who), { foot, x, y, z } = n.climb;
      if (!alive(v) || v.task?.n !== n.id) { close(n); return; }
      if (Math.hypot(v.x - foot.x, v.y - foot.y) < 0.4) {
        S.give(v, null);
        S.wake(v, NEEDS.last);
        v.perch = { x, y, z };
        n.climb = null; n.t = 0;
      } else if (n.t > 25) { close(n); return; } // no way there
    }
    if (n.who && !n.climb && !world.get(n.who)?.perch) { close(n); return; } // fallen, or taken by somebody else
    if (n.rock && world.get(n.rock) === undefined) { close(n); return; }
    if (ASKS[n.kind].hurl && !n.climb && struck(n)) { byHand(n.id); return; }
    if (n.way) { // the sign goes with the head of the line
      const lead = n.folk.map((id) => world.get(id)).find((v) => alive(v) && v.task?.n === n.id);
      if (lead) { n.x = lead.x; n.y = lead.y; n.z = lead.z; }
    }
    if (Math.floor(n.t) === Math.floor(n.t - dt)) return;
    gather(n);
    const store = S.own('rival').find((b) => b.type === 'store' && standing(b));
    if (store) for (const id of n.folk) { const c = NEEDS.chores[world.get(id)?.job]; if (c) store[c[0]] = Math.min(store[c[0]] + c[1], 20000); }
  }

  // ---- the hand ----------------------------------------------------------------------------------------------

  events.on('grab', ({ entityId } = {}) => {
    if (!S.ready() || !entityId) return;
    for (const n of list) {
      if (n.state !== 'on') continue;
      if (n.rock === entityId) due.push({ id: n.id });
      if (n.who === entityId && n.climb) close(n);
      else if (n.who === entityId) { const v = world.get(entityId); if (v) v.perch = null; if (n.side === 'kind') n.state = 'held'; }
    }
  });
  events.on('release', (p) => { // flung, or taken off again by a shake: that is no help
    if (!S.ready() || !(p?.thrown || p?.shaken)) return;
    for (const n of list) if (n.state === 'held' && n.who === p.entityId) close(n);
  });
  events.on('landed', (p) => {
    if (!S.ready() || !p) return;
    for (const n of list) {
      if (n.state === 'held' && n.who === p.entityId) { if (p.water || !(world.get(n.who)?.hp > 0)) close(n); else due.push({ id: n.id, x: p.x, y: p.y }); continue; }
      const e = world.get(p.entityId);
      if (n.state !== 'on' || p.water || !e || !ASKS[n.kind].drop?.includes(e.kind) || Math.hypot(p.x - n.x, p.y - n.y) > n.r) continue;
      if (e.kind === 'grain' && !((e.amount ?? 0) >= NEEDS.grain)) continue;
      due.push({ id: n.id, burn: e.kind === 'grain' ? 0 : e.id });
    }
  });
  events.on('village-converted', () => { for (const n of list) close(n); });

  /** The needs open now that a miracle, or a thing in the hand, would answer. */
  function answers({ miracle = null, kind = null } = {}) {
    return list.filter((n) => n.state === 'on' && !n.climb && (miracle ? ASKS[n.kind].cast.includes(miracle) : !!kind && !!(ASKS[n.kind].drop ?? ASKS[n.kind].hurl)?.includes(kind)));
  }

  return {
    get list() { return list; },
    answers, meet, turn, start,
    /** The need miracle `miracle` answers when it falls at (x, y) and reaches `r` tiles, or null. */
    match(miracle, x, y, r = 0) {
      let best = null, bd = Infinity;
      for (const n of answers({ miracle })) { const d = Math.hypot(n.x - x, n.y - y); if (d <= r + n.r && d < bd) { bd = d; best = n; } }
      return best;
    },
    /** True while their evening fire is out. */
    get coldHearth() { return list.some((n) => n.kind === 'cold' && live(n)); },
    clear() { list = []; due = []; nextId = 1; wait = { ...NEEDS.first }; recent = { kind: [], cruel: [] }; },
    save: () => ({ list, nextId, wait, recent, due }),
    load(s) {
      if (!s) { this.clear(); return; }
      ({ list, nextId, wait, recent, due } = s);
      for (const n of list) if (n.state === 'held') due.push({ id: n.id }); // whoever hung from the hand is set down on dry ground (src/save/save.js): saved
    },
    update(dt) {
      if (due.length) for (const d of due.splice(0)) {
        const e = d.burn ? world.get(d.burn) : null;
        if (e && !e.held) { if (e.kind === 'tree') S.removeTree(e); else world.remove(e.id); } // onto the fire with it
        byHand(d.id, d.x, d.y);
      }
      for (const n of list) step(n, dt);
      if (list.some((n) => !live(n) && n.since > NEEDS.after)) list = list.filter((n) => live(n) || n.since <= NEEDS.after);
      if (game.state.won) return;
      for (const side of SIDES) {
        if (list.some((n) => n.side === side && live(n)) || (wait[side] -= dt) > 0) continue;
        if (S.busy()) wait[side] = NEEDS.retry; else choose(side);
      }
    },
  };
}
