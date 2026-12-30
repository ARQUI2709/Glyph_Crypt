import type { CourseSection, Grid, Layout, Rng, Vec } from './types';
import { W, FLOOR } from './types';
import { rint } from './rng';
import { MAX_RUN } from './maze';
import { buildStagedRoute, clearStage, dirSteps, slideTable, type Route, type SlideTable } from './route';

/**
 * Journey terrain: a chamber as a chain of distinct stretches ("sections") from the entrance at
 * one end of the board to the portal at the other.
 *
 * The board grows upward one section at a time. Two sections only ever meet at a **gate**: a
 * single cell where every slide, from either side, must stop. That makes the sections independent
 * of each other, so each one is judged on its own the moment it is drawn (and only that one is
 * redrawn if it fails), and whatever holds for every section holds for the whole board:
 * escapable, fully sweepable, no slide longer than the viewport.
 *
 * - `ascent`  — gates are the elbows of short passages between free-standing sections.
 * - `serpent` — sections are board-wide lanes stacked tightly; gates are their end corners, so the
 *               path sweeps from side to side.
 * - `descent` — an ascent turned upside down.
 */

/** Every journey board is this wide (border included), so its full width fits a phone. */
export const COURSE_COLS = 11;
const INNER = COURSE_COLS - 2;
/** Tallest journey board, border included. */
export const COURSE_MAX_ROWS = 70;

/** One star per third of the way. */
const STARS_PER_COURSE = 3;
export const thirdOf = (section: number, sections: number) => Math.floor((section * STARS_PER_COURSE) / sections);

/** How many sections a chamber chains together. */
export function sectionCount(idx: number, layout: Layout): number {
  if (layout === 'serpent') return Math.min(10, 5 + Math.floor(idx / 4));
  if (idx < 3) return 3;
  if (idx < 6) return 4;
  if (idx < 10) return 5;
  if (idx < 15) return 6;
  if (idx < 21) return 7;
  return 8;
}

// ---------------------------------------------------------------------------------------------
// Shapes: small drawings of a section, 1 = open. shape[y][x], y = 0 at the top.
// ---------------------------------------------------------------------------------------------

type Shape = number[][];

const block = (w: number, h: number, v: number): Shape => Array.from({ length: h }, () => Array<number>(w).fill(v));

/** Fill a rectangle of a shape, clipped to its bounds. */
function fill(s: Shape, x: number, y: number, w: number, h: number, v: number): void {
  for (let yy = Math.max(0, y); yy < Math.min(s.length, y + h); yy++)
    for (let xx = Math.max(0, x); xx < Math.min(s[0].length, x + w); xx++) s[yy][xx] = v;
}

const between = (rng: Rng, lo: number, hi: number) => lo + rint(rng, hi - lo + 1);
const chance = (rng: Rng, p: number) => rng() < p;

/** Seeded Fisher–Yates, in place. */
export function shuffle<T>(list: T[], rng: Rng): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = rint(rng, i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Drop `n` single stones, each paired with its point reflection so the room looks composed. */
function stones(s: Shape, n: number, rng: Rng, paired = true): void {
  const h = s.length;
  const w = s[0].length;
  for (let i = 0; i < n; i++) {
    const x = rint(rng, w);
    const y = rint(rng, h);
    s[y][x] = 0;
    if (paired) s[h - 1 - y][w - 1 - x] = 0;
  }
}

/** Shave the four corners, turning a box into a rounder chamber. */
function chamfer(s: Shape): void {
  const h = s.length;
  const w = s[0].length;
  s[0][0] = s[0][w - 1] = s[h - 1][0] = s[h - 1][w - 1] = 0;
}

/** A family of sections with a recognisable silhouette. */
interface Archetype {
  kind: string;
  /** First chamber it appears in (default 0), so new shapes keep turning up along the game. */
  from?: number;
  w: [number, number];
  h: [number, number];
  /** Share of the drawing that may be lost to unreachable cells before it stops being itself. */
  maxLoss?: number;
  /** Leave through the middle of the top row (default: any opening). */
  centred?: boolean;
  draw(w: number, h: number, rng: Rng): Shape;
}

// --- free-standing sections (ascent / descent) -----------------------------------------------

/** An open room, often around a central block. */
const hall: Archetype = {
  kind: 'hall',
  w: [6, 9],
  h: [4, 6],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    if (chance(rng, 0.4)) chamfer(s);
    if (chance(rng, 0.6)) {
      const bw = between(rng, 1, w - 4);
      const bh = between(rng, 1, 2);
      fill(s, (w - bw) >> 1, (h - bh) >> 1, bw, bh, 0);
    }
    stones(s, 1, rng);
    if (chance(rng, 0.5)) stones(s, 1, rng, false);
    return s;
  },
};

