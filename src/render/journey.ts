import type { Grid, Vec } from '../core/types';
import { W, DOT, STAR } from '../core/types';
import { isOpen } from './contour';

/**
 * What the renderer remembers about a run: which cells the glyph has already lit, and how far
 * every cell is from the exit. Pure bookkeeping, no canvas.
 */

/** 4-connected walking distance from `from` to every open cell (−1 where unreachable). */
export function walkDistance(grid: Grid, from: Vec): Int16Array {
  const cols = grid[0].length;
  const dist = new Int16Array(cols * grid.length).fill(-1);
  if (!isOpen(grid, from.x, from.y)) return dist;
  const queue: Vec[] = [from];
  dist[from.y * cols + from.x] = 0;
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i];
    const d = dist[y * cols + x] + 1;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!isOpen(grid, nx, ny) || dist[ny * cols + nx] >= 0) continue;
      dist[ny * cols + nx] = d;
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

/**
 * Remembers the cells the player has visited. The game only says so indirectly — it turns a
 * collected DOT/STAR into FLOOR — so this compares the live grid with a snapshot taken when the
 * chamber was loaded, and marks the player's own cells for floor that never held anything.
 */
export class VisitedCells {
  readonly cols: number;
  /** Time each cell was first seen visited, or −1. Indexed `y * cols + x`. */
  readonly since: Float64Array;
  /** Bumped whenever another cell is visited, so derived drawings know when to update. */
  revision = 0;
  private pristine: Grid;
  private last: Vec;

  constructor(grid: Grid, start: Vec) {
    this.cols = grid[0].length;
    this.pristine = grid.map((row) => row.slice());
    this.since = new Float64Array(this.cols * grid.length).fill(-1);
    this.last = { ...start };
  }

  /** Record what changed since the last frame. `now` is any monotonic clock ≥ 0. */
  update(grid: Grid, player: Vec, now: number): void {
    const moved = player.x !== this.last.x || player.y !== this.last.y;
    // a slide may cross several cells within one slow frame: light the whole stretch
    const dx = Math.sign(player.x - this.last.x);
    const dy = Math.sign(player.y - this.last.y);
    let { x, y } = this.last;
    this.mark(x, y, now);
    if (dx === 0 || dy === 0) {
      while (x !== player.x || y !== player.y) this.mark((x += dx), (y += dy), now);
    }
    this.mark(player.x, player.y, now);
    if (!moved) return;
    this.last = { x: player.x, y: player.y };
    for (let j = 0; j < grid.length; j++) {
      for (let i = 0; i < this.cols; i++) {
        const was = this.pristine[j][i];
        if (grid[j][i] !== was && (was === DOT || was === STAR)) this.mark(i, j, now);
      }
    }
  }

  has(x: number, y: number): boolean {
    return x >= 0 && x < this.cols && this.since[y * this.cols + x] >= 0;
  }

  /** Did this cell hold a dot when the chamber was loaded? */
  hadDot(x: number, y: number): boolean {
    return this.pristine[y][x] === DOT;
  }

  private mark(x: number, y: number, now: number): void {
    if (this.pristine[y]?.[x] === undefined || this.pristine[y][x] === W) return;
    const i = y * this.cols + x;
    if (this.since[i] >= 0) return;
    this.since[i] = now;
    this.revision++;
  }
}
