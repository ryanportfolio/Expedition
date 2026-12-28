// The giant in plain words, for the interface: its name, what it is doing now and what it has learned.
export const NAME = 'Tump';

/** What it can always be taught about, in the order the interface lists it. */
export const KNOWN = Object.freeze(['water:field', 'haul:wood', 'build:building', 'haul:rock', 'play:villager']);

const LESSONS = {
  'water:field': 'watering crops', 'water:building': 'putting out fires', 'water:tree': 'stamping out fires',
  'haul:wood': 'fetching wood', 'haul:rock': 'fetching ore', 'build:building': 'helping builders',
  'play:villager': 'dancing with people', 'play:none': 'playing ball', 'eat:grain': 'eating grain', 'eat:tree': 'nibbling leaves',
  'poop:none': 'feeding the soil', 'throw:rock': 'throwing rocks', 'throw:tree': 'throwing trees',
  'eat:villager': 'eating people', 'throw:villager': 'throwing people', 'smash:building': 'smashing houses',
};
const GOING = {
  'water:field': 'off to water the crops', 'water:building': 'running to a fire', 'water:tree': 'running to a fire',
  'build:building': 'off to help the builders', 'haul:wood': 'off to fetch wood', 'haul:rock': 'off to fetch ore',
  'play:villager': 'looking for a dance', 'eat:grain': 'off to find a snack', 'eat:tree': 'off to find a snack', 'sleep:none': 'going to bed',
  'throw:rock': 'eyeing a rock', 'throw:tree': 'eyeing a tree', 'eat:villager': 'eyeing somebody', 'throw:villager': 'eyeing somebody', 'smash:building': 'eyeing a house',
  'wander:none': 'having a wander', 'idle:none': 'looking about', 'play:none': 'playing ball', 'poop:none': 'feeding the soil', tether: 'going where you said', dance: 'off to the feast',
};

const WHIM = {
  bloom: 'feeling different', hide: 'hiding', mourn: 'saying goodbye', cheer: 'celebrating', guard: 'standing guard', flower: 'picking you a flower',
  ride: 'giving a ride', cairn: 'stacking stones', sit: 'having a sit', visit: 'seeing a friend', peekaboo: 'playing peekaboo', fetch: 'playing fetch',
};
/** The same while it is still on its way there. */
const WHIM_GOING = { sit: 'off to a nice view', visit: 'off to see a friend', cairn: 'looking for a stone', flower: 'looking for a flower', mourn: 'off to say goodbye' };

/** Words for something it can like or dislike, or null for what is not worth a lesson. */
export const lessonWords = (key) => LESSONS[key] ?? null;

/** What it is up to, from its current act (src/systems/creature.js), or null for nothing. */
export function doingWords(act) {
  if (!act) return 'looking about';
  if (act.errand === 'ship') return act.phase === 'walk' ? 'off to help with the ship' : 'building the ship';
  if (act.errand === 'board') return act.phase === 'walk' ? 'running for the ship' : 'ready to sail';
  if (act.whim && act.path?.length > act.pi && WHIM_GOING[act.whim.kind]) return WHIM_GOING[act.whim.kind];
  if (act.whim) return WHIM[act.whim.kind] ?? 'looking about';
  if (act.verb === 'haul' && act.stage === 1) return act.target === 'rock' ? 'carrying ore to the store' : 'carrying wood home';
  if (act.phase === 'think') return 'having a think';
  if (act.phase === 'walk') return GOING[act.key] ?? 'having a wander';
  if (act.verb === 'haul') return act.c?.target?.kind === 'tree' ? 'pulling up a tree' : 'picking up a load';
  return LESSONS[act.key] ?? (act.verb === 'sleep' ? 'fast asleep' : 'looking about');
}
