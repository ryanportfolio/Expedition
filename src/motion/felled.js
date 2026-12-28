// Felled trees: the crash of a tree the sim has already removed.
//
// The sim swaps a tree for a stump in one tick; this keeps the tree's sprite for another 1.6 s so
// it tips over from its foot, hits the ground with a small bounce, dust and leaves, lies there a
// moment and dissolves. Visual only: nothing here is an entity, and nothing reads it back.
import { ROT_STEP, dissolveSprite, rotateSprite } from './sprite-fx.js';

const FALL = 0.7, BOUNCE = 0.24, LIE = 0.5, DISSOLVE = 0.4; // seconds; the bounce is part of LIE
const FLAT = (80 * Math.PI) / 180;
const KICK = (9 * Math.PI) / 180; // bounce height
const FIRST_ID = -2000000; // clear of entity ids and of the particles' ids

/** Lean from upright, in radians, t seconds after the cut: slow to start, fastest at the ground. */
function leanAt(t) {
  if (t < FALL) return FLAT * (t / FALL) ** 2;
  const b = (t - FALL) / BOUNCE;
  return b < 1 ? FLAT - KICK * 4 * b * (1 - b) : FLAT;
}

/** Opaque height of a sprite above its anchor row, in px. */
function heightOf(s) {
  const first = s.data.findIndex((v) => v !== 0);
  return first < 0 ? 0 : Math.max(0, s.ay - Math.floor(first / s.w));
}

/** How far the sprite reaches, `up` px above its anchor, on the side that ends up underneath. */
function reachBelow(s, up, dir) {
  const row = Math.max(0, Math.min(s.h - 1, s.ay - Math.round(up))) * s.w;
  let reach = 0;
  for (let x = 0; x < s.w; x++) if (s.data[row + x]) reach = Math.max(reach, (x - s.ax) * dir);
  return reach;
}

export function createFelled(particles) {
  const live = [];
  let made = 0;

  // Dust from under the near edge of the trunk and crown, thicker towards the top, and leaves knocked out of the crown.
  function crash(f) {
    const len = heightOf(f.sprite);
    for (const [at, n, power] of [[0.35, 2, 0.7], [0.65, 4, 1], [0.95, 5, 1.2]]) {
      const d = (f.dir * len * at) / 32; // px to the side -> tiles along the screen's horizontal
      const g = reachBelow(f.sprite, len * at, f.dir) / 16; // px towards the viewer -> tiles
      particles.dust(f.x + d + g, f.y - d + g, f.z, { n: Math.max(1, Math.round((n * len) / 26)), power });
      if (at > 0.5) particles.leaves(f.x + d, f.y - d, f.z + 1, { n: Math.max(1, Math.round((n * len) / 26)), ground: f.z });
    }
  }

  return {
    get count() { return live.length; },

    /** Starts a fall. dir -1 tips to screen left, 1 to screen right. */
    fell({ sprite, x, y, z, dir }) {
      const side = dir < 0 ? -1 : 1;
      live.push({ sprite, x, y, z, dir: side, t: 0, prev: 0, item: { x, y, z, id: FIRST_ID - made++, sprite } });
    },

    update(dt) {
      let n = 0;
      for (const f of live) {
        f.prev = f.t;
        f.t += dt;
        if (f.prev < FALL && f.t >= FALL) crash(f);
        if (f.t < FALL + LIE + DISSOLVE) live[n++] = f;
      }
      live.length = n;
    },

    draw(ctx, alpha) {
      for (const f of live) {
        const t = f.prev + (f.t - f.prev) * alpha;
        const turned = rotateSprite(f.sprite, f.dir * Math.round(leanAt(t) / ROT_STEP), 'anchor');
        const gone = (t - FALL - LIE) / DISSOLVE;
        f.item.sprite = gone < 0 ? turned : dissolveSprite(turned, 1 + Math.min(3, Math.floor(gone * 4)));
        ctx.list.push(f.item);
      }
    },

    clear() { live.length = 0; made = 0; },
  };
}
