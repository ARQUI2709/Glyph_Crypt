import { describe, it, expect, vi } from 'vitest';
import { PlayerFx } from '../src/render/player';
import { Trail, TRAIL_LIFE, TRAIL_STEP, type Stroke } from '../src/render/player-trail';
import { launchEase, stepSpring } from '../src/render/player-motion';
import { stepSlide, tryStartMove, type MovementHandlers } from '../src/game/movement';
import { MOVE_INTERVAL } from '../src/game/constants';
import type { Game } from '../src/game/state';
import type { Tile } from '../src/core/types';

const CELL = 36;
const handlers: MovementHandlers = { onStarsChanged: vi.fn(), onDie: vi.fn(), onWin: vi.fn() };

/** A chamber drawn as text, with the player resting at (1,1). */
function makeLevel(rows: string[]): Game['level'] {
  return {
    grid: rows.map((r) => r.split('') as Tile[]),
    rows: rows.length,
    cols: rows[0].length,
    start: { x: 1, y: 1 },
    exit: { x: 0, y: 0 },
    spikes: [],
    hazards: [],
    enemies: [],
  } as unknown as Game['level'];
}

// a 7-cell corridor to the right, then 3 cells down at its far end
const L_SHAPE = ['#########', '#       #', '####### #', '####### #', '####### #', '#########'];

function makeGame(rows = L_SHAPE): Game {
  return {
    state: 'playing',
    moving: null,
    moveTimer: 0,
    player: { x: 1, y: 1 },
    starsGot: 0,
    dotsLeft: 10,
    cell: CELL,
    level: makeLevel(rows),
  } as unknown as Game;
}

/** One frame exactly as the loop and renderer run it: advance the slide, then interpolate. */
function frame(game: Game, fx: PlayerFx, dt: number): void {
  if (game.moving) {
    game.moveTimer += dt;
    while (game.moving && game.moveTimer >= MOVE_INTERVAL) {
      game.moveTimer -= MOVE_INTERVAL;
      stepSlide(game, handlers);
    }
  }
  const m = game.moving;
  const back = m ? 1 - Math.min(1, game.moveTimer / MOVE_INTERVAL) : 0;
  const x = game.player.x - (m ? m.dx * back : 0);
  const y = game.player.y - (m ? m.dy * back : 0);
  fx.update(game, dt, (x + 0.5) * CELL, (y + 0.5) * CELL);
}

const last = (a: number[]) => a[a.length - 1];
const endOf = (s: Stroke) => ({ x: s.x + s.dx * last(s.dist), y: s.y + s.dy * last(s.dist) });
const largestGap = (s: Stroke) => Math.max(0, ...s.dist.slice(1).map((d, i) => d - s.dist[i]));

describe('Trail', () => {
  it('fills in the cells a long frame skipped, in space and time', () => {
    const t = new Trail();
    t.begin(1.5, 1.5, 1, 0, 0);
    t.extend(4, 100);
    const [s] = t.strokes;
    expect(largestGap(s)).toBeLessThanOrEqual(TRAIL_STEP + 1e-9);
    expect(last(s.dist)).toBe(4);
    expect(s.time[Math.round(s.dist.length / 2)]).toBeGreaterThan(20);
    for (let i = 1; i < s.time.length; i++) expect(s.time[i]).toBeGreaterThan(s.time[i - 1]);
  });

  it('keeps the same sample budget however fast the screen refreshes', () => {
    const t = new Trail();
    t.begin(0, 0, 0, 1, 0);
    for (let i = 1; i <= 400; i++) t.extend(i * 0.02, i);
    expect(largestGap(t.strokes[0])).toBeLessThanOrEqual(TRAIL_STEP + 1e-9);
    expect(t.strokes[0].dist.length).toBeLessThan((2 * 8) / TRAIL_STEP + 2);
  });

  it('shortens from the tail and then disappears', () => {
    const t = new Trail();
    t.begin(0, 0, 1, 0, 0);
    t.extend(5, 200);
    t.prune(TRAIL_LIFE + 100);
    expect(t.strokes[0].dist[0]).toBeGreaterThan(2);
    expect(last(t.strokes[0].dist)).toBe(5);
    t.prune(TRAIL_LIFE + 200);
    expect(t.strokes).toHaveLength(0);
  });
});