/** A forest of columns: narrow aisles both ways. */
const pillars: Archetype = {
  kind: 'pillars',
  from: 7,
  w: [7, 9],
  h: [5, 5],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) s[y][x] = 0;
    stones(s, 1, rng);
    stones(s, 1, rng, false);
    return s;
  },
};

/** One corridor folded over itself. */
const switchback: Archetype = {
  kind: 'switchback',
  w: [6, 9],
  h: [5, 5],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    let right = chance(rng, 0.5);
    let a = 0;
    let b = w - 1;
    for (let y = h - 1; y >= 0; y -= 2) {
      fill(s, a, y, b - a + 1, 1, 1);
      if (y === 0) break;
      s[y - 1][right ? b : a] = 1;
      // the far end of the next lane may stop short, so the lanes don't all look alike
      if (right) a = rint(rng, 2);
      else b = w - 1 - rint(rng, 2);
      right = !right;
    }
    return s;
  },
};

/** A walk around a solid garden, with a passage through it. */
const cloister: Archetype = {
  kind: 'cloister',
  from: 3,
  w: [6, 9],
  h: [5, 7],
  maxLoss: 0.02, // losing the middle would leave a bare ring
  draw(w, h, rng) {
    const s = block(w, h, 1);
    fill(s, 1, 1, w - 2, h - 2, 0);
    // a passage through the garden in the middle, with a stone on the walk to stop beside it
    const side = chance(rng, 0.5) ? 1 : -1;
    if (chance(rng, 0.6)) {
      const x = between(rng, 2, w - 3);
      fill(s, x, 1, 1, h - 2, 1);
      s[chance(rng, 0.5) ? 0 : h - 1][x + side] = 0;
    } else {
      const y = between(rng, 2, h - 3);
      fill(s, 1, y, w - 2, 1, 1);
      s[y + side][chance(rng, 0.5) ? 0 : w - 1] = 0;
    }
    return s;
  },
};

/** Two chambers of different size that overlap at a corner. */
const twin: Archetype = {
  kind: 'twin',
  w: [7, 9],
  h: [5, 7],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    const aw = between(rng, 3, w - 3);
    const ah = between(rng, 3, h - 2);
    const bw = between(rng, w - aw, w - 2);
    const bh = between(rng, h - ah + 1, h - 1);
    fill(s, 0, h - ah, aw, ah, 1);
    fill(s, w - bw, 0, bw, bh, 1);
    stones(s, between(rng, 1, 3), rng, false);
    return s;
  },
};

/** A tall, narrow room, climbed lane by lane while things cross it. */
const gauntlet: Archetype = {
  kind: 'gauntlet',
  w: [3, 5],
  h: [6, 7],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    // only the two ends carry stones: the middle stays free for whatever crosses it
    for (const y of [0, h - 1]) s[y][rint(rng, w)] = 0;
    if (chance(rng, 0.5)) s[1 + rint(rng, 2)][rint(rng, w)] = 0;
    if (chance(rng, 0.5)) s[h - 2 - rint(rng, 2)][rint(rng, w)] = 0;
    return s;
  },
};

/** A flight of steps from one side of the board to the other. */
const stairs: Archetype = {
  kind: 'stairs',
  w: [7, 9],
  h: [4, 6],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    // broad landings two rows high when there is room for them, else a narrow flight
    const tread = h === 6 || (h === 4 && chance(rng, 0.5)) ? 2 : 1;
    let x = 0;
    for (let y = h - tread; y >= 0; y -= tread) {
      const flights = y / tread + 1;
      const len = Math.min(w - 1 - x, Math.ceil((w - 1 - x) / flights) + (tread === 1 ? rint(rng, 2) : 0));
      fill(s, x, y, len + tread, tread, 1);
      x = Math.min(w - 1, x + len);
    }
    if (tread === 2) stones(s, between(rng, 1, 2), rng, false);
    return s;
  },
};

