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
const LOUD = [1, 0.62, 0.3, 0.14], WIDTH = [120, 165, 240, 340];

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
export function* speak(words, { size = 1, breath = 0.12, rough = 0.02, seed = 1, tail = 0.05, vibrato = 1 }) {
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
        if (r.next() < 0.06) target = (r.next() - 0.5) * (vibrato < 1 ? 0.09 : 0.05);
        c = []; g = [];
        for (let k = 0; k < 4; k++) {
          const R = Math.exp((-Math.PI * WIDTH[k] * (0.75 + 0.25 * size)) / RATE), f = Math.min(along(F[k], u * 1.15), RATE * 0.45);
          c.push(2 * R * Math.cos((TAU * f) / RATE), -R * R);
          g.push((1 - R) * LOUD[k] * 2.2);
        }
      }
      const f = along(w.f, u) * (1 + drift + 0.014 * vibrato * Math.sin(TAU * vib * t) * Math.min(1, Math.max(0, (t - 0.18) / vibIn))) * period;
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
  let top = 0, low = 0;
  for (let i = 0; i < n; i++) { low += 0.42 * (out[i] - low); out[i] = low * 0.8 + out[i] * 0.2; top = Math.max(top, Math.abs(out[i])); } // a warm throat: no edge on top
  for (let i = 0; i < n; i++) out[i] *= 0.8 / (top || 1);
  return { rate: RATE, chans: [out] };
}

/** Five of the villagers: a child, two women, two men, on the small side. */
const PEOPLE = [{ f: 335, size: 1.3, breath: 0.2 }, { f: 262, size: 1.2, breath: 0.17 }, { f: 228, size: 1.17, breath: 0.22 }, { f: 158, size: 1.06, breath: 0.15 }, { f: 134, size: 1.02, breath: 0.18 }];
export const SPEAKERS = PEOPLE.length;

