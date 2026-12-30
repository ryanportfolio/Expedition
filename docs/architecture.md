# Engine architecture

Expedition is a browser god game drawn as isometric pixel art. This page covers the engine layer: the game object, the sim loop, the renderer and the test tooling. Game systems (terrain, village, creature and so on) plug into it; "Game systems" below lists them, and each module's header comment documents it.

The engine is plain JavaScript ES modules with no framework. Vite serves and builds it. The only runtime dependency is `pixelfx`, which draws effects such as fire and magic.

## Module map

| Path | What it does |
|---|---|
| `index.html` | Full-window canvas with `image-rendering: pixelated`, no margins, no scrollbars. |
| `src/main.js` | Browser boot. Creates the game on the canvas, sizes it to the window, wires DOM input, then runs a scenario when the URL has `?scenario=`, or else opens on the title screen and starts the real-time loop. The first `game-start` (a click or Enter on the title) sets up the village, then the creature. |
| `src/game.js` | `createGame({ seed, canvas })` builds the game object and creates the systems in their fixed order. Works in node without a canvas. |
| `src/engine/clock.js` | Fixed-step clock: 1/30 s per tick, at most 5 catch-up ticks per frame. |
| `src/engine/rng.js` | Seeded mulberry32: `next()`, `range(a, b)`, `int(n)`, `pick(list)`. |
| `src/engine/events.js` | Event bus: `on(type, fn)` (returns an unsubscribe function), `off`, `emit`. |
| `src/engine/input.js` | Pointer, buttons, drag, velocity, wheel and keys, fed by DOM listeners or by the synthetic API. |
| `src/engine/display.js` | Pixel scale and view size math, and presenting the view buffer on the canvas. |
| `src/engine/camera.js` | Pan (keys, edge, and a drag that pulls the land: middle button, or right where the hand allows it), an eased move to a point (`glideTo`), wheel zoom about the pointer, clamping to the map. In the real-time loop pans ease in and out and dragged land slides on a little. |
| `src/engine/zoom-ease.js` | Eases a zoom step by resampling the finished frame for 0.17 s, so the picture grows or shrinks to its new whole scale without a half-size pixel. |
| `src/render/light.js`, `src/render/daylight.js` | Shadows on the ground, drifting cloud shadows, the colour of the hour, lamplight after dark, darker view edges. The hours show only in the real-time loop; the village keeps the time (`sim.dayTime()`), so people and light agree. |
| `src/scenery/` | `scenery.js`: props round the houses (flowers, fences, lamps, a stall), placed from the buildings that stand. `wild.js`: small plants by ground cover, and the landmarks with their answers to the hand. `life.js`: grazing animals, birds, fish, butterflies, fireflies. `motes.js`: the tiny drifting things. Drawn only; nothing in the sim knows them, and they run only in the real-time loop. |
| `src/world/islands.js`, `src/world/isles.js` | The islands in order: home, the three of `isles.js`, then the same shapes under other skies for ever. `islandMap(n)` always gives the same map for the same n. An island also brings its colours (`mood`, laid over the palette by `setMood` in `src/art/lut.js`), plants, weather, event and how its villages begin. |
| `src/world/island.js` | `buildIsland(def)` builds any island from data; `HOME` is the first, authored as data in screen terms: outline, terraces and their ramps, lake, river and bridge, woods by species, ground cover, landmarks. Also returns `cover` (what grows on each tile) and `landmarks`, which only the drawing code reads. Ground codes: 0 deep, 1 shallow, 2 sand, 3 grass, 4 dirt, 5 rock, 6 bridge, 7 ground under a landmark; 6 and 7 are walkable and never built on. |
| `src/save/` | `save.js`: one saved game in localStorage, written every minute and when the page is hidden or closed. `capture(game)` gathers the entities, `game.state`, the clock, where the dice stand and every system's `save()`; `restore(game, data)` builds the island again from its number and hands each part to that system's `load()`. A system without them starts fresh. `codec.js` turns Maps, Sets, typed arrays, shared objects and entity references into JSON; an object that holds a function is left out, so work in progress names its ending (`v.work.do`) instead of holding a closure. Change what a `save()` holds in a way an old one would break: raise `VERSION`. |
| `src/voyage/` | What comes after a village is won: the feast, the ship, the night at sea, each island's weather and natural event. |
| `src/motion/` | How things move on screen in the real-time loop: positions between ticks, eased walking, falling trees, dust, smoke, the swinging load in the hand. Reads the sim and never changes it. |
| `src/motion/impact.js` | What a throw looks like: streaks, the mark where it will land, somersaults and the roll after, dust, scars, water rings, the soul of someone killed, the blink and shake of a heavy blow. Drawn only; the sim puts someone thrown where they stop at once (`slideFrom` in `src/systems/hand.js`). |
| `src/hand/morph.js`, `src/hand/aside.js`, `src/hand/idle.js` | The hand's in-between poses, bent by code from the six baked ones; how it draws itself in over people and animals (`src/hand/shy.js`: a small hand baked per zoom, 40 screen px clear of the pointer and off its target), changes sides or thins out over bubbles and the giant's face (`ctx.keep`); and what answers an empty hand (trees, water, crops, the bell). |
| `src/world/iso.js` | Projection, inverse, depth order and height-aware picking. |
| `src/world/world.js` | Tile grid, bilinear `heightAt`, entity store with a spatial grid, `loadMap`. |
| `src/render/blit.js` | Sprite blit in the shared sprite format. |
| `src/render/buffer.js` | View buffer: a `Uint32Array` that shares memory with an `ImageData`. |
| `src/render/simd.js` | Shades four pixels at a time in WebAssembly, for shadows, clouds, lamplight and the edges of the view. Without it `light.js` does the same sums in JavaScript. |
| `src/render/warm.js` | Gets the first of everything ready between frames while the title shows. |
| `src/audio/bank-worker.js` | Builds the sound bank off the main thread. |
| `src/render/drawlist.js` | Per-frame list of world items, sorted by depth before drawing. |
| `src/render/fx.js` | World-anchored pixelfx layer. |
| `src/render/renderer.js` | Frame order: clear, terrain passes, systems, entities, effects, overlays, present. |
| `src/systems/*.js` | One module per system; see "Game systems". |
| `src/dev/` | `window.__game`, the scenario runner, engine test art and scenarios. |
| `scripts/` | Node checks and the browser check harness. |

