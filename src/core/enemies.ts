import type { Enemy, EnemyKind, Grid, LevelData, Rng, Vec } from './types';
import { W } from './types';
import { chamberSeed, mulberry32, rint } from './rng';
import { hazardCellsAt } from './hazards';
import {
  buildSlideMap,
  REACTION_TICKS,
  roundTrips,
  solveTimed,
  ThreatTimeline,
  type Move,
  type SlideMap,
} from './timedsearch';

/**
 * Living enemies: creatures that walk the open floor and turn corners (traps are mechanisms fixed
 * to walls and only ever move in a straight line).
 *
 * Like hazards, an enemy's position is a pure function of the clock, so a chamber stays
 * deterministic and every patrol can be learned by watching it.
 */

/** Ms to cross one cell. Both are whole numbers of player ticks (40 ms), about 6–8× slower than
 *  the player: fast enough to threaten, slow enough to read and to slip behind. */
export const WISP_STEP = 240;
export const CRAWLER_STEP = 320;

/** Mechanic gating, same cadence as the hazards: one creature debuts, then they combine. */
export function unlockedEnemies(idx: number): EnemyKind[] {
  const kinds: EnemyKind[] = [];
  if (idx >= 3) kinds.push('wisp');
  if (idx >= 8) kinds.push('crawler');
  return kinds;
}

/** How many enemies a chamber may hold: 1 in each debut chamber, then a slow ramp capped at 4. */
export function enemyBudget(idx: number): number {
  if (idx < 3) return 0;
  if (idx < 6 || idx === 8) return 1; // wisp debut / crawler debut
  return Math.min(4, 2 + Math.floor(Math.max(0, idx - 9) / 5));
}

// ---------------------------------------------------------------------------------------------
// Motion — pure functions of the clock
// ---------------------------------------------------------------------------------------------

/** Cells walked in one full patrol: once round a loop, or to the end and back. */
export function patrolSteps(e: Enemy): number {
  return e.closed ? e.path.length : Math.max(1, 2 * (e.path.length - 1));
}

/** Ms for one full patrol. */
export function enemyPeriod(e: Enemy): number {
  return patrolSteps(e) * e.stepMs;
}

const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** The path cell `step` cells into the patrol (any integer; wraps, and folds back if open). */
function cellAtStep(e: Enemy, step: number): Vec {
  const n = patrolSteps(e);
  const i = wrap(step, n);
  return e.path[i < e.path.length ? i : n - i];
}

/** Distance walked at clock `t`, in cells. Whole numbers are cell centres. Not wrapped. */
export function enemyDistance(e: Enemy, t: number): number {
  return t / e.stepMs + e.phase * patrolSteps(e);
}

/**
 * The one LETHAL cell right now: the cell whose centre the creature is nearest to. Single source
 * of truth for collision, and by construction the cell its drawn body is in (see enemyPoseAt).
 */
export function enemyCellAt(e: Enemy, t: number): Vec {
  return cellAtStep(e, Math.round(enemyDistance(e, t)));
}

/** Where to draw a creature, in cells (integers are cell centres). */
export interface EnemyPose {
  x: number;
  y: number;
  /** Velocity direction, length ≤ 1. Swings smoothly through corners and through zero when a
   *  patrol doubles back, so eyes and bodies can follow it directly. */
  dx: number;
  dy: number;
  /** Distance walked in cells — the gait phase (legs move with the ground covered). */
  dist: number;
}

/**
 * The pose at a given walked distance. Inside each cell the body follows a quadratic curve from
 * the edge it enters by to the edge it leaves by, bending through the centre: straight cells give
 * plain constant speed, corners are rounded, dead turns ease in and out. The curve never leaves
 * its cell, so the body is always inside the lethal cell. Sampling smaller distances gives the
 * exact trail behind the creature, which is how tails and body segments follow it round corners.
 */
export function enemyPoseAt(e: Enemy, dist: number): EnemyPose {
  const step = Math.round(dist);
  const c = cellAtStep(e, step);
  const a = cellAtStep(e, step - 1);
  const b = cellAtStep(e, step + 1);
  const u = dist - step + 0.5; // 0 at the edge we came in by, 1 at the edge we leave by
  const inX = (c.x - a.x) / 2; // half-steps: from entry edge to centre, from centre to exit edge
  const inY = (c.y - a.y) / 2;
  const outX = (b.x - c.x) / 2;
  const outY = (b.y - c.y) / 2;
  const v = 1 - u;
  return {
    x: c.x - v * v * inX + u * u * outX,
    y: c.y - v * v * inY + u * u * outY,
    dx: 2 * (v * inX + u * outX),
    dy: 2 * (v * inY + u * outY),
    dist,
  };
}

