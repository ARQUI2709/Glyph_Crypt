import './styles.css';
import { createGame, freshLevel, loadChamber, setLayout } from './game/state';
import type { Game } from './game/state';
import { tryStartMove } from './game/movement';
import type { MovementHandlers } from './game/movement';
import { startLoop } from './game/loop';
import { Renderer } from './render/canvas';
import { attachKeyboard } from './input/keyboard';
import { attachTouch } from './input/touch';
import { blip } from './audio/blip';
import { hideOverlay } from './ui/overlays';
import { setScreen, updateHud, updateMapHud } from './ui/hud';
import { advanceJourney, journeyProgress, loadJourney, updateJourneyStars } from './ui/journey';
import { showDeathScreen, showWinScreen } from './ui/screens';
import { shortcutFor } from './ui/shortcuts';
import { showWorldMap, stepMapFocus } from './ui/worldmap';
import { applyZoneTheme } from './ui/zone-theme';
import { layoutFromQuery } from './ui/preview';
import { highestUnlocked, loadProgress, recordWin } from './storage/progress';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const stage = document.getElementById('stage') as HTMLElement;
const mapBtn = document.getElementById('toMap') as HTMLButtonElement;

// `?layout=…` previews another way of laying out the chambers.
const previewLayout = layoutFromQuery(location.search);
if (previewLayout) setLayout(previewLayout);

const game: Game = createGame(0);
const renderer = new Renderer(canvas, stage);
let progress = loadProgress();

function startChamber(idx: number): void {
  hideOverlay();
  loadChamber(game, idx);
  applyZoneTheme(game.theme);
  setScreen('play'); // before resize: the header changes height with the screen
  renderer.resize(game);
  updateHud(game);
  loadJourney(game);
  game.state = 'playing';
}

function openWorldMap(): void {
  game.state = 'map';
  setScreen('map');
  updateMapHud(progress);
  showWorldMap(progress, startChamber);
}

const retry = () => startChamber(game.levelIndex);
const next = () => startChamber(game.levelIndex + 1);

const handlers: MovementHandlers = {
  onStarsChanged() {
    updateHud(game);
    updateJourneyStars(game);
  },
  onAdvance() {
    advanceJourney(game);
  },
  onDie(cause = 'hazard') {
    game.state = 'dead';
    game.moving = null;
    blip(140, 0.25, 'sawtooth');
    showDeathScreen({
      cause,
      progress: journeyProgress(game),
      onRetry: retry,
      onMap: openWorldMap,
    });
  },
  onWin() {
    game.state = 'win';
    game.moving = null;
    blip(880, 0.12);
    const { levelIndex, starsGot, dotsLeft } = game;
    const { dotsTotal } = game.level;
    progress = recordWin(progress, levelIndex, starsGot, dotsLeft === 0);
    showWinScreen({
      chamber: levelIndex,
      stars: starsGot,
      dots: dotsTotal - dotsLeft,
      dotsTotal,
      onNext: next,
      onRetry: retry,
      onMap: openWorldMap,
    });
    // Build the next chamber behind the win screen, once its stars have landed, so moving on is
    // as quick as a retry.
    setTimeout(() => {
      if (game.state === 'win') freshLevel(levelIndex + 1);
    }, 1200);
  },
};

attachKeyboard((dx, dy) => {
  if (game.state === 'map') stepMapFocus(dx > 0 || dy < 0 ? 1 : -1);
  else tryStartMove(game, dx, dy, handlers);
});
attachTouch(stage, (dx, dy) => tryStartMove(game, dx, dy, handlers));
mapBtn.onclick = openWorldMap;

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const action = shortcutFor(game.state, e.code);
  if (!action) return;
  // a focused button answers Enter/Space by itself
  const onButton = document.activeElement instanceof HTMLButtonElement;
  if (onButton && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) return;
  e.preventDefault();
  if (action === 'enter') startChamber(highestUnlocked(progress));
  else if (action === 'retry') retry();
  else if (action === 'next') next();
  else openWorldMap();
});

window.addEventListener('resize', () => {
  if (game.state === 'map') return; // the next chamber fits itself to the screen
  renderer.resize(game);
  if (game.state !== 'playing') renderer.draw(game, 0); // resizing wiped the picture behind the panel
});

startLoop(game, renderer, handlers);
openWorldMap();
