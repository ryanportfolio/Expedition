# Claude Code Guidelines

> Kernel rules. Read first. Cross-cutting only. Topical detail lives in `.claude/reference/`.

## What this project is

Expedition is an original god game for the browser, set on one isometric pixel-art island. The player's divine hand carries villagers, trees and rocks, casts miracles paid for with worship, trains a stone creature with strokes and slaps, and wins by converting the rival village. It is an early concept: no game rule is fixed, so change any rule or number where that makes the game better, even where a doc says otherwise (user decision, 2026-12-27). The creature is purely helpful: it never harms the player's own people, buildings or stock. Plain JavaScript ES modules on Vite, shipped as a static build; `pixelfx` is the only runtime dependency.

Won't compromise on:

- Original work: no names, art or text from another company's game. `npm run check:ip` gates the names and stays clean.
- Sprites are palette-index data, recoloured by a LUT that blends along the good-evil alignment. Most are drawn in code; the hand is baked offline from source PNGs in `art-src/hand/` by `scripts/bake-hand.mjs`. Sound is synthesized with WebAudio. The game loads no image or audio files at run time.
- Pixel-exact output: every game pixel lands on screen as one solid block of scale x scale device pixels, and the interface layer does the same at its own scale (the browser checks test both).
- Deterministic sim: seeded RNG and a fixed 1/30 s tick, so a scenario with the same seed replays the same way.
- Frame budget: p95 frame time at or under 16.7 ms in the worst-case scene (`node scripts/perf-check.mjs`).

## Default prose mode: caveman

Session replies use the `caveman` style. If its rules are not already in your context as the output style, invoke the `caveman` skill before your first reply. Applies to every session.

- Code, commits, PRs, file contents, symbols, API names, error strings stay normal, never abbreviated.

## Always-on cleanup

Caveman covers chat replies and files that only agents read: skill bodies and their references, `.claude/reference/` entries, and subagent or Codex briefs. Write those in caveman style, but keep safety, authorization and gating lines ("never", "only when", "unless the user asks") as full sentences with every qualifier. Anything written for a human reader (docs, READMEs, UI copy, emails, commit messages, PR text) uses the `writing` skill in normal prose. Preserve facts, caveats, exact quotations, code and identifiers. No jargon, in chat or in files: say what a thing does in plain words instead of coining labels, internal codes or shorthand the reader hasn't seen. If a new term is unavoidable, define it the first time.

## CRITICAL: Verification

This machine (Windows desktop with a GPU) can run every check once `node_modules` is installed. Commands and flags: `.claude/reference/commands.md`.

- Authoritative signals: `npm run check` for game logic, art data and names (node only; it includes `check-ip.mjs`); `npm run check:browser` for anything drawn or interactive, plus looking at its screenshots in `D:/screenshots/Expedition/<worktree folder>/<scenario>/` (or the `.tmp/screenshots/` fallback the check prints); `node scripts/perf-check.mjs` for frame time.
- CI (GitHub Actions, Linux): job `ci` runs `npm run build`, `npm run check` and `npm run check:ip`; job `firmware` runs the Codex skills sync check. Neither renders anything, so a green CI says nothing about rendering, input or performance; those need the local browser and perf checks.
- The user can open a dev server you start here (`npm run dev`, localhost). `?scenario=<name>&seed=<n>` runs one scenario by hand.
- Inspect logs / run scripts / read code yourself before claiming anything works.
- Never claim visual/UI verification you didn't actually perform.
- Can't run the authoritative check → flag the risk plainly, don't claim it passes.
- Visual/UI checks: headed Chrome on the real GPU, launched through `connectSharedChrome()` (`scripts/lib/shared-browser.mjs`); a separate one through `launchPlacedChrome()` (`scripts/lib/launch-chrome.mjs`) only for the exceptions in the next rule. Never headless (no real GPU, so frame timing and compositing differ), never minimized (rAF drops to 1 fps). Pass this rule into every subagent prompt that does browser work.
- All sessions and subagents on the same Playwright major.minor version share one test Chrome: `connectSharedChrome()` (`scripts/lib/shared-browser.mjs`, needs `playwright` or `playwright-core` installed). Each parallel job uses its own `browser.newContext()` and ends with `browser.close()`, which leaves Chrome running for the others. Launch a separate one through `launchPlacedChrome()` only for frame-timing or performance measurements, heavy 3D, video export, special launch flags, a visible window, a persistent profile, or crash and memory tests. The `mcp__playwright-iso__*` tools are one browser per session, shared by the main session and all its subagents (`--isolated` only keeps the profile in memory): use them from the main session or one subagent at a time. Never the shared playwright plugin or the app's Browser pane, which hold one browser and deadlock a second user.