/** Cruciform: a tall nave crossed by a wide transept. */
const transept: Archetype = {
  kind: 'transept',
  from: 5,
  w: [7, 9],
  h: [6, 7],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    const nave = w % 2 ? 3 : 4;
    const arm = between(rng, 2, 3);
    fill(s, (w - nave) >> 1, 0, nave, h, 1);
    fill(s, 0, between(rng, 1, h - arm - 2), w, arm, 1);
    stones(s, 1, rng);
    stones(s, between(rng, 1, 2), rng, false);
    return s;
  },
};

/** Two chambers joined by a one-cell waist. */
const hourglass: Archetype = {
  kind: 'hourglass',
  from: 4,
  w: [5, 8],
  h: [6, 7],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    const waist = between(rng, 2, h - 3);
    fill(s, 0, waist, w, 1, 0);
    const x = between(rng, 1, w - 2);
    s[waist][x] = 1;
    // a stone beside the waist on each side, so a slide can stop in front of it
    s[waist + 1][x + (chance(rng, 0.5) ? 1 : -1)] = 0;
    s[waist - 1][x + (chance(rng, 0.5) ? 1 : -1)] = 0;
    stones(s, between(rng, 0, 2), rng, false);
    return s;
  },
};

/** A ring whose sides overshoot its corners, leaving four little arms. */
const pinwheel: Archetype = {
  kind: 'pinwheel',
  from: 2,
  w: [6, 9],
  h: [6, 7],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    const l = between(rng, 1, 2);
    const r = w - 1 - between(rng, 1, 2);
    const t = 1;
    const b = h - 2;
    fill(s, l, t, r - l + 1, b - t + 1, 1);
    fill(s, l + 1, t + 1, r - l - 1, b - t - 1, 0);
    fill(s, r, t, w, 1, 1); // each side of the ring runs on past one corner
    fill(s, 0, b, l, 1, 1);
    s[0][l] = 1;
    s[h - 1][r] = 1;
    return s;
  },
};

/** The last stop: a symmetrical shrine with the portal over its middle. */
const sanctum: Archetype = {
  kind: 'sanctum',
  w: [7, 9],
  h: [5, 6],
  centred: true,
  draw(w, h, rng) {
    const s = block(w, h, 1);
    if (chance(rng, 0.7)) chamfer(s);
    const mid = w >> 1;
    for (let i = between(rng, 1, 2); i > 0; i--) {
      const x = rint(rng, mid);
      const y = rint(rng, h);
      s[y][x] = s[y][w - 1 - x] = 0;
    }
    // one stone out of place beside the middle, or nothing would ever stop below the portal
    s[between(rng, 1, h - 1)][mid + (chance(rng, 0.5) ? 1 : -1)] = 0;
    return s;
  },
};

const FREE: Archetype[] = [hall, pillars, switchback, cloister, twin, gauntlet, stairs, pinwheel, transept, hourglass];

// --- lanes (serpent): entered at the bottom-right corner, left upward at the left end ----------

/** Block the bottom row of a lane somewhere along the way, so it can't be run end to end. */
function bar(s: Shape, rng: Rng): void {
  const w = s[0].length;
  s[s.length - 1][between(rng, 1, w - 3)] = 0;
}

/** A corridor that goes up and down like a battlement. */
const wave: Archetype = {
  kind: 'wave',
  w: [7, 9],
  h: [3, 3],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    let x = w - 1;
    let low = true;
    while (x > 0) {
      const len = Math.min(x, between(rng, 2, 3));
      fill(s, x - len, low ? h - 1 : 0, len + 1, 1, 1);
      x -= len;
      if (x > 0 || low) fill(s, x, 0, 1, h, 1);
      low = !low;
    }
    return s;
  },
};

/** A row or two of columns down the middle. */
const colonnade: Archetype = {
  kind: 'colonnade',
  from: 4,
  w: [7, 9],
  h: [3, 5],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) s[y][x] = 0;
    bar(s, rng);
    stones(s, between(rng, 1, 2), rng, false);
    return s;
  },
};

/** Two long islands: an upper and a lower way, with crossings between them. */
const isles: Archetype = {
  kind: 'isles',
  w: [7, 9],
  h: [3, 3],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    const len = between(rng, 1, w - 5);
    fill(s, 1, 1, w - 3, 1, 0);
    fill(s, w - 1, 0, 1, 2, 0);
    // a crossing between two islands, and a stone on the lower bank so the slide stops at it
    s[1][len + 1] = 1;
    s[h - 1][len] = 0;
    if (chance(rng, 0.4)) stones(s, 1, rng, false);
    return s;
  },
};

