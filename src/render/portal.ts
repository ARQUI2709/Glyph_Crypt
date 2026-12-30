import type { LevelData } from '../core/types';
import type { Theme } from './theme';
import { drawSprite, freeLayer, glowSprite, makeLayer, makeSprite, softFade, type Layer, type Sprite } from './layer';

const PURPLE = '177,77,255';
const PALE = '226,186,255';

/** How far the portal's light reaches along the floor, in cells. */
const REACH = 5;

/**
 * The exit: a slow vortex inside counter-rotating rings, spilling light down the corridor that
 * leads to it. It is always open, so it always looks alive.
 */
export class Portal {
  private level: LevelData | null = null;
  private key = '';
  private spill: Layer | null = null;
  private halo!: Sprite;
  private core!: Sprite;
  private swirl!: Sprite;
  private spark!: Sprite;

  /** `outline` is the floor shape in world px and `dist` the walking distance to the exit. */
  ensure(level: LevelData, outline: Path2D, dist: Int16Array, theme: Theme, cell: number, dpr: number): void {
    const key = `${theme.zone}|${cell}|${dpr}`;
    if (level === this.level && key === this.key) return;
    if (key !== this.key) this.paintSprites(cell, dpr);
    this.level = level;
    this.key = key;
    if (this.spill) freeLayer(this.spill);
    this.spill = paintSpill(level, outline, dist, cell, dpr);
  }

  private paintSprites(cell: number, dpr: number): void {
    this.halo = glowSprite(cell * 2.4, dpr, PURPLE, 0.6);
    this.core = makeSprite(cell * 0.46, dpr, (ctx) => {
      const R = cell * 0.44;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, '#7a2fd0');
      g.addColorStop(0.35, '#3d1277');
      g.addColorStop(0.8, '#16062e');
      g.addColorStop(1, '#2a0f52');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, Math.PI * 2);
      ctx.fill();
    });
    this.swirl = makeSprite(cell * 0.46, dpr, (ctx) => paintSwirl(ctx, cell * 0.43));
    this.spark = makeSprite(cell * 0.11, dpr, (ctx) => {
      ctx.fillStyle = softFade(ctx, cell * 0.11, PALE, 1);
      ctx.fillRect(-cell, -cell, cell * 2, cell * 2);
    });
  }

  /** The light on the floor and rock — below everything that moves. */
  drawLight(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, cell: number): void {
    const breath = 0.86 + 0.14 * Math.sin(t / 620);
    const s = (REACH * 2 + 1) * cell;
    ctx.globalAlpha = breath;
    if (this.spill) ctx.drawImage(this.spill.canvas, x - s / 2, y - s / 2, s, s);
    drawSprite(ctx, this.halo, x, y);
    ctx.globalAlpha = 1;
  }

  /** The gate itself, centred on (x,y). */
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, cell: number): void {
    const breath = 0.5 + 0.5 * Math.sin(t / 620);
    ctx.save();
    ctx.translate(x, y);
    drawSprite(ctx, this.core, 0, 0);

    // two copies of the same spiral at different speeds never repeat the same picture
    ctx.save();
    ctx.rotate(t / 900);
    ctx.globalAlpha = 0.9;
    drawSprite(ctx, this.swirl, 0, 0);
    ctx.rotate(t / 1400 + 1);
    ctx.globalAlpha = 0.65;
    drawSprite(ctx, this.swirl, 0, 0, 0.68);
    ctx.restore();

    // sparks being drawn in
    for (let i = 0; i < 6; i++) {
      const f = (t / 1900 + i / 6) % 1;
      const a = i * 2.4 + f * 4.2;
      const r = cell * (0.62 * (1 - f) + 0.05);
      ctx.globalAlpha = Math.min(1, f * 4) * (1 - f * f);
      drawSprite(ctx, this.spark, Math.cos(a) * r, Math.sin(a) * r, 1 - 0.5 * f);
    }

    // rings: soft wide pass under a crisp one
    ctx.lineCap = 'round';
    for (const [w, alpha] of RING_PASSES) {
      ctx.globalAlpha = alpha * (0.85 + 0.15 * breath);
      ctx.lineWidth = w * cell;
      ctx.strokeStyle = `rgb(${PURPLE})`;
      arcs(ctx, cell * 0.445, t / 1700, 3, 1.62);
      ctx.strokeStyle = `rgb(${PALE})`;
      arcs(ctx, cell * 0.355, -t / 1100, 2, 1.15);
    }

    // a ripple leaves the gate now and then: the thing you notice from the far end of a hall
    const f = (t % 2600) / 2600;
    ctx.globalAlpha = 0.6 * (1 - f) ** 2;
    ctx.strokeStyle = `rgb(${PURPLE})`;
    ctx.lineWidth = cell * 0.06 * (1 - f * 0.6);
    ctx.beginPath();
    ctx.arc(0, 0, cell * (0.46 + 1.3 * f), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

const RING_PASSES = [[0.17, 0.22], [0.055, 1]];

/** `n` equal arcs of `len` radians spread around a circle, as one stroke. */
function arcs(ctx: CanvasRenderingContext2D, r: number, rot: number, n: number, len: number): void {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i * Math.PI * 2) / n;
    ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.arc(0, 0, r, a, a + len);
  }
  ctx.stroke();
}

