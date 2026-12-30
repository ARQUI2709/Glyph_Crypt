import { describe, it, expect } from 'vitest';
import { chunkLayout, sameWalls } from '../src/render/board';
import { shimmer } from '../src/render/collectibles';
import { rockDepth } from '../src/render/contour';
import { placeOrnaments } from '../src/render/ornament';
import { VisitedCells, walkDistance } from '../src/render/journey';
import { litShape } from '../src/render/lit-trail';
import { mulberry32 } from '../src/core/rng';
import { buildLevel } from '../src/core/level';
import { cellSizeFor, CELL_MIN, CELL_MAX, FIT_COLS } from '../src/game/constants';
import { FLOOR, type Grid } from '../src/core/types';

const board = (...rows: string[]): Grid => rows.map((r) => r.split('') as Grid[number]);

describe('cellSizeFor', () => {
  it('fits exactly 11 columns on ordinary phones, whole device pixels per cell', () => {
    for (const dpr of [1, 1.5, 2]) {
      for (const w of [338, 352, 366, 387, 404, 460]) {
        const cell = cellSizeFor(w, dpr);
        expect(cell * FIT_COLS).toBeLessThanOrEqual(w + 1e-6);
        expect(w - cell * FIT_COLS).toBeLessThan(FIT_COLS / dpr); // under 1 device px per column
        expect(cell * dpr).toBeCloseTo(Math.round(cell * dpr), 6);
      }
    }
  });

  it('is clamped on very small and very large stages', () => {
    expect(cellSizeFor(280)).toBe(CELL_MIN);
    expect(cellSizeFor(1200)).toBe(CELL_MAX);
    expect(cellSizeFor(1)).toBe(CELL_MIN);
  });
});

describe('chunkLayout', () => {
  it('tiles the padded board exactly, with no chunk over the limit', () => {
    for (const [cols, rows] of [[11, 80], [17, 27], [11, 12]]) {
      const margin = { x: 2, y: 7 };
      const max = 18;
      const seen = new Set<string>();
      for (const c of chunkLayout(cols, rows, margin, max)) {
        expect(Math.max(c.w, c.h)).toBeLessThanOrEqual(max);
        for (let y = c.y; y < c.y + c.h; y++)
          for (let x = c.x; x < c.x + c.w; x++) {
            expect(seen.has(`${x},${y}`)).toBe(false);
            seen.add(`${x},${y}`);
          }
      }
      expect(seen.size).toBe((cols + 2 * margin.x) * (rows + 2 * margin.y));
      expect(seen.has('-2,-7')).toBe(true);
    }
  });
});

describe('sameWalls', () => {
  it('keeps the painted board for a retry, whatever was collected, but not for other rock', () => {
    const a = board('#####', '#.S.#', '#...#', '#####');
    expect(sameWalls(a, board('#####', '#   #', '#. .#', '#####'))).toBe(true);
    expect(sameWalls(a, board('#####', '#.S.#', '#.#.#', '#####'))).toBe(false);
    expect(sameWalls(a, board('#####', '#.S.#', '#####'))).toBe(false);
  });
});

describe('litShape', () => {
  // lit: a corridor going right from (0,0), and a 2×2 room below its end
  const cells = new Set(['0,0', '1,0', '2,0', '1,1', '2,1']);
  const lit = (x: number, y: number) => cells.has(x + ',' + y);
  const sides = (x: number, y: number) => [0, 1, 2, 3].map((i) => (litShape(lit, x, y) >> i) & 1);
  const corners = (x: number, y: number) => [4, 5, 6, 7].map((i) => (litShape(lit, x, y) >> i) & 1);

  it('joins a cell to its lit neighbours, clockwise from the right', () => {
    expect(sides(0, 0)).toEqual([1, 0, 0, 0]);
    expect(sides(1, 0)).toEqual([1, 1, 1, 0]);
    expect(sides(2, 1)).toEqual([0, 0, 1, 1]);
  });

  it('fills the middle of four lit cells from all four sides, and only there', () => {
    expect(corners(1, 0)).toEqual([1, 0, 0, 0]);
    expect(corners(2, 0)).toEqual([0, 1, 0, 0]);
    expect(corners(2, 1)).toEqual([0, 0, 1, 0]);
    expect(corners(1, 1)).toEqual([0, 0, 0, 1]);
    expect(corners(0, 0)).toEqual([0, 0, 0, 0]);
  });
});

