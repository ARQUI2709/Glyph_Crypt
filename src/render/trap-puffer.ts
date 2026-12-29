import type { Hazard } from '../core/types';
import type { Theme } from './theme';
import { PUFFER_EXPAND, PUFFER_RETRACT, hazardPhase, pufferRender } from '../core/hazards';
import type { Tones } from './trap-kit';
import { clamp01, enterFrame, sprite, tonesOf } from './trap-kit';

const SLITS = 6;
const VENT_BOX = 1.1;
const TAU = Math.PI * 2;
/** Ms of white flash when the gas ignites, so the switch from warning to deadly is unmissable. */
const IGNITE_MS = 110;

/** Half-size of a cell's solid block; the billows cover the rest up to the cell's edge. */
const BODY = 0.41;

/** One billow of the cloud, in cells relative to the vent. */
interface Puff {
  x: number;
  y: number;
  r: number;
  seed: number;
}

/** The gas footprint broken into drawable parts (it never changes, so it is worked out once). */
interface Footprint {
  puffs: Puff[];
  body: number[][]; // [x, y, w, h] blocks that fill the middle, joined across neighbours
  edges: number[][]; // [x0, y0, x1, y1] dashes along the outline of the whole footprint
}

const footprints = new WeakMap<Hazard, Footprint>();

function footprintOf(hz: Hazard): Footprint {
  let f = footprints.get(hz);
  if (f) return f;
  f = { puffs: [], body: [], edges: [] };
  const cells = (hz.cells ?? [{ x: hz.x, y: hz.y }]).map((c) => ({ x: c.x - hz.x, y: c.y - hz.y }));
  const has = (x: number, y: number) => cells.some((c) => c.x === x && c.y === y);
  for (const c of cells) {
    for (const [ox, oy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      // uneven billows, each sized to swell right up to its side of the cell and no further
      const seed = (((c.x + 2) * 7 + (c.y + 2) * 13 + ox * 3 + oy * 5) * 0.618) % 1;
      const r = 0.26 + 0.06 * seed;
      f.puffs.push({ x: c.x + ox * (0.5 - r), y: c.y + oy * (0.5 - r), r, seed: seed * TAU });
    }
    // a block per cell, plus bridges to the gas next door: right, below, and across the corner
    // where four cells meet. They overlap, so a slightly shrunken layer never splits at the seams.
    f.body.push([c.x - BODY, c.y - BODY, BODY * 2, BODY * 2]);
    const right = has(c.x + 1, c.y);
    const below = has(c.x, c.y + 1);
    if (right) f.body.push([c.x + 0.3, c.y - BODY, 0.4, BODY * 2]);
    if (below) f.body.push([c.x - BODY, c.y + 0.3, BODY * 2, 0.4]);
    if (right && below && has(c.x + 1, c.y + 1)) f.body.push([c.x + 0.3, c.y + 0.3, 0.4, 0.4]);
    // outline: two dashes per free side, pulled just inside the footprint
    const e = 0.45;
    for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (has(c.x + nx, c.y + ny)) continue;
      for (const s of [-0.25, 0.25]) {
        const mx = c.x + nx * e + ny * s;
        const my = c.y + ny * e + nx * s;
        f.edges.push([mx - ny * 0.13, my - nx * 0.13, mx + ny * 0.13, my + nx * 0.13]);
      }
    }
  }
  footprints.set(hz, f);
  return f;
}

/**
 * Puffer: an iron vent set flush in the floor (so it reads as walkable) that belches gas over its
 * footprint. Its slits light one by one as pressure builds; the footprint outline and a thin
 * hollow mist announce the blast; only the deadly hold is a solid, bright-rimmed cloud.
 */
