import type { Theme } from './theme';

/** Every tone the glyph and its effects use, derived from the zone's neon colour. Built once per
 *  zone; the gradients are in unit-radius space, so they are reused at any size or stretch. */
export interface GlyphPalette {
  neon: string;
  light: string; // rim light
  hot: string; // almost white: the core of the wake, sparks
  deep: string; // engravings on the body
  ink: string;
  gold: string;
  body: CanvasGradient;
  halo: CanvasGradient;
}

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Blend two `#rrggbb` colours; `k` = 0 gives `a`, 1 gives `b`. */
export function mix(a: string, b: string, k: number, alpha = 1): string {
  const [p, q] = [parseHex(a), parseHex(b)];
  const c = p.map((v, i) => Math.round(v + (q[i] - v) * k));
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

export function glyphPalette(ctx: CanvasRenderingContext2D, theme: Theme): GlyphPalette {
  const { neon, ink, gold } = theme;
  const white = '#ffffff';
  // lit from the upper left, darkening towards the lower rim
  const body = ctx.createRadialGradient(-0.3, -0.38, 0.05, 0, 0, 1);
  body.addColorStop(0, mix(neon, white, 0.72));
  body.addColorStop(0.4, mix(neon, white, 0.22));
  body.addColorStop(0.78, neon);
  body.addColorStop(1, mix(neon, ink, 0.4));
  const halo = ctx.createRadialGradient(0, 0, 0.7, 0, 0, 2.3);
  halo.addColorStop(0, mix(neon, neon, 0, 0.62));
  halo.addColorStop(0.35, mix(neon, neon, 0, 0.2));
  halo.addColorStop(1, mix(neon, neon, 0, 0));
  return {
    neon,
    light: mix(neon, white, 0.6),
    hot: mix(neon, white, 0.82),
    deep: mix(neon, ink, 0.55),
    ink,
    gold,
    body,
    halo,
  };
}
