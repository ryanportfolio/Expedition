// What people do because they live here, not because a job says so: homes and couples, children, the
// evening and the night, and the errands anybody sensible runs without being asked. Part of the sim
// (randomness only from game.rng); how it looks is in signs.js and the painters.
//
// Homes. Everyone has one (`v.home`, a building id) while there are beds. Two grown people under one
// roof who are not kin become a couple (`v.mate`). When a new home stands empty, two singles who still
// lodge with somebody move in together. A couple with a free bed and grain in the store has a child
// before long. A child (`v.job` 'child', `v.age` seconds) follows a parent, plays tag, runs rings round
// the giant, and is grown after VILLAGE.childhood.
//
// The day (day.js). By day people work, and those with nothing to do sweep, water the flowers, carry in
// what lies about and plant trees. In the evening they stroll, sit by the fire, fish, talk and go to the
// tavern. At night they go home (`v.inside`: not drawn, not to be picked up) and the windows light up.
// Some stay up: a watchman with a lantern, half of those who pray, a few in the tavern. duty() says who
// has no evening off: builders with a site open, whoever fetches what it lacks, farmers when the store is
// empty, and anyone the hand has just set to work.
//
// Errands (`v.task`) come before everything: buckets for a fire, a hand up for somebody dizzy, a wave for
// newcomers, a flower for the dead.
//
// Cost: every decision is taken when somebody has finished the last thing they did, and what a whole
// village shares (homes, seats, places) is worked out once a second in tend(). Only walking children are
// moved every tick.
import { VILLAGE as T, KINDS, STOCK_KINDS } from './config.js';
import { pick, partOfDay, isDark } from './day.js';

const TAU = Math.PI * 2;
const MAX_GRAVES = 9, GRAVE_LIFE = 260;
const CRIB = 4.6; // seconds from the bundle coming into sight to the child at the door

