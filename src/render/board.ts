import { W, type Grid, type LevelData, type Vec } from '../core/types';
import { mulberry32 } from '../core/rng';
import { CAMERA_OVERSCROLL } from '../game/constants';
import type { Theme } from './theme';
import { addRoundedLoops, isOpen, rockDepth, traceContours } from './contour';
import { freeLayer, makeLayer, softFade, type Layer } from './layer';
import { placeOrnaments, traceOrnament, type Ornament } from './ornament';

/**
 * The static board: one continuous mass of rock with the path cut into it. It is painted once
 * per chamber into a few offscreen chunks and then only blitted, so its richness costs nothing
 * per frame.
 */

/** Corner radius of the path outline, in cells. */
const CORNER = 0.3;

/** Largest chunk side, device px: small enough for every GPU and far below iOS's 16.7 M px area. */
const MAX_CHUNK_SIDE = 1536;

export interface ChunkRect {
  x: number; // cells, may be negative: the rock goes on beyond the board
  y: number;
  w: number;
  h: number;
}

/** Split the padded board into chunks no larger than `maxCells` on a side, covering it exactly. */
export function chunkLayout(
  cols: number,
  rows: number,
  margin: { x: number; y: number },
  maxCells: number,
): ChunkRect[] {
  const cuts = (from: number, total: number): [number, number][] => {
    const n = Math.ceil(total / maxCells);
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.round((total * i) / n);
      const b = Math.round((total * (i + 1)) / n);
      out.push([from + a, b - a]);
    }
    return out;
  };
  const chunks: ChunkRect[] = [];
  for (const [y, h] of cuts(-margin.y, rows + 2 * margin.y)) {
    for (const [x, w] of cuts(-margin.x, cols + 2 * margin.x)) chunks.push({ x, y, w, h });
  }
  return chunks;
}

/** What the art was painted for; any difference means it must be painted again. */
interface BoardKey {
  level: LevelData;
  theme: Theme;
  cell: number;
  dpr: number;
}

/** Is the rock the same? A retry plays another copy of the same chamber: its art need not wait for
 *  a repaint. */
export function sameWalls(a: Grid, b: Grid): boolean {
  if (a === b) return true;
  if (a.length !== b.length || a[0].length !== b[0].length) return false;
  return a.every((row, y) => row.every((t, x) => (t === W) === (b[y][x] === W)));
}

export class BoardArt {
  private key: BoardKey | null = null;
  private margin = { x: 0, y: 0 };
  private chunks: { rect: ChunkRect; layer: Layer | null }[] = [];
  /** The path outline of the current board, world px. */
  outline: Path2D | null = null;
  /** The same without one-cell pillars (top-left corners in `pillars`), for the rock relief. */
  private strata: Path2D | null = null;
  private pillars: Vec[] = [];
  private ornaments: Ornament[] = [];

  /** Make sure the art matches this chamber and screen; repaints lazily, chunk by chunk. */
  ensure(k: BoardKey, viewW: number, viewH: number, seed: number): void {
    const { grid, cols, rows } = k.level;
    // enough rock around the board to fill the screen however small the board is
    const pad = (view: number, cells: number) =>
      Math.floor(Math.max(0, view / k.cell - cells) / 2) + 1;
    const margin = { x: pad(viewW, cols), y: pad(viewH, rows) + Math.ceil(CAMERA_OVERSCROLL) };
    const o = this.key;
    if (
      o && sameWalls(o.level.grid, k.level.grid) && o.theme.zone === k.theme.zone &&
      o.cell === k.cell && o.dpr === k.dpr && margin.x === this.margin.x && margin.y === this.margin.y
    ) {
      this.key = k; // so that the next frame compares equal at once
      return;
    }
    this.key = k;
    this.margin = margin;
    for (const c of this.chunks) if (c.layer) freeLayer(c.layer);
    this.chunks = chunkLayout(cols, rows, margin, Math.floor(MAX_CHUNK_SIDE / (k.cell * k.dpr))).map(
      (rect) => ({ rect, layer: null }),
    );
    this.outline = new Path2D();
    const loops = traceContours(grid);
    addRoundedLoops(this.outline, loops, k.cell, CORNER);
    this.strata = new Path2D();
    addRoundedLoops(this.strata, loops.filter((l) => !isPillar(l)), k.cell, CORNER);
    this.pillars = loops.filter(isPillar).map((l) => ({
      x: Math.min(...l.map((p) => p.x)),
      y: Math.min(...l.map((p) => p.y)),
    }));
    this.ornaments = placeOrnaments(rockDepth(grid, margin, 4), margin, mulberry32(seed));
  }

