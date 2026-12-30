import type { Theme } from '../render/theme';

/** Parse `#rgb`, `#rrggbb` or `rgb[a](…)` into channels, dropping alpha. */
export function rgbOf(color: string): [number, number, number] {
  if (color.startsWith('#')) {
    const hex = color.length < 7 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1);
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  }
  const [r, g, b] = (color.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number);
  return [r, g, b];
}

/**
 * The CSS custom properties that follow a zone: its dark, the player's neon and its own tint. They
 * are space-separated channels, so the stylesheet can pick any alpha with `rgb(var(--neon) / .4)`.
 * Gold, traps, enemies and the portal mean the same in every zone and stay fixed in `:root`.
 */
export function zoneVars(theme: Theme): Record<string, string> {
  return {
    '--bg': rgbOf(theme.bg).join(' '),
    '--neon': rgbOf(theme.neon).join(' '),
    '--zone': zoneTint(theme).join(' '),
  };
}

/** The zone's signature for titles and lamps: its wall outline at full brightness, a touch of
 *  white added so even a deep blue reads as text. */
export function zoneTint(theme: Theme): [number, number, number] {
  const rgb = rgbOf(theme.wallGlow);
  const gain = 255 / Math.max(1, ...rgb);
  return rgb.map((c) => Math.round(c * gain * 0.84 + 255 * 0.14)) as [number, number, number];
}

/** Dress an element (the whole page by default) in a zone's colours. */
export function applyZoneTheme(theme: Theme, el: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(zoneVars(theme))) el.style.setProperty(name, value);
}
