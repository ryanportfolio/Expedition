// The hours people keep. The village sim counts the time of day itself (dayTime() in sim.js, whole ticks
// since setup), and the sky reads it from there (motion.dayTime), so the light and the people always
// agree and a seed replays the same day. Hours are shares of a day on the clock of
// src/render/daylight.js: 0 golden evening, 0.12 sunset, 0.2 to 0.4 night, 0.47 dawn, 0.76 noon.
import { DAY } from '../render/daylight.js';

export { DAY };
/** A new game opens on a late afternoon: a minute of work to look at, then the first evening. */
export const OPENS = 0.86 * DAY;

/** 0..1 from a villager id and a salt: what sets people apart without a draw from game.rng. */
export function pick(id, salt) {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(salt + 11, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** When people get up, stop work and go to bed: the earliest, and how much later the last one is. */
export const HOURS = { rise: [0.42, 0.05], rest: [0.025, 0.045], bed: [0.15, 0.05], kidRise: [0.445, 0.03], kidBed: [0.115, 0.03] };
const at = ([from, spread], id, salt) => from + spread * pick(id, salt);

/** What part of their own day villager `id` is in at share `p` of the day: 'work', 'evening' or 'night'. */
export function partOfDay(p, id, kid = false) {
  if (p >= at(kid ? HOURS.kidRise : HOURS.rise, id, 21) || p < at(HOURS.rest, id, 22)) return 'work';
  return p < at(kid ? HOURS.kidBed : HOURS.bed, id, 23) ? 'evening' : 'night';
}

/** True while lamps are wanted. */
export const isDark = (p) => p > 0.11 && p < 0.46;
/** The middle of the night, when some of the windows go out too. */
export const isLate = (p) => p > 0.27 && p < 0.41;
