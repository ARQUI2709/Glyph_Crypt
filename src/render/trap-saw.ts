import type { Hazard } from '../core/types';
import type { Theme } from './theme';
import { sawRender } from '../core/hazards';
import type { Tones } from './trap-kit';
import { enterFrame, sprite, tonesOf } from './trap-kit';

const TEETH = 8;
const TIP_R = 0.48;
const ROOT_R = 0.31;
const BOX = 1.3; // sprite side, with room for the glow
const RAIL = 0.2; // half-gauge: the rails run either side of the dots, never over them

/**
 * Saw: a hooked blade shuttling along a rail wall to wall. The rail is always visible over the
 * full run, so the player can read where the blade will be; the blade is lethal at every moment
 * and therefore always at full brightness.
 */
export function drawSaw(ctx: CanvasRenderingContext2D, theme: Theme, hz: Hazard, clock: number, anim: number, cell: number): void {
  const t = tonesOf(theme);
  ctx.save();
  // Local frame: origin on the near wall face, +u down the rail, so cell i spans [i, i+1].
  enterFrame(ctx, (hz.x + 0.5 - hz.dx * 0.5) * cell, (hz.y + 0.5 - hz.dy * 0.5) * cell, hz.dx, hz.dy, cell);
  drawRail(ctx, t, hz.length);

  const img = sprite('saw', theme.spike, cell, BOX, BOX, (g, px) => paintBlade(g, px, t));
  // after-images behind the blade show which way it is travelling
  ctx.globalAlpha = 0.13;
  for (const ago of [80, 40]) {
    blit(ctx, img, sawRender(hz, clock - ago).dist + 0.5, anim - ago);
    ctx.globalAlpha += 0.12;
  }
  ctx.globalAlpha = 1;
  blit(ctx, img, sawRender(hz, clock).dist + 0.5, anim);
  ctx.restore();
}

function blit(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, u: number, anim: number): void {
  ctx.save();
  ctx.translate(u, 0);
  ctx.rotate(anim / 90);
  ctx.drawImage(img, -BOX / 2, -BOX / 2, BOX, BOX);
  ctx.restore();
}

/** Twin rails with sleepers on the cell joints and a stop block bolted to each wall. */
function drawRail(ctx: CanvasRenderingContext2D, t: Tones, length: number): void {
  ctx.strokeStyle = t.base;
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  for (const v of [-RAIL, RAIL]) {
    ctx.moveTo(0, v);
    ctx.lineTo(length, v);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.24;
  ctx.beginPath();
  for (let i = 1; i < length; i++) {
    ctx.moveTo(i, -RAIL - 0.07);
    ctx.lineTo(i, RAIL + 0.07);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = t.iron;
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  ctx.rect(-0.08, -0.3, 0.15, 0.6);
  ctx.rect(length - 0.07, -0.3, 0.15, 0.6);
  ctx.fill();
  ctx.stroke();
}

function paintBlade(g: CanvasRenderingContext2D, px: (v: number) => number, t: Tones): void {
  g.translate(BOX / 2, BOX / 2);
  // hooked teeth: a long back rising to the tip, then an undercut edge (spins clockwise)
  const step = (Math.PI * 2) / TEETH;
  const at = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
  const blade = new Path2D();
  const edges = new Path2D();
  for (let i = 0; i < TEETH; i++) {
    const a = i * step;
    const root = at(ROOT_R, a);
    const tip = at(TIP_R, a + step * 1.02);
    const back = at(ROOT_R * 1.12, a + step * 0.62);
    if (i === 0) blade.moveTo(...root);
    else blade.lineTo(...root);
    blade.quadraticCurveTo(...back, ...tip);
    // the honed face of the tooth, a sliver along the undercut
    edges.moveTo(...tip);
    edges.lineTo(...at(ROOT_R * 0.98, a + step));
    edges.lineTo(...at(ROOT_R * 1.12, a + step * 0.78));
    edges.closePath();
  }
  blade.closePath();
  g.save();
  g.shadowColor = t.base;
  g.shadowBlur = px(0.16);
  g.fillStyle = t.base;
  g.fill(blade);
  g.restore();
  g.fillStyle = t.light;
  g.fill(edges);
  // dished disc: dark metal with a lit ring, so the teeth stand out as the bright silhouette
  disc(g, 0.26, t.deep);
  g.strokeStyle = t.light;
  g.lineWidth = 0.03;
  g.beginPath();
  g.arc(0, 0, 0.26, 0, Math.PI * 2);
  g.stroke();
  // spokes make the spin visible
  g.strokeStyle = t.base;
  g.lineWidth = 0.06;
  g.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * 0.25, Math.sin(a) * 0.25);
  }
  g.stroke();
  disc(g, 0.1, t.light);
  disc(g, 0.045, t.iron);
}

function disc(g: CanvasRenderingContext2D, r: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
}
