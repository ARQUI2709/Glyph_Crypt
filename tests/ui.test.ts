import { describe, it, expect, vi, beforeEach } from 'vitest';
import { shortcutFor } from '../src/ui/shortcuts';
import { layoutFromQuery } from '../src/ui/preview';
import { rgbOf, zoneVars } from '../src/ui/zone-theme';
import { themeForChamber } from '../src/render/theme';
import { freshLevel } from '../src/game/state';
import { FLOOR } from '../src/core/types';
import type { Progress } from '../src/storage/progress';

describe('shortcutFor', () => {
  it('puts the main action of each screen under Enter and Space', () => {
    for (const key of ['Enter', 'Space']) {
      expect(shortcutFor('map', key)).toBe('enter');
      expect(shortcutFor('dead', key)).toBe('retry');
      expect(shortcutFor('win', key)).toBe('next');
      expect(shortcutFor('playing', key)).toBeNull();
    }
  });

  it('retries with R only once the run is over, and leaves with Escape', () => {
    expect(shortcutFor('dead', 'KeyR')).toBe('retry');
    expect(shortcutFor('playing', 'KeyR')).toBeNull();
    for (const s of ['playing', 'dead', 'win'] as const) expect(shortcutFor(s, 'Escape')).toBe('map');
    expect(shortcutFor('map', 'Escape')).toBeNull();
  });
});

describe('layoutFromQuery', () => {
  it('accepts the known layouts and ignores anything else', () => {
    expect(layoutFromQuery('?layout=serpent')).toBe('serpent');
    expect(layoutFromQuery('?a=1&layout=rooms')).toBe('rooms');
    expect(layoutFromQuery('?layout=nope')).toBeUndefined();
    expect(layoutFromQuery('')).toBeUndefined();
  });
});

describe('zone colours', () => {
  it('parses the colour formats a theme uses', () => {
    expect(rgbOf('#25e0d8')).toEqual([37, 224, 216]);
    expect(rgbOf('#fff')).toEqual([255, 255, 255]);
    expect(rgbOf('rgba(47,125,240,0.85)')).toEqual([47, 125, 240]);
  });

  it('gives each zone its own valid channels', () => {
    const vars = [0, 5, 10, 15].map((i) => zoneVars(themeForChamber(i)));
    for (const v of vars) for (const c of Object.values(v)) expect(c).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
    expect(new Set(vars.map((v) => v['--neon'])).size).toBe(4);
  });
});

describe('freshLevel', () => {
  it('hands out a pristine board on every retry', () => {
    const first = freshLevel(0);
    const pristine = first.grid.map((r) => r.join('')).join('\n');
    first.grid = first.grid.map((r) => r.fill(FLOOR));
    expect(freshLevel(0).grid.map((r) => r.join('')).join('\n')).toBe(pristine);
  });
});

describe('world map', () => {
  const progress: Progress = {
    chambers: {
      0: { starsBest: 3, dotsCleared: true, unlocked: true },
      1: { starsBest: 0, dotsCleared: false, unlocked: true }, // beaten without a star
      2: { starsBest: 2, dotsCleared: false, unlocked: true },
      3: { starsBest: 0, dotsCleared: false, unlocked: true },
    },
    lastPlayed: 2,
  };
  const node = (i: number) => document.querySelector<HTMLButtonElement>(`[data-idx="${i}"]`)!;

  beforeEach(() => {
    vi.resetModules(); // overlays.ts looks its element up on import
    document.body.innerHTML = '<div id="overlay" class="overlay"></div>';
  });

  it('shows each chamber in its state and marks where the player stands', async () => {
    const { showWorldMap } = await import('../src/ui/worldmap');
    showWorldMap(progress, () => {});
    expect(node(0).classList).toContain('perfect');
    expect(node(1).classList).toContain('cleared');
    expect(node(1).querySelectorAll('.pips .got')).toHaveLength(0);
    expect(node(2).querySelectorAll('.pips .got')).toHaveLength(2);
    expect(node(3).classList).toContain('current');
    expect(node(3).getAttribute('aria-current')).toBe('step');
    expect(document.querySelectorAll('.current')).toHaveLength(1);
    expect(node(4).disabled).toBe(true);
    expect(node(4).getAttribute('aria-label')).toBe('Chamber 5, locked');
  });

  it('enters unlocked chambers only', async () => {
    const { showWorldMap } = await import('../src/ui/worldmap');
    const onSelect = vi.fn();
    showWorldMap(progress, onSelect);
    node(4).click();
    expect(onSelect).not.toHaveBeenCalled();
    node(2).querySelector<HTMLElement>('.num')!.click(); // a tap lands on the inner element
    expect(onSelect.mock.calls).toEqual([[2]]);
  });
});
