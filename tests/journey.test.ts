import { describe, it, expect } from 'vitest';
import { journeyMap, spreadMarks } from '../src/core/journey';
import { buildLevel } from '../src/core/level';
import { W, FLOOR, type Grid } from '../src/core/types';

/** A zigzag corridor: right 4, down 2, left 4, down 2, right 4 — five slides end to end. */
const zigzag: Grid = [
  '#######',
  '#     #',
  '##### #',
  '#     #',
  '# #####',
  '#     #',
  '#######',
].map((r) => [...r].map((c) => (c === '#' ? W : FLOOR)));
const level = { grid: zigzag, start: { x: 1, y: 1 }, exit: { x: 5, y: 5 } };

describe('journeyMap', () => {
  it('runs from 0 at the entrance to 1 at the portal, one step per slide', () => {
    const { at } = journeyMap({ ...level, stars: [] });
    expect(at(1, 1)).toBe(0);
    expect(at(5, 1)).toBeCloseTo(1 / 5);
    expect(at(5, 3)).toBeCloseTo(2 / 5);
    expect(at(1, 3)).toBeCloseTo(3 / 5);
    expect(at(1, 5)).toBeCloseTo(4 / 5);
    expect(at(5, 5)).toBe(1);
  });

  it('reads a wall or unreachable cell as the entrance', () => {
    expect(journeyMap({ ...level, stars: [] }).at(0, 0)).toBe(0);
  });

  it('never shows an arrival anywhere but at the portal, even further out than it', () => {
    const { at } = journeyMap({ ...level, exit: { x: 5, y: 1 }, stars: [] });
    expect(at(5, 5)).toBeLessThan(1);
    expect(at(5, 1)).toBe(1);
  });

  it('orders the stars along the journey and keeps stars on one spot apart', () => {
    const stars = [
      { x: 3, y: 3 },
      { x: 2, y: 3 },
      { x: 3, y: 1 },
    ];
    const marks = journeyMap({ ...level, stars }).stars;
    expect(marks[0]).toMatchObject({ x: 3, y: 1 });
    expect(marks[2].at - marks[1].at).toBeGreaterThanOrEqual(0.1 - 1e-9);
  });

  it('holds on every real chamber: portal at 1, three separate stars inside the bar', () => {
    for (let i = 0; i < 12; i++) {
      const lvl = buildLevel(i);
      const { at, stars } = journeyMap(lvl);
      expect(at(lvl.start.x, lvl.start.y)).toBe(0);
      expect(at(lvl.exit.x, lvl.exit.y)).toBe(1);
      expect(stars).toHaveLength(3);
      const ats = [0, ...stars.map((s) => s.at), 1];
      for (let k = 1; k < ats.length; k++) expect(ats[k] - ats[k - 1]).toBeGreaterThan(0.09);
    }
  });
});

describe('spreadMarks', () => {
  it('leaves marks that are already apart alone', () => {
    expect(spreadMarks([0.2, 0.5, 0.8], 0.1)).toEqual([0.2, 0.5, 0.8]);
  });

  it('separates a pile-up at either end without leaving the bar', () => {
    for (const pile of [[0, 0, 0], [1, 1, 1], [0.94, 0.94, 0.94]]) {
      const out = spreadMarks(pile, 0.1);
      expect(out[0]).toBeGreaterThanOrEqual(0.1 - 1e-9);
      expect(out[2]).toBeLessThanOrEqual(0.9 + 1e-9);
      expect(out[1] - out[0]).toBeCloseTo(0.1);
      expect(out[2] - out[1]).toBeCloseTo(0.1);
    }
  });
});
