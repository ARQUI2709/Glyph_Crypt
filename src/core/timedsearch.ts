import type { LevelData, Vec } from './types';
import { W } from './types';

/**
 * A time-expanded winnability proof.
 *
 * `isWinnable` (level.ts) proves a chamber can be cleared if nothing moves. That is not enough
 * once creatures patrol the corners where the player rests, so this module searches over
 * (stop × stars × clock) with every hazard and enemy running, under the real rules of movement:
 * 40 ms per cell, no stopping mid-slide, and waiting allowed only where nothing kills you.
 *
 * Two choices make the proof about PEOPLE and not about a frame-perfect robot:
 *  - every slide must stay clean for any launch inside a reaction window
 *    ({@link REACTION_TICKS}), and the next move is only planned from the latest moment that
 *    window allows;
 *  - no plan may need the player to stand still longer than {@link MAX_WAIT_TICKS}.
 *
 * It is a "safe interval" search: at a given stop, an uninterrupted stretch of safe time is one
 * node, because arriving earlier in it can only help (you may always wait). That collapses the
 * clock dimension and keeps a full proof around a millisecond.
 */

/** One tick = the player crossing one cell. Mirrors game `MOVE_INTERVAL` (core stays game-free). */
export const TICK_MS = 40;
/** Default slack: every launch must be safe for this many consecutive ticks (240 ms). */
export const REACTION_TICKS = 6;
/** Longest pause a proof may ask for at any stop (4 s). */
export const MAX_WAIT_TICKS = 100;
/** Length of the simulated timeline: far longer than any proof found in practice (100 s). */
const HORIZON_TICKS = 2500;
/** Clock sampling step used to rasterize a threat; must divide TICK_MS. */
const SAMPLE_MS = 20;

/** One uninterrupted glide from a stop. Cells are `y * cols + x`. */
export interface Slide {
  dx: number;
  dy: number;
  from: number;
  cells: number[]; // cells entered, in order (origin excluded)
  end: number;
  stars: number; // bitmask of the stars swept on the way
  exits: boolean; // the slide enters the exit, which ends the chamber on the spot
}

/** The chamber's static slide graph from the start: which glides exist and what they sweep. */
export interface SlideMap {
  start: number;
  allStars: number;
  slides: (Slide[] | undefined)[]; // by stop cell
}

const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Build the slide graph once per chamber; slides that end impaled on a spike are left out. */
export function buildSlideMap(level: LevelData): SlideMap {
  const { grid, cols, rows, start, exit, stars, spikes } = level;
  const id = (x: number, y: number) => y * cols + x;
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && grid[y][x] !== W;
  const starBit = new Map(stars.map((s, i) => [id(s.x, s.y), 1 << i]));
  const spiked = new Set(spikes.map((s) => id(s.x, s.y) + ',' + s.dx + ',' + s.dy));
  const exitId = id(exit.x, exit.y);
  const slides: SlideMap['slides'] = [];
  const queue = [id(start.x, start.y)];
  slides[queue[0]] = [];
  while (queue.length) {
    const from = queue.shift()!;
    const out = slides[from]!;
    for (const [dx, dy] of DIRS) {
      let x = from % cols;
      let y = Math.floor(from / cols);
      const cells: number[] = [];
      let mask = 0;
      let exits = false;
      while (!exits && open(x + dx, y + dy)) {
        x += dx;
        y += dy;
        const c = id(x, y);
        cells.push(c);
        mask |= starBit.get(c) ?? 0;
        exits = c === exitId;
      }
      if (!cells.length) continue;
      const end = cells[cells.length - 1];
      if (!exits && spiked.has(end + ',' + dx + ',' + dy)) continue;
      out.push({ dx, dy, from, cells, end, stars: mask, exits });
      if (!exits && !slides[end]) {
        slides[end] = [];
        queue.push(end);
      }
    }
  }
  return { start: id(start.x, start.y), allStars: (1 << stars.length) - 1, slides };
}

