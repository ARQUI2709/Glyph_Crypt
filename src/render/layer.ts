/** Offscreen canvases: everything static is painted once here and only blitted per frame. */
export interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

/** A blank offscreen canvas of `w`×`h` DEVICE px. */
export function makeLayer(w: number, h: number): Layer {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx };
}

/** Give the pixels back at once — Safari otherwise keeps them until garbage collection. */
export function freeLayer(layer: Layer): void {
  layer.canvas.width = 0;
  layer.canvas.height = 0;
}

/** A small pre-painted picture, drawn centred. `half` is half its size in CSS px. */
export interface Sprite {
  canvas: HTMLCanvasElement;
  half: number;
}

/** Paint a `2·half` CSS px square sprite once; `paint` draws around the origin. */
export function makeSprite(
  half: number,
  dpr: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): Sprite {
  const px = Math.ceil(half * dpr);
  const { canvas, ctx } = makeLayer(px * 2, px * 2);
  ctx.setTransform(dpr, 0, 0, dpr, px, px);
  paint(ctx);
  return { canvas, half: px / dpr };
}

export function drawSprite(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, scale = 1): void {
  const h = s.half * scale;
  ctx.drawImage(s.canvas, x - h, y - h, h * 2, h * 2);
}

/** A round, softly fading light of colour `r,g,b` — the cheap stand-in for `shadowBlur`. */
export function glowSprite(half: number, dpr: number, rgb: string, alpha: number): Sprite {
  return makeSprite(half, dpr, (ctx) => {
    ctx.fillStyle = softFade(ctx, half, rgb, alpha);
    ctx.fillRect(-half, -half, half * 2, half * 2);
  });
}

/** Radial gradient around the origin that eases out like light does, with no visible rim. */
export function softFade(
  ctx: CanvasRenderingContext2D,
  r: number,
  rgb: string,
  alpha: number,
): CanvasGradient {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  for (const t of [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1]) {
    g.addColorStop(t, `rgba(${rgb},${(alpha * (1 - t) ** 2.4).toFixed(4)})`);
  }
  return g;
}
