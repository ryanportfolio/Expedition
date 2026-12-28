// What the two advisors can say. Pure data and small tests over the snapshot that
// src/guide/guide.js builds: no game object, no events, no clock of its own.
//
// Entry: { id, who, priority, when(s), text, point(s), done(s) }, and optionally
//   stamp(s)  the time of the event the line answers. A new stamp makes the same line news again,
//             so a second failed miracle is spoken about even right after the first.
//   sticky    stays until done. The first steps use it: a new player with nothing to follow is
//             worse off than one who sees the same line for a while, and any line can be dismissed.
// text is a string, or a function of the snapshot. Its result is kept while the line is up, so
// numbers in it never tick.
//
// Every line is a promise to the player, so each is tied to what the code does; when a rule in
// src/village, src/miracles, src/creature or src/alignment changes, read the lines about it again.

/** Lines at or above this priority may cut another one short. */
export const URGENT = 90;
/** Characters that fit the advisors' panel. */
export const MAX_TEXT = 72;

const cap = (word) => word[0].toUpperCase() + word.slice(1);
const at = (id) => (id == null ? null : { entityId: id });
const step = (name) => (s) => s.step === name;
const past = (name) => (s) => s.step !== name;
const needsPower = (s) => s.step === 'orb' || s.step === 'act';
const canPay = (s, miracle) => !!s.costs && s.power >= s.costs[miracle];
const orb = (s, miracle) => at(s.orbs[miracle] ?? s.temple);

const settled = (s) => s.step === null && !s.won; // first steps behind the player, the land not yet won
const running = (s) => s.step === null;
const bedsFull = (s) => running(s) && s.home && s.home.cap > 0 && s.home.pop >= s.home.cap && !s.home.houseSite;
const bedsFew = (s) => running(s) && s.home && s.home.pop === s.home.cap - 1 && !s.home.houseSite;
const grainLow = (s) => running(s) && s.home && s.home.store && s.home.grain < s.home.pop * 20;
const needsWood = (s) => running(s) && s.home && s.home.woodSite !== null;
const storeFull = (s) => running(s) && s.home && s.home.fullOf !== null && !s.home.storeSite;
const giantIs = (need, level) => (s) => running(s) && !!s.giant && !s.giant.sent && s.giant[need] >= level;
const giantOk = (need, level) => (s) => !s.giant || s.giant.sent || s.giant[need] < level;
const justWon = (s) => s.won && s.wonFor < 10; // the win has the stage to itself
const almost = (s) => settled(s) && s.belief >= 0.85;

