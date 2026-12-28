// The tales. Each is a small scene a player can read without words: somebody shows what is wrong, a
// picture bubble shows what they want, the thing to take glows and a ring or a dotted line shows where it
// goes. Then the hand may do that, or something else entirely, and they have a line for it.
//
// A tale: { id, title, time (s its candle burns, or Infinity when the scene has a clock of its own),
//   when(c)            may it happen now (default yes)
//   begin(c, t)        sets the scene, t.x/t.y and t.cast; false when there is no room for it
//   mark               its picture in the marker that points to it when it is off screen
//   teller             the role that speaks, and carries the scroll and the bubble
//   hello, again       what the teller says when the scroll is opened, and when it is not the first time
//   lost               what the teller says when the candle is out and nothing came of it
//   show(c, t)         what to draw while it runs: { bubbles: [[entity, pictures, over]] (over: a point the bubble
//                      stays above, so a moving speaker does not drag it across the scene), ring, arc, trail, glow }
//   focus(c, t)        where the eye should go when that is off screen (default: the teller)
//   update(c, t, dt)   once a tick
//   landed(c, t, e, p) something came down (e of this tale, or anything else); true = dealt with. p.thrown:
//                      it was moving when let go; p.hard: it was really flung. Aim is never perfect, so near
//                      counts everywhere, and only what is meant (p.hard) is cruel
//   magic(c, t, m, p)  a miracle took hold at p.x, p.y, p.r tiles wide
//   late(c, t)         the candle is out: an ending's name, or nothing (they pack up)
//   ends               name -> { kind: 'kind' | 'cruel' | 'odd', line, by (role), give, keep }
//   after(c, t, name)  the last touches to the scene
//   linger(c, t, dt)   runs for good after the ending, for a scene that stays }
// A picture is a sprite [name, options]. `give`: { worship, grain, wood, ore, people }.
// c is the stage (src/tales/stage.js); c.end(t, name) ends the tale, c.say(e, line) speaks.
const pic = (what) => ['tale-pic', { what }];
const SHEEP = ['tale-sheep', {}], CHILD = ['tale-child', {}], RAIN = ['orb', { miracle: 'rain' }];
const HALF = Math.SQRT1_2;
const near = (a, b, r) => Math.hypot(a.x - b.x, a.y - b.y) <= r;
/** Straight across the screen, to the left or the right. */
const across = (c) => { const s = c.rng.next() < 0.5 ? 1 : -1; return { x: HALF * s, y: -HALF * s }; };
const at = (o, d, k, side = 0) => ({ x: o.x + d.x * k - d.y * side, y: o.y + d.y * k + d.x * side });
const along = (o, d, p) => (p.x - o.x) * d.x + (p.y - o.y) * d.y;

// ---- 1. A farmer bets you cannot throw his sheep past the flag ----------------------------------
/** From (x, y) along d over water to dry ground: tiles to a step past the far bank, or 0. */
function crossing(c, x, y, d) {
  let wet = 0, k = 1;
  for (; k <= 9; k++) { if (c.isWater(x + d.x * k, y + d.y * k)) wet++; else if (wet) break; else if (k > 3) return 0; }
  if (wet < 2 || k > 8) return 0;
  const z = c.ground(x, y);
  for (const q of [k + 0.6, k + 1.6, k + 2.6]) {
    const p = { x: x + d.x * q, y: y + d.y * q };
    if (!c.walkable(p.x, p.y) || Math.abs(c.ground(p.x, p.y) - z) > 1.2 || !c.inView(p.x, p.y) || c.toBuilding(p.x, p.y, 2) < 1.5) return 0;
  }
  return k + 0.8;
}
const WAYS = [[1, -1], [-1, 1], [1, -0.4], [0.4, -1], [-1, 0.4], [-0.4, 1], [0, -1], [1, 0], [-1, 0], [0, 1]].map(([x, y]) => ({ x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) }));
const sheep = {
  id: 'sheep', title: 'The long throw', mark: ['tale-sheep', {}], time: 100, teller: 'farmer', hello: 'Bet you can\'t throw her over the river.', again: 'Same sheep. Same river. Same bet.', lost: 'Told you.',
  begin(c, t) {
    // across the river, both banks in the picture the game opens with; else anywhere there is water or room
    let best = null;
    const over = (x, y) => { best = null; for (const d of WAYS) { const far = crossing(c, x, y, d); if (far && c.inView(x + d.x * 1.2, y + d.y * 1.2) && c.open(x + d.x * 1.2, y + d.y * 1.2, { build: 1, room: 0.5 }) && c.bare(x + d.x * 1.3, y + d.y * 1.3)) { best = { d, far }; if (c.opening(x, y) && c.opening(x + d.x * far, y + d.y * far, 19)) return true; } } return false; };
    const wet = (x, y) => [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5], [2, -2], [-2, 2]].some(([a, b]) => c.isWater(x + a, y + b));
    let s = c.nearest({ is: wet, near: 3, far: 24, build: 1.6, room: 0.9, few: 1, fits: over });
    if (s) { over(s.x, s.y); }
    else {
      const d = across(c);
      s = c.spot({ near: 5, far: 24, build: 2, room: 1.2, fits: (x, y) => c.lane(x, y, d, -1, 10, { build: 1.5, room: 0.8 }) });
      best = { d, far: 7 };
    }
    if (!s) return false;
    const { d } = Object.assign(t, best);
    Object.assign(t, s);
    const f = at(t, d, t.far), e = at(t, d, 1.3);
    c.add(t, 'farmer', 'guest', t.x, t.y, { look: 'farmer' });
    c.add(t, 'sheep', 'beast', e.x, e.y, { beast: 'tale-sheep' });
    c.add(t, 'flag', 'relic', f.x, f.y, { art: ['tale-flag', {}], flutter: 3, grabbable: false });
    c.face(t.cast.farmer, f.x, f.y); c.face(t.cast.sheep, f.x, f.y);
  },
  show(c, t) {
    const { farmer, sheep: s } = t.cast, held = s.held;
    return { bubbles: [[farmer, t.no > 0 ? [SHEEP, pic('no')] : [SHEEP, pic('up'), pic('flag')]]], glow: held ? [] : [s],
      ring: { ...at(t, t.d, t.far + 1.2), r: 1.3 }, arc: s.path || s.airborne || s.dizzy > 0 ? null : { from: held ? at(t, t.d, 1.3) : s, to: at(t, t.d, t.far + 1.2) } };
  },
  update(c, t, dt) { t.no = Math.max(0, (t.no ?? 0) - dt); },
  landed(c, t, e, p) {
    const k = along(t, t.d, e), { farmer } = t.cast;
    if (e.role === 'farmer' && p.hard && Math.hypot(e.x - p.fromX, e.y - p.fromY) > 4) { c.comeBack(t, e, p); c.end(t, 'farmer'); return true; }
    if (e.role !== 'sheep') return false;
    const fair = p.thrown && along(t, t.d, { x: p.fromX, y: p.fromY }) < t.far - 1.6;
    if (p.water && fair && k >= t.far - 3) { // so nearly over: she paddles the last bit
      const q = at(t, t.d, t.far + 0.4);
      c.again(t, e, q.x, q.y); c.end(t, 'win'); return true;
    }
    if (!p.water && k >= t.far - 1.6) {
      if (!p.thrown) { c.end(t, 'carried'); return true; }
      if (fair) { c.end(t, 'win'); return true; }
      t.no = 3; // thrown from beside the flag: the farmer shakes his head
    } else if (p.thrown) { farmer.mood = 'cheer'; t.laugh = 1.6; }
    return false;
  },
  magic(c, t, m, p) { if (m.harm && near(t.cast.sheep, p, p.r)) { t.cast.sheep.soot = true; c.end(t, 'soot'); } },
  ends: {
    win: { kind: 'kind', line: 'Over the river! She wants to go again.', give: { grain: 200, worship: 10 }, keep: 'sheep' },
    carried: { kind: 'odd', line: 'You carried her. That is a taxi, not a throw.', give: { grain: 80 } },
    farmer: { kind: 'cruel', line: 'Baa.', by: 'sheep', memory: 'The farmer flew further than the sheep.', give: { worship: 20, grain: 100 }, keep: 'farmer' },
    soot: { kind: 'cruel', line: 'She was white this morning.', give: { worship: 15 } },
  },
  after(c, t) { c.remove(t.cast.flag); },
};

