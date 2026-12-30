import { mulberry32 } from '../core/rng';
import type { Theme } from './theme';
import { drawSprite, freeLayer, glowSprite, makeLayer, type Layer, type Sprite } from './layer';

/** Air of the crypt: a few drifting motes and a vignette. Screen space, below all danger. */

interface Mote {
  x: number; // 0..1 of the screen
  y: number;
  size: number;
  rise: number; // screens per ms
  sway: number;
  phase: number;
  depth: number; // parallax: how much it follows the board
}

const COUNT = 14;

export class Ambience {
  private motes: Mote[];
  private sprite: Sprite | null = null;
  private key = '';
  private vignette: Layer | null = null;

  constructor() {
    const rng = mulberry32(7);
    this.motes = Array.from({ length: COUNT }, () => ({
      x: rng(),
      y: rng(),
      size: 0.45 + rng() * 0.55,
      rise: (0.3 + rng() * 0.7) / 60000,
      sway: 0.01 + rng() * 0.02,
      phase: rng() * Math.PI * 2,
      depth: 0.35 + rng() * 0.5,
    }));
  }

  draw(
    ctx: CanvasRenderingContext2D,
    theme: Theme,
    cam: { x: number; y: number },
    t: number,
    cell: number,
    dpr: number,
    viewW: number,
    viewH: number,
  ): void {
    const key = `${theme.zone}|${cell}|${dpr}|${viewW}|${viewH}`;
    if (key !== this.key) {
      this.key = key;
      this.sprite = glowSprite(cell * 0.16, dpr, theme.floorRgb, 0.9);
      if (this.vignette) freeLayer(this.vignette);
      this.vignette = paintVignette(viewW * dpr, viewH * dpr);
    }
    for (const m of this.motes) {
      const x = wrap(m.x + Math.sin(t / 5000 + m.phase) * m.sway - (cam.x * m.depth) / viewW);
      const y = wrap(m.y - t * m.rise - (cam.y * m.depth) / viewH);
      ctx.globalAlpha = 0.16 + 0.14 * Math.sin(t / 1700 + m.phase * 3);
      drawSprite(ctx, this.sprite!, (x * 1.1 - 0.05) * viewW, (y * 1.1 - 0.05) * viewH, m.size);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(this.vignette!.canvas, 0, 0, viewW, viewH);
  }
}

/** Darkened corners, baked at screen resolution: copying it is far cheaper than evaluating a
 *  full-screen gradient (or filtering a scaled picture) every frame. Sizes in device px. */
function paintVignette(w: number, h: number): Layer {
  const layer = makeLayer(w, h);
  const { canvas, ctx } = layer;
  const r = Math.hypot(w, h) / 2;
  const g = ctx.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.14)');
  g.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return layer;
}

function wrap(v: number): number {
  return v - Math.floor(v);
}
