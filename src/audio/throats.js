// Recipes for the bank (src/audio/bank.js): the small people and the giant, spoken by a model of a
// throat. A pulse of air that is never quite regular, breath that leaks through it, and four
// resonances that move from one vowel to the next. A handful of speakers say each word, so a crowd is
// made of different people.
import { createRng } from '../engine/rng.js';

const RATE = 24000, TAU = Math.PI * 2, YIELD = 2000;

/** The first four resonances of a grown-up's mouth for each vowel, Hz. */
const MOUTH = {
  ah: [730, 1150, 2500, 3400], oh: [500, 850, 2400, 3300], oo: [320, 720, 2250, 3200], eh: [540, 1760, 2500, 3500],
  ee: [290, 2200, 2950, 3600], er: [480, 1300, 1700, 3200], mm: [250, 1050, 2100, 3000],
};
const LOUD = [1, 0.62, 0.3, 0.14], WIDTH = [80, 110, 170, 260];

/** Value of a list of points spread evenly over u = 0..1, eased between them. */
function along(list, u) {
  if (list.length === 1) return list[0];
  const x = Math.min(0.9999, Math.max(0, u)) * (list.length - 1), i = Math.floor(x), k = x - i;
  return list[i] + (list[i + 1] - list[i]) * (k * k * (3 - 2 * k));
}

/**
 * words: [{ at, len, f: [Hz...], v: [vowel...], on: 'h' | 't' | 'k' | null, k: loudness, soft: s of attack }].
 * who: { size: mouth against a grown-up's (1.3 = small), breath, rough, seed }.
 */
export function* speak(words, { size = 1, breath = 0.12, rough = 0.02, seed = 1, tail = 0.05 }) {
  const end = Math.max(...words.map((w) => w.at + w.len)) + tail, n = Math.ceil(end * RATE), out = new Float32Array(n), r = createRng(seed * 31 + 7);
  for (const w of words) {
    const m = Math.ceil(w.len * RATE), start = Math.round(w.at * RATE), st = [0, 0, 0, 0, 0, 0, 0, 0], shapes = w.v.map((v) => MOUTH[v]);
    const F = [0, 1, 2, 3].map((i) => shapes.map((s) => s[i] * size)), soft = w.soft ?? 0.035;
    let ph = 0, period = 1, amp = 1, was = 0, air = 0, drift = 0, target = 0, c = [], g = [];
    const lead = w.on === 'h' ? 0.07 : 0, vib = 5 + r.next() * 1.2, vibIn = 0.35;
    for (let i = 0; i < m; i++) {
      const t = i / RATE, u = i / m;
      if (i % 48 === 0) { // the mouth moves; no need to ask every sample
        drift += 0.12 * (target - drift);
        if (r.next() < 0.06) target = (r.next() - 0.5) * 0.05;
        c = []; g = [];
        for (let k = 0; k < 4; k++) {
          const R = Math.exp((-Math.PI * WIDTH[k] * (0.75 + 0.25 * size)) / RATE), f = Math.min(along(F[k], u * 1.15), RATE * 0.45);
          c.push(2 * R * Math.cos((TAU * f) / RATE), -R * R);
          g.push((1 - R) * LOUD[k] * 2.2);
        }
      }
      const f = along(w.f, u) * (1 + drift + 0.014 * Math.sin(TAU * vib * t) * Math.min(1, Math.max(0, (t - 0.18) / vibIn))) * period;
      ph += f / RATE;
      if (ph >= 1) { ph--; period = 1 + (r.next() - 0.5) * rough * 2; amp = 1 - r.next() * (0.08 + rough * 2); }
      const flow = ph < 0.42 ? 0.5 - 0.5 * Math.cos((Math.PI * ph) / 0.42) : ph < 0.64 ? Math.cos((Math.PI / 2) * ((ph - 0.42) / 0.22)) : 0;
      const pulse = (flow - was) * amp * (RATE / Math.max(60, f)) * 0.16;
      was = flow;
      air += 0.55 * ((r.next() * 2 - 1) - air);
      const voiced = t < lead ? (t / lead) ** 2 : 1, puff = w.on === 'h' && t < lead * 1.6 ? 0.55 * Math.sin((Math.PI * t) / (lead * 1.6)) : 0;
      const x = pulse * voiced + air * (breath * (0.35 + flow) + puff);
      let y = 0;
      for (let k = 0; k < 4; k++) {
        const v = x + c[k * 2] * st[k * 2] + c[k * 2 + 1] * st[k * 2 + 1];
        st[k * 2 + 1] = st[k * 2]; st[k * 2] = v;
        y += v * g[k] * (k % 2 ? -1 : 1);
      }
      let e = Math.min(1, t / soft) * Math.min(1, (w.len - t) / Math.min(0.16, w.len * 0.45));
      e = e * e * (3 - 2 * e) * (1 - 0.25 * u);
      if ((w.on === 't' || w.on === 'k') && t < 0.012) { y += (r.next() * 2 - 1) * (w.on === 't' ? 0.5 : 0.35) * (1 - t / 0.012); e = Math.max(e, 0.4); }
      if (start + i < n) out[start + i] += y * e * (w.k ?? 1);
      if (i % YIELD === 0) yield;
    }
  }
  let top = 0;
  for (const v of out) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= 0.8 / (top || 1);
  return { rate: RATE, chans: [out] };
}

