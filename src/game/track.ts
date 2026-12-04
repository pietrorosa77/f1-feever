import { clamp } from '../core/math';
import { CAR_MODEL, type SceneryKind, type ThemeId, type TrackWidth } from './data';

export interface SceneryItem {
  x: number;
  y: number;
  kind: SceneryKind;
  rot: number;
  scale: number;
  variant: number;
}

/**
 * The pit lane, on the start straight: a lane along the edge of the road with a box for each team and, behind the boxes, two garage
 * bays for each team. Distances along the lap are measured from the start line, so the lane's entry is a negative number (before the
 * line) and its exit a positive one.
 */
export interface PitLane {
  /** 1 when the lane is on the left of the way the cars go (positive lateral), -1 when it is on the right. */
  side: 1 | -1;
  /** Where the lane leaves the road (negative: before the line) and where it is back on it (positive). */
  entry: number;
  exit: number;
  /** How far from the road's edge the middle of the fast lane is, and how wide it is: it is where the cars drive. */
  laneOffset: number;
  laneWidth: number;
  /** The same for the working lane beside it, where the box of each team is and a car stops to be serviced. */
  boxOffset: number;
  workWidth: number;
  /** The garage bays behind it, where a car waits nose to the lane: the middle of a bay, and its width and depth. */
  bayOffset: number;
  bayWidth: number;
  bayDepth: number;
  /** How deep the garages behind the barrier are (nought when the road beside the straight leaves no room for them). */
  garage: number;
  /** The distance from the line (positive or negative) at which the box of each team is, in the order of the teams. */
  boxes: number[];
  /** The same for the bays: two for each team, in the order of the teams, the first driver's before the second's. */
  bays: number[];
}

/** The distance of a bay along the lane for the first (-1) or the second (1) driver of a team. */
export const bayStation = (pit: PitLane, team: number, second: 1 | -1): number => pit.bays[team * 2 + (second === 1 ? 1 : 0)]!;

/** Where the circuit crosses itself: the road at `over` goes over the road at `under` (both arc lengths), `half` either way. */
export interface Bridge {
  over: number;
  under: number;
  half: number;
}

export class TrackLocation {
  seg = 0;
  t = 0;
  /** Arc length along the centerline, in [0, length). */
  s = 0;
  /** Signed distance from the centerline; positive is to the left of the travel direction. */
  lateral = 0;
  dist = 0;
  /** Road half width here. */
  hw = 0;
  /** Distance from the centerline to the barrier on this side. */
  barrier = 0;
  /** Closest point on the centerline. */
  cx = 0;
  cy = 0;
}

export class TrackPoint {
  x = 0;
  y = 0;
  angle = 0;
  /** Left normal. */
  nx = 0;
  ny = 0;
  hw = 0;
  shL = 0;
  shR = 0;
  kappa = 0;
  seg = 0;
}

export interface TrackArrays {
  x: Float64Array;
  y: Float64Array;
  hw: Float64Array;
  shL: Float64Array;
  shR: Float64Array;
  kappa: Float64Array;
}

const LOCATE_BACK = 10;
const LOCATE_FWD = 18;
/** The grid: the first row is this far behind the line, the rows are this far apart, and the second column is this far behind the first. */
const GRID_FIRST = CAR_MODEL.length * 0.75;
const GRID_ROW = CAR_MODEL.length * 1.2;
const GRID_STAGGER = CAR_MODEL.length * 0.6;

export class Track {
  readonly n: number;
  readonly length: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Unit direction of segment i (sample i to i+1). */
  readonly sdx: Float64Array;
  readonly sdy: Float64Array;
  readonly segLen: Float64Array;
  /** Cumulative arc length, n + 1 entries. */
  readonly s: Float64Array;
  /** Smooth left normal at each sample. */
  readonly nx: Float64Array;
  readonly ny: Float64Array;
  readonly hw: Float64Array;
  readonly shL: Float64Array;
  readonly shR: Float64Array;
  /** Signed curvature; positive turns right (clockwise on screen). */
  readonly kappa: Float64Array;
  readonly bounds: { minX: number; minY: number; maxX: number; maxY: number };
  scenery: SceneryItem[] = [];
  pit: PitLane | null = null;
  bridge: Bridge | null = null;

