import type { Progress } from '../storage/progress';
import { isUnlocked, highestUnlocked } from '../storage/progress';
import { STARS_PER_LEVEL } from '../game/constants';
import { CHAMBERS_PER_ZONE, themeForChamber, type Theme } from '../render/theme';
import { showOverlay, overlayEl } from './overlays';
import { icon } from './icons';
import { applyZoneTheme, rgbOf, zoneVars } from './zone-theme';
import {
  TRAIL_WIDTH,
  gateHeight,
  lastVisibleChamber,
  nodeHeight,
  rockPath,
  trailLayout,
  trailPath,
  type TrailGate,
  type TrailLayout,
  type TrailNode,
} from './trail';

/** How far the rock runs past the trail column on wide stages. */
const BLEED = 160;
/** Where the current chamber sits when the map opens, as a fraction of the visible height: below
 *  the middle, because the way ahead matters more than the way walked. */
const CURRENT_AT = 0.6;

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const numeral = (zone: number) => NUMERALS[zone] ?? String(zone + 1);
const zoneTheme = (zone: number): Theme => themeForChamber(zone * CHAMBERS_PER_ZONE);
const inlineVars = (theme: Theme) =>
  Object.entries(zoneVars(theme))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

type NodeState = 'locked' | 'open' | 'cleared' | 'perfect';

/** A chamber counts as cleared once the next one is open: it can be beaten without any star. */
function nodeState(progress: Progress, idx: number): NodeState {
  if (!isUnlocked(progress, idx)) return 'locked';
  const rec = progress.chambers[idx];
  if (rec?.dotsCleared && rec.starsBest === STARS_PER_LEVEL) return 'perfect';
  return isUnlocked(progress, idx + 1) || rec?.starsBest ? 'cleared' : 'open';
}

function nodeLabel(state: NodeState, idx: number, stars: number): string {
  const name = `Chamber ${idx + 1}`;
  if (state === 'locked') return `${name}, locked`;
  if (state === 'open') return `${name}, not cleared yet`;
  return `${name}, ${state}, ${stars} of ${STARS_PER_LEVEL} stars`;
}

function nodeHtml(progress: Progress, node: TrailNode, current: number): string {
  const { idx, x, y } = node;
  const state = nodeState(progress, idx);
  const stars = progress.chambers[idx]?.starsBest ?? 0;
  const pips =
    state === 'cleared' || state === 'perfect'
      ? `<span class="pips">${Array.from({ length: STARS_PER_LEVEL }, (_, i) =>
          icon('star', i < stars ? 'got' : ''),
        ).join('')}</span>`
      : '';
  const here = idx === current ? `<span class="here">${icon('runes')}${icon('glyph')}</span>` : '';
  const cls = ['node', state, idx === current ? 'current' : ''].join(' ');
  return `<button class="${cls}" data-idx="${idx}" ${state === 'locked' ? 'disabled' : ''}
    aria-label="${nodeLabel(state, idx, stars)}" ${idx === current ? 'aria-current="step"' : ''}
    style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;${inlineVars(themeForChamber(idx))}">
    <span class="disc">${state === 'locked' ? icon('lock') : ''}<span class="num">${idx + 1}</span></span>${pips}${here}
  </button>`;
}

function gateHtml(progress: Progress, gate: TrailGate): string {
  const first = gate.zone * CHAMBERS_PER_ZONE;
  const open = isUnlocked(progress, first);
  let stars = 0;
  for (let i = first; i < first + CHAMBERS_PER_ZONE; i++) stars += progress.chambers[i]?.starsBest ?? 0;
  const tally = open
    ? `<span class="tally">${icon('star')}${stars}/${CHAMBERS_PER_ZONE * STARS_PER_LEVEL}</span>`
    : `<span class="tally">${icon('lock')}</span>`;
  return `<div class="gate ${open ? '' : 'ahead'}"
    style="top:${gate.y.toFixed(1)}px;${inlineVars(zoneTheme(gate.zone))}">
    <span class="numeral">Zone ${numeral(gate.zone)}</span><h2>${zoneTheme(gate.zone).zone}</h2>${tally}</div>`;
}

/** Colour stops that hold each zone's colour through its chambers and blend across its gate. */
function zoneStops(layout: TrailLayout, color: (t: Theme) => string, alpha = 1): [number, string][] {
  const stops: [number, string][] = [];
  const blend = 70;
  for (const { zone, y } of layout.gates) {
    const c = `rgb(${rgbOf(color(zoneTheme(zone))).join(' ')} / ${alpha})`;
    stops.push([Math.min(layout.height, y + (zone ? -blend : blend)), c]);
    const next = layout.gates[zone + 1];
    stops.push([next ? next.y + blend : 0, c]);
  }
  return stops; // from the foot (largest y) up
}

