// Alignment and rival-influence tuning. Every number a designer may want to change lives here.
// Distances in tiles, times in seconds of sim time. The alignment system copies this object when it
// is created (game.systems.alignment.tuning), so tests and debug panels can change one game's
// numbers without touching another's.

export const TUNING = {
  // ---- player alignment (game.state.alignment, -1 evil .. +1 good)
  /** Alignment moved per unit of act weight: alignment = clamp(sum of weights * scale, -1, 1).
   * At 0.15, about 7 full-weight acts (17 heals, 22 rains, 11 villager kills) swing it end to end. */
  scale: 0.15,
  /** A cruel act moves it this many times as far: people remember a meteor longer than a shower. */
  darker: 1.7,
  /** How far past +-1 (in alignment units) the running sum may bank before it is clamped.
   * 0 = the sum saturates at the clamp, so the first evil act after a long good streak shows at
   * once; Infinity = a plain, unbounded running sum (every good act must be paid off first);
   * in between = a capped surplus. Drift shrinks the banked sum too. */
  headroom: 0,
  /** Drift toward 0 when the player stops acting: exponential, alignment halves every this many
   * seconds (1.0 -> 0.71 after 2 minutes, -> 0.5 after 4, -> 0.18 after 10). Slow on purpose: the
   * world's look should answer to the last several minutes of play, not the last few acts. */
  driftHalfLife: 240,

  // ---- displayed LUT
  /** The displayed alignment moves one LUT step (0.125) at most this often, and at most one step per
   * rendered frame, so a swing from -1 to +1 takes 16 steps (4 s) instead of one flicker. */
  lutStepTime: 0.25,

  // ---- rival influence ring and belief (game.state.belief, 0 .. 1)
  /** Ring radius around the rival village center (sites.rival tile center). The rival plateau is 7. */
  ringRadius: 10,
  /** Belief added per unit of |weight| for an act inside the ring: 38 full-weight acts fill it
   * (fewer with a crowd watching: TUNING.awe in src/miracles/tuning.js). Good acts impress, evil acts scare; both count. The fast road. */
  beliefGain: 0.028,
  /** The same deed again soon counts for less, and the others of its kind a little less too: each deed adds 1
   * to its own tiredness and `tiredSide` to that of the rest of its side (kind or cruel). A deed counts for
   * 1 / (1 + tired * its tiredness), which halves every `tiredHalf` seconds,
   * and never for less than `tiredLeast`. */
  tired: 0.8, tiredSide: 0.35, tiredHalf: 80, tiredLeast: 0.18,
  /** The right answer to what their village needs just now (src/village/needs.js) wins this much, or a quarter more
   * than the deed would fresh when that is better. It never tires them. Two to three plain deeds. */
  needGain: 0.038, needMore: 1.25,
  /** Tiredness from which their people shake their fists at a scare, and wave at a gift instead of kneeling. */
  hardened: 1.2,
  /** The end goes quickly: from `rushFrom` on a deed counts for more and more, up to 1 + `rush` times as much, and from
   * `last` on the next deed they see brings everybody who is left. */
  rushFrom: 0.72, rush: 1.6, last: 0.92,
  /** So does a village with few people left in it: from the share fewFrom of the most it ever had down to fewTo, `last` comes
   * down to lastFew and every deed counts for up to 1 + `rush` times as much. */
  fewFrom: 0.45, fewTo: 0.15, lastFew: 0.8,
  /** People believe what they saw last: a kind deed turns this many times its worth of fear in the bar into wonder, and a
   * cruel one wonder into fear. The whole does not change by it. */
  turns: 0.6,
  /** Tiles from which somebody of theirs sees a deed. One that nobody saw does not count. */
  sight: 10,
  /** Weight of a gift set down among them with the hand: for any gift, and for each unit in it, at most `max`. */
  gift: { any: 0.22, unit: 0.0022, max: 0.6 },
  /** The slow road: belief a second while the player's town is the more splendid one, at its most once
   * it is better by the share splendourLead (from nothing to full in about 10 minutes). */
  splendourPull: 0.0016,
  splendourLead: 0.55,
  /** With no miracles there for a while (their tiredness of deeds near 0) people have eyes only for the town:
   * the slow road is quicker by this share. */
  calm: 0.15,
  /** Nobody admires a town they are afraid of: at its most fear takes this share of the slow road, once their
   * tiredness of some scare has reached `fearFull`. */
  fearDims: 0.6, fearFull: 1.2,
  /** Each of these equal parts of belief that fills sends a group of the rival's people over. */
  steps: 8,
  /** After the conversion, how often stray rival-owned villagers and buildings are claimed too. */
  sweepInterval: 1,
};
