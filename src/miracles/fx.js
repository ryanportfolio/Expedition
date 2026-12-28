// The pixelfx effects the miracles use, with their palettes: the healing burst, the bolt, the fizzle.
// Everything else on screen (clouds, flames, marks on the ground) is drawn by show.js and its parts.
//
// orbGlow is a small looping glow written against the pixelfx painter, because the library's orb
//   effects (arcane-orb, water-orb, plasma-ball, spell-charge) are 30-120 px across and the pedestals
//   stand 1.5 tiles apart. It sits on the orb sprite: a tinted halo, a pulsing light, a bright core and
//   three motes on a tilted orbit (two behind the orb, one in front). orbs.js paints it on its own
//   depth-sorted layer (glow-layer.js), not game.fx.
//   Hue must survive at native scale: additive light alone washes pale colors to white over the
//   ground, so the halo is an alpha-blended disc of the palette's saturated middle color (C[2]) and
//   the light uses C[2]; only the core and the front mote reach the near-white C[4].
import * as healAoe from 'pixelfx/fx/holy/heal-aoe';
import * as lightningStrike from 'pixelfx/fx/lightning/lightning-strike';
import * as poof from 'pixelfx/fx/spawn/poof';
import * as bigExplosion from 'pixelfx/fx/explosions/big-explosion';
import { fit, sparkle } from 'pixelfx';
import { TUNING } from './tuning.js';

// ---- the big blast, without the rocks it leaves lying: they all come to rest on one line of the screen, and
// this ground is seen from above. In the air they are drawn; within LYING px of that line they are not.
const LYING = 5, CHUNK = 10;
const quake = {
  ...bigExplosion,
  create(o) {
    const it = bigExplosion.create(o), small = (x0, y0, x1, y1) => x1 - x0 < CHUNK && y1 - y0 < CHUNK && (y0 + y1) / 2 > -LYING;
    for (const k of Object.keys(it)) if (k.startsWith('draw')) {
      const draw = it[k];
      it[k] = function (p, ...more) {
        const { shade, glow } = p;
        p.shade = function (x0, y0, x1, y1, f) { if (!small(x0, y0, x1, y1)) shade.call(this, x0, y0, x1, y1, f); };
        p.glow = function (x, y, r, ...rest) { if (r > CHUNK || y < -LYING) glow.call(this, x, y, r, ...rest); };
        try { return draw.call(this, p, ...more); } finally { delete p.shade; delete p.glow; }
      };
    }
    return it;
  },
};

// ---- small orb glow (pixelfx effect module contract: meta + draw/drawBack(p, t, o))
const GLOW_D = 2.4;
const GROUND_LIGHT_Y = Math.round(TUNING.orbs.hover * 8);
const orbit = (t, i) => {
  const a = (t / GLOW_D) * Math.PI * 2 * (i % 2 ? -1 : 1) + (i * Math.PI * 2) / 3;
  return { x: Math.cos(a) * 8, y: Math.sin(a) * 2.5 - 3, front: Math.sin(a) > 0 };
};
function motes(p, t, o, front) {
  const C = fit(o.palette, 5);
  for (let i = 0; i < 3; i++) {
    const m = orbit(t, i);
    if (m.front !== front) continue;
    p.px(m.x, m.y, front ? C[4] : C[3]);
    p.light(m.x, m.y, C[2], 0.6);
  }
}
export const orbGlow = {
  meta: {
    name: 'Orb glow', desc: 'A soft pulsing light round a floating orb with three motes circling it.',
    size: [40, 36], origin: [20, 22], duration: GLOW_D, loop: true, fps: 30, bg: 'ground',
    options: { palette: ['#0c2036', '#1a4a7c', '#2f86d0', '#7cc4f4', '#e2f4ff'], seed: 1 },
  },
  drawBack(p, t, o) {
    const C = fit(o.palette, 5), pulse = 0.5 + 0.5 * Math.sin((t / GLOW_D) * Math.PI * 4);
    p.circle(0, -3, 7 + pulse, C[2], (d) => (0.55 + 0.1 * pulse) * (1 - d * d));
    p.circle(0, -3, 3.5, C[3], 0.7);
    p.glow(0, -3, 14 + 3 * pulse, C[2], 0.32 + 0.12 * pulse);
    p.glow(0, -3, 5, C[4], 0.25 + 0.1 * pulse);
    // the light it throws on the stone or ground under it, a pedestal orb's hover below its anchor
    // (8 px per height unit)
    p.glow(0, GROUND_LIGHT_Y, 12, C[2], 0.22 + 0.08 * pulse);
    motes(p, t, o, false);
  },
  draw(p, t, o) {
    motes(p, t, o, true);
    // a glint every half loop
    const g = (t / GLOW_D) % 0.5;
    if (g < 0.06) sparkle(p, 2, -5, 2, fit(o.palette, 5)[4], fit(o.palette, 5)[3], 0.3);
  },
};

// ---- palettes
/** Orb glow per miracle, dark to bright. C[2] (halo and light) carries the hue and differs per
 * miracle in hue, not only lightness: pale blue rain, white-gold heal, orange fire, violet lightning. */
export const ORB_PALETTE = {
  rain: ['#0c2036', '#1a4a7c', '#2f86d0', '#7cc4f4', '#e2f4ff'],
  heal: ['#3a2c0c', '#8a6614', '#e0b030', '#ffe27a', '#fffbe8'],
  bounty: ['#33260a', '#7a5a14', '#d09a2c', '#f4cf6a', '#fff4cc'],
  fire: ['#3a1008', '#902a0c', '#e8601a', '#ffa030', '#fff0b0'],
  lightning: ['#24104a', '#5a2aa8', '#9058ec', '#c8a4ff', '#f6f0ff'],
  meteor: ['#2a0808', '#6e1414', '#c8322c', '#ff8052', '#ffe2b0'],
};

/** Effect module + options per use. Pixel sizes are at zoom 1 (one tile is 32 px wide). */
export const FX = {
  orb: (miracle, seed) => [orbGlow, { palette: ORB_PALETTE[miracle], seed }],
  heal: (reach, seed) => [healAoe, {
    palette: ['#3a2a12', '#6e4e1c', '#a87a2a', '#dcab46', '#f4d478', '#ffeab0', '#fff8dc', '#ffffff'], reach, seed,
  }],
  lightning: (seed) => [lightningStrike, {
    palette: ['#14081f', '#2c1250', '#4a2088', '#6f3cc0', '#9a6ee6', '#c6a8f6', '#ece0ff', '#ffffff'],
    sparks: ['#ffffff', '#f0e6ff', '#c8b0ff', '#8a60e0'], seed,
  }],
  explosion: (seed) => [quake, { seed, stone: '#5b4a3c' }],
  /** Orb fizzle (not enough power): a small grey puff with no stars. */
  fizzle: (seed) => [poof, {
    palette: ['#2a2a2e', '#45454c', '#64646c', '#8a8a92', '#b4b4ba', '#dcdce0'],
    stars: ['#64646c', '#8a8a92', '#b4b4ba'], seed,
  }],
};

/** Pixels per tile of radius along the screen's horizontal axis: a world circle of radius r projects to
 * an ellipse r * 16 * sqrt(2) px wide on each side. */
export const PX_PER_TILE = 16 * Math.SQRT2;