/** A broad open lane. */
const gallery: Archetype = {
  kind: 'gallery',
  w: [7, 9],
  h: [3, 4],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    bar(s, rng);
    stones(s, 1, rng);
    if (chance(rng, 0.5)) stones(s, 1, rng, false);
    return s;
  },
};

/** The tallest lane: an open yard swept up and down. */
const court: Archetype = {
  kind: 'court',
  from: 5,
  w: [7, 9],
  h: [5, 5],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    bar(s, rng);
    // tall enough to be swept up and down, which leaves its middle rows to cross
    s[0][between(rng, 1, w - 2)] = 0;
    stones(s, between(rng, 1, 2), rng, false);
    return s;
  },
};

/** A staircase climbing toward the far side. */
const steps: Archetype = {
  kind: 'steps',
  w: [7, 9],
  h: [3, 4],
  draw(w, h, rng) {
    const s = block(w, h, 0);
    let x = w - 1;
    for (let y = h - 1; y >= 0; y--) {
      const len = Math.min(x, y === 0 ? x : Math.round(x / (y + 1)) + rint(rng, 2));
      fill(s, x - len, y, len + 1, 1, 1);
      x -= len;
    }
    return s;
  },
};

/** Two rooms joined by a one-cell neck. */
const neck: Archetype = {
  kind: 'neck',
  from: 2,
  w: [8, 9],
  h: [3, 4],
  draw(w, h, rng) {
    const s = block(w, h, 1);
    const at = between(rng, 3, w - 5);
    const len = between(rng, 1, 2);
    fill(s, at, 0, len, h, 0);
    fill(s, at, rint(rng, h), len, 1, 1);
    stones(s, between(rng, 1, 3), rng, false);
    return s;
  },
};

const LANES: Archetype[] = [wave, isles, colonnade, gallery, court, steps, neck];

// ---------------------------------------------------------------------------------------------
// Pieces: a section plus the passage that leads into it, judged on their own.
// ---------------------------------------------------------------------------------------------

/** A drawn section with its passages, as a mask of board-wide rows (row 0 on top). */
interface Piece {
  kind: string;
  mask: Uint8Array;
  rows: number;
  entry: number; // cell index of the gate it is entered from (on its last row)
  gate: number; // cell index of the gate it leaves through (on its first row)
  body: [number, number]; // first and last row of the section itself, passages excluded
}

/** A stop worth a detour, inside one piece: a home for a star. */
interface Treasure {
  cell: number;
  worth: number;
}

/** What a piece is good for, measured on its slide graph. */
interface Verdict {
  score: number;
  treasures: Treasure[];
}

const at = (x: number, y: number) => y * COURSE_COLS + x;

/** Slide distances (in moves) over a piece. `Infinity` where unreachable. */
interface StageDistances {
  fromEntry: number[];
  toGate: number[];
}

/**
 * Moves from the entry to every stop, and from every stop to the gate. The gate is terminal:
 * falling back from it only leads where the last stop below it already did.
 */
function stageDistances(t: SlideTable, entry: number, gate: number): StageDistances {
  const n = t.open.length;
  const fromEntry = Array<number>(n).fill(Infinity);
  const toGate = Array<number>(n).fill(Infinity);
  const into: number[][] = [];
  fromEntry[entry] = 0;
  const queue = [entry];
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    if (p === gate) continue;
    for (let d = 0; d < 4; d++) {
      const e = t.end[p * 4 + d];
      if (e === p) continue;
      (into[e] ??= []).push(p);
      if (fromEntry[e] === Infinity) {
        fromEntry[e] = fromEntry[p] + 1;
        queue.push(e);
      }
    }
  }
  toGate[gate] = 0;
  const back = [gate];
  for (let i = 0; i < back.length; i++)
    for (const p of into[back[i]] ?? [])
      if (toGate[p] === Infinity) {
        toGate[p] = toGate[back[i]] + 1;
        back.push(p);
      }
  return { fromEntry, toGate };
}

/** Longest straight open run of a mask. */
function longestMaskRun(open: Uint8Array): number {
  let best = 0;
  const rows = open.length / COURSE_COLS;
  for (let x = 0; x < COURSE_COLS; x++)
    for (let y = 0, run = 0; y < rows; y++) best = Math.max(best, (run = open[at(x, y)] ? run + 1 : 0));
  for (let y = 0; y < rows; y++)
    for (let x = 0, run = 0; x < COURSE_COLS; x++) best = Math.max(best, (run = open[at(x, y)] ? run + 1 : 0));
  return best;
}