export function drawPuffer(ctx: CanvasRenderingContext2D, theme: Theme, hz: Hazard, clock: number, anim: number, cell: number): void {
  const t = tonesOf(theme);
  const { scale, lethal } = pufferRender(hz, clock);
  const p = hazardPhase(hz, clock);
  const swelling = p < PUFFER_EXPAND;
  // pressure: 0 when the gas has just cleared → 1 as it starts to swell again
  const pressure = scale > 0 ? 1 : clamp01((p - PUFFER_RETRACT) / (1 - PUFFER_RETRACT));
  const f = footprintOf(hz);

  ctx.save();
  enterFrame(ctx, (hz.x + 0.5) * cell, (hz.y + 0.5) * cell, 1, 0, cell);
  if (lethal) {
    drawCloud(ctx, t, f, anim, clamp01(1 - ((p - PUFFER_EXPAND) * hz.period) / IGNITE_MS));
  } else {
    drawOutline(ctx, t, f, swelling ? 1 : 0.2 + 0.25 * (scale > 0 ? 0 : pressure));
    if (scale > 0) drawMist(ctx, t, f, anim, scale, swelling);
    drawVent(ctx, theme, t, pressure, swelling, cell);
  }
  ctx.restore();
}

function drawOutline(ctx: CanvasRenderingContext2D, t: Tones, f: Footprint, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = t.base;
  ctx.lineWidth = 0.05;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of f.edges) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/**
 * Harmless gas: a hollow ripple rolling out from the vent and clipped to the footprint. It glows
 * while it swells, and is only a dim remnant when the spent gas drains back.
 */
function drawMist(ctx: CanvasRenderingContext2D, t: Tones, f: Footprint, anim: number, scale: number, swelling: boolean): void {
  const reach = 0.4 + 1.75 * scale; // ends past the far corners of the 3×3
  ctx.save();
  ctx.beginPath();
  for (const [x, y, w, h] of f.body) ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.beginPath();
  for (let i = 0; i < 40; i++) {
    const a = (i * TAU) / 40;
    const r = reach * (1 + 0.05 * Math.sin(a * 5 + anim / 90) + 0.025 * Math.sin(a * 7 - anim / 70));
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  const veil = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  veil.addColorStop(0, t.base + '10');
  veil.addColorStop(1, t.base + (swelling ? '66' : '40'));
  ctx.fillStyle = veil;
  ctx.globalAlpha = swelling ? 1 : scale;
  ctx.fill();
  if (swelling) {
    ctx.strokeStyle = t.base;
    ctx.lineWidth = 0.06;
    ctx.globalAlpha = clamp01((1 - scale) * 3); // gone by the time only corners are left to fill
    ctx.stroke();
  }
  ctx.restore();
}

/** Deadly gas: opaque, billowing, bright-rimmed, with a skull burning in the middle. */
function drawCloud(ctx: CanvasRenderingContext2D, t: Tones, f: Footprint, anim: number, ignite: number): void {
  const layer = (grow: number, fill: string | CanvasGradient, alpha: number) => {
    ctx.fillStyle = fill;
    ctx.globalAlpha = alpha;
    // one path for the whole footprint, so overlaps merge instead of piling up
    ctx.beginPath();
    for (const [x, y, w, h] of f.body) ctx.rect(x - grow, y - grow, w + grow * 2, h + grow * 2);
    for (const p of f.puffs) {
      const r = p.r + 0.022 * Math.sin(anim / 170 + p.seed) + grow;
      ctx.moveTo(p.x + r, p.y);
      ctx.arc(p.x, p.y, r, 0, TAU);
    }
    ctx.fill();
  };
  layer(0.1, t.base, 0.28); // halo
  layer(0.03, t.light, 1); // bright rim
  const fire = ctx.createRadialGradient(0, 0, 0.3, 0, 0, 1.9);
  fire.addColorStop(0, t.lit);
  fire.addColorStop(0.35, t.base);
  fire.addColorStop(1, t.dark);
  layer(-0.025, fire, 1);
  // smoke curls: a shaded crescent under each billow gives the gas volume
  ctx.strokeStyle = t.deep;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 0.05;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const p of f.puffs) {
    // only the bigger billows, and none behind the skull
    if (p.r < 0.285 || Math.hypot(p.x, p.y) < 0.45) continue;
    const r = p.r * 0.85;
    const from = 0.1 + 0.35 * Math.sin(anim / 260 + p.seed);
    ctx.moveTo(p.x + Math.cos(from) * r, p.y + Math.sin(from) * r);
    ctx.arc(p.x, p.y, r, from, from + 1.9);
  }
  ctx.stroke();
  drawSkull(ctx, t, 1.12 + 0.05 * Math.sin(anim / 90));
  if (ignite > 0) layer(0, t.hot, 0.6 * ignite * ignite);
  ctx.globalAlpha = 1;
}

