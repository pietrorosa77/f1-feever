import { TrackPoint, type Track } from '../game/track';

/** The painted detail of the road (lines, kerbs, barriers) is this much bigger than for the small cars it was made for. */
export const DETAIL = 1.7;
/** Width of the barrier line that runs along both sides of the track. */
export const BARRIER_WIDTH = Math.round(14 * DETAIL);
/**
 * The track is sampled every 20 units or so, far finer than the eye can tell on a line a few pixels wide, and what a
 * tile costs to paint follows the number of corners in its lines (every vertex of a stroke is tessellated). So the
 * lines are drawn through a thinned-out set of the samples, chosen so that none of the lines strays further than this
 * (in world units, a few tenths of a pixel) from where the samples put it.
 */
export const TOLERANCE = 0.3;
/** Most samples one painted segment may skip over. */
const MAX_SKIP = 8;
/** Chunks of the painted track: about this long (along the centreline), and never with more vertices than this. */
const CHUNK_LENGTH = 300;
const CHUNK_VERTICES = 12;
/**
 * How far from the barrier's centreline anything painted for it can reach: half the widest stroke (a snow barrier is
 * 20 wide), the drop shadow and a little to spare. A chunk's box is grown by `REACH`, and the box of a single segment by
 * `SEGMENT_REACH`, so a chunk or a segment is never skipped when some pixel of it is on a tile.
 */
const REACH = Math.ceil(24 * DETAIL);
const SEGMENT_REACH = Math.ceil(22 * DETAIL);
/** The painted curb is a line this wide. */
const CURB_REACH = 8 * DETAIL;
const CURB_THRESHOLD = 1 / 650;
/** The start grid has this many cars. */
const GRID_CARS = 22;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * A stretch of the painted track: the vertices from `a` to `b` (inclusive), where vertex `count` is vertex 0 again at the
 * end of the loop. A run never crosses the end of the loop: it is cut there.
 */
export interface Run {
  a: number;
  b: number;
}

/** A curb along the inside of a bend, drawn through these samples of the track. */
export interface CurbRun {
  side: 1 | -1;
  stations: Int32Array;
  box: Box;
}

export const overlaps = (p: Box, q: Box): boolean => p.x1 >= q.x0 && p.x0 <= q.x1 && p.y1 >= q.y0 && p.y0 <= q.y1;

const emptyBox = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

function pad(box: Box, by: number): Box {
  return { x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by };
}

/**
 * Where the painted parts of a track are. Painting the whole track for every tile of the cache is what made building a
 * tile slow (every kerb, barrier and dash of fifteen kilometres of road, clipped to a few hundred metres), so a tile is
 * painted from the few runs of the track that reach it, through as few vertices as the eye can tell from all of them.
 */
export class TrackGeometry {
  /** The sample of the track each painted vertex stands on; the last entry is the sample count (the loop closing on vertex 0). */
  readonly stations: Int32Array;
  /** How many vertices the loop is painted through. */
  readonly count: number;
  /** The area each chunk of the painted track can touch with paint, in order along the track. */
  readonly chunks: Box[] = [];
  /** The vertex each chunk starts at, and `count` at the end. */
  readonly chunkStart: number[] = [];
  readonly curbs: CurbRun[] = [];
  /** The start line and the grid behind it. */
  readonly start: Box;
  /** Length of the painted centreline and of each barrier line from vertex 0 to vertex v, where their dashes are counted from. */
  readonly centerLength: Float64Array;
  readonly barrierLeft: Float64Array;
  readonly barrierRight: Float64Array;

