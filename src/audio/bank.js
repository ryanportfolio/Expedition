// Sounds worked out once and kept as buffers: plucked strings, struck bars, drums, the room, the long
// loops of sea, wind, leaves, voices, crickets, fire and rain, spoken words (src/audio/throats.js) and
// blows on wood, stone, grain and water (src/audio/matter.js). Everything is computed from
// seeded noise and small models of strings and bars; there are no recordings.
//
// Each recipe is a generator that yields now and then, so warm(ms) can build the bank a slice per
// frame. get(name) finishes a buffer at once when it is needed before its turn.
import { createRng } from '../engine/rng.js';
import { person, giant, PEOPLE_WORDS, GIANT_WORDS, SPEAKERS } from './throats.js';
import { matter, TAKES } from './matter.js';

const TAU = Math.PI * 2;
const RATE = 32000; // strings, bars, drums
const LOOP_RATE = 24000; // the long loops
const YIELD = 3000; // samples between two yields

/** Strings and bars are built every third semitone; the notes between play a neighbour a little faster or slower. */
export const NOTE_STEP = 3;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function normalize(chans, peak) {
  let top = 0;
  for (const c of chans) for (let i = 0; i < c.length; i++) top = Math.max(top, Math.abs(c[i]));
  if (top > 0) for (const c of chans) for (let i = 0; i < c.length; i++) c[i] *= peak / top;
}
function fadeEnd(d, n) { for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n; }

/** A plucked string: a pluck-shaped pulse with a little noise in it runs round a damped loop, then through a wooden body. */
function* string(midi, { ring, damp, noisy, pick, seconds, body, scratch }) {
  const f = hz(midi), n = Math.round(seconds * RATE), out = new Float32Array(n), rng = createRng(midi * 977 + 5);
  const period = RATE / f, rem = period - damp;
  let whole = Math.floor(rem), frac = rem - whole;
  if (frac < 0.1) { whole--; frac++; }
  const ap = (1 - frac) / (1 + frac), g = 10 ** (-3 / (f * ring * (1 - 0.35 * Math.min(1, Math.max(0, (midi - 50) / 40)))));
  const size = whole + 2, line = new Float32Array(size), P = Math.max(4, Math.round(period));
  const burst = new Float32Array(P);
  let lp = 0;
  for (let i = 0; i < P; i++) { // the shape a finger leaves, a peak at the pick point
    const u = i / P, tri = u < pick ? u / pick : (1 - u) / (1 - pick);
    lp += 0.7 * ((rng.next() * 2 - 1) - lp);
    burst[i] = (tri * 2 - 1) * (1 - noisy) + lp * 2 * noisy;
  }
  let mean = 0;
  for (const v of burst) mean += v / P;
  let w = 0, last = 0, apx = 0, apy = 0;
  // two broad resonances of a small wooden box
  const res = [[118, 0.992], [236, 0.986]].map(([rf, r]) => ({ a: 2 * r * Math.cos((TAU * rf) / RATE), b: -r * r, y1: 0, y2: 0 }));
  for (let i = 0; i < n; i++) {
    const d = line[(w - whole + size) % size];
    const soft = (1 - damp) * d + damp * last;
    last = d;
    const a = ap * soft + apx - ap * apy;
    apx = soft; apy = a;
    const v = (i < P ? burst[i] - mean : 0) + g * a;
    line[w] = v;
    w = (w + 1) % size;
    let box = 0;
    for (const q of res) { const y = v * 0.02 + q.a * q.y1 + q.b * q.y2; q.y2 = q.y1; q.y1 = y; box += y; }
    out[i] = v + box * body;
    if (i % YIELD === 0) yield;
  }
  const attack = Math.round(0.0015 * RATE);
  for (let i = 0; i < attack; i++) out[i] *= i / attack;
  let hp = 0, top = 0; // the finger leaving the string
  for (const v of out) top = Math.max(top, Math.abs(v));
  const nail = Math.round(0.022 * RATE);
  for (let i = 0; i < nail; i++) { const w = rng.next() * 2 - 1; hp += 0.3 * (w - hp); out[i] += (w - hp) * scratch * top * Math.min(1, i / 30) * Math.exp((-3.5 * i) / nail); }
  fadeEnd(out, Math.round(0.25 * RATE));
  normalize([out], 0.8);
  return { rate: RATE, chans: [out] };
}

