// The players: how each instrument of a piece (src/audio/score.js) sounds. Everything but the held
// chords comes from the bank; here a note gets its length, its strength and its way of starting.
import { bankOf } from './bank.js';
import { HELD } from './breath.js';
import { TAKES } from './matter.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const waves = new WeakMap();
const HARMONICS = { held: [0, 1, 0.42, 0.24, 0.1, 0.07, 0.04, 0.025, 0.012] };
function wave(ctx, name) {
  let w = waves.get(ctx);
  if (!w) waves.set(ctx, (w = {}));
  return (w[name] ??= ctx.createPeriodicWave(new Float32Array(HARMONICS[name].length), Float32Array.from(HARMONICS[name])));
}
const LEVEL = { harp: 0.5, lute: 0.5, thumb: 0.4, glass: 0.28, slats: 0.44, bowl: 0.34, doum: 0.42, tak: 0.17, seeds: 0.09, bells: 0.07, claps: 0.36, flute: 0.17, reed: 0.15, fiddle: 0.15, pad: 0.021 };
const WET = { harp: 0.4, lute: 0.26, thumb: 0.34, glass: 0.6, slats: 0.3, bowl: 0.55, doum: 0.16, tak: 0.24, seeds: 0.12, bells: 0.3, claps: 0.2, flute: 0.5, reed: 0.45, fiddle: 0.3, pad: 0.55 };
const HOLDS = new Set(['flute', 'reed', 'fiddle']);

/** A few numbers in 0..1 from a note, so no two notes are blown or plucked alike and a render repeats. */
const unit = (n, k) => { const x = Math.sin(n.t * 91.7 + n.midi * 3.1 + k * 17.3) * 43758.5; return x - Math.floor(x); };

/** Plays note `n` at time t into `desk` = { dry, room } (gain nodes of one piece). */
export function playNote(ctx, desk, n, t) {
  const panner = ctx.createStereoPanner(), amp = ctx.createGain(), send = ctx.createGain(), level = LEVEL[n.inst] * n.vel ** 1.3 * (n.inst === 'pad' ? 1 : 0.84 + 0.32 * unit(n, 11));
  panner.pan.value = n.pan;
  send.gain.value = WET[n.inst];
  amp.connect(panner);
  panner.connect(desk.dry);
  panner.connect(send);
  send.connect(desk.room);
  if (HOLDS.has(n.inst)) blow(ctx, amp, n, t, level);
  else if (n.inst === 'pad') hold(ctx, amp, n, t, level);
  else if (n.inst === 'claps') claps(ctx, amp, n, t, level);
  else strike(ctx, amp, n, t, level);
}

function strike(ctx, amp, n, t, level) {
  const s = ctx.createBufferSource(), drum = n.midi === 0, f = ctx.createBiquadFilter();
  const { buffer, rate } = drum ? { buffer: bankOf(ctx).get(n.inst), rate: 1 + (n.vel - 0.4) * 0.06 } : bankOf(ctx).note(n.inst, n.midi, unit(n, 13));
  s.buffer = buffer;
  s.playbackRate.value = rate * (drum ? 1 : 1 + (unit(n, 14) - 0.5) * 0.0035); // nobody is quite in tune
  f.type = 'lowpass'; // a soft pluck is duller, not just quieter
  f.frequency.value = drum ? 4200 : (n.dark ? 420 + hz(n.midi) * 2 : 1400 + 7600 * n.vel + hz(n.midi) * 1.5) * (0.8 + 0.4 * unit(n, 12)) * (n.midi < 53 && !drum ? 0.6 : 1);
  f.Q.value = 0.3;
  if (n.inst === 'harp' || n.inst === 'lute') { // the box answers each note a little differently
    const box = ctx.createBiquadFilter();
    box.type = 'peaking';
    const deep = n.midi < 53; // a small box is thin down there: give the low strings their body back
    box.frequency.value = deep ? hz(n.midi) : 170 + 420 * unit(n, 9);
    box.Q.value = deep ? 0.6 : 1.4;
    box.gain.value = deep ? 5.5 : -4 + 8 * unit(n, 10);
    s.connect(box);
    box.connect(f);
  } else s.connect(f);
  f.connect(amp);
  amp.gain.value = level;
  if (n.mute) amp.gain.setTargetAtTime(0, t + 0.05, 0.045); // the palm on the strings
  s.start(t);
}

