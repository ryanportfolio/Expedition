// Voyage system: what comes once the other village is won. The feast (src/voyage/feast.js) plays by
// itself; the parts are in src/voyage/.
//
// Events out: `feast { x, y, how }` when everybody has gathered, `firework { x, y, z }`, and
// `feast-over { how }` when the scene is done and the player has the view back.
// Shared state written: game.state.scene ('win' while a scene has the view: the panels step aside).
import { createLights } from '../voyage/lights.js';
import { createFeast } from '../voyage/feast.js';

export function create(game) {
  const lights = createLights(game), feast = createFeast(game, lights);
  game.events.on('village-converted', ({ how } = {}) => feast.begin(how === 'scare' ? 'fear' : 'awe'));

  return {
    feast,
    lights,
    save: () => ({ feast: feast.save() }),
    load(s) {
      feast.clear();
      feast.load(s?.feast ?? null);
    },
    update(dt) {
      if (feast.update(dt)) game.events.emit('feast-over', { how: game.state.wonHow });
      lights.update(dt);
    },
    draw(ctx) { lights.draw(ctx); },
  };
}
