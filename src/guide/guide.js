// Guide: decides what the two advisors say. The lamb suggests something kind, the crow something
// cruel; both suggest and neither forces. The lines are in advice.js; whoever draws the panels calls
// current() every frame.
//
//   const guide = createGuide(game);
//   guide.update(dt)      once per tick while playing, in sim seconds
//   guide.current()       { lamb, crow }, each null or { id, text, point }
//   guide.dismiss(who)    hides that advisor's line
//
// Reads the game and writes nothing to it. It never draws from game.rng: a hint would otherwise
// change how a seeded run plays out. Any system may be missing or not set up, and the map may have
// no rival; the lines about it then never apply.
import { ADVICE, URGENT } from './advice.js';
import { VILLAGE } from '../village/config.js';

const REFRESH = 1; // seconds between looks at the game; an event that matters asks for one at once
const HOLD = 6; // seconds a line stays before an ordinary one may take its place
const MAX_SHOW = 40; // seconds a line that is not sticky stays without the player acting on it
const REST = 90; // seconds before a line that was done, dismissed or timed out may return
const URGENT_REST = 20; // the same for a dismissed urgent line, whose moment comes and goes
const QUIET = 20; // seconds an advisor keeps to news after being dismissed
// Rubbing teaches the giant only while the act is fresh: its credit is down to about a tenth ten
// seconds after the act.
const DEED = 8;
const FIZZLE = 12; // seconds a failed miracle is worth talking about
const NEARLY_FULL = 0.95 * VILLAGE.storeCap;
const LEARNED = 300; // seconds after which nobody is shown the first steps any more
const NO_WOOD = 30; // wood in store under which the advisors call it none
const TOUCHED = 0.03; // belief that counts as having done something at the rival village

const WHO = ['lamb', 'crow'];

