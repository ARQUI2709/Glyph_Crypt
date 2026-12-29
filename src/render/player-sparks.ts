import type { Rng } from '../core/types';
import type { GlyphPalette } from './player-palette';

type Tone = 'light' | 'hot' | 'gold';

interface Spark {
  x: number; // cells
  y: number;
  vx: number; // cells per ms
  vy: number;
  age: number;
  life: number; // ms; a spark is free once age >= life
  size: number;
  tone: Tone;
}

/** Velocity left after 1 ms of drag. */
const DRAG = 0.992;
/** Length of the streak behind a spark, as time travelled. */
const STREAK_MS = 26;

/** A fixed pool of short-lived sparks (no allocation once built; the oldest is recycled). */
export class Sparks {
  private readonly pool: Spark[] = [];
  private next = 0;

  constructor(
    size: number,
    private readonly rng: Rng,
  ) {
    for (let i = 0; i < size; i++) {
      this.pool.push({ x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0, size: 0, tone: 'light' });
    }
  }

  /** Number of sparks still visible. */
  get alive(): number {
    return this.pool.reduce((n, s) => n + (s.age < s.life ? 1 : 0), 0);
  }

  clear(): void {
    for (const s of this.pool) s.life = 0;
  }

  /** Emit one spark at (x,y) heading `angle` ± `spread` (rad) with some variety in speed/life. */
  emit(x: number, y: number, angle: number, spread: number, speed: number, life: number, size: number, tone: Tone): void {
    const s = this.pool[this.next];
    this.next = (this.next + 1) % this.pool.length;
    const a = angle + (this.rng() * 2 - 1) * spread;
    const v = speed * (0.45 + 0.55 * this.rng());
    s.x = x;
    s.y = y;
    s.vx = Math.cos(a) * v;
    s.vy = Math.sin(a) * v;
    s.age = 0;
    s.life = life * (0.6 + 0.4 * this.rng());
    s.size = size;
    s.tone = tone;
  }

  update(dt: number): void {
    const keep = Math.pow(DRAG, dt);
    const travel = (1 - keep) / -Math.log(DRAG); // exact distance under exponential drag
    for (const s of this.pool) {
      if (s.age >= s.life) continue;
      s.age += dt;
      s.x += s.vx * travel;
      s.y += s.vy * travel;
      s.vx *= keep;
      s.vy *= keep;
    }
  }

  /** Draw as little streaks pointing back along their motion. Context scaled to 1 unit = 1 cell. */
  draw(ctx: CanvasRenderingContext2D, pal: GlyphPalette): void {
    ctx.lineCap = 'round';
    for (const s of this.pool) {
      if (s.age >= s.life) continue;
      const k = 1 - s.age / s.life;
      const back = Math.min(s.age, STREAK_MS); // never reaches behind where it was born
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.strokeStyle = pal[s.tone];
      ctx.lineWidth = s.size * (0.4 + 0.6 * k);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * back, s.y - s.vy * back);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
