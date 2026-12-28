// Hand target scenario: what the hand points at stays in sight. At every zoom step the pointer goes to
// a villager standing on a ripe field: he is the target (not the field), the outline is drawn round
// him, and no pixel of the open hand lies on him. Then the villager is held over the temple, which is
// outlined with the job he would get, and a fire orb taken with takeOrb is held over the village
// inside its circle. Screenshots: target-2, target-3, target-4, target-6, job, orb.
import { SCALES } from '../../engine/display.js';
import { handSprite, ringSprite, handLut } from '../../hand/draw.js';
import { idx } from '../../art/palette.js';

export default async function handTarget(t, game) {
  const { world, camera, display, input, renderer, systems } = game;
  systems.village.setup();
  game.state.screen = 'play';
  const s = input.synth, hand = systems.hand, H = hand.state;
  const own = (type) => world.query({ kind: 'building' }).find((b) => b.owner === 'player' && b.type === type && b.stage === 'done');
  const field = own('field'), temple = own('temple');
  const people = world.query({ kind: 'villager' }).filter((v) => v.owner === 'player');
  const v = people[0];
  people.forEach((u, i) => { u.path = null; u.work = null; u.wait = 600; if (i) world.move(u, field.x + 9, field.y + i, world.heightAt(field.x + 9, field.y + i)); });
  world.move(v, field.x, field.y, world.heightAt(field.x, field.y));
  field.growth = 1;
  t.step(0.1);
  const look = (e) => camera.centerOn(e.x, e.y, world.heightAt(e.x, e.y));
  const on = (e, up = 0) => { const q = camera.worldToView(e.x, e.y, e.z ?? world.heightAt(e.x, e.y)); s.move(q.sx, q.sy - up); t.step(0.1); };
  const start = display.scale;
  for (const scale of SCALES) {
    display.setScale(scale);
    look(v);
    t.step(0.1);
    on(v, v.sprite.ay >> 1);
    t.assert(hand.target?.id === v.id, `scale ${scale}: the villager is the target, not the field under him (${hand.target?.kind})`);
    renderer.render();
    const { data, w, h } = renderer.view, at = camera.worldToView(v.x, v.y, v.z);
    const hv = camera.worldToView(H.x, H.y, H.z), hs = handSprite(H.pose, scale);
    let covered = 0, body = 0, ring = 0, seen = 0;
    const sp = v.sprite, rs = ringSprite(sp, idx('hand-glow', 7)), lit = handLut(renderer.lut)[idx('hand-glow', 7)];
    for (let y = 0; y < sp.h; y++) for (let x = 0; x < sp.w; x++) {
      if (!sp.data[y * sp.w + x]) continue;
      body++;
      const X = at.sx - sp.ax + x - (hv.sx - hs.ax), Y = at.sy - sp.ay + y - (hv.sy - hs.ay);
      if (X >= 0 && Y >= 0 && X < hs.w && Y < hs.h && hs.data[Y * hs.w + X]) covered++;
    }
    for (let y = 0; y < rs.h; y++) for (let x = 0; x < rs.w; x++) {
      if (rs.data[y * rs.w + x] !== idx('hand-glow', 7)) continue;
      ring++;
      const X = at.sx + (v.flipX ? rs.ax - x : x - rs.ax), Y = at.sy - rs.ay + y;
      if (X >= 0 && Y >= 0 && X < w && Y < h && data[Y * w + X] === lit) seen++;
    }
    t.assert(body > 0 && covered === 0, `scale ${scale}: the hand covers none of the villager's ${body} px (${covered})`);
    t.assert(ring > 0 && seen / ring > 0.95, `scale ${scale}: his outline is on screen (${seen} of ${ring} px)`);
    await t.shot(`target-${scale}`);
  }
  display.setScale(start);
  look(v);
  t.step(0.1);
  on(v, v.sprite.ay >> 1);
  s.down(0);
  t.step(0.2);
  t.assert(H.heldId === v.id, 'the press takes the villager');
  look(temple);
  on(temple);
  t.step(0.5);
  t.assert(H.drop?.job === 'worshipper' && H.drop.place === temple.id, `over the temple the hand shows the job he would get (${JSON.stringify(H.drop)})`);
  await t.shot('job');
  s.up(0);
  t.step(1.5);
  t.assert(v.job === 'worshipper' && v.byHand, `and he gets it (${v.job})`);
  game.state.power = 100;
  t.assert(hand.takeOrb('fire') && world.get(H.heldId)?.miracle === 'fire', 'takeOrb puts the fire orb in the hand');
  on(own('house'));
  t.step(0.5);
  await t.shot('orb');
  hand.shake();
}