function gradientDef(id: string, layout: TrailLayout, color: (t: Theme) => string): string {
  const stops = zoneStops(layout, color)
    .map(([y, c]) => `<stop offset="${(1 - y / layout.height).toFixed(4)}" stop-color="${c}"/>`)
    .join('');
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${layout.height}" y2="0">${stops}</linearGradient>`;
}

function sceneSvg(layout: TrailLayout, current: number): string {
  const { height } = layout;
  const here = nodeHeight(current);
  const rock = rockPath('left', height, -BLEED) + rockPath('right', height, TRAIL_WIDTH + BLEED);
  const walked = trailPath(0, here, height);
  const ahead = trailPath(here, height, height);
  return `<svg class="scene" width="${TRAIL_WIDTH}" height="${height}" aria-hidden="true">
    <defs>
      ${gradientDef('g-rock', layout, (t) => t.wallFace)}
      ${gradientDef('g-edge', layout, (t) => t.wallGlow)}
      ${gradientDef('g-neon', layout, (t) => t.neon)}
      <pattern id="p-bricks" width="40" height="40" patternUnits="userSpaceOnUse" y="${height % 40}">
        <path d="M0 .5H40M0 20.5H40M10.5 0V20M30.5 20V40" /></pattern>
    </defs>
    <path class="rock" d="${rock}"/><path class="bricks" d="${rock}"/>
    <path class="edge glow" d="${rock}"/><path class="edge" d="${rock}"/>
    <path class="ahead" d="${ahead}"/>
    <path class="walked halo" d="${walked}"/><path class="walked glow" d="${walked}"/><path class="walked" d="${walked}"/>
  </svg>`;
}

/**
 * Render the level-select world map into the overlay: a trail climbing from the foot of the crypt,
 * lit as far as the player has walked. Clicking an unlocked chamber starts it; the native scroll
 * container keeps a finger drag from ever counting as a tap.
 */
export function showWorldMap(progress: Progress, onSelect: (idx: number) => void): void {
  const current = highestUnlocked(progress);
  const layout = trailLayout(lastVisibleChamber(current));
  // each zone's own dark, under a breath of its tint
  const sky = [zoneStops(layout, (t) => t.wallGlow, 0.07), zoneStops(layout, (t) => t.bg)]
    .map((stops) => stops.map(([y, c]) => `${c} ${Math.round(layout.height - y)}px`).join(','))
    .map((stops) => `linear-gradient(to top,${stops})`)
    .join(',');
  showOverlay(
    `<div class="map-scroll"><div class="trail" style="height:${layout.height}px;background:${sky}">
      <div class="column">
        ${sceneSvg(layout, current)}
        ${layout.gates.map((g) => gateHtml(progress, g)).join('')}
        ${layout.nodes.map((node) => nodeHtml(progress, node, current)).join('')}
      </div>
      <div class="dark"></div>
    </div></div>`,
    'map',
  );

  const scroller = overlayEl().querySelector<HTMLElement>('.map-scroll')!;
  scroller.onclick = (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.node:not(:disabled)');
    if (btn) onSelect(Number(btn.dataset.idx));
  };

  // the page chrome takes the colours of whichever zone is in view
  let shownZone = -1;
  const followZone = () => {
    const middle = layout.height - (scroller.scrollTop + scroller.clientHeight * CURRENT_AT);
    let zone = 0;
    while (zone < layout.gates.length - 1 && middle > gateHeight(zone + 1)) zone++;
    if (zone === shownZone) return;
    shownZone = zone;
    applyZoneTheme(zoneTheme(zone));
  };
  scroller.scrollTop = layout.height - nodeHeight(current) - scroller.clientHeight * CURRENT_AT;
  scroller.addEventListener('scroll', followZone, { passive: true });
  followZone();
}

/** Keyboard: walk the focus along the unlocked chambers (+1 = onward, -1 = back). */
export function stepMapFocus(step: number): void {
  const open = [...overlayEl().querySelectorAll<HTMLButtonElement>('.node:not(:disabled)')];
  const from = open.indexOf(document.activeElement as HTMLButtonElement);
  const at = from < 0 ? open.length - 1 : Math.max(0, Math.min(open.length - 1, from + step));
  open[at]?.focus({ preventScroll: true });
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  open[at]?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
}
