// How people take what happens round them, in both villages. A kind miracle: they stop, turn to it,
// point, cheer or kneel. A cruel one: those close run, the rest cower. They point at a neighbour in the
// hand, wave at the giant, and get up dizzy and cross after a throw.
//
// This is part of the sim, because a villager who cheers stands still for it: `v.react` holds what
// they are doing and what comes next, and step() plays it instead of their job for that long. Nothing
// is lost: path, work and load are left alone, so they go on where they stopped. It is short (about
// two seconds) and nobody is stopped again within REST, so a rain of miracles does not end all work.
// Who does what comes from villager ids, not game.rng. The signs over their heads are drawn only
// (src/miracles/motes.js).
//
// Emits `reaction { x, y, mood: 'awe' | 'fear', count }` when CROWD or more react to one thing.
import { MIRACLE_LIST } from '../miracles/tuning.js';
import { pick } from './day.js';
import { NEEDS } from './needs.js';

const SEE = 7; // tiles past a miracle's own radius from which people react to it
const RIPPLE = 0.07; // seconds later for each tile farther away: it runs through a crowd
const REST = 5; // seconds before the same villager stops for something new
const CROWD = 3;
const LOOK = 0.5; // seconds between looks at the hand and the giant
const HAND_R = 5, HAND_REST = 14; // they point at someone in the hand this near, this often
const GIANT_R = 3, GIANT_REST = 45;
const TURNS = ['se', 'sw', 'nw', 'ne'];
const HARD_LANDING = 5; // tiles/s: a landing that leaves you seeing stars
const GASP_R = 7, HELPERS = 4; // tiles from which people see someone come down, and how many run over

const BY_ID = new Map(MIRACLE_LIST.map((m) => [m.id, m]));

