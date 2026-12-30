import type { VisitedCells } from './journey';
import { drawSprite, glowSprite, makeLayer, type Sprite } from './layer';
import type { Theme } from './theme';

/** How long a freshly crossed cell stays brighter before settling into its faint tint, ms. */
const LIT_FADE = 700;

/** Width (cells) and strength of each layer of light: brightest along the middle of the way, soft
 *  toward its sides. The widest stays inside its own cell, which is what lets cells be tiles. */
const PASSES = [[0.98, 0.13], [0.85, 0.1], [0.71, 0.1], [0.56, 0.1], [0.4, 0.1]];

// neighbours clockwise from the right; diagonal i lies between side i and side i + 1
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/**
 * Which neighbours a lit cell is joined to: bits 0–3 for its sides, bits 4–7 for the diagonals that
 * complete a block of four. Two cells with the same number look the same.
 */
export function litShape(lit: (x: number, y: number) => boolean, x: number, y: number): number {
  let shape = 0;
  for (let i = 0; i < 4; i++) if (lit(x + DX[i], y + DY[i])) shape |= 1 << i;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    const block = (shape >> i) & (shape >> j) & 1;
    if (block && lit(x + DX[i] + DX[j], y + DY[i] + DY[j])) shape |= 16 << i;
  }
  return shape;
}

/**
 * The journey so far: visited floor stays faintly lit in the player's own colour. By the end that
 * is most of the board, so each cell is a small picture, painted the first time its shape comes up,
 * instead of several wide strokes along the whole way in every frame.
 */
export class LitTrail {
  private key = '';
  private tiles = new Map<number, HTMLCanvasElement>();
  private flash!: Sprite;

  /** Light the visited cells of a window of the board. `t` is the clock `visited` was fed with. */
  draw(
    ctx: CanvasRenderingContext2D,
    visited: VisitedCells,
    theme: Theme,
    cell: number,
    dpr: number,
    t: number,
    [x0, y0, x1, y1]: readonly [number, number, number, number],
  ): void {
    const key = `${theme.neon}|${cell}|${dpr}`;
    if (key !== this.key) {
      this.key = key;
      this.tiles.clear();
      this.flash = glowSprite(cell * 0.8, dpr, theme.neonRgb, 0.3);
    }
    const lit = (x: number, y: number) => visited.has(x, y);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!lit(x, y)) continue;
        const crumb = visited.hadDot(x, y);
        const id = litShape(lit, x, y) | (crumb ? 256 : 0);
        let tile = this.tiles.get(id);
        if (!tile) this.tiles.set(id, (tile = paintTile(id, crumb, theme, cell * dpr)));
        ctx.drawImage(tile, x * cell, y * cell, cell, cell);
      }
    }
    // cells just crossed glow for a moment before settling
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const since = visited.since[y * visited.cols + x];
        if (since < 0 || t - since >= LIT_FADE) continue;
        ctx.globalAlpha = (1 - (t - since) / LIT_FADE) ** 2;
        drawSprite(ctx, this.flash, (x + 0.5) * cell, (y + 0.5) * cell);
      }
    }
    ctx.globalAlpha = 1;
  }
}

/** One lit cell, `px` device pixels wide, cut out of the light running to its lit neighbours. */
function paintTile(shape: number, crumb: boolean, theme: Theme, px: number): HTMLCanvasElement {
  const { canvas, ctx } = makeLayer(px, px);
  ctx.setTransform(px, 0, 0, px, px / 2, px / 2); // cell units around its centre
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgb(${theme.litRgb})`;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0.001, 0); // a lone cell is a round pool
  for (let i = 0; i < 4; i++) {
    if (shape & (1 << i)) {
      ctx.moveTo(0, 0);
      ctx.lineTo(DX[i], DY[i]);
    }
    if (shape & (16 << i)) {
      // the middle of four lit cells is out of reach of the lines between their centres
      const sx = DX[i] + DX[(i + 1) & 3];
      const sy = DY[i] + DY[(i + 1) & 3];
      for (const f of [1 / 3, 2 / 3]) {
        ctx.moveTo(0, sy * f);
        ctx.lineTo(sx, sy * f);
      }
    }
  }
  for (const [width, alpha] of PASSES) {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  if (crumb) {
    // a pinprick where each dot was, so the way reads as "lit", not as "gone"
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = theme.neon;
    ctx.beginPath();
    ctx.arc(0, 0, 0.035, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}
