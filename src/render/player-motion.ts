/**
 * Pure motion maths behind the glyph's animation. Everything here is a function of elapsed time
 * (never of the frame count), so the glyph moves the same on a 30, 60 or 120 Hz screen.
 */

/** A damped spring, mutated in place. */
export interface Spring {
  value: number;
  velocity: number; // units per ms
}

/**
 * Advance an underdamped spring towards `target` by `dt` ms using the exact solution, so the
 * result does not depend on how the time was sliced into frames. `omega` is the natural
 * frequency (rad/ms) and `zeta` (< 1) the damping ratio.
 */
export function stepSpring(s: Spring, target: number, omega: number, zeta: number, dt: number): void {
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const a = s.value - target;
  const b = (s.velocity + zeta * omega * a) / wd;
  const e = Math.exp(-zeta * omega * dt);
  const c = Math.cos(wd * dt);
  const n = Math.sin(wd * dt);
  s.value = target + e * (a * c + b * n);
  s.velocity = e * ((b * wd - a * zeta * omega) * c - (a * wd + b * zeta * omega) * n);
}

/** Exponential approach to `target` with time constant `tau` (ms). */
export function damp(value: number, target: number, tau: number, dt: number): number {
  return target + (value - target) * Math.exp(-dt / tau);
}

/**
 * Drawn progress of a slide, in cells from the launch cell. The renderer interpolates from the
 * cell *behind* the player, so `raw` starts at −1 when a slide begins; taken literally the glyph
 * would hop backwards into the wall for the first 40 ms. Those first two cells of raw travel are
 * eased into one instead: it leaves from rest, never moves backwards, and joins the constant-speed
 * slide with matching position and speed at raw = 1 (so the arrival time is unchanged).
 */
export function launchEase(raw: number): number {
  if (raw >= 1) return raw;
  const u = Math.max(0, (raw + 1) / 2);
  return u * u;
}