// ---- 2. A child lost in the wood ----------------------------------------------------------------
const child = {
  id: 'child', title: 'Lost in the wood', mark: ['tale-child', {}], time: 130, teller: 'mother', hello: 'Pip? PIP? It is nearly dark!', again: 'Pip! He has done it AGAIN.',
  begin(c, t) {
    const m = c.spot({ near: 3.5, far: 8, build: 1.3, room: 1.2 });
    const trees = (n) => (x, y) => c.world.query({ kind: 'tree', x, y, r: 3.2 }).length >= n;
    const birches = (x, y) => c.world.query({ kind: 'tree', x, y, r: 3.4 }).filter((o) => o.species === 'birch').length >= 3;
    const k = m && (c.nearest({ from: m, near: 9, far: 30, is: birches, build: 3.5, room: 1 }) ?? c.spot({ near: 13, far: 21, build: 4, room: 1.1, fits: trees(4) }) ?? c.spot({ near: 13, far: 24, build: 3, room: 1, fits: trees(1) }) ?? c.spot({ near: 12, far: 24, build: 3 }));
    if (!k) return false;
    Object.assign(t, m);
    c.add(t, 'mother', 'guest', m.x, m.y, { look: 'mother', mood: 'wave' });
    c.add(t, 'child', 'guest', k.x, k.y, { look: 'child', mood: 'cry' });
    c.face(t.cast.mother, k.x, k.y);
    t.trail = trail(c, m, k);
  },
  focus(c, t) { return t.cast.child.held ? t.cast.mother : t.cast.child; },
  show(c, t) {
    const { mother, child: k } = t.cast;
    if (t.meet) return { bubbles: [[mother, [pic('heart')]]] };
    if (k.held) return { bubbles: [[mother, [pic('heart')]]], ring: { x: mother.x, y: mother.y, r: 3 }, glow: [mother] };
    return { bubbles: [[mother, [CHILD, pic('q')]], [k, [['tale-person', { look: 'mother' }], pic('heart')]]], trail: t.trail, glow: [k] };
  },
  landed(c, t, e, p) {
    if (e.role !== 'child') return false;
    const { mother } = t.cast;
    if (!p.water && p.thrown && near(e, mother, 3.5)) { c.end(t, 'catch'); return true; }
    if (!p.water && near(e, mother, 1.8)) { c.end(t, 'home'); return true; }
    const v = Math.hypot(p.vx, p.vy), over = near({ x: p.fromX, y: p.fromY }, mother, 6) && near(e, mother, 15) && v < 13; // let go beside her in a hurry
    if (over || (near(e, mother, 8) && !(p.hard && p.water))) { // in sight of each other: they run
      if (p.water) { const l = c.nearestLand(e.x, e.y); e = c.again(t, e, l.x, l.y); }
      e.post = { x: e.x, y: e.y };
      t.meet = 11;
      return true;
    }
    if (!p.water && !p.thrown && c.giant && near(e, c.giant, 4)) { c.end(t, 'nanny'); return true; }
    if (p.water || p.hard) { c.comeBack(t, e, p); c.end(t, p.water ? 'swim' : 'air'); return true; }
    e.post = { x: e.x, y: e.y };
    t.trail = trail(c, mother, e);
    return true;
  },
  update(c, t, dt) {
    if (!t.meet) return;
    const { mother, child: k } = t.cast;
    if (k.held || mother.held) { t.meet = 0; return; }
    if (!c.free(k) || !c.free(mother)) return;
    k.mood = 'cheer';
    if (near(k, mother, 1.3) || (t.meet -= dt) <= 0) { t.meet = 0; k.path = mother.path = null; c.end(t, 'home'); return; }
    const dx = k.x - mother.x, dy = k.y - mother.y, l = Math.hypot(dx, dy);
    if (!mother.path) c.go(mother, k.x - (dx / l) * 0.8, k.y - (dy / l) * 0.8, { speed: 3.6 });
    if (!k.path) c.go(k, mother.x + (dx / l) * 0.8, mother.y + (dy / l) * 0.8, { speed: 2.4 });
  },
  magic(c, t, m, p) { if (m.harm && near(t.cast.child, p, p.r)) { t.cast.child.soot = true; c.end(t, 'scared'); } },
  /** Nobody came: the child walks home, cross. */
  late(c, t) { const k = t.cast.child; c.say(k, 'I was NOT lost.'); return null; },
  ends: {
    home: { kind: 'kind', line: 'Pip! You got a lift? From WHO?', give: { worship: 25 }, keep: 'painting' },
    catch: { kind: 'kind', line: 'Again! Again!', by: 'child', memory: 'Pip was thrown home, and caught.', give: { worship: 30 }, keep: 'painting' },
    nanny: { kind: 'odd', line: 'He is my best friend now.', by: 'child', memory: 'Pip has a nanny. It is made of rock.', give: { worship: 15, calm: true }, keep: 'toy' },
    air: { kind: 'cruel', line: 'I am telling EVERYONE.', by: 'child', memory: 'Pip came home by air. He told everyone.', give: { worship: 20 }, keep: 'beware' },
    swim: { kind: 'cruel', line: 'I can swim now. No thanks to you.', by: 'child', memory: 'Pip can swim now. Nobody asked him.', give: { worship: 20 }, keep: 'beware' },
    scared: { kind: 'cruel', line: 'I like the dark better.', by: 'child', memory: 'Pip is not afraid of the dark any more. Only of you.', give: { worship: 15 }, keep: 'beware' },
  },
  after(c, t, name) {
    const { child: k, mother } = t.cast;
    k.mood = name === 'home' || name === 'catch' || name === 'nanny' ? 'cheer' : 'idle';
    if (!near(k, mother, 2.8) && name !== 'nanny') { const back = () => { k.mood = 'idle'; c.go(k, mother.x + 0.6, mother.y + 0.4, { speed: 2.6 }); }; if (k.dizzy > 0) k.onUp = back; else back(); }
  },
};
/** Footprints from a to b: [{ x, y, axis }]. */
function trail(c, a, b) {
  const s = c.sim(), W = c.world.w, tile = (p) => Math.floor(p.y) * W + Math.floor(p.x);
  const way = s?.paths.find(tile(a), tile(b)) ?? [], out = [];
  for (let i = 2; i < way.length - 1; i++) {
    const x = (way[i] % W) + 0.5, y = ((way[i] / W) | 0) + 0.5, px = (way[i - 1] % W) + 0.5, py = ((way[i - 1] / W) | 0) + 0.5;
    const sx = x - px - (y - py), sy = x - px + y - py;
    out.push({ x, y, axis: Math.abs(sx) < 0.5 ? 2 : sx * sy >= 0 ? 0 : 1 });
  }
  return out;
}