/** What a chamber is looking for in its next section. */
interface Wish {
  moves: number; // slides it should take to cross
  size: number; // how much each open cell is worth
  hazards: boolean; // should it have room for something nasty?
}

/** Fewest moves in which a section and its passage may be crossed. */
const MIN_MOVES = 3;

/** Most times a cell of a section may be crossed, on average, to sweep all of it. */
const MAX_VISITS = 1.9;

/** Default for {@link Archetype.maxLoss}. */
const MAX_LOSS = 0.12;

/**
 * Judge a piece and trim it. Rejects (null) unless the player can cross it, never gets trapped in
 * it, can't cross it in a couple of flicks, and can sweep all of it. Cells no slide ever enters
 * are turned into wall, which changes no slide: a cell is only skipped because something else
 * already stops the player before it.
 */
function judge(p: Piece, maxLoss: number, wish: Wish): Verdict | null {
  const raw = slideTable(p.mask, COURSE_COLS);
  const step = dirSteps(COURSE_COLS);
  const seen = new Uint8Array(p.mask.length);
  const { fromEntry, toGate } = stageDistances(raw, p.entry, p.gate);
  const moves = fromEntry[p.gate];
  if (moves === Infinity || moves < MIN_MOVES) return null;
  const stops: number[] = [];
  const into: number[][] = [];
  for (let c = 0; c < p.mask.length; c++) {
    if (fromEntry[c] === Infinity) continue;
    if (toGate[c] === Infinity) return null; // a pocket with no way on
    stops.push(c);
    seen[c] = 1;
    if (c === p.gate) continue;
    for (let d = 0; d < 4; d++) {
      const e = raw.end[c * 4 + d];
      for (let q = c; q !== e; ) seen[(q += step[d])] = 1;
      if (e !== c) (into[e] ??= []).push(c);
    }
  }
  // escapable: every stop can slide back to the entry
  const home = new Set([p.entry]);
  for (const c of home) for (const q of into[c] ?? []) home.add(q);
  if (stops.some((c) => c !== p.gate && !home.has(c))) return null; // a one-way trip

  const drawn = p.mask.reduce((n, v) => n + v, 0);
  const kept = seen.reduce((n, v) => n + v, 0);
  if (kept < drawn * (1 - maxLoss)) return null;
  if (longestMaskRun(seen) > MAX_RUN) return null;
  p.mask = seen;
  const t = slideTable(seen, COURSE_COLS);
  const walk = clearStage(t, p.entry, p.gate);
  if (!walk) return null;

  const visits = walk.length / (kept - 1);
  if (visits > MAX_VISITS) return null;
  const hosts = countHosts(t, walk.stops);
  let score = -2.5 * Math.max(0, visits - 1.1) - 0.15 * Math.abs(moves - wish.moves) + kept * wish.size;
  if (wish.hazards)
    score += 0.4 * Math.min(2, hosts.darts) + 0.5 * Math.min(1, hosts.saws) + 0.15 * Math.min(1, hosts.puffers);
  const found = treasures(p);
  if (found.length) score += 0.5;
  return { score, treasures: found };
}

/**
 * Rough count of the spots `placeHazards` could use: straight runs the walk only ever crosses
 * (saws need one of four cells or more, to leave a gap to slip through), and stretches with no
 * resting stop around their middle for a puffer to fill.
 */
function countHosts(t: SlideTable, stops: number[]): { darts: number; saws: number; puffers: number } {
  const { open } = t;
  const rest = new Set(stops);
  const alongH = new Uint8Array(open.length);
  const alongV = new Uint8Array(open.length);
  for (let i = 1; i < stops.length; i++) {
    const [a, b] = [Math.min(stops[i - 1], stops[i]), Math.max(stops[i - 1], stops[i])];
    const vertical = b - a >= COURSE_COLS;
    for (let c = a; c <= b; c += vertical ? COURSE_COLS : 1) (vertical ? alongV : alongH)[c] = 1;
  }
  let darts = 0;
  let saws = 0;
  let puffers = 0;
  for (const [step, along] of [[1, alongH], [COURSE_COLS, alongV]] as const) {
    for (let c = 0; c < open.length; c++) {
      if (!open[c] || open[c - step]) continue;
      const run: number[] = [];
      for (let q = c; open[q]; q += step) run.push(q);
      if (run.length < 3) continue;
      if (run.every((q) => !along[q] && !rest.has(q))) {
        darts++;
        if (run.length > 3) saws++;
      }
      const mid = run[run.length >> 1];
      const near = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => mid + dy * COURSE_COLS + dx));
      if (near.every((q) => !open[q] || !rest.has(q))) puffers++;
    }
  }
  return { darts, saws, puffers };
}

