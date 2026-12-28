// A festival. The player drops a load of grain on a garden's fountain and the town feasts for an evening:
// the day turns to dusk, tables go up round the fountain, everybody who can leave their work comes to
// eat, drink and dance, and the giant with them. The feast eats what the stores have to spare. Nobody is
// glum after it, families start more readily for a while, and a few of the rival's people run over to look;
// some of them never go home.
//
// Part of the sim (random only from game.rng). The state is one object, `f`, that src/village/marvels.js
// draws from: { b, x, y, t, dur, pot, eaten, tables: [{ x, y }], seats, late, turn }.
//
// Emits `festival { x, y }` and `festival-over { x, y, stayed }`.
import { FESTIVAL as C, VILLAGE as T } from './config.js';

export function createFestival(game, S) {
  const { world, events, rng } = game;
  let f = null; // the one going on
  let after = 0; // seconds of afterglow left

  const open = (x, y) => S.paths.walkable(Math.floor(x), Math.floor(y)) && !S.buildingOn(Math.floor(x), Math.floor(y));
  const seat = (x, y, fx, fy, pose) => ({ tile: Math.floor(y) * world.w + Math.floor(x), x, y, fx, fy, pose, by: 0 });

  /** Tables on open ground round the fountain with places at them, and room to dance between. */
  function lay(b) {
    const spots = [], tables = [], seats = [], h = world.heightAt(b.x, b.y);
    for (let y = b.ty - 6; y < b.ty + b.fh + 6; y++) for (let x = b.tx - 6; x < b.tx + b.fw + 6; x++)
      if (open(x, y) && Math.abs(world.heightAt(x + 0.5, y + 0.5) - h) <= 1.5 && !world.query({ kind: 'tree', x: x + 0.5, y: y + 0.5, r: 0.9 }).length) spots.push({ x: x + 0.5, y: y + 0.5, d: Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y) });
    spots.sort((p, q) => p.d - q.d || p.y - q.y || p.x - q.x);
    for (const p of spots) {
      if (tables.length >= C.tables) break;
      if (p.d < 2.2 || tables.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 2.6)) continue;
      tables.push({ x: p.x, y: p.y });
      for (const [dx, dy] of [[-0.2, 0.62], [0.22, 0.62], [-0.2, -0.6], [0.22, -0.6], [0.66, 0]]) if (open(p.x + dx, p.y + dy)) seats.push(seat(p.x + dx, p.y + dy, p.x, p.y, 'sip'));
    }
    for (const p of spots) {
      if (tables.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 1.3)) continue;
      seats.push(seat(p.x - 0.2, p.y + 0.12, b.x, b.y, 'dance'));
      if (p.d < 4.5) seats.push(seat(p.x + 0.25, p.y - 0.2, b.x, b.y, 'dance'));
    }
    return { tables, seats };
  }

  /** Someone to a place, for as long as the feast lasts. */
  function invite(v) {
    let k = f.seats.findIndex((s) => !s.by || !world.get(s.by)?.task);
    if (k < 0) return false;
    if (rng.next() < 0.4) { const j = f.seats.findIndex((s) => s.pose === 'dance' && (!s.by || !world.get(s.by)?.task)); if (j >= 0) k = j; }
    f.seats[k].by = v.id;
    S.give(v, { kind: 'feast', seat: f.seats[k] });
    return true;
  }
  const coming = (v) => v.hp > 0 && !(v.dying > 0) && !v.held && !v.airborne && !v.sinking && !v.migrant && !v.task && !(v.flee > 0) && !(v.burning > 0);

  function over() {
    let stayed = 0;
    for (const v of world.query({ kind: 'villager' })) {
      if (v.task?.kind === 'feast') { v.task = null; v.work = null; v.wait = (v.id % 9) * 0.4; }
      if (!v.guest) continue;
      if (game.state.won || (stayed < 1 + C.stay * f.guests && rng.next() < C.stay + 0.2)) { stayed++; S.join(v); }
      else S.goBack(v);
    }
    events.emit('festival-over', { x: f.x, y: f.y, stayed });
    f = null;
    after = C.after;
  }

  return {
    get state() { return f; },
    /** How much more readily families start just now. */
    get cheer() { return f || after > 0 ? C.births : 1; },
    get after() { return after; },
    /** Would a load of `n` grain on garden b start one? */
    ready: (b, n) => !f && b?.type === 'garden' && b.stage === 'done' && b.hp > 0 && b.owner === 'player' && (b.home ?? 'player') === 'player' && n >= C.least,
    start(b, pot) {
      f = { b: b.id, x: b.x, y: b.y, t: 0, dur: Math.min(C.long[1], C.long[0] + pot / 12), pot, eaten: 0, late: 0, guests: 0, ...lay(b) };
      const turn = C.hour - S.day();
      f.turn = S.day() > 0.1 && S.day() < 0.32 ? 0 : ((turn % 1) + 1) % 1; // share of a day the evening comes early
      after = 0;
      if (!game.state.won) f.guests = S.visit(Math.round(2 + rng.next() * 3));
      // the giant dances where there is room for it, clear of the tables
      const room = f.seats.filter((s) => s.pose === 'dance' && Math.hypot(s.x - b.x, s.y - b.y) > 3.6 && f.tables.every((o) => Math.hypot(o.x - s.x, o.y - s.y) > 2))[0];
      if (room) game.systems.creature?.dance?.(room.x, room.y, f.dur - 3);
      events.emit('festival', { x: b.x, y: b.y, dur: f.dur });
    },
    clear() { f = null; after = 0; },
    save: () => ({ f, after }),
    load(s) { f = s?.f ?? null; after = s?.after ?? 0; },
    /** A visitor from the other village has come. */
    receive(v) { if (!f) { S.goBack(v); return; } v.guest = true; if (!invite(v)) v.wait = 3; },
    update(dt) {
      if (after > 0) after -= dt;
      if (!f) return;
      const b = world.get(f.b);
      const was = Math.min(1, f.t / C.dusk), now = Math.min(1, (f.t + dt) / C.dusk), ease = (u) => u * u * (3 - 2 * u);
      if (f.turn) S.shiftDay(f.turn * (ease(now) - ease(was)));
      f.t += dt;
      if (!b || !(b.hp > 0) || b.stage !== 'done' || f.t >= f.dur) { over(); return; }
      if ((f.late -= dt) > 0) return;
      f.late = 1;
      const vill = S.village('player'), t = vill.town;
      t.grief = 0;
      t.mood = Math.min(1, t.mood + C.mood);
      // What is on the tables: first the player's gift, then whatever the stores can spare.
      let n = 0, eaters = 0;
      for (const v of world.query({ kind: 'villager' })) {
        if (v.task?.kind === 'feast') { n++; eaters++; v.hunger = 0; continue; }
        if (v.owner !== 'player' || !coming(v) || n >= C.crowd || f.t > f.dur - 6) continue;
        if (v.job === 'child') { v.game = 'ring'; v.gameT = 6; if (v.inside) S.wake(v, 10); continue; }
        if ((v.upUntil > S.time() && v.byHand) || Math.hypot(v.x - f.x, v.y - f.y) > 34) continue;
        if (invite(v)) n++;
      }
      let need = eaters * C.eats;
      const gift = Math.min(need, f.pot);
      f.pot -= gift; need -= gift; f.eaten += gift;
      const spare = S.grainOf('player') - T.birthReserve - t.pop * C.keep;
      if (need > 0 && spare > 0 && S.takeGrain('player', Math.floor(Math.min(need, spare)))) f.eaten += Math.floor(Math.min(need, spare));
    },
  };
}
