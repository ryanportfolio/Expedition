// Sound effects, synthesized from oscillators, seeded noise, filters and envelopes. No audio files.
// Mood: small wooden toys, earth and warm air. Wood knocks, stone thuds, low rumbles, soft whooshes;
// bright tones only for magic, and tiny people with real vowels.
//
// SOUNDS[id] = { duration(intensity) -> s, play(ctx, dest, { intensity, seed, at }), wet }. `play`
// builds nodes starting at `at` (ctx.currentTime when left out), connects them into `dest` and stops
// every source by at + duration(intensity). intensity is in [0, 1] (throw speed, stroke strength,
// how much is in the hand). `seed` varies pitch, timing and colour a little, so no two hammer blows
// are the same. wet = the share sent to the room. At gain 1 every sound peaks under 1.0.
import { env, swell, osc, noise, filter, gain } from './synth.js';
import { createRng } from '../engine/rng.js';

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

/** Vowels as the two or three bands of a voice that carry them, for a grown-up; tiny people have smaller heads. */
const VOWEL = { ah: [760, 1220, 2600], oh: [480, 860, 2500], oo: [330, 720, 2300], eh: [560, 1750, 2500], ee: [300, 2200, 2950] };

/** What every sound is made with. t = its start, v = its own slight pitch (about +-4%). */
export function kit(ctx, dest, t, seed) {
  const r = createRng(seed * 7919 + 13);
  const s = {
    ctx, dest, t, r,
    v: 1 + (r.next() - 0.5) * 0.08,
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
    /** A wood knock: pitched body, dull tick, hollow overtone. */
    knock(f, level = 1, at = 0) {
      f *= s.v;
      s.tone('sine', f, { at, a: 0.002, peak: 0.42 * level, end: 0.13, glide: [[f * 0.84, 0.1]] });
      s.tone('sine', f * 2.63, { at, a: 0.001, peak: 0.12 * level, end: 0.06 });
      s.hiss(['bandpass', 900 + f, 2.2], { at, a: 0.001, peak: 0.4 * level, end: 0.035 });
    },
    /** A clear struck tone, like a small glass or metal bar. */
    ting(f, level, end, at = 0, a = 0.004) {
      s.tone('sine', f, { at, a, peak: level, end });
      s.tone('sine', f * 2.01, { at, a, peak: level * 0.2, end: end * 0.6 });
    },
    /** One small voice: pitch through `f` = [f0, f1, ...] evenly over len, mouth from one vowel to another. */
    voice(f, from, to, { at = 0, len, level = 0.3, size = 1.32, soft = 0.03, shake = 0.012 }) {
      const T0 = t + at, out = env(ctx, dest, T0, { attack: Math.min(soft, len * 0.4), peak: level, end: len, hold: len * 0.35 });
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f[0], T0);
      f.slice(1).forEach((x, i) => o.frequency.linearRampToValueAtTime(x, T0 + (len * (i + 1)) / Math.max(1, f.length - 1)));
      const lfo = osc(ctx, null, T0, len, 'sine', 5.2 + r.next());
      lfo.connect(gain(ctx, o.frequency, f[0] * shake));
      const throat = ctx.createBiquadFilter(); // rounds the buzz off before the mouth shapes it
      throat.type = 'lowpass'; throat.frequency.value = 1500; throat.Q.value = 0.3;
      o.connect(throat);
      VOWEL[from].forEach((a, i) => {
        const b = ctx.createBiquadFilter();
        b.type = 'bandpass'; b.Q.value = [5, 7, 8][i];
        b.frequency.setValueAtTime(a * size, T0);
        b.frequency.linearRampToValueAtTime(VOWEL[to][i] * size, T0 + len * 0.6);
        throat.connect(b);
        b.connect(gain(ctx, out, [1.5, 1.1, 0.5][i]));
      });
      throat.connect(gain(ctx, out, 0.12));
      o.start(T0); o.stop(T0 + len);
    },
    /** The giant: a chest-deep voice with gravel in it. */
    giant(f, from, to, { at = 0, len, level = 0.5, rough = 0.35, soft = 0.12 }) {
      const T0 = t + at, out = env(ctx, dest, T0, { attack: soft, peak: level, end: len, hold: len * 0.3 }), grit = gain(ctx, out, 1 - rough / 2);
      osc(ctx, gain(ctx, grit.gain, rough / 2), T0, len, 'triangle', 23 + r.next() * 5);
      const low = filter(ctx, grit, T0, 'lowpass', 900, 0.5);
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f[0], T0);
      f.slice(1).forEach((x, i) => o.frequency.linearRampToValueAtTime(x, T0 + (len * (i + 1)) / Math.max(1, f.length - 1)));
      VOWEL[from].slice(0, 2).forEach((a, i) => {
        const b = filter(ctx, gain(ctx, low, i ? 0.9 : 1.5), T0, 'bandpass', a * 0.6, 4);
        b.frequency.linearRampToValueAtTime(VOWEL[to][i] * 0.6, T0 + len * 0.7);
        o.connect(b);
      });
      o.connect(gain(ctx, low, 0.25));
      noise(ctx, filter(ctx, gain(ctx, out, 0.25), T0, 'bandpass', 420, 0.8), T0, len, 'brown', r.next());
      o.start(T0); o.stop(T0 + len);
    },
  };
  return s;
}