function drawSkull(ctx: CanvasRenderingContext2D, t: Tones, k: number): void {
  ctx.save();
  ctx.scale(k, k);
  ctx.globalAlpha = 1;
  ctx.fillStyle = t.hot;
  ctx.beginPath();
  ctx.arc(0, -0.07, 0.31, 0, TAU);
  ctx.rect(-0.17, 0.12, 0.34, 0.24);
  ctx.fill();
  ctx.fillStyle = t.deep;
  ctx.beginPath();
  ctx.ellipse(-0.13, -0.04, 0.09, 0.105, 0.25, 0, TAU);
  ctx.ellipse(0.13, -0.04, 0.09, 0.105, -0.25, 0, TAU);
  ctx.moveTo(0, 0.07);
  ctx.lineTo(0.045, 0.15);
  ctx.lineTo(-0.045, 0.15);
  ctx.closePath();
  ctx.rect(-0.085, 0.24, 0.035, 0.12);
  ctx.rect(0.05, 0.24, 0.035, 0.12);
  ctx.fill();
  ctx.restore();
}

/** The vent: a ring with an open eye, so a star-dot on its cell still shows through. */
function drawVent(ctx: CanvasRenderingContext2D, theme: Theme, t: Tones, pressure: number, swelling: boolean, cell: number): void {
  const img = sprite('vent', theme.spike, cell, VENT_BOX, VENT_BOX, (g, px) => paintVent(g, px, t));
  ctx.drawImage(img, -VENT_BOX / 2, -VENT_BOX / 2, VENT_BOX, VENT_BOX);
  // slits light in turn like a dial: when all six burn, the gas is coming
  ctx.lineCap = 'round';
  ctx.lineWidth = 0.075;
  for (let i = 0; i < SLITS; i++) {
    const lit = clamp01(pressure * SLITS - i);
    ctx.strokeStyle = swelling ? t.hot : lit > 0 ? t.base : t.dark;
    ctx.globalAlpha = 0.5 + 0.5 * lit;
    ctx.beginPath();
    slit(ctx, i);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function slit(ctx: CanvasRenderingContext2D, i: number): void {
  const a = -Math.PI / 2 + (i * TAU) / SLITS;
  ctx.moveTo(Math.cos(a) * 0.24, Math.sin(a) * 0.24);
  ctx.quadraticCurveTo(Math.cos(a + 0.1) * 0.32, Math.sin(a + 0.1) * 0.32, Math.cos(a + 0.42) * 0.36, Math.sin(a + 0.42) * 0.36);
}

function paintVent(g: CanvasRenderingContext2D, px: (v: number) => number, t: Tones): void {
  g.translate(VENT_BOX / 2, VENT_BOX / 2);
  const ring = new Path2D();
  ring.arc(0, 0, 0.43, 0, TAU);
  ring.arc(0, 0, 0.17, 0, TAU);
  g.save();
  g.shadowColor = t.base;
  g.shadowBlur = px(0.1);
  g.fillStyle = t.iron;
  g.fill(ring, 'evenodd');
  g.restore();
  g.strokeStyle = t.base;
  g.lineWidth = 0.045;
  g.beginPath();
  g.arc(0, 0, 0.43, 0, TAU);
  g.stroke();
  g.strokeStyle = t.dark;
  g.lineWidth = 0.035;
  g.beginPath();
  g.arc(0, 0, 0.17, 0, TAU);
  g.stroke();
}
