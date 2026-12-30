/** Milliseconds the player spends crossing one cell while sliding. */
export const MOVE_INTERVAL = 40;

/** The longest one frame may advance the game, ms: after a stall it slows down, never skips. */
export const MAX_FRAME_MS = 50;

/** Columns that must fit the stage exactly — the generator's standard board width. */
export const FIT_COLS = 11;

/** Bounds (CSS px) of one cell, so tiny phones stay tappable and tablets don't look zoomed in. */
export const CELL_MIN = 30;
export const CELL_MAX = 42;

/**
 * On-screen size of one cell, in CSS px, for a stage `viewW` px wide: {@link FIT_COLS} columns
 * fill the width. It depends on the DEVICE only, never on the chamber, so the zoom is the same
 * everywhere — bigger boards scroll under the follow-camera instead of shrinking.
 *
 * Rounded down to a whole number of device pixels, which keeps the pre-rendered board chunks
 * sharp and seamless when they are blitted.
 */
export function cellSizeFor(viewW: number, dpr = 1): number {
  const ideal = Math.max(CELL_MIN, Math.min(CELL_MAX, viewW / FIT_COLS));
  return Math.floor(ideal * dpr + 1e-6) / dpr;
}

/** Cells of look-ahead the camera leads the player by, in the current slide direction, so
 *  oncoming danger is on-screen before the player reaches it. */
export const CAMERA_LOOKAHEAD = 2.5;

/** Cells the camera leans toward the exit while the player rests, so the next stretch of the
 *  journey is what fills the screen (whichever way the chamber runs). */
export const CAMERA_GOAL_LEAN = 1.5;

/** Share of the screen height the glyph is lifted by when it dies, because the death screen covers
 *  the lower part of the stage. */
export const CAMERA_DEATH_LIFT = 0.2;

/** Rows of solid rock the camera may show past the top/bottom of a scrolling board, so the
 *  entrance and the portal never sit jammed against the edge of the screen. */
export const CAMERA_OVERSCROLL = 1;

/** Big stars per chamber (re-exported for UI convenience). */
export { STARS_PER_LEVEL } from '../core/level';
