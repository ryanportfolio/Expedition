// Sound effects, synthesized from oscillators, seeded noise, filters and envelopes. No audio files.
// Mood: small wooden toys, earth and warm air. Wood knocks, stone thuds, low rumbles, soft whooshes;
// bright tones only for magic. Voices and blows come ready-made from the bank (src/audio/bank.js).
//
// SOUNDS[id] = { duration(intensity) -> s, play(ctx, dest, { intensity, seed, at }), wet }. `play`
// builds nodes starting at `at` (ctx.currentTime when left out), connects them into `dest` and stops
// every source by at + duration(intensity). intensity is in [0, 1] (throw speed, stroke strength,
// how much is in the hand). `seed` varies pitch, timing and colour a little, so no two hammer blows
// are the same. wet = the share sent to the room. At gain 1 every sound peaks under 1.0.
import { env, swell, osc, noise, filter, gain } from './synth.js';
import { createRng } from '../engine/rng.js';
import { bankOf } from './bank.js';
import { SPEAKERS } from './throats.js';
import { TAKES } from './matter.js';
import { BLOWN, HELD } from './breath.js';

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

const lists = {};
/** Every take of `name` in the bank. */
function takesOf(name) {
  return (lists[name] ??= Array.from({ length: TAKES[name] ?? (name.startsWith('giant') ? 2 : SPEAKERS) }, (_, i) => (TAKES[name] ? `${name}:${i}` : `${name}/${i}`)));
}

/** What every sound is made with. t = its start, v = its own slight pitch (about +-4%). */
export function kit(ctx, dest, t, seed, tones = null) {
  const r = createRng(seed * 7919 + 13);
  const s = {
    ctx, dest, t, r,
    v: 1 + (r.next() - 0.5) * 0.08,
    /** f moved to the nearest note that agrees with the music, when there is some. */
    hz(f) {
      if (!tones) return f;
      const m = Math.round(69 + 12 * Math.log2(f / 440)), d = [0, 1, -1, 2, -2, 3, -3].find((k) => tones.includes((((m + k) % 12) + 12) % 12)) ?? 0;
      return 440 * 2 ** ((m + d - 69) / 12);
    },
    /** A tone from f, gliding through `glide` = [[freq, at], ...]. */
    tone(type, f, { at = 0, a = 0.003, peak, end, hold = 0, glide = [], to = dest }) {
      return osc(ctx, env(ctx, to, t + at, { attack: a, peak, end, hold }), t + at, end, type, f, glide);
    },
    /** Noise through one filter: band = [type, freq, Q, sweep]. */
    hiss(band, { at = 0, a = 0.002, peak, end, hold = 0, kind = 'white', to = dest }) {
      const e = env(ctx, to, t + at, { attack: a, peak, end, hold });
      noise(ctx, filter(ctx, e, t + at, ...band), t + at, end, kind, r.next() * 1.9);
    },
    /** Noise that swells to its loudest at `rise`. */
    breath(band, { at = 0, rise, peak, end, kind = 'white' }) {
      const e = swell(ctx, dest, t + at, { rise, peak, end });
      noise(ctx, filter(ctx, e, t + at, ...band), t + at, end, kind, r.next() * 1.9);
    },
    /** One take of something from the bank: a material (`wood`, `leaves`) or `say:word`. */
    take(name, level = 1, at = 0, rate = 1) {
      const src = ctx.createBufferSource(), n = TAKES[name], i = r.int(n ?? (name.startsWith('giant') ? 2 : SPEAKERS));
      src.buffer = bankOf(ctx).oneOf(takesOf(name), n ? `${name}:${i}` : `${name}/${i}`);
      src.playbackRate.value = rate * s.v;
      src.connect(gain(ctx, dest, level));
      src.start(t + at);
    },
    /** A note of one of the band's instruments; `f` moves to the music like a bright tone. `len`: how long a held one lasts. */
    note(tone, f, level, at = 0, len = BLOWN.includes(tone) ? 0.5 : 1.5) {
      const midi = 69 + 12 * Math.log2(s.hz(f) / 440), src = ctx.createBufferSource(), { buffer, rate } = bankOf(ctx).note(tone, midi, r.next()), T0 = t + at;
      src.buffer = buffer;
      src.playbackRate.value = rate;
      if (BLOWN.includes(tone)) {
        src.loop = true; [src.loopStart, src.loopEnd] = HELD;
        src.connect(env(ctx, dest, T0, { attack: 0.015, peak: level, hold: len * 0.5, end: len }));
      } else {
        const g = gain(ctx, dest, level);
        g.gain.setValueAtTime(level, T0 + len * 0.55);
        g.gain.linearRampToValueAtTime(0, T0 + len);
        src.connect(g);
      }
      src.start(T0);
      src.stop(T0 + len);
    },
    /** A stretch of one of the island's own loops, swelling in and dying away; plain noise until it is built. */
    bed(id, level, rise, end, at = 0) {
      const bank = bankOf(ctx);
      if (!bank.has(id)) { s.breath(['bandpass', id === 'rain' ? 1900 : 420, 0.4], { at, rise, peak: level * 0.7, end }); return; }
      const src = ctx.createBufferSource();
      src.buffer = bank.get(id);
      src.connect(swell(ctx, dest, t + at, { rise, peak: level, end }));
      src.start(t + at, r.next() * (src.buffer.duration - end - 0.1));
      src.stop(t + at + end);
    },
    /** A wood knock round f Hz. */
    knock(f, level = 1, at = 0) { s.take('wood', 0.75 * level, at, 0.55 + f / 460); },
    /** A clear struck tone, like a small glass or metal bar. */
    ting(f, level, end, at = 0, a = 0.004) {
      f = s.hz(f);
      s.tone('sine', f, { at, a, peak: level, end });
      s.tone('sine', f * 2.01, { at, a, peak: level * 0.2, end: end * 0.6 });
    },
  };
  return s;
}

/** Several small people say `word`, a moment apart, each a little higher or lower. */
function crowd(s, word, n, spread, level) {
  for (let i = 0; i < n; i++) s.take(`say:${word}`, level * (0.55 + 0.6 * s.r.next()), i ? spread * ((i - 0.8 * s.r.next()) / n) : 0, 0.84 + 0.24 * s.r.next());
}
/** The colour of each miracle's orb: notes, and what it is made of. */
const ORB = {
  rain: [[523, 698], (s) => { for (let i = 0; i < 5; i++) s.take('drop', 0.36 - i * 0.05, 0.08 + i * 0.12 + 0.08 * s.r.next(), 0.6 + 0.6 * s.r.next()); }],
  fire: [[277, 330], (s) => { s.breath(['lowpass', 750, 0.6, [[350, 1.1]]], { rise: 0.18, peak: 0.9, end: 1.1, kind: 'brown' }); s.take('spit', 0.3, 0.1); }],
  heal: [[392, 494, 587, 880], (s) => s.tone('triangle', s.hz(196), { a: 0.3, peak: 0.14, end: 1.2 })],
  lightning: [[415, 622], (s) => { for (let i = 0; i < 6; i++) s.hiss(['highpass', 1800, 0.7], { at: 0.02 + i * 0.045 + 0.03 * s.r.next(), a: 0.001, peak: 0.34 - i * 0.045, end: 0.018 }); }],
  bounty: [[349, 440, 523], (s) => { for (let i = 0; i < 4; i++) { s.take('drop', 0.24 + 0.04 * i, 0.06 + i * 0.13, 0.4 + 0.1 * i); s.take('grain', 0.2, 0.08 + i * 0.13, 0.8 + 0.15 * i); } }],
  meteor: [[147, 175], (s) => { s.tone('sine', 58, { a: 0.15, peak: 0.45, end: 1.2 }); s.breath(['lowpass', 320, 0.6], { rise: 0.4, peak: 0.8, end: 1.2, kind: 'brown' }); }],
};
const heap = (o) => (o.kind === 'grain' || o.kind === 'ore' ? o.kind : 'wood');