/** The pose at clock `t`. */
export function enemyRender(e: Enemy, t: number): EnemyPose {
  return enemyPoseAt(e, enemyDistance(e, t));
}

// ---------------------------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------------------------

/** Keeps enemy rolls off the chamber's own random sequence, so adding or tuning enemies never
 *  changes a layout, a spike or a hazard. */
const ENEMY_SALT = 0x5bd1e995;

const WISP_LENGTHS = [5, 6, 7, 8, 9]; // patrol length in cells
const WISP_WALKS = 90; // random patrols drawn per wisp before ranking
const CRAWLER_LOOP: [number, number] = [6, 22]; // min/max cells round a loop
const MAX_TRIALS = 40; // best-ranked patrols put to the (costly) fairness proof per enemy
const START_CLEARANCE = 3; // cells kept clear around the entrance
/** Clocks (in ticks) the proof is repeated from, because nobody leaves the entrance at exactly
 *  t = 0. Spaced just under the longest wait a proof allows, so whenever the player sets off
 *  there is a proven run a few seconds away; a prime step avoids beating with the trap cycles. */
const PROOF_STARTS = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => n * 97);
/** Reaction slack (ticks) the proofs try to guarantee, best first. */
const REACTIONS = [REACTION_TICKS, REACTION_TICKS / 2];

interface Patrol {
  kind: EnemyKind;
  path: Vec[];
  closed: boolean;
  score: number;
}

/** What placement needs to know about a finished chamber. */
interface Site {
  grid: Grid;
  cols: number;
  /** Open cells no patrol may use: start area, exit, stars, hazard footprints, other patrols. */
  forbidden: Set<number>;
  /** Cells crossed by the shortest full-clear run, and the ones where it comes to rest. */
  traffic: Set<number>;
  rests: Set<number>;
}

const DIR4: [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

const isOpen = (g: Grid, x: number, y: number) => g[y]?.[x] !== undefined && g[y][x] !== W;

function openNeighbours(g: Grid, x: number, y: number): number {
  let n = 0;
  for (const [dx, dy] of DIR4) if (isOpen(g, x + dx, y + dy)) n++;
  return n;
}

/**
 * Populate a finished chamber with enemies. Pure and deterministic; reads the level, never
 * changes it. Works on any grid: everything it needs is derived from the open floor and from the
 * shortest run that clears the chamber.
 *
 * Fairness: a patrol may cover cells where the player rests — a creature that turns corridor
 * corners has to — so the hazards' rule ("never on a route stop") does not fit. Instead each
 * patrol is only accepted once {@link solveTimed} finds a full clear with every hazard and every
 * accepted enemy running, with human reaction slack, from several entry moments. It must also leave
 * the board as open as it found it ({@link roundTrips}): no dot sealed off, no way back cut. The
 * entrance itself is never threatened, so the player can always study the room first.
 */
export function placeEnemies(
  level: LevelData,
  idx: number,
  rng: Rng = mulberry32((chamberSeed(idx) ^ ENEMY_SALT) >>> 0),
): Enemy[] {
  const kinds = unlockedEnemies(idx);
  const budget = enemyBudget(idx);
  if (!kinds.length || budget <= 0) return [];

  const map = buildSlideMap(level);
  let threats!: ThreatTimeline;
  let run: Move[] | null = null;
  // Some chambers are tight from their traps alone. Then enemies are held to the slack the chamber
  // already has, so they never make it tighter; if not even that can be proven, none are added.
  for (const reaction of REACTIONS) {
    threats = new ThreatTimeline(level.cols, reaction);
    for (const h of level.hazards) threats.add((ms) => hazardCellsAt(h, ms));
    run = solveTimed(map, threats);
    if (run) break;
  }
  if (!run) return [];

  const site = surveySite(level, run, threats);
  const reach = roundTrips(map, threats).size;
  const enemies: Enemy[] = [];
  for (let slot = 0; slot < budget; slot++) {
    // Newest creature first: it debuts alone, then leads every mix it takes part in.
    const kind = kinds[kinds.length - 1 - (slot % kinds.length)];
    const other = kinds.find((k) => k !== kind);
    const place = (k: EnemyKind) => placeOne(k, site, map, threats, reach, rng);
    const enemy = place(kind) ?? (other && place(other));
    if (!enemy) break; // the chamber is full: later slots would search the same floor
    enemies.push(enemy);
    // Claim the patrol and its surroundings so two creatures never share a corridor.
    for (const c of enemy.path) {
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) site.forbidden.add((c.y + oy) * site.cols + c.x + ox);
    }
  }
  return enemies;
}

