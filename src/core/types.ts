import type { Route } from './route';

// Tile model: single-char constants mutated in place on the grid (preserved from the
// original MVP). Coordinates are (x, y) = (col, row); grid is indexed grid[y][x].
export const W = '#';
export const FLOOR = ' ';
export const DOT = '.';
export const STAR = 'S';
export const SPIKE = '^';
export const EXIT = 'E';

export type Tile = '#' | ' ' | '.' | 'S' | '^' | 'E';
export type Grid = Tile[][];

export interface Vec {
  x: number;
  y: number;
}

/**
 * Dynamic hazards — moving/cycling dangers that can't be expressed as static tiles.
 * They live in a parallel array (not on the grid) so the grid stays pure for reachability.
 * Their lethal cells are a pure function of a clock (see `hazardCellsAt`), so they remain
 * deterministic and unit-testable.
 *
 * - `dart`  — a wall box fires a bolt that flies along (dx,dy) over `length` cells and bursts on
 *             the far wall, then cools down before re-launching.
 * - `puffer`— stationary; swells out from its origin to fill a 3×3 box of gas (`cells`), deadly
 *             only while fully inflated.
 * - `saw`   — slides end-to-end and back, wall to wall, along a straight corridor of `length`.
 */
export type HazardKind = 'dart' | 'puffer' | 'saw';
export interface Hazard {
  kind: HazardKind;
  x: number; // anchor cell (emitter / puffer body / one corridor end)
  y: number;
  dx: number; // travel axis (unit), 0 for puffer
  dy: number;
  length: number; // corridor span in cells (1 for puffer)
  period: number; // ms for one full cycle
  phase: number; // 0..1 seeded cycle offset
  cells?: Vec[]; // puffer: the open cells of its 3×3 footprint (lethal when inflated)
}

/**
 * A spiked wall face. The player dies only if they slide in direction (dx,dy) and STOP at
 * cell (x,y) because the wall just past it — at (x+dx, y+dy) — blocks them. Sliding past the
 * cell, or stopping there from another direction, is safe: "go behind it, but hit that wall
 * head-on and you die." Lives in a parallel array so the grid stays pure for reachability.
 */
export interface SpikeFace {
  x: number; // the open cell the player stops in
  y: number;
  dx: number; // slide direction that is lethal here (unit)
  dy: number;
}

/**
 * An enemy: a creature that patrols the open floor. Like {@link Hazard} it lives in a parallel
 * array and its position is a pure function of the clock, so chambers stay deterministic.
 */
export type EnemyKind = 'wisp' | 'crawler';
export interface Enemy {
  kind: EnemyKind;
  path: Vec[]; // ordered, 4-connected open cells it walks
  closed: boolean; // true: loops path[last] → path[0]; false: walks to the end and back
  stepMs: number; // ms to cross one cell
  phase: number; // 0..1 seeded offset into its full patrol cycle
}

/** How a chamber is laid out: scattered rooms, or one of the journey layouts of `course.ts`. */
export type Layout = 'rooms' | 'ascent' | 'descent' | 'serpent';

/** One stretch of a journey chamber: the rows it spans (inclusive) and the shape it was drawn as. */
export interface CourseSection {
  y0: number;
  y1: number;
  kind: string;
}

/** A built, playable chamber. Mutated in place during play (dots become FLOOR, etc.). */
export interface LevelData {
  grid: Grid;
  rows: number;
  cols: number;
  start: Vec;
  exit: Vec;
  stars: Vec[];
  spikes: SpikeFace[];
  hazards: Hazard[];
  enemies: Enemy[];
  dotsTotal: number;
  /** Journey layouts only: the stretches in travel order (first = entrance, last = portal). */
  sections?: CourseSection[];
  /** Journey layouts only: the clearing walk the chamber was populated around. */
  route?: Route;
}

export type GameState = 'menu' | 'map' | 'playing' | 'dead' | 'win';

/** Deterministic random source: returns a float in [0, 1). */
export type Rng = () => number;