## The game object

`createGame` returns one object that every system receives:

| Field | Contents |
|---|---|
| `world` | Map grid and entities (`src/world/world.js`). |
| `events` | Event bus. |
| `rng` | Seeded random source. Sim code uses this and never `Math.random`. |
| `clock` | Fixed-step clock: `step`, `ticks`, `time`, `advance(realDt, tick)`, `run(n, tick)`. |
| `input` | Input state and the synthetic API `input.synth`. |
| `camera` | Camera position in world pixels and its controls. |
| `display` | Scale, view size, canvas presentation. |
| `renderer` | `render()`, `addTerrainPass(fn)`, the current `lut`, the draw list and the view buffer. |
| `fx` | Effect layer: `spawn`, `update`, `clear`, `live`. |
| `systems` | Systems by name, created in `systemOrder`. |
| `debug` | Free-form object for debug toggles and panels. |
| `scenario` | State of the running scenario, or `null`. |
| `settings` | The player's settings (`src/settings.js`), saved in localStorage in real play; scenarios and node checks run on the defaults. |
| `paused` | While true, `game.frame` renders but no sim time, motion or camera movement passes. |

`game.tick(dt)` runs one sim step: camera, input refresh, each system's `update(dt)` in order, then effects. `game.frame(realDt)` runs the due ticks and renders once; while `game.paused` is true it only renders. `game.tick` is not held back by a pause. `game.start()` and `game.stop()` control the real-time loop.

## Coordinates

World positions are in tiles: `x` and `y` on the island's 192 x 192 grid, `z` in height units. The island's shapes were laid out on a 64 x 64 grid and are drawn `SCALE` (3) times larger (`src/world/island.js`); temples, village plateaus and the woods the villagers cut keep their tile distances from their village. `worldToScreen(x, y, z)` returns world pixels: `sx = (x - y) * 16`, `sy = (x + y) * 8 - z * 8`. The camera position is the world pixel at the top-left of the view, so a view pixel is the world pixel minus the camera position.

`pickTile(screenX, screenY, heightAt, { w, h })` finds the terrain point under a world pixel. It walks the view ray from high to low and returns the first point at or under the surface, which is the front-most hit, then bisects to refine the height. The result is `{ x, y, z, tx, ty }` or `null` off the map. The pointer's world position goes through this pick on every move and every tick.

Tile heights are sampled at tile centers. `world.heightAt(x, y)` blends the four nearest centers, so a point between a low and a high tile gets a height in between.

## Display

One game pixel is 3 x 3 device pixels at zoom 1. The view is `floor(device px / scale)` game pixels in each direction, so a 1920 x 1080 window at a pixel ratio of 1 gives a 640 x 360 view. The canvas buffer holds exactly the view, and CSS stretches it to `view * scale` device pixels with `image-rendering: pixelated`. The strip under one game pixel wide that is left at the right and bottom edges shows the page background, which matches the clear color.

The mouse wheel steps the scale through 2, 3, 4 and 6 device pixels per game pixel, keeping the world point under the pointer in place. There is no rotation.

## Systems

Each `src/systems/<name>.js` exports `create(game)` and returns `{ update(dt), draw(ctx) }`, and `save()` and `load(data)` when it keeps anything between ticks. Systems run in this fixed order for both update and draw: terrain, village, creature, hand, miracles, alignment, tales, rival, voyage, ui, audio.

`update` runs on sim ticks and must not touch the DOM, the canvas or `window`, because node checks import and run it. `draw(ctx)` runs once per rendered frame with the draw context below.

## Game systems

Each system keeps its internals in a folder of the same name under `src/` (`src/village/`, `src/hand/` and so on); the module in `src/systems/` is its entry point.