/** A struck bar: a few pure tones that die at their own speeds, with the tap of the mallet. */
function* bar(midi, { modes, tap, seconds, attack = 0.002 }) {
  const f = hz(midi), n = Math.round(seconds * RATE), out = new Float32Array(n), rng = createRng(midi * 131 + 9);
  for (const [ratio, amp, t60] of modes) {
    if (f * ratio > RATE * 0.42) continue;
    const w = (TAU * f * ratio) / RATE, k = 10 ** (-3 / (t60 * RATE));
    let e = amp;
    for (let i = 0; i < n; i++) { out[i] += e * Math.sin(w * i); e *= k; if (i % YIELD === 0) yield; }
  }
  let lp = 0;
  const tn = Math.round(0.012 * RATE);
  for (let i = 0; i < tn; i++) { lp += 0.3 * ((rng.next() * 2 - 1) - lp); out[i] += lp * tap * (1 - i / tn); }
  const an = Math.max(1, Math.round(attack * RATE));
  for (let i = 0; i < an; i++) out[i] *= i / an;
  fadeEnd(out, Math.round(0.1 * RATE));
  normalize([out], 0.8);
  return { rate: RATE, chans: [out] };
}

/** Hand drum: a skin that drops a little in pitch as it settles, and the slap of the palm. */
function* skin({ f, drop, ring, slap, slapTone, seconds }) {
  const n = Math.round(seconds * RATE), out = new Float32Array(n), rng = createRng(Math.round(f * 7));
  const ph = [0, 0, 0], modes = [[1, 1, 1], [1.59, 0.4, 0.55], [2.3, 0.2, 0.35]];
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, bend = 1 + drop * Math.exp(-t * 28);
    let v = 0;
    modes.forEach(([r, a, d], m) => { ph[m] += (TAU * f * r * bend) / RATE; v += a * Math.sin(ph[m]) * Math.exp((-6.9 * t) / (ring * d)); });
    lp += slapTone * ((rng.next() * 2 - 1) - lp);
    out[i] = (v * 0.7 + lp * slap * Math.exp(-t * 90)) * Math.min(1, i / 40);
    if (i % YIELD === 0) yield;
  }
  fadeEnd(out, Math.round(0.05 * RATE));
  normalize([out], 0.8);
  return { rate: RATE, chans: [out] };
}

/** Seeds in a gourd: a soft rush that rises and stops. */
function* seeds() {
  const n = Math.round(0.16 * RATE), out = new Float32Array(n), rng = createRng(77);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, w = rng.next() * 2 - 1;
    a += 0.75 * (w - a); b += 0.35 * (a - b); // between two low-passes: a band round 4 kHz
    out[i] = (a - b) * (t < 0.035 ? (t / 0.035) ** 2 : Math.exp(-(t - 0.035) * 38));
    if (i % YIELD === 0) yield;
  }
  fadeEnd(out, 200);
  normalize([out], 0.6);
  return { rate: RATE, chans: [out] };
}

/** The room: two seconds of dying noise that gets darker, different in each ear.
 * At the context's own rate: a convolver takes no other. */