/** Where the next piece attaches. */
interface Joint {
  x: number; // column of the last gate (of no use to a first free-standing section)
  first: boolean;
  last: boolean;
}

/** Columns a free section's passage may shift sideways from the gate below. */
const MAX_SHIFT = 5;

function mirrored(s: Shape): Shape {
  return s.map((row) => row.slice().reverse());
}

/**
 * Columns where a door on row `y` could be used: the player must be able to stop somewhere in line
 * with it (`dir` points into the section), and a sliding player only stops next to a wall.
 */
function doorColumns(s: Shape, y: number, dir: 1 | -1): number[] {
  const out: number[] = [];
  for (let x = 0; x < s[0].length; x++)
    for (let yy = y; s[yy]?.[x]; yy += dir)
      if (!s[yy][x - 1] || !s[yy][x + 1]) {
        out.push(x);
        break;
      }
  return out;
}

/** Draw a free-standing section above the gate and connect both ends. Null if it doesn't fit. */
function drawFree(a: Archetype, j: Joint, maxH: number, rng: Rng): Piece | null {
  const w = between(rng, a.w[0], a.w[1]) | (a.centred ? 1 : 0); // only an odd width has a middle
  const h = between(rng, a.h[0], Math.min(a.h[1], maxH));
  const drawn = a.draw(w, h, rng);
  const s = chance(rng, 0.5) ? mirrored(drawn) : drawn;
  const doorsIn = doorColumns(s, h - 1, -1);
  const doorsOut = a.centred ? [w >> 1] : doorColumns(s, 0, 1);
  if (!doorsIn.length || !doorsOut.length) return null;
  const inX = doorsIn[rint(rng, doorsIn.length)];
  const outX = doorsOut[rint(rng, doorsOut.length)];
  if (inX === outX || !s[0][outX]) return null;
  const x0 = 1 + rint(rng, INNER - w + 1);
  const enter = x0 + inX;
  const shift = Math.abs(enter - j.x);
  if (!j.first && (shift < 1 || shift > MAX_SHIFT)) return null;

  return mount(a.kind, s, x0, inX, outX, j);
}

/** Put a section on the board above the gate `j`, with the passages into it and out of it. */
function mount(kind: string, s: Shape, x0: number, inX: number, outX: number, j: Joint): Piece {
  // rows, top to bottom: next gate + door above it (just the portal on the last section), the
  // section, door below it, passage row holding the previous gate (just the start on the first)
  const h = s.length;
  const enter = x0 + inX;
  const top = j.last ? 1 : 2;
  const rows = top + h + (j.first ? 1 : 2);
  const mask = new Uint8Array(rows * COURSE_COLS);
  s.forEach((row, y) => row.forEach((v, x) => (mask[at(x0 + x, top + y)] = v)));
  for (let y = 0; y < top; y++) mask[at(x0 + outX, y)] = 1;
  mask[at(enter, top + h)] = 1;
  if (!j.first) for (let x = Math.min(enter, j.x); x <= Math.max(enter, j.x); x++) mask[at(x, rows - 1)] = 1;
  return {
    kind,
    mask,
    rows,
    entry: at(j.first ? enter : j.x, rows - 1),
    gate: at(x0 + outX, 0),
    body: [top, top + h - 1],
  };
}

/** Draw a lane that starts at the gate and runs to the opposite side. */
function drawLane(a: Archetype, j: Joint, maxH: number, rng: Rng): Piece {
  const w = Math.min(laneRoom(j), between(rng, a.w[0], a.w[1]));
  const s = a.draw(w, between(rng, a.h[0], Math.min(a.h[1], maxH)), rng);
  // the entry corner must stop every slide that comes up from below
  const h = s.length;
  s[h - 1][w - 1] = 1;
  s[h - 2][w - 1] = 0;
  s[0][0] = 1;
  return mountLane(a.kind, s, j);
}

/** Lanes run toward the far side of the board: how many columns they have, the gate's included. */
const goesLeft = (j: Joint) => j.x > COURSE_COLS / 2;
const laneRoom = (j: Joint) => (goesLeft(j) ? j.x : COURSE_COLS - 1 - j.x);

