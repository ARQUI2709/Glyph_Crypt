import type { LevelData, Vec } from './types';
import { slideCoverage } from './coverage';

/**
 * How far along a chamber's journey each cell is, as a 0..1 fraction from the entrance (0) to the
 * portal (1). Measured in **slides** (the player's real unit of effort, see `slideCoverage`), so it
 * depends only on the finished grid and works for any layout a generator comes up with.
 */
export interface JourneyMap {
  /** Progress at a cell. Unknown cells (walls, unreachable) read as the entrance. */
  at(x: number, y: number): number;
  /** The big stars in journey order, spread so no two marks overlap on the bar. */
  stars: JourneyStar[];
}

export interface JourneyStar extends Vec {
  at: number;
}

/** Only the portal itself reads 1: a far-off corner must not look like an arrival. */
const ALMOST_THERE = 0.94;
/** Smallest distance between two star marks, and between a star and either end of the bar. */
const STAR_GAP = 0.1;

export function journeyMap(level: Pick<LevelData, 'grid' | 'start' | 'exit' | 'stars'>): JourneyMap {
  const { grid, start, exit, stars } = level;
  const { dist } = slideCoverage(grid, start.x, start.y);
  const total = Math.max(1, dist[exit.x + ',' + exit.y] ?? 1);
  const at = (x: number, y: number): number => {
    if (x === exit.x && y === exit.y) return 1;
    return Math.min(ALMOST_THERE, (dist[x + ',' + y] ?? 0) / total);
  };
  const marks = stars.map((s) => ({ x: s.x, y: s.y, at: at(s.x, s.y) })).sort((a, b) => a.at - b.at);
  const spread = spreadMarks(marks.map((m) => m.at), STAR_GAP);
  return { at, stars: marks.map((m, i) => ({ ...m, at: spread[i] })) };
}

/**
 * Nudge sorted 0..1 marks apart until neighbours are at least `gap` from each other and from both
 * ends, moving them as little as a forward + backward pass allows. Order is preserved.
 */
export function spreadMarks(sorted: number[], gap: number): number[] {
  const out = [...sorted];
  const step = Math.min(gap, 1 / (out.length + 1)); // always feasible, however many marks
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.max(out[i], i === 0 ? step : out[i - 1] + step);
  }
  for (let i = out.length - 1; i >= 0; i--) {
    out[i] = Math.min(out[i], i === out.length - 1 ? 1 - step : out[i + 1] - step);
  }
  return out;
}
