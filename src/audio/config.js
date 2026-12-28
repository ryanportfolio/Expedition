// Audio tuning. Pure data: the queue (sim side) and the player (frame side) both read it, and
// scripts/check-audio.mjs checks against it.
//
// Per sound: minInterval (s of sim time between two accepted plays of that sound), maxVoices
// (plays of that sound still sounding at once). Requests over either limit are dropped, loudest
// kept first when several arrive in one tick. `small`: a detail that never takes the last voices,
// so a hammer cannot silence a miracle. `near`: made by someone small, so zooming out hushes it.

const lim = (minInterval, maxVoices, more) => ({ minInterval, maxVoices, ...more });
const small = { small: true }, near = { small: true, near: true };

export const LIMITS = {
  // the hand
  hover: lim(0.09, 2, small),
  grab: lim(0.15, 2),
  'grab-rock': lim(0.15, 2),
  'grab-person': lim(0.12, 3),
  uproot: lim(0.12, 2),
  'orb-pick': lim(0.2, 2),
  gather: lim(0.075, 5, small),
  pour: lim(0.09, 5, small),
  swing: lim(0.4, 2, small),
  release: lim(0.1, 3),
  'set-down': lim(0.1, 3),
  shake: lim(0.3, 1),
  tether: lim(0.2, 1),
  // things meeting the ground
  landed: lim(0.08, 4),
  'landed-rock': lim(0.08, 3),
  'landed-tree': lim(0.1, 3),
  'landed-pile': lim(0.08, 3),
  'landed-person': lim(0.08, 3),
  splash: lim(0.1, 3),
  'tree-felled': lim(0.3, 2, near),
  // miracles
  'miracle-rain': lim(0.3, 2),
  'miracle-fire': lim(0.3, 2),
  'miracle-heal': lim(0.3, 2),
  'miracle-lightning': lim(0.25, 3),
  'miracle-bounty': lim(0.3, 2),
  'miracle-meteor': lim(0.5, 2),
  'miracle-fizzle': lim(0.2, 2),
  // buildings
  'building-placed': lim(0.1, 3),
  'building-complete': lim(0.4, 2),
  'building-destroyed': lim(0.2, 2),
  'mine-empty': lim(1, 1, near),
  chop: lim(0.05, 3, near),
  hammer: lim(0.05, 3, near),
  pick: lim(0.05, 2, near),
  // people
  'voice-wail': lim(0.4, 2, small),
  'voice-cheer': lim(1.5, 1),
  'voice-awe': lim(1.5, 1),
  'voice-fear': lim(1.2, 1),
  'voice-thanks': lim(0.8, 2, small),
  'voice-leave': lim(3, 1),
  want: lim(4, 1),
  'villager-died': lim(0.15, 3),
  'village-converted': lim(1.0, 1),
  // tales
  'tale-open': lim(0.5, 1),
  'tale-done': lim(0.5, 1),
  'tale-honk': lim(0.4, 2),
  'tale-pin': lim(0.05, 4),
  'village-cowed': lim(1, 1),
  'belief-hearts': lim(0.8, 2),
  'belief-skulls': lim(0.8, 2),
  // families
  'child-coming': lim(1, 1, near),
  'child-born': lim(0.6, 1, small),
  'child-grown': lim(0.6, 1, near),
  bucket: lim(0.25, 2, near),
  // the feast
  firework: lim(0.12, 5),
  feast: lim(2, 1),
  revel: lim(2, 1, small),
  'voice-chant': lim(2, 2, small),
  // the ship
  'ship-begin': lim(1, 1),
  'ship-stage': lim(1, 1),
  'ship-ready': lim(1, 1),
  'ship-bell': lim(1, 1),
  'ship-call': lim(1, 1),
  aboard: lim(0.12, 3, small),
  'ship-sail': lim(1, 1),
  'island-reached': lim(1, 1),
  'landed-ashore': lim(1, 1),
  'giant-lands': lim(0.5, 1),
  // what an island does by itself
  blizzard: lim(1, 1),
  dryWind: lim(1, 1),
  'volcano-warn': lim(1, 1),
  'volcano-roar': lim(1, 1),
  'lava-bomb': lim(0.2, 3),
  'storm-over': lim(1, 1),
  'temple-falls': lim(1, 1),
  pond: lim(0.5, 1),
  // what the neighbours need
  'need-open': lim(4, 1, small),
  'need-met': lim(0.5, 1),
  'need-met-cruel': lim(0.5, 1),
  'need-over': lim(4, 1, small),
  'belief-lost': lim(1, 1),
  mighty: lim(1, 1),
  'giant-five': lim(0.5, 1),
  // the other god
  'rival-lure': lim(2, 1),
  'great-begins': lim(2, 1),
  'great-won': lim(1, 1),
  'great-lost': lim(1, 1),
  'rival-come': lim(2, 1),
  'rival-beaten': lim(0.5, 1),
  'rival-laugh': lim(0.8, 1),
  'rival-grumble': lim(1.2, 1),
  'rival-yelp': lim(0.5, 1),
  'rival-bonk': lim(0.15, 2),
  'rival-snap': lim(0.2, 2),
  'rival-tug': lim(0.12, 3, small),
  'rival-creak': lim(0.3, 2, small),
  'rival-pump': lim(0.3, 1),
  'rival-leak': lim(0.25, 2),
  'rival-boing': lim(0.5, 1),
  'rival-raspberry': lim(2, 1),
  'rival-zap': lim(0.5, 1),
  'rival-frog': lim(0.12, 3, near),
  'rival-baa': lim(0.5, 2, small),
  'rival-squeeze': lim(0.3, 2, small),
  'rival-bow': lim(1, 1),
  // the giant
  'giant-grow': lim(1, 1),
  stroke: lim(0.7, 2),
  slap: lim(0.12, 2),
  'giant-step': lim(0.14, 3, small),
  'giant-grunt': lim(7, 1, small),
  'giant-sad': lim(1.2, 1),
  'giant-snore': lim(3, 1, small),
};