/** Put a lane (drawn right to left) on the board, its bottom-right corner on the gate `j`. */
function mountLane(kind: string, shape: Shape, j: Joint): Piece {
  const left = goesLeft(j);
  const s = left ? shape : mirrored(shape);
  const w = s[0].length;
  const x0 = left ? j.x - w + 1 : j.x;
  const outX = left ? x0 : x0 + w - 1;
  const top = j.last ? 1 : 2;
  const rows = top + s.length;
  const mask = new Uint8Array(rows * COURSE_COLS);
  s.forEach((row, y) => row.forEach((v, x) => (mask[at(x0 + x, top + y)] = v)));
  for (let y = 0; y < top; y++) mask[at(outX, y)] = 1;
  return { kind, mask, rows, entry: at(j.x, rows - 1), gate: at(outX, 0), body: [top, rows - 1] };
}

/**
 * The section used when every drawing was turned down: a plain ring that fits any gate, passes
 * {@link judge} by construction and has a corner for a star.
 */
function plainPiece(j: Joint, serpent: boolean): Piece {
  if (serpent) {
    const w = laneRoom(j);
    const s = block(w, 3, 1);
    fill(s, w - 1, 0, 1, 2, 0);
    fill(s, 2, 1, w - 4, 1, 0);
    fill(s, 0, 1, 1, 2, 0);
    return mountLane('isles', s, j);
  }
  const s = block(4, 4, 1);
  fill(s, 1, 1, 2, 2, 0);
  return j.x <= COURSE_COLS >> 1 ? mount('cloister', s, j.x + 1, 0, 3, j) : mount('cloister', s, j.x - 4, 3, 0, j);
}

/** Rows kept back for each section still to come, so the last ones are never squeezed out. */
const SPARE_ROWS = 5;

/** Drawings tried per section before giving up on variety. */
const TRIES = 160;

/** Bookkeeping about a build, for tuning and tests: sections drawn, and plain ones resorted to. */
export interface CourseStats {
  drawings: number;
  fallbacks: number;
}

/** Terrain of a journey, before it is populated. `gates` end with the exit; see {@link Route}. */
export interface Course {
  grid: Grid;
  start: Vec;
  exit: Vec;
  gates: Vec[];
  sections: CourseSection[];
  stars: Vec[]; // one per third of the way, in order
  route: Route;
  stats: CourseStats;
}

/**
 * Build the terrain of chamber `idx`: draw each section on top of the last, keeping the best of
 * `tries` drawings, and pick a star spot in each third. Deterministic for a given `rng`.
 */
export function buildCourse(
  idx: number,
  layout: Exclude<Layout, 'rooms'>,
  rng: Rng,
  tries = TRIES,
): Course {
  const n = sectionCount(idx, layout);
  const serpent = layout === 'serpent';
  const deck = (serpent ? LANES : FREE).filter((a) => idx >= (a.from ?? 0));
  const draw = serpent ? drawLane : drawFree;
  const ramp = Math.min(1, idx / 15); // later chambers ask for bigger, twistier sections
  const stats: CourseStats = { drawings: 0, fallbacks: 0 };
  const pieces: (Piece & Verdict)[] = [];
  const recent: string[] = [];
  let x = serpent ? (chance(rng, 0.5) ? 1 : INNER) : 0;
  // rows the sections may still use between them, once their passages and the border are paid for
  let height = COURSE_MAX_ROWS - (serpent ? n + 2 : 3 * n + 1);

  for (let i = 0; i < n; i++) {
    const joint: Joint = { x, first: i === 0, last: i === n - 1 };
    const wish: Wish = {
      moves: 4 + 2.5 * ramp,
      size: 0.006 + 0.012 * ramp,
      hazards: i > 0,
    };
    const maxH = height - (n - 1 - i) * SPARE_ROWS;
    // the last section of a third must be able to host its star if none before it could
    const lastOfThird = joint.last || thirdOf(i + 1, n) !== thirdOf(i, n);
    const needTreasure =
      lastOfThird && !pieces.some((p, k) => thirdOf(k, n) === thirdOf(i, n) && p.treasures.length);
    // Pick the kind first, then its best drawing out of many: judging kinds against each other
    // would let the easy ones crowd out the rest.
    const kinds = shuffle(deck.filter((a) => !recent.includes(a.kind)), rng);
    if (joint.last && !serpent) kinds.unshift(sanctum);
    let best: (Piece & Verdict) | null = null;
    for (const a of kinds) {
      if (best) break;
      if (a.h[0] > maxH) continue;
      for (let k = 0; k < tries; k++) {
        const p = draw(a, joint, maxH, rng);
        stats.drawings++;
        const v = p && judge(p, a.maxLoss ?? MAX_LOSS, wish);
        if (!p || !v || (needTreasure && !v.treasures.length)) continue;
        v.score += rng() * 0.5;
        if (!best || v.score > best.score) best = { ...p, ...v };
      }
    }
    if (!best) {
      const p = plainPiece(joint, serpent);
      best = { ...p, ...judge(p, 0, wish)! };
      stats.fallbacks++;
    }
    pieces.push(best);
    height -= best.body[1] - best.body[0] + 1;
    x = best.gate % COURSE_COLS;
    recent.push(best.kind);
    if (recent.length > (serpent ? 2 : 3)) recent.shift();
  }

  return assemble(pieces, layout === 'descent', stats, rng);
}

