// Daylight scenario: the same town at each hour (src/render/daylight.js), with its props
// (src/scenery/scenery.js). Checks that the hours recolour the world and leave the interface and the
// sim alone, that windows light up after dark, and that props stand round the houses.
import { buildTown } from '../town.js';
import { DAY } from '../../render/daylight.js';
import { spriteInView } from '../../render/renderer.js';
import { idx } from '../../art/palette.js';

const HOURS = [['evening', 0], ['sunset', 0.12], ['night', 0.3], ['dawn', 0.47], ['noon', 0.76]];

export default async function daylight(t, game) {
  const { world, motion, camera, renderer } = game;
  game.debug.installPlayBootstrap();
  game.events.emit('game-start');
  game.state.screen = 'play';
  buildTown(game, 'player', 60, () => false);
  motion.enable();
  const run = (s) => { for (let i = 0, n = Math.round(s * 60); i < n; i++) game.frame(1 / 60); };
  const v = world.sites.village;
  camera.centerOn(v.x, v.y - 2, world.heightAt(v.x, v.y));
  run(3);
  t.assert(game.scenery.items.length > 20, `props stand in the town (${game.scenery.items.length})`);
  t.assert(game.scenery.lamps().length > 2, `and lamps (${game.scenery.lamps().length})`);
  const trees = world.query({ kind: 'tree' }).filter((e) => spriteInView(e, camera.x, camera.y, renderer.view.w, renderer.view.h)).length;
  t.assert(trees > 20 && renderer.light.casting >= trees, `every tree in view throws a shadow (${trees} trees, ${renderer.light.casting} shadows)`);
  const base = renderer.lut, grass = idx('grass', 4), glass = idx('glass', 1), lum = (c) => (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255);
  for (const [name, p] of HOURS) {
    motion.setDayTime(p * DAY);
    run(0.1);
    const lut = renderer.light.tint(base);
    if (name === 'evening') t.assert(lut === base || lum(lut[grass]) === lum(base[grass]), 'the evening is the palette itself');
    if (name === 'night') {
      t.assert(lum(lut[grass]) < lum(base[grass]) * 0.7, 'night darkens the ground');
      t.assert(lum(lut[glass]) > lum(base[glass]) * 2, 'and lights the windows');
    }
    t.assert(renderer.lut === base, `${name}: the interface keeps its colours`);
    await t.shot(name);
  }
}
