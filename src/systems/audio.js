// Audio system: effects for what happens, the island's own sound, and music. All synthesized, no files.
//
// Sim side (DOM-free, runs in node): listeners on game.events map each event to sound candidates
// (src/audio/map.js); update(dt) adds what no event tells (the hand passing over things, filling, a
// load swung about, the giant asleep), then rate-limits, voice-caps and distance-attenuates them into
// `queue` (src/audio/queue.js). Key `KeyM` toggles mute. hit(sound, x, y, z) is for what is only
// drawn: the motion layer calls it on the frame an axe, hammer or foot lands.
// Frame side (browser only): draw() reads `?mute=1` once, arms the first-gesture unlock that creates
// the AudioContext (src/audio/player.js), passes on the volume settings, plays or drops what the sim
// queued, clicks for the interface, and lets the music (src/audio/music.js) and the ambience
// (src/audio/ambience.js) follow the camera, the hour and the player's alignment.
import { mapEvent, req, AUDIO_EVENTS } from '../audio/map.js';
import { createSoundQueue } from '../audio/queue.js';
import { createPlayer, muteFlag } from '../audio/player.js';
import { survey } from '../audio/ambience.js';
import { moodOf } from '../audio/score.js';
import { AUDIO } from '../audio/config.js';
import { screenToWorld } from '../world/iso.js';
import { DAY } from '../render/daylight.js';

const BEAT = 0.9; // s: a step of the dance (src/voyage/feast.js)
const LOOK_EVERY = 0.4; // s between two looks at what the camera sees
const RIVAL_NEAR = 20; // tiles from the middle of the view to the other village: its music plays
const SWING = 14; // tiles/s: a load moved faster than this is heard in the air
const WARM_MS = 1.5; // ms of a frame spent building the bank until it is done
const SLOW_FRAME = 14; // ms between two frames past which it builds a third as much
const HURRY = [3, 5]; // for the first s after the click that starts the game: this many ms
const BIG = new Set(['miracle-lightning', 'miracle-meteor', 'miracle-fire', 'temple-falls', 'volcano-roar', 'lava-bomb']); // the music makes way

