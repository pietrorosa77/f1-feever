import type { ViewRect } from './trackView';

/**
 * Tyre marks. They never change once made, so rather than being drawn again every frame they are printed into the
 * ground tiles (see `TileCache.stamp`). A wheel leaves a trail of points; the trails made since the last print are
 * handed over together, which turns a frame of work for every car into a few strokes per tile.
 */

export interface Trail extends ViewRect {
  /** x0, y0, x1, y1, ... of the polyline the wheel drew. */
  pts: number[];
  /** How dark the mark is, 0 to 1. */
  alpha: number;
}

interface Open {
  pts: number[];
  sum: number;
  segments: number;
}

/** More than this many finished trails waiting to be printed means nobody is printing them: the oldest are dropped. */
const MAX_PENDING = 400;

export class SkidTrails {
  private readonly open = new Map<number, Open>();
  private done: Trail[] = [];

  /** The wheel is on the ground at (x, y) leaving a mark of the given darkness. */
  add(wheel: number, x: number, y: number, alpha: number): void {
    const t = this.open.get(wheel);
    if (!t) {
      this.open.set(wheel, { pts: [x, y], sum: 0, segments: 0 });
      return;
    }
    t.pts.push(x, y);
    t.sum += alpha;
    t.segments++;
  }

  /** The wheel stopped marking: its trail is finished, and the next mark starts a new one. */
  end(wheel: number): void {
    const t = this.open.get(wheel);
    if (!t) return;
    this.open.delete(wheel);
    if (t.segments === 0) return;
    this.done.push(toTrail(t.pts, t.sum / t.segments));
    if (this.done.length > MAX_PENDING) this.done.splice(0, this.done.length - MAX_PENDING);
  }

  /**
   * Everything marked since the last call. Trails still being drawn are cut at the wheel's position, and carry on
   * from there with the next call, so the pieces join up.
   */
  take(): Trail[] {
    const out = this.done;
    this.done = [];
    for (const t of this.open.values()) {
      if (t.segments === 0) continue;
      out.push(toTrail(t.pts, t.sum / t.segments));
      t.pts = [t.pts[t.pts.length - 2]!, t.pts[t.pts.length - 1]!];
      t.sum = 0;
      t.segments = 0;
    }
    return out;
  }

  clear(): void {
    this.open.clear();
    this.done = [];
  }
}

function toTrail(pts: number[], alpha: number): Trail {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i]!;
    const y = pts[i + 1]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { pts, alpha, x0, y0, x1, y1 };
}

/** Marks are drawn in a few levels of darkness, one stroke each, rather than a stroke for every trail. */
const LEVELS = 6;
const STEP = 0.08;
/** Marks no longer fade away, so they are a little lighter than the ones that used to start out dark and fade. */
const DARKNESS = 0.85;
const STYLES = Array.from({ length: LEVELS }, (_, b) => `rgba(10,10,12,${((b + 0.5) * STEP).toFixed(3)})`);
export const MARK_WIDTH = 3.2;

/** Paints trails into a context whose transform maps world units; used for each tile the trails touch. */
export function paintTrails(ctx: CanvasRenderingContext2D, trails: readonly Trail[]): void {
  const paths: (Path2D | undefined)[] = new Array<Path2D | undefined>(LEVELS);
  for (const t of trails) {
    const level = Math.min(LEVELS - 1, Math.floor((t.alpha * DARKNESS) / STEP));
    const path = paths[level] ?? (paths[level] = new Path2D());
    path.moveTo(t.pts[0]!, t.pts[1]!);
    for (let i = 2; i < t.pts.length; i += 2) path.lineTo(t.pts[i]!, t.pts[i + 1]!);
  }
  // Pieces laid end to end must not overlap, or each joint would show as a darker dot.
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'bevel';
  ctx.lineWidth = MARK_WIDTH;
  for (let b = 0; b < LEVELS; b++) {
    const path = paths[b];
    if (!path) continue;
    ctx.strokeStyle = STYLES[b]!;
    ctx.stroke(path);
  }
}
