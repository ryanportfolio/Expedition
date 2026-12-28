// Recipes for the bank (src/audio/bank.js): what things are made of. Wood, stone, ore, grain, leaves,
// roots and water, each as a few different takes. A blow is a short burst of noise that sets
// a dozen unrelated tones ringing, too short and too many to be a note; many small things (grain, leaves)
// are noise broken up by a fast uneven flutter.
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

/** The answer of a solid thing: many unrelated tones between lo and hi Hz, the low ones ringing `ring` s, the high ones far less. */
function* body(out, r, at, { lo, hi, n, ring, loud, fall = 0.8 }) {
  const s = Math.round(at * RATE);
  for (let k = 0; k < n; k++) {
    const f = lo * (hi / lo) ** ((k + 0.7 * r.next()) / n), t60 = ring * (lo / f) ** fall * (0.7 + 0.6 * r.next()), d = 10 ** (-3 / (t60 * RATE));
    const w = (TAU * f) / RATE, m = Math.min(out.length - s, Math.round(t60 * RATE)), ph = r.next() * TAU;
    let e = (loud * (0.5 + 0.8 * r.next()) * (lo / f) ** 0.45) / Math.sqrt(n);
    for (let i = 0; i < m; i++) { out[s + i] += e * Math.sin(w * i + ph) * Math.min(1, i / 24); e *= d; }
    if (k % 6 === 5) yield;
  }
}
/** Many small dry things moving at once: noise in a band, made grainy by a fast flutter of `depth`, shaped by
 * shape(u). Slow or deep flutter sounds like paper. */
function* rustle(out, r, { lo, hi, flutter, shape, loud = 1, depth = 0.45 }) {
  const a1 = 1 - Math.exp((-TAU * hi) / RATE), b1 = 1 - Math.exp((-TAU * lo) / RATE), step = Math.max(8, Math.round(RATE / flutter));
  let a = 0, a2 = 0, b = 0, from = 0, to = 0;
  for (let i = 0; i < out.length; i++) {
    if (i % step === 0) { from = to; to = 1 - depth * r.next(); }
    const w = r.next() * 2 - 1, u = i / out.length;
    a += a1 * (w - a); a2 += a1 * (a - a2); b += b1 * (a2 - b);
    out[i] += (a2 - b) * loud * 3 * (from + ((to - from) * (i % step)) / step) * shape(u);
    if (i % YIELD === 0) yield;
  }
}
const puff = (rise, fall) => (u) => (u < rise ? (u / rise) ** 1.5 : ((1 - u) / (1 - rise)) ** fall);

/** Runs a sound through a few resonances [[Hz, how long, how much]]. */
function* tint(out, list) {
  const dry = Float32Array.from(out);
  for (const [f, q, k] of list) {
    const c = 2 * q * Math.cos((TAU * f) / RATE), d = -q * q;
    let y1 = 0, y2 = 0;
    for (let i = 0; i < out.length; i++) { const y = dry[i] * (1 - q) * 4 + c * y1 + d * y2; y2 = y1; y1 = y; out[i] += y * k; if (i % YIELD === 0) yield; }
  }
}

