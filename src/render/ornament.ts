import type { Rng } from '../core/types';
import { mulberry32, rint } from '../core/rng';
import type { WallTexture } from './theme';

/**
 * Carvings in the deep rock. They are what tells one zone's stone from another's, but they are
 * background: sparse, seeded, and only ever placed where no path runs.
 */

export interface Ornament {
  x: number; // centre, in cells
  y: number;
  size: number; // cells it may span
  strength: number; // 0..1, how much of it time has left
  seed: number;
}

/**
 * Pick the spots. `depth` is {@link rockDepth} (cells to the nearest floor) of the padded board;
 * a spot needs untouched rock around it, and no two carvings may crowd each other.
 */
export function placeOrnaments(
  depth: number[][],
  margin: { x: number; y: number },
  rng: Rng,
): Ornament[] {
  const found: Ornament[] = [];
  for (let j = 0; j < depth.length; j++) {
    for (let i = 0; i < depth[j].length; i++) {
      // depth 2 leaves one plain cell between the carving and the path
      if (depth[j][i] < 2 || rng() > 0.14) continue;
      const big = depth[j][i] >= 3;
      const size = big ? 1.5 : 0.9;
      const o: Ornament = {
        x: i - margin.x + 0.5 + (rng() - 0.5) * 0.3,
        y: j - margin.y + 0.5 + (rng() - 0.5) * 0.3,
        size,
        strength: 0.3 + 0.7 * rng(),
        seed: Math.floor(rng() * 0xffffffff),
      };
      if (found.some((p) => Math.hypot(p.x - o.x, p.y - o.y) < (p.size + o.size) / 2 + 1.1)) continue;
      found.push(o);
    }
  }
  return found;
}

/** Trace one carving around the origin, `s` px across. The caller strokes (engraves) the path. */
export function traceOrnament(path: Path2D, kind: WallTexture, s: number, seed: number): void {
  const rng = mulberry32(seed);
  if (kind === 'runes') traceRune(path, s, rng);
  else if (kind === 'bricks') traceBricks(path, s, rng);
  else if (kind === 'crystals') traceCrystals(path, s, rng);
  else traceSpires(path, s, rng);
}

/** An invented letter: one or two staves with slanted branches; the large ones sit in a ring. */
function traceRune(path: Path2D, s: number, rng: Rng): void {
  const ringed = s > 40 && rng() < 0.6;
  const h = s * (ringed ? 0.24 : 0.32);
  const w = h * 0.62;
  if (ringed) {
    // a ring broken by a few gaps
    const from = rng() * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const a = from + (k * Math.PI * 2) / 3;
      path.moveTo(Math.cos(a) * s * 0.44, Math.sin(a) * s * 0.44);
      path.arc(0, 0, s * 0.44, a, a + 1.75);
    }
  }
  const twin = rng() < 0.45;
  const staves = twin ? [-w / 2, w / 2] : [0];
  for (const x of staves) {
    path.moveTo(x, -h);
    path.lineTo(x, h);
  }
  const branches = 2 + rint(rng, 2);
  for (let k = 0; k < branches; k++) {
    const y = -h + (2 * h * (k + 0.2 + rng() * 0.4)) / branches;
    const slope = (rng() < 0.5 ? -1 : 1) * h * 0.42;
    if (twin) {
      path.moveTo(-w / 2, y);
      path.lineTo(w / 2, y + slope);
    } else {
      const side = rng() < 0.5 ? -1 : 1;
      path.moveTo(0, y);
      path.lineTo(side * w, y + slope);
      if (rng() < 0.35) path.lineTo(0, y + slope * 2);
    }
  }
}

