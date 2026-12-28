// Tales: small stories that happen on the island and can be played kindly, cruelly or otherwise, with the
// hand, the miracles and the giant. src/tales/director.js runs them, stories.js holds them, draw.js draws
// them. Inert until play has begun (game.state.screen 'play') with the village set up.
//
// API: start(id) hangs that tale's scroll now, live (the tales on stage), badges(L, layer) and
// paintBadge(c, badge, hot) for the interface's round markers, visit(id) glides the view to a tale.
import { createDirector } from '../tales/director.js';
import { createTaleDraw } from '../tales/draw.js';

const NEAR = 130; // screen px from the pointer to a threat within which the view keeps still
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
      if (r) {
        let since = 0;
        const { camera, input, display } = game, follow = () => {
          const at = game.systems.rival?.focus(), p = input.pointer, now = game.clock.time;
          if (at) since = now; else if (now - since > 1.5) { camera.follow(null); return null; }
          if (!at || p.buttons || game.systems.hand.state.held.length) return null; // the player is at it: nothing moves under the hand
          const v = camera.worldToView(at.x, at.y, at.z);
          return p.inside && Math.hypot(v.sx - p.sx, v.sy - p.sy) * display.scale < NEAR ? null : at;
        };
        since = game.clock.time;
        camera.follow(follow, 2.5);
      } // it moves about: the view stays with it until the player moves on
      const t = director.live.find((o) => o.id === id);
      if (!t) return;
      if (!t.on || t.id !== 'child') { director.show(t); return; }
      const f = director.focus(t); // the child is what the marker shows
      game.camera.glideTo(f.x, f.y, game.world.heightAt(f.x, f.y));
    },
  };
}
