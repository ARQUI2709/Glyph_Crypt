import { describe, it, expect } from 'vitest';
import { buildLevel, dynamicBudget, isWinnable, unlockedHazards } from '../src/core/level';
import { buildCourse, thirdOf, COURSE_COLS, COURSE_MAX_ROWS } from '../src/core/course';
import { slideCoverage, isEscapable } from '../src/core/coverage';
import { footprint, pruneForRoute, routeAxisMap } from '../src/core/hazards';
import { longestRun, MAX_RUN } from '../src/core/maze';
import { chamberSeed, mulberry32 } from '../src/core/rng';
import { createGame } from '../src/game/state';
import { stepSlide, tryStartMove } from '../src/game/movement';
import type { Grid, LevelData, Vec } from '../src/core/types';
import { W, DOT, STAR, EXIT } from '../src/core/types';

const LAYOUTS = ['ascent', 'descent', 'serpent'] as const;
type Journey = (typeof LAYOUTS)[number];
const CHAMBERS = 36;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const key = (v: Vec) => v.x + ',' + v.y;
const face = (v: Vec, dx: number, dy: number) => [v.x, v.y, dx, dy].join();
const isWall = (g: Grid, x: number, y: number) => (g[y]?.[x] ?? W) === W;
const openNeighbours = (g: Grid, v: Vec) => DIRS.filter(([dx, dy]) => !isWall(g, v.x + dx, v.y + dy)).length;
const openCells = (g: Grid) => g.flatMap((row, y) => row.flatMap((t, x) => (t === W ? [] : [{ x, y }])));

/** The cells of one real slide. */
function slide(g: Grid, from: Vec, dx: number, dy: number): Vec[] {
  const out: Vec[] = [];
  for (let x = from.x + dx, y = from.y + dy; !isWall(g, x, y); x += dx, y += dy) out.push({ x, y });
  return out;
}

/** Slide edges between stops that a living player can use, from everywhere they can get to. */
function safeMoves(l: LevelData, avoid: Set<string> = new Set()): Map<string, string[]> {
  const spiked = new Set(l.spikes.map((s) => face(s, s.dx, s.dy)));
  const edges = new Map<string, string[]>();
  const queue = [l.start];
  for (const p of queue) {
    if (edges.has(key(p))) continue;
    const next: Vec[] = [];
    for (const [dx, dy] of DIRS) {
      const cells = slide(l.grid, p, dx, dy);
      const end = cells[cells.length - 1];
      if (!end || spiked.has(face(end, dx, dy)) || cells.some((c) => avoid.has(key(c)))) continue;
      next.push(end);
    }
    edges.set(key(p), next.map(key));
    queue.push(...next);
  }
  return edges;
}

/** Fewest moves between two stops over a move graph. */
function distance(edges: Map<string, string[]>, from: string, to: string): number {
  const dist = new Map([[from, 0]]);
  for (const [p, d] of dist) for (const e of edges.get(p) ?? []) if (!dist.has(e)) dist.set(e, d + 1);
  return dist.get(to) ?? Infinity;
}

const cache = new Map<string, LevelData>();
const level = (layout: Journey, idx: number): LevelData => {
  const k = layout + idx;
  if (!cache.has(k)) cache.set(k, buildLevel(idx, undefined, layout));
  return cache.get(k)!;
};
const everyChamber = (layout: Journey, check: (l: LevelData, idx: number) => void) => {
  for (let i = 0; i < CHAMBERS; i++) check(level(layout, i), i);
};

/** What must hold for the terrain of any course, however it was drawn. */
function expectSoundTerrain(grid: Grid, start: Vec, exit: Vec, route: { cells: Vec[]; stops: Vec[] }) {
  expect(grid[0].length).toBe(COURSE_COLS);
  expect(grid.length).toBeLessThanOrEqual(COURSE_MAX_ROWS);
  expect(longestRun(grid)).toBeLessThanOrEqual(MAX_RUN);
  expect(openNeighbours(grid, start)).toBe(1);
  expect(openNeighbours(grid, exit)).toBe(1);
  expect(isEscapable(grid, start.x, start.y)).toBe(true);
  // no dead scenery: every open cell is swept by some slide, and by the clearing walk
  const open = openCells(grid);
  expect(slideCoverage(grid, start.x, start.y).cov.size).toBe(open.length);
  expect(new Set(route.cells.map(key)).size).toBe(open.length);
  // the walk only ends at the portal: touching it before would win the chamber early
  expect(route.cells.findIndex((c) => key(c) === key(exit))).toBe(route.cells.length - 1);
}

