// UI scenario: the island, both villages and the giant, then the interface over them, driven by the
// same pointer and key events a player's go through. What each panel shows for a given state is
// checked in node (scripts/check-ui.mjs); here the browser puts it on screen, and the harness checks
// every device pixel of each screenshot against the two buffers (game view and interface layer).
//   no-screen  screen unset: nothing drawn
//   play       worship 26, belief 0.35 (awe 0.24, fear 0.11): panels, advisors, marker
//   tip        the pointer on the fire miracle
//   zoom-far / zoom-near  the world at its smallest and largest, the interface unchanged
//   small      a 1280 x 720 window
//   thought    a stroke: the bubble shows the judged act, and a line says what it learned
//   mind       backquote opens the debug panel
//   capture    a rock under a panel: a press there grabs nothing; with the UI pinned off it does
//   menu, win, title
import { getSprite } from '../../art/registry.js';
import { idx } from '../../art/palette.js';
import { contains, barFill, beliefFill } from '../../ui/layout.js';
import { count } from '../../ui/draw.js';

export default async function ui(t, game) {
  const { world, camera, events, systems, renderer, display } = game;
  const st = game.state, U = systems.ui, cs = systems.creature;
  systems.village.setup();
  cs.setup();
  const starts = [];
  events.on('game-start', (p) => starts.push(p));
  const v = world.sites.village;
  const home = () => camera.centerOn(v.x, v.y - 2, world.heightAt(v.x, v.y));
  home();
  t.step(1 / 30);
  t.assert(st.screen === undefined && U.layer.data.every((c) => c === 0) && st.uiCapture === false, 'screen unset: the interface draws nothing and holds no input');
  await t.shot('no-screen');

  st.screen = 'play';
  t.step(6); // the giant picks and finishes an act, so the stroke below has one to credit
  for (let i = 0; i < 40 && !cs.brain.serialize().recent.length; i++) t.step(1);
  const pin = () => { Object.assign(st, { power: 26, alignment: 0.3, belief: 0.35, beliefMix: { impress: 0.24, scare: 0.11 } }); renderer.render(); };
  const over = (r, fx = 0.5, fy = 0.5) => { const p = U.toView(Math.floor(r.x + r.w * fx), Math.floor(r.y + r.h * fy)); t.input.move(p.sx, p.sy); };
  home();
  pin();
  const P = U.last.play, g = beliefFill(0.35, st.beliefMix, P.goal.rect.w);
  t.assert(P.miracles.fill === barFill(26, 100, P.miracles.rect.w) && P.goal.impress === g.impress && P.goal.scare === g.scare, `bars match the state (worship ${P.miracles.fill} px, goal ${P.goal.impress} + ${P.goal.scare} px)`);
  t.assert(U.last.layout.advice.lamb && U.last.layout.edges.some((e) => e.who === 'rival'), 'the lamb speaks and a marker points to the other village');
  await t.shot('play');
  over(U.hits().find((h) => h.id === 'miracle:fire').rect);
  pin();
  t.assert(/^Fire/.test(U.last.tip?.title), `the fire miracle explains itself ("${U.last.tip?.title}")`);
  await t.shot('tip');
  t.input.leave();

  const size = [U.layer.w, U.layer.h, U.layer.scale].join();
  for (const [name, scale] of [['zoom-far', 2], ['zoom-near', 6]]) {
    display.setScale(scale);
    home();
    pin();
    t.assert([U.layer.w, U.layer.h, U.layer.scale].join() === size, `${name}: the interface keeps its size (${size})`);
    await t.shot(name);
  }
  display.setScale(3);
  display.setDevice(Math.min(1280, innerWidth), Math.min(720, innerHeight), 1);
  home();
  pin();
  t.assert(U.layer.scale === 2, `a 1280 x 720 window: two device px a stroke (${U.layer.scale})`);
  await t.shot('small');
  display.fitWindow(window);

  // ---- a stroke
  const follow = () => { const e = cs.entity; camera.centerOn(e.x, e.y - 2, e.z); };
  events.emit('stroke', { creatureId: cs.entity.id, strength: 1 });
  t.step(1 / 15);
  follow();
  pin();
  const b = U.last.bubble;
  t.assert(b && b.view.mark === 'glow' && b.view.key === (st.creatureThought.judged ?? st.creatureThought.key), `the bubble shows the judged act with the glow mark (${JSON.stringify(b?.view)})`);
  t.assert(b && count(renderer.view.data, display.w, display.h, b.rect, renderer.lut[idx('ui-parchment', 6)]) > 20, 'the bubble is drawn in the view');
  t.assert(U.last.tip?.title === 'Good giant', `a line says what it learned ("${U.last.tip?.text}")`);
  await t.shot('thought');
  t.input.key('Backquote', 1 / 30);
  pin();
  t.assert(U.debugOpen && U.last.play.debug.rows.length > 0, 'backquote opens the giant\'s mind, with what it learned');
  await t.shot('mind');
  t.input.key('Backquote', 1 / 30);

  // ---- a press on a panel never reaches the world under it
  home();
  const card = U.layout().village;
  over(card, 0.5, 0.8);
  t.step(1 / 30);
  const q = game.input.pointer;
  const rock = world.spawn('rock', { x: q.x, y: q.y, z: world.heightAt(q.x, q.y), vx: 0, vy: 0, vz: 0, size: 1, grabbable: true, hp: 1, sprite: getSprite('rock', { size: 1 }) });
  const at = camera.worldToView(rock.x, rock.y, rock.z);
  const press = { sx: at.sx, sy: at.sy - (rock.sprite.ay >> 1) }, lp = U.layer.fromView(display, press.sx, press.sy);
  t.assert(contains(card, lp.x, lp.y), 'a rock lies under the village card');
  t.input.move(press.sx, press.sy);
  t.step(1 / 30);
  t.input.down(0); t.step(1 / 30);
  t.assert(systems.hand.state.heldId === null, 'a press there grabs nothing');
  t.input.up(0);
  t.step(1.5); // the card took the click: let the view settle at home, then put the rock back under the card
  st.uiCapture = false;
  const again = camera.worldToView(rock.x, rock.y, rock.z);
  t.input.move(again.sx, again.sy - (rock.sprite.ay >> 1));
  t.step(1 / 30);
  t.input.down(0); t.step(1 / 30);
  t.assert(systems.hand.state.heldId === rock.id, 'control: with the interface pinned off a press on it grabs it');
  t.input.up(0);
  st.uiCapture = null;
  t.step(0.5);
  world.remove(rock.id);
  t.input.leave();
  home();

  // ---- pause menu, win card, title
  t.input.key('KeyP', 1 / 30);
  pin();
  t.assert(U.menuOpen && game.paused && U.last.menu, 'P pauses and opens the menu');
  await t.shot('menu');
  t.input.key('KeyP', 1 / 30);
  t.assert(!U.menuOpen && !game.paused, 'P again goes on');
  st.won = true;
  st.wonHow = 'impress';
  t.step(1 / 30);
  t.assert(U.winOpen && U.last.win && st.uiCapture === true, 'won: the card is up');
  await t.shot('win');
  t.input.key('Enter', 1 / 30);
  t.assert(!U.winOpen, 'Enter closes it');
  st.screen = 'title';
  t.step(1 / 30);
  t.assert(U.last.title && !U.last.play, 'the title alone over the island');
  await t.shot('title');
  over(U.last.title.play);
  t.input.down(0); t.input.up(0);
  t.step(1 / 30);
  t.assert(st.screen === 'play' && starts.length === 1, `Play starts the game, once (${starts.length})`);
}
