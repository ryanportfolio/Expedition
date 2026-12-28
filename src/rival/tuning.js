// Every number of the other god (src/rival/god.js). Seconds of sim time, tiles, view px.
export const RIVAL = {
  // ---- when it comes over
  first: 70, // s of play before it shows itself: it only looks, wags a finger and goes
  every: 185, spread: 40, // s between the end of one visit and the start of the next, give or take
  bolder: 55, // s sooner at its boldest
  least: 125,
  patience: 45, // s it waits for the player to finish what they are at, at most, before it comes anyway
  sting: 70, // s after a cruel miracle at its village during which it wants to pay the player back
  payback: 25, // s until it sets out to do so, when nothing sooner is planned

  // ---- how it moves (tiles a second)
  run: 9.5, walk: 3.1, fly: 4.5, flee: 8.5,
  loaded: 2.5, loadedFor: 7, // creeping off with something, for so long: the player's chance
  sneakFrom: 15, // tiles from its goal it goes on tiptoe
  homeSpeed: 3.4,

  // ---- how it is answered
  swatSpeed: 420, swatReach: 21, // px/s of the pointer, and px from the glove's middle
  hitReach: 1.4, bangReach: 2.8, // tiles: something thrown flies into it; lands beside it
  giantReach: 2.8, giantAfter: 15, giantRange: 24, // the giant comes to help after so long, from so near
  tug: { person: 1.5, thing: 0.45 }, // s of holding on that wins back what it has; pulling away is quicker
  stun: 4.5, // s it lies there

  // ---- what beating it pays
  pay: { swat: 0.012, hit: 0.014, scare: 0.008, tug: 0.012, fling: 0.006 }, // belief
  worship: 6, purse: 45, // and grain in its purse
  rest: 60, // s before beating it pays again

  // ---- its mischief
  sack: 60, frogs: 5, frogTime: 26, dark: 45, charge: 2.8, cloud: 7,
  lure: 15, // tiles from the town's middle at which it snatches the one who followed

  // ---- growing soft
  softFrom: 0.55, bowFrom: 0.85, // belief: it begins to have second thoughts; it comes with flowers
};