// ---- 3. A boat that is going down ----------------------------------------------------------------
const boat = {
  id: 'boat', title: 'A leaky boat', mark: ['tale-pic', { what: 'boat' }], time: 120, teller: 'boat', hello: 'Help! It has a small hole! And a big one!', again: 'We fixed the hole! We found another.',
  begin(c, t) {
    const s = c.shore();
    if (!s) return false;
    Object.assign(t, s.water, { sand: s.sand });
    c.add(t, 'boat', 'relic', t.x, t.y, { z: Math.max(c.ground(t.x, t.y), c.world.seaLevel), art: ['tale-boat', {}], afloat: true, crew: 2, sink: 1, heft: 0.8, bob: true });
  },
  show(c, t) {
    const b = t.cast.boat;
    return { bubbles: b.held ? [] : [[b, [pic('boat'), pic('to'), pic('beach')]]], ring: { ...t.sand, r: 2 }, glow: b.held ? [] : [b] };
  },
  focus: (c, t) => (t.cast.boat.held ? t.sand : t.cast.boat),
  update(c, t) {
    const b = t.cast.boat;
    b.sink = b.afloat ? 1 + Math.floor((1 - Math.min(1, t.left / 120)) * 9) : 0;
    if (b.held) b.afloat = false;
  },
  landed(c, t, e, p) {
    if (e.role !== 'boat') return false;
    if (p.water) {
      const b = c.again(t, e, e.x, e.y, Math.max(c.ground(e.x, e.y), c.world.seaLevel));
      b.afloat = true;
      if (p.hard) { c.end(t, 'sunk'); return true; }
      if (near(b, t.sand, 4.4) && Math.hypot(b.x - t.x, b.y - t.y) > 0.8) { c.world.move(b, t.sand.x, t.sand.y, c.ground(t.sand.x, t.sand.y)); c.end(t, 'saved'); return true; } // near enough: they row the last bit
      return true; // set back down on the sea: still leaking
    }
    if (p.hard) c.end(t, 'crash');
    else c.end(t, !near(e, t.sand, 5) && c.toBuilding(e.x, e.y, 4) < 3 ? 'town' : 'saved');
    return true;
  },
  magic(c, t, m, p) { if (m.harm && near(t.cast.boat, p, p.r + 0.6)) c.end(t, 'burnt'); },
  /** Down it goes, slowly, with everyone waving; they wade ashore. */
  late(c, t) { ashore(c, t, t.sand); c.say(t.cast.crew0, 'Never mind. We will walk.'); c.poof(t.cast.boat); return null; },
  ends: {
    saved: { kind: 'kind', line: 'Dry land! We are never leaving it again.', give: { people: 2, grain: 150, worship: 15 } },
    town: { kind: 'odd', line: 'Nice harbour. Where do you keep the sea?', memory: 'There is a boat in the town. Nobody asks.', give: { people: 2, worship: 20 } },
    crash: { kind: 'cruel', line: 'Now it is ALL hole.', give: { worship: 20, wood: 150 } },
    sunk: { kind: 'cruel', line: 'Blub.', memory: 'The boat is under the sea. The crew can swim. Now.', give: { worship: 25 } },
    burnt: { kind: 'cruel', line: 'We had asked for LESS trouble.', memory: 'The leaky boat caught fire. At sea.', give: { worship: 20 } },
  },
  after(c, t, name) {
    const b = t.cast.boat, land = c.isWater(b.x, b.y) ? t.sand : b;
    const lost = name === 'sunk' || name === 'burnt';
    b.crew = 0; b.sink = 0;
    ashore(c, t, land);
    for (const g of [t.cast.crew0, t.cast.crew1]) {
      if (t.gives.people) { g.mood = 'cheer'; g.joins = true; } else { g.dizzy = 3; g.soot = name === 'burnt'; }
    }
    if (lost) { c.fx('smoke', b.x, b.y); c.remove(b); return; }
    if (name === 'crash') b.art = ['tale-boat', { state: 'wreck' }];
    b.afloat = b.bob = false;
    c.keep(b, ['The leaky boat', t.memory]);
  },
};

function ashore(c, t, land) {
  for (const [i, look] of ['fisher', 'green'].entries()) c.add(t, `crew${i}`, 'guest', land.x + 1.9 - i * 0.7, land.y - 0.5 + i * 0.6, { look });
}