const WORDS = {
  /** Picked up: "o-oh?" */
  oh: (f) => [{ at: 0, len: 0.1, f: [f, f * 1.1], v: ['oh'], on: 'h', k: 0.7 }, { at: 0.13, len: 0.2, f: [f * 1.25, f * 1.62], v: ['oh', 'oo'] }],
  /** Flying: a long "aaaaah" that falls. */
  wail: (f) => [{ at: 0, len: 1.0, f: [f * 1.3, f * 1.6, f * 1.45, f * 1.2, f * 0.85], v: ['ah', 'ah', 'ah', 'oh'], soft: 0.03 }],
  /** Set down hard: "oof". */
  oof: (f) => [{ at: 0, len: 0.17, f: [f * 1.2, f * 0.78], v: ['ah', 'oo'], on: 'h', soft: 0.012 }],
  /** "Hey-hey!" or "yaaay!", by speaker. */
  hey: (f, i) => (i % 2 ? [{ at: 0, len: 0.15, f: [f, f * 1.12], v: ['eh', 'ee'], on: 'h', k: 0.8 }, { at: 0.2, len: 0.26, f: [f * 1.25, f * 1.32, f * 1.05], v: ['eh', 'eh', 'ee'], on: 'h' }] : [{ at: 0, len: 0.42, f: [f, f * 1.32, f * 1.26, f * 1.02], v: ['ee', 'ah', 'eh', 'ee'], soft: 0.04 }]),
  /** Wonder, said, not sung: "waow!", "oh!", "ooh". */
  ooh: (f, i) => [[{ at: 0, len: 0.5, f: [f, f * 1.28, f * 0.92], v: ['oo', 'ah', 'oo'], soft: 0.04 }], [{ at: 0, len: 0.3, f: [f * 1.35, f * 1.1], v: ['oh', 'oo'], on: 'h' }], [{ at: 0, len: 0.62, f: [f, f * 1.2, f * 1.05, f * 0.88], v: ['oo', 'oo', 'oh'], soft: 0.06 }], [{ at: 0, len: 0.42, f: [f, f * 1.22, f * 0.9], v: ['oo', 'ah', 'oh'], soft: 0.04 }], [{ at: 0, len: 0.16, f: [f * 1.2, f * 1.1], v: ['ah'], on: 'h', k: 0.7 }, { at: 0.2, len: 0.34, f: [f * 1.4, f * 0.95], v: ['ah', 'oh'], on: 'h' }]][i],
  /** A scream: up at once, then falling and running out of breath. */
  eek: (f, i) => [{ at: 0, len: 0.26 + 0.04 * i, f: [f * 1.35, f * 1.7, f * 1.55, f * 1.15], v: i % 2 ? ['ah', 'ah', 'eh'] : ['eh', 'ah', 'ah'], soft: 0.012 }],
  /** "Ta-daa", said thankfully. */
  thanks: (f) => [{ at: 0, len: 0.11, f: [f * 1.1, f * 1.15], v: ['ah'], on: 't', k: 0.8 }, { at: 0.16, len: 0.27, f: [f * 1.34, f * 1.3, f * 0.98], v: ['ah', 'oh'], on: 't', soft: 0.03 }],
  /** A bit of talk by a fire: words nobody can make out, with the tune of a real sentence. */
  chat: (f, i) => {
    const r = createRng(i * 71 + 5), vowels = ['ah', 'eh', 'oh', 'er', 'ee', 'oo'], out = [], n = 5 + (i % 3);
    let at = 0;
    for (let k = 0; k < n; k++) {
      const len = 0.09 + 0.1 * r.next() + (k === n - 1 ? 0.12 : 0), tune = f * (1.12 - (0.22 * k) / n + 0.2 * (r.next() - 0.5) + (k === n - 1 && i % 2 ? 0.22 : 0));
      out.push({ at, len, f: [tune, tune * (0.94 + 0.14 * r.next())], v: [r.pick(vowels), r.pick(vowels)], on: r.pick(['h', 't', 'k', null, null]), k: 0.6 + 0.4 * r.next(), soft: 0.018 });
      at += len + 0.015 + (r.next() < 0.2 ? 0.12 : 0.03 * r.next());
    }
    return out;
  },
  /** "Ha-ha-ha", running down. */
  laugh: (f, i) => {
    const r = createRng(i * 37 + 3), out = [], n = 3 + (i % 3);
    for (let k = 0, at = 0; k < n; k++) { const len = 0.075 + 0.06 * r.next(); out.push({ at, len, f: [f * (1.3 - k * 0.07 + 0.08 * r.next()), f * (1.12 - k * 0.07)], v: [['ah', 'eh', 'ah', 'ee', 'ah'][i]], on: 'h', k: (1 - k * 0.14) * (0.8 + 0.3 * r.next()), soft: 0.014 }); at += len + 0.035 + 0.045 * r.next(); }
    return out;
  },
  /** A new child: a hiccup of a giggle. */
  giggle: (f, i) => Array.from({ length: 4 }, (_, k) => ({ at: k * 0.105 + (k > 1 ? 0.06 : 0), len: 0.07, f: [430 + 14 * i + [0, 60, 30, 95][k], 470 + [0, 60, 30, 60][k]], v: ['ee', 'eh'], on: 'h', k: 0.75 + 0.08 * k, soft: 0.012 })),
  /** A new child looks up: "aoo?" */
  coo: (f, i) => [{ at: 0, len: 0.42, f: [360 + 12 * i, 390 + 12 * i, 520 + 16 * i], v: ['ah', 'oo', 'oo'], soft: 0.07 }],
  /** "Heeeave... ho!" */
  heave: (f) => [{ at: 0, len: 0.5, f: [f * 0.95, f * 1.05, f * 1.12], v: ['ee', 'eh'], on: 'h', soft: 0.06, k: 0.8 }, { at: 0.62, len: 0.26, f: [f * 1.35, f * 0.95], v: ['oh', 'oo'], on: 'h', soft: 0.02 }],
  /** On their knees: one low note, held, that opens and shuts. 110 Hz and its fifth, whoever sings. */
  chant: (f, i) => [{ at: 0, len: 2.1, f: [i % 2 ? 165 : 110], v: ['mm', 'oh', 'ah', 'oh', 'mm'], soft: 0.45 }],
  /** Not a person at all: a sheep. The shiver is in the pitch and the breath. */
  baa: (f) => [{ at: 0, len: 0.75, f: Array.from({ length: 15 }, (_, i) => (190 + f * 0.25) * (i % 2 ? 1.07 : 0.96) * (1 - i * 0.008)), v: ['mm', 'eh', 'eh', 'ah'], soft: 0.05 }],
  /** "Oh... well." */
  bye: (f, i) => [{ at: 0, len: 0.62 + 0.05 * i, f: [f * 1.02, f * 1.06, f * 0.96, f * 0.82], v: ['eh', 'oh', 'oh', 'mm'], on: 'h', soft: 0.07 }],
};
/** Villager `i` says `word`. */
export function person(word, i) {
  const p = PEOPLE[i % PEOPLE.length];
  const chant = word === 'chant', child = word === 'giggle' || word === 'coo';
  return speak(WORDS[word](p.f, i), { size: chant ? 0.98 : child ? 1.42 : p.size, breath: p.breath, rough: 0.012 + 0.004 * i, seed: i * 17 + word.length, vibrato: chant ? 0.3 : 0.6 });
}
export const PEOPLE_WORDS = Object.keys(WORDS);

