// Village tunables and building definitions. Times in sim seconds, distances in tiles.
//
// Amounts follow the reference's scale (hundreds of wood per building, tens to hundreds per tree,
// grain in the hundreds): the step-1 retune multiplied every wood amount by 50 and every grain amount
// by 20 from the old log and sack counts, so a house still takes about three trees and a harvest
// still feeds five meals. Trees now hold different amounts by species and growth (woodIn).

export const VILLAGE = {
  walkSpeed: 1.75, // tiles per second
  hungrySpeed: 0.6, // speed factor while hungry with no grain to eat
  fleeSpeed: 1.4, // speed factor while fleeing
  fleeTime: 3, // seconds a scare lasts
  fleeReach: 4, // a fleeing villager heads for the tile farthest from the threat within this many steps
  strikeFearPad: 3, // villagers within strike r + this flee
  fireFearR: 2.5, // villagers this close to a burning building flee
  eatInterval: 120, // seconds between meals
  mealGrain: 30, // grain one meal eats
  chopTime: 6,
  treeWood: { broad: 120, pine: 80 }, // wood in a grown tree by species (scaled by growth); a felled tree is carried back as one load
  harvestTime: 3,
  tendTime: 4,
  buildStep: 2, // seconds of work per build visit before re-checking
  workRadius: 16, // foresters look for trees this far from the village centre
  looseItemRadius: 6, // villagers pick up dropped wood or grain this close
  fieldGrowTime: 45, // seconds from 0 to 1 growth, untended, no rain
  tendFactor: 2, // growth multiplier while a farmer works the field
  rainFactor: 2, // growth multiplier while a recent rain boost lasts
  rainBoostTime: 30, // seconds a rain event keeps the boost
  fieldYield: 160, // grain per harvest
  worshipPower: 0.14, // power per praying worshipper per second
  startPower: 20, // worship a new game starts with: enough for a first rain, heal or fire
  powerCap: 100,
  worshipShare: 0.25, // share of player adults sent to the temple by auto-assignment
  freeWorshipShare: 0.4, // and up to this share when there is no other work for them
  farmersPerField: 2, farmShare: 0.25, // a field takes a second farmer while farmers are under this share of adults
  rivalWorshipShare: 0.15, // rival villagers pray too; no god collects it
  builderShare: 0.3, // share of adults that may build while there are sites
  // Foresters stop once the stores hold this much wood on top of what the open sites still need. Low on
  // purpose: with 1500, a town with nothing to build sat on a heap of 1,700 wood after a minute.
  woodTarget: 600,
  woodPerHead: 8, // and this much more for each person: a bigger town builds bigger
  woodPlenty: 1000, // wood per store beyond which nobody fells another tree while nothing is planned
  forestShare: 0.34, // at most this share of adults cut wood while no site is short of it; the rest have time off
  haulLoad: 150, // wood a builder carries from a store to its site per trip (no more than the site still needs)
  // One store holds all three resources (step 3 of docs/gameplay-spec.md), up to storeCap of each, so
  // a growing town needs more stores. A store full of one resource takes no more of it.
  storeCap: 20000,
  // Ore: a mine near each village holds mineOre, finite; miners carry oreLoad a trip after mineTime of
  // work. The finer buildings cost ore, so miners are dealt while the stores hold less than oreTarget
  // on top of what the open sites still need, at most minersPerMine a mine and mineShare of adults (at
  // least one), and up to siteMineShare while a site waits for ore.
  mineOre: 12000,
  mineTime: 4,
  oreLoad: 130,
  oreTarget: 500,
  minersPerMine: 4,
  mineShare: 0.1,
  siteMineShare: 0.2,
  // Surface ore rocks: share of the map's rocks that carry ore, and the ore by rock size.
  oreRockShare: 0.3,
  oreRock: { 1: 100, 2: 250, 3: 500 },
  // Forests regrow (step 3). A forester plants a sapling where it fells a tree; a sapling grows to
  // a full tree in treeGrowTime (rain adds TUNING.rain.growthRate on top). Every spreadInterval the
  // sim tries spreadTries times to seed a sapling 1-2 tiles from a grown tree, on free grass at a
  // forest edge (1 to spreadCrowd trees within 1.6 tiles), no closer than spreadClear to a building,
  // while the island holds fewer trees than it started with. Rain seeds saplings too: rainSprout per
  // second of rain, on free grass under the cloud.
  treeGrowTime: 240,
  spreadInterval: 2,
  spreadTries: 3,
  spreadCrowd: 4,
  spreadClear: 2,
  rainSprout: 0.5,
  assignInterval: 2,
  homeReach: 1, // someone set down this close to a home, with no workplace in reach, moves in there
  dropRadius: 2, // hand drop within this distance of a target reassigns
  // Families (lives.js): seconds a couple with a free bed waits for a child, on average, in a town with a
  // pace of 1 (town.js birthPace: from 0.6 when glum to 1.3 when happy); then its years as a child.
  familyEvery: { player: 30, rival: 130 },
  childhood: 200,
  startKids: { player: 2, rival: 3 }, // of startPop
  handAwake: 45, // seconds someone the hand set down works on, whatever the hour
  // Buckets: how much faster people run with one, how long before anybody thinks of it, and the heat a
  // second that comes out of a soaked building (a fire gains 0.5). A house hit by a fire miracle is past
  // saving by the time the water comes; the ones it spreads to are not.
  bucketSpeed: 1.6, alarm: 3, bucketPower: 0.75,
  mendRate: 0.05, // hp a second one builder puts back into a chipped or scorched building
  patience: 35, // seconds the player's town goes short of beds, food or store room before its people build for themselves
  staking: 5, // seconds they take to pace the plot out
  birthCost: 60, // grain per new villager
  birthReserve: 120, // grain kept back before births
  birthPlenty: 6, // and this much more for every head of the town: nobody starts a family on an empty store
  rivalPlanInterval: 70, // rival places a new blueprint at most this often
  influenceR: 10, // village influence (where blueprints go, and loose ore miners fetch): within this of the own temple centre
  buildingInfluenceR: 5, // or within this of a finished own building centre (blueprints and the mine do not count)
  dyingTime: 6, // seconds a dying villager lies there: a heal in that time brings them back
  // Recovery after fire and other losses (both villages).
  clearTime: 6, // seconds of builder work to clear one wreck away
  rebuildInterval: 2, // seconds between checks for lost buildings to re-place
  rebuildSites: 2, // re-placed (lost-building) sites a village keeps open at once; its own cap, separate from the player's blueprints, which are never refused for their number
  gatherShare: 0.5, // with no wood in stock and sites waiting for it, at least this share of adults cut wood before builders and worshippers are dealt
  foodShare: 0.25, // with no grain in store (and a store and fields standing), at least this share of adults farm before anyone else is dealt
  salvageShare: 0.75, // share (rounded down) of the timber and stacked wood in a wreck, and of the grain and ore in a store wreck, that clearing it salvages
  rebuildRadius: 4, // tiles from the old centre a re-placed blueprint may move when the old spot is taken; a blueprint of the lost type placed this close (or on the wreck) stands in for it
  rebuildRetry: 10, // seconds before a lost building with no free spot is tried again
  rebuildOrder: ['store', 'field', 'house', 'villa', 'shrine', 'tavern', 'garden', 'statue'], // which lost buildings come back first: the store, then food, homes
  essentials: ['store', 'field', 'house'], // a village with none of these standing builds one before anything else
  oneOf: ['store'], // the store: a lost one is re-placed at once (beside its wreck if need be) when the village has none standing or going up, and not at all when it has
  wreckWait: 30, // seconds a lost building waits for builders to clear its wreck before it is re-placed beside it
  // Temples (player and rival) and mines are stone: no hp write takes them below this (fire,
  // lightning, a thrown object, a creature smash; stoneHp in sim.js floors every write since round
  // 43), so they are never wrecked and worship resumes once a fire on a temple is out.
  templeMinHp: 0.2,
  settlerMinPop: 3, // below this many villagers, settlers arrive at a standing or ruined temple
  settlerInterval: 15, // seconds between settlers while the village is that small
  startPop: { player: 14, rival: 20 },
  startWood: { player: 450, rival: 500 }, // the player can put one thing up at once, whichever it is
  startGrain: { player: 400, rival: 500 },
  startOre: { player: 200, rival: 300 },
  layInterval: 1, // seconds between looks at whether the streets need laying again
  doubtBirths: 3, // the more the rival's people believe in the player, the fewer children they have at home: up to 1 + this times slower
  // Streets (streets.js): walking one is faster, and paths prefer it.
  streetSpeed: 1.25,
  // The hand: a site fed by pouring wood from the hand rises at once, but god-building costs this
  // many times the wood builders would use (the extra pays for the labour).
  godBuildFactor: 1.5,
};

