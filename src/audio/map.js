// Event-to-sound map. Pure: turns one game event into sound request candidates, or null when the
// event makes no sound. Runs on the sim side (inside event listeners), touches no DOM.
//
// Candidate: { sound, gain, intensity, x, y, z, positional, event, kind, delay }. positional = false
// means the sound is heard at full volume wherever the camera is (village conversion). kind = what the
// sound is about (a pile's grain, wood or ore; an orb's miracle). delay = s until it starts.
import { AUDIO } from './config.js';
import { SOUNDS } from './sounds.js';
import { FLIGHT } from '../ui/show.js';

/** Event types the audio system listens to. Some come from parts of the game that may not be there yet. */
export const AUDIO_EVENTS = [
  'grab', 'release', 'landed', 'shake', 'tether', 'pour', 'stroke', 'slap', 'miracle-cast', 'miracle-fizzle', 'heal',
  'building-placed', 'building-complete', 'building-destroyed', 'tree-felled', 'mine-empty', 'villager-died', 'village-converted',
  'giant-skill', 'giant-habit', 'giant-five', 'giant-gift', 'giant-cairn',
  'mighty', 'delight', 'record-harvest',
  'tale-open', 'tale-done', 'tale-honk', 'tale-pin',
  'belief-gain', 'child-coming', 'child-born', 'child-grown', 'bucket', 'villager-saved', 'giant-grow',
  'feast', 'firework', 'nature', 'ship-begin', 'ship-plank', 'ship-stage', 'ship-ready', 'ship-bell', 'ship-call', 'aboard', 'ship-sail', 'island-reached', 'landed-ashore',
  'reaction', 'migrants-leave', 'migrants-arrive', 'town-want',
  'need-open', 'need-met', 'need-over', 'rival-lure', 'rival-great',
  'rival-come', 'rival-beaten', 'rival-away', 'rival-act', 'miracle-caught', 'belief-lost', 'worship-back',
];

const clamp01 = (v) => Math.min(Math.max(Number.isFinite(v) ? v : 0, 0), 1);
const speedK = (s) => clamp01(s / AUDIO.fullSpeed);
const PILES = new Set(['grain', 'wood', 'ore']);
const GRAB = { villager: 'grab-person', rock: 'grab-rock', orb: 'orb-pick' };
const LAND = { villager: 'landed-person', rock: 'landed-rock', tree: 'landed-tree', grain: 'landed-pile', wood: 'landed-pile', ore: 'landed-pile' };

/** How one of its great moves goes -> sound. */
const RIVAL_GREAT = { begins: 'great-begins', won: 'great-won', lost: 'great-lost' };
/** What the other god does -> [sound, gain]. */
const RIVAL = {
  laugh: ['rival-laugh', 0.6], grumble: ['rival-grumble', 0.6], yelp: ['rival-yelp', 0.7], bonk: ['rival-bonk', 0.8], snap: ['rival-snap', 0.7], tug: ['rival-tug', 0.55],
  bolt: ['rival-zap', 0.5], frog: ['rival-frog', 0.8], baa: ['rival-baa', 0.6], squeeze: ['rival-squeeze', 0.45], splash: ['splash', 0.42], help: ['voice-wail', 0.55], bow: ['rival-bow', 0.6],
  creak: ['rival-creak', 0.45], pump: ['rival-pump', 0.7], leak: ['rival-leak', 0.55], boing: ['rival-boing', 0.9], raspberry: ['rival-raspberry', 0.5], whoosh: ['mighty', 0.32],
};

/** World position for a payload: explicit x/y wins, else the entity with id `id`. */
function where(world, p, id) {
  if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) {
    return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : world.heightAt(p.x, p.y) };
  }
  const e = id !== undefined ? world.get(id) : null;
  if (e) return { x: e.x, y: e.y, z: e.z ?? world.heightAt(e.x, e.y) };
  return null;
}

/** True when (x, y) is over water: tile height at or under sea level. Off the map counts as water. */
export function isWater(world, x, y) {
  const t = world.tile(Math.floor(x), Math.floor(y));
  return !t || t.height <= world.seaLevel;
}

export function req(sound, gain, intensity, pos, event, more) {
  return {
    sound, gain, intensity, event,
    positional: !!pos,
    x: pos?.x ?? 0, y: pos?.y ?? 0, z: pos?.z ?? 0,
    kind: more?.kind ?? null, delay: more?.delay ?? 0,
  };
}

