import type { Game } from '../game/state';
import { STARS_PER_LEVEL } from '../game/constants';
import type { Progress } from '../storage/progress';

const el = (id: string) => document.getElementById(id) as HTMLElement;
const lvlEl = el('lvl');
const zoneEl = el('zone');
const starsEl = el('stars');
const totalEl = el('totalStars');

export function updateHud(game: Game): void {
  lvlEl.textContent = String(game.levelIndex + 1);
  zoneEl.textContent = game.theme.zone;
  starsEl.textContent = `${game.starsGot}/${STARS_PER_LEVEL}`;
}

/** The map's own header: every star earned so far. */
export function updateMapHud(progress: Progress): void {
  const total = Object.values(progress.chambers).reduce((sum, c) => sum + c.starsBest, 0);
  totalEl.textContent = String(total);
}

/** Swap the header (and the foot hint) between the map and a chamber. */
export function setScreen(screen: 'map' | 'play'): void {
  el('app').dataset.screen = screen;
}
