import type { Grid, Hazard, HazardKind, Layout, LevelData, Rng, SpikeFace, Vec } from './types';
import { W, FLOOR, DOT, STAR, EXIT } from './types';
import { mulberry32, rint, chamberSeed } from './rng';
import { roomsMaze, carveDeadEndStub, enforceRunCap, longestRun, MAX_RUN, type Room } from './maze';
import { slideCoverage, isEscapable } from './coverage';
import { buildRoute, dirSteps, slideTable, type SlideTable } from './route';
import { buildCourse, shuffle, COURSE_COLS, type Course } from './course';
import { footprint, placeHazards, pruneForRoute } from './hazards';
import { placeEnemies } from './enemies';

export const STARS_PER_LEVEL = 3;

/** How the game lays out its chambers: a climb from the entrance up to the portal. */
export const DEFAULT_LAYOUT: Layout = 'ascent';

export interface Dims {
  cols: number;
  rows: number;
}

/** Board size scales with chamber index. Portrait (taller than wide) to suit a phone screen. */
export function levelSize(idx: number): Dims {
  if (idx < 3) return { cols: 11, rows: 17 };
  if (idx < 6) return { cols: 13, rows: 19 };
  if (idx < 9) return { cols: 13, rows: 21 };
  if (idx < 12) return { cols: 15, rows: 23 };
  if (idx < 16) return { cols: 15, rows: 25 };
  return { cols: 17, rows: 27 };
}

/**
 * Mechanic gating — which dynamic hazards may appear by chamber `idx`. Mirrors the wiki's
 * "introduce one at a time, then combine" cadence (dart → puffer → saw), scaled to Glyph
 * Crypt's chamber count. Spikes are always present (handled separately as static tiles).
 */
export function unlockedHazards(idx: number): HazardKind[] {
  const kinds: HazardKind[] = [];
  if (idx >= 2) kinds.push('dart');
  if (idx >= 4) kinds.push('puffer');
  if (idx >= 6) kinds.push('saw');
  return kinds;
}

/**
 * How many dynamic hazards to place: 1 while darts are new, 2 once puffers join, then a slow ramp
 * with `idx`, capped so larger boards never become unfair.
 */
export function dynamicBudget(idx: number): number {
  if (idx < 2) return 0;
  if (idx < 4) return 1; // dart debut
  if (idx < 6) return 2; // puffer debut
  return Math.min(6, 2 + Math.floor((idx - 6) / 2));
}

const keyOf = (v: Vec) => v.x + ',' + v.y;

const DIR4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Carve the exit as a dead-end stub (rule 5) off the farthest DIFFERENT room than the start
 * (by slide-distance), so a level always ends in another chamber and at a real dead end. Mutates
 * `g` (opens the stub cell) and returns it, or null if no other reachable room can host a stub.
 */
function carveExit(g: Grid, start: Vec, startRoom: Room | null, rooms: Room[], rng: Rng): Vec | null {
  const dist = slideCoverage(g, start.x, start.y).dist;
  const roomDist = (r: Room): number => {
    let best = -1;
    for (let yy = r.y; yy < r.y + r.h; yy++)
      for (let xx = r.x; xx < r.x + r.w; xx++) best = Math.max(best, dist[xx + ',' + yy] ?? -1);
    return best;
  };
  const ordered = rooms
    .filter((r) => r !== startRoom && roomDist(r) >= 0)
    .sort((a, b) => roomDist(b) - roomDist(a));
  const taken = new Set<string>([keyOf(start)]);
  for (const r of ordered) {
    const stub = carveDeadEndStub(g, r, rng, taken);
    if (stub) return stub;
  }
  return null;
}

/** True if every room has at least one cell the sliding player can reach (rule 2). */
function everyRoomReachable(rooms: Room[], cov: Set<string>): boolean {
  return rooms.every((r) => {
    for (let yy = r.y; yy < r.y + r.h; yy++)
      for (let xx = r.x; xx < r.x + r.w; xx++) if (cov.has(xx + ',' + yy)) return true;
    return false;
  });
}

/** True if every room contains at least one dot or star after painting (rule 1). */
export function everyRoomHasCollectible(grid: Grid, rooms: Room[]): boolean {
  return rooms.every((r) => {
    for (let yy = r.y; yy < r.y + r.h; yy++)
      for (let xx = r.x; xx < r.x + r.w; xx++) {
        const t = grid[yy][xx];
        if (t === DOT || t === STAR) return true;
      }
    return false;
  });
}