/**
 * When each threatened cell is deadly. `rows[cell][k]` is 1 if the cell kills at ANY moment of
 * the reaction window opening at tick `k`, so one lookup answers "may I be here, launching at any
 * point of the window?". Cells without a row are never deadly.
 */
export class ThreatTimeline {
  readonly rows: (Uint8Array | undefined)[] = [];

  constructor(
    private readonly cols: number,
    readonly reaction = REACTION_TICKS,
  ) {}

  private mark(cell: number, ms: number): void {
    const row = (this.rows[cell] ??= new Uint8Array(HORIZON_TICKS));
    // Tick k spans [40k, 40k+40) ms, padded by one sample on each side. The padding absorbs frame
    // jitter and also makes a head-on swap of cells (player in, creature out) count as a hit.
    const first = Math.ceil((ms - TICK_MS - SAMPLE_MS) / TICK_MS) - (this.reaction - 1);
    const last = Math.floor((ms + SAMPLE_MS) / TICK_MS);
    for (let k = Math.max(0, first); k <= last && k < HORIZON_TICKS; k++) row[k] = 1;
  }

  /** Add a danger given as a pure function of the clock (`hazardCellsAt`, `enemyCellAt`). */
  add(lethalAt: (ms: number) => Vec[]): void {
    for (let ms = 0; ms < HORIZON_TICKS * TICK_MS; ms += SAMPLE_MS) {
      for (const c of lethalAt(ms)) this.mark(c.y * this.cols + c.x, ms);
    }
  }

  /** Forget everything that happens on `cells` (to undo a trial patrol that shares none). */
  clear(cells: Vec[]): void {
    for (const c of cells) this.rows[c.y * this.cols + c.x] = undefined;
  }
}

/** One planned move: launch `slide` at any tick in [launch, launch + reaction). */
export interface Move {
  slide: Slide;
  launch: number;
}

interface Node {
  stop: number;
  mask: number;
  tick: number;
  prev: Node | null;
  via: Move | null;
}

/**
 * Find a full-clear run (all stars, then the exit) that starts at rest on the start cell at tick
 * `from`. Returns its moves in order, or null if no run exists within the rules above.
 */
export function solveTimed(map: SlideMap, threats: ThreatTimeline, from = 0): Move[] | null {
  const { rows } = threats;
  const buckets: (Node[] | undefined)[] = [];
  const seen = new Set<number>();
  const push = (n: Node) => (buckets[n.tick] ??= []).push(n);
  push({ stop: map.start, mask: 0, tick: from, prev: null, via: null });

  for (let tick = from; tick < buckets.length; tick++) {
    const bucket = buckets[tick];
    if (!bucket) continue;
    for (const node of bucket) {
      if (node.via?.slide.exits) return trace(node);
      const here = rows[node.stop];
      if (here?.[tick]) continue; // something is about to reach this cell: no time to act
      const opened = openedAt(here, tick);
      const key = (node.stop * 64 + node.mask) * HORIZON_TICKS + opened;
      if (seen.has(key)) continue;
      seen.add(key);

      for (const s of map.slides[node.stop]!) {
        const mask = node.mask | s.stars;
        if (s.exits && mask !== map.allStars) continue; // the portal would end the run early
        forLandings(s, tick, threats, MAX_WAIT_TICKS, (launch, arrive) =>
          push({ stop: s.end, mask, tick: arrive, prev: node, via: { slide: s, launch } }),
        );
      }
    }
  }
  return null;
}

/** First tick of the safe stretch that `tick` belongs to at a stop — the stretch's identity. */
function openedAt(row: Uint8Array | undefined, tick: number): number {
  if (!row) return 0;
  while (tick > 0 && !row[tick - 1]) tick--;
  return tick;
}

