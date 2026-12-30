import type { Grid, Vec } from '../core/types';
import { W } from '../core/types';

/**
 * Geometry of the border between open floor and rock. Pure: no canvas state, so the outline
 * the whole board is drawn from can be unit-tested.
 */

/** Is (x,y) open floor? Everything outside the board is rock. */
export function isOpen(grid: Grid, x: number, y: number): boolean {
  const row = grid[y];
  return row !== undefined && row[x] !== undefined && row[x] !== W;
}

// directions in clockwise order (y points down)
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const TURNS = [1, 0, 3]; // right, straight, left

/**
 * Trace the floor/rock boundary as closed loops of lattice corners (cell units), listing only
 * the corners where the outline turns. The floor always lies on the RIGHT of the walking
 * direction, so outer outlines run clockwise and pillars counter-clockwise.
 *
 * Floor is 4-connected: where two open cells touch only by a corner the walk turns right,
 * staying with its own cell, so they never merge (the player can't pass there either).
 */
export function traceContours(grid: Grid): Vec[][] {
  const rows = grid.length;
  const cols = rows ? grid[0].length : 0;
  const stride = cols + 1;
  // bit d set ⇒ an untraced boundary edge leaves this lattice point in direction d
  const out = new Uint8Array(stride * (rows + 1));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!isOpen(grid, x, y)) continue;
      if (!isOpen(grid, x, y - 1)) out[y * stride + x] |= 1; // top, walking east
      if (!isOpen(grid, x + 1, y)) out[y * stride + x + 1] |= 2; // right, south
      if (!isOpen(grid, x, y + 1)) out[(y + 1) * stride + x + 1] |= 4; // bottom, west
      if (!isOpen(grid, x - 1, y)) out[(y + 1) * stride + x] |= 8; // left, north
    }
  }

  const loops: Vec[][] = [];
  for (let start = 0; start < out.length; start++) {
    // Every loop has an eastward edge, and the first one in scan order starts at a corner.
    while (out[start] & 1) {
      const loop: Vec[] = [];
      let at = start;
      let dir = 0;
      let prev = -1;
      do {
        if (dir !== prev) loop.push({ x: at % stride, y: Math.floor(at / stride) });
        prev = dir;
        at += DX[dir] + DY[dir] * stride;
        // prefer the right turn, then straight on, then left (see the 4-connected rule above)
        for (const turn of TURNS) {
          const next = (prev + turn) & 3;
          if (out[at] & (1 << next)) {
            dir = next;
            break;
          }
        }
        out[at] &= ~(1 << dir);
      } while (at !== start || dir !== 0); // until it is about to leave by its first edge again
      loops.push(loop);
    }
  }
  return loops;
}

/** The subset of the canvas path API the outline needs (a context or a Path2D). */
export type PathSink = Pick<CanvasPath, 'moveTo' | 'arcTo' | 'closePath'>;

/**
 * Append the loops to a path with rounded corners. `scale` converts cells to px and `radius`
 * is in cells; it is capped at half a cell, the most the shortest edge can give both its ends.
 */
export function addRoundedLoops(path: PathSink, loops: Vec[][], scale: number, radius: number): void {
  const r = Math.min(0.5, radius) * scale;
  for (const loop of loops) {
    const n = loop.length;
    // start mid-edge so the first corner is rounded like all the others
    path.moveTo(((loop[0].x + loop[1].x) / 2) * scale, ((loop[0].y + loop[1].y) / 2) * scale);
    for (let i = 1; i <= n; i++) {
      const a = loop[i % n];
      const b = loop[(i + 1) % n];
      path.arcTo(a.x * scale, a.y * scale, b.x * scale, b.y * scale, r);
    }
    path.closePath();
  }
}

/**
 * Chebyshev distance (in cells) from every cell to the nearest open floor, capped at `max`.
 * Tells deep rock, where ornament may live, from the rock that frames the path. `margin` pads
 * the board with that many cells of rock on each side; index the result with `[y+margin][x+margin]`.
 */
export function rockDepth(grid: Grid, margin: { x: number; y: number }, max: number): number[][] {
  const rows = grid.length;
  const cols = grid[0].length;
  const depth: number[][] = [];
  for (let y = -margin.y; y < rows + margin.y; y++) {
    const line: number[] = [];
    for (let x = -margin.x; x < cols + margin.x; x++) {
      let d = 0;
      while (d < max && !ringHasFloor(grid, x, y, d)) d++;
      line.push(d);
    }
    depth.push(line);
  }
  return depth;
}

function ringHasFloor(grid: Grid, x: number, y: number, d: number): boolean {
  if (d === 0) return isOpen(grid, x, y);
  for (let i = -d; i <= d; i++) {
    if (isOpen(grid, x + i, y - d) || isOpen(grid, x + i, y + d)) return true;
    if (isOpen(grid, x - d, y + i) || isOpen(grid, x + d, y + i)) return true;
  }
  return false;
}
