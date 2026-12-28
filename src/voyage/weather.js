// What drifts through the air of an island: snow, red dust, ash and embers, leaves. Looks only, and worked
// out from the time alone, so it needs no memory. Near flakes move faster than far ones when the view
// moves. `storm` (0 to 1, from nature.js) thickens it and drives it sideways.
import { hex, mix, hash, noise } from '../miracles/paint.js';

const KINDS = {
  snow: { n: 150, more: 620, colors: ['#ffffff', '#e3eef7', '#bccfe0'], fall: 26, drift: 9, sway: 7, gust: [260, 150], haze: '#dfeaf4' },
  dust: { n: 46, more: 520, colors: ['#f6d49a', '#dfa565', '#b97848'], fall: 3, drift: 20, sway: 3, gust: [420, 26], haze: '#d99a5c' },
  ash: { n: 80, more: 260, colors: ['#8d8590', '#655d6b', '#b8b0b8'], fall: 13, drift: 6, sway: 9, gust: [60, 60], haze: '#5b4a55' },
  leaves: { n: 34, more: 240, colors: ['#e58f3f', '#c9562a', '#e6bd55'], fall: 15, drift: 24, sway: 15, gust: [330, 70], haze: '#d8a860' },
};
for (const k of Object.values(KINDS)) { k.colors = k.colors.map(hex); k.haze = hex(k.haze); }
const ID = -9700000;

export function createWeather(game) {
  let level = 0, kind = null, time = 0, blown = [0, 0];
  const item = { id: ID, x: 0, y: 0, z: 0, sortDepth: 9.4e5, draw: paint };

  function paint(ctx) {
    const K = KINDS[kind], { buf, w, h } = ctx, calm = game.motion.reduced, W = w + 40, H = h + 40, area = (w * h) / 230400;
    const n = Math.round((K.n + (calm ? K.more * 0.25 : K.more) * level) * area * (calm ? 0.5 : 1));
    if (level > 0.05) { // the storm takes the distance away, in drifting banks
      const k = Math.round(level * 62);
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
        const q = noise((x + ctx.camX + blown[0] * 0.5) * 0.011, (y + ctx.camY + blown[1] * 0.5) * 0.021), v = q > 0.62 ? k + 34 * level : q > 0.42 ? k : k * 0.6;
        mix(buf, y * w + x, K.haze, v | 0); if (x + 1 < w) mix(buf, y * w + x + 1, K.haze, v | 0);
        if (y + 1 < h) { mix(buf, (y + 1) * w + x, K.haze, v | 0); if (x + 1 < w) mix(buf, (y + 1) * w + x + 1, K.haze, v | 0); }
      }
    }
    for (let i = 0; i < n; i++) {
      const near = 0.55 + 0.45 * hash(i, 31), sway = Math.sin(time * (0.8 + hash(i, 32)) + i) * K.sway * (1 - level * 0.7);
      const x = wrap(hash(i, 33) * W * 7 + blown[0] * near + sway - ctx.camX * near, W) - 20, y = wrap(hash(i, 34) * H * 7 + blown[1] * near - ctx.camY * near, H) - 20;
      const X = Math.round(x), Y = Math.round(y), c = K.colors[i % 3];
      dot(buf, w, h, X, Y, c, 235);
      if (near > 0.82 && kind !== 'dust') dot(buf, w, h, X + 1, Y, c, 200);
      if (near > 0.92) { dot(buf, w, h, X, Y + 1, c, 200); if (kind === 'leaves') dot(buf, w, h, X + 1 + (Math.floor(time * 5 + i) & 1), Y + 1, c, 220); }
      if (level > 0.3) for (let q = 1; q < 3 + level * 4; q++) dot(buf, w, h, X - q * 2, Y - Math.round((q * 2 * K.gust[1]) / K.gust[0]), c, 150 - q * 18); // streaks
    }
  }
  const wrap = (v, n) => ((v % n) + n) % n;
  function dot(buf, w, h, x, y, c, k) { if (x >= 0 && y >= 0 && x < w && y < h) mix(buf, y * w + x, c, k); }

  return {
    get level() { return level; },
    /** kind: map.sky, storm: how hard it blows now. */
    update(dt, sky, storm) {
      kind = KINDS[sky] ? sky : null;
      if (!kind) return;
      time += dt;
      level = storm;
      const K = KINDS[kind];
      blown[0] += dt * (K.drift + K.gust[0] * storm);
      blown[1] += dt * (K.fall + K.gust[1] * storm);
    },
    draw(ctx) { if (kind && game.motion.enabled) ctx.list.push(item); },
  };
}