// ---- 4. Nine stones and a ball -------------------------------------------------------------------
const PINS = [[0, 0], [1, -0.7], [1, 0.7], [2, -1.4], [2, 0], [2, 1.4], [3, -0.7], [3, 0.7], [4, 0]].map(([k, s]) => [k * 0.55, s * 0.62]);
const LANE = 6.2;
const stones = {
  id: 'stones', title: 'Nine stones', mark: ['tale-pic', { what: 'pins' }], time: 150, teller: 'keeper', hello: 'Grandad got five. He used his brother.', again: 'Back for more? Mind the hen.', lost: 'The stones will wait. They are good at it.',
  begin(c, t) {
    const d = t.d = across(c), fits = (b, r, n) => (x, y) => c.lane(x, y, d, -1, LANE + n, { build: b, room: r });
    const s = c.nearest({ near: 9, far: 58, is: (x, y) => c.covered(x, y, 'HEATH', 1) > 0.9 && c.covered(x + d.x * LANE, y + d.y * LANE, 'HEATH', 1) > 0.6, build: 3, room: 1.8, fits: fits(2.5, 1.5, 3) }) ?? c.spot({ near: 9, far: 17, build: 3, room: 2, fits: fits(2.5, 1.6, 4) }) ?? c.spot({ near: 9, far: 28, build: 2, room: 1.2, fits: fits(1.6, 1, 3) });
    if (!s) return false;
    Object.assign(t, s);
    const k = at(t, d, -0.6, d.x > 0 ? -1.5 : 1.5), b = at(t, d, LANE + 1, d.x > 0 ? -2.6 : 2.6);
    c.add(t, 'keeper', 'guest', k.x, k.y, { look: 'keeper' });
    c.add(t, 'ball', 'relic', t.x, t.y, { art: ['tale-ball', { r: 5 }], heft: 0.6, turn: 0 });
    c.add(t, 'board', 'relic', b.x, b.y, { grabbable: false });
    t.pins = PINS.map(([a, side], i) => { const q = at(t, d, LANE + a, side); const e = c.add(null, 'pin', 'relic', q.x, q.y, { grabbable: false, v: i % 3 }); e.tale = t.id; return e; });
    t.tries = t.now = t.best = 0; t.quiet = 0;
    c.face(t.cast.keeper, b.x, b.y);
  },
  show(c, t) {
    const { keeper, ball } = t.cast, rest = !t.rolling && !(t.again > 0);
    return { bubbles: [[keeper, [['tale-ball', { r: 5 }], pic('up'), ['tale-pin', {}]]]], glow: rest && !ball.held ? [ball] : [], arc: rest ? { from: ball.held ? t : ball, to: at(t, t.d, LANE - 0.6) } : null };
  },
  update(c, t, dt) { bowl(c, t, dt); },
  linger(c, t, dt) { bowl(c, t, dt); },
  landed(c, t, e, p) {
    if (e.part !== 'ball') { // a person skids on through the stones where they come down
      const v = Math.hypot(p.vx, p.vy);
      if (!p.thrown || p.water || !(v > 0) || (e.kind !== 'guest' && e.kind !== 'villager')) return false;
      for (let k = 0; k <= 2.4; k += 0.2) for (const pin of t.pins) if (!pin.down && Math.hypot(pin.x - e.x - (p.vx / v) * k, pin.y - e.y - (p.vy / v) * k) < 0.6) knock(c, t, pin, p.vx + (pin.x - e.x) * 4, p.vy + (pin.y - e.y) * 4, true);
      return false;
    }
    if (p.water) { const b = c.again(t, e, t.x, t.y); b.roll = null; if (p.thrown) t.rolling = true; return true; }
    if (p.thrown) {
      // it runs true: a throw that is a little off is drawn toward the middle of the stones
      const v = Math.hypot(p.vx, p.vy), mid = at(t, t.d, LANE + 1.1), dx = mid.x - e.x, dy = mid.y - e.y, l = Math.hypot(dx, dy) || 1;
      const pull = v > 0 && l > 1 && (p.vx * dx + p.vy * dy) / v / l > 0.8 ? 0.75 : 0, go = pull ? Math.max(0.8, 6.5 / v) : 0.8; // and rolls at least as far as the stones
      e.roll = { x: go * (p.vx * (1 - pull) + (dx / l) * v * pull), y: go * (p.vy * (1 - pull) + (dy / l) * v * pull) };
      if (v > 0) t.rolling = true;
    } else if (!near(e, t, 2.5)) t.again = 1.2; // set down: it rolls back to its mark
    return true;
  },
  late: (c, t) => (t.tries ? 'few' : null),
  ends: {
    many: { kind: 'kind', line: 'Grandad would have cried. Come back any time.', give: { worship: 25, ore: 200 } },
    few: { kind: 'odd', line: 'My hen got more. Keep practising.', give: { worship: 8 } },
    person: { kind: 'cruel', line: 'You bowled a PERSON. It still counts.', give: { worship: 25 } },
  },
  after(c, t) { t.over = true; for (const e of [t.cast.board, t.cast.ball, ...t.pins]) { e.stays = true; e.tip = ['Nine stones', '']; } },
};
/** One stone goes over, toward (dx, dy). */
function knock(c, t, pin, dx, dy, person) {
  const v = Math.hypot(dx, dy) || 1;
  pin.down = { x: dx / v, y: dy / v, t: 0, pushed: false };
  pin.side = dx - dy >= 0 ? 1 : 0;
  t.quiet = 0; t.hits = (t.hits ?? 0) + 1;
  if (person) t.person = true;
  c.emit('tale-pin', { x: pin.x, y: pin.y, z: pin.z });
}
/** The alley: whatever flies or rolls through the stones knocks them over, and they knock each other. */
function bowl(c, t, dt) {
  const { world } = c, ball = t.cast.ball, hand = c.game.systems.hand.state;
  // the town may have been built over it: the whole alley moves
  if ((t.look = (t.look ?? 1) - dt) <= 0) {
    t.look = 1;
    if ([t, ...t.pins].some((p) => c.toBuilding(p.x, p.y, 1) <= 0)) move(c, t);
  }
  const sweep = (e, vx, vy, reach, who) => {
    for (const pin of t.pins) if (!pin.down && Math.hypot(pin.x - e.x, pin.y - e.y) < reach) {
      knock(c, t, pin, pin.x - e.x + vx * 0.03, pin.y - e.y + vy * 0.03, who === 'person');
      if (who === 'ball') { const r = ball.roll, off = (pin.x - e.x) * -t.d.y + (pin.y - e.y) * t.d.x; r.x += t.d.y * off * 2.2; r.y -= t.d.x * off * 2.2; r.x *= 0.9; r.y *= 0.9; } // it glances off
    }
  };
  for (const id of hand.flights.keys()) {
    const e = world.get(id), f = hand.flights.get(id);
    if (!e || !f.thrown || Math.abs(e.x - t.pins[4].x) + Math.abs(e.y - t.pins[4].y) > 5 || e.z - c.ground(e.x, e.y) > 1.8) continue;
    sweep(e, f.vx, f.vy, 0.65, e.kind === 'villager' || e.kind === 'guest' ? 'person' : e.kind);
  }
  if (ball.roll && c.free(ball)) {
    // once past the stones, or wide of them, it soon stops: nobody waits for a lost ball
    const k0 = along(t, t.d, ball), wide = Math.abs((ball.x - t.x) * -t.d.y + (ball.y - t.y) * t.d.x);
    const lost = k0 > LANE + 3.4 || k0 < -1.5 || wide > 2.4;
    const r = ball.roll, k = Math.exp((lost ? -5 : -0.75) * dt), v = Math.hypot(r.x, r.y);
    const x = ball.x + r.x * dt, y = ball.y + r.y * dt;
    if (c.walkable(x, y) && c.toBuilding(x, y, 1) > 0.3) world.move(ball, x, y, c.ground(x, y)); else r.x = r.y = 0;
    ball.turn = (ball.turn + v * dt * 2.2) % 8;
    sweep(ball, r.x, r.y, 0.46, 'ball');
    r.x *= k; r.y *= k;
    if (v < 0.7) { ball.roll = null; t.again = 1.4; }
    t.quiet = 0;
  }
  for (const pin of t.pins) {
    const d = pin.down;
    if (!d) continue;
    d.t += dt;
    if (d.pushed || d.t < 0.12) continue;
    d.pushed = true;
    for (const o of t.pins) { // the ones it falls against
      const ox = o.x - pin.x, oy = o.y - pin.y, l = Math.hypot(ox, oy);
      if (!o.down && l < 1.05 && (ox * d.x + oy * d.y) / l > 0.55 && c.rng.next() < 0.6) knock(c, t, o, ox, oy, false);
    }
  }
  if (t.hits || t.rolling) t.quiet += dt;
  if ((t.hits || t.rolling) && !ball.roll && !ball.airborne && t.quiet > 0.7) score(c, t);
  if (t.again > 0 && !ball.held) {
    t.again -= dt;
    if (t.again <= 0) {
      for (const pin of t.pins) pin.down = null;
      if (c.live(ball)) { ball.roll = null; if (!near(ball, t, 0.3)) { c.fx('puff', ball.x, ball.y); world.move(ball, t.x, t.y, c.ground(t.x, t.y)); } }
    }
  }
}
function score(c, t) {
  const n = t.pins.filter((p) => p.down).length, better = n > t.best;
  t.now = n; t.tries++; t.hits = 0; t.rolling = false; t.again = Math.max(t.again ?? 0, 2);
  if (better) t.best = n;
  c.game.state.tales.best = t.best;
  const mid = t.pins[4];
  c.float(mid, `${n}`, null);
  const person = t.person;
  t.person = false;
  if (t.over) { // played for fun: a new best earns a little
    if (better) { c.worship(3 * n); c.fx('bloom', mid.x, mid.y); c.float(t.cast.board, `+${3 * n}`, 'flame'); c.emit('tale-open', { id: t.id, x: mid.x, y: mid.y }); }
    return;
  }
  t.cast.keeper.mood = n >= 5 ? 'cheer' : 'idle';
  if (person && n) c.end(t, 'person');
  else if (n >= 6) c.end(t, 'many');
  else if (t.tries >= 5) c.end(t, 'few');
}
function move(c, t) {
  const s = c.spot({ near: 9, far: 30, build: 2, room: 1.2, fits: (x, y) => c.lane(x, y, t.d, -1, LANE + 3, { build: 1.6, room: 1 }) });
  if (!s) return;
  const dx = s.x - t.x, dy = s.y - t.y;
  t.x += dx; t.y += dy;
  for (const e of [t.cast.board, t.cast.ball, ...t.pins]) if (!e.held) c.world.move(e, e.x + dx, e.y + dy, c.ground(e.x + dx, e.y + dy));
  t.cast.ball.roll = null;
}

