import type { Game } from '../game/state';
import { STAR } from '../core/types';
import { journeyMap, type JourneyMap } from '../core/journey';
import { icon } from './icons';

const bar = document.getElementById('journey') as HTMLElement;

let map: JourneyMap | null = null;
let shown = -1;

/** Lay out the bar for a freshly loaded chamber (the only time distances are computed). */
export function loadJourney(game: Game): void {
  map = journeyMap(game.level);
  bar.querySelectorAll('.j-star').forEach((s) => s.remove());
  for (const s of map.stars) {
    const mark = document.createElement('span');
    mark.className = 'j-star';
    mark.style.left = s.at * 100 + '%';
    mark.innerHTML = icon('star');
    bar.append(mark);
  }
  shown = -1;
  advanceJourney(game);
}

/** Progress 0..1 at the player's current cell. */
export function journeyProgress(game: Game): number {
  return map ? map.at(game.player.x, game.player.y) : 0;
}

/** Move the marker. Runs on every cell entered, so it only touches one CSS variable, and only when
 *  the value changes (all the cells of one slide share a distance). */
export function advanceJourney(game: Game): void {
  const p = journeyProgress(game);
  if (p === shown) return;
  shown = p;
  bar.style.setProperty('--p', String(p));
}

/** Light the stars whose cell no longer holds one. */
export function updateJourneyStars(game: Game): void {
  const marks = bar.querySelectorAll('.j-star');
  map?.stars.forEach((s, i) => {
    marks[i].classList.toggle('got', game.level.grid[s.y][s.x] !== STAR);
  });
}
