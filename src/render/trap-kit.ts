import type { Theme } from './theme';

/**
 * Shared toolbox for the trap drawings: one danger palette derived from `theme.spike`, an
 * oriented local frame, and a sprite cache so glows are blurred once instead of every frame.
 */

/** Tones of the danger colour, from cold iron to white-hot. Red/pink in every zone. */
export interface Tones {
  iron: string; // plates and housings: near-black metal with a red cast
  ironLit: string; // the lit edge of that metal
  deep: string; // shaded facets
  dark: string; // cooled/spent parts
  base: string; // the danger colour itself
  lit: string; // facets catching the light
  light: string; // edges and highlights
  hot: string; // white-hot cores: reserved for things that kill NOW
}

const toneCache = new Map<string, Tones>();

export function tonesOf(theme: Theme): Tones {
  let t = toneCache.get(theme.spike);
  if (!t) {
    const red = theme.spike;
    t = {
      iron: mix(mix(red, '#20222e', 0.88), '#000000', 0.25),
      ironLit: mix(red, '#6d6a80', 0.72),
      deep: mix(red, theme.ink, 0.7),
      dark: mix(red, theme.ink, 0.42),
      base: red,
      lit: mix(red, '#ffffff', 0.18),
      light: mix(red, '#ffffff', 0.5),
      hot: mix(red, '#ffffff', 0.9),
    };
    toneCache.set(theme.spike, t);
  }
  return t;
}

/** Blend two `#rrggbb` colours; `k` = 0 gives `a`, 1 gives `b`. */
export function mix(a: string, b: string, k: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  let out = '#';
  for (const shift of [16, 8, 0]) {
    const ca = (pa >> shift) & 255;
    const cb = (pb >> shift) & 255;
    out += Math.round(ca + (cb - ca) * k).toString(16).padStart(2, '0');
  }
  return out;
}

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Enter a local frame whose origin is the world pixel (ox,oy) and whose +u axis is the unit grid
 * direction (dx,dy), measured in cells. Exact for the four directions, so edges stay crisp.
 */
export function enterFrame(ctx: CanvasRenderingContext2D, ox: number, oy: number, dx: number, dy: number, cell: number): void {
  ctx.transform(dx * cell, dy * cell, -dy * cell, dx * cell, ox, oy);
}

/** Device pixels per world pixel baked into sprites (the renderer caps the DPR at 2). */
const SPRITE_DPR = 2;
const sprites = new Map<string, HTMLCanvasElement>();

/**
 * A cached `w`×`h`-cell picture. `paint` runs once, in a frame measured in cells with the origin
 * at the top-left corner; `px(v)` converts cells to device pixels for `shadowBlur`, which ignores
 * the transform.
 */
export function sprite(
  id: string,
  color: string,
  cell: number,
  w: number,
  h: number,
  paint: (g: CanvasRenderingContext2D, px: (v: number) => number) => void,
): HTMLCanvasElement {
  const key = id + '|' + color + '|' + cell;
  let c = sprites.get(key);
  if (!c) {
    const s = cell * SPRITE_DPR;
    c = document.createElement('canvas');
    c.width = Math.ceil(w * s);
    c.height = Math.ceil(h * s);
    const g = c.getContext('2d')!;
    g.scale(s, s);
    paint(g, (v) => v * s);
    sprites.set(key, c);
  }
  return c;
}
