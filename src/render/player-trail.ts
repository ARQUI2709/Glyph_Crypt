import type { GlyphPalette } from './player-palette';

/** How long (ms) a point of the wake stays visible after the glyph has passed it. */
export const TRAIL_LIFE = 430;
/** Longest distance (cells) between two samples of a stroke, however long the frame was. */
export const TRAIL_STEP = 0.3;

/**
 * One straight slide, sampled as (distance from the launch cell, time it was there). Strokes end
 * exactly on the cell where the glyph stopped and the next one starts there, so a turn leaves a
 * joined corner.
 */
export interface Stroke {
  x: number; // launch cell centre, in cells
  y: number;
  dx: number;
  dy: number;
  dist: number[];
  time: number[];
}

/** The glyph's recent path. Pure bookkeeping in cell units; drawing lives in {@link drawWake}. */
export class Trail {
  readonly strokes: Stroke[] = [];

  clear(): void {
    this.strokes.length = 0;
  }

  /** Start a slide from cell centre (x,y) at time `t`. */
  begin(x: number, y: number, dx: number, dy: number, t: number): void {
    this.strokes.push({ x, y, dx, dy, dist: [0], time: [t] });
  }

  /** Extend the current slide to `dist` cells, reached at time `t`, filling in the samples a long
   *  frame skipped over. */
  extend(dist: number, t: number): void {
    const s = this.strokes[this.strokes.length - 1];
    if (!s) return;
    const n = s.dist.length;
    const d0 = s.dist[n - 1];
    if (dist <= d0) return;
    // On fast screens a frame covers less than a step: slide the tip along instead of adding a
    // sample per frame, so the wake costs the same at 60 and 240 Hz.
    if (n > 1 && dist - s.dist[n - 2] <= TRAIL_STEP) {
      s.dist[n - 1] = dist;
      s.time[n - 1] = t;
      return;
    }
    const t0 = s.time[n - 1];
    const steps = Math.ceil((dist - d0) / TRAIL_STEP);
    for (let i = 1; i <= steps; i++) {
      s.dist.push(d0 + ((dist - d0) * i) / steps);
      s.time.push(t0 + ((t - t0) * i) / steps);
    }
  }

  /** Drop every sample older than the wake's life. */
  prune(now: number): void {
    const { strokes } = this;
    while (strokes.length && now - strokes[0].time[strokes[0].time.length - 1] >= TRAIL_LIFE) {
      strokes.shift();
    }
    for (const s of strokes) {
      let old = 0;
      while (old < s.time.length - 1 && now - s.time[old] >= TRAIL_LIFE) old++;
      if (old) {
        s.dist.splice(0, old);
        s.time.splice(0, old);
      }
    }
  }
}

/**
 * Nested ribbons that build the wake. The wide soft ones die first and the thin bright one last,
 * so right behind the glyph it is a full comet and what lingers is a fine line along the path.
 * Stacking flat translucent fills this way gives the falloff without gradients or blur.
 */
const LAYERS = [
  { half: 0.33, life: 0.5, alpha: 0.16, tone: 'neon' },
  { half: 0.26, life: 0.68, alpha: 0.22, tone: 'neon' },
  { half: 0.18, life: 0.84, alpha: 0.32, tone: 'neon' },
  { half: 0.1, life: 1, alpha: 0.55, tone: 'neon' },
  { half: 0.06, life: 0.6, alpha: 0.85, tone: 'hot' },
] as const;
/** Every ribbon opens up from a point over this many cells after the launch. */
const TIP = 1.6;

/** Draw the wake. The context must be scaled so that 1 unit = 1 cell. */
export function drawWake(ctx: CanvasRenderingContext2D, trail: Trail, now: number, pal: GlyphPalette): void {
  for (const layer of LAYERS) {
    ctx.fillStyle = pal[layer.tone];
    ctx.globalAlpha = layer.alpha;
    for (const s of trail.strokes) ribbon(ctx, s, now, layer.half, TRAIL_LIFE * layer.life);
  }
  ctx.globalAlpha = 1;
}

/** Fill one stroke as a ribbon that tapers, with the age of each sample, to a point at the tail. */
function ribbon(ctx: CanvasRenderingContext2D, s: Stroke, now: number, half: number, life: number): void {
  const last = s.dist.length - 1;
  const width = (i: number) =>
    half * Math.pow(Math.max(0, 1 - (now - s.time[i]) / life), 0.8) * Math.sqrt(Math.min(1, s.dist[i] / TIP));
  if (last < 1 || width(last) <= 0) return;
  let first = last;
  while (first > 0 && now - s.time[first - 1] < life) first--;
  const nx = -s.dy;
  const ny = s.dx;
  ctx.beginPath();
  for (let i = first; i <= last; i++) {
    const w = width(i);
    ctx.lineTo(s.x + s.dx * s.dist[i] + nx * w, s.y + s.dy * s.dist[i] + ny * w);
  }
  // round the head off around the glyph's own centre
  const a = Math.atan2(ny, nx);
  ctx.arc(s.x + s.dx * s.dist[last], s.y + s.dy * s.dist[last], width(last), a, a - Math.PI, true);
  for (let i = last; i >= first; i--) {
    const w = width(i);
    ctx.lineTo(s.x + s.dx * s.dist[i] - nx * w, s.y + s.dy * s.dist[i] - ny * w);
  }
  ctx.fill();
}