/** What the town wants, how that sets its mood, and its splendour (town.js). */
export const TOWN = {
  every: 1, // seconds between looks at the town
  // Wants, 0 (content) to 1 (pressing). One tavern serves funPer people, one shrine faithPer; beauty is
  // counted in points (KINDS beauty), one point for every beautyPer people. Below `from` people nobody
  // misses the thing yet.
  grainPer: 45, // grain in store per person at which nobody worries about food
  funPer: 26, faithPer: 32, beautyPer: 7,
  from: { fun: 15, beauty: 13, faith: 20 },
  wantFrom: 0.2, // a need under this is not worth asking for
  wantStick: 0.12, // another need must be this much more pressing to take over
  // Mood: 1 less each need's share, moving moodRate of the way a second. It never falls under moodMin, and
  // births keep a floor, so an unhappy town grows slower but always gets out.
  moodWeight: { homes: 0.3, food: 0.35, fun: 0.16, beauty: 0.16, faith: 0.12 },
  moodRate: 0.03, moodMin: 0.15, startMood: 0.7,
  grief: 0.12, griefFade: 0.004, griefMax: 0.4, // mood lost per own villager who dies, and got back a second
  birthPace: [0.6, 0.7], // how readily they start families at mood 0, and what a full mood adds
  // Splendour: what every finished building is worth (KINDS), and one for each person with a bed; mood
  // lifts the sum from moodLift[0] to the whole of it.
  moodLift: [0.65, 0.35],
  // A shrine lets worship build higher and makes each prayer count for more.
  shrineCap: 25, shrinePrayer: 0.15,
};

