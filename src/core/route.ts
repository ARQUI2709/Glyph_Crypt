import type { Grid, Vec } from './types';
import { W } from './types';

/** A slide-arrival: the player STOPPED at (x,y) having travelled in direction (dx,dy). */
export interface Arrival {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

/**
 * A constructed clearing walk through a maze, expressed in slide-to-wall moves.
 *
 * This is the backbone of route-first generation: rather than painting dots on every
 * reachable cell and hoping a clean run exists, we compute an explicit walk and only place
 * collectibles on it. Following {@link cells} therefore collects every painted dot/star and
 * ends on {@link exit} — a full clear is guaranteed by construction.
 */
export interface Route {
  /** Ordered cells the player traverses (with repeats) — the literal clearing walk. */
  cells: Vec[];
  /** One entry per slide: the cells crossed in that single uninterrupted glide (ends on a
   *  stop). A slide can't be paused mid-corridor, so hazard fairness is checked per segment. */
  segments: Vec[][];
  /** Distinct stop positions in visit order (used to space stars near/mid/far). */
  stops: Vec[];
  /** Every (cell, direction) the walk legitimately stops at — spikes must avoid these. */
  arrivals: Arrival[];
  /** Final stop of the walk; the natural place for the exit gate. */
  exit: Vec;
}

const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const key = (x: number, y: number) => x + ',' + y;

const cellsBetween = (a: Vec, b: Vec): Vec[] => {
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  const out: Vec[] = [];
  for (let x = a.x + dx, y = a.y + dy; ; x += dx, y += dy) {
    out.push({ x, y });
    if (x === b.x && y === b.y) return out;
  }
};

/** Slide from (x,y) along (dx,dy) until a wall stops us. Returns the endpoint and the cells
 *  entered along the way (not including the origin). */
function slide(
  g: Grid,
  x: number,
  y: number,
  dx: number,
  dy: number,
): { end: Vec; cells: Vec[] } {
  const R = g.length;
  const C = g[0].length;
  const wall = (cx: number, cy: number) =>
    cx < 0 || cy < 0 || cx >= C || cy >= R || g[cy][cx] === W;
  const cells: Vec[] = [];
  let cx = x;
  let cy = y;
  while (!wall(cx + dx, cy + dy)) {
    cx += dx;
    cy += dy;
    cells.push({ x: cx, y: cy });
  }
  return { end: { x: cx, y: cy }, cells };
}

/**
 * Build a maximal-coverage clearing walk starting from (sx,sy).
 *
 * Greedy: from the current stop, take the slide that sweeps the most not-yet-covered cells.
 * When no slide from here uncovers anything new, BFS through the slide-graph to the nearest
 * stop that does, travel there, and continue — until nothing reachable remains uncovered.
 *
 * Correctness of "full clear": the caller paints dots ONLY on cells this walk traverses, so
 * replaying {@link Route.cells} necessarily collects all of them. The greedy heuristic only
 * affects how *dense* (how many cells) the walk covers, never whether it is clearable.
 */
export function buildRoute(g: Grid, sx: number, sy: number): Route {
  const covered = new Set<string>([key(sx, sy)]);
  const cells: Vec[] = [{ x: sx, y: sy }];
  const segments: Vec[][] = [];
  const stops: Vec[] = [{ x: sx, y: sy }];
  const arrivals: Arrival[] = [];
  let cur: Vec = { x: sx, y: sy };

  /** Run a slide for real: record traversed cells, mark coverage, advance the cursor. */
  const execute = (dx: number, dy: number, s: { end: Vec; cells: Vec[] }) => {
    const seg: Vec[] = [];
    for (const c of s.cells) {
      cells.push(c);
      seg.push(c);
      covered.add(key(c.x, c.y));
    }
    segments.push(seg);
    cur = s.end;
    stops.push(cur);
    arrivals.push({ x: cur.x, y: cur.y, dx, dy });
  };

  const gainOf = (s: { cells: Vec[] }) =>
    s.cells.reduce((n, c) => n + (covered.has(key(c.x, c.y)) ? 0 : 1), 0);

  const MAX_STEPS = g.length * g[0].length * 4;
  for (let step = 0; step < MAX_STEPS; step++) {
    // 1. Best immediate slide by new-coverage.
    let best: { dx: number; dy: number; s: ReturnType<typeof slide>; gain: number } | null = null;
    for (const [dx, dy] of DIRS) {
      const s = slide(g, cur.x, cur.y, dx, dy);
      if (s.cells.length === 0) continue;
      const gain = gainOf(s);
      if (gain > 0 && (!best || gain > best.gain)) best = { dx, dy, s, gain };
    }
    if (best) {
      execute(best.dx, best.dy, best.s);
      continue;
    }

    // 2. Nothing new here — BFS the slide-graph for the nearest stop that does uncover cells.
    const travel = nearestGainfulPath(g, cur, covered);
    if (!travel) break; // everything reachable from the walk is covered
    for (const move of travel) execute(move.dx, move.dy, slide(g, cur.x, cur.y, move.dx, move.dy));
  }

  return { cells, segments, stops, arrivals, exit: { ...cur } };
}

interface Move {
  dx: number;
  dy: number;
}

/**
 * BFS over stop-to-stop slides from `from`, returning the slide sequence to the nearest stop
 * from which some slide would uncover a new cell. `null` if no such stop is reachable.
 */
function nearestGainfulPath(g: Grid, from: Vec, covered: Set<string>): Move[] | null {
  const seen = new Set<string>([key(from.x, from.y)]);
  const queue: { pos: Vec; path: Move[] }[] = [{ pos: from, path: [] }];
  const uncoversSomething = (pos: Vec) =>
    DIRS.some(([dx, dy]) => {
      const s = slide(g, pos.x, pos.y, dx, dy);
      return s.cells.some((c) => !covered.has(key(c.x, c.y)));
    });

  while (queue.length) {
    const { pos, path } = queue.shift()!;
    if (path.length > 0 && uncoversSomething(pos)) return path;
    for (const [dx, dy] of DIRS) {
      const s = slide(g, pos.x, pos.y, dx, dy);
      if (s.cells.length === 0) continue;
      const k = key(s.end.x, s.end.y);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push({ pos: s.end, path: [...path, { dx, dy }] });
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Staged clearing walk, for boards built as a journey (see `course.ts`).
// ---------------------------------------------------------------------------------------------

/**
 * Where every slide of a small board ends, precomputed on integer cells (`y * cols + x`) so the
 * course generator can judge hundreds of candidate sections per chamber. `end[cell * 4 + dir]` is
 * the stop reached from `cell` along {@link DIRS}`[dir]` (the cell itself when a wall is adjacent).
 */
export interface SlideTable {
  cols: number;
  open: Uint8Array;
  end: Int16Array;
}

/** Cell-index step of each direction in {@link DIRS}. */
export const dirSteps = (cols: number): [number, number, number, number] => [1, -1, cols, -cols];

/** Build the slide table of an open-cell mask (row-major, `cols` wide; outside counts as wall). */
export function slideTable(open: Uint8Array, cols: number): SlideTable {
  const n = open.length;
  const end = new Int16Array(n * 4);
  // Each cell inherits its neighbour's answer, so sweep every axis from the side it slides toward.
  for (let i = n - 1; i >= 0; i--) {
    end[i * 4] = i % cols < cols - 1 && open[i + 1] ? end[(i + 1) * 4] : i;
    end[i * 4 + 2] = i + cols < n && open[i + cols] ? end[(i + cols) * 4 + 2] : i;
  }
  for (let i = 0; i < n; i++) {
    end[i * 4 + 1] = i % cols > 0 && open[i - 1] ? end[(i - 1) * 4 + 1] : i;
    end[i * 4 + 3] = i >= cols && open[i - cols] ? end[(i - cols) * 4 + 3] : i;
  }
  return { cols, open, end };
}

/** A walk through one stage: the stops it visits in order, and how many cells it glides over. */
export interface StageWalk {
  stops: number[];
  length: number;
}

/** Reward exponents tried by {@link clearStage}: from "tidy up nearby" to "grab the long sweep". */
const APPETITES = [1, 1.5, 0.6, 2.5];

/**
 * Sweep every cell reachable from the stop `from` WITHOUT entering `gate`, then leave through it.
 * Returns the shortest of a few greedy walks, or null when something can't be swept.
 *
 * Each greedy step takes the slide with the best (new cells / cells travelled) ratio, travel
 * included, which is what keeps the walk from hopping across the stage and back.
 */
export function clearStage(t: SlideTable, from: number, gate: number): StageWalk | null {
  let best: StageWalk | null = null;
  for (const appetite of APPETITES) {
    const walk = sweep(t, from, gate, appetite);
    if (walk && (!best || walk.length < best.length)) best = walk;
  }
  return best;
}

function sweep(t: SlideTable, from: number, gate: number, appetite: number): StageWalk | null {
  const { cols, end, open } = t;
  const steps = dirSteps(cols);
  const span = (a: number, b: number) => {
    const d = Math.abs(a - b);
    return d < cols ? d : d / cols;
  };
  const covered = new Uint8Array(open.length);
  covered[from] = 1;
  const stops = [from];
  let length = 0;
  let cur = from;

  const go = (to: number, dir: number) => {
    for (let c = cur; c !== to; ) covered[(c += steps[dir])] = 1;
    length += span(cur, to);
    stops.push(to);
    cur = to;
  };

  const dist = new Int16Array(open.length);
  const via = new Int16Array(open.length); // the `end` slot (cell * 4 + dir) that led here
  for (let guard = 0; guard < open.length * 2; guard++) {
    // Cheapest travel (in cells) from here to every stop, never crossing the gate.
    dist.fill(-1);
    dist[cur] = 0;
    const queue = [cur];
    let pick = -1;
    let pickValue = 0;
    let exitVia = -1;
    let exitCost = Infinity;
    while (queue.length) {
      let qi = 0;
      for (let i = 1; i < queue.length; i++) if (dist[queue[i]] < dist[queue[qi]]) qi = i;
      const p = queue[qi];
      queue[qi] = queue[queue.length - 1];
      queue.pop();
      for (let d = 0; d < 4; d++) {
        const e = end[p * 4 + d];
        if (e === p) continue;
        const cost = dist[p] + span(p, e);
        if (e === gate) {
          if (cost < exitCost) {
            exitCost = cost;
            exitVia = p * 4 + d;
          }
          continue;
        }
        let gain = 0;
        for (let c = p; c !== e; ) if (!covered[(c += steps[d])]) gain++;
        if (gain > 0) {
          const value = Math.pow(gain, appetite) / cost;
          if (value > pickValue + 1e-9) {
            pickValue = value;
            pick = p * 4 + d;
          }
        }
        if (dist[e] === -1) queue.push(e);
        if (dist[e] === -1 || cost < dist[e]) {
          dist[e] = cost;
          via[e] = p * 4 + d;
        }
      }
    }
    const goal = pick >= 0 ? pick : exitVia;
    if (goal < 0) return null; // swept everything, but there is no way out
    const slots = [goal];
    for (let c = goal >> 2; c !== cur; c = via[c] >> 2) slots.push(via[c]);
    while (slots.length) {
      const slot = slots.pop()!;
      go(end[slot], slot & 3);
    }
    if (pick < 0) return { stops, length };
  }
  return null;
}

/**
 * The clearing walk of a journey: like {@link buildRoute}, but it finishes each stretch before
 * going on. `gates` are the single-cell passages between stretches in order, ending with the
 * portal; consecutive gates bound a horizontal band of rows that only they connect. The portal
 * therefore comes last: the walk never touches it before everything else is collected.
 * Returns null if some stretch can't be swept and left (never happens on a generated course).
 */
export function buildStagedRoute(g: Grid, start: Vec, gates: Vec[]): Route | null {
  const cols = g[0].length;
  const stops: Vec[] = [{ ...start }];
  let from = start;
  for (const gate of gates) {
    const y0 = Math.min(from.y, gate.y);
    const y1 = Math.max(from.y, gate.y);
    const open = new Uint8Array((y1 - y0 + 1) * cols);
    for (let y = y0; y <= y1; y++) {
      // Another stretch may share the gate's row; only the gate itself belongs to this one.
      if (y === gate.y) open[(y - y0) * cols + gate.x] = 1;
      else for (let x = 0; x < cols; x++) if (g[y][x] !== W) open[(y - y0) * cols + x] = 1;
    }
    const id = (v: Vec) => (v.y - y0) * cols + v.x;
    const walk = clearStage(slideTable(open, cols), id(from), id(gate));
    if (!walk) return null;
    for (const s of walk.stops.slice(1)) stops.push({ x: s % cols, y: y0 + Math.floor(s / cols) });
    from = gate;
  }
  const segments: Vec[][] = [];
  const arrivals: Arrival[] = [];
  for (let i = 1; i < stops.length; i++) {
    const [a, b] = [stops[i - 1], stops[i]];
    segments.push(cellsBetween(a, b));
    arrivals.push({ x: b.x, y: b.y, dx: Math.sign(b.x - a.x), dy: Math.sign(b.y - a.y) });
  }
  return {
    cells: [{ ...start }, ...segments.flat()],
    segments,
    stops,
    arrivals,
    exit: { ...stops[stops.length - 1] },
  };
}
