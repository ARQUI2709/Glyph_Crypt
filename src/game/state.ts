import type { GameState, Layout, LevelData, Vec } from '../core/types';
import { buildLevel, DEFAULT_LAYOUT, STARS_PER_LEVEL } from '../core/level';
import { themeForChamber, type Theme } from '../render/theme';

/** Mutable runtime for an in-progress run. Mirrors the original module-level globals. */
export interface Game {
  level: LevelData;
  levelIndex: number;
  player: Vec;
  moving: { dx: number; dy: number } | null;
  moveTimer: number;
  dotsLeft: number;
  starsGot: number;
  state: GameState;
  cell: number; // pixel size of one cell (cellSizeFor the device), set by the renderer's resize()
  camera: { x: number; y: number }; // top-left world offset (CSS px) of the follow-camera
  anim: { t: number };
  hazardClock: number; // ms accumulator driving dynamic-hazard positions
  theme: Theme; // per-chamber palette/texture, rotated by themeForChamber
}

let layout: Layout = DEFAULT_LAYOUT;

/** Choose how chambers are laid out from now on (drops the chambers already built). */
export function setLayout(next: Layout): void {
  if (next === layout) return;
  layout = next;
  built.clear();
}

const built = new Map<number, LevelData>();

/**
 * A playable copy of chamber `idx`. Generation can take a noticeable moment (it re-rolls until
 * every gate passes) and is deterministic, so the last few builds are kept: a retry only copies the
 * grid, the one part of a level that play mutates.
 */
export function freshLevel(idx: number): LevelData {
  let level = built.get(idx);
  if (!level) {
    if (built.size >= 3) built.delete(built.keys().next().value!); // oldest first
    built.set(idx, (level = buildLevel(idx, undefined, layout)));
  }
  return { ...level, grid: level.grid.map((row) => [...row]) };
}

/** Load a chamber into the runtime (fresh deterministic layout for `idx`). */
export function loadChamber(game: Game, idx: number): void {
  game.levelIndex = idx;
  game.level = freshLevel(idx);
  game.player = { ...game.level.start };
  game.moving = null;
  game.moveTimer = 0;
  game.dotsLeft = game.level.dotsTotal;
  game.starsGot = 0;
  game.anim.t = game.anim.t || 0;
  game.hazardClock = 0;
  game.theme = themeForChamber(idx);
}

export function createGame(idx = 0): Game {
  const game: Game = {
    level: freshLevel(idx),
    levelIndex: idx,
    player: { x: 1, y: 1 },
    moving: null,
    moveTimer: 0,
    dotsLeft: 0,
    starsGot: 0,
    state: 'menu',
    cell: 0,
    camera: { x: 0, y: 0 },
    anim: { t: 0 },
    hazardClock: 0,
    theme: themeForChamber(idx),
  };
  loadChamber(game, idx);
  game.state = 'menu';
  return game;
}

export { STARS_PER_LEVEL };
