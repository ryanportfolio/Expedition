// The colours the other god is drawn in: the palette with the glove's ramp turned to plum. It is not the
// player's to change, so it looks the same however kind or cruel the player is.
import { makeLut, packRGBA } from '../art/lut.js';
import { idx } from '../art/palette.js';

const PLUM = ['#22082e', '#430f4a', '#68196a', '#8f2885', '#b53f9c', '#d468b2', '#ec9dcb', '#fcd9ec'];
let lut = null;
export function rivalLut() {
  if (lut) return lut;
  lut = makeLut(1).slice();
  PLUM.forEach((c, i) => { const n = parseInt(c.slice(1), 16); lut[idx('lightning', i)] = packRGBA(n >> 16, (n >> 8) & 255, n & 255); });
  return lut;
}
