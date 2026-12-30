import { describe, it, expect, vi } from 'vitest';
import {
  CRAWLER_STEP,
  WISP_STEP,
  enemyBudget,
  enemyCellAt,
  enemyPeriod,
  enemyRender,
  placeEnemies,
  unlockedEnemies,
} from '../src/core/enemies';
import { buildLevel, isWinnable } from '../src/core/level';
import { hazardCellsAt } from '../src/core/hazards';
import { buildRoute } from '../src/core/route';
import { mulberry32, rint } from '../src/core/rng';
import {
  buildSlideMap,
  roundTrips,
  solveTimed,
  ThreatTimeline,
  TICK_MS,
  REACTION_TICKS,
  type Move,
} from '../src/core/timedsearch';
import { DOT, EXIT, FLOOR, STAR, W } from '../src/core/types';
import type { Enemy, Grid, Layout, LevelData, Vec } from '../src/core/types';
import { checkHazards, stepSlide, tryStartMove, type MovementHandlers } from '../src/game/movement';
import { MOVE_INTERVAL } from '../src/game/constants';
import type { Game } from '../src/game/state';

vi.mock('../src/audio/blip', () => ({ blip: () => {} }));

const key = (v: Vec) => v.x + ',' + v.y;
const adjacent = (a: Vec, b: Vec) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

const wisp: Enemy = {
  kind: 'wisp',
  path: [
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
  ],
  closed: false,
  stepMs: WISP_STEP,
  phase: 0,
};
const crawler: Enemy = {
  kind: 'crawler',
  path: [
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
    { x: 2, y: 3 },
    { x: 1, y: 3 },
    { x: 1, y: 2 },
  ],
  closed: true,
  stepMs: CRAWLER_STEP,
  phase: 0.4,
};

// Chambers are pure, so build each once.
const CHAMBERS = 40;
const chambers: LevelData[] = Array.from({ length: CHAMBERS }, (_, i) => buildLevel(i, undefined, 'rooms'));
const withEnemies = (levels: LevelData[]) =>
  levels.map((level, idx) => ({ level, idx })).filter(({ level }) => level.enemies.length > 0);
const populated = withEnemies(chambers);

/** Everything that moves in a level, as the search sees it. */
function threatsOf(level: LevelData, reaction = REACTION_TICKS): ThreatTimeline {
  const t = new ThreatTimeline(level.cols, reaction);
  for (const h of level.hazards) t.add((ms) => hazardCellsAt(h, ms));
  for (const e of level.enemies) t.add((ms) => [enemyCellAt(e, ms)]);
  return t;
}

describe('enemy motion', () => {
  it('is a pure, periodic function of the clock', () => {
    for (const e of [wisp, crawler]) {
      for (let t = 0; t < enemyPeriod(e); t += 53) {
        expect(enemyCellAt(e, t)).toEqual(enemyCellAt(e, t));
        expect(enemyCellAt(e, t + enemyPeriod(e))).toEqual(enemyCellAt(e, t));
        expect(enemyCellAt(e, t + 7 * enemyPeriod(e))).toEqual(enemyCellAt(e, t));
      }
    }
  });

  it('a wisp walks to the end and back; a crawler goes round and round', () => {
    const walk = (e: Enemy, steps: number) =>
      Array.from({ length: steps }, (_, i) => key(enemyCellAt({ ...e, phase: 0 }, i * e.stepMs)));
    const p = wisp.path.map(key);
    expect(walk(wisp, 9)).toEqual([p[0], p[1], p[2], p[3], p[4], p[3], p[2], p[1], p[0]]);
    const q = crawler.path.map(key);
    expect(walk(crawler, 9)).toEqual([...q, q[0]]);
  });

  it('never skips a cell', () => {
    for (const e of [wisp, crawler]) {
      let prev = enemyCellAt(e, 0);
      for (let t = 5; t < enemyPeriod(e) * 2; t += 5) {
        const now = enemyCellAt(e, t);
        if (now !== prev) expect(adjacent(now, prev)).toBe(true);
        prev = now;
      }
    }
  });

  it('draws the body inside the lethal cell, moving without jumps', () => {
    for (const e of [wisp, crawler]) {
      let prev = enemyRender(e, 0);
      for (let t = 0; t < enemyPeriod(e) * 2; t += 5) {
        const pose = enemyRender(e, t);
        const cell = enemyCellAt(e, t);
        expect(Math.abs(pose.x - cell.x)).toBeLessThanOrEqual(0.5 + 1e-9);
        expect(Math.abs(pose.y - cell.y)).toBeLessThanOrEqual(0.5 + 1e-9);
        expect(Math.hypot(pose.x - prev.x, pose.y - prev.y)).toBeLessThan(0.05);
        expect(Math.hypot(pose.dx, pose.dy)).toBeLessThanOrEqual(1 + 1e-9);
        prev = pose;
      }
    }
  });
});

