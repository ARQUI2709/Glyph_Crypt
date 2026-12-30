import type { Game } from './state';
import type { Enemy } from '../core/types';
import { W, FLOOR, DOT, STAR } from '../core/types';
import { hazardCellsAt } from '../core/hazards';
import { enemyCellAt } from '../core/enemies';
import { blip } from '../audio/blip';

/** What killed the player — lets the death screen say something useful. */
export type DeathCause = 'spike' | 'hazard' | 'enemy';

export interface MovementHandlers {
  onStarsChanged(): void;
  onDie(cause?: DeathCause): void;
  onWin(): void;
  /** The player entered a new cell (drives the journey progress bar). */
  onAdvance?(): void;
}

function isWall(game: Game, x: number, y: number): boolean {
  const { grid, rows, cols } = game.level;
  return x < 0 || y < 0 || x >= cols || y >= rows || grid[y][x] === W;
}

/**
 * Attempt a move in (dx,dy). The player may always try any direction (rule 7): if the immediate
 * neighbor is a plain wall nothing happens, but if that wall face is spiked the tap is lethal.
 * Otherwise the slide begins.
 */
export function tryStartMove(game: Game, dx: number, dy: number, h: MovementHandlers): void {
  if (game.state !== 'playing' || game.moving) return;
  if (isWall(game, game.player.x + dx, game.player.y + dy)) {
    // Tapping into a wall is a no-op — unless its facing edge is spiked, which kills.
    if (hitsSpike(game, game.player.x, game.player.y, dx, dy)) h.onDie('spike');
    return;
  }
  game.moving = { dx, dy };
  game.moveTimer = 0;
}

/** Advance one cell along the current slide, or stop at a wall. */
export function stepSlide(game: Game, h: MovementHandlers): void {
  if (!game.moving) return;
  const { dx, dy } = game.moving;
  const nx = game.player.x + dx;
  const ny = game.player.y + dy;
  if (isWall(game, nx, ny)) {
    game.moving = null;
    // We stopped against this wall — die if its facing edge is spiked.
    if (hitsSpike(game, game.player.x, game.player.y, dx, dy)) h.onDie('spike');
    return;
  }
  game.player.x = nx;
  game.player.y = ny;
  onEnter(game, h);
}

/** True if a spiked wall face guards stopping at (x,y) after sliding in (dx,dy). */
function hitsSpike(game: Game, x: number, y: number, dx: number, dy: number): boolean {
  return game.level.spikes.some((s) => s.x === x && s.y === y && s.dx === dx && s.dy === dy);
}

/** Resolve the tile the player just entered: pickups, death, win. */
export function onEnter(game: Game, h: MovementHandlers): void {
  const { grid, exit } = game.level;
  const t = grid[game.player.y][game.player.x];
  h.onAdvance?.();
  if (t === DOT) {
    grid[game.player.y][game.player.x] = FLOOR;
    game.dotsLeft--;
    blip(660, 0.05);
  } else if (t === STAR) {
    grid[game.player.y][game.player.x] = FLOOR;
    game.starsGot++;
    h.onStarsChanged();
    blip(990, 0.12);
  }
  if (checkHazards(game, h)) return;
  // Reaching the exit always wins — stars are an optional bonus, not a gate.
  if (game.player.x === exit.x && game.player.y === exit.y) {
    h.onWin();
  }
}

/** The longest a single frame may advance the clock (see the `dt` cap in loop.ts). */
const MAX_FRAME_MS = 50;

/**
 * Does the enemy touch the player right now? Either it is on the player's cell, or the two have
 * just traded cells: gliding head-on, the player can step a→b in the very frame the enemy steps
 * b→a, so at no check do they share a cell even though they passed through each other.
 *
 * Looking back one frame is exact, not just cautious: had the trade happened any earlier, the two
 * would have shared a cell at the previous check and the player would already be dead.
 */
function touchesEnemy(game: Game, e: Enemy): boolean {
  const { x, y } = game.player;
  const now = enemyCellAt(e, game.hazardClock);
  if (now.x === x && now.y === y) return true;
  if (!game.moving) return false;
  if (now.x !== x - game.moving.dx || now.y !== y - game.moving.dy) return false;
  const before = enemyCellAt(e, game.hazardClock - MAX_FRAME_MS);
  return before.x === x && before.y === y;
}

/**
 * Kill the player if they touch a lethal hazard cell or an enemy. Called both on entering a tile
 * and every frame from the loop (so a danger moving onto a still player also connects). Returns
 * true if it triggered death.
 */
export function checkHazards(game: Game, h: MovementHandlers): boolean {
  if (game.state !== 'playing') return false;
  const { x, y } = game.player;
  for (const hz of game.level.hazards) {
    for (const c of hazardCellsAt(hz, game.hazardClock)) {
      if (c.x === x && c.y === y) {
        h.onDie('hazard');
        return true;
      }
    }
  }
  for (const e of game.level.enemies) {
    if (touchesEnemy(game, e)) {
      h.onDie('enemy');
      return true;
    }
  }
  return false;
}
