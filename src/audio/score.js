// Turns a theme (src/audio/themes.js) into a piece: a list of notes in seconds. Pure and seeded, no
// Web Audio, so node checks can read what will be played.
//
// A piece is an opening, the tune, its answer, a second tune, the tune again, and a close. Every
// time round the tune is played differently: another instrument leads, notes are left out or joined by
// passing notes, a phrase rests while only the strings play, the key moves. Between two pieces there
// is a long rest in which only the island is heard.
import { createRng } from '../engine/rng.js';
import { DAY } from '../render/daylight.js';
import { MODES, THEMES } from './themes.js';

export const REST = { min: 24, max: 46 }; // s between two pieces
export const TONE = { kind: 0.2, cruel: -0.3 }; // alignment past which the music brightens or darkens

/** Which part of the day the music is in, `seconds` into the first day (src/render/daylight.js). */
export function hourOf(seconds) {
  const p = (((seconds / DAY) % 1) + 1) % 1;
  return p < 0.16 || p >= 0.9 ? 'evening' : p < 0.43 ? 'night' : p < 0.55 ? 'dawn' : 'day';
}

/** { hour, tone, place, key }: a change of key ends the piece that is playing. */
export function moodOf({ seconds = 0, alignment = 0, rival = false } = {}) {
  const hour = hourOf(seconds), tone = alignment > TONE.kind ? 'kind' : alignment < TONE.cruel ? 'cruel' : 'plain', place = rival ? 'rival' : 'home';
  return { hour, tone, place, key: `${place} ${tone === 'cruel' ? 'cruel' : 'kindly'}` };
}

const groupOf = (mood) => (mood.place === 'rival' ? 'rival' : mood.tone === 'cruel' ? 'cruel' : mood.hour);

/** Note number of scale degree `d` above `home`. */
export function pitch(home, mode, d) {
  const s = MODES[mode], n = s.length, o = Math.floor(d / n);
  return home + 12 * o + s[d - o * n];
}

const parse = (tune) => tune.split('|').map((b) => {
  let at = 0;
  return b.trim().split(/\s+/).map((w) => {
    const [d, len] = w.split(':'), n = { at, d: d === 'r' ? null : +d, len: +len };
    at += n.len;
    return n;
  }).filter((n) => n.d !== null);
});
const parsed = Object.fromEntries(Object.entries(THEMES).map(([id, t]) => [id, { A: parse(t.A.tune), B: parse(t.B.tune) }]));

const inChord = (d, root) => [0, 2, 4].includes((((d - root) % 7) + 7) % 7);
/** The nearest note of the chord on `root`, for a note that is leaned on. */
function settle(d, root) {
  for (const k of [0, -1, 1, -2, 2]) if (inChord(d + k, root)) return d + k;
  return d;
}
const RANGE = { flute: [62, 88], reed: [50, 76], lute: [52, 81], thumb: [62, 90], glass: [67, 93], wood: [55, 84] };
/** Moves a whole phrase by octaves until it suits the instrument. */
function fit(notes, inst) {
  const [lo, hi] = RANGE[inst], mean = notes.reduce((s, n) => s + n.midi, 0) / Math.max(1, notes.length), mid = (lo + hi) / 2;
  const shift = Math.round((mid - mean) / 12) * 12;
  for (const n of notes) { n.midi += shift; while (n.midi > hi) n.midi -= 12; while (n.midi < lo) n.midi += 12; }
}

