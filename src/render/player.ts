import type { Game } from '../game/state';
import type { Theme } from './theme';
import { W } from '../core/types';
import type { Grid, Vec } from '../core/types';
import { mulberry32 } from '../core/rng';
import { damp, launchEase, stepSpring, type Spring } from './player-motion';
import { glyphPalette, type GlyphPalette } from './player-palette';
import { Sparks } from './player-sparks';
import { Trail, drawWake } from './player-trail';

/** Body radius at rest, in cells. */
const RADIUS = 0.34;
/** Stretch along the slide at full speed (+) and squash against the wall on a hard stop (−). */
const SLIDE_STRETCH = 0.3;
const IMPACT_SQUASH = 0.36;
const CROUCH_SQUASH = 0.2;
/** A slide this long (cells) lands with full force; shorter ones land softer. */
const FULL_IMPACT = 5;
/** How long the glyph stays delighted after picking up a star. */
const HAPPY_MS = 750;

type MarkKind = 'launch' | 'impact' | 'star' | 'spawn';
const MARK_LIFE: Record<MarkKind, number> = { launch: 300, impact: 380, star: 520, spawn: 420 };

/** A one-shot ring drawn where something happened. */
interface Mark {
  kind: MarkKind;
  x: number; // cells
  y: number;
  dx: number; // slide direction (launch/impact)
  dy: number;
  born: number;
  power: number; // 0..1
}