describe('placeOrnaments', () => {
  const { grid } = buildLevel(3);
  const margin = { x: 3, y: 8 };
  const depth = rockDepth(grid, margin, 4);
  const place = () => placeOrnaments(depth, margin, mulberry32(5));

  it('is deterministic and keeps carvings in deep rock, apart from each other', () => {
    const found = place();
    expect(found).toEqual(place());
    expect(found.length).toBeGreaterThan(3);
    for (const o of found) {
      expect(depth[Math.floor(o.y) + margin.y][Math.floor(o.x) + margin.x]).toBeGreaterThanOrEqual(2);
      for (const p of found) {
        if (p !== o) expect(Math.hypot(p.x - o.x, p.y - o.y)).toBeGreaterThan(1.9);
      }
    }
  });
});

describe('walkDistance', () => {
  it('counts 4-connected steps and marks unreachable floor', () => {
    const d = walkDistance(board('#####', '#...#', '###.#', '#.###', '#####'), { x: 1, y: 1 });
    const at = (x: number, y: number) => d[y * 5 + x];
    expect([at(1, 1), at(2, 1), at(3, 1), at(3, 2)]).toEqual([0, 1, 2, 3]);
    expect(at(1, 3)).toBe(-1); // touches the corridor only by a corner
    expect(at(0, 0)).toBe(-1);
  });
});

describe('shimmer', () => {
  it('stays within 0..1', () => {
    for (let d = 0; d < 60; d++) {
      expect(shimmer(d, d * 97)).toBeGreaterThanOrEqual(0);
      expect(shimmer(d, d * 97)).toBeLessThanOrEqual(1);
    }
  });

  it('travels toward the exit: a cell one step nearer shows the same light a moment later', () => {
    const step = 0.55 * 430; // ms the crest takes per cell
    for (let d = 1; d < 20; d++) expect(shimmer(d - 1, 100 + step)).toBeCloseTo(shimmer(d, 100), 10);
  });
});

describe('VisitedCells', () => {
  const fresh = () => board('######', '# ...#', '####.#', '######');

  it('starts with only the entrance lit', () => {
    const g = fresh();
    const v = new VisitedCells(g, { x: 1, y: 1 });
    v.update(g, { x: 1, y: 1 }, 0);
    expect(v.has(1, 1)).toBe(true);
    expect(v.has(2, 1)).toBe(false);
  });

  it('lights every cell of a slide, even when several were crossed within one frame', () => {
    const g = fresh();
    const v = new VisitedCells(g, { x: 1, y: 1 });
    v.update(g, { x: 1, y: 1 }, 0);
    v.update(g, { x: 4, y: 1 }, 50);
    expect([1, 2, 3, 4].map((x) => v.has(x, 1))).toEqual([true, true, true, true]);
    expect(v.since[1 * v.cols + 1]).toBe(0); // keeps the time of the first visit
    expect(v.since[1 * v.cols + 4]).toBe(50);
  });

  it('also trusts collected dots, and leaves floor that was always bare unlit', () => {
    const g = board('#####', '#. .#', '#...#', '#####');
    const v = new VisitedCells(g, { x: 1, y: 1 });
    g[1][3] = FLOOR; // eaten while turning a corner between two frames
    v.update(g, { x: 3, y: 2 }, 10);
    expect(v.has(3, 1)).toBe(true);
    expect(v.has(2, 1)).toBe(false);
  });

  it('changes only when something new is lit, and remembers where dots were', () => {
    const g = fresh();
    const v = new VisitedCells(g, { x: 1, y: 1 });
    v.update(g, { x: 2, y: 1 }, 0);
    const before = [...v.since];
    v.update(g, { x: 1, y: 1 }, 10);
    v.update(g, { x: 2, y: 1 }, 20);
    expect([...v.since]).toEqual(before);
    g[1][2] = FLOOR;
    expect(v.hadDot(2, 1)).toBe(true);
    expect(v.hadDot(1, 1)).toBe(false);
  });
});
