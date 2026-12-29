import type { Hazard } from '../core/types';
import type { Theme } from './theme';
import { drawDart } from './trap-dart';
import { drawPuffer } from './trap-puffer';
import { drawSaw } from './trap-saw';

/**
 * Trap drawing: static spike faces and the three timed hazards. All functions draw in WORLD
 * pixels (the caller has already applied the camera) and are pure views of `clock` — what is
 * lethal is decided only by `hazardCellsAt`, never here.
 *
 * One visual language across all of them: thin, dim red marks on the floor = where danger will
 * reach; solid, white-hot shapes = what kills right now.
 */
export { drawSpikeFace } from './trap-spikes';

/** Draw a dynamic hazard, interpolating its motion for smooth animation. */
export function drawHazard(ctx: CanvasRenderingContext2D, theme: Theme, hz: Hazard, clock: number, anim: number, cell: number): void {
  if (hz.kind === 'puffer') drawPuffer(ctx, theme, hz, clock, anim, cell);
  else if (hz.kind === 'dart') drawDart(ctx, theme, hz, clock, cell);
  else drawSaw(ctx, theme, hz, clock, anim, cell);
}