function* room(rate) {
  const n = Math.round(2.4 * rate), chans = [];
  for (let c = 0; c < 2; c++) {
    const d = new Float32Array(n), rng = createRng(4100 + c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate, cut = 1 - Math.exp((-TAU * (2100 * Math.exp(-t * 1.5) + 200)) / rate);
      lp += cut * ((rng.next() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t * 2.9) * Math.min(1, t / 0.012);
      if (i % YIELD === 0) yield;
    }
    for (const [at, g] of [[0.013, 0.5], [0.021, -0.4], [0.034, 0.32], [0.047, -0.25]]) d[Math.round((at + c * 0.0037) * rate)] += g * 0.6;
    fadeEnd(d, rate >> 3);
    let e = 0;
    for (let i = 0; i < n; i++) e += d[i] * d[i];
    const k = 1 / Math.sqrt(e);
    for (let i = 0; i < n; i++) d[i] *= k;
    chans.push(d);
  }
  return { rate: rate, chans };
}

/** A stereo loop without a seam: `make(c)` returns the sample function of ear c; the end melts into the start. */
function* loop(seconds, peak, make) {
  const n = Math.round(seconds * LOOP_RATE), x = Math.round(1.2 * LOOP_RATE), chans = [];
  for (let c = 0; c < 2; c++) {
    const next = make(c), raw = new Float32Array(n + x), d = new Float32Array(n);
    for (let i = 0; i < n + x; i++) { raw[i] = next(i / LOOP_RATE); if (i % YIELD === 0) yield; }
    for (let i = 0; i < n; i++) d[i] = raw[i];
    for (let i = 0; i < x; i++) { const u = (i / x) * (Math.PI / 2); d[i] = raw[i] * Math.sin(u) + raw[n + i] * Math.cos(u); }
    chans.push(d);
  }
  normalize(chans, peak);
  return { rate: LOOP_RATE, chans };
}
const pole = (f) => 1 - Math.exp((-TAU * f) / LOOP_RATE);
/** Smooth wandering value in 0..1: a new target every `every` seconds. */
function wander(rng, every) {
  let a = rng.next(), b = rng.next(), t0 = 0;
  return (t) => {
    while (t - t0 >= every) { t0 += every; a = b; b = rng.next(); }
    const u = (t - t0) / every;
    return a + (b - a) * (u * u * (3 - 2 * u));
  };
}
/** Two-pole resonator that can move. */
function reson() {
  let y1 = 0, y2 = 0, hz = 0, r = 0, c = 0;
  return (x, f, bw) => {
    if (Math.abs(f - hz) > 1) { hz = f; r = Math.exp((-Math.PI * bw) / LOOP_RATE); c = 2 * r * Math.cos((TAU * f) / LOOP_RATE); }
    const y = x * (1 - r) + c * y1 - r * r * y2;
    y2 = y1; y1 = y;
    return y;
  };
}

const LOOPS = {
  /** Waves that come in at uneven times, darken as they draw back, over a low bed. */
  sea: () => loop(19, 0.7, (c) => {
    const rng = createRng(610 + c), waves = [[0.4, 5.6, 1], [4.1, 6.4, 0.75], [8.9, 5.2, 0.95], [12.2, 6.8, 0.65], [16.3, 5.4, 0.85], [19.4, 5.6, 1]];
    let lp = 0, lo = 0, hi = 0;
    return (t) => {
      let e = 0;
      for (const [at, len, k] of waves) {
        const u = (t - at - c * 0.22) / len;
        if (u > 0 && u < 1) e += k * (u < 0.34 ? (u / 0.34) ** 2 : ((1 - u) / 0.66) ** 1.7);
      }
      const w = rng.next() * 2 - 1;
      lp += pole(350 + 2300 * e) * (w - lp);
      hi += pole(180) * (lp - hi);
      lo += pole(150) * (w - lo);
      return (lp - hi) * (0.12 + 0.9 * e) + lo * 0.55;
    };
  }),
  /** Wind over open ground: two bands that wander, no whistle. */
  wind: () => loop(23, 0.6, (c) => {
    const rng = createRng(720 + c), gust = wander(createRng(73), 2.9), f1 = wander(createRng(74 + c), 2.1), a = reson(), b = reson();
    let lp = 0;
    return (t) => {
      const w = rng.next() * 2 - 1, g = gust(t);
      lp += pole(900) * (w - lp);
      return (a(lp, 170 + 130 * g, 190) * 1.2 + b(lp, 360 + 260 * f1(t), 330) * (0.25 + 0.5 * g)) * (0.35 + 0.65 * g);
    };
  }),
  /** Leaves: a dry, soft rush in gusts. */
  leaves: () => loop(17, 0.5, (c) => {
    const rng = createRng(810 + c), gust = wander(createRng(83 + c), 1.6), fine = wander(createRng(85 + c), 0.19);
    let a = 0, b = 0;
    return (t) => {
      const w = rng.next() * 2 - 1, g = gust(t);
      a += pole(4200) * (w - a); b += pole(1300) * (a - b);
      return (a - b) * (0.12 + 0.88 * g * g) * (0.6 + 0.4 * fine(t));
    };
  }),
  /** People at a distance: ten talkers whose words cannot be made out. */
  murmur: () => loop(21, 0.6, (c) => {
    const rng = createRng(905), V = [[640, 1150], [480, 880], [400, 1900], [330, 760], [560, 1650]];
    const people = Array.from({ length: 10 }, (_, i) => ({ f: [118, 142, 208, 236, 164, 262, 128, 224, 190, 290][i], pan: rng.next(), t0: rng.next() * 3, on: 0, len: 0.2, v: V[0], ph: 0, k: 0, tilt: 0, left: 0, a: reson(), b: reson(), r: createRng(1200 + i) }));
    let lp = 0;
    return (t) => {
      let out = 0;
      for (const p of people) {
        if (t >= p.t0) { // next syllable, or a breath between two sentences
          if (p.left <= 0) { p.left = 3 + p.r.int(8); p.k = 0; p.on = t; p.len = 0; p.t0 = t + 0.6 + p.r.next() * 2.6; } else {
            p.left--; p.on = t; p.len = 0.1 + p.r.next() * 0.15; p.t0 = t + p.len + 0.02 + p.r.next() * 0.06; p.v = p.r.pick(V); p.k = 0.5 + 0.5 * p.r.next(); p.tilt = p.r.next() * 0.25 - 0.13 - (p.left === 0 ? 0.12 : 0);
          }
        }
        const u = p.len > 0 ? (t - p.on) / p.len : 1, e = u < 1 ? Math.sin(Math.PI * u) ** 0.8 * p.k : 0;
        p.ph += (p.f * (1 + p.tilt * Math.min(1, u))) / LOOP_RATE;
        if (p.ph >= 1) p.ph--;
        const src = (e > 0 ? (p.ph < 0.35 ? p.ph / 0.35 : (1 - p.ph) / 0.65) * 2 - 1 : 0) * e;
        out += (p.a(src, p.v[0], 110) + p.b(src, p.v[1], 160) * 0.7) * (c ? p.pan : 1 - p.pan) * (0.6 + 0.4 * (p.f > 180 ? 0.8 : 1));
      }
      lp += pole(1700) * (out - lp);
      return lp;
    };
  }),
  /** Three crickets that keep their own time. */
  crickets: () => loop(16, 0.35, (c) => {
    const bugs = [[3850, 1.34, 3, 0.2, 0.9], [4270, 1.71, 4, 0.85, 0.7], [3560, 2.27, 2, 0.5, 0.5]], rng = createRng(1010), lull = bugs.map(() => wander(createRng(rng.int(1e6)), 3.3));
    return (t) => {
      let out = 0;
      bugs.forEach(([f, every, n, pan, k], i) => {
        const u = (t + i * 0.37) % every, j = Math.floor(u / 0.052);
        if (j >= n) return;
        const v = (u - j * 0.052) / 0.036;
        if (v < 1) out += Math.sin(TAU * f * (1 + 0.012 * v) * t) * Math.sin(Math.PI * v) ** 2 * k * (c ? pan : 1 - pan) * Math.min(1, lull[i](t) * 1.8);
      });
      return out;
    };
  }),
  /** Fire: a low flutter with sparse cracks of different sizes. */
  fire: () => loop(13, 0.7, (c) => {
    const rng = createRng(1110 + c), flut = wander(createRng(1113 + c), 0.11), r = reson();
    let lo = 0, lo2 = 0, e = 0, f = 1800;
    return (t) => {
      const w = rng.next() * 2 - 1;
      lo += pole(320) * (w - lo); lo2 += pole(90) * (lo - lo2);
      if (rng.next() < 7.5 / LOOP_RATE) { e = 0.25 + rng.next() ** 3 * 1.5; f = 900 + rng.next() * 2600; }
      e *= 0.985;
      return (lo - lo2) * (0.7 + 1.1 * flut(t)) + r(w * e, f * 0.7, 700) * 0.8;
    };
  }),
  /** Rain on earth and leaves: a soft bed with separate drops in it. */
  rain: () => loop(15, 0.55, (c) => {
    const rng = createRng(1210 + c), sway = wander(createRng(1214), 1.7), drops = Array.from({ length: 5 }, () => ({ e: 0, f: 1500, r: reson() }));
    let a = 0, b = 0;
    return (t) => {
      const w = rng.next() * 2 - 1;
      a += pole(4800) * (w - a); b += pole(700) * (a - b);
      let out = (a - b) * (0.3 + 0.12 * sway(t));
      if (rng.next() < 42 / LOOP_RATE) { const d = drops[rng.int(5)]; d.e = 0.3 + rng.next(); d.f = 900 + rng.next() * 2100; }
      for (const d of drops) { d.e *= 0.985; out += d.r(w * d.e, d.f, 900) * 0.5; }
      return out;
    };
  }),
};

const TONES = {
  lute: (m) => string(m, { ring: 2.4, damp: 0.21, noisy: 0.5, pick: 0.16, seconds: 2.4, body: 1.5, scratch: 0.13 }),
  harp: (m) => string(m, { ring: 4.4, damp: 0.17, noisy: 0.3, pick: 0.3, seconds: 3.6, body: 0.8, scratch: 0.06 }),
  thumb: (m) => bar(m, { modes: [[1, 1, 1.0], [1.006, 0.3, 1.3], [2.72, 0.13, 0.3], [5.42, 0.09, 0.12], [6.3, 0.05, 0.08]], tap: 0.5, seconds: 1.4, attack: 0.005 }),
  slats: (m) => bar(m, { modes: [[1, 1, 0.55], [2.76, 0.12, 0.16], [3.93, 0.2, 0.14], [9.1, 0.04, 0.05]], tap: 0.7, seconds: 1.0 }),
  glass: (m) => bar(m, { modes: [[1, 1, 3.2], [1.004, 0.4, 2.6], [2.76, 0.1, 0.9], [5.4, 0.03, 0.4]], tap: 0.08, seconds: 3.2, attack: 0.012 }),
};
const HITS = {
  doum: () => skin({ f: 72, drop: 0.35, ring: 0.7, slap: 0.35, slapTone: 0.12, seconds: 0.8 }),
  tak: () => skin({ f: 215, drop: 0.12, ring: 0.2, slap: 0.8, slapTone: 0.3, seconds: 0.25 }),
  seeds,
  room,
};

/** Notes each string or bar is built for (the range the themes use), highest priority first. */
export const RANGES = { harp: [36, 87], lute: [36, 84], thumb: [54, 96], glass: [60, 96], slats: [48, 90] };
export const near = (tone, midi) => { const [lo, hi] = RANGES[tone]; return Math.min(hi, Math.max(lo, lo + Math.round((midi - lo) / NOTE_STEP) * NOTE_STEP)); };

function recipe(name, rate) {
  const [kind, m] = name.split(':');
  if (kind === 'say') { const [word, i] = m.split('/'); return person(word, +i); }
  if (kind === 'giant') { const [word, i] = m.split('/'); return giant(word, +i); }
  if (kind in TAKES) return matter(kind, +m);
  if (m !== undefined) return TONES[kind](+m);
  return (LOOPS[kind] ?? HITS[kind])(rate);
}

/** One sound worked out from start to end: { rate, chans }. */
export function bake(name, rate) {
  const g = recipe(name, rate);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

// The bank being built by src/audio/bank-worker.js, or null where that is not to be had: then warm()
// builds it on the main thread, a slice per frame. made: finished sounds no context has taken yet.
let ahead = null;
/** Starts building the bank in a worker, for contexts of sample rate `rate`; before there is one, so that
 * it is ready when the player's first press opens the sound. */
export function bakeAhead(rate) {
  if (ahead || typeof Worker === 'undefined') return;
  try {
    const worker = new Worker(new URL('./bank-worker.js', import.meta.url), { type: 'module' });
    const mine = ahead = { rate, made: new Map(), done: false, first: (names) => worker.postMessage({ first: names }) };
    worker.onmessage = ({ data }) => {
      if (data.done) { mine.done = true; worker.terminate(); } else mine.made.set(data.name, data);
    };
    worker.onerror = () => { worker.terminate(); ahead = null; };
    worker.postMessage({ rate, names: wholeBank() });
  } catch { ahead = null; }
}

const banks = new WeakMap();
/** Every sound in the bank, the most needed first. */
function wholeBank() {
  const todo = ['room', 'doum', 'tak', 'seeds'];
  for (let i = 0; i < 18; i++) for (const tone of ['harp', 'lute']) { // from the middle of the range outward
    const [lo, hi] = RANGES[tone], mid = near(tone, 60), m = mid + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * NOTE_STEP;
    if (m >= lo && m <= hi) todo.push(`${tone}:${m}`);
  }
  todo.push('wind');
  for (const [id, n] of Object.entries(TAKES)) for (let i = 0; i < n; i++) todo.push(`${id}:${i}`);
  for (const w of PEOPLE_WORDS) for (let i = 0; i < SPEAKERS; i++) todo.push(`say:${w}/${i}`);
  for (const w of GIANT_WORDS) for (let i = 0; i < 2; i++) todo.push(`giant:${w}/${i}`);
  todo.push('sea', 'leaves', 'murmur', 'crickets', 'fire', 'rain');
  for (const tone of ['thumb', 'glass', 'slats']) for (let m = RANGES[tone][0]; m <= RANGES[tone][1]; m += NOTE_STEP) todo.push(`${tone}:${m}`);
  return todo;
}

/** The buffers of one audio context. */
export function bankOf(ctx) {
  let bank = banks.get(ctx);
  if (bank) return bank;
  const done = new Map(), started = new Map(), todo = wholeBank();
  /** The worker's bank, for the context that plays to the player. One that renders to a file builds its own,
   * so what it gives never depends on how far the worker has come. */
  const live = !ctx.startRendering, helper = () => (live && ahead?.rate === ctx.sampleRate ? ahead : null);

  const finish = (name, { rate, chans }) => {
    const b = ctx.createBuffer(chans.length, chans[0].length, rate);
    chans.forEach((c, i) => b.copyToChannel(c, i));
    done.set(name, b);
    started.delete(name);
    return b;
  };
  bank = {
    has: (name) => done.has(name) || !!helper()?.made.has(name),
    /** The buffer, built now if it is not there yet. */
    get(name) {
      if (done.has(name)) return done.get(name);
      const h = helper(), made = h?.made.get(name);
      if (made) { h.made.delete(name); return finish(name, made); }
      const g = started.get(name) ?? recipe(name, ctx.sampleRate);
      let r = g.next();
      while (!r.done) r = g.next();
      return finish(name, r.value);
    },
    /** { buffer, rate } to play `midi` on `tone`. */
    note(tone, midi) {
      let m = near(tone, midi);
      // a neighbour that is ready beats a note that would hold up the frame
      if (!bank.has(`${tone}:${m}`)) m = [m - NOTE_STEP, m + NOTE_STEP, m - 2 * NOTE_STEP, m + 2 * NOTE_STEP].find((k) => bank.has(`${tone}:${k}`)) ?? m;
      return { buffer: bank.get(`${tone}:${m}`), rate: 2 ** ((midi - m) / 12) };
    },
    /** One of these buffers: `first` when it is there, else any that is, else `first` built now. */
    oneOf(names, first) { return bank.get(bank.has(first) ? first : names.find(bank.has) ?? first); },
    /** These next: what the coming piece of music needs. */
    want(names) { const now = [...new Set(names)].filter((n) => !done.has(n)); todo.unshift(...now); if (now.length && helper() && !helper().done) helper().first(now); },
    /** Spends about `ms` on what is not built yet. Returns whether everything is. */
    warm(ms) {
      const end = performance.now() + ms, h = helper();
      if (h) { // take over what the worker has finished: get() finds the rest at once, so there is no hurry
        const end = performance.now() + Math.min(ms, 1);
        for (const [name, made] of h.made) {
          h.made.delete(name);
          if (!done.has(name)) finish(name, made);
          if (performance.now() >= end) return false;
        }
        return h.done;
      }
      while (todo.length) {
        const name = todo[0];
        if (done.has(name)) { todo.shift(); continue; }
        let g = started.get(name);
        if (!g) started.set(name, (g = recipe(name, ctx.sampleRate)));
        while (performance.now() < end) {
          const r = g.next();
          if (r.done) { finish(name, r.value); todo.shift(); break; }
        }
        if (performance.now() >= end) return false;
      }
      return true;
    },
  };
  banks.set(ctx, bank);
  return bank;
}
