// The players: how each instrument of a piece (src/audio/score.js) sounds. Strings, bars and drums come
// from the bank; the flute, the reed and the held notes are oscillators shaped while they play.
import { bankOf } from './bank.js';
import { noiseBuffers } from './synth.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const waves = new WeakMap();
const HARMONICS = {
  flute: [0, 1, 0.3, 0.1, 0.045, 0.012],
  reed: [0, 1, 0.12, 0.46, 0.07, 0.18, 0.04, 0.07, 0.02, 0.03],
  held: [0, 1, 0.42, 0.24, 0.1, 0.07, 0.04, 0.025, 0.012],
};
function wave(ctx, name) {
  let w = waves.get(ctx);
  if (!w) waves.set(ctx, (w = {}));
  return (w[name] ??= ctx.createPeriodicWave(new Float32Array(HARMONICS[name].length), Float32Array.from(HARMONICS[name])));
}
const LEVEL = { harp: 0.58, lute: 0.56, thumb: 0.42, glass: 0.3, wood: 0.44, doum: 0.42, tak: 0.3, seeds: 0.2, flute: 0.16, reed: 0.13, pad: 0.028 };
const WET = { harp: 0.4, lute: 0.26, thumb: 0.34, glass: 0.6, wood: 0.3, doum: 0.16, tak: 0.24, seeds: 0.12, flute: 0.55, reed: 0.5, pad: 0.55 };

/** Plays note `n` at time t into `desk` = { dry, room } (gain nodes of one piece). */
export function playNote(ctx, desk, n, t) {
  const panner = ctx.createStereoPanner(), amp = ctx.createGain(), send = ctx.createGain(), level = LEVEL[n.inst] * n.vel ** 1.3;
  panner.pan.value = n.pan;
  send.gain.value = WET[n.inst];
  amp.connect(panner);
  panner.connect(desk.dry);
  panner.connect(send);
  send.connect(desk.room);
  if (n.inst === 'flute' || n.inst === 'reed') blow(ctx, amp, n, t, level);
  else if (n.inst === 'pad') hold(ctx, amp, n, t, level);
  else strike(ctx, amp, n, t, level);
}

function strike(ctx, amp, n, t, level) {
  const s = ctx.createBufferSource(), drum = n.midi === 0, f = ctx.createBiquadFilter();
  const { buffer, rate } = drum ? { buffer: bankOf(ctx).get(n.inst), rate: 1 + (n.vel - 0.4) * 0.06 } : bankOf(ctx).note(n.inst, n.midi);
  s.buffer = buffer;
  s.playbackRate.value = rate;
  f.type = 'lowpass'; // a soft pluck is duller, not just quieter
  f.frequency.value = drum ? 7000 : 1400 + 7600 * n.vel + hz(n.midi) * 1.5;
  f.Q.value = 0.3;
  s.connect(f);
  f.connect(amp);
  amp.gain.value = level;
  s.start(t);
}

function blow(ctx, amp, n, t, level) {
  const f = hz(n.midi), reed = n.inst === 'reed', end = t + Math.max(0.16, n.len * 0.97), o = ctx.createOscillator();
  const wait = Math.min(0.3, n.len * 0.4);
  o.setPeriodicWave(wave(ctx, n.inst));
  o.frequency.setValueAtTime(f * (reed ? 0.985 : 0.978), t); // slides up into the note
  o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
  const vib = ctx.createOscillator(), depth = ctx.createGain();
  vib.frequency.value = reed ? 4.3 : 4.9;
  depth.gain.setValueAtTime(0, t);
  depth.gain.setValueAtTime(0, t + wait);
  depth.gain.linearRampToValueAtTime(f * (reed ? 0.004 : 0.0055), t + wait + 0.5);
  vib.connect(depth);
  depth.connect(o.frequency);
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(reed ? 700 : 1500, t);
  low.frequency.linearRampToValueAtTime((reed ? 1100 : 2300) + f, t + 0.12);
  o.connect(low);
  low.connect(amp);
  // breath: strongest as the note starts
  const air = ctx.createBufferSource(), band = ctx.createBiquadFilter(), puff = ctx.createGain();
  air.buffer = noiseBuffers(ctx).white;
  air.loop = true;
  band.type = 'bandpass';
  band.frequency.value = Math.min(6000, f * 2);
  band.Q.value = 1.6;
  puff.gain.setValueAtTime(0, t);
  puff.gain.linearRampToValueAtTime(reed ? 0.1 : 0.3, t + 0.03);
  puff.gain.setTargetAtTime(reed ? 0.03 : 0.085, t + 0.05, 0.06);
  air.connect(band);
  band.connect(puff);
  puff.connect(amp);
  const g = amp.gain;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(level, t + 0.065);
  g.linearRampToValueAtTime(level * 0.82, t + Math.max(0.1, n.len * 0.5));
  g.setTargetAtTime(0, end - 0.05, 0.055);
  o.start(t); vib.start(t); air.start(t, (n.midi * 0.13) % 2);
  for (const x of [o, vib, air]) x.stop(end + 0.4);
}

function hold(ctx, amp, n, t, level) {
  const f = hz(n.midi), rise = Math.min(1.6, n.len * 0.5), end = t + n.len, low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.4;
  low.frequency.setValueAtTime(300 + f * 0.6, t);
  low.frequency.linearRampToValueAtTime(700 + f * 2.4, t + n.len * 0.6);
  low.frequency.linearRampToValueAtTime(300 + f * 0.6, end + 2);
  low.connect(amp);
  for (const cents of [-6, 5]) {
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave(ctx, 'held'));
    o.frequency.value = f;
    o.detune.value = cents;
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