export function createGuide(game) {
  const world = game?.world;
  const events = game?.events;
  const records = new Map(ADVICE.map((e) => [e.id, null]));
  let t = 0, sinceLook = Infinity;
  let mapRef = world?.height;
  let facts, slots, now = null;

  function reset() {
    t = 0;
    facts = {
      lifted: false, prayed: false, cast: false, planned: false, praised: false, visited: false, touched: false,
      deed: null, fizzle: null, wonAt: null,
      villager: null, rivalVillager: null, // kept from look to look so the arrow does not hop about
    };
    slots = {};
    now = null;
    for (const who of WHO) slots[who] = { line: null, quietUntil: -Infinity, dismissedAt: -Infinity };
    for (const id of records.keys()) records.set(id, { since: null, stamp: undefined, muted: false, restUntil: -Infinity });
    sinceLook = Infinity;
  }
  reset();

  /** A new map is a new game: nothing learned about the last one holds. */
  function syncMap() {
    if (world?.height === mapRef) return;
    mapRef = world?.height;
    reset();
  }
  const listen = (type, fn) => events?.on?.(type, (p) => {
    if (!p || typeof p !== 'object') return;
    syncMap();
    fn(p);
  });
  const lookSoon = () => { sinceLook = Infinity; };

  // ---------------------------------------------------------------- events
  listen('grab', (p) => {
    if (world?.get?.(p.entityId)?.kind !== 'villager') return;
    facts.lifted = true;
    lookSoon();
  });
  listen('release', lookSoon);
  listen('miracle-cast', () => { facts.cast = true; lookSoon(); });
  listen('miracle-fizzle', (p) => {
    if (!Number.isFinite(p.cost) || typeof p.miracle !== 'string' || !p.miracle) return;
    facts.fizzle = { at: t, miracle: p.miracle, cost: Math.round(p.cost), had: Math.max(0, Math.floor(p.power || 0)) };
    lookSoon();
  });
  listen('act', (p) => {
    if (p.actor === 'player') {
      // Pulling up a tree there moves belief by next to nothing, so it does not end the step.
      const ring = game.systems?.alignment?.ring?.();
      const there = p.owner === 'rival' || (ring && Math.hypot(p.x - ring.x, p.y - ring.y) <= ring.r);
      if (there && p.weight < 0) facts.scaredAt = t;
      if (there && Math.abs(p.weight) >= 0.2) { facts.touched = true; lookSoon(); }
      return;
    }
    if (p.actor !== 'creature' || !(p.weight > 0)) return;
    facts.deed = { at: t, answered: false };
    lookSoon();
  });
  const answer = () => {
    facts.praised = true; if (facts.deed) { facts.deed.answered = true; lookSoon(); } };
  listen('slap', answer);
  listen('stroke', answer);
  // The village is set up and runs behind the title: what happened there is not the player's doing.
  events?.on?.('game-start', (p) => { mapRef = world?.height; if (!p?.continued) reset(); });
  listen('building-placed', (p) => { if (p.owner !== 'rival') facts.planned = true; lookSoon(); });
  listen('village-converted', lookSoon);

  // ---------------------------------------------------------------- the snapshot
  const alive = (e) => !!e && e.hp > 0 && !e.held && !e.airborne && !e.sinking && !(e.dying > 0);

  /** The villager an arrow points at: the last one while it still stands, else the nearest to `near`. */
  function pickVillager(list, lastId, near) {
    if (list.some((v) => v.id === lastId)) return lastId;
    let best = null, bd = Infinity;
    for (const v of list) {
      const d = near ? Math.hypot(v.x - near.x, v.y - near.y) : 0;
      if (d < bd) { bd = d; best = v.id; }
    }
    return best;
  }

  function readHome(village, villagers, buildings) {
    const p = village.stats?.()?.player;
    if (!p) return null;
    const mine = buildings.filter((b) => b.owner === 'player' && b.hp > 0);
    const done = (type) => mine.filter((b) => b.type === type && b.stage === 'done');
    const site = (type) => mine.some((b) => b.type === type && (b.stage === 'blueprint' || b.stage === 'building'));
    const stores = done('store');
    // One store at its cap is no trouble while another has room: nothing is left lying about.
    const fullOf = stores.length ? ['grain', 'wood', 'ore'].find((k) => stores.every((b) => b[k] >= NEARLY_FULL)) ?? null : null;
    const waiting = mine.filter((b) => b.stage === 'blueprint' && b.type !== 'wonder' && b.woodHave < b.woodCost);
    const lacking = waiting.reduce((n, b) => n + b.woodCost - b.woodHave, 0);
    return {
      pop: p.population, cap: p.cap, grain: p.grain,
      farmersSet: villagers.filter((v) => v.owner === 'player' && v.job === 'farmer' && v.byHand).length,
      store: stores.length > 0, storeSite: site('store'), fullOf, fullStore: fullOf ? stores[0].id : null,
      grainStore: stores.find((b) => b.grain >= 1)?.id ?? null,
      field: done('field')[0]?.id ?? null, fieldSite: site('field'), houseSite: site('house'),
      woodSite: lacking > p.wood && p.wood < NO_WOOD ? waiting[0].id : null,
    };
  }

  function rivalInView(site) {
    const v = game.camera?.worldToView?.(site.x, site.y, site.z), d = game.display;
    return !!v && !!d && v.sx >= 0 && v.sy >= 0 && v.sx < d.w && v.sy < d.h;
  }

  function look() {
    const st = game?.state ?? {}, sys = game?.systems ?? {};
    const villagers = (world?.query?.({ kind: 'villager' }) ?? []);
    const buildings = (world?.query?.({ kind: 'building' }) ?? []);
    const site = world?.sites?.rival;
    const rival = site && Number.isFinite(site.x) && Number.isFinite(site.y)
      ? { x: site.x + 0.5, y: site.y + 0.5, z: world.heightAt(site.x + 0.5, site.y + 0.5) } : null;
    const village = sys.village?.ready ? sys.village : null;
    const temple = village?.sim?.village?.('player')?.temple ?? null;
    const belief = Number.isFinite(st.belief) ? st.belief : 0;
    const won = st.won === true;

    if (won) facts.wonAt ??= t; else facts.wonAt = null;
    if (villagers.some((v) => v.owner === 'player' && v.job === 'worshipper' && v.byHand)) facts.prayed = true;
    if (rival && rivalInView(rival)) facts.visited = true;
    if (belief >= TOUCHED) facts.touched = true;
    if (facts.touched) facts.visited = true;
    if (facts.deed && t - facts.deed.at >= DEED) facts.deed = null;
    if (facts.fizzle && t - facts.fizzle.at >= FIZZLE) facts.fizzle = null;

    facts.villager = pickVillager(villagers.filter((v) => alive(v) && v.owner === 'player'), facts.villager, temple);
    facts.rivalVillager = pickVillager(villagers.filter((v) => alive(v) && v.owner === 'rival'), facts.rivalVillager, rival);

    const costs = sys.miracles?.costs?.() ?? null;
    const orbs = {};
    for (const p of sys.miracles?.orbs?.pedestals ?? []) orbs[p.miracle] = p.orbId;

    // The first step not taken yet, in order, leaving out any this map cannot offer.
    let step = null;
    if (won || !village) step = null;
    else if (t > LEARNED || belief >= 0.1 || game.world?.island > 0) step = !facts.touched && rival ? (facts.visited ? 'act' : 'visit') : null; // whoever got this far found their own way
    else if (!facts.lifted && facts.villager !== null) step = 'lift';
    else if (!facts.prayed && temple && villagers.some((v) => v.owner === 'player')) step = 'pray';
    else if (!facts.cast && costs && temple) step = 'orb';
    else if (!facts.planned && village.placeBlueprint) step = 'build';
    else if (!facts.praised && sys.creature?.entity) step = 'giant';
    else if (!facts.visited && rival) step = 'visit';
    else if (!facts.touched && rival) step = 'act';

    const c = sys.creature?.entity ? sys.creature.state?.() : null;
    return {
      t, step, won, wonHow: st.wonHow ?? null, wonFor: won ? t - facts.wonAt : 0,
      power: Number.isFinite(st.power) ? st.power : 0, costs, orbs,
      praying: villagers.filter((v) => v.owner === 'player' && v.job === 'worshipper' && !(v.dying > 0)).length,
      villager: facts.villager, rivalVillager: facts.rivalVillager, temple: temple?.id ?? null, rival,
      belief,
      home: village ? readHome(village, villagers, buildings) : null,
      giant: c && c.id != null ? { id: c.id, hunger: c.needs.hunger, fatigue: c.needs.fatigue, boredom: c.needs.boredom, sent: !!c.tether } : null,
      nearly: !!sys.alignment?.nearly,
      feared: !won && sys.alignment?.state?.().mix?.scare > 0 ? sys.alignment.fear ?? 0 : 0,
      deed: facts.deed, fizzle: facts.fizzle, want: st.town?.want?.need ?? null,
      outshines: st.town?.splendour > st.town?.rivalSplendour && !(t - facts.scaredAt < 90), // nobody admires while the smoke still rises
    };
  }

  // ---------------------------------------------------------------- choosing
  const urgent = (e) => e.priority >= URGENT;

  function speak(slot, e, s) {
    records.get(e.id).said = true;
    slot.line = { entry: e, at: t, stamp: records.get(e.id).stamp, text: typeof e.text === 'function' ? e.text(s) : e.text, point: e.point(s) };
  }

  function choose(who, s, applies) {
    const slot = slots[who];
    let cur = slot.line;
    if (cur) {
      const e = cur.entry, r = records.get(e.id), age = t - cur.at;
      const rest = (secs) => { r.restUntil = t + secs; slot.line = cur = null; };
      if (applies.has(e.id) && r.stamp !== cur.stamp) speak(slot, e, s); // it happened again
      else if (e.done(s)) rest(REST);
      else if (!applies.has(e.id)) { if (age >= HOLD) rest(urgent(e) ? URGENT_REST : REST); }
      else if (!e.sticky && !urgent(e) && age >= MAX_SHOW) rest(REST);
      else cur.point = e.point(s);
      cur = slot.line;
    }
    let best = null;
    for (const e of ADVICE) {
      if (e.who !== who || !applies.has(e.id) || (best && e.priority <= best.priority)) continue;
      const r = records.get(e.id);
      if (r.muted || (e.once && r.said) || t < r.restUntil || e.done(s)) continue;
      if (t < slot.quietUntil && !urgent(e) && !(r.since > slot.dismissedAt)) continue;
      best = e;
    }
    if (!best || best === cur?.entry) return;
    if (cur && applies.has(cur.entry.id) && best.priority <= cur.entry.priority) return;
    if (cur && !urgent(best) && t - cur.at < HOLD) return;
    speak(slot, best, s);
  }

  function refresh() {
    const s = look();
    now = s.step;
    const applies = new Set();
    for (const e of ADVICE) {
      const r = records.get(e.id);
      if (!e.when(s)) { r.since = null; r.muted = false; continue; }
      applies.add(e.id);
      r.since ??= t;
      const stamp = e.stamp?.(s);
      if (stamp !== r.stamp) {
        // The same line about a new event is news. A dismissal still buys its short rest.
        r.stamp = stamp;
        r.since = t;
        if (!r.muted) r.restUntil = -Infinity;
        r.muted = false;
      }
    }
    for (const who of WHO) choose(who, s, applies);
  }

  const hintsOn = () => game?.settings?.hints !== false;

  function show(line) {
    if (!line) return null;
    let point = line.point;
    // Between two looks the thing may have gone; an arrow over nothing is worse than none.
    if (point?.entityId !== undefined && !world?.get?.(point.entityId)) point = null;
    return { id: line.entry.id, text: line.text, point: point ? { ...point } : null };
  }

  return {
    /** What the player has already done, so a saved game does not teach it again. */
    save: () => ({ lifted: facts.lifted, prayed: facts.prayed, cast: facts.cast, planned: facts.planned, praised: facts.praised, visited: facts.visited, touched: facts.touched }),
    load(s) { mapRef = world?.height; reset(); Object.assign(facts, s); },
    /** The first step not taken yet: 'lift', 'pray', 'orb', 'build', 'giant', 'visit', 'act' or null. */
    get step() { return hintsOn() ? now : null; },
    update(dt) {
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      syncMap();
      t += dt;
      sinceLook += dt;
      if (sinceLook < REFRESH) return;
      sinceLook = 0;
      if (hintsOn()) { refresh(); return; }
      // Steps the player takes with hints off still count when they turn hints on again.
      look();
      for (const who of WHO) slots[who].line = null;
    },
    current() {
      if (!hintsOn()) return { lamb: null, crow: null };
      return { lamb: show(slots.lamb.line), crow: show(slots.crow.line) };
    },
    dismiss(who) {
      const slot = Object.hasOwn(slots, who) ? slots[who] : null;
      if (!slot?.line) return;
      const e = slot.line.entry, r = records.get(e.id);
      r.muted = true;
      r.restUntil = t + (urgent(e) ? URGENT_REST : REST);
      slot.line = null;
      slot.dismissedAt = t;
      slot.quietUntil = t + QUIET;
    },
  };
}