/** One event -> a candidate, a list of them, or null. `world` resolves entity ids to positions and water. */
export function mapEvent(type, p = {}, world) {
  p = p ?? {};
  const kind = p.kind ?? world.get(p.entityId)?.kind;
  switch (type) {
    case 'grab': {
      const pos = where(world, p, p.entityId);
      if (PILES.has(kind)) return req('gather', 0.7, 0.2, pos, type, { kind });
      if (kind === 'tree') return req('uproot', 0.6, 0.5, pos, type);
      return req(GRAB[kind] ?? 'grab', 0.7, 0.5, pos, type, { kind: p.miracle });
    }
    case 'release': {
      const k = speedK(Math.hypot(p.vx || 0, p.vy || 0, p.vz || 0)), pos = where(world, p, p.entityId);
      if (kind === 'orb' && k < 0.3) return null; // the miracle speaks for itself
      if (k < 0.05 && !pos) return null;
      if (k < 0.05 || p.thrown === false) {
        const down = req('set-down', 0.45, 0.3, pos, type);
        return kind === 'villager' && p.by !== 'creature' && !p.shaken ? [down, req('voice-thanks', 0.4, 0.5, pos, type, { delay: 0.22 })] : down;
      }
      const whoosh = req('release', 0.4 + 0.6 * k, k, pos, type);
      return kind === 'villager' ? [whoosh, req('voice-wail', 0.55, k, pos, type, { delay: 0.05 })] : whoosh;
    }
    case 'landed': {
      const k = speedK(p.speed);
      if (k < 0.04) return null; // settling bumps stay quiet
      const pos = where(world, p, p.entityId);
      const wet = typeof p.water === 'boolean' ? p.water : !!pos && isWater(world, pos.x, pos.y);
      if (p.by === 'nature') return req('lava-bomb', 0.6, k, pos, type);
      if (p.by === 'ship') return req('giant-lands', 0.6, k, pos, type);
      // `soft`: put down, not thrown (src/systems/audio.js). It falls from the hand all the same, so its speed says nothing
      if (p.soft && !wet) return req(LAND[kind] ?? 'landed', 0.3, 0.12, pos, type, { kind });
      return req(wet ? 'splash' : LAND[kind] ?? 'landed', 0.28 + 0.5 * k, k, pos, type, { kind });
    }
    case 'shake': return req(type, 0.5, 0.5, null, type);
    case 'tether': return req(type, 0.45, 0.5, where(world, p), type);
    case 'pour': return req(type, 0.5, 0.5, where(world, p, p.buildingId), type, { kind: 'wood' });
    case 'stroke': {
      const k = clamp01(p.strength ?? 0.5);
      return req(type, 0.6 + 0.4 * k, k, where(world, p, p.creatureId), type);
    }
    case 'slap': {
      const k = clamp01(p.strength ?? 0.5), pos = where(world, p, p.creatureId);
      return [req(type, 0.5 + 0.4 * k, k, pos, type), req('giant-sad', 0.7, k, pos, type, { delay: 0.18 })];
    }
    case 'miracle-cast': {
      const sound = `miracle-${p.miracle}`;
      if (!SOUNDS[sound]) return null;
      return req(sound, 0.8, 1, where(world, p), type);
    }
    case 'miracle-fizzle': return req(type, 0.7, 0.5, where(world, p), type);
    case 'heal': return req('voice-thanks', 0.45, 0.5, where(world, p), type, { delay: 0.5 });
    case 'building-destroyed': if (kind === 'temple') return req('temple-falls', 0.9, 1, where(world, p, p.buildingId), type); // falls through
    case 'building-placed':
      return req(type, 0.75, 0.5, where(world, p, p.buildingId), type);
    case 'building-complete': {
      const pos = where(world, p, p.buildingId);
      return p.owner === 'rival' ? req(type, 0.4, 0.5, pos, type) : [req(type, 0.75, 0.5, pos, type), req('voice-cheer', 0.4, 0.5, pos, type, { delay: 0.75 })];
    }
    case 'tree-felled': return req(type, 0.32, 0.5, where(world, p), type);
    case 'mine-empty': return req(type, 0.6, 0.5, where(world, p, p.buildingId), type);
    case 'villager-died': return req(type, 0.55, 0.5, where(world, p, p.id), type);
    case 'village-converted': return req(p.how === 'scare' ? 'village-cowed' : type, 0.8, 1, null, type);
    // the temple blazes: fire that swells, with a bright rise over it
    case 'mighty': return [req(type, 0.32, 0.5, where(world, p), type), req('belief-hearts', 0.5, 0.6, null, type, { delay: 0.2 })];
    case 'giant-skill': return req('giant-grow', 0.6, 0.6, where(world, p), type);
    case 'giant-habit': return req('giant-grunt', 0.6, 0.6, where(world, p), type);
    case 'giant-five': return req(type, 0.65, 0.5, where(world, p), type);
    case 'giant-gift': return req('tale-open', 0.45, 0.5, where(world, p), type);
    case 'giant-cairn': return req('tale-pin', 0.7, 0.5, where(world, p), type);
    case 'delight': return [req('voice-cheer', 0.55, 0.8, where(world, p), type, { delay: 0.3 }), req('belief-hearts', 0.35, 0.3, where(world, p), type)];
    case 'record-harvest': return req('voice-cheer', 0.4, 0.5, where(world, p), type);
    case 'tale-open':
    case 'tale-honk':
    case 'tale-pin': return req(type, 0.65, 0.5, where(world, p), type);
    // bright for a kind or odd ending, sour for a cruel one
    case 'tale-done': return req(type, 0.85, p.kind === 'cruel' ? 0 : 1, null, type);
    case 'reaction': return req(p.mood === 'fear' ? 'voice-fear' : 'voice-awe', 0.65, 0.5, where(world, p), type);
    case 'migrants-leave': return req('voice-leave', 0.6, 0.5, where(world, p), type);
    case 'migrants-arrive': return req('voice-cheer', 0.7, 1, where(world, p), type, { delay: 0.35 });
    // what they felt flies to the goal bar and arrives FLIGHT later (src/ui/show.js, src/systems/ui.js)
    case 'belief-gain': {
      const n = Math.min(16, Math.max(5, Math.round((p.amount ?? 0) * 130)));
      return (p.amount ?? 0) > 0.004 ? req(p.how === 'scare' ? 'belief-skulls' : 'belief-hearts', 0.42, (n - 4) / 12, null, type, { delay: 0.25 + FLIGHT }) : null;
    }
    case 'child-coming': return p.owner === 'rival' ? null : req(type, 0.5, 0.5, where(world, p, p.buildingId), type, { delay: Math.max(0, (p.in ?? 3) - 3.2) });
    case 'child-born': return p.owner === 'rival' ? null : req(type, 0.55, 0.5, where(world, p, p.id), type);
    case 'child-grown': return p.owner === 'rival' ? null : req(type, 0.35, 0.5, where(world, p, p.id), type);
    case 'bucket': return req(type, 0.4, 0.5, { x: p.tx ?? p.x ?? 0, y: p.ty ?? p.y ?? 0, z: p.z ?? 0 }, type, { delay: 0.3 });
    case 'villager-saved': return req('voice-thanks', 0.5, 0.5, where(world, p, p.id), type, { delay: 0.4 });
    case 'giant-grow': return req(type, 0.7, 0.5, null, type);
    case 'feast': return p.how === 'fear' ? req('voice-chant', 0.6, 0.5, where(world, p), type) : req(type, 0.7, 0.5, where(world, p), type);
    case 'firework': return req(type, 0.3, 0.5, where(world, p), type, { delay: 0.32 }); // light first
    case 'nature': {
      const sound = p.phase === 'over' ? 'storm-over' : p.phase === 'warn' || p.phase === 'taste' ? { blizzard: 'blizzard', dryWind: 'dryWind', eruption: 'volcano-warn' }[p.kind] : p.kind === 'eruption' ? 'volcano-roar' : null;
      return sound ? req(sound, sound === 'storm-over' ? 0.4 : 0.75, 0.5, null, type) : null;
    }
    case 'ship-plank': return req('pour', 0.6, 0.5, where(world, p), type, { kind: 'wood' });
    case 'ship-begin': case 'ship-stage': case 'ship-ready': case 'ship-bell': case 'ship-call': return req(type, type === 'ship-call' ? 0.45 : type === 'ship-bell' ? 0.5 : 0.8, 0.5, where(world, p), type);
    case 'aboard': return req(type, 0.4, 0.5, where(world, p), type);
    case 'ship-sail': return req(type, 0.8, 0.5, null, type);
    case 'island-reached': return req(type, 0.5, 0.5, null, type, { delay: 8 });
    case 'landed-ashore': return req(type, 0.6, 0.5, null, type);
    case 'town-want': return req('want', 0.45, 0.5, null, type);
    // the neighbours' troubles are heard from where they are: nobody is nagged at home
    case 'need-open': return req(type, p.side === 'cruel' ? 0.42 : 0.3, p.side === 'cruel' ? 0 : 1, where(world, p), type);
    case 'need-met': return req(p.side === 'cruel' ? 'need-met-cruel' : type, 0.5, 0.5, where(world, p), type);
    case 'need-over': return req(type, 0.34, 0.5, where(world, p), type);
    case 'rival-lure': return req(type, 0.6, 0.5, null, type);
    // the balloon's end is a noise of its own (rival-raspberry): the band waits for it
    case 'rival-great': return RIVAL_GREAT[p.how] ? req(RIVAL_GREAT[p.how], 0.65, 0.5, null, type, { delay: p.how === 'won' ? (p.what === 'big' ? 1.5 : 0.4) : p.how === 'lost' ? 0.9 : 0 }) : null;
    // the other god (src/rival/): it cannot help being heard
    case 'rival-come': return req(type, 0.75, 0.5, null, type);
    case 'rival-beaten': return req(type, 0.8, 0.5, where(world, p), type);
    case 'rival-away': return req('rival-laugh', 0.5, 1, null, type);
    case 'miracle-caught': return [req(`miracle-${p.miracle}`, 0.45, 0.6, where(world, p), type), req('rival-snap', 0.8, 0.5, where(world, p), type)];
    case 'worship-back': return req('belief-hearts', 0.35, 0.3, null, type, { delay: 0.35 + FLIGHT });
    case 'belief-lost': return req(type, 0.36, 0.5, null, type);
    case 'rival-act': {
      const o = RIVAL[p.what];
      return o ? req(o[0], o[1], 0.5, where(world, p), type) : null;
    }
    default:
      return null;
  }
}
