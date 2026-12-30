import { CHAMBERS_PER_ZONE } from '../render/theme';

/**
 * Geometry of the world-map trail — pure, so the drawing code in `worldmap.ts` only turns numbers
 * into DOM. The trail climbs from the bottom: positions along it are measured as `s`, the height in
 * px above the foot of the map. Screen `y` is `height - s`, so adding chambers makes the map taller
 * without moving anything the player has already walked.
 *
 * The climb is cut into equal **slots**: every zone is one gate slot (its title) followed by one
 * slot per chamber. The trail is a sine wave tuned to cross the middle at every gate, so each zone
 * is entered head-on.
 */
export const TRAIL_WIDTH = 320;
/** Height of one slot: the climb from one node to the next. */
export const SLOT = 98;
/** Foot of the map → first gate, and last slot → top edge (where the trail fades into the dark). */
const FOOT = 74;
const CREST = 150;

const SLOTS_PER_ZONE = CHAMBERS_PER_ZONE + 1;
const SWAY = 76; // main left-right swing
const DRIFT = 16; // slower swing on top, so consecutive bends are not identical
const TURN = (Math.PI * Math.round(SLOTS_PER_ZONE / 2)) / (SLOTS_PER_ZONE * SLOT);
const DRIFT_TURN = Math.PI / (SLOTS_PER_ZONE * SLOT);

export interface TrailPoint {
  x: number;
  y: number;
}
export interface TrailNode extends TrailPoint {
  idx: number;
}
export interface TrailGate extends TrailPoint {
  zone: number;
}
export interface TrailLayout {
  height: number;
  nodes: TrailNode[];
  gates: TrailGate[];
}

export const zoneOf = (idx: number): number => Math.floor(idx / CHAMBERS_PER_ZONE);

/** Height above the foot of a zone's gate / of a chamber's node. */
export const gateHeight = (zone: number): number => FOOT + zone * SLOTS_PER_ZONE * SLOT;
export const nodeHeight = (idx: number): number =>
  gateHeight(zoneOf(idx)) + ((idx % CHAMBERS_PER_ZONE) + 1) * SLOT;

/** Horizontal position of the trail at height `s`. */
export function trailX(s: number): number {
  const t = s - FOOT;
  return TRAIL_WIDTH / 2 + SWAY * Math.sin(TURN * t) + DRIFT * Math.sin(DRIFT_TURN * t);
}

/** d(trailX)/ds — lets the path be drawn with exact tangents. */
function trailSlope(s: number): number {
  const t = s - FOOT;
  return (
    SWAY * TURN * Math.cos(TURN * t) + DRIFT * DRIFT_TURN * Math.cos(DRIFT_TURN * t)
  );
}

/**
 * Last chamber drawn on the map for a player whose highest unlocked chamber is `current`: the rest
 * of their zone, and never fewer than two locked chambers, so there is always something ahead.
 */
export function lastVisibleChamber(current: number): number {
  const zoneEnd = (zoneOf(current) + 1) * CHAMBERS_PER_ZONE - 1;
  return Math.max(zoneEnd, current + 2);
}

/** Place chambers `0..last` and the gate of every zone they reach (plus the next zone's gate when
 *  `last` closes a zone: that title, half lost in the dark, is the invitation to go on). */
export function trailLayout(last: number): TrailLayout {
  const lastZone = zoneOf(last + 1);
  const top = Math.max(nodeHeight(last), gateHeight(lastZone));
  const height = top + CREST;
  const at = (s: number): TrailPoint => ({ x: trailX(s), y: height - s });
  const nodes: TrailNode[] = [];
  for (let idx = 0; idx <= last; idx++) nodes.push({ idx, ...at(nodeHeight(idx)) });
  const gates: TrailGate[] = [];
  for (let zone = 0; zone <= lastZone; zone++) gates.push({ zone, ...at(gateHeight(zone)) });
  return { height, nodes, gates };
}

const n = (v: number): string => String(Math.round(v * 100) / 100);

/** SVG path following the trail from height `s0` up to `s1` on a map `height` px tall. */
export function trailPath(s0: number, s1: number, height: number): string {
  if (s1 <= s0) return '';
  const steps = Math.max(1, Math.ceil((s1 - s0) / (SLOT / 2)));
  const h = (s1 - s0) / steps;
  let d = `M${n(trailX(s0))} ${n(height - s0)}`;
  for (let i = 0; i < steps; i++) {
    const a = s0 + i * h;
    const b = a + h;
    // cubic Hermite → Bezier: control points a third of the way along each end's tangent
    d +=
      `C${n(trailX(a) + (trailSlope(a) * h) / 3)} ${n(height - a - h / 3)}` +
      ` ${n(trailX(b) - (trailSlope(b) * h) / 3)} ${n(height - b + h / 3)}` +
      ` ${n(trailX(b))} ${n(height - b)}`;
  }
  return d;
}

/** Side of one rock block of the crypt walls that flank the trail. */
export const BLOCK = 20;
const CLEARANCE = 46; // rock ↔ trail
const HALL = 134; // half-width of the open hall around a gate
const HALL_REACH = 52; // how far above/below the gate the hall extends

/**
 * Outline of the rock on one side of the trail, as a closed stepped polygon reaching out to
 * `outer` (an x beyond the edge of the map). It snaps to a block grid, so the map reads as a
 * corridor of the same crypt the chambers are cut from.
 */
export function rockPath(side: 'left' | 'right', height: number, outer: number): string {
  const sign = side === 'left' ? -1 : 1;
  const period = SLOTS_PER_ZONE * SLOT;
  const edgeAt = (s: number): number => {
    // the widest the trail gets within a block above/below, so bends keep their clearance
    let reach = -Infinity;
    for (let d = -BLOCK; d <= BLOCK; d += BLOCK / 2) reach = Math.max(reach, sign * trailX(s + d));
    const sinceGate = (s - FOOT + period) % period;
    const toGate = Math.min(sinceGate, period - sinceGate);
    const edge = reach + CLEARANCE;
    const hall = sign * (TRAIL_WIDTH / 2) + HALL;
    return toGate < HALL_REACH ? Math.max(edge, hall) : edge;
  };
  let d = `M${n(outer)} ${n(height)}`;
  for (let s = 0; s < height; s += BLOCK) {
    const x = sign * Math.ceil(edgeAt(s + BLOCK / 2) / BLOCK) * BLOCK;
    d += `L${n(x)} ${n(height - s)}L${n(x)} ${n(Math.max(0, height - s - BLOCK))}`;
  }
  return d + `L${n(outer)} 0Z`;
}