/** Tapering spiral arms, brightest near the middle. */
function paintSwirl(ctx: CanvasRenderingContext2D, R: number): void {
  const ARMS = 3;
  const SEGS = 26;
  ctx.lineCap = 'round';
  for (let k = 0; k < ARMS; k++) {
    for (let i = 0; i < SEGS; i++) {
      const at = (q: number): [number, number] => {
        const a = (k * Math.PI * 2) / ARMS + q * 4.4;
        const r = R * (0.08 + 0.86 * q);
        return [Math.cos(a) * r, Math.sin(a) * r];
      };
      const q = i / SEGS;
      ctx.strokeStyle = `rgba(${q < 0.4 ? PALE : PURPLE},${(0.75 * (1 - q) ** 0.8).toFixed(3)})`;
      ctx.lineWidth = R * (0.07 + 0.13 * Math.sin(Math.PI * Math.min(1, q * 1.2)));
      ctx.beginPath();
      ctx.moveTo(...at(q));
      ctx.lineTo(...at((i + 1) / SEGS));
      ctx.stroke();
    }
  }
  ctx.fillStyle = softFade(ctx, R * 0.42, '244,224,255', 0.95);
  ctx.fillRect(-R, -R, R * 2, R * 2);
}

/**
 * Purple light on the floor cells near the gate. It is clipped to the path and only reaches
 * cells within a few steps of it, so it never leaks through a wall into another corridor, where
 * it would be a false hint.
 */
function paintSpill(
  level: LevelData,
  outline: Path2D,
  dist: Int16Array,
  cell: number,
  dpr: number,
): Layer {
  const px = (REACH * 2 + 1) * cell;
  const layer = makeLayer(px * dpr, px * dpr);
  const { ctx } = layer;
  const { x: ex, y: ey } = level.exit;
  ctx.setTransform(dpr, 0, 0, dpr, (REACH - ex) * cell * dpr, (REACH - ey) * cell * dpr);
  ctx.clip(outline);
  ctx.beginPath();
  for (let y = Math.max(0, ey - REACH); y <= Math.min(level.rows - 1, ey + REACH); y++) {
    for (let x = Math.max(0, ex - REACH); x <= Math.min(level.cols - 1, ex + REACH); x++) {
      const d = dist[y * level.cols + x];
      // grown a little to fill the outline's rounded inner corners (the clip trims the rest)
      if (d >= 0 && d <= REACH + 1) ctx.rect((x - 0.3) * cell, (y - 0.3) * cell, cell * 1.6, cell * 1.6);
    }
  }
  ctx.translate((ex + 0.5) * cell, (ey + 0.5) * cell);
  ctx.fillStyle = softFade(ctx, (REACH + 0.5) * cell, PURPLE, 0.75);
  ctx.fill();
  return layer;
}
