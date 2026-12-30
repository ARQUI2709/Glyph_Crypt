import { CAMERA_DEATH_LIFT, CAMERA_GOAL_LEAN, CAMERA_LOOKAHEAD, CAMERA_OVERSCROLL } from '../game/constants';

/** Everything the follow-camera needs, in CSS px (`cell` = size of one cell). */
export interface CameraInput {
  /** Player centre, world px. */
  px: number;
  py: number;
  /** Current slide direction, or null while resting. */
  dir: { dx: number; dy: number } | null;
  /** The glyph just died: keep it (and its killer) clear of the panel at the foot of the stage. */
  dead?: boolean;
  /** Exit centre, world px — which way the journey runs. */
  goalY: number;
  cell: number;
  worldW: number;
  worldH: number;
  viewW: number;
  viewH: number;
}

/** Keep `target` centred without leaving the world (± `over`); a world that fits is centred. */
function clampAxis(target: number, world: number, view: number, over: number): number {
  if (world <= view) return (world - view) / 2;
  return Math.max(-over, Math.min(world - view + over, target - view / 2));
}

/**
 * Top-left offset the camera should head for. While sliding it leads the player in the slide
 * direction; at rest it leans toward the exit instead; at a death it lifts the glyph. No assumption
 * is made about which way the board runs.
 */
export function cameraTarget(c: CameraInput): { x: number; y: number } {
  let leadX = 0;
  let leadY = 0;
  if (c.dead) {
    leadY = c.viewH * CAMERA_DEATH_LIFT;
  } else if (c.dir) {
    leadX = c.dir.dx * CAMERA_LOOKAHEAD * c.cell;
    leadY = c.dir.dy * CAMERA_LOOKAHEAD * c.cell;
  } else {
    // eases to nothing as the player reaches the portal's own row
    const max = CAMERA_GOAL_LEAN * c.cell;
    leadY = Math.max(-max, Math.min(max, (c.goalY - c.py) / 4));
  }
  return {
    x: clampAxis(c.px + leadX, c.worldW, c.viewW, 0),
    y: clampAxis(c.py + leadY, c.worldH, c.viewH, CAMERA_OVERSCROLL * c.cell),
  };
}

/** Frame-rate independent smoothing factor: the share of the gap closed in `dt` ms. */
export function cameraEase(dt: number, moving: boolean): number {
  // settles more softly after a stop, so quick flicks don't make the view swing back and forth
  return 1 - Math.exp(-dt / (moving ? 120 : 220));
}
