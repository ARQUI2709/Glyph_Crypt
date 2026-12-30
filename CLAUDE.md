# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

**Glyph Crypt** is a browser slide-maze arcade game: the player flicks a direction and the
glyph slides until it hits a wall. Every chamber is a **journey**: a climb from the entrance at
the bottom, through a chain of distinct **sections** joined by one-cell passages, up to the
**portal** at the top, dodging wall spikes, timed traps and patrolling enemies. The portal is
**always open**; the 3 big stars (one hidden in each third of the way) and the star-dots are an
optional challenge. Boards are **11 columns wide** so their full width fits a phone, and scroll
vertically under a follow-camera. Every chamber is generated so it is **escapable** (no
soft-locks) and **fully winnable with all 3 stars**. Every 5 chambers form a **zone** with its own
name and full palette; chambers are chosen on a winding **trail map**.

It began as a single self-contained HTML file and was rebuilt into a typed, tested, modular
**Vite + TypeScript** project with no runtime dependencies and no external assets (everything is
drawn on canvas or in inline SVG). The name and theming are original (the player is a neon
"glyph", not a mask) to avoid IP overlap with similarly themed games. The original prototype is
preserved as `Tomb of the mask.html`. The development plan and the owner's decisions live in
`docs/PLAN.md` (Spanish); the root `PLAN.md` is the plan of an earlier phase, kept as history.

## Commands

Uses **pnpm** (never npm). Node 20+.

- `pnpm dev` — Vite dev server with HMR, at `http://localhost:5173/Glyph_Crypt/` (the `base`
  applies here too; add `--base=/` to serve from `/`).
- `pnpm test` / `pnpm test:watch` — Vitest unit suite.
- `pnpm typecheck` — `tsc --noEmit`.
- `pnpm build` — typecheck + production build to `dist/` (base `/Glyph_Crypt/`); also emits the
  PWA service worker (`sw.js`) and `manifest.webmanifest` via `vite-plugin-pwa`.
- `pnpm preview` — serve the production build locally.
- `pnpm generate-pwa-assets` — regenerate the PWA icon set into `public/` from
  `public/icon-source.png` (config in `pwa-assets.config.ts`). Run after editing the source icon.

Append `?layout=ascent|descent|serpent|rooms` to the game's URL to preview another way of laying
out the chambers (it shares the saved progress of the normal game).

The `esbuild` and `sharp` build scripts must be allowed — handled by `pnpm-workspace.yaml`
(`allowBuilds: esbuild: true`, `sharp: true`; `sharp` powers PWA icon generation). If a fresh
`pnpm install` reports an ignored build, run `pnpm rebuild esbuild`.

## Architecture

ES modules under `src/`, in dependency order. The runtime is wired in `src/main.ts`. Three files
are called `journey.ts`, one per layer: `core/` measures progress, `render/` remembers the visited
cells, `ui/` drives the progress bar.

### `src/core` — pure, deterministic generation (no DOM)
- **`types.ts`** — tile char constants (`W` wall, `FLOOR`, `DOT`, `STAR`, `EXIT`; `SPIKE` is
  legacy/unused — spikes live in a parallel array), `Grid`, `Vec`, `LevelData`, `SpikeFace`
  (directional wall-face spike), `Hazard` (`dart | puffer | saw`), `Enemy` (`wisp | crawler`),
  `Layout` (`rooms | ascent | descent | serpent`), `CourseSection`, `GameState`, `Rng`.
- **`rng.ts`** — seeded `mulberry32` PRNG + `rint`. `chamberSeed(idx)` derives a stable seed
  per chamber, so **chamber N always generates the same layout** (reproducible, testable,
  shareable). All generation takes an injected `Rng` instead of `Math.random`.