const D = {
  // ---------------------------------------------------------------- the hand
  /** The hand passes over something it could take: a fingertip on wood. */
  hover: [0.08, (s) => { s.tone('sine', 620 * s.v, { a: 0.004, peak: 0.26, end: 0.07 }); s.hiss(['bandpass', 1800, 1.5], { a: 0.003, peak: 0.16, end: 0.03 }); }],
  /** Soft airy lift, with a small pop as the fingers close. */
  grab: [0.42, (s) => {
    s.hiss(['bandpass', 420, 1.3, [[1250 * s.v, 0.3]]], { a: 0.07, peak: 0.6, end: 0.38 });
    s.tone('sine', 190 * s.v, { a: 0.01, peak: 0.32, end: 0.2, glide: [[330 * s.v, 0.16]] });
  }],
  'grab-rock': [0.6, (s) => {
    s.hiss(['bandpass', 850, 0.8, [[1300, 0.2]]], { a: 0.04, peak: 0.42, end: 0.24 }); // it scrapes out of its bed
    s.take('ore', 0.4, 0.02, 0.5); s.take('ore', 0.22, 0.13, 0.62);
    s.tone('sine', 82 * s.v, { a: 0.03, peak: 0.45, end: 0.36, glide: [[104, 0.3]] });
    s.hiss(['lowpass', 520, 0.6], { a: 0.05, peak: 0.6, end: 0.4, kind: 'brown' });
  }],
  'grab-person': [0.5, (s) => { s.hiss(['bandpass', 500, 1.2, [[1200, 0.25]]], { a: 0.06, peak: 0.34, end: 0.34 }); s.take('say:oh', 0.62, 0.03, 1.05); }],
  /** A tree comes out: roots tear one after the other, earth falls, leaves shake. */
  uproot: [1.4, (s) => {
    s.take('tear', 0.9, 0, 0.9);
    s.tone('sine', 66 * s.v, { at: 0.2, a: 0.03, peak: 0.6, end: 0.35, glide: [[88, 0.25]] });
    s.hiss(['lowpass', 420, 0.6], { at: 0.22, a: 0.02, peak: 0.6, end: 0.4, kind: 'brown' });
    s.take('leaves', 0.21, 0.24, 1);
  }],
  /** An orb in the fingers: a warm chord that opens. */
  'orb-pick': [1.5, (s, k, o) => {
    const [notes, stuff] = ORB[o.kind] ?? ORB.heal;
    notes.forEach((f, i) => s.ting(f, 0.17 - i * 0.025, 1.2 - i * 0.1, i * 0.055, 0.02));
    stuff(s);
  }, 0.4],
  gather: [0.5, (s, k, o) => { const g = heap(o); if (g === 'wood') { s.take('wood', 0.55, 0, 0.7 + 0.25 * k); s.take('beam', 0.16, 0.004, 1.75 + 0.3 * k); } else s.take(g, 0.7, 0, 0.95 + 0.4 * k); }, 0.06],
  pour: [0.7, (s, k, o) => { const g = heap(o); if (g === 'grain') { s.take(g, 0.6, 0, 0.8); s.take(g, 0.45, 0.13, 0.9); } else for (let i = 0; i < 3; i++) { s.take(g, 0.55 - i * 0.12, i * 0.07 + 0.03 * s.r.next(), 0.62 + 0.3 * s.r.next()); if (g === 'wood' && i < 2) s.take('beam', 0.18, i * 0.08, 1.6 + 0.3 * s.r.next()); } }, 0.08],
  /** A load swung through the air. */
  swing: [0.45, (s, k) => s.breath(['bandpass', 380 + 260 * k, 1, [[820 + 300 * k, 0.17], [340, 0.42]]], { rise: 0.18, peak: 0.55 + 0.25 * k, end: 0.44 })],
  /** Let go at speed: longer, brighter and louder the faster. */
  release: [(k) => 0.3 + 0.45 * k, (s, k) => {
    const d = 0.3 + 0.45 * k;
    s.hiss(['bandpass', (1000 + 1100 * k) * s.v, 1, [[300, d]]], { a: d * 0.3, peak: 0.45 + 0.4 * k, end: d });
    s.hiss(['lowpass', 380, 0.7], { a: d * 0.35, peak: 0.35 * k, end: d, kind: 'brown' });
  }],
  /** Put down with care. */
  'set-down': [0.32, (s) => { s.hiss(['lowpass', 420, 0.5], { a: 0.016, peak: 0.8, end: 0.18, kind: 'brown' }); s.tone('sine', 108 * s.v, { a: 0.016, peak: 0.13, end: 0.12 }); s.hiss(['bandpass', 1000, 0.7], { at: 0.012, a: 0.02, peak: 0.24, end: 0.15 }); s.take('wood', 0.14, 0.008, 0.8); }],
  shake: [0.75, (s) => { let at = 0; for (let i = 0; i < 5; i++) { s.hiss(['bandpass', 620 + 620 * s.r.next(), 0.9], { at, a: 0.03 + 0.02 * s.r.next(), peak: 0.5 - i * 0.07, end: 0.12 + 0.06 * s.r.next() }); at += 0.055 + 0.13 * s.r.next(); } s.take('wood', 0.24, 0.12, 1.1); }],
  /** Go there: two soft whistled notes. */
  tether: [0.6, (s) => { for (const [at, g] of [[0, 587], [0.17, 784]]) { const f = s.hz(g); s.tone('sine', f * 0.97, { at, a: 0.025, peak: 0.24, end: 0.32, glide: [[f, 0.05]] }); s.hiss(['bandpass', f * 2, 2], { at, a: 0.02, peak: 0.14, end: 0.22 }); } }, 0.3],

  // ---------------------------------------------------------------- landings
  /** Ground thud: falling body plus a dull earthy impact; harder landings drop deeper. */
  landed: [0.5, (s, k) => {
    s.tone('sine', (78 + 34 * k) * s.v, { a: 0.006, peak: 0.42, end: 0.2 + 0.12 * k, glide: [[52, 0.16]] });
    s.hiss(['lowpass', 260 + 340 * k, 0.6], { a: 0.004, peak: 0.65, end: 0.15 + 0.05 * k, kind: 'brown' });
    s.hiss(['bandpass', 820, 0.6, [[520, 0.2]]], { at: 0.01, a: 0.015, peak: 0.26, end: 0.24 }); // and slides a little
  }, 0.12],
  /** A boulder: a blow in the chest, then the bits it threw up. */
  'landed-rock': [1.6, (s, k) => {
    s.tone('sine', (76 + 22 * k) * s.v, { a: 0.004, peak: 0.6 + 0.12 * k, end: 0.26 + 0.2 * k, glide: [[42, 0.16]] });
    s.hiss(['lowpass', 260 + 260 * k, 0.6], { a: 0.003, peak: 0.7, end: 0.16 + 0.12 * k, kind: 'brown' });
    s.take('ore', 0.3 + 0.15 * k, 0, 0.42);
    s.take('rubble', 0.12 + 0.24 * k, 0.05, 0.9);
  }, 0.16],
  'landed-tree': [1.4, (s, k) => {
    s.tone('sine', 74 * s.v, { a: 0.008, peak: 0.5, end: 0.32, glide: [[46, 0.2]] });
    s.hiss(['lowpass', 380, 0.6], { a: 0.006, peak: 0.6, end: 0.2, kind: 'brown' });
    s.take('beam', 0.45, 0, 1.15);
    for (const [at, l] of [[0.03, 0.5], [0.11, 0.36], [0.2, 0.26], [0.33, 0.16]]) s.take('wood', l, at + 0.02 * s.r.next(), 1.15 + 0.5 * s.r.next()); // branches snapping
    s.take('leaves', 0.12 + 0.08 * k, 0.02, 0.95);
  }, 0.12],
  'landed-pile': [0.95, (s, k, o) => {
    const g = heap(o);
    s.hiss(['lowpass', 340, 0.6], { a: 0.008, peak: 0.7, end: 0.17, kind: 'brown' });
    if (g === 'grain') { s.take(g, 0.6, 0.005, 0.8); s.take(g, 0.3, 0.12, 0.95); } else for (let i = 0; i < 5; i++) s.take(g, 0.7 - i * 0.12, i * 0.075 + (i ? 0.05 * s.r.next() : 0), 0.66 + 0.4 * s.r.next());
  }, 0.08],
  'landed-person': [0.45, (s, k) => {
    s.hiss(['lowpass', 520, 0.7], { a: 0.004, peak: 0.65, end: 0.15, kind: 'brown' });
    s.tone('sine', 120 * s.v, { a: 0.006, peak: 0.24, end: 0.13, glide: [[84, 0.1]] });
    if (k > 0.2) s.take('say:oof', 0.6, 0.03, 1.02);
  }],
  /** Water: a plop, a wash of spray, bubbles coming up. */
  splash: [1.6, (s, k) => { s.take('water', 0.7 + 0.25 * k, 0, 1.12 - 0.28 * k); s.tone('sine', 92, { a: 0.012, peak: 0.25 * k, end: 0.25, glide: [[55, 0.2]] }); }, 0.12],
  /** The last fibres go, it leans with a creak, and comes down. */
  'tree-felled': [2.2, (s) => {
    s.take('creak', 0.5, 0, 0.95);
    s.take('leaves', 0.12, 0.45, 0.9);
    s.tone('sine', 72, { at: 0.86, a: 0.008, peak: 0.55, end: 0.36, glide: [[44, 0.22]] });
    s.hiss(['lowpass', 380, 0.6], { at: 0.86, a: 0.006, peak: 0.65, end: 0.24, kind: 'brown' });
    s.knock(140, 0.8, 0.865); s.knock(110, 0.5, 1.0);
    s.take('leaves', 0.28, 0.87, 0.92);
  }, 0.16],

  // ---------------------------------------------------------------- miracles
  /** Rain: a cool chord, then the sky opens softly. */
  'miracle-rain': [3.0, (s) => {
    [523, 392].forEach((f, i) => s.ting(f, 0.12, 1.4, i * 0.16, 0.02));
    s.bed('rain', 0.75, 1.1, 2.9);
    s.breath(['bandpass', 240, 0.5], { rise: 0.7, peak: 0.4, end: 2.2, kind: 'brown' });
  }, 0.25],
  /** Fire: a breath in, a whoomp, a roar with separate cracks. */
  'miracle-fire': [2.4, (s) => {
    s.breath(['bandpass', 300, 0.8, [[800, 0.14]]], { rise: 0.14, peak: 0.35, end: 0.24 });
    s.tone('sine', 92, { at: 0.12, a: 0.03, peak: 0.34, end: 0.5, glide: [[48, 0.4]] });
    s.hiss(['lowpass', 900, 0.6, [[320, 0.7]]], { at: 0.12, a: 0.08, peak: 0.42, end: 1.2, kind: 'brown' });
    s.bed('fire', 0.95, 0.3, 2.2, 0.15);
    for (let i = 0; i < 5; i++) s.take('spit', 0.5 - i * 0.07, 0.25 + i * 0.29, 0.85 + 0.35 * s.r.next());
  }, 0.2],
  /** Heal: a chord that climbs and hangs, over warm breath. */
  'miracle-heal': [2.6, (s) => {
    [392, 523, 659, 784, 1046].forEach((f, i) => s.ting(f, 0.17 - i * 0.022, 2.4 - i * 0.26, i * 0.085, 0.012));
    s.tone('triangle', s.hz(196), { a: 0.3, peak: 0.12, end: 2.2, hold: 0.4 });
    s.breath(['bandpass', 800, 0.8, [[2100, 0.9]]], { rise: 0.7, peak: 0.16, end: 1.9 });
  }, 0.55],
  /** Lightning: the crack, its echo off the hills, a long roll. */
  'miracle-lightning': [3.0, (s) => {
    for (const [at, p] of [[0, 0.55], [0.017, 0.4], [0.028, 0.5], [0.07, 0.3], [0.085, 0.42], [0.15, 0.24], [0.21, 0.3], [0.225, 0.14]]) s.hiss(['highpass', 1100, 0.5], { at, a: 0.0006, peak: p, end: 0.03 }); // the snap: air tearing in steps
    s.hiss(['bandpass', 1300, 0.5, [[420, 0.25]]], { a: 0.001, peak: 0.5, end: 0.24 });
    s.tone('sine', 140, { a: 0.001, peak: 0.45, end: 0.4, glide: [[38, 0.25]] });
    s.breath(['lowpass', 340, 0.6, [[90, 2.6]]], { at: 0.08, rise: 0.25, peak: 0.8, end: 2.8, kind: 'brown' });
    for (const [at, p] of [[0.62, 0.45], [1.15, 0.32], [1.6, 0.2]]) s.breath(['lowpass', 210, 0.7], { at: at + 0.1 * s.r.next(), rise: 0.12, peak: p, end: 0.8, kind: 'brown' });
  }, 0.3],
  /** Bounty: things springing out of the ground, each a note higher, and the rustle of a good harvest. */
  'miracle-bounty': [2.4, (s) => {
    s.take('leaves', 0.31, 0, 0.75); s.take('leaves', 0.25, 0.5, 1.1);
    for (let i = 0; i < 5; i++) s.take('drop', 0.4 - i * 0.03, 0.08 + i * 0.13, 0.35 + i * 0.09); // shoots popping out of the ground
    [294, 392, 494, 587].map(s.hz).forEach((f, i) => { s.tone('triangle', f, { at: 0.35 + i * 0.13, a: 0.03, peak: 0.17, end: 1.5 - i * 0.15 }); s.tone('sine', f * 2, { at: 0.35 + i * 0.13, a: 0.01, peak: 0.05, end: 0.9 }); });
    s.tone('sine', 98, { at: 0.1, a: 0.2, peak: 0.3, end: 1.4 });
  }, 0.4],
  /** Meteor: a howl that falls, the blow, the ground answering. */
  'miracle-meteor': [3.0, (s) => {
    s.breath(['bandpass', 1500, 1.2, [[300, 0.75]]], { rise: 0.66, peak: 0.6, end: 0.86 });
    s.tone('sine', 420, { a: 0.35, peak: 0.12, end: 0.8, glide: [[95, 0.75]] });
    s.tone('sine', 120, { at: 0.72, a: 0.002, peak: 0.72, end: 1.2, glide: [[30, 0.6]] });
    s.hiss(['lowpass', 1700, 0.6, [[140, 1.6]]], { at: 0.72, a: 0.002, peak: 0.85, end: 2.2, kind: 'brown' });
    s.hiss(['bandpass', 1000, 0.6], { at: 0.72, a: 0.001, peak: 0.4, end: 0.16 });
    s.take('rubble', 0.6, 0.95, 0.75);
  }, 0.4],
  /** Not enough worship: a puff that deflates. */
  'miracle-fizzle': [0.75, (s) => {
    s.hiss(['bandpass', 900, 1, [[220, 0.5]]], { a: 0.02, peak: 0.6, end: 0.55 });
    s.tone('triangle', 330, { a: 0.02, peak: 0.16, end: 0.25, glide: [[262, 0.2]] });
    s.tone('triangle', 247, { at: 0.2, a: 0.02, peak: 0.18, end: 0.5, glide: [[165, 0.45]] });
  }, 0.15],

  // ---------------------------------------------------------------- buildings and work
  'building-placed': [0.5, (s) => { s.hiss(['bandpass', 1500, 0.8], { a: 0.02, peak: 0.2, end: 0.1 }); s.knock(215, 1, 0.04); s.knock(172, 0.85, 0.17); }, 0.12],
  /** Done: three knocks of the last peg, then four notes on wooden bars and a little bell. */
  'building-complete': [2.0, (s) => {
    s.knock(260, 0.6); s.knock(260, 0.7, 0.12);
    [[0.26, 392], [0.38, 494], [0.5, 587], [0.68, 784]].forEach(([at, g], i) => {
      const f = s.hz(g);
      s.tone('sine', f, { at, a: 0.003, peak: 0.27, end: i === 3 ? 1.1 : 0.5 }); s.tone('sine', f * 3.9, { at, a: 0.001, peak: 0.04, end: 0.09 }); s.tone('triangle', f / 2, { at, a: 0.008, peak: 0.11, end: i === 3 ? 0.9 : 0.4 });
    });
    s.ting(1568, 0.05, 1.2, 0.7);
  }, 0.35],
  /** A dull collapse, sliding rubble and falling beams. */
  'building-destroyed': [1.8, (s) => {
    s.tone('sine', 82, { a: 0.004, peak: 0.5, end: 0.7, glide: [[36, 0.4]] });
    s.hiss(['lowpass', 700, 0.7, [[170, 1.3]]], { a: 0.03, peak: 0.5, hold: 0.2, end: 1.5, kind: 'brown' });
    s.take('tear', 0.6, 0, 0.8); s.take('rubble', 0.75, 0.08, 0.85);
    [[0.05, 170], [0.17, 128], [0.31, 200], [0.46, 104], [0.7, 145], [0.95, 98]].forEach(([at, f], i) => s.knock(f, 0.7 - i * 0.09, at + 0.03 * s.r.next()));
  }, 0.25],
  /** Nothing left: a pick on hollow stone. */
  'mine-empty': [1.4, (s) => { s.take('pick', 0.7); s.take('ore', 0.25, 0.35, 0.8); s.take('ore', 0.14, 0.62, 0.95); s.hiss(['bandpass', 300, 0.9], { at: 0.05, a: 0.05, peak: 0.34, end: 1.1 }); }, 0.75],
  chop: [0.55, (s) => { s.take('chop', 0.8); s.take('wood', 0.3, 0.004, 0.62); s.take('tear', 0.2, 0.02, 1.7); }, 0.14],
  hammer: [0.3, (s) => s.take('hammer', 0.55 + 0.35 * s.r.next(), 0, 0.84 + 0.3 * s.r.next()), 0.12],
  pick: [0.5, (s) => s.take('pick', 0.8), 0.2],

  // ---------------------------------------------------------------- small people
  /** Thrown: a long wail that gets smaller. */
  'voice-wail': [1.25, (s) => s.take('say:wail', 0.62, 0, 1.08), 0.25],
  /** Hurray: everyone starts a moment apart and swings up. */
  'voice-cheer': [1.9, (s) => {
    crowd(s, 'hey', 5, 0.8, 0.34);
    s.take('say:laugh', 0.2, 0.7 + 0.2 * s.r.next(), 0.94);
    for (let i = 0; i < 3; i++) { const beat = 0.21 + 0.04 * s.r.next(), from = 0.35 + 0.1 * i; for (let k = 0; k < 5; k++) s.take('clap', 0.13 * (1 - k * 0.14), from + k * beat + 0.02 * s.r.next(), 0.75 + 0.2 * s.r.next()); }
  }, 0.08],
  /** Ooooh: soft, together, up and slowly down. */
  'voice-awe': [1.5, (s) => crowd(s, 'ooh', 4, 0.85, 0.4), 0.05],
  /** Short frightened cries, no two together. */
  'voice-fear': [1.6, (s) => {
    crowd(s, 'eek', 4, 0.7, 0.34);
    for (let i = 0; i < 12; i++) s.hiss(['lowpass', 520 + 200 * s.r.next(), 0.6], { at: 0.25 + i * 0.09 + 0.05 * s.r.next(), a: 0.005, peak: 0.6 * (1 - i / 14), end: 0.06, kind: 'brown' }); // and feet
  }, 0.06],
  /** Thank you: two happy syllables. */
  'voice-thanks': [0.6, (s) => s.take('say:thanks', 0.6, 0, 1.04), 0.12],
  /** Bundles on backs: a low farewell and feet on the road. */
  'voice-leave': [2.6, (s) => {
    s.take('say:chat', 0.34, 0, 0.92); s.take('say:bye', 0.36, 0.95, 0.95);
    for (let i = 0; i < 9; i++) s.hiss(['lowpass', 460 + 200 * s.r.next(), 0.6], { at: 0.6 + i * 0.2 + 0.05 * s.r.next(), a: 0.008, peak: 0.6 * (1 - i / 12), end: 0.09, kind: 'brown' });
  }, 0.08],
  /** The town asks for something: two notes on wooden bars, the second left open. */
  want: [1.0, (s) => { for (const [at, g] of [[0, 440], [0.18, 587]]) { const f = s.hz(g); s.tone('sine', f, { at, a: 0.003, peak: 0.34, end: 0.7 }); s.tone('sine', f * 3.9, { at, a: 0.001, peak: 0.05, end: 0.08 }); } }, 0.35],
  /** Someone died: one muted low note that sags as it fades. */
  /** A scroll appears: two soft bells, the second higher. */
  'tale-open': [1.5, (s) => { s.ting(587, 0.24, 1.2); s.ting(880, 0.26, 1.2, 0.17); }, 0.3],
  /** A tale ends: a skipping rise, or (k = 0) three plucks that fall over. */
  'tale-done': [1.9, (s, k) => {
    if (k >= 0.5) [[392, 0], [494, 0.11], [587, 0.22], [784, 0.36], [988, 0.36]].forEach(([f, at]) => s.ting(f, 0.2, at < 0.3 ? 0.5 : 1.4, at));
    else [[311, 0, 0.4], [262, 0.2, 0.45], [185, 0.42, 1.2]].forEach(([f, at, end]) => s.tone('triangle', f, { at, a: 0.008, peak: 0.24, end, glide: [[f * 0.94, end]] }));
  }, 0.25],
  /** A goose says what it thinks: a nasal honk that cracks upward. */
  'tale-honk': [0.5, (s) => {
    for (const [at, f, end] of [[0, 330, 0.16], [0.17, 390, 0.24]]) {
      const nose = filter(s.ctx, env(s.ctx, s.dest, s.t + at, { attack: 0.012, peak: 0.5, end }), s.t + at, 'bandpass', 1050, 3.5);
      osc(s.ctx, nose, s.t + at, end, 'sawtooth', f * s.v, [[f * 1.25, 0.05], [f * 0.9, end]]);
    }
  }, 0.12],
  /** Stone on stone: a short hard clack with a dull foot. */
  'tale-pin': [0.7, (s) => { s.take('ore', 0.34, 0, 0.6); s.tone('triangle', 520 * s.v, { a: 0.001, peak: 0.2, end: 0.045, glide: [[430, 0.03]] }); s.tone('sine', 150, { a: 0.002, peak: 0.3, end: 0.2, glide: [[95, 0.15]] }); }, 0.15],

  'villager-died': [2.6, (s) => {
    for (const [f, p] of [[73, 0.3], [147, 0.26], [175, 0.2], [220, 0.16]]) s.tone('triangle', f, { a: 0.18, peak: p, end: 2.4, hold: 0.2 });
    s.hiss(['bandpass', 600, 0.7, [[320, 1.1]]], { a: 0.3, peak: 0.2, end: 1.3 });
    [[0.35, 880], [0.85, 698], [1.4, 587]].forEach(([at, f], i) => s.ting(f, 0.075 - 0.012 * i, 1.1, at, 0.01)); // a small bell, going down
  }, 0.5],
  /** The other village is ours: a wide warm chord under everyone's cheer. */
  'village-converted': [2.9, (s) => {
    const chord = filter(s.ctx, swell(s.ctx, s.dest, s.t, { rise: 0.8, peak: 0.36, end: 2.8 }), s.t, 'lowpass', 500, 0.7, [[1900, 1], [800, 2.6]]);
    for (const [f, det] of [[147, -4], [220, 4], [294, 0], [370, -3], [440, 3]]) osc(s.ctx, gain(s.ctx, chord, 0.22), s.t, 2.8, 'sawtooth', f).detune.setValueAtTime(det, s.t);
    crowd(s, 'hey', 8, 1.5, 0.24);
  }, 0.4],

  /** Won over by fear: they go down on their knees, and a horn that does not rejoice. */
  'village-cowed': [3.0, (s) => {
    for (const [f, p] of [[73.4, 0.3], [110, 0.2], [146.8, 0.1]]) { const e = filter(s.ctx, env(s.ctx, s.dest, s.t, { attack: 0.5, peak: p, end: 2.9, hold: 0.9 }), s.t, 'lowpass', 260, 0.6, [[620, 1], [240, 2.7]]); osc(s.ctx, e, s.t, 2.9, 'sawtooth', f); }
    crowd(s, 'bye', 4, 1.2, 0.2);
    s.hiss(['lowpass', 300, 0.6], { at: 0.5, a: 0.02, peak: 0.6, end: 0.5, kind: 'brown' });
  }, 0.4],
  /** Rising ticks as hearts reach the bar (k = how many, of 16); dull ones for skulls. */
  'belief-hearts': [2.3, (s, k) => { const n = Math.round(4 + 12 * k); for (let i = 0; i < n; i++) s.ting(523 * 2 ** ([0, 2, 4, 7, 9][i % 5] / 12 + (i >= 10 ? 1 : i >= 5 ? 0.5 : 0) * (i >= 10 ? 1 : 0) + (i >= 5 && i < 10 ? 1 / 12 : 0)), 0.13 + 0.004 * i, 0.4, i * 0.07, 0.004); }, 0.25],
  'belief-skulls': [2.0, (s, k) => { const n = Math.round(4 + 12 * k); for (let i = 0; i < n; i++) s.knock(150 + 70 * s.r.next() - 3 * i, 0.3 + 0.3 * s.r.next(), i * 0.07 + 0.035 * s.r.next()); s.tone('sine', 78, { a: 0.1, peak: 0.24, end: 0.5 + n * 0.08 }); s.tone('triangle', 185, { a: 0.15, peak: 0.16, end: 0.5 + n * 0.08, glide: [[98, 0.45 + n * 0.08]] }); }, 0.25],

  // ---------------------------------------------------------------- families
  /** A goose on its way with a bundle: wings come nearer, two honks, wings again. */
  'child-coming': [3.0, (s) => {
    let at = 0;
    for (let i = 0; i < 9; i++) { s.take('flap', 0.24 * Math.sin((Math.PI * (i + 1)) / 10) ** 0.8, at, 0.85 + 0.2 * s.r.next()); at += 0.36 - 0.032 * i + (i > 5 ? 0.06 * (i - 5) : 0) + 0.03 * s.r.next(); } // quicker as it comes in, then it glides
    [523, 659, 784].forEach((f, i) => s.ting(f, 0.1, 1.1, 0.25 + i * 0.32, 0.02));
    for (const [t0, f, end] of [[1.15, 300, 0.16], [1.36, 345, 0.26]]) for (const [g, q, k] of [[780, 2.4, 0.34], [1350, 3, 0.1]]) osc(s.ctx, filter(s.ctx, env(s.ctx, s.dest, s.t + t0, { attack: 0.022, peak: k, end }), s.t + t0, 'bandpass', g, q), s.t + t0, end, 'sawtooth', f * s.v, [[f * 1.14, 0.06], [f * 0.93, end]]);
  }, 0.3],
  /** The bundle laughs. */
  'child-born': [1.9, (s) => { s.take('say:coo', 0.6, 0.02, 1.02); s.take('say:giggle', 0.34, 0.62, 1.05); [587, 784, 988].forEach((f, i) => s.ting(f, 0.08, 1.1, 0.3 + i * 0.14, 0.02)); }, 0.25],
  'child-grown': [0.9, (s) => s.take('say:hey', 0.5, 0, 0.98), 0.12],
  /** A bucket of water on a fire. */
  bucket: [1.5, (s) => { s.take('water', 0.55, 0, 1.25); s.hiss(['bandpass', 2600, 0.5], { at: 0.14, a: 0.05, peak: 0.24, end: 0.8 }); }, 0.1],

  // ---------------------------------------------------------------- the feast
  firework: [2.4, (s) => { s.take('burst', 0.8, 0, 0.85 + 0.3 * s.r.next()); if (s.r.next() < 0.6) s.take('sparks', 0.12 + 0.12 * s.r.next(), 0.24, 0.8 + 0.4 * s.r.next()); }, 0.6],
  /** Everybody has found a place: a shout, and here we go. */
  feast: [2.1, (s) => {
    [0.84, 1.1, 0.95, 1.2, 0.78].forEach((rate, i) => s.take('say:hey', 0.4 - 0.04 * i, i * 0.2 + 0.05 * s.r.next() * (i > 0), rate));
    s.take('say:laugh', 0.24, 1.05, 1);
    for (let i = 0; i < 6; i++) s.take('clap', 0.1 + 0.08 * s.r.next(), 0.9 * Math.floor(i / 3) + 0.035 * i, 0.7 + 0.4 * s.r.next());
  }, 0.16],
  /** Laughter and shouts out of a dancing crowd. */
  revel: [2.2, (s) => { s.take('say:laugh', 0.36, 0, 0.94 + 0.12 * s.r.next()); s.take('say:hey', 0.24, 0.42 + 0.12 * s.r.next(), 0.88 + 0.2 * s.r.next()); s.take('say:laugh', 0.24, 0.85 + 0.25 * s.r.next(), 1.05); s.take('wood', 0.18, 0.3, 1.2); }, 0.14],
  /** Low voices of people who dare not look up. */
  'voice-chant': [3.0, (s) => { const f = s.hz(110) / 110; for (let i = 0; i < 4; i++) s.take('say:chant', 0.34, 0.14 * i, f / s.v); }, 0.4],

  // ---------------------------------------------------------------- the ship
  /** The keel: a great timber let down, and hammers. */
  'ship-begin': [2.4, (s) => { s.take('beam', 0.9, 0, 0.8); s.take('say:heave', 0.3, 0.5, 0.95); s.take('beam', 0.55, 1.3, 1); for (const at of [1.6, 1.82, 2.04]) s.take('hammer', 0.5, at); }, 0.2],
  /** Another part stands. */
  'ship-stage': [2.7, (s) => { crowd(s, 'heave', 3, 0.12, 0.34); s.take('strain', 0.6, 0.05, 0.9); s.take('strain', 0.45, 0.45, 1.1); s.take('beam', 0.8, 0.78, 0.9); for (const at of [1.3, 1.5, 1.7, 1.9]) s.take('hammer', 0.45, at + 0.03 * s.r.next()); }, 0.2],
  /** Down the slip: it groans, it slides, it is afloat. */
  'ship-ready': [3.0, (s) => {
    s.take('strain', 0.22, 0, 1.15); s.take('beam', 0.3, 0.1, 1.1);
    s.breath(['lowpass', 420, 0.6, [[900, 0.9]]], { rise: 0.85, peak: 0.36, end: 1.15, kind: 'brown' });
    s.breath(['lowpass', 900, 0.5, [[300, 1.5]]], { at: 0.85, rise: 0.4, peak: 0.26, end: 1.7, kind: 'brown' }); s.take('water', 0.24, 1.0, 0.72);
    for (let i = 0; i < 6; i++) s.take('say:hey', 0.34, 1.25 + i * 0.13 + 0.08 * s.r.next(), 1.02 + 0.2 * s.r.next());
  }, 0.25],
  /** Ready and waiting: a ship's bell, two strokes. */
  'ship-bell': [2.6, (s) => { // bronze on a rope, struck twice
    for (const [at, l] of [[0, 1], [0.34, 0.7]]) {
      const f = s.hz(440);
      for (const [m, k, e] of [[0.5, 0.1, 2.1], [1, 0.17, 1.9], [1.19, 0.08, 1.3], [1.5, 0.05, 1.0], [2.01, 0.07, 0.8], [2.74, 0.04, 0.4]]) s.tone('sine', f * m, { at, a: 0.004, peak: k * l, end: e });
      s.take('wood', 0.16 * l, at, 1.1);
    }
  }, 0.4],
  /** All aboard. */
  'ship-call': [2.9, (s) => { // somebody blows a horn: two long notes, breath and all
    for (const [at, g, len] of [[0, 147, 0.85], [0.95, 220, 1.7]]) {
      const f = s.hz(g), e = filter(s.ctx, env(s.ctx, s.dest, s.t + at, { attack: 0.09, peak: 0.34, end: len, hold: len * 0.45 }), s.t + at, 'lowpass', 320, 0.8, [[950, 0.25], [420, len]]);
      for (const c of [-5, 4]) osc(s.ctx, e, s.t + at, len, 'sawtooth', f * 0.97, [[f, 0.09]]).detune.setValueAtTime(c, s.t + at);
      s.hiss(['bandpass', f * 4, 0.8], { at, a: 0.05, peak: 0.12, end: len * 0.8 });
    }
  }, 0.45],
  /** Feet on the deck. */
  aboard: [1.0, (s) => { let at = 0; for (let i = 0; i < 4; i++) { s.take('beam', 0.4 - 0.07 * i, at, 1.15 + 0.3 * s.r.next()); s.hiss(['lowpass', 380, 0.6], { at, a: 0.008, peak: 0.55 - 0.1 * i, end: 0.1, kind: 'brown' }); at += 0.17 + 0.05 * s.r.next(); } }, 0.16],
  /** Ropes off, canvas out, and the water takes hold of it. */
  'ship-sail': [3.0, (s) => {
    s.take('strain', 0.35, 0, 1.1); s.take('sail', 0.9, 0.35, 0.95); s.take('strain', 0.4, 1.35, 0.8);
    s.breath(['bandpass', 520, 0.5, [[900, 1.6]]], { at: 0.9, rise: 1, peak: 0.34, end: 2.0 });
    s.breath(['lowpass', 300, 0.6], { at: 0.9, rise: 0.8, peak: 0.6, end: 2.0, kind: 'brown' });
  }, 0.2],
  /** Out of the haze: land. */
  'island-reached': [2.8, (s) => { [294, 440, 587, 740, 880].forEach((f, i) => s.ting(f, 0.15 - i * 0.012, 2.3 - i * 0.2, i * 0.15, 0.03)); s.breath(['bandpass', 700, 0.5], { rise: 0.9, peak: 0.24, end: 2.6 }); }, 0.55],
  'landed-ashore': [2.8, (s) => {
    s.breath(['bandpass', 620, 0.5, [[380, 1.8]]], { rise: 0.45, peak: 0.4, end: 2.0 }); // the last wave
    s.take('beam', 0.5, 0.1, 0.9);
    for (let i = 0; i < 9; i++) s.hiss(['bandpass', 900 + 500 * s.r.next(), 0.8], { at: 0.5 + i * 0.2 + 0.07 * s.r.next(), a: 0.02, peak: 0.24 - 0.012 * i, end: 0.11 }); // feet in wet sand
    for (let i = 0; i < 4; i++) s.take(i === 2 ? 'say:laugh' : 'say:hey', 0.24, 0.7 + i * 0.22 + 0.1 * s.r.next(), 0.84 + 0.26 * s.r.next());
  }, 0.16],
  /** The giant drops from the deck, or onto it. */
  'giant-lands': [1.85, (s) => { s.tone('sine', 62, { a: 0.008, peak: 0.7, end: 0.5, glide: [[38, 0.3]] }); s.hiss(['lowpass', 260, 0.6], { a: 0.008, peak: 0.8, end: 0.35, kind: 'brown' }); s.take('beam', 0.5, 0.01, 0.75); s.take('strain', 0.3, 0.22, 0.75); }, 0.16],

  // ---------------------------------------------------------------- what an island does by itself
  /** A blizzard is on its way: the air draws breath and howls. */
  blizzard: [3.0, (s) => { s.breath(['bandpass', 300, 2.5, [[620, 1.4], [420, 2.9]]], { rise: 1.5, peak: 0.75, end: 2.95 }); s.breath(['bandpass', 520, 6, [[940, 1.5], [600, 2.9]]], { rise: 1.6, peak: 0.45, end: 2.9 }); s.breath(['lowpass', 240, 0.6], { rise: 1.2, peak: 0.6, end: 2.9, kind: 'brown' }); }, 0.35],
  /** A hot wind: a dry breath with sand in it. */
  dryWind: [3.0, (s) => { s.breath(['bandpass', 240, 0.8, [[420, 1.5], [280, 2.9]]], { rise: 1.4, peak: 0.6, end: 2.95 }); s.breath(['bandpass', 640, 14, [[1010, 1.0], [820, 1.7], [1120, 2.2], [600, 2.95]]], { at: 0.1, rise: 1.5, peak: 0.95, end: 2.8 }); for (let i = 0; i < 13; i++) s.take(i % 3 ? 'ore' : 'wood', 0.05 + 0.13 * s.r.next(), 0.7 + i * 0.12 + 0.1 * s.r.next(), 1.25 + 0.5 * s.r.next()); }, 0.3],
  /** The mountain clears its throat. */
  'volcano-warn': [3.0, (s) => { s.breath(['lowpass', 110, 0.7], { rise: 1.2, peak: 1.1, end: 2.95, kind: 'brown' }); s.tone('sine', 41, { a: 0.9, peak: 0.45, end: 2.9, hold: 0.6 }); for (let i = 0; i < 6; i++) s.take('rubble', 0.14 + 0.05 * i * (i < 4), 0.35 * i, 1.1 + 0.3 * s.r.next()); }, 0.25],
  /** And speaks. */
  'volcano-roar': [3.0, (s) => {
    s.take('burst', 0.7, 0, 0.42); s.tone('sine', 96, { a: 0.004, peak: 0.6, end: 1.4, glide: [[29, 0.8]] });
    s.breath(['lowpass', 700, 0.6, [[190, 2.7]]], { rise: 0.12, peak: 0.95, end: 2.95, kind: 'brown' });
    s.breath(['bandpass', 520, 0.5, [[260, 2.4]]], { at: 0.05, rise: 0.25, peak: 0.24, end: 2.4 });
  }, 0.4],
  /** A glowing rock comes down. */
  'lava-bomb': [2.3, (s) => {
    s.tone('sine', 98 * s.v, { a: 0.003, peak: 0.7, end: 0.6, glide: [[36, 0.35]] });
    s.hiss(['lowpass', 520, 0.6, [[170, 0.6]]], { a: 0.003, peak: 0.8, end: 0.7, kind: 'brown' });
    s.take('rubble', 0.4, 0.04, 0.85); s.hiss(['bandpass', 2700, 0.6], { at: 0.12, a: 0.08, peak: 0.16, end: 1.6 });
  }, 0.25],
  'storm-over': [2.4, (s) => { [392, 587].forEach((f, i) => s.ting(f, 0.12, 1.8, 0.2 + i * 0.3, 0.04)); s.breath(['bandpass', 420, 0.8, [[240, 2]]], { rise: 0.2, peak: 0.24, end: 2.1 }); }, 0.5],
  /** A temple comes down: it cracks, it hangs, it goes. */
  'temple-falls': [3.0, (s) => {
    s.take('tear', 0.7, 0, 0.7); s.take('collapse', 0.95, 0.28, 0.92);
    s.tone('sine', 74, { at: 0.34, a: 0.01, peak: 0.6, end: 1.5, glide: [[31, 0.9]] });
    s.tone('triangle', 220, { at: 0.5, a: 0.004, peak: 0.14, end: 2.2, glide: [[207, 2]] }); // its bell, once
  }, 0.4],
  /** The first rain in a crater: it stays. */
  pond: [2.0, (s) => { for (let i = 0; i < 6; i++) s.take('drop', 0.42 - i * 0.05, i * 0.19 + 0.08 * s.r.next(), 0.38 + 0.06 * i); s.take('water', 0.2, 0.05, 0.8); }, 0.35],
  /** The giant has grown: a stretch, a deep happy hum. */
  'giant-grow': [2.8, (s) => { s.tone('sine', 98, { a: 0.06, peak: 0.2, end: 1.2 }); s.take('strain', 0.22, 0, 0.6); s.take('giant:ask', 0.75, 0.35, 0.82); [196, 247, 294, 392].forEach((f, i) => { const g = s.hz(f); s.tone('triangle', g, { at: 0.8 + i * 0.16, a: 0.05, peak: 0.13, end: 1.7 - i * 0.12 }); }); }, 0.4],
  // ---------------------------------------------------------------- what the neighbours need (src/village/needs.js)
  /** Somebody over there is in trouble: two soft notes that ask. Low ones for the moment a scare would count. */
  'need-open': [2.0, (s, k) => {
    if (k) { s.note('thumb', 392, 0.3, 0); s.note('thumb', 523, 0.24, 0.26); return; }
    [[0, 311], [0.2, 294], [0.4, 208]].forEach(([at, f]) => { s.note('lute', f, 0.55, at, 0.9); s.note('slats', f, 0.3, at, 0.7); });
  }, 0.35],
  /** Just what they needed: a harp runs up, the tune lands, and somebody says thank you. */
  'need-met': [3.0, (s) => {
    [262, 330, 392, 523, 659, 784].forEach((f, i) => s.note('harp', f, 0.3 + 0.03 * i, i * 0.075, 2));
    s.note('thumb', 1046, 0.32, 0.52); s.note('thumb', 784, 0.2, 0.53); s.note('glass', 1318, 0.12, 0.72, 2.2);
    s.note('flute', 523, 0.13, 0.5, 1.5); s.note('flute', 659, 0.1, 0.52, 1.5);
    s.take('say:thanks', 0.3, 0.85, 1.02);
  }, 0.5],
  /** The scare went home: one deep stroke and a cold shiver over it. */
  'need-met-cruel': [3.0, (s) => {
    s.tone('sine', 73, { a: 0.006, peak: 0.6, end: 1.5, glide: [[55, 0.6]] }); s.note('bowl', 147, 0.5, 0.02, 2.9); s.note('bowl', 156, 0.3, 0.05, 2.6);
    [622, 587, 466, 311].forEach((f, i) => s.note('harp', f, 0.22 - 0.02 * i, 0.16 + i * 0.13));
  }, 0.5],
  /** Some of the shine is gone: it slides down, and two low strings agree. */
  'belief-lost': [2.4, (s) => {
    s.tone('triangle', s.hz(349), { a: 0.05, peak: 0.26, end: 0.95, hold: 0.15, glide: [[s.hz(349), 0.2], [s.hz(233), 0.85]] });
    s.note('harp', 233, 0.4, 0.78); s.note('harp', 175, 0.44, 0.96, 1.4); s.note('harp', 147, 0.3, 0.98, 1.4);
  }, 0.35],
  /** The fire of the temple leaps up: warm air, flames, and a chord that opens over them. */
  mighty: [3.0, (s) => {
    s.breath(['lowpass', 420, 0.6, [[900, 0.8], [350, 2.6]]], { rise: 0.7, peak: 0.6, end: 2.7, kind: 'brown' }); s.bed('fire', 0.55, 0.6, 2.8);
    [147, 220, 294, 370, 440].forEach((f, i) => { s.note('harp', f, 0.34, 0.15 + i * 0.12, 1.9); s.tone('triangle', s.hz(f), { at: 0.3, a: 0.6, peak: 0.055, end: 2.4, hold: 0.4 }); });
  }, 0.4],
  /** Palm against a palm the size of a door. */
  'giant-five': [1.2, (s) => {
    s.take('clap', 0.5, 0, 0.62); s.hiss(['lowpass', 650, 0.6], { a: 0.003, peak: 0.75, end: 0.13, kind: 'brown' }); s.tone('sine', 128, { a: 0.004, peak: 0.42, end: 0.2, glide: [[86, 0.14]] });
    s.note('thumb', 587, 0.24, 0.12, 0.9); s.note('thumb', 784, 0.24, 0.22, 0.95);
  }, 0.15],
  /** It has settled itself, and no harm done. */
  'need-over': [1.8, (s) => { s.note('thumb', 440, 0.2, 0); s.note('thumb', 349, 0.18, 0.3); }, 0.4],

  // ---------------------------------------------------------------- the other god
  /** Some of yours have been talked round: a sly little pipe, and feet that follow it. */
  'rival-lure': [2.6, (s) => {
    [[0, 440, 0.24], [0.24, 466, 0.2], [0.44, 587, 0.42], [0.94, 554, 0.22], [1.16, 440, 0.6]].forEach(([at, f, len]) => s.note('reed', f, 0.3, at, len));
    for (let i = 0; i < 9; i++) s.hiss(['lowpass', 480 + 150 * s.r.next(), 0.6], { at: 0.35 + i * 0.21 + 0.03 * s.r.next(), a: 0.008, peak: 0.6 * (1 - i / 14), end: 0.1, kind: 'brown' });
  }, 0.25],
  /** One of its great moves: a drum that gathers, and a low note that means it. */
  'great-begins': [2.8, (s) => {
    [0, 0.42, 0.76, 1.03, 1.24, 1.4, 1.53].forEach((at, i) => { s.tone('sine', 92, { at, a: 0.004, peak: 0.26 + 0.05 * i, end: 0.34, glide: [[58, 0.16]] }); s.hiss(['lowpass', 420, 0.6], { at, a: 0.002, peak: 0.3 + 0.04 * i, end: 0.07, kind: 'brown' }); });
    s.note('reed', 110, 0.4, 0.9, 1.8); s.note('reed', 117, 0.22, 1.2, 1.5);
  }, 0.4],
  /** Beaten at its own game: harp, bells and a shout from the whole town. */
  'great-won': [3.0, (s) => {
    [[0, 294], [0.14, 370], [0.28, 440], [0.42, 587], [0.7, 494], [0.84, 587], [0.98, 740], [1.12, 880]].forEach(([at, f]) => { s.note('harp', f, 0.42, at); s.note('thumb', f, 0.24, at); });
    for (const f of [294, 440, 587]) s.note('fiddle', f, 0.13, 1.12, 1.6);
    for (const at of [0, 0.42, 0.7, 1.12]) s.tone('sine', 98, { at, a: 0.004, peak: 0.34, end: 0.3, glide: [[62, 0.15]] });
    [0.86, 1.08, 0.95, 1.16].forEach((rate, i) => s.take('say:hey', 0.3, 1.2 + i * 0.13, rate));
  }, 0.35],
  /** It got away with it: a long breath out of everybody. */
  'great-lost': [2.8, (s) => {
    [0.82, 1.02, 0.9].forEach((rate, i) => s.take('say:bye', 0.34, i * 0.12 + 0.05 * s.r.next() * (i > 0), rate));
    [[0.5, 294], [0.86, 262], [1.24, 220]].forEach(([at, f]) => s.note('harp', f, 0.3, at));
  }, 0.35],
  /** Tiptoe, tiptoe: four plucked notes creeping up, and a pause that means nothing good. */
  'rival-come': [1.7, (s) => {
    for (const [f, at] of [[147, 0], [175, 0.2], [165, 0.4], [208, 0.6], [196, 0.98]]) { s.tone('triangle', f, { at, a: 0.004, peak: 0.42, end: 0.17 }); s.tone('sine', f * 2, { at, a: 0.002, peak: 0.14, end: 0.08 }); s.knock(f * 1.4, 0.18, at); }
  }, 0.25],
  /** Serves it right: a slide down, a bump, and a small flourish. */
  'rival-beaten': [1.6, (s) => {
    s.tone('triangle', 880, { a: 0.01, peak: 0.26, end: 0.42, glide: [[196, 0.4]] });
    s.knock(150, 0.8, 0.42);
    [[587, 0.56], [784, 0.66], [988, 0.76]].forEach(([f, at], i) => s.ting(f, 0.2, i === 2 ? 0.8 : 0.4, at));
  }, 0.25],
  /** Heh heh heh, through the nose. */
  'rival-laugh': [0.85, (s, k) => {
    for (let i = 0; i < 4; i++) {
      const f = (300 - i * 22) * s.v, at = i * 0.15, nose = filter(s.ctx, env(s.ctx, s.dest, s.t + at, { attack: 0.012, peak: 0.42 - i * 0.05, end: 0.12 }), s.t + at, 'bandpass', 980 + 200 * k, 3);
      osc(s.ctx, nose, s.t + at, 0.12, 'sawtooth', f * 1.15, [[f, 0.1]]);
    }
  }, 0.14],
  'rival-grumble': [0.95, (s) => {
    for (const [at, f, end] of [[0, 150, 0.16], [0.19, 172, 0.13], [0.36, 138, 0.13], [0.52, 120, 0.36]]) {
      const nose = filter(s.ctx, env(s.ctx, s.dest, s.t + at, { attack: 0.02, peak: 0.5, end }), s.t + at, 'bandpass', 620, 2.4);
      osc(s.ctx, nose, s.t + at, end, 'sawtooth', f * s.v, [[f * 0.88 * s.v, end]]);
    }
  }, 0.12],
  'rival-yelp': [0.5, (s) => {
    const nose = filter(s.ctx, env(s.ctx, s.dest, s.t, { attack: 0.01, peak: 0.55, end: 0.36 }), s.t, 'bandpass', 1300, 2.2);
    osc(s.ctx, nose, s.t, 0.36, 'sawtooth', 380 * s.v, [[780 * s.v, 0.09], [430 * s.v, 0.34]]);
  }, 0.15],
  /** Stuffed velvet hits something: a soft thump and a spring. */
  'rival-bonk': [0.7, (s) => {
    s.hiss(['lowpass', 520, 0.6], { a: 0.002, peak: 0.8, end: 0.14, kind: 'brown' }); s.knock(190, 0.7);
    s.tone('triangle', 150 * s.v, { at: 0.03, a: 0.004, peak: 0.34, end: 0.5, glide: [[330, 0.09], [180, 0.18], [290, 0.27], [200, 0.36], [240, 0.46]] });
  }, 0.12],
  'rival-snap': [0.25, (s) => { s.hiss(['bandpass', 1900, 1.2], { a: 0.0006, peak: 0.8, end: 0.04 }); s.knock(420, 0.7, 0.004); }, 0.3],
  /** Cloth and rope under strain. */
  'rival-tug': [0.3, (s) => { s.tone('triangle', 210 * s.v, { a: 0.02, peak: 0.25, end: 0.22, glide: [[300 * s.v, 0.18]] }); s.hiss(['bandpass', 900, 2], { a: 0.03, peak: 0.35, end: 0.2 }); }, 0.05],
  /** The rope is about to go. */
  'rival-creak': [0.9, (s) => {
    // no steady rattle: the rope is a string pulled ever tighter, and single fibres let go
    [[0, 175], [0.2, 208], [0.4, 247]].forEach(([at, f]) => { s.note('lute', f * s.v, 0.42, at, 0.34); s.tone('triangle', f * s.v, { at, a: 0.02, peak: 0.12, end: 0.2, glide: [[f * 1.12 * s.v, 0.18]] }); });
    for (let i = 0; i < 3; i++) s.take('wood', 0.2, 0.1 + i * 0.2 + 0.05 * s.r.next(), 1.5 + 0.3 * s.r.next());
  }, 0.1],
  /** One stroke of a pump, and rubber stretching. */
  'rival-pump': [0.5, (s) => { // the handle goes down on wood, air goes in, rubber gives a little
    s.take('beam', 0.4, 0, 1.35 + 0.3 * s.r.next()); s.breath(['lowpass', 620, 0.6, [[1000, 0.2]]], { at: 0.03, rise: 0.12, peak: 0.6, end: 0.3, kind: 'brown' });
    const f = 150 + 70 * s.r.next();
    s.tone('sine', f, { at: 0.07, a: 0.05, peak: 0.24, end: 0.26 + 0.08 * s.r.next(), glide: [[f * 1.4, 0.2]] });
  }, 0.06],
  /** Air getting out where it should not. */
  'rival-leak': [0.8, (s) => {
    const long = 0.42 + 0.3 * s.r.next(), f = 300 + 170 * s.r.next(); // no two holes alike
    s.hiss(['lowpass', 1500, 0.5, [[600, long]]], { a: 0.045, peak: 0.46, end: long });
    s.tone('sine', f, { a: 0.04, peak: 0.22, end: long, glide: [[f * 1.12, 0.08], [f * 0.5, long]] });
  }, 0.08],
  /** A house-sized cushion comes down, and up again. */
  'rival-boing': [1.1, (s) => {
    s.hiss(['lowpass', 380, 0.6], { a: 0.002, peak: 0.9, end: 0.26, kind: 'brown' }); s.tone('sine', 84, { a: 0.003, peak: 0.7, end: 0.4, glide: [[44, 0.25]] });
    s.tone('triangle', 110 * s.v, { at: 0.06, a: 0.006, peak: 0.4, end: 0.85, glide: [[260, 0.14], [150, 0.28], [240, 0.42], [160, 0.56], [210, 0.7]] });
  }, 0.08],
  /** All of it at once, round and round the sky. */
  'rival-raspberry': [1.8, (s) => {
    const nose = filter(s.ctx, env(s.ctx, s.dest, s.t, { attack: 0.01, peak: 0.6, end: 1.7 }), s.t, 'bandpass', 640, 1.1);
    osc(s.ctx, nose, s.t, 1.7, 'sawtooth', 210, Array.from({ length: 16 }, (_, i) => [(i % 2 ? 1.25 : 0.85) * (150 + 90 * Math.sin(i * 0.9)) * (1 - i * 0.02), 0.05 + i * 0.1]));
    s.hiss(['bandpass', 1500, 0.8, [[800, 1.6]]], { a: 0.01, peak: 0.24, end: 1.6 });
  }, 0],
  /** Its own small lightning: more spite than thunder. */
  'rival-zap': [0.8, (s) => { // more spite than thunder: a fat thump, a spring, a few sparks
    s.tone('sine', 128 * s.v, { a: 0.006, peak: 0.6, end: 0.32, glide: [[56, 0.2]] }); s.hiss(['lowpass', 480, 0.6], { a: 0.006, peak: 0.6, end: 0.16, kind: 'brown' }); s.take('beam', 0.45, 0, 1);
    s.tone('triangle', 170 * s.v, { at: 0.07, a: 0.01, peak: 0.26, end: 0.55, glide: [[350, 0.09], [210, 0.18], [300, 0.28], [220, 0.38], [250, 0.5]] });
    s.take('sparks', 0.1, 0.06, 0.8);
  }, 0.1],
  'rival-frog': [0.5, (s) => { // rib-bit: two notes in a round throat, the second one up
    for (const [at, f, n] of [[0, 235, 3], [0.17, 330, 4]]) for (let q = 0; q < n; q++) { s.tone('triangle', f * s.v, { at: at + q * 0.031, a: 0.004, peak: 0.5, end: 0.034 }); s.tone('sine', f * 2 * s.v, { at: at + q * 0.031, a: 0.004, peak: 0.2, end: 0.03 }); }
  }, 0.12],
  'rival-baa': [0.75, (s) => {
    const nose = filter(s.ctx, env(s.ctx, s.dest, s.t, { attack: 0.03, peak: 0.42, end: 0.65 }), s.t, 'bandpass', 1150, 2);
    osc(s.ctx, nose, s.t, 0.65, 'sawtooth', 420 * s.v, Array.from({ length: 12 }, (_, i) => [(i % 2 ? 380 : 440) * s.v * (1 - i * 0.008), 0.04 + i * 0.05]));
  }, 0.15],
  'rival-squeeze': [1.0, (s) => { s.breath(['lowpass', 700, 0.6, [[1100, 0.2], [500, 0.6]]], { rise: 0.14, peak: 0.5, end: 0.6, kind: 'brown' }); s.tone('sine', 150 * s.v, { a: 0.08, peak: 0.22, end: 0.34, glide: [[230 * s.v, 0.26]] }); for (let i = 0; i < 4; i++) s.take('drop', 0.34 - 0.05 * i, 0.2 + i * 0.11 + 0.05 * s.r.next(), 0.55 + 0.35 * s.r.next()); }, 0.1],
  /** It bows: a long way down, and one small note of peace. */
  'rival-bow': [1.6, (s) => { s.tone('triangle', 330, { a: 0.03, peak: 0.24, end: 0.8, glide: [[196, 0.7]] }); s.ting(392, 0.16, 0.9, 0.62); s.ting(494, 0.12, 0.8, 0.72); }, 0.35],

  // ---------------------------------------------------------------- the giant
  /** Stroked: a purr like a millstone turning, with a hum that lifts at the end. */
  stroke: [1.75, (s, k) => s.take('giant:purr', 0.55 + 0.2 * k), 0.1],
  /** A flat hand on stone. */
  slap: [0.35, (s, k) => {
    s.take('clap', 0.9, 0, 0.7);
    s.hiss(['bandpass', 800 * s.v, 0.5], { a: 0.0008, peak: 0.55 + 0.1 * k, end: 0.08 });
    s.hiss(['lowpass', 420, 0.6], { a: 0.002, peak: 0.7, end: 0.14, kind: 'brown' });
  }, 0.16],
  'giant-step': [1.0, (s, k) => {
    s.tone('sine', 68 * s.v, { a: 0.008, peak: 0.85, end: 0.36, glide: [[41, 0.2]] });
    s.tone('triangle', 104 * s.v, { a: 0.005, peak: 0.3, end: 0.17, glide: [[62, 0.12]] });
    s.hiss(['lowpass', 330, 0.6], { a: 0.006, peak: 0.95, end: 0.19, kind: 'brown' });
    for (let i = 0; i < 2; i++) s.take('ore', 0.025 + 0.02 * k, 0.08 + 0.09 * i + 0.04 * s.r.next(), 0.45 + 0.1 * s.r.next());
    s.tone('sine', 47, { at: 0.05, a: 0.03, peak: 0.4, end: 0.42 }); // the ground, a moment later
  }, 0.12],
  /** Hm. Two kinds: a nod, and a question. */
  'giant-grunt': [1.15, (s) => s.take(s.r.next() < 0.5 ? 'giant:hum' : 'giant:ask', 0.75), 0.16],
  /** Scolded: a long falling moan, a sniff. */
  'giant-sad': [1.7, (s) => s.take('giant:sad', 0.75, 0.08), 0.25],
  'giant-snore': [3.0, (s) => { s.take('giant:snore', 0.55); s.breath(['bandpass', 420, 0.8, [[230, 0.9]]], { at: 1.6, rise: 0.3, peak: 0.4, end: 1.2 }); }, 0.08],
};

