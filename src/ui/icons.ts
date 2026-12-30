/** Inline SVG markup that points at the sprite defined in `index.html`. */
export type IconName = 'star' | 'lock' | 'map' | 'glyph' | 'runes' | 'spike' | 'saw' | 'enemy';

export const icon = (name: IconName, cls = ''): string =>
  `<svg class="ico ico-${name} ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
