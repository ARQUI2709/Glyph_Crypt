import type { Hazard } from '../core/types';
import type { Theme } from './theme';
import { DART_BURST, DART_TRAVEL, dartRender, hazardPhase } from '../core/hazards';
import type { Tones } from './trap-kit';
import { clamp01, enterFrame, sprite, tonesOf } from './trap-kit';

// Bolt sprite: `REACH` cells of tail behind its reference point, `AHEAD` for the nose and glow.
const REACH = 2.2;
const AHEAD = 0.6;
const NOSE = 0.24;
const BOLT_H = 1.1;

/**
 * Dart: a fanged launcher set in the wall fires a bolt that flies the corridor and shatters on
 * the far wall. The whole firing lane is marked on the floor; while the launcher reloads, light
 * runs along the marks and gathers in its mouth, so the shot is announced before it leaves.
 */
export function drawDart(ctx: CanvasRenderingContext2D, theme: Theme, hz: Hazard, clock: number, cell: number): void {
  const t = tonesOf(theme);
  const { stage, dist, burst } = dartRender(hz, clock);
  // reload progress: 0 right after the impact → 1 the instant it fires again
  const rest = DART_TRAVEL + DART_BURST;
  const charge = stage === 'idle' ? clamp01((hazardPhase(hz, clock) - rest) / (1 - rest)) : 0;

  ctx.save();
  // Local frame: origin on the launcher's wall face, +u down the lane, so cell i spans [i, i+1].
  enterFrame(ctx, (hz.x + 0.5 - hz.dx * 0.5) * cell, (hz.y + 0.5 - hz.dy * 0.5) * cell, hz.dx, hz.dy, cell);

  drawLane(ctx, t, hz.length, charge, stage === 'flight' ? dist : Infinity);
  // `dist` counts from the first cell's centre, i.e. half a cell past the wall face
  if (stage === 'flight') drawBolt(ctx, theme, t, dist + 0.5, cell);
  if (stage === 'burst') drawImpact(ctx, t, hz.length, burst);
  drawLauncher(ctx, theme, t, charge, stage === 'flight' ? clamp01(1 - dist / 1.5) : 0, cell);
  ctx.restore();
}