  /** Blit the visible part. `cam` must be aligned to device pixels for the chunks to stay sharp. */
  draw(ctx: CanvasRenderingContext2D, cam: Vec, viewW: number, viewH: number): void {
    const k = this.key;
    if (!k) return;
    let spare: (typeof this.chunks)[number] | null = null;
    let painted = false;
    for (const c of this.chunks) {
      const x = c.rect.x * k.cell;
      const y = c.rect.y * k.cell;
      const w = c.rect.w * k.cell;
      const h = c.rect.h * k.cell;
      const visible = x < cam.x + viewW && x + w > cam.x && y < cam.y + viewH && y + h > cam.y;
      if (!visible) {
        if (!c.layer) spare ??= c;
        continue;
      }
      if (!c.layer) {
        c.layer = this.paint(c.rect);
        painted = true;
      }
      ctx.drawImage(c.layer.canvas, x, y, w, h);
    }
    // paint the chunks still out of sight one per frame, so scrolling never has to wait for one
    if (spare && !painted) spare.layer = this.paint(spare.rect);
  }

  private paint(rect: ChunkRect): Layer {
    const { cell, dpr, theme, level } = this.key!;
    const outline = this.outline!;
    const w = Math.round(rect.w * cell * dpr);
    const h = Math.round(rect.h * cell * dpr);
    const layer = makeLayer(w, h);
    const { ctx } = layer;
    const place = (c: CanvasRenderingContext2D) =>
      c.setTransform(dpr, 0, 0, dpr, -rect.x * cell * dpr, -rect.y * cell * dpr);
    place(ctx);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.paintRock(ctx, rect, place);
    paintFloor(ctx, level, theme, outline, rect, cell);
    paintOutline(ctx, theme, outline, cell);
    return layer;
  }