/** Several small people at once: `say(s, i, f)` for each, f a pitch of their own. */
function crowd(s, n, spread, say) {
  for (let i = 0; i < n; i++) say(i, [262, 330, 215, 392, 294, 240, 350, 440][i % 8] * (0.94 + s.r.next() * 0.12), i ? s.r.next() * spread : 0);
}
/** What a handful of something sounds like: ore clinks, wood ticks, grain rustles. */
const grains = {
  grain(s, k) { s.hiss(['bandpass', 2300 + 900 * k, 0.8], { a: 0.02, peak: 0.42, end: 0.13 }); s.hiss(['bandpass', 1300, 1.2], { at: 0.03, a: 0.02, peak: 0.22, end: 0.12 }); },
  wood(s, k) { s.knock(300 + 160 * k + 60 * s.r.next(), 0.75); },
  ore(s, k) { const f = (1150 + 500 * k) * s.v; s.ting(f, 0.16, 0.16, 0, 0.001); s.tone('sine', f * 1.51, { a: 0.001, peak: 0.08, end: 0.09 }); s.hiss(['bandpass', 1700, 1.5], { a: 0.001, peak: 0.36, end: 0.04 }); },
};
/** Bright notes for each miracle's orb and cast, one colour each. */
const ORB = { rain: [587, 698, 880], fire: [440, 554, 659], heal: [523, 659, 988], lightning: [494, 740, 988], bounty: [523, 698, 784], meteor: [330, 494, 587] };

