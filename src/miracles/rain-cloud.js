// The rain cloud's body. The way it is built (a field summed from round billows, then shaded by its
// slope, its height and some noise) is adapted from pixelfx's lightning/storm-cloud
// (src/fx/lightning/storm-cloud.js), Copyright (c) 2026 Patch, MIT License.
//
// Each billow can be grown on its own, so the cloud gathers out of the clear air and comes apart
// again. A full-grown cloud loops through FRAMES pictures, each worked out once and kept: one picture
// costs a few milliseconds, stamping it costs next to nothing.
import { fit, clamp, smooth, loopNoise, tileNoise } from 'pixelfx';
import { hex } from './paint.js';

export const FRAMES = 24; // pictures in the loop
export const FPS = 8;
export const BASE = -98; // px from the ground to the flat underside
const TOP = -158, TH = 0.35, VIS = Math.sqrt(1 - Math.sqrt(TH));
// the billows: [x, y, visible radius, squash]
const BILLOWS = [
  [-8, -134, 18], [20, -130, 16], [-34, -124, 14], [46, -122, 13], [4, -146, 12], [-62, -114, 11], [72, -113, 11],
  [18, -152, 19, 0.36], [52, -146, 15, 0.34], [-28, -144, 14, 0.36],
  [-50, -112, 12], [58, -110, 12], [-20, -114, 14], [24, -113, 14], [2, -112, 13], [40, -108, 12],
  [-84, -105, 8], [88, -104, 8], [-70, -104, 10], [-46, -103, 11], [-30, -103, 11], [-10, -103, 12], [12, -103, 12], [32, -103, 11], [52, -103, 11], [72, -104, 10],
];
const W0 = -112, H0 = TOP - 6, GW = 224, GH = BASE + 8 - H0;
const FIELD = new Float32Array(GW * GH), GX = new Float32Array(GW * GH), GY = new Float32Array(GW * GH);
const RAMP = ['#2b3342', '#394457', '#4d5a70', '#68768c', '#8a98ab', '#b2bfcc', '#dde5ea'].map(hex);

/** The cloud at loop phase ph, each billow grown to grow(i) of its size and pushed out(i) px sideways. */
function picture(ph, grow) {
  FIELD.fill(0); GX.fill(0); GY.fill(0);
  BILLOWS.forEach(([bx, by, v, sq = 1], i) => {
    const g = grow ? grow(i) : 1;
    if (g <= 0.05) return;
    const top = by < -114 && sq === 1, boil = 0.86 + 0.24 * Math.sin(Math.PI * ((ph + i * 0.37) % 1)) ** 2;
    const x0 = bx * (1 + (1 - g) * 0.35) + 3 * loopNoise(ph, 0.7, i), y0 = by + (1 - g) * 10 + 2 * loopNoise(ph, 0.7, i + 30);
    const r = (v * g * (top ? boil : 1)) / VIS, r2 = r * r, ry = r * sq;
    for (let y = Math.max(0, Math.floor(y0 - ry - H0)); y < Math.min(GH, Math.ceil(y0 + ry - H0)); y++)
      for (let x = Math.max(0, Math.floor(x0 - r - W0)); x < Math.min(GW, Math.ceil(x0 + r - W0)); x++) {
        const dx = x + W0 + 0.5 - x0, dy = (y + H0 + 0.5 - y0) / sq, d2 = (dx * dx + dy * dy) / r2;
        if (d2 >= 1) continue;
        const j = y * GW + x, u = 1 - d2;
        FIELD[j] += u * u;
        GX[j] += (-4 * u * dx) / r2;
        GY[j] += (-4 * u * dy) / (r2 * sq);
      }
  });
  const K = fit(RAMP, 7), data = new Uint32Array(GW * GH);
  for (let y = 0; y < GH; y++) {
    const cy = y + H0 + 0.5;
    for (let x = 0; x < GW; x++) {
      const j = y * GW + x;
      if (FIELD[j] < TH - 0.06) continue;
      const cx = x + W0 + 0.5, base = BASE + 1.5 * tileNoise(cx * 0.12 + 9 * ph, 3, 9, 0, 5);
      const F = FIELD[j] * (1 - smooth(base - 3, base, cy)) + 0.05 * tileNoise(cx * 0.21 + 18 * ph, cy * 0.21, 18, 0, 1);
      if (F < TH) continue;
      const gl = Math.hypot(GX[j], GY[j]) || 1, lam = -(GX[j] * 0.42 + GY[j] * 0.9) / gl, edge = Math.min(1, gl * 5) * (F < TH + 0.08 ? 1 : 0.55);
      const up = 1 - 2 * clamp((cy - TOP) / (BASE - TOP));
      let i = 2.8 + 2 * up + 1.4 * lam * edge + 0.4 * tileNoise(cx * 0.16 + 12 * ph, cy * 0.16, 12, 0, 9);
      if (F < TH + 0.05 && lam > 0.3 && up > -0.5) i += 1;
      if (cy > base - 5) i -= 1;
      data[j] = K[clamp(Math.round(i), 0, 6)];
    }
  }
  return { w: GW, h: GH, ax: -W0, ay: -H0, data };
}

const loop = [];
/** Picture `f` of the full-grown cloud. */
export const cloudFrame = (f) => (loop[f % FRAMES] ??= picture((f % FRAMES) / FRAMES, null));
/** The cloud while it gathers (k 0..1) or comes apart (k 1..0). */
export const cloudPart = (f, k) => picture((f % FRAMES) / FRAMES, (i) => {
  const late = ((i * 7) % 11) / 11 * 0.4, u = clamp((k - late) / 0.6);
  return 1 - (1 - u) ** 3;
});
