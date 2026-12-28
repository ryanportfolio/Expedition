// The director: decides when a tale begins and where its scroll hangs, burns its candle, passes on what
// the hand and the miracles do to it, and pays out when it ends. The tales are in stories.js, the stage
// they play on in stage.js, everything drawn in draw.js.
//
// A tale waits with a glowing scroll over the person who has it. Pressing the scroll, or simply taking
// hold of something in the scene, begins it: the scroll opens, the person says one line and shows what
// they want, and the candle burns. Nothing stops the player from walking away: an unread scroll goes
// after WAIT seconds and a burnt-out candle ends the scene, and most such tales come round once more.
//
// Shared: game.state.tales = { open: [{ id, title, x, y, on }], done: [{ id, kind, line }], total, best }
// (best: the nine-stones record). Events: tale-open { id, x, y } when a scroll appears, tale-begin { id },
// tale-done { id, kind: 'kind' | 'cruel' | 'odd', line, x, y }, reaction { x, y, mood: 'awe' | 'fear' }.
// Runs only in play with the village set up, and starts afresh on a new map.
import { createStage } from './stage.js';
import { STORIES } from './stories.js';
import { TUNING } from '../miracles/tuning.js';
import { frame, ease } from './frame.js';

export const PACE = {
  first: 90, // s of play before the first scroll
  gap: 55, // s after a tale ends before the next scroll
  second: 80, // s after a scroll before another may hang beside it
  most: 2, // open at once
  wait: 200, // s an unread scroll stays
  rerun: 300, // s before a tale that came to nothing is back, on another day
  grace: 2.5, // s a tale waits after its candle is out
  aim: 12, // and at most this long while the player is still about it: something in the hand, in the air, on its way
};
const SPEECH = 5.5, LAST_WORD = 8; // s a line stays up
const CURTAIN = 7; // s after the ending before people go home
const SCROLL_Z = 3.4; // height units over the teller's feet
const HARD = 6; // tiles/s over the ground: faster was flung (a meant throw is 7.5 and up), slower was a hand not quite still
const MOOD = { kind: 0.35, cruel: -0.4, odd: 0.05 };