/** A bar of clapping: a handful of people, not quite together. */
function claps(ctx, amp, n, t, level) {
  amp.gain.value = level;
  for (let i = 0; i < 8; i++) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = bankOf(ctx).get(`clap:${Math.floor(unit(n, 40 + i) * TAKES.clap)}`);
    s.playbackRate.value = 0.62 + 0.62 * unit(n, 50 + i);
    g.gain.value = 0.15 + 0.7 * unit(n, 60 + i) ** 1.5;
    p.pan.value = (i / 7) * 1.5 - 0.75;
    s.connect(g); g.connect(p); p.connect(amp);
    s.start(t + 0.1 * unit(n, 70 + i) ** 1.2);
  }
}

/** A held note. One that runs on from the note before starts past the breath or the bite of the bow. */
function blow(ctx, amp, n, t, level) {
  const slur = n.from != null, end = t + Math.max(0.1, n.len * (n.inst === 'fiddle' ? (n.len < 0.4 ? 0.62 + 0.36 * unit(n, 7) : 0.95) : n.len > 0.7 ? 0.95 : 0.93)), s = ctx.createBufferSource();
  const { buffer, rate } = bankOf(ctx).note(n.inst, n.midi, unit(n, 13)), tune = rate * (1 + (unit(n, 14) - 0.5) * 0.005), low = ctx.createBiquadFilter(), crest = t + n.len * (0.3 + 0.3 * unit(n, 5));
  s.buffer = buffer;
  s.loop = true;
  s.loopStart = HELD[0];
  s.loopEnd = HELD[1];
  s.playbackRate.setValueAtTime(slur ? tune * 2 ** ((n.from - n.midi) / 12) : tune, t);
  if (slur) s.playbackRate.exponentialRampToValueAtTime(tune, t + 0.05);
  low.type = 'lowpass'; // stronger is brighter, and a long note opens and closes
  low.Q.value = 0.3;
  const open = (n.inst === 'fiddle' ? 1700 + 2600 * n.vel : 1500 + 3600 * n.vel) * (0.85 + 0.3 * unit(n, 6));
  low.frequency.setValueAtTime(open * 0.7, t);
  low.frequency.linearRampToValueAtTime(open, crest);
  low.frequency.linearRampToValueAtTime(open * 0.6, end);
  s.connect(low);
  low.connect(amp);
  const g = amp.gain, long = n.len > 0.6;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(level * (long ? 0.78 : 1), t + (slur ? 0.035 : 0.012));
  if (long) g.linearRampToValueAtTime(level, crest);
  g.linearRampToValueAtTime(level * (long ? 0.6 : 0.85), Math.max((long ? crest : t + 0.035) + 0.01, end - 0.05));
  g.setTargetAtTime(0, Math.max(t + 0.05, end - 0.04), n.inst === 'fiddle' ? 0.03 : long ? 0.075 : 0.035);
  s.start(t, slur ? 0.16 : 0);
  s.stop(end + 0.5);
}

function hold(ctx, amp, n, t, level) {
  const f = hz(n.midi), rise = Math.min(1.6, n.len * 0.5), end = t + n.len, low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.4;
  low.frequency.setValueAtTime(300 + f * 0.6, t);
  low.frequency.linearRampToValueAtTime(700 + f * 2.4, t + n.len * 0.6);
  low.frequency.linearRampToValueAtTime(300 + f * 0.6, end + 2);
  low.connect(amp);
  for (const [i, cents] of (n.beat ? [-13, 0, 11] : [-9, 1, 8]).entries()) { // `beat`: two voices that rub
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave(ctx, 'held'));
    o.frequency.value = f;
    o.detune.setValueAtTime(cents, t); // each player drifts a little on their own
    o.detune.linearRampToValueAtTime(cents + 9 * (unit(n, 30 + i) - 0.5), t + n.len * 0.5);
    o.detune.linearRampToValueAtTime(cents + 9 * (unit(n, 33 + i) - 0.5), end + 1);
    o.connect(low);
    o.start(t);
    o.stop(end + 3.2);
  }
  const g = amp.gain;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(level, t + rise);
  g.setValueAtTime(level, end);
  g.setTargetAtTime(0, end, 0.75);
}