const D = {
  // ---------------------------------------------------------------- the hand
  /** The hand passes over something it could take: a fingertip on wood. */
  hover: [0.08, (s) => { s.tone('sine', 620 * s.v, { a: 0.004, peak: 0.26, end: 0.07 }); s.hiss(['bandpass', 1800, 1.5], { a: 0.003, peak: 0.16, end: 0.03 }); }],
  /** Soft airy lift, with a small pop as the fingers close. */
  grab: [0.42, (s) => {
    s.hiss(['bandpass', 420, 1.3, [[1250 * s.v, 0.3]]], { a: 0.07, peak: 0.6, end: 0.38 });
    s.tone('sine', 190 * s.v, { a: 0.01, peak: 0.32, end: 0.2, glide: [[330 * s.v, 0.16]] });
  }],
  'grab-rock': [0.5, (s) => {
    s.tone('sine', 88 * s.v, { a: 0.02, peak: 0.42, end: 0.34, glide: [[128, 0.3]] });
    s.hiss(['bandpass', 520, 1, [[850, 0.3]]], { a: 0.05, peak: 0.55, end: 0.42 });
    for (const at of [0.06, 0.13, 0.22]) s.hiss(['bandpass', 1300 + 700 * s.r.next(), 3], { at, a: 0.001, peak: 0.3, end: 0.04 });
  }],
  'grab-person': [0.4, (s) => {
    s.hiss(['bandpass', 500, 1.2, [[1300, 0.25]]], { a: 0.06, peak: 0.4, end: 0.34 });
    const f = 330 + 110 * s.r.next();
    s.voice([f, f * 1.5, f * 1.42], 'oh', 'ah', { at: 0.03, len: 0.24, level: 0.34 });
  }],
  /** A tree comes out: roots tear one after the other, earth falls, leaves shake. */
  uproot: [0.95, (s) => {
    s.tone('sine', 74 * s.v, { a: 0.03, peak: 0.5, end: 0.4, glide: [[128, 0.3]] });
    for (let i = 0; i < 7; i++) s.hiss(['bandpass', 600 + 900 * s.r.next(), 2.5], { at: 0.02 + i * 0.035 + s.r.next() * 0.02, a: 0.001, peak: 0.55 - i * 0.045, end: 0.045 });
    s.hiss(['lowpass', 520, 0.8, [[240, 0.6]]], { at: 0.1, a: 0.05, peak: 0.6, end: 0.6, kind: 'brown' });
    s.hiss(['bandpass', 2700, 0.7], { at: 0.2, a: 0.12, peak: 0.2, end: 0.7 });
  }],
  /** An orb in the fingers: a warm chord that opens. */
  'orb-pick': [1.3, (s, k, o) => {
    (ORB[o.kind] ?? ORB.heal).forEach((f, i) => s.ting(f, 0.19 - i * 0.03, 1.2 - i * 0.1, i * 0.06, 0.012));
    s.hiss(['bandpass', 900, 1.2, [[2600, 0.5]]], { a: 0.15, peak: 0.22, end: 0.7 });
  }, 0.4],
  gather: [0.17, (s, k, o) => (grains[o.kind] ?? grains.grain)(s, k), 0.06],
  pour: [0.22, (s, k, o) => { (grains[o.kind] ?? grains.wood)(s, 1 - k); s.hiss(['bandpass', 700, 0.8], { a: 0.03, peak: 0.2, end: 0.2 }); }, 0.08],
  /** A load swung through the air. */
  swing: [0.45, (s, k) => s.breath(['bandpass', 380 + 260 * k, 1, [[820 + 300 * k, 0.17], [340, 0.42]]], { rise: 0.18, peak: 0.55 + 0.25 * k, end: 0.44 })],
  /** Let go at speed: longer, brighter and louder the faster. */
  release: [(k) => 0.3 + 0.45 * k, (s, k) => {
    const d = 0.3 + 0.45 * k;
    s.hiss(['bandpass', (1000 + 1100 * k) * s.v, 1, [[300, d]]], { a: d * 0.3, peak: 0.45 + 0.4 * k, end: d });
    s.hiss(['lowpass', 380, 0.7], { a: d * 0.35, peak: 0.35 * k, end: d, kind: 'brown' });
  }],
  /** Put down with care. */
  'set-down': [0.24, (s) => { s.tone('sine', 165 * s.v, { a: 0.006, peak: 0.36, end: 0.17, glide: [[105, 0.12]] }); s.hiss(['lowpass', 700, 0.6], { a: 0.008, peak: 0.3, end: 0.14, kind: 'brown' }); }],
  shake: [0.6, (s) => { for (let i = 0; i < 4; i++) s.hiss(['bandpass', i % 2 ? 1100 : 760, 1.1], { at: i * 0.12, a: 0.03, peak: 0.5 - i * 0.08, end: 0.13 }); }],
  /** Go there: two soft whistled notes. */
  tether: [0.55, (s) => { for (const [at, f] of [[0, 660], [0.16, 880]]) { s.tone('sine', f * 0.97, { at, a: 0.02, peak: 0.24, end: 0.3, glide: [[f, 0.05]] }); s.hiss(['bandpass', f * 2, 3], { at, a: 0.02, peak: 0.1, end: 0.2 }); } }, 0.3],

  // ---------------------------------------------------------------- landings
  /** Ground thud: falling body plus a dull earthy impact; harder landings drop deeper. */
  landed: [0.6, (s, k) => {
    s.tone('sine', (80 + 45 * k) * s.v, { a: 0.004, peak: 0.6, end: 0.4 + 0.15 * k, glide: [[42, 0.25]] });
    s.hiss(['lowpass', 300 + 500 * k, 0.8], { peak: 0.45, end: 0.12 + 0.06 * k, kind: 'brown' });
  }, 0.12],
  /** A boulder: a blow in the chest, then the bits it threw up. */
  'landed-rock': [1.1, (s, k) => {
    s.tone('sine', (92 + 30 * k) * s.v, { a: 0.002, peak: 0.55 + 0.15 * k, end: 0.5 + 0.3 * k, glide: [[36, 0.3]] });
    s.hiss(['lowpass', 420 + 700 * k, 0.7, [[150, 0.5]]], { a: 0.001, peak: 0.6, end: 0.25 + 0.4 * k, kind: 'brown' });
    s.hiss(['bandpass', 1100, 0.9], { a: 0.001, peak: 0.22 + 0.2 * k, end: 0.06 });
    for (let i = 0; i < 2 + 5 * k; i++) s.hiss(['bandpass', 900 + 1500 * s.r.next(), 4], { at: 0.14 + s.r.next() * 0.65, a: 0.001, peak: 0.22 * k + 0.04, end: 0.035 });
  }, 0.2],
  'landed-tree': [1.0, (s, k) => {
    s.tone('sine', 105 * s.v, { a: 0.004, peak: 0.42, end: 0.4, glide: [[52, 0.25]] });
    s.knock(150, 0.7); s.knock(118, 0.5, 0.09);
    s.hiss(['bandpass', 2300, 0.6, [[1500, 0.7]]], { at: 0.01, a: 0.03, peak: 0.24 + 0.2 * k, end: 0.85 });
  }, 0.15],
  'landed-pile': [0.55, (s, k, o) => {
    s.tone('sine', 120 * s.v, { a: 0.004, peak: 0.3, end: 0.2, glide: [[70, 0.15]] });
    const one = grains[o.kind] ?? grains.wood;
    one(s, 0.2);
    for (let i = 1; i < 4; i++) { // the rest of the heap follows
      const at = i * 0.07 + s.r.next() * 0.04;
      if (o.kind === 'grain') s.hiss(['bandpass', 2400, 0.8], { at, a: 0.02, peak: 0.24, end: 0.14 }); else if (o.kind === 'ore') s.ting(1000 + 700 * s.r.next(), 0.09, 0.12, at, 0.001); else s.knock(240 + 150 * s.r.next(), 0.5, at);
    }
  }, 0.1],
  'landed-person': [0.45, (s, k) => {
    s.tone('sine', 170 * s.v, { a: 0.003, peak: 0.36, end: 0.16, glide: [[90, 0.12]] });
    s.hiss(['lowpass', 900, 0.7], { peak: 0.35, end: 0.09, kind: 'brown' });
    if (k > 0.2) { const f = 280 + 90 * s.r.next(); s.voice([f * 1.2, f * 0.8], 'oh', 'oo', { at: 0.05, len: 0.2, level: 0.3 }); }
  }],
  /** Water: a plop, a wash of spray, bubbles coming up. */
  splash: [1.1, (s, k) => {
    s.tone('sine', 210 * s.v, { peak: 0.36, end: 0.18, glide: [[70, 0.14]] });
    s.hiss(['bandpass', 1500, 0.6, [[700, 0.7]]], { a: 0.012, peak: 0.42 + 0.25 * k, end: 0.6 + 0.35 * k });
    for (let i = 0; i < 6; i++) { const at = 0.1 + s.r.next() * 0.6, f = 380 + 380 * s.r.next(); s.tone('sine', f, { at, a: 0.004, peak: 0.1, end: 0.07, glide: [[f * 1.8, 0.06]] }); }
  }, 0.12],
  /** The last fibres go, it leans with a creak, and comes down. */
  'tree-felled': [1.75, (s) => {
    s.knock(190, 0.8); s.hiss(['bandpass', 1500, 1.5], { at: 0.02, a: 0.001, peak: 0.45, end: 0.07 });
    for (let i = 0; i < 9; i++) s.hiss(['bandpass', 620 + 45 * i, 7], { at: 0.12 + i * (0.075 - i * 0.004), a: 0.004, peak: 0.6, end: 0.05 }); // wood giving way, faster and faster
    s.breath(['bandpass', 1800, 0.6], { at: 0.35, rise: 0.4, peak: 0.24, end: 0.9 });
    s.tone('sine', 98, { at: 0.74, a: 0.004, peak: 0.5, end: 0.45, glide: [[46, 0.3]] });
    s.hiss(['bandpass', 2100, 0.6], { at: 0.75, a: 0.02, peak: 0.28, end: 0.9 });
  }, 0.2],

  // ---------------------------------------------------------------- miracles
  /** Rain: a cool chord, then the sky opens softly. */
  'miracle-rain': [2.8, (s) => {
    [587, 440, 349].forEach((f, i) => s.ting(f, 0.13, 1.4, i * 0.13, 0.01));
    s.breath(['bandpass', 2400, 0.5], { rise: 1.1, peak: 0.36, end: 2.7 });
    s.breath(['bandpass', 700, 0.5], { rise: 0.9, peak: 0.3, end: 2.5, kind: 'brown' });
    for (let i = 0; i < 16; i++) { const f = 700 + 900 * s.r.next(); s.tone('sine', f, { at: 0.35 + s.r.next() * 1.9, a: 0.002, peak: 0.07, end: 0.05, glide: [[f * 1.5, 0.04]] }); }
  }, 0.4],
  /** Fire: a breath in, a whoomp, a roar with separate cracks. */
  'miracle-fire': [2.2, (s) => {
    s.breath(['bandpass', 300, 0.9, [[1100, 0.14]]], { rise: 0.13, peak: 0.45, end: 0.24 });
    s.tone('sine', 104, { at: 0.12, a: 0.012, peak: 0.6, end: 0.8, glide: [[42, 0.5]] });
    s.hiss(['lowpass', 1500, 0.7, [[420, 0.8]]], { at: 0.12, a: 0.04, peak: 0.75, end: 2.0, hold: 0.2, kind: 'brown' });
    s.hiss(['bandpass', 820, 0.6, [[420, 1.4]]], { at: 0.13, a: 0.05, peak: 0.34, end: 1.5 });
    for (let i = 0; i < 18; i++) s.hiss(['bandpass', 900 + 2000 * s.r.next(), 3], { at: 0.35 + s.r.next() ** 1.3 * 1.5, a: 0.001, peak: 0.1 + 0.32 * s.r.next() ** 2, end: 0.03 });
  }, 0.25],
  /** Heal: a chord that climbs and hangs, over warm breath. */
  'miracle-heal': [2.6, (s) => {
    [392, 523, 659, 784, 1046].forEach((f, i) => s.ting(f, 0.17 - i * 0.022, 2.4 - i * 0.26, i * 0.085, 0.012));
    s.tone('triangle', 196, { a: 0.3, peak: 0.12, end: 2.2, hold: 0.4 });
    s.breath(['bandpass', 800, 0.8, [[2100, 0.9]]], { rise: 0.7, peak: 0.16, end: 1.9 });
  }, 0.55],
  /** Lightning: the crack, its echo off the hills, a long roll. */
  'miracle-lightning': [3.0, (s) => {
    s.hiss(['bandpass', 2300, 0.5, [[900, 0.1]]], { a: 0.001, peak: 0.85, end: 0.14 });
    s.tone('sine', 150, { a: 0.001, peak: 0.45, end: 0.4, glide: [[38, 0.25]] });
    s.hiss(['bandpass', 1400, 0.8], { at: 0.07, a: 0.002, peak: 0.5, end: 0.2 });
    s.breath(['lowpass', 340, 0.6, [[90, 2.6]]], { at: 0.06, rise: 0.22, peak: 0.85, end: 2.8, kind: 'brown' });
    for (const [at, p] of [[0.62, 0.45], [1.15, 0.32], [1.6, 0.2]]) s.breath(['lowpass', 210, 0.7], { at: at + 0.1 * s.r.next(), rise: 0.12, peak: p, end: 0.8, kind: 'brown' });
  }, 0.35],
  /** Bounty: things springing out of the ground, each a note higher, and the rustle of a good harvest. */
  'miracle-bounty': [2.4, (s) => {
    [294, 349, 392, 523, 587, 698, 784].forEach((f, i) => { s.tone('triangle', f * 0.82, { at: i * 0.1, a: 0.006, peak: 0.2, end: 0.34, glide: [[f, 0.05]] }); s.ting(f * 2, 0.045, 0.9, i * 0.1); });
    s.breath(['bandpass', 2000, 0.6], { rise: 0.6, peak: 0.26, end: 1.7 });
    s.tone('triangle', 262, { at: 0.75, a: 0.04, peak: 0.16, end: 1.4 }); s.tone('triangle', 392, { at: 0.75, a: 0.04, peak: 0.12, end: 1.4 });
  }, 0.4],
  /** Meteor: a howl that falls, the blow, the ground answering. */
  'miracle-meteor': [3.0, (s) => {
    s.breath(['bandpass', 1500, 1.2, [[300, 0.75]]], { rise: 0.66, peak: 0.6, end: 0.86 });
    s.tone('sine', 420, { a: 0.35, peak: 0.12, end: 0.8, glide: [[95, 0.75]] });
    s.tone('sine', 120, { at: 0.72, a: 0.002, peak: 0.72, end: 1.2, glide: [[30, 0.6]] });
    s.hiss(['lowpass', 1700, 0.6, [[140, 1.6]]], { at: 0.72, a: 0.002, peak: 0.85, end: 2.2, kind: 'brown' });
    s.hiss(['bandpass', 1000, 0.6], { at: 0.72, a: 0.001, peak: 0.4, end: 0.16 });
    for (let i = 0; i < 12; i++) s.hiss(['bandpass', 700 + 1300 * s.r.next(), 4], { at: 0.95 + s.r.next() * 1.4, a: 0.001, peak: 0.16, end: 0.04 });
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
    [[0.26, 392], [0.38, 494], [0.5, 587], [0.68, 784]].forEach(([at, f], i) => {
      s.tone('sine', f, { at, a: 0.003, peak: 0.27, end: i === 3 ? 1.1 : 0.5 }); s.tone('sine', f * 3.9, { at, a: 0.001, peak: 0.04, end: 0.09 }); s.tone('triangle', f / 2, { at, a: 0.008, peak: 0.11, end: i === 3 ? 0.9 : 0.4 });
    });
    s.ting(1568, 0.05, 1.2, 0.7);
  }, 0.35],
  /** A dull collapse, sliding rubble and falling beams. */
  'building-destroyed': [1.7, (s) => {
    s.tone('sine', 88, { a: 0.004, peak: 0.5, end: 0.7, glide: [[36, 0.4]] });
    s.hiss(['lowpass', 900, 0.7, [[170, 1.3]]], { a: 0.03, peak: 0.6, hold: 0.2, end: 1.6, kind: 'brown' });
    [[0.05, 160], [0.17, 128], [0.31, 190], [0.46, 104], [0.7, 140], [0.95, 98]].forEach(([at, f], i) => s.knock(f, 0.62 - i * 0.08, at + 0.03 * s.r.next()));
  }, 0.25],
  /** Nothing left: a pick on hollow stone. */
  'mine-empty': [0.9, (s) => { for (const [at, l] of [[0, 1], [0.24, 0.6], [0.44, 0.35]]) { s.tone('sine', 172, { at, a: 0.002, peak: 0.36 * l, end: 0.32 }); s.hiss(['bandpass', 1200, 2.5], { at, a: 0.001, peak: 0.36 * l, end: 0.05 }); } }, 0.6],
  chop: [0.22, (s) => { s.knock(168 + 30 * s.r.next(), 0.95); s.hiss(['bandpass', 1700, 1.2], { a: 0.001, peak: 0.36, end: 0.05 }); }, 0.14],
  hammer: [0.18, (s) => { const f = s.r.pick([330, 372, 415]); s.knock(f, 0.85); s.tone('sine', f * 4.2, { a: 0.001, peak: 0.05, end: 0.05 }); }, 0.12],
  pick: [0.24, (s) => { const f = (1400 + 350 * s.r.next()); s.ting(f, 0.11, 0.2, 0, 0.001); s.hiss(['bandpass', 1300, 1.4], { a: 0.001, peak: 0.45, end: 0.045 }); s.tone('sine', 130, { peak: 0.26, end: 0.08 }); }, 0.2],

  // ---------------------------------------------------------------- small people
  /** Thrown: a long wail that gets smaller. */
  'voice-wail': [1.1, (s) => { const f = 420 + 120 * s.r.next(); s.voice([f, f * 1.3, f * 1.15, f * 0.7], 'ah', 'oh', { len: 1.0, level: 0.36, shake: 0.03 }); }, 0.25],
  /** Hurray: everyone starts a moment apart and swings up. */
  'voice-cheer': [1.5, (s) => crowd(s, 7, 0.28, (i, f, at) => {
    s.voice([f, f * 1.1], 'oo', 'eh', { at, len: 0.18, level: 0.13 });
    s.voice([f * 1.32, f * 1.62, f * 1.5, f * 1.3], 'eh', i % 2 ? 'ah' : 'eh', { at: at + 0.17, len: 0.62 + 0.3 * s.r.next(), level: 0.17, shake: 0.02 });
  }), 0.3],
  /** Ooooh: soft, together, up and slowly down. */
  'voice-awe': [2.0, (s) => crowd(s, 6, 0.3, (i, f, at) => s.voice([f * 0.92, f * 1.2, f * 1.12, f * 0.9], 'oo', 'oh', { at, len: 1.3 + 0.3 * s.r.next(), level: 0.2, soft: 0.25 })), 0.4],
  /** Short frightened cries, no two together. */
  'voice-fear': [1.3, (s) => crowd(s, 6, 0.7, (i, f, at) => s.voice([f * 1.5, f * 1.85, f * 1.35], 'ah', i % 2 ? 'eh' : 'ah', { at, len: 0.26 + 0.2 * s.r.next(), level: 0.2, shake: 0.035, soft: 0.015 })), 0.25],
  /** Thank you: two happy syllables. */
  'voice-thanks': [0.6, (s) => { const f = 290 + 120 * s.r.next(); s.voice([f, f * 1.12], 'ah', 'eh', { len: 0.15, level: 0.34 }); s.voice([f * 1.5, f * 1.3], 'oo', 'oo', { at: 0.18, len: 0.3, level: 0.36 }); }, 0.12],
  /** Bundles on backs: a low farewell and feet on the road. */
  'voice-leave': [2.4, (s) => {
    crowd(s, 3, 0.4, (i, f, at) => s.voice([f * 0.85, f * 0.95, f * 0.72], 'oh', 'oo', { at, len: 0.8, level: 0.2, soft: 0.1 }));
    for (let i = 0; i < 9; i++) s.hiss(['bandpass', 500 + 250 * s.r.next(), 1], { at: 0.5 + i * 0.19 + 0.04 * s.r.next(), a: 0.006, peak: 0.36 * (1 - i / 12), end: 0.08 });
  }, 0.2],
  /** The town asks for something: two notes on wooden bars, the second left open. */
  want: [1.0, (s) => { for (const [at, f] of [[0, 440], [0.18, 587]]) { s.tone('sine', f, { at, a: 0.003, peak: 0.34, end: 0.7 }); s.tone('sine', f * 3.9, { at, a: 0.001, peak: 0.05, end: 0.08 }); } }, 0.35],
  /** Someone died: one muted low note that sags as it fades. */
  'villager-died': [1.5, (s) => {
    s.tone('triangle', 165, { a: 0.04, peak: 0.3, end: 1.2, glide: [[147, 0.9]] });
    s.tone('sine', 82, { a: 0.04, peak: 0.26, end: 1.4, glide: [[73, 0.9]] });
  }, 0.4],
  /** The other village is ours: a wide warm chord under everyone's cheer. */
  'village-converted': [2.9, (s) => {
    const chord = filter(s.ctx, swell(s.ctx, s.dest, s.t, { rise: 0.8, peak: 0.36, end: 2.8 }), s.t, 'lowpass', 500, 0.7, [[1900, 1], [800, 2.6]]);
    for (const [f, det] of [[147, -4], [220, 4], [294, 0], [370, -3], [440, 3]]) osc(s.ctx, gain(s.ctx, chord, 0.22), s.t, 2.8, 'sawtooth', f).detune.setValueAtTime(det, s.t);
    crowd(s, 6, 0.3, (i, f, at) => s.voice([f * 1.1, f * 1.55, f * 1.45, f * 1.2], 'eh', 'ah', { at: 0.35 + at, len: 1 + 0.4 * s.r.next(), level: 0.12, shake: 0.02 }));
  }, 0.4],

  // ---------------------------------------------------------------- the giant
  /** Stroked: a purr like a millstone turning, with a hum that lifts at the end. */
  stroke: [1.5, (s, k) => {
    const out = env(s.ctx, s.dest, s.t, { attack: 0.25, peak: 0.55 + 0.2 * k, hold: 0.55, end: 1.5 }), beat = gain(s.ctx, out, 0.55);
    osc(s.ctx, gain(s.ctx, beat.gain, 0.45), s.t, 1.5, 'sine', 21 + 3 * k);
    noise(s.ctx, filter(s.ctx, beat, s.t, 'lowpass', 420, 0.8), s.t, 1.5, 'brown', s.r.next());
    const low = filter(s.ctx, beat, s.t, 'lowpass', 520, 0.6);
    osc(s.ctx, gain(s.ctx, low, 0.36), s.t, 1.5, 'triangle', 82 * s.v, [[92 * s.v, 0.9], [110 * s.v, 1.4]]);
    s.giant([98 * s.v, 104 * s.v, 131 * s.v], 'oo', 'oh', { at: 0.2, len: 1.25, level: 0.26 + 0.1 * k, rough: 0.2, soft: 0.3 });
  }, 0.15],
  /** A flat hand on stone. */
  slap: [0.4, (s, k) => {
    s.hiss(['bandpass', 1500 * s.v, 0.8], { a: 0.001, peak: 0.7 + 0.2 * k, end: 0.07 });
    s.tone('sine', 190 * s.v, { a: 0.002, peak: 0.42, end: 0.28, glide: [[82, 0.18]] });
    s.hiss(['lowpass', 600, 0.7], { a: 0.002, peak: 0.4, end: 0.14, kind: 'brown' });
  }, 0.2],
  'giant-step': [0.65, (s, k) => {
    s.tone('sine', 66 * s.v, { a: 0.008, peak: 0.62, end: 0.42, glide: [[37, 0.25]] });
    s.hiss(['lowpass', 320, 0.7], { a: 0.006, peak: 0.55, end: 0.26, kind: 'brown' });
    s.hiss(['bandpass', 750, 0.8], { at: 0.02, a: 0.015, peak: 0.12 + 0.1 * k, end: 0.16 });
  }, 0.14],
  /** Hm. Two kinds: a nod, and a question. */
  'giant-grunt': [0.85, (s) => { const f = 84 * s.v; s.giant(s.r.next() < 0.5 ? [f, f * 1.12, f * 0.86] : [f * 0.92, f * 0.95, f * 1.35], 'oo', 'oh', { len: 0.62, level: 0.6 }); }, 0.2],
  /** Scolded: a long falling moan, a sniff. */
  'giant-sad': [1.9, (s) => { const f = 150 * s.v; s.giant([f, f * 1.08, f * 0.72, f * 0.56], 'oh', 'oo', { at: 0.12, len: 1.2, level: 0.6, rough: 0.22 }); s.hiss(['bandpass', 900, 1.2, [[1500, 0.14]]], { at: 1.45, a: 0.09, peak: 0.24, end: 0.2 }); }, 0.35],
  'giant-snore': [2.7, (s) => { s.breath(['bandpass', 260, 1.4, [[340, 1]]], { rise: 0.9, peak: 0.5, end: 1.25, kind: 'brown' }); s.giant([58, 64], 'oo', 'oh', { len: 1.1, level: 0.24, rough: 0.8, soft: 0.5 }); s.breath(['bandpass', 420, 1, [[260, 0.9]]], { at: 1.5, rise: 0.35, peak: 0.26, end: 1.1 }); }, 0.1],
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
    play(ctx, dest, { intensity = 0.5, seed = 1, at = ctx.currentTime, kind = null } = {}) {
      make(kit(ctx, dest, at, seed), clamp01(intensity), { kind });
    },
  };
};
export const SOUNDS = Object.fromEntries(Object.entries(D).map(([id, d]) => [id, build(d)]));
export const UI_SOUNDS = Object.fromEntries(Object.entries(U).map(([id, d]) => [id, build(d)]));
export const SOUND_IDS = Object.keys(SOUNDS);
