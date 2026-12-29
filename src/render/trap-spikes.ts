import type { SpikeFace } from '../core/types';
import type { Theme } from './theme';
import type { Tones } from './trap-kit';
import { enterFrame, sprite, tonesOf } from './trap-kit';

/** Spikes per cell. The pitch divides the cell exactly, so neighbouring faces tile seamlessly. */
const TEETH = 3;
const PITCH = 1 / TEETH;
const TIP = 0.38; // how far a tip reaches into the open cell
const PLATE_IN = 0.09; // plate thickness sunk into the wall…
const PLATE_OUT = 0.055; // …and standing proud of it, so it covers the wall's own contour
const PAD = 0.3; // room for the glow around the sprite

/** Milliseconds between two passes of the glint along a row. */
const GLINT_PERIOD = 2600;

/**
 * A row of forged spikes bolted to the wall face the player would impale themselves on. The base
 * plate straddles the wall/floor boundary, so there is never a gap whatever the wall style.
 */
export function drawSpikeFace(ctx: CanvasRenderingContext2D, theme: Theme, s: SpikeFace, anim: number, cell: number): void {
  const t = tonesOf(theme);
  // Local frame: origin on the boundary's midpoint, +u out of the wall, v along the edge.
  const ox = (s.x + 0.5 + s.dx * 0.5) * cell;
  const oy = (s.y + 0.5 + s.dy * 0.5) * cell;
  const size = 1 + PAD * 2;
  const img = sprite('spikes' + s.dx + s.dy, theme.spike, cell, size, size, (g, px) => paintRow(g, px, t, s.dx, s.dy));
  // the sprite is centred on the boundary midpoint
  ctx.drawImage(img, ox - (size / 2) * cell, oy - (size / 2) * cell, size * cell, size * cell);

  // A glint runs along the row. Its phase comes from the world position along the edge, so it
  // travels continuously from one cell of the row to the next.
  const along = s.dx !== 0 ? s.y : s.x;
  const sign = s.dx !== 0 ? -s.dx : s.dy; // does the frame's v run with or against the world axis?
  ctx.save();
  enterFrame(ctx, ox, oy, -s.dx, -s.dy, cell);
  ctx.lineCap = 'round';
  ctx.strokeStyle = t.hot;
  for (let i = 0; i < TEETH; i++) {
    const v = (i + 0.5) * PITCH - 0.5;
    const pos = along + 0.5 + v * sign;
    const phase = (((anim / GLINT_PERIOD - pos * 0.1) % 1) + 1) % 1;
    const k = 1 - Math.abs(phase - 0.08) / 0.08;
    if (k <= 0) continue;
    ctx.globalAlpha = k;
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(PLATE_OUT + 0.06, v);
    ctx.lineTo(TIP - 0.02, v);
    ctx.stroke();
  }
  ctx.restore();
}

/** Paint one cell of the row, in cells, on a canvas centred on the boundary midpoint. */
function paintRow(g: CanvasRenderingContext2D, px: (v: number) => number, t: Tones, dx: number, dy: number): void {
  const c = 0.5 + PAD;
  g.transform(-dx, -dy, dy, -dx, c, c); // +u points out of the wall, into the open cell
  // Light always falls from the top-left, so which flank of a tooth is lit (+1: the −v one)
  // depends on how the row is turned.
  const lit = dy - dx > 0 ? 1 : -1;

  // glow of the whole row, blurred once here
  // (kept off the plate, where the overlap with a neighbour's glow would show as a seam)
  g.save();
  g.beginPath();
  g.rect(PLATE_OUT, -c, c, c * 2);
  g.clip();
  g.shadowColor = t.base;
  g.shadowBlur = px(0.2);
  g.fillStyle = t.base;
  g.beginPath();
  for (let i = 0; i < TEETH; i++) tooth(g, (i + 0.5) * PITCH - 0.5, PITCH * 0.5, TIP);
  g.fill();
  g.restore();

  // short back row, in shadow, filling the valleys (halves at the cell edges meet their neighbour)
  g.save();
  g.beginPath();
  g.rect(-PLATE_IN, -0.5, TIP + PLATE_IN, 1);
  g.clip();
  g.fillStyle = t.deep;
  g.beginPath();
  for (let i = 0; i <= TEETH; i++) tooth(g, i * PITCH - 0.5, PITCH * 0.36, TIP * 0.58);
  g.fill();
  g.restore();

  // front row: two flat facets each — one catching the light, one in shade
  for (let i = 0; i < TEETH; i++) {
    const v = (i + 0.5) * PITCH - 0.5;
    const w = PITCH * 0.5;
    facet(g, v, -w * lit, t.lit);
    facet(g, v, w * lit, t.dark);
    // honed point: the last third of the lit flank is white-hot
    g.fillStyle = t.hot;
    g.beginPath();
    g.moveTo(TIP, v);
    g.lineTo(TIP * 0.58, v);
    g.lineTo(TIP * 0.58, v - w * 0.42 * lit);
    g.closePath();
    g.fill();
  }

  // base plate over the wall's contour, with a lit lip along the spikes
  g.fillStyle = t.iron;
  g.fillRect(-PLATE_IN, -0.5, PLATE_IN + PLATE_OUT, 1);
  g.fillStyle = t.base;
  g.fillRect(PLATE_OUT - 0.03, -0.5, 0.05, 1);
  // a bolt under each tooth
  g.fillStyle = t.ironLit;
  g.beginPath();
  for (let i = 0; i < TEETH; i++) {
    const v = (i + 0.5) * PITCH - 0.5;
    g.moveTo(-0.012, v);
    g.arc(-0.035, v, 0.023, 0, Math.PI * 2);
  }
  g.fill();
}

function tooth(g: CanvasRenderingContext2D, v: number, half: number, tip: number): void {
  g.moveTo(0, v - half);
  g.lineTo(tip, v);
  g.lineTo(0, v + half);
  g.closePath();
}

function facet(g: CanvasRenderingContext2D, v: number, side: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, v);
  g.lineTo(TIP, v);
  g.lineTo(0, v + side);
  g.closePath();
  g.fill();
}
