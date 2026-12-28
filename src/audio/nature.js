// Voices of the island that are played one at a time: birds, gulls, an owl, sheep. Built like the
// effects in src/audio/sounds.js. The things that never stop (sea, wind, crickets) are loops in the bank.
import { kit } from './sounds.js';
import { env, filter, osc } from './synth.js';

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
  sheep: [1.3, (s) => s.take('say:baa', 0.8, 0, s.r.pick([0.8, 0.95, 1.25]))],
  /** Two or three people talking, one after the other; somebody laughs. */
  chatter: [2.6, (s) => { s.take('say:chat', 0.6, 0, 0.95 + 0.1 * s.r.next()); if (s.r.next() < 0.45) s.take('say:laugh', 0.42, 1.1 + 0.2 * s.r.next(), 0.95); else s.take('say:chat', 0.5, 1.15 + 0.2 * s.r.next(), 0.9 + 0.15 * s.r.next()); }],
  laugh: [1.1, (s) => s.take('say:laugh', 0.6, 0, 0.9 + 0.18 * s.r.next())],
  /** A knock of mugs and somebody pleased about it. */
  mugs: [1.2, (s) => { s.take('wood', 0.5, 0, 1.25); s.take('wood', 0.35, 0.05, 1.4); if (s.r.next() < 0.5) s.take('say:hey', 0.4, 0.2, 0.9); }],
  goat: [0.9, (s) => s.take('say:baa', 0.7, 0, s.r.pick([1.4, 1.55]))],
  duck: [0.9, (s) => {
    for (let i = 0; i < 2 + s.r.int(3); i++) {
      const at = i * 0.17, f = 215 * s.v * (1 - i * 0.03), e = filter(s.ctx, env(s.ctx, s.dest, s.t + at, { attack: 0.01, peak: 0.42 - i * 0.07, end: 0.12 }), s.t + at, 'bandpass', 1150, 2.6);
      osc(s.ctx, e, s.t + at, 0.12, 'sawtooth', f, [[f * 1.1, 0.03], [f * 0.82, 0.12]]);
    }
  }],
  /** A bird of prey over the red cliffs, once, far off. */
  hawk: [1.4, (s) => { const f = 2500 * s.v; whistle(s, [[f * 0.8, 0], [f, 0.09], [f * 0.93, 0.5], [f * 0.62, 1.1]], { len: 1.2, level: 0.2, a: 0.03 }); s.hiss(['bandpass', f, 3], { a: 0.05, peak: 0.12, end: 1.0 }); }],
  /** Steam out of a crack. */
  vent: [2.2, (s) => s.breath(['bandpass', 1500, 0.5, [[2400, 0.6], [1100, 2]]], { rise: 0.35, peak: 0.3, end: 2.1 })],
  // the ship while it is being built, and at sea
  saw: [2.1, (s) => { s.take('saw', 0.6, 0, 1); s.take('saw', 0.55, 0.97, 1.02); }],
  hammering: [1.3, (s) => { const n = 3 + s.r.int(3); for (let i = 0; i < n; i++) s.take('hammer', 0.62 - 0.05 * i, i * 0.21 + 0.03 * s.r.next(), 0.9); }],
  timber: [0.9, (s) => s.take('beam', 0.5, 0, 1.05)],
  strain: [1.5, (s) => s.take('strain', 0.6, 0, 0.75 + 0.3 * s.r.next())],
  canvas: [1.6, (s) => s.take('sail', 0.4, 0, 0.85)],
};
export const NATURE = Object.fromEntries(Object.entries(N).map(([id, [duration, make]]) => [id, { duration, play: (ctx, dest, { seed = 1, at = ctx.currentTime } = {}) => make(kit(ctx, dest, at, seed)) }]));
