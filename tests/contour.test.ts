import { describe, it, expect } from 'vitest';
import { addRoundedLoops, isOpen, rockDepth, traceContours, type PathSink } from '../src/render/contour';
import { buildLevel } from '../src/core/level';
import type { Grid, Vec } from '../src/core/types';

const board = (...rows: string[]): Grid => rows.map((r) => r.split('') as Grid[number]);

/** Signed area in cells: positive for floor outlines (clockwise on screen), negative for rock. */
function area(loop: Vec[]): number {
  let a = 0;
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  });
  return a / 2;
}
const openCells = (g: Grid) => g.flat().filter((t) => t !== '#').length;

/** Every unit edge of the loops as "x,y>x,y". */
function edges(loops: Vec[][]): string[] {
  const out: string[] = [];
  for (const loop of loops) {
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length];
      const dx = Math.sign(q.x - p.x);
      const dy = Math.sign(q.y - p.y);
      for (let { x, y } = p; x !== q.x || y !== q.y; x += dx, y += dy) out.push(`${x},${y}>${x + dx},${y + dy}`);
    });
  }
  return out;
}

describe('traceContours', () => {
  it('traces one cell as a clockwise square', () => {
    expect(traceContours(board('###', '#.#', '###'))).toEqual([
      [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }],
    ]);
  });

  it('lists only the corners of an L-shaped corridor, whatever the tiles hold', () => {
    const loops = traceContours(board('#####', '#.SE#', '# ###', '#####'));
    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(6);
    expect(area(loops[0])).toBe(4);
  });

  it('gives a pillar its own counter-clockwise loop', () => {
    const loops = traceContours(board('#####', '#...#', '#.#.#', '#...#', '#####'));
    expect(loops.map(area).sort((a, b) => a - b)).toEqual([-1, 9]);
  });

  it('keeps cells that only touch by a corner separate, in both diagonals', () => {
    for (const g of [board('####', '#.##', '##.#', '####'), board('####', '##.#', '#.##', '####')]) {
      const loops = traceContours(g);
      expect(loops).toHaveLength(2);
      expect(loops.map(area)).toEqual([1, 1]);
    }
  });

  it('does not let a ring closed only by a diagonal swallow the rock inside it', () => {
    // floor touches itself diagonally at the top-left: the centre stays joined to the outside
    const g = board('#####', '##..#', '#.#.#', '#...#', '#####');
    const loops = traceContours(g);
    expect(loops).toHaveLength(1);
    expect(area(loops[0])).toBe(openCells(g));
  });

  it('closes loops along the edge of the board', () => {
    const loops = traceContours(board('..', '..'));
    expect(loops).toEqual([[{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]]);
  });

  it('returns nothing for solid rock', () => {
    expect(traceContours(board('##', '##'))).toEqual([]);
  });

  it('on real chambers: closed, right-angled, and every floor/rock edge exactly once', () => {
    for (const idx of [0, 5, 10, 15, 19]) {
      const { grid, rows, cols } = buildLevel(idx);
      const loops = traceContours(grid);
      for (const loop of loops) {
        loop.forEach((p, i) => {
          const q = loop[(i + 1) % loop.length];
          const r = loop[(i + 2) % loop.length];
          expect((p.x === q.x) !== (p.y === q.y)).toBe(true); // axis-aligned, never zero-length
          expect(p.x === q.x).toBe(q.y === r.y); // and every listed corner really turns
        });
      }
      const drawn = edges(loops);
      expect(new Set(drawn).size).toBe(drawn.length);
      let expected = 0;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++)
          if (isOpen(grid, x, y))
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
              if (!isOpen(grid, x + dx, y + dy)) expected++;
      expect(drawn.length).toBe(expected);
      expect(loops.reduce((s, l) => s + area(l), 0)).toBe(openCells(grid));
    }
  });
});

describe('addRoundedLoops', () => {
  const record = (radius: number) => {
    const calls: [string, ...number[]][] = [];
    const path: PathSink = {
      moveTo: (...a) => void calls.push(['moveTo', ...a]),
      arcTo: (...a: number[]) => void calls.push(['arcTo', ...a]),
      closePath: () => void calls.push(['closePath']),
    };
    addRoundedLoops(path, traceContours(board('###', '#.#', '###')), 10, radius);
    return calls;
  };

  it('rounds every corner once and closes the path', () => {
    const calls = record(0.3);
    expect(calls.map((c) => c[0])).toEqual(['moveTo', 'arcTo', 'arcTo', 'arcTo', 'arcTo', 'closePath']);
    expect(calls[0]).toEqual(['moveTo', 15, 10]); // starts mid-edge
    expect(calls[1]).toEqual(['arcTo', 20, 10, 20, 20, 3]);
  });

  it('never asks for more radius than half a cell', () => {
    expect(record(0.9)[1][5]).toBe(5);
  });
});

describe('rockDepth', () => {
  it('measures cells to the nearest floor, including the rock beyond the board', () => {
    const depth = rockDepth(board('###', '#.#', '###'), { x: 1, y: 2 }, 5);
    expect(depth).toHaveLength(7);
    expect(depth[3]).toEqual([2, 1, 0, 1, 2]);
    expect(depth[0]).toEqual([3, 3, 3, 3, 3]);
  });

  it('is capped', () => {
    expect(rockDepth(board('####.'), { x: 0, y: 0 }, 2)[0]).toEqual([2, 2, 2, 1, 0]);
  });
});