describe.each(LAYOUTS)('journey layout: %s', (layout) => {
  it('is deterministic per chamber index, and chambers differ', () => {
    for (const i of [0, 7, 21]) expect(buildLevel(i, undefined, layout)).toEqual(level(layout, i));
    expect(level(layout, 3).grid).not.toEqual(level(layout, 4).grid);
  });

  it('is sound: 11 columns, no long runs, dead-end start and exit, escapable, fully sweepable', () => {
    everyChamber(layout, (l) => {
      expect([l.cols, l.rows]).toEqual([l.grid[0].length, l.grid.length]);
      expectSoundTerrain(l.grid, l.start, l.exit, l.route!);
    });
  });

  it('grows along the game', () => {
    expect(level(layout, 0).rows).toBeLessThanOrEqual(30);
    expect(level(layout, 0).sections!.length).toBeLessThan(level(layout, 12).sections!.length);
    expect(level(layout, 12).sections!.length).toBeLessThan(level(layout, 30).sections!.length);
  });

  it('starts at one end of the board and ends at the other', () => {
    everyChamber(layout, (l) => {
      const [bottom, top] = [l.rows - 2, 1];
      expect([l.start.y, l.exit.y]).toEqual(layout === 'descent' ? [top, bottom] : [bottom, top]);
    });
  });

  it('chains distinct sections in order, joined by a single cell', () => {
    everyChamber(layout, ({ grid, sections, start, exit }) => {
      const way = Math.sign(exit.y - start.y);
      sections!.forEach((s, i) => {
        expect(s.y1).toBeGreaterThan(s.y0);
        if (i === 0) return;
        const before = sections![i - 1];
        expect(s.kind).not.toBe(before.kind);
        // the row right after a section, on the way to the next, is wall but for the door
        const [end, next] = way < 0 ? [before.y0, s.y1] : [before.y1, s.y0];
        expect((next - end) * way).toBeGreaterThan(0);
        expect(grid[end + way].filter((t) => t !== W).length).toBe(1);
      });
    });
  });

  it('clears the sections one by one, never coming back to an earlier one', () => {
    everyChamber(layout, ({ sections, route }) => {
      const order = route!.cells
        .map((c) => sections!.findIndex((s) => c.y >= s.y0 && c.y <= s.y1))
        .filter((i) => i >= 0);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(new Set(order).size).toBe(sections!.length);
    });
  });

  it('exposes a clearing walk made of real slides, without much backtracking', () => {
    let visits = 0;
    everyChamber(layout, ({ grid, route }) => {
      const { stops, segments, arrivals, cells } = route!;
      expect(segments.length).toBe(stops.length - 1);
      segments.forEach((seg, i) => {
        const { dx, dy } = arrivals[i];
        expect(seg).toEqual(slide(grid, stops[i], dx, dy));
      });
      visits += (cells.length - 1) / (new Set(cells.map(key)).size - 1);
    });
    expect(visits / CHAMBERS).toBeLessThan(1.5);
  });

  it('can be cleared with all 3 stars despite the spikes, and never traps the player behind them', () => {
    everyChamber(layout, (l) => {
      expect(isWinnable(l)).toBe(true);
      const spiked = new Set(l.spikes.map((s) => face(s, s.dx, s.dy)));
      for (const a of l.route!.arrivals) expect(spiked.has(face(a, a.dx, a.dy))).toBe(false);
      const edges = safeMoves(l);
      const back = new Map<string, string[]>([...edges.keys()].map((k) => [k, []]));
      for (const [from, to] of edges) for (const t of to) back.get(t)!.push(from);
      const home = new Set([key(l.start)]);
      for (const k of home) for (const p of back.get(k)!) home.add(p);
      expect(home.size).toBe(edges.size);
    });
  });

  it('is won with every star and dot by playing the clearing walk with the real movement rules', () => {
    const game = createGame(0);
    for (const i of [0, 9, 19, 29]) {
      const l = structuredClone(level(layout, i));
      // terrain and spikes only: everything that moves has its own timed proof (enemies.test.ts)
      Object.assign(game, { level: { ...l, hazards: [], enemies: [] }, player: { ...l.start }, moving: null });
      Object.assign(game, { state: 'playing', starsGot: 0, dotsLeft: l.dotsTotal });
      let won = 0;
      const handlers = {
        onStarsChanged: () => {},
        onDie: () => expect.unreachable('the clearing walk must be safe'),
        onWin: () => won++,
      };
      for (const { dx, dy } of l.route!.arrivals) {
        tryStartMove(game, dx, dy, handlers);
        while (game.moving) stepSlide(game, handlers);
      }
      expect([won, game.starsGot, game.dotsLeft]).toEqual([1, 3, 0]);
    }
  });

  it('hides one star in each third of the way, off the shortest path to the portal', () => {
    everyChamber(layout, (l) => {
      const n = l.sections!.length;
      const at = l.stars.map((v) => l.sections!.findIndex((s) => v.y >= s.y0 && v.y <= s.y1));
      expect(at.map((i) => thirdOf(i, n))).toEqual([0, 1, 2]);
      for (const s of l.stars) expect(l.grid[s.y][s.x]).toBe(STAR);
      // skipping every star costs nothing...
      const direct = distance(safeMoves(l), key(l.start), key(l.exit));
      const skipping = safeMoves(l, new Set(l.stars.map(key)));
      expect(distance(skipping, key(l.start), key(l.exit))).toBe(direct);
      // ...and each one is a detour, but a short one
      for (const s of l.stars) {
        const edges = safeMoves(l);
        const via = distance(edges, key(l.start), key(s)) + distance(edges, key(s), key(l.exit));
        expect(via).toBeGreaterThan(direct);
        expect(via).toBeLessThanOrEqual(direct + 8);
      }
    });
  });

  it('mounts spikes on real walls, away from the first section and the resting corners', () => {
    everyChamber(layout, (l, i) => {
      expect(l.spikes.length).toBe(Math.min(3 + i, 4 * l.sections!.length));
      const [first] = l.sections!;
      const special = new Set([l.start, l.exit, ...l.stars].map(key));
      for (const s of l.spikes) {
        expect(isWall(l.grid, s.x, s.y)).toBe(false);
        expect(isWall(l.grid, s.x + s.dx, s.y + s.dy)).toBe(true);
        expect(special.has(key(s))).toBe(false);
        expect(s.y >= first.y0 && s.y <= first.y1).toBe(false);
      }
    });
  });

  it('spends the hazard budget, spread over the sections, and always leaves a way through', () => {
    let [placed, budget] = [0, 0];
    const kinds = new Set<string>();
    everyChamber(layout, (l, i) => {
      placed += l.hazards.length;
      budget += dynamicBudget(i);
      expect(l.hazards.length).toBeLessThanOrEqual(dynamicBudget(i));
      const { segments, stops } = l.route!;
      const axis = routeAxisMap(segments);
      const calm = new Set([l.start, l.exit, ...l.stars, ...stops].map(key));
      const bySection = l.sections!.map(() => 0);
      for (const h of l.hazards) {
        kinds.add(h.kind);
        expect(unlockedHazards(i)).toContain(h.kind);
        const cells = footprint(h);
        // in the game's own layout nothing is ever drawn on top of a spiked wall
        if (layout === 'ascent') expect(l.spikes.some((s) => cells.some((c) => key(c) === key(s)))).toBe(false);
        for (const c of cells) {
          expect(isWall(l.grid, c.x, c.y)).toBe(false);
          expect(calm.has(key(c))).toBe(false);
          if (h.kind !== 'puffer') expect(axis.get(key(c))?.[h.dx ? 'h' : 'v'] ?? false).toBe(false);
        }
        if (h.kind !== 'puffer') {
          const past = cells[cells.length - 1];
          expect(isWall(l.grid, h.x - h.dx, h.y - h.dy)).toBe(true); // wall to wall
          expect(isWall(l.grid, past.x + h.dx, past.y + h.dy)).toBe(true);
          expect(cells.some((c) => axis.has(key(c)))).toBe(true);
        }
        const s = l.sections!.findIndex((sec) => h.y >= sec.y0 && h.y <= sec.y1);
        if (s >= 0) bySection[s]++;
      }
      expect(bySection[0]).toBe(0);
      expect(Math.max(...bySection)).toBeLessThanOrEqual(2);
      expect(pruneForRoute(l.hazards, segments, stops)).toEqual(l.hazards);
    });
    expect(placed / budget).toBeGreaterThan(0.95);
    expect([...kinds].sort()).toEqual(['dart', 'puffer', 'saw']);
  });

  it('counts dots correctly and marks the portal', () => {
    everyChamber(layout, (l) => {
      expect(l.dotsTotal).toBe(l.grid.flat().filter((t) => t === DOT).length);
      expect(l.grid[l.exit.y][l.exit.x]).toBe(EXIT);
    });
  });

  it('needs no plain filler sections in the chambers of the game', () => {
    for (let i = 0; i < CHAMBERS; i++)
      expect(buildCourse(i, layout, mulberry32(chamberSeed(i))).stats.fallbacks).toBe(0);
  });

  it('stays sound even when it has to fall back to plain sections', () => {
    for (const tries of [0, 1, 4]) {
      let fallbacks = 0;
      for (let i = 0; i < 40; i++) {
        const c = buildCourse(i, layout, mulberry32(1000 + i), tries);
        fallbacks += c.stats.fallbacks;
        if (tries === 0) expect(c.stats.fallbacks).toBe(c.sections.length);
        expectSoundTerrain(c.grid, c.start, c.exit, c.route);
        expect(c.stars.filter(Boolean).length).toBe(3);
      }
      expect(fallbacks).toBeGreaterThan(0);
    }
  });
});

describe("the original layout, 'rooms'", () => {
  /** FNV-1a over everything the terrain and its traps are made of. */
  const fingerprint = (l: LevelData) => {
    const text = JSON.stringify([l.grid, l.start, l.exit, l.stars, l.spikes, l.hazards, l.dotsTotal]);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16);
  };

  it('is untouched by the journey layouts', () => {
    const now = [0, 1, 4, 9, 15, 20].map((i) => fingerprint(buildLevel(i, undefined, 'rooms')));
    expect(now).toEqual(['33fde679', '8ad36360', 'a73b9be2', '5a868146', '22300dfc', '33c89590']);
    expect(buildLevel(4, undefined, 'rooms').route).toBeUndefined();
  });
});

it('the game climbs by default', () => {
  expect(buildLevel(4)).toEqual(buildLevel(4, undefined, 'ascent'));
  const { start, exit } = createGame(4).level;
  expect(start.y).toBeGreaterThan(exit.y);
});