describe('enemy gating + budget', () => {
  it('introduces one creature at a time', () => {
    expect(unlockedEnemies(2)).toEqual([]);
    expect(unlockedEnemies(3)).toEqual(['wisp']);
    expect(unlockedEnemies(7)).toEqual(['wisp']);
    expect(unlockedEnemies(8)).toEqual(['wisp', 'crawler']);
  });

  it('keeps debut chambers light, then ramps to a cap', () => {
    expect([0, 1, 2].map(enemyBudget)).toEqual([0, 0, 0]);
    expect(enemyBudget(3)).toBe(1);
    expect(enemyBudget(8)).toBe(1);
    expect(enemyBudget(9)).toBe(2);
    for (let i = 9; i < 60; i++) expect(enemyBudget(i + 1)).toBeGreaterThanOrEqual(enemyBudget(i));
    expect(enemyBudget(200)).toBe(4);
  });

  it('spawns within budget and kind, and each creature debuts alone', () => {
    chambers.forEach((level, idx) => {
      expect(level.enemies.length).toBeLessThanOrEqual(enemyBudget(idx));
      for (const e of level.enemies) expect(unlockedEnemies(idx)).toContain(e.kind);
    });
    expect(chambers[3].enemies.map((e) => e.kind)).toEqual(['wisp']);
    expect(chambers[8].enemies.map((e) => e.kind)).toEqual(['crawler']);
  });

  it('actually populates the crypt: fairness checks do not leave it empty', () => {
    const wanted = chambers.reduce((n, _, idx) => n + enemyBudget(idx), 0);
    const placed = chambers.reduce((n, l) => n + l.enemies.length, 0);
    expect(placed).toBeGreaterThanOrEqual(wanted * 0.8);
  });
});

/** The rules every patrol must respect, whatever generator made the board. */
function expectLegalPatrols(level: LevelData): void {
  const { grid, start, exit, stars, hazards, enemies } = level;
  const reserved = new Set([start, exit, ...stars].map(key));
  for (const h of hazards) {
    for (let t = 0; t < h.period; t += 10) for (const c of hazardCellsAt(h, t)) reserved.add(key(c));
  }
  for (const e of enemies) {
    expect(new Set(e.path.map(key)).size).toBe(e.path.length);
    e.path.forEach((c, i) => {
      expect(grid[c.y]?.[c.x] ?? W).not.toBe(W);
      if (i > 0 || e.closed) expect(adjacent(c, e.path.at(i - 1)!)).toBe(true);
      expect(reserved.has(key(c))).toBe(false);
    });
    const bends = e.path.some((c, i) => i >= 2 && c.x !== e.path[i - 2].x && c.y !== e.path[i - 2].y);
    expect(bends).toBe(true); // walking round corners is what sets a creature apart from a saw
    for (const c of e.path) reserved.add(key(c)); // the next patrol may not share its cells
  }
}

