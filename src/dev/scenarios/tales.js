// Tales scenario: the little stories (src/tales/) as a player meets them. Boots like play, waits for the
// first scroll, opens it with the hand, throws the sheep past the flag with real pointer input, carries the
// lost child home, follows a round marker to a tale out of sight, brings rain to the wedding with an orb from
// its card, and takes a picture of every scene while it shows what it wants. Every ending of every tale is
// checked in scripts/check-tales.mjs.
export default async function tales(t, game) {
  const { world, events, camera, input } = game;
  const s = input.synth, p = input.pointer, T = game.systems.tales, ui = game.systems.ui, hand = game.systems.hand.state;
  const tick = () => t.step(game.clock.step);
  const done = [];
  events.on('tale-done', (e) => done.push(e));
  game.debug.installPlayBootstrap();
  game.state.screen = 'title';
  ui.start();
  t.step(1);
  t.assert(game.state.tales.open.length === 0, 'no tale hangs over the first minute');
  t.step(90);
  const first = T.live[0];
  t.assert(first?.id === 'sheep' && first.scroll, `the first scroll is the sheep's (${first?.id})`);
  if (!first) return;

  const middle = (e) => { const v = camera.worldToView(e.x, e.y, e.z); return { sx: v.sx, sy: v.sy - Math.floor((e.sprite?.ay ?? 8) / 2) }; };
  const look = (x, y) => { camera.centerOn(x, y, world.heightAt(x, y)); tick(); };
  /** Presses on e; true when the hand then holds it. */
  const take = (e) => {
    for (let i = 0; i < 4; i++) {
      const q = middle(e);
      s.move(q.sx, q.sy); tick();
      const r = middle(e);
      s.move(r.sx, r.sy); s.down(0); tick();
      if (hand.heldId === e.id || !world.get(e.id)) return true;
      s.up(0); t.step(0.4);
    }
    return false;
  };
  const glide = (x, y, n = 15) => { const a = { x: p.sx, y: p.sy }, b = camera.worldToView(x, y, world.heightAt(x, y)); for (let i = 1; i <= n; i++) { s.move(Math.round(a.x + ((b.sx - a.x) * i) / n), Math.round(a.y + ((b.sy - a.y) * i) / n)); tick(); } };

  // ---- the scroll, then the throw
  const v0 = camera.worldToView(first.x, first.y, world.heightAt(first.x, first.y)), v1 = camera.worldToView(first.x + first.d.x * first.far, first.y + first.d.y * first.far, world.heightAt(first.x, first.y));
  t.assert([v0, v1].every((v) => v.sx > 10 && v.sx < game.display.w - 10 && v.sy > 60 && v.sy < game.display.h - 60), `it is in the view the game opens with, flag and all (${JSON.stringify([v0, v1])})`);
  camera.centerOn(first.x - 4, first.y - 10, first.scroll.z); // low on the screen, half behind the miracles
  tick();
  await t.shot('scroll');
  t.assert(take(first.scroll), 'the hand reaches the scroll');
  s.up(0); tick();
  t.assert(first.on && !first.scroll && T.director.speech.length === 1, 'the scroll opens and the farmer speaks');
  t.assert(hand.held.length === 0, 'nothing stays in the hand');
  await t.shot('hello');
  t.step(6);
  const L0 = ui.layout(), low = ui.toView(0, L0.miracles.y - 6).sy, high = ui.toView(0, L0.goal.y + L0.goal.h).sy;
  for (const e of [first.cast.farmer, first.cast.sheep, first.cast.flag]) { const v = camera.worldToView(e.x, e.y, e.z); t.assert(v.sy < low && v.sy > high && v.sx > 0 && v.sx < game.display.w, `the ${e.part} stands clear of the panels`); }
  await t.shot('sheep');
  t.assert(take(first.cast.sheep) && hand.heldId === first.cast.sheep.id, 'the hand holds the sheep');
  t.step(0.3);
  const { x: dx, y: dy } = first.d;
  for (let i = 0; i < 4; i++) { s.move(Math.round(p.sx + (dx - dy) * 17), Math.round(p.sy + (dx + dy) * 8.5)); tick(); }
  s.up(0);
  t.step(1.3);
  t.assert(done.at(-1)?.id === 'sheep' && done.at(-1).kind === 'kind', `thrown past the flag (${JSON.stringify(done.at(-1))})`);
  await t.shot('sheep-end');

  // ---- the child, home
  const child = T.start('child');
  t.assert(child, 'there is room for the lost child');
  T.begin('child');
  look(child.cast.mother.x, child.cast.mother.y);
  t.step(6);
  await t.shot('child-mother');
  look(child.cast.child.x, child.cast.child.y);
  await t.shot('child');
  t.assert(take(child.cast.child) && hand.heldId === child.cast.child.id, 'the hand holds the child');
  look(child.cast.mother.x, child.cast.mother.y);
  glide(child.cast.mother.x + 0.8, child.cast.mother.y + 0.8);
  t.step(0.5);
  await t.shot('child-carried');
  s.up(0);
  t.step(1);
  t.assert(done.at(-1)?.id === 'child' && done.at(-1).kind === 'kind', `carried home (${JSON.stringify(done.at(-1))})`);
  t.step(12);

  // ---- a tale out of sight has a marker that travels to it
  const wed = T.start('wedding');
  t.assert(wed, 'there is room for a wedding');
  T.begin('wedding');
  look(wed.x + 40, wed.y - 10);
  const badge = ui.layout().tales.find((b) => b.id === 'wedding');
  t.assert(badge, 'a marker points to the wedding');
  await t.shot('marker');
  if (badge) {
    const q = ui.toView(badge.rect.x + 12, badge.rect.y + 12);
    s.move(q.sx, q.sy); s.down(0); s.up(0);
    t.step(2);
    const v = camera.worldToView(wed.x, wed.y, world.heightAt(wed.x, wed.y));
    t.assert(v.sx > 0 && v.sx < game.display.w && v.sy > 0 && v.sy < game.display.h, 'pressing it brings the wedding into view');
  }
  look(wed.x, wed.y);
  t.step(6);
  await t.shot('wedding');
  // somebody slides under the miracles while the tale is on: the view eases just enough, and not at all otherwise
  const bride = wed.cast.bride, low2 = ui.toView(0, ui.layout().miracles.y).sy;
  look(wed.x, wed.y);
  { const v = camera.worldToView(bride.x, bride.y, bride.z); camera.y -= low2 + 14 - v.sy; camera.x += v.sx - game.display.w / 2; tick(); }
  const sunk = camera.worldToView(bride.x, bride.y, bride.z).sy;
  t.assert(sunk > low2, `the bride stands under the miracles panel (${sunk} > ${low2})`);
  await t.shot('covered');
  t.step(2.5);
  const risen = camera.worldToView(bride.x, bride.y, bride.z).sy;
  t.assert(risen < low2 && risen > low2 - 90, `the view eased until she shows, and no further (${sunk} -> ${risen}, panel from ${low2})`);
  await t.shot('uncovered');
  // another tale ends elsewhere: the view stays where it is
  const geese = T.live.find((o) => o.id === 'goose') ?? T.start('goose'), still = [camera.x, camera.y];
  world.spawn('grain', { x: geese.x + 1, y: geese.y + 1, vx: 0, vy: 0, vz: 0, amount: 40, grabbable: true, carriedBy: null, madeBy: 'village' });
  t.step(4);
  t.assert(geese.ended === 'fed' && camera.x === still[0] && camera.y === still[1], `the goose is fed out of sight and the view does not move (${geese.ended})`);
  look(wed.x, wed.y);
  game.state.power = 60;
  const slot = ui.hits().find((h) => h.id === 'miracle:rain').rect, c = ui.toView(slot.x + 10, slot.y + 8);
  s.move(c.sx, c.sy); s.down(0); tick();
  glide(wed.x + 0.5, wed.y + 0.5);
  t.step(0.5);
  s.up(0);
  t.step(2.5);
  t.assert(done.at(-1)?.id === 'wedding' && done.at(-1).kind === 'kind', `rain for luck (${JSON.stringify(done.at(-1))})`);
  await t.shot('wedding-end');

  // ---- several markers on one side keep clear of each other
  const clear = (list) => list.every((a, i) => list.every((b, j) => i >= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
  // ---- the rest, as they show what they want
  for (const id of ['stones', 'hut', 'friend', 'boat']) {
    const run = T.live.find((o) => o.id === id) ?? T.start(id);
    if (!t.assert(run, `there is room for ${id}`)) continue;
    T.begin(id);
    const k = run.d ? 4 : 0;
    look(run.x + (run.d?.x ?? 0) * k, run.y + (run.d?.y ?? 0) * k);
    t.step(6);
    const shown = run.def.show(T.director.stage, run);
    const L = ui.layout();
    t.assert(new Set(L.tales.map((b) => b.rect.y)).size <= 1 && clear([...L.tales, ...L.edges].map((b) => b.rect)), `${L.tales.length} markers on one line, apart`);
    t.assert(!run.ended && shown.bubbles?.length > 0, `${id} shows what it wants`);
    await t.shot(id);
  }

  // ---- the boulder goes into the sea: it is gone from the tale, and the old man still has his say
  for (const o of [...T.live]) T.director.finish?.(o, Object.keys(o.def.ends)[0]);
  const hut = T.live.find((o) => o.id === 'hut') ?? T.start('hut');
  t.assert(hut, 'the old man has a boulder to be rid of');
  if (hut) {
    T.begin('hut');
    look(hut.x, hut.y);
    const rock = hut.cast.rock, sea = [...Array(world.w * world.h).keys()].map((i) => ({ x: (i % world.w) + 0.5, y: Math.floor(i / world.w) + 0.5 })).filter((q) => world.ground[Math.floor(q.y) * world.w + Math.floor(q.x)] === 0).sort((a, b) => Math.hypot(a.x - hut.x, a.y - hut.y) - Math.hypot(b.x - hut.x, b.y - hut.y))[0];
    world.move(rock, sea.x, sea.y, world.seaLevel + 3);
    events.emit('release', { entityId: rock.id, kind: rock.kind, x: rock.x, y: rock.y, z: rock.z, vx: 0, vy: 0, vz: 0, thrown: false });
    game.systems.hand.launch(rock, 0, 0, 0, false);
    t.step(1.2);
    t.assert(hut.ended === 'moved' && hut.cast.rock === null, `the boulder is gone for good (${hut.ended})`);
    look(hut.x, hut.y);
    t.assert(T.director.speech.length > 0, 'the old man says what he thinks of it');
    await t.shot('boulder-gone');
  }
}