  private paintRock(
    ctx: CanvasRenderingContext2D,
    rect: ChunkRect,
    place: (c: CanvasRenderingContext2D) => void,
  ): void {
    const { cell, theme } = this.key!;
    const outline = this.outline!;
    const strata = this.strata!;
    ctx.fillStyle = theme.bg;
    ctx.fillRect(rect.x * cell, rect.y * cell, rect.w * cell, rect.h * cell);

    // light soaking into the rock: nested strokes, each a shade closer to `rockRgb`. They are
    // opaque on purpose — piling up translucent ones rounds these dark colours to the wrong hue.
    const STEPS = 28;
    const REACH = 1.4;
    for (let i = 0; i < STEPS; i++) {
      const f = (i + 1) / STEPS;
      ctx.strokeStyle = mixRgb(theme.bgRgb, theme.rockRgb, f * f * (3 - 2 * f));
      ctx.lineWidth = 2 * cell * REACH * (1 - i / STEPS);
      ctx.stroke(outline);
    }

    // carvings: a dark groove with a faint lit lip under it
    for (const o of this.ornaments) {
      if (o.x + 2 < rect.x || o.x - 2 > rect.x + rect.w || o.y + 2 < rect.y || o.y - 2 > rect.y + rect.h) continue;
      const path = new Path2D();
      traceOrnament(path, theme.texture, o.size * cell, o.seed);
      ctx.save();
      ctx.globalAlpha = o.strength;
      ctx.translate(o.x * cell, o.y * cell);
      ctx.fillStyle = softFade(ctx, o.size * cell, theme.rockRgb, 0.7);
      ctx.fillRect(-o.size * cell, -o.size * cell, o.size * cell * 2, o.size * cell * 2);
      ctx.lineWidth = Math.max(1, cell * 0.04);
      ctx.translate(0, cell * 0.03);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.stroke(path);
      ctx.translate(0, -cell * 0.03);
      ctx.strokeStyle = `rgba(${theme.outlineRgb},0.22)`;
      ctx.stroke(path);
      ctx.restore();
    }

    // strata: thin lines echoing the outline at growing distances, each fainter than the last.
    // A wide stroke with a slightly narrower one punched out of it leaves exactly such a line.
    const { canvas, ctx: s } = makeLayer(ctx.canvas.width, ctx.canvas.height);
    place(s);
    s.lineJoin = 'round';
    const line = Math.max(1, cell * 0.035);
    for (const [d, a] of [[0.66, 0.1], [0.3, 0.24]]) {
      s.globalCompositeOperation = 'source-over';
      s.strokeStyle = `rgba(${theme.outlineRgb},${a})`;
      s.lineWidth = 2 * d * cell + line;
      s.stroke(strata);
      s.globalCompositeOperation = 'destination-out';
      s.strokeStyle = '#000';
      s.lineWidth = 2 * d * cell - line;
      s.stroke(strata);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
    canvas.width = canvas.height = 0;

    // a one-cell pillar has no room for strata: it gets a round capital instead
    ctx.lineWidth = line;
    ctx.strokeStyle = `rgba(${theme.outlineRgb},0.3)`;
    for (const p of this.pillars) {
      ctx.beginPath();
      ctx.arc((p.x + 0.5) * cell, (p.y + 0.5) * cell, cell * 0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/** Fill a rounded square (`roundRect` is still missing from older phones). */
function slab(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + s / 2, y);
  ctx.arcTo(x + s, y, x + s, y + s, r);
  ctx.arcTo(x + s, y + s, x, y + s, r);
  ctx.arcTo(x, y + s, x, y, r);
  ctx.arcTo(x, y, x + s, y, r);
  ctx.closePath();
  ctx.fill();
}

/** A loop around a single cell of rock (loops around rock run counter-clockwise). */
function isPillar(l: Vec[]): boolean {
  if (l.length !== 4) return false;
  const [a, b, c] = l;
  const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  return turn === -1;
}

function mixRgb(a: string, b: string, t: number): string {
  const q = b.split(',').map(Number);
  return `rgb(${a.split(',').map((v, i) => Math.round(Number(v) + (q[i] - Number(v)) * t)).join(',')})`;
}

function paintFloor(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  theme: Theme,
  outline: Path2D,
  rect: ChunkRect,
  cell: number,
): void {
  ctx.save();
  ctx.clip(outline);
  ctx.fillStyle = theme.floor;
  ctx.fillRect(rect.x * cell, rect.y * cell, rect.w * cell, rect.h * cell);

  // paving: each slab a hair lighter or darker, with worn specks
  const inset = cell * 0.035;
  for (let y = Math.max(0, rect.y - 1); y < Math.min(level.rows, rect.y + rect.h + 1); y++) {
    for (let x = Math.max(0, rect.x - 1); x < Math.min(level.cols, rect.x + rect.w + 1); x++) {
      if (!isOpen(level.grid, x, y)) continue;
      const rng = mulberry32((x * 73856093) ^ (y * 19349663));
      ctx.fillStyle = `rgba(${theme.floorRgb},${(0.018 + rng() * 0.03).toFixed(3)})`;
      slab(ctx, x * cell + inset, y * cell + inset, cell - 2 * inset, cell * 0.12);
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.16)' : `rgba(${theme.floorRgb},0.05)`;
        const s = cell * (0.02 + rng() * 0.03);
        ctx.fillRect((x + rng()) * cell, (y + rng()) * cell, s, s);
      }
    }
  }

  // the rock's shadow falls inward, deeper under the upper edge: the path is sunk into the stone
  ctx.strokeStyle = 'rgba(0,0,0,0.075)';
  ctx.translate(0, cell * 0.07);
  for (let i = 0; i < 8; i++) {
    ctx.lineWidth = cell * 0.62 * (1 - i / 8);
    ctx.stroke(outline);
  }
  ctx.restore();
}

/** The neon line itself: soft layered glow on both sides, then a crisp core. */
function paintOutline(ctx: CanvasRenderingContext2D, theme: Theme, outline: Path2D, cell: number): void {
  for (const [w, a] of [[0.46, 0.05], [0.32, 0.07], [0.21, 0.11], [0.13, 0.18]]) {
    ctx.strokeStyle = `rgba(${theme.outlineRgb},${a})`;
    ctx.lineWidth = w * cell;
    ctx.stroke(outline);
  }
  ctx.strokeStyle = `rgb(${theme.outlineRgb})`;
  ctx.lineWidth = Math.max(1.25, cell * 0.055);
  ctx.stroke(outline);
}