/**
 * Build a playable chamber. Deterministic: the same `idx` always yields the same layout
 * (via a seeded RNG). Pure — returns fresh LevelData and never touches module/global state.
 *
 * Route-first: we carve a maze, then compute an explicit slide-to-wall clearing walk
 * ({@link buildRoute}). Dots are painted ONLY on cells that walk traverses and stars sit on
 * it too, so a single continuous run can always collect everything and end on the exit.
 *
 * 'rooms' is wrapped in a winnability gate (journeys are sound by construction): spikes/hazards can in principle conspire to make a chamber
 * un-completable, so we re-roll (advancing the shared RNG) until {@link isWinnable} confirms a
 * real spike-aware run collects all 3 stars and reaches the exit. Still deterministic per idx.
 *
 * `layout` picks how the terrain is laid out: the original 'rooms', or one of the journey layouts
 * (see `course.ts`), which chain distinct stretches from the entrance to a portal at the far end.
 */
export function buildLevel(
  idx: number,
  rng: Rng = mulberry32(chamberSeed(idx)),
  layout: Layout = DEFAULT_LAYOUT,
): LevelData {
  if (layout !== 'rooms') return withEnemies(buildJourney(idx, rng, layout), idx);
  let last!: LevelData;
  for (let attempt = 0; attempt < 24; attempt++) {
    const { data, valid } = buildChamberOnce(idx, rng);
    last = data;
    // Only ship a chamber whose terrain passed every rule-gate AND is spike-aware winnable.
    if (valid && isWinnable(data)) return withEnemies(data, idx);
  }
  return last;
}

/** Enemies come last: they are proven fair against the finished terrain, stars and traps, and draw
 *  from their own seed so they never disturb a layout. */
function withEnemies(level: LevelData, idx: number): LevelData {
  return { ...level, enemies: placeEnemies(level, idx) };
}

