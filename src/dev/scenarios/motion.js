// Motion scenario: the visual layer of the real-time loop (src/motion/motion.js), driven here frame by
// frame at 60 frames per second so every run is the same. Checks that the sim plays out the same with
// the layer on or off, that walkers are drawn between ticks and never jump, that the hand sits on the
// pointer and that a felled tree falls; screenshots show the town, a carried villager and the fall.
import { createGame } from '../../game.js';
import { buildIsland } from '../../world/island.js';

const FRAME = 1 / 60;

/** Everything that decides how the sim goes on, as one string. */
function simState(g) {
  const ents = [...g.world.entities.values()].map((e) => [e.id, e.kind, e.x, e.y, e.z, e.hp, e.job, e.pose, e.growth, e.wood, e.grain, e.stage]);
  return JSON.stringify([ents, g.systems.creature.history, g.state.power, g.rng.next()]);
}

/** 90 sim seconds of a bare game (no canvas), with or without the motion layer. */
function playOut(on) {
  const g = createGame({ seed: 5 });
  g.world.loadMap(buildIsland());
  g.systems.village.setup();
  g.systems.creature.setup();
  if (on) g.motion.enable();
  let drawn = 0;
  for (let i = 0; i < 2700; i++) {
    g.tick(g.clock.step);
    if (!on || i % 10) continue;
    g.motion.frame(0.5, FRAME);
    g.systems.village.draw({});
    g.systems.creature.draw({});
    for (const e of g.world.entities.values()) if (g.motion.item(e) !== e) drawn++;
  }
  return { state: simState(g), drawn };
}

export default async function motionScenario(t, game) {
  const { world, motion, camera, display } = game;
  const plain = playOut(false), moving = playOut(true);
  t.assert(plain.state === moving.state, 'the sim plays out the same with the motion layer on');
  t.assert(moving.drawn > 0, `the layer drew something its own way (${moving.drawn} items)`);

  game.debug.installPlayBootstrap();
  game.events.emit('game-start');
  game.state.screen = 'play';
  game.input.synth.move(display.w >> 1, display.h >> 1);
  motion.enable();
  const run = (s, each) => { for (let i = 0, n = Math.round(s / FRAME); i < n; i++) { game.frame(FRAME); each?.(i); } };
  run(6);

  // Every walker, frame by frame: how far it is drawn from where it was drawn a frame ago.
  const last = new Map();
  let steps = 0, halves = 0, worst = 0;
  run(8, () => {
    for (const v of world.query({ kind: 'villager' })) {
      const p = motion.at(v), q = last.get(v), k = motion.track(v);
      if (q && k?.moving) {
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        steps++;
        if (d > 1e-4) halves++;
        worst = Math.max(worst, d);
      }
      last.set(v, { x: p.x, y: p.y });
    }
  });
  t.log(`walkers: ${steps} frame steps, ${halves} moved, longest ${worst.toFixed(4)} tiles`);
  t.assert(steps > 500 && halves / steps > 0.98, 'walkers move on every frame, not every other one');
  t.assert(worst < 1.6 * 1.4 * FRAME * 1.6, 'no walker jumps');
  await t.shot('town');

  // The hand stays on the pointer while the view pans.
  t.input.keyDown('KeyD');
  let off = 0;
  run(0.5, () => {
    const h = motion.hand(), c = motion.camera(), p = game.input.pointer;
    off = Math.max(off, Math.abs((h.x - h.y) * 16 - c.x - p.sx - 0.5));
  });
  t.input.keyUp('KeyD');
  t.assert(off <= 1, `the hand stays over the pointer during a pan (${off.toFixed(2)} px off)`);

  // Pick a villager up and swing it.
  const temple = world.sites.temple;
  const v = world.query({ kind: 'villager' }).filter((o) => o.owner === 'player').sort((a, b) => Math.hypot(a.x - temple.x, a.y - temple.y) - Math.hypot(b.x - temple.x, b.y - temple.y))[0];
  camera.centerOn(v.x, v.y, v.z);
  run(0.1);
  const at = motion.at(v), s = camera.worldToView(at.x, at.y, at.z);
  t.input.move(s.sx, s.sy - 4);
  run(0.05);
  t.input.down(0);
  run(0.4);
  t.assert(v.held === true, 'a click on a villager where it is drawn picks it up');
  let bent = 0;
  for (let i = 0; i < 18; i++) {
    t.input.move(s.sx + i * 5, s.sy - 4 - i);
    run(FRAME * 2);
    if (motion.heldSprite(v) !== v.sprite) bent++;
  }
  t.assert(bent > 5, `a carried villager swings (${bent} of 18 steps)`);
  await t.shot('carried');
  run(0.5);
  t.input.up(0);
  run(0.15);
  await t.shot('dropped');

  // Fell the nearest grown tree as a forester does.
  const tree = world.query({ kind: 'tree', x: v.x, y: v.y, r: 30 }).filter((o) => o.sprite && (o.growth ?? 1) === 1).sort((a, b) => Math.hypot(a.x - v.x, a.y - v.y) - Math.hypot(b.x - v.x, b.y - v.y))[0];
  for (const o of world.query({ kind: 'villager' })) { o.path = null; o.work = null; o.wait = 60; } // no forester fells another meanwhile
  run(3); // and what they felled has lain its time
  camera.centerOn(tree.x, tree.y, tree.z);
  run(0.1);
  game.events.emit('tree-felled', { tree, x: tree.x, y: tree.y, z: tree.z, by: { x: tree.x - 1, y: tree.y } });
  world.remove(tree.id);
  t.assert(motion.felled.count === 1, 'a felled tree falls');
  run(0.45);
  await t.shot('falling');
  run(0.4);
  await t.shot('fallen');
  run(2);
  t.assert(motion.felled.count === 0, 'and is gone once it has lain');

  // The giant, walking.
  const c = game.systems.creature.entity;
  let gait = 0;
  for (let i = 0; i < 40 && gait < 2; i++) { run(0.5); gait = motion.track(c)?.moving ? gait + 1 : 0; }
  camera.centerOn(c.x, c.y, c.z);
  run(0.3);
  await t.shot('giant');
}
