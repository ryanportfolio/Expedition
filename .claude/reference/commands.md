# Commands

> Build / dev / test / deploy commands for this project.

Run everything from the repo root. Node 24.

| Command | What it does |
|---|---|
| `npm ci` | Install from the lockfile. In a worktree whose `node_modules` links to the main checkout, never run it (or `npm install`): it writes into the shared install. |
| `npm run dev` | Vite dev server. The game opens on the title screen. |
| `npm run build` | Static build into `dist/` (`vite build`, relative base `./`). |
| `npm run preview` | Serve `dist/` locally (`vite preview`). |
| `npm run check` | `scripts/run-checks.mjs`: every `scripts/check-*.mjs` in name order, one at a time, then a PASS/FAIL summary. Exit 1 if any fails. New checks are picked up by file name. |
| `npm run check:browser` | `scripts/run-browser-checks.mjs`: every `src/dev/scenarios/*.js` through `scripts/browser-check.mjs`, one at a time, then a summary. `-- --only a,b` runs just those. Exit 1 if any fails, 2 on a bad argument. |
| `npm run check:ip` | `scripts/check-ip.mjs`: name gate for the spec's banned names. Case-sensitive whole words over the whole repo (minus `node_modules`, `.tmp`, `.git`, `dist`, `build`, `.playwright-mcp`, `.claude/worktrees`, symlinks and binary files; UTF-16 files with a byte order mark are decoded), case-insensitive over `src`, `scripts`, `docs`, `index.html`, `README.md`. Prints `path:line`, exit 1 on any hit. `--extra <path>` adds a file or folder (used to prove it fails on a planted file under `.tmp/`). |

Single checks:

- `node scripts/check-<area>.mjs`: one node check (engine, art, island, brain, terrain, village, village-lives, town, creature, creature-art, hand, miracles, alignment, ui, audio, ip).
- `node scripts/render-audio.mjs [--only music-day,effects] [--out <dir>] [--port n]`: every music mood, island scene and effect to WAV + spectrogram PNG, prints loudness, peak, clipping. Silent (offline render). Default out `D:/CoreWise/_artifacts/Expedition/happy-loop-audio/`.
- `node scripts/check-needs.mjs`: every trouble and merry moment of the other village (`src/village/needs.js`): place, right and wrong answer, worth, settling, saves. About 10 s.
- `node scripts/check-rival.mjs`: the other god's visits and every way to answer them, and what kind and cruel deeds are worth. About 30 s.
- `node scripts/check-save.mjs`: a reloaded game against the one that kept running, feast and voyage included. `node scripts/check-isles.mjs [--only 2,7]`: thirteen islands after home over worker threads, about 10 s.
- `node scripts/browser-check.mjs --scenario <name> [--out <dir>] [--window WxH] [--seed n] [--timeout s]`: one scenario in the shared test Chrome (headed, off screen, muted). Screenshots and `result.json` go to `D:/screenshots/Expedition/<folder name>/<scenario>/`. Builds into `.tmp/browser-check/<pid>/`, serves on a free port, closes its page and the server itself.
- `node scripts/perf-check.mjs [--town n] [--rival n] [--window WxH[,WxH...]]`: frame time in the worst-case scene (`src/dev/scenarios/perf.js`), headed Chrome, about 80 s; `--town` and `--rival` set the villagers in the player and rival towns (default 600 and 120, `TOWN` in `src/dev/town.js`). Measures two windows by default, `1920x1080` (zoom 1, 640 x 360 view) and `2880x1620` (zoomed all the way out, 960 x 540 view); `--window 1920x1080` runs one. Results per window in `<out>/<W>x<H>/perf.json`, verdicts in `<out>/perf.json`. Exit 1 when any window is over the 16.7 ms p95 budget, or when the scene's end-of-window check or setup asserts fail.
- `node scripts/perf-stages.mjs [--root name=dir,...] [--groups first,open,town,storm,city,crowd] [--rounds n] [--frames n] [--minutes n] [--jobs n]`: node only. Cost of `game.frame` by stage, quickest run per frame, so other load on machine misleads less than wall clock. Several versions side by side + picture comparison (`frames differ` must be 0 for change that should not show). Run groups in separate processes at once, all groups in one go take minutes.
- `node scripts/sim-bench.mjs [--town n] [--rival n] [--seed n] [--settle s] [--seconds s]`: node only, a few seconds. Same towns and open house sites as the perf scene (no park, miracles or camera framing); prints sim tick time per system and render phases for a 640 x 360 view. A measuring tool: exit 0 after a run, 1 on a bad argument.
- `?scenario=<name>&seed=<n>` on the dev server URL runs a scenario by hand. `play` drives the full loop: title, setup, miracle, stroke, conversion, win.

CI (`.github/workflows/ci.yml`, job `ci`) runs `npm ci`, `npm run build`, `npm run check` and `npm run check:ip` on Node 24. Browser checks stay local: they need headed Chrome on a real GPU.