function buildChamberOnce(idx: number, rng: Rng): { data: LevelData; valid: boolean } {
  const { cols, rows } = levelSize(idx);
  // Terrain is connected rooms + corridors. We regenerate until: no straight run exceeds the
  // fixed-zoom slide cap (rule 6), there are ≥2 rooms, a dead-end exit can be carved in a
  // different room (rule 5), the board is escapable (no one-way pockets), every room is reachable
  // (rule 2), and the clearing walk sweeps EVERY reachable cell — so the dot-trail is complete
  // and every room ends up rewarding (rule 1).
  let g!: ReturnType<typeof roomsMaze>['grid'];
  let start!: Vec;
  let rooms!: ReturnType<typeof roomsMaze>['rooms'];
  let exit!: Vec;
  let route!: ReturnType<typeof buildRoute>;
  let covered!: Vec[];
  let valid = false;
  for (let tries = 0; tries < 160; tries++) {
    const built = roomsMaze(cols, rows, rng);
    g = built.grid;
    start = built.start;
    rooms = built.rooms;
    if (rooms.length < 2) continue;
    if (longestRun(g) > MAX_RUN) continue; // rule 6: nothing slides past the viewport
    // Carve the dead-end exit before routing so the walk routes over the final geometry.
    const ex = carveExit(g, start, built.startRoom, rooms, rng);
    if (!ex) continue;
    exit = ex;
    enforceRunCap(g, MAX_RUN, start); // the exit stub may have re-extended a run to the cap+1
    if (longestRun(g) > MAX_RUN) continue; // rule 6 (belt-and-braces after both stubs)
    if (!isEscapable(g, start.x, start.y)) continue;
    const reachable = slideCoverage(g, start.x, start.y).cov;
    if (!everyRoomReachable(rooms, reachable)) continue; // rule 2
    route = buildRoute(g, start.x, start.y);
    const seen = new Set<string>();
    covered = [];
    for (const c of route.cells) {
      const k = keyOf(c);
      if (!seen.has(k)) {
        seen.add(k);
        covered.push(c);
      }
    }
    // require the walk to cover EVERY reachable cell (so no room is left empty/unvisited)
    if (covered.length === reachable.size && covered.length > cols + rows) {
      valid = true;
      break;
    }
  }

  // Degenerate fallback (no attempt fully satisfied the gates): make sure exit/route/covered are
  // defined so we never crash. buildLevel re-rolls on isWinnable, so this is rarely the final word.
  if (!route) {
    route = buildRoute(g, start.x, start.y);
    const seen = new Set<string>();
    covered = [];
    for (const c of route.cells) {
      const k = keyOf(c);
      if (!seen.has(k)) {
        seen.add(k);
        covered.push(c);
      }
    }
  }
  if (!exit) exit = { ...route.exit };

  // 3 big stars: spaced along the walk (near / mid / far) and kept apart from each other.
  const distinctStops: Vec[] = [];
  const stopSeen = new Set<string>();
  for (const s of route.stops) {
    const k = keyOf(s);
    if (k === keyOf(start) || k === keyOf(exit)) continue;
    if (!stopSeen.has(k)) {
      stopSeen.add(k);
      distinctStops.push(s);
    }
  }
  const stars: Vec[] = [];
  const minSpread = Math.max(4, Math.floor(Math.min(cols, rows) * 0.4));
  const farEnough = (c: Vec, list: Vec[], min: number) =>
    list.every((s) => Math.abs(s.x - c.x) + Math.abs(s.y - c.y) >= min);
  const n = distinctStops.length;
  for (const frac of [0.3, 0.6, 0.9]) {
    const anchor = Math.min(n - 1, Math.floor(frac * n));
    // search outward from the anchor index for a stop far enough from the ones placed
    let placed = false;
    for (let off = 0; off < n && !placed; off++) {
      for (const i of [anchor + off, anchor - off]) {
        if (i < 0 || i >= n) continue;
        const c = distinctStops[i];
        if (!stars.some((s) => keyOf(s) === keyOf(c)) && farEnough(c, stars, minSpread)) {
          stars.push({ x: c.x, y: c.y });
          placed = true;
          break;
        }
      }
    }
  }
  // fallback to fill 3 if spacing was too strict
  for (let i = 0; i < n && stars.length < STARS_PER_LEVEL; i++) {
    const c = distinctStops[i];
    if (!stars.some((s) => keyOf(s) === keyOf(c))) stars.push({ x: c.x, y: c.y });
  }

  // paint collectibles: every cell the walk traverses becomes a dot...
  for (const c of covered) g[c.y][c.x] = DOT;
  // ...except the star cells, the exit gate, and the (clear) start.
  for (const s of stars) g[s.y][s.x] = STAR;
  g[exit.y][exit.x] = EXIT;
  g[start.y][start.x] = FLOOR;

  // Spiked wall faces: lethal only when the player slides INTO that wall and stops against it.
  // Candidates are wall faces the clearing walk never legitimately stops at, so the guaranteed
  // route is always safe; open rooms give the player other edges to stop at, making the spike
  // dodge-able. Reserved cells (start/exit/stars) are never guarded.
  const routeArrivals = new Set(route.arrivals.map((a) => a.x + ',' + a.y + ',' + a.dx + ',' + a.dy));
  const reservedCells = new Set<string>([keyOf(start), keyOf(exit), ...stars.map(keyOf)]);
  const spikeCandidates: SpikeFace[] = [];
  for (const c of covered) {
    if (reservedCells.has(keyOf(c))) continue;
    for (const [dx, dy] of DIR4) {
      const wx = c.x + dx;
      const wy = c.y + dy;
      const isWall = !g[wy] || g[wy][wx] === undefined || g[wy][wx] === W;
      if (!isWall) continue; // no wall to mount the spike on in this direction
      if (routeArrivals.has(c.x + ',' + c.y + ',' + dx + ',' + dy)) continue; // route stops here
      spikeCandidates.push({ x: c.x, y: c.y, dx, dy });
    }
  }
  for (let i = spikeCandidates.length - 1; i > 0; i--) {
    const j = rint(rng, i + 1);
    [spikeCandidates[i], spikeCandidates[j]] = [spikeCandidates[j], spikeCandidates[i]];
  }
  const spikes = spikeCandidates.slice(0, Math.min(spikeCandidates.length, 3 + idx));

  // dynamic hazards: moving ones (dart/saw) are mounted PERPENDICULAR to the route's direction so
  // they sweep across the path rather than block it (rule 3); stationary puffers sit on corridor
  // interiors. All are kept off the start, exit, stars and every route stop, then pruned so the
  // guaranteed clearing walk stays crossable (no hazard is ever the sole blocker).
  const reserved: Vec[] = [start, exit, ...stars, ...route.stops];
  const placed = placeHazards(g, rng, unlockedHazards(idx), dynamicBudget(idx), reserved, {
    segments: route.segments,
  });
  const hazards = pruneForRoute(placed, route.segments, route.stops);

  let dotsTotal = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) if (g[y][x] === DOT) dotsTotal++;
  }

  return {
    data: { grid: g, rows, cols, start, exit, stars, spikes, hazards, enemies: [], dotsTotal },
    valid,
  };
}

