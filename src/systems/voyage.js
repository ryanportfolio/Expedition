// Voyage system: what comes once the other village is won. The feast (src/voyage/feast.js) plays by
// itself, then people build a ship at the jetty (src/voyage/ship.js) while the town lives on. Setting sail
// leads over the night sea (src/voyage/crossing.js) to the next island (src/world/islands.js), where the
// giant, the settlers aboard and what the world thinks of the player carry on. Each island has its own
// weather (weather.js) and something it does by itself now and then (nature.js).
//
// Events out: `feast { x, y, how }` when everybody has gathered, `firework { x, y, z }`, `feast-over
// { how }` when the scene is done and the player has the view back; `ship-begin`, `ship-stage { stage }`,
// `ship-ready`, `ship-call` (boarding begins), `aboard { count }`, `ship-sail` as it leaves; `crossing
// { island }` at sea, `island-reached { island, name }` as the next one comes in, `ashore { x, y }` when they
// stand on the beach (the island shows at once what it is like: nature.js), `ship-bell` now and then while it waits, `landed-ashore` once the landing is over.
//
// The landing is ten seconds: the view flies in over the sea, past the ship and on over the land; then the
// beach, close, where the giant leaps ashore, everybody cheers and a flag goes up, which stays (`flag`). A
// press cuts it short.
// Shared state written: game.state.scene ('win' or 'sail' while a scene has the view: the panels step
// aside), and game.state.screen ('crossing' at sea, else as it was).
import { createLights } from '../voyage/lights.js';
import { createFeast } from '../voyage/feast.js';
import { createShip, IN } from '../voyage/ship.js';
import { scaleFor, wider } from '../voyage/shots.js';
import { getSprite } from '../art/registry.js';
import { spriteInView } from '../render/renderer.js';
import { createNature } from '../voyage/nature.js';
import { createWeather } from '../voyage/weather.js';
import { paintCrossing, CROSSING } from '../voyage/crossing.js';
import { islandInfo } from '../world/islands.js';

