// Node check that drawing only what is on screen changes no pixel (no browser).
//   node scripts/check-render.mjs
// The renderer puts only the entity sprites that overlap the view into the draw list, and the
// village picks sprites afresh only near the view and only when what they are picked by changes
// (step 2 of docs/gameplay-spec.md). With the real painters, a town of 300 villagers and the creature,
// every frame below is rendered twice with no tick between: culled, then with renderer.cull off
// (every sprite picked and drawn). The two must match pixel for pixel, over cameras inside the town,
// at its edges and off the map, at every zoom step, while the sim runs between frames.
import { readdirSync } from 'node:fs';
import { createGame } from '../src/game.js';
import { registerPainters } from '../src/art/registry.js';
import { makeLut } from '../src/art/lut.js';
import { buildTown } from '../src/dev/town.js';

const warn = console.warn;
console.warn = (...a) => { if (!String(a[0]).startsWith('art registry:')) warn(...a); };
for (const f of readdirSync(new URL('../src/art/painters/', import.meta.url))) {
  if (f.endsWith('.js')) registerPainters(await import(`../src/art/painters/${f}`));
}

let pass = 0;
const fails = [];
const ok = (cond, msg) => { if (cond) pass++; else { fails.push(msg); console.log(`FAIL ${msg}`); } };

const game = createGame({ seed: 2 });
const { world, systems, renderer, camera, display } = game;
systems.village.setup();
systems.creature.setup();
buildTown(game, 'player', 300, () => false);
buildTown(game, 'rival', 60, () => false);
game.clock.run(300, game.tick);
renderer.lut = makeLut(0);

const v = world.sites.village;
let seed = 7;
const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
let frames = 0, differing = 0, worst = null, drawnCulled = 0, drawnAll = 0;
for (const scale of [2, 3, 4, 6]) {
  display.setDevice(1920, 1080, 1);
  display.setScale(scale);
  for (let k = 0; k < 12; k++) {
    // inside the town most of the time, sometimes anywhere on the map or past its edge
    const far = k % 4 === 3;
    const x = far ? rnd() * (world.w + 20) - 10 : v.x + (rnd() - 0.5) * 40;
    const y = far ? rnd() * (world.h + 20) - 10 : v.y + (rnd() - 0.5) * 40;
    camera.centerOn(x, y, 4);
    camera.x += rnd() - 0.5; // sub-pixel camera positions round like the real ones
    game.clock.run(3, game.tick);
    renderer.cull = true;
    renderer.render();
    const culled = Uint32Array.from(renderer.view.data);
    drawnCulled += renderer.list.items.length;
    renderer.cull = false;
    renderer.render();
    drawnAll += renderer.list.items.length;
    renderer.cull = true;
    let d = 0;
    const view = renderer.view.data;
    for (let i = 0; i < view.length; i++) if (view[i] !== culled[i]) d++;
    if (d && !worst) worst = { scale, x: +x.toFixed(2), y: +y.toFixed(2), d };
    differing += d;
    frames++;
  }
}
ok(differing === 0, `culled frames match frames with every sprite drawn (${frames} frames at zoom 2/3/4/6, ${differing} differing pixels${worst ? `, first at ${JSON.stringify(worst)}` : ''})`);
ok(drawnCulled < drawnAll / 2, `culling leaves most entities out of the draw list (${drawnCulled} drawn of ${drawnAll} over the frames)`);

// ---- the quick ways of drawing give the pictures of the plain ones. PLANT=1 spoils one byte of each
// quick picture, to see these two fail.
{
  const { drawKept, drawTerrain, createKept } = await import('../src/terrain/pass.js');
  const plant = process.env.PLANT ? 1 : 0, view = () => renderer.view;
  game.motion.enable();
  let seen = 0, off = 0, dark = 0;
  for (const share of [0, 0.1, 0.25, 0.47, 0.6]) for (const scale of [2, 3]) {
    display.setDevice(1903, 1077, 1); // sizes that are no multiple of four pixels
    display.setScale(scale);
    camera.centerOn(v.x + rnd() * 12 - 6, v.y + rnd() * 12 - 6, 2);
    game.motion.setDayTime(share * 480);
    game.motion.frame(1, 0);
    renderer.render();
    const quick = Uint32Array.from(view().data), { fast } = view();
    quick[1000] ^= plant;
    if (fast) seen++;
    view().fast = null;
    renderer.render();
    for (let i = 0; i < quick.length; i++) if (quick[i] !== view().data[i]) off++;
    renderer.light.edges = false;
    renderer.render();
    for (let i = 0; i < quick.length; i++) if (quick[i] !== view().data[i]) dark++;
    renderer.light.edges = true;
    view().fast = fast;
  }
  ok(seen === 10 && dark > 0 && off === 0, `shadows, clouds and edges darkened in WebAssembly match the plain sums (${seen} of 10 frames used it, ${off} differing pixels)`);

  const cache = systems.terrain.cache, kept = createKept(), W = 330, H = 210, lut = makeLut(0), clear = renderer.clearColor;
  const a = new Uint32Array(W * H), b = new Uint32Array(W * H);
  let camX = Math.round(camera.x), camY = Math.round(camera.y), time = 5, wrong = 0, steps = 0;
  for (let i = 0; i < 160; i++) {
    const far = i % 40 === 39; // a jump, once off the map's edge
    camX += far ? (i > 100 ? -3000 : 500) : Math.round(rnd() * 24 - 12);
    camY += Math.round(rnd() * 16 - 8);
    if (i % 3 === 0) time += 0.2;
    const ctx = { w: W, h: H, camX, camY, lut };
    drawKept({ ...ctx, buf: a }, cache, time, kept, clear);
    a[7] ^= plant;
    drawTerrain({ ...ctx, buf: b.fill(clear) }, cache, time);
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) wrong++;
    steps++;
  }
  ok(wrong === 0, `the ground kept from frame to frame matches the ground drawn afresh (${steps} steps of pans, jumps and moving water, ${wrong} differing pixels)`);
}

console.log(fails.length ? `check-render: ${pass} passed, ${fails.length} failed` : `check-render: ${pass} passed, 0 failed`);
process.exitCode = fails.length ? 1 : 0;
