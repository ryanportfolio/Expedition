// Recipes for the bank (src/audio/bank.js): instruments that hold a note. Flute, reed pipe and fiddle, a
// few seconds each, built overtone by overtone. What makes them sound played: every overtone starts at its
// own moment and wavers by itself, the pitch drifts, vibrato comes late and never at one speed, the
// air or the bow is heard, and the fiddle's overtones swell and fade as they slide past the resonances
// of its box. The middle of each take repeats without a seam, so a note can be as long as it likes.
import { createRng } from '../engine/rng.js';

const RATE = 24000, TAU = Math.PI * 2, BLOCK = 64, SECONDS = 3.3;
/** The part that repeats, s. */
export const HELD = [1.35, 3.0];
const MELT = 0.32; // s over which its end becomes its start

const SINE = new Float32Array(4097);
for (let i = 0; i <= 4096; i++) SINE[i] = Math.sin((TAU * i) / 4096);

/** A box of thin wood: how loud it makes each frequency. */
const BOX = [[275, 0.09, 1.5], [450, 0.08, 1.7], [540, 0.06, 1.1], [820, 0.13, 0.9], [1150, 0.12, 0.8], [2300, 0.32, 1.15]];
function box(f) {
  let g = 0.38;
  for (const [c, w, k] of BOX) { const d = Math.log(f / c) / w; g += k * Math.exp(-0.5 * d * d); }
  return f > 3200 ? g * (3200 / f) ** 1.6 : g;
}

const KINDS = {
  /** Wide wooden flute, blown gently. */
  flute: {
    tones: [1, 0.36, 0.17, 0.05, 0.026, 0.012, 0.006], thin: 0.5, rise: 0.055, late: 0.022, jitter: 0.09, drift: 0.0026,
    vib: { rate: 4.7, pitch: 0.0036, swell: 0.13, after: 0.45, over: 0.7 }, air: { level: 0.052, chiff: 0.24, low: 700, high: 4200 },
  },
  /** A pipe with a cane reed: hollow, a little nasal. */
  reed: {
    tones: [1, 0.14, 0.52, 0.17, 0.3, 0.13, 0.17, 0.08, 0.09, 0.05, 0.04, 0.02], thin: 0.35, rise: 0.045, late: 0.008, jitter: 0.07, drift: 0.0022,
    vib: { rate: 4.2, pitch: 0.0028, swell: 0.07, after: 0.6, over: 0.8 }, air: { level: 0.02, chiff: 0.09, low: 500, high: 2600 },
  },
  /** A country fiddle: bowed, bright, quick to speak. */
  fiddle: {
    tones: Array.from({ length: 22 }, (_, k) => (1 / (k + 1)) * (0.75 + 0.5 * Math.abs(Math.sin((k + 1) * 0.42)))), thin: 0, rise: 0.028, late: 0.001, jitter: 0.12, drift: 0.0024, box: true,
    vib: { rate: 5.5, pitch: 0.0052, swell: 0.05, after: 0.16, over: 0.35 }, air: { level: 0.03, chiff: 0.16, low: 1400, high: 5200 },
  },
};
export const BLOWN = Object.keys(KINDS);

export function* sustain(kind, midi, take) {
  const K = KINDS[kind], base = 440 * 2 ** ((midi - 69) / 12), r = createRng(midi * 53 + take * 977 + kind.length * 7), n = Math.round(SECONDS * RATE), out = new Float32Array(n);
  const H = K.tones.map((a, k) => ({ a: a * Math.exp((-K.thin * k * Math.max(0, midi - 60)) / 12), ph: r.next() * 4096, now: 0, wob: 0, to: 0, at: K.late * k * (0.6 + 0.8 * r.next()) })).filter((h, k) => base * (k + 1) < RATE * 0.44);
  const rate = K.vib.rate * (0.93 + 0.14 * r.next()), after = K.vib.after * (0.7 + 0.6 * r.next());
  const a1 = 1 - Math.exp((-TAU * K.air.high) / RATE), b1 = 1 - Math.exp((-TAU * K.air.low) / RATE);
  let drift = 0, driftTo = 0, vibPh = r.next(), a = 0, b = 0, air = 0, airTo = 1, flow = 0;
  for (let s = 0; s < n; s += BLOCK) {
    const t = s / RATE;
    if (r.next() < 0.05) driftTo = (r.next() - 0.5) * 2 * K.drift;
    drift += 0.05 * (driftTo - drift);
    vibPh += ((rate * (1 + 0.12 * Math.sin(t * 1.9 + take))) * BLOCK) / RATE;
    const deep = Math.min(1, Math.max(0, (t - after) / K.vib.over)), wave = Math.sin(TAU * vibPh);
    const scoop = kind === 'fiddle' ? -0.004 * Math.exp(-t * 40) : -0.013 * Math.exp(-t * 26); // the note settles
    const f0 = base * (1 + drift + scoop + K.vib.pitch * deep * wave);
    if (r.next() < 0.14) airTo = 0.25 + 1.9 * r.next() ** 1.7;
    air += 0.12 * (airTo - air);
    H.forEach((h, k) => {
      if (r.next() < 0.12) h.to = (r.next() - 0.5) * 2 * K.jitter * (1 + 0.35 * k);
      h.wob += 0.12 * (h.to - h.wob);
      const u = Math.max(0, (t - h.at) / (K.rise * (1 + 0.1 * k))), rise = 1 - Math.exp(-2.6 * u * u);
      const goal = h.a * rise * (1 + h.wob) * (1 + K.vib.swell * deep * wave * (1 + 0.5 * k)) * (K.box ? box(f0 * (k + 1)) : 1);
      const step = (f0 * (k + 1) * 4096) / RATE, dg = (goal - h.now) / BLOCK;
      let ph = h.ph, g = h.now;
      for (let i = s; i < s + BLOCK && i < n; i++) { ph += step; if (ph >= 4096) ph -= 4096; g += dg; out[i] += SINE[ph | 0] * g; }
      h.ph = ph; h.now = goal;
    });
    const chiff = K.air.chiff * Math.exp(-(((t - 0.03) / 0.03) ** 2)), level = (K.air.level * air * Math.min(1, t / 0.05) + chiff) * 3;
    for (let i = s; i < s + BLOCK && i < n; i++) { // air through the hole, stronger once each turn of the wave
      flow += f0 / RATE; if (flow >= 1) flow--;
      a += a1 * (r.next() * 2 - 1 - a); b += b1 * (a - b);
      out[i] += (a - b) * level * (0.65 + 0.35 * SINE[(flow * 4096) | 0]);
    }
    if ((s / BLOCK) % 24 === 0) yield;
  }
  const from = Math.round(HELD[0] * RATE), to = Math.round(HELD[1] * RATE), melt = Math.round(MELT * RATE);
  for (let i = 0; i < melt; i++) { const k = (i + 1) / melt; out[to - melt + i] = out[to - melt + i] * Math.cos((k * Math.PI) / 2) + out[from - melt + i] * Math.sin((k * Math.PI) / 2); }
  let top = 0;
  for (const v of out) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= 0.8 / top;
  return { rate: RATE, chans: [out] };
}
