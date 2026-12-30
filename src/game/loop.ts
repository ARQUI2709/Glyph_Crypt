import type { Game } from './state';
import type { MovementHandlers } from './movement';
import { stepSlide, checkHazards } from './movement';
import { MAX_FRAME_MS, MOVE_INTERVAL } from './constants';
import type { Renderer } from '../render/canvas';

/**
 * How long the picture stays alive once a run is over, ms. The world itself has stopped (its clock
 * no longer runs), but without this the glyph would freeze a cell short of what it ran into, or of
 * the portal, behind the closing screen.
 */
const AFTERGLOW_MS = 600;

/**
 * Fixed-timestep movement accumulator driving requestAnimationFrame. The player advances
 * one cell per MOVE_INTERVAL while sliding; rendering happens every frame.
 */
export function startLoop(game: Game, renderer: Renderer, handlers: MovementHandlers): void {
  let last = 0;
  let afterglow = 0;
  function frame(ts: number) {
    const dt = Math.min(MAX_FRAME_MS, ts - last);
    last = ts;
    if (game.state === 'playing') {
      game.hazardClock += dt;
      if (game.moving) {
        game.moveTimer += dt;
        while (game.moveTimer >= MOVE_INTERVAL && game.moving) {
          game.moveTimer -= MOVE_INTERVAL;
          stepSlide(game, handlers);
        }
      }
      // catch a hazard that slid onto a stationary player between moves
      checkHazards(game, handlers);
    }
    if (game.state === 'playing') afterglow = AFTERGLOW_MS;
    else if (game.state === 'dead' || game.state === 'win') afterglow -= dt;
    else afterglow = 0;
    if (afterglow > 0) renderer.draw(game, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