| Module | Job |
|---|---|
| `terrain.js` | Loads the island when the world has no map, draws land, water and cliffs from a cached buffer kept in 128 px chunks, painted when the view first needs them and kept in a least-recently-used set of at least 256 (more for very large views), and spawns the map's rocks. |
| `village.js` | Both villages: villagers, jobs, hauling, building from blueprints (wood, and ore for the finer kinds), fields and worship power in `game.state.power`. `src/village/town.js` works out each town's wants, mood and splendour once a second and shares them in `game.state.town`; `lives.js` gives people homes, partners, children, an evening and a night, and the errands they run unasked (water for a fire, a hand up, a welcome, a flower on a grave); `day.js` holds their hours; `streets.js` lays and wears the streets between buildings; `signs.js` draws how a town is doing on the map (thought bubbles, campfire, pennants, flags). The great things each have a module: `wonder.js` (one an island, shaped by the god, rising as it is fed; `wonder-stage`, `wonder-done { god, x, y }`), `festival.js` (a load of grain dropped on a garden: `festival`, `festival-over { stayed }`), `boats.js` (harbour traders and newcomers: `trade-boat`, `odd-thing`, `newcomers`), `trims.js` (paths, flowers, benches and lamps set down by hand); `marvels.js` draws what moves on and round them. In `KINDS`, `tab` is `trim` or `wonder` for what is not an ordinary building. `migrate()` sends a group of the rival's people over (`migrants-leave`, `migrants-arrive`). Inert until `setup()`. `src/village/needs.js` gives the other village one trouble (a dry field, a sick house, an empty store) and one merry moment (a feast, a torchlit march) at a time; the right miracle or the hand answers it for far more belief than a plain deed, `src/village/needs-draw.js` draws the scene and its sign. Events: `need-open`, `need-met`, `need-over`. |
| `creature.js` | The giant: senses the world, scores the jobs the village needs now, lets its brain (`src/creature/brain.js`) pick one, thinks, walks there and does it, then looks to the player for a word; sleeps by its temple at night; grows with good work; masters what it is praised for three times and makes up habits from praise (`src/creature/soul.js`); plays, visits its friend, mourns and hides of its own accord (`src/creature/whims.js`); its look follows the player's rule in five steps each way over minutes; `card()` tells the interface its mood, what it is doing and what it has learned; learns from strokes and slaps; follows tethers. `src/creature/care.js` holds the one rule that keeps it from harming the player's village, whatever it has learned, and the rival's unless it was sent there. Inert until `setup()`. |
| `hand.js` | The player's hand: outlines what a press would take (`target`), grab, carry, drop and throw with arcs and shadows, shows the job or store a drop leads to, takes a miracle orb straight from its card (`takeOrb(miracle, pointer)`), stroke, slap and tether the creature. |
| `miracles.js` | Orbs on the temple pedestals; rain, heal, bounty, fire, lightning and meteor cast when an orb is dropped or thrown, paid from worship power. `MIRACLE_LIST` in `src/miracles/tuning.js` names them all. What a miracle does to the world is in `effects.js` and `fire.js`; how it looks is in `show.js` and its parts, which never write to the world. A cast emits its `act` when it lands, with `awe` for what it did and who saw it; `alignment.js` answers with `belief-gain { x, y, amount, how }`. With worship at its cap `mighty` is true and the next miracle paid for is a bigger one. `src/miracles/home.js` holds what a miracle does in the right place at home (rain on a garden, lightning on a windmill), and `amends.js` remembers whose harm it was, so saving people from the player's own fire earns nothing. |
| `alignment.js` | Good or evil alignment from the player's acts, the palette LUT that follows it, and the rival village's belief, which acts there raise fast and a finer town than theirs raises slowly; each step of it sends people over, and a full meter wins the game. The same deed again soon counts for less, fear dims admiration, and a deed counts only when one of theirs is near enough to see it (`unseen { x, y }` otherwise). |
| `tales.js` | Small stories on the island (`src/tales/`): somebody with a glowing scroll shows in pictures what is wrong, and the hand, the miracles or the giant can settle it kindly, cruelly or oddly. `stories.js` holds the eight tales and every ending, `director.js` decides when one comes and pays out, `stage.js` finds open ground in the right landscape and moves the cast, `frame.js` glides the view so a scene is clear of the panels when a tale is taken up and eases it when something of that tale slides under one (never for an ending or another tale), `draw.js` draws. `save()` and `load(data)` turn everything about the tales into plain JSON and back. State in `game.state.tales` (`open`, `done`, `total`, `best`); events `tale-open`, `tale-begin`, `tale-done { id, kind, line }`. The first comes about 90 s into play, at most two are open at once, and an ignored one packs up by itself. |
| `rival.js` | The other god (`src/rival/`), a velvet glove that lives over the rival's village and visits the player's town every few minutes to tease it. `god.js` moves it and decides how it is beaten (a fast flick through it, a tug of war over what it holds, a throw, a miracle, the giant), `shield.js` has it guard its village (it flies under the orb in the player's hand and holds a dome there; a feint, patience, a mighty miracle or an empty house gets past it; until its first catch it dares only cheap ones, and each catch gives part of the worship back, `worship-back`), `answer.js` has it hit back 20 to 50 s after a big deed with a storm, a hamper or a dare (and from 25% belief every other visit is one of them), `great.js` holds its two great moves, each once an island (past 50% it steals the fire off the player's temple, and no worship comes in while `flameless`; past 76% it blows itself up and bounces on the town; `rival-great { what, how, x, y }`), `pranks.js` holds what it gets up to, `home.js` its days at home, `after.js` its bow at the win and its trip to the next island, `draw.js` draws it, `tuning.js` has the numbers. It never kills or burns, waits a while for a tale and stays away from a feast. What it wins back is small, never past the last quarter reached, and announced as `belief-lost`; a miracle it caught emits `miracle-caught` in place of `miracle-cast`. It draws from a random stream of its own. Events `rival-come`, `rival-beaten`, `rival-away`, `rival-act { x, y, what }`. |
| `voyage.js` | After the win: `feast.js` is a film of three shots, about 23 seconds (their square kneels and its roofs turn, they cross the bridge, the feast), with `camera.cut` between them and places chosen by `shots.js` so that nothing stands in front, `ship.js` has people build a ship and takes giant and settlers aboard, `crossing.js` paints the night at sea in place of the world, and `game.moveTo(n)` makes the next island as a game of its own and moves it in. While `game.state.scene` is set the panels step aside. |
| `ui.js` | Title (Continue and New when a game is kept), panels, advisors, tips and pause menu on the interface layer (`src/ui/layer.js`), a second canvas that keeps its size at every zoom and redraws only on change. The thought bubble, building ghost and advisors' arrows are drawn into the game view. |
| `audio.js` | Synthesized sound: effects for game events, the island's own sounds by what the camera sees and how close, and music written as it plays (`src/audio/themes.js`, `score.js`) that follows the hour, the alignment, the rival village and the sky of the island (`DRESS` in `themes.js`). The feast's reel keeps the crowd's 0.9 s step, the tavern has a band of its own that takes over as the view comes close, and bright effects are moved to notes the music agrees with. `game.settings.volume` and `music` set the levels, M mutes. The motion layer calls `hit()` when a drawn axe, hammer or foot lands. |

