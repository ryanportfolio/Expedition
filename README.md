# Expedition

Expedition is a god game for the browser, drawn as isometric pixel art on one island. You reach down with a divine hand to move villagers, trees and rocks, cast miracles paid for by your followers' worship, train a stone giant with strokes and slaps, and win by converting the rival village.

## Run it

You need Node 24 and npm.

```bash
npm ci
npm run dev
```

Open the address Vite prints. The game starts on the title screen; click Play or press Enter.

`npm run build` writes a static build to `dist/`, and `npm run preview` serves that build locally.

## Playing

The aim is to win over the village across the island, by kindness, by fear, or by both. The card at the top shows how far you are, and each quarter you reach is safe.

Two advisors speak on the left. The lamb suggests something kind and the crow something cruel. Follow either or neither: nothing is locked. Click the cross to hide a line, or turn hints off in the pause menu. Rest the pointer on a card, a building or a villager to see what it is.

## Controls

- Press Esc or P, or click the pause button, for how to play and settings: sound, menu size, hints, shake and flash, and edge scrolling. Arrow keys and Enter work there too.
- Click a village marker at the side of the window, or the card at the top, to travel to the other village. Press H to go home.

- Drag with the left button to grab something and carry it. Let go while the mouse is still to drop it, or while it is moving to throw it. Dragging a tree pulls it up by the roots; a quick click leaves it standing. The outline shows what you will take, and people come before trees, so near enough is good enough.
- Hold the left button on one of your fields to gather its grain. Your store keeps grain, wood and ore: hold the button on its middle (the barn) to take grain out, on its right side (the log stack) for wood, or on its left side (the ore heap) for ore. Hold it still on a tree to draw out the tree's wood until the tree is gone, or on an ore rock (grey stone streaked with rust red) to draw out its ore. The longer you hold, the faster it comes, and the hand shows how much it carries. Keep the button down and move over more fields or trees to gather from them too.
- Drop grain, wood, ore, a tree or an ore rock on your store to add it to the stock. A store holds up to 20,000 of each; anything past that is left beside it. Drop wood or a tree on a building plan to pay in the wood it still needs; any extra is left beside it for your builders. Hold wood over a building plan to pour it in: the building rises as fast as the wood pours, but it takes half as much wood again as your builders would use.
- With the left button held, sweep across villagers or trees to pick up several at once (never rocks). Let go with the mouse still and they stay in your hand: click to put them down one at a time, or hold the button to let them out as you move. Let go while moving to throw them all. Trees let go over your store all go in at once; over a building plan, they pay in what it still needs.
- Shake the hand quickly from side to side, or press Esc, to drop everything it holds (Esc puts a picked building away first). A miracle orb shaken out is cancelled without casting, and its pedestal gets a new orb a few seconds after it was taken. Letting go of an orb over a panel cancels it the same way.
- A small stone thrown at water skips. A rock set down on another stays on top.
- Move back and forth over the creature with the left button held to stroke it.
- Right-click the creature to slap it. It stops what it is doing.
- Click the creature, then right-click the ground to send it there; it helps round that spot for a while. On its own it waters fields, carries wood and ore and puts out fires, and it never harms your village. It leaves the rival village alone unless you send it there, where it may smash buildings and hurt people. Esc cancels the selection when the hand is empty.
- Take a miracle orb (rain, fire, heal or lightning) from its pedestal at your temple and drop or throw it to cast that miracle. Each cast costs worship power, and a new game starts with enough for a first rain, fire or heal.
- Press a number key from 1 to 3, or click a picture on the Build card, to pick a building, then click the ground to place it. Right-click or Esc cancels.
- Scroll the mouse wheel to zoom. Pan with WASD, the arrow keys, by dragging the land with the right or middle button, or by moving the mouse to the edge of the window, also while the hand carries something. Double-click empty ground to travel there.
- Press M to mute or unmute the sound.
- Press the backquote key (`) to show or hide the debug panel with the creature's needs and what it has learned. Page Up and Page Down scroll it.

## Check it

```bash
npm run check
```

Runs every node check in `scripts/check-*.mjs`, one after another, and prints a pass or fail line for each. It exits with an error if any check fails.

```bash
npm run check:browser
```

Runs every scenario in `src/dev/scenarios/` in a real Chrome window, one at a time. The window opens off screen and muted. Screenshots and a `result.json` for each scenario go to `D:/screenshots/Expedition/<folder name>/<scenario>/`. Add `-- --only smoke,play` to run some of them. These checks need a desktop with a GPU, so CI does not run them.

```bash
npm run check:ip
```

Fails if a name from another company's game appears in the name or text of a file in the repository. It scans every text file, including UTF-16 files with a byte order mark, and skips binary files, symlinks, and the `.git`, `.tmp`, `dist`, `build`, `node_modules`, `.playwright-mcp` and `.claude/worktrees` folders. Game content (`src`, `scripts`, `docs`, `index.html`, this README) is also checked without regard to case. The banned names are listed in `scripts/check-ip.mjs`.

## Credits

Effects such as fire, rain and magic use [pixelfx](https://github.com/patch-gg/pixelfx) by patch-gg, under the MIT license.