## Core principles

- Plan before acting. Break large refactors into atomic steps.
- Reproduce bugs before fixing them.
- Scope discipline: No unrequested refactors, features, abstractions, or extra coding. Minimum complexity for the task at hand; don't regress performance.
- Reuse before writing: code already in this repo first, then the standard library or a platform feature, then an installed dependency, and only then new code. Never add a dependency to save a few lines.
- Bug fixes: find every caller of the function before editing, then fix the root cause once in the shared code instead of patching each caller.
- When two fixes in a row fail to clear the same failure (same test, same error), stop. Write down in one sentence the assumption both fixes share and test it directly before a third attempt. Never switch to a weaker check to get a pass. If the assumption is false, start the next fix from what is true. Loop skills with their own rule for repeated failures follow theirs.
- Code you move or merge keeps its error handling and validation.
- Never make a change smaller by cutting validation at trust boundaries, error handling that prevents data loss, security, or accessibility.
- No unit tests or type tests unless the user asks.
- A test or check that would still pass if the code returned nothing proves nothing. Before trusting one you wrote or have never seen fail, run it once on a case it must reject and watch it fail: missing or empty output, or, for a check that looks for something absent (a linter, secret scan or brand gate), a planted bad case.
- Don't silence the compiler, type checker or linter to make an error or warning go away: no `@ts-ignore`, `@ts-nocheck`, `as any`, `eslint-disable`, `#[allow(...)]`, `# type: ignore` or `# noqa`, and no turning a rule or strict mode off in config. Fix the cause. A suppression is right only when the tool is wrong about this code (a false positive, or a gap in third-party types); then scope it to the smallest unit the tool allows and name the tool's mistake in its comment or `reason`.
- Solve generally. Never hard-code to pass specific tests. If a test or requirement is wrong, say so rather than work around it. Never fake success: no placeholder results, and no fallback added only to silence an error. Fallbacks the product needs (older browsers, offline, missing media) are fine.
- Scratch work → `.tmp/` (gitignored). Promote to `scripts/` if reusable; otherwise delete.
- Durable project knowledge → `.claude/reference/` via `/recall save` (committed, travels to every machine and sandbox). Standing truths only: moments (PR numbers, branch names, task status, tool-version snapshots) rot and don't get saved. `/recall` and `.claude/reference/` replace Claude Code's built-in auto memory, which stays off (`"autoMemoryEnabled": false` in `.claude/settings.json`).
- Welcome correction. Confident-sounding mistakes happen; don't defend wrong answers. Weighty recommendations get a `/why` pressure-test before they're presented (caveman skill); the user can also run `/why` on any recommendation.
- Restraint is a feature. New kernel rules, skills, and reference entries must earn their place; prefer pruning stale content over accreting. More ≠ better; complex ≠ complicated. This file loads every turn: keep cross-cutting safety and process rules here, move area-specific detail to `.claude/reference/`, and never restate what the harness already injects (skills list, environment block, tool docs). See `/optimize-context`.

## Subagents

- Run independent work in parallel: when parts don't depend on each other's results or edit the same files (research across areas, separate reviews, changes to separate modules), start their subagents in one message instead of one after another. Keep dependent or overlapping work sequential, and give parallel writers separate files or worktrees.
- Pick the subagent model by task. A model the user names overrides this list.
  - Default: omit `model`. The subagent runs on `CLAUDE_CODE_SUBAGENT_MODEL` when set, else the session model. Use it for code changes that need design decisions, debugging, reviews, verification, browser or visual checks, security work, plans, and writing for people. When unsure, use this.
  - `sonnet`: scoped work that needs some reasoning and is easy to check. Web research and digests, triage of logs or test output, edits that repeat an existing pattern across files.
  - `haiku`: mechanical work with an exact spec. File and code searches, bulk renames and reformats, summaries of long output, extraction into a fixed format, counts and inventories. Haiku does what the prompt literally says, so spell out the scope.
  - A Sonnet or Haiku result that looks incomplete or wrong gets rerun with `model` omitted, not patched by hand.

