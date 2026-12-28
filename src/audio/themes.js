// The music, as written: short original tunes with their chords, and how each is played. Pure data;
// src/audio/score.js turns a theme into a whole piece, never twice the same way.
//
// A tune is bars split by |, each note `degree:beats`, degree 0 the home note of the scale and 7 the
// one an octave up, r a rest. Chords are the degree each bar's chord stands on. `strum` is the pattern
// under the tune: [beat, which chord note], and `drum` the beats of each hand-drum sound. `mute` = beats
// on which damped strings knock the chord. `level` (dB)
// evens out the loudness from one theme to the next.

export const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  bright: [0, 2, 4, 6, 7, 9, 11], // major with a raised fourth
  open: [0, 2, 4, 5, 7, 9, 10], // major with a lowered seventh
  cool: [0, 2, 3, 5, 7, 9, 10],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dark: [0, 1, 3, 5, 7, 8, 10],
  far: [0, 2, 4, 6, 7, 9, 10], // the rival village's own: raised fourth, lowered seventh
};

const THREE = [[0, 0], [0.5, 2], [1, 3], [1.5, 4], [2, 3], [2.5, 2]];
const FOUR = [[0, 0], [1, 2], [1.5, 3], [2, 4], [3, 3], [3.5, 2]];
const SIX = [[0, 0], [1, 2], [2, 3], [3, 1], [4, 3], [5, 2]];

