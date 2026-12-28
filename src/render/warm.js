// Warming up: work that would fall on the player's first click, first zoom step or first miracle is done
// ahead, a little after each frame, while the title shows (and on into play for someone in a hurry).
//
// What is made is kept by its owner and used again: the soft edges of every zoom step's view, the
// giant's map of where it can walk, its first pictures, the pictures of the rain cloud. The effects are
// played once into a small frame nobody sees, so the browser has compiled their code by the time one
// is cast. The ground beyond the view is warmed by the terrain system itself (prefetchTerrain).
// Nothing here draws from game.rng, touches the sim or changes a picture.
import { createFrame, clearFrame, createFx } from 'pixelfx';
import { SCALES, viewSize } from '../engine/display.js';
import { getSprite } from '../art/registry.js';
import { bakeFlames } from '../miracles/blaze.js';
import { FX } from '../miracles/fx.js';
import { FRAMES, cloudFrame } from '../miracles/rain-cloud.js';
import { compositeOver } from './fx.js';

const SPARE = 2.5; // ms a frame may spend on this
const BUSY = 8; // ms: after a frame that took this long, nothing

/** One effect, played for `secs` with its picture painted every third tick. */
function* play([mod, opts], secs) {
  const frame = createFrame(360, 300, -180, -262), under = new Uint32Array(frame.w * frame.h).fill(0xff406040), bytes = new Uint8ClampedArray(under.buffer);
  const fx = createFx(mod, { ...opts, x: 0, y: 0 });
  for (let i = 0; i < secs * 30; i++) {
    fx.update(1 / 30);
    if (i % 3 === 0) for (const layer of ['back', 'front']) { fx.draw(clearFrame(frame), layer); compositeOver(frame, bytes, under, []); yield; }
    yield;
  }
}

/** The jobs in order of need; each yield is a place to stop until the next frame. */
function* jobs(game) {
  const { display, world, systems, renderer } = game;
  for (const scale of SCALES) {
    const v = viewSize(display.devW, display.devH, scale);
    if (v.w > 0 && v.h > 0) renderer.light.prepare(v.w, v.h);
    yield;
  }
  const den = world.sites.creatureStart;
  if (den) systems.creature.paths?.field(den.y * world.w + den.x);
  yield;
  const first = { frame: 0, facing: 'se', lean: 0, size: 0 };
  getSprite('creature', { pose: 'idle', ...first });
  yield;
  for (let ph = 0; ph < 4; ph += 0.25) { getSprite('creature', { pose: 'wave', facing: 'se', lean: 0, ph, size: 0 }); yield; }
  yield* play(FX.heal(60, 1), 1.2);
  for (let f = 0; f < FRAMES; f++) { cloudFrame(f); yield; }
  yield* bakeFlames();
  yield* play(FX.lightning(1), 1);
  yield* play(FX.explosion(1), 1.6);
  yield* play(FX.fizzle(1), 0.4);
}

/** step(spent): called after each frame with the ms it took. `done` once there is nothing left. */
export function createWarmUp(game) {
  let work = null;
  const warm = {
    done: false,
    step(spent = 0) {
      if (warm.done || spent > BUSY) return;
      work ??= jobs(game);
      const t = performance.now();
      do warm.done = !!work.next().done; while (!warm.done && performance.now() - t < SPARE);
    },
  };
  return warm;
}