const BOWL = 8; // tiles/s a skittles ball flies at most
const CLICK = 0.45; // s: a hold shorter than this that opened a tale moves nothing in it
export function createDirector(game) {
  const { world, events } = game;
  const c = createStage(game);
  const st = (game.state ??= {});
  let clock = 0, nextAt = PACE.first, mapRef = world.height, seq = 0, tidyT = 0;
  let live = []; // tales on stage
  let over = []; // tales whose scene stays and still does something
  let offers = new Map(); // id -> { runs, again }
  let speech = [], floats = [];
  const flung = new Map(); // entity id -> how the hand last let go of it
  st.tales = { open: [], done: [], total: STORIES.length, best: 0 };

  const publish = () => { st.tales.open = live.filter((t) => !t.ended).map((t) => { const e = t.scroll ?? t.cast[t.def.teller] ?? t; return { id: t.id, title: t.def.title, x: e.x, y: e.y, on: t.on }; }); };
  const teller = (t) => { const e = t.cast[t.def.teller]; return c.live(e) ? e : null; };

  // ---------------------------------------------------------------- what the stories may ask for
  c.say = (e, line, secs = SPEECH) => { if (!c.live(e)) return; speech = speech.filter((s) => s.e !== e); speech.push({ e, line, t: secs }); };
  c.float = (at, text, icon) => { floats.push({ x: at.x, y: at.y, z: (at.z ?? c.ground(at.x, at.y)) + 2, text, icon, t: 0, row: floats.filter((f) => f.t < 0.6).length, lag: floats.filter((f) => f.t < 0.4).length * 0.3 }); };
  c.end = finish;

  // ---------------------------------------------------------------- begin
  /** Hangs the scroll of a tale; false when there is no room for it now. */
  function open(def) {
    if (def.when && !def.when(c)) return false;
    const t = { id: def.id, def, seq: seq++, cast: {}, x: 0, y: 0, age: 0, on: false, left: def.time, total: def.time, ended: null, scroll: null };
    if (def.begin(c, t) === false) { for (const e of Object.values(t.cast)) c.remove(e); return false; }
    const e = teller(t) ?? t;
    t.scroll = c.add(t, 'scroll', 'scroll', e.x, e.y, { z: e.z + SCROLL_Z, art: ['tale-scroll', {}], floats: true });
    const o = offers.get(def.id) ?? { runs: 0, again: 0 };
    o.runs++;
    offers.set(def.id, o);
    live.push(t);
    publish();
    events.emit('tale-open', { id: t.id, title: def.title, x: t.x, y: t.y });
    return t;
  }
  /** Brings the whole scene of tale t, where it starts and where it should end, clear of the panels. */
  function show(t) {
    const z = game.display.scale <= 2 ? 2 : 1, who = teller(t), pts = [];
    for (const e of [...Object.values(t.cast), ...(t.pins ?? [])]) if (c.live(e)) pts.push({ x: e.x, y: e.y, z: e.z, up: (e.sprite?.ay ?? 14) + (e === who ? 34 * z : 4), side: (e.sprite?.w ?? 16) / 2 + (e === who ? 30 * z : 4) });
    const goal = t.d && t.far ? { x: t.x + t.d.x * (t.far + 1.2), y: t.y + t.d.y * (t.far + 1.2) } : t.sand;
    if (goal) pts.push({ x: goal.x, y: goal.y, up: 24, down: 18, side: 36 });
    Object.assign(look, { t, rest: 1, tries: 0 });
    const f = t.def.focus?.(c, t) ?? who ?? t;
    return frame(game, pts, { x: f.x, y: f.y, z: f.z, up: 60 * z, down: 24, side: 40 * z });
  }
  /** The tale the player is busy with, and how the view is kept for it. */
  const look = { t: null, rest: 0, tries: 0, x: 0, y: 0 };
  /** Somebody or something of the tale in hand has slid under a panel: the view eases just enough to clear it.
   * Never for another tale, never while the player moves the view, and it gives up rather than wrestle. */
  function keepClear(dt) {
    const t = look.t, cam = game.camera;
    if (!t || t.ended || !t.on || !live.includes(t)) { look.t = null; return; }
    if ((look.rest -= dt) > 0) { look.x = cam.x; look.y = cam.y; return; }
    if (cam.dragging || cam.leading || Math.abs(cam.x - look.x) + Math.abs(cam.y - look.y) > 1) { look.rest = 0.7; look.tries = 0; return; }
    look.rest = 0.25;
    if (look.tries >= 3) return;
    const pts = [], v = t.def.show(c, t);
    for (const e of [...Object.values(t.cast), ...(t.pins ?? [])]) if (c.live(e) && !e.held && !e.airborne) pts.push({ x: e.x, y: e.y, z: e.z, up: (e.sprite?.ay ?? 14) + 3, down: 4, side: (e.sprite?.w ?? 14) / 2 + 2 });
    if (v.ring) pts.push({ x: v.ring.x, y: v.ring.y, z: c.ground(v.ring.x, v.ring.y), up: v.ring.r * 11, down: v.ring.r * 11, side: v.ring.r * 20 });
    if (ease(game, pts)) { look.tries++; look.rest = 1; }
  }
  /** The scroll is opened, by the hand on it or on anything in the scene. */
  function begin(t) {
    if (t.on || t.ended) return;
    t.on = true;
    c.remove(t.scroll);
    t.scroll = null;
    c.say(teller(t), (offers.get(t.id)?.runs > 1 && t.def.again) || t.def.hello);
    publish();
    events.emit('tale-begin', { id: t.id, x: t.x, y: t.y });
  }

  // ---------------------------------------------------------------- end
  function finish(t, name) {
    const end = t.def.ends[name];
    if (t.ended || !end) return;
    begin(t); // someone who never touched the scroll still gets the ending
    Object.assign(t, { ended: name, kind: end.kind, line: end.line, memory: end.memory ?? end.line, gives: end.give ?? {}, after: CURTAIN });
    speech = speech.filter((s) => s.e.tale !== t.id);
    st.tales.done.push({ id: t.id, kind: end.kind, line: t.memory });
    const by = t.cast[end.by ?? t.def.teller], spot = c.live(by) ? { x: by.x, y: by.y, z: by.z } : { x: t.x, y: t.y, z: c.ground(t.x, t.y) };
    pay(t, spot);
    t.def.after?.(c, t, name);
    // the last word: whoever is there to say it
    const who = [by, teller(t), ...Object.values(t.cast)].find((e) => c.live(e) && (e.kind === 'guest' || e.kind === 'beast'));
    if (who && !speech.some((s) => s.line === end.line)) c.say(who, end.line, LAST_WORD);
    if (end.kind !== 'cruel') for (const e of Object.values(t.cast)) if (c.live(e) && e.kind === 'guest' && !(e.dizzy > 0) && !e.path && e.mood !== 'cry' && !end.quiet) e.mood = 'cheer';
    if (end.keep) t.keep = c.keepsake(end.keep, [t.def.title, t.memory]);
    if (!end.quiet) c.fx(end.kind === 'cruel' ? 'smoke' : 'bloom', spot.x, spot.y);
    if (MOOD[end.kind]) events.emit('act', { actor: 'player', verb: 'tale', target: t.id, weight: MOOD[end.kind], x: spot.x, y: spot.y });
    events.emit('reaction', { x: spot.x, y: spot.y, mood: end.kind === 'cruel' ? 'fear' : 'awe' });
    events.emit('tale-done', { id: t.id, kind: end.kind, line: t.memory, x: spot.x, y: spot.y });
    if (t.def.linger) over.push(t);
    nextAt = Math.max(nextAt, clock + PACE.gap);
    publish();
  }
  function pay(t, at) {
    const g = t.gives;
    if (g.worship) { c.worship(g.worship); c.float(at, `+${g.worship}`, 'flame'); }
    for (const k of ['grain', 'wood', 'ore']) if (g[k]) { c.stock(k, g[k], at.x, at.y); c.float(at, `+${g[k]}`, k); }
    if (g.people) c.float(at, `+${g.people}`, 'person');
    if (g.calm) { const n = game.systems.creature?.brain?.needs; if (n) n.boredom = 0; }
    if (g.scare && c.rival) events.emit('act', { actor: 'player', verb: 'tale', target: t.id, weight: -g.scare, x: c.rival.x, y: c.rival.y });
  }
  /** Nobody took it, or the candle went out: they pack up without a fuss, and may be back. */
  function quit(t) {
    const name = t.def.late?.(c, t);
    if (name && t.on) { finish(t, name); return; }
    if (t.on && t.def.lost) c.say(teller(t), t.def.lost);
    t.ended = 'missed'; t.kind = null; t.after = t.on ? 5 : 0.1;
    if (t.scroll) { c.remove(t.scroll); t.scroll = null; }
    offers.get(t.id).again = clock + PACE.rerun;
    publish();
  }
  /** The scene is over: people go home or join the town, props that are not kept go. */
  function clear(t) {
    for (const e of Object.values(t.cast).concat(t.pins ?? [])) {
      if (!c.live(e) || e.stays || e.role === 'keepsake') continue;
      if (e.held) { e.tale = null; if (e.kind !== 'guest' && e.kind !== 'beast') { c.keep(e, null); } else e.lost = true; continue; }
      if (e.joins) c.settle(e);
      else if (e.kind === 'guest' || e.kind === 'beast') { e.dizzy = 0; e.running = false; c.leave(e); } else c.poof(e);
    }
    live = live.filter((o) => o !== t);
  }

  /** Which tale is next: the ones not yet seen in order, then those that were passed by. */
  function next() {
    const busy = new Set(live.map((t) => t.id)), done = new Set(st.tales.done.map((d) => d.id));
    const list = STORIES.filter((s) => !busy.has(s.id) && !done.has(s.id) && !(offers.get(s.id)?.again > clock));
    list.sort((a, b) => (offers.get(a.id)?.runs ?? 0) - (offers.get(b.id)?.runs ?? 0));
    for (const s of list) { const t = open(s); if (t) return t; }
    return null;
  }

  // ---------------------------------------------------------------- what the player does
  const taleOf = (e) => (e?.tale ? live.find((t) => t.id === e.tale) ?? over.find((t) => t.id === e.tale) : null);
  events.on('grab', (p) => {
    const e = world.get(p?.entityId), t = taleOf(e);
    if (!e) return;
    flung.delete(e.id);
    if (e.kind === 'scroll' && t) { begin(t); show(t); return; } // it opens in the hand and is gone
    if (!c.folk.has(e)) return;
    e.path = null; e.mood = e.mood === 'cry' ? 'idle' : e.mood; e.dizzy = 0; e.running = false;
    if (t && !t.ended) { if (!t.on) t.touch = { id: e.id, at: clock }; begin(t); if (look.t !== t) Object.assign(look, { t, rest: 0.5, tries: 0 }); }
  });
  events.on('release', (p) => {
    const e = p?.thrown ? world.get(p.entityId) : null, f = e?.part === 'ball' ? game.systems.hand.state.flights.get(e.id) : null, v = f ? Math.hypot(f.vx, f.vy) : 0;
    if (v > BOWL) { const k = BOWL / v; f.vx *= k; f.vy *= k; f.vz *= k; f.land = null; } // it comes down before the stones, however hard the flick, and rolls
  });
  events.on('release', (p) => { if (p && world.get(p.entityId)) flung.set(p.entityId, { thrown: !!p.thrown, fromX: p.x, fromY: p.y, at: clock }); });
  events.on('landed', (p) => {
    const e = world.get(p?.entityId);
    if (!e) return;
    const how = flung.get(e.id) ?? { thrown: false, fromX: e.x, fromY: e.y };
    flung.delete(e.id);
    const q = { ...how, speed: p.speed ?? 0, water: !!p.water, vx: e.vx ?? 0, vy: e.vy ?? 0 };
    q.hard = q.thrown && Math.hypot(q.vx, q.vy) > HARD;
    const own = taleOf(e);
    // the touch that opened the tale, let go again at once: only a click, whatever the hand was doing
    if (own && !own.ended && own.touch?.id === e.id && how.at - own.touch.at < CLICK) { own.touch = null; c.comeBack(own, e, { ...q, thrown: false }); return; }
    if (own && !own.ended && own.def.landed?.(c, own, e, q)) return;
    if (own?.ended && own.def.linger && own.def.landed?.(c, own, e, q)) return;
    if (!own && !e.tale) for (const t of live) if (!t.ended && t.def.landed && Math.hypot(e.x - t.x, e.y - t.y) < 14 && t.def.landed(c, t, e, q)) return;
    if (!c.folk.has(e)) return;
    if (e.role === 'keepsake') {
      if (!q.water) return;
      if (e.part === 'boat') { const b = c.again(null, e, e.x, e.y, Math.max(c.ground(e.x, e.y), world.seaLevel)); b.afloat = b.bob = true; return; }
      const to = c.square() ?? c.nearestLand(e.x, e.y);
      if (to) c.again(null, e, to.x, to.y);
      return;
    }
    c.comeBack(own, e, q);
    if (e.lost) c.leave(e);
  });
  const reach = { rain: TUNING.rain.radius, heal: TUNING.heal.radius, fire: TUNING.fire.radius + 0.6, lightning: TUNING.lightning.damageRadius + 0.7 };
  function magic(name, x, y) {
    const m = { name, harm: name === 'fire' || name === 'lightning' };
    for (const t of [...live]) if (!t.ended) t.def.magic?.(c, t, m, { x, y, r: (reach[name] ?? 2) + (m.harm ? 0.3 : 1.3) });
  }
  let later = []; // casts whose picture has not reached the ground yet
  events.on('miracle-cast', (p) => { if (p && p.miracle !== 'lightning') later.push({ t: p.miracle === 'rain' ? 1.2 : 0.4, ...p }); });
  events.on('strike', (p) => { if (p) magic('lightning', p.x, p.y); });

  // ---------------------------------------------------------------- every tick
  function reset() {
    clock = 0; nextAt = PACE.first; live = []; over = []; offers = new Map(); speech = []; floats = []; later = []; flung.clear();
    c.reset();
    st.tales = { open: [], done: [], total: STORIES.length, best: 0 };
  }
  /** Is the player still about tale t: its thing in the hand or the air, or anything on its way there? */
  function aiming(t) {
    if (t.meet > 0 || t.lunch || t.rolling || later.length) return true;
    const h = game.systems.hand.state;
    for (const id of [...h.held, ...h.flights.keys()]) { const e = world.get(id); if (e && (e.tale === t.id || Math.hypot(e.x - t.x, e.y - t.y) < 12)) return true; }
    return Object.values(t.cast).some((e) => c.live(e) && e.dizzy > 0);
  }
  /** Town pets potter about near home, honking at nothing. */
  function potter(e, dt) {
    if (!c.free(e) || e.path || e.dizzy > 0) return;
    e.rest = (e.rest ?? 2) - dt;
    if (e.rest > 0) return;
    e.rest = 2 + c.rng.next() * 5;
    if (c.rng.next() < 0.25) { e.mood = 'honk'; e.quack = 0.9; events.emit('tale-honk', { x: e.x, y: e.y, z: e.z }); return; }
    const o = e.around ?? c.home;
    if (!o) return;
    const x = o.x + (c.rng.next() * 2 - 1) * 6, y = o.y + (c.rng.next() * 2 - 1) * 6;
    if (c.walkable(x, y)) c.go(e, Math.floor(x) + 0.5, Math.floor(y) + 0.5, { speed: 1.1 });
  }

  // ---------------------------------------------------------------- keeping it
  const SKIP = new Set(['id', '_cell', 'sprite', 'path', 'held', 'airborne', 'sinking', 'vx', 'vy', 'vz', 'tale', 'sortDepth', 'spriteGrowth', 'dizzy', 'hop']);
  /** The plain part of o: what JSON keeps, without `skip`. Things that are not data are left out. */
  function plain(o, skip) {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (skip.has(k) || v === undefined || typeof v === 'function' || (typeof v === 'number' && !Number.isFinite(v))) continue;
      out[k] = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
    }
    return out;
  }
  const RUN = new Set(['def', 'cast', 'pins', 'scroll', 'gives', 'lunch', 'keep', 'laugh', 'laugher', 'meet']);
  /** Everything about the tales as plain JSON: the pace, what is open and how far, what was told, and what
   * stayed on the map. A scene that is just ending is saved as over. Changes nothing. */
  function save() {
    const folk = [], index = new Map();
    const keep = (e) => {
      if (!c.live(e)) return null;
      if (!index.has(e)) { index.set(e, folk.length); const f = game.systems.hand?.state?.flights?.get(e.id), h = flung.get(e.id); folk.push({ kind: e.kind, ...plain(e, SKIP), id: e.id, ...(f && e.airborne ? { flight: { vx: f.vx, vy: f.vy, vz: f.vz, thrown: f.thrown, bounces: f.bounces, landed: f.landed, fromX: f.fromX, fromY: f.fromY, how: h ? { ...h } : null } } : null) }); }
      return index.get(e);
    };
    const open = live.filter((t) => !t.ended), stay = over.filter((t) => t.ended);
    const tales = [...open, ...stay].map((t) => ({
      ...plain(t, RUN), cast: Object.fromEntries(Object.entries(t.cast).map(([r, e]) => [r, keep(e)]).filter(([, i]) => i !== null)),
      pins: t.pins ? t.pins.map(keep) : null, scroll: t.scroll ? keep(t.scroll) : null,
    }));
    for (const e of c.folk) if (e.role === 'keepsake') keep(e);
    // those about to join the town have as good as joined
    const joining = [...c.folk].filter((e) => c.live(e) && e.joins && !index.has(e)).map((e) => ({ x: e.x, y: e.y }));
    return { v: 1, dice: c.dice, clock, nextAt, best: st.tales.best, done: st.tales.done.map((d) => ({ ...d })), offers: [...offers].map(([id, o]) => [id, { ...o }]), folk, tales, joining };
  }
  /** Puts a save() back on the map that is loaded now. False, and nothing changed, when it is not one. */
  function load(data) {
    if (data?.v !== 1 || !Array.isArray(data.folk) || !Array.isArray(data.tales) || !Array.isArray(data.done)) return false;
    const known = new Map(STORIES.map((s) => [s.id, s]));
    for (const e of [...c.folk]) c.remove(e);
    reset();
    mapRef = world.height;
    clock = Number(data.clock) || 0;
    nextAt = Number(data.nextAt) || clock + PACE.gap;
    st.tales.best = Number(data.best) || 0;
    st.tales.done = data.done.map((d) => ({ ...d }));
    offers = new Map(data.offers ?? []);
    let next = world.nextId; // everybody comes back under their own number, so whoever is born next gets the one they would have had
    const folk = data.folk.map((o) => {
      const { kind, x, y, flight, id, ...rest } = JSON.parse(JSON.stringify(o));
      world.nextId = Number.isInteger(id) && id < next && !world.get(id) ? id : next;
      const e = c.add(null, rest.role, kind, x, y, rest);
      world.nextId = next = Math.max(next, world.nextId); // never back under a number that is taken
      if (flight) {
        const { how, vx, vy, vz, thrown, ...more } = flight;
        game.systems.hand.launch(e, vx, vy, vz, thrown);
        Object.assign(game.systems.hand.state.flights.get(e.id), more);
        if (how) flung.set(e.id, how);
      }
      return e; });
    for (const o of data.tales) {
      const def = known.get(o.id);
      if (!def) continue;
      const { cast, pins, scroll, ...rest } = JSON.parse(JSON.stringify(o)), who = (i) => folk[i] ?? null;
      const t = { ...rest, def, cast: Object.fromEntries(Object.entries(cast).map(([r, i]) => [r, who(i)])), scroll: scroll === null ? null : who(scroll), gives: {} };
      if (!Number.isFinite(t.left)) t.left = def.time;
      if (!Number.isFinite(t.total)) t.total = def.time;
      if (pins) t.pins = pins.map(who);
      for (const e of [...Object.values(t.cast), ...(t.pins ?? []), t.scroll]) if (e && e.role !== 'keepsake') e.tale = t.id;
      seq = Math.max(seq, (t.seq ?? 0) + 1);
      if (t.ended) over.push(t); else live.push(t);
    }
    for (const p of data.joining ?? []) c.settler(p.x, p.y);
    c.dice = data.dice ?? null; // last: putting the cast back may have rolled them
    publish();
    return true;
  }

  function update(dt) {
    if (world.height !== mapRef) { mapRef = world.height; reset(); }
    if (st.screen !== 'play' || !c.sim()) return;
    clock += dt;
    c.step(dt);
    for (const s of speech) s.t -= dt;
    speech = speech.filter((s) => s.t > 0 && c.live(s.e));
    for (const f of floats) if ((f.lag -= dt) <= 0) f.t += dt;
    floats = floats.filter((f) => f.t < 2.4);
    for (const l of later) l.t -= dt;
    for (const l of later.filter((o) => o.t <= 0)) magic(l.miracle, l.x, l.y);
    later = later.filter((o) => o.t > 0);

    for (const t of [...live]) {
      t.age += dt;
      if (t.ended) { if (t.after !== null && (t.after -= dt) <= 0) clear(t); continue; }
      // a scene that lost someone it cannot do without packs up instead of breaking
      if (!teller(t)) { quit(t); continue; }
      if (t.laugh > 0 && (t.laugh -= dt) <= 0) { const e = t.cast[t.laugher ?? t.def.teller]; if (c.live(e)) e.mood = 'idle'; }
      t.def.update?.(c, t, dt);
      if (t.ended) continue;
      if (t.scroll) { const e = teller(t); world.move(t.scroll, e.x, e.y, e.z + SCROLL_Z + Math.sin(clock * 2.4) * 0.22); }
      if (!t.on) { if (t.age > PACE.wait) quit(t); } else if ((t.left -= dt) <= 0 && (t.left < -PACE.aim || (t.left < -PACE.grace && !aiming(t)))) quit(t);
    }
    keepClear(dt);
    for (const t of over) t.def.linger(c, t, dt);
    for (const e of c.folk) if (e.pet) { if (e.quack > 0 && (e.quack -= dt) <= 0) e.mood = 'idle'; potter(e, dt); }
    if ((tidyT -= dt) <= 0) { tidyT = 1; c.tidy(); }
    const running = live.filter((t) => !t.ended).length;
    if (clock >= nextAt && running < PACE.most) nextAt = clock + (next() ? PACE.second : 15);
  }

  return {
    update, save, load,
    stage: c,
    get live() { return live; },
    get over() { return over; },
    get speech() { return speech; },
    get floats() { return floats; },
    get clock() { return clock; },
    /** Hangs a tale's scroll now (scenarios, checks). Returns the running tale or null. */
    start(id) {
      const def = STORIES.find((s) => s.id === id);
      return (def && !live.some((t) => t.id === id) && open(def)) || null;
    },
    begin, show,
    /** Where the eye should go for tale t. */
    focus: (t) => (t.on ? t.def.focus?.(c, t) : null) ?? teller(t) ?? t,
    teller,
  };
}
