// Playback, frame time only. Browsers block audio until the user interacts, so the one AudioContext
// is created inside the first pointer-down or key-down DOM event; the desk (src/audio/mixer.js), the
// music and the island's own sound are built in the next frames, so the press itself does not stall. A hidden tab is suspended and comes back.
// Nothing here throws: missing Web Audio, a blocked context or a failing node leaves the game silent.
import { SOUNDS, UI_SOUNDS } from './sounds.js';
import { bankOf, bakeAhead } from './bank.js';
import { createMixer } from './mixer.js';
import { createMusic } from './music.js';
import { createAmbience } from './ambience.js';

const RATE = 48000; // Hz

/** `?mute=1` (also `?mute`, `?mute=true`) in a URL query string. */
export function muteFlag(search) {
  try {
    const v = new URLSearchParams(search || '').get('mute');
    return v !== null && v !== '0' && v !== 'false';
  } catch {
    return false;
  }
}

/** Plays queued request `r` on a desk. Shared with the scripts that render to a file. */
export function playRequest(mixer, r, at = mixer.ctx.currentTime, tones = null) {
  const def = SOUNDS[r.sound];
  if (!def) return false;
  const v = mixer.voice(mixer.sfx, { gain: r.gain, pan: r.pan || 0, wet: def.wet, dull: r.dull || 0 });
  def.play(mixer.ctx, v, { intensity: r.intensity, seed: r.seed, kind: r.kind, tones, at: at + (r.delay || 0) });
  return true;
}

export function createPlayer({ volume = 1, music = 1, seed = 1 } = {}) {
  let win = null, warned = false, uiSeed = 0;
  let held = 2; // frames before build() begins: the first ones after the start press are the fullest of all
  const warn = (msg, err) => {
    if (warned) return;
    warned = true;
    console.warn(`[audio] ${msg}${err ? `: ${err?.message || err}` : ''}`);
  };

  const player = {
    /** The AudioContext, or null before the first gesture (or without Web Audio). */
    ctx: null,
    /** The desk, the music and the island's sound, made with the context. */
    mixer: null, music: null, tavern: null, ambience: null,
    attached: false,
    unavailable: false,
    muted: false,
    volume,
    musicVolume: music,
    played: 0,

    /** Listen for the first gesture on `w` (window). Idempotent. */
    attach(w) {
      if (player.attached || !w?.addEventListener) return;
      player.attached = true;
      win = w;
      bakeAhead(RATE);
      w.addEventListener('pointerdown', unlock, true);
      w.addEventListener('keydown', unlock, true);
      w.document?.addEventListener?.('visibilitychange', () => {
        const ac = player.ctx;
        if (!ac) return;
        const p = w.document.hidden ? ac.suspend() : ac.resume();
        p?.catch?.(() => {});
      });
    },

    setMuted(m) { player.muted = !!m; applyGain(); },
    /** Master volume, 0 .. 1; sounds already playing follow it. */
    setVolume(v) { player.volume = v; applyGain(); },
    setMusic(v) { player.musicVolume = v; player.mixer?.setMusic(v); },

    /** True when a context exists and is running. */
    get ready() { return !!player.ambience && player.ctx.state === 'running'; },
    /** Makes the next part of what hangs on the context, one a frame: the desk, its two rooms, the music. */
    build() {
      if (!player.ctx || player.ambience || player.unavailable || held-- > 0) return;
      try {
        if (!player.mixer) { player.mixer = createMixer(player.ctx, { volume: player.muted ? 0 : player.volume, music: player.musicVolume, later: true }); return; }
        if (player.mixer.openRoom()) return;
        player.music = createMusic(player.mixer, { seed });
        player.tavern = createMusic(player.mixer, { seed: seed + 2, firstAt: 0, group: 'tavern', out: { dry: player.mixer.band, room: player.mixer.bandRoom } });
        player.ambience = createAmbience(player.mixer, { seed: seed + 1 });
      } catch (err) {
        giveUp();
        warn('Web Audio unavailable', err);
      }
    },
    /** Builds a little more of the bank. Returns whether it is complete. */
    warm(ms) { return bankOf(player.ctx).warm(ms); },

    /** Play one queued request. Returns true when nodes were built. */
    play(r) {
      if (player.muted || !player.ready) return false;
      try {
        if (!playRequest(player.mixer, r, player.ctx.currentTime, player.music.tones(player.ctx.currentTime + (r.delay || 0)))) return false;
        player.played++;
        return true;
      } catch (err) {
        warn(`could not play ${r.sound}`, err);
        return false;
      }
    },
    /** An interface sound, at once. */
    ui(id, gain = 1) {
      if (player.muted || !player.ready) return false;
      try {
        const v = player.mixer.voice(player.mixer.ui, { gain });
        UI_SOUNDS[id].play(player.ctx, v, { seed: ++uiSeed, tones: player.music.tones(player.ctx.currentTime) });
        return true;
      } catch (err) {
        warn(`could not play ${id}`, err);
        return false;
      }
    },
  };

  function applyGain() {
    if (!player.mixer) return;
    try {
      player.mixer.master.gain.setTargetAtTime(player.muted ? 0 : player.volume, player.ctx.currentTime, 0.015);
    } catch (err) { warn('volume change failed', err); }
  }

  // Stays attached: a context the browser stopped later (a phone call, a sleep) starts again on the next press.
  function unlock() {
    try {
      if (!player.ctx) {
        const AC = win.AudioContext || win.webkitAudioContext;
        if (!AC) { giveUp(); return; }
        // the same whatever the sound card runs at: at 192 kHz the same music costs four times the work
        player.ctx = new AC({ sampleRate: RATE }); // some 25 ms by itself: the rest follows in build()
      }
      if (player.ctx.state !== 'running') player.ctx.resume()?.catch?.(() => {});
    } catch (err) {
      giveUp();
      warn('Web Audio unavailable', err);
    }
  }
  function giveUp() {
    player.unavailable = true;
    win.removeEventListener('pointerdown', unlock, true);
    win.removeEventListener('keydown', unlock, true);
  }

  return player;
}
