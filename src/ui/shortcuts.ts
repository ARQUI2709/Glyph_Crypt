import type { GameState } from '../core/types';

export type Shortcut = 'enter' | 'retry' | 'next' | 'map';

/**
 * What a non-movement key does on each screen. The main action always sits under Enter/Space so
 * the next attempt is one keypress away; `R` restarts and Escape/M go back to the map.
 */
export function shortcutFor(state: GameState, code: string): Shortcut | null {
  const go = code === 'Enter' || code === 'NumpadEnter' || code === 'Space';
  if (state === 'map') return go ? 'enter' : null;
  if (code === 'Escape' || code === 'KeyM') return state === 'menu' ? null : 'map';
  if (state === 'dead' && (go || code === 'KeyR')) return 'retry';
  if (state === 'win') return go ? 'next' : code === 'KeyR' ? 'retry' : null;
  return null;
}
