// The game object every system receives. createGame works in node (no canvas): display, renderer
// and input then run as pure state, which is how scripts/check-engine.mjs exercises them.
import { createRng } from './engine/rng.js';
import { createClock } from './engine/clock.js';
import { createEvents } from './engine/events.js';
import { createInput } from './engine/input.js';
import { createDisplay } from './engine/display.js';
import { createCamera } from './engine/camera.js';
import { createWorld } from './world/world.js';
import { pickSurface } from './world/iso.js';
import { surfaceHeights } from './terrain/cache.js';
import { createRenderer } from './render/renderer.js';
import { createFxLayer } from './render/fx.js';
import { createMotion } from './motion/motion.js';
import { createScenery } from './scenery/scenery.js';
import { createSettings } from './settings.js';
import { createSaves, capture, restore } from './save/save.js';
import * as terrain from './systems/terrain.js';
import * as village from './systems/village.js';
import * as creature from './systems/creature.js';
import * as hand from './systems/hand.js';
import * as miracles from './systems/miracles.js';
import * as alignment from './systems/alignment.js';
import * as tales from './systems/tales.js';
import * as rival from './systems/rival.js';
import * as voyage from './systems/voyage.js';
import * as ui from './systems/ui.js';
import * as audio from './systems/audio.js';

/** Fixed system update and draw order (spec). */
export const SYSTEM_ORDER = ['terrain', 'village', 'creature', 'hand', 'miracles', 'alignment', 'tales', 'rival', 'voyage', 'ui', 'audio'];
const MODULES = { terrain, village, creature, hand, miracles, alignment, tales, rival, voyage, ui, audio };

/** The browser's localStorage, or null: reading it throws where the page may not store anything. */
function browserStore() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** `store` keeps the player's settings and saved game: localStorage when there is a canvas; pass null to keep none
 * (scenarios do, so a run never depends on what someone saved in that browser). */
/** `island`: which of the islands the game opens on (src/world/islands.js). */
export function createGame({ seed = 1, canvas = null, worldSize = 64, store = canvas ? browserStore() : null, island = 0 } = {}) {
  const events = createEvents();
  const world = createWorld({ w: worldSize, h: worldSize });
  const input = createInput(events);
  const display = createDisplay(canvas);
  const settings = createSettings(store);
  const camera = createCamera({
    display, input, world, events, settings,
    carrying: () => game.systems.hand.state.held.length > 0,
    paused: () => game.paused, smooth: () => game.motion.enabled && !game.motion.reduced,
  });
  const game = {
    world, events, input, display, camera, settings,
    rng: createRng(seed), island,
    clock: createClock(),
    renderer: null,
    fx: createFxLayer(),
    motion: null, // how things move on screen between and around the sim's ticks (src/motion/motion.js)
    systems: {},
    systemOrder: SYSTEM_ORDER,
    debug: {},
    scenario: null,
    saves: null, // the kept game (src/save/save.js)
    /** Set by main.js: gets the first of everything ready between frames (src/render/warm.js). */
    warm: null,
    running: false,
    /** While true, frame() renders but no sim time, motion or camera movement passes. tick() still works. */
    paused: false,

    /** One fixed sim step. */
    tick(dt) {
      game.motion.beginTick();
      if (!game.motion.enabled) camera.update(dt); // else once per frame, in frame()
      input.refresh();
      for (const name of SYSTEM_ORDER) game.systems[name].update(dt);
      game.fx.update(dt);
      game.motion.endTick(dt);
    },
    /** Real-time frame: run due sim steps, then render. */
    frame(realDt) {
      const t0 = game.warm && !game.warm.done ? performance.now() : 0;
      if (game.paused) {
        camera.hold();
        // no time passes, but the drawn hand is the pointer and must keep following the mouse
        if (game.motion.enabled) game.motion.frame(game.clock.alpha, 0);
      } else {
        game.clock.advance(realDt * (game.motion.enabled ? game.motion.impact.pace(realDt) : 1), game.tick); // time stops for a blink after a heavy blow
        if (game.motion.enabled) {
          camera.update(realDt);
          game.motion.frame(game.clock.alpha, realDt);
        }
      }
      game.renderer.render();
      if (t0) game.warm.step(performance.now() - t0);
    },
    /** Start the rAF loop (browser). */
    start() {
      if (game.running) return;
      game.running = true;
      if (!game.motion.enabled) game.motion.enable();
      let last = performance.now();
      const loop = (now) => {
        if (!game.running) return;
        requestAnimationFrame(loop); // asked for first: an error in this frame is reported and the game goes on
        const dt = Math.min((now - last) / 1000, 0.25);
        last = now;
        game.frame(dt);
      };
      requestAnimationFrame(loop);
    },
    stop() { game.running = false; },
  };
  // The pointer picks against the surface the terrain pass draws (pickSurface in world/iso.js has
  // the why), at the center of the world pixel under it. The tile heights are rebuilt when the map
  // changes: world.loadMap swaps the height and ground arrays; an in-place edit of them must call
  // game.surface.invalidate() (terrain.invalidate() does), as the terrain cache needs too.
  // Pathfinding (src/village/path.js, src/creature/path.js) works out its allowed steps once per
  // height array and does not follow an in-place edit; nothing in the game edits the map in place.
  let surface = null;
  game.surface = {
    get() {
      if (!surface || surface.height !== world.height || surface.ground !== world.ground || surface.seaLevel !== world.seaLevel || surface.w !== world.w || surface.h !== world.h) {
        const surf = surfaceHeights(world);
        let max = 0;
        for (let i = 0; i < surf.length; i++) if (surf[i] > max) max = surf[i];
        surface = { surf, w: world.w, h: world.h, max, height: world.height, ground: world.ground, seaLevel: world.seaLevel };
      }
      return surface;
    },
    invalidate() { surface = null; },
  };
  input.toWorld = (sx, sy) => {
    const p = camera.viewToWorldPx(sx, sy);
    return pickSurface(p.sx + 0.5, p.sy + 0.5, game.surface.get());
  };
  game.scenery = createScenery(game); // props round the houses, drawn while the motion layer runs
  game.motion = createMotion(game);
  game.renderer = createRenderer(game);
  for (const name of SYSTEM_ORDER) game.systems[name] = MODULES[name].create(game);
  game.saves = createSaves(game, store);
  /** Moves the game to island `n`: a new game is made there, prepare(it) puts in what comes along, and its
   * state takes the place of this one's. */
  game.moveTo = (n, prepare = () => {}) => {
    const next = createGame({ seed: (Math.imul(game.rng.state, 31) + n) >>> 0, store: null, island: n });
    next.systems.village.setup();
    prepare(next);
    restore(game, capture(next));
  };
  return game;
}
