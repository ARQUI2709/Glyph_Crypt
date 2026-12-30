/**
 * Palette + glow source of truth.
 *
 * A **zone** is five chambers with one complete palette: rock, floor, wall outline, engraved
 * ornament and the player's neon. `themeForChamber(idx)` picks it. The CSS `:root` block mirrors
 * zone 0 for the page chrome — keep the two in sync when retheming.
 *
 * Meanings never change between zones (see {@link SHARED}): gold is collectible, red/pink kills
 * and stays put, orange kills and is alive, purple is the way out. Zone colours therefore keep
 * clear of those: the warm zones use greyed-down outlines, and the player's neon is always a
 * different hue from the outline around it.
 */

/** What is carved into the deep rock of a zone. */
export type WallTexture = 'runes' | 'bricks' | 'crystals' | 'spires';

/** Chambers per zone — a zone is one leg of the journey, with its own name and palette. */
export const CHAMBERS_PER_ZONE = 5;

export interface Theme {
  zone: string; // display name of the zone
  bg: string; // darkness far from any path
  bgRgb: string; // the same, as a bare `r,g,b`
  wallFace: string; // rock lit by the path next to it (also the body of wall-mounted traps)
  wallGlow: string; // the outline of the path
  wallGlowSoft: string;
  /** Same outline as a bare `r,g,b`, for building any alpha. */
  outlineRgb: string;
  /** Rock right behind the outline, `r,g,b`; it fades to `bg` with depth. */
  rockRgb: string;
  floor: string;
  /** Tile highlights on the floor, `r,g,b`. */
  floorRgb: string;
  neon: string;
  neonGlow: string;
  neonRgb: string;
  /** Floor lit by the player's passage, `r,g,b`: the neon's hue at floor brightness. Laying the
   *  neon itself over a floor of the opposite hue would only turn it grey. */
  litRgb: string;
  gold: string;
  goldGlowStrong: string;
  goldGlow: string;
  spike: string;
  spikeGlow: string;
  enemy: string;
  enemyGlow: string;
  exit: string; // completed with alpha + ')'
  exitGlow: string;
  ink: string;
  texture: WallTexture;
}

// Same in every zone, so a colour always means the same thing.
const SHARED = {
  gold: '#ffcb3d',
  goldGlowStrong: 'rgba(255,203,61,0.95)',
  goldGlow: 'rgba(255,203,61,0.8)',
  spike: '#ff3b6b',
  spikeGlow: 'rgba(255,59,107,0.8)',
  enemy: '#ff8a3d', // distinct from the red traps: a living thing, not a mechanism
  enemyGlow: 'rgba(255,138,61,0.8)',
  exit: 'rgba(177,77,255,',
  exitGlow: 'rgba(177,77,255,0.9)',
  ink: '#060911',
} as const;

interface Zone {
  zone: string;
  bg: string;
  bgRgb: string;
  wallFace: string;
  outlineRgb: string;
  rockRgb: string;
  floor: string;
  floorRgb: string;
  neon: string;
  neonRgb: string;
  litRgb: string;
  texture: WallTexture;
}

const zones: Zone[] = [
  {
    // cold stone at the mouth of the crypt (mirrors the CSS `:root`)
    zone: 'The Threshold',
    bg: '#050810',
    bgRgb: '5,8,16',
    wallFace: '#0e1c38',
    outlineRgb: '47,125,240',
    rockRgb: '14,32,72',
    floor: '#1a294b',
    floorRgb: '150,185,255',
    neon: '#25e0d8',
    neonRgb: '37,224,216',
    litRgb: '24,112,128',
    texture: 'runes',
  },
  {
    // ash-rose masonry; the mint glyph is its complement
    zone: 'Rose Catacombs',
    bg: '#0a060c',
    bgRgb: '10,6,12',
    wallFace: '#2a1826',
    outlineRgb: '190,140,166',
    rockRgb: '50,26,42',
    floor: '#35243a',
    floorRgb: '255,205,230',
    neon: '#7dffc4',
    neonRgb: '125,255,196',
    litRgb: '36,112,96',
    texture: 'bricks',
  },
  {
    // deep emerald; the glyph turns chartreuse
    zone: 'Verdant Vault',
    bg: '#030b09',
    bgRgb: '3,11,9',
    wallFace: '#0b2a22',
    outlineRgb: '44,176,132',
    rockRgb: '8,46,36',
    floor: '#14372d',
    floorRgb: '160,255,215',
    neon: '#d2ff5e',
    neonRgb: '210,255,94',
    litRgb: '104,124,38',
    texture: 'crystals',
  },
  {
    // weathered bronze, kept well below the brightness of real gold; the glyph is ice blue
    zone: 'Amber Spire',
    bg: '#0b0705',
    bgRgb: '11,7,5',
    wallFace: '#2b1f14',
    outlineRgb: '168,132,92',
    rockRgb: '50,33,18',
    floor: '#3a2b1f',
    floorRgb: '255,226,186',
    neon: '#74d4ff',
    neonRgb: '116,212,255',
    litRgb: '36,98,134',
    texture: 'spires',
  },
];

/** The full theme for a chamber: one zone per {@link CHAMBERS_PER_ZONE} chambers, cycling. */
export function themeForChamber(idx: number): Theme {
  const z = zones[Math.floor(idx / CHAMBERS_PER_ZONE) % zones.length];
  return {
    ...z,
    ...SHARED,
    wallGlow: `rgba(${z.outlineRgb},0.85)`,
    wallGlowSoft: `rgba(${z.outlineRgb},0.7)`,
    neonGlow: `rgba(${z.neonRgb},0.9)`,
  };
}

/** Base theme (zone 0) — kept as the default and CSS mirror. */
export const theme: Theme = themeForChamber(0);
