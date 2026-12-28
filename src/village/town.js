// What a town is like to live in and to look at: its wants, its mood and its splendour, for each of the
// two villages. Read by the sim (pace of work, births, what the rival builds next), by the alignment
// system (splendour wins people over) and by the interface (game.state.town).
//
// Wants. Five needs, each 0 (content) to 1 (pressing): homes, food, fun, beauty, faith. The town asks
// for the most pressing one, less for a thing already going up, and sticks to it until another is
// clearly worse. Mood follows what people feel the lack of now (a bed tonight, a meal, a place to go)
// and the friends they lost. It moves slowly and never reaches 0.
//
// Splendour. One number, counted the same way for both villages: the worth of every finished building
// (each further copy of a kind is worth less; one with room round it or on a street is worth more), and
// one for each person who has a bed; lifted by mood, and for the player by a god of strong character,
// kind or cruel.
import { KINDS, DECOR, HOMES, TOWN as C } from './config.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** How much a need weighs when the town picks what to ask for. */
const VOICE = { food: 1, homes: 1, fun: 0.85, beauty: 0.8, faith: 0.75 };
export const NEEDS = Object.keys(VOICE);

export const newTown = () => ({
  mood: C.startMood, grief: 0, splendour: 0, beds: 0, homeless: 0, pop: 0, want: null,
  felt: { homes: 0, food: 0, fun: 0, beauty: 0, faith: 0 }, ask: { homes: 0, food: 0, fun: 0, beauty: 0, faith: 0 },
});

/** What building answers `need` best in a town with `n` of each kind. */
function answer(need, n, s) {
  if (need === 'homes') return n.house >= 6 && n.villa * 3 < n.house ? 'villa' : 'house';
  if (need === 'food') return !n.store || !s.grainRoom ? 'store' : 'field';
  if (need === 'fun') return 'tavern';
  if (need === 'faith') return 'shrine';
  return n.garden > n.statue ? 'statue' : 'garden';
}

/**
 * Works town `t` out afresh, `dt` seconds after the last time. `s` is the state of the village:
 * { done: finished usable buildings by id, sites: open sites, pop, grain, grainRoom, character (0..1),
 *   roomy(b), onStreet(b) }.
 */
export function updateTown(t, s, dt) {
  const n = {}, going = {};
  for (const k of Object.keys(KINDS)) n[k] = going[k] = 0;
  let beds = 0, beauty = 0, soon = 0;
  for (const b of s.done) { n[b.type]++; beds += KINDS[b.type].cap; beauty += KINDS[b.type].beauty; }
  for (const b of s.sites) { going[b.type]++; soon += KINDS[b.type].cap; }
  const { pop } = s, heads = Math.max(1, pop), homeless = Math.max(0, pop - beds);

  // ---- wants
  const { ask, felt } = t, perHead = s.grain / heads;
  const share = (have, per, from) => (pop < from ? 0 : clamp01(pop / per - have));
  const beautyNeed = pop / C.beautyPer;
  ask.homes = clamp01((3 + pop - beds - soon) / (3 + pop * 0.1));
  ask.food = clamp01(1 - perHead / C.grainPer) * ((n.field + going.field) * 10 >= pop && n.store ? 0.4 : 1);
  ask.fun = share(n.tavern + going.tavern, C.funPer, C.from.fun);
  ask.beauty = pop < C.from.beauty ? 0 : clamp01((beautyNeed - beauty - going.garden * 2 - going.statue) / Math.max(2, beautyNeed * 0.5));
  ask.faith = share(n.shrine + going.shrine, C.faithPer, C.from.faith);
  felt.homes = clamp01(homeless / (heads * 0.3));
  felt.food = clamp01(1 - perHead / 20);
  felt.fun = share(n.tavern, C.funPer, C.from.fun);
  felt.beauty = pop < C.from.beauty ? 0 : clamp01((beautyNeed - beauty) / Math.max(2, beautyNeed * 0.5));
  felt.faith = share(n.shrine, C.faithPer, C.from.faith);

  let need = null, top = C.wantFrom;
  for (const k of NEEDS) if (ask[k] * VOICE[k] > top) { top = ask[k] * VOICE[k]; need = k; }
  const was = t.want?.need;
  if (was && was !== need && ask[was] * VOICE[was] > C.wantFrom && top < ask[was] * VOICE[was] + C.wantStick) need = was;
  t.want = need ? { need, urgency: clamp01(ask[need]), build: answer(need, n, s) } : null;

  // ---- mood
  t.grief = Math.max(0, t.grief - C.griefFade * dt);
  let goal = 1 - t.grief;
  for (const k of NEEDS) goal -= felt[k] * C.moodWeight[k];
  t.mood += (Math.max(C.moodMin, Math.min(1, goal)) - t.mood) * Math.min(1, C.moodRate * dt);

  // ---- splendour
  const copies = {};
  let sum = 0;
  for (const b of s.done) {
    const c = (copies[b.type] = (copies[b.type] ?? 0) + 1) - 1;
    const worth = DECOR.includes(b.type) ? 1 : Math.max(C.repeatMin, C.repeat ** c);
    sum += KINDS[b.type].splendour * worth * (s.roomy(b) ? C.room : 1) * (s.onStreet(b) ? C.street : 1);
  }
  sum = Math.max(0, sum + (pop - homeless) * C.perPerson + homeless * C.perHomeless);
  t.splendour = Math.round(sum * (C.moodLift[0] + C.moodLift[1] * t.mood) * (1 + C.alignLift * s.character));
  Object.assign(t, { beds, homeless, pop, shrines: n.shrine });
  return t;
}

/** Someone of the town died. */
export function grieve(t) { t.grief = Math.min(C.griefMax, t.grief + C.grief); }
/** How fast people of this mood work, and how readily they start families. */
export const workPace = (t) => C.pace[0] + C.pace[1] * t.mood;
export const birthPace = (t) => C.birthPace[0] + C.birthPace[1] * t.mood;
export { HOMES };