const DIRS: readonly Vec[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

/** Eyes centred, looking straight out of the screen. */
const AHEAD: Vec = { x: 0, y: 0 };

/**
 * The player glyph and its motion effects. `update` runs once per frame with the interpolated
 * centre (world px) and derives everything it needs by watching the game between frames, so the
 * game layer knows nothing about effects. All positions are kept in cells.
 */
export class PlayerFx {
  readonly trail = new Trail();
  readonly sparks: Sparks;
  /** Drawn centre in cells — always between the launch cell and where the slide really is. */
  x = 0;
  y = 0;

  private readonly rng = mulberry32(0x61797068);
  private clock = 0;
  private marks: Mark[] = [];

  // what the game looked like last frame
  private level: Game['level'] | null = null;
  private move: Game['moving'] = null;
  private stars = 0;
  private dots = 0;

  /** Cell the current slide left from (or where the glyph is resting). */
  private from: Vec = { x: 0, y: 0 };
  private heading: Vec = { x: 0, y: 0 };
  private restMs = 0;

  // body pose
  private axis: 'x' | 'y' = 'x'; // axis `stretch` acts along
  private stretch: Spring = { value: 0, velocity: 0 };
  private leanX: Spring = { value: 0, velocity: 0 };
  private leanY: Spring = { value: 0, velocity: 0 };
  private pop: Spring = { value: 1, velocity: 0 }; // overall scale
  private speed = 0; // 0 at rest .. 1 sliding, smoothed
  private charge = 0; // glow gained from sweeping dots

  // face
  private lookX = 0;
  private lookY = 0;
  private glance: Vec = AHEAD;
  private glanceEnd = 0;
  private nextGlance = 0;
  private nextBlink = 0;
  private blinkAt = -1e9;
  private happyUntil = 0;

  private palette: GlyphPalette | null = null;
  private paletteKey = '';

  constructor() {
    this.sparks = new Sparks(48, this.rng);
  }

  /** True when nothing is left on screen but the glyph itself. */
  get settled(): boolean {
    return !this.trail.strokes.length && !this.marks.length && this.sparks.alive === 0;
  }

  update(game: Game, dt: number, x: number, y: number): void {
    if (game.level !== this.level) this.reset(game);
    const before = this.clock;
    this.clock += dt;
    this.restMs += dt;

    if (game.moving !== this.move) {
      // A slide always runs to the next wall, so if a new one already began within this frame we
      // still know the corner it turned at.
      if (this.move) this.land(game.moving ? slideEnd(game.level.grid, this.from, this.move) : game.player);
      if (game.moving) this.launch(game.moving, before);
    }

    let crouch = false;
    if (this.move) {
      const { dx, dy } = this.move;
      const raw = (x / game.cell - 0.5 - this.from.x) * dx + (y / game.cell - 0.5 - this.from.y) * dy;
      const dist = launchEase(raw);
      this.x = this.from.x + 0.5 + dx * dist;
      this.y = this.from.y + 0.5 + dy * dist;
      this.trail.extend(dist, this.clock);
      crouch = raw < -0.35;
    } else {
      this.from.x = game.player.x;
      this.from.y = game.player.y;
      this.x = x / game.cell;
      this.y = y / game.cell;
    }

    this.watchPickups(game);
    this.pose(dt, crouch);
    this.face(game, dt);
    this.sparks.update(dt);
    this.trail.prune(this.clock);
    this.marks = this.marks.filter((m) => this.clock - m.born < MARK_LIFE[m.kind]);
  }

  /** New chamber (or a retry): forget everything and pop in at the entrance. */
  private reset(game: Game): void {
    const { start } = game.level;
    this.level = game.level;
    this.move = null;
    this.stars = game.starsGot;
    this.dots = game.dotsLeft;
    this.from = { x: start.x, y: start.y };
    this.heading = { x: 0, y: 0 };
    this.trail.clear();
    this.sparks.clear();
    this.marks = [];
    for (const s of [this.stretch, this.leanX, this.leanY]) s.value = s.velocity = 0;
    this.pop = { value: 0.45, velocity: 0 };
    this.speed = this.charge = this.lookX = this.lookY = 0;
    this.restMs = 0;
    this.happyUntil = 0;
    this.glanceEnd = 0;
    this.nextGlance = this.clock + 1600;
    this.nextBlink = this.clock + 1200;
    this.mark('spawn', start.x + 0.5, start.y + 0.5, 0, 0, 1);
  }

  private launch(move: NonNullable<Game['moving']>, t: number): void {
    const { dx, dy } = move;
    const cx = this.from.x + 0.5;
    const cy = this.from.y + 0.5;
    this.move = move;
    this.heading = { x: dx, y: dy };
    this.trail.begin(cx, cy, dx, dy, t);
    this.setAxis(dx ? 'x' : 'y');
    // (faint when chaining moves quickly, so corners don't pile up with rings)
    this.mark('launch', cx, cy, dx, dy, Math.min(1, 0.25 + this.restMs / 400));
    // a puff kicked back from where it pushed off
    const back = Math.atan2(-dy, -dx);
    for (const side of [-0.7, 0, 0.7]) {
      this.sparks.emit(cx - dx * 0.4, cy - dy * 0.4, back + side, 0.2, 0.005, 240, 0.035, 'light');
    }
  }

  private land(at: Vec): void {
    if (!this.move) return;
    const { dx, dy } = this.move;
    const dist = Math.abs(at.x - this.from.x) + Math.abs(at.y - this.from.y);
    const power = Math.min(1, 0.4 + (0.6 * dist) / FULL_IMPACT);
    this.trail.extend(dist, this.clock);
    this.move = null;
    this.from = { x: at.x, y: at.y };
    this.restMs = 0;
    this.glanceEnd = 0;
    this.nextGlance = this.clock + 1800;
    if (dist === 0) return;

    this.stretch.value = -IMPACT_SQUASH * power;
    this.stretch.velocity = 0;
    // press the squashed body against the wall it hit (it stays inside its own cell)
    const press = 0.46 - RADIUS * (1 + this.stretch.value);
    this.leanX.value = dx * press * power;
    this.leanY.value = dy * press * power;
    this.leanX.velocity = this.leanY.velocity = 0;

    const wx = at.x + 0.5 + dx * 0.46;
    const wy = at.y + 0.5 + dy * 0.46;
    this.mark('impact', wx, wy, dx, dy, power);
    // sparks skid both ways along the wall and bounce off it
    const n = Math.round(4 + 6 * power);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const angle = Math.atan2(dx * side - dy * 0.5, -dy * side - dx * 0.5);
      const off = 0.22 * side;
      this.sparks.emit(wx - dy * off, wy + dx * off, angle, 0.6, 0.013 * power, 360, 0.045, i % 3 ? 'light' : 'hot');
    }
  }

  private setAxis(axis: 'x' | 'y'): void {
    if (axis === this.axis) return;
    // a squash along one axis is a stretch along the other: carry the wobble over the turn
    this.axis = axis;
    this.stretch.value *= -0.6;
    this.stretch.velocity *= -0.6;
  }

  private watchPickups(game: Game): void {
    if (game.starsGot > this.stars) {
      const cx = game.player.x + 0.5;
      const cy = game.player.y + 0.5;
      this.happyUntil = this.clock + HAPPY_MS;
      this.charge = 1;
      this.mark('star', cx, cy, 0, 0, 1);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const [ox, oy] = [Math.cos(a) * 0.3, Math.sin(a) * 0.3]; // clear of the happy face
        this.sparks.emit(cx + ox, cy + oy, a, 0.25, 0.01, 520, 0.06, i % 2 ? 'gold' : 'hot');
      }
    }
    if (game.dotsLeft < this.dots) this.charge = Math.min(1, this.charge + 0.22 * (this.dots - game.dotsLeft));
    this.stars = game.starsGot;
    this.dots = game.dotsLeft;
  }

  private pose(dt: number, crouch: boolean): void {
    const sliding = this.move !== null;
    if (sliding) stepSpring(this.stretch, crouch ? -CROUCH_SQUASH : SLIDE_STRETCH, 0.075, 0.8, dt);
    else stepSpring(this.stretch, 0, 0.026, 0.36, dt);
    // while crouching the body also shifts back a touch, away from where it is about to go
    const lean = crouch ? -0.07 : 0;
    stepSpring(this.leanX, lean * this.heading.x, sliding ? 0.08 : 0.028, sliding ? 0.9 : 0.5, dt);
    stepSpring(this.leanY, lean * this.heading.y, sliding ? 0.08 : 0.028, sliding ? 0.9 : 0.5, dt);
    stepSpring(this.pop, 1, 0.022, 0.45, dt);
    this.speed = damp(this.speed, sliding ? 1 : 0, sliding ? 35 : 120, dt);
    this.charge = damp(this.charge, 0, 260, dt);
  }

  private face(game: Game, dt: number): void {
    const { clock } = this;
    if (!this.move && clock >= this.nextGlance) {
      // idle: now and then it glances down one of the open ways out
      const { x, y } = game.player;
      const open = DIRS.filter((d) => !isWall(game.level.grid, x + d.x, y + d.y));
      this.glance = open.length ? open[Math.floor(this.rng() * open.length)] : AHEAD;
      this.glanceEnd = clock + 800;
      this.nextGlance = clock + 2600 + this.rng() * 2200;
    }
    // it looks where it is going, and keeps looking there for a moment after it lands
    const travelling = this.move !== null || this.restMs < 380;
    const look = travelling ? this.heading : clock < this.glanceEnd ? this.glance : AHEAD;
    const reach = travelling ? 1 : 0.8;
    const tau = this.move ? 22 : 70;
    this.lookX = damp(this.lookX, look.x * reach, tau, dt);
    this.lookY = damp(this.lookY, look.y * reach, tau, dt);

    if (clock >= this.nextBlink) {
      if (this.restMs > 600) this.blinkAt = clock;
      const double = this.rng() < 0.2;
      this.nextBlink = clock + (double ? 260 : 2200 + this.rng() * 2400);
    }
  }

  private mark(kind: MarkKind, x: number, y: number, dx: number, dy: number, power: number): void {
    this.marks.push({ kind, x, y, dx, dy, power, born: this.clock });
  }

  private paletteFor(ctx: CanvasRenderingContext2D, theme: Theme): GlyphPalette {
    if (!this.palette || this.paletteKey !== theme.neon) {
      this.palette = glyphPalette(ctx, theme);
      this.paletteKey = theme.neon;
    }
    return this.palette;
  }

  /** The wake left on the floor — drawn under traps, enemies and the exit. */
  drawTrail(ctx: CanvasRenderingContext2D, theme: Theme, cell: number): void {
    if (!this.trail.strokes.length) return;
    ctx.save();
    ctx.scale(cell, cell);
    drawWake(ctx, this.trail, this.clock, this.paletteFor(ctx, theme));
    ctx.restore();
  }

  /** The glyph itself — drawn last, on top of everything. */
  draw(ctx: CanvasRenderingContext2D, theme: Theme, cell: number): void {
    const pal = this.paletteFor(ctx, theme);
    ctx.save();
    ctx.scale(cell, cell);
    ctx.lineCap = 'round';
    for (const m of this.marks) drawMark(ctx, m, (this.clock - m.born) / MARK_LIFE[m.kind], pal);
    ctx.save();
    this.drawGlyph(ctx, pal);
    ctx.restore();
    this.sparks.draw(ctx, pal);
    ctx.restore();
  }

  private drawGlyph(ctx: CanvasRenderingContext2D, pal: GlyphPalette): void {
    const calm = 1 - this.speed;
    const breath = Math.sin(this.clock / 420) * calm;
    ctx.translate(this.x + this.leanX.value, this.y + this.leanY.value + breath * 0.012);

    // glow on the floor around it, fed by the dots it sweeps
    const glow = RADIUS * (1 + 0.16 * this.charge + 0.05 * breath);
    ctx.save();
    ctx.scale(glow, glow);
    ctx.globalAlpha = 0.8 + 0.2 * this.charge;
    ctx.fillStyle = pal.halo;
    ctx.beginPath();
    ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // body space: unit radius, stretched along the slide with its area roughly preserved
    const along = 1 + this.stretch.value;
    const across = along ** -0.7;
    const r = RADIUS * this.pop.value * (1 + 0.025 * breath);
    const sx = this.axis === 'x' ? along : across;
    const sy = this.axis === 'x' ? across : along;
    ctx.scale(r * sx, r * sy);

    this.drawAura(ctx, pal, calm);

    // dark rim: keeps the bright body apart from its own wake and from whatever it overlaps
    ctx.fillStyle = pal.ink;
    ctx.globalAlpha = 0.25 + 0.35 * calm;
    ctx.beginPath();
    ctx.arc(0, 0, 1.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = pal.body;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    // rim light
    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 0.1;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(0, 0, 0.92, -2.75, -1.15);
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(0, 0, 0.92, 0.5, 1.7);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // the face deforms less than the body, so the eyes keep their shape at speed
    ctx.scale(sx ** -0.7, sy ** -0.7);
    this.drawFace(ctx, pal);
  }

  /** Three slowly turning rune-arcs that fold away while it slides. */
  private drawAura(ctx: CanvasRenderingContext2D, pal: GlyphPalette, calm: number): void {
    if (calm < 0.03) return;
    ctx.strokeStyle = pal.neon;
    ctx.lineWidth = 0.09;
    ctx.globalAlpha = calm * (0.55 + 0.45 * this.charge);
    const spin = this.clock / 1500;
    const r = 1.3 - 0.2 * (1 - calm);
    for (let i = 0; i < 3; i++) {
      const a = spin + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(0, 0, r, a, a + 1.25);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r, a + 1.66, a + 1.67);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawFace(ctx: CanvasRenderingContext2D, pal: GlyphPalette): void {
    const lx = this.lookX * 0.27;
    const ly = this.lookY * 0.24;
    // engraved mark on the brow, shifting a little less than the eyes (so the face has depth)
    ctx.strokeStyle = pal.deep;
    ctx.lineWidth = 0.09;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(lx * 0.6 - 0.17, ly * 0.6 - 0.72);
    ctx.lineTo(lx * 0.6, ly * 0.6 - 0.54);
    ctx.lineTo(lx * 0.6 + 0.17, ly * 0.6 - 0.72);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = pal.ink;
    const happy = this.clock < this.happyUntil;
    const gap = (happy ? 0.35 : 0.31) - 0.04 * Math.abs(this.lookX);
    // squeezed shut on impact, quick blinks when idle
    const blink = Math.abs(this.clock - this.blinkAt - 60) / 60;
    const shut = this.restMs < 70 && this.stretch.value < -0.1 && !this.move;
    const open = shut ? 0 : Math.min(1, blink);
    for (const side of [-1, 1]) {
      const ex = lx + side * gap;
      const ey = ly - 0.02;
      ctx.beginPath();
      if (happy) {
        ctx.lineWidth = 0.15;
        ctx.moveTo(ex - 0.17, ey + 0.1);
        ctx.quadraticCurveTo(ex, ey - 0.26, ex + 0.17, ey + 0.1);
      } else if (open < 0.4) {
        ctx.lineWidth = 0.13;
        ctx.moveTo(ex - 0.13, ey + 0.05);
        ctx.lineTo(ex + 0.13, ey + 0.05);
      } else {
        ctx.lineWidth = 0.25;
        ctx.moveTo(ex, ey - 0.15 * open);
        ctx.lineTo(ex, ey + 0.15 * open);
      }
      ctx.stroke();
    }
  }
}

/** Draw a one-shot ring at progress `k` (0..1). Context scaled to 1 unit = 1 cell. */
function drawMark(ctx: CanvasRenderingContext2D, m: Mark, k: number, pal: GlyphPalette): void {
  const out = 1 - (1 - k) ** 3; // fast then easing out
  const fade = (1 - k) ** 1.5;
  if (m.kind === 'impact') {
    // the wall face lights up where it was struck…
    const tx = -m.dy;
    const ty = m.dx;
    const half = 0.18 + 0.3 * out;
    ctx.strokeStyle = pal.light;
    ctx.globalAlpha = Math.max(0, 1 - k * 2) * m.power;
    ctx.lineWidth = 0.08 * (1 - k);
    ctx.beginPath();
    ctx.moveTo(m.x - tx * half, m.y - ty * half);
    ctx.lineTo(m.x + tx * half, m.y + ty * half);
    ctx.stroke();
    // …and a ripple spreads back into the room (half rings: nothing goes through the wall)
    const facing = Math.atan2(-m.dy, -m.dx);
    ctx.strokeStyle = pal.neon;
    for (let i = 0; i < 2; i++) {
      const r = (0.25 + 0.55 * out) * (1 - 0.32 * i) * (0.6 + 0.4 * m.power);
      ctx.globalAlpha = fade * (0.8 - 0.35 * i) * m.power;
      ctx.lineWidth = 0.075 * (1 - 0.6 * k);
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, r * 0.62, r, facing, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
    }
  } else {
    const r = m.kind === 'launch' ? 0.3 + 0.17 * out : m.kind === 'star' ? 0.25 + 0.75 * out : 0.95 - 0.6 * out;
    ctx.strokeStyle = m.kind === 'star' ? pal.gold : pal.neon;
    ctx.globalAlpha = (m.kind === 'spawn' ? Math.sin(Math.PI * k) : fade) * 0.75 * m.power;
    ctx.lineWidth = 0.08 * (1 - 0.7 * k);
    ctx.beginPath();
    ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function isWall(grid: Grid, x: number, y: number): boolean {
  return (grid[y]?.[x] ?? W) === W;
}

/** The cell where a slide from `at` along (dx,dy) meets its wall. */
function slideEnd(grid: Grid, at: Vec, move: { dx: number; dy: number }): Vec {
  let { x, y } = at;
  while (!isWall(grid, x + move.dx, y + move.dy)) {
    x += move.dx;
    y += move.dy;
  }
  return { x, y };
}
