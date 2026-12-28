// Recipes for the bank (src/audio/bank.js): what things are made of. Wood, stone, ore, grain, leaves,
// roots and water, each as a few different takes. A blow is a short burst of noise that sets a few
// unrelated tones ringing; many small things (grain, leaves, rubble) are many small blows.
import { createRng } from '../engine/rng.js';

const RATE = 32000, TAU = Math.PI * 2, YIELD = 3000;

/** Adds one blow at `at` s: noise through a gentle band round `hz` for `ms`, and tones [[Hz, loud, ring s]...]. */
function blow(out, r, at, { hz, ms, loud, tones = [] }) {
  const s = Math.round(at * RATE), n = Math.round((ms / 1000) * RATE * 3), k1 = 1 - Math.exp((-TAU * hz * 1.5) / RATE), k2 = 1 - Math.exp((-TAU * hz * 0.5) / RATE);
  let a = 0, b = 0;
  for (let i = 0; i < n && s + i < out.length; i++) {
    a += k1 * ((r.next() * 2 - 1) - a); b += k2 * (a - b);
    out[s + i] += (a - b) * loud * Math.min(1, i / 12) * Math.exp((-3 * i) / n);
  }
  for (const [f, k, ring] of tones) {
    if (f > RATE * 0.45) continue;
    const w = (TAU * f) / RATE, d = 10 ** (-3 / (ring * RATE)), m = Math.min(out.length - s, Math.round(ring * RATE));
    let e = k * loud;
    for (let i = 0; i < m; i++) { out[s + i] += e * Math.sin(w * i) * Math.min(1, i / 16); e *= d; }
  }
}
function finish(out, peak = 0.8) {
  const f = Math.min(out.length >> 1, 600);
  for (let i = 0; i < f; i++) out[out.length - 1 - i] *= i / f;
  let top = 0;
  for (const v of out) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= peak / (top || 1);
  return { rate: RATE, chans: [out] };
}
const room = (s) => new Float32Array(Math.round(s * RATE));

