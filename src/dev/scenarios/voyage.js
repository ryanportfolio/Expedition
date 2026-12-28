// Voyage scenario: the ship from its keel to the next island, and a look at each of the three authored
// islands with its own event. Boots like play. The ship's building is hurried along; boarding, the
// crossing and the landing run as a player sees them. Screenshots: building, ready, boarding, sea,
// landing, whitecap, red-isles, grumblepeak.
export default async function voyage(t, game) {
  const { world, camera, input } = game, st = game.state, V = game.systems.voyage, cs = game.systems.creature;
  const people = () => world.query({ kind: 'villager' }).filter((v) => v.owner === 'player').length;
  const until = (fn, secs) => { let n = 0; while (!fn() && n < secs) { t.step(1); n++; } return fn(); };
  game.debug.installPlayBootstrap();
  st.screen = 'title';
  t.step(0.2);
  game.systems.ui.start();
  game.settings.set('hints', false);
  t.step(30);
  st.won = true;
  st.belief = 1;
  t.step(0.1);
  V.feast.clear(); // the feast has its own part in the play scenario
  t.assert(until(() => V.ship.state, 20), 'after the feast a ship is begun');
  const look = () => { const p = V.ship.spot(); camera.centerOn(p.x - 3, p.y - 1, 3); t.step(1 / 30); };
  until(() => V.ship.state.hands.some((o) => o.step === 2), 40);
  look();
  t.assert(V.ship.state.hands.some((o) => o.step === 2), 'somebody hammers at it');
  t.assert(game.systems.ui.last?.model?.ship && game.systems.ui.last.model.ship.progress < 1, 'the goal panel shows the ship');
  await t.shot('building');
  V.ship.state.progress = 0.99;
  t.assert(until(() => V.ship.state.phase === 'ready', 15), 'it is ready');
  look();
  await t.shot('ready');

  // ---- a villager by hand, then a click on the ship
  const v = world.query({ kind: 'villager' }).find((o) => o.owner === 'player' && o.hp > 0);
  const p = V.ship.spot(), at = camera.worldToView(p.x, p.y, world.seaLevel + 1.6);
  v.held = false;
  world.move(v, p.x, p.y, 3);
  input.synth.move(at.sx, at.sy);
  t.step(1 / 30);
  t.assert(V.ship.over(), 'the pointer is on the ship');
  game.events.emit('release', { entityId: v.id, kind: 'villager', x: v.x, y: v.y, z: v.z, vx: 0, vy: 0, vz: 0, thrown: false, shaken: false });
  t.assert(V.ship.state.aboard.length === 1 && !world.get(v.id), 'a villager set down on the ship is aboard');
  input.synth.down(0); input.synth.up(0);
  t.step(1 / 30);
  t.assert(V.ship.state.phase === 'boarding', `a click on the ship calls everybody (${V.ship.state.phase})`);
  t.step(1.2);
  input.synth.down(0); input.synth.up(0);
  t.step(1 / 30);
  t.assert(V.ship.state.phase === 'boarding' && V.ship.state.t > 7, `a second click hurries them (${V.ship.state.phase}, ${V.ship.state.t.toFixed(1)} s)`);
  input.synth.move(4, 200);
  until(() => V.ship.state.giant === 'aboard', 60);
  look();
  await t.shot('boarding');
  t.assert(until(() => V.atSea, 90), 'it sails');
  t.step(4);
  await t.shot('sea');
  const aboard = V.ship.state.aboard.length;
  t.assert(aboard >= 8 && world.island === 1, `${aboard} settlers on the way to island ${world.island}`);
  until(() => !V.atSea, 20);
  t.assert(until(() => V.ship.state?.phase === 'landing', 12), 'the ship comes in');
  t.step(3);
  t.assert(V.flag && people() >= aboard, `they stand on the beach and a flag goes up (${people()} people)`);
  await t.shot('landing');
  t.assert(until(() => !st.scene, 6) && people() >= aboard && cs.entity, `everybody goes ashore (${people()} people)`);
  t.step(1);
  t.assert(game.systems.ui.last?.play, 'and the panels are back');

  // ---- the islands
  for (const [n, name, event] of [[1, 'whitecap', 'blizzard'], [2, 'red-isles', 'dryWind'], [3, 'grumblepeak', 'eruption']]) {
    if (n > 1) game.moveTo(n, (g) => g.systems.creature.setup());
    t.step(2);
    V.nature.begin();
    t.step(12);
    const s = world.sites.view ?? world.sites.village, c = world.landmarks.find((m) => m.kind === 'crater');
    if (c) camera.centerOn(c.x + 2, c.y + 2, 18); else camera.centerOn(s.x, s.y, 4);
    t.step(1 / 30);
    t.assert(V.nature.state.kind === event && V.nature.state.phase === 'on', `${name}: its ${event} is on (${V.nature.state.kind}, ${V.nature.state.phase})`);
    await t.shot(name);
  }
}
