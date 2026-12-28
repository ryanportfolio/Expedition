// Motes: the tiny drifting things of the wild layer (steam, petals, sparks, bubbles, butterflies,
// fireflies, ripples). Looks only. Each is a draw-list item that paints its own few pixels, so it sorts
// with the trees and houses round it. Records are reused, and past CAP nothing new is added.
//
// A mote keeps a point on the ground (x, y, z in tiles) and its travel from there in screen px: u to
// the right, v up. `color` is a palette index, or with `glow` a packed colour that night does not dim.

const CAP = 260;
const FIRST_ID = -5000000;

function plot(ctx, x, y, c) {
  if (x >= 0 && y >= 0 && x < ctx.w && y < ctx.h) ctx.buf[y * ctx.w + x] = c;
}
/** Adds a share of colour c to a pixel. */
function shine(ctx, x, y, c, k) {
  if (x < 0 || y < 0 || x >= ctx.w || y >= ctx.h) return;
  const i = y * ctx.w + x, p = ctx.buf[i];
  const r = Math.min(255, (p & 255) + (c & 255) * k), g = Math.min(255, ((p >>> 8) & 255) + ((c >>> 8) & 255) * k), b = Math.min(255, ((p >>> 16) & 255) + ((c >>> 16) & 255) * k);
  ctx.buf[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

/** How each kind looks. `this` is the draw-list item, m its mote. */
const PAINT = {
  dot(ctx, x, y, m, c) { plot(ctx, x, y, c); if (m.size > 1) { plot(ctx, x + 1, y, c); if (m.size > 2) { plot(ctx, x, y + 1, c); plot(ctx, x + 1, y + 1, c); } } },
  /** A petal or leaf, turning over as it falls. */
  petal(ctx, x, y, m, c) { plot(ctx, x, y, c); const k = Math.floor(m.age * 6 + m.phase) & 3; if (k === 1) plot(ctx, x + 1, y, c); else if (k === 2) plot(ctx, x + 1, y + 1, c); else if (k === 3) plot(ctx, x, y + 1, c); },
  /** Steam: a loose checkered puff that widens as it rises. */
  steam(ctx, x, y, m, c) {
    const t = m.age / m.life, r = t < 0.2 ? 1 : t < 0.7 ? 2 + m.size : 1 + m.size;
    for (let j = -r; j <= r; j++) for (let i = -r - 1; i <= r + 1; i++) if (((i + j + m.size) & 1) === 0 && i * i * 0.6 + j * j <= r * r) plot(ctx, x + i, y + j, c);
  },
  butterfly(ctx, x, y, m, c) {
    const open = Math.floor(m.age * 9 + m.phase) % 3;
    if (open) { plot(ctx, x - 1, y - 1, c); plot(ctx, x + 1, y - 1, c); if (open === 1) { plot(ctx, x - 2, y - 1, c); plot(ctx, x + 2, y - 1, c); plot(ctx, x - 1, y, c); plot(ctx, x + 1, y, c); } }
    else { plot(ctx, x, y - 1, c); plot(ctx, x, y - 2, c); }
    plot(ctx, x, y, ctx.lut[1]);
  },
  firefly(ctx, x, y, m, c) {
    const a = Math.sin(m.age * 2.6 + m.phase) * Math.min(1, m.age, m.life - m.age);
    if (a < 0.15) return;
    shine(ctx, x, y, c, 0.35 + a);
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) shine(ctx, x + i, y + j, c, 0.35 * a);
    if (a > 0.7) for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0]]) shine(ctx, x + i, y + j, c, 0.13 * a);
  },
  spark(ctx, x, y, m, c) { const a = 1 - m.age / m.life; shine(ctx, x, y, c, a); shine(ctx, x, y + 1, c, 0.5 * a); if (a > 0.5) { shine(ctx, x + 1, y, c, 0.3); shine(ctx, x - 1, y, c, 0.3); } },
  /** A ring spreading on the water. */
  ripple(ctx, x, y, m, c) {
    const r = 2 + (m.age / m.life) * m.size;
    for (let i = -Math.ceil(r); i <= r; i++) { const q = Math.round(Math.sqrt(Math.max(0, r * r - i * i)) * 0.45); if ((i + (m.age * 10 | 0)) % 4) { plot(ctx, x + i, y + q, c); plot(ctx, x + i, y - q, c); } }
  },
};

function paint(ctx, vx, vy) {
  const m = this.mote, c = m.glow ? m.color : ctx.lut[m.color];
  if (c) PAINT[m.kind](ctx, vx, vy, m, c);
}

export function createMotes() {
  const live = [], free = [], count = {};
  let made = 0;
  return {
    /** How many of a kind there are. */
    count: (kind) => count[kind] ?? 0,
    get size() { return live.length; },
    /** Adds a mote. drift(m, dt) may steer it; du and dv are px a second. Returns it, or null when full. */
    add(kind, x, y, z, o) {
      if (live.length >= CAP) return null;
      const m = free.pop() ?? { item: null };
      m.item ??= { x: 0, y: 0, z: 0, id: FIRST_ID - made++, draw: paint, mote: m };
      Object.assign(m, { kind, x, y, z, u: 0, v: 0, du: 0, dv: 0, age: 0, life: 1, size: 1, color: 1, glow: false, phase: 0, drift: null, over: false }, o);
      m.pu = m.u; m.pv = m.v;
      live.push(m);
      count[kind] = (count[kind] ?? 0) + 1;
      return m;
    },
    update(dt) {
      let n = 0;
      for (const m of live) {
        m.age += dt;
        m.pu = m.u; m.pv = m.v;
        if (m.drift) m.drift(m, dt);
        m.u += m.du * dt; m.v += m.dv * dt;
        if (m.age < m.life) live[n++] = m;
        else { count[m.kind]--; free.push(m); }
      }
      live.length = n;
    },
    draw(ctx, alpha) {
      for (const m of live) {
        const u = m.pu + (m.u - m.pu) * alpha, v = m.pv + (m.v - m.pv) * alpha;
        const sx = (m.x - m.y) * 16 + u - ctx.camX, sy = (m.x + m.y - m.z) * 8 - v - ctx.camY;
        if (sx < -12 || sy < -12 || sx > ctx.w + 12 || sy > ctx.h + 12) continue;
        const it = m.item;
        it.x = m.x + u / 32; it.y = m.y - u / 32; it.z = m.z + v / 8;
        it.sortDepth = m.over ? 1e6 : undefined;
        ctx.list.push(it);
      }
    },
    clear() { while (live.length) free.push(live.pop()); for (const k in count) count[k] = 0; },
  };
}
