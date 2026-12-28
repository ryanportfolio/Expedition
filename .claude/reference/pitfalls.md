# Pitfalls

> Accumulated project-specific gotchas. Dated entries, newest at the bottom. If this file exceeds ~200 lines, split by area (`pitfalls-<area>.md`) and update the CLAUDE.md index.

## Synthetic pointer: release under 100 ms after a move = throw (2026-11-02)

`input.synth` tests (`scripts/check-hand.mjs`, `src/dev/scenarios/*.js`): `s.up(0)` less than 100 ms (3 ticks) after the last `s.move(...)` → hand reads a throw, not a drop. Release speed = pointer velocity over last 100 ms (`VELOCITY_WINDOW_MS`, `sample()` in `src/engine/input.js`; pointer resampled every tick). Move of more than ~7 px across (~3.4 px down) inside the window → speed past `throwMin` (`releaseVelocity()`, `src/hand/tunables.js`) → `thrown`: no store/blueprint put (`releaseOne()` skips `handPut` on throws), held group flies instead of stowing.

`moveTo()` in check-hand already steps one tick, so `moveTo(q); s.up(0)` still throws. For a drop, step ~0.2 s after last move: `moveTo(q); step(0.2); s.up(0)`. Cost several retries in the bulk-hand work.

## `systems.village.validate` takes no options (2026-11-02)

`game.systems.village.validate(kind, tx, ty, owner)` (`src/systems/village.js`) drops a 5th argument. `{ setup: true }`, `{ margin }`, `{ auto }` reach only `game.systems.village.sim.validate(...)`. A check passing `{ setup: true }` to the system's validate still gets the influence rule, so "out of range" hides the reason under test. On the 64 x 64 map a rock happened to sit inside the temple influence and check-village's live-rocks test passed by luck; on 192 x 192 none did. Use `vs.sim.validate` when options matter.

## Checks and scenarios that name island tiles (2026-11-02)

Island coordinates written as numbers (`20.5, 40.5`, "the sea is 5 tiles west") broke when the island grew to 192 x 192 (`SCALE` in `src/world/island.js`). Write spots as offsets from `world.sites.*`, and find the sea, a shore or a clearing by searching the map (see the shore search in `scripts/check-hand.mjs`), never by distance from the village. Cost: 7 browser scenarios and 4 node checks to fix in step 2.

## Village layout or random-draw changes move fixed-seed checks (2026-11-02)

Any change to the start layout (`START_LAYOUT`), building kinds or what draws from `game.rng` (step 3: one store, the mine, forest spread) shifts every seeded run. Checks with one-seed thresholds then fail on dice, not on a regression: `check-creature` training counts, the `check-village` recovery sweep, `check-hand` exact store deltas (a forester or builder delivers in the same window), `check-miracles` fire on the village centre. Before changing a check, compare against `origin/main` over several seeds (reference worktree under `C:\Users\Home\CoreWise\_wt\Expedition\`, `node_modules` junctioned). Fix by isolating the test (freeze villagers with `wait`, keep a store stocked) or by aggregating over the seeds the file already uses, and say so in the handover. Cost several reruns in step 3.

## A hand-emitted `release` without `thrown` is a slow drop: permanent job (2026-11-03)

Since step 4 a villager `release` sets its job for good unless the payload says `thrown: true` or `shaken: true` (or `by: 'creature'`); landing re-runs `dropAssign` the same way. A check or scenario that emits `release` itself and moves the villager far (the check-village chaos flights, 7 tiles in 0.3-2 s) must pass `thrown`, else every flight locks a job where it lands (forester by any tree, farmer by a field) and the economy weakens: on the first version of step 4 the recovery sweep failed on seed 1008 (1 re-placed building standing, `origin/main`: 8); on the merged version it passes but chaos ends with fewer villagers (pop 20 against 34). Chaos now sets `thrown` from flight speed against `HAND.throwMin`, as the hand does. Cost one full check-village rerun and a baseline run on `origin/main`.

## New ground code → give it a colour in the debug terrain (2026-12-28)

Added ground 6 (bridge) + 7 (landmark). `debugTerrainPass` (`src/dev/test-art.js`) looks colours up by code; missing code → `undefined` → writes 0 → transparent pixels. Real game fine, but 6 scenarios failed `pixel check: N device pixels differ (max 48)`. New code: extend `TOP`, `LEFT`, `RIGHT` there, `isWalkGround` (`src/village/path.js`), and `WALK` in `scripts/check-village.mjs`. Cost: one round of tracing draw steps.

## A gentle drop lands at speed ~10: test `thrown`, not `speed` (2026-12-28)

`landed.speed` of a slow drop from the hand is about 10.4 (`sqrt(2 * HAND.gravity * HAND.carryZ)`), above any threshold that sounds "hard" (9). A listener that tells a throw from a drop by landing speed takes every gentle drop for a crash. `landed` has no `thrown`: keep it from the `release` event of the same entity (`flung` in `src/tales/director.js`). Cost: one wrong tale ending and a rerun.

## Parallel play sessions: one browser context per page (2026-12-28)

Several pages in one Playwright context are tabs of one window: only the front tab gets rAF, the others stand still and pointer checks fail at random. `browser.newContext()` per page gives each its own window, and they run side by side.

## Test throws near the view's edge pan the camera away (2026-12-28)

A scripted mouse left within 2 view px of the edge (`EDGE` in `src/engine/camera.js`) keeps panning, so the next `take` aims at something far off screen and the run never recovers. End every scripted throw or drop well inside the view. Cost: four reruns of one tale ending.

## Node runs draw placeholder sprites unless painters are registered (2026-12-28)

`import.meta.glob` in `src/art/registry.js` only works under Vite. Plain node without `registerPainters(...)` for every file in `src/art/painters/` -> each sprite = same 8 x 8 checker, only a warning says so (benches mute it). Timings came out 2x too low and "pictures match" proved nothing about real art. Register as `scripts/check-render.mjs` and `scripts/perf-stages.mjs` do. `scripts/sim-bench.mjs` still draws placeholders: use it for ticks, not render time.
