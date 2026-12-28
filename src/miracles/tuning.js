// Miracle tuning. Every number a designer may want to change lives here; distances are in tiles,
// times in seconds of sim time, hp and burning on their 0..1 scales.

/** Every miracle, kind ones first, the way menus list them. `kind` is false for the cruel ones.
 * Costs come from TUNING.costs below; `radius` is how far the effect reaches, in tiles. */
export const MIRACLE_LIST = [
  { id: 'rain', name: 'Rain', kind: true, blurb: 'Crops leap up. Fires go out. Everyone gets wet.' },
  { id: 'heal', name: 'Heal', kind: true, blurb: 'Mends people and houses. Even the nearly dead get up.' },
  { id: 'bounty', name: 'Bounty', kind: true, blurb: 'Food and wood fall from the sky. Mind your head.' },
  { id: 'fire', name: 'Fire', kind: false, blurb: 'Burns grass, woods and roofs. Rain puts it out.' },
  { id: 'lightning', name: 'Lightning', kind: false, blurb: 'One hard strike. Do not stand under it.' },
  { id: 'meteor', name: 'Meteor', kind: false, blurb: 'A rock the size of a barn. It leaves ore behind.' },
];
export const MIRACLES = MIRACLE_LIST.map((m) => m.id);

export const TUNING = {
  /** With worship at its cap the next miracle is mighty: this much wider, and counted for this much more. */
  mighty: { reach: 1.5, awe: 1.5, chain: 4, chainReach: 5.5, twister: 6.5, twisterSpeed: 1.7, shower: 4 },
  /** How much a miracle counts for with those who see it: the `awe` of the act it emits. 1 for the bare
   * miracle, more for what it did, for the crowd that saw it and for the way it was thrown. */
  awe: { fallen: 0.4, hurt: 0.12, temple: 1.2, mended: 0.12, saved: 0.4, seen: 0.05, thrown: 0.3, max: 2, most: 3 }, // `most`: of a mighty one
  /** A kind miracle in the other village: this many leave for the player's town there and then, no more often
   * than every `rest` seconds. */
  follow: { count: 2, rest: 40, crowd: 3 },
  /** Worship power spent per cast. */
  costs: { rain: 15, heal: 20, bounty: 35, fire: 20, lightning: 30, meteor: 60 },
  /** Alignment weight of the `act` each cast emits (good positive). */
  /** Making good what the player did to them counts for this share of the weight (amends.js). */
  amends: 0.5,
  weights: { rain: 0.3, heal: 0.4, bounty: 0.6, fire: -0.4, lightning: -0.6, meteor: -1 },

  orbs: {
    /** Pedestal offsets from the temple tile center, one per miracle. Rain and heal sit on the far
     * side of the temple (top of the screen), fire and lightning on the near side, bounty and meteor
     * at its left and right corners. */
    pedestals: { rain: [0, -1.5], heal: [-1.5, 0], bounty: [-1.33, 1.33], fire: [1.5, 0], lightning: [0, 1.5], meteor: [1.33, -1.33] },
    respawn: 4, // seconds before a taken orb is replaced on its pedestal
    /** Height units from the stone's foot (the temple base) to the orb's bottom pixel. The painted
     * stone (src/art/painters/buildings.js playerTemple) is 7 px tall and its top face reaches
     * 0.14 tiles * 16 = 2.2 px higher at the back corner: 9.2 px, 1.16 units. The far orbs (rain,
     * heal) sort behind the temple sprite, so any of their pixels below that line is painted over by
     * the stone; at 1.0 the bob dipped them 2 to 4 rows into it. hover - bobAmp = 1.25 units (10 px)
     * keeps every orb clear of its stone through the whole bob. */
    hover: 1.5,
    bobAmp: 0.25, // height units
    bobPeriod: 2.4, // seconds per bob
    castSpeed: 2, // release speed (tiles/s) at or under which the orb counts as dropped and casts at once
    flightTimeout: 4, // a thrown orb with no `landed` event casts where it is after this long
  },

  rain: {
    radius: 4,
    duration: 10,
    growthRate: 0.08, // growth per second added to entities with a numeric `growth` in range (0.2 -> 0.52 in 4 s, readable on crops)
    extinguishTime: 2, // full burning (1) to 0 in this long under rain
    flowers: 0.8, // flowers a second that open on wet grass (drawn only)
  },

  fire: {
    radius: 2, // ignition radius of the miracle
    igniteDelay: 0.3, // the ring of flame reaches the targets
    startBurning: 1, // burning set by the miracle and lightning (spec)
    spreadStart: 0.3, // burning of a neighbor that catches
    rampRate: 0.5, // burning per second while a fire grows toward 1
    burnTime: 9, // seconds an entity burns before the fire dies down
    fadeTime: 2.5, // seconds from burning 1 to 0 once it dies down
    /** hp lost per second at burning 1, by building type or else by kind. A house, store or
     * field that catches burns to hp 0 unless rain puts it out: lit by the miracle it is a wreck
     * after about 7 s, caught by spread after about 8 s. The stone temple loses about half its hp to
     * a full burn and stands: without its temple a village has no worship, and the orb pedestals stand beside
     * it, so a fumbled fire orb would otherwise end worship for good. Trees burn down (spec: removed
     * at hp 0); a villager who keeps burning dies. */
    damage: { temple: 0.05, building: 0.14, tree: 0.14, villager: 0.12, other: 0.1 },
    /** Spread is bounded (fire.js): one blaze (the fires one cast or bolt lights together) catches
     * at most spreadBudget more entities, and each generation away from the first fires spreads
     * spreadDecay times as readily as the one before. */
    spreadReach: 1.5, // tiles, edge to edge between footprints, a fire can jump
    spreadChance: 0.12, // chance per second (times burning) to catch each flammable neighbor, generation 0
    spreadFrom: { field: 0.4, building: 1, tree: 0.5, other: 0.5 }, // how readily each type or kind passes fire on (fields and trees less than buildings)
    spreadDecay: 0.4, // chance factor per generation
    spreadBudget: 2, // buildings one blaze may spread to, in total: a burning house takes one or two neighbors at most
    /** Trees pass fire to trees far more readily, so a wood really goes up. Its own budget and decay
     * still end it: about a dozen trees, never a whole forest. */
    woodBudget: 14,
    woodChance: 0.075, // chance per second (times burning) to catch each tree in reach
    woodDecay: 0.95,
    woodReach: 2, // tiles from trunk to trunk
    regrow: 25, // seconds a burnt stump stands before a sapling comes up in its place (rain: at once)
    spreadMin: 0.4, // a fire spreads only once it burns at least this hot
    maxHalfDiag: 2.2, // largest footprint centre-to-corner distance (3x3 field or temple), for the neighbor query
  },

  heal: {
    radius: 3,
    amount: 0.6, // hp restored, capped at 1; the dying within reach get up again with this much
    delay: 0.35, // the healing ring rolls over the targets
  },

  lightning: {
    killRadius: 1,
    damageRadius: 1.5,
    buildingDamage: 0.5,
    directDamage: 0.6, // to the building it hits: enough to break a corner off
    igniteRadius: 1.5,
    /** Bolt times inside the strike effect (lightning/lightning-strike strokes at 0.76, 1.04, 1.26 s).
     * The first stroke does the damage; every stroke flashes the screen. */
    strokes: [0.76, 1.04, 1.26],
    flash: [0.55, 0.35, 0.2], // flash strength per stroke
    flashTime: 0.13, // seconds per flash
  },

  bounty: {
    radius: 2.4,
    first: 0.7, // seconds before the first thing lands
    every: 0.16, // seconds between landings
    drops: [['grain', 80], ['wood', 80], ['grain', 80], ['grain', 80], ['wood', 80], ['grain', 80], ['wood', 80], ['grain', 80]],
  },

  meteor: {
    radius: 3,
    fall: 1.7, // seconds from the cast to the impact: time to see it, and to run
    killRadius: 1.4,
    /** hp a building loses by the distance from the blast to its wall: what it lands on is gone, the next
     * houses are broken, the ones behind lose tiles and windows. */
    buildingDamage: [[0.4, 1], [1.4, 0.55], [3, 0.35], [4.6, 0.22]],
    igniteRadius: 2.6, // trees
    igniteBuildings: 0.9, // only what it lands on burns: the rest is for the blast
    blast: 4.2, // people, trees and loose things this near are thrown outward
    blastTrees: 7, // at most this many trees are torn out
    oreRock: 3, // size of the ore rock left in the crater
  },
};

for (const m of MIRACLE_LIST) {
  m.cost = TUNING.costs[m.id];
  m.radius = TUNING[m.id].radius ?? TUNING[m.id].damageRadius;
  Object.freeze(m);
}
Object.freeze(MIRACLE_LIST);