export function create(game) {
  const q = createSoundQueue();
  let player = null;
  let errors = 0; // one bad moment is only skipped; after a few the game goes on without sound
  // sim side: what was so on the last tick
  let hoverId = null, amount = 0, grabbedAt = -1, lastSpeed = 0, snoreT = 0, revelAt = 0;
  const thrown = new Map(); // entity id -> whether it left the hand at speed
  // frame side
  let drawnAt = 0, lookAt = 0, seen = null, hot = null, menu = false, pressed = false;
  const cues = []; // what the music is to do: [what, sim time]

  const sys = {
    muted: false,
    queue: q,
    /** Accepted requests, newest last (bounded); for scenarios and debugging. */
    get history() { return q.history; },
    get stats() { return q.stats; },
    get player() { return player; },
    /** What the camera heard last: levels per loop (src/audio/ambience.js). */
    get seen() { return seen; },
    setMuted(m) { sys.muted = !!m; },
    toggleMute() { sys.muted = !sys.muted; },
    /** A sound of something only drawn (an axe blow, a footfall), at a world point. */
    hit(sound, x, y, z, gain = sound === 'giant-step' ? 0.3 : 0.26, intensity = 0.5) { q.push(req(sound, gain, intensity, { x, y, z: z ?? game.world.heightAt(x, y) }, 'hit')); },

    /** View center and half size in world px, or null without a view. */
    view() {
      const d = game.display, c = game.camera;
      if (!d || !(d.w > 0) || !(d.h > 0)) return null;
      return { cx: c.x + d.w / 2, cy: c.y + d.h / 2, halfW: d.w / 2, halfH: d.h / 2 };
    },
    /** Where the music stands: hour, how the god is seen, whose land the camera is over. */
    mood() {
      const st = game.state ?? {}, r = game.world.sites?.rival, v = sys.view();
      const at = r && v && !st.won ? screenToWorld(v.cx, v.cy, game.world.heightAt(r.x, r.y)) : null;
      const rival = !!at && Math.hypot(at.x - r.x, at.y - r.y) < RIVAL_NEAR;
      return moodOf({ seconds: game.motion?.dayTime?.() ?? 0, alignment: st.alignment ?? 0, rival, sky: game.world.sky ?? null });
    },

    update(dt) {
      if (dt > 0) { hand(dt); giant(dt); feast(); }
      q.update(dt, sys.view());
    },

    draw() {
      const reqs = q.drain();
      if (errors >= 5 || typeof window === 'undefined') return;
      try {
        if (!player) {
          player = createPlayer({ volume: game.settings.volume, music: game.settings.music, seed: Date.now() % 2147483647 });
          if (muteFlag(window.location?.search)) sys.muted = true;
          player.attach(window);
        }
        if (player.muted !== sys.muted) player.setMuted(sys.muted);
        if (player.volume !== game.settings.volume) player.setVolume(game.settings.volume);
        if (player.musicVolume !== game.settings.music) player.setMusic(game.settings.music);
        const clicks = interfaceSounds();
        player.build();
        if (!player.ready) { cues.length = 0; return; }
        const now = player.ctx.currentTime;
        const t = performance.now(), busy = t - drawnAt > SLOW_FRAME;
        drawnAt = t;
        player.warm(now < HURRY[0] ? HURRY[1] : busy ? WARM_MS / 3 : WARM_MS); // costs nothing once all that was asked for is there
        player.mixer.setPaused(!!game.paused);
        if (!sys.muted) {
          for (const id of clicks) player.ui(...id);
          for (const r of reqs) {
            if (q.time - r.time > AUDIO.staleAfter) continue;
            player.play(r);
            if (r.gain > 0.35) player.mixer.lean(now);
            if (BIG.has(r.sound) && r.gain > 0.3) player.mixer.duck(now);
          }
        }
        const mood = sys.mood();
        for (const [what, when] of cues.splice(0)) {
          if (what === 'arrive') player.music.arrive(now);
          else if (what === 'hush') player.music.hush(now, 28, 1.6);
          else if (what === 'win') player.music.win(now, mood);
          else player.music.play(what, now, mood, Math.max(0.02, BEAT - (q.time - when) - 0.05)); // from the next step of the dance
        }
        player.music.step(now, mood);
        if (seen?.inn?.level > 0.02 && !seen.feast) player.tavern.step(now, mood); else if (player.tavern.piece) player.tavern.hush(now, 1);
        if (now >= lookAt || now < lookAt - 5) {
          lookAt = now + LOOK_EVERY;
          const v = sys.view();
          if (v && game.world.sites?.village) player.ambience.step(now, (seen = survey(game, v, (game.motion?.dayTime?.() ?? 0) / DAY)));
        }
      } catch (err) {
        errors++;
        console.warn(`[audio] ${errors >= 5 ? 'switched off' : 'skipped a frame'}: ${err?.message || err}`);
      }
    },
  };

  /** The hand: a tick over something new it could take, a rustle per handful, air round a swung load. */
  function hand(dt) {
    const sh = game.systems.hand, h = sh?.state, p = game.input.pointer;
    if (!h) return;
    const over = h.hoverId ?? null; // not hand.target: that looks it up again on every read
    if (over !== hoverId) {
      hoverId = over;
      if (over !== null && !h.held?.length && game.state?.screen !== 'title') q.push(req('hover', 0.22, 0.5, null, 'hover'));
    }
    const held = h.held?.length ?? 0, load = held === 1 ? h.load : null, n = load?.amount ?? 0;
    if (!held) grabbedAt = -1; else if (grabbedAt < 0) grabbedAt = q.time;
    // each handful a shade higher as the pile grows
    if (load && n > amount && amount > 0) q.push(req('gather', 0.42, Math.min(1, n / 90), h, 'gather', { kind: load.kind }));
    amount = n;
    const speed = held ? Math.hypot(p.vx, p.vy) : 0; // tiles/s
    if (held && q.time - grabbedAt > 0.35 && speed > SWING && lastSpeed <= SWING) q.push(req('swing', 0.3, Math.min(1, speed / 45), h, 'swing'));
    lastSpeed = speed;
  }
  /** While they dance somebody laughs or shouts; while they kneel they chant. */
  function feast() {
    const f = game.systems.voyage?.feast?.state;
    if (f?.phase !== 'feast' || f.t < 4 || f.t > 32 || q.time < revelAt) return;
    revelAt = q.time + (f.how === 'awe' ? 3.6 : 3.6 * (1 + (Math.floor(f.t / 3.6) % 2)));
    if (f.spot) q.push(req(f.how === 'awe' ? 'revel' : 'voice-chant', f.how === 'awe' ? 0.45 : 0.5, 0.5, { ...f.spot, z: game.world.heightAt(f.spot.x, f.spot.y) }, 'feast'));
  }
  /** The giant snores when it sleeps. */
  function giant(dt) {
    if ((snoreT -= dt) > 0) return;
    snoreT = 1;
    const c = game.systems.creature, e = c?.entity;
    if (!e || game.state?.screen === 'title') return;
    const a = c.state?.().action;
    if (a?.phase === 'do' && String(a.key).startsWith('sleep')) { q.push(req('giant-snore', 0.35, 0.5, e, 'snore')); snoreT = 3.4; }
  }
  /** Paper when a card opens or closes, wood under a press, a tick when the pointer comes to a button. */
  function interfaceSounds() {
    const ui = game.systems.ui, out = [], over = ui?.last?.hot ?? null, open = !!(ui?.menuOpen || ui?.winOpen);
    if (over !== hot) { hot = over; if (over !== null) out.push(['ui-over', 0.35]); }
    if (open !== menu) { menu = open; out.push(['ui-paper', 0.8]); } else if (pressed && over !== null) out.push(['ui-click', 0.7]);
    pressed = false;
    return out;
  }

  for (const type of AUDIO_EVENTS) {
    game.events.on(type, (payload) => {
      if (type === 'release' && payload) thrown.set(payload.entityId, !!payload.thrown || !!payload.shaken || payload.by === 'creature');
      if (type === 'landed' && thrown.has(payload?.entityId)) { const hard = thrown.get(payload.entityId); thrown.delete(payload.entityId); payload = { ...payload, soft: !hard }; }
      q.push(mapEvent(type, payload, game.world));
    });
  }
  game.events.on('key-down', (e) => { if (e?.code === 'KeyM') sys.toggleMute(); });
  game.events.on('pointer-down', (e) => { if (!e?.button) pressed = true; });
  const cue = (what) => { if (cues.length < 8) cues.push([what, q.time]); };
  game.events.on('village-converted', (p) => cue(p?.how === 'scare' ? 'cruel' : 'win'));
  game.events.on('migrants-arrive', () => cue('arrive'));
  game.events.on('feast', (p) => cue(p?.how === 'fear' ? 'kneel' : 'feast'));
  for (const type of ['ship-ready', 'landed-ashore']) game.events.on(type, () => cue('arrive'));
  game.events.on('nature', (p) => { if (p?.phase === 'warn') cue('hush'); }); // a storm speaks for itself
  game.events.on('ship-sail', () => cue('sea')); // it plays from the jetty until land is in sight
  // the giant says something about what it has just done
  game.events.on('act', (p) => {
    if (p?.actor === 'creature' && Number.isFinite(p.x)) q.push(req('giant-grunt', 0.45, 0.5, { x: p.x, y: p.y, z: game.world.heightAt(p.x, p.y) }, 'act'));
  });

  return sys;
}
