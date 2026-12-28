// Little boats. A harbour gets a trader now and then, who takes sacks the town can spare, leaves wood or ore
// for them, and one odd thing nobody asked for (trims.js ODD), which the hand may set down wherever it
// looks best. While a kind god's wonder stands, people come from over the sea as well.
//
// Part of the sim. A boat is data only ({ kind, x, y, dx, dy, t, phase, done }); src/village/marvels.js
// draws it. `(x, y)` is where it lies at the pier, `(dx, dy)` the way out to sea.
//
// Emits `trade-boat { x, y }` as one lies to, `odd-thing { type, x, y }`, and `newcomers { count, x, y }`.
import { BOATS as C } from './config.js';
import { findHarbour, BERTH } from '../voyage/harbour.js';
import { ODD } from './trims.js';

export function createBoats(game, S) {
  const { world, events, rng } = game;
  let boats = [], pilgrimT = 0, odd = 0;

  const wet = (x, y) => world.inBounds(x, y) && world.ground[y * world.w + x] <= 1;
  const dry = (x, y) => S.paths.walkable(x, y);

  /** Where a harbour with its corner on (ox, oy) meets the sea: { dx, dy, x, y, n } with (x, y) the
   * middle of its seaward side and n the tiles of beach before the water, or null away from the shore. */
  function shoreOf(ox, oy, fw, fh) {
    let best = null;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const x0 = dx ? ox + fw : ox + (fw >> 1) - 1, y0 = dy ? oy + fh : oy + (fh >> 1) - 1;
      let n = 0;
      while (n < 3 && !wet(x0 + dx * n, y0 + dy * n) && dry(x0 + dx * n, y0 + dy * n)) n++;
      let deep = 0;
      while (deep < 9 && wet(x0 + dx * (n + deep), y0 + dy * (n + deep)) && (deep > 4 || wet(x0 + dx * (n + deep) + dy, y0 + dy * (n + deep) + dx))) deep++;
      if (deep >= 6 && (!best || n < best.n)) best = { dx, dy, x: x0 + (dx ? 0 : 1), y: y0 + (dy ? 0 : 1), n };
    }
    return best;
  }

  /** A free tile on dry land near (x, y), nearest first, or null. */
  function landing(x, y) {
    let best = null, bd = Infinity;
    for (let ty = Math.floor(y) - 5; ty <= y + 5; ty++) for (let tx = Math.floor(x) - 5; tx <= x + 5; tx++) {
      const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
      if (d < bd && dry(tx, ty) && !S.buildingOn(tx, ty) && !world.query({ kind: 'decor', x: tx + 0.5, y: ty + 0.5, r: 0.7 }).length && !world.query({ kind: 'tree', x: tx + 0.5, y: ty + 0.5, r: 0.7 }).length) { bd = d; best = { x: tx + 0.5, y: ty + 0.5 }; }
    }
    return best;
  }
  const send = (kind, p, foot) => boats.push({ kind, x: p.x, y: p.y, dx: p.dx, dy: p.dy, foot, t: 0, phase: 'in', done: false });
  const berthOf = (b) => { const q = b.quay, out = q.n + 1.9; return { x: q.x + q.dx * out + q.dy * 0.9, y: q.y + q.dy * out + q.dx * 0.9, dx: q.dx, dy: q.dy }; };

  /** The trader is alongside: sacks go, goods and one odd thing come. */
  function trade(o) {
    const at = landing(o.foot.x, o.foot.y);
    if (!at) return;
    const vill = S.village('player'), spare = S.grainOf('player') - 300 - vill.town.pop * 12;
    const sacks = Math.min(C.sacks, Math.floor(Math.max(0, spare) * 0.4));
    if (sacks >= 40 && S.takeGrain('player', sacks)) {
      const kind = S.stockOf('player', 'ore') < S.stockOf('player', 'wood') ? 'ore' : 'wood';
      o.sold = sacks;
      world.spawn(kind, { x: at.x, y: at.y, z: world.heightAt(at.x, at.y), vx: 0, vy: 0, vz: 0, amount: Math.round(sacks * C.rate), grabbable: true, carriedBy: null, madeBy: 'village' });
    }
    const type = ODD[odd++ % ODD.length], spot = landing(o.foot.x + 1.2 * (o.dy ? 1 : -1), o.foot.y + 1.2 * (o.dx ? 1 : -1));
    if (spot) { S.putTrim(type, spot.x, spot.y); events.emit('odd-thing', { type, x: spot.x, y: spot.y }); }
  }
  /** Three with their bundles step ashore and walk up to the town. */
  function ashore(o) {
    const at = landing(o.foot.x, o.foot.y);
    if (!at) return;
    for (let k = 0; k < C.party; k++) {
      const v = S.spawnVillager('player', at.x, at.y);
      S.feel(v, o.foot.x - o.dx * 6, o.foot.y - o.dy * 6, [['wave', 1.6, 'heart']], 0.2 + k * 0.4);
    }
    events.emit('newcomers', { count: C.party, x: at.x, y: at.y });
  }

  return {
    get list() { return boats; },
    shoreOf,
    clear() { boats = []; pilgrimT = 0; odd = 0; },
    save: () => ({ boats, pilgrimT, odd }),
    load(s) { boats = s?.boats ?? []; pilgrimT = s?.pilgrimT ?? 0; odd = s?.odd ?? 0; },
    update(dt) {
      for (const o of boats) {
        o.t += dt;
        if (o.phase === 'in' && o.t >= C.sail) { o.phase = 'dock'; o.t = 0; events.emit('trade-boat', { x: o.x, y: o.y, kind: o.kind }); }
        else if (o.phase === 'dock') {
          if (!o.done && o.t >= C.dock * 0.4) { o.done = true; if (o.kind === 'trade') trade(o); else ashore(o); }
          if (o.t >= C.dock) { o.phase = 'out'; o.t = 0; }
        }
      }
      if (boats.some((o) => o.phase === 'out' && o.t >= C.sail)) boats = boats.filter((o) => o.phase !== 'out' || o.t < C.sail);
    },
    /** Once a second: is it time for the next one? */
    look(dt) {
      let quay = null;
      for (const b of S.own('player', 'harbour')) {
        if (b.stage !== 'done' || !(b.hp > 0) || b.burning > 0) continue;
        b.quay ??= shoreOf(b.tx, b.ty, b.fw, b.fh);
        if (!b.quay) continue;
        quay ??= b;
        b.boatIn = (b.boatIn ?? C.first) - dt;
        if (b.boatIn > 0 || boats.length > 1) continue;
        b.boatIn = C.every[0] + rng.next() * (C.every[1] - C.every[0]);
        send('trade', berthOf(b), { x: b.quay.x + 0.5, y: b.quay.y + 0.5 });
      }
      const t = S.village('player').town;
      if (!S.wonderOf('kind') || boats.some((o) => o.kind !== 'trade') || t.pop > t.beds + 2) return;
      if ((pilgrimT += dt) < C.pilgrims) return;
      pilgrimT = 0;
      if (quay) { send('people', berthOf(quay), { x: quay.quay.x + 0.5, y: quay.quay.y + 0.5 }); return; }
      const h = findHarbour(world);
      if (h && !game.systems.voyage?.ship?.state) send('people', { x: h.x + BERTH.x - 2.2, y: h.y + BERTH.y - 0.6, dx: 1, dy: 0 }, { x: h.x + 0.5, y: h.y + 0.5 });
    },
  };
}
