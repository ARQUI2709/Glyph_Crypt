import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startLoop } from '../src/game/loop';
import { MAX_FRAME_MS } from '../src/game/constants';
import type { Game } from '../src/game/state';
import type { Renderer } from '../src/render/canvas';

describe('startLoop', () => {
  let frame: (ts: number) => void;
  let now = 0;
  const draw = vi.fn();
  const game = { level: { hazards: [], enemies: [] }, player: { x: 0, y: 0 }, moving: null } as unknown as Game;
  /** Run `n` frames of `ms` each; returns how many of them were drawn. */
  const run = (n: number, ms = 16) => {
    draw.mockClear();
    for (let i = 0; i < n; i++) frame((now += ms));
    return draw.mock.calls.length;
  };

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (f: typeof frame) => ((frame = f), 1));
    game.state = 'playing';
    game.hazardClock = 0;
    startLoop(game, { draw } as unknown as Renderer, { onStarsChanged() {}, onDie() {}, onWin() {} });
    frame((now += 1000));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('never lets one frame advance the clock by more than the cap (a tab left and reopened)', () => {
    game.hazardClock = 0;
    run(1, 60_000);
    expect(game.hazardClock).toBe(MAX_FRAME_MS);
  });

  it.each(['dead', 'win'] as const)('lets the picture settle after the run ends (%s), then rests', (end) => {
    run(3);
    game.state = end;
    const clock = game.hazardClock;
    const drawn = run(100);
    expect(drawn).toBeGreaterThan(20);
    expect(drawn).toBeLessThan(60);
    expect(game.hazardClock).toBe(clock); // the world itself has stopped
    expect(run(10)).toBe(0);
  });

  it('draws nothing behind the map', () => {
    run(3);
    game.state = 'map';
    expect(run(10)).toBe(0);
  });
});
