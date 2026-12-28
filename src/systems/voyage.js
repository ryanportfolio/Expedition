// Voyage system: what comes once the other village is won. The feast (src/voyage/feast.js) plays by
// itself, then people build a ship at the jetty (src/voyage/ship.js) while the town lives on. Setting sail
// leads over the night sea (src/voyage/crossing.js) to the next island (src/world/islands.js), where the
// giant, the settlers aboard and what the world thinks of the player carry on. Each island has its own
// weather (weather.js) and something it does by itself now and then (nature.js).
//
// Events out: `feast { x, y, how }` when everybody has gathered, `firework { x, y, z }`, `feast-over
// { how }` when the scene is done and the player has the view back; `ship-begin`, `ship-stage { stage }`,
// `ship-ready`, `ship-call` (boarding begins), `aboard { count }`, `ship-sail` as it leaves; `crossing
// { island }` at sea, `island-reached { island, name }` as the next one comes in, `landed-ashore` once
// everybody is off the ship.
// Shared state written: game.state.scene ('win' or 'sail' while a scene has the view: the panels step
// aside), and game.state.screen ('crossing' at sea, else as it was).
import { createLights } from '../voyage/lights.js';
import { createFeast } from '../voyage/feast.js';
import { createShip } from '../voyage/ship.js';
import { createNature } from '../voyage/nature.js';
import { createWeather } from '../voyage/weather.js';
import { paintCrossing, CROSSING } from '../voyage/crossing.js';
import { islandInfo } from '../world/islands.js';

const REST = 14; // seconds between the end of the feast and the first plank
const MORNING = 0.5; // hour of the landing, as a share of a day
const DARK = 1.3; // seconds the view takes to go black, and to come back