Browser boot: `src/main.js` sets up the village, or loads the saved game, and opens on the title over it. The UI emits `game-start` once when play begins (`{ continued: true }` with a saved game), and main.js then calls `creature.setup()`. Scenarios and node checks never save. Scenarios set up their own worlds; the `play` scenario runs this same bootstrap through `game.debug.installPlayBootstrap`.


## Rendering

Each frame the renderer:

1. Clears the view buffer to the background color.
2. Runs terrain passes in registration order (`renderer.addTerrainPass(fn)` returns an unregister function).
3. Calls each system's `draw(ctx)` in system order. Systems push world items into `ctx.list` or register screen overlays with `ctx.overlay(fn)`.
4. Adds every world entity whose `sprite` overlaps the view to the draw list (`spriteInView`). Entities off screen are skipped before sorting; on the island most of them are.
5. Composites the back layer of every effect.
6. Sorts the draw list by `x + y`, then `z`, then `id`, and draws it back to front.
7. Composites the front layer of every effect.
8. Runs overlays, then puts the view buffer on the canvas.

The draw context `ctx` holds `buf`, `w`, `h` (the view buffer and its size), `camX`, `camY`, `lut`, `world`, `list`, `game`, and three helpers: `ctx.blit(sprite, vx, vy, flipX, lut)`, `ctx.toView(x, y, z)` which returns view pixels, and `ctx.overlay(fn)`.

A draw list item is `{ x, y, z, id, sprite, flipX, lut }`; the sprite's anchor lands on the projected point. An item with a `draw(ctx, vx, vy)` function paints itself instead.

### Sprites and blit

A sprite is `{ w, h, ax, ay, data }`, where `data` is a `Uint8Array` of palette indices and 0 is transparent. `blit(dst, dw, dh, sprite, x, y, lut, flipX)` puts the anchor pixel `(ax, ay)` at `(x, y)` in `dst`, skips index 0, maps every other index through the LUT (a `Uint32Array(256)` of `0xAABBGGRR` colors) and clips to the buffer. `flipX` mirrors the sprite about its anchor column, so the anchor stays on the same pixel.

### Effects layer

`game.fx.spawn(fxModule, { x, y, z, ...options })` starts a pixelfx effect anchored at a world point and returns a handle with `move(x, y, z)`, `stop()` (loops fade out) and `done()`. Any other option is passed to pixelfx, for example `palette`, `seed` or the effect's own options. Effects advance only on sim ticks, through `game.fx.update(dt)` inside `game.tick`, and finished effects are dropped.

Drawing: pixelfx paints an effect into a frame with two buffers, `color` (pixels, possibly translucent) and `light` (additive glow), with the frame's top-left at a chosen origin. The layer uses one frame the size of the view whose origin is the camera position, and places each effect's origin at the projected world point. pixelfx's own `composite(frame, out, background)` blends color over the background by alpha and adds light on top; it never discards the background. The layer passes the view buffer as the background and its own bytes as the output, so effects composite in place over the world. A separate compositor was not needed.

pixelfx splits each effect into a back part (behind a character) and a front part. The renderer composites the back part before the sorted sprites and the front part after them. All effects share these two layers; an effect is not sorted between individual sprites.

Most of what miracles show is not in this layer. Clouds, rain, flames, smoke, flowers and marks on the ground are drawn by `src/miracles/show.js` straight into the view buffer or as draw-list items, so they sort with the houses and trees round them. Only the healing burst, the bolt, the explosion and the fizzle are pixelfx effects. The layer also replaces pixelfx's glow with a faster one that writes the same bytes (`src/render/glow.js`). "Performance" below has the details and how they were checked.

## Input

The input module keeps the pointer position in view pixels (`pointer.sx`, `pointer.sy`), the world point under it (`pointer.x`, `y`, `z`, and `hit`), the button mask (`buttons`: 1 left, 2 right, 4 middle), the drag in progress, and velocity over the last 100 ms in view pixels and in tiles per second. The wheel accumulates until the camera consumes it, and `keys` holds the `KeyboardEvent.code` values currently down.

It emits `pointer-down`, `pointer-up`, `drag-start` (after 3 view pixels of movement with a button held), `drag-end`, `wheel`, `key-down` and `key-up` on `game.events`. DOM listeners and the synthetic API `input.synth` (`move`, `down`, `up`, `wheel`, `keyDown`, `keyUp`, `leave`) call the same internal functions, so scenarios exercise the real code path.

## Scenarios

Opening the game with `?scenario=<name>&seed=<n>` pauses the real-time loop and runs `src/dev/scenarios/<name>.js`. The runner finds scenario files with `import.meta.glob`, so adding a scenario changes no shared file. A scenario exports a default async function that receives a helper `t` and the game:

```js
export default async function (t, game) {
  t.step(1);                  // advance 30 fixed ticks, then render
  t.input.move(10.5, 10.5, { world: true });
  t.assert(game.input.pointer.hit, 'pointer is over land');
  await t.shot('island');     // ask the harness for a screenshot
}
```

