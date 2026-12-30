import { describe, it, expect } from 'vitest';
import { cameraEase, cameraTarget, type CameraInput } from '../src/render/camera';
import { CAMERA_DEATH_LIFT, CAMERA_GOAL_LEAN, CAMERA_LOOKAHEAD, CAMERA_OVERSCROLL } from '../src/game/constants';

const cell = 35;
const base: CameraInput = {
  px: 5.5 * cell,
  py: 30.5 * cell,
  dir: null,
  goalY: 30.5 * cell,
  cell,
  worldW: 11 * cell,
  worldH: 60 * cell,
  viewW: 387,
  viewH: 770,
};

describe('cameraTarget', () => {
  it('centres an axis that fits the screen, wherever the player is', () => {
    const small = { ...base, worldH: 12 * cell };
    for (const px of [0, 200, 380]) {
      const t = cameraTarget({ ...small, px });
      expect(t.x).toBeCloseTo((11 * cell - 387) / 2);
      expect(t.y).toBeCloseTo((12 * cell - 770) / 2);
    }
  });

  it('leads the player in the slide direction', () => {
    const rest = cameraTarget(base).y;
    expect(cameraTarget({ ...base, dir: { dx: 0, dy: 1 } }).y - rest).toBeCloseTo(CAMERA_LOOKAHEAD * cell);
    expect(cameraTarget({ ...base, dir: { dx: 0, dy: -1 } }).y - rest).toBeCloseTo(-CAMERA_LOOKAHEAD * cell);
  });

  it('leans toward the exit at rest, whether the chamber climbs or descends', () => {
    const rest = cameraTarget(base).y;
    expect(cameraTarget({ ...base, goalY: 50 * cell }).y - rest).toBeCloseTo(CAMERA_GOAL_LEAN * cell);
    expect(cameraTarget({ ...base, goalY: 2 * cell }).y - rest).toBeCloseTo(-CAMERA_GOAL_LEAN * cell);
  });

  it('lifts the glyph clear of the death screen, as far as the board allows', () => {
    const rest = cameraTarget(base).y;
    expect(cameraTarget({ ...base, dead: true }).y - rest).toBeCloseTo(CAMERA_DEATH_LIFT * 770);
    const foot = { ...base, py: 59 * cell, goalY: 59 * cell };
    expect(cameraTarget({ ...foot, dead: true })).toEqual(cameraTarget(foot));
  });

  it('stops one strip of rock past the ends of a scrolling board', () => {
    const over = CAMERA_OVERSCROLL * cell;
    expect(cameraTarget({ ...base, py: 0, goalY: 0 }).y).toBe(-over);
    expect(cameraTarget({ ...base, py: 60 * cell, goalY: 60 * cell }).y).toBe(60 * cell - 770 + over);
  });

  it('never scrolls a wide board sideways past its edge', () => {
    const wide = { ...base, worldW: 17 * cell };
    expect(cameraTarget({ ...wide, px: 0 }).x).toBeCloseTo(0);
    expect(cameraTarget({ ...wide, px: 17 * cell }).x).toBe(17 * cell - 387);
  });
});

describe('cameraEase', () => {
  it('covers the same ground at 30 and 60 fps', () => {
    const left = (dt: number, n: number) => (1 - cameraEase(dt, true)) ** n;
    expect(left(16, 2)).toBeCloseTo(left(32, 1), 10);
  });
});
