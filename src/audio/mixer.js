// The mixing desk. Works the same on a live AudioContext and an OfflineAudioContext.
//
//   hand, people, giant, birds, loops -> world (muffled while the game is paused) --+
//   music -> its setting -> dips under thunder -------------------------------------+-> master -> limiter -> soft top -> out
//   interface ----------------------------------------------------------------------+
//   room <- a share of each voice -> back into the world or the music
import { bankOf } from './bank.js';
import { MIX } from './config.js';

/** Straight up to 0.75, then bends over: no sum of sounds can pass 0.97. */
function topCurve() {
  const n = 2049, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x) * 2; // the shaper is fed at half level
    c[i] = Math.sign(x) * (a <= 0.75 ? a : 0.75 + 0.22 * Math.tanh((a - 0.75) / 0.22));
  }
  return c;
}

/** With `later`, the two rooms stay silent until openRoom() has been called twice: working out the echo of
 * one takes some 9 ms, which the player spreads over frames. */
export function createMixer(ctx, { volume = 1, music = 1, later = false } = {}) {
  const rooms = [];
  const master = ctx.createGain();
  master.gain.value = volume;
  const node = (dest, value = 1) => { const g = ctx.createGain(); g.gain.value = value; g.connect(dest); return g; };
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 8;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  const half = ctx.createGain(), top = ctx.createWaveShaper(), out = ctx.createGain();
  half.gain.value = 0.5 * MIX.afterLimiter; // the browser's compressor adds gain of its own; this takes it back out
  top.curve = topCurve();
  master.connect(limiter);
  limiter.connect(half);
  half.connect(top);
  top.connect(out);
  out.connect(ctx.destination);

  const muffle = ctx.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = 18000;
  muffle.Q.value = 0.5;
  const worldGain = node(master);
  muffle.connect(worldGain);
  const sfx = node(muffle, MIX.sfx), ambience = node(muffle, MIX.ambience), ui = node(master, MIX.ui);
  // the music leaves the floor to thunder and footsteps, and keeps some air on top
  const shelf = (type, hz, db, dest) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.gain.value = db; f.connect(dest); return f; };
  const dip = node(master), song = node(shelf('lowshelf', 170, -5, shelf('highshelf', 1800, 5, dip)), music * MIX.music);

  const makeRoom = (dest, level) => {
    const send = ctx.createGain(), conv = ctx.createConvolver(), low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 160;
    conv.normalize = false;
    if (later) rooms.push(conv); else conv.buffer = bankOf(ctx).get('room');
    send.connect(low);
    low.connect(conv);
    conv.connect(node(dest, level));
    return send;
  };
  const songRoom = makeRoom(song, MIX.songRoom), worldRoom = makeRoom(muffle, MIX.worldRoom);
  let paused = false;

  return {
    /** Opens the next silent room. False when there is none left. */
    openRoom() {
      const conv = rooms.shift();
      if (conv) conv.buffer = bankOf(ctx).get('room');
      return !!conv;
    },
    ctx, master, out, sfx, ambience, ui, song, songRoom, worldRoom,
    setMusic(v) { song.gain.setTargetAtTime(v * MIX.music, ctx.currentTime, 0.05); },
    /** The world goes quiet and dull while the game stands still; the music steps back. */
    setPaused(p) {
      if (p === paused) return;
      paused = p;
      const t = ctx.currentTime;
      muffle.frequency.setTargetAtTime(p ? 700 : 18000, t, p ? 0.15 : 0.9);
      worldGain.gain.setTargetAtTime(p ? 0.45 : 1, t, p ? 0.2 : 0.6);
      dip.gain.cancelScheduledValues(t);
      dip.gain.setTargetAtTime(p ? 0.6 : 1, t, 0.2);
    },
    /** The music makes way for a big moment. */
    duck(t = ctx.currentTime, depth = 0.45, hold = 1.2) {
      if (paused) return;
      dip.gain.setTargetAtTime(depth, t, 0.04);
      dip.gain.setTargetAtTime(1, t + hold, 0.9);
    },
    /** A channel for one sound: gain, left or right, dulled by distance, a share to the room. */
    voice(dest, { gain = 1, pan = 0, wet = 0, dull = 0 } = {}) {
      const v = ctx.createGain(), p = ctx.createStereoPanner();
      v.gain.value = gain;
      p.pan.value = pan;
      let tail = v;
      if (dull > 0) {
        tail = ctx.createBiquadFilter();
        tail.type = 'lowpass';
        tail.frequency.value = 16000 * (1 - dull) ** 2 + 900;
        tail.Q.value = 0.4;
        v.connect(tail);
      }
      tail.connect(p);
      p.connect(dest);
      if (wet > 0) p.connect(node(worldRoom, wet));
      return v;
    },
  };
}