const M = {
  /** A block of wood struck: about 250 Hz, short, no clear note. */
  *wood(r) {
    const out = room(0.2), f = 235 + 40 * r.next();
    blow(out, r, 0, { hz: 900 + 500 * r.next(), ms: 7, loud: 1.1, tones: [[f, 0.42, 0.11], [f * (2.3 + 0.35 * r.next()), 0.26, 0.07], [f * (3.7 + 0.5 * r.next()), 0.16, 0.045], [f * (5.6 + 0.8 * r.next()), 0.09, 0.03], [f * 0.52, 0.3, 0.09]] });
    yield;
    return finish(out);
  },
  /** An axe in a trunk: the bite, the trunk's dull answer, a chip or two. */
  *chop(r) {
    const out = room(0.36), f = 128 + 34 * r.next();
    blow(out, r, 0, { hz: 2100, ms: 5, loud: 0.9 });
    blow(out, r, 0.003, { hz: 620, ms: 16, loud: 1.3, tones: [[f, 0.55, 0.13], [f * 2.18, 0.26, 0.08], [f * 3.9, 0.12, 0.05]] });
    yield;
    for (let i = 0; i < 3; i++) blow(out, r, 0.06 + 0.2 * r.next(), { hz: 1500 + 1500 * r.next(), ms: 3, loud: 0.16 });
    return finish(out);
  },
  /** A mallet on a peg, which sits a little deeper or looser each time. */
  *hammer(r) {
    const out = room(0.2), f = 270 + 190 * r.next();
    blow(out, r, 0, { hz: 1250, ms: 5, loud: 1, tones: [[f, 0.32, 0.075], [f * 1.71, 0.2, 0.06], [f * 2.9, 0.15, 0.04], [f * 0.37, 0.34, 0.07]] });
    blow(out, r, 0.012 + 0.02 * r.next(), { hz: 700, ms: 8, loud: 0.4 });
    yield;
    return finish(out);
  },
  /** Iron on rock: a dull bite with a little ring in it, and grit. */
  *pick(r) {
    const out = room(0.42), f = 1250 + 500 * r.next();
    blow(out, r, 0, { hz: 1500, ms: 6, loud: 1.1, tones: [[f, 0.1, 0.24], [f * 1.47, 0.08, 0.2], [f * 2.09, 0.05, 0.14], [f * 0.13, 0.4, 0.07]] });
    yield;
    for (let i = 0; i < 6; i++) blow(out, r, 0.03 + 0.3 * r.next() ** 1.5, { hz: 1800 + 1800 * r.next(), ms: 2.5, loud: 0.2 * r.next() });
    return finish(out);
  },
  /** Lumps of ore knocking together. */
  *ore(r) {
    const out = room(0.4);
    for (let i = 0; i < 3; i++) {
      const f = 820 + 700 * r.next();
      blow(out, r, i * (0.03 + 0.03 * r.next()), { hz: 1300, ms: 5, loud: (1 - i * 0.28) * (0.8 + 0.4 * r.next()), tones: [[f, 0.14, 0.2], [f * 1.53, 0.1, 0.26], [f * 2.31, 0.06, 0.16], [f * 2.95, 0.04, 0.12], [f * 0.24, 0.25, 0.05]] });
    }
    yield;
    return finish(out);
  },
  /** A handful of grain: hundreds of husks. */
  *grain(r) {
    const out = room(0.3);
    for (let i = 0; i < 90; i++) { const u = r.next(); blow(out, r, 0.015 + 0.24 * u, { hz: 2000 + 2600 * r.next(), ms: 1.6 + 1.5 * r.next(), loud: (0.2 + 0.8 * r.next() ** 3) * Math.sin(Math.PI * Math.min(1, 0.12 + u)) }); }
    yield;
    return finish(out, 0.6);
  },
  /** Leaves shaken: a rush made of separate leaves, thinning out. */
  *leaves(r) {
    const out = room(1.1);
    for (let i = 0; i < 330; i++) {
      const u = r.next() ** 1.5;
      blow(out, r, 0.01 + 1.0 * u, { hz: 1500 + 3300 * r.next(), ms: 2 + 5 * r.next(), loud: (0.12 + 0.6 * r.next() ** 4) * (u < 0.08 ? u / 0.08 : (1 - u) ** 1.3) });
      if (i % 30 === 0) yield;
    }
    return finish(out, 0.6);
  },
  /** Roots or fibres tearing: cracks that come thick and fast, then stop. */
  *tear(r) {
    const out = room(0.55);
    let t = 0;
    while (t < 0.42) {
      const big = r.next() < 0.3;
      blow(out, r, t, { hz: 500 + 1300 * r.next(), ms: big ? 7 : 3, loud: big ? 1 : 0.35 + 0.3 * r.next(), tones: big ? [[190 + 200 * r.next(), 0.3, 0.06]] : [] });
      t += 0.008 + 0.055 * r.next() * (1.2 - t);
    }
    yield;
    return finish(out);
  },
  /** A trunk leaning: slow clicks that turn into a groan and quicken. */
  *creak(r) {
    const out = room(0.75);
    let t = 0, gap = 0.05;
    const f = 340 + 80 * r.next();
    while (t < 0.68) {
      blow(out, r, t, { hz: 900, ms: 2.5, loud: 0.5 + 0.4 * r.next(), tones: [[f * (1 - 0.35 * t), 0.5, 0.045], [f * 2.4 * (1 - 0.3 * t), 0.22, 0.03]] });
      gap = Math.max(0.011, gap * 0.93);
      t += gap * (0.8 + 0.4 * r.next());
    }
    yield;
    return finish(out);
  },
  /** Stones and earth coming down and rolling to rest. */
  *rubble(r) {
    const out = room(1.3);
    for (let i = 0; i < 60; i++) {
      const u = r.next() ** 1.7;
      blow(out, r, 1.2 * u, { hz: 260 + 900 * r.next(), ms: 5 + 14 * r.next(), loud: (0.2 + 0.8 * r.next() ** 2) * (1 - u) ** 1.4, tones: r.next() < 0.3 ? [[300 + 500 * r.next(), 0.18, 0.05]] : [] });
      if (i % 12 === 0) yield;
    }
    return finish(out);
  },
  /** Water thrown up and falling back: a deep gulp, a broad soft wash, drops of all sizes. */
  *water(r) {
    const out = room(1.2);
    let a = 0, b = 0, ph = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE, w = r.next() * 2 - 1, open = Math.exp(-t * 3.2);
      a += (0.05 + 0.3 * open) * (w - a); b += 0.035 * (a - b);
      ph += (TAU * (95 + 190 * Math.min(1, Math.max(0, t - 0.03) * 5))) / RATE;
      out[i] = (a - b) * 1.5 * Math.min(1, t / 0.03) * Math.exp(-t * 4.2) + Math.sin(ph) * 0.4 * Math.min(1, t / 0.02) * Math.exp(-t * 17);
      if (i % YIELD === 0) yield;
    }
    for (let i = 0; i < 38; i++) { // each drop is a bubble that sings up for a moment
      const at = 0.12 + 0.95 * r.next() ** 1.4, s = Math.round(at * RATE), f = 420 + 1500 * r.next() ** 2, n = Math.round((0.012 + 0.03 * r.next()) * RATE), k = 0.02 + 0.1 * r.next() ** 2;
      let p = 0;
      for (let j = 0; j < n && s + j < out.length; j++) { p += (TAU * f * (1 + (0.5 * j) / n)) / RATE; out[s + j] += Math.sin(p) * k * Math.sin((Math.PI * j) / n); }
    }
    return finish(out);
  },
  /** One drop. */
  *drop(r) {
    const out = room(0.09), f = 620 + 700 * r.next();
    let p = 0;
    for (let i = 0; i < out.length; i++) { const u = i / out.length; p += (TAU * f * (1 + 0.6 * u)) / RATE; out[i] = Math.sin(p) * Math.min(1, i / 60) * (1 - u) ** 2.2; }
    yield;
    return finish(out, 0.6);
  },
  /** Fire spitting: a few cracks of different sizes. */
  *spit(r) {
    const out = room(0.6);
    for (let i = 0; i < 9; i++) blow(out, r, 0.55 * r.next(), { hz: 1000 + 1900 * r.next(), ms: 2 + 3 * r.next(), loud: 0.25 + 0.75 * r.next() ** 3 });
    yield;
    return finish(out, 0.7);
  },
};
/** Takes of each. */
export const TAKES = { wood: 5, chop: 5, hammer: 6, pick: 4, ore: 4, grain: 4, leaves: 2, tear: 3, creak: 2, rubble: 2, water: 3, drop: 4, spit: 3 };
export const matter = (id, i) => M[id](createRng(id.charCodeAt(0) * 91 + id.length * 13 + i * 7 + 1));