/** One theme, one time. Notes: { t, inst, midi, len, vel, pan }, sorted by t (s). */
export function compose(id, seed, { tone = 'plain', hour = 'evening', short = false } = {}) {
  const T = THEMES[id], rng = createRng(seed), cruel = tone === 'cruel' || T.hour === 'cruel', kind = tone === 'kind' && !cruel;
  const home = T.home + rng.pick([-2, 0, 0, 2]), slow = hour === 'night' && T.hour !== 'night' ? 0.92 : 1;
  const mode = T.mode, notes = [], chords = [];
  const first = rng.int(T.leads.length), lead = (k) => T.leads[(first + k) % T.leads.length];
  const forms = [
    ['open', ['A', 0], ['A', 1], 'gap', ['B', 0], ['A', 1], 'close'],
    ['open', ['A', 0], ['B', 1], 'gap', ['A', 1], 'close'],
    ['open', ['A', 0], 'gap', ['A', 1], ['B', 1], ['A', 0], 'close'],
  ];
  const form = short ? [['A', 0], ['B', 0], ['A', 0], 'close'] : rng.pick(forms);

  let time = 0.05, bar = 0, spb = 60 / (T.bpm * slow);
  const sway = rng.next() * 6;
  const put = (at, inst, midi, len, vel, pan = 0) => {
    const late = inst === 'pad' ? 0 : (rng.next() - 0.35) * 0.022;
    notes.push({ t: Math.max(0, time + at * spb + late), inst, midi, len: len * spb, vel: Math.min(1, vel * (0.88 + 0.24 * rng.next())), pan });
  };
  /** One bar of what lies under the tune: strings, held notes, drum. full 0..1. */
  function under(root, full, i) {
    const r = root > 3 ? root - 7 : root; // chords stand near the home note, not above it
    const base = pitch(home - 12, mode, r), voice = [0, 4, 7, 9, 11, 14].map((s) => pitch(home - 12, mode, r + s));
    const low = base > 47 ? base - 12 : base < 35 ? base + 12 : base;
    chords.push({ t: time, tones: [0, 2, 4].map((s) => pitch(home, mode, r + s)) });
    T.strum.forEach(([b, k], j) => {
      if (j && rng.next() > (cruel ? 0.75 : 0.45 + 0.5 * full)) return;
      put(b, T.under, j ? voice[Math.min(k, 5)] : low, j ? 1.6 : T.bar, (j ? 0.4 : 0.42) + 0.12 * full, j ? ((j % 3) - 1) * 0.28 : 0);
    });
    {
      const held = cruel ? (i % 4 === 2 ? [0, 4, 8] : [0, 4]) : kind ? [0, 4, 8, 9] : [0, 4, 9];
      for (const s of held) put(0, 'pad', pitch(home - 12, mode, r + s) + (base < 40 ? 12 : 0), T.bar * (cruel ? 1 : 1.02), 0.4 + 0.25 * full, ((s % 3) - 1) * 0.4);
    }
    if (T.drum && full > 0.3) {
      for (const [inst, beats] of Object.entries(T.drum)) for (const b of beats) {
        if (b && rng.next() < 0.22) continue;
        put(b, inst, 0, 0.3, (inst === 'doum' ? 0.5 : inst === 'tak' ? 0.26 : 0.22) * (b ? 0.8 : 1) * (0.5 + 0.5 * full), inst === 'seeds' ? 0.3 : inst === 'tak' ? -0.2 : 0);
      }
    }
    time += T.bar * spb;
    spb = (60 / (T.bpm * slow)) * (1 + 0.022 * Math.sin(bar++ * 0.7 + sway));
  }
  /** Eight bars with the tune on `inst`, played its own way each time. */
  function verse(part, voice, k) {
    const tune = parsed[id][part], roots = T[part].chords, inst = lead(voice), line = [];
    const thin = k === 0 ? 0 : 0.12, turn = k === 0 ? 0.08 : 0.3, hush = k > 0 && rng.next() < 0.4 ? rng.int(2) : -1;
    const starts = [];
    roots.forEach((root, i) => { starts.push(time); under(root, 0.55 + 0.3 * Math.min(1, k) + 0.15 * ((i % 4) / 3), i); });
    const end = time;
    tune.forEach((notesIn, i) => {
      if (Math.floor(i / 4) === hush && i % 4 < 3) return; // the lead waits; the strings go on
      const beat = ((i + 1 < starts.length ? starts[i + 1] : end) - starts[i]) / T.bar;
      notesIn.forEach((n, j) => {
        if (j && n.len < 1.5 && rng.next() < thin) return;
        const leaned = n.at === 0 || n.len >= 1.5, d = leaned ? settle(n.d, roots[i]) : n.d;
        const push = (at, deg, len, vel) => line.push({ t: starts[i] + at * beat + (rng.next() - 0.3) * 0.028, inst, midi: pitch(home, mode, deg), len: len * beat, vel, pan: inst === 'flute' ? 0.08 : -0.12 });
        const next = notesIn[j + 1];
        if (next && n.len >= 1 && Math.abs(next.d - d) === 2 && rng.next() < turn) { // a passing note on the way
          push(n.at, d, n.len * 0.66, 0.62);
          push(n.at + n.len * 0.66, (next.d + d) / 2, n.len * 0.34, 0.44);
        } else push(n.at, d, n.len, (j === 0 ? 0.68 : 0.56) + (i % 4 === 2 ? 0.06 : 0));
      });
    });
    fit(line, inst);
    notes.push(...line);
    if (kind) for (const i of [3, 7]) { // a kind god: small bright echoes where the tune breathes
      const tones = [0, 2, 4, 7].map((s) => pitch(home + 12, mode, roots[i] + s)), beat = 60 / T.bpm / (T.bar === 6 ? 1 : 2);
      [0, 1, 2].forEach((s) => notes.push({ t: starts[i] + (T.bar * spb) / 2 + s * beat, inst: 'glass', midi: Math.min(93, tones[(s + (i === 7 ? 1 : 0)) % 4]), len: 1.5, vel: 0.26 - s * 0.05, pan: 0.4 - s * 0.3 }));
    }
  }

  let k = 0;
  for (const s of form) {
    if (s === 'open') for (let i = 0; i < 2; i++) under(T.A.chords[0], 0.1 + 0.2 * i, i);
    else if (s === 'gap') for (let i = 0; i < 2; i++) under(T.B.chords[i], 0.25, i);
    else if (s === 'close') {
      const was = spb;
      under(T.A.chords[0], 0.25, 0);
      spb = was * 1.12;
      [0, 4, 7, 9].forEach((d, i) => put(i * 0.5, T.under, pitch(home - 12, mode, d), 4, 0.4 - i * 0.05, (i - 1.5) * 0.2));
      for (const d of cruel ? [0, 4] : [0, 4, 9]) put(0, 'pad', pitch(home - 12, mode, d), T.bar * 1.5, 0.4, 0);
      time += T.bar * spb * 1.5;
    } else verse(s[0], s[1], k++);
  }
  notes.sort((a, b) => a.t - b.t);
  return { id, tone, home, mode, notes, chords, length: time + 3, rest: REST.min + (REST.max - REST.min) * rng.next() };
}

/** Chord notes of `piece` sounding t s in. */
export function chordAt(piece, t) {
  let c = piece.chords[0];
  for (const n of piece.chords) if (n.t <= t) c = n; else break;
  return c.tones;
}

/** Picks what to play next: never the theme just heard when the mood has another. */
export function createScore(seed = 1) {
  const rng = createRng(seed), heard = {};
  return {
    next(mood) {
      const group = groupOf(mood), ids = Object.keys(THEMES).filter((id) => THEMES[id].hour === group);
      const fresh = ids.filter((id) => id !== heard[group]), id = rng.pick(fresh.length ? fresh : ids);
      heard[group] = id;
      return compose(id, rng.int(2 ** 31), mood);
    },
    win: () => compose('welcome', rng.int(2 ** 31), { tone: 'kind', short: true }),
  };
}