// ---- 5. A very bad goose ---------------------------------------------------------------------------
const goose = {
  id: 'goose', title: 'A very bad goose', mark: ['tale-goose', {}], time: 130, teller: 'lady', hello: 'That goose ate my lunch. And my other goose.', again: 'It is back. It remembers me.', lost: 'We will eat indoors. For ever.',
  begin(c, t) {
    // by the duck pond nearest home
    const h = c.home, pond = (c.world.landmarks ?? []).filter((m) => m.kind === 'ducks').sort((a, b) => c.dist(a, h) - c.dist(b, h))[0];
    const round = (x, y) => [0, 1, 2, 3, 4, 5, 6, 7].every((k) => c.walkable(x + Math.cos(k * 0.785) * 2.2, y + Math.sin(k * 0.785) * 2.2));
    const s = (pond && c.nearest({ from: pond, near: 0, far: 12, is: (x, y) => c.onGrass(x, y, 2) && round(x, y), build: 2.8, room: 2.3, few: 3 })) ?? c.spot({ near: 7, far: 24, build: 2.8, room: 2.3, fits: round });
    if (!s) return false;
    Object.assign(t, s, { a: 0 });
    c.add(t, 'cloth', 'relic', t.x, t.y, { art: ['tale-table', { kind: 'picnic' }], grabbable: false, flat: true });
    for (const [i, look] of ['lady', 'red', 'violet'].entries()) c.add(t, look, 'guest', t.x, t.y, { look, ring: i * 0.62 + 0.9 });
    c.add(t, 'goose', 'beast', t.x, t.y, { beast: 'tale-goose', mood: 'honk', ring: 0 });
    goose.update(c, t, 0);
  },
  show(c, t) {
    const { goose: g } = t.cast;
    return { bubbles: g.held ? [] : [[g, [['grain', {}], pic('heart')], { x: t.x - 2.4, y: t.y - 2.4 }]], glow: g.held ? [] : [g] };
  },
  focus: (c, t) => t.cast.goose,
  /** Round and round the picnic they run, the goose behind them. */
  update(c, t, dt) {
    const g = t.cast.goose;
    // it stops and stares at grain, or an orb, held or thrown its way: a good aim always finds it there
    const hand = c.game.systems.hand.state, up = [...hand.held, ...hand.flights.keys()].map((id) => c.world.get(id)).find((e) => (e?.kind === 'grain' || e?.kind === 'orb') && near(e, t, 9));
    if (up && !g.path) c.face(g, up.x, up.y);
    const chase = c.free(g) && !g.path && !(g.dizzy > 0) && !t.lunch && !up;
    if (chase) t.a += dt * 1.25;
    for (const role of ['lady', 'red', 'violet', 'goose']) {
      const e = t.cast[role];
      if (!c.free(e) || e.path || e.dizzy > 0 || t.lunch) continue;
      if (role === 'lady' && !t.on) { if (dt) c.face(e, g.x, g.y); continue; } // she stands on the cloth with her scroll until somebody takes it
      if (role !== 'goose' && !chase) { e.running = false; e.mood = 'idle'; c.face(e, g.x, g.y); continue; }
      const a = t.a + e.ring, r = 2.1, x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
      if (dt && Math.hypot(e.x - x, e.y - y) > 0.8) { c.go(e, x, y, { speed: 4, direct: true }); continue; }
      c.face(e, e.x - Math.sin(a), e.y + Math.cos(a));
      e.running = true; e.gait += dt * 2.6;
      c.world.move(e, x, y, c.ground(x, y));
    }
    if (chase && (t.honk = (t.honk ?? 0) - dt) <= 0) { t.honk = 2.2; c.emit('tale-honk', { x: g.x, y: g.y, z: g.z }); }
    if (t.lunch || !c.free(g)) return;
    const food = c.world.query({ kind: 'grain', x: t.x, y: t.y, r: 7 }).find((f) => !f.held && !f.airborne && !f.sinking && !f.carriedBy);
    if (!food) return;
    t.lunch = food.id;
    c.go(g, food.x, food.y, { speed: 3.4, direct: true, then: () => {
      if (c.live(food)) { food.amount = (food.amount ?? 1) - 20; if (food.amount <= 0) c.world.remove(food.id); }
      c.end(t, 'fed');
    } });
  },
  landed(c, t, e, p) {
    if (e.role !== 'goose') {
      if (p.thrown && ['rock', 'tree', 'wood', 'ore'].includes(e.kind) && near(e, t.cast.goose, 2)) { c.end(t, 'gone'); return true; }
      return false;
    }
    if (p.hard || p.water) { c.end(t, 'gone'); return true; }
    if (c.rival && near(e, c.rival, 9)) { c.end(t, 'gift'); return true; }
    const a = t.a; // set down kindly, but hungry: straight back to work
    c.go(e, t.x + Math.cos(a) * 2.1, t.y + Math.sin(a) * 2.1, { speed: 4.2 });
    return true;
  },
  magic(c, t, m, p) { if (m.harm && near(t.cast.goose, p, p.r)) c.end(t, 'supper'); },
  ends: {
    fed: { kind: 'kind', line: 'It was only hungry! Now it follows me.', memory: 'Fed once. Loyal for ever. Still rude.', give: { worship: 20 } },
    gone: { kind: 'cruel', line: 'It will be back. Geese remember.', give: { worship: 20 }, keep: 'feather' },
    supper: { kind: 'cruel', line: 'Oh. Supper is early.', memory: 'The bad goose was very good, with onions.', give: { worship: 10, grain: 80 }, keep: 'feather' },
    gift: { kind: 'odd', line: 'It is THEIR goose now.', memory: 'The neighbours have a goose. They blame you.', give: { worship: 15, scare: 0.5 } },
  },
  after(c, t, name) {
    const g = t.cast.goose;
    t.cast.cloth.art = ['tale-table', { kind: 'picnic', eaten: true }];
    if (name === 'fed') { c.keep(g, ['The good goose', t.memory]); g.pet = true; g.mood = 'idle'; g.kindOf = 'pet'; }
    else if (name === 'gift') { c.keep(g, ['Their goose', t.memory]); g.pet = true; g.mood = 'honk'; g.around = { ...c.rival }; }
    else { c.fx('feathers', g.x, g.y); c.remove(g); }
  },
};