/** Five of the villagers: a child, two women, two men, all small. */
const PEOPLE = [{ f: 400, size: 1.42, breath: 0.16 }, { f: 300, size: 1.26, breath: 0.12 }, { f: 262, size: 1.22, breath: 0.2 }, { f: 188, size: 1.12, breath: 0.1 }, { f: 160, size: 1.08, breath: 0.14 }];
export const SPEAKERS = PEOPLE.length;

const WORDS = {
  /** Picked up: "o-oh?" */
  oh: (f) => [{ at: 0, len: 0.1, f: [f, f * 1.1], v: ['oh'], on: 'h', k: 0.7 }, { at: 0.13, len: 0.2, f: [f * 1.25, f * 1.62], v: ['oh', 'oo'] }],
  /** Flying: "waaaah" that wobbles down. */
  wail: (f) => [{ at: 0, len: 0.95, f: [f * 1.1, f * 1.75, f * 1.6, f * 1.35, f * 0.9], v: ['oo', 'ah', 'ah', 'ah', 'oh'], soft: 0.05 }],
  /** Set down hard: "oof". */
  oof: (f) => [{ at: 0, len: 0.17, f: [f * 1.2, f * 0.78], v: ['ah', 'oo'], on: 'h', soft: 0.012 }],
  /** "Hey-hey!" or "yaaay!", by speaker. */
  hey: (f, i) => (i % 2 ? [{ at: 0, len: 0.16, f: [f * 1.15, f * 1.3], v: ['eh', 'ee'], on: 'h', k: 0.8 }, { at: 0.21, len: 0.42, f: [f * 1.45, f * 1.7, f * 1.35], v: ['eh', 'eh', 'ee'], on: 'h' }] : [{ at: 0, len: 0.72, f: [f * 1.05, f * 1.65, f * 1.6, f * 1.2], v: ['ee', 'ah', 'eh', 'ee'], soft: 0.05 }]),
  /** "Oooh" or "waaow": wonder. */
  ooh: (f, i) => (i % 2 ? [{ at: 0, len: 0.95, f: [f * 0.95, f * 1.3, f * 1.05, f * 0.85], v: ['oo', 'ah', 'oh', 'oo'], soft: 0.12 }] : [{ at: 0, len: 1.05, f: [f, f * 1.28, f * 1.22, f * 0.95], v: ['oh', 'oo', 'oo'], on: 'h', soft: 0.14 }]),
  /** A short scream. */
  eek: (f, i) => [{ at: 0, len: 0.2 + 0.05 * i, f: [f * 1.5, f * 2, f * 1.6], v: i % 2 ? ['ah', 'eh'] : ['ee', 'ah'], soft: 0.015 }],
  /** "Ta-daa", said thankfully. */
  thanks: (f) => [{ at: 0, len: 0.11, f: [f * 1.1, f * 1.15], v: ['ah'], on: 't', k: 0.8 }, { at: 0.16, len: 0.27, f: [f * 1.5, f * 1.42, f * 1.18], v: ['ah', 'oh'], on: 't' }],
  /** Not a person at all: a sheep. The shiver is in the pitch and the breath. */
  baa: (f) => [{ at: 0, len: 0.75, f: Array.from({ length: 15 }, (_, i) => (190 + f * 0.25) * (i % 2 ? 1.07 : 0.96) * (1 - i * 0.008)), v: ['mm', 'eh', 'eh', 'ah'], soft: 0.05 }],
  /** "Oh... well." */
  bye: (f) => [{ at: 0, len: 0.3, f: [f, f * 0.95], v: ['oh', 'oo'], soft: 0.06 }, { at: 0.42, len: 0.42, f: [f * 0.95, f * 1.02, f * 0.74], v: ['oo', 'eh', 'oh'], soft: 0.06 }],
};
/** Villager `i` says `word`. */
export function person(word, i) {
  const p = PEOPLE[i % PEOPLE.length];
  return speak(WORDS[word](p.f, i), { size: p.size, breath: p.breath, rough: 0.012 + 0.004 * i, seed: i * 17 + word.length });
}
export const PEOPLE_WORDS = Object.keys(WORDS);

