import type { Game } from '../game/state';
import type { Theme } from './theme';

/**
 * The player glyph and its motion effects. `update` runs once per frame with the interpolated
 * centre (world px) and derives everything it needs by watching the game between frames, so the
 * game layer knows nothing about effects.
 */
export class PlayerFx {
  private x = 0;
  private y = 0;

  update(_game: Game, _dt: number, x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  /** The wake left on the floor — drawn under traps, enemies and the exit. */
  drawTrail(_ctx: CanvasRenderingContext2D, _theme: Theme, _cell: number): void {}

  /** The glyph itself — drawn last, on top of everything. */
  draw(ctx: CanvasRenderingContext2D, theme: Theme, cell: number): void {
    const { x, y } = this;
    ctx.fillStyle = theme.neon;
    ctx.shadowColor = theme.neonGlow;
    ctx.shadowBlur = cell * 0.5;
    ctx.beginPath();
    ctx.arc(x, y, cell * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = theme.ink;
    const eo = cell * 0.12;
    ctx.fillRect(x - eo - cell * 0.05, y - cell * 0.06, cell * 0.1, cell * 0.14);
    ctx.fillRect(x + eo - cell * 0.05, y - cell * 0.06, cell * 0.1, cell * 0.14);
  }
}
