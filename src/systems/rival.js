// The other god: a velvet glove with a mind of its own. It lives over the rival's village, comes over to
// tease the player's town, gets swatted, and in the end bows and follows the player to the next island.
// Internals in src/rival/: god.js runs it, pranks.js, home.js and after.js are what it does, draw.js draws
// it, tuning.js has the numbers. Awake only in play (game.state.screen 'play') with the village set up.
//
// It also shields its village from miracles (shield.js) and answers what the player does there (answer.js).
//
// API: parry(miracle, x, y, mighty): did it catch that one? visit(id) sends it over now (hello, sack, tile, sheep, tempt, cloud, dark, frogs, bolt, gift, or its
// own choice), answerWith('storm' | 'basket' | 'dare'), state (read only), snuffed(x, y): has it put the lights out there, badge(): what the marker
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
    parry: god.parry,
    answerWith: god.answerWith,
    snuffed: god.snuffed,
    luggage: god.luggage,
    get state() { return god.state; },
    save: god.save,
    load: god.load,
    /** Where its mischief is now, for the marker: its storm, those it is leading off, or itself; else null. */
    focus() {
      const s = god.state;
      if (s.storm) return { x: s.storm.x, y: s.storm.y, z: game.world.heightAt(s.storm.x, s.storm.y) + 6 };
      const v = s.leavers ? game.world.get(s.leavers.ids[0]) : null;
      if (v) return { x: v.x, y: v.y, z: v.z };
      if (!LOUD.has(s.mode) || s.told[0] === -1) return null;
      if (s.mode === 'leave' && s.loot === null) return null;
      return { x: s.x, y: s.y, z: s.z };
    },
  };
}
