import { TAU } from '../core/math';
import type { Livery } from '../game/roster';

/** What a car painter is given: a context at the middle of the car (nose along +x) and a few helpers. */
export interface CarKit {
  ctx: CanvasRenderingContext2D;
  /** Length and width of the car, in world units. */
  L: number;
  W: number;
  color: string;
  number: number;
  /** The team's colours, and the colour of the driver's helmet. */
  livery: Livery;
  helmet: string;
  /** World x of the point a fraction t of the way from the tail (0) to the nose (1). */
  x(t: number): number;
  /** Traces the outline of the body as the current path. */
  body(): void;
}

export type Pt = readonly [number, number];

/** Adds a closed polygon to the current path, with the corners rounded a little (a radius of 0 keeps them sharp). */
export function polyPath(ctx: CanvasRenderingContext2D, pts: readonly Pt[], radius = 0): void {
  const n = pts.length;
  if (n < 3) return;
  if (radius <= 0) {
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
    ctx.closePath();
    return;
  }
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[n - 1]!, pts[0]!);
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const m = mid(p, pts[(i + 1) % n]!);
    ctx.arcTo(p[0], p[1], m[0], m[1], radius);
  }
  ctx.closePath();
}

export function fillPoly(ctx: CanvasRenderingContext2D, pts: readonly Pt[], radius = 0): void {
  ctx.beginPath();
  polyPath(ctx, pts, radius);
  ctx.fill();
}

/** Runs `draw` with everything clipped to the body. */
export function inBody(k: CarKit, draw: () => void): void {
  k.ctx.save();
  k.body();
  k.ctx.clip();
  draw();
  k.ctx.restore();
}

/** The white disc with the car's number on the roof. */
export function drawRoundel(ctx: CanvasRenderingContext2D, number: number, cx: number, cy: number, r: number): void {
  ctx.fillStyle = 'rgba(255,255,255,0.93)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = r * 0.04;
  ctx.stroke();
  ctx.fillStyle = '#15151a';
  ctx.font = `bold ${r * (number > 9 ? 1.25 : 1.5)}px "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), cx, cy + r * 0.04);
}
