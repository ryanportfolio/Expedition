// The other god: a velvet glove with a mind of its own. It lives over the rival's village, comes over to
// tease the player's town, gets swatted, and in the end bows and follows the player to the next island.
// Internals in src/rival/: god.js runs it, pranks.js, home.js and after.js are what it does, draw.js draws
// it, tuning.js has the numbers. Awake only in play (game.state.screen 'play') with the village set up.
//
// Twice an island it makes a great move (great.js): it steals the fire off the temple, and it blows itself up.
//
// It also shields its village from miracles (shield.js) and answers what the player does there (answer.js).
//
// API: parry(miracle, x, y, mighty): did it catch that one? visit(id) sends it over now (hello, sack, tile, sheep, tempt, cloud, dark, frogs, bolt, gift, or its
// own choice), answerWith('storm' | 'basket' | 'dare' | 'flame' | 'big'), flameless: the temple's fire is gone, state (read only), snuffed(x, y): has it put the lights out there, badge(): what the marker
// at the view's edge shows, focus(): where its mischief is.
import { createGod } from '../rival/god.js';
import { createRivalDraw } from '../rival/draw.js';
import { RIVAL as R } from '../rival/tuning.js';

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
    get flameless() { return god.flameless; },
    luggage: god.luggage,
    get state() { return god.state; },
    /** Where a sweep of the hand would help and the player has not tried one yet: its storm, its balloon, the stolen fire; or null. */
    hint() {
      const s = god.state;
      if (s.storm) { const p = this.focus(); return s.storm.hp >= R.answer.hp ? { ...p, z: p.z + 4 } : null; }
      if (s.big) return s.big.phase !== 'pump' && !s.big.holes ? { x: s.x, y: s.y, z: s.z + 3 } : null;
      return s.lootKind === 'flame' && s.loot !== null && s.grip >= R.great.flame.grip ? { x: s.x, y: s.y, z: s.z } : null;
    },
    save: god.save,
    load: god.load,
    /** Where its mischief is now, for the marker and the view that follows it, as drawn between two ticks: the
     * storm, those a hamper leads off (the one farthest behind, whom the player can still catch), the middle of
     * the rope, the hamper, the stolen fire, or the glove itself, also while it falls; else null. */
    focus() {
      const s = god.state, m = game.motion?.enabled ? game.motion : null, k = m ? m.alpha : 1, { world } = game;
      const drawn = (e) => { const p = m ? m.at(e) : e; return { x: p.x, y: p.y, z: p.z ?? world.heightAt(p.x, p.y) }; };
      const q = s.storm;
      if (q) { const x = q.px + (q.x - q.px) * k, y = q.py + (q.y - q.py) * k; return { x, y, z: world.heightAt(x, y) + 5 }; }
      if (s.leavers) {
        const h = world.sites.village;
        let last = null, bd = Infinity;
        for (const id of s.leavers.ids) { const v = world.get(id), d = v ? Math.hypot(v.x - h.x, v.y - h.y) : Infinity; if (d < bd) { bd = d; last = v; } }
        if (last) return drawn(last);
      }
      const fire = s.flame && s.flame.id !== s.loot ? world.get(s.flame.id) : null;
      if (fire && !fire.held) return drawn(fire);
      if (s.big) return { x: s.px + (s.x - s.px) * k, y: s.py + (s.y - s.py) * k, z: s.pz + (s.z - s.pz) * k + 4 };
      const falling = (s.mode === 'stun' || s.mode === 'shy') && s.rude, brews = s.mode === 'home' && s.job?.k === 'brew';
      if (!brews && !falling && (!LOUD.has(s.mode) || s.told[0] === -1)) return null;
      if (s.mode === 'leave' && s.loot === null) return null;
      const g = { x: s.px + (s.x - s.px) * k, y: s.py + (s.y - s.py) * k, z: s.pz + (s.z - s.pz) * k };
      const rope = s.rope === null ? null : world.get(s.rope), hamper = s.basket === null ? null : world.get(s.basket);
      if (rope) { const p = drawn(rope); return { x: (g.x + p.x) / 2, y: (g.y + p.y) / 2, z: (g.z + p.z) / 2 }; }
      return hamper ? drawn(hamper) : g;
    },
  };
}
