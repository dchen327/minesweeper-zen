# Minesweeper Zen — Spec (v0.1, MVP)

## 1. Goal

A calm, polished, browser-based Minesweeper where **every board can be solved by logic alone from the first click**. You never have to guess. The MVP copies the classic Windows look (like minesweeperonline.com), with themes built in from the start so zen themes can be added later.

## 2. Non-goals (MVP)

- Accounts, leaderboards, a backend
- Multiplayer
- Zen themes beyond the classic one. The theme system exists, but only the classic theme ships.
- Sound
- Question marks
- Hint button

## 3. Stack

| Concern | Choice |
|---|---|
| Build / framework | Vite + React + TypeScript (see Decision D1) |
| Styling | Plain CSS with CSS variables (theme tokens) |
| State | `useReducer` driving a pure TypeScript game engine |
| Board generation | Runs in a Web Worker so the UI never freezes |
| Tests | Vitest (engine and solver), Playwright later for end-to-end tests |
| Deploy | Vercel, as a static site |
| Persistence | `localStorage` for settings and best times |

Layout:

```
src/
  engine/        # pure TS, no React
    rng.ts         # seeded PRNG (mulberry32)
    board.ts       # types, neighbors, reveal/flood-fill, chord, win/loss
    placement.ts   # mine placement and density cap
    solver.ts      # logical solver (no guessing)
    hint.ts        # fewest numbers that prove a cell safe
    generator.ts   # no-guess board generation
    generator.worker.ts
    input.ts       # Space key and touch mapping
  ui/
    Game.tsx  Board.tsx  Cell.tsx  Header.tsx
    SettingsDialog.tsx  BestTimesDialog.tsx
  themes/
    classic.css    # CSS variables + bevel styles
  presets.ts  storage.ts
  App.tsx main.tsx
```

## 4. Gameplay rules

### 4.1 Board config

- MVP sizes, matching minesweeperonline: Beginner 9×9 with 10 mines, Intermediate 16×16 with 40, Expert 30×16 with 99.
- Custom width, height, and mine count are out of the MVP. The generator still accepts other sizes, but the UI only offers these three.

### 4.2 Interactions (classic)

| Input | Action |
|---|---|
| Left click on a hidden cell | Reveal it |
| Right click on a hidden cell | Toggle Flag ↔ Hidden. There are no question marks. |
| **Space** while hovering a hidden cell | Toggle its flag |
| **Space** while hovering a revealed number | **Chord**: if the number of flagged neighbors equals the number, reveal all unflagged neighbors. Otherwise do nothing. |
| Left click on a revealed number | Chord (same rule as Space) |
| Left + right click together, or middle click, on a revealed number | Chord |
| Tap a hidden cell | Reveal it. A tap on a flag does nothing. |
| Long-press a hidden cell | Toggle its flag. Before the first click this does nothing, and releasing still counts as a tap. |
| Tap a revealed number | Chord |
| Press and hold | Show the pressed-down state on the cell, or on all its hidden neighbors while chording (classic feel). The smiley shows 😮 while held. |
| Smiley / `F2` | New game |

The keyboard actions act on the cell under the mouse pointer, so the app tracks which cell is hovered. Key repeat from holding Space down is ignored. Space must not scroll the page.

Chording with a wrong flag reveals a mine and loses the game, as in the classic game.

Right-click, Space, and a long-press do nothing before the first click, because the mines do not exist yet. A finger that slides more than a few pixels cancels the tap and scrolls the board instead. The long-press waits about half a second, then flags while the finger is still down. A touch does not also fire the mouse handler.

### 4.3 State machine

`ready → (first click) → generating → playing → won | lost`

- **ready**: no mines exist yet. The timer reads 000.
- **First click**: we generate the board *around* the clicked cell (section 5). The timer starts when that first cell is revealed.
- **lost**: ask first. The clock keeps running while the question is open. Undo takes the losing move back, so it costs the time it took, and the game can still be ranked. Show board reveals all mines and ends the leaderboard attempt, even if the loss is then undone. The mine that was clicked gets a red background, and wrong flags show a crossed-out mine.
- **won**: every safe cell is revealed. Auto-flag the remaining mines, the smiley shows 😎, and the time is saved as a best time if it beats the previous one. A game undone after Show board saves no time.