const REST = 3; // seconds between the end of the feast and the first plank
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
  let flag = null; // { x, y, t }: where they landed on this island, and for how long it has stood
  let zoom = null; // the player's own, while a landing is filmed

  const ship = createShip(game, {
    onSail() {
      st.scene = 'sail';
      const from = ship.spot();
      camera.follow(() => { const p = ship.spot() ?? from; return { x: p.x - 1, y: p.y - 1, z: game.world.seaLevel + 3 }; }, 1.4);
      events.emit('ship-sail', from);
    },
    onGone(aboard) {
      const next = (game.world.island ?? 0) + 1, g = game.systems.creature;
      sea = { t: 0, aboard, next, built: false, cast: { giant: !!g?.entity, size: g?.state().size ?? 0, people: aboard.length, cruel: (st.alignment ?? 0) < -0.25, land: islandInfo(next).coast, glove: !!game.systems.rival?.state.mode } };
      game.saves.quiet = true;
      st.screen = 'crossing';
      dark = 1; dimming = false;
      events.emit('crossing', { island: next });
    },
    onLanded() {
      if (st.scene === 'sail') endLanding();
      events.emit('landed-ashore', {});
      game.saves.quiet = false;
      game.saves.soon();
    },
  });
  events.on('village-converted', ({ how } = {}) => { ship.clear(); feast.begin(how === 'scare' ? 'fear' : 'awe'); });

  function endLanding() {
    st.scene = null;
    camera.follow(null);
    if (zoom) camera.zoomTo(zoom, 0.7);
    zoom = null;
  }
  /** From over the sea, past the ship, over the town to be and a good way on into the land, or up to its fire mountain. */
  function flyIn() {
    const w = game.world, p = ship.spot(), v = w.sites.village, peak = w.landmarks?.find((m) => m.kind === 'crater'), r = peak ? { x: peak.x + 3, y: peak.y + 3 } : w.sites.rival, t0 = ship.state, scale = wider(scaleFor(game.display));
    const way = [[p.x + 2, p.y + 1, w.seaLevel + 4], [p.x - 7, p.y, w.seaLevel + 4], [v.x, v.y, w.heightAt(v.x, v.y) + 3], ...(peak ? [0.55, 1] : [0.3, 0.42]).map((k) => { const x = v.x + (r.x - v.x) * k, y = v.y + (r.y - v.y) * k; return [x, y, w.heightAt(x, y) + 3]; })];
    const at = () => { // a curve through them all
      const k = Math.min(1, t0.t / (IN + 0.4)), u = k * k * (3 - 2 * k) * (way.length - 1), i = Math.min(way.length - 2, Math.floor(u)), q = u - i, P = (n) => way[Math.max(0, Math.min(way.length - 1, n))];
      const [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)], f = (n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * q + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * q * q + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * q ** 3);
      return { x: f(0), y: f(1), z: f(2) };
    };
    zoom ??= game.display.scale;
    camera.cut(...way[0], scale, 0.01);
    camera.follow(at, 14);
  }
  events.on('ashore', ({ x, y }) => {
    flag = { x, y, t: -1.5 };
    nature.foretaste(flag);
    if (st.scene !== 'sail') return;
    const z = game.world.heightAt(x, y), from = ship.state, at = () => ({ x: x + 0.9, y: y - 0.9, z: z + 2.5 + Math.min(1, (from?.t ?? 9) / 5) * 1.5 });
    camera.cut(x + 0.9, y - 0.9, z + 2.5, scaleFor(game.display), 0.45);
    camera.follow(at, 8);
  });

  /** Makes the next island ready and moves the game there, with everybody aboard. */
  function reach() {
    const night = sea, black = dark, { next, aboard } = sea, g = game.systems.creature, luggage = g?.entity ? { brain: g.brain.serialize(), grown: g.luggage.grown, soul: g.luggage.soul } : null;
    const keep = { alignment: st.alignment, power: Math.max(20, Math.min(st.power ?? 0, 60)) }, guide = game.systems.ui.save();
    game.moveTo(next, (fresh) => {
      for (const v of fresh.world.query({ kind: 'villager' })) if (v.owner === 'player') fresh.world.remove(v.id); // nobody lives here yet but those on the ship
      fresh.systems.village.sim.setDay(MORNING); // the night has passed at sea
      Object.assign(fresh.state, keep);
      fresh.systems.alignment.load(null);
      if (luggage) { fresh.systems.creature.setup(); fresh.systems.creature.brain.load(luggage.brain); fresh.systems.creature.luggage.grown = luggage.grown; fresh.systems.creature.luggage.soul = luggage.soul; }
      fresh.systems.rival.luggage.set(game.systems.rival.luggage.get()); // the other god has gone ahead
      fresh.clock.ticks = game.clock.ticks; // the giant's night and the sky go on
      fresh.systems.ui.load({ size: 0, came: 0, guide: guide.guide });
    });
    sea = night; dark = black; // the move put this system back to its beginning too
    ship.arrive(aboard);
    events.emit('island-reached', { island: next, name: islandInfo(next).name });
  }

  const pressed = () => { if (!sea && st.scene === 'sail' && zoom) { endLanding(); ship.hurry(); } if (sea && sea.t > 2.5 && sea.t < CROSSING - 1.5) sea.t = CROSSING - 1.5; }; // seen it before: on with it
  events.on('pointer-down', pressed);
  events.on('key-down', pressed);

  const pole = { id: -9550000, x: 0, y: 0, z: 0, sprite: null, sortDepth: 0, flipX: false };
  let kept = new Uint32Array(0), keptAt = -1;
  return {
    feast,
    lights,
    ship,
    nature,
    get atSea() { return !!sea; },
    /** Where the settlers of this island came ashore: { x, y, t } or null. */
    get flag() { return flag; },
    save: () => ({ flag, feast: feast.save(), ship: ship.save(), wait, nature: nature.save() }),
    load(s) {
      sea = null; dark = 0; dimming = false;
      feast.clear();
      ship.clear();
      feast.load(s?.feast ?? null);
      ship.load(s?.ship ?? null);
      wait = s?.wait ?? null;
      flag = s?.flag ?? null; zoom = null;
      nature.load(s?.nature ?? null);
      // a game saved under sail goes on from the jetty: the scene is not half shown
      if (ship.state?.phase === 'leaving') { ship.state.phase = 'boarding'; ship.state.off = 0; ship.state.t = 4; }
    },
    update(dt) {
      if (feast.update(dt)) events.emit('feast-over', { how: st.wonHow });
      if (st.won && !feast.state && !ship.state && wait === null && game.systems.village?.ready) wait = REST;
      if (wait !== null && !feast.state && (wait -= dt) <= 0) { ship.begin(); wait = null; }
      if (flag && flag.t < 60) flag.t += dt;
      if (!sea && st.screen !== 'title') ship.update(dt); // a saved departure waits until the player goes on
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
          flyIn();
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
      drawFlag(ctx);
      lights.draw(ctx);
      weather.draw(ctx);
      if (dark > 0) ctx.overlay(shade);
    },
  };

  /** The flag where they landed. It climbs its pole in steps, and flaps for good. */
  function drawFlag(ctx) {
    if (!flag) return;
    const rise = Math.max(0, Math.min(8, Math.floor(flag.t * 4.5))), a = st.alignment ?? 0;
    pole.x = flag.x; pole.y = flag.y; pole.z = game.world.heightAt(flag.x, flag.y); pole.sortDepth = flag.x + flag.y + 0.1;
    pole.sprite = getSprite('landing-flag', { rise, flap: game.motion.reduced ? 0 : Math.floor(game.clock.time * 3) % 3, mark: a < -0.25 ? 'cruel' : 'calm' });
    if (spriteInView(pole, ctx.camX, ctx.camY, ctx.w, ctx.h, 8)) ctx.list.push(pole);
  }

  /** Blacks the view out by `dark`, in steps like the rest of the light. */
  function shade({ buf }) {
    if (dark <= 0) return;
    const k = Math.round((1 - dark) * 16) * 16;
    for (let i = 0; i < buf.length; i++) { const c = buf[i]; buf[i] = 0xff000000 | ((Math.imul(c & 0xff00ff, k) >>> 8) & 0xff00ff) | ((((c >>> 8) & 255) * k) & 0xff00); }
  }
}