export function create(game) {
  const { events, camera } = game, st = (game.state ??= {});
  const lights = createLights(game), feast = createFeast(game, lights);
  const nature = createNature(game), weather = createWeather(game);
  let wait = null; // seconds until the ship is begun, or null
  let sea = null; // { t, cast, built, aboard }: the night at sea
  let dark = 0; // how black the view is, 0 to 1
  let dimming = false;

  const ship = createShip(game, {
    onSail() {
      st.scene = 'sail';
      const from = ship.spot();
      camera.follow(() => { const p = ship.spot() ?? from; return { x: p.x - 1, y: p.y - 1, z: game.world.seaLevel + 3 }; }, 1.4);
      events.emit('ship-sail', from);
    },
    onGone(aboard) {
      const next = (game.world.island ?? 0) + 1, g = game.systems.creature;
      sea = { t: 0, aboard, next, built: false, cast: { giant: !!g?.entity, size: g?.state().size ?? 0, people: aboard.length, cruel: (st.alignment ?? 0) < -0.25, land: islandInfo(next).coast } };
      game.saves.quiet = true;
      st.screen = 'crossing';
      dark = 1; dimming = false;
      events.emit('crossing', { island: next });
    },
    onLanded() {
      st.scene = null;
      camera.follow(null);
      events.emit('landed-ashore', {});
      game.saves.quiet = false;
      game.saves.soon();
    },
  });
  events.on('village-converted', ({ how } = {}) => { ship.clear(); feast.begin(how === 'scare' ? 'fear' : 'awe'); });

  /** Makes the next island ready and moves the game there, with everybody aboard. */
  function reach() {
    const night = sea, black = dark, { next, aboard } = sea, g = game.systems.creature, luggage = g?.entity ? { brain: g.brain.serialize(), grown: g.luggage.grown } : null;
    const keep = { alignment: st.alignment, power: Math.max(20, Math.min(st.power ?? 0, 60)) }, guide = game.systems.ui.save();
    game.moveTo(next, (fresh) => {
      for (const v of fresh.world.query({ kind: 'villager' })) if (v.owner === 'player') fresh.world.remove(v.id); // nobody lives here yet but those on the ship
      fresh.systems.village.sim.setDay(MORNING); // the night has passed at sea
      Object.assign(fresh.state, keep);
      fresh.systems.alignment.load(null);
      if (luggage) { fresh.systems.creature.setup(); fresh.systems.creature.brain.load(luggage.brain); fresh.systems.creature.luggage.grown = luggage.grown; }
      fresh.systems.rival.luggage.set(game.systems.rival.luggage.get()); // the other god has gone ahead
      fresh.clock.ticks = game.clock.ticks; // the giant's night and the sky go on
      fresh.systems.ui.load({ size: 0, came: 0, guide: guide.guide });
    });
    sea = night; dark = black; // the move put this system back to its beginning too
    ship.arrive(aboard);
    events.emit('island-reached', { island: next, name: islandInfo(next).name });
  }

  const pressed = () => { if (sea && sea.t > 2.5 && sea.t < CROSSING - 1.5) sea.t = CROSSING - 1.5; }; // seen it before: on with it
  events.on('pointer-down', pressed);
  events.on('key-down', pressed);

  let kept = new Uint32Array(0), keptAt = -1;
  return {
    feast,
    lights,
    ship,
    nature,
    get atSea() { return !!sea; },
    save: () => ({ feast: feast.save(), ship: ship.save(), wait, nature: nature.save() }),
    load(s) {
      sea = null; dark = 0; dimming = false;
      feast.clear();
      ship.clear();
      feast.load(s?.feast ?? null);
      ship.load(s?.ship ?? null);
      wait = s?.wait ?? null;
      nature.load(s?.nature ?? null);
      // a game saved under sail goes on from the jetty: the scene is not half shown
      if (ship.state?.phase === 'leaving') { ship.state.phase = 'boarding'; ship.state.off = 0; ship.state.t = 4; }
    },
    update(dt) {
      if (feast.update(dt)) events.emit('feast-over', { how: st.wonHow });
      if (st.won && !feast.state && !ship.state && wait === null && game.systems.village?.ready) wait = REST;
      if (wait !== null && !feast.state && (wait -= dt) <= 0) { ship.begin(); wait = null; }
      if (!sea) ship.update(dt);
      nature.update(dt, !!sea || !!feast.state || !!st.scene || st.screen === 'title');
      weather.update(dt, game.world.sky, nature.storm);
      if (sea) {
        sea.t += dt;
        if (!sea.built) { sea.built = true; reach(); } // in the dark, where nobody sees it take a moment
        dimming = sea.t > CROSSING - DARK;
        if (sea.t >= CROSSING) {
          sea = null; dark = 1; dimming = false;
          st.screen = 'play';
          st.scene = 'sail';
          const p = ship.spot();
          camera.centerOn(p.x - 9, p.y - 1, game.world.seaLevel + 3);
          camera.follow(() => { const q = ship.spot() ?? p, v = game.world.sites.village; return ship.state?.phase === 'landing' || ship.state?.phase === 'gone' ? { x: (q.x - 6 + v.x) / 2, y: (q.y + v.y) / 2, z: 4 } : { x: q.x - 2.5, y: q.y - 1, z: 4 }; }, 1.1);
        }
      } else dimming = ship.state?.phase === 'leaving' && ship.state.t > 7 - DARK;
      dark = Math.max(0, Math.min(1, dark + (dimming ? dt : -dt) / DARK));
      lights.update(dt);
    },
    /** Paints the night at sea in place of the world. True while there is one. */
    paint(ctx) {
      if (!sea) return false;
      const beat = Math.floor(sea.t * 15);
      if (beat !== keptAt || kept.length !== ctx.buf.length) {
        if (kept.length !== ctx.buf.length) kept = new Uint32Array(ctx.buf.length);
        paintCrossing(ctx, sea.t, sea.cast, game.motion.reduced);
        kept.set(ctx.buf);
        keptAt = beat;
      } else ctx.buf.set(kept);
      shade(ctx);
      return true;
    },
    draw(ctx) {
      ship.draw(ctx);
      lights.draw(ctx);
      weather.draw(ctx);
      if (dark > 0) ctx.overlay(shade);
    },
  };

  /** Blacks the view out by `dark`, in steps like the rest of the light. */
  function shade({ buf }) {
    if (dark <= 0) return;
    const k = Math.round((1 - dark) * 16) * 16;
    for (let i = 0; i < buf.length; i++) { const c = buf[i]; buf[i] = 0xff000000 | ((Math.imul(c & 0xff00ff, k) >>> 8) & 0xff00ff) | ((((c >>> 8) & 255) * k) & 0xff00); }
  }
}