/** Chevrons on the cell joints (dots sit on cell centres, so nothing collectible is covered). */
function drawLane(ctx: CanvasRenderingContext2D, t: Tones, length: number, charge: number, bolt: number): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = t.base;
  ctx.lineWidth = 0.055;
  for (let i = 1; i < length; i++) {
    // reloading lights the lane mark by mark, so a fully lit lane means "fires now"; in flight the
    // marks still ahead of the bolt stay lit
    const lit = bolt < Infinity ? (i > bolt + 0.6 ? 0.8 : 0) : clamp01(charge * length - i + 0.6);
    ctx.globalAlpha = 0.28 + 0.72 * lit;
    ctx.beginPath();
    ctx.moveTo(i - 0.06, -0.13);
    ctx.lineTo(i + 0.07, 0);
    ctx.lineTo(i - 0.06, 0.13);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** `charge` 0→1 while reloading; `flash` 1→0 as the bolt leaves. */
function drawLauncher(ctx: CanvasRenderingContext2D, theme: Theme, t: Tones, charge: number, flash: number, cell: number): void {
  const img = sprite('launcher', theme.spike, cell, 1.3, 1.3, (g, px) => paintLauncher(g, px, t));
  ctx.drawImage(img, -1, -0.65, 1.3, 1.3);
  const heat = Math.max(charge, flash);
  // eyes: embers at rest, wide open and white when it is about to spit
  ctx.fillStyle = heat > 0.7 ? t.hot : t.base;
  ctx.globalAlpha = 0.8 + 0.2 * heat;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(-0.52, side * 0.26);
    ctx.lineTo(-0.27, side * 0.08);
    ctx.lineTo(-0.31, side * (0.22 + 0.05 * heat));
    ctx.closePath();
  }
  ctx.fill();
  // light gathering in the throat
  if (heat > 0) {
    ctx.fillStyle = t.base;
    ctx.globalAlpha = 0.4 * heat;
    ctx.beginPath();
    ctx.arc(-0.02, 0, 0.1 + 0.2 * heat, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = heat > 0.7 ? t.hot : t.light;
    ctx.globalAlpha = heat;
    ctx.beginPath();
    ctx.arc(-0.06, 0, 0.1 * heat, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** A horned iron head sunk in the wall, jaws open on the lane. Wall face at u = 0. */
function paintLauncher(g: CanvasRenderingContext2D, px: (v: number) => number, t: Tones): void {
  g.translate(1, 0.65);
  g.lineJoin = 'round';
  const head = new Path2D();
  head.moveTo(-0.7, 0); // crest
  head.lineTo(-0.55, -0.13);
  head.lineTo(-0.52, -0.25);
  head.quadraticCurveTo(-0.66, -0.36, -0.86, -0.28); // horn sweeping back…
  head.quadraticCurveTo(-0.66, -0.52, -0.36, -0.4); // …and round to the jaw
  head.lineTo(-0.02, -0.3);
  head.lineTo(-0.02, 0.3);
  head.lineTo(-0.36, 0.4);
  head.quadraticCurveTo(-0.66, 0.52, -0.86, 0.28);
  head.quadraticCurveTo(-0.66, 0.36, -0.52, 0.25);
  head.lineTo(-0.55, 0.13);
  head.closePath();
  g.save();
  g.shadowColor = t.base;
  g.shadowBlur = px(0.14);
  g.fillStyle = t.iron;
  g.fill(head);
  g.restore();
  // the rim brightens towards the jaws, so the eye is led to the end that shoots
  const rim = g.createLinearGradient(-0.75, 0, -0.1, 0);
  rim.addColorStop(0, t.dark);
  rim.addColorStop(1, t.base);
  g.strokeStyle = rim;
  g.lineWidth = 0.05;
  g.stroke(head);
  // open maw the bolt comes out of, faintly lit from the lane side
  const maw = g.createLinearGradient(-0.24, 0, 0.04, 0);
  maw.addColorStop(0, '#000000');
  maw.addColorStop(1, t.dark);
  g.fillStyle = maw;
  g.beginPath();
  g.moveTo(0.04, -0.24);
  g.lineTo(-0.24, -0.08);
  g.lineTo(-0.24, 0.08);
  g.lineTo(0.04, 0.24);
  g.closePath();
  g.fill();
  // fangs gripping the opening, just proud of the wall
  for (const side of [-1, 1]) {
    g.fillStyle = t.light;
    g.beginPath();
    g.moveTo(-0.12, side * 0.33);
    g.lineTo(0.02, side * 0.33);
    g.lineTo(0.2, side * 0.12);
    g.lineTo(-0.02, side * 0.19);
    g.closePath();
    g.fill();
  }
}

/** The bolt in flight: white-hot spearhead, solid shaft and a streak reaching back to the wall. */
function drawBolt(ctx: CanvasRenderingContext2D, theme: Theme, t: Tones, head: number, cell: number): void {
  const w = REACH + AHEAD;
  const img = sprite('bolt', theme.spike, cell, w, BOLT_H, (g, px) => paintBolt(g, px, t));
  // never draw the tail behind the launcher's mouth: the bolt emerges from the wall
  const cut = Math.max(0, REACH - head);
  const k = img.width / w;
  ctx.drawImage(img, cut * k, 0, (w - cut) * k, img.height, head - REACH + cut, -BOLT_H / 2, w - cut, BOLT_H);
}

function paintBolt(g: CanvasRenderingContext2D, px: (v: number) => number, t: Tones): void {
  g.translate(REACH, BOLT_H / 2);
  // streak
  const fade = g.createLinearGradient(-REACH, 0, -0.2, 0);
  fade.addColorStop(0, t.base + '00');
  fade.addColorStop(1, t.base + 'cc');
  g.fillStyle = fade;
  g.beginPath();
  g.moveTo(-REACH, 0);
  g.lineTo(-0.3, -0.13);
  g.lineTo(-0.3, 0.13);
  g.closePath();
  g.fill();
  // spear, glowing
  const spear = new Path2D();
  spear.moveTo(NOSE - 0.02, 0);
  spear.lineTo(-0.16, -0.21);
  spear.lineTo(-0.09, -0.075);
  spear.lineTo(-0.72, -0.05);
  spear.lineTo(-0.72, 0.05);
  spear.lineTo(-0.09, 0.075);
  spear.lineTo(-0.16, 0.21);
  spear.closePath();
  g.save();
  g.shadowColor = t.base;
  g.shadowBlur = px(0.22);
  g.fillStyle = t.base;
  g.fill(spear);
  g.fill(spear);
  g.restore();
  // hot core
  g.fillStyle = t.hot;
  g.beginPath();
  g.moveTo(NOSE - 0.09, 0);
  g.lineTo(-0.08, -0.11);
  g.lineTo(-0.04, -0.03);
  g.lineTo(-0.55, 0);
  g.lineTo(-0.04, 0.03);
  g.lineTo(-0.08, 0.11);
  g.closePath();
  g.fill();
}

// Splinters thrown back off the wall: [angle from the wall's normal, speed].
const SPLINTERS = [[-1.2, 0.5], [-0.62, 0.78], [-0.12, 0.5], [0.42, 0.85], [1.05, 0.58]];

/** Impact on the far wall: a wink of light and loose splinters. Thin and fading — spent, safe. */
function drawImpact(ctx: CanvasRenderingContext2D, t: Tones, wall: number, k: number): void {
  const out = 1 - (1 - k) * (1 - k); // fast first, then settling
  ctx.lineCap = 'round';
  if (k < 0.45) {
    // a jagged half-star against the wall
    ctx.fillStyle = t.light;
    ctx.globalAlpha = 1 - k / 0.45;
    ctx.beginPath();
    ctx.moveTo(wall, -0.36);
    for (let i = 1; i < 8; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 8;
      const r = i % 2 === 0 ? 0.42 - 0.12 * k : 0.13;
      ctx.lineTo(wall - Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.lineTo(wall, 0.36);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1 - k;
  ctx.strokeStyle = t.light;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  for (const [a, speed] of SPLINTERS) {
    const r = 0.16 + speed * out;
    const tail = 0.16 * (1 - k) + 0.02;
    const cu = -Math.cos(a);
    const cv = Math.sin(a);
    ctx.moveTo(wall + cu * r, cv * r);
    ctx.lineTo(wall + cu * (r + tail), cv * (r + tail));
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}