/** The giant: a chest the size of a barn. Slow uneven pulses, much breath, and stone that grinds as it moves. */
const GIANT = {
  hum: (f) => [{ at: 0, len: 0.42, f: [f, f * 1.1, f * 0.95], v: ['mm', 'oh'], soft: 0.09 }, { at: 0.36, len: 0.42, f: [f * 1.05, f * 0.82], v: ['oh', 'mm'], soft: 0.08, k: 0.8 }],
  ask: (f) => [{ at: 0, len: 0.72, f: [f * 0.95, f * 0.9, f * 1.1, f * 1.5], v: ['mm', 'oh', 'er'], soft: 0.12 }],
  sad: (f) => [{ at: 0, len: 1.25, f: [f * 1.5, f * 1.6, f * 1.2, f * 0.85], v: ['er', 'oo', 'oo', 'mm'], soft: 0.16 }],
  purr: (f) => [{ at: 0, len: 1.4, f: [f * 0.9, f, f * 1.02, f * 1.25], v: ['mm', 'mm', 'oh', 'mm'], soft: 0.3 }],
};
export function* giant(word, i) {
  const f = 62 + 7 * i, made = yield* speak(GIANT[word](f), { size: 0.62, breath: word === 'purr' ? 0.5 : 0.36, rough: word === 'sad' ? 0.03 : 0.07, seed: 90 + i, tail: 0.06 });
  const d = made.chans[0], r = createRng(300 + i);
  let a = 0, b = 0, grind = 0, to = 0, low = 0;
  for (let k = 0; k < d.length; k++) {
    if (k % 700 === 0) to = r.next() ** 2;
    grind += 0.004 * (to - grind);
    const w = r.next() * 2 - 1, u = k / d.length;
    a += 0.14 * (w - a); b += 0.03 * (a - b);
    const beat = word === 'purr' ? 0.35 + 0.65 * (0.5 - 0.5 * Math.cos(TAU * (17 + 3 * u) * (k / RATE))) ** 1.5 : 1;
    low += 0.3 * (d[k] - low); // a chest, not a horn: the top is taken off
    d[k] = low * beat + (a - b) * grind * (word === 'purr' ? 0.9 : 0.55) * beat * Math.min(1, u * 12, (1 - u) * 8);
    if (k % (YIELD * 3) === 0) yield;
  }
  let top = 0;
  for (const v of d) top = Math.max(top, Math.abs(v));
  for (let k = 0; k < d.length; k++) d[k] *= 0.8 / top;
  return made;
}
export const GIANT_WORDS = Object.keys(GIANT);