describe('placeEnemies', () => {
  it('walks connected open floor, off the start, exit, stars, traps and other patrols', () => {
    for (const { level } of populated) expectLegalPatrols(level);
  });

  it('is deterministic, and neither reads nor changes anything but the finished level', () => {
    for (const idx of [3, 8, 13, 24]) {
      const { enemies, ...rest } = buildLevel(idx, undefined, 'rooms');
      const bare: LevelData = { ...rest, enemies: [] };
      const before = structuredClone(bare);
      expect(placeEnemies(bare, idx)).toEqual(enemies);
      expect(bare).toEqual(before);
    }
  });

  it('puts every enemy in the way of a player going for the stars', () => {
    let relevant = 0;
    for (const { level } of populated) {
      const run = solveTimed(buildSlideMap(level), new ThreatTimeline(level.cols))!;
      const crossed = new Set(run.flatMap((m) => m.slide.cells));
      relevant += level.enemies.filter((e) => e.path.some((c) => crossed.has(c.y * level.cols + c.x))).length;
    }
    const total = populated.reduce((n, { level }) => n + level.enemies.length, 0);
    // The run used here ignores traps; placement follows one that does not, so a few may differ.
    expect(relevant / total).toBeGreaterThan(0.9);
  });

  it('works on boards from any generator (a chain of small rooms, 11 wide)', () => {
    let placed = 0;
    let boards = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const level = roomChain(seed);
      if (!isWinnable(level)) continue;
      boards++;
      level.enemies = placeEnemies(level, 20);
      placed += level.enemies.length;
      expectLegalPatrols(level);
      if (level.enemies.length) expect(solveTimed(buildSlideMap(level), threatsOf(level))).not.toBeNull();
    }
    expect(boards).toBeGreaterThan(10);
    expect(placed / boards).toBeGreaterThan(2);
  });
});

/** A board unlike the current generator's: rooms stacked top to bottom, joined by 1-wide passages. */
function roomChain(seed: number): LevelData {
  const rng = mulberry32(seed);
  const cols = 11;
  const grid: Grid = [Array(cols).fill(W)];
  const row = (): Grid[number] => {
    const r = Array(cols).fill(W);
    grid.push(r);
    return r;
  };
  const start = { x: 1 + rint(rng, 9), y: 1 };
  let door = start.x;
  row()[door] = FLOOR;
  const rooms = 6;
  for (let i = 0; i < rooms; i++) {
    const w = 4 + rint(rng, 5);
    const x0 = Math.max(1, Math.min(cols - 1 - w, door - rint(rng, w)));
    const h = 3 + rint(rng, 3);
    for (let y = 0; y < h; y++) row().fill(FLOOR, x0, x0 + w);
    if (w > 4 && h > 3) grid[grid.length - 2][x0 + 1 + rint(rng, w - 2)] = W; // a pillar
    door = rng() < 0.5 ? x0 : x0 + w - 1; // in a corner, where a slide along the floor lines up
    for (let y = 0; y < 2; y++) row()[door] = FLOOR;
  }
  const exit = { x: door, y: grid.length - 1 };
  row();
  const route = buildRoute(grid, start.x, start.y);
  const stops = [...new Map(route.stops.map((s) => [key(s), s])).values()].filter(
    (s) => key(s) !== key(start) && key(s) !== key(exit),
  );
  const stars = [0.3, 0.6, 0.9].map((f) => ({ ...stops[Math.floor(f * stops.length)] }));
  for (const c of route.cells) grid[c.y][c.x] = DOT;
  for (const s of stars) grid[s.y][s.x] = STAR;
  grid[exit.y][exit.x] = EXIT;
  grid[start.y][start.x] = FLOOR;
  return { grid, cols, rows: grid.length, start, exit, stars, spikes: [], hazards: [], enemies: [], dotsTotal: 0 };
}

// ---------------------------------------------------------------------------------------------
// Runtime: the real movement code, driven frame by frame like loop.ts does
// ---------------------------------------------------------------------------------------------

function makeGame(level: LevelData, player: Vec = level.start): Game {
  return {
    state: 'playing',
    level: structuredClone(level),
    player: { ...player },
    moving: null,
    moveTimer: 0,
    dotsLeft: level.dotsTotal,
    starsGot: 0,
    hazardClock: 0,
  } as unknown as Game;
}