// ---- 6. A wedding that wants rain --------------------------------------------------------------------
const wedding = {
  id: 'wedding', title: 'Rain for luck', mark: ['tale-pic', { what: 'ring' }], time: 160, teller: 'bride', hello: 'Rain on a wedding is lucky. Go on. A little.', again: 'We waited. We really do like rain.', lost: 'Never mind. We will try a wetter day.',
  begin(c, t) {
    const s = c.nearest({ near: 8, far: 40, is: (x, y) => c.covered(x, y, 'FLOWERS', 3) > 0.75 && c.onGrass(x, y, 2) && c.inView(x - 1.7, y + 1.5), build: 4.5, room: 2.4 }) ??
      c.spot({ near: 8, far: 15, build: 5, room: 3 }) ?? c.spot({ near: 8, far: 26, build: 4, room: 2.2 });
    if (!s) return false;
    Object.assign(t, s);
    c.add(t, 'arch', 'relic', t.x, t.y, { art: ['tale-arch', {}], grabbable: false });
    c.add(t, 'bride', 'guest', t.x + 0.65, t.y + 0.15, { look: 'bride', facing: 'sw' });
    c.add(t, 'groom', 'guest', t.x + 0.15, t.y + 0.65, { look: 'groom', facing: 'se' });
    c.add(t, 'cake', 'relic', t.x - 1.7, t.y + 1.5, { art: ['tale-table', { kind: 'cake' }], grabbable: false });
    ['red', 'violet', 'green', 'lady'].forEach((look, i) => c.add(t, `guest${i}`, 'guest', t.x + 2.5 - i * 0.62, t.y + 0.7 + i * 0.6, { look, facing: 'nw' }));
  },
  show(c, t) { return { bubbles: [[t.cast.bride, [RAIN, pic('heart')]]], ring: { x: t.x + 0.6, y: t.y + 0.6, r: 2.6 }, want: 'rain' }; },
  landed(c, t, e, p) {
    if ((e.role === 'bride' || e.role === 'groom') && e.tale === t.id && (p.hard || p.water)) { c.comeBack(t, e, p); t.gone = e.role; c.end(t, 'swap'); return true; }
    if (e.kind === 'tree' && !p.hard && near(e, t, 4)) { c.end(t, 'tree'); return true; }
    return false;
  },
  magic(c, t, m, p) {
    if (!near(t, p, m.harm ? p.r + 1 : p.r)) return;
    if (m.harm) { for (const e of Object.values(t.cast)) if (e.kind === 'guest' && near(e, p, p.r + 0.5)) { e.soot = true; e.dizzy = 2; } c.end(t, 'fast'); }
    else if (m.name === 'rain') c.end(t, 'rain');
    else c.end(t, 'dance');
  },
  ends: {
    rain: { kind: 'kind', line: 'Wet, cold and married. Perfect!', give: { people: 2, worship: 25 } },
    dance: { kind: 'kind', line: 'Look! Grandma is doing cartwheels!', give: { people: 2, worship: 20 } },
    tree: { kind: 'odd', line: 'A tree! Now we have two trees.', by: 'groom', give: { people: 2, wood: 100 } },
    fast: { kind: 'cruel', line: 'I DO! I do. Can we go?', by: 'groom', memory: 'The fastest wedding ever held. Slightly burnt.', give: { worship: 25 } },
    swap: { kind: 'cruel', line: 'Fine. I will marry the cake.', memory: 'There was a wedding. One of them landed elsewhere.', give: { worship: 20 } },
  },
  after(c, t, name) {
    const { arch, bride, groom, cake } = t.cast, kind = t.kind !== 'cruel';
    arch.art = ['tale-arch', { state: name === 'fast' ? 'burnt' : kind ? 'bloom' : 'plain' }];
    c.keep(arch, ['Wedding arch', t.memory]);
    for (const e of Object.values(t.cast)) if (e.kind === 'guest' && !(e.dizzy > 0) && kind) e.mood = 'cheer';
    if (kind) { bride.joins = groom.joins = true; } else if (name === 'swap') { const e = t.cast[t.gone === 'bride' ? 'groom' : 'bride']; c.say(e, t.line); c.go(e, cake.x + 0.6, cake.y + 0.3); }
  },
};

