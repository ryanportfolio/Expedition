// Hand tunables, in one object so balance and feel changes touch one place. Units: positions in
// tiles (x, y) and height units (z, 8 px each); speeds in tiles/s or height units/s; times in
// seconds of sim time; screen distances in view pixels (one game pixel each).
export const HAND = {
  // ---- where the hand and a carried object sit
  hoverZ: 0, // empty hand: height of its hot spot above the terrain. The open hand's art sits beside that spot, so the pointer is never covered
  carryZ: 1.5, // held object's foot: height above the terrain under it
  gripGap: -0.4, // holding: hand fingertips sit this far above the top of the held object (negative = overlap, a grip)
  followRate: [20, 8], // 1/s: a held object closes this share of the gap per second (exponential lag): the lightest, the heaviest
  heft: { orb: 0, villager: 0.25, grain: 0.35, wood: 0.5, ore: 0.65, tree: 0.85, rock: 0.8 }, // 0 light .. 1 heavy: how much a load drags

  // ---- release: pointer velocity over the last 100 ms (view px/s) -> ground velocity (tiles/s)
  throwGain: 0.5, // multiplies the ground velocity of the pointer
  throwMin: 3, // tiles/s: slower releases drop straight down (no throw), so a hand still drifting sets things down
  throwMax: 16, // tiles/s: cap on horizontal throw speed
  rest: 50, // ms the pointer has to lie still before letting go for it to be a drop
  flickMin: 10, // view px it has to move while the button is down for a click to be a throw
  loft: 1.0, // vertical launch speed (height units/s) per tile/s of horizontal speed

  // ---- flight
  gravity: 36, // height units/s^2
  lethalSpeed: 16, // landing speed (|v|, tiles/s and height units/s mixed 1:1) that kills a villager
  bounce: { rock: 0.4, wood: 0.4, tree: 0.22 }, // restitution of the vertical speed; kinds not listed settle
  friction: 0.62, // horizontal speed kept per bounce
  bounceMin: 3, // height units/s: slower vertical impacts settle
  maxBounces: 4,
  slide: 0.16, slideMax: 2.4, // tiles someone thrown rolls on, per tile/s of horizontal speed at landing, and at most
  skip: { speed: 6.5, most: 7, up: 0.45, keep: 0.82, rise: 6.5 }, // a small stone meeting water at this many tiles/s or more skips: how often, share of its vertical and horizontal speed kept, fastest rise
  bowl: { reach: 0.6, speed: 6, share: 0.4, up: 5.5 }, // a flying rock bowls people over: tiles, tiles/s, share of its speed they take, their rise
  stack: { reach: 0.6, most: 6 }, // a rock set down within this many tiles of another goes on top, up to this many high
  waterGround: 1, // ground types 0 (deep) and 1 (shallow) are water
  sinkTime: 0.7, // seconds an object takes to sink before it is removed
  sinkRate: 1.6, // height units/s while sinking

  // ---- thrown rocks against buildings
  damageKinds: ['rock'],
  buildingRadius: 1.2, // tiles, used when a building has no `r`
  buildingHeight: 3, // height units above the building's ground point that count as a hit
  damageSpeed: 6, // impacts slower than this do no damage
  fullDamageSpeed: 16, // impacts at or above this do the full rockDamage
  rockDamage: 0.5, // hp removed by a full-speed hit (buildings have hp 0..1)

  // ---- picking entities under the pointer (view px)
  pickPad: 2, // grow every sprite's box by this much on each side
  pickMin: 10, // boxes smaller than this are widened to it (10 px villagers stay easy to grab)
  hitBox: { creature: { w: 40, h: 76 }, villager: { w: 8, h: 12 }, default: { w: 12, h: 12 } }, // entities without a sprite
  // Who is caught first. reach: screen px from the pointer at which it still counts (0: only when right on it);
  // late: screen px it is held back, so of two things the one with the smaller distance + late is taken.
  catch: {
    tale: { reach: 48, late: -24 }, // people and things of a tale that is on
    rope: { reach: 64, late: -30 }, // the rope the other god holds out
    person: { reach: 34, late: 0 },
    beast: { reach: 34, late: 2 },
    orb: { reach: 14, late: 14 },
    loose: { reach: 16, late: 16 },
    rock: { reach: 0, late: 24 },
    tree: { reach: 0, late: 30 },
    big: { reach: 0, late: 30 }, // the giant
  },
  storeReach: 10, // screen px: that reach with the pointer on one of the player's stores, where people always mill about
  stick: 12, // screen px: the thing already picked out keeps its place until another is this much nearer
  hold: 0.2, holdReach: 70, // s a small thing stays picked out once the pointer has slipped off it, and how far off (screen px)
  pull: { px: 10, wait: 0.12, far: 26 }, // screen px a press on a tree has to move, held at least that long, to pull it up; or this far at once
  queryRadius: 10, // tiles around the pointer's ground point searched for candidates

  // ---- stroke and slap
  strokeNear: 20, // screen px: a rub may start, and wander, this far beside the giant
  strokeFirst: 8, strokeGap: 0.5, // screen px of rubbing until the first stroke counts; s between two strokes
  strokeWindow: 1.2, // seconds
  strokeReversals: 3, // direction reversals over the creature inside the window
  strokeMinTravel: 3, // view px a move must cover before it counts as a direction
  strokeFullSpeed: 240, // view px/s of drag that gives strength 1 (clamped 0.2..1)

  tickle: { within: 0.9, need: 4, minTravel: 2, rest: 2.5 }, // quick moves to and fro over someone, nothing pressed, and s before they giggle again

  // ---- pose timers (seconds the pose is held after the action)
  grabPose: 0.1,
  slapPose: 0.3,
  strokePose: 0.4,

  // ---- the hand in bulk (resources in units: wood, grain and ore, at the village's scale)
  multiPickup: true, // sweeping across villagers or trees with the button down holds several (an upgrade once tribute exists)
  multiKinds: ['villager', 'tree'], // never rocks, orbs or piles
  multiMax: 40,
  sweepStart: 8, // view px the pointer must move from the press before the sweep adds anything
  sweepRest: 0.18, // seconds the hand rests on another one before the sweep adds it
  spread: [[0, 0], [0.35, -0.2], [-0.3, 0.25], [0.2, 0.4], [-0.4, -0.3]], // tiles: where the first held things ride round the grip; the rest ride on the first
  treeDrawDelay: 0.3, // s: a press held still this long on a tree or an ore rock draws its wood or ore out instead of picking it up
  drawDelay: 0.2, // s: a press on a field or store draws nothing before this (a click takes nothing)
  draw: { start: 40, ramp: 2, max: 800 }, // units/s drawn from a field, store, tree or ore rock: start x (1 + ramp x seconds drawing), capped
  pour: { start: 60, ramp: 2, max: 900 }, // wood/s poured into a site to god-build it, same shape
  pourDelay: 0.3, // s the hand stays over a site with wood (or holds the button over a held group) before pouring starts
  pourInterval: 0.15, // s between things put out of a held group while the button is held
  shakeWindow: 0.7, // s: shakeReversals direction changes inside this window, at shakeSpeed, empty the hand
  shakeReversals: 4,
  shakeMinTravel: 12, // view px a move must cover before it counts as a direction
  shakeSpeed: 500, // view px/s of hand movement over the window
  shakeScatter: 1.2, // tiles/s things shaken out fly apart
  labelGap: 3, // view px between the hand sprite and the amount it carries

  // ---- act weights the hand emits (good positive)
  weights: { uproot: -0.05, kill: -0.6, throw: 0, drop: 0 },
};