export function createReactions(game, { scare, hurry = () => true }) {
  const { world, events } = game;
  let time = 0, look = 0, turn = 0;

  const free = (v) => v.job !== undefined && v.hp > 0 && !v.inside && v.task?.kind !== 'fire' && !(v.dying > 0) && !v.held && !v.airborne && !v.sinking && !v.perch;
  const sign = (v, name, opts) => { if (name) game.systems.miracles?.show?.motes.sign(v, name, opts); };

  /** Villager v plays `steps` ([pose, seconds, sign]) turned to (x, y), after `wait` seconds. The pose
   * 'run' makes them flee from there. */
  function feel(v, x, y, steps, wait = 0) {
    v.react = { x, y, steps, i: -1, left: wait };
    v.reactAt = time;
  }

  /** Everyone within r of (x, y) who is free to react, in id order. */
  function crowd(x, y, r, rest = REST) {
    return world.query({ kind: 'villager', x, y, r }).filter((v) => free(v) && !(v.flee > 0) && time - (v.reactAt ?? -99) >= rest);
  }
  const tell = (x, y, mood, count) => { if (count >= CROWD) events.emit('reaction', { x, y, mood, count }); };

  /** Theirs who sleep within r of a miracle get up and come out to see. */
  function rouse(x, y, r) {
    const sim = game.systems.village?.sim;
    for (const v of world.query({ kind: 'villager', x, y, r })) if (v.owner === 'rival' && v.inside && v.hp > 0) { sim.wake(v, 22); v.react = null; v.reactAt = undefined; }
  }
  /** Have the people of the other village seen too much of this lately? (src/systems/alignment.js) */
  const jaded = (what) => !!what && !!game.systems.alignment?.jaded?.(what);

  /** Nobody only watches a kindness from afar: those farther off run in, take a place round the spot, and
   * kneel or dance there. */
  function awe(x, y, r, what = null, enough = false) {
    turn++;
    rouse(x, y, r + SEE);
    const list = crowd(x, y, r + SEE + 3, 2), blase = enough || jaded(what);
    let hearts = 0;
    list.forEach((v, i) => {
      const d = Math.hypot(v.x - x, v.y - y), k = pick(v.id, turn), wait = 0.25 + d * RIPPLE + k * 0.25;
      if (blase && v.owner === 'rival') { feel(v, x, y, [['wave', 1.4, hearts++ < 2 || k < 0.2 ? 'heart' : null]], wait); return; } // very nice, again
      const joy = k < 0.3 || (v.owner === 'rival' && hearts++ < 3) ? 'heart' : k < 0.6 ? 'note' : k < 0.8 ? 'spark' : null;
      const then = k < 0.45 ? [['kneel', 2.6, joy], ['cheer', 1, null]] : [['dance', 3.2, joy]];
      if (d <= 2.6 || v.migrant || v.carry) feel(v, x, y, [['point', 0.4, 'wonder'], ...then], wait);
      else {
        const a = (i / list.length) * Math.PI * 2, at = 1.9 + (i % 3) * 0.45;
        feel(v, x, y, [['point', 0.35, k > 0.5 ? 'wonder' : null], ['come', 3.4], ...then], wait);
        v.react.tx = x + Math.cos(a) * at; v.react.ty = y + Math.sin(a) * at;
      }
    });
    tell(x, y, 'awe', list.length);
  }

  /** `run`: those within r + 2 flee at once; false when the sim has already sent them running. */
  function dread(x, y, r, run = true, what = null) {
    turn++;
    rouse(x, y, r + SEE);
    const hard = jaded(what);
    let n = 0;
    for (const v of world.query({ kind: 'villager', x, y, r: r + SEE })) {
      if (!free(v)) continue;
      const d = Math.hypot(v.x - x, v.y - y), k = pick(v.id, turn);
      n++;
      if (hard && v.owner === 'rival' && d > r * 0.7) { // not this again: they stand and shake their fists
        v.flee = 0;
        feel(v, x, y, [['angry', 2.2 + k, 'anger']], d * RIPPLE);
      } else if (d <= r + 2.5 || v.flee > 0) {
        if (run && !(v.flee > 0)) { v.react = null; scare(v, x, y); }
        sign(v, k < 0.5 ? 'shouts' : k < 0.8 ? 'shout' : null, { life: 1.6, wait: k * 0.3 });
      } else if (time - (v.reactAt ?? -99) >= 1.5) feel(v, x, y, k < 0.4 ? [['point', 0.6, 'shout'], ['run', 0]] : [['cower', 1.8 + k, k < 0.75 ? 'shout' : null]], d * RIPPLE);
    }
    tell(x, y, 'fear', n);
  }

  /** Theirs who are saved from what the player did to them turn their backs, arms folded, then come round. */
  function sulk(x, y, r) {
    turn++;
    for (const v of world.query({ kind: 'villager', x, y, r: r + SEE })) {
      if (v.owner !== 'rival' || !free(v)) continue;
      const k = pick(v.id, turn);
      feel(v, 2 * v.x - x, 2 * v.y - y, [['folded', 1.8 + k, k < 0.6 ? 'anger' : null], ['wave', 1.4, 'heart']], 0.4 + Math.hypot(v.x - x, v.y - y) * RIPPLE);
    }
  }
  /** One of the jokes of src/miracles/home.js: everybody near is delighted. */
  events.on('delight', ({ what, x, y, r } = {}) => {
    turn++;
    const theirs = what === 'wave' ? world.query({ kind: 'villager', x, y, r: r + 14 }) : [];
    for (const v of theirs) if (free(v)) feel(v, x, y, [['point', 1.2, 'wonder'], ['cheer', 1.2, pick(v.id, turn) < 0.5 ? 'fish' : 'heart']], Math.hypot(v.x - x, v.y - y) * RIPPLE);
    if (theirs.length) return;
    for (const v of crowd(x, y, r, 0)) {
      const k = pick(v.id, turn), wait = 0.1 + Math.hypot(v.x - x, v.y - y) * RIPPLE * 0.6;
      if (what === 'song') feel(v, x, y, [['dance', 5 + k * 2, k < 0.3 ? 'heart' : 'note'], ['cheer', 1.4, 'note']], wait);
      else feel(v, x, y, [['point', 0.6, 'wonder'], ['cheer', 1.8 + k, what === 'catch' && k > 0.5 ? 'fish' : 'heart']], wait);
    }
  });
  events.on('miracle-cast', ({ miracle, x, y, joke, amends, mighty } = {}) => {
    const m = BY_ID.get(miracle);
    if (!m || (joke && !m.kind)) return;
    if (amends) sulk(x, y, m.radius);
    if (mighty && miracle === 'heal') { // nobody can keep still
      turn++;
      for (const v of crowd(x, y, m.radius * 1.5 + SEE, 0)) if (!(amends && v.owner === 'rival')) feel(v, x, y, [['dance', 6 + pick(v.id, turn) * 2, pick(v.id, turn + 1) < 0.5 ? 'heart' : 'note'], ['cheer', 1.4, 'heart']], 0.4 + Math.hypot(v.x - x, v.y - y) * RIPPLE);
      return;
    }
    if (m.kind) awe(x, y, m.radius, miracle);
    else if (miracle === 'fire') dread(x, y, m.radius, true, 'fire');
    else if (miracle === 'meteor') { // they see it coming
      turn++;
      const list = crowd(x, y, m.radius + SEE, 0);
      for (const v of list) feel(v, x, y, [['point', 0.4 + pick(v.id, turn) * 0.3, 'shouts'], ['run', 0]], 0.2 + pick(v.id, turn + 9) * 0.25);
    }
  });
  /** Just what they needed: everybody near drops everything, runs in and dances round the spot. The other way
   * about when it was the moment for a scare. However often they have seen the miracle itself. */
  events.on('need-met', ({ side, x, y } = {}) => {
    turn++;
    rouse(x, y, NEEDS.crowd);
    const list = world.query({ kind: 'villager', x, y, r: NEEDS.crowd }).filter((v) => v.owner === 'rival' && free(v) && !v.migrant);
    list.forEach((v, i) => {
      const d = Math.hypot(v.x - x, v.y - y), k = pick(v.id, turn);
      if (side === 'cruel') {
        v.react = null;
        if (d < 8) { scare(v, x, y); sign(v, k < 0.6 ? 'shouts' : 'shout', { life: 1.8, wait: k * 0.4 }); } else feel(v, x, y, [['point', 0.5, 'shouts'], ['cower', 2.6 + k, null]], d * RIPPLE);
        return;
      }
      v.flee = 0;
      const a = (i / list.length) * Math.PI * 2, at = 1.7 + (i % 3) * 0.5;
      feel(v, x, y, [['cheer', 0.7 + k * 0.4, 'heart'], ['come', 3.2], ['dance', 3.4 + k, k < 0.6 ? 'heart' : 'note'], ['kneel', 2.2, k > 0.4 ? 'heart' : 'spark']], d * RIPPLE * 0.6);
      v.react.tx = x + Math.cos(a) * at; v.react.ty = y + Math.sin(a) * at;
    });
    tell(x, y, side === 'cruel' ? 'fear' : 'awe', list.length);
  });
  events.on('strike', ({ x, y, r = 1, power = 1 } = {}) => dread(x, y, r, false, power > 1 ? 'meteor' : 'lightning'));
  events.on('act', (p) => { if (p?.verb === 'gift') awe(p.x, p.y, 1.5, 'gift', p.lying > 0); });
  events.on('bounty', ({ x, y, r } = {}) => {
    turn++;
    for (const v of crowd(x, y, r + 5, 1.5)) feel(v, x, y, [['cheer', 1.2 + pick(v.id, turn) * 0.8, pick(v.id, turn) < 0.6 ? 'heart' : 'note']], pick(v.id, turn + 3) * 0.4);
  });
  events.on('landed', ({ entityId, speed = 0, water, thrown = true } = {}) => {
    const v = world.get(entityId);
    if (v?.kind !== 'villager' || !thrown || speed < HARD_LANDING) return;
    rush(v, water);
    if (water || !free(v)) return;
    v.flee = 0; // whatever they were running from, first they see stars
    feel(v, v.x + 1, v.y, [['dizzy', 5.5, 'spark'], ['angry', 1.5, 'anger']]);
  });
  /** Someone came down hard: everyone near gasps, and the closest run over. They help the hurt up, and stand
   * by the dead. Nobody can follow into the water. */
  function rush(v, water) {
    turn++;
    const dead = !(v.hp > 0), list = crowd(v.x, v.y, GASP_R, 1).filter((o) => o !== v && !o.migrant).sort((a, b) => Math.hypot(a.x - v.x, a.y - v.y) - Math.hypot(b.x - v.x, b.y - v.y) || a.id - b.id);
    list.forEach((o, i) => {
      const k = pick(o.id, turn), wait = Math.hypot(o.x - v.x, o.y - v.y) * RIPPLE;
      if (i >= HELPERS || water) { feel(o, v.x, v.y, [['point', 0.9 + k * 0.4, k < 0.6 ? 'shouts' : 'shout'], [dead ? 'mourn' : 'point', dead ? 2.4 : 0.4, null]], wait); return; }
      const a = (i / Math.min(HELPERS, list.length)) * Math.PI * 2 + 0.6, at = 0.75 + (i % 2) * 0.25;
      feel(o, v.x, v.y, [['point', 0.35, 'shouts'], ['come', 3.2], ...(dead ? [['cower', 0.8, null], ['mourn', 3.4, null]] : [['reach', 1.2, i ? null : 'heart'], ['wave', 0.8, null]])], wait);
      o.react.tx = v.x + Math.cos(a) * at; o.react.ty = v.y + Math.sin(a) * at;
    });
    tell(v.x, v.y, 'fear', list.length);
  }
  events.on('building-destroyed', ({ buildingId } = {}) => { // the temple itself: everyone sees that
    const b = world.get(buildingId);
    if (b?.type === 'temple') dread(b.x, b.y, 6);
  });
  events.on('building-complete', ({ buildingId } = {}) => {
    const b = world.get(buildingId);
    if (b) for (const v of crowd(b.x, b.y, 4.5)) feel(v, b.x, b.y, [['cheer', 1.3, pick(v.id, 2) < 0.6 ? 'note' : 'spark']], pick(v.id, 4) * 0.4);
  });
  events.on('village-converted', () => {
    for (const v of world.query({ kind: 'villager' })) if (free(v)) feel(v, v.x + 1, v.y + 1, [['cheer', 3 + pick(v.id, 1), pick(v.id, 5) < 0.5 ? 'heart' : 'spark'], ['kneel', 2]], pick(v.id, 6) * 0.8);
  });

  /** Someone hangs in the air, or the giant comes by. */
  function lookRound() {
    const hand = game.systems.hand?.state;
    if (hand?.held?.length) {
      const e = world.get(hand.held[0]);
      if (e?.kind === 'villager') for (const v of crowd(e.x, e.y, HAND_R)) {
        if (time - (v.handAt ?? -99) < HAND_REST) continue;
        v.handAt = time;
        feel(v, e.x, e.y, [['point', 1.1 + pick(v.id, 7) * 0.5, pick(v.id, 8) < 0.6 ? 'wonder' : null]], pick(v.id, 9) * 0.4);
      }
    }
    for (const c of world.query({ kind: 'creature' })) for (const v of crowd(c.x, c.y, GIANT_R)) {
      if (v.owner !== 'player' || time - (v.giantAt ?? -99) < GIANT_REST) continue;
      v.giantAt = time;
      feel(v, c.x, c.y, [['wave', 1.3, pick(v.id, 12) < 0.5 ? 'heart' : 'note']], pick(v.id, 13) * 0.8);
    }
  }

  return {
    feel, sign,
    save: () => ({ time, look, turn }),
    load(s) { ({ time, look, turn } = s); },
    update(dt) {
      time += dt;
      look += dt;
      if (look >= LOOK) { look -= LOOK; lookRound(); }
    },
    /** One tick of v's reaction. True while it holds v in place of the job. */
    step(v, dt) {
      const f = v.react;
      if (!f) return false;
      if (v.flee > 0) { v.react = null; return false; }
      f.left -= dt;
      if (f.left <= 0) {
        const next = f.steps[++f.i];
        if (!next) { v.react = null; v.pose = 'idle'; return false; }
        if (next[0] === 'run') { v.react = null; scare(v, f.x, f.y); return false; }
        f.left = next[1];
        const dx = f.x - v.x, dy = f.y - v.y;
        if (Math.abs(dx) + Math.abs(dy) > 0.05) v.facing = (dx + dy >= 0 ? 's' : 'n') + (dx - dy >= 0 ? 'e' : 'w');
        if (next[0] === 'come') { v.path = null; v.work = null; v.wait = 0; } // they plan afresh from where they end up
        sign(v, next[2], { life: Math.min(1.8, next[1] + 0.2), wait: 0.1 });
      }
      if (f.i < 0) return false; // it has not reached them yet
      v.pose = f.steps[f.i][0];
      if (v.pose === 'come') { v.pose = 'walk'; if (hurry(v, f.tx, f.ty, dt)) f.left = 0; }
      if (v.pose === 'dance') { v.pose = 'cheer'; v.facing = TURNS[Math.floor(f.left * 3 + v.id) & 3]; } // round and round
      return true;
    },
  };
}