// ---- 7. A stubborn old man, a hut and a boulder --------------------------------------------------------
const ROLL = 9.5, DOOR = 2.7;
const hut = {
  id: 'hut', title: 'Only a rock', mark: ['tale-ball', { r: 6 }], time: Infinity, teller: 'old', hello: 'I am not moving. The rock can move.', again: 'That rock again. Still not moving. Me, I mean.',
  begin(c, t) {
    // the rock comes off the foot of a cliff: somewhere under one with a clear roll to a place for the hut
    let d = null;
    const under = (x, y) => { const z = c.ground(x, y); return [[-1.6, 0], [0, -1.6], [-1.6, -1.6]].some(([a, b]) => c.ground(x + a, y + b) - z >= 1.8); };
    const roll = (x, y) => {
      d = null;
      for (const way of WAYS.slice(0, 6).concat([{ x: HALF, y: HALF }])) {
        const hx = x + way.x * ROLL, hy = y + way.y * ROLL, back = { x: -way.x, y: -way.y };
        if (!c.open(hx, hy, { build: 3.4, room: 2.2 }) || Math.abs(c.ground(hx, hy) - c.ground(x, y)) > 1.2 || !c.inView(hx, hy) || !c.lane(hx, hy, back, 1, ROLL - 1, { build: 2, room: 0.8 })) continue;
        d = back;
        return true;
      }
      return false;
    };
    let s = c.nearest({ near: 5, far: 40, is: under, build: 2, room: 0.9, fits: roll, few: 1 });
    if (s && roll(s.x, s.y)) s = { x: s.x - d.x * ROLL, y: s.y - d.y * ROLL };
    else {
      d = across(c);
      s = c.spot({ near: 9, far: 30, build: 3, room: 2, fits: (x, y) => c.lane(x, y, d, 1, ROLL, { build: 2, room: 0.7 }) });
    }
    t.d = d;
    if (!s) return false;
    Object.assign(t, s);
    const b = at(t, d, ROLL), o = c.beside(t, [2.4, 3.2, 1.6].flatMap((k) => [2, -2, 2.8, -2.8].map((side) => { const q = at({ x: 0, y: 0 }, d, k, side); return [q.x, q.y]; })));
    c.add(t, 'hut', 'relic', t.x, t.y, { art: ['tale-hut', {}], heft: 0.85 });
    c.add(t, 'rock', 'relic', b.x, b.y, { art: ['tale-ball', { r: 13 }], heft: 0.85, turn: 0 });
    c.add(t, 'old', 'guest', o.x, o.y, { look: 'old' });
    c.face(t.cast.old, b.x, b.y);
  },
  show(c, t) {
    const { hut: h, rock, old } = t.cast;
    const line = rock.held || h.held ? null : { from: rock, to: h };
    return { bubbles: [[old, [['tale-ball', { r: 6 }], pic('to'), pic('home')]]], glow: rock.held || h.held ? [] : [rock], roll: line };
  },
  focus: (c, t) => t.cast.rock,
  update(c, t, dt) {
    const { rock, hut: h, old } = t.cast;
    if (!c.free(rock) || !c.free(h)) return;
    const d = c.dist(rock, h);
    if (d <= DOOR) { c.end(t, 'bump'); return; }
    if (!(old.dizzy > 0) && !old.path && !old.held) { old.mood = d < 5.5 ? 'angry' : 'point'; c.face(old, rock.x, rock.y); }
    // it creeps until someone looks, then takes a bit over a minute, faster at the end
    const v = t.on ? 0.075 + 0.05 * Math.max(0, 1 - (d - DOOR) / 4) : d > ROLL - 1.5 ? 0.012 : 0, k = (v * dt) / d;
    const x = rock.x + (h.x - rock.x) * k, y = rock.y + (h.y - rock.y) * k;
    c.world.move(rock, x, y, c.ground(x, y));
    rock.turn = (rock.turn + v * dt * 2.1) % 8;
  },
  landed(c, t, e, p) {
    const { hut: h } = t.cast;
    if (e.role === 'rock' || (e.kind === 'rock' && p.thrown)) {
      if (!p.water && near(e, h, e.role === 'rock' ? 2.1 : 1.6)) { c.end(t, 'flat'); return true; }
      if (e.role !== 'rock') return false;
      if (p.water) t.rockGone = true;
      c.end(t, 'moved');
      return true;
    }
    if (e.role !== 'hut') return false;
    if (p.water || p.hard) { if (p.water) { const l = c.nearestLand(e.x, e.y); c.again(t, e, l.x, l.y); } c.end(t, 'dropped'); }
    else if (Math.hypot(e.x - t.x, e.y - t.y) > 1.5) c.end(t, 'view');
    return true;
  },
  magic(c, t, m, p) { if (m.harm && near(t.cast.hut, p, p.r + 1)) c.end(t, 'burnt'); },
  ends: {
    moved: { kind: 'kind', line: 'See? I told you it would move.', give: { ore: 250, worship: 20 } },
    view: { kind: 'odd', line: 'Nobody asked me. ...Nice view.', memory: 'He never moved. His hut did.', give: { worship: 20, people: 1 } },
    bump: { kind: 'odd', line: 'See? It only wanted to say hello.', memory: 'The rock stopped at the door. He calls it Susan.', give: { worship: 5 } },
    flat: { kind: 'cruel', line: 'I was out. My hut was in.', give: { worship: 25 } },
    dropped: { kind: 'cruel', line: 'I heard you had soft hands.', memory: 'The hut was moved. Mostly downwards.', give: { worship: 20 } },
    burnt: { kind: 'cruel', line: 'Well. Warm at last.', memory: 'It was a cold old hut. For a while it was not.', give: { worship: 20 } },
  },
  after(c, t, name) {
    const { hut: h, rock, old } = t.cast;
    if (t.kind === 'cruel') { h.art = ['tale-hut', { state: 'flat' }]; c.fx('smoke', h.x, h.y); }
    c.keep(h, [t.kind === 'cruel' ? 'What was a hut' : 'The old man\'s hut', t.memory]);
    if (t.rockGone) { t.cast.rock = null; } else c.keep(rock, [name === 'bump' ? 'Susan' : 'Only a rock', name === 'bump' ? 'She is no trouble.' : 'It is enjoying the rest.']);
    if (name === 'moved') old.mood = 'cheer';
    if (name === 'view') { old.joins = true; const q = c.nearestLand(h.x + 1.6, h.y + 1.6) ?? h; c.go(old, q.x, q.y, { speed: 3 }); }
  },
};