| Helper | What it does |
|---|---|
| `t.step(seconds)` | Runs `round(seconds * 30)` fixed ticks (at least one), then renders. Returns the tick count. |
| `t.shot(name)` | Renders, waits two animation frames, and asks the harness to save `<name>.png`. |
| `t.assert(cond, msg)` | Records a pass or failure. Any failure fails the run. |
| `t.log(...args)` | Adds a line to the result log. |
| `t.input.move(x, y, opts)` | Moves the pointer. View pixels by default; `{ world: true, z }` takes a world point. |
| `t.input.down(button)`, `up(button)` | Presses or releases a button (0 left, 1 middle, 2 right). |
| `t.input.wheel(dy)` | Wheel delta; negative zooms in. |
| `t.input.keyDown(code)`, `keyUp(code)`, `key(code, seconds)` | Keyboard, with `key` holding a key for that much sim time. |
| `t.input.drag(from, to, { button, seconds, world })` | Press, move one step per tick, release. |
| `t.input.toScreen(x, y, z)` | World point to view pixels. |

In scenario mode the input clock reads sim time, so pointer velocity is deterministic. Progress and results are kept on `window.__scenario` (`done`, `ok`, `asserts`, `logs`, `shots`, `error`, `view`). The live game is always available as `window.__game`.

`src/dev/test-art.js` holds the engine's own test material: a small LUT, a 9 x 14 marker sprite, a 16 x 16 test map in the island format, and a debug terrain pass that draws each tile as a flat diamond with side walls. The real palette, sprites, island and terrain come from their own modules.

## Checks

Run these from the repository root.

```bash
node scripts/check-engine.mjs
```

Node only, no browser. Checks the projection and its inverse, height-aware picking on the test map, depth order, blit (anchor, transparency, clipping, flipX, LUT), the random source against a reference mulberry32, clock step counts and the catch-up cap, the event bus, the world model and its spatial query against brute force, display size math for several window sizes and pixel ratios (including that the uncovered edge strip is under one game pixel at every zoom step), camera panning, zoom and clamping, drag events and velocity, that every system's `update` runs in node in the right order, and one full render of the test map with a sprite and an effect. Exits 1 and prints each failing check.

```bash
node scripts/browser-check.mjs --scenario smoke
```

Builds the game with Vite into `.tmp/browser-check/<pid>/`, serves it from node on a free port, joins the shared test Chrome through `connectSharedChrome()` (headed, off screen, muted), opens the scenario and waits for it to finish. Screenshots and `result.json` go to `D:/screenshots/Expedition/<folder name>/<scenario>/`; if the D: drive is missing, they go to `.tmp/screenshots/` and the script says so. Flags: `--out <dir>`, `--window <W>x<H>` (default 1920x1080, as the page size in CSS pixels at a pixel ratio of 1), `--seed <n>`, `--timeout <seconds>` (default 90). Each screenshot is decoded and checked: every game pixel must show as one solid block of scale x scale device pixels with the same color as the matching view buffer pixel (4 levels of slack per channel), and a frame with 8 or fewer colors counts as blank. The result goes into `result.json` under `pixelChecks`. It exits non-zero on a failed assert, a failed pixel check, a page error, a console error, a scenario that throws, or a timeout, and closes its page and the server every time.

The `smoke` scenario loads the test map, places four marker sprites (one mirrored) and a pixelfx campfire, checks the view size against the window and the uncovered edge strip, that every marker sprite pixel lands at its offset from the projected anchor, the projection round trip, picking on flat ground, on the plateau and behind it, a sweep of about 1,000 picks that must each be the front-most point on the surface, drag events and pointer velocity, wheel zoom about the pointer through all four steps (2, 3, 4, 6), key, middle-drag and edge panning (edge panning stops when the pointer moves to the middle or leaves the window), clamping, and saves `zoom1.png` and `zoom2.png`.

## Performance

The budget is a p95 frame time at or under 16.7 ms in the worst-case scene, measured headed on the real GPU at a pixel ratio of 1 in two windows: 1920 x 1080 (zoom 1, a 640 x 360 view) and 2880 x 1620 (the same 960 x 540 view as the camera zoomed all the way out at 1080p, with the most sprites and effect pixels on screen). Both must pass.

```bash
node scripts/perf-check.mjs
```

The check builds with Vite, serves the build from node and opens headed Chrome off screen and muted through `launchPlacedChrome()`. It first measures the display refresh rate from `requestAnimationFrame` in an empty page, then, for each window in turn, opens `?scenario=perf` (`src/dev/scenarios/perf.js`) in a page of that size. After 5 s of warm-up it records 20 s of frames. The frame time is the gap between consecutive rAF timestamps. Inside the page, a profiler that wraps the game's own entry points splits each `game.frame` into sim ticks and render phases. Numbers go to stdout and to `D:/screenshots/Expedition/<folder>/perf/<W>x<H>/perf.json`, with a screenshot taken at the end of the window in `perf/<W>x<H>/perf-check/scene.png`; `perf/perf.json` holds the display rate and each window's verdict. A run takes about 80 s. `--budget <ms>`, `--warmup <s>`, `--seconds <s>`, `--window <W>x<H>[,<W>x<H>...]`, `--out <dir>` and `--scenario <name>` change the defaults.

The scene boots like play, then builds a town round each village through the village's own placement rules (`buildTown` in `src/dev/town.js`): 600 villagers in the player's and 120 in the rival's by default, with a house for every three villagers, a field per 15 and a store per 100. The player town is 200 houses, 40 fields and 6 stores round the temple; every store holds enough wood that the stock stays above the foresters' target, enough grain that nobody goes hungry, and ore above the miners' target, so no one mines. A park with no buildings is kept round the densest wood near the camera, so the fires there stay out of reach of every house. The sim then settles for 30 s, and the camera frames the player temple, the town centre and the creature. `--town <n>` and `--rival <n>` change the town sizes (`?town=<n>&rival=<n>` on the URL). A tick hook keeps 40 house blueprints open in the player town, so about 80 builders keep hauling wood from the stores, and keeps all four miracles alive, each re-cast for free on its own period:

