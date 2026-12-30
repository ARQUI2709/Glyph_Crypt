import { describe, it, expect } from 'vitest';
import {
  BLOCK,
  SLOT,
  TRAIL_WIDTH,
  gateHeight,
  lastVisibleChamber,
  nodeHeight,
  rockPath,
  trailLayout,
  trailPath,
  trailX,
} from '../src/ui/trail';
import { CHAMBERS_PER_ZONE } from '../src/render/theme';

/** Every `x y` pair in a path. */
const points = (d: string): [number, number][] =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe('lastVisibleChamber', () => {
  it('shows the rest of the zone, and always at least two locked chambers', () => {
    expect(lastVisibleChamber(0)).toBe(CHAMBERS_PER_ZONE - 1);
    for (let c = 0; c < 30; c++) expect(lastVisibleChamber(c)).toBeGreaterThanOrEqual(c + 2);
  });
});

describe('trailLayout', () => {
  it('climbs evenly from chamber 1 at the bottom, inside the column', () => {
    const { nodes, height } = trailLayout(22);
    expect(nodes.map((n) => n.idx)).toEqual([...Array(23).keys()]);
    for (let i = 0; i < nodes.length; i++) {
      expect(nodes[i].x).toBeGreaterThan(40);
      expect(nodes[i].x).toBeLessThan(TRAIL_WIDTH - 40);
      expect(nodes[i].y).toBeLessThan(height);
      const step = i % CHAMBERS_PER_ZONE === 0 ? 2 * SLOT : SLOT; // a gate takes a slot
      if (i) expect(nodes[i - 1].y - nodes[i].y).toBeCloseTo(step);
    }
  });

  it('winds: consecutive bends reach both sides', () => {
    const xs = trailLayout(4).nodes.map((n) => n.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(TRAIL_WIDTH / 3);
  });

  it('puts every gate below its zone, on the centre line, and announces the next zone', () => {
    const { gates, nodes } = trailLayout(9);
    expect(gates.map((g) => g.zone)).toEqual([0, 1, 2]);
    for (const g of gates) {
      expect(g.x).toBeCloseTo(TRAIL_WIDTH / 2);
      const first = nodes[g.zone * CHAMBERS_PER_ZONE];
      if (first) expect(g.y).toBeGreaterThan(first.y);
    }
  });

  it('never moves what was already walked when more chambers appear', () => {
    const near = trailLayout(4);
    const far = trailLayout(14);
    for (const n of near.nodes) {
      expect(far.nodes[n.idx].x).toBe(n.x);
      expect(far.height - far.nodes[n.idx].y).toBeCloseTo(near.height - n.y);
    }
  });
});

describe('trailPath', () => {
  const height = 1000;

  it('starts and ends exactly on the trail', () => {
    const [a, b] = [nodeHeight(0), nodeHeight(3)];
    const pts = points(trailPath(a, b, height));
    expect(pts[0][0]).toBeCloseTo(trailX(a), 1);
    expect(pts[0][1]).toBeCloseTo(height - a, 1);
    expect(pts[pts.length - 1][0]).toBeCloseTo(trailX(b), 1);
    expect(pts[pts.length - 1][1]).toBeCloseTo(height - b, 1);
  });

  it('joins the walked part and the part ahead without a gap', () => {
    const here = nodeHeight(2);
    const walked = points(trailPath(0, here, height));
    const ahead = points(trailPath(here, height, height));
    expect(ahead[0]).toEqual(walked[walked.length - 1]);
  });

  it('is empty when there is nothing to draw', () => {
    expect(trailPath(50, 50, height)).toBe('');
  });
});

describe('rockPath', () => {
  const { height, nodes, gates } = trailLayout(9);
  /** Inner edge of the rock at screen height `y` (null outside every step). */
  const edgeAt = (d: string, y: number) => {
    const pts = points(d).slice(1, -1);
    for (let i = 0; i < pts.length; i += 2) if (y <= pts[i][1] && y > pts[i + 1][1]) return pts[i][0];
    return null;
  };

  it('is a stepped outline on the block grid, closed at the outer edge', () => {
    const d = rockPath('left', height, -100);
    expect(d.startsWith('M-100 ')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    for (const [x] of points(d)) expect(Math.abs(x % BLOCK)).toBe(0);
  });

  it('never touches a node, and opens a hall wide enough for the title at every gate', () => {
    const left = rockPath('left', height, -100);
    const right = rockPath('right', height, TRAIL_WIDTH + 100);
    for (const n of nodes) {
      expect(n.x - edgeAt(left, n.y)!).toBeGreaterThan(36);
      expect(edgeAt(right, n.y)! - n.x).toBeGreaterThan(36);
    }
    for (const g of gates) expect(edgeAt(right, g.y)! - edgeAt(left, g.y)!).toBeGreaterThanOrEqual(240);
    expect(gateHeight(1)).toBeGreaterThan(nodeHeight(CHAMBERS_PER_ZONE - 1));
  });
});