function makeHandlers(game: Game): MovementHandlers & { cause?: string } {
  const h: MovementHandlers & { cause?: string } = {
    onStarsChanged() {},
    onDie(cause) {
      h.cause = cause;
      game.state = 'dead';
      game.moving = null;
    },
    onWin() {
      game.state = 'win';
      game.moving = null;
    },
  };
  return h;
}

function frame(game: Game, h: MovementHandlers, dt: number): void {
  if (game.state !== 'playing') return;
  game.hazardClock += dt;
  if (game.moving) {
    game.moveTimer += dt;
    while (game.moveTimer >= MOVE_INTERVAL && game.moving) {
      game.moveTimer -= MOVE_INTERVAL;
      stepSlide(game, h);
    }
  }
  checkHazards(game, h);
}

/** Play a planned run with a player who launches at a random point of each window. */
function playRun(level: LevelData, run: Move[], reaction: number, seed: number) {
  const rng = mulberry32(seed);
  const dt = 1000 / 60;
  const game = makeGame(level);
  const h = makeHandlers(game);
  for (const { slide, launch } of run) {
    const at = launch * TICK_MS + rng() * ((reaction - 1) * TICK_MS - dt);
    while (game.state === 'playing' && (game.moving || game.hazardClock < at)) frame(game, h, dt);
    tryStartMove(game, slide.dx, slide.dy, h);
  }
  while (game.state === 'playing' && game.moving) frame(game, h, dt);
  return { state: game.state, stars: game.starsGot, cause: h.cause };
}

describe('fairness with everything moving', () => {
  it.each<Layout>(['rooms', 'ascent', 'descent', 'serpent'])(
    'every populated chamber can be won with all 3 stars, whenever the player sets off: %s',
    (layout) => {
      const levels =
        layout === 'rooms' ? chambers : Array.from({ length: 30 }, (_, i) => buildLevel(i, undefined, layout));
      for (const { level, idx } of withEnemies(levels)) {
        const map = buildSlideMap(level);
        // A chamber whose traps alone are tight is held to the slack it has (see placeEnemies).
        const reaction = solveTimed(map, threatsOf({ ...level, enemies: [] })) ? REACTION_TICKS : REACTION_TICKS / 2;
        const threats = threatsOf(level, reaction);
        for (const from of [0, 97, 291, 582]) {
          const run = solveTimed(map, threats, from);
          expect(run, `chamber ${idx} from tick ${from}`).not.toBeNull();
          // ...and the proof holds in the real game, for a player with human timing.
          for (const seed of [1, 2, 3]) {
            expect(playRun(level, run!, reaction, seed), `chamber ${idx} from tick ${from}`).toEqual({
              state: 'win',
              stars: 3,
              cause: undefined,
            });
          }
        }
      }
    },
    30_000,
  );

  it.each<Layout>(['rooms', 'ascent'])(
    'no patrol seals off a dot, or the way back to one: %s',
    (layout) => {
      const levels =
        layout === 'rooms' ? chambers : Array.from({ length: CHAMBERS }, (_, i) => buildLevel(i, undefined, layout));
      for (const { level, idx } of withEnemies(levels)) {
        const map = buildSlideMap(level);
        const bare = { ...level, enemies: [] };
        const reaction = solveTimed(map, threatsOf(bare)) ? REACTION_TICKS : REACTION_TICKS / 2;
        const open = roundTrips(map, threatsOf(bare, reaction)).size;
        expect(roundTrips(map, threatsOf(level, reaction)).size, `chamber ${idx}`).toBe(open);
        if (layout === 'rooms') continue;
        // on a climb nothing is out of reach to begin with, so every last dot can be taken
        const floor = level.grid.flat().filter((t) => t !== W).length;
        expect(open, `chamber ${idx}`).toBe(floor);
      }
    },
    30_000,
  );

  it('never threatens the entrance', () => {
    for (const { level } of populated) {
      for (const e of level.enemies) {
        for (const c of e.path) {
          expect(Math.abs(c.x - level.start.x) + Math.abs(c.y - level.start.y)).toBeGreaterThan(3);
        }
      }
    }
  });
});