- Fire, every 3.5 s, on trees in view near the view centre, never on a building. A cast lights everything within the fire radius as one blaze, and a blaze catches at most `spreadBudget` (2) more entities, each jump at most `spreadReach` (1.5 tiles) edge to edge. So the scene casts only where everything the ring would light is more than 3.25 tiles from every building footprint. Each cast aims at a ring that lights 3 to 5 trees, which keeps 7 to 17 fires burning through the window. A burning tree carries the same flame effect as a burning building.
- Rain, every 8 s, on the player building farthest from the first fire, so it does not put the fires out.
- Heal, every 2.5 s, on the village centre.
- Lightning, every 2.5 s, beside the village: the spot within 14 tiles of the village centre, nearest it, that keeps the bolt off buildings, lights no fire that could reach one, and stands at least 3.2 tiles from every villager where such a spot exists (else the spot farthest from them), so none can walk into the kill radius before the bolt lands.

The check exits 1 when p95 is over budget or when the scene is no longer the worst case at the end of the window: player houses standing must be at least the count at window start minus 1, player villagers at least 80% of the start count, and each of the four miracle effects alive on every sim tick of the last 2 s. Two edited copies of the earlier 12-villager scene confirmed that this check can fail: one that aimed fire at the houses after its first cast lost 2 of 4 houses during the window, and one with lightning cast every 9 s had no live strike on 60 ticks of the last 2 s. Both exited 1 while their p95 stayed at 10.1 to 10.2 ms. The scene also asserts that both towns were built in full and that all 40 house sites are open, so a town that does not fit (a larger `--town`) fails the run instead of measuring a lighter scene.

Measured on this machine (100 Hz display, 2026-11-02), seed 1, three runs one after another. The scene is deterministic: every run cast rain 3 times, fire 6, heal 8 and lightning 8 in the window, kept every house, building and villager on every tick (a birth added one villager), and had all four effects alive on every tick.

| | Run A | Run B | Run C |
|---|---|---|---|
| Entities at window end | 2,707 | 2,707 | 2,707 |
| Frame time median / p95 / p99 / max | 10.0 / 10.1 / 10.2 / 50.1 ms | 10.0 / 10.1 / 10.2 / 20.1 ms | 10.0 / 10.1 / 20.0 / 30.0 ms |
| Frames over 16.7 ms | 13 (0.66%) | 7 (0.35%) | 60 (3.09%) |
| `game.frame` work, median / p95 | 4.0 / 15.9 ms | 3.9 / 15.8 ms | 4.3 / 18.2 ms |
| Frames that ran a sim tick: work median / p95 / max | 13.7 / 17.7 / 60.6 ms | 13.4 / 17.3 / 24.5 ms | 14.4 / 21.5 / 27.6 ms |
| Effects composite on those frames, back + front (median) | 2.3 + 7.5 ms | 2.3 + 7.4 ms | 2.4 + 7.9 ms |

Everything else in a render costs about 3 ms at 600 villagers: sort and blit 1.6 (about 800 sprites in view), terrain 0.5, systems draw 0.3, overlays 0.2. Sim ticks take about 0.5 to 0.6 ms each.

A town of 1,000 does not fit round the start village with its 67 open house sites: the village stands about 20 tiles from the south coast, and with `--town 1000 --rival 200` the scene stops at its setup asserts (47 of 67 sites open). A run before those asserts existed measured p95 10.2 ms at that size, but it had only 47 of its 67 fields and no open sites, so it was a lighter scene than its size suggests. Rain falls on the player building in view farthest from the first fire; before that rule the farthest building of all was chosen, which in the town stands off screen, and the clouds were not drawn (work p95 was 15.2 ms then).

### What a frame costs, stage by stage

Frame times in Chrome move with whatever else the machine is doing. `scripts/perf-stages.mjs` measures the work itself: it draws the same seeded frames in fresh node processes, several versions taking turns, and keeps the quickest run of each frame. It also hashes every picture, so it shows whether a change altered one.

```bash
git archive <commit> | tar -x -C .tmp/old
node scripts/perf-stages.mjs --root old=.tmp/old,now=. --groups town,storm
```

Measured 2026-12-28 with four runs a version, on a machine about 85% busy with other work: median / p95 of `game.frame` in ms. "Joined game" is commit 0da576d; "now" draws the same picture on every one of the 2,260 frames compared.

| Scene | 8eb6a71 | Joined game | Now |
|---|---|---|---|
| Opening view, 1920 x 1080 | 1.9 / 6.5 | 3.3 / 5.5 | 1.5 / 3.4 |
| 16-minute town, scale 3 | 2.2 / 7.1 | 3.9 / 7.3 | 2.3 / 5.7 |
| 16-minute town, scale 2 | 3.0 / 5.4 | 5.8 / 11.0 | 2.8 / 6.2 |
| 16-minute town, 2880 x 1620, scale 2 | 4.3 / 8.9 | 9.8 / 19.2 | 5.9 / 13.3 |
| Town in rain, fire and a meteor, scale 3 | 3.9 / 13.3 | 9.2 / 17.0 | 5.3 / 11.3 |
| The same, 2880 x 1620, scale 3 | 5.0 / 12.5 | 13.2 / 23.1 | 8.4 / 14.6 |
| 720 people, scale 2 | 12.9 / 18.8 | 16.1 / 24.2 | 6.4 / 12.9 |
| 720 people in the storm, scale 2 | 20.2 / 35.8 | 22.9 / 38.1 | 13.3 / 24.8 |

8eb6a71 has a smaller town (35 people against 59) and no meteor, so its column is a yardstick and not a like-for-like comparison.

What keeps it cheap, largest first:

