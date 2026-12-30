import type { Game } from '../game/state';
import type { Enemy, Hazard, LevelData } from '../core/types';
import { DOT, STAR } from '../core/types';
import { chamberSeed } from '../core/rng';
import { MOVE_INTERVAL, cellSizeFor } from '../game/constants';
import { cameraEase, cameraTarget } from './camera';
import { Ambience } from './ambience';
import { BoardArt } from './board';
import { Collectibles } from './collectibles';
import { VisitedCells, walkDistance } from './journey';
import { drawSprite, glowSprite, type Sprite } from './layer';
import { Portal } from './portal';
import type { Theme } from './theme';
import { drawSpikeFace, drawHazard } from './traps';
import { drawEnemy } from './enemies';
import { PlayerFx } from './player';

/** How long a freshly crossed cell stays brighter before settling into its faint tint, ms. */
const LIT_FADE = 700;

/** Width (cells) and strength of each layer of the visited trail. */
const TRAIL_PASSES = [[0.98, 0.13], [0.85, 0.1], [0.71, 0.1], [0.56, 0.1], [0.4, 0.1]];

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  /** Viewport size in CSS px (the canvas fills the portrait stage rectangle). */
  private viewW = 0;
  private viewH = 0;
  private dpr = 1;
  /** Player glyph + its motion effects (state derived from the game, frame to frame). */
  private playerFx = new PlayerFx();
  private board = new BoardArt();
  private portal = new Portal();
  private collectibles = new Collectibles();
  private ambience = new Ambience();
  /** Per-chamber bookkeeping, rebuilt when `game.level` becomes another object. */
  private level: LevelData | null = null;
  private visited!: VisitedCells;
  private toExit!: Int16Array;
  /** Trail of light through the visited cells, world px. */
  private trail = new Path2D();
  private crumbs = new Path2D();
  private trailKey = '';
  private flash: Sprite | null = null;
  private flashKey = '';

  constructor(
    private canvas: HTMLCanvasElement,
    private stage: HTMLElement,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
  }

  /** Fit the canvas to the (portrait) stage rectangle. The cell size follows from the stage
   *  WIDTH alone, never from the chamber: the zoom is the same everywhere and bigger boards
   *  scroll under the follow-camera. */
  resize(game: Game): void {
    const w = Math.max(1, this.stage.clientWidth);
    const h = Math.max(1, this.stage.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewW = w;
    this.viewH = h;
    this.dpr = dpr;
    game.cell = cellSizeFor(w, dpr);
    // snap the camera onto the player so a fresh chamber opens centered, no pan-in.
    const c = game.cell;
    const t = this.target(game, (game.player.x + 0.5) * c, (game.player.y + 0.5) * c);
    game.camera.x = t.x;
    game.camera.y = t.y;
  }

  private target(game: Game, px: number, py: number): { x: number; y: number } {
    const { cell, level } = game;
    return cameraTarget({
      px,
      py,
      dir: game.moving,
      goalY: (level.exit.y + 0.5) * cell,
      cell,
      worldW: level.cols * cell,
      worldH: level.rows * cell,
      viewW: this.viewW,
      viewH: this.viewH,
    });
  }

  /** (Re)build whatever depends on the chamber or the screen; cheap when nothing changed. */
  private prepare(game: Game): void {
    const { level, theme, cell } = game;
    if (level !== this.level) {
      this.level = level;
      this.visited = new VisitedCells(level.grid, level.start);
      this.toExit = walkDistance(level.grid, level.exit);
      this.trailKey = '';
    }
    const { dpr, viewW, viewH } = this;
    const flashKey = `${theme.neon}|${cell}|${dpr}`;
    if (flashKey !== this.flashKey) {
      this.flashKey = flashKey;
      this.flash = glowSprite(cell * 0.8, dpr, theme.neonRgb, 0.3);
    }
    this.board.ensure({ level, theme, cell, dpr }, viewW, viewH, chamberSeed(game.levelIndex));
    this.collectibles.ensure(theme, cell, dpr);
    this.portal.ensure(level, this.board.outline!, this.toExit, theme, cell, dpr);
  }

  /** Full redraw of the board, collectibles, exit portal and interpolated player. */
  draw(game: Game, dt: number): void {
    const { ctx, viewW, viewH, dpr } = this;
    const { theme, cell, level } = game;
    game.anim.t += dt;
    const t = game.anim.t;
    this.prepare(game);

    // interpolated player position (needed up front to drive the camera)
    const moving = game.moving;
    const f = moving ? Math.min(1, game.moveTimer / MOVE_INTERVAL) : 1;
    const back = 1 - f;
    const pcx = (game.player.x - (moving ? moving.dx * back : 0) + 0.5) * cell;
    const pcy = (game.player.y - (moving ? moving.dy * back : 0) + 0.5) * cell;

    this.playerFx.update(game, dt, pcx, pcy);
    this.visited.update(level.grid, game.player, t);

    // smooth the follow-camera toward its clamped, look-ahead target
    const target = this.target(game, pcx, pcy);
    const k = cameraEase(dt, moving !== null);
    game.camera.x += (target.x - game.camera.x) * k;
    game.camera.y += (target.y - game.camera.y) * k;
    // what is drawn snaps to device pixels, so the pre-rendered board never blurs or shimmers
    const camX = Math.round(game.camera.x * dpr) / dpr;
    const camY = Math.round(game.camera.y * dpr) / dpr;

    ctx.save();
    ctx.translate(-camX, -camY);
    this.board.draw(ctx, { x: camX, y: camY }, viewW, viewH);

    // cull to the visible window (+1 cell margin) for big scrolling boards
    const x0 = Math.max(0, Math.floor(camX / cell) - 1);
    const y0 = Math.max(0, Math.floor(camY / cell) - 1);
    const x1 = Math.min(level.cols - 1, Math.ceil((camX + viewW) / cell) + 1);
    const y1 = Math.min(level.rows - 1, Math.ceil((camY + viewH) / cell) + 1);
    // is a box of cells (grown a little, for glows) anywhere in that window?
    const near = (ax: number, ay: number, bx: number, by: number) =>
      Math.max(ax, bx) >= x0 - 1 && Math.min(ax, bx) <= x1 + 1 &&
      Math.max(ay, by) >= y0 - 1 && Math.min(ay, by) <= y1 + 1;

    this.drawVisited(theme, cell, t, x0, y0, x1, y1);

    const ex = (level.exit.x + 0.5) * cell;
    const ey = (level.exit.y + 0.5) * cell;
    this.portal.drawLight(ctx, ex, ey, t, cell);

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const tile = level.grid[y][x];
        const cx = (x + 0.5) * cell;
        const cy = (y + 0.5) * cell;
        if (tile === DOT) this.collectibles.drawDot(ctx, cx, cy, this.toExit[y * level.cols + x], t);
        else if (tile === STAR) this.collectibles.drawStar(ctx, cx, cy, t, cell);
      }
    }

    // air and vignette belong to the backdrop: nothing dangerous is ever dimmed by them
    ctx.save();
    ctx.translate(camX, camY);
    this.ambience.draw(ctx, theme, { x: camX, y: camY }, t, cell, dpr, viewW, viewH);
    ctx.restore();

    // the player's wake lies on the floor: above tiles, below everything dangerous
    this.playerFx.drawTrail(ctx, theme, cell);

    // spiked wall faces (mounted on the wall, pointing into the open cell)
    for (const s of level.spikes) if (near(s.x, s.y, s.x, s.y)) drawSpikeFace(ctx, theme, s, t, cell);

    // dynamic hazards (above tiles, below exit/player)
    for (const hz of level.hazards) {
      if (hazardNear(hz, near)) drawHazard(ctx, theme, hz, game.hazardClock, t, cell);
    }

    // enemies (above traps so a patrol is never hidden by one)
    for (const e of level.enemies) {
      if (enemyNear(e, near)) drawEnemy(ctx, theme, e, game.hazardClock, t, cell);
    }

    if (near(level.exit.x, level.exit.y, level.exit.x, level.exit.y)) this.portal.draw(ctx, ex, ey, t, cell);

    // player glyph (interpolated between cells; position computed above for the camera)
    this.playerFx.draw(ctx, theme, cell);

    ctx.restore();
  }

  /** Rebuild the trail of light through every visited cell (only when a new one was reached). */
  private updateTrail(cell: number): void {
    const { visited } = this;
    const key = `${visited.revision}|${cell}`;
    if (key === this.trailKey) return;
    this.trailKey = key;
    this.trail = new Path2D();
    this.crumbs = new Path2D();
    const rows = visited.since.length / visited.cols;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < visited.cols; x++) {
        if (!visited.has(x, y)) continue;
        const cx = (x + 0.5) * cell;
        const cy = (y + 0.5) * cell;
        // joined to its right and lower neighbours; the stub keeps a lone cell from vanishing
        this.trail.moveTo(cx, cy);
        this.trail.lineTo(visited.has(x + 1, y) ? cx + cell : cx + 0.01, cy);
        if (visited.has(x, y + 1)) {
          this.trail.moveTo(cx, cy);
          this.trail.lineTo(cx, cy + cell);
        }
        if (visited.hadDot(x, y)) {
          this.crumbs.moveTo(cx + cell * 0.035, cy);
          this.crumbs.arc(cx, cy, cell * 0.035, 0, Math.PI * 2);
        }
      }
    }
  }

  /** The journey so far: visited floor stays faintly lit in the player's own colour. */
  private drawVisited(theme: Theme, cell: number, t: number, x0: number, y0: number, x1: number, y1: number): void {
    const { ctx, visited } = this;
    this.updateTrail(cell);
    ctx.strokeStyle = `rgb(${theme.litRgb})`;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // nested widths: brightest along the middle of the way, soft toward its sides
    for (const [w, a] of TRAIL_PASSES) {
      ctx.globalAlpha = a;
      ctx.lineWidth = w * cell;
      ctx.stroke(this.trail);
    }
    // a pinprick where each dot was, so the trail of crumbs reads as "lit", not as "gone"
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = theme.neon;
    ctx.fill(this.crumbs);
    // cells just crossed glow for a moment before settling
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const since = visited.since[y * visited.cols + x];
        if (since < 0 || t - since >= LIT_FADE) continue;
        ctx.globalAlpha = (1 - (t - since) / LIT_FADE) ** 2;
        drawSprite(ctx, this.flash!, (x + 0.5) * cell, (y + 0.5) * cell);
      }
    }
    ctx.globalAlpha = 1;
  }
}

type BoxTest = (ax: number, ay: number, bx: number, by: number) => boolean;

function hazardNear(h: Hazard, near: BoxTest): boolean {
  // one cell back for wall-mounted emitters, one past the end for impacts
  const a = Math.max(1, h.length);
  return near(h.x - h.dx, h.y - h.dy, h.x + h.dx * a, h.y + h.dy * a);
}

function enemyNear(e: Enemy, near: BoxTest): boolean {
  return e.path.some((c) => near(c.x, c.y, c.x, c.y));
}
