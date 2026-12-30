import { describe, it, expect } from 'vitest';
import { themeForChamber, theme, CHAMBERS_PER_ZONE, EXIT_RGB, GOLD_RGB, type Theme } from '../src/render/theme';

const zones = [0, 1, 2, 3].map((z) => themeForChamber(z * CHAMBERS_PER_ZONE));

type Rgb = [number, number, number];
const rgb = (c: string): Rgb =>
  (c.startsWith('#')
    ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    : c.split(',').map(Number)) as Rgb;

/** Hue 0..360, saturation (HSV) 0..1 and relative luminance 0..1. */
function look(c: string): { hue: number; sat: number; lum: number } {
  const [r, g, b] = rgb(c).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hue = 0;
  if (d) hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return { hue: hue * 60, sat: max ? d / max : 0, lum: 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) };
}
const hueGap = (a: string, b: string) => {
  const d = Math.abs(look(a).hue - look(b).hue);
  return Math.min(d, 360 - d);
};

describe('themeForChamber', () => {
  it('gives every zone of 5 chambers its own complete palette', () => {
    expect(themeForChamber(0)).toEqual(themeForChamber(4));
    expect(themeForChamber(5)).toEqual(themeForChamber(9));
    const own: (keyof Theme)[] = ['zone', 'bg', 'wallFace', 'wallGlow', 'floor', 'neon', 'texture'];
    for (const key of own) expect(new Set(zones.map((z) => z[key])).size, key).toBe(4);
  });

  it('names the zones and cycles after the last one', () => {
    expect(zones.map((z) => z.zone)).toEqual([
      'The Threshold',
      'Rose Catacombs',
      'Verdant Vault',
      'Amber Spire',
    ]);
    expect(themeForChamber(20)).toEqual(themeForChamber(0));
  });

  it('keeps the meaning of collectible, trap, enemy and portal colors in every zone', () => {
    const fixed: (keyof Theme)[] = ['gold', 'spike', 'enemy', 'enemyGlow', 'exit', 'ink'];
    for (const z of zones) for (const key of fixed) expect(z[key], key).toBe(zones[0][key]);
  });

  it('exposes chamber 0 as the default `theme` (CSS mirror)', () => {
    expect(theme).toEqual(themeForChamber(0));
    expect(theme.neon).toBe('#25e0d8');
    expect(theme.wallFace).toBe('#0e1c38');
  });

  it('spells each `…Rgb` triplet the same as the color it mirrors', () => {
    for (const z of zones) {
      expect(rgb(z.neonRgb)).toEqual(rgb(z.neon));
      expect(rgb(z.bgRgb)).toEqual(rgb(z.bg));
      expect(z.wallGlow).toContain(z.outlineRgb);
      expect(rgb(GOLD_RGB)).toEqual(rgb(z.gold));
      expect(rgb(EXIT_RGB)).toEqual(rgb(z.exit));
    }
  });
});

describe('zone palettes stay readable', () => {
  it('player neon and wall outline never share a hue', () => {
    for (const z of zones) expect(hueGap(z.neon, z.outlineRgb), z.zone).toBeGreaterThan(30);
  });

  it('player neon is never mistaken for gold, a trap, an enemy or the portal', () => {
    for (const z of zones)
      for (const c of [z.gold, z.spike, z.enemy, '177,77,255'])
        expect(hueGap(z.neon, c), z.zone).toBeGreaterThan(25);
  });

  it('an outline near a meaningful hue is greyed down and dimmer', () => {
    for (const z of zones) {
      for (const c of [z.gold, z.spike, z.enemy, '177,77,255']) {
        if (hueGap(z.outlineRgb, c) > 35) continue;
        expect(look(z.outlineRgb).sat, z.zone).toBeLessThan(0.6 * look(c).sat);
      }
      expect(look(z.outlineRgb).lum, z.zone).toBeLessThan(look(z.gold).lum * 0.6);
    }
  });

  it('floor is lighter than the rock beside it, and rock fades darker with depth', () => {
    for (const z of zones) {
      expect(look(z.floor).lum, z.zone).toBeGreaterThan(look(z.rockRgb).lum);
      expect(look(z.rockRgb).lum, z.zone).toBeGreaterThan(look(z.bg).lum);
      expect(look(z.litRgb).lum, z.zone).toBeGreaterThan(look(z.floor).lum);
      expect(look(z.outlineRgb).lum, z.zone).toBeGreaterThan(look(z.floor).lum * 4);
    }
  });
});
