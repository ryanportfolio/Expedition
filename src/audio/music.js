// Plays the score: one piece at a time, a long rest between two, a soft change when the mood changes,
// and short flourishes for good news. Every call takes the time `now` (s of the audio clock), so
// the same code runs live and when a script renders ahead into a file.
import { createScore, chordAt, friendly } from './score.js';
import { playNote } from './band.js';
import { bankOf, near, nameOf, RANGES } from './bank.js';
import { THEMES } from './themes.js';

const AHEAD = 0.9; // s of notes handed over early: a slow frame is not heard
const SETTLE = 5; // s a new mood must last before the music follows it
const FADE = 1.7; // time constant (s) of a piece leaving

/** `out`: { dry, room } to play into; the desk's own music channel when left out. `group`: plays
 * nothing but that kind of piece, with short breaks (the tavern's band). */
export function createMusic(mixer, { seed = 1, firstAt = 1.5, group = null, out = { dry: mixer.song, room: mixer.songRoom } } = {}) {
  const ctx = mixer.ctx, score = createScore(seed);
  let play = null; // { piece, at, i, desk, mood }
  let nextAt = firstAt, turnedAt = null, count = 0;

  function begin(piece, now, mood, forced = false) {
    const dry = ctx.createGain(), room = ctx.createGain();
    dry.gain.value = room.gain.value = 10 ** ((THEMES[piece.id].level ?? 0) / 20);
    dry.connect(out.dry);
    room.connect(out.room);
    play = { piece, at: now, i: 0, desk: { dry, room }, mood, forced };
    turnedAt = null;
    count++;
    bankOf(ctx).want(piece.notes.filter((n) => RANGES[n.inst]).flatMap((n) => { const m = near(n.inst, n.midi); return [nameOf(n.inst, m, 0), nameOf(n.inst, m, 1)]; }));
  }
  function leave(now, tau) {
    if (!play) return;
    for (const g of [play.desk.dry, play.desk.room]) g.gain.setTargetAtTime(0, now, tau);
    play = null;
  }
  function flourish(now, notes, gap = 0.11) {
    const desk = out;
    notes.forEach(([inst, midi, len, vel], i) => playNote(ctx, desk, { t: now + i, inst, midi, len, vel, pan: ((i % 3) - 1) * 0.25 }, now + 0.02 + i * gap));
  }

  return {
    get piece() { return play?.piece ?? null; },
    /** Pieces begun so far. */
    get pieces() { return count; },

    step(now, mood) {
      if (!play && now >= nextAt) begin(group ? score.of(group) : score.next(mood), now, mood, !!group);
      if (play) {
        const { piece, at, mood: was } = play;
        // another place or another kind of god: change soon. Another hour: only when much is left.
        const other = mood.key !== was.key, turn = !play.forced && (other || (mood.hour !== was.hour && at + piece.length - now > 20));
        turnedAt = turn ? turnedAt ?? now : null;
        if (turnedAt !== null && now - turnedAt >= SETTLE) {
          leave(now, other ? FADE : FADE * 1.8);
          nextAt = now + 3.5;
        } else {
          for (; play.i < piece.notes.length && at + piece.notes[play.i].t < now + AHEAD; play.i++) {
            const n = piece.notes[play.i], t = at + n.t;
            if (t > now - 0.08) playNote(ctx, play.desk, n, Math.max(t, now)); // the page was held up: what is late is left out
          }
          if (now > at + piece.length) { const wasForced = play.forced; play = null; nextAt = now + (group ? 4 : wasForced ? 9 : piece.rest); }
        }
      }
    },
    /** The song of the village won over, once. */
    win(now, mood) { leave(now, 0.35); begin(score.win(), now + 0.6, mood, true); },
    /** A piece for an occasion ('feast', 'kneel', 'sea', 'cruel'), at once and to its end. Its first beat falls on `now` + wait. */
    play(group, now, mood, wait = 0.05) { leave(now, 0.3); begin(score.of(group, mood), now + wait, mood, true); },
    /** Nothing more for `rest` s: something else is to be heard. */
    hush(now, rest = 6, tau = 0.8) { leave(now, tau); nextAt = Math.max(nextAt, now + rest); },
    /** Notes (0..11) that agree with what is playing, or null in a rest. */
    tones: (now) => (play && now > play.at && now < play.at + play.piece.length ? (play.tones ??= friendly(play.piece)) : null),
    /** People arrive: a run up the chord that sounds right now, so it always fits. */
    arrive(now) {
      const tones = play && now > play.at ? chordAt(play.piece, now - play.at) : [62, 66, 69];
      const up = [0, 12].flatMap((o) => tones.map((m) => m + o)).map((m) => (tones[0] < 58 ? m + 12 : m));
      flourish(now, [...up.map((m, i) => ['harp', m, 2, 0.5 + i * 0.05]), ['thumb', up[3] + 12, 2, 0.6], ['glass', Math.min(93, up[5] + 12), 2, 0.5]]);
      flourish(now, tones.map((m) => ['pad', m, 2.4, 0.9]), 0);
    },
  };
}