// ---------------------------------------------------------------------------------------------
// Journey layouts: populate a course section by section.
// ---------------------------------------------------------------------------------------------

/**
 * Populate a journey course: dots along the clearing walk, one star per third of the way, then
 * spikes and hazards spread over the sections with rising intensity. The first section stays calm.
 */
function buildJourney(idx: number, rng: Rng, layout: Exclude<Layout, 'rooms'>): LevelData {
  const course = buildCourse(idx, layout, rng);
  const { grid, start, exit, stars, sections, route } = course;
  let dotsTotal = 0;
  for (const row of grid)
    for (let x = 0; x < row.length; x++)
      if (row[x] !== W) {
        row[x] = DOT;
        dotsTotal++;
      }
  for (const s of stars) grid[s.y][s.x] = STAR;
  grid[start.y][start.x] = FLOOR;
  grid[exit.y][exit.x] = EXIT;
  dotsTotal -= stars.length + 2;

  const spikes = placeJourneySpikes(course, Math.min(3 + idx, 4 * sections.length), rng);
  const hazards = placeJourneyHazards(course, spikes, idx, rng);
  const rows = grid.length;
  return { grid, rows, cols: COURSE_COLS, start, exit, stars, spikes, hazards, enemies: [], dotsTotal, sections, route };
}

/**
 * Give one more thing to the section that most lacks it: `take` tries a section and says whether
 * it had room. Shares grow along the way, so later sections end up with more, and the first one
 * always stays calm. `load` counts what each section has got. False when no section has room.
 */
function dealToSection(load: number[], take: (section: number) => boolean): boolean {
  const n = load.length;
  const need = (i: number) => (load[i] + 1) / (1 + i / n);
  const queue = load.map((_, i) => i).slice(1).sort((a, b) => need(a) - need(b) || b - a);
  const taker = queue.find(take);
  if (taker === undefined) return false;
  load[taker]++;
  return true;
}

/** Slide distances (in moves) from `from` over the whole board, never stopping on a spike. */
function safeDistances(t: SlideTable, from: number, spiked: Uint8Array): Int16Array {
  const dist = new Int16Array(t.open.length).fill(-1);
  dist[from] = 0;
  const queue = [from];
  for (const p of queue)
    for (let d = 0; d < 4; d++) {
      const e = t.end[p * 4 + d];
      if (e === p || dist[e] >= 0 || spiked[e * 4 + d]) continue;
      dist[e] = dist[p] + 1;
      queue.push(e);
    }
  return dist;
}

/** Can the player get back to the entrance, spikes and all, from everywhere they can get to? */
function neverTrapped(t: SlideTable, start: number, spiked: Uint8Array): boolean {
  const dist = safeDistances(t, start, spiked);
  const into = new Map<number, number[]>();
  for (let p = 0; p < dist.length; p++) {
    if (dist[p] < 0) continue;
    for (let d = 0; d < 4; d++) {
      const e = t.end[p * 4 + d];
      if (e === p || spiked[e * 4 + d]) continue;
      if (into.has(e)) into.get(e)!.push(p);
      else into.set(e, [p]);
    }
  }
  const home = new Set([start]);
  for (const c of home) for (const p of into.get(c) ?? []) home.add(p);
  return dist.every((v, c) => v < 0 || home.has(c));
}

/** Most extra moves spikes may make a star cost on the way to the portal. */
const MAX_DETOUR = 8;

/**
 * Spiked faces for a journey. Never one the clearing walk stops against, and none on the resting
 * corners between sections. Each is only kept if the shortest way to the portal stays as short,
 * every star stays a short detour, and nobody can end up trapped behind it. Faces a slide can really end on come first: those are
 * the wrong turns worth fearing. Then walls beside a resting stop, and last the ones that only
 * dress a lane the player glides along.
 */
