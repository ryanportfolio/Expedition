// What the giant is like inside: how it has turned out, what it has been praised for, the habits it made
// up from that, its friend and its favourite place. One plain object, saved with the game as it is
// (src/systems/creature.js), and none of it draws from game.rng.
//
//   tone     -1 cruel to 1 kind: follows how the player rules, over minutes
//   look     the step of that it shows, -5 to 5 (src/art/painters/creature.js). It changes one step at a
//            time, each time while the giant stops and sees it happen (the whim 'bloom')
//   praise   act -> strokes it got for it. From SKILLED on it does that act with a flourish, quicker and better
//   habits   what it does by itself since it was praised, at most HABITS_MAX, first come first kept
//   friend   the villager it likes best; place: where it likes to sit; cairn: stones it has stacked there
export const SKILLED = 3;
export const HABITS_MAX = 3;
const TONE_TIME = 240; // seconds in which tone goes most of the way to how the player rules now
const STEPS = [0.1, 0.24, 0.4, 0.56, 0.72]; // tone at which each step of the look is reached
const SLACK = 0.04; // it falls back this much later than it got there

/** Strokes for any of `from`, `at` of them, and it has made up `habit`. */
const INVENTS = [
  { habit: 'dawn', from: ['water:field'], at: 3 }, // waters the fields as the sun comes up
  { habit: 'ride', from: ['play:villager'], at: 2 }, // carries a child about on its shoulder
  { habit: 'cairn', from: ['haul:rock', 'throw:rock'], at: 3 }, // stacks stones at its favourite place
  { habit: 'guard', from: ['water:building', 'water:tree', 'build:building'], at: 3 }, // stands in the other god's way
  { habit: 'flower', from: null, at: 5 }, // brings the player a flower; from strokes for whatever it was
];

export const newSoul = () => ({
  tone: 0, look: 0, lookAt: 0, freshAt: -99, praise: {}, strokes: 0, habits: [], friend: null, place: null, cairn: 0,
  flowers: [], // { x, y, t }: laid down for somebody who died
  meteors: 0, mournAt: -999, cheerAt: -999, fives: 0,
  heed: null, // { kind, x, y, dur, by }: something has happened that it has to do something about
  next: 45, last: {}, // sim time from which it may have a whim, and whim -> when it last had it
});

/** One tick of growing kinder or crueller toward `rule` (-1 to 1). */
export function stepTone(s, rule, dt) { s.tone += (rule - s.tone) * (1 - Math.exp(-dt / TONE_TIME)); }

/** The step its tone calls for by now. */
export function lookFor(s) {
  const side = Math.sign(s.tone), size = Math.abs(s.tone), has = Math.sign(s.look) === side ? Math.abs(s.look) : 0;
  let n = 0;
  while (n < STEPS.length && size >= STEPS[n] - (n < has ? SLACK : 0)) n++;
  return n * side + 0;
}

/** A stroke for act `key`. Returns { skilled, habit }: what came of it, if anything. */
export function praised(s, key) {
  s.strokes++;
  const n = (s.praise[key] = (s.praise[key] ?? 0) + 1);
  let habit = null;
  if (s.habits.length < HABITS_MAX) for (const o of INVENTS) {
    if (s.habits.includes(o.habit)) continue;
    if ((o.from ? o.from.reduce((q, k) => q + (s.praise[k] ?? 0), 0) : s.strokes) < o.at || (o.from && !o.from.includes(key))) continue;
    s.habits.push(habit = o.habit);
    break;
  }
  return { skilled: n === SKILLED, habit };
}
/** A slap for act `key`: some of the pride in it goes, and a habit that came from it alone. */
export function scolded(s, key) {
  if (!s.praise[key]) return;
  s.praise[key] = Math.max(0, s.praise[key] - 2);
  s.habits = s.habits.filter((h) => { const o = INVENTS.find((q) => q.habit === h); return !o.from?.includes(key) || o.from.some((k) => (s.praise[k] ?? 0) > 0); });
}
export const skilled = (s, key) => (s.praise[key] ?? 0) >= SKILLED;

/** What it takes along to the next island: itself. Its friend, its place and its stones stay behind. */
export const packed = (s) => ({ tone: s.tone, look: s.look, praise: { ...s.praise }, strokes: s.strokes, habits: [...s.habits], meteors: s.meteors, fives: s.fives });