export function createLives(game, S) {
  const { world, events, rng } = game;
  const { paths, streets, feelings } = S;
  let coming = []; // children on their way: { home, mum, dad, owner, at }
  const brigade = new Map(); // burning building id -> ids of those carrying water to it
  let fireT = 0;

  const alive = (v) => v && world.get(v.id) === v && v.hp > 0 && !(v.dying > 0);
  const grown = (v) => v.job !== undefined && v.job !== 'child';
  const free = (v) => alive(v) && !v.held && !v.airborne && !v.sinking && !v.migrant && !S.air.has(v.id);
  const standing = (b) => b && world.get(b.id) === b && b.stage === 'done' && b.hp > 0;
  const partOf = (v) => partOfDay(S.day(), v.id, v.job === 'child');
  const open = (x, y) => paths.walkable(x, y) && !streets.built(S.tileAt(x, y));
  const clearOfTrees = (x, y, r = 0.8) => !world.query({ kind: 'tree', x: x + 0.5, y: y + 0.5, r }).length;
  const kin = (a, b) => a.mum === b.id || a.dad === b.id || b.mum === a.id || b.dad === a.id || (a.mum && a.mum === b.mum);

  // ---- going somewhere and doing something there -------------------------------------------------

  /** Sends v to `p.tile` to take up `p.pose` for `p.t` seconds at (p.x, p.y), turned to (p.fx, p.fy). */
  function send(v, p) { v.plan = p; return follow(v); }
  function follow(v) {
    const p = v.plan;
    if (S.goto(v, p.tile)) {
      v.plan = null;
      v.work = { t: p.t, pose: p.pose, x: p.x, y: p.y, fx: p.fx, fy: p.fy, do: p.do, on: p.on };
      if (p.sign) feelings.sign(v, p.sign, { life: 1.6, wait: 0.6 });
    } else if (!v.path) v.plan = null; // no way there
    return true;
  }
  /** Takes a free seat out of `list` for `t` seconds, or null. */
  function takeSeat(list, t) {
    if (!list?.length) return null;
    const from = rng.int(list.length), now = S.time();
    for (let k = 0; k < Math.min(list.length, 6); k++) {
      const s = list[(from + k) % list.length];
      if (s.till > now) continue;
      s.till = now + t + 8;
      return s;
    }
    return null;
  }
  const sit = (v, list, pose, t, sign = null) => { const s = takeSeat(list, t); return s ? send(v, { ...s, pose, t, sign }) : false; };

  // ---- the places of a village -------------------------------------------------------------------

  const seat = (x, y, fx, fy) => ({ tile: S.tileAt(Math.floor(x), Math.floor(y)), x, y, fx, fy, till: 0 });
  /** Seats along the two front sides of building b, in pairs turned to each other. */
  function frontSeats(b, out, toward = false) {
    const add = (x, y, dx, dy) => {
      if (!open(Math.floor(x), Math.floor(y))) return;
      for (const s of [-0.27, 0.27]) out.push(toward ? seat(x + dx * s, y + dy * s, b.x, b.y) : seat(x + dx * s, y + dy * s, x - dx * s, y - dy * s));
    };
    for (let x = b.tx; x < b.tx + b.fw; x++) add(x + 0.5, b.ty + b.fh + 0.42, 1, 0);
    for (let y = b.ty; y < b.ty + b.fh; y++) add(b.tx + b.fw + 0.42, y + 0.5, 0, 1);
  }

  /** The beach by the village: places to stand with a rod, nearest the jetty first (none far inland). */
  function findShore(vill) {
    const { ground, w } = world, cx = Math.floor(vill.cx), cy = Math.floor(vill.cy), wet = (x, y) => world.inBounds(x, y) && ground[y * w + x] <= 1;
    const spots = [];
    for (let y = cy - 14; y <= cy + 14; y++) for (let x = cx - 24; x <= cx + 24; x++) {
      if (!world.inBounds(x, y) || ground[y * w + x] !== 2) continue;
      const d = wet(x + 1, y) && wet(x + 2, y) ? [1, 0] : wet(x, y + 1) && wet(x, y + 2) ? [0, 1] : null; // only shores that face the view
      if (d) spots.push({ x, y, d, far: Math.hypot(x - cx, y - cy) + (d[0] ? 0 : 2) });
    }
    spots.sort((a, b) => a.far - b.far || a.y - b.y || a.x - b.x);
    const out = [];
    for (const s of spots) {
      if (out.length >= 5) break;
      if (out.some((o) => Math.hypot(o.x - s.x - 0.5, o.y - s.y - 0.5) < 1.2) || !clearOfTrees(s.x, s.y)) continue;
      if (!Number.isFinite(paths.distance(S.tileAt(s.x, s.y), S.gate(vill)))) continue;
      out.push(seat(s.x + 0.5 + s.d[0] * 0.3, s.y + 0.5 + s.d[1] * 0.3, s.x + 0.5 + s.d[0] * 3, s.y + 0.5 + s.d[1] * 3));
    }
    return out;
  }

  function findPlaces(vill) {
    const mine = S.own(vill.owner).filter((b) => standing(b) && b.tx !== undefined);
    let key = mine.length + (vill.owner === 'player' ? world.query({ kind: 'decor' }).reduce((n, e) => (n * 7 + (e.type === 'bench' && !e.held ? Math.floor(e.x * 4) + Math.floor(e.y * 4) * 997 : 0)) | 0, 0) : 0);
    for (const b of mine) key = (key * 31 + b.id) | 0;
    vill.shore ??= findShore(vill);
    if (vill.placesKey === key && (vill.hearth < 0 || open(vill.hearth % world.w, Math.floor(vill.hearth / world.w)))) return;
    vill.placesKey = key;
    const of = (type) => mine.filter((b) => b.type === type);
    vill.taverns = []; vill.gardens = []; vill.holy = [];
    for (const b of of('tavern')) frontSeats(b, vill.taverns);
    for (const b of of('garden')) frontSeats(b, vill.gardens, true);
    for (const b of [...of('statue'), ...of('shrine')]) frontSeats(b, vill.holy, true);
    for (const b of of('bathhouse')) { frontSeats(b, vill.gardens, true); frontSeats(b, vill.taverns); }
    vill.gardenList = of('garden');
    vill.benches = world.query({ kind: 'decor' }).filter((e) => e.type === 'bench' && !e.held && vill.owner === 'player' && open(Math.floor(e.x), Math.floor(e.y))).flatMap((e) => [-0.17, 0.17].map((d) => seat(e.x + d, e.y + 0.08, e.x + d, e.y + 2)));
    vill.hearth = S.campSite(vill);
    vill.ring = [];
    if (vill.hearth >= 0) {
      const x = (vill.hearth % world.w) + 0.5, y = Math.floor(vill.hearth / world.w) + 0.5;
      for (let k = 0; k < 9; k++) { const a = 0.35 + (k * TAU) / 9; vill.ring.push(seat(x + Math.cos(a) * 1.08, y + Math.sin(a) * 1.08, x, y)); }
    }
    // Where they stop to talk: on the streets, well apart, one place for every few people.
    const near = streets.tiles.filter((i) => Math.hypot((i % world.w) + 0.5 - vill.cx, Math.floor(i / world.w) + 0.5 - vill.cy) < 6 + Math.sqrt(mine.length) * 2.2);
    vill.lanes = near;
    vill.talks = [];
    const spots = [], square = near.filter((i) => Math.hypot((i % world.w) + 0.5 - vill.cx, Math.floor(i / world.w) + 0.5 - vill.cy) < 3.5 + Math.sqrt(mine.length) * 1.1);
    for (let k = 0; k < square.length && spots.length < 4 + mine.length / 3; k++) {
      const i = square[(k * 37 + vill.phase) % square.length], x = (i % world.w) + 0.5, y = Math.floor(i / world.w) + 0.5;
      if (spots.some((o) => Math.hypot(o.x - x, o.y - y) < 2.5)) continue;
      spots.push({ x, y });
    }
    // Two or three to a circle, so filled ones stand together: seats of one spot follow each other.
    for (const [k, o] of spots.entries()) for (let s = 0; s < 2 + (k % 2); s++) { const a = 0.8 + (s * TAU) / (2 + (k % 2)); vill.talks.push(seat(o.x + Math.cos(a) * 0.36, o.y + Math.sin(a) * 0.36, o.x, o.y)); }
    vill.water = [...vill.gardens, ...vill.shore];
    if (!vill.water.length) for (const b of of('store')) frontSeats(b, vill.water); // the rain barrels
  }

  // ---- homes and couples ---------------------------------------------------------------------------

  /** A home and who lives there. `flats`: how many couples it has room for. */
  const roof = (b) => ({ b, cap: KINDS[b.type].cap, flats: Math.max(1, Math.floor(KINDS[b.type].cap / 4)), all: [], grown: [], couples: 0 });
  const paired = (v) => { const m = v.mate ? world.get(v.mate) : null; return alive(m) && m.mate === v.id && m.owner === v.owner ? m : null; };
  function lodge(h, v) { v.home = h.b.id; h.all.push(v); if (grown(v)) h.grown.push(v); }
  const singles = (h) => h.grown.filter((v) => { const m = paired(v); return !m || m.home !== v.home; });
  function wed(h, a, b) { a.mate = b.id; b.mate = a.id; h.couples++; }

  function households(vill, folk) {
    const roofs = S.homesOf(vill.owner).filter(standing).map(roof), byId = new Map(roofs.map((h) => [h.b.id, h]));
    const out = [];
    for (const v of folk) {
      const h = byId.get(v.home);
      if (h && h.all.length < h.cap) lodge(h, v); else { v.home = null; out.push(v); }
    }
    for (const v of out) {
      const room = (h) => h && h.all.length < h.cap;
      let h = byId.get(paired(v)?.home);
      if (!room(h) && !grown(v)) h = byId.get(world.get(v.mum)?.home) ?? byId.get(world.get(v.dad)?.home);
      if (!room(h)) {
        // With somebody who lives alone, else an empty home, else wherever there is most room.
        h = null;
        let best = Infinity;
        for (const r of roofs) {
          if (!room(r)) continue;
          const one = grown(v) && r.grown.length === 1 && !kin(r.grown[0], v), s = one ? -1 : r.all.length / r.cap;
          if (s < best) { best = s; h = r; }
        }
      }
      if (h) lodge(h, v);
    }
    for (const h of roofs) {
      let list = singles(h);
      h.couples = (h.grown.length - list.length) / 2;
      while (h.couples < h.flats && list.length > 1) {
        const a = list[0], b = list.find((o) => o !== a && !kin(a, o));
        if (!b) { list = list.slice(1); continue; }
        wed(h, a, b);
        list = list.filter((o) => o !== a && o !== b);
      }
    }
    // A home with a flat to let: two who still lodge with others set up together, or one joins a loner.
    for (const h of roofs) {
      if (h.couples >= h.flats || h.cap - h.all.length < 1) continue;
      const loner = singles(h)[0];
      if (!loner && h.cap - h.all.length < 2) continue;
      const seekers = [];
      for (const r of roofs) if (r !== h && r.couples > 0) for (const v of singles(r)) if (free(v)) seekers.push(v);
      const a = loner ?? seekers[0], b = a && seekers.find((o) => o !== a && !kin(a, o));
      if (b) { if (a !== loner) flit(a, h, byId); flit(b, h, byId); wed(h, a, b); continue; }
      // No two singles: a couple that shares a crowded home takes it.
      const crowded = !loner && roofs.find((r) => r.couples > r.flats && r !== h);
      const c = crowded && crowded.grown.find((v) => paired(v)?.home === v.home);
      if (c) { const m = paired(c); flit(c, h, byId); flit(m, h, byId); crowded.couples--; h.couples++; }
    }
    vill.roofs = roofs;
    for (const h of roofs) h.b.folk = h.all.length;
  }
  /** v moves to home h, belongings on their back (`v.shift` until they are there). */
  function flit(v, h, byId) {
    const r = byId.get(v.home);
    if (r) { r.all.splice(r.all.indexOf(v), 1); r.grown.splice(r.grown.indexOf(v), 1); }
    lodge(h, v);
    v.shift = h.b.id;
  }

  // ---- children --------------------------------------------------------------------------------------

  function families(vill, dt) {
    if (S.grainOf(vill.owner) < T.birthReserve + T.birthCost + T.birthPlenty * (vill.town?.pop ?? 0)) return; // a big town wants a fuller store first
    for (const h of vill.roofs) {
      if (!h.couples || h.b.burning > 0 || h.cap - h.all.length < 1 || coming.some((c) => c.home === h.b)) continue;
      if (rng.next() >= (dt * Math.min(h.couples, h.cap - h.all.length) * S.familyPace(vill)) / T.familyEvery[vill.owner]) continue;
      const mum = h.grown.find((v) => paired(v)?.home === v.home);
      if (!mum || !S.takeGrain(vill.owner, T.birthCost)) continue;
      coming.push({ home: h.b, mum: mum.id, dad: mum.mate, owner: vill.owner, at: S.time() + CRIB });
      events.emit('child-coming', { buildingId: h.b.id, owner: vill.owner, x: h.b.x, y: h.b.y, in: CRIB });
    }
  }
  const frontTile = (b) => { for (let k = 0; k < b.fw; k++) if (open(b.tx + k, b.ty + b.fh)) return S.tileAt(b.tx + k, b.ty + b.fh); return S.doorstep(b, b); };
  function arrive(c) {
    const b = c.home, i = standing(b) ? frontTile(b) : -1;
    if (i < 0) return;
    const v = child(c.owner, (i % world.w) + 0.5, Math.floor(i / world.w) + 0.5, world.get(c.mum), world.get(c.dad), b.id);
    feelings.feel(v, v.x + 1, v.y + 1, [['wave', 1.6, 'heart']], 0.2);
    for (const p of [world.get(c.mum), world.get(c.dad)]) if (alive(p) && !p.inside && !p.held && !(p.flee > 0) && !p.task) feelings.feel(p, v.x, v.y, [['cheer', 1.5, 'heart']], 0.3);
    events.emit('child-born', { id: v.id, buildingId: b.id, owner: c.owner, x: v.x, y: v.y });
  }
  function child(owner, x, y, mum, dad, home, age = 0) {
    const v = S.spawnVillager(owner, x, y);
    Object.assign(v, { job: 'child', age, mum: mum?.id ?? null, dad: dad?.id ?? null, home, game: 'follow', gameT: 14 });
    return v;
  }
  function growUp(v) {
    S.setJob(v, 'idle');
    v.game = null; v.hop = -1;
    if (!v.inside) feelings.feel(v, v.x + 1, v.y + 1, [['stretch', 0.7, null], ['cheer', 1.2, 'spark']]);
    events.emit('child-grown', { id: v.id, owner: v.owner, x: v.x, y: v.y });
  }

  /** Walks v tile by tile toward (gx, gy), or away from it and near (hx, hy). True once it can get no
   * nearer. No search: a child's game changes its mind too often to plan a route. */
  function trot(v, gx, gy, dt, pace, away = false, hx = 0, hy = 0) {
    const s = S.tileOf(v), w = world.w, sx = s % w, sy = (s / w) | 0;
    if (v.hop >= 0 && Math.max(Math.abs((v.hop % w) - sx), Math.abs(((v.hop / w) | 0) - sy)) > 1) v.hop = -1;
    if (v.hop < 0) {
      const score = (x, y) => (away ? Math.max(0, Math.hypot(x - hx, y - hy) - 3.4) * 3 - Math.min(5, Math.hypot(x - gx, y - gy)) : Math.hypot(x - gx, y - gy)) + (streets.built(y * w + x) ? 1.6 : 0);
      let best = -1, bs = score(sx, sy) - (away ? -0.4 : 0.05); // running away beats standing still
      for (const [dx, dy] of paths.D8) {
        const k = score(sx + dx, sy + dy);
        if (k < bs && paths.canStep(sx, sy, dx, dy)) { bs = k; best = S.tileAt(sx + dx, sy + dy); }
      }
      if (best < 0) return true;
      v.hop = best;
    }
    if (S.moveToward(v, (v.hop % w) + 0.3 + pick(v.id, 31) * 0.4, ((v.hop / w) | 0) + 0.3 + pick(v.id, 32) * 0.4, S.speed(v) * pace * dt)) v.hop = -1;
    return false;
  }

  /** One tick of a child who is up. */
  function play(v, dt) {
    const vill = S.village(v.owner), part = partOf(v);
    v.gameT -= dt;
    if (v.path && S.walk(v, dt)) return;
    if (v.wait > 0) { v.wait -= dt; if (!v.path) v.pose = 'idle'; return; }
    if (part === 'night') { v.hop = -1; goHome(v, vill); return; }
    if (v.gameT <= 0) {
      const r = rng.next(), kids = vill.kids?.length ?? 0;
      v.gameT = 12 + rng.next() * 14;
      const giant = v.owner === 'player' ? giantNear(vill) : null;
      v.game = r < 0.3 ? 'follow' : giant && r < 0.6 ? 'giant' : kids > 1 && r < 0.92 ? 'tag' : 'ring';
    }
    const at = playground(vill);
    if (v.game === 'giant') {
      const c = giantNear(vill);
      if (!c) { v.gameT = 0; return; }
      v.spin = (v.spin ?? pick(v.id, 3) * TAU) + dt * 0.95;
      if (trot(v, c.x + Math.cos(v.spin) * 2.3 - 0.5, c.y + Math.sin(v.spin) * 2.3 - 0.5, dt, 1.35)) v.pose = 'cheer'; else v.pose = 'flee';
      return;
    }
    if (v.game === 'tag') {
      const tag = (vill.tag ??= { it: 0 });
      let it = world.get(tag.it);
      if (!it || it.job !== 'child' || it.game !== 'tag' || it.inside || it.held || it.owner !== v.owner) { it = v; tag.it = v.id; tag.prey = 0; }
      if (it !== v) {
        const d = Math.hypot(it.x - v.x, it.y - v.y);
        if (d > 5 && Math.hypot(v.x - at.x, v.y - at.y) < 3) { v.pose = 'cheer'; if (v.hop < 0) return; } // too far off to run from: come and get me
        v.pose = trot(v, it.x - 0.5, it.y - 0.5, dt, 1.15, true, at.x - 0.5, at.y - 0.5) ? 'cheer' : 'flee';
        return;
      }
      let prey = world.get(tag.prey);
      if (!prey || prey === v || prey.game !== 'tag' || prey.job !== 'child' || prey.inside || prey.held) {
        prey = null;
        for (const o of vill.kids) if (o !== v && o.game === 'tag' && alive(o) && !o.inside && !o.held && (!prey || Math.hypot(o.x - v.x, o.y - v.y) < Math.hypot(prey.x - v.x, prey.y - v.y))) prey = o;
        tag.prey = prey?.id ?? 0;
      }
      if (!prey) { // nobody to chase: call the nearest two over
        const others = vill.kids.filter((o) => o !== v && alive(o) && !o.inside && !o.held && partOf(o) !== 'night').sort((a, b) => Math.hypot(a.x - v.x, a.y - v.y) - Math.hypot(b.x - v.x, b.y - v.y) || a.id - b.id).slice(0, 2);
        for (const o of others) { o.game = 'tag'; o.gameT = v.gameT = 16; o.wait = 0; }
        if (!others.length) v.game = 'ring';
        return;
      }
      v.pose = 'flee';
      trot(v, prey.x - 0.5, prey.y - 0.5, dt, 1.4);
      if (Math.hypot(prey.x - v.x, prey.y - v.y) < 0.75) { tag.it = prey.id; tag.prey = 0; prey.wait = 1.1; prey.hop = -1; feelings.sign(v, 'spark', { life: 0.7 }); }
      return;
    }
    if (v.game === 'ring') { // round and round the garden
      v.spin = (v.spin ?? pick(v.id, 3) * TAU) + dt * 0.8;
      v.pose = trot(v, at.x + Math.cos(v.spin) * 2 - 0.5, at.y + Math.sin(v.spin) * 2 - 0.5, dt, 1.2) ? 'idle' : 'flee';
      return;
    }
    let p = world.get(v.mum);
    if (!alive(p) || p.inside || p.held) p = world.get(v.dad);
    if (!alive(p) || p.inside || p.held || p.task) { v.gameT = 0; return; }
    const d = Math.hypot(p.x - v.x, p.y - v.y);
    if (d < 1.2 && v.hop < 0) { v.wait = 0.4 + rng.next() * 0.5; v.pose = 'idle'; S.turn(v, p.x, p.y); return; }
    v.pose = d > 3 ? 'flee' : 'walk';
    if (trot(v, p.x - 0.5, p.y - 0.5, dt, d > 3 ? 1.45 : 1.05)) { v.wait = 0.8; v.pose = 'idle'; if (d > 4) v.gameT = 0; }
  }
  const giantNear = (vill) => { for (const c of world.query({ kind: 'creature' })) if (!c.held && Math.hypot(c.x - vill.cx, c.y - vill.cy) < 15) return c; return null; };
  function playground(vill) {
    const g = vill.gardenList?.[0];
    if (g) return g;
    return vill.hearth >= 0 ? { x: (vill.hearth % world.w) + 0.5, y: Math.floor(vill.hearth / world.w) + 0.5 } : { x: vill.cx, y: vill.cy };
  }

  // ---- the hours -------------------------------------------------------------------------------------

  /** True when v has no evening off: the town needs what they do now. */
  function duty(v, vill, part) {
    if (v.upUntil > S.time()) return true;
    switch (v.job) {
      case 'builder': return vill.busy;
      case 'forester': return vill.shortWood;
      case 'miner': return vill.shortOre;
      case 'farmer': return vill.starving;
      case 'worshipper': return pick(v.id, 5) < (part === 'evening' ? 0.6 : 0.45);
      default: return false;
    }
  }

  /** What v does next when it is not their job. True when they have been given something to do. */
  function think(v) {
    const vill = S.village(v.owner);
    if (v.task) return errand(v, vill);
    if (v.yawn) { v.yawn = false; feelings.feel(v, v.x + 1, v.y + 1, [['stretch', 1.1]], pick(v.id, 9) * 0.3); return true; }
    if (v.shift && !S.carried(v)) return moveIn(v);
    if (v.plan) return follow(v);
    const part = partOf(v);
    if (part === 'work' || duty(v, vill, part)) { v.rest = false; return lunch(v); }
    const it = S.carried(v);
    if (it && S.canTake(v.owner, it.kind)) { S.deliver(v, it); return true; } // the last load of the day
    if (it) S.dropCarry(v);
    v.rest = true;
    if (part === 'evening') { evening(v, vill); return true; }
    if (v.watch) return patrol(v, vill);
    if (S.day() < 0.29 && pick(v.id, 40 + S.dayNumber()) < 0.2 && (sit(v, vill.taverns, 'sip', 14 + rng.next() * 8, 'note') || sit(v, vill.ring, 'sit', 16))) return true;
    goHome(v, vill);
    return true;
  }
  const NOON = [0.735, 0.775];
  function lunch(v) {
    const p = S.day(), n = S.dayNumber();
    if (p < NOON[0] || p > NOON[1] || v.lunch === n || v.job === 'builder' || S.carried(v)) return false;
    v.lunch = n;
    v.work = { t: 5 + pick(v.id, 6) * 2, pose: 'sit' };
    return true;
  }

  function evening(v, vill) {
    const r = rng.next(), late = S.day() > 0.1 && S.day() < 0.5;
    if (vill.benches?.length && rng.next() < 0.22 && sit(v, vill.benches, 'sit', 14 + rng.next() * 12, rng.next() < 0.2 ? 'heart' : null)) return;
    if (r < 0.24 && sit(v, vill.taverns, vill.town.mood > 0.75 && rng.next() < 0.5 ? 'dance' : 'sip', 12 + rng.next() * 14, rng.next() < 0.4 ? 'note' : null)) return;
    if (r < 0.46 && sit(v, vill.ring, 'sit', 18 + rng.next() * 16, rng.next() < 0.3 ? 'note' : null)) return;
    if (r < 0.62 && sit(v, vill.gardens, rng.next() < 0.6 ? 'chat' : 'idle', 12 + rng.next() * 10, rng.next() < 0.2 ? 'heart' : null)) return;
    if (r < 0.74 && !late && fish(v, vill)) return;
    if (r < 0.88 && sit(v, vill.talks, 'chat', 12 + rng.next() * 12, rng.next() < 0.2 ? 'note' : null)) return;
    if (r < 0.92 && sit(v, vill.holy, 'kneel', 5, null)) return;
    stroll(v, vill);
  }
  function fish(v, vill) {
    const t = 16 + rng.next() * 14, s = takeSeat(vill.shore, t);
    if (!s) return false;
    return send(v, { ...s, pose: 'fish', t, do: 'fish', on: { x: s.fx, y: s.fy } });
  }
  /** Along the streets and back, arm in arm when there are two of them. */
  function stroll(v, vill) {
    if (!vill.lanes?.length) { v.wait = 2 + rng.next() * 3; v.pose = 'idle'; return; }
    let i = -1;
    for (let k = 0; k < 4; k++) { const j = vill.lanes[rng.int(vill.lanes.length)]; if (Math.hypot((j % world.w) - v.x, Math.floor(j / world.w) - v.y) < 11) { i = j; break; } }
    if (i < 0) { v.wait = 2 + rng.next() * 3; v.pose = 'idle'; return; }
    const x = (i % world.w) + 0.5, y = Math.floor(i / world.w) + 0.5, t = 1.5 + rng.next() * 3, m = paired(v);
    const two = m && free(m) && !m.task && !m.inside && !m.plan && m.rest && Math.hypot(m.x - v.x, m.y - v.y) < 5;
    send(v, { tile: i, x: x - (two ? 0.2 : 0), y: y + (two ? 0.2 : 0), fx: x + 1, fy: y + 1, pose: 'idle', t, sign: two && rng.next() < 0.5 ? 'heart' : null });
    if (two) { m.path = null; m.work = null; m.wait = 0; send(m, { tile: i, x: x + 0.2, y: y - 0.2, fx: x + 1, fy: y + 1, pose: 'idle', t }); }
  }
  function patrol(v, vill) {
    const i = vill.lanes?.length ? vill.lanes[rng.int(vill.lanes.length)] : -1;
    if (i < 0) { v.wait = 3; v.pose = 'idle'; return true; }
    return send(v, { tile: i, x: (i % world.w) + 0.5, y: Math.floor(i / world.w) + 0.5, fx: vill.cx, fy: vill.cy, pose: 'idle', t: 2 + rng.next() * 2 });
  }

  /** Time off in the working day: the small jobs nobody is given, or a rest. */
  function spare(v) {
    const vill = S.village(v.owner);
    v.rest = true;
    if (vill.town.homeless > 0 && !v.home && rng.next() < 0.4 && sit(v, vill.ring, 'sit', 8)) return;
    const wreck = S.chooseWreck(v);
    if (wreck) { v.rest = false; S.clearWreck(v, wreck); return; } // nobody leaves a ruin standing in the street
    const r = rng.next();
    // Something lying about that a store could use.
    if (vill.loose?.length) {
      let best = null;
      for (const it of vill.loose) if (world.get(it.id) === it && !it.carriedBy && S.grounded(it) && !(it.claim > S.time()) && !S.bad(v, it.id) && (!best || Math.hypot(it.x - v.x, it.y - v.y) < Math.hypot(best.x - v.x, best.y - v.y))) best = it;
      if (best) {
        best.claim = S.time() + 25;
        send(v, { tile: S.tileOf(best), pose: 'work', t: 0.3, do: 'take', on: best });
        if (v.plan || v.work) { v.rest = false; return; }
      }
    }
    if (r < 0.1 && vill.plant && v.owner) {
      const p = vill.plant;
      vill.plant = null;
      send(v, { tile: S.tileAt(Math.floor(p.x), Math.floor(p.y)), fx: p.x, fy: p.y, pose: 'plant', t: 3.2, do: 'plant', on: { x: p.x, y: p.y, species: p.species } });
      return;
    }
    if (r < 0.34 && vill.lanes?.length) {
      const i = vill.lanes[rng.int(vill.lanes.length)], x = (i % world.w) + 0.5, y = Math.floor(i / world.w) + 0.5;
      send(v, { tile: i, x, y, fx: x + 1, fy: y + (rng.next() < 0.5 ? 1 : -1), pose: 'sweep', t: 5 + rng.next() * 4 });
      return;
    }
    if (vill.benches?.length && r > 0.9 && sit(v, vill.benches, 'sit', 9)) return;
    if (r < 0.46 && sit(v, vill.gardens, 'water', 4 + rng.next() * 3)) return;
    if (r < 0.62 && sit(v, vill.talks, 'chat', 6 + rng.next() * 6)) return;
    if (r < 0.7 && sit(v, vill.taverns, 'sip', 6 + rng.next() * 5)) return;
    if (r < 0.77 && sit(v, vill.holy, 'kneel', 4)) return;
    if (r < 0.82 && fish(v, vill)) return;
    if (r < 0.95) { stroll(v, vill); return; }
    v.pose = 'idle';
    v.wait = 2 + rng.next() * 3;
  }

  // ---- home and out again ------------------------------------------------------------------------------

  const doorTile = (b) => S.tileAt(b.tx, b.ty + b.fh - 1);
  function moveIn(v) {
    const b = world.get(v.shift);
    if (!standing(b) || v.home !== b.id) { v.shift = 0; return true; }
    const i = frontTile(b);
    if (i < 0) { v.shift = 0; return true; }
    if (S.goto(v, i)) {
      v.shift = 0;
      const m = paired(v);
      feelings.feel(v, m && !m.inside ? m.x : b.x, m && !m.inside ? m.y : b.y, [['cheer', 1.4, 'heart']]);
    } else if (!v.path) v.shift = 0;
    return true;
  }
  function goHome(v, vill) {
    const b = world.get(v.home);
    if (standing(b) && !(b.burning > 0)) {
      if (S.goto(v, doorTile(b), b.id)) enter(v, b);
      return;
    }
    if (sit(v, vill.ring, 'doze', 12)) return; // no bed: a place by the fire
    if (vill.hearth >= 0 && Math.hypot((vill.hearth % world.w) - v.x, Math.floor(vill.hearth / world.w) - v.y) > 3.5) { if (!S.goto(v, vill.hearth) && v.path) { v.path.length = Math.max(1, v.path.length - 2); return; } }
    v.work = { t: 8, pose: 'doze' };
  }
  function enter(v, b) {
    v.inside = b.id; v.grabbable = false;
    b.indoors = (b.indoors ?? 0) + 1;
    v.path = null; v.work = null; v.plan = null; v.pose = 'idle'; v.wait = 1 + rng.next(); v.hop = -1;
  }
  function leave(v) {
    if (!v.inside) return;
    const b = world.get(v.inside);
    if (b) b.indoors = Math.max(0, (b.indoors ?? 0) - 1);
    v.inside = 0; v.grabbable = true; v.wait = 0;
  }
  /** One tick of someone indoors. */
  function sleep(v, dt) {
    if ((v.wait -= dt) > 0) return;
    v.wait = 1.2;
    const b = world.get(v.inside), part = partOf(v);
    if (standing(b) && !(b.burning > 0) && part === 'night' && !duty(v, S.village(v.owner), part)) return;
    leave(v);
    const i = standing(b) ? frontTile(b) : -1;
    if (i >= 0) S.goto(v, i);
    v.yawn = part !== 'night' && v.job !== 'child';
  }

  // ---- errands -------------------------------------------------------------------------------------------

  function give(v, task) {
    leave(v);
    if (S.carried(v)) S.dropCarry(v);
    v.path = null; v.work = null; v.plan = null; v.wait = 0; v.react = null; v.hop = -1;
    v.task = task;
  }
  /** The nearest `n` grown people of `owner` who can leave what they are doing. */
  function call(owner, x, y, r, n, ok = null) {
    return world.query({ kind: 'villager', x, y, r }).filter((v) => v.owner === owner && grown(v) && free(v) && !v.task && !(v.flee > 0) && !(v.react?.steps?.[0]?.[0] === 'dizzy') && (!ok || ok(v)))
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y) || a.id - b.id).slice(0, n);
  }
  function ringTile(b, v, n = 3) {
    const list = [];
    for (let y = b.ty - 1; y <= b.ty + b.fh; y++) for (let x = b.tx - 1; x <= b.tx + b.fw; x++)
      if ((x === b.tx - 1 || y === b.ty - 1 || x === b.tx + b.fw || y === b.ty + b.fh) && open(x, y)) list.push([Math.hypot(x + 0.5 - v.x, y + 0.5 - v.y), S.tileAt(x, y)]);
    list.sort((a, c) => a[0] - c[0] || a[1] - c[1]);
    return list.length ? list[v.id % Math.min(n, list.length)][1] : -1;
  }

  function errand(v, vill) {
    const t = v.task;
    v.rest = true;
    if (t.kind === 'fire') {
      const b = world.get(t.b);
      if (!b || !(b.burning > 0) || !(b.hp > 0)) {
        v.task = null;
        brigade.get(t.b)?.delete(v.id);
        if (standing(b)) feelings.feel(v, b.x, b.y, [['cheer', 1.4, pick(v.id, 4) < 0.5 ? 'spark' : null]], pick(v.id, 8) * 0.5);
        return true;
      }
      if (t.leg === 'fill') {
        if (S.goto(v, t.water)) { v.work = { t: 0.7, pose: 'plant' }; t.leg = 'run'; t.to = -1; } else if (!v.path) v.task = null;
        return true;
      }
      if (!(t.to >= 0)) t.to = ringTile(b, v);
      if (t.to < 0) { v.task = null; return true; }
      if (S.goto(v, t.to)) { v.work = { t: 0.9, pose: 'douse', fx: b.x, fy: b.y, do: 'douse', on: b }; } else if (!v.path) v.task = null;
      return true;
    }
    if (t.kind === 'help') {
      const o = world.get(t.id);
      if (!alive(o) || o.react?.steps?.[0]?.[0] !== 'dizzy' || o.held) { v.task = null; return true; }
      if (Math.hypot(o.x - v.x, o.y - v.y) < 1.5) {
        v.task = null;
        feelings.feel(v, o.x, o.y, [['reach', 0.9], ['wave', 0.9, 'note']]);
        feelings.feel(o, v.x, v.y, [['dizzy', 0.7], ['wave', 1.2, 'heart']]);
        return true;
      }
      if (S.goto(v, S.tileOf(o))) v.task = null; else if (!v.path) v.task = null; else if (v.path.length > 2) v.path.length--;
      return true;
    }
    if (t.kind === 'greet') {
      if (S.time() > t.until || !t.group.left) { v.task = null; return true; }
      if (S.goto(v, t.tile)) v.work = { t: 1.4, pose: 'wave', x: t.x, y: t.y, fx: t.fx, fy: t.fy }; else if (!v.path) v.task = null;
      return true;
    }
    if (t.kind === 'mourn') {
      if (S.time() < t.from) { v.wait = 0.5; v.pose = 'mourn'; return true; }
      if (S.goto(v, t.tile)) {
        v.task = null;
        v.work = { t: 6 + pick(v.id, 2) * 3, pose: 'mourn', x: t.x, y: t.y, fx: t.g.x, fy: t.g.y, do: 'flower', on: t.g };
      } else if (!v.path) v.task = null;
      return true;
    }
    if (t.kind === 'stake') {
      const [x, y] = t.corners[t.k % 4], tile = S.tileAt(Math.floor(x), Math.floor(y)), b = t.at;
      const cx = b.ox + b.fw / 2, cy = b.oy + b.fh / 2;
      if (t.k < 4) {
        if (S.goto(v, tile)) { v.work = { t: T.staking / 4 - 0.5, pose: 'plant', x, y, fx: cx, fy: cy }; t.k++; } else if (!v.path) v.task = null;
      } else {
        v.task = null;
        if (S.raise(vill, t.type, t.at)) {
          feelings.feel(v, vill.cx, vill.cy, [['wave', 2, 'note']]);
          for (const o of call(vill.owner, cx, cy, 9, 4, (q) => q !== v && !q.byHand)) feelings.feel(o, cx, cy, [['cheer', 1.2, null]], 0.5 + pick(o.id, 3) * 0.5);
        }
      }
      if (!v.task) vill.staking = null;
      return true;
    }
    if (t.kind === 'need') { // in trouble, or making merry (needs.js)
      const p = S.need(v, t);
      if (!p) { v.task = null; return true; }
      send(v, p);
      if (!v.path && !v.work) { v.plan = null; v.wait = 1.5; }
      return true;
    }
    if (t.kind === 'feast') { // at the festival until it ends (festival.js)
      const s = t.seat, r = rng.next();
      return send(v, { tile: s.tile, x: s.x, y: s.y, fx: s.fx, fy: s.fy, pose: s.pose === 'sip' ? (r < 0.7 ? 'sip' : 'chat') : r < 0.8 ? 'dance' : 'cheer', t: 4 + rng.next() * 5, sign: r < 0.12 ? 'heart' : r > 0.86 ? 'note' : null });
    }
    if (t.kind === 'party') {
      v.task = null;
      // no dancing for the crew while another plan waits
      const busy = v.job === 'builder' && S.own(v.owner).some((b) => (b.stage === 'blueprint' || b.stage === 'building') && b.type !== 'wonder');
      if (S.time() < t.until && !busy) return send(v, { ...t.seat, pose: 'dance', t: Math.min(10, t.until - S.time()), sign: pick(v.id, 7) < 0.5 ? 'note' : 'spark' });
      return true;
    }
    v.task = null;
    return true;
  }

  /** Water over burning building b. A soaked building loses heat faster than a fire gains it. */
  function douse(v, b) {
    if (!(b.burning > 0)) return;
    b.soaked = Math.max(b.soaked ?? 0, S.time()) + 1.5;
    events.emit('bucket', { buildingId: b.id, x: v.x, y: v.y, z: v.z, tx: b.x, ty: b.y });
  }
  function fires(burning, dt) {
    for (const b of burning) if (b.soaked > S.time()) b.burning = Math.max(0, b.burning - T.bucketPower * dt);
    if ((fireT -= dt) > 0) return;
    fireT = 0.4;
    for (const [id, set] of brigade) {
      const b = world.get(id);
      if (!b || !(b.burning > 0)) { brigade.delete(id); if (b) b.alightAt = 0; continue; }
      for (const v of set) if (world.get(v)?.task?.b !== id) set.delete(v);
    }
    for (const b of burning) {
      if (b.tx === undefined || !(b.hp > 0) || b.madeBy !== 'village' || (b.home ?? b.owner) !== b.owner) continue;
      const vill = S.village(b.owner);
      if (!vill?.water?.length) continue;
      const set = brigade.get(b.id) ?? new Set();
      if (!brigade.has(b.id)) { brigade.set(b.id, set); b.alightAt = S.time(); }
      if (S.time() - b.alightAt < T.alarm) continue; // it takes a moment before anybody thinks of water
      const want = Math.min(7, 3 + Math.floor((vill.pop ?? 0) / 12)) - set.size;
      if (want <= 0) continue;
      let well = null;
      for (const s of vill.water) if (!well || Math.hypot(s.x - b.x, s.y - b.y) < Math.hypot(well.x - b.x, well.y - b.y)) well = s;
      for (const v of call(b.owner, b.x, b.y, 24, want)) { set.add(v.id); give(v, { kind: 'fire', b: b.id, leg: 'fill', water: well.tile, to: -1 }); }
    }
  }

  function bury(v) {
    const vill = S.village(v.owner);
    if (!vill) return;
    const list = (vill.graves ??= []);
    // The yard: open ground to one side of the temple, where no roof hides it, a tile between two stones.
    if (vill.yard === undefined) {
      const t = vill.temple ?? { x: vill.cx, y: vill.cy };
      vill.yard = { x: t.x + 4, y: t.y - 3.5 };
    }
    let at = null, bd = Infinity;
    const { x: yx, y: yy } = vill.yard;
    for (let y = Math.floor(yy) - 7; y <= yy + 7; y++) for (let x = Math.floor(yx) - 7; x <= yx + 7; x++) {
      const d = Math.hypot(x + 0.5 - yx, y + 0.5 - yy);
      if (d >= bd || !open(x, y) || streets.on(S.tileAt(x, y)) || !open(x, y + 1) || !open(x + 1, y) || !open(x + 1, y + 1) || !open(x + 2, y + 2) || streets.field(S.tileAt(x, y)) || list.some((g) => Math.abs(g.x - x - 0.5) < 1.5 && Math.abs(g.y - y - 0.5) < 1.5) || !clearOfTrees(x, y, 1.2)) continue;
      bd = d; at = { x: x + 0.5, y: y + 0.5 };
    }
    if (!at) return;
    const now = S.time(), g = { id: v.id, x: at.x, y: at.y, at: now + T.dyingTime, flowers: 0, kid: v.job === 'child' };
    list.push(g);
    if (list.length > MAX_GRAVES) list.shift();
    const near = [v.mate, v.mum, v.dad].map((id) => (id ? world.get(id) : null)).filter((o) => o && grown(o) && free(o) && !o.task && o.owner === v.owner);
    for (const o of call(v.owner, v.x, v.y, 16, 6, (q) => q.home === v.home || q.mum === v.id || q.dad === v.id || q.job !== 'builder')) if (near.length < 3 && !near.includes(o)) near.push(o);
    const seats = [[-0.62, 0.5], [0.6, -0.42], [0.85, 0.2]];
    near.forEach((o, k) => {
      const x = g.x + seats[k][0], y = g.y + seats[k][1];
      if (!paths.walkable(Math.floor(x), Math.floor(y))) return;
      give(o, { kind: 'mourn', g, from: now + 3 + k, tile: S.tileAt(Math.floor(x), Math.floor(y)), x, y });
    });
  }

  /** Newcomers are in sight of the town: a few people go to meet them. */
  function greet(v, group) {
    const { cx, cy } = S.village('player'), d = Math.hypot(v.x - cx, v.y - cy) || 1, ux = (v.x - cx) / d, uy = (v.y - cy) / d;
    call('player', cx, cy, 16, 5, (o) => o.job !== 'builder').forEach((o, k) => {
      const side = (k - 2) * 0.9;
      for (let r = 6.5; r > 2; r -= 0.75) {
        const x = cx + ux * r - uy * side, y = cy + uy * r + ux * side;
        if (!open(Math.floor(x), Math.floor(y))) continue;
        give(o, { kind: 'greet', group, until: S.time() + 26, tile: S.tileAt(Math.floor(x), Math.floor(y)), x, y, fx: cx + ux * 14, fy: cy + uy * 14 });
        break;
      }
    });
  }

  /** Somebody goes and paces out the plot `at` for a `type`, waves the others over, and up go the stakes. */
  function stake(vill, type, at) {
    const v = call(vill.owner, at.tx, at.ty, 40, 1, (o) => !o.byHand && !o.inside)[0];
    if (!v) return false;
    const corners = [[0, 0], [at.fw, 0], [at.fw, at.fh], [0, at.fh]].map(([x, y]) => [at.ox + x * 0.94 + 0.03, at.oy + y * 0.94 + 0.03]);
    vill.staking = { type, at, until: S.time() + 40 };
    give(v, { kind: 'stake', corners, k: 0, at, type });
    return true;
  }
  function party(b) {
    const seats = [];
    frontSeats(b, seats);
    const n = Math.min(seats.length, 14);
    call(b.owner, b.x, b.y, 15, n).forEach((v, k) => give(v, { kind: 'party', until: S.time() + 16, seat: seats[(k * 3) % seats.length] }));
  }

  // ---- once a second -----------------------------------------------------------------------------------------

  function tend(vill, folk, dt) {
    const { owner } = vill, now = S.time();
    vill.pop = folk.length;
    if (vill.staking && now > vill.staking.until) vill.staking = null; // whoever it was never got there
    findPlaces(vill);
    households(vill, folk);
    if (S.holdsTemple(vill)) families(vill, dt);
    vill.kids = folk.filter((v) => v.job === 'child');
    // Watchmen for tonight: whoever has least on, one for every twenty.
    if (isDark(S.day())) {
      if (vill.watchNight !== S.dayNumber()) {
        vill.watchNight = S.dayNumber();
        for (const v of folk) v.watch = false;
        const able = folk.filter((v) => grown(v) && !duty(v, vill, 'night') && v.home).sort((a, b) => pick(a.id, vill.watchNight) - pick(b.id, vill.watchNight));
        for (const v of able.slice(0, Math.max(1, Math.round(folk.length / 22)))) v.watch = true;
        vill.watchmen = folk.filter((v) => v.watch);
      }
    } else if (vill.watchNight !== -1) { vill.watchNight = -1; for (const v of folk) v.watch = false; }
    if (vill.graves?.length) vill.graves = vill.graves.filter((g) => now - g.at < GRAVE_LIFE && !streets.built(S.tileAt(Math.floor(g.x), Math.floor(g.y))));
    vill.loose = [];
    for (const kind of STOCK_KINDS) if (S.canTake(owner, kind)) for (const it of world.query({ kind, x: vill.cx, y: vill.cy, r: T.workRadius + 4 })) if (!it.carriedBy && S.grounded(it) && !(it.claim > now) && paths.walkable(Math.floor(it.x), Math.floor(it.y))) vill.loose.push(it);
    if (!vill.plant && S.treeRoom()) {
      const near = world.query({ kind: 'tree', x: vill.cx, y: vill.cy, r: T.workRadius + 3 });
      const t = near.length ? near[rng.int(near.length)] : null;
      if (t) { const x = Math.floor(t.x) + rng.int(5) - 2 + 0.5, y = Math.floor(t.y) + rng.int(5) - 2 + 0.5; if (S.seedable(x, y)) vill.plant = { x, y, species: t.species }; }
    }
  }

  /** A miracle or a bolt close by gets people out of bed to look, or to run. */
  function rouse(x, y, r, fright) {
    for (const v of world.query({ kind: 'villager', x, y, r })) {
      if (!v.inside) continue;
      leave(v);
      v.upUntil = S.time() + 9;
      if (fright) S.scare(v, x, y);
      else feelings.feel(v, x, y, [['point', 0.8, 'wonder'], ['cheer', 1.6, pick(v.id, 2) < 0.5 ? 'heart' : 'note']], 0.3 + pick(v.id, 1));
    }
  }
  events.on('miracle-cast', ({ miracle, x, y } = {}) => { if (S.ready() && Number.isFinite(x)) rouse(x, y, 7, miracle === 'fire' || miracle === 'lightning' || miracle === 'meteor'); });
  events.on('building-complete', ({ buildingId, kind } = {}) => {
    const b = S.ready() ? world.get(buildingId) : null;
    if (b?.tx !== undefined && ['tavern', 'villa', 'shrine', 'garden', 'statue', 'windmill', 'bathhouse', 'harbour'].includes(kind)) party(b);
  });
  events.on('villager-died', ({ id } = {}) => { const v = S.ready() ? world.get(id) : null; if (v && !v.migrant) bury(v); });
  events.on('landed', ({ entityId, speed = 0, water } = {}) => {
    const o = S.ready() ? world.get(entityId) : null;
    if (o?.kind !== 'villager' || water || !alive(o) || o.react?.steps?.[0]?.[0] !== 'dizzy') return;
    for (const v of call(o.owner, o.x, o.y, 9, 1, (q) => q !== o)) give(v, { kind: 'help', id: o.id });
  });

  return {
    dayNumber: S.dayNumber, give, think, spare, play, sleep, leave, enter, fires, tend, greet, stake, child, growUp, duty, partOf, households,
    clear() { coming = []; brigade.clear(); fireT = 0; },
    /** How the work people give themselves ends, by the name in v.work.do. */
    does: {
      fish(v, at) { if (rng.next() < 0.6) feelings.feel(v, at.x, at.y, [['cheer', 1.2, 'fish']]); },
      take(v, it) { if (world.get(it?.id) === it && !S.carried(v)) S.pickUp(v, it); },
      plant(v, p) { if (S.treeRoom() && S.seedable(p.x, p.y)) S.plantSapling(p.x, p.y, p.species); },
      douse(v, b) { douse(v, b); if (v.task) v.task.leg = 'fill'; },
      flower(v, grave) { grave.flowers++; },
    },
    save: () => ({ coming, brigade, fireT }),
    load(s) { coming = s.coming; fireT = s.fireT; brigade.clear(); for (const [k, v] of s.brigade) brigade.set(k, v); },
    /** Children on their way, for the picture of it. */
    get coming() { return coming; },
    update() {
      if (!coming.length) return;
      const now = S.time(), due = coming.filter((c) => c.at <= now);
      if (!due.length) return;
      coming = coming.filter((c) => c.at > now);
      due.forEach(arrive);
    },
  };
}
