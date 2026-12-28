// Tales: small stories that happen on the island and can be played kindly, cruelly or otherwise, with the
// hand, the miracles and the giant. src/tales/director.js runs them, stories.js holds them, draw.js draws
// them. Inert until play has begun (game.state.screen 'play') with the village set up.
//
// API: start(id) hangs that tale's scroll now, live (the tales on stage), badges(L, layer) and
// paintBadge(c, badge, hot) for the interface's round markers, visit(id) glides the view to a tale.
import { createDirector } from '../tales/director.js';
import { createTaleDraw } from '../tales/draw.js';

export function create(game) {
  const director = createDirector(game), view = createTaleDraw(game, director);
  return {
    update: director.update,
    draw: view.draw,
    director,
    start: director.start,
    begin(id) { const t = director.live.find((o) => o.id === id); if (t) director.begin(t); },
    get live() { return director.live; },
    /** The tales as plain JSON, and back again on the same map (after the village is set up). */
    save: director.save,
    load: director.load,
    badges: view.badges,
    paintBadge: view.paintBadge,
    visit(id) {
      const r = id === 'rival' ? game.systems.rival?.focus() : null;
      if (r) { let at = r; game.camera.follow(() => (at = game.systems.rival?.focus() ?? at), 2.5); } // it moves about: the view stays with it until the player moves on
      const t = director.live.find((o) => o.id === id);
      if (!t) return;
      if (!t.on || t.id !== 'child') { director.show(t); return; }
      const f = director.focus(t); // the child is what the marker shows
      game.camera.glideTo(f.x, f.y, game.world.heightAt(f.x, f.y));
    },
  };
}
