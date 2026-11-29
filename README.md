# KenKen

A fast, offline-capable KenKen for phones and desktop. Unlimited puzzles from 4×4 to 9×9 at
three difficulty levels, with notes, auto-candidates, error highlighting and explained hints.
No build step and no dependencies at runtime: plain HTML, CSS and JavaScript.

## How to play

Fill the grid so every row and column contains each number from 1 to N exactly once. The grid is
divided into heavy-outlined **cages**; each cage shows a target and an operation in its top-left
corner (`12×`, `5+`, `3−`, `2÷`) and the numbers in the cage must combine to give that target.
A single-cell cage just shows its number. Numbers may repeat inside a cage as long as they are
not in the same row or column. `−` and `÷` cages always have exactly two cells.

## Features

- **4×4 to 9×9** (settings menu, default 6×6) and **Easy / Medium / Hard**. Tapping a level
  starts a new puzzle. There is no daily cap. Every puzzle has exactly one solution and can be
  solved by logic alone (no guessing).
  - Easy: singles and cage arithmetic. Medium: adds cages that pin a number to one row or
    column, and pairs. Hard: needs triples or X-Wing. (On 4×4 there is no harder technique to
    require, so Hard there means "the hardest available".)
- **Cages:** clues turn red and are struck through when a cage is full but its numbers do not
  make the target. Optionally highlight the selected cage.
- **Notes:** manual pencil marks (tap the selected square again to switch notes mode on or
  off, like the Notes button), **Auto** (fill every candidate that fits its row, column and
  cage), **Trim** (remove stale notes, in the settings menu) and **auto-clean** (placing a digit
  clears it from the notes in its row and column).
- **Hints (`?`):** the first tap explains the next step and highlights the cells involved
  (yellow = the pattern, red = candidates to remove); the second tap applies it. If you make
  the move yourself, the same hint is not offered again. A hint is counted once, when it is
  shown; applying it (or making the move yourself) costs nothing more. Hints name the rule, for example
  "the 12× cage can only be 3×4 or 2×6".
- **Seeds:** every puzzle has a short code like `M6-7K3F2Q` (difficulty, size, six characters).
  The same seed gives the same puzzle on every device. Copy it, share a link, or load a friend's
  from the settings menu. A link like `?seed=M6-7K3F2Q` opens that exact puzzle.
- **Picks up where you left off:** the game in progress (numbers, notes, mistakes, hints,
  timer and recent undo history) is saved in `localStorage` as you play, so closing the app or
  the browser killing the tab loses nothing. Only your moves are stored; the puzzle is rebuilt
  from its seed. A finished game is not restored. Opening a link to a different seed replaces
  the saved game.
- **Errors** are highlighted and counted. **Undo / redo** show what changed.
- **Settings (gear):** grid size, light / dark / auto theme, error display, auto-clean,
  highlights. Preferences are saved in `localStorage`.
- **Portrait only:** the app asks for portrait, pins its layout to the screen so a rotation
  can never leave it shifted, and covers the screen with a "turn your phone upright" note if a
  phone is held sideways.
- **Installable:** works as a home-screen app on iOS and Android and runs offline.

## Project layout

```
index.html              page markup + PWA tags
css/styles.css          all styles (CSS variables, light/dark themes)
js/solver.js            geometry, seeds, cage generator, logic solver / difficulty grader (no DOM)
js/game.js              game state, rendering, input, notes tools, size/difficulty choosers
js/hints.js             hint engine (picks the simplest step from the solver's techniques)
js/history.js           undo / redo and the "what changed" flash
js/ui.js                keyboard, pause, settings menu, theme, saved preferences, seeds
js/save.js              saves the game in progress and restores it on the next visit
js/main.js              starts the first game (loaded last)
sw.js, manifest.webmanifest, icons/    offline support and installability
tests/                  Playwright tests (logic, gameplay, layout, seeds, PWA)
```

The scripts are classic (non-module) scripts that share globals, and load in the order
listed in `index.html`. Tests rely on these globals (`S`, `N`, `CAGES`, `sel`, `HX`, `start`,
`generate`...).

## How puzzles are made

1. Build a random Latin square (the solution) and carve it into cages of 1 to 4 connected cells,
   giving each cage an operation and target from the solution.
2. Run the human-style solver on the empty grid. If it gets stuck, split a stuck cell off into
   its own cage and try again. A puzzle that a logic solver can finish is guaranteed to have
   one solution.
3. For Medium and Hard, keep generating (a fixed number of attempts, never the clock) and keep
   the puzzle that needs the most of the requested technique level.

All randomness comes from a PRNG seeded by the seed text, so a seed always rebuilds the same
puzzle.

## Run locally

```bash
npm install
npm start            # http://localhost:4173
```

## Tests

```bash
npx playwright install chromium   # first time only
npm test
```

The suite runs on desktop plus Pixel 7, iPhone 13 and a short 360x560 Android screen
(Chromium emulation). Set `CHROMIUM_PATH` to use an already-installed Chromium.
Generation/solver tests run once (desktop only) since they are pure logic.

Formatting uses Prettier: `npm run format` / `npm run format:check`.

## Deploy to GitHub Pages

1. Create a repository and push this folder to `main`.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` runs the tests and publishes the site at
   `https://<user>.github.io/<repo>/`. All paths are relative, so a project subpath works.

## Add to Home Screen

- **iPhone (Chrome or Safari):** Share → **Add to Home Screen**. It opens full-screen using
  `apple-touch-icon` and the manifest.
- **Android (Chrome):** menu → **Install app** / **Add to Home screen**.

## Caching

Every deploy is cache-busted automatically: `scripts/stamp.js` (run by the workflow) adds
`?v=<commit hash>` to all CSS/JS links and puts the hash in the service worker's cache
name. The service worker is network-first (always revalidates), so it only serves cached
files when you are offline. The tiny line at the bottom of the page is the commit time
and hash of what you are running (`dev build` when run locally).
