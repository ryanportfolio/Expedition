// Alignment system: the player's good/evil alignment, the world LUT it drives, and the rival
// village's belief meter that wins the game. Internals in src/alignment/ (numbers in tuning.js,
// pure math in model.js, ring drawing in ring.js).
//
// Alignment (game.state.alignment, -1 evil .. +1 good): every `act` with actor 'player' adds
// weight * scale to a running sum, and alignment is that sum clamped to [-1, 1]. The sum may bank up
// to tuning.headroom past +-1: 0 (default) saturates it at the clamp, Infinity makes it a plain
// unbounded sum. Creature acts never move it. With no acts the sum drifts toward 0 exponentially
// (half-life tuning.driftHalfLife, 4 minutes), so the world's look reflects the last several minutes
// of play. A value written to game.state.alignment by a scenario or debug panel is taken up as the
// new running total (any banked surplus is dropped).
//
// LUT: draw() sets game.renderer.lut (and the frame's ctx.lut) to makeLut(displayed alignment),
// but only while it owns the LUT: when game.renderer.lut is still the renderer's initial LUT (the
// one it held when this system was created, which the terrain system sets to the neutral LUT) or
// the LUT this system set last. Anything else that assigns a different LUT object (a scenario, a
// debug view) keeps it until it puts the initial LUT back; the displayed alignment keeps walking
// meanwhile, so the world shows the current step as soon as the alignment owns the LUT again.
// The displayed alignment walks toward the real one by one 0.125 step at most every
// tuning.lutStepTime seconds of sim time and at most one step per frame, so the land, hand, temple
// and everything else drawn through the shared LUT shifts smoothly instead of flickering. Terrain
// passes run before systems draw, so they show the previous frame's step: at most one step behind.
//
// Rival influence: acts (player or creature) whose x, y fall inside the ring of tuning.ringRadius
// tiles around the rival village center (sites.rival tile center; on a map where that circle would
// cross the map edge the radius shrinks to the distance from the center to the nearest edge) add
// |weight| * beliefGain to game.state.belief (0..1), good acts as `impress`, evil acts as `scare` (game.state.beliefMix
// totals). A player's town more splendid than the rival's (game.state.town) adds to belief slowly, as `impress`. Miracles count through the `act` they emit. An act with owner 'rival' (the hand killed one
// of the rival's villagers) counts wherever it happens: the village hears of its dead. What is
// won stays won: belief never falls by itself; only their god's answers take a little back (yield, src/rival/answer.js). A deed counts only when somebody of theirs is near enough to
// see it (tuning.sight; sleepers wake, src/village/react.js), inside the ring or out of it; one that nobody
// saw emits `unseen { x, y }`. The same deed again soon counts for less (tuning.tired, state().tired), and
// a pile the hand sets down gently among them is a gift. A value written to game.state.belief by a scenario or
// debug panel is taken up as it is. Each step belief crosses sends a group of the rival's people over
// (migrate in src/village/sim.js), glad or cowed after the larger total. When belief reaches 1 the village converts, once (the last of them set off a little later, src/voyage/feast.js): every rival
// villager and building becomes the player's, game.state.won = true, game.state.wonHow is the
// larger total ('impress' on a tie), and `village-converted { village: 'rival', how }` is emitted.
// A building the village sim places as 'rival' after that is handed to the player as it is placed.
// Nothing resets afterwards: belief stays 1 and later acts no longer change it. There is no lose
// condition anywhere in this system.
//
// API: game.systems.alignment.state() -> { alignment, displayAlignment, belief, mix, won, wonHow, ring }, .ring() -> { x, y, r } or null
// ({ x, y, w, h }) or null, .tuning (this game's copy of the numbers).
// update(dt) touches only game state; draw(ctx) writes the LUT and paints the ring.
// Ring per map: ring() reads the loaded map's sites on every call and the drawn ring is rebuilt
// whenever the map or its center or radius changes; a map without sites.rival has no ring, no bar
// and no influence. The belief bar sits above the rival temple's sprite top (else above the ring
// center) and is lifted further over any building sprite it would overlap, so it clears roofs.
import { TUNING } from '../alignment/tuning.js';
import { clamp, readNumber, actWeight, addAct, bankSum, drift, stepToward, insideRing, beliefStep, splendourPull, freshness } from '../alignment/model.js';
import { buildRing, drawRing } from '../alignment/ring.js';
import { makeLut, alignmentStep } from '../art/lut.js';