export const AUDIO = {
  /** Voices of all sounds sounding at once. */
  maxVoicesTotal: 20,
  /** Of those, how many `small` sounds may never take. */
  reserve: 7,
  /** Requests waiting for the next frame; oldest dropped past this. */
  maxQueue: 32,
  /** Requests kept in `history` for tests and debugging. */
  maxHistory: 256,
  /** Requests older than this (s of sim time) when a frame finally plays them are dropped. */
  staleAfter: 0.25,
  /**
   * Distance attenuation. r = how far the sound is from the view center, in half-view sizes
   * (box metric: r <= 1 is on screen). Full volume up to `inner`, linear fade to 0 at `outer`;
   * a request whose final gain falls under `minGain` is skipped.
   */
  inner: 1.0,
  outer: 2.5,
  minGain: 0.04,
  /** Stereo pan at the view edge (r = 1 horizontally); clamped beyond. */
  panWidth: 0.5,
  /** Half view width (game px) at the closest and farthest zoom, and what a `near` sound keeps at the farthest. */
  closeW: 160,
  farW: 480,
  farGain: 0.35,
  /** Speeds (tiles / s) that map to intensity 1 for release whooshes and landing thuds. */
  fullSpeed: 12,
};

/** Levels of the desk (src/audio/mixer.js). */
export const MIX = {
  sfx: 0.66,
  ambience: 0.7,
  ui: 0.6,
  music: 1.36,
  songRoom: 0.55,
  worldRoom: 0.5,
  tavern: 0.62,
  afterLimiter: 0.72,
};
/** Loudest each of the island's own loops gets (src/audio/ambience.js). */
export const LOOP_LEVEL = { sea: 0.12, wind: 0.06, leaves: 0.034, murmur: 0.2, crickets: 0.09, fire: 0.22, rain: 0.13, gale: 0.42, hot: 0.34, rumble: 0.5, cicadas: 0.07 };