## Git: push on completion

- "Complete" = the requested change finished and verified to this environment's limits. On Complete: commit, push, and open or update the PR. Mid-task or exploratory work is NOT a commit trigger.
- Stage intentionally. Never blanket-commit unrelated changes.
- Before opening a PR, check for an existing one (`gh pr list --head <branch>`) and push to that instead. Before opening or updating one, re-check the reference entries the change may have made stale (`recall`: `memory-audit.mjs --diff`).
- Merge PRs with **squash** by default (`gh pr merge --squash`); merge-commit or rebase only when the user explicitly asks.
- Never force-push or run destructive git operations without an explicit request.
- End commit messages with the standard `Co-Authored-By:` trailer.
- PowerShell quoting trap: embedded `"` inside a here-string argument gets mangled en route to native exes (git/gh) and splits the argument. For multiline commit messages / PR bodies, write the text to a `.tmp/` file and use `git commit -F <file>` / `gh pr create --body-file <file>`, or keep the message free of double quotes.

## Codex review on every PR

Nothing merges until the PR has been through `/codex-review` and its surviving findings are fixed or explicitly waived by the user. This applies to every merge path: a manual merge, `/merge`, `gh pr merge`, and squash-merges done by agents.

- **Run it automatically.** Opening or updating a PR is itself the trigger: run `/codex-review` in the same turn, without asking and without waiting for a merge request. Naming it as a next step and stopping does not count. In merge mode the `/merge` loop replaces this trigger; don't run a separate `/codex-review` on top of it.
- Sequence: open PR → `/codex-review` on the full PR diff against the default branch → verify each finding → fix confirmed BLOCKING and SHOULD-FIX findings → push → merge. Rerun only on the user's OK, because each run bills their Codex subscription. Typing `/merge` is that OK for every PR in the rest of the session.
- If Codex is unavailable (not logged in, CLI broken), say so and stop before merging. Never substitute a self-review and call it done.
- The review result goes in the handover: source attribution, findings that survived verification, and what was fixed.

## Environment & deploy target

- Static browser game: no server code, database or secrets, and the game reads no environment variables, so no migrations. `npm run build` writes `dist/` with relative paths (`.claude/reference/deployment.md`).
- Deploy target not chosen. Never deploy, create a hosting project, link the repo to a host or connect a domain unless the user asks for it in this session, even though the Vercel and Railway CLIs are logged in.
- No new dependency, runtime or dev, without a user decision. `pixelfx` stays pinned to its commit; Playwright packages follow the latest release through Dependabot.
- In a worktree whose `node_modules` is a link (junction) to another checkout's install, never run `npm ci` or `npm install`: it writes into the shared install.

## Project reference library

Topical reference lives in `.claude/reference/`. Consult BEFORE non-trivial work in an unfamiliar area: `/recall <topic>` or read directly.

| File | Covers |
|---|---|
| `secrets.md` | Env var names + purpose |
| `architecture.md` | System flow, auth, state |
| `pitfalls.md` | Accumulated gotchas |
| `commands.md` | Build / dev / test commands |
| `tech-stack.md` | Non-default picks + why |
| `deployment.md` | Deploy target, artifacts |
| `inspiration.md` | Games the user wants Expedition to feel and look like; read before look, feel, UI or gameplay work |

New quirk bites → save it to `.claude/reference/pitfalls.md` before the task ends, without asking, when it cost a retry, a backed-out change, or a user correction and its cause is confirmed. Amend an existing entry over adding one. Other reference edits stay behind `/recall save`.

## Codex compatibility

Every skill in `.claude/skills/` has a standalone Codex version in `.agents/skills/`, registered `native` in `.agents/skill-modes.json`, or is registered `disabled` when it needs Claude-only tools. Adding or editing a skill updates its Codex version in the same change, with tools translated per `.agents/codex-tools.md`; never ship a generated adapter. For a `native` skill, once its port matches, run `node .claude/scripts/sync-codex-skills.mjs --baseline <name>` to record the reviewed Claude source; `disabled` skills skip this step. Then run `node .claude/scripts/sync-codex-skills.mjs --check`; it warns on drift or a missing registration, locally and in CI, and fails only on unreadable input. `AGENTS.md` owns Codex runtime safety.
