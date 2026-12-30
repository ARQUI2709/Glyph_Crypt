import type { MoveFn } from './keyboard';

/** Shortest drag, in px, that counts as a swipe. */
const SWIPE_MIN = 18;

/**
 * Wire swipe gestures on the stage element to a move callback. Every finger is followed on its own,
 * so a second thumb resting on (or leaving) the screen is never mistaken for a swipe between the two.
 */
export function attachTouch(stage: HTMLElement, move: MoveFn): void {
  const starts = new Map<number, { x: number; y: number }>();
  const passive = { passive: true };
  stage.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === e.changedTouches.length) starts.clear(); // nothing else is down
      for (const t of e.changedTouches) starts.set(t.identifier, { x: t.clientX, y: t.clientY });
    },
    passive,
  );
  stage.addEventListener(
    'touchend',
    (e) => {
      for (const t of e.changedTouches) {
        const from = starts.get(t.identifier);
        starts.delete(t.identifier);
        if (!from) continue;
        const dx = t.clientX - from.x;
        const dy = t.clientY - from.y;
        if (Math.abs(dx) < SWIPE_MIN && Math.abs(dy) < SWIPE_MIN) continue;
        if (Math.abs(dx) > Math.abs(dy)) move(Math.sign(dx), 0);
        else move(0, Math.sign(dy));
      }
    },
    passive,
  );
  // the system took the gesture over (a call, a notification, an edge swipe): it was not a move
  stage.addEventListener(
    'touchcancel',
    (e) => {
      for (const t of e.changedTouches) starts.delete(t.identifier);
    },
    passive,
  );
}
