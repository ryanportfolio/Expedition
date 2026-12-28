// Event-to-sound map. Pure: turns one game event into sound request candidates, or null when the
// event makes no sound. Runs on the sim side (inside event listeners), touches no DOM.
//
// Candidate: { sound, gain, intensity, x, y, z, positional, event, kind, delay }. positional = false
// means the sound is heard at full volume wherever the camera is (village conversion). kind = what the
// sound is about (a pile's grain, wood or ore; an orb's miracle). delay = s until it starts.
import { AUDIO } from './config.js';
import { SOUNDS } from './sounds.js';

/** Event types the audio system listens to. Some come from parts of the game that may not be there yet. */
export const AUDIO_EVENTS = [
  'grab', 'release', 'landed', 'shake', 'tether', 'pour', 'stroke', 'slap', 'miracle-cast', 'miracle-fizzle', 'heal',
  'building-placed', 'building-complete', 'building-destroyed', 'tree-felled', 'mine-empty', 'villager-died', 'village-converted',
  'tale-open', 'tale-done', 'tale-honk', 'tale-pin',
  'reaction', 'migrants-leave', 'migrants-arrive', 'town-want',
  'rival-come', 'rival-beaten', 'rival-away', 'rival-act',
];

const clamp01 = (v) => Math.min(Math.max(Number.isFinite(v) ? v : 0, 0), 1);
const speedK = (s) => clamp01(s / AUDIO.fullSpeed);
const PILES = new Set(['grain', 'wood', 'ore']);
const GRAB = { villager: 'grab-person', rock: 'grab-rock', orb: 'orb-pick' };
const LAND = { villager: 'landed-person', rock: 'landed-rock', tree: 'landed-tree', grain: 'landed-pile', wood: 'landed-pile', ore: 'landed-pile' };

/** What the other god does -> [sound, gain]. */
const RIVAL = {
  laugh: ['rival-laugh', 0.6], grumble: ['rival-grumble', 0.6], yelp: ['rival-yelp', 0.7], bonk: ['rival-bonk', 0.8], snap: ['rival-snap', 0.7], tug: ['rival-tug', 0.55],
  bolt: ['rival-zap', 0.7], frog: ['rival-frog', 0.5], baa: ['rival-baa', 0.6], squeeze: ['rival-squeeze', 0.5], splash: ['splash', 0.6], help: ['voice-wail', 0.55], bow: ['rival-bow', 0.6],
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
    case 'building-placed':
    case 'building-destroyed':
      return req(type, 0.75, 0.5, where(world, p, p.buildingId), type);
    case 'building-complete': {
      const pos = where(world, p, p.buildingId);
      return p.owner === 'rival' ? req(type, 0.4, 0.5, pos, type) : [req(type, 0.75, 0.5, pos, type), req('voice-cheer', 0.4, 0.5, pos, type, { delay: 0.75 })];
    }
    case 'tree-felled': return req(type, 0.32, 0.5, where(world, p), type);
    case 'mine-empty': return req(type, 0.6, 0.5, where(world, p, p.buildingId), type);
    case 'villager-died': return req(type, 0.55, 0.5, where(world, p, p.id), type);
    case 'village-converted': return req(type, 0.9, 1, null, type);
    case 'tale-open':
    case 'tale-honk':
    case 'tale-pin': return req(type, 0.65, 0.5, where(world, p), type);
    // bright for a kind or odd ending, sour for a cruel one
    case 'tale-done': return req(type, 0.85, p.kind === 'cruel' ? 0 : 1, null, type);
    case 'reaction': return req(p.mood === 'fear' ? 'voice-fear' : 'voice-awe', 0.65, 0.5, where(world, p), type);
    case 'migrants-leave': return req('voice-leave', 0.6, 0.5, where(world, p), type);
    case 'migrants-arrive': return req('voice-cheer', 0.7, 1, where(world, p), type, { delay: 0.35 });
    case 'town-want': return req('want', 0.45, 0.5, null, type);
    // the other god (src/rival/): it cannot help being heard
    case 'rival-come': return req(type, 0.75, 0.5, null, type);
    case 'rival-beaten': return req(type, 0.8, 0.5, where(world, p), type);
    case 'rival-away': return req('rival-laugh', 0.5, 1, null, type);
    case 'rival-act': {
      const o = RIVAL[p.what];
      return o ? req(o[0], o[1], 0.5, where(world, p), type) : null;
    }
    default:
      return null;
  }
}