const LUT_STEPS = 8; // lut.js quantizes alignment to steps of 1/8

/**
 * Creates the alignment system.
 *
 * LUT ownership (spec "Sprite contracts"): every draw writes game.renderer.lut from the displayed
 * alignment only while the renderer's LUT is its initial one (as found at create) or the one this
 * system set last; an LUT object assigned by anyone else is left alone until the initial LUT is
 * put back.
 */
export function create(game) {
  game.state ??= {};
  const st = game.state;
  const tuning = { ...TUNING };
  const { world, events } = game;

  if (!Number.isFinite(st.alignment)) st.alignment = 0;
  if (!Number.isFinite(st.belief)) st.belief = 0;
  if (!st.beliefMix || typeof st.beliefMix !== 'object') st.beliefMix = { impress: 0, scare: 0 };
  if (typeof st.won !== 'boolean') st.won = false;
  st.wonHow ??= null;

  let display = alignmentStep(st.alignment); // displayed LUT step, -8..8
  let lutTimer = tuning.lutStepTime; // sim time since the last displayed step (capped)
  let converted = false;
  let sweepT = 0;
  let ringCache = null; // { key, height, samples }
  const initialLut = game.renderer?.lut ?? null; // renderer LUT at create (terrain's neutral LUT)
  let ownLut = null; // the LUT this system set last

  const alignment = () => readNumber(st.alignment, -1, 1);
  let bank = alignment(); // running sum in alignment units; st.alignment = clamp(bank, -1, 1)
  /** Takes up a value written to game.state.alignment from outside as the new running total. */
  const syncBank = () => { if (alignment() !== clamp(bank, -1, 1)) bank = alignment(); };
  const setBank = (v) => { bank = v; st.alignment = clamp(v, -1, 1); };
  const belief = () => readNumber(st.belief, 0, 1);
  let known = belief(); // belief as this system last left it
  let reached = beliefStep(known, tuning.steps);
  let tired = {}; // deed -> how tired their people are of it
  let folk = 0, most = 0, countT = 0; // people in the rival's village, and the most it has had
  let finest = 0; // the most splendid the rival's town has been
  /** Takes up a value written to game.state.belief from outside. */
  const syncBelief = () => {
    if (belief() === known) return;
    known = belief();
    reached = beliefStep(known, tuning.steps);
  };
  const setBelief = (v) => { st.belief = known = v; };
  /** Adds to belief, sends a group over for each step it crosses, and wins the village once full. */
  function gain(add, kind) {
    const m = mix();
    syncBelief();
    add = Math.min(add, 1 - known); // the deed that ends it fills the bar, no more: it must not outweigh all that came before
    m[kind] += add;
    setBelief(Math.min(1, known + add));
    if (known >= 1) { convert(); return; }
    const now = beliefStep(known, tuning.steps);
    if (now <= reached) return;
    const steps = now - reached;
    reached = now;
    game.systems.village?.sim?.migrate?.({ how: m.scare > m.impress ? 'fear' : 'awe', steps });
  }
  const mix = () => {
    if (!st.beliefMix || typeof st.beliefMix !== 'object') st.beliefMix = { impress: 0, scare: 0 };
    const m = st.beliefMix;
    if (!Number.isFinite(m.impress) || m.impress < 0) m.impress = 0;
    if (!Number.isFinite(m.scare) || m.scare < 0) m.scare = 0;
    return m;
  };

  /** The influence ring, from the current map's sites.rival; null when the map has none. */
  function ring() {
    const s = world.sites?.rival;
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) return null;
    const x = s.x + 0.5, y = s.y + 0.5;
    const edge = Math.min(x, y, world.w - x, world.h - y); // keeps the ring on the map
    const r = Number.isFinite(tuning.ringRadius) && tuning.ringRadius > 0 ? Math.min(tuning.ringRadius, edge) : 0;
    return r > 0 ? { x, y, r } : null;
  }

  function claimRival() {
    let n = 0;
    for (const e of world.entities.values()) {
      if ((e.kind === 'villager' || e.kind === 'building') && e.owner === 'rival') { e.owner = 'player'; n++; }
    }
    return n;
  }

  // The village sim keeps planning rival blueprints and births on its rival record; with no rival
  // owners left it would place a rival blueprint that nobody builds. Stop both timers for good.
  // Workaround from outside the village's write scope: the village should do this itself on
  // `village-converted`. Harmless when the village system or its record is absent; the
  // `building-placed` listener below hands over any rival placement this does not stop.
  function quietRival() {
    const vill = game.systems?.village?.sim?.village?.('rival');
    if (vill && typeof vill === 'object') { vill.planT = -Infinity; vill.birthT = -Infinity; }
  }

  function convert() {
    if (converted) return;
    converted = true;
    const m = mix();
    setBelief(1);
    st.won = true;
    st.wonHow = m.scare > m.impress ? 'scare' : 'impress';
    claimRival();
    quietRival();
    events.emit('village-converted', { village: 'rival', how: st.wonHow });
  }

  /** A bigger village takes more convincing: on the islands after home a deed there counts for less. */
  const patience = () => (world.start?.rival?.pop ? Math.max(0.8, 18 / world.start.rival.pop) : 1);

  /** How tired they are of deed `key` by now. */
  const tiredOf = (key) => tired[key]?.n ?? 0;
  function tire(key, side) {
    tired[key] ??= { n: 0, side };
    for (const [k, o] of Object.entries(tired)) if (k === key) o.n += 1; else if (o.side === side) o.n += tuning.tiredSide;
    if (tired[key].n <= 1) { // a new deed: what they know of the others of its side counts a little
      const most = Math.max(0, ...Object.entries(tired).filter(([k, o]) => k !== key && o.side === side).map(([, o]) => o.n - tuning.tiredSide));
      tired[key].n += Math.min(1, most * tuning.tiredSide);
    }
  }
  const watched = (x, y) => world.query({ kind: 'villager', x, y, r: tuning.sight }).some((v) => v.owner === 'rival' && !(v.hp <= 0) && !(v.dying > 0));

  /** How empty their village is, 0 to 1 (tuning.fewFrom, fewTo). */
  const empty = () => (most > 0 ? Math.max(0, Math.min(1, (tuning.fewFrom - folk / most) / (tuning.fewFrom - tuning.fewTo))) : 0);
  /** Belief from which the next deed they see brings over everybody who is left. */
  const last = () => tuning.last + (tuning.lastFew - tuning.last) * empty();
  /** The last stretch goes quicker and quicker. */
  const rush = () => 1 + tuning.rush * Math.max(empty(), Math.min(1, (known - tuning.rushFrom) / (tuning.last - tuning.rushFrom)));
  /** What they saw last colours what they felt before. */
  function turn(add, kind) {
    const m = mix(), other = kind === 'impress' ? 'scare' : 'impress', k = Math.min(m[other], add * tuning.turns);
    m[other] -= k; m[kind] += k;
  }
  function influence(p, weight) {
    if (converted) return;
    const r = ring();
    if (!r || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    if (p.need) { // the right thing at the right moment, wherever in their village that was
      const how = weight > 0 ? 'impress' : 'scare', before = known;
      const add = patience() * Math.max(tuning.needGain, tuning.needMore * Math.abs(weight) * tuning.beliefGain * (p.awe > 0 ? p.awe : 1));
      turn(add, how);
      gain(known >= last() ? 1 : add, how);
      if (known > before) events.emit('belief-gain', { x: p.x, y: p.y, amount: known - before, how });
      return;
    }
    const inside = insideRing(r, p.x, p.y);
    if (p.owner !== 'rival' && p.verb === 'cast' && !watched(p.x, p.y)) {
      if (Math.hypot(p.x - r.x, p.y - r.y) < r.r + 1.7 * tuning.sight) events.emit('unseen', { x: p.x, y: p.y, miracle: p.target });
      return;
    }
    if (p.owner !== 'rival' && !inside && p.verb !== 'cast') return;
    // p.awe: how much of a show it was (src/miracles/effects.js): a temple brought down says more than a bang
    const key = p.verb === 'cast' || p.verb === 'gift' ? p.target : `${p.verb}:${p.target}`;
    const add = Math.abs(weight) * tuning.beliefGain * patience() * freshness(tiredOf(key), tuning.tired, tuning.tiredLeast) * (Number.isFinite(p.awe) && p.awe > 0 ? p.awe : 1);
    if (!(add > 0) || !Number.isFinite(add)) return;
    const how = weight > 0 ? 'impress' : 'scare', before = known;
    tire(key, how);
    turn(add, how);
    gain(known >= last() ? 1 : add * rush(), how);
    if (known > before) events.emit('belief-gain', { x: p.x, y: p.y, amount: known - before, how });
  }

  events.on('act', (p) => {
    if (!p || typeof p !== 'object') return;
    const weight = actWeight(p);
    if (weight === null) return;
    if (p.actor === 'player') { syncBank(); setBank(addAct(bank, weight < 0 ? weight * tuning.darker : weight, tuning.scale, tuning.headroom)); }
    if (p.actor === 'player' || p.actor === 'creature') influence(p, weight);
  });

  // A pile set down gently among them is a gift, once.
  events.on('release', (p) => {
    const e = p && !p.thrown && !p.shaken && !p.by ? world.get(p.entityId) : null, r = ring();
    if (converted || !r || !e || !(e.amount > 0) || e.gift || !insideRing(r, p.x, p.y) || !watched(p.x, p.y)) return;
    const G = tuning.gift;
    const lying = world.query({ x: r.x, y: r.y, r: r.r }).filter((o) => o.gift && o.amount > 0 && !o.held && o !== e).length; // the last ones are still uneaten
    e.gift = true;
    events.emit('act', { actor: 'player', verb: 'gift', target: 'gift', weight: Math.min(G.max, G.any + e.amount * G.unit) / (1 + lying), lying, x: p.x, y: p.y });
  });

  // After the conversion a building placed as 'rival' (a village sim without the record above, or a
  // direct placeBlueprint call) belongs to the player from the moment it is placed.
  events.on('building-placed', (p) => {
    if (!converted || !p || typeof p !== 'object') return;
    const b = world.get(p.buildingId);
    if (b && b.owner === 'rival') b.owner = 'player';
  });

  function state() {
    const m = mix();
    syncBelief();
    return {
      alignment: alignment(),
      displayAlignment: display / LUT_STEPS,
      belief: belief(),
      mix: { impress: m.impress, scare: m.scare },
      won: st.won === true,
      wonHow: st.wonHow ?? null,
      ring: ring(),
      tired: Object.fromEntries(Object.entries(tired).map(([k, o]) => [k, o.n])),
    };
  }

  return {
    tuning,
    state,
    /** Belief won by something other than a deed there: `share` of the whole, `how` 'impress' or 'scare'. */
    impress(share, how = 'impress') { const r = ring(); if (converted || !r || !(share > 0)) return; const was = known; gain(share, how); if (known > was) events.emit('belief-gain', { x: r.x, y: r.y, amount: known - was, how }); },
    ring,
    get converted() { return converted; },
    /** Adds to belief from elsewhere (the other god was made a fool of, src/rival/). It never wins the village by itself. */
    nudge(amount, how, x, y) {
      syncBelief();
      const add = Math.min(amount, 0.98 - known);
      if (converted || !(add > 0) || !ring()) return;
      gain(add, how);
      events.emit('belief-gain', { x, y, amount: add, how });
    },
    /** Their god wins a little back: at most `amount`, and never past the last quarter of the way that was
     * reached unless `deep` (the great moves, src/rival/great.js). Announced as `belief-lost { x, y, amount, why, count }`. Returns what was lost. */
    yield(amount, x, y, why = null, count = 0, deep = false) {
      syncBelief();
      const lost = Math.min(amount, known - (deep ? 0.25 : Math.floor(known * 4 + 1e-9) / 4));
      if (converted || !(lost > 1e-6) || !ring()) return 0;
      const m = mix(), k = (known - lost) / known;
      m.impress *= k; m.scare *= k;
      setBelief(known - lost);
      events.emit('belief-lost', { x, y, amount: lost, why, count });
      return lost;
    },
    /** Belief that deed `key` of `weight` at (x, y) would win now, 0 when nobody would see it. Nothing changes. */
    expect(key, weight, x, y, { awe = 1, need = false } = {}) {
      if (converted || !ring()) return 0;
      const plain = Math.abs(weight) * tuning.beliefGain * awe;
      if (need) return Math.min(1 - known, known >= last() ? 1 : patience() * Math.max(tuning.needGain, tuning.needMore * plain));
      if (!(weight !== 0) || !watched(x, y)) return 0;
      return Math.min(1 - known, known >= last() ? 1 : plain * patience() * freshness(tiredOf(key), tuning.tired, tuning.tiredLeast) * rush());
    },
    /** What the deed would count for now, as a share of a fresh one. */
    worth: (key) => freshness(tiredOf(key), tuning.tired, tuning.tiredLeast),
    /** How much they fear the player just now, 0 to 1. */
    get fear() { let n = 0; for (const o of Object.values(tired)) if (o.side === 'scare' && o.n > n) n = o.n; return Math.min(1, n / tuning.fearFull); },
    /** One more deed and they all come over. */
    /** Belief from which the next deed wins. */
    get last() { return last(); },
    get nearly() { return !converted && known >= last(); },
    /** True when their people have had enough of this deed for now. */
    jaded: (key) => tiredOf(key) >= tuning.hardened,
    save: () => ({ display, lutTimer, converted, sweepT, bank, known, reached, finest, tired, most, folk, countT }),
    /** Takes save()'s state back. With null it starts afresh from what game.state holds. */
    load(s) {
      ({ display, lutTimer, converted, sweepT, bank, known, reached, finest } = s ?? {
        display: alignmentStep(st.alignment), lutTimer: tuning.lutStepTime, converted: false, sweepT: 0, bank: alignment(), known: belief(),
        reached: beliefStep(belief(), tuning.steps), finest: 0,
      });
      tired = s?.tired ?? {};
      most = s?.most ?? 0; folk = s?.folk ?? most; countT = s?.countT ?? 0;
      ringCache = null;
    },

    update(dt) {
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      syncBank();
      setBank(bankSum(drift(bank, dt, tuning.driftHalfLife), tuning.headroom));
      lutTimer = Math.min(lutTimer + dt, tuning.lutStepTime);

      if (converted) {
        st.belief = 1;
        sweepT += dt;
        if (sweepT >= tuning.sweepInterval) { sweepT = 0; claimRival(); }
        return;
      }
      if ((countT -= dt) <= 0) { // the village counts itself once a second
        countT = 1;
        folk = game.systems.village?.sim?.village?.('rival') ? world.query({ kind: 'villager' }).filter((v) => v.owner === 'rival' && v.hp > 0 && !(v.dying > 0)).length : most;
        if (folk > most) most = folk;
      }
      for (const k of Object.keys(tired)) if ((tired[k].n *= Math.pow(0.5, dt / tuning.tiredHalf)) < 0.02) delete tired[k];
      syncBelief();
      const b = known;
      if (st.belief !== b) st.belief = b; // a corrupt value, read as a number
      mix(); // repairs a corrupt beliefMix
      if (b >= 1 && ring()) { convert(); return; } // belief written to state directly
      let afraid = 0, stirred = 0;
      for (const o of Object.values(tired)) { if (o.side === 'scare' && o.n > afraid) afraid = o.n; if (o.n > stirred) stirred = o.n; }
      const town = game.systems.village?.ready ? st.town : null;
      // Against the best their town has been: burning it down is feared, not admired.
      if (town) finest = Math.max(finest, town.rivalSplendour ?? 0);
      const pull = town && ring() ? splendourPull(town.splendour, finest, tuning) * (1 - tuning.fearDims * Math.min(1, afraid / tuning.fearFull)) * (1 + tuning.calm * Math.max(0, 1 - stirred * 2)) : 0;
      if (pull > 0) gain(pull * dt, 'impress'); // what is won stays won
    },

    draw(ctx) {
      // 1. LUT: one step toward the target at most, rate-limited in sim time.
      const target = alignmentStep(alignment());
      if (display !== target && lutTimer >= tuning.lutStepTime - 1e-9) {
        display = stepToward(display, target);
        lutTimer = 0;
      }
      // Written only while this system owns the LUT (see the header): a LUT someone else assigned stays.
      const cur = game.renderer.lut;
      if (cur === initialLut || cur === ownLut) {
        ownLut = makeLut(display / LUT_STEPS);
        game.renderer.lut = ownLut;
        ctx.lut = ctx.tint ? ctx.tint(ownLut) : ownLut; // in the light of the hour, like the rest of the ground
      }

      // 2. Ring on the ground (after terrain, before entities).
      const r = ring();
      if (!r || !world.height?.length) return;
      const key = `${r.x},${r.y},${r.r}`;
      if (!ringCache || ringCache.key !== key || ringCache.height !== world.height) {
        ringCache = { key, height: world.height, samples: buildRing(world, r) };
      }
      if (converted && st.screen === 'play') return; // won: there is nothing left to fill
      const b = converted ? 1 : belief();
      drawRing(ctx, ringCache.samples, b, converted);
    },
  };

}