- **Sprites** are drawn by their opaque runs from the second time on (`blit.js`), so a sprite's data must not change once drawn. The draw list works out each depth once, and sorts what flies over the whole world apart from the rest: one bird used to send the list to the slow sort.
- **The ground** is kept from frame to frame (`drawKept` in `src/terrain/pass.js`). A new water step repaints the pixels that move, and a pan shifts the picture and paints the strips that came into view.
- **Darkening** goes through `simd.js`.
- **Effects**: pixelfx's painter methods that blasts lean on have faster versions with the same output (`src/render/glow.js`), empty parts of a frame are skipped eight pixels at a time, and orb glows are repainted only on a tick.
- **First times**: the title warms the edges of each zoom step, the ground a zoom step out would show, the giant's walking map, the rain and flame pictures and the effects' code (`warm.js`). The sound bank is built in a worker.

`scripts/check-render.mjs` compares the WebAssembly sums and the kept ground with the plain versions; `PLANT=1` spoils a byte to show both can fail.

### Crowds (step 2)

Before step 2 the scene was the 64 x 64 island with 12 villagers. The same engine on the 192 x 192 island with the 600 + 120 towns measured p95 19.9 ms and failed the budget: `game.frame` work p95 19.8 ms, sort and blit 2.6 ms over all 2,685 entities, and sim ticks with spikes past 7 ms. Five changes, each measured on its own (`node scripts/sim-bench.mjs`, 640 x 360 view over the player town, numbers in ms; the bench did not yet keep house sites open, so no builders hauled; with the 40 sites open the village tick now measures p95 0.35 ms):

| Change | Before | After |
|---|---|---|
| Draw list holds only sprites that overlap the view (`spriteInView`, `src/render/renderer.js`) | sort + blit 1.41 over 2,659 items | 0.62 over 792 |
| The village picks sprites only near the view and only when what they are picked by changes (`src/systems/village.js`) | village draw 1.08 | 0.29 |
| Village paths search only as far as the starts asked of them, and resume for the next (`src/village/path.js`) | 1.27 per tick on average, p95 6.82 | 0.30, p95 0.39 |
| Shared typed heap and per-map step masks for the creature's paths (`src/creature/path.js`) | 2.64 per field | 0.96 (tick max 7.7 to 3.8) |
| `world.query({ kind })` walks that kind alone (`src/world/world.js`) | 0.31 per tick on average, p95 0.43 | 0.21, p95 0.37 |

None of them changes what the sim does: 2,000 random path requests on the island give the same paths and distances as the old whole-map search, the creature's fields are identical, and a 120 s replay with 480 villagers ends in the same state with the old and the new code. The terrain cache, which took 0.6 s and 20 MB to build for the whole island at load, is now painted in 128 px chunks when the view needs them (a chunk dropped from the set of at least 256 kept is painted again), about 0.5 ms each, with each chunk byte for byte what the whole build holds (`scripts/check-terrain.mjs` compares all 1,200). `scripts/check-render.mjs` renders the town at every zoom step with culling on and off and requires identical pixels.

Until the effects change below, the gate measured zoom 1 only, a 640 x 360 view. Zoomed all the way out (scale 2 at 1080p, a 960 x 540 view, measured with `--window 2880x1620`), the scene fails the budget: p95 20.0 ms with 239 frames (13.7%) over 16.7 ms, and work on sim-tick frames at median 17.7, p95 24.2 ms. The same view with no towns passes at p95 10.1 ms, but its sim-tick frames already reach p95 19.2 ms: the effects cost 3.3 + 8.3 ms at that size. The towns add about 3 ms, mostly sort and blit (0.5 to 2.9 ms for about 1,000 sprites). "Effects painting on tick frames" below brought that view within the budget, and the check now measures it too.

The effects layer (`src/render/fx.js`) was 11.5 of the 12.8 ms a frame took before it was optimized. Two changes, neither of which changes a pixel:

- **Frame cache.** Effects change only on sim ticks (30 per second) or when the camera moves, but the old layer cleared its view-sized frame and repainted every effect on every rendered frame, at 100 Hz. Each layer (back, front) now keeps its own frame and a signature of what was painted into it: camera, view size, and for each live effect its handle, time, anchor and option values. A render with the same signature composites the cached frame again without repainting. Options are compared by value, so `fire.js` setting `light` between ticks still repaints.
- **Composite.** `compositeOver()` computes the same bytes as pixelfx's `composite(frame, view.bytes, view.data)`, but it skips the pixels the frame leaves empty (no color, no light) instead of recomputing them, and it writes fully opaque effect pixels as one 32-bit store. Most of the view is empty.

Checked with a seeded random comparison (296,000 pixels, every alpha and light case, 0 differences) and a node replay of 400 frames with casts, camera pans and an option changed between ticks, rendered through the old and the new layer: the outputs differ only on the two frames where re-rendering after a cast differs in the old layer too. In the scene of that time (fire on houses first, which left every house a wreck about 10 s into the window), p95 went from 20.1 ms to 10.1 ms and the frames over 16.7 ms from 490 to 0.

That left the frames that also run a sim tick: those repaint every effect, and pixelfx painting was most of their 12 ms. Their p95 of 17.3 to 21.5 ms was over a 60 Hz frame. On this 100 Hz display, where a frame lasts 10 ms, the rAF callback that follows such a frame runs late; the check prints those callback gaps too (p95 about 21 to 22 ms then). The rAF timestamps still advanced every 10 ms except on the 7 to 60 frames per run that showed a 20 ms or longer gap, so p95 held. The next section cut that painting by more than half.

### Effects painting on tick frames