/** Gather the cells patrols must avoid and the cells the player actually uses. */
function surveySite(level: LevelData, run: Move[], threats: ThreatTimeline): Site {
  const { grid, cols, start, exit, stars } = level;
  // Every cell a hazard can ever strike: traps and creatures must read separately.
  const forbidden = new Set<number>();
  threats.rows.forEach((row, cell) => row && forbidden.add(cell));
  for (const v of [exit, ...stars]) forbidden.add(v.y * cols + v.x);
  for (let y = 0; y < level.rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (Math.abs(x - start.x) + Math.abs(y - start.y) <= START_CLEARANCE) forbidden.add(y * cols + x);
    }
  }
  const traffic = new Set<number>();
  const rests = new Set<number>();
  for (const { slide } of run) {
    for (const c of slide.cells) traffic.add(c);
    rests.add(slide.end);
  }
  return { grid, cols, forbidden, traffic, rests };
}

/** Rank this kind's possible patrols and return the first one that keeps the chamber fair, `reach`
 *  being the number of cells that can be swept on round trips from the entrance. */
function placeOne(
  kind: EnemyKind,
  site: Site,
  map: SlideMap,
  threats: ThreatTimeline,
  reach: number,
  rng: Rng,
): Enemy | undefined {
  const patrols = kind === 'wisp' ? wispPatrols(site, rng) : crawlerPatrols(site, rng);
  patrols.sort((a, b) => b.score - a.score);
  for (const { path, closed } of patrols.slice(0, MAX_TRIALS)) {
    const enemy: Enemy = {
      kind,
      path,
      closed,
      stepMs: kind === 'wisp' ? WISP_STEP : CRAWLER_STEP,
      phase: rng(),
    };
    threats.add((ms) => [enemyCellAt(enemy, ms)]);
    const fair =
      roundTrips(map, threats).size === reach && PROOF_STARTS.every((tick) => solveTimed(map, threats, tick));
    if (fair) return enemy;
    threats.clear(path);
  }
  return undefined;
}

/** May a creature walk here? Dead ends are out: whoever rests in one could not flee it. */
function walkable(site: Site, x: number, y: number): boolean {
  return isOpen(site.grid, x, y) && !site.forbidden.has(y * site.cols + x) && openNeighbours(site.grid, x, y) > 1;
}

const countIn = (site: Site, path: Vec[], set: Set<number>) =>
  path.reduce((n, c) => n + (set.has(c.y * site.cols + c.x) ? 1 : 0), 0);

/**
 * How well a patrol guards the player's run. Crossing it is the whole point of an enemy; sitting
 * on the cells where the run must rest is allowed but costs, so it only happens where it pays.
 */
function relevance(site: Site, path: Vec[]): number {
  return Math.min(countIn(site, path, site.traffic), 5) * 0.5 - countIn(site, path, site.rests) * 0.4;
}

/**
 * Wisp patrols: open walks with at least one turn, grown both ways from a cell the player crosses.
 * A walk never brushes past itself, so on screen it always reads as one clear line.
 */
function wispPatrols(site: Site, rng: Rng): Patrol[] {
  const seeds = [...site.traffic]
    .map((k) => ({ x: k % site.cols, y: Math.floor(k / site.cols) }))
    .filter((c) => walkable(site, c.x, c.y));
  if (!seeds.length) return [];
  const out: Patrol[] = [];
  const known = new Set<string>();
  for (let n = 0; n < WISP_WALKS; n++) {
    const path = growWalk(site, seeds[rint(rng, seeds.length)], WISP_LENGTHS[rint(rng, WISP_LENGTHS.length)], rng);
    const turns = countTurns(path);
    const [a, z] = [path[0], path[path.length - 1]];
    const id = [a.x, a.y, z.x, z.y, path.length].join();
    if (path.length < WISP_LENGTHS[0] || turns === 0 || known.has(id)) continue;
    known.add(id);
    // Prefer lanes over open floor (a spirit haunting a passage), one or two bends, real traffic.
    const lanes = path.filter((c) => openNeighbours(site.grid, c.x, c.y) === 2).length / path.length;
    const score = 3 * lanes + relevance(site, path) + (turns <= 2 ? 1 : 0) + wallEnds(site.grid, path) + 1.5 * rng();
    out.push({ kind: 'wisp', path, closed: false, score });
  }
  return out;
}

/** A self-avoiding walk of about `length` cells through `seed`, mostly straight. */
function growWalk(site: Site, seed: Vec, length: number, rng: Rng): Vec[] {
  const path: Vec[] = [seed];
  const first = rint(rng, 4);
  // Extend one end until its share is done or it is stuck, then the other end takes the rest.
  extend(site, path, first, 1 + rint(rng, length - 1), rng);
  path.reverse();
  extend(site, path, (first + 2) % 4, length, rng);
  return path;
}

