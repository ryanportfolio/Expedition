// Miracle orbs: `orb { miracle }`, 13 px glass balls with the thing itself inside, big enough to know at
// a glance without a word: a raining cloud, a heart, a sheaf of grain, a flame, a bolt, a burning rock.
// The glass is dark and tinted in the miracle's hue, so the bright picture in it stands out by day and
// by night. Anchor = bottom centre (the orb's world point; src/miracles/orbs.js floats it above its
// pedestal).
import { createSprite, ellipse, px } from '../sprite.js';
import { idx } from '../palette.js';

const GLASS = { rain: 'water', heal: 'rose', bounty: 'bark', fire: 'clay', lightning: 'lightning', meteor: 'ink' };

// Colour letters, shared by all pictures.
const KEY = {
  W: ['ui-parchment', 7], w: ['ui-parchment', 5], g: ['ui-parchment', 3],
  B: ['lightning', 6], b: ['water', 6], // drops
  P: ['rose', 7], R: ['rose', 5], r: ['rose', 4], q: ['clay', 3],
  Y: ['fire', 7], y: ['fire', 6], o: ['fire', 5], O: ['fire', 4], d: ['fire', 2],
  S: ['clay', 5], s: ['clay', 2], k: ['ink', 2], K: ['ink', 4],
};

// 11 x 11, laid over the glass from (1, 1)
const PICTURES = {
  rain: [
    '...........',
    '....WWW....',
    '..WWWWWw...',
    '.WWWWWWWww.',
    '.WWWWWwwwg.',
    '..wwggggg..',
    '...........',
    '..B..B..B..',
    '.b..b..b...',
    '...B..B....',
    '..b..b.....',
  ],
  heal: [
    '...........',
    '..PP...RR..',
    '.PWPR.RRRr.',
    '.PPRRRRRRr.',
    '.RRRRRRRRr.',
    '.RRRRRRRrr.',
    '..RRRRRrr..',
    '...RRRrr...',
    '....Rrr....',
    '.....r.....',
    '...........',
  ],
  bounty: [
    '....y......',
    '.y..Y..y...',
    '.Yy.Yy.Yy..',
    '..YyYoyYo..',
    '..yYyYoyo..',
    '...yYoyo...',
    '...SSSss...',
    '....yoo....',
    '...yoyoo...',
    '..yo.o.oo..',
    '...........',
  ],
  fire: [
    '.....O.....',
    '....OO.....',
    '....OoO....',
    '..O.OooO...',
    '..OOoooO.O.',
    '..OooyooOO.',
    '.OooyyyooO.',
    '.OoyyYyyoO.',
    '.OoyYYYyoO.',
    '..OoyYyoO..',
    '...OOOOO...',
  ],
  lightning: [
    '......YYY..',
    '.....YYy...',
    '....YYy....',
    '...YYy.....',
    '..YYYYYY...',
    '..yyyYYy...',
    '....YYy....',
    '...YYy.....',
    '...Yy......',
    '..Yy.......',
    '..y........',
  ],
  meteor: [
    '........yO.',
    '......oyOO.',
    '.....OyoO..',
    '....oyYoO..',
    '...yYyoO...',
    '..KKKyoO...',
    '.KKkkkyO...',
    '.Kkokksy...',
    '.kkkoks....',
    '..ksks.....',
    '...........',
  ],
};

function paintOrb({ miracle = 'rain' } = {}) {
  const ramp = GLASS[miracle], picture = PICTURES[miracle];
  if (!ramp) throw new Error(`orb: unknown miracle "${miracle}"`);
  const s = createSprite(13, 13, 6, 12), low = miracle === 'meteor' ? 2 : 1;
  ellipse(s, 6, 6, 6, 6, idx(ramp, low), idx(ramp, 0));
  for (let y = 7; y < 12; y++) for (let x = 5; x < 12; x++) if ((x - 6) ** 2 + (y - 6) ** 2 > 17 && (x - 6) ** 2 + (y - 6) ** 2 < 29) px(s, x, y, idx(ramp, low + 1)); // light caught in the far side
  picture.forEach((row, y) => [...row].forEach((ch, x) => { if (KEY[ch]) px(s, x + 1, y + 1, idx(...KEY[ch])); }));
  for (const [x, y] of [[3, 1], [2, 2], [1, 3]]) px(s, x, y, idx('ui-parchment', 7)); // the glass shines, top left
  return s;
}

export const sprites = { orb: paintOrb };
export const previews = { orb: Object.keys(PICTURES).map((miracle) => ({ miracle })) };