### 4.4 Header

Mine counter (`mines − flags`, can go negative) • smiley • timer (seconds, capped at 999). Both use the classic red 7-segment style.

## 5. No-guess generation

### 5.1 Guarantee

> For a board generated from first click `c`, a deterministic **logical solver** that sees only what a player sees (revealed numbers and the total mine count) can reveal every safe cell without ever making a guess.

Because the solver only looks at information the player has, any board the solver can finish is one a human can finish by logic alone.

### 5.2 First click

- The first-clicked cell and its 8 neighbors are kept mine-free, so the first click always opens a "0" and flood-fills an opening. Without this, almost no board would be solvable.

### 5.3 Solver (`solver.ts`)

The solver works on a *knowledge state*: which cells are revealed, which are known mines, and which are unknown. It applies rules in order of cost and repeats until it either reaches a fixed point or wins:

1. **Single-cell rules.** For a revealed number `n` with `F` known-mine neighbors and `U` unknown neighbors:
   - If `F = n`, all `U` neighbors are safe.
   - If `F + |U| = n`, all `U` neighbors are mines.
2. **Subset / pair rules.** Each number gives a constraint: `(set S of unknown cells, k mines among them)`. For two constraints A and B where `S_A ⊆ S_B`:
   - `S_B \ S_A` contains exactly `k_B − k_A` mines.
   - That leftover set is then fully safe or fully mined whenever the single-cell rule logic above applies to it.
3. **Frontier enumeration.** The *frontier* is the set of unknown cells next to a revealed number. Split it into connected components and, within each component, enumerate every mine placement that satisfies all its constraints (backtracking, capped at about 24 cells per component).
   - A cell that is a mine in every valid placement is a mine.
   - A cell that is safe in every valid placement is safe.
4. **Global mine count.** Combine the per-component placement counts with the remaining mine total and the number of unknown cells off the frontier ("interior" cells). This settles endgames such as "all remaining mines are already accounted for, so every interior cell is safe."

When the solver proves a cell safe, it reveals it using the **true** board (flood-fill included), which mirrors what a player would see after clicking it. If the solver stops making progress before the board is finished, the board needs a guess.

### 5.4 Generator (`generator.ts`)

```
generate(w, h, mines, firstClick, seed):
  loop attempts:
    place mines uniformly at random, excluding the 3×3 area around firstClick
    if solve(board, firstClick) clears the board → return board
    else perturb (5.5) or retry with a new random layout
  fall back after the time budget runs out (5.6)
```

### 5.5 Perturbation (phase 2, optional)

Pure rejection sampling (throw away a failed board and start over) is simple but gets slow on dense boards. A better approach, used by Simon Tatham's Mines, takes the board where the solver got stuck and *repairs* it:

- Move a few mines from the stuck frontier into the interior, or the reverse.
- Re-run the solver from the point where it stopped.

This usually finds a solvable board within a few tries. We will build it only if measurements show rejection sampling is too slow (target below).

### 5.6 Performance budget

- The page looks for a board itself for up to 100 ms, which is nearly always enough. After that generation runs in Web Workers and shows a subtle "arranging…" state on the board.
- Target: under 200 ms at p95 for Expert, under 1 s for the densest allowed custom board.
- Hard limit of 3 s. If no board is found in that time, retry with a fresh seed. If that also fails, show "couldn't find a no-guess board — lower density?" and offer to start a normal game.

### 5.7 Determinism

- Use a seeded PRNG. A game is fully defined by `(w, h, mines, firstClick, seed)`. This makes tests reproducible and makes "share this board" URLs possible later.

## 6. Theming

- Every visual value comes from CSS variables under `[data-theme="classic"]`: colors, bevel colors, cell size, number colors, fonts.
- Classic theme:
  - Gray `#c0c0c0` background.
  - 3D bevel made of a white top-left border and a `#808080` bottom-right border; revealed cells are flat.
  - Classic number colors: 1 blue, 2 green, 3 red, 4 navy, 5 maroon, 6 teal, 7 black, 8 gray.
  - Pixel-crisp mine and flag icons as inline SVG.
