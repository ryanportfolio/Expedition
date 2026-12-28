// Every number of the other god (src/rival/god.js). Seconds of sim time, tiles, view px.
export const RIVAL = {
  // ---- when it comes over
  first: 160, // s of play before it sets out for the first time: it comes where the player is looking, shows off and goes
  every: 118, later: 145, early: 5, spread: 6, // s from one setting out to the next: for the first few visits, and after those
  least: 50, // s at home between two visits
  hush: 35, // s a tale can keep it waiting, at most
  patience: 15, // s it waits for the player to finish what they are at, at most, before it comes anyway
  sting: 70, // s after a cruel miracle at its village during which it wants to pay the player back
  payback: 25, // s until it sets out to do so, when nothing sooner is planned

  // ---- how it moves (tiles a second)
  run: 9.5, walk: 3.1, fly: 4.5, flee: 8.5,
  loaded: 2.5, loadedFor: 7, // creeping off with something, for so long: the player's chance
  sneakFrom: 15, // tiles from its goal it goes on tiptoe
  homeSpeed: 3.4,

  // ---- how it is answered
  swatSpeed: 420, swatReach: 21, // px/s of the pointer, and px from the glove's middle
  swatRest: 40, // s at home before a passing hand knocks it over again
  hitReach: 1.4, bangReach: 2.8, // tiles: something thrown flies into it; lands beside it
  giantReach: 2.8, giantAfter: 15, giantRange: 24, // the giant comes to help after so long, from so near
  tug: { person: 1.5, thing: 0.45 }, // s of holding on that wins back what it has; pulling away is quicker
  stun: 4.5, // s it lies there

  // ---- what beating it pays
  pay: { swat: 0.012, hit: 0.014, scare: 0.008, tug: 0.012, fling: 0.006, storm: 0.014, kept: 0.012, dare: 0.02 }, // belief
  worship: 6, purse: 45, // and grain in its purse
  rest: 60, // s before beating it pays again

  // ---- its shield (shield.js)
  guard: {
    range: 14, // tiles from its village's middle at which an orb in the hand worries it
    cover: 3.2, // tiles the dome covers
    speed: 11, notice: 0.6, // tiles/s; s until it sees that the hand has gone elsewhere
    holds: 9, slip: 13, // s it can keep the dome up; s it is spent when that ran out
    recover: [21, 28], // s it is spent after a catch
    share: 0.35, // what a caught miracle still counts for
    refund: 0.3, // of its worship comes back
    nerve: 25, // worship: until it has caught one, it dares only miracles cheaper than this
    first: 36, // s it is spent after the first catch of a game
    slow: [0.22, 0.55], // speed of time at the catch, and for how many s
  },
  // ---- its answers (answer.js)
  answer: {
    broods: [18, 42], rest: 150, quiet: 110, // s until it answers; between two answers; until its next visit after one
    big: 0.018, // belief one deed must win to be worth an answer
    brew: 4.5, drift: 4.8, rages: 11, hp: 3, tiles: 2, // the storm: s, tiles/s, s over the town, flicks, roofs
    flick: 260, reach: 46, // px/s of the hand, and px from the cloud's middle
    waits: 38, // s it holds the rope out
    from: 0.25, // belief from which every other visit is one of these, asked for or not
    costs: { storm: 0.025, each: 0.009, dare: 0.015 }, // belief lost
  },

  // ---- the tug of war (the dare in pranks.js). The flag on the rope goes from -1 (its) to 1 (the player's)
  rope: {
    reach: 3, // tiles from the middle mark to either side's
    slack: 1.6, full: 4, // tiles the hand has to be past the flag before it pulls at all; and more, for all it can
    pull: 0.32, heave: 0.3, lean: 0.05, // flag a second: the hand at its hardest; the glove heaving, and catching its breath
    beat: 2.4, heaves: 0.9, // s from one heave to the next; s one lasts
    frays: 0.6, mends: 0.28, // strain a second from pulling hard against a heave; and what easing off takes away
    tires: 40, // s after which its arm is gone
  },

  // ---- its two great moves (great.js)
  great: {
    at: [0.5, 0.76], // belief from which each is due: it may be out on a visit just then, so the second is seen at about 80%
    wait: 7, apart: 45, after: 110, // s until it sets out once it is due; from one to the other, at least; until its next visit
    flame: {
      grip: 3, // what it takes to make it let go: a flick 1, a rock or a miracle 2, the giant 3
      speed: 3.3, tug: 1.5, // tiles a second with the bowl; s of holding on that pull it away
      costs: 0.08, byHand: 0.07, bySelf: 0.05, late: 0.04, // belief: it is home with it; the fire is back (late: from there)
      near: 2.6, lies: 9, homing: 3.4, // tiles from the temple at which it catches; s it lies; tiles a second it floats home at
      theirs: 55, // s it burns over there
    },
    big: {
      hp: 9, regain: 0.12, peace: 4, rest: 0.45, // air; what it blows back in a second, once left alone for so long; s between two hits
      pumps: 6.2, drift: 4.4, beat: 4.4, bounces: 6, // s; tiles a second; s a bounce; how many
      costs: 0.014, wins: 0.09, // belief: each bounce; going pop
      rock: 2, miracle: 3, mighty: 6, giant: 3, giantAlone: 0.8, stopper: 5, // air each lets out
      pull: 2.4, cord: 6, // s of pulling hard on its cord; height units it hangs down
      flick: 260, flies: 3.4, // px a second of the hand; s it flies round
    },
  },

  // ---- its mischief
  sack: 60, frogs: 5, frogTime: 26, dark: 45, charge: 2.8, cloud: 7,
  lure: 15, // tiles from the town's middle at which it snatches the one who followed

  // ---- growing soft
  softFrom: 0.55, bowFrom: 0.9, // belief, once it has lost its last stand: it has second thoughts; it comes with flowers
};