/** A patch of old masonry with missing stones; the large ones frame an arched burial niche. */
function traceBricks(path: Path2D, s: number, rng: Rng): void {
  if (s > 40 && rng() < 0.55) {
    const w = s * 0.2;
    const h = s * 0.36;
    for (const k of [1, 1.45]) {
      const base = h * 0.8;
      path.moveTo(-w * k, base);
      path.lineTo(-w * k, -h * 0.25);
      path.arc(0, -h * 0.25, w * k, Math.PI, 0);
      path.lineTo(w * k, base);
    }
    path.moveTo(-w * 1.9, h * 0.8);
    path.lineTo(w * 1.9, h * 0.8);
    return;
  }
  const bh = s * 0.19;
  const bw = s * 0.4;
  for (let row = -2; row < 2; row++) {
    for (let k = -1; k <= 1; k++) {
      const x = (k + (row & 1 ? 0 : 0.5) - 0.5) * bw;
      if (Math.abs(x + bw / 2) > s * 0.5 || rng() < 0.38) continue;
      path.rect(x + bw * 0.05, row * bh + bh * 0.08, bw * 0.9, bh * 0.84);
    }
  }
}

/** A crystal druse: cut prisms standing side by side, the outer ones shorter and leaning away. */
function traceCrystals(path: Path2D, s: number, rng: Rng): void {
  const n = s > 40 ? 5 : 3;
  const w = s * (n === 5 ? 0.075 : 0.1); // half width of one prism
  const base = s * 0.36;
  for (let k = 0; k < n; k++) {
    const side = k - (n - 1) / 2;
    const tilt = side * (n === 5 ? 0.2 : 0.3) + (rng() - 0.5) * 0.08;
    const len = s * (0.74 - Math.abs(side) * (n === 5 ? 0.17 : 0.26)) * (0.88 + rng() * 0.2);
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);
    const ox = side * w * 2.3;
    const at = (across: number, up: number): [number, number] => [
      ox + across * w * cos + up * sin,
      base - Math.abs(side) * w * 0.5 + across * w * sin - up * cos,
    ];
    const apex = side < 0 ? 0.3 : -0.3; // the cut faces inward
    path.moveTo(...at(-1, 0));
    path.lineTo(...at(-1, len - w * 1.7));
    path.lineTo(...at(apex, len));
    path.lineTo(...at(1, len - w * 1.7));
    path.lineTo(...at(1, 0));
    path.closePath();
    // the edge between its two visible faces
    path.moveTo(...at(apex, len));
    path.lineTo(...at(apex, w * 0.4));
  }
}

/** Emblems of the tower: a rayed sun, or stepped spires under a small disc. */
function traceSpires(path: Path2D, s: number, rng: Rng): void {
  const ring = (x: number, y: number, r: number) => {
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, Math.PI * 2);
  };
  if (rng() < 0.45) {
    ring(0, 0, s * 0.13);
    ring(0, 0, s * 0.2);
    const turn = rng() * Math.PI;
    for (let k = 0; k < 16; k++) {
      const a = turn + (k * Math.PI) / 8;
      const to = s * (k % 2 ? 0.33 : 0.44);
      path.moveTo(Math.cos(a) * s * 0.26, Math.sin(a) * s * 0.26);
      path.lineTo(Math.cos(a) * to, Math.sin(a) * to);
    }
    return;
  }
  // stepped silhouettes, one inside the other, with light breaking over the top
  const steps = 4;
  const foot = s * 0.4;
  for (const k of s > 40 ? [1, 0.62, 0.3] : [1, 0.5]) {
    const h = (s * 0.6 * k) / steps;
    const w = (s * 0.38 * k) / steps;
    path.moveTo(-w * steps, foot);
    for (let i = steps; i > 0; i--) {
      const y = foot - (steps - i + 1) * h;
      path.lineTo(-w * i, y);
      if (i > 1) path.lineTo(-w * (i - 1), y);
    }
    for (let i = 1; i <= steps; i++) {
      const y = foot - (steps - i + 1) * h;
      path.lineTo(w * i, y);
      path.lineTo(w * i, y + h);
    }
    path.closePath();
  }
  for (let i = -1; i <= 1; i++) {
    const a = -Math.PI / 2 + i * 0.6;
    path.moveTo(Math.cos(a) * s * 0.14, foot - s * 0.6 + Math.sin(a) * s * 0.14);
    path.lineTo(Math.cos(a) * s * 0.24, foot - s * 0.6 + Math.sin(a) * s * 0.24);
  }
}
