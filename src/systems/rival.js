// The other god: a velvet glove with a mind of its own. It lives over the rival's village, comes over to
// tease the player's town, gets swatted, and in the end bows and follows the player to the next island.
// Internals in src/rival/: god.js runs it, pranks.js, home.js and after.js are what it does, draw.js draws
// it, tuning.js has the numbers. Awake only in play (game.state.screen 'play') with the village set up.
//
// API: visit(id) sends it over now (hello, sack, tile, sheep, tempt, cloud, dark, frogs, bolt, gift, or its
// own choice), state (read only), snuffed(x, y): has it put the lights out there, badge(): what the marker
// at the view's edge shows, focus(): where it is.
import { createGod } from '../rival/god.js';
import { createRivalDraw } from '../rival/draw.js';

const LOUD = new Set(['come', 'prank', 'leave', 'tug']);

export function create(game) {
  const god = createGod(game), draw = createRivalDraw(game, god);
  return {
    god, draw,
    update: god.update,
    visit: god.visit,
    snuffed: god.snuffed,
    luggage: god.luggage,
    get state() { return god.state; },
    save: god.save,
    load: god.load,
    /** Where it is while it is up to something in or near the player's town, else null. */
    focus() {
      const s = god.state;
      if (!LOUD.has(s.mode) || s.told[0] === -1) return null;
      if (s.mode === 'leave' && s.loot === null) return null;
      return { x: s.x, y: s.y, z: s.z };
    },
  };
}