describe('motion maths', () => {
  it('springs land in the same place whatever the frame rate', () => {
    const slow = { value: -0.3, velocity: 0.001 };
    const fast = { ...slow };
    stepSpring(slow, 0.2, 0.03, 0.4, 96);
    for (let i = 0; i < 12; i++) stepSpring(fast, 0.2, 0.03, 0.4, 8);
    expect(fast.value).toBeCloseTo(slow.value, 10);
    expect(fast.velocity).toBeCloseTo(slow.velocity, 10);
    stepSpring(fast, 0.2, 0.03, 0.4, 5000);
    expect(fast.value).toBeCloseTo(0.2, 6);
  });

  it('eases the launch forward only, and rejoins the real slide', () => {
    expect(launchEase(-1)).toBe(0);
    let prev = 0;
    for (let raw = -1; raw <= 3; raw += 0.05) {
      const d = launchEase(raw);
      expect(d).toBeGreaterThanOrEqual(prev);
      expect(d - Math.max(0, raw)).toBeLessThanOrEqual(0.25 + 1e-9);
      prev = d;
    }
    expect(launchEase(1)).toBe(1);
    expect(launchEase(2.4)).toBe(2.4);
  });
});

describe('PlayerFx', () => {
  for (const dt of [4, 16.67, 50]) {
    it(`leaves a gap-free wake joined at the corner (dt ${dt} ms)`, () => {
      const game = makeGame();
      const fx = new PlayerFx();
      frame(game, fx, dt);
      tryStartMove(game, 1, 0, handlers);
      let x = fx.x;
      while (game.moving) {
        frame(game, fx, dt);
        expect(fx.x).toBeGreaterThanOrEqual(x); // never hops back at launch
        x = fx.x;
      }
      expect([fx.x, fx.y]).toEqual([7.5, 1.5]);
      tryStartMove(game, 0, 1, handlers);
      frame(game, fx, dt);
      frame(game, fx, dt);
      const [across, down] = fx.trail.strokes;
      expect(endOf(across)).toEqual({ x: 7.5, y: 1.5 });
      expect({ x: down.x, y: down.y }).toEqual({ x: 7.5, y: 1.5 });
      expect(endOf(down).y).toBeCloseTo(fx.y);
      for (const s of fx.trail.strokes) expect(largestGap(s)).toBeLessThanOrEqual(TRAIL_STEP + 1e-9);
    });
  }

  it('finds the corner when a stop and a turn fall inside the same frame', () => {
    const game = makeGame();
    const fx = new PlayerFx();
    frame(game, fx, 16);
    tryStartMove(game, 1, 0, handlers);
    for (let i = 0; i < 4; i++) frame(game, fx, 50);
    // the slide ends and the next one begins without a frame at rest in between
    while (game.moving) stepSlide(game, handlers);
    tryStartMove(game, 0, 1, handlers);
    frame(game, fx, 50);
    expect(endOf(fx.trail.strokes[0])).toEqual({ x: 7.5, y: 1.5 });
    expect(fx.trail.strokes[1]).toMatchObject({ x: 7.5, y: 1.5, dx: 0, dy: 1 });
  });

  it('rests exactly on its cell and lets every effect die out', () => {
    const game = makeGame();
    const fx = new PlayerFx();
    frame(game, fx, 16);
    tryStartMove(game, 1, 0, handlers);
    do frame(game, fx, 16);
    while (game.moving);
    expect(fx.settled).toBe(false);
    expect(fx.sparks.alive).toBeGreaterThan(0);
    for (let t = 0; t < 700; t += 16) frame(game, fx, 16);
    expect(fx.settled).toBe(true);
    expect([fx.x, fx.y]).toEqual([7.5, 1.5]);
  });

  it('starts clean on a new chamber or a retry, even mid-slide', () => {
    const game = makeGame();
    const fx = new PlayerFx();
    frame(game, fx, 16);
    tryStartMove(game, 1, 0, handlers);
    for (let i = 0; i < 8; i++) frame(game, fx, 16);
    expect(fx.trail.strokes).toHaveLength(1);
    game.level = makeLevel(L_SHAPE);
    game.player = { x: 1, y: 1 };
    game.moving = null;
    game.moveTimer = 0;
    frame(game, fx, 16);
    expect(fx.trail.strokes).toHaveLength(0);
    expect(fx.sparks.alive).toBe(0);
    expect([fx.x, fx.y]).toEqual([1.5, 1.5]);
  });

  it('bursts into sparks when a star is collected', () => {
    const game = makeGame();
    const fx = new PlayerFx();
    frame(game, fx, 16);
    expect(fx.sparks.alive).toBe(0);
    game.starsGot++;
    frame(game, fx, 16);
    expect(fx.sparks.alive).toBe(10);
  });
});
