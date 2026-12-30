# Glyph Crypt

A neon slide-maze arcade game for the browser. Flick a direction and the glyph **slides until it
hits a wall**. Climb from the entrance to the portal, dodging spikes, traps and the creatures that
patrol the crypt.

- **Every chamber is a journey**: a chain of distinct stretches from the entrance at the bottom to
  the portal at the top.
- **The portal is always open.** The 3 big stars and the star-dots are an optional challenge, and
  every chamber can be won with all 3 stars.
- **Spikes, darts, gas vents, saws**, and two living enemies, the wisp and the crawler, introduced
  little by little.
- **Four zones** of five chambers, each with its own palette, on a winding trail map.
- Made for phones, installable, and playable offline.

> Originally a single-file prototype; rebuilt as a typed, tested, modular Vite project. The
> name and theming are original to avoid any IP overlap with similarly-themed games.

## Play

Live: `https://arqui2709.github.io/Glyph_Crypt/`

| | Touch | Keyboard |
|---|---|---|
| Slide | Swipe | Arrow keys / WASD |
| Pick a chamber on the map | Tap | Arrow keys / WASD, then Enter |
| Start, retry, next chamber | Buttons | Enter / Space |
| Replay after a run | Button | R |
| Back to the map | Button | Esc / M |

## Develop

Requires Node 20+ and [pnpm](https://pnpm.io).

```sh
pnpm install      # install dependencies
pnpm dev          # Vite dev server with HMR → http://localhost:5173/Glyph_Crypt/
pnpm test         # run the Vitest unit suite
pnpm test:watch   # tests in watch mode
pnpm typecheck    # tsc --noEmit
pnpm build        # typecheck + production build to dist/
pnpm preview      # serve the production build locally
```

Add `?layout=descent`, `serpent` or `rooms` to the URL to preview the other chamber layouts (the
game uses `ascent`).

## Architecture

- `src/core` — pure, seeded generation: journey terrain, traps, enemies and the proof that each
  chamber stays winnable. Deterministic per chamber index, so chambers are reproducible.
- `src/game` — runtime state, movement (slide physics), fixed-timestep loop.
- `src/render` — canvas drawing and the zone palettes (`theme.ts` is the source of truth for colors).
- `src/ui` — trail map, HUD, progress bar, win and death screens, shortcuts.
- `src/input`, `src/audio` — keyboard, touch and sound.
- `src/storage` — `localStorage` progress (best stars + unlock state per chamber).

More: [CLAUDE.md](CLAUDE.md) (module map and design rules), [docs/PLAN.md](docs/PLAN.md) (project
plan and decisions, in Spanish), [CHANGELOG.md](CHANGELOG.md).

## Deploy

Pushing to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): it
installs, tests, builds, and publishes `dist/` to GitHub Pages. The deploy `base` in
[vite.config.ts](vite.config.ts) must match the repo name (`/Glyph_Crypt/`).
