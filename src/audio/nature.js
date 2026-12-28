// Voices of the island that are played one at a time: birds, gulls, an owl, sheep. Built like the
// effects in src/audio/sounds.js. The things that never stop (sea, wind, crickets) are loops in the bank.
import { env, osc, gain } from './synth.js';
import { kit } from './sounds.js';

/** A whistle through points [[freq, at], ...], with a little breath in it. */
function whistle(s, pts, { at = 0, len, level, a = 0.012 }) {
  s.tone('sine', pts[0][0], { at, a, peak: level, end: len, hold: len * 0.4, glide: pts.slice(1) });
}

const N = {
  /** Small quick bird: a handful of chirps, each a hook up or down. */
  warbler: [1.6, (s) => {
    const n = 4 + s.r.int(5), f0 = 2900 + 700 * s.r.next();
    let at = 0;
    for (let i = 0; i < n; i++) {
      const f = f0 * (1 + 0.16 * (s.r.next() - 0.5)), up = s.r.next() < 0.5, len = 0.05 + 0.05 * s.r.next();
      whistle(s, [[f, 0], [f * (up ? 1.18 : 0.84), len * 0.8]], { at, len, level: 0.2 * (1 - i * 0.05) });
      at += len + 0.03 + 0.07 * s.r.next();
    }
  }],
  /** Mellow garden bird: a slow phrase of rounded notes that ends in a soft trill. */
  fluter: [2.2, (s) => {
    const f0 = 1500 + 350 * s.r.next(), steps = [1, 1.19, 1.33, 1.5, 1.12, 0.89];
    let at = 0;
    for (let i = 0; i < 3 + s.r.int(3); i++) {
      const f = f0 * s.r.pick(steps), len = 0.13 + 0.14 * s.r.next();
      whistle(s, [[f * 0.96, 0], [f, len * 0.3], [f * 0.99, len * 0.9]], { at, len, level: 0.24, a: 0.025 });
      at += len + 0.04 + 0.09 * s.r.next();
    }
    for (let i = 0; i < 5; i++) whistle(s, [[f0 * (i % 2 ? 1.7 : 1.5), 0]], { at: at + i * 0.05, len: 0.045, level: 0.1 });
  }],
  /** Two falling notes from the edge of the wood. */
  caller: [0.95, (s) => {
    const f = 2350 * s.v;
    whistle(s, [[f, 0], [f * 0.97, 0.24]], { len: 0.28, level: 0.2, a: 0.03 });
    whistle(s, [[f * 0.8, 0], [f * 0.77, 0.34]], { at: 0.36, len: 0.4, level: 0.18, a: 0.03 });
  }],
  gull: [2.0, (s) => {
    for (let i = 0; i < 2 + s.r.int(2); i++) {
      const at = i * 0.5, f = 900 * s.v * (1 - i * 0.05);
      s.tone('triangle', f, { at, a: 0.05, peak: 0.16, end: 0.42, hold: 0.1, glide: [[f * 1.45, 0.12], [f * 0.95, 0.4]] });
      s.tone('sine', f * 2, { at, a: 0.05, peak: 0.06, end: 0.4, glide: [[f * 2.9, 0.12], [f * 1.9, 0.38]] });
    }
  }],
  /** Hoo. Hoo-hoo, hooo. */
  owl: [2.7, (s) => {
    const f = 365 * s.v;
    for (const [at, len] of [[0, 0.42], [0.85, 0.16], [1.08, 0.16], [1.34, 0.9]]) {
      s.tone('sine', f * 0.94, { at, a: 0.05, peak: 0.3, end: len, hold: len * 0.4, glide: [[f, 0.07], [f * 0.96, len]] });
      s.hiss(['bandpass', f * 1.5, 3], { at, a: 0.05, peak: 0.07, end: len });
    }
  }],
  /** Baa, young or old. */
  sheep: [1.2, (s) => {
    const f = s.r.pick([250, 285, 390]) * s.v, len = 0.55 + 0.4 * s.r.next(), shiver = gain(s.ctx, env(s.ctx, s.dest, s.t, { attack: 0.05, peak: 0.8, end: len + 0.1, hold: len * 0.6 }), 0.75);
    osc(s.ctx, gain(s.ctx, shiver.gain, 0.25), s.t, len + 0.1, 'sine', 7.5 + s.r.next());
    kit(s.ctx, shiver, s.t, s.r.int(999)).voice([f, f * 1.06, f * 0.9], 'eh', 'ah', { len, level: 0.55, size: 1.05, shake: 0.03 });
  }],
};
export const NATURE = Object.fromEntries(Object.entries(N).map(([id, [duration, make]]) => [id, { duration, play: (ctx, dest, { seed = 1, at = ctx.currentTime } = {}) => make(kit(ctx, dest, at, seed)) }]));
