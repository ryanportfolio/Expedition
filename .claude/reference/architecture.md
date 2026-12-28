# Architecture

> System flow, auth strategy, state management, cross-cutting structure. Keep it terse: pointers into code, not essays.

Engine doc: `docs/architecture.md`; quoted names below are its section headings. Commands: `commands.md`. No auth: static browser game.

```mermaid
flowchart LR
  html[index.html] --> main[src/main.js] --> game[createGame in src/game.js]
  game --> tick[fixed 1/30 s tick] --> systems["systems in SYSTEM_ORDER: terrain, village, creature, hand, miracles, alignment, tales, ui, audio"]
  game --> frame[frame] --> renderer[src/render/renderer.js] --> canvas[canvas]
  systems -. "draw(ctx)" .-> renderer
  pngs["art-src/hand/*.png"] --> bake[scripts/bake-hand.mjs] --> data[src/art/painters/hand-data.js]
  data --> painter[src/art/painters/hand.js] --> registry[src/art/registry.js] --> renderer
```

## System flow (doc: "The game object", "Systems", "Game systems")
- Entry chain: `index.html` → `src/main.js` → `createGame` in `src/game.js`.
- System order: `SYSTEM_ORDER` in `src/game.js`.
- System entry modules: `<name>.js` in `src/systems/`; internals in `src/<name>/` (e.g. `src/village/sim.js`).

## Rendering (doc: "Rendering", "Display", "Coordinates")
- Renderer (frame order): `src/render/renderer.js`
- Draw list: `src/render/drawlist.js`; blit: `src/render/blit.js`
- Display (pixel scale, view size): `src/engine/display.js`
- Iso math (projection, picking): `src/world/iso.js`
- Sprite registry: `src/art/registry.js`
- Palette: `src/art/palette.js`; LUT: `src/art/lut.js`
- Effects layer: `src/render/fx.js`; its faster pixelfx glow: `src/render/glow.js`
- Miracle visuals: `src/miracles/show.js` + parts (`ground`, `sky`, `blaze`, `motes`, `sprouts`), drawn only, own hash not `game.rng`; pictures baked once (`rain-cloud.js`, flames in `blaze.js`). People reacting: `src/village/react.js`, part of the sim (`v.react`)

## Motion (visual only)
- `src/motion/motion.js`: `game.motion`, on only after `game.start()`; scenarios and node checks render exact sim positions unless they call `game.motion.enable()`. Never moves an entity or draws from `game.rng`.
- Drawn position of anything: `game.motion.at(e)` (picking follows it through `world.drawnAt`). New draw code for a moving entity uses it, not `e.x`.
- Villager poses on screen: `villagerLook`; giant: `src/creature/look.js`; sprite bends: `src/motion/sprite-fx.js`.
- Check: `src/dev/scenarios/motion.js` (also proves the sim is the same with the layer on or off).

## Light and scenery (visual only)
- `src/render/light.js`: shadows, lamplight (both kept as pixel runs between frames), vignette. Hours: `KEYS` in `src/render/daylight.js`; clock comes from the village (`sim.dayTime()`); `game.motion.setDayTime(s)` shifts the sky alone.
- World draws use `ctx.lut` (tinted by the hour); overlays (hand, UI) get the untinted one. An item with its own LUT goes through `ctx.tint(lut)`.
- Paint windows and lamp flames with ramp `glass`: it lights up at night.
- A draw-list item that stands for an entity names it in `copyOf` (`src` is taken: a tree's map record).
- Props: `src/scenery/scenery.js`, art in `src/art/painters/props.js`. Check: `src/dev/scenarios/daylight.js`.

## Interface
- Layer: `src/ui/layer.js`, second canvas `#ui` over game view, own integer scale (`layerScale`), redrawn only when key from `model()` in `src/systems/ui.js` changes. New shown value → must be in that key.
- Look: `src/ui/theme.js` (colours, mixed-case font, icons); rects: `src/ui/layout.js`; panels: `src/ui/panels.js`; title, pause, win: `src/ui/screens.js`.
- Pointer in layer px: `ui.layer.fromView`; scenario aims at layer rect with `ui.toView`.
- World-anchored UI (bubble, ghost, arrows): game view buffer, `paintWorld` in `src/systems/ui.js`.
- Advisors: lines `src/guide/advice.js`, choice `src/guide/guide.js`. Settings: `src/settings.js`. Pause: `game.paused`.
- Check: `scripts/check-ui.mjs`, `scripts/check-guide.mjs`, `src/dev/scenarios/ui.js`.

## State (doc: "The game object")
- Game object: `createGame` in `src/game.js`.
- `game.state`: not built by `createGame`; search `game.state ??=` for where it is created.
- World model: `src/world/world.js`
- Events bus: `src/engine/events.js`
- Creature brain: `src/creature/brain.js`
- Dev hooks (`window.__game`): `src/dev/hooks.js`

## Villager jobs (`src/village/sim.js`)
- `assign()` deals jobs in tiers every `assignInterval`; a villager with `byHand` keeps its job and fills that tier's slot.
- Hand drops: `release` / `landed` events → `dropAssign()`; `thrown`, `shaken` or `by: 'creature'` puts the id in `keepJob` (no job set). Only player villagers get `byHand`.
- People's own lives: `src/village/lives.js`. Order in `think()`: `v.task` (errand) → move house → plan → hour (`partOfDay`, `duty`) → job. Idle people and those whose job has nothing to do → `spare()`. Children: `v.job === 'child'`, no job dealt.
- `v.inside` (home id): no sprite, `grabbable` false. Code that looks for people near something skips them.
- Clock: `sim.day` 0..1, opens at 0.86; `sim.setDay(p)` moves people and sky, `motion.setDayTime(s)` the sky alone. Fixed-seed check whose window reaches ~70 s of sim runs into evening → `setDay(0.5)` first.
- No plan from the player for beds, food or store for `patience` s → people build one plain building themselves (`fend()` in `sim.js`, `b.self`). Check that counts buildings: `VILLAGE.patience = Infinity`.
- `placeGone()` clears `byHand` when the job's place is gone; glow (`JOB_GLOW`, `src/art/painters/villagers.js`) follows `byHand` in the village draw key.

```mermaid
stateDiagram-v2
  auto: automatic (byHand false)
  hand: set by hand (byHand true, glows)
  auto --> hand: slow drop by a workplace (player villager)
  hand --> hand: slow drop by another workplace
  hand --> auto: shake
  hand --> auto: place gone (placeGone)
  hand --> [*]: death
  auto --> auto: throw or creature drop
  hand --> hand: throw or creature drop
```

## Checks
`commands.md`; doc section "Checks".