/** The giant: a big soft chest. A clear low note with moving vowels, breath round it, and nothing that buzzes. */
const GIANT = {
  hum: (f) => [{ at: 0, len: 0.3, f: [f * 1.04, f * 1.08], v: ['mm', 'oh'], on: 'h', soft: 0.06 }, { at: 0.36, len: 0.46, f: [f * 1.1, f * 1.04, f * 0.92], v: ['oh', 'oh', 'mm'], soft: 0.07, k: 0.85 }],
  ask: (f) => [{ at: 0, len: 0.28, f: [f, f * 0.96], v: ['mm', 'mm'], soft: 0.07, k: 0.8 }, { at: 0.34, len: 0.42, f: [f * 1.05, f * 1.12, f * 1.27], v: ['oh', 'er'], on: 'h', soft: 0.05 }],
  sad: (f) => [{ at: 0, len: 0.55, f: [f * 1.45, f * 1.6, f * 1.35], v: ['oo', 'oh'], soft: 0.12 }, { at: 0.55, len: 0.8, f: [f * 1.3, f * 1.2, f * 0.85], v: ['oh', 'oo', 'mm'], soft: 0.12, k: 0.75 }],
  /** Content: "mmmh... hmm-mm". */
  purr: (f) => [{ at: 0, len: 0.72, f: [f * 1.05, f * 1.12, f * 0.98], v: ['mm', 'er', 'mm'], soft: 0.2 }, { at: 0.82, len: 0.24, f: [f * 1.1, f * 1.14], v: ['mm', 'mm'], on: 'h', soft: 0.06, k: 0.7 }, { at: 1.1, len: 0.45, f: [f * 1.22, f * 1.18, f * 1.02], v: ['mm', 'oh', 'mm'], soft: 0.07, k: 0.8 }],
  /** Air dragged in over a loose palate, slow enough to hear each flap. */
  snore: () => [{ at: 0, len: 1.05, f: [31, 36, 42], v: ['er', 'oh', 'er'], soft: 0.35 }],
};
export function* giant(word, i) {
  const f = 90 + 10 * i, snore = word === 'snore';
  const made = yield* speak(GIANT[word](f), { size: snore ? 0.85 : 0.76, breath: snore ? 0.5 : 0.2, rough: snore ? 0.16 : 0.03, seed: 90 + i, tail: 0.06, vibrato: 0.15 }), d = made.chans[0], r = createRng(300 + i);
  let a = 0, b = 0, low = 0, top = 0;
  for (let k = 0; k < d.length; k++) {
    const u = k / d.length, w = r.next() * 2 - 1;
    a += 0.09 * (w - a); b += 0.02 * (a - b);
    low += 0.34 * (d[k] - low);
    d[k] = low + (a - b) * 0.3 * Math.min(1, u * 5, (1 - u) * 4); // breath out of a deep chest
    top = Math.max(top, Math.abs(d[k]));
    if (k % (YIELD * 3) === 0) yield;
  }
  for (let k = 0; k < d.length; k++) d[k] *= 0.8 / top;
  return made;
}
export const GIANT_WORDS = Object.keys(GIANT);
