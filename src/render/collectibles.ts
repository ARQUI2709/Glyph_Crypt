import type { Theme } from './theme';
import { drawSprite, glowSprite, makeSprite, softFade, type Sprite } from './layer';
import { starPath } from './stars';

const GOLD = '255,203,61';

/**
 * How strongly the shimmer lights a dot (0..1). The crest runs along the PATH, not across the
 * screen: `dist` is the walking distance to the exit, so the light always travels that way.
 */
export function shimmer(dist: number, t: number): number {
  const s = 0.5 + 0.5 * Math.sin(dist * 0.55 + t / 430);
  return s ** 6;
}

/** Dots and big stars, painted once per cell size and blitted from then on. */
export class Collectibles {
  private key = '';
  private dot!: Sprite;
  private glint!: Sprite;
  private halo!: Sprite;
  private star!: Sprite;
  private spark!: Sprite;

  ensure(theme: Theme, cell: number, dpr: number): void {
    const key = `${theme.zone}|${cell}|${dpr}`;
    if (key === this.key) return;
    this.key = key;

    this.dot = makeSprite(cell * 0.2, dpr, (ctx) => {
      ctx.fillStyle = softFade(ctx, cell * 0.2, GOLD, 0.35);
      ctx.fillRect(-cell, -cell, cell * 2, cell * 2);
      ctx.fillStyle = 'rgba(255,214,110,0.92)';
      starPath(ctx, 0, 0, cell * 0.095, cell * 0.042, 4);
      ctx.fill();
    });
    this.glint = makeSprite(cell * 0.34, dpr, (ctx) => {
      ctx.fillStyle = softFade(ctx, cell * 0.34, GOLD, 0.6);
      ctx.fillRect(-cell, -cell, cell * 2, cell * 2);
      ctx.fillStyle = '#fff3cf';
      starPath(ctx, 0, 0, cell * 0.15, cell * 0.045, 4);
      ctx.fill();
    });
    this.spark = makeSprite(cell * 0.1, dpr, (ctx) => {
      ctx.fillStyle = softFade(ctx, cell * 0.1, '255,240,200', 1);
      ctx.fillRect(-cell, -cell, cell * 2, cell * 2);
    });
    // light pooled on the floor under a star
    this.halo = glowSprite(cell * 0.95, dpr, GOLD, 0.5);
    this.star = makeSprite(cell * 0.46, dpr, (ctx) => paintStar(ctx, theme, cell));
  }

  drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, dist: number, t: number): void {
    const s = shimmer(dist, t);
    ctx.globalAlpha = 0.72 + 0.28 * s;
    drawSprite(ctx, this.dot, x, y);
    if (s > 0.04) {
      ctx.globalAlpha = s;
      drawSprite(ctx, this.glint, x, y, 0.7 + 0.3 * s);
    }
    ctx.globalAlpha = 1;
  }

  /** A big star hovering over its own pool of light. (x,y) is the cell centre. */
  drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, cell: number): void {
    // neighbours must not beat in unison
    const p = t / 900 + x * 0.7 + y * 1.3;
    const bob = Math.sin(p) * cell * 0.045;
    ctx.globalAlpha = 0.78 + 0.22 * Math.sin(p * 1.4);
    drawSprite(ctx, this.halo, x, y);
    // a thin ring breathing outward on the floor
    const ring = (p * 0.45) % 1;
    ctx.globalAlpha = 0.4 * (1 - ring) * Math.min(1, ring * 5);
    ctx.strokeStyle = `rgb(${GOLD})`;
    ctx.lineWidth = cell * 0.03;
    ctx.beginPath();
    ctx.arc(x, y, cell * (0.3 + 0.16 * ring), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const sway = Math.sin(p * 0.8) * 0.16;
    const c = Math.cos(sway);
    const s = Math.sin(sway);
    ctx.save();
    ctx.transform(c, s, -s, c, x, y + bob);
    drawSprite(ctx, this.star, 0, 0, 1 + 0.03 * Math.sin(p * 1.4));
    ctx.restore();

    for (let i = 0; i < 2; i++) {
      const a = p * 0.9 + i * Math.PI;
      ctx.globalAlpha = 0.45 + 0.45 * Math.sin(p * 3 + i * 2);
      drawSprite(ctx, this.spark, x + Math.cos(a) * cell * 0.38, y + bob + Math.sin(a) * cell * 0.34);
    }
    ctx.globalAlpha = 1;
  }
}

/** A cut-gem star: every arm has a lit and a shaded facet, inside one soft rounded silhouette. */
function paintStar(ctx: CanvasRenderingContext2D, theme: Theme, cell: number): void {
  const R = cell * 0.31;
  const r = cell * 0.15;
  ctx.lineJoin = 'round';
  // thin dark edge so it stands off its own glow
  ctx.strokeStyle = 'rgba(60,34,0,0.55)';
  ctx.lineWidth = cell * 0.13;
  starPath(ctx, 0, 0, R, r);
  ctx.stroke();
  ctx.strokeStyle = theme.gold;
  ctx.fillStyle = theme.gold;
  ctx.lineWidth = cell * 0.075;
  starPath(ctx, 0, 0, R, r);
  ctx.stroke();
  ctx.fill();
  for (let i = 0; i < 10; i++) {
    const at = (k: number): [number, number] => {
      const a = (Math.PI / 5) * k - Math.PI / 2;
      const q = k % 2 ? r : R;
      return [Math.cos(a) * q, Math.sin(a) * q];
    };
    ctx.fillStyle = i % 2 ? 'rgba(255,246,214,0.62)' : 'rgba(196,120,8,0.42)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(...at(i));
    ctx.lineTo(...at(i + 1));
    ctx.closePath();
    ctx.fill();
  }
}