export const THEMES = {
  // ---- evening: golden, unhurried
  lamps: {
    hour: 'evening', level: -3, home: 62, mode: 'major', bpm: 78, bar: 3, strum: THREE, under: 'harp', leads: ['flute', 'lute'], drum: null,
    A: { chords: [0, 3, 5, 1, 0, 4, 3, 0], tune: '4:1.5 5:.5 2:1 | 3:2 1:1 | 2:1 4:.5 6:1.5 | 5:3 | 4:1.5 5:.5 7:1 | 8:1 6:1 4:1 | 5:1.5 4:.5 3:1 | 2:1 1:.5 0:1.5' },
    B: { chords: [3, 4, 2, 5, 3, 0, 1, 4], tune: '7:2 5:1 | 6:1.5 8:1.5 | 9:1 8:1 6:1 | 7:3 | 5:1 7:1 10:1 | 9:2 7:1 | 8:1.5 5:1.5 | 6:2 r:1' },
  },
  porch: {
    hour: 'evening', home: 65, mode: 'major', bpm: 70, bar: 4, strum: FOUR, under: 'lute', leads: ['thumb', 'flute'], drum: { doum: [0], seeds: [2] },
    A: { chords: [0, 2, 3, 0, 5, 3, 1, 4], tune: 'r:1 2:1 4:1 7:1 | 6:2.5 4:.5 2:1 | 3:1.5 5:.5 7:1 5:1 | 4:3 r:1 | r:1 5:1 7:1 9:1 | 10:2 9:1 7:1 | 8:1.5 7:.5 5:1 3:1 | 4:3 r:1' },
    B: { chords: [3, 4, 5, 2, 3, 0, 4, 0], tune: '5:1 4:1 3:2 | 6:1 5:1 4:2 | 7:1.5 8:.5 9:2 | 6:3 r:1 | 5:1.5 7:.5 10:2 | 9:1 7:1 4:2 | 6:1 4:1 1:2 | 0:4' },
  },
  // ---- day: walking pace, light hand drum
  meadow: {
    hour: 'day', home: 67, mode: 'open', bpm: 186, bar: 6, strum: SIX, under: 'lute', leads: ['flute', 'thumb'], drum: { doum: [0], tak: [3], seeds: [2, 5] }, mute: [2, 5],
    A: { chords: [0, 6, 3, 0, 5, 3, 6, 0], tune: '0:2 1:1 2:2 4:1 | 3:3 1:2 3:1 | 5:2 4:1 3:2 5:1 | 4:5 r:1 | 7:2 6:1 5:2 4:1 | 5:3 3:3 | 1:2 3:1 6:2 5:1 | 4:2 2:1 0:3' },
    B: { chords: [3, 0, 1, 5, 3, 0, 6, 0], tune: '10:3 9:2 7:1 | 9:3 7:3 | 8:2 7:1 5:3 | 7:4 r:2 | 5:2 7:1 10:3 | 9:2 8:1 7:3 | 6:2 5:1 3:3 | 4:5 r:1' },
  },
  orchard: {
    hour: 'day', home: 57, mode: 'major', bpm: 98, bar: 4, strum: FOUR, under: 'lute', leads: ['lute', 'flute'], drum: { doum: [0, 2.5], tak: [1, 3], seeds: [0.5, 1.5, 3.5] }, mute: [0.5, 1.5, 2.5, 3.5],
    A: { chords: [0, 1, 3, 0, 2, 3, 1, 4], tune: '4:.5 5:.5 7:1 r:.5 5:.5 4:1 | 3:1.5 5:.5 1:2 | 0:.5 3:.5 5:1 7:1 5:1 | 4:3 r:1 | 6:.5 4:.5 2:1 6:1 8:1 | 7:1.5 5:.5 3:2 | 5:.5 4:.5 3:1 1:1 3:1 | 4:3 r:1' },
    B: { chords: [5, 2, 3, 0, 5, 2, 1, 4], tune: '9:1.5 7:.5 5:2 | 6:1 8:1 9:2 | 10:.5 9:.5 7:1 5:2 | 4:1 7:1 9:2 | 9:1.5 10:.5 12:2 | 11:1 9:1 6:2 | 8:1 7:1 5:1 3:1 | 4:2 1:2' },
  },
  brook: {
    hour: 'day', level: -2, home: 60, mode: 'bright', bpm: 150, bar: 6, strum: [[0, 0], [1, 3], [2, 4], [3, 2], [4, 4], [5, 3]], under: 'harp', leads: ['thumb', 'flute'], drum: { doum: [0], seeds: [3] }, mute: [2, 5],
    A: { chords: [0, 1, 0, 1, 5, 1, 4, 0], tune: '2:3 4:3 | 3:4 1:2 | 4:2 6:1 8:3 | 5:6 | 7:3 9:3 | 8:4 5:2 | 6:2 4:1 1:3 | 2:6' },
    B: { chords: [5, 4, 1, 0, 5, 4, 1, 0], tune: '9:4 7:2 | 8:3 6:3 | 5:2 3:1 5:3 | 4:6 | 7:2 5:1 2:3 | 4:3 6:3 | 8:3 3:3 | 4:6' },
  },
  // ---- dawn: thin air, a flute alone over held notes
  mist: {
    hour: 'dawn', home: 63, mode: 'bright', bpm: 62, bar: 4, strum: [[0, 0], [1.5, 2], [2, 3], [3, 4]], under: 'harp', leads: ['flute', 'glass'], drum: null,
    A: { chords: [0, 1, 5, 0, 2, 5, 1, 4], tune: 'r:2 4:1 7:1 | 8:3 5:1 | 7:1.5 5:.5 2:2 | 4:4 | r:1 6:1 8:1 9:1 | 7:3 5:1 | 3:1 5:1 8:2 | 6:3 r:1' },
    B: { chords: [5, 1, 0, 4, 5, 1, 4, 0], tune: '9:2 7:1 5:1 | 8:3 10:1 | 9:1 7:1 4:2 | 6:4 | 5:1 7:1 9:2 | 10:2 8:2 | 8:1 6:1 4:2 | 7:4' },
  },
  dew: {
    hour: 'dawn', level: -1, home: 67, mode: 'major', bpm: 84, bar: 3, strum: [[0, 0], [1, 2], [1.5, 3], [2, 4]], under: 'harp', leads: ['thumb', 'flute'], drum: null,
    A: { chords: [0, 4, 5, 2, 3, 0, 1, 4], tune: '7:1 r:1 4:1 | 8:2 6:1 | 9:1 r:1 7:1 | 6:3 | 5:1 r:1 7:1 | 4:2 2:1 | 3:1 5:1 8:1 | 6:3' },
    B: { chords: [3, 2, 5, 4, 3, 0, 4, 0], tune: '10:2 9:1 | 6:1 8:1 9:1 | 7:3 | 8:2 4:1 | 5:1 7:1 10:1 | 9:2 4:1 | 6:1.5 4:.5 1:1 | 0:3' },
  },
  // ---- night: slow, few notes
  embers: {
    hour: 'night', home: 57, mode: 'minor', bpm: 58, bar: 4, strum: [[0, 0], [1.5, 2], [2.5, 3], [3.5, 4]], under: 'harp', leads: ['lute', 'flute'], drum: null,
    A: { chords: [0, 5, 2, 6, 3, 0, 5, 4], tune: 'r:1 4:2 2:1 | 5:1.5 4:.5 2:2 | 4:1 6:1 4:2 | 3:3 r:1 | r:1 5:1 7:1 5:1 | 4:3 2:1 | 2:1 5:1 0:2 | 1:3 r:1' },
    B: { chords: [5, 6, 2, 0, 3, 5, 6, 0], tune: '7:2 9:2 | 8:3 6:1 | 6:1 4:1 2:2 | 4:4 | 5:1 7:1 5:2 | 4:1 2:1 0:2 | 3:2 1:2 | 2:1 1:1 0:2' },
  },
  stars: {
    hour: 'night', home: 64, mode: 'cool', bpm: 63, bar: 3, strum: [[0, 0], [1, 2], [2, 3]], under: 'harp', leads: ['glass', 'thumb'], drum: null,
    A: { chords: [0, 3, 0, 6, 2, 3, 6, 0], tune: '4:3 | 5:2 7:1 | 8:1 7:1 4:1 | 6:3 | 6:2 4:1 | 5:1 3:1 5:1 | 3:2 1:1 | 2:3' },
    B: { chords: [3, 6, 2, 0, 3, 6, 4, 0], tune: '10:2 7:1 | 8:2 6:1 | 9:1 8:1 6:1 | 7:3 | 5:1 7:1 5:1 | 6:2 3:1 | 4:2 6:1 | 4:3' },
  },
  // ---- a cruel god: low, bare, uneasy
  ash: {
    hour: 'cruel', level: 3, home: 50, mode: 'dark', bpm: 50, bar: 4, strum: [[0, 0], [1.5, 1], [2.5, 2]], under: 'harp', leads: ['reed', 'lute'], drum: { doum: [0, 0.75] },
    A: { chords: [0, 1, 0, 6, 0, 3, 1, 0], tune: '0:3 r:1 | 1:2 0:2 | r:2 4:1 3:1 | 3:3 r:1 | 2:2 0:2 | 3:1 2:1 0:2 | 1:4 | r:4' },
    B: { chords: [5, 0, 1, 0, 3, 0, 1, 0], tune: 'r:4 | 4:3 2:1 | 1:4 | r:4 | 5:2 3:2 | 4:4 | 1:3 3:1 | 0:4' },
  },
  hollow: {
    hour: 'cruel', level: 2, home: 48, mode: 'minor', bpm: 54, bar: 3, strum: [[0, 0], [2, 1]], under: 'harp', leads: ['reed', 'lute'], drum: { doum: [0] },
    A: { chords: [0, 0, 5, 5, 3, 0, 1, 4], tune: '4:3 | 2:2 3:1 | 2:3 | r:3 | 3:2 5:1 | 4:3 | 3:1 1:2 | 1:3' },
    B: { chords: [5, 3, 0, 0, 5, 1, 4, 0], tune: '7:3 | 5:2 3:1 | 4:3 | r:3 | 2:2 0:1 | 1:3 | r:1 1:2 | 0:3' },
  },
  // ---- near the other village: their wooden bars and their own scale
  loom: {
    hour: 'rival', level: 3, home: 62, mode: 'far', bpm: 104, bar: 5, strum: [[0, 0], [1, 2], [1.5, 3], [3, 1], [4, 3], [4.5, 4]], under: 'slats', leads: ['reed', 'lute'], drum: { doum: [0, 3], tak: [1.5, 4] },
    A: { chords: [0, 1, 0, 4, 5, 1, 4, 0], tune: '4:1.5 3:.5 2:1 0:2 | 3:2 5:1 3:2 | 4:1.5 6:.5 7:1 4:2 | 6:3 r:2 | 7:1.5 5:.5 2:1 5:2 | 3:2 1:1 3:2 | 4:1 6:1 1:3 | 2:3 r:2' },
    B: { chords: [5, 1, 5, 0, 4, 1, 4, 0], tune: '9:2 7:1 5:2 | 8:2 5:1 3:2 | 7:1.5 8:.5 9:3 | 7:3 r:2 | 6:2 4:1 1:2 | 3:1 5:1 8:3 | 6:1.5 4:.5 1:3 | 0:3 r:2' },
  },
  shutters: {
    hour: 'rival', level: 3, home: 59, mode: 'far', bpm: 66, bar: 4, strum: [[0, 0], [0.75, 2], [1.5, 3], [2, 1], [3, 3]], under: 'slats', leads: ['reed', 'thumb'], drum: { doum: [0], seeds: [1.5, 3] },
    A: { chords: [0, 1, 5, 0, 4, 1, 5, 0], tune: '7:2 6:1 4:1 | 5:3 3:1 | 2:1 4:1 5:2 | 4:3 r:1 | 6:1.5 4:.5 1:2 | 3:1 5:1 8:2 | 7:2 5:2 | 4:3 r:1' },
    B: { chords: [5, 4, 1, 5, 0, 4, 1, 0], tune: '9:2 7:2 | 8:1.5 6:.5 4:2 | 5:1 3:1 1:2 | 2:3 r:1 | 4:1 7:1 9:2 | 8:2 6:2 | 5:1 3:1 1:2 | 0:4' },
  },
  // ---- the other village comes over: played once
  welcome: {
    hour: 'win', home: 62, mode: 'major', bpm: 96, bar: 4, strum: FOUR, under: 'harp', leads: ['flute', 'lute'], drum: { doum: [0, 2, 2.5], tak: [1, 3], seeds: [0.5, 1.5, 2.5, 3.5] },
    A: { chords: [0, 3, 1, 4, 5, 3, 4, 0], tune: '0:1 2:.5 4:.5 7:2 | 5:1 7:1 10:2 | 8:1.5 7:.5 5:1 8:1 | 6:3 4:1 | 9:1.5 7:.5 5:1 7:1 | 10:1.5 9:.5 7:2 | 8:1 6:1 8:1 11:1 | 9:1 7:3' },
    B: { chords: [3, 0, 1, 5, 3, 0, 4, 0], tune: '10:2 7:1 5:1 | 9:3 7:1 | 8:1 10:1 12:2 | 9:3 r:1 | 10:1 12:1 10:1 7:1 | 9:2 11:2 | 13:1 11:1 8:1 6:1 | 7:4' },
  },
};