/** The interface: paper and wood. Played at once, also while the game is paused. */
const U = {
  'ui-over': [0.05, (s) => s.hiss(['bandpass', 1700 * s.v, 1.4], { a: 0.004, peak: 0.5, end: 0.045 })],
  'ui-click': [0.16, (s) => { s.knock(340, 0.8); s.hiss(['bandpass', 2200, 0.8], { a: 0.002, peak: 0.16, end: 0.05 }); }],
  'ui-paper': [0.34, (s) => { s.hiss(['bandpass', 1500, 0.7, [[2600, 0.16]]], { a: 0.05, peak: 0.42, end: 0.2 }); s.hiss(['bandpass', 2300, 0.8, [[1300, 0.12]]], { at: 0.14, a: 0.03, peak: 0.26, end: 0.17 }); s.knock(210, 0.35, 0.2); }],
  'ui-start': [2.2, (s) => { s.knock(230, 0.6); [294, 440, 587, 740].forEach((f, i) => s.ting(f, 0.2 - i * 0.03, 1.9 - i * 0.2, 0.06 + i * 0.1, 0.006)); }],
};

const build = ([duration, make, wet = 0]) => {
  const dur = (k = 0.5) => (typeof duration === 'function' ? duration(clamp01(k)) : duration);
  return {
    duration: dur,
    wet,
    play(ctx, dest, { intensity = 0.5, seed = 1, at = ctx.currentTime, kind = null, tones = null } = {}) {
      make(kit(ctx, dest, at, seed, tones), clamp01(intensity), { kind });
    },
  };
};
export const SOUNDS = Object.fromEntries(Object.entries(D).map(([id, d]) => [id, build(d)]));
export const UI_SOUNDS = Object.fromEntries(Object.entries(U).map(([id, d]) => [id, build(d)]));
export const SOUND_IDS = Object.keys(SOUNDS);