const M = {
  /** A log set against another: a dry clack with a second, smaller touch. */
  *wood(r) {
    const out = room(0.2);
    blow(out, r, 0, { hz: 1500, ms: 3, loud: 0.5 });
    yield* body(out, r, 0, { lo: 310 + 90 * r.next(), hi: 4200, n: 14, ring: 0.05, loud: 1, fall: 0.45 });
    yield* body(out, r, 0.035 + 0.035 * r.next(), { lo: 420 + 120 * r.next(), hi: 4000, n: 9, ring: 0.035, loud: 0.5, fall: 0.45 });
    return finish(out);
  },
  /** An axe in a trunk: the blade bites and crunches, the trunk answers low. */
  *chop(r) {
    const out = room(0.3);
    blow(out, r, 0, { hz: 1700, ms: 4, loud: 0.7 });
    blow(out, r, 0.004, { hz: 750, ms: 28, loud: 0.75 });
    yield* body(out, r, 0.002, { lo: 125 + 25 * r.next(), hi: 1500, n: 10, ring: 0.09, loud: 0.8, fall: 0.6 });
    yield* body(out, r, 0.003, { lo: 285 + 60 * r.next(), hi: 2300, n: 9, ring: 0.085, loud: 0.75, fall: 0.35 }); // the wood itself
    return finish(out);
  },
  /** A mallet on a peg: small, hard, high. */
  *hammer(r) {
    const out = room(0.16);
    blow(out, r, 0, { hz: 2200, ms: 2.5, loud: 0.5 });
    yield* body(out, r, 0, { lo: 560 + 240 * r.next(), hi: 4800, n: 11, ring: 0.045, loud: 1, fall: 0.5 });
    return finish(out);
  },
  /** Iron on rock: a dull crack, a trace of ring. */
  *pick(r) {
    const out = room(0.35);
    blow(out, r, 0, { hz: 1100, ms: 7, loud: 0.9 });
    yield* body(out, r, 0, { lo: 330, hi: 3000, n: 14, ring: 0.06, loud: 1, fall: 0.5 });
    yield* body(out, r, 0.001, { lo: 1500, hi: 3600, n: 4, ring: 0.16, loud: 0.18, fall: 0.3 });
    return finish(out);
  },
  /** Lumps of ore: stones that touch, each its own size. */
  *ore(r) {
    const out = room(0.34);
    for (let i = 0; i < 4; i++) yield* body(out, r, i * (0.025 + 0.045 * r.next()), { lo: 420 + 420 * r.next(), hi: 3800, n: 9, ring: 0.055, loud: 0.45 + 0.6 * r.next(), fall: 0.45 });
    return finish(out);
  },
  /** A handful of grain running through fingers: nothing but kernels, thick at first, then the last few. */
  *grain(r) {
    const out = room(0.42);
    for (let i = 0; i < 84; i++) {
      const at = 0.006 + 0.37 * r.next() ** 1.5, f = 1150 + 1500 * r.next() ** 1.4;
      blow(out, r, at, { hz: f * 1.5, ms: 0.9, loud: (0.12 + 0.88 * r.next() ** 2.5) * (1 - at) }); // dry: no tone in it
      if (i % 12 === 0) yield;
    }
    return finish(out, 0.5);
  },
  /** Leaves stirred: a soft hush that breathes twice and dies away. */
  *leaves(r) {
    const out = room(1.1), second = 0.32 + 0.1 * r.next();
    yield* rustle(out, r, { lo: 700, hi: 2300, flutter: 420, depth: 0.5, shape: (u) => puff(0.14, 2.6)(u) + 0.4 * Math.exp(-(((u - second) / 0.1) ** 2)) });
    return finish(out, 0.5);
  },
  /** Roots letting go in earth: deep pops, one after the other, in crumbling soil. */
  *tear(r) {
    const out = room(0.6);
    yield* rustle(out, r, { lo: 90, hi: 380, flutter: 300, shape: puff(0.4, 1.6), loud: 0.7 });
    for (const at of [0.02, 0.1 + 0.03 * r.next(), 0.19 + 0.04 * r.next(), 0.27 + 0.03 * r.next(), 0.36]) yield* body(out, r, at, { lo: 130 + 110 * r.next(), hi: 1300, n: 9, ring: 0.06, loud: 0.6 + 0.6 * r.next(), fall: 0.6 });
    return finish(out);
  },
  /** A trunk giving way: single cracks that come faster and faster, then one big one. */
  *creak(r) {
    const out = room(0.85);
    let t = 0, gap = 0.17;
    while (t < 0.72) {
      yield* body(out, r, t, { lo: 260 + 200 * r.next(), hi: 3200, n: 9, ring: 0.045, loud: 0.3 + 0.35 * r.next() + 0.3 * t, fall: 0.5 });
      t += gap * (0.7 + 0.6 * r.next());
      gap = Math.max(0.03, gap * 0.8);
    }
    yield* body(out, r, 0.74, { lo: 170, hi: 2600, n: 14, ring: 0.08, loud: 1.2, fall: 0.5 });
    return finish(out);
  },
  /** Stones and earth coming down and rolling to rest. */
  *rubble(r) {
    const out = room(1.2);
    yield* rustle(out, r, { lo: 110, hi: 420, flutter: 200, shape: puff(0.03, 2.6), loud: 0.9 });
    for (let i = 0; i < 15; i++) { const u = r.next() ** 1.8; yield* body(out, r, 0.95 * u, { lo: 150 + 260 * r.next(), hi: 1500, n: 6, ring: 0.075, loud: (0.25 + 0.7 * r.next()) * (1 - u) ** 1.2 }); }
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
      out[i] = (a - b) * 1.7 * Math.min(1, t / 0.03) * Math.exp(-t * 4.2) + Math.sin(ph) * 0.4 * Math.min(1, t / 0.02) * Math.exp(-t * 17);
      if (i % YIELD === 0) yield;
    }
    for (let i = 0; i < 38; i++) { // each drop is a bubble that sings up for a moment
      const at = 0.12 + 0.95 * r.next() ** 1.4, s = Math.round(at * RATE), f = 420 + 1500 * r.next() ** 2, n = Math.round((0.012 + 0.03 * r.next()) * RATE), k = 0.01 + 0.05 * r.next() ** 2;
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
  /** Fire: a flutter of hot air with two or three soft pops. */
  *spit(r) {
    const out = room(0.6);
    yield* rustle(out, r, { lo: 200, hi: 900, flutter: 500, depth: 0.5, shape: puff(0.2, 1.4), loud: 0.45 });
    for (let i = 0; i < 9; i++) yield* body(out, r, 0.02 + 0.52 * r.next(), { lo: 480 + 500 * r.next(), hi: 3000, n: 6, ring: 0.022, loud: 0.12 + 0.6 * r.next() ** 2.5, fall: 0.4 });
    return finish(out, 0.7);
  },
  /** One pair of small hands clapping: cupped, soft, a little hollow. */
  *clap(r) {
    const out = room(0.11), f = 620 + 420 * r.next();
    blow(out, r, 0, { hz: f * 1.3, ms: 9, loud: 0.8 });
    yield* body(out, r, 0, { lo: f, hi: f * 2.6, n: 6, ring: 0.028, loud: 0.8, fall: 0.3 });
    blow(out, r, 0.006 + 0.005 * r.next(), { hz: f, ms: 14, loud: 0.5 });
    return finish(out);
  },
  /** A big wing beating once: a soft push of air, feathers after it. */
  *flap(r) {
    const out = room(0.24);
    yield* rustle(out, r, { lo: 70, hi: 420, flutter: 90, depth: 0.3, shape: (u) => Math.sin(Math.PI * Math.min(1, u * 1.3)) ** 2.2 });
    yield* rustle(out, r, { lo: 500, hi: 1500, flutter: 330, depth: 0.7, shape: (u) => 0.16 * Math.sin(Math.PI * Math.min(1, Math.max(0, u * 1.5 - 0.3))) ** 2 });
    return finish(out, 0.7);
  },
  /** A saw in a plank: there, and back. */
  *saw(r) {
    const out = room(0.95), teeth = 74 + 14 * r.next();
    let a = 0, b = 0, ph = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / RATE, u = (t % 0.47) / 0.47, there = t < 0.47, push = u < 0.86 ? Math.sin((Math.PI * u) / 0.86) ** 0.7 : 0, f = teeth * (0.55 + 0.9 * push) * (there ? 1.12 : 0.92);
      ph += f / RATE; if (ph >= 1) ph--;
      const w = (r.next() * 2 - 1) * (0.35 + 0.65 * (1 - ph) ** 3);
      a += 0.42 * (w - a); b += 0.1 * (a - b);
      out[i] = (a - b) * push * (there ? 1 : 0.62);
      if (i % YIELD === 0) yield;
    }
    // the plank hums along with the blade
    yield* tint(out, [[410, 0.986, 0.5], [930, 0.98, 0.35]]);
    return finish(out, 0.7);
  },
  /** A heavy timber let down on others. */
  *beam(r) {
    const out = room(0.55);
    blow(out, r, 0, { hz: 420, ms: 14, loud: 0.7 });
    yield* body(out, r, 0, { lo: 92 + 18 * r.next(), hi: 1500, n: 15, ring: 0.17, loud: 1.2, fall: 0.6 });
    yield* body(out, r, 0.13 + 0.05 * r.next(), { lo: 130, hi: 1700, n: 11, ring: 0.1, loud: 0.5, fall: 0.6 });
    return finish(out);
  },
  /** A hull or a rope that takes the strain: wood rubbing on wood, slow and high, never two alike. */
  *strain(r) {
    const out = room(1.1);
    let t = 0.02;
    const a = 480 + 180 * r.next(), bend = 0.8 + 0.5 * r.next();
    while (t < 0.98) {
      const u = t, k = Math.sin(Math.PI * u) ** 0.8;
      blow(out, r, t, { hz: 1500, ms: 1.6, loud: 0.12 * k });
      const f = a * (1 + (bend - 1) * u) * (0.97 + 0.06 * r.next());
      yield* body(out, r, t, { lo: f, hi: f * 4.2, n: 5, ring: 0.03, loud: k * (0.4 + 0.6 * r.next()), fall: 0.4 });
      t += (0.016 + 0.03 * r.next()) * (1.4 - k * 0.7);
    }
    return finish(out, 0.6);
  },
  /** Canvas that fills: a slack flutter, then the thump as it goes taut. */
  *sail(r) {
    const out = room(1.25);
    yield* rustle(out, r, { lo: 130, hi: 1100, flutter: 17, depth: 0.85, shape: (u) => (u < 0.42 ? (u / 0.42) ** 1.4 : u < 0.5 ? 1 : ((1 - u) / 0.5) ** 2.6 * 0.6) });
    blow(out, r, 0.56, { hz: 210, ms: 60, loud: 1.6 });
    yield* body(out, r, 0.565, { lo: 74, hi: 520, n: 9, ring: 0.2, loud: 1.1, fall: 0.8 });
    return finish(out);
  },
  /** A rocket bursting far up: the crack, softened by the way down, and the hills behind it. */
  *burst(r) {
    const out = room(1.5);
    blow(out, r, 0, { hz: 620, ms: 12, loud: 1.7 });
    blow(out, r, 0.004, { hz: 170, ms: 60, loud: 1.5 });
    yield* body(out, r, 0, { lo: 62, hi: 420, n: 8, ring: 0.26, loud: 0.8 });
    for (const [at, k] of [[0.19, 0.24], [0.34, 0.16], [0.55, 0.1]]) blow(out, r, at + 0.05 * r.next(), { hz: 230, ms: 70, loud: k });
    return finish(out);
  },
  /** Sparks going out one by one. */
  *sparks(r) {
    const out = room(1.2);
    for (let i = 0; i < 42; i++) { const u = r.next() ** 1.25; blow(out, r, 0.02 + 1.1 * u, { hz: 1150 + 1100 * r.next(), ms: 3 + 4 * r.next(), loud: (0.15 + 0.85 * r.next() ** 4) * (1 - u) ** 0.8 }); if (i % 15 === 0) yield; }
    return finish(out, 0.5);
  },
  /** Stone walls coming down: blocks, each with its own weight, over ground that shakes. */
  *collapse(r) {
    const out = room(2.4);
    yield* rustle(out, r, { lo: 45, hi: 300, flutter: 60, depth: 0.6, shape: (u) => (u < 0.1 ? u / 0.1 : ((1 - u) / 0.9) ** 1.7) });
    for (let i = 0; i < 26; i++) { const u = r.next() ** 1.4, big = r.next() < 0.35; yield* body(out, r, 0.05 + 1.95 * u, { lo: big ? 80 + 50 * r.next() : 230 + 260 * r.next(), hi: big ? 900 : 2100, n: big ? 11 : 7, ring: big ? 0.14 : 0.06, loud: (big ? 1.1 : 0.55) * (0.5 + 0.7 * r.next()) * (1 - 0.6 * u), fall: 0.6 }); }
    return finish(out);
  },
};
/** Takes of each. */
export const TAKES = { wood: 5, chop: 5, hammer: 6, pick: 4, ore: 4, grain: 4, leaves: 2, tear: 3, creak: 2, rubble: 2, water: 3, drop: 4, spit: 3, clap: 6, flap: 3, saw: 3, beam: 3, strain: 4, sail: 2, burst: 4, sparks: 3, collapse: 2 };
export const matter = (id, i) => M[id](createRng(id.charCodeAt(0) * 91 + id.length * 13 + i * 7 + 1));
