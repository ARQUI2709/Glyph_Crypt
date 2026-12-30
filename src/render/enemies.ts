import type { Enemy } from '../core/types';
import type { Theme } from './theme';
import { enemyDistance, enemyPoseAt, type EnemyPose } from '../core/enemies';

/**
 * Enemy drawing: two living creatures in the warm orange family. Both are pure views of the
 * clock — `enemyPoseAt` places every part of the body, including the parts that trail behind, so
 * tails and segments bend round a corner exactly where the creature itself walked.
 *
 * They are built to be told apart from the player at a glance: the glyph is a bright disc with
 * dark eyes; these are dark bodies whose EYES are the bright part, with ragged outlines.
 */

const HOT = '#fff0c4'; // eyes and embers: the hottest point of the orange family
const SHELL = '#64260b'; // crawler armour
const SHELL_LIT = '#c8601f'; // its lit ridge
const TAU = Math.PI * 2;

/** Draw one enemy in world pixels, with its patrol marked faintly on the floor. */
export function drawEnemy(
  ctx: CanvasRenderingContext2D,
  theme: Theme,
  enemy: Enemy,
  clock: number,
  anim: number,
  cell: number,
): void {
  const dist = enemyDistance(enemy, clock);
  ctx.save();
  // Draw in cell units, with whole numbers at cell centres, like the poses.
  ctx.scale(cell, cell);
  ctx.translate(0.5, 0.5);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawPatrol(ctx, theme, enemy);
  if (enemy.kind === 'wisp') drawWisp(ctx, theme, enemy, dist, anim);
  else drawCrawler(ctx, theme, enemy, dist, anim);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------

/**
 * The patrol, as marks on the cell borders (centres belong to the star-dots). A loop is marked
 * with chevrons that tell which way it turns; a there-and-back walk with plain ticks.
 */
function drawPatrol(ctx: CanvasRenderingContext2D, theme: Theme, e: Enemy): void {
  const { path, closed } = e;
  const n = closed ? path.length : path.length - 1;
  ctx.globalAlpha = 0.38;
  ctx.strokeStyle = theme.enemy;
  ctx.lineWidth = 0.055;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const mx = a.x + dx / 2;
    const my = a.y + dy / 2;
    if (closed) {
      ctx.moveTo(mx - dx * 0.06 - dy * 0.1, my - dy * 0.06 + dx * 0.1);
      ctx.lineTo(mx + dx * 0.06, my + dy * 0.06);
      ctx.lineTo(mx - dx * 0.06 + dy * 0.1, my - dy * 0.06 - dx * 0.1);
    } else {
      ctx.moveTo(mx - dx * 0.11, my - dy * 0.11);
      ctx.lineTo(mx + dx * 0.11, my + dy * 0.11);
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

const glowSprites = new Map<string, HTMLCanvasElement>();
const GLOW_PX = 96;

/** A soft round halo, rendered once per colour: far cheaper than `shadowBlur` every frame. */
function glowSprite(color: string): HTMLCanvasElement {
  let sprite = glowSprites.get(color);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = GLOW_PX;
    const g = sprite.getContext('2d')!;
    const r = GLOW_PX / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, color);
    grad.addColorStop(0.35, color.replace(/[\d.]+\)$/, '0.32)'));
    grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = grad;
    g.fillRect(0, 0, GLOW_PX, GLOW_PX);
    glowSprites.set(color, sprite);
  }
  return sprite;
}

