// Browser boot: build the game on the page canvas, wire window size and input, then either start
// the real-time loop or hand control to a scenario (?scenario=<name>&seed=<n>).
import { createGame } from './game.js';
import { installDevHooks } from './dev/hooks.js';
import { capture, restore } from './save/save.js';

const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed'));
const seed = params.has('seed') && Number.isFinite(seedParam) ? seedParam : 1;
const scenario = params.get('scenario');
const canvas = document.getElementById('view');
// A scenario runs on the default settings, whatever this browser has saved.
const game = createGame({ seed, canvas, store: scenario ? null : undefined });

game.display.fitWindow(window);
game.camera.clamp();
window.addEventListener('resize', () => {
  // what was in the middle of the window stays there
  const d = game.display, c = game.camera, cx = c.x + d.w / 2, cy = c.y + d.h / 2;
  d.fitWindow(window);
  c.x = cx - d.w / 2;
  c.y = cy - d.h / 2;
  c.clamp();
});
game.input.attach(canvas, window, (clientX, clientY) => {
  const r = canvas.getBoundingClientRect();
  const d = game.display;
  const x = (clientX - r.left) * d.dpr, y = (clientY - r.top) * d.dpr;
  return { sx: Math.floor(x / d.scale), sy: Math.floor(y / d.scale), dev: { x, y } };
});
installDevHooks(game);

/**
 * Real play: the title screen opens over the island with both villages set up, so it shows the town
 * the player is about to look after. The UI's `game-start` (a click or Enter on the title) brings the
 * creature, once: it arrives when somebody is there to see it.
 * The camera frames the player's temple and houses when the bootstrap is installed and again on
 * `game-start`, since keys may pan it while the title is up. It aims between the temple and the
 * village centre: centred on the temple, the houses sat under the cards along the bottom.
 * With a saved game it is that game's town that stands behind the title, and `game-start` goes on
 * with it ({ continued: true }).
 */
function installPlayBootstrap(saved = null) {
  let started = false;
  const frameHome = () => {
    const t = game.world.sites?.temple, v = game.world.sites?.village ?? t;
    if (!t) return;
    const { x, y } = game.world.sites.view ?? { x: (t.x + v.x) / 2, y: (t.y + v.y) / 2 };
    game.camera.centerOn(x, y, game.world.heightAt(x, y));
  };
  if (!saved) game.systems.village?.setup?.();
  else loadSave(saved);
  frameHome();
  game.events.on('game-start', () => {
    if (started) return;
    started = true;
    game.systems.creature?.setup?.();
    frameHome();
  });
}

/** Puts the saved game in place. A save that breaks on loading or on its first step is passed over: the
 * player gets a new island and no error. */
function loadSave(data) {
  try {
    restore(game, data);
    game.clock.run(1, game.tick);
    game.saved = { people: data.people, island: data.island };
    return true;
  } catch (err) {
    console.warn('The saved game could not be read, starting a new one.', err);
    freshGame();
    return false;
  }
}
/** A new game in place of whatever is there: made in a game of its own, then moved in like a save. */
function freshGame() {
  const next = createGame({ seed, store: null });
  next.systems.village.setup();
  restore(game, capture(next));
  game.saved = null;
}
game.startOver = freshGame;

if (scenario) {
  // Scenarios set up their own worlds; the play scenario installs this same bootstrap through here.
  game.debug.installPlayBootstrap = installPlayBootstrap;
  import('./dev/scenario.js').then(({ runScenario }) => runScenario(game, scenario, seed));
} else {
  // a small window starts zoomed out a step and a large one zoomed in, so the town fits either
  game.display.setScale(game.display.devW < 1600 ? 2 : game.display.devW < 2400 ? 3 : 4);
  installPlayBootstrap(game.saves.peek());
  game.state ??= {};
  game.state.screen = 'title';
  // Kept every minute, and whenever the page goes out of sight: closing it may be the next thing.
  const now = () => performance.now() / 1000;
  setInterval(() => game.saves.auto(now()), 2000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) game.saves.now(now()); });
  window.addEventListener('pagehide', () => game.saves.now(now()));
  game.start();
}