/** 0 (light) .. 1 (heavy): how much entity e drags on the hand. */
export function heftOf(e, T = HAND) {
  const h = e?.heft ?? T.heft[e?.kind] ?? 0.4;
  return e?.kind === 'rock' ? Math.min(1, h + 0.1 * ((e.size ?? 1) - 1)) : h;
}

/** Draw or pour rate (units/s) after `t` seconds of drawing or pouring, for HAND.draw or HAND.pour. */
export function bulkRate(r, t) {
  return Math.min(r.max, r.start * (1 + r.ramp * t));
}

/** Kinds of loose resource the hand carries as one pile with an amount. */
export const PILE_KINDS = new Set(['wood', 'grain', 'ore']);

/** Kinds the hand may pick up when the owner of the kind has not set `grabbable`. */
export const GRABBABLE_KINDS = new Set(['villager', 'tree', 'rock', 'wood', 'grain', 'ore', 'orb']);

/** Creatures and buildings are never grabbable; otherwise the entity's own flag, else the kind default. */
export function isGrabbable(e) {
  if (!e || e.kind === 'creature' || e.kind === 'building') return false;
  if (typeof e.grabbable === 'boolean') return e.grabbable;
  return GRABBABLE_KINDS.has(e.kind);
}

/** Ground velocity (tiles/s) for a screen velocity (view px/s), on the plane of constant height. */
export function screenToGroundVelocity(vsx, vsy) {
  const d = vsx / 16, s = vsy / 8; // d(x - y)/dt, d(x + y)/dt
  return { vx: (s + d) / 2, vy: (s - d) / 2 };
}

/** Inverse of screenToGroundVelocity: view px/s that move the ground point at (vx, vy) tiles/s. */
export function groundToScreenVelocity(vx, vy) {
  return { vsx: 16 * (vx - vy), vsy: 8 * (vx + vy) };
}

/**
 * Launch velocity for a release with the pointer moving at (vsx, vsy) view px/s:
 * { vx, vy, vz, speed, thrown }. Below throwMin it is a plain drop (all zero).
 */
export function releaseVelocity(vsx, vsy, T = HAND) {
  const g = screenToGroundVelocity(vsx, vsy);
  const raw = Math.hypot(g.vx, g.vy) * T.throwGain;
  if (!(raw >= T.throwMin)) return { vx: 0, vy: 0, vz: 0, speed: 0, thrown: false };
  const speed = Math.min(raw, T.throwMax);
  const k = speed / Math.hypot(g.vx, g.vy);
  return { vx: g.vx * k, vy: g.vy * k, vz: speed * T.loft, speed, thrown: true };
}
