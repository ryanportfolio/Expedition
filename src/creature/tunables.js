// Creature system tunables. Units: tiles, tiles/s, sim seconds, height units (8 px each).
export const CREATURE = {
  walkSpeed: 2, // tiles per second before brain.speedMult (weak halves it)
  maxStep: 2, // largest tile height change one step may cross (villagers: 1)
  dash: 3.4, // times walking speed when the ship calls
  hurry: 1.4, // times that when the player has sent it somewhere, or for a fire (never while weak)
  helloTime: 1.6, // seconds it waves when it first arrives
  thinkTime: 1.1, // seconds it stands before it sets off: it looks at what it has chosen, then up goes the tool
  proudTime: 0.8, // seconds of being pleased with itself after a deed, before it looks to the player
  // What it is a master of (praised for it often enough: src/creature/soul.js), it does this much quicker and better.
  skill: { pace: 1.5, walk: 1.2, build: 1.6, grow: 1.5, load: 1.6 },
  dawn: [0.36, 0.52], // share of the day in which the habit of watering at sunrise holds
  decisionInterval: 0.6, // seconds of idle between finishing one action and choosing the next
  // After a deed it looks to the player: what they do now is about that deed. It waits longer, up to
  // reviewMax, while the hand is over it (reviewSide px to either side, reviewUp px up from its feet),
  // then once it is told, for toldTime.
  reviewTime: 3.4,
  reviewMax: 7,
  reviewSide: 48,
  reviewUp: 110,
  toldTime: 1.3,
  noteTime: 1.8, // seconds a heart or a cloud floats over it
  likingFull: 0.4, // a learned score this high or low shows as liking or loathing it completely
  // Growing up: a kind deed counts 1, a stroke growPraise. Full grown at grownAt; sizeAt: shares of that at which it is drawn bigger.
  grownAt: 36,
  growPraise: 0.5,
  sizeAt: [0.25, 0.7],
  alignLean: 1, // how far the player's own good and evil shows in it, and how far its training does
  brainLean: 0.4,
  // Night, as a share of a day (src/render/daylight.js), and where its bed goes: this far from the temple.
  bedtime: [0.2, 0.36],
  bedReach: 4,
  buildTime: 12, // seconds at most it helps at one site before it looks round again
  buildRate: 3, // builders' worth of work it does there
  sidestep: 0.75, // tiles: somebody this close in front makes it step round them
  toll: { building: 12, field: 5, behind: 2.5, faceless: 7, hidden: 1.5, villager: 1.5 }, // path cost of walking there, in tiles
  senseRadius: 10, // candidates come from things this close to the creature
  mealFirst: 0.72, // at this hunger it goes and eats before anything but a fire
  farFoodHunger: 0.66, // at this hunger with no food in senseRadius, food farther off is offered
  tetherRadius: 3, // while tethered: candidates and wandering stay this close to the tether point
  tetherTime: 20, // seconds the creature stays by the tether point after arriving
  reach: 1.6, // the creature acts on targets this close to the tile centre it stands on
  chaseTries: 3, // re-paths after a moving target (a villager) before giving up
  wanderRadius: 4,
  // Seconds each action's pose is held once the creature is at its target.
  duration: { eat: 1.5, throw: 1.2, smash: 2, haul: 1.3, water: 2.5, play: 3.2, build: 1, poop: 2, idle: 1.5, wander: 0.5 },
  sleepMax: 30, // sleep ends at this many seconds or when fatigue reaches sleepWake
  sleepWake: 0.05,
  feedbackPose: 1, // seconds the happy or hurt pose shows after a stroke or slap
  thoughtTime: 3, // seconds a judged action stays in the thought after feedback
  animFps: 6,
  // Need relief per action, for the brain's utility (needs * satisfies) and completeAction.
  satisfies: {
    'eat:grain': { hunger: 0.6 },
    'eat:tree': { hunger: 0.5 }, // leaves: the tree is none the worse
    'eat:villager': { hunger: 0.8 },
    'throw:rock': { boredom: 0.5 },
    'throw:villager': { boredom: 0.5 },
    'throw:tree': { boredom: 0.5 },
    'smash:building': { boredom: 0.5 },
    'haul:wood': { boredom: 0.3 },
    'haul:rock': { boredom: 0.3 },
    'water:field': { boredom: 0.3 },
    'water:building': { boredom: 0.3 },
    'water:tree': { boredom: 0.3 },
    'build:building': { boredom: 0.3 },
    'play:none': { boredom: 0.6 },
    'play:villager': { boredom: 0.75 },
    'sleep:none': { fatigue: 1 },
    'poop:none': { boredom: 0.05 },
    'idle:none': {},
    'wander:none': { boredom: 0.1 },
  },
  grainBite: 60, // grain taken from a store per meal
  waterGrowth: 0.3, // field growth added by one watering
  smashDamage: 0.5, // building hp removed by one smash (a temple never goes below VILLAGE.templeMinHp)
  // The no-harm rule (src/creature/care.js).
  townEdge: 5, // tiles round a building that count as its village's land (a temple: VILLAGE.influenceR)
  orderRadius: 6, // an order at the rival village covers its things this close to the spot
  peopleClear: 2, // a thrown thing lands at least this far from people, plus how far they can run meanwhile
  throwTries: 12, // directions tried for a safe landing before it puts the thing back
  // How much each job is worth to the village now, added to the choice score (needs reach about 1).
  // A trip costs tripCost per tile, up to tripMax.
  use: { fire: 3, treeFire: 2.4, bed: 2, build: 1.3, site: 1.1, waterHungry: 0.95, water: 0.65, waterPlenty: 0.35, waterDawn: 1.25, wood: 0.8, ore: 0.45, orderRough: 0.2, orderKind: 0.3, goHome: 0.3 },
  tripCost: 0.01,
  tripMax: 0.4,
  // Above needStart a pressing need (hunger with food on offer, or fatigue) takes up to needCut of a
  // job's worth away, so it eats and sleeps between jobs. Fires are exempt.
  needStart: 0.6,
  needCut: 0.7,
  fieldDone: 0.9, // a field this grown needs no water
  wetTime: 30, // seconds a field it has watered stays wet: not watered again meanwhile
  woodRange: 14, // wood and trees are looked for this close to the giant and to where the wood is wanted
  oreRange: 25, // ore rocks, from the giant and from home
  browseRange: 40, // hungry, it looks this far for a tree to browse
  tetherFetch: 8, // sent to a building site short of wood, it fetches wood from this far round it
  fireRange: 24, // it drops what it does for a player building on fire this close
  recheck: 1, // seconds between looks at whether the job it walks to still needs doing
  avoidTime: 20, // seconds a target it could not reach or use is left out
  slapPause: 30, // seconds the thing it was slapped for is left out
  homeRadius: 14, // with nothing to do it drifts back when farther than this from home
  pileHaul: 150, // wood the creature takes from a store per haul, as a builder does (a felled tree yields its woodIn, as a forester's chop)
  gutPerMeal: 1, // poop is offered once the gut holds at least 1
  dungTime: 60, // seconds a dung item fertilizes before it is used up
  dungRadius: 4, // it boosts the nearest field within this many tiles
  dungGrowth: 1 / 90, // field growth per second added by dung (village base rate is 1/45)
  carryZ: 6, // height units above the ground at which the creature holds things
  throwSpeed: 10, // tiles/s horizontal launch speed
  throwLift: 14, // height units/s vertical launch speed (landing about 17 > the hand's lethal 16)
  // Brain parameters for this creature. A low temperature: it nearly always takes the best option, and
  // near ties still vary. Two full slaps right after an act forbid it for good; the first only makes
  // it less likely (and stops the act, see slapPause), since a stray right click is a slap too.
  brainParams: { forbidThreshold: -0.25, temperature: 0.1, fatigueRate: 1 / 420, always: ['water:building'] },
};