/**
 * Glide `s` as soon as it is clean, for a player who has been safe at its start since `tick` and
 * can wait there `maxWait` ticks: once for every safe stretch of the far end it can land in.
 */
function forLandings(
  s: Slide,
  tick: number,
  { rows, reaction }: ThreatTimeline,
  maxWait: number,
  visit: (launch: number, arrive: number) => void,
): void {
  const here = rows[s.from];
  const endRow = rows[s.end];
  let landed = false; // already reached the safe stretch the far end is now in?
  for (let k = tick; k <= tick + maxWait; k++) {
    const arrive = k + s.cells.length + reaction - 1;
    if (arrive >= HORIZON_TICKS || here?.[k]) break;
    if (endRow?.[arrive]) {
      landed = false; // the far end is (about to be) deadly; what follows is a new stretch
      continue;
    }
    if (landed) continue;
    landed = isClean(s, k, rows);
    if (!landed) continue;
    visit(k, arrive);
    if (!endRow) break; // an always-safe landing: the first arrival is the best one
  }
}

/** Longest pause {@link roundTrips} allows (8 s): a whole patrol of the slowest creature. */
const PATIENCE_TICKS = 200;
/** How far into the timeline {@link roundTrips} sets off from a stop (40 s). */
const TRIP_TICKS = 1000;

/**
 * Every cell the player can sweep and still get back to the entrance, with everything running and
 * the same reaction slack as {@link solveTimed}. This is "escapable" and "nothing is out of reach"
 * at once: a cell left out is one that a patrol has sealed off, or that lies past a creature nobody
 * can slip by twice. (Cells of the last glide, into the portal, count: there is no way back there.)
 *
 * It walks the same (stop × safe stretch) graph as the proof, forward from the entrance and then
 * backward to it. The entrance must never be threatened.
 */
export function roundTrips(map: SlideMap, threats: ThreatTimeline): Set<number> {
  const { rows } = threats;
  const nodeOf = (stop: number, tick: number) => stop * HORIZON_TICKS + openedAt(rows[stop], tick);
  const buckets: ([stop: number, tick: number][] | undefined)[] = [[[map.start, 0]]];
  const seen = new Set<number>();
  const into = new Map<number, { from: number; slide: Slide }[]>();
  const leaving: { from: number; slide: Slide }[] = [];
  for (let tick = 0; tick < buckets.length && tick < TRIP_TICKS; tick++) {
    for (const [stop] of buckets[tick] ?? []) {
      const from = nodeOf(stop, tick);
      if (rows[stop]?.[tick] || seen.has(from)) continue;
      seen.add(from);
      for (const slide of map.slides[stop]!) {
        forLandings(slide, tick, threats, PATIENCE_TICKS, (_, arrive) => {
          if (slide.exits) return void leaving.push({ from, slide });
          const to = nodeOf(slide.end, arrive);
          if (into.has(to)) into.get(to)!.push({ from, slide });
          else into.set(to, [{ from, slide }]);
          (buckets[arrive] ??= []).push([slide.end, arrive]);
        });
      }
    }
  }
  const home = new Set([nodeOf(map.start, 0)]);
  const swept = new Set([map.start]);
  const sweep = (s: Slide) => s.cells.forEach((c) => swept.add(c));
  for (const node of home) {
    for (const { from, slide } of into.get(node) ?? []) {
      home.add(from);
      sweep(slide);
    }
  }
  for (const { from, slide } of leaving) if (home.has(from)) sweep(slide);
  return swept;
}

/** Is the glide safe for every launch in the reaction window opening at tick `k`? */
function isClean(s: Slide, k: number, rows: ThreatTimeline['rows']): boolean {
  for (let i = 0; i < s.cells.length; i++) if (rows[s.cells[i]]?.[k + 1 + i]) return false;
  return true;
}

function trace(node: Node): Move[] {
  const out: Move[] = [];
  for (let n: Node | null = node; n?.via; n = n.prev) out.unshift(n.via);
  return out;
}
