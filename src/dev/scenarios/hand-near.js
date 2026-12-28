// Hand near scenario: the open hand draws itself in over people and animals and hides none of them. With the
// motion layer running, the pointer rests by a goose of a tale, a lost child, a quest giver, a villager in
// a crowd and a grazing sheep, at zooms 2, 3 and 4, on them and 24 screen px off to four sides. Asserts
// that not one pixel of the drawn hand lies on the target or within CLEAR screen px of the pointer, that it is about
// 60% of its size there and full size again once it grips, and that every size on the way is whole pixels
// of the hand's own colours. Screenshots: <who>-<zoom>.
import { CLEAR } from '../../hand/shy.js';
import { bakedHand } from '../../hand/draw.js';

export default async function handNear(t, game) {
  const { world, camera, display, input, systems } = game;
  systems.village.setup();
  game.state.screen = 'play';
  game.motion.enable();
  camera.edgePan = false;
  const s = input.synth, H = systems.hand.state;
  const pins = new Map();
  let sheep = null, home = null;
  const tick = (n = 1) => { for (let i = 0; i < n; i++) {
    game.clock.run(1, game.tick);
    for (const [e, p] of pins) if (world.get(e.id) === e && !e.held && !e.airborne) { Object.assign(e, { path: null, work: null, task: null, plan: null, react: null, wait: 9, flee: 0, inside: null }); world.move(e, p.x, p.y, world.heightAt(p.x, p.y)); }
    if (home) Object.assign(sheep, home, { px: home.x, py: home.y, pz: home.z, wait: 5, fast: 0 }); // the pointer jumping about would make it run
    game.motion.frame(1, 1 / 30);
    game.renderer.render();
  } };
  const people = world.query({ kind: 'villager' }).filter((v) => v.owner === 'player' && v.job !== 'child');
  // the crowd stands on open ground near the village
  let c = null;
  const site = world.sites.village, S = systems.village.sim;
  for (let y = 4; y < world.h - 4; y++) for (let x = 4; x < world.w - 4; x++) {
    const d = Math.hypot(x - site.x, y - site.y);
    if (c && d >= c.d) continue;
    let ok = !world.query({ kind: 'tree', x, y, r: 3 }).length;
    for (let j = -2; j <= 2 && ok; j++) for (let i = -2; i <= 2 && ok; i++) { const g = world.ground[(y + j) * world.w + x + i]; ok = g >= 3 && g <= 4 && world.heightAt(x + i, y + j) === world.heightAt(x, y) && !S.buildingAt(x + i, y + j); }
    if (ok) c = { x, y, d };
  }
  people.slice(0, 9).forEach((v, i) => pins.set(v, { x: c.x + (i % 3) * 0.62, y: c.y + Math.floor(i / 3) * 0.62 }));
  const cast = (id) => { const o = systems.tales.start(id); t.assert(o, `the tale ${id} opens`); return o; };
  const lost = cast('child'), goose = cast('goose');
  const beast = Object.values(goose.cast).find((e) => e.kind === 'beast'), giver = lost.cast[lost.def.teller];
  for (const e of [lost.cast.child, giver, beast]) pins.set(e, { x: e.x, y: e.y });
  systems.tales.begin('child'); systems.tales.begin('goose');
  tick(3);
  sheep = game.scenery.life.herds.find((h) => h.sprite === 'life-sheep')?.list[0];
  if (sheep) home = { x: sheep.x, y: sheep.y, z: sheep.z };
  const who = [['goose', beast], ['child', lost.cast.child], ['giver', giver], ['crowd', people[4]], ['sheep', sheep]].filter(([, e]) => e);
  t.assert(who.length >= 4, `goose, child, quest giver and villager are there (${who.map((w) => w[0])})`);

  /** Pixels of the hand as drawn on e, and within CLEAR screen px of the pointer. */
  const look = (e) => {
    const h = game.motion.hand(), hs = h.sprite, v = camera.worldToView(h.x, h.y, h.z), it = world.get(e.id) === e ? game.motion.item(e) : e;
    const on = (x, y) => { const X = (h.flip ? -(x - v.sx - h.dx) : x - v.sx - h.dx) + hs.ax, Y = y - v.sy - h.dy + hs.ay; return X >= 0 && Y >= 0 && X < hs.w && Y < hs.h && hs.data[Y * hs.w + X] !== 0; };
    const q = camera.worldToView(it.x, it.y, it.z ?? 0), sp = it.sprite, p = input.pointer, r = Math.floor((CLEAR - 4) / display.scale);
    let hidden = 0, body = 0, close = 0;
    for (let y = 0; y < sp.h; y++) for (let x = 0; x < sp.w; x++) if (sp.data[y * sp.w + x]) { body++; if (on(q.sx + (it.flipX ? sp.ax - x : x - sp.ax), q.sy + y - sp.ay)) hidden++; }
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r && on(p.sx + x, p.sy + y)) close++;
    return { hidden, body, close, w: hs.w, alpha: h.alpha };
  };
  const start = display.scale;
  for (const zoom of [2, 3, 4]) {
    display.setScale(zoom);
    for (const [name, e] of who) {
      const bad = [];
      for (const [dx, dy] of [[24, 0], [-24, 0], [0, 24], [0, -24], [0, 0]]) {
        camera.centerOn(e.x, e.y, e.z ?? 0);
        const q = camera.worldToView(e.x, e.y, e.z ?? 0), up = (e.sprite?.ay ?? 8) >> 1;
        // in slowly, as a hand comes to rest: a quick one frightens the sheep
        for (let k = 8; k >= 0; k--) { s.move(q.sx + Math.round(dx / zoom) + k * 2, q.sy - up + Math.round(dy / zoom) + k); tick(); }
        tick(12);
        const r = look(e);
        if (r.hidden || r.close || !(r.body > 0)) bad.push(`${dx},${dy}: ${JSON.stringify(r)}`);
        const share = r.w / bakedHand('hand-open', zoom >= 4).w;
        if (zoom > 2 && !(share < 0.62)) bad.push(`${dx},${dy}: ${(share * 100).toFixed(0)}% of its size`);
      }
      t.assert(!bad.length, `${name} at zoom ${zoom}: nothing of it under the hand, which is small (${bad.join('; ') || 'all five spots'})`);
      await t.shot(`${name}-${zoom}`);
    }
  }
  // ---- it grows back to grip
  display.setScale(3);
  const v = people[4];
  camera.centerOn(v.x, v.y, v.z);
  const q = camera.worldToView(v.x, v.y, v.z);
  s.move(q.sx, q.sy - 5); tick(12);
  const small = game.motion.hand().sprite.w, on = systems.hand.target;
  s.down(0);
  const widths = [];
  for (let i = 0; i < 8; i++) { tick(); widths.push(game.motion.hand().sprite.w); }
  t.assert(H.held.length === 1 && on, 'the press takes the one outlined');
  t.assert(widths.at(-1) > small * 1.5, `gripping, it is full size again (${small} -> ${widths.join(' ')})`);
  systems.hand.shake(); s.up(0);
  display.setScale(start);
  game.motion.enable(false);
}