// ---- 8. A friend the giant's size ------------------------------------------------------------------------
const friend = {
  id: 'friend', title: 'Someone his size', mark: ['tale-pic', { what: 'giant' }], time: 170, teller: 'kid', hello: 'He talks to trees. The trees never answer.', again: 'He is still talking to that tree.', lost: 'He says the tree is a good listener.',
  when: (c) => !!c.giant,
  begin(c, t) {
    const s = c.nearest({ near: 8, far: 30, is: (x, y) => c.isWater(x + 7, y) && !c.isWater(x + 3.5, y - 2) && !c.isWater(x + 3, y + 1), build: 3.5, room: 2.4 }) ??
      c.spot({ near: 8, far: 15, build: 3.5, room: 3 }) ?? c.spot({ near: 8, far: 26, build: 3, room: 2 });
    if (!s) return false;
    Object.assign(t, s, { n: 0 });
    c.add(t, 'friend', 'relic', t.x, t.y, { grabbable: false, stones: 0 });
    const by = c.beside(t, [[2, -1.8], [-1.8, 2], [2.4, -0.6], [-0.6, 2.4], [2.2, 2.2], [1.6, -2.4]]);
    c.add(t, 'kid', 'guest', by.x, by.y, { look: 'child', facing: by.x > t.x ? 'sw' : 'se' });
    const turn = c.rng.next() * 6;
    for (let i = 0; i < 3; i++) {
      let q = null;
      for (let k = 0; k < 24 && !q; k++) { const a = turn + i * 2.1 + k * 0.26, r = 4 + (k % 3); const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r; if (c.open(x, y, { build: 1.2, room: 0.8 }) && c.inView(x, y) && Math.abs(c.ground(x, y) - c.ground(t.x, t.y)) <= 1) q = { x, y }; }
      q ??= { x: t.x + 2, y: t.y - 1 + i };
      c.add(t, `stone${i}`, 'relic', q.x, q.y, { art: ['rock', { size: 2 + (i < 2) }], stone: true, heft: 0.7 });
    }
  },
  show(c, t) {
    const stones = [0, 1, 2].map((i) => t.cast[`stone${i}`]).filter((e) => c.live(e)), held = stones.some((e) => e.held);
    return { bubbles: [[t.cast.kid, [pic('giant'), pic('heart'), pic('q')]]], glow: held ? [] : stones, ring: { x: t.x, y: t.y, r: 1.5 }, ghost: t.n };
  },
  landed(c, t, e, p) {
    if (e.role === 'kid') return false;
    const stone = e.stone || e.kind === 'rock';
    if (!stone && e.kind !== 'tree') return false;
    if (p.water) { if (e.stone) c.again(t, e, e.post.x, e.post.y); return true; }
    if (!near(e, t, 3.8) && !(near(e, t, 5.2) && e.stone && Math.hypot(e.x - t.x, e.y - t.y) < Math.hypot(e.post.x - t.x, e.post.y - t.y) - 0.6) && !(near({ x: p.fromX, y: p.fromY }, t, 3) && Math.hypot(p.vx, p.vy) < 10)) return true; // brought closer, or let go over the spot in a hurry, is near enough
    if (p.hard && Math.hypot(p.vx, p.vy) > 9 && t.n > 0 && near(e, t, 1.4)) { c.end(t, 'rubble'); return true; }
    if (!stone) { // a tree: only a body can wear it
      if (t.n < 2) return true;
      c.world.remove(e.id); t.cast.friend.hair = true; t.cast.friend.stones = 3; c.end(t, 'hair'); return true;
    }
    c.fx('puff', t.x, t.y);
    if (e.stone) c.remove(e); else c.world.remove(e.id);
    t.cast.friend.stones = ++t.n;
    c.emit('tale-pin', { x: t.x, y: t.y });
    if (t.n >= 3) c.end(t, 'friend');
    else { t.cast.kid.mood = 'cheer'; t.laugh = 1.2; t.laugher = 'kid'; }
    return true;
  },
  magic(c, t, m, p) { if (m.harm && t.n > 0 && near(t, p, p.r)) c.end(t, 'rubble'); },
  ends: {
    friend: { kind: 'kind', line: 'He told it a secret!', memory: 'The giant tells it everything. It never tells.', give: { worship: 25, calm: true } },
    hair: { kind: 'odd', line: 'It has HAIR! It looks like Dad!', memory: 'Best hair on the island.', give: { worship: 25, calm: true } },
    rubble: { kind: 'cruel', line: 'He is trying to put it back.', memory: 'It was nearly a friend.', give: { worship: 20, ore: 150 } },
  },
  after(c, t, name) {
    const f = t.cast.friend, g = c.giant;
    f.rubble = name === 'rubble';
    for (let i = 0; i < 3; i++) { const e = t.cast[`stone${i}`]; if (c.live(e)) c.poof(e); }
    c.keep(f, [f.rubble ? 'A pile of friend' : 'The giant\'s friend', t.memory]);
    f.heft = 0.85;
    t.cast.kid.mood = f.rubble ? 'cry' : 'cheer';
    if (g && !game(c).tether) c.emit('tether', { creatureId: g.id, x: t.x + 1.5, y: t.y + 1.5 });
  },
  /** Company: near his friend the giant is never bored for long. */
  linger(c, t, dt) {
    const f = t.cast.friend, g = c.giant, needs = c.game.systems.creature?.brain?.needs;
    if (g && needs && !f.rubble && c.live(f) && near(g, f, 5)) needs.boredom = Math.max(0, needs.boredom - dt * 0.05);
  },
};
const game = (c) => c.game.systems.creature?.state?.() ?? {};

/** In the order they are likely to come; the first is always the sheep, where a new player sees it. */
export const STORIES = [sheep, child, goose, stones, wedding, hut, friend, boat];