/** People walking over from the village that believes less in itself (sim.js, alignment tuning.steps). */
export const MIGRATION = {
  gap: 0.8, // seconds between two of a group setting off
  least: 2, most: 7, // people in a group
  share: 0.2, // of the village's people, unless least or most says otherwise
  keep: 4, // people who stay until belief is full
  arrive: 7, // tiles from the town centre at which a newcomer has arrived
  speed: { awe: 1.15, fear: 0.9 },
  lastSpeed: 1.8, lastGap: 0.25, // the last of them, once the village is won, come running and all together
};

/** Building kinds: footprint (fw x fh tiles), wood and ore cost, build time, beds (cap), splendour and
 * beauty points, the name and blurb the build menu shows. The mine is prebuilt like the temple: setup
 * places it, and it is never a blueprint. */
export const KINDS = {
  temple: { fw: 3, fh: 3, cost: 0, ore: 0, buildTime: 220, cap: 0, splendour: 40, beauty: 0, name: 'Temple', blurb: 'Where they pray to you.' },
  house: { fw: 2, fh: 2, cost: 300, ore: 0, buildTime: 20, cap: 4, splendour: 9, beauty: 0, name: 'House', blurb: 'A home for four. Snug.' },
  villa: { fw: 3, fh: 2, cost: 550, ore: 200, buildTime: 34, cap: 9, splendour: 26, beauty: 0, name: 'Villa', blurb: 'A grand home for nine. They will show off.' },
  field: { fw: 3, fh: 3, cost: 100, ore: 0, buildTime: 10, cap: 0, splendour: 3, beauty: 0, name: 'Field', blurb: 'Grows grain. One feeds about ten.' },
  store: { fw: 2, fh: 2, cost: 400, ore: 0, buildTime: 25, cap: 0, splendour: 6, beauty: 0, name: 'Store', blurb: 'Keeps grain, wood and ore dry.' },
  tavern: { fw: 3, fh: 2, cost: 500, ore: 150, buildTime: 30, cap: 0, splendour: 24, beauty: 0, name: 'Tavern', blurb: 'Songs, stew and gossip. Mostly gossip.' },
  garden: { fw: 2, fh: 2, cost: 150, ore: 60, buildTime: 14, cap: 0, splendour: 10, beauty: 2, name: 'Garden', blurb: 'Flowers and a fountain. Makes people smile.' },
  statue: { fw: 1, fh: 1, cost: 60, ore: 250, buildTime: 16, cap: 0, splendour: 15, beauty: 1, name: 'Statue', blurb: 'You, in stone. It changes as you do.' },
  shrine: { fw: 2, fh: 2, cost: 350, ore: 250, buildTime: 28, cap: 0, splendour: 28, beauty: 0, name: 'Shrine', blurb: 'Prayers count for more, and you can save more.' },
  windmill: { fw: 2, fh: 2, cost: 450, ore: 120, buildTime: 30, cap: 0, splendour: 18, beauty: 0, reach: 6, name: 'Windmill', blurb: 'Fields near it give twice as much.' },
  bathhouse: { fw: 3, fh: 3, cost: 500, ore: 300, buildTime: 36, cap: 0, splendour: 30, beauty: 1, name: 'Bathhouse', blurb: 'Hot water. Nobody has ever left it cross.' },
  harbour: { fw: 2, fh: 2, cost: 500, ore: 100, buildTime: 30, cap: 0, splendour: 22, beauty: 0, name: 'Harbour', blurb: 'Goes on the shore. Boats bring odd things.' },
  wonder: { fw: 5, fh: 5, cost: 3000, ore: 1000, buildTime: 1300, cap: 0, splendour: 150, beauty: 6, tab: 'wonder', name: 'Wonder', blurb: 'One for each island. It turns out like you.' },
  // Trims (trims.js): set down by hand at once, for nothing, one tile each.
  path: { fw: 1, fh: 1, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, tab: 'trim', name: 'Path', blurb: 'Hold and draw. Again to take it up.' },
  flowers: { fw: 1, fh: 1, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, tab: 'trim', name: 'Flowers', blurb: 'For no reason at all.' },
  hedge: { fw: 1, fh: 1, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, tab: 'trim', name: 'Hedge', blurb: 'Clipped. Mostly.' },
  bench: { fw: 1, fh: 1, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, tab: 'trim', name: 'Bench', blurb: 'They will sit on it.' },
  lamp: { fw: 1, fh: 1, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, tab: 'trim', name: 'Lamp', blurb: 'Lit every night.' },
  tree: { fw: 1, fh: 1, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, tab: 'trim', name: 'Tree', blurb: 'Give it a minute.' },
  mine: { fw: 2, fh: 2, cost: 0, ore: 0, buildTime: 0, cap: 0, splendour: 0, beauty: 0, name: 'Mine', blurb: 'Ore comes out. Miners too, usually.' },
};
/** Kinds with beds, and kinds whose copies never bore anyone. */
export const HOMES = Object.keys(KINDS).filter((k) => KINDS[k].cap > 0);
export const DECOR = ['garden', 'statue'];
/** Good neighbours: a home within NICE.reach tiles of one is a finer home (NICE.worth more splendour for each
 * kind near it, up to NICE.most), and puts out flowers to show it. */