describe('roundTrips', () => {
  // S is the entrance; the lane on the right is the only way up to row 1 and the portal.
  const board = ['#######', '#E....#', '#####.#', '#S....#', '#######'];
  const level = {
    grid: board.map((r) => [...r].map((c) => (c === '#' ? W : c === 'E' ? EXIT : c === 'S' ? FLOOR : DOT))),
    rows: 5,
    cols: 7,
    start: { x: 1, y: 3 },
    exit: { x: 1, y: 1 },
    stars: [],
    spikes: [],
    hazards: [],
    enemies: [],
    dotsTotal: 9,
  } as LevelData;
  const swept = (lethal: (ms: number) => Vec[]) => {
    const t = new ThreatTimeline(level.cols);
    t.add(lethal);
    return roundTrips(buildSlideMap(level), t);
  };

  it('reaches the whole floor when nothing is in the way', () => {
    expect(swept(() => []).size).toBe(11);
  });

  it('counts what can be swept in time, and leaves out what is sealed off', () => {
    const gate = { x: 5, y: 2 };
    expect(swept((ms) => (ms % 2000 < 1000 ? [gate] : [])).size).toBe(11); // it opens now and then
    const shut = swept(() => [gate]);
    expect([...shut].every((c) => c >= 3 * level.cols)).toBe(true);
    expect(shut.size).toBe(5);
  });

  it('leaves out a place there is no coming back from', () => {
    // open for the first moment only: time enough to go up, never to come down again
    const oneWay = swept((ms) => (ms < 800 ? [] : [{ x: 5, y: 2 }]));
    expect(oneWay.size).toBe(5);
  });
});

describe('enemy collision', () => {
  // One corridor, x = 1..10, haunted from x = 3 to x = 8.
  const corridor = (phase: number): LevelData => {
    const cols = 12;
    const open = [W, ...Array(10).fill(FLOOR), W] as Grid[number];
    const grid: Grid = [Array(cols).fill(W), open, Array(cols).fill(W)];
    const path = Array.from({ length: 6 }, (_, i) => ({ x: 3 + i, y: 1 }));
    const enemies: Enemy[] = [{ kind: 'wisp', path, closed: false, stepMs: WISP_STEP, phase }];
    const none = { x: -1, y: -1 };
    return { grid, cols, rows: 3, start: { x: 1, y: 1 }, exit: none, stars: [], spikes: [], hazards: [], enemies, dotsTotal: 0 };
  };

  it('kills a player standing still when the creature walks onto them', () => {
    const game = makeGame(corridor(0), { x: 5, y: 1 });
    const h = makeHandlers(game);
    for (let i = 0; i < 20; i++) frame(game, h, 16);
    expect(game.state).toBe('playing'); // it is on its way, 320 ms in
    for (let i = 0; i < 20; i++) frame(game, h, 16);
    expect(h.cause).toBe('enemy');
  });

  it('cannot be glided through head-on, at any phase or frame rate (no swapping cells)', () => {
    for (const dt of [8, 1000 / 60, 1000 / 30, 50]) {
      for (let phase = 0; phase < 1; phase += 0.004) {
        const game = makeGame(corridor(phase));
        const h = makeHandlers(game);
        tryStartMove(game, 1, 0, h);
        while (game.state === 'playing' && game.moving) frame(game, h, dt);
        expect(h.cause, `dt ${dt} phase ${phase}`).toBe('enemy');
      }
    }
  });

  it('does not kill a player who slips in right behind it', () => {
    // It has just stepped out of the corridor's last cell into a side alcove, and stays there for
    // longer than the glide takes.
    const level = corridor(0.3);
    level.grid[1][5] = W;
    level.grid[0][4] = FLOOR;
    level.enemies[0].path = [
      { x: 4, y: 1 },
      { x: 4, y: 0 },
    ];
    const game = makeGame(level);
    const h = makeHandlers(game);
    tryStartMove(game, 1, 0, h);
    while (game.state === 'playing' && game.moving) frame(game, h, 10);
    expect(game.player).toEqual({ x: 4, y: 1 });
    expect(game.state).toBe('playing');
  });
});