  private readonly gridCell = 256;
  private readonly grid = new Map<number, number[]>();

  constructor(
    readonly seed: number,
    readonly theme: ThemeId,
    readonly name: string,
    arrays: TrackArrays,
    /** How wide the road was made (see `TRACK_WIDTHS`); it is part of the track's code, so that the same code brings back the same road. */
    readonly width: TrackWidth = 'normal',
  ) {
    const n = arrays.x.length;
    this.n = n;
    this.x = arrays.x;
    this.y = arrays.y;
    this.hw = arrays.hw;
    this.shL = arrays.shL;
    this.shR = arrays.shR;
    this.kappa = arrays.kappa;
    this.sdx = new Float64Array(n);
    this.sdy = new Float64Array(n);
    this.segLen = new Float64Array(n);
    this.s = new Float64Array(n + 1);
    this.nx = new Float64Array(n);
    this.ny = new Float64Array(n);

    let total = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = this.x[j]! - this.x[i]!;
      const dy = this.y[j]! - this.y[i]!;
      const len = Math.hypot(dx, dy) || 1e-6;
      this.segLen[i] = len;
      this.sdx[i] = dx / len;
      this.sdy[i] = dy / len;
      this.s[i] = total;
      total += len;
    }
    this.s[n] = total;
    this.length = total;

    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n;
      let tx = this.sdx[p]! + this.sdx[i]!;
      let ty = this.sdy[p]! + this.sdy[i]!;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      this.nx[i] = ty;
      this.ny[i] = -tx;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const reach = this.hw[i]! + Math.max(this.shL[i]!, this.shR[i]!);
      minX = Math.min(minX, this.x[i]! - reach);
      maxX = Math.max(maxX, this.x[i]! + reach);
      minY = Math.min(minY, this.y[i]! - reach);
      maxY = Math.max(maxY, this.y[i]! + reach);
    }
    this.bounds = { minX, minY, maxX, maxY };

    for (let i = 0; i < n; i++) {
      const key = this.cellKey(Math.floor(this.x[i]! / this.gridCell), Math.floor(this.y[i]! / this.gridCell));
      const bucket = this.grid.get(key);
      if (bucket) bucket.push(i);
      else this.grid.set(key, [i]);
    }
  }

  private cellKey(cx: number, cy: number): number {
    return (cx + 512) * 1024 + (cy + 512);
  }

  /**
   * Nearest centerline point, searching a window around `hint` (or everywhere when hint < 0). When the window finds nothing
   * within 700 units it looks everywhere, unless `local` says the car can only be somewhere near the hint (a car in the
   * air that flew far off a bend must not be taken for one on another stretch of the track).
   */
  locate(px: number, py: number, hint: number, out: TrackLocation, local = false): TrackLocation {
    const n = this.n;
    if (hint < 0 || hint >= n) {
      this.search(px, py, 0, n, out);
    } else {
      const from = (((hint - LOCATE_BACK) % n) + n) % n;
      this.search(px, py, from, LOCATE_BACK + LOCATE_FWD + 1, out);
      if (!local && out.dist > 700) this.search(px, py, 0, n, out);
    }
    return out;
  }

  private search(px: number, py: number, from: number, count: number, out: TrackLocation): void {
    const n = this.n;
    const X = this.x;
    const Y = this.y;
    const DX = this.sdx;
    const DY = this.sdy;
    const LEN = this.segLen;
    let bestD2 = Infinity;
    let bestI = from;
    let bestT = 0;
    let i = from;
    for (let k = 0; k < count; k++) {
      const ax = X[i]!;
      const ay = Y[i]!;
      const len = LEN[i]!;
      let d = ((px - ax) * DX[i]! + (py - ay) * DY[i]!);
      if (d < 0) d = 0;
      else if (d > len) d = len;
      const qx = ax + DX[i]! * d - px;
      const qy = ay + DY[i]! * d - py;
      const d2 = qx * qx + qy * qy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestI = i;
        bestT = d / len;
      }
      i++;
      if (i === n) i = 0;
    }

    const a = bestI;
    const b = a + 1 === n ? 0 : a + 1;
    const t = bestT;
    const cx = X[a]! + DX[a]! * LEN[a]! * t;
    const cy = Y[a]! + DY[a]! * LEN[a]! * t;
    const dist = Math.sqrt(bestD2);
    let lnx = this.nx[a]! * (1 - t) + this.nx[b]! * t;
    let lny = this.ny[a]! * (1 - t) + this.ny[b]! * t;
    const ll = Math.hypot(lnx, lny) || 1;
    lnx /= ll;
    lny /= ll;
    const left = (px - cx) * lnx + (py - cy) * lny >= 0;
    const hw = this.hw[a]! * (1 - t) + this.hw[b]! * t;
    const shArr = left ? this.shL : this.shR;
    const sh = shArr[a]! * (1 - t) + shArr[b]! * t;

    out.seg = a;
    out.t = t;
    out.s = this.s[a]! + t * LEN[a]!;
    out.lateral = left ? dist : -dist;
    out.dist = dist;
    out.hw = hw;
    out.barrier = hw + sh;
    out.cx = cx;
    out.cy = cy;
  }

  /** Point on the centerline at arc length s (wraps around the lap). */
  pointAt(s: number, out: TrackPoint): TrackPoint {
    const L = this.length;
    s = ((s % L) + L) % L;
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.s[mid]! <= s) lo = mid;
      else hi = mid - 1;
    }
    const i = lo;
    const j = i + 1 === this.n ? 0 : i + 1;
    const along = s - this.s[i]!;
    const t = along / this.segLen[i]!;
    out.x = this.x[i]! + this.sdx[i]! * along;
    out.y = this.y[i]! + this.sdy[i]! * along;
    out.angle = Math.atan2(this.sdy[i]!, this.sdx[i]!);
    let nx = this.nx[i]! * (1 - t) + this.nx[j]! * t;
    let ny = this.ny[i]! * (1 - t) + this.ny[j]! * t;
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    out.nx = nx;
    out.ny = ny;
    out.hw = this.hw[i]! * (1 - t) + this.hw[j]! * t;
    out.shL = this.shL[i]! * (1 - t) + this.shL[j]! * t;
    out.shR = this.shR[i]! * (1 - t) + this.shR[j]! * t;
    out.kappa = this.kappa[i]! * (1 - t) + this.kappa[j]! * t;
    out.seg = i;
    return out;
  }

  /** Starting grid slot k (0 = pole position), two columns staggered behind the line, a car and a half of road between the rows. */
  gridSlot(k: number): { x: number; y: number; angle: number; s: number } {
    const row = k >> 1;
    const col = k & 1;
    const back = GRID_FIRST + row * GRID_ROW + (col === 1 ? GRID_STAGGER : 0);
    const p = this.pointAt(this.length - back, new TrackPoint());
    const lateral = (col === 0 ? 1 : -1) * p.hw * 0.36;
    return {
      x: p.x + p.nx * lateral,
      y: p.y + p.ny * lateral,
      angle: p.angle,
      s: ((this.length - back) % this.length + this.length) % this.length,
    };
  }

  /** Distance from (x, y) to the nearest barrier line (negative inside the fenced area). */
  clearance(x: number, y: number): number {
    const cx = Math.floor(x / this.gridCell);
    const cy = Math.floor(y / this.gridCell);
    let best = Infinity;
    for (let gx = cx - 2; gx <= cx + 2; gx++) {
      for (let gy = cy - 2; gy <= cy + 2; gy++) {
        const bucket = this.grid.get(this.cellKey(gx, gy));
        if (!bucket) continue;
        for (const i of bucket) {
          const reach = this.hw[i]! + Math.max(this.shL[i]!, this.shR[i]!);
          const d = Math.hypot(x - this.x[i]!, y - this.y[i]!) - reach;
          if (d < best) best = d;
        }
      }
    }
    return best === Infinity ? 1e9 : best;
  }

  /** Circular distance between two arc-length positions. */
  arcDistance(a: number, b: number): number {
    const d = Math.abs(a - b);
    return Math.min(d, this.length - d);
  }

  /** Wrap an arc-length delta into (-L/2, L/2]. */
  wrapDelta(d: number): number {
    const L = this.length;
    d = ((d % L) + L) % L;
    return d > L / 2 ? d - L : d;
  }

  clampLateral(lateral: number, hw: number, margin: number): number {
    return clamp(lateral, -(hw - margin), hw - margin);
  }
}