export const ADVICE = [
  // ---- the first minutes, in order
  {
    id: 'lamb-lift', who: 'lamb', priority: 80, sticky: true, when: step('lift'), done: past('lift'),
    text: 'Hold the left button on a villager to lift them. They trust you.',
    point: (s) => at(s.villager),
  },
  {
    id: 'crow-lift', who: 'crow', priority: 80, sticky: true, when: step('lift'), done: past('lift'),
    text: 'Lift one, then flick the mouse as you let go. They fly quite well.',
    point: (s) => at(s.villager),
  },
  {
    id: 'lamb-pray', who: 'lamb', priority: 79, sticky: true, when: step('pray'), done: past('pray'),
    text: 'A villager set down gently at your temple prays and earns worship.',
    point: (s) => at(s.temple),
  },
  {
    id: 'crow-pray', who: 'crow', priority: 79, sticky: true, when: step('pray'), done: past('pray'),
    text: 'Set one down at the temple and make them pray. Worship buys fire.',
    point: (s) => at(s.temple),
  },
  {
    // An orb let go without the worship to pay for it only fizzles, so the orb lines wait for it.
    id: 'lamb-wait', who: 'lamb', priority: 78, sticky: true,
    when: (s) => needsPower(s) && s.praying > 0 && !!s.costs && !canPay(s, 'rain'),
    done: (s) => !needsPower(s) || canPay(s, 'rain'),
    text: (s) => `Prayer is earning you worship. Rain needs ${s.costs.rain}, so give it a moment.`,
    point: (s) => at(s.temple),
  },
  {
    id: 'crow-wait', who: 'crow', priority: 76, sticky: true,
    when: (s) => s.step === 'orb' && s.praying > 0 && !!s.costs && !canPay(s, 'fire'),
    done: (s) => s.step !== 'orb' || canPay(s, 'fire'),
    text: (s) => `Fire needs ${s.costs.fire} worship. Let them pray. I can wait. A little.`,
    point: (s) => at(s.temple),
  },
  {
    id: 'lamb-orb', who: 'lamb', priority: 77, sticky: true,
    when: (s) => s.step === 'orb' && !!s.home?.field && canPay(s, 'rain'), done: past('orb'),
    text: 'Drag Rain from the bottom of the screen onto a field. Crops love it.',
    point: (s) => at(s.home?.field) ?? orb(s, 'rain'),
  },
  {
    id: 'crow-orb', who: 'crow', priority: 77, sticky: true,
    when: (s) => s.step === 'orb' && canPay(s, 'fire'), done: past('orb'),
    text: 'Or drag Fire onto some trees. Not near the houses. Or near them.',
    point: (s) => orb(s, 'fire'),
  },
  {
    id: 'lamb-build', who: 'lamb', priority: 76, sticky: true, when: step('build'), done: past('build'),
    text: 'Top left shows what your people want. Click it, then click the ground.',
    point: () => null,
  },
  {
    id: 'crow-build', who: 'crow', priority: 76, sticky: true, when: step('build'), done: past('build'),
    text: 'They want things now. Open Build and give them something. Or do not.',
    point: () => null,
  },
  {
    id: 'lamb-giant', who: 'lamb', priority: 76, sticky: true, when: step('giant'), done: past('giant'),
    text: 'Your giant learns from you. When it does well, rub it to say so.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'crow-giant', who: 'crow', priority: 76, sticky: true, when: step('giant'), done: past('giant'),
    text: 'Right-click the giant to scold it. It remembers. It has a big heart.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'lamb-visit', who: 'lamb', priority: 75, sticky: true, when: step('visit'), done: past('visit'),
    text: 'We have neighbours. Click the sign \'Their village\' to visit them.',
    point: (s) => s.rival,
  },
  {
    id: 'crow-visit', who: 'crow', priority: 75, sticky: true, when: step('visit'), done: past('visit'),
    text: 'They sleep too well over there. Click the sign \'Their village\'.',
    point: (s) => s.rival,
  },
  {
    id: 'lamb-act', who: 'lamb', priority: 74, sticky: true,
    when: (s) => s.step === 'act' && canPay(s, 'rain'), done: past('act'),
    text: 'Take a rain orb to their village and let go. Kindness wins them over.',
    point: (s) => s.rival,
  },
  {
    id: 'crow-act-fire', who: 'crow', priority: 74, sticky: true,
    when: (s) => s.step === 'act' && canPay(s, 'fire'), done: past('act'),
    text: 'Take a fire orb to their village and let go. Fear wins them over too.',
    point: (s) => s.rival,
  },
  {
    // Costs no worship, so the crow has something to offer while prayer is still slow.
    id: 'crow-act-throw', who: 'crow', priority: 73, sticky: true,
    when: (s) => s.step === 'act' && !canPay(s, 'fire') && s.rivalVillager !== null, done: past('act'),
    text: 'Throw one of their villagers, hard. The rest will fear you.',
    point: (s) => at(s.rivalVillager),
  },

  // ---- urgent: the moment to act is short
  {
    id: 'lamb-fizzle', who: 'lamb', priority: 95, stamp: (s) => s.fizzle?.at,
    when: (s) => !!s.fizzle && !justWon(s), done: (s) => !s.fizzle || s.power >= s.fizzle.cost,
    text: (s) => `${cap(s.fizzle.miracle)} costs ${s.fizzle.cost} worship and you had ${s.fizzle.had}. Prayer earns more.`,
    point: (s) => at(s.temple),
  },
  {
    id: 'lamb-won', who: 'lamb', priority: 92, when: (s) => s.won && s.wonFor < 30, done: (s) => !s.won || s.wonFor >= 30,
    text: (s) => (s.wonHow === 'scare'
      ? 'Both villages are yours now. Be gentle with them, if you can.'
      : 'Both villages are yours now. Kindness brought them to you.'),
    point: () => null,
  },
  {
    id: 'crow-won', who: 'crow', priority: 92, when: (s) => s.won && s.wonFor < 30, done: (s) => !s.won || s.wonFor >= 30,
    text: (s) => (s.wonHow === 'scare'
      ? 'Both villages are yours. Fear works. I did say.'
      : 'Both villages are yours. With kindness. How dull.'),
    point: () => null,
  },

  // ---- later, only from what is happening
  {
    id: 'lamb-giant-kind', who: 'lamb', priority: 60,
    when: (s) => running(s) && !!s.deed && !s.deed.answered, done: (s) => !!s.deed?.answered,
    text: 'The giant did a good deed. Rub it now with the left button!',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'lamb-almost', who: 'lamb', priority: 50, when: almost, done: (s) => s.won,
    text: 'Their village is nearly yours. A few more kind miracles!',
    point: (s) => s.rival,
  },
  {
    id: 'crow-almost', who: 'crow', priority: 50, when: almost, done: (s) => s.won,
    text: 'Their village is nearly yours. A few more frights will do it.',
    point: (s) => s.rival,
  },
  {
    id: 'lamb-outshine', who: 'lamb', priority: 48, when: (s) => settled(s) && s.outshines, done: (s) => s.won || !s.outshines,
    text: 'Your town is finer than theirs. Their people have noticed.',
    point: () => null,
  },
  {
    id: 'lamb-slip', who: 'lamb', priority: 45,
    when: (s) => settled(s) && s.slipping && canPay(s, 'rain'), done: (s) => s.won || !s.slipping,
    text: 'Their village is forgetting you. Take them rain or healing.',
    point: (s) => s.rival,
  },
  {
    id: 'crow-slip', who: 'crow', priority: 45,
    when: (s) => settled(s) && s.slipping && s.rivalVillager !== null, done: (s) => s.won || !s.slipping,
    text: 'Their village is forgetting you. Throw one of theirs, hard.',
    point: (s) => at(s.rivalVillager),
  },
  {
    id: 'lamb-grain', who: 'lamb', priority: 40,
    when: (s) => grainLow(s) && s.home.field !== null && s.home.farmersSet === 0,
    done: (s) => !s.home || s.home.farmersSet > 0 || s.home.grain >= s.home.pop * 30,
    text: 'Grain is low. Set a villager down on a field and they will farm it.',
    point: (s) => at(s.home?.field),
  },
  {
    id: 'lamb-no-field', who: 'lamb', priority: 40,
    when: (s) => grainLow(s) && s.home.field === null && !s.home.fieldSite,
    done: (s) => !s.home || s.home.field !== null || s.home.fieldSite,
    text: 'Grain is low and you have no field. Press B and plan one.',
    point: (s) => at(s.temple),
  },
  {
    id: 'crow-grain', who: 'crow', priority: 40, when: grainLow, done: (s) => !s.home || s.home.grain >= s.home.pop * 30,
    text: 'Grain is low. Fewer mouths would eat less. The sea is deep.',
    point: () => null,
  },
  {
    // The village sends no one to pray while it starves, and the player may have moved the rest.
    id: 'lamb-no-prayer', who: 'lamb', priority: 38,
    when: (s) => settled(s) && !!s.home && s.home.pop > 0 && s.temple !== null && s.praying === 0 && !!s.costs && !canPay(s, 'rain'),
    done: (s) => s.praying > 0,
    text: 'No one is praying. Set a villager down at your temple.',
    point: (s) => at(s.temple),
  },
  {
    id: 'lamb-beds-full', who: 'lamb', priority: 35, when: bedsFull, done: (s) => !bedsFull(s),
    text: 'Every bed is full. Press B, pick a home and click the ground.',
    point: () => null,
  },
  {
    id: 'crow-beds-full', who: 'crow', priority: 35, when: bedsFull, done: (s) => !bedsFull(s),
    text: 'Every bed is full. Build a house, or throw a few in the sea.',
    point: () => null,
  },
  {
    id: 'lamb-beds-few', who: 'lamb', priority: 25, when: bedsFew, done: (s) => !s.home || s.home.houseSite,
    text: 'Only one bed is free. A new home would be welcome soon.',
    point: () => null,
  },
  {
    id: 'lamb-wood', who: 'lamb', priority: 32, when: needsWood, done: (s) => !needsWood(s),
    text: 'Your building needs wood. Drag a tree onto it and let go gently.',
    point: (s) => at(s.home?.woodSite),
  },
  {
    id: 'crow-wood', who: 'crow', priority: 32, when: needsWood, done: (s) => !needsWood(s),
    text: 'That building needs wood. Rip up a tree and drop it on top.',
    point: (s) => at(s.home?.woodSite),
  },
  {
    id: 'crow-giant-hungry', who: 'crow', priority: 30,
    when: (s) => giantIs('hunger', 0.7)(s) && settled(s) && s.rival !== null, done: giantOk('hunger', 0.5),
    text: 'The giant is hungry. Click it, then right-click their village.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'lamb-giant-bored', who: 'lamb', priority: 20,
    when: (s) => giantIs('boredom', 0.8)(s) && s.home?.field != null, done: giantOk('boredom', 0.6),
    text: 'The giant is bored. Click it, then right-click by a field to help.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'crow-giant-bored', who: 'crow', priority: 20,
    when: (s) => giantIs('boredom', 0.8)(s) && settled(s) && s.rival !== null, done: giantOk('boredom', 0.6),
    text: 'The giant is bored. Click it, then right-click by a house of theirs.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'lamb-giant-tired', who: 'lamb', priority: 18, when: giantIs('fatigue', 0.85), done: giantOk('fatigue', 0.5),
    text: 'The giant is tired. Rub it as it lies down and it learns to rest.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'crow-giant-tired', who: 'crow', priority: 18, when: giantIs('fatigue', 0.85), done: giantOk('fatigue', 0.5),
    text: 'The giant is tired. Right-click it as it lies down. Rest is for rocks.',
    point: (s) => at(s.giant?.id),
  },
  {
    id: 'lamb-store', who: 'lamb', priority: 28, when: storeFull, done: (s) => !storeFull(s),
    text: (s) => `Your store is nearly full of ${s.home.fullOf}. Press B and plan another.`,
    point: (s) => at(s.home?.fullStore),
  },
  {
    id: 'crow-store', who: 'crow', priority: 28, when: storeFull, done: (s) => !storeFull(s),
    text: (s) => `All that ${s.home.fullOf} in one store. It would burn beautifully.`,
    point: (s) => at(s.home?.fullStore),
  },
];