- **`course.ts`** — the terrain of the **journey layouts** (the game's generator).
  `buildCourse(idx, layout, rng)` grows the board one section at a time (`sectionCount`: 3 in the
  first chambers, 8 from chamber 22 on; at most `COURSE_MAX_ROWS = 70` rows). A section is drawn by
  an **archetype** (hall, pillars, switchback, cloister, twin, gauntlet, stairs, pinwheel, transept,
  hourglass, and a `sanctum` below the portal; `serpent` has its own lane shapes); `from` is the
  first chamber index a shape may appear in, so new silhouettes keep turning up. Sections only meet
  at a **gate**: a single cell where every slide must stop. That makes them independent, so each
  candidate drawing (`TRIES = 160` per shape tried) is **judged on its own** by `judge` — crossable
  in ≥ 3 moves, no pockets, escapable, fully sweepable without excessive backtracking, no run over
  `MAX_RUN` — and the best one is kept; `plainPiece` is the fallback that always passes. One star
  per third goes to a **treasure**: a stop off every shortest way through. `descent` is an ascent
  upside down; `serpent` stacks board-wide lanes swept from side to side.
- **`level.ts`** — `buildLevel(idx, rng?, layout = DEFAULT_LAYOUT)` → `LevelData` (pure, seeded);
  `DEFAULT_LAYOUT = 'ascent'`. `buildJourney` populates a course: dots on every open cell, stars,
  then `placeJourneySpikes` and `placeJourneyHazards`, which deal their budget **section by
  section** with rising intensity (`dealToSection`; the first section gets none). A spike is only
  kept if the shortest way to the portal stays as short, every star stays a short detour
  (`MAX_DETOUR`) and nobody can be trapped behind it. Enemies are added last (`withEnemies`).
  **Progression**: `unlockedHazards(idx)` (dart @2, puffer @4, saw @6), `dynamicBudget(idx)`
  (cap 6), `min(3 + idx, 4 × sections)` spikes. `isWinnable(level)` searches `(stop ×
  stars-collected)` states to confirm a spike-aware run collects all 3 stars and reaches the exit:
  a runtime gate for 'rooms', and what the tests assert for journeys (which are sound by
  construction). `isSolvable` is the older spike-agnostic check. The rest of the file is the
  original **'rooms'** generator (`buildChamberOnce`, `carveExit`, `levelSize`): it re-rolls the
  whole board until every gate passes, and survives for `?layout=rooms` and its tests.
- **`maze.ts`** — `roomsMaze`: the terrain of 'rooms' (rectangular rooms + staircased corridors).
  Also home of `MAX_RUN = 9` and `longestRun`, shared by all layouts. (`generateMaze`, the old
  perfect-maze backtracker, is kept for tests.)
- **`coverage.ts`** — `slideCoverage(grid, sx, sy)`: BFS where each "move" slides until a
  wall, mirroring player movement (covered cells + distance map). `isEscapable(grid, sx, sy)`:
  is the slide-stop graph **strongly connected** (can you always slide back to start)?
- **`route.ts`** — the **clearing walk**: an explicit sequence of slides that sweeps every cell and
  ends on the exit (`cells`, `segments` per slide, `stops`, `arrivals`). It is the backbone of
  population: no spike goes on a face it stops against, and hazards are pruned so it stays crossable.
  Journeys use `buildStagedRoute`, which finishes each section before going on (`clearStage` over a
  precomputed `SlideTable`); 'rooms' uses the greedy `buildRoute`.
- **`hazards.ts`** — dynamic hazards as a parallel array on `LevelData`. `hazardCellsAt(h, t)`
  returns the **lethal cells as a pure function of a clock** `t` (the single source shared by
  collision, fairness proofs and rendering). Each kind cycles through telegraphed sub-phases where
  the **lethal window is a strict subset of the visible animation**: a **dart** fires from a wall
  launcher, flies the corridor and **bursts on the far wall** (lethal only in flight); a **puffer**
  **swells into its open 3×3 footprint** and is deadly only during the fully-inflated hold; a
  **saw** slides **wall to wall and back** and is always lethal. `dartRender`/`pufferRender`/
  `sawRender` give the renderer continuous geometry between the quantized cells. `placeHazards`
  mounts moving hazards **perpendicular to the route** (rule 3), so they sweep across the path, and
  puffers on the interior of straight runs. `pruneForRoute` then drops any hazard that threatens a
  route stop or makes a segment un-crossable, so a hazard is **never the sole blocker**.
- **`enemies.ts`** — creatures that walk the floor and turn corners. A **wisp** walks a bent path
  to its end and back; a **crawler** circles a loop hugging a wall. `enemyCellAt(e, t)` is the one
  lethal cell, pure in the clock; `enemyPoseAt` is the smooth drawn pose, which never leaves that
  cell. `unlockedEnemies` (wisp @3, crawler @8), `enemyBudget` (1 in each debut, cap 4).
  `placeEnemies` ranks random patrols by how well they guard the player's run and accepts one only
  once `solveTimed` proves the chamber still winnable from 8 different setting-off moments **and**
  `roundTrips` shows the board as open as before (no dot sealed off, no way back cut).
- **`timedsearch.ts`** — that proof: a safe-interval search over `(stop × stars × clock)` with every
  hazard and enemy moving, under the real movement rules and with **human slack** (each launch must
  be safe for a 240 ms reaction window, `REACTION_TICKS`; no wait over 4 s, `MAX_WAIT_TICKS`).
- **`journey.ts`** — `journeyMap(level)`: 0..1 progress of each cell, measured in slides, and the
  star marks for the progress bar. Only the portal reads 1.

### `src/game` — runtime
- **`state.ts`** — `Game` runtime object + `createGame` / `loadChamber` (resets `hazardClock`,
  resolves `theme`). `freshLevel(idx)` **caches the last 3 generated levels** and hands out copies
  of the grid (the only part play mutates), so a retry is instant. `setLayout` drops the cache.
- **`constants.ts`** — `MOVE_INTERVAL` (40 ms per cell); `cellSizeFor(viewW, dpr)`: the cell size
  that makes `FIT_COLS = 11` columns fill the stage, clamped to 30–42 CSS px and floored to whole
  device pixels (it depends on the device, never on the chamber: boards scroll, never shrink);
  `CAMERA_*` tuning.
- **`movement.ts`** — `tryStartMove(game, dx, dy, handlers)` / `stepSlide` / `onEnter`, acting on
  a `Game` with injected `MovementHandlers` (`onStarsChanged` / `onDie(cause)` / `onWin` /
  `onAdvance`). Mutates tiles in place. Input during a slide is ignored. Every direction is always
  tappable (rule 7): tapping into a plain wall is a no-op, but tapping into, or stopping a slide
  against, a **spiked wall face** kills. `checkHazards` kills on a lethal hazard cell or on
  touching an enemy (including trading cells with it head-on). **Reaching the exit always wins**,
  whatever the stars.
- **`loop.ts`** — `requestAnimationFrame` with a fixed-timestep movement accumulator (`dt` capped at
  50 ms); advances `game.hazardClock`, which drives traps **and** enemies, and calls `checkHazards`
  each frame (so a danger moving onto a still player connects). The world runs only while
  `playing`; after a win or a death the picture is drawn for 600 ms more so effects can settle, and
  then the last frame stays behind the overlay.

### `src/render` — canvas
- **`canvas.ts`** — `Renderer` with `resize` and `draw`: composes the frame under the camera and
  culls what is off-screen. Bottom to top: board, visited trail, portal light, dots and stars,
  ambience, player's wake, spikes, hazards, enemies, portal, player.
- **Board** — `board.ts` paints the static rock once per chamber into offscreen chunks (≤ 1536
  device px a side, lazily) and only blits them; `contour.ts` traces the floor/rock outline and the
  rock depth (pure geometry); `ornament.ts` places and draws the zone's carvings in the deep rock.
- **`layer.ts`** — offscreen canvases, sprites and `glowSprite`, the cheap stand-in for `shadowBlur`.
- **`camera.ts`** — `cameraTarget` (leads the player while sliding, leans toward the exit at rest,
  lifts the glyph clear of the death panel)
  and the frame-rate independent `cameraEase`. Pure.
- **`journey.ts`** — `VisitedCells` (which floor was walked, and when) and `walkDistance`;
  **`lit-trail.ts`** draws that floor faintly lit, one cached tile per neighbour shape.
- **`collectibles.ts`** (dots with a shimmer that travels toward the exit, gem stars; `stars.ts`
  has the polygon helper), **`portal.ts`** (vortex + light spilled along the floor),
  **`ambience.ts`** (motes + vignette).
- **Traps** — `traps.ts` dispatches to `trap-spikes.ts`, `trap-dart.ts`, `trap-puffer.ts`,
  `trap-saw.ts`; `trap-kit.ts` holds their shared tones, local frame and sprite cache. One visual
  language: thin dim marks on the floor = where danger will reach; solid white-hot shapes = lethal
  now.
- **`enemies.ts`** — wisp and crawler, plus the faint marks of their patrol on the floor.
- **Player** — `player.ts` (`PlayerFx`: squash & stretch, gaze, blinks, impact and pickup effects,
  all derived by watching `Game` between frames, so the game layer knows nothing about effects),
  `player-trail.ts` (comet wake), `player-sparks.ts` (fixed pool), `player-motion.ts` (springs and
  easing, pure), `player-palette.ts` (tones derived from the zone's neon).
- **`theme.ts`** — colour source of truth. `themeForChamber(idx)` picks one of 4 complete zone
  palettes (rock, floor, outline, carvings, player neon) per `CHAMBERS_PER_ZONE = 5` chambers,
  cycling: The Threshold, Rose Catacombs, Verdant Vault, Amber Spire. `SHARED` holds the colours
  whose meaning never changes.

### `src/input`, `src/audio`, `src/ui`, `src/storage`
- **`input/keyboard.ts`**, **`input/touch.ts`** — arrows/WASD and swipe → a move callback.
- **`audio/blip.ts`** — lazy WebAudio oscillator beeps.
- **`ui/worldmap.ts`** — the **level-select map** (the navigation hub): an SVG trail climbing from
  the foot of the crypt, lit up to the current chamber, with a gate per zone and nodes showing
  best stars and lock state. `ui/trail.ts` is its geometry (pure, tested).
- **`ui/hud.ts`** (header; `setScreen('map' | 'play')` swaps it), **`ui/journey.ts`** (in-level
  progress bar), **`ui/screens.ts`** (win and death screens, the latter with a tip per
  `DeathCause`), **`ui/overlays.ts`** (show/hide), **`ui/icons.ts`** (references the SVG sprite in
  `index.html`), **`ui/zone-theme.ts`** (applies a zone's colours to the CSS variables).
- **`ui/shortcuts.ts`** — `shortcutFor(state, code)`: Enter/Space = main action of the screen,
  R = retry after a run, Esc/M = map. On the map the arrows walk the focus along the chambers.
- **`ui/preview.ts`** — parses `?layout=`.
- **`storage/progress.ts`** — `localStorage` progress under key `glyph-crypt:progress:v1`:
  per-chamber `{ starsBest, dotsCleared, unlocked }`. `recordWin` keeps the best star count
  and unlocks the next chamber; chamber 0 is always unlocked.

## State machine

`Game.state` is `menu | map | playing | dead | win` (`menu` only exists until boot finishes). Boot
goes straight to the map (`openWorldMap` in `main.ts`). The win screen offers next chamber /
"Replay" / "Map"; the death screen "Try again" / "Map". While the win screen shows, the next
chamber is generated in the background.

## Conventions

- Tiles are single chars mutated in place on `grid` (eating a dot sets the cell to `FLOOR`).
- Coordinates are `(x, y)` = `(col, row)`; `grid` is indexed `[y][x]`. Chamber `idx` is 0-based in
  code and shown as `idx + 1`.
- Generation is deterministic per chamber index — seeded `Rng` in all core logic, never
  `Math.random`. Any extra draw on the chamber's `Rng` reshuffles every layout after it, so new
  systems take **their own seed**, as enemies do (`ENEMY_SALT`).
- **Generation rules** (all layouts): 1 every room/section holds collectibles; 2 all open floor is
  reachable; 3 moving hazards cross the route, never run along it; 4 the start and 5 the exit are
  dead ends at different places; 6 no straight run over `MAX_RUN`; 7 every direction is tappable.
- **Fairness**: what kills is decided only by `hazardCellsAt` / `enemyCellAt` / `SpikeFace`; drawing
  code never decides it and must show it. Traps never threaten a stop of the clearing walk. Enemies
  may, so each patrol must pass `solveTimed`; the entrance itself is never threatened.
- `core` never imports from `game`: `MOVE_INTERVAL` is mirrored by `CROSS_MS` (hazards) and
  `TICK_MS` (timed search), so change the three together.
- **Colour meanings are fixed in every zone**: gold = collectible, red/pink = trap, orange = enemy,
  purple = portal. A zone's outline and neon must stay clear of them and of each other
  (`tests/theme.test.ts` checks hues). `neon`, `gold`, `spike`, `ink` and the other hex colours must
  stay `#rrggbb` (the `mix` helpers and the tests parse them); `…Rgb` fields are bare `r,g,b`
  triplets, and `neonRgb` / `bgRgb` must match their hex twin. The fixed colours are repeated in
  `styles.css` `:root`, and as triplets in `collectibles.ts` (gold) and `portal.ts` (purple).
- **CSS**: colours are space-separated channels (`rgb(var(--neon) / .4)`). `--bg`, `--neon` and
  `--zone` follow the zone; the rest are constant.
- **Rendering cost**: static art goes to offscreen layers or sprites; `shadowBlur` only while
  painting a sprite, never per frame. Motion depends on elapsed time, not on the frame count.
- Text shown in the game is English.

## PWA

Installable + offline via `vite-plugin-pwa` (configured in `vite.config.ts`,
`registerType: 'autoUpdate'`). Workbox precaches the whole built app, so it plays fully offline
once installed. The manifest (`display: standalone`, portrait, `theme_color #060911`) and SW
register script are injected at build; `scope`/`start_url` derive from `base` (`/Glyph_Crypt/`).
Icons are generated from `public/icon-source.png` (`pwa-assets.config.ts`, minimal-2023 preset with
dark padding; the 2.8 MB source is excluded from the precache) — replace it, then run
`pnpm generate-pwa-assets`. `index.html` carries the apple-mobile-web-app metas and `styles.css`
adds `env(safe-area-inset-*)` padding for notched phones. Service workers need HTTPS — GitHub
Pages provides it.

## Testing

Vitest (`tests/*.test.ts`, jsdom env); the seeded RNG + clock-as-pure-input is what makes
generation, traps and enemies unit-testable. By area:
- **Generation** — `rng`, `maze`, `coverage`, `route`; `course.test.ts` checks the three journey
  layouts over 36 chambers each (sound terrain, sections in order, winnable with all stars, spikes
  and hazards spread fairly) and **plays the clearing walk with the real movement code** on a sample;
  `level.test.ts` covers the 'rooms' layout plus gating and budgets.
- **Dangers** — `hazards` (purity, placement), `enemies` (motion, patrols, and the fairness proof
  replayed in the real game with random human timing, in all four layouts), `movement`.
- **Rendering maths** — `board`, `contour`, `camera`, `player`, `theme` (palette readability).
- **UI and storage** — `trail`, `journey`, `ui` (shortcuts, preview, map, level cache), `progress`.

How things look is not tested: check visual changes in a browser at phone size (e.g. 412×860).

## Deploy

Pushing to `main` triggers `.github/workflows/deploy.yml` (install → test → build → deploy to
GitHub Pages). Repo: `https://github.com/ARQUI2709/Glyph_Crypt`. Live URL:
`https://arqui2709.github.io/Glyph_Crypt/`. The `base` in `vite.config.ts` (`/Glyph_Crypt/`) must
match the repo name exactly. For a release, bump `version` in `package.json` and add the entry to
`CHANGELOG.md` (Spanish).