/**
 * Stops of a piece that lie off EVERY shortest way through it, best star spots first in `worth`:
 * a few extra moves (a decision, not a chore), ideally tucked into a nook and not right at the door.
 */
function treasures(p: Piece): Treasure[] {
  const t = slideTable(p.mask, COURSE_COLS);
  const step = dirSteps(COURSE_COLS);
  const { fromEntry, toGate } = stageDistances(t, p.entry, p.gate);
  const moves = fromEntry[p.gate];
  const direct = new Uint8Array(p.mask.length);
  direct[p.entry] = direct[p.gate] = 1;
  fromEntry.forEach((from, c) => {
    if (from === Infinity || c === p.gate) return;
    for (let d = 0; d < 4; d++) {
      const e = t.end[c * 4 + d];
      if (e === c || from + 1 + toGate[e] !== moves) continue;
      for (let q = c; q !== e; ) direct[(q += step[d])] = 1;
    }
  });
  const out: Treasure[] = [];
  fromEntry.forEach((from, c) => {
    if (from === Infinity || direct[c]) return;
    const extra = from + toGate[c] - moves;
    const nook = step.filter((s) => p.mask[c + s]).length === 1;
    const [dx, dy] = [(c % COURSE_COLS) - (p.entry % COURSE_COLS), Math.floor(c / COURSE_COLS) - p.rows + 1];
    const atTheDoor = Math.abs(dx) + Math.abs(dy) <= 4;
    out.push({ cell: c, worth: -0.5 * Math.abs(extra - 3) + (nook ? 0.7 : 0) - (atTheDoor ? 1 : 0) });
  });
  return out;
}

/** Stack the pieces (first at the bottom), sharing each gate's row, inside a one-cell border. */
function assemble(pieces: (Piece & Verdict)[], flip: boolean, stats: CourseStats, rng: Rng): Course {
  const rows = pieces.reduce((sum, p) => sum + p.rows - 1, 0) + 3;
  const grid: Grid = Array.from({ length: rows }, () => Array<Grid[number][number]>(COURSE_COLS).fill(W));
  const gates: Vec[] = [];
  const sections: CourseSection[] = [];
  const row = (y: number) => (flip ? rows - 1 - y : y);
  let bottom = rows - 2; // the board row of the piece's last row
  let start!: Vec;
  const stars: { spot: Vec; worth: number }[] = []; // the best spot found so far in each third
  pieces.forEach((p, i) => {
    const top = bottom - p.rows + 1;
    const third = thirdOf(i, pieces.length);
    for (const { cell, worth } of p.treasures) {
      const w = worth + rng();
      if (stars[third] && stars[third].worth >= w) continue;
      stars[third] = { spot: { x: cell % COURSE_COLS, y: row(top + Math.floor(cell / COURSE_COLS)) }, worth: w };
    }
    for (let c = 0; c < p.mask.length; c++)
      if (p.mask[c]) grid[row(top + Math.floor(c / COURSE_COLS))][c % COURSE_COLS] = FLOOR;
    if (!start) start = { x: p.entry % COURSE_COLS, y: row(bottom) };
    gates.push({ x: p.gate % COURSE_COLS, y: row(top) });
    const ys = p.body.map((y) => row(top + y)).sort((a, b) => a - b);
    sections.push({ y0: ys[0], y1: ys[1], kind: p.kind });
    bottom = top;
  });
  const route = buildStagedRoute(grid, start, gates)!;
  return { grid, start, exit: gates[gates.length - 1], gates, sections, stars: stars.map((s) => s.spot), route, stats };
}