function drawGlow(ctx: CanvasRenderingContext2D, theme: Theme, x: number, y: number, r: number, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.drawImage(glowSprite(theme.enemyGlow), x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

/** 0 = eyes open, 1 = shut. A quick blink now and then, out of step between creatures. */
function blink(anim: number, e: Enemy): number {
  const t = (anim + e.phase * 9000) % 3100;
  return t < 140 ? Math.sin((t / 140) * Math.PI) : 0;
}

// ---------------------------------------------------------------------------------------------
// Wisp — a lost spirit: a hood of flame around an empty face, dragging a flickering tail
// ---------------------------------------------------------------------------------------------

const TAIL_BEADS = 14;
const TAIL_SPACING = 0.066; // cells between beads (close enough to read as one flame)

function drawWisp(ctx: CanvasRenderingContext2D, theme: Theme, e: Enemy, dist: number, anim: number): void {
  const head = enemyPoseAt(e, dist);
  const bob = Math.sin(anim / 260 + e.phase * TAU) * 0.035;
  const pulse = 0.5 + 0.5 * Math.sin(anim / 190 + e.phase * 9);
  const x = head.x;
  const y = head.y + bob;

  drawGlow(ctx, theme, x, y, 0.85, 0.5 + 0.15 * pulse);

  // Flame body: overlapping beads along the walked path, one fill per layer.
  ctx.fillStyle = theme.enemy;
  ctx.globalAlpha = 0.5;
  flame(ctx, e, dist, anim, bob, 0.31, 1);
  ctx.globalAlpha = 1;
  flame(ctx, e, dist, anim, bob, 0.255, 0.72);

  // Embers shed from the tail tip.
  ctx.fillStyle = HOT;
  for (let i = 0; i < 2; i++) {
    const life = (anim / 700 + i * 0.5 + e.phase) % 1;
    const p = enemyPoseAt(e, dist - 0.75 - life * 0.5);
    ctx.globalAlpha = 0.8 * (1 - life);
    ctx.beginPath();
    ctx.arc(p.x + Math.sin(anim / 130 + i * 4) * 0.1, p.y + bob - life * 0.12, 0.035 * (1 - life * 0.5), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The empty face, leaning the way it travels, and the eyes further still.
  ctx.fillStyle = theme.ink;
  ctx.beginPath();
  ctx.ellipse(x + head.dx * 0.05, y + 0.02 + head.dy * 0.05, 0.2, 0.18, 0, 0, TAU);
  ctx.fill();
  const open = 1 - blink(anim, e);
  ctx.fillStyle = HOT;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(
      x + head.dx * 0.1 + side * 0.085,
      y + 0.015 + head.dy * 0.09,
      0.066,
      Math.max(0.008, 0.042 * open),
      side * -0.55, // slanted down towards the middle: a scowl
      0,
      TAU,
    );
    ctx.fill();
  }
}

/** One layer of the wisp's body: head bead, tapering tail, and three licks rising off the hood. */
function flame(
  ctx: CanvasRenderingContext2D,
  e: Enemy,
  dist: number,
  anim: number,
  bob: number,
  radius: number,
  reach: number,
): void {
  ctx.beginPath();
  let head!: EnemyPose;
  for (let i = 0; i < TAIL_BEADS; i++) {
    const p = enemyPoseAt(e, dist - i * TAIL_SPACING * reach);
    if (i === 0) head = p;
    const k = i / (TAIL_BEADS - 1);
    const sway = Math.sin(anim / 85 - k * 6) * 0.1 * k;
    const px = p.x - p.dy * sway;
    const py = p.y + bob + p.dx * sway;
    const r = radius * (1 - 0.86 * k ** 0.85);
    ctx.moveTo(px + r, py);
    ctx.arc(px, py, r, 0, TAU);
  }
  for (let i = -1; i <= 1; i++) {
    const flick = Math.sin(anim / 95 + i * 2.1 + e.phase * 7);
    const bx = head.x + i * radius * 0.62;
    const by = head.y + bob - radius * (i === 0 ? 0.8 : 0.55);
    const h = radius * (i === 0 ? 0.75 : 0.6) + flick * 0.04;
    const w = radius * 0.36;
    // Licks bend away from the direction of travel.
    ctx.moveTo(bx - w, by + 0.06);
    ctx.quadraticCurveTo(bx - w * 0.4, by - h * 0.4, bx + i * 0.05 - head.dx * 0.12, by - h);
    ctx.quadraticCurveTo(bx + w * 0.7, by - h * 0.3, bx + w, by + 0.06);
  }
  ctx.fill();
}

// ---------------------------------------------------------------------------------------------
// Crawler — a one-eyed armoured crawler, seen from above, its body bending round corners
// ---------------------------------------------------------------------------------------------

/** Body plates from tail to head: distance from the lethal point (cells) and radii. */
const PLATES = [
  { at: -0.36, r: 0.13 },
  { at: -0.2, r: 0.185 },
  { at: 0, r: 0.215 },
];
const HEAD_AT = 0.24;
const LEG_AT = [-0.3, -0.12, 0.08]; // where each pair of legs joins the body

function drawCrawler(ctx: CanvasRenderingContext2D, theme: Theme, e: Enemy, dist: number, anim: number): void {
  const mid = enemyPoseAt(e, dist);
  drawGlow(ctx, theme, mid.x, mid.y, 0.8, 0.45);

  // Legs: opposite sides and neighbouring pairs step in turn; feet are planted by the ground
  // covered, so they never skate.
  ctx.strokeStyle = theme.enemy;
  ctx.lineWidth = 0.055;
  ctx.beginPath();
  LEG_AT.forEach((at, i) => {
    const p = enemyPoseAt(e, dist + at);
    for (const side of [-1, 1]) {
      const stride = Math.sin(dist * TAU * 1.5 + i * Math.PI + (side > 0 ? Math.PI : 0));
      const lean = (i - 1) * 0.12 + stride * 0.1; // fan out front and back, swinging fore-aft
      const kx = 0.05 + lean * 0.5;
      const fx = lean;
      const nx = -p.dy * side;
      const ny = p.dx * side;
      ctx.moveTo(p.x + nx * 0.12, p.y + ny * 0.12);
      ctx.lineTo(p.x + nx * 0.29 + p.dx * kx, p.y + ny * 0.29 + p.dy * kx);
      ctx.lineTo(p.x + nx * 0.4 + p.dx * fx, p.y + ny * 0.4 + p.dy * fx);
    }
  });
  ctx.stroke();

  // Armour plates, tail first so each overlaps the one behind.
  ctx.lineWidth = 0.05;
  for (const plate of PLATES) {
    const p = enemyPoseAt(e, dist + plate.at);
    ctx.fillStyle = SHELL;
    ctx.strokeStyle = theme.enemy;
    ctx.beginPath();
    ctx.arc(p.x, p.y, plate.r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // lit ridge across the back
    ctx.strokeStyle = SHELL_LIT;
    ctx.beginPath();
    ctx.moveTo(p.x - p.dy * plate.r * 0.5, p.y + p.dx * plate.r * 0.5);
    ctx.lineTo(p.x + p.dy * plate.r * 0.5, p.y - p.dx * plate.r * 0.5);
    ctx.stroke();
  }

  // Head with snapping jaws and one big eye that looks at the ground it is about to walk.
  const h = enemyPoseAt(e, dist + HEAD_AT);
  const a = Math.atan2(h.dy, h.dx);
  const bite = 0.25 + 0.2 * Math.sin(anim / 150);
  ctx.strokeStyle = theme.enemy;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const open = side * (0.75 + bite);
    const bx = h.x + Math.cos(a + open) * 0.14;
    const by = h.y + Math.sin(a + open) * 0.14;
    const tx = h.x + Math.cos(a + side * bite * 0.6) * 0.27;
    const ty = h.y + Math.sin(a + side * bite * 0.6) * 0.27;
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(h.x + Math.cos(a + open) * 0.25, h.y + Math.sin(a + open) * 0.25, tx, ty);
  }
  ctx.stroke();
  ctx.fillStyle = theme.enemy;
  ctx.beginPath();
  ctx.arc(h.x, h.y, 0.165, 0, TAU);
  ctx.fill();

  const ahead = enemyPoseAt(e, dist + HEAD_AT + 0.55);
  const open = 1 - blink(anim, e);
  const ex = h.x + h.dx * 0.025;
  const ey = h.y + h.dy * 0.025;
  ctx.fillStyle = HOT;
  ctx.beginPath();
  ctx.ellipse(ex, ey, Math.max(0.012, 0.11 * open), 0.11, a, 0, TAU);
  ctx.fill();
  if (open > 0.4) {
    const la = Math.atan2(ahead.y - h.y, ahead.x - h.x);
    ctx.fillStyle = theme.ink;
    ctx.beginPath();
    ctx.arc(ex + Math.cos(la) * 0.045, ey + Math.sin(la) * 0.045, 0.055, 0, TAU);
    ctx.fill();
  }
}