export const NICE = { kinds: ['garden', 'statue', 'bathhouse', 'tavern', 'shrine'], reach: 5.5, worth: 3, most: 3 };

export const WONDER = {
  outside: 5, // tiles past the town's land it may stand
  people: 40, // a smaller town than this has not the hands for it
  belief: 0.14, // won in the other village the moment it is done
  crew: 12, crewShare: 0.4, // people at most who build at it, and the share of adults that may
  growth: 1.7, // how much faster fields grow under a kind one
  cruelPrice: 0.5, calmPower: 0.5, // what a cruel miracle costs under a cruel one; worship a second from the third
  stare: 9, // seconds between looks from across the bay
};
export const FESTIVAL = {
  least: 80, // grain that starts one
  long: [46, 78], // seconds it lasts, by the size of the gift
  dusk: 7, hour: 0.13, // seconds the day takes to turn, and the hour it turns to
  tables: 6, crowd: 90, eats: 0.9, keep: 14, // people at most, grain each eats a second, and grain a head the stores keep
  mood: 0.03, births: 4, after: 90, // mood a second; how much more readily families start, and for how long after
  stay: 0.4, visitSpeed: 1.9, // share of the visitors who stay; how fast they run over
};
export const BOATS = { outside: 11, /* tiles past the town's land a harbour may stand: the sea is where it is */ first: 14, every: [80, 120], sail: 9, dock: 9, sacks: 500, rate: 0.7, pilgrims: 70, party: 3 };
/** Looks a kind comes in (buildings.js draws them): a new one takes the look its neighbours have least. */
export const LOOK_COUNT = { house: { player: 7, rival: 4 }, villa: { player: 2, rival: 2 }, garden: { player: 2, rival: 2 } };