  constructor(private readonly track: Track) {
    const n = track.n;
    this.stations = this.thin();
    this.count = this.stations.length - 1;
    this.centerLength = this.measure(0, () => 0);
    this.barrierLeft = this.measure(1, (i) => this.barrierDistance(i, 1));
    this.barrierRight = this.measure(-1, (i) => this.barrierDistance(i, -1));

    // Chunks of vertices about a tile long. The vertex that ends one chunk also starts the next.
    const starts = [0];
    let length = 0;
    for (let v = 1; v < this.count; v++) {
      length += this.centerLength[v]! - this.centerLength[v - 1]!;
      if (length >= CHUNK_LENGTH || v - starts[starts.length - 1]! >= CHUNK_VERTICES) {
        starts.push(v);
        length = 0;
      }
    }
    starts.push(this.count);
    for (let k = 0; k + 1 < starts.length; k++) {
      const box = emptyBox();
      for (let v = starts[k]!; v <= starts[k + 1]!; v++) this.growVertex(box, v);
      this.chunks.push(pad(box, REACH));
    }
    this.chunkStart = starts;

    const kept = new Uint8Array(n);
    for (let v = 0; v < this.count; v++) kept[this.stations[v]!] = 1;
    for (const side of [1, -1] as const) {
      let begin = -1;
      for (let i = 0; i <= n; i++) {
        // Positive curvature turns right, so the inside edge is on the right (side -1).
        const inside = i < n && (side === -1 ? track.kappa[i]! > CURB_THRESHOLD : track.kappa[i]! < -CURB_THRESHOLD);
        if (inside) {
          if (begin < 0) begin = i;
          continue;
        }
        if (begin >= 0 && i - 1 > begin) this.addCurb(side, begin, i - 1, kept);
        begin = -1;
      }
    }

    const p = new TrackPoint();
    track.pointAt(0, p);
    const startBox: Box = { x0: p.x - p.hw, y0: p.y - p.hw, x1: p.x + p.hw, y1: p.y + p.hw };
    for (let k = 0; k < GRID_CARS; k++) {
      const g = track.gridSlot(k);
      startBox.x0 = Math.min(startBox.x0, g.x);
      startBox.y0 = Math.min(startBox.y0, g.y);
      startBox.x1 = Math.max(startBox.x1, g.x);
      startBox.y1 = Math.max(startBox.y1, g.y);
    }
    this.start = pad(startBox, 110);
  }

  /** Distance from the centreline to the middle of the barrier line at sample i, on the left (1) or the right (-1). */
  barrierDistance(i: number, side: 1 | -1): number {
    const t = this.track;
    const j = i % t.n;
    return t.hw[j]! + (side === 1 ? t.shL[j]! : t.shR[j]!) + BARRIER_WIDTH / 2;
  }

  /** Distance from the centreline to the middle of the curb line. */
  curbDistance(i: number): number {
    return this.track.hw[i % this.track.n]! - 6 * DETAIL;
  }

  /** The point at distance `d` to the left of the centreline at sample i (the right side for a negative `d`). */
  pointX(i: number, d: number): number {
    const j = i % this.track.n;
    return this.track.x[j]! + this.track.nx[j]! * d;
  }

  pointY(i: number, d: number): number {
    const j = i % this.track.n;
    return this.track.y[j]! + this.track.ny[j]! * d;
  }

  /**
   * The runs of the track that reach `rect`, appended to `out` (which is emptied first). They start and end where the
   * track comes into reach of the rectangle and leaves it, not where the chunks of the track happen to end.
   */
  runsIn(rect: Box, out: Run[] = []): Run[] {
    out.length = 0;
    let open = -1;
    const add = (a: number, b: number): void => {
      let first = -1;
      let last = -1;
      for (let v = a; v < b; v++) {
        if (!this.segmentReaches(v, rect)) continue;
        if (first < 0) first = v;
        last = v;
      }
      if (first >= 0) out.push({ a: first, b: last + 1 });
    };
    for (let k = 0; k < this.chunks.length; k++) {
      if (overlaps(this.chunks[k]!, rect)) {
        if (open < 0) open = k;
      } else if (open >= 0) {
        add(this.chunkStart[open]!, this.chunkStart[k]!);
        open = -1;
      }
    }
    if (open >= 0) add(this.chunkStart[open]!, this.count);
    return out;
  }

