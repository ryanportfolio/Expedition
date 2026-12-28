// The players: how each instrument of a piece (src/audio/score.js) sounds. Strings, bars and drums come
// from the bank; the flute, the reed and the held notes are oscillators shaped while they play.
import { bankOf } from './bank.js';
import { noiseBuffers } from './synth.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const waves = new WeakMap();
const HARMONICS = {
  flute: [0, 1, 0.34, 0.12, 0.03, 0.01],
  reed: [0, 1, 0.3, 0.42, 0.16, 0.14, 0.08, 0.05, 0.03],
  held: [0, 1, 0.42, 0.24, 0.1, 0.07, 0.04, 0.025, 0.012],
};
function wave(ctx, name) {
  let w = waves.get(ctx);
  if (!w) waves.set(ctx, (w = {}));
  return (w[name] ??= ctx.createPeriodicWave(new Float32Array(HARMONICS[name].length), Float32Array.from(HARMONICS[name])));
}
const LEVEL = { harp: 0.58, lute: 0.56, thumb: 0.42, glass: 0.3, slats: 0.44, doum: 0.42, tak: 0.24, seeds: 0.09, flute: 0.12, reed: 0.11, pad: 0.021 };
const WET = { harp: 0.4, lute: 0.26, thumb: 0.34, glass: 0.6, slats: 0.3, doum: 0.16, tak: 0.24, seeds: 0.12, flute: 0.55, reed: 0.5, pad: 0.55 };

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
  f.frequency.value = drum ? 4200 : (n.dark ? 420 + hz(n.midi) * 2 : 1400 + 7600 * n.vel + hz(n.midi) * 1.5) * (0.8 + 0.4 * unit(n, 12));
  f.Q.value = 0.3;
  if (n.inst === 'harp' || n.inst === 'lute') { // the box answers each note a little differently
    const box = ctx.createBiquadFilter();
    box.type = 'peaking';
    box.frequency.value = 170 + 420 * unit(n, 9);
    box.Q.value = 1.4;
    box.gain.value = -4 + 8 * unit(n, 10);
    s.connect(box);
    box.connect(f);
  } else s.connect(f);
  f.connect(amp);
  amp.gain.value = level;
  if (n.mute) amp.gain.setTargetAtTime(0, t + 0.05, 0.045); // the palm on the strings
  s.start(t);
}

function blow(ctx, amp, n, t, level) {
  const f = hz(n.midi), reed = n.inst === 'reed', long = n.len > 0.7, slur = n.from != null, end = t + Math.max(0.16, n.len * (long ? 0.94 : 0.99)), o = ctx.createOscillator();
  const wait = Math.min(0.62, n.len * 0.55), high = Math.max(0, (n.midi - 72) / 12);
  level *= 10 ** (-0.22 * high); // the top of a flute is thin, not loud
  o.setPeriodicWave(wave(ctx, n.inst));
  // from the note before when it runs on, else from a shade under
  o.frequency.setValueAtTime(slur ? hz(n.from) : f * (0.975 + 0.012 * unit(n, 1)), t);
  o.frequency.exponentialRampToValueAtTime(f, t + (slur ? 0.045 : 0.08));
  const vib = ctx.createOscillator(), depth = ctx.createGain(), sway = ctx.createGain();
  vib.frequency.setValueAtTime(4.1 + 0.7 * unit(n, 2), t);
  vib.frequency.linearRampToValueAtTime(4.9 + 0.7 * unit(n, 3), end);
  depth.gain.setValueAtTime(0, t);
  depth.gain.setValueAtTime(0, t + wait);
  depth.gain.linearRampToValueAtTime(f * 0.0045 * (0.8 + 0.7 * unit(n, 4)), t + wait + 0.6);
  sway.gain.setValueAtTime(0, t);
  sway.gain.setValueAtTime(0, t + wait);
  sway.gain.linearRampToValueAtTime(level * 0.1, t + wait + 0.6); // a flute's vibrato is mostly breath
  vib.connect(depth);
  depth.connect(o.frequency);
  vib.connect(sway);
  sway.connect(amp.gain);
  // the tone opens as the note swells and closes with it
  const low = ctx.createBiquadFilter(), dark = reed ? 520 + f * 0.8 : 700 + f * 0.7, open = reed ? 620 + f * 2 : 900 + f * 1.25, crest = t + n.len * (0.35 + 0.25 * unit(n, 5));
  low.type = 'lowpass';
  low.Q.value = 0.5;
  low.frequency.setValueAtTime(dark, t);
  low.frequency.linearRampToValueAtTime(open * (0.85 + 0.3 * n.vel), crest);
  low.frequency.linearRampToValueAtTime(dark, end + 0.1);
  o.connect(low);
  low.connect(amp);
  // breath: a soft chiff as the note is tongued, then air round it that comes and goes
  const air = ctx.createBufferSource(), band = ctx.createBiquadFilter(), puff = ctx.createGain(), hush = reed ? 0.1 : 0.11;
  air.buffer = noiseBuffers(ctx).white;
  air.loop = true;
  band.type = 'bandpass';
  band.frequency.value = Math.min(3800, reed ? 900 : f * 1.5 + 500);
  band.Q.value = 0.8;
  puff.gain.setValueAtTime(slur ? hush : 0, t);
  puff.gain.linearRampToValueAtTime(slur ? hush : (reed ? 0.12 : 0.36) * (0.7 + 0.6 * unit(n, 6)), t + 0.035);
  puff.gain.setTargetAtTime(hush, t + 0.05, 0.05);
  for (let x = t + 0.25, i = 0; x < end - 0.1; x += 0.22, i++) puff.gain.setTargetAtTime(hush * (0.6 + 1.5 * unit(n, 20 + i)), x, 0.09); // never the same twice
  air.connect(band);
  band.connect(puff);
  puff.connect(amp);
  const g = amp.gain;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(level * (long ? 0.72 : 0.95), t + (slur ? 0.03 : 0.05 + 0.03 * unit(n, 7)));
  if (long) g.linearRampToValueAtTime(level, crest);
  g.linearRampToValueAtTime(level * (long ? 0.55 : 0.8), Math.max(crest + 0.01, end - 0.06));
  g.setTargetAtTime(0, end - 0.05, long ? 0.09 : 0.035);
  o.start(t); vib.start(t); air.start(t, unit(n, 8) * 1.9);
  for (const x of [o, vib, air]) x.stop(end + 0.6);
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