/** Wood left in tree t: what the hand has not drawn out yet, else its species' full amount scaled by
 * its growth (whole units, at least 1). Foresters, the creature and the hand all take this much. */
export function woodIn(t) {
  if (typeof t.wood === 'number') return t.wood;
  return Math.max(1, Math.round((VILLAGE.treeWood[t.species] ?? VILLAGE.treeWood.broad) * (t.growth ?? 1)));
}

export const PLACEABLE = ['house', 'villa', 'field', 'store', 'tavern', 'garden', 'statue', 'shrine', 'windmill', 'bathhouse', 'harbour', 'wonder', 'path', 'flowers', 'hedge', 'bench', 'lamp', 'tree'];
export const JOBS = ['farmer', 'forester', 'miner', 'builder', 'worshipper', 'idle', 'child'];
/** Resources a store holds, each up to VILLAGE.storeCap. */
export const STOCK_KINDS = ['grain', 'wood', 'ore'];

/** Ore in rock r: what the hand has not drawn out yet, else its size's full amount; 0 for a plain
 * rock. The terrain system marks ore rocks (`ore: true`) when it spawns the map's rocks. */
export function oreIn(r) {
  if (!r?.ore) return 0;
  if (typeof r.oreLeft === 'number') return r.oreLeft;
  return VILLAGE.oreRock[r.size] ?? VILLAGE.oreRock[2];
}

/** Starting layouts: kind and preferred distance from the village centre (each village's own style). */
export const START_LAYOUT = {
  // A handful of homes round a small green, the garden on it.
  player: [['garden', 0], ['store', 4], ['house', 3.5], ['house', 3.5], ['house', 4], ['house', 4.5], ['field', 7], ['field', 7], ['mine', 10]],
  // Rival style: a tight ring of houses round its store, fields pushed out together. Further along than
  // the player's: something to look up to at first.
  rival: [['store', 1.5], ['house', 4.5], ['house', 4.5], ['house', 4.5], ['house', 4.5], ['house', 5], ['tavern', 5.5], ['garden', 5], ['statue', 4], ['field', 8], ['field', 8], ['mine', 10]],
};
