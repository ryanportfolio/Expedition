// Whims: what the giant does because it feels like it, next to its work (src/systems/creature.js). Its
// habits (src/creature/soul.js), games with the player's hand, visits to its friend and its favourite
// place, and what big events do to it. A whim is an act of its own kind, never chosen by the brain and
// never judged by it: act.whim = { kind, step, t, ... }, plain data, so a save can be taken in the middle.
//
// Each kind below is a small play. It is called once a tick while the giant is not walking and returns the
// pose to stand in, or null when it is over. A fire, an order or a slap cuts any of them short; what the
// giant holds is then set down unhurt (abort() there).
//
// No random draws: which whim comes next follows from the clock and from what it did last.
import { GROUND } from '../terrain/cache.js';

const REST = 38; // seconds of work between two whims
const EVERY = { flower: 200, ride: 170, cairn: 190, sit: 210, visit: 230, peekaboo: 100, fetch: 130, guard: 240 }; // before the same one again
const HAND_NEAR = 8; // tiles: the player's hand is about
const LIKES = ['oldtree', 'shrine', 'spring', 'stones']; // landmarks it takes a fancy to
const ROUNDS = 3; // times it fetches its stone

/** g: what the creature system lends it, see there. */
export function createWhims(g) {
  const { game, world, T } = g;
  const me = () => g.entity;
  const dist = (o) => Math.hypot(o.x - me().x, o.y - me().y);
  const live = (id) => (id == null ? null : world.get(id) ?? null);
  const sim = () => { const s = game.systems.village?.sim; return s?.ready ? s : null; };
  const calm = (v) => v && v.kind === 'villager' && v.owner === 'player' && v.hp > 0 && !(v.dying > 0) && !v.held && !v.airborne && !v.sinking && !v.inside && !v.migrant && !v.taken && !v.task && !(v.flee > 0);
  /** Where the player's hand is over the ground, or null. */
  function hand() {
    const h = game.systems.hand?.state;
    return h && game.input.pointer.inside && !game.state.uiCapture && Number.isFinite(h.x) ? h : null;
  }
  const plainRock = (r) => r.kind === 'rock' && !r.ore && !(r.size > 2) && !r.held && !r.airborne && !r.sinking && r.carriedBy == null && !g.care.onLand(r.x, r.y, false);
  const nearest = (list) => list.reduce((b, e) => (!b || dist(e) < dist(b) ? e : b), null);
  const feel = (v, steps) => { if (calm(v)) sim()?.feel?.(v, me().x, me().y, steps); };
  /** Its friend, if they are alive. */
  const friend = () => { const v = live(g.soul.friend); return v && v.kind === 'villager' && v.hp > 0 && v.owner === 'player' ? v : null; };

  /** Its favourite place: a landmark it can walk to, else open ground by its bed. */
  function place() {
    const s = g.soul;
    if (s.place) return s.place;
    const f = g.field(), marks = (world.landmarks ?? []).filter((m) => LIKES.includes(m.kind));
    let best = null, bd = 48;
    for (const m of marks) {
      const i = g.paths.goalNear(f, m.x + 3.4, m.y + 3, 1.6);
      if (i >= 0 && f.dist[i] < bd) { bd = f.dist[i]; best = i; }
    }
    if (best === null) { const b = g.bed(); if (b) { const i = g.paths.goalNear(f, b.x + 3, b.y + 1, 2.5); if (i >= 0 && Number.isFinite(f.dist[i])) best = i; } }
    if (best === null) return null;
    return (s.place = { x: (best % world.w) + 0.5, y: Math.floor(best / world.w) + 0.5 });
  }
  /** Where the other god has to come past: the near end of the bridge, else the edge of the town on its side. */
  function gate(rival) {
    const v = world.sites.village, W = world.w;
    let best = null, bd = Infinity;
    for (let y = -26; y <= 26; y++) for (let x = -26; x <= 26; x++) {
      const tx = v.x + x, ty = v.y + y;
      if (!world.inBounds(tx, ty) || world.ground[ty * W + tx] !== GROUND.BRIDGE) continue;
      const d = Math.hypot(x, y) + 0.3 * Math.hypot(tx - rival.x, ty - rival.y);
      if (d < bd) { bd = d; best = { x: tx + 0.5, y: ty + 0.5 }; }
    }
    if (best && Math.hypot(best.x - rival.x, best.y - rival.y) < Math.hypot(v.x - rival.x, v.y - rival.y)) return best;
    const d = Math.hypot(rival.x - v.x, rival.y - v.y) || 1;
    return { x: v.x + ((rival.x - v.x) / d) * 9, y: v.y + ((rival.y - v.y) / d) * 9 };
  }

  const after = (w, s) => w.t >= s;
  const go = (w, step) => { w.step = step; w.t = 0; };

  const PLAYS = {
    // ---- the moment its look changes: it stops, looks at its shoulder, and there it is
    bloom(w) {
      if (w.step === 0) {
        g.front();
        if (!after(w, 0.9)) return 'marvel';
        g.turnLook(w.to);
        go(w, 1);
      }
      if (!after(w, 1.5)) return 'marvel';
      return after(w, 2.6) ? null : w.to > w.was ? 'happy' : 'grump';
    },

    // ---- things that happen
    hide(w) { // the first meteor: behind the temple, and one eye round the corner
      if (w.step === 0) {
        const t = world.query({ kind: 'building' }).find((b) => b.type === 'temple' && g.care.ours(b));
        w.step = 1;
        // the back corner on the left or right, where its head shows past the wall
        if (t) { const right = me().x - me().y > t.x - t.y; w.right = right; g.walkTo(right ? t.tx + t.fw - 0.5 : t.tx - 0.5, right ? t.ty - 0.5 : t.ty + t.fh - 0.5, 1.1, true); }
        return 'duck';
      }
      if (w.step === 1) { g.face(w.right ? 1 : 0, w.right ? 0 : 1); g.front(); go(w, 2); } // it leans out past the wall
      if (w.step === 2) return after(w, 3.4) ? (go(w, 3), 'peek') : 'hide';
      if (w.step === 3) return after(w, 3) ? (go(w, 4), 'hide') : 'peek';
      if (w.step === 4) return after(w, 1.2) ? (go(w, 5), 'peek') : 'hide';
      return after(w, 3) ? null : 'peek';
    },
    mourn(w) { // stands with bowed head where somebody died, and leaves a flower
      if (w.step === 0) { w.step = 1; g.walkTo(w.x, w.y, 1.7); return 'idle'; }
      if (w.step === 1) { g.front(); go(w, 2); }
      if (w.step === 2) { if (!after(w, w.friend ? 9 : 5)) return 'mourn'; go(w, 3); }
      if (!after(w, 1)) return 'pick';
      g.soul.flowers.push({ x: w.x, y: w.y, t: g.time });
      if (g.soul.flowers.length > 6) g.soul.flowers.shift();
      return null;
    },
    cheer(w) { // a child is born, two people marry: it wants to be there
      if (w.step === 0) { w.step = 1; g.walkTo(w.x, w.y, 2.4); return 'idle'; }
      if (w.step === 1) { g.front(); go(w, 2); g.note('tune'); }
      if (after(w, w.dur)) return null;
      return w.dur > 4 ? 'dance' : 'tada';
    },
    guard(w) { // in the other god's way, arms out
      const r = game.systems.rival, s = r?.state, coming = s && (s.mode === 'come' || s.mode === 'prank');
      if (w.step === 0) { w.step = 1; const at = gate(world.sites.rival); g.walkTo(at.x, at.y, 1.5, true); return 'idle'; }
      if (w.step === 1) { go(w, 2); }
      if (w.step === 2) {
        if (coming) g.face(s.x - me().x, s.y - me().y);
        g.front();
        if (coming && Math.hypot(s.x - me().x, s.y - me().y) < 3.4) { r.god.scare('giant'); g.burst('gold'); go(w, 3); return 'tada'; }
        return after(w, coming ? 30 : 6) ? null : 'guard';
      }
      return after(w, 2.4) ? null : 'tada';
    },

    // ---- habits
    flower(w) { // picks one, comes over and holds it out to the hand
      if (w.step === 0) return after(w, 1.1) ? (go(w, 1), 'pick') : 'pick';
      const h = hand();
      if (w.step === 1) { w.step = 2; w.t = 0; w.tool = 'flower'; if (h && dist(h) < 18) g.walkTo(h.x, h.y, 2.2); return 'present'; }
      if (w.step === 2) {
        g.toHand(h);
        if (w.t > 1.4 && g.touched()) { w.step = 3; w.t = 0; g.note('flower'); g.note('heart'); g.burst('petal'); g.events.emit('giant-gift', { x: me().x, y: me().y }); return 'happy'; }
        if (after(w, 9)) { g.soul.flowers.push({ x: me().x + 0.5, y: me().y + 0.5, t: g.time }); return null; } // leaves it there
        return 'present';
      }
      return after(w, 1.6) ? null : 'happy';
    },
    ride(w) { // a child goes up on its shoulder for a walk round the houses
      const v = live(w.who);
      if (w.step < 2) {
        if (!calm(v) || (w.tries ??= 0) > 4) return null;
        if (dist(v) > 1.9) { w.tries++; if (!g.walkTo(v.x, v.y, 1.2)) return null; return 'idle'; }
        if (w.step === 0) { feel(v, [['cheer', 1.4, 'heart']]); go(w, 1); }
        g.face(v.x - me().x, v.y - me().y); g.front();
        if (!after(w, 0.9)) return 'pick';
        g.hold(v);
        w.rides = true; w.turn = 0; w.tries = 0;
        go(w, 2);
        g.note('tune');
        return 'happy';
      }
      if (v?.carriedBy !== me().id) return null; // the hand has them now
      if (w.turn < 4 && !g.night()) {
        const c = world.sites.village, a = (w.turn++ + (w.who % 4)) * 1.9;
        g.walkTo(c.x + Math.cos(a) * 6.5, c.y + Math.sin(a) * 6.5, 2.5);
        if (w.turn === 3) g.note('tune');
        return 'happy';
      }
      g.setDown();
      w.rides = false;
      feel(v, [['cheer', 1.8, 'heart']]);
      if (g.soul.friend === null) g.befriend(v);
      return null;
    },
    cairn(w) { // one more stone for the pile at its favourite place
      if (w.step === 0) {
        const r = live(w.what);
        if (!r || !plainRock(r)) return null;
        if (dist(r) > T.reach + 0.6) { if ((w.tries = (w.tries ?? 0) + 1) > 2 || !g.walkTo(r.x, r.y, T.reach)) return null; return 'idle'; }
        w.step = 1; w.t = 0;
      }
      if (w.step === 1) {
        if (!after(w, 1)) return 'pick';
        const r = live(w.what), p = place();
        if (!r || !plainRock(r) || !p) return null;
        g.hold(r, 'stone');
        w.step = 2;
        if (!g.walkTo(p.x, p.y, 0.8)) return null;
        return 'load';
      }
      if (w.step === 2) { g.front(); go(w, 3); }
      if (w.step === 3) {
        if (!after(w, 1)) return 'pick';
        g.keepLoad();
        g.soul.cairn = Math.min(6, g.soul.cairn + 1);
        g.events.emit('giant-cairn', { n: g.soul.cairn, x: me().x, y: me().y });
        if (g.soul.cairn === 6) g.burst('petal');
        go(w, 4);
      }
      return after(w, g.soul.cairn === 6 ? 2.4 : 1.4) ? null : g.soul.cairn === 6 ? 'tada' : 'proud';
    },

    // ---- company
    sit(w) {
      const p = place();
      if (!p) return null;
      if (w.step === 0) { w.step = 1; if (!g.walkTo(p.x, p.y, 0.8)) return null; return 'idle'; }
      if (w.step === 1) { g.front(); go(w, 2); }
      if (Math.floor(w.t / 5) !== Math.floor((w.t - 1 / 30) / 5)) g.note('tune');
      return after(w, 11) ? null : 'sit';
    },
    visit(w) { // its friend: a wave, and one back
      const v = friend();
      if (!calm(v)) return null;
      if (w.step === 0) { if (dist(v) > 2.6) { if ((w.tries = (w.tries ?? 0) + 1) > 3 || !g.walkTo(v.x, v.y, 1.8)) return null; return 'idle'; } g.face(v.x - me().x, v.y - me().y); g.front(); go(w, 1); g.note('heart'); feel(v, [['wave', 1.4, 'heart'], ['cheer', 1.4, 'heart']]); }
      return after(w, 2.6) ? null : 'wave';
    },

    // ---- games with the hand
    peekaboo(w) {
      const h = hand();
      if (w.step === 0) { g.toHand(h); go(w, 1); }
      return after(w, 6.4) ? null : 'peekaboo';
    },
    fetch(w) { // brings a stone, puts it down before the hand and waits for the throw
      const r = live(w.what);
      if (!r) return w.step > 3 ? null : (g.note('frown'), null);
      if (w.step === 0) { // to the stone
        if (!plainRock(r)) return null;
        if (dist(r) > T.reach + 0.6) { if ((w.tries = (w.tries ?? 0) + 1) > 3 || !g.walkTo(r.x, r.y, T.reach, w.n > 0)) return null; return 'idle'; }
        go(w, 1);
      }
      if (w.step === 1) {
        if (!after(w, 0.8)) return 'pick';
        if (!plainRock(r)) return null;
        g.hold(r, 'stone');
        w.step = 2;
        const h = hand();
        if (h && dist(h) < 22) g.walkTo(h.x, h.y, 2.4, w.n > 0);
        return 'load';
      }
      if (w.step === 2) { g.toHand(hand()); go(w, 3); return 'present'; }
      if (w.step === 3) { // holds it out, then sets it down where it can be taken
        if (!after(w, 0.9)) { g.toHand(hand()); return 'present'; }
        if (w.n >= ROUNDS) { g.setDown(); g.burst('gold'); go(w, 6); return 'tada'; }
        const m = g.side(), x = me().x + 0.7 * m + 0.6, y = me().y - 0.7 * m + 0.6;
        g.setDown(g.paths.walkable(Math.floor(x), Math.floor(y)) ? { x, y } : null);
        go(w, 4);
      }
      if (w.step === 4) { // now: throw it!
        if (r.held || r.airborne) { go(w, 5); w.fromX = me().x; return 'eager'; }
        if (dist(r) > 3) return null;
        return after(w, 9) ? null : 'eager';
      }
      if (w.step === 5) {
        if (r.held || r.airborne || r.sinking) { g.face(r.x - me().x, r.y - me().y); g.front(); return after(w, 14) ? null : 'eager'; }
        w.n++; w.tries = 0;
        go(w, 0);
        return 'eager';
      }
      return after(w, 1.8) ? null : 'tada';
    },
  };

  /** Would it like to do something of its own now? A new whim, or null for back to work. */
  function pick() {
    const s = g.soul, t = g.time, since = (k) => t - (s.last[k] ?? -1e6);
    const h = s.heed;
    if (h) {
      s.heed = null;
      if (t < h.by) return { ...h, by: undefined };
    }
    if (g.night() || g.tethered()) return null;
    const to = g.wantLook();
    if (to !== s.look && t - s.lookAt > 20) return { kind: 'bloom', was: s.look, to: s.look + Math.sign(to - s.look) };
    if (s.habits.includes('guard') && since('guard') > EVERY.guard) {
      const r = game.systems.rival?.state;
      if (r?.mode === 'come' && r.prank?.id !== 'gift' && r.prank?.id !== 'hello' && world.sites.rival) return { kind: 'guard' };
    }
    if (t < s.next || g.busy()) return null;
    const cruel = s.look <= -3, p = hand(), near = p && !game.systems.hand.state.held.length && dist(p) < HAND_NEAR;
    const can = {
      flower: () => !cruel && s.habits.includes('flower') && p && dist(p) < 18 && { kind: 'flower' },
      ride: () => {
        if (cruel || !s.habits.includes('ride')) return null;
        const f = friend(), kids = world.query({ kind: 'villager', x: me().x, y: me().y, r: 16 }).filter((v) => v.job === 'child' && calm(v));
        const who = f && kids.includes(f) ? f : nearest(kids);
        return who && { kind: 'ride', who: who.id };
      },
      cairn: () => {
        if (!s.habits.includes('cairn') || s.cairn >= 6 || !place()) return null;
        const r = nearest(world.query({ kind: 'rock', x: me().x, y: me().y, r: 22 }).filter(plainRock));
        return r && { kind: 'cairn', what: r.id };
      },
      fetch: () => {
        if (!near) return null;
        const r = nearest(world.query({ kind: 'rock', x: me().x, y: me().y, r: 14 }).filter(plainRock));
        return r && { kind: 'fetch', what: r.id, n: 0 };
      },
      peekaboo: () => near && !cruel && { kind: 'peekaboo' },
      visit: () => calm(friend()) && dist(friend()) < 20 && { kind: 'visit' },
      sit: () => place() && dist(s.place) < 45 && { kind: 'sit' },
    };
    // the one it has not done for longest, of those it may do again
    let best = null, bl = -Infinity;
    for (const k of Object.keys(can)) { const q = since(k); if (q > EVERY[k] && q - EVERY[k] > bl) { const w = can[k](); if (w) { best = w; bl = q - EVERY[k]; } } }
    return best;
  }

  return {
    pick, place, friend,
    begin(w) { g.soul.last[w.kind] = g.time; return { step: 0, t: 0, ...w }; },
    /** One tick of whim w while the giant stands. */
    step(w, dt) { w.t += dt; return PLAYS[w.kind]?.(w) ?? null; },
    over() { g.soul.next = g.time + REST; },
  };
}