function placeJourneySpikes(course: Course, count: number, rng: Rng): SpikeFace[] {
  const { grid, start, exit, gates, stars, sections, route } = course;
  const open = Uint8Array.from(grid.flat(), (tile) => (tile === W ? 0 : 1));
  const t = slideTable(open, COURSE_COLS);
  const id = (v: Vec) => v.y * COURSE_COLS + v.x;
  const steps = dirSteps(COURSE_COLS);
  const reserved = new Set([start, exit, ...gates, ...stars].map(id));
  const arrivals = new Set(route.arrivals.map((a) => a.x + ',' + a.y + ',' + a.dx + ',' + a.dy));
  const spiked = new Uint8Array(open.length * 4);
  const reach = safeDistances(t, id(start), spiked);
  const best = reach[id(exit)];
  /** Extra moves each star costs on the way to the portal, with the spikes placed so far. */
  const detours = () => {
    const out = safeDistances(t, id(start), spiked);
    return stars.map((s) => {
      const there = out[id(s)];
      return there < 0 ? Infinity : there + safeDistances(t, id(s), spiked)[id(exit)] - best;
    });
  };
  const longest = detours().map((extra) => Math.max(extra, MAX_DETOUR));
  const fair = () =>
    safeDistances(t, id(start), spiked)[id(exit)] === best &&
    neverTrapped(t, id(start), spiked) &&
    detours().every((extra, i) => extra <= longest[i]);

  const pools = sections.map((s) => {
    const [dressing, beside, live]: SpikeFace[][] = [[], [], []];
    for (let y = s.y0; y <= s.y1; y++)
      for (let x = 1; x < COURSE_COLS - 1; x++) {
        const c = id({ x, y });
        if (!open[c] || reserved.has(c)) continue;
        DIR4.forEach(([dx, dy], d) => {
          if (open[c + steps[d]] || arrivals.has(x + ',' + y + ',' + dx + ',' + dy)) return;
          let stoppedAt = false; // can a slide that starts at some stop end here?
          for (let q = c - steps[d]; open[q] && !stoppedAt; q -= steps[d]) stoppedAt = reach[q] >= 0;
          (stoppedAt ? live : reach[c] >= 0 ? beside : dressing).push({ x, y, dx, dy });
        });
      }
    return [dressing, beside, live].flatMap((faces) => shuffle(faces, rng)); // popped from the end
  });

  const spikes: SpikeFace[] = [];
  const mount = (i: number): boolean => {
    while (pools[i].length) {
      const s = pools[i].pop()!;
      const slot = id(s) * 4 + DIR4.findIndex(([dx, dy]) => dx === s.dx && dy === s.dy);
      spiked[slot] = 1;
      if (fair()) {
        spikes.push(s);
        return true;
      }
      spiked[slot] = 0;
    }
    return false;
  };
  const load = sections.map(() => 0);
  while (spikes.length < count && dealToSection(load, mount));
  return spikes;
}

/** Hazard kinds from the hardest to find a place for to the easiest. */
const PICKIEST_FIRST: HazardKind[] = ['saw', 'dart', 'puffer'];

/**
 * Hazards for a journey, one at a time through the same {@link placeHazards} / {@link pruneForRoute}
 * rules as every chamber, but asking section by section so they spread along the way. The unlocked
 * kinds get equal shares of the budget, the pickiest first, or puffers (which fit in any corridor)
 * would take every slot. As far as there is room they keep off cells with a spiked wall, where a
 * launcher, a blade or a cloud of gas would be drawn on top of the teeth.
 */