- Zoom: phones pinch. Desktops pinch a trackpad, hold Ctrl and scroll, or use − / + in settings, shown as a percentage of the 28 px cell (16–112 px). On desktop the header shrinks with a small board but never grows past its normal size, and zoom stops where the whole game fills the window. Fit, on desktop only, keeps it at that size as the window and the level change, until the player zooms by hand. On phones a board larger than the screen scrolls inside the panel.
- Themes: Light mode with six themes or Dark mode with five, and the choice for each mode is remembered. Opened cells are always darker than unopened ones.
- In Training, pressing hint again explains it a step at a time. Two numbers are explained directly: the tiles they share hold enough mines to fill one of them, so its other tiles are safe. Longer proofs suppose a tile is a mine and follow the numbers until one breaks. Normal games only highlight the numbers.
- Training is Off or one of four kinds. Mixed, the default when switched on, deals a no-guess board from its first opening, mostly unsolved and picked for many hard steps. Endgame deals only the end of a board. Tangles stops only at decisions that take three or more numbers, and Counting only at those that take the mine counter; both deal a board played up to the first one.
- Training on a phone held upright deals 11 x 17 boards at either level, so the whole board is in view.
- In Training, numbers with nothing left to decide fade. With Autocomplete on, as it is by default, the cells that single numbers settle are played after each move. Tangles and Counting also play every other kind of decision. Normal games never do either.
- In Training with Marks (?) on, a flag waits 0.6 s before it counts, so it can be cycled to a question mark.
- Pressing the face, picking a level or switching Training during a game asks before starting a new one. F2 does not ask.

## 7. Rendering

- The board is a CSS grid of DOM cells, with `React.memo` on each cell so only changed cells re-render. That's fine up to 50×50 (2,500 cells).
- Disable the browser context menu, the long-press callout, and double-tap zoom on the board. Track the hovered cell for Space-key actions. Touch is handled with non-passive listeners so a tap does not also synthesize a click.

## 8. Testing (spec-driven)

Each section of this spec gets matching tests in Vitest:

- **board**: neighbor counts, flood-fill, chord (including chording with a wrong flag, which loses, and doing nothing when the flag count doesn't match the number), flag toggling, win and loss detection.
- **input mapping**: Space flags a hovered hidden cell, Space chords a hovered number, Space is ignored on key repeat and on blank revealed cells. A tap reveals a hidden cell, a long-press flags it, a tap on a flag does nothing, and a tap on a number chords.
- **solver**: hand-written fixtures for each rule, such as the 1-2-1 and 1-2-2-1 patterns, a subset deduction, and a mine-count endgame. Plus a known 50/50 board, which the solver must report as **unsolvable**.
- **generator**, property tests over many seeds and every preset:
  - The first click is a 0.
  - The mine count is exact.
  - `solve()` clears the board.
  - Generation is deterministic for a given seed.
- **perf**: benchmark generation times against the budget in 5.6.

## 9. Milestones

1. **M1 Engine**: rng, board, reveal/flood/chord, with tests.
2. **M2 Solver + generator**: rules 1–4, rejection sampling, worker, with tests and benchmark.
3. **M3 Classic UI**: board, header, the three presets, mouse, touch, and keyboard (Space) input.
4. **M4 Polish + deploy**: best times, settings persistence, zoom, Vercel.
5. **Later**: perturbation, zen themes (soft palettes, gentle animations, ambient sound), share-board URLs, stats.

## 10. Open decisions

- **D1 Framework**: ✅ Vite + React + TS.
- **D2 Solver strength**: ✅ Full solver, rules 1–4.
- **D3 Question marks**: ✅ None.
- **D4 First click**: ✅ Always opens a blank area (a 0).
- **D5 Mobile controls**: ✅ Tap reveals, long-press flags, tap on a number chords. Cells stay big enough to tap, and the board scrolls.
- **D6 Max custom size**: ✅ 50×50.