/** Push cells onto the end of `path` until it has `length` cells or no legal step is left. */
function extend(site: Site, path: Vec[], dir: number, length: number, rng: Rng): void {
  let straight = path.length > 1 ? 1 : 0; // cells since the last bend
  while (path.length < length) {
    const end = path[path.length - 1];
    const legal = (d: number) => {
      const x = end.x + DIR4[d][0];
      const y = end.y + DIR4[d][1];
      if (!walkable(site, x, y)) return false;
      // must not touch any earlier cell except the one it grows from
      return path.every((c) => c === end || Math.abs(c.x - x) + Math.abs(c.y - y) > 1);
    };
    const side = rng() < 0.5 ? 1 : 3;
    const bends = [(dir + side) % 4, (dir + 4 - side) % 4];
    // A bend every now and then, but never two in a row: legs of 2+ cells read as a route.
    const wantBend = straight >= 2 && rng() < 0.3;
    const order = wantBend ? [...bends, dir] : straight >= 1 || path.length === 1 ? [dir, ...bends] : [dir];
    const next = order.find(legal);
    if (next === undefined) return;
    straight = next === dir ? straight + 1 : 0;
    dir = next;
    path.push({ x: end.x + DIR4[dir][0], y: end.y + DIR4[dir][1] });
  }
}

/** 0–1: do both ends of the walk run into a wall? Turning back there needs no explanation. */
function wallEnds(g: Grid, path: Vec[]): number {
  const n = path.length;
  const beyond = (end: Vec, prev: Vec) => isOpen(g, 2 * end.x - prev.x, 2 * end.y - prev.y);
  return (beyond(path[0], path[1]) ? 0 : 0.5) + (beyond(path[n - 1], path[n - 2]) ? 0 : 0.5);
}

function countTurns(path: Vec[]): number {
  let n = 0;
  for (let i = 2; i < path.length; i++) {
    if (path[i].x - path[i - 1].x !== path[i - 1].x - path[i - 2].x) n++;
  }
  return n;
}

/**
 * Crawler patrols: rectangular rings of open floor, either round a block of wall or along a room's
 * edge. Scored by how much of the ring has a wall to cling to.
 */
function crawlerPatrols(site: Site, rng: Rng): Patrol[] {
  const { grid } = site;
  const out: Patrol[] = [];
  const maxSide = CRAWLER_LOOP[1] / 2;
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < site.cols; x++) {
      if (!walkable(site, x, y)) continue;
      // Grow the top edge right and the left edge down while they stay walkable.
      for (let w = 2; w <= maxSide && walkable(site, x + w - 1, y); w++) {
        for (let h = 2; 2 * (w + h) - 4 <= CRAWLER_LOOP[1] && walkable(site, x, y + h - 1); h++) {
          if (2 * (w + h) - 4 < CRAWLER_LOOP[0]) continue;
          const path = ring(x, y, w, h);
          if (!path.every((c) => walkable(site, c.x, c.y))) continue;
          if (!countIn(site, path, site.traffic)) continue; // would guard nothing
          const hug = path.filter((c) => touchesWall(grid, c)).length / path.length;
          if (hug < 0.75) continue;
          const block = !isOpen(grid, x + 1, y + 1) && w > 2 && h > 2; // circles something solid
          // A 2×3 loop looks like a creature stuck in place: last resort only.
          const size = path.length < 8 ? -2 : Math.min(path.length, 14) / 4;
          const score = 4 * hug + (block ? 1.5 : 0) + size + relevance(site, path) + 1.5 * rng();
          out.push({ kind: 'crawler', path: rng() < 0.5 ? path : path.reverse(), closed: true, score });
        }
      }
    }
  }
  return out;
}

/** The clockwise border cells of a w×h rectangle. */
function ring(x: number, y: number, w: number, h: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < w; i++) out.push({ x: x + i, y });
  for (let i = 1; i < h; i++) out.push({ x: x + w - 1, y: y + i });
  for (let i = w - 2; i >= 0; i--) out.push({ x: x + i, y: y + h - 1 });
  for (let i = h - 2; i >= 1; i--) out.push({ x, y: y + i });
  return out;
}

/** Any wall among the 8 cells around? (a corner cell of a block's ring only touches diagonally) */
function touchesWall(g: Grid, c: Vec): boolean {
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (!isOpen(g, c.x + ox, c.y + oy)) return true;
  return false;
}