function placeJourneyHazards(course: Course, spikes: SpikeFace[], idx: number, rng: Rng): Hazard[] {
  const { grid, start, exit, gates, stars, sections, route } = course;
  const kinds = shuffle(unlockedHazards(idx), rng);
  const wanted = Array.from({ length: dynamicBudget(idx) }, (_, k) => kinds[k % kinds.length]);
  wanted.sort((a, b) => PICKIEST_FIRST.indexOf(a) - PICKIEST_FIRST.indexOf(b));
  const reserved: Vec[] = [start, exit, ...stars, ...route.stops];
  // The walk split at the gates, and each stretch alone on an otherwise solid board.
  const stages = sections.map((_, i) => {
    const from = i === 0 ? start : gates[i - 1];
    const [y0, y1] = [Math.min(from.y, gates[i].y), Math.max(from.y, gates[i].y)];
    return {
      // the next stretch may share the gate's row: only the gate itself belongs to this one
      grid: grid.map((row, y) =>
        row.map((tile, x) => (y < y0 || y > y1 || (y === gates[i].y && x !== gates[i].x) ? W : tile)),
      ),
      segments: route.segments.filter((seg) => seg.every((c) => c.y >= y0 && c.y <= y1)),
    };
  });
  let hazards: Hazard[] = [];
  const load = sections.map(() => 0);
  const evenLoad = Math.ceil(wanted.length / Math.max(1, sections.length - 1));
  for (const kind of wanted) {
    const mount = (k: HazardKind, most: number, avoid: Vec[]) => (i: number): boolean => {
      if (load[i] >= most) return false;
      const taken = [...reserved, ...avoid, ...hazards.flatMap(footprint)];
      const found = placeHazards(stages[i].grid, rng, [k], 1, taken, stages[i]);
      const kept = pruneForRoute([...hazards, ...found], route.segments, route.stops);
      if (kept.length <= hazards.length) return false;
      hazards = kept;
      return true;
    };
    // no room for that kind? then whichever other kind fits, then beside a spike, and only then a
    // crowded section
    const choices = [kind, ...kinds.filter((k) => k !== kind)];
    const terms: [number, Vec[]][] = [[evenLoad, spikes], [evenLoad, []], [Infinity, []]];
    terms.some(([most, avoid]) => choices.some((k) => dealToSection(load, mount(k, most, avoid))));
  }
  return hazards;
}

/**
 * Verify a built level is winnable: from the start slide-coverage must reach the exit and
 * every star. Reuses {@link slideCoverage}. Used in tests and as a generation safety check.
 * NOTE: ignores spikes/hazards — see {@link isWinnable} for the full check.
 */
export function isSolvable(level: LevelData): boolean {
  const { cov } = slideCoverage(level.grid, level.start.x, level.start.y);
  const reached = (v: Vec) => cov.has(v.x + ',' + v.y);
  return reached(level.exit) && level.stars.every(reached);
}

/**
 * Full spike-aware completability check: does there exist a sequence of slides from the start
 * that collects ALL 3 stars and then reaches the exit, never ending a slide impaled on a spiked
 * wall? Stars are picked up on pass-through; a move is forbidden only if it STOPS against a
 * spike (that would kill the player). Searches the state graph of (stop cell × stars-collected).
 *
 * This is the guarantee behind the "always completable with all stars" promise — timing hazards
 * are excluded here because they're avoidable and don't change which cells are reachable.
 */
export function isWinnable(level: LevelData): boolean {
  const { grid, start, exit, stars, spikes } = level;
  const R = grid.length;
  const C = grid[0].length;
  const wall = (x: number, y: number) => x < 0 || y < 0 || x >= C || y >= R || grid[y][x] === W;
  const starIdx = new Map(stars.map((s, i) => [keyOf(s), i]));
  const allMask = (1 << stars.length) - 1;
  const spikeSet = new Set(spikes.map((s) => s.x + ',' + s.y + ',' + s.dx + ',' + s.dy));
  const exitKey = keyOf(exit);
  if (stars.length < STARS_PER_LEVEL) return false; // must actually have 3 stars to collect

  const seen = new Set<string>([keyOf(start) + '|0']);
  const queue: { x: number; y: number; mask: number }[] = [{ x: start.x, y: start.y, mask: 0 }];
  while (queue.length) {
    const st = queue.shift()!;
    for (const [dx, dy] of DIR4) {
      let cx = st.x;
      let cy = st.y;
      let mask = st.mask;
      let moved = false;
      while (!wall(cx + dx, cy + dy)) {
        cx += dx;
        cy += dy;
        moved = true;
        const si = starIdx.get(cx + ',' + cy);
        if (si !== undefined) mask |= 1 << si;
        if (cx + ',' + cy === exitKey && mask === allMask) return true; // reach exit with all stars
      }
      if (!moved) continue; // immediate wall, no slide
      if (spikeSet.has(cx + ',' + cy + ',' + dx + ',' + dy)) continue; // stopping here = death
      const key = cx + ',' + cy + '|' + mask;
      if (!seen.has(key)) {
        seen.add(key);
        queue.push({ x: cx, y: cy, mask });
      }
    }
  }
  return false;
}
