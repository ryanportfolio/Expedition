// Landing scenario: what the player sees of a throw, with the motion layer running. Someone thrown
// somersaults, rolls on past where they came down and leaves a scar; a deadly throw lets a soul rise;
// a stone skips over the water and leaves rings; a rock through a fence sends it flying; a landing out of view
// brings the view over; the hand changes sides when a bubble lies under it. Screenshots: tumble,
// soul, skip, fence.
import { HAND } from '../../systems/hand.js';

export default async function landing(t, game) {
  const { world, camera, systems, input, display } = game;
  systems.village.setup();
  game.state.screen = 'play';
  game.motion.enable();
  const { impact } = game.motion, hand = systems.hand, S = systems.village.sim;
  const tick = (n = 1) => { for (let i = 0; i < n; i++) { game.clock.run(1, game.tick); camera.update(1 / 30); game.motion.frame(1, 1 / 30); } };
  const z = (x, y) => world.heightAt(x, y);
  const look = (x, y) => { camera.centerOn(x, y, z(x, y)); tick(); };
  const site = world.sites.village;
  let flat = null;
  for (let y = 4; y < world.h - 4; y++) for (let x = 4; x < world.w - 14; x++) {
    const d = Math.hypot(x - site.x, y - site.y);
    if (flat && d >= flat.d) continue;
    let ok = !world.query({ kind: 'tree', x: x + 5, y, r: 6 }).length;
    for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 11 && ok; i++) { const g = world.ground[(y + j) * world.w + x + i]; ok = g >= 3 && g <= 4 && z(x + i, y + j) === z(x, y) && !S.buildingAt(x + i, y + j); }
    if (ok) flat = { x: x + 0.5, y: y + 0.5, d };
  }
  t.assert(flat, 'open level ground near the village');
  const people = world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.job !== 'child');
  for (const v of people) { v.path = v.work = v.task = v.plan = v.react = null; v.inside = null; v.wait = 60; }
  const fling = (e, x, y, vx, vy, vz) => {
    world.move(e, x, y, z(x, y) + 1);
    hand.launch(e, vx, vy, vz, true);
    game.events.emit('release', { entityId: e.id, kind: e.kind, x, y, z: e.z, vx, vy, vz, thrown: true, shaken: false });
  };
  const until = (test, n = 120) => { for (let i = 0; i < n && !test(); i++) tick(); return test(); };

  // ---- 1. a throw he lives through
  look(flat.x + 4, flat.y);
  const [a, b] = people;
  fling(a, flat.x, flat.y, 7, 0, 7);
  game.renderer.render(); // the village picks his sprite as it draws
  tick(6);
  const turned = game.motion.item(a).sprite;
  t.assert(a.airborne && a.sprite && turned !== a.sprite, 'in the air he somersaults');
  t.assert(until(() => impact.tumbling(a)), 'he comes down rolling');
  tick(3);
  const drawn = game.motion.at(a);
  t.assert(Math.hypot(drawn.x - a.x, drawn.y - a.y) > 0.05 && impact.scars.length > 0, 'drawn on the way to where he stops, with a scar in the turf behind him');
  game.renderer.render();
  await t.shot('tumble');
  t.assert(until(() => !impact.tumbling(a)) && a.hp > 0 && a.react, 'then he sits up, seeing stars');

  // ---- 2. one he does not
  fling(b, flat.x, flat.y + 0.5, 12, 0, 12);
  t.assert(until(() => impact.souls.some((s) => s.t > 1.2), 200) && b.dying > 0, 'the soul of someone killed rises while the body lies there');
  look(b.x, b.y);
  game.renderer.render();
  await t.shot('soul');

  // ---- 3. a stone over the water
  let sea = null;
  for (let y = 3; y < world.h - 3; y++) for (let x = 3; x < world.w - 18; x++) {
    const d = Math.hypot(x - site.x, y - site.y);
    if (sea && d >= sea.d) continue;
    let n = 0;
    while (n < 14 && world.ground[y * world.w + x + n] <= HAND.waterGround) n++;
    if (n === 14) sea = { x: x + 0.5, y: y + 0.5, d };
  }
  const stones = world.query({ kind: 'rock' }).filter((r) => (r.size ?? 1) <= 1);
  let skips = 0;
  game.events.on('skip', () => skips++);
  look(sea.x + 6, sea.y);
  fling(stones[0], sea.x, sea.y, 12, 0, 3);
  t.assert(until(() => skips >= 2) && impact.rings.length > 0, 'a small stone skips and leaves rings');
  tick(2);
  game.renderer.render();
  await t.shot('skip');

  // ---- 4. through the props by a house
  tick(40);
  const prop = game.scenery.items.find((i) => ['prop-fence', 'prop-barrels', 'prop-bench', 'prop-pots'].includes(i.name));
  t.assert(prop, 'something loose stands by a house');
  look(prop.x, prop.y);
  t.assert(game.scenery.knock(prop.x, prop.y, 0.8, 8, 0) > 0, 'a rock coming by knocks it flying');
  t.assert(game.scenery.knock(prop.x, prop.y, 0.1, 8, 0) === 0, 'and it is gone until somebody mends it');
  tick(5);
  game.renderer.render();
  await t.shot('fence');

  // ---- 5. a landing out of view brings the view over, no further than it must
  look(flat.x, flat.y);
  const from = { x: camera.x, y: camera.y };
  camera.glimpse(flat.x + 1, flat.y, z(flat.x, flat.y));
  tick(40);
  t.assert(camera.x === from.x && camera.y === from.y, 'a landing in plain sight moves nothing');
  const far = { x: flat.x + 14, y: flat.y - 14 };
  camera.glimpse(far.x, far.y, 2);
  tick(40);
  const v = camera.worldToView(far.x, far.y, 2);
  t.assert(v.sx > display.w * 0.6 && v.sx < display.w, `one out of sight ends up inside the edge, not in the middle (${v.sx} of ${display.w})`);

  // ---- 6. the hand makes room for a bubble
  look(flat.x, flat.y);
  input.synth.move(display.w >> 1, display.h >> 1);
  tick(5);
  const over = systems.ui.draw;
  systems.ui.draw = (ctx) => { over.call(systems.ui, ctx); ctx.overlay((c) => c.keep.push([(display.w >> 1) - 50, (display.h >> 1) + 5, (display.w >> 1) - 20, (display.h >> 1) + 30])); };
  for (let i = 0; i < 40; i++) { tick(); game.renderer.render(); }
  const h = game.motion.hand();
  t.assert(h.flip === true && h.alpha === 256, `with a bubble on its side the hand comes from the other one (flip ${h.flip}, ${h.alpha})`);
  systems.ui.draw = over;
  for (let i = 0; i < 60; i++) { tick(); game.renderer.render(); }
  t.assert(game.motion.hand().flip === false, 'and goes back when it has gone');
  game.motion.enable(false);
}
