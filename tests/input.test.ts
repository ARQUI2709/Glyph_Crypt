import { describe, it, expect, vi, beforeEach } from 'vitest';
import { attachTouch } from '../src/input/touch';

type Finger = { identifier: number; clientX: number; clientY: number };
const finger = (identifier: number, clientX: number, clientY: number): Finger => ({ identifier, clientX, clientY });

describe('attachTouch', () => {
  let stage: HTMLElement;
  let move: ReturnType<typeof vi.fn>;
  /** `changed` is what this event is about, `down` every finger on the glass after it. */
  const send = (type: string, changed: Finger[], down: Finger[]) =>
    stage.dispatchEvent(Object.assign(new Event(type), { changedTouches: changed, touches: down }));

  beforeEach(() => {
    stage = document.createElement('div');
    move = vi.fn();
    attachTouch(stage, move);
  });

  it('turns a drag into a move along its main axis, and ignores a tap', () => {
    for (const [x, y, dir] of [[180, 110, [1, 0]], [20, 90, [-1, 0]], [110, 180, [0, 1]], [90, 20, [0, -1]]] as const) {
      send('touchstart', [finger(1, 100, 100)], [finger(1, 100, 100)]);
      send('touchend', [finger(1, x, y)], []);
      expect(move).toHaveBeenLastCalledWith(...dir);
    }
    move.mockClear();
    send('touchstart', [finger(1, 100, 100)], [finger(1, 100, 100)]);
    send('touchend', [finger(1, 108, 95)], []);
    expect(move).not.toHaveBeenCalled();
  });

  it('never takes the distance between two resting fingers for a swipe', () => {
    const [a, b] = [finger(1, 60, 500), finger(2, 340, 480)];
    send('touchstart', [a], [a]);
    send('touchstart', [b], [a, b]);
    send('touchend', [b], [a]);
    send('touchend', [a], []);
    expect(move).not.toHaveBeenCalled();
  });

  it('follows each thumb on its own', () => {
    const [a, b] = [finger(1, 60, 500), finger(2, 340, 480)];
    send('touchstart', [a], [a]);
    send('touchstart', [b], [a, b]);
    send('touchend', [finger(2, 335, 400)], [a]);
    expect(move.mock.calls).toEqual([[0, -1]]);
    send('touchend', [finger(1, 150, 505)], []);
    expect(move.mock.calls).toEqual([[0, -1], [1, 0]]);
  });

  it('forgets a gesture the system took over', () => {
    const a = finger(1, 60, 500);
    send('touchstart', [a], [a]);
    send('touchcancel', [a], []);
    send('touchend', [finger(1, 200, 500)], []);
    expect(move).not.toHaveBeenCalled();
  });
});