  /** Whether any paint of the segment from vertex v to the next can reach `rect`. */
  private segmentReaches(v: number, rect: Box): boolean {
    const a = this.stations[v]!;
    const b = this.stations[v + 1]!;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const side of [0, 1, -1] as const) {
      for (const i of [a, b]) {
        const d = side === 0 ? 0 : side * this.barrierDistance(i, side);
        const x = this.pointX(i, d);
        const y = this.pointY(i, d);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    return x1 + SEGMENT_REACH >= rect.x0 && x0 - SEGMENT_REACH <= rect.x1 && y1 + SEGMENT_REACH >= rect.y0 && y0 - SEGMENT_REACH <= rect.y1;
  }

  curbsIn(rect: Box, out: CurbRun[] = []): CurbRun[] {
    out.length = 0;
    for (const c of this.curbs) if (overlaps(c.box, rect)) out.push(c);
    return out;
  }

  /**
   * The samples to paint the lines through: every sample that a straight line from the last one painted would stray
   * too far from, for the centre, the road edges, the shoulder edges and the barrier lines on both sides.
   */
  private thin(): Int32Array {
    const t = this.track;
    const n = t.n;
    // Each line as its distance from the centreline: left of it is positive.
    const lines: ((i: number) => number)[] = [
      () => 0,
      (i) => t.hw[i]!,
      (i) => -t.hw[i]!,
      (i) => t.hw[i]! + t.shL[i]!,
      (i) => -(t.hw[i]! + t.shR[i]!),
      (i) => this.barrierDistance(i, 1),
      (i) => -this.barrierDistance(i, -1),
    ];
    const within = (a: number, b: number): boolean => {
      for (const dist of lines) {
        const da = dist(a % n);
        const db = dist(b % n);
        const ax = this.pointX(a, da);
        const ay = this.pointY(a, da);
        const dx = this.pointX(b, db) - ax;
        const dy = this.pointY(b, db) - ay;
        const len2 = dx * dx + dy * dy || 1e-9;
        for (let i = a + 1; i < b; i++) {
          const di = dist(i % n);
          const ex = this.pointX(i, di) - ax;
          const ey = this.pointY(i, di) - ay;
          // How far the sample is from the straight line the painted segment would follow.
          const along = Math.min(1, Math.max(0, (ex * dx + ey * dy) / len2));
          if (Math.hypot(ex - dx * along, ey - dy * along) > TOLERANCE) return false;
        }
      }
      return true;
    };
    const kept: number[] = [0];
    let a = 0;
    while (a < n) {
      let best = a + 1;
      for (let b = a + 2; b <= Math.min(n, a + MAX_SKIP); b++) {
        if (!within(a, b)) break;
        best = b;
      }
      kept.push(best);
      a = best;
    }
    return Int32Array.from(kept);
  }

  private addCurb(side: 1 | -1, a: number, b: number, kept: Uint8Array): void {
    const stations: number[] = [];
    const box = emptyBox();
    for (let i = a; i <= b; i++) {
      if (i !== a && i !== b && !kept[i]) continue;
      stations.push(i);
      const d = this.curbDistance(i) * side;
      const x = this.pointX(i, d);
      const y = this.pointY(i, d);
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y);
    }
    this.curbs.push({ side, stations: Int32Array.from(stations), box: pad(box, CURB_REACH) });
  }

  /** Grows `box` over the centre and the barrier lines at vertex v. */
  private growVertex(box: Box, v: number): void {
    const i = this.stations[v]!;
    const near = [0, this.barrierDistance(i, 1), -this.barrierDistance(i, -1)];
    for (const d of near) {
      const x = this.pointX(i, d);
      const y = this.pointY(i, d);
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y;
      if (y > box.y1) box.y1 = y;
    }
  }

  /** Length of the painted line at distance `dist(i)` to the left (sign 1) or right (-1) of the centreline, up to each vertex. */
  private measure(sign: 0 | 1 | -1, dist: (i: number) => number): Float64Array {
    const len = new Float64Array(this.count + 1);
    const at = (v: number): [number, number] => {
      const i = this.stations[v]!;
      const d = sign * dist(i);
      return [this.pointX(i, d), this.pointY(i, d)];
    };
    let [px, py] = at(0);
    for (let v = 1; v <= this.count; v++) {
      const [x, y] = at(v);
      len[v] = len[v - 1]! + Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    return len;
  }
}
