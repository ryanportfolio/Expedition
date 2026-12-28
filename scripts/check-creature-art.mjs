// Node check for the giant's sprites (src/art/painters/creature.js).
//   node scripts/check-creature-art.mjs   exit 0 on pass; 1 with the failures printed.
//
// Every pose, frame, facing, lean and size is painted and must: fill a sane box clear of the canvas
// edge, stand on its anchor row, be closed by the dark outline, and mirror exactly (sw / nw). The face
// must be there: two lit eyes with a dark pupil from the front, none from behind, and they move with
// `look` and shut with `blink`. Poses must be told apart from standing idle, each size must stand
// taller than the last, and each of the ten steps to kind or cruel must add something to be seen: moss
// and flowers one way, cracks and light in them the other. Tools, loads and faces must show.
// Walking: a planted foot stays where it is on the ground. The measuring functions are first run on
// planted bad sprites, which they must reject.
import { idx } from '../src/art/palette.js';
import { createSprite } from '../src/art/sprite.js';
import {
  sprites, previews, CREATURE_FRAMES as FRAMES, CREATURE_CONTACT, CREATURE_SIZES, strideLength, plantOffset, creatureHand,
} from '../src/art/painters/creature.js';

let passed = 0;
const failed = [];
const check = (name, ok, detail = '') => { if (ok) passed++; else { failed.push(name); console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`); } };
const paint = (o) => sprites.creature({ facing: 'se', lean: 0, size: 0, ...o });
const inRamp = (v, ramp) => v >= idx(ramp, 0) && v <= idx(ramp, 7);
const count = (s, test) => { let n = 0; for (const v of s.data) if (v && test(v)) n++; return n; };
const POSES = Object.keys(FRAMES), FACINGS = ['se', 'sw', 'ne', 'nw'];

// ---- measures
/** Why a sprite is no good, or ''. */
function fault(s) {
  if (!(s.data instanceof Uint8Array) || s.data.length !== s.w * s.h) return 'not a sprite';
  const n = count(s, () => true);
  if (n < 900) return `only ${n} pixels painted`;
  if (s.w > 150 || s.h > 132) return `${s.w} x ${s.h} px: runs to the edge of its canvas`;
  let low = -1;
  for (let y = s.h - 1; y >= 0 && low < 0; y--) for (let x = 0; x < s.w; x++) if (inRamp(s.data[y * s.w + x], 'creature-hide')) { low = y; break; }
  if (Math.abs(low - s.ay) > (s.walking ? 7 : 1)) return `stands on row ${low}, anchor ${s.ay}`;
  // light stone may not touch the air: the dark line closes the figure
  let open = 0;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    if (!inRamp(s.data[y * s.w + x], 'creature-hide') || s.data[y * s.w + x] <= idx('creature-hide', 1)) continue;
    if (x === 0 || y === 0 || x === s.w - 1 || y === s.h - 1 || !s.data[y * s.w + x - 1] || !s.data[y * s.w + x + 1] || !s.data[(y - 1) * s.w + x] || !s.data[(y + 1) * s.w + x]) open++;
  }
  return open ? `${open} light pixels on its outline` : '';
}
/** Eyes: groups of lit pixels [{ x, y, n }], left to right. */
function eyes(s) {
  const lit = (x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h && inRamp(s.data[y * s.w + x], 'creature-accent'), seen = new Set(), out = [];
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    if (!lit(x, y) || seen.has(y * s.w + x)) continue;
    const todo = [[x, y]], g = { x: 0, y: 0, n: 0 };
    seen.add(y * s.w + x);
    while (todo.length) {
      const [a, b] = todo.pop();
      g.x += a; g.y += b; g.n++;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (lit(a + i, b + j) && !seen.has((b + j) * s.w + a + i)) { seen.add((b + j) * s.w + a + i); todo.push([a + i, b + j]); }
    }
    if (g.n >= 6) out.push({ x: g.x / g.n, y: g.y / g.n, n: g.n });
  }
  return out.sort((a, b) => a.x - b.x);
}
/** Share of the pixels of a and b that differ, anchors laid on each other. */
function differ(a, b) {
  let diff = 0, all = 0;
  const get = (s, x, y) => (x + s.ax < 0 || y + s.ay < 0 || x + s.ax >= s.w || y + s.ay >= s.h ? 0 : s.data[(y + s.ay) * s.w + x + s.ax]);
  for (let y = -120; y <= 4; y++) for (let x = -70; x <= 70; x++) { const p = get(a, x, y), q = get(b, x, y); if (p || q) { all++; if (p !== q) diff++; } }
  return diff / Math.max(1, all);
}

// ---- the measures reject what they should
{
  const good = paint({ pose: 'idle' }), copy = () => ({ ...good, data: good.data.slice() });
  check('fault() passes the standing giant', fault(good) === '', fault(good));
  check('fault() rejects an empty sprite', fault(createSprite(60, 70, 30, 69)) !== '');
  check('fault() rejects a floating one', fault({ ...good, ay: good.ay + 5 }) !== '');
  const bare = copy(); for (let i = 0; i < bare.data.length; i++) if (bare.data[i] === idx('creature-hide', 0)) bare.data[i] = 0;
  for (let i = 0; i < bare.data.length; i++) if (bare.data[i] === idx('creature-hide', 1)) bare.data[i] = 0;
  check('fault() rejects one without its outline', fault(bare) !== '');
  const blind = copy(); for (let i = 0; i < blind.data.length; i++) if (inRamp(blind.data[i], 'creature-accent')) blind.data[i] = idx('creature-hide', 4);
  check('eyes() finds none on a blinded one', eyes(blind).length === 0);
  check('differ() is 0 for the same sprite', differ(good, copy()) === 0);
}

// ---- every sprite
for (const pose of POSES) for (const lean of [-5, 0, 5]) for (const size of [0, 1, 2]) {
  const bad = [];
  for (let frame = 0; frame < FRAMES[pose]; frame++) {
    const s = Object.fromEntries(FACINGS.map((facing) => [facing, paint({ pose, frame, facing, lean, size })]));
    const walking = ['walk', 'haul', 'weak', 'sit'].includes(pose);
    for (const f of ['se', 'ne']) { const why = fault({ ...s[f], walking }); if (why) bad.push(`${frame}/${f} ${why}`); }
    for (const [a, b] of [['se', 'sw'], ['ne', 'nw']]) {
      const p = s[a], m = s[b];
      let same = p.w === m.w && p.h === m.h && m.ax === p.w - 1 - p.ax && m.ay === p.ay && m.crown[0] === -p.crown[0] + 0;
      for (let y = 0; same && y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.data[y * p.w + x] !== m.data[y * p.w + p.w - 1 - x]) { same = false; break; }
      if (!same) bad.push(`${frame} ${b} is no mirror of ${a}`);
    }
    if (s.se.contact !== CREATURE_CONTACT[pose]) bad.push(`${frame} contact ${s.se.contact}`);
  }
  check(`${pose}, lean ${lean}, size ${size}: every frame is sound`, !bad.length, bad.slice(0, 3).join('; '));
}

// ---- the face
for (const size of [0, 1, 2]) {
  const s = paint({ pose: 'idle', size }), e = eyes(s);
  check(`size ${size}: two eyes, level, of a size`, e.length === 2 && Math.abs(e[0].y - e[1].y) < 1.5 && Math.abs(e[0].n - e[1].n) <= 4, JSON.stringify(e));
  check(`size ${size}: no face from behind`, eyes(paint({ pose: 'idle', size, facing: 'ne' })).length === 0);
  for (const look of [[1, 0], [-1, 0], [0, -1], [0, 1]]) check(`size ${size}: eyes turn to ${look}`, differ(s, paint({ pose: 'idle', size, look })) > 0);
  check(`size ${size}: a blink shuts them`, eyes(paint({ pose: 'idle', size, blink: true })).length === 0);
}
{ const lamp = paint({ pose: 'idle', night: true }); check('at night the eyes are lit like windows', count(lamp, (v) => inRamp(v, 'glass')) >= 20 && eyes(lamp).length === 0); }

// ---- poses, sizes, manners
const idle = paint({ pose: 'idle' });
for (const pose of POSES) if (pose !== 'idle') {
  const most = Math.max(...Array.from({ length: FRAMES[pose] }, (_, frame) => differ(idle, paint({ pose, frame }))));
  check(`${pose} is told apart from standing idle`, most > 0.2, `${(most * 100).toFixed(0)}% differs`);
  if (FRAMES[pose] > 2) check(`${pose} moves`, new Set(Array.from({ length: FRAMES[pose] * 4 }, (_, i) => paint({ pose, ph: i / 4 }).data.join())).size >= 3);
}
const tall = [0, 1, 2].map((size) => paint({ pose: 'idle', size }).crown[1]);
check(`each size stands taller: crowns at ${tall.map((v) => -v).join(', ')} px`, tall[0] - tall[1] >= 4 && tall[1] - tall[2] >= 4 && -tall[0] >= 52 && -tall[2] <= 84);
for (const facing of ['se', 'ne']) for (const size of [0, 2]) {
  const steps = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((lean) => paint({ pose: 'idle', lean, facing, size })), tag = `${facing}, size ${size}`;
  const moss = steps.map((s) => count(s, (v) => inRamp(v, 'foliage') || inRamp(v, 'moss'))), hearts = steps.map((s) => count(s, (v) => v === idx('fire', 5))), glow = steps.map((s) => count(s, (v) => inRamp(v, 'creature-accent')));
  check(`${tag}: more green with every step from -2 to 5 (${moss.join(' ')})`, moss.slice(3).every((n, i, l) => !i || n > l[i - 1]) && moss[0] < 20);
  check(`${tag}: flowers only when kind, more with every step (${hearts.join(' ')})`, hearts.slice(0, 6).every((n) => n === 0) && hearts.slice(6).every((n, i, l) => n > (i ? l[i - 1] : 0)));
  check(`${tag}: cracks light up from -3 down, more with every step (${glow.join(' ')})`, glow[0] > glow[1] + 8 && glow[1] > glow[2] + 8 && glow[2] > glow[3]);
  check(`${tag}: every step looks different`, steps.every((s, i) => !i || differ(s, steps[i - 1]) > 0.012));
  for (const lean of [3, -4]) check(`${tag}: what step ${lean} brings is seen opening`, new Set([undefined, 1, 2].map((fresh) => paint({ pose: 'marvel', lean, facing, size, fresh }).data.join())).size === 3);
}
for (const [pose, tool] of [['ready', 'pot'], ['ready', 'mallet'], ['walk', 'pot'], ['walk', 'mallet'], ['twirl', 'pot']]) for (const facing of pose === 'walk' ? ['se', 'ne'] : ['se'])
  check(`${pose} (${facing}) shows the ${tool}`, differ(paint({ pose, frame: 1, facing }), paint({ pose, frame: 1, facing, tool })) > 0.05);
check('the tool it has earned has gold on it', count(paint({ pose: 'ready', tool: 'pot', fine: true }), (v) => inRamp(v, 'fire')) > count(paint({ pose: 'ready', tool: 'pot' }), (v) => inRamp(v, 'fire')) + 10);
check('a stone and a flower are different gifts', differ(paint({ pose: 'present', gift: 'flower' }), paint({ pose: 'present', gift: 'stone' })) > 0.03);
{ const faces = ['shut', 'glad', 'sad', 'wide', undefined].map((face) => paint({ pose: 'idle', face }).data.join()); check('five faces for the portrait', new Set(faces).size === 5); }
check('it carries a rock or a trunk', differ(paint({ pose: 'haul' }), paint({ pose: 'haul', load: 'rock' })) > 0.05 && differ(paint({ pose: 'haul' }), paint({ pose: 'haul', ph: 0, bare: true })) > 0.05);

// ---- in-betweens
{
  let worst = 0;
  for (const pose of POSES) for (const to of ['idle', 'walk', 'sleep']) for (const mix of [0.25, 0.5, 0.75]) if (fault({ ...paint({ pose, ph: 1, to, toPh: 0, mix }), walking: true })) worst++;
  check('every blend between poses is sound', worst === 0, `${worst} are not`);
  const p = creatureHand({ pose: 'throw', ph: 2, facing: 'se' }), m = creatureHand({ pose: 'throw', ph: 2, facing: 'sw' });
  check('the hand is where the arm is, mirrored too', p[1] < -40 && m[0] === -p[0] && m[1] === p[1]);
  for (const size of [0, 2]) for (const dir of ['a', 'h', 'v']) {
    // foot A lands at ph 0 and leaves at 0.6 of the stride: its way back under the body is the ground covered meanwhile
    const from = plantOffset('walk', dir, 'se', 'A', size), k = CREATURE_SIZES[size], back = [2 * (from[0] + 7 * k), 2 * from[1]];
    const way = dir === 'v' ? Math.abs(back[1]) : Math.hypot(...back);
    check(`planted foot keeps its place (size ${size}, heading ${dir})`, Math.abs(way - 0.6 * strideLength('walk', dir, size)) < 0.01, `${way} against ${0.6 * strideLength('walk', dir, size)}`);
  }
}

// ---- the small things
for (const [name, opts] of [['dung', [{}]], ['giant-bed', previews['giant-bed']], ['giant-note', previews['giant-note']], ['giant-cairn', previews['giant-cairn']]])
  for (const o of opts) { const s = sprites[name](o); check(`${name} ${JSON.stringify(o)} paints`, count(s, () => true) >= 12 && s.ax < s.w && s.ay < s.h); }

console.log(`check-creature-art: ${passed} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