A node bench of the perf scene (the scenario loaded through Vite in node, ticked and rendered 600 times, timing each effect's paint) put the effects' time on a tick frame at 2.1 ms behind the sprites and 8.1 ms in front, close to what the browser showed. Two effects were most of it: the two to three rain clouds, 5.3 ms together, and the twelve or so burning trees, 3.3 ms. Inside the rain cloud, the cloud body took 86%: a field summed from 17 billows over 168 x 70 cells, then about 4,500 pixels shaded with up to four noise lookups each. Glows (radial light) and compositing were most of the rest; compositing a layer over the view costs about 0.5 ms whether or not it was repainted.

Three things keep them cheap (the first two draw their own pictures; the glow writes the same bytes as before):

- **Rain cloud pictures painted once** (`src/miracles/rain-cloud.js`). A full-grown cloud loops through 14 pictures at 5 a second; each costs about 1 ms the first time and is stamped from then on. Only while it gathers or comes apart are new ones made, 15 a second.
- **Flames painted once** (`src/miracles/blaze.js`). Four sizes of flame with 16 pictures each serve every fire. Fires close together on screen share one light, so a wood of thirty burning trees costs a handful of glows.
- **A faster glow** (`src/render/glow.js`, installed on pixelfx's `Painter` by `src/render/fx.js`). pixelfx's `glow()` visits every pixel of the square round its centre and drops most of them in `add()`: the corners outside the radius, the rim below `add()`'s 0.004 cut, and anything outside the frame. The replacement runs the same arithmetic in the same order on a smaller box: rows and columns clipped to the frame, and to a radius past which every pixel provably falls under the cut, with a 1 px margin. Every pixel it visits still goes through both original tests.

Byte identity of the glow, and of the two copied effects used until December 2026, was checked three ways. The node bench hashes the view after every render (1,200 renders, two per tick over 600 ticks) and gave the same hash list as the code before the change; a one-line change to the flame tips planted in the new code changed 80 of the first 400 hashes. A seeded comparison drew 20,000 random glows (radius, strength, fade, light strength, rotation, sub-pixel placement, partly outside the frame, over prefilled light) through both glow functions: 0 differences over 162 million pixels. A third ran the two copied effects against pixelfx's originals for about 9,000 frames with random seeds, placement, mirroring, rotation, fade-out, prefilled frames and up to three instances of the same age: 0 differences; the planted flame change gave 1,451.

Two other changes were measured and dropped. Compositing only each row's painted span saved about 0.09 ms per layer per render, but finding the spans cost about 0.17 ms per layer on every tick frame, and the pixels outside the spans still need their alpha checked. Filling a new cloud's first loop ahead of time, on renders that repaint nothing, cut the front layer's p95 on tick frames by about 1.5 ms, but the tick frames' total work p95 did not move and the median frame got slower, so the code was not worth keeping.

Measured on this machine (100 Hz display, 2026-11-02), seed 1, against `main` with step 2 merged, before and after alternating, three runs each, 600 villagers in the player's town and 120 in the rival's. Every run cast rain 3 times, fire 6, heal 8 and lightning 8 in the window and passed the end-of-window check. Before run 1 failed the budget (p95 20.0 ms, with a 230 ms stall in its window); before runs 2 and 3 passed.

| Runs 1 / 2 / 3 | Before | After |
|---|---|---|
| Frame time p95 | 20.0 / 10.2 / 10.1 ms | 10.1 / 10.1 / 10.1 ms |
| Frames over 16.7 ms | 122 / 11 / 6 | 0 / 0 / 0 |
| `game.frame` work, median / p95 | 4.9 / 20.8, 3.9 / 16.1, 4.0 / 16.4 ms | 4.0 / 12.0, 4.0 / 11.9, 4.0 / 11.9 ms |
| Frames that ran a sim tick: work median | 15.3 / 13.8 / 13.7 ms | 9.8 / 9.7 / 9.6 ms |
| Frames that ran a sim tick: work p95 | 24.2 / 18.4 / 18.3 ms | 13.7 / 13.7 / 13.6 ms |
| Effects on those frames, back + front (median) | 2.5 + 8.5, 2.3 + 7.6, 2.3 + 7.6 ms | 2.1 + 3.6 in each run |
| rAF callback gaps p95 | 23.9 / 22.0 / 22.1 ms | 18.0 / 18.0 / 18.1 ms |

The back layer barely moved: its largest parts are the scorched floor, smoke and glow under each flame, the heal ring and the lightning strike, all still drawn by pixelfx. Tick frames still sit near 10 ms at the median, so on this display the callback after one often runs late, while the rAF timestamps kept their 10 ms steps on every frame of the three runs (longest gap 10.3 ms).

Zoomed all the way out (`--window 2880x1620`, a 960 x 540 view), the scene went from failing the budget to passing it, so the check now measures that window as well as zoom 1:

| Zoomed out | Before (1 run) | After (3 runs) |
|---|---|---|
| Frame time p95 | 20.0 ms | 10.1 ms each |
| Frames over 16.7 ms | 117 | 10 / 5 / 8 |
| Frames that ran a sim tick: work median / p95 | 16.6 / 21.2 ms | 13.0 / 16.8, 12.7 / 16.5, 12.7 / 16.5 ms |
| Effects on those frames, back + front (median) | 3.1 + 7.8 ms | 2.9 + 3.9 to 4.1 ms |

The margin there is thin: tick frames reach p95 16.5 to 16.8 ms, so a slower CPU would cross 16.7 ms on them first. Of their 12.7 to 13.0 ms median, sort and blit of about 1,000 sprites take 2.9 ms and terrain 1.1 ms, besides the effects. Compositing each effect layer over the larger view costs about 0.9 ms per render whether it was repainted or not. Besides the span composite above, a version that records the spans inside the full composite on tick frames, and clears only the last spans, was measured at this size and dropped: its branch per pixel added about 0.4 ms per layer to every tick frame, more than the 0.15 to 0.2 ms it saved on the renders between ticks.
