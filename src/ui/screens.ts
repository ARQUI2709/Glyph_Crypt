import type { DeathCause } from '../game/movement';
import { STARS_PER_LEVEL } from '../game/constants';
import { CHAMBERS_PER_ZONE, themeForChamber } from '../render/theme';
import { showOverlay, overlayEl } from './overlays';
import { icon, type IconName } from './icons';

/** Copy for each way to die: what happened, and the one thing worth trying next. */
const DEATHS: Record<DeathCause, { icon: IconName; title: string; tip: string }> = {
  spike: {
    icon: 'spike',
    title: 'Impaled',
    tip: 'That wall had teeth. Look at where a slide ends before you flick.',
  },
  hazard: {
    icon: 'saw',
    title: 'Trapped',
    tip: 'Every trap keeps a rhythm. Watch one full beat, then go.',
  },
  enemy: {
    icon: 'enemy',
    title: 'Caught',
    tip: 'It always walks the same round. Learn it and slip in behind.',
  },
};

const button = (id: string, label: string, key: string, cls = '') =>
  `<button id="${id}" class="btn ${cls}">${label}<kbd aria-hidden="true">${key}</kbd></button>`;

const onClick = (id: string, fn: () => void) => {
  overlayEl().querySelector<HTMLButtonElement>('#' + id)!.onclick = fn;
};

/** Sits at the foot of the stage, so what killed the player stays in view above it. */
export function showDeathScreen(o: {
  cause: DeathCause;
  progress: number; // 0..1 of the way to the portal
  onRetry(): void;
  onMap(): void;
}): void {
  const d = DEATHS[o.cause];
  showOverlay(
    `<div class="panel ${o.cause}" role="dialog" aria-labelledby="panelTitle">
      <h2 id="panelTitle"><span class="emblem">${icon(d.icon)}</span>${d.title}</h2>
      <p>${d.tip}</p>
      <div class="meter" style="--p:${o.progress}"><i></i></div>
      <div class="meter-note">${Math.round(o.progress * 100)}% of the way to the portal</div>
      <div class="btn-row">
        ${button('mapBtn', 'Map', 'Esc')}
        ${button('retryBtn', 'Try again', '⏎', 'primary')}
      </div>
    </div>`,
    'dead',
  );
  onClick('retryBtn', o.onRetry);
  onClick('mapBtn', o.onMap);
}

export function showWinScreen(o: {
  chamber: number;
  stars: number;
  dots: number;
  dotsTotal: number;
  onNext(): void;
  onRetry(): void;
  onMap(): void;
}): void {
  const allStars = o.stars === STARS_PER_LEVEL;
  const allDots = o.dots === o.dotsTotal;
  const perfect = allStars && allDots;
  const title = perfect ? 'Perfect' : allStars ? 'All stars' : 'Cleared';
  const ahead = o.chamber + 1;
  const nextLabel =
    ahead % CHAMBERS_PER_ZONE === 0 ? `Enter ${themeForChamber(ahead).zone}` : 'Next chamber';
  const row = Array.from(
    { length: STARS_PER_LEVEL },
    (_, i) => `<span class="big-star ${i < o.stars ? 'got' : ''}" style="--i:${i}">${icon('star')}</span>`,
  ).join('');
  showOverlay(
    `<div class="panel win ${perfect ? 'perfect' : ''}" role="dialog" aria-labelledby="panelTitle">
      <div class="big-stars" role="img" aria-label="${o.stars} of ${STARS_PER_LEVEL} stars">${row}</div>
      <div class="eyebrow">Chamber ${o.chamber + 1}</div>
      <h2 id="panelTitle">${title}</h2>
      <div class="meter gold" style="--p:${o.dotsTotal ? o.dots / o.dotsTotal : 1}"><i></i></div>
      <div class="meter-note">${allDots ? 'Every star-dot swept' : `${o.dots} of ${o.dotsTotal} star-dots`}</div>
      ${button('nextBtn', nextLabel, '⏎', 'primary')}
      <div class="btn-row">
        ${button('retryBtn', 'Replay', 'R')}
        ${button('mapBtn', 'Map', 'Esc')}
      </div>
    </div>`,
    'win',
  );
  onClick('nextBtn', o.onNext);
  onClick('retryBtn', o.onRetry);
  onClick('mapBtn', o.onMap);
}
