import { THEMES, type Theme } from '../game/data';
import { Track, TrackPoint, type SceneryItem } from '../game/track';
import { shade } from './color';
import { getSceneryArt } from './scenery';
import { paintTrails, type Trail } from './skidMarks';
import { makeNoiseTile, rgba } from './sprites';
import { TileCache, type TileRequest } from './tileCache';
import { BARRIER_WIDTH, TrackGeometry, overlaps, type Box, type CurbRun, type Run } from './trackGeometry';
import { TEAMS } from '../game/roster';

export interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const CELL = 320;
/** Sizes of the minimap outline kept as images: solo, split screen and the spare cell need one each. */
const MAX_MINIMAPS = 6;
const ROTATES = new Set(['building', 'flowers', 'stand']);
const TALL = new Set(['tree', 'palm', 'building']);
/** The centre line is dashed 34 long with a gap of 40. */
const CENTER_DASH = [34, 40];

/** A theme under the rain: the same place, darker and duller, as a wet road and wet grass are. */
function wetTheme(t: Theme): Theme {
  const dark = (c: string, k: number): string => shade(c, -k);
  return {
    ...t,
    ground: dark(t.ground, 0.2),
    groundSpecks: t.groundSpecks.map((c) => dark(c, 0.2)),
    shoulder: dark(t.shoulder, 0.2),
    shoulderSpecks: t.shoulderSpecks.map((c) => dark(c, 0.2)),
    road: dark(t.road, 0.3),
    roadSpecks: t.roadSpecks.map((c) => dark(c, 0.28)),
  };
}

export class TrackView {
  readonly track: Track;
  readonly theme: Theme;

  /** Whole centerline, used by the minimap. */
  readonly outline: Path2D;

  private readonly geometry: TrackGeometry;
  private patterns: { ground: CanvasPattern; shoulder: CanvasPattern; road: CanvasPattern } | null = null;
  private readonly cells = new Map<number, SceneryItem[]>();
  private readonly startPoint = new TrackPoint();
  private readonly tileCache: TileCache;
  private readonly minimaps = new Map<string, HTMLCanvasElement>();
  private readonly runBuffer: Run[] = [];
  private readonly curbBuffer: CurbRun[] = [];
  private readonly scratch = new TrackPoint();
  /** The area the pit lane and the garages cover, to leave them out of a tile they do not reach. */
  private readonly pitArea: Box | null;
  private readonly bridgeArea: Box | null;

  /** `atlases`: how many tile canvases the cache may use. Several viewports drawing at once need more of them. */
  constructor(track: Track, wet = false, atlases = 2) {
    this.track = track;
    this.theme = wet ? wetTheme(THEMES[track.theme]) : THEMES[track.theme];
    this.tileCache = new TileCache((ctx, view, ppu) => this.draw(ctx, view, ppu), atlases);
    this.geometry = new TrackGeometry(track);
    const n = track.n;

    this.outline = new Path2D();
    for (let i = 0; i < n; i++) {
      if (i === 0) this.outline.moveTo(track.x[i]!, track.y[i]!);
      else this.outline.lineTo(track.x[i]!, track.y[i]!);
    }
    this.outline.closePath();

    for (const item of track.scenery) {
      const key = Math.floor(item.x / CELL) * 4096 + Math.floor(item.y / CELL);
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(item);
      else this.cells.set(key, [item]);
    }
    track.pointAt(0, this.startPoint);
    this.pitArea = track.pit ? this.areaOf(track.pit.entry - 60, track.pit.exit + 60, 330) : null;
    this.bridgeArea = track.bridge ? this.areaOf(track.bridge.over - track.bridge.half, track.bridge.over + track.bridge.half, 120) : null;
  }

  /** The box around the road from distance `a` to `b` (either may be negative: before the start line), grown by `pad`. */
  private areaOf(a: number, b: number, pad: number): Box {
    const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const p = new TrackPoint();
    for (let s = a; s <= b; s += 40) {
      this.track.pointAt(s, p);
      box.x0 = Math.min(box.x0, p.x - pad - p.hw);
      box.x1 = Math.max(box.x1, p.x + pad + p.hw);
      box.y0 = Math.min(box.y0, p.y - pad - p.hw);
      box.y1 = Math.max(box.y1, p.y + pad + p.hw);
    }
    return box;
  }

  private ensurePatterns(ctx: CanvasRenderingContext2D): { ground: CanvasPattern; shoulder: CanvasPattern; road: CanvasPattern } {
    if (!this.patterns) {
      const t = this.theme;
      const seed = this.track.seed;
      const make = (base: string, specks: string[], salt: number, count: number): CanvasPattern =>
        ctx.createPattern(makeNoiseTile(base, specks, seed + salt, 256, count), 'repeat')!;
      this.patterns = {
        ground: make(t.ground, t.groundSpecks, 1, 1500),
        shoulder: make(t.shoulder, t.shoulderSpecks, 2, 1200),
        road: make(t.road, t.roadSpecks, 3, 1800),
      };
    }
    return this.patterns;
  }

  /**
   * Static layers taken from the tile cache, which is far cheaper than repainting the vector track each frame.
   * When several viewports draw in a frame, pass `newFrame = false` for all but the first.
   */
  drawCached(ctx: CanvasRenderingContext2D, view: ViewRect, scale: number, req: TileRequest, newFrame = true): void {
    if (!this.tileCache.draw(ctx, view, req, newFrame)) this.draw(ctx, view, scale);
  }

  /** Prints tyre marks into the cached ground, where they cost nothing more. Tiles that are not cached have none. */
  stampSkids(trails: readonly Trail[]): void {
    this.tileCache.stamp(trails, paintTrails);
  }

  /**
   * The outline of the track as the minimap shows it, as an image of the given size to draw instead of stroking
   * thousands of points again in every view on every frame. `dx`, `dy` and `scale` place the track in the image;
   * `pen` scales the width of the line. Null when there is nowhere to paint it (the HUD then strokes the outline itself).
   */
  minimapArt(width: number, height: number, dx: number, dy: number, scale: number, pen: number): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const key = [width, height, dx, dy, scale, pen].map((v) => v.toFixed(3)).join(',');
    let art = this.minimaps.get(key);
    if (!art) {
      art = document.createElement('canvas');
      art.width = Math.max(1, Math.ceil(width));
      art.height = Math.max(1, Math.ceil(height));
      const g = art.getContext('2d');
      if (!g) return null;
      g.translate(dx, dy);
      g.scale(scale, scale);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.lineWidth = (11 * pen) / scale;
      g.stroke(this.outline);
      g.strokeStyle = '#c9ced8';
      g.lineWidth = (6.5 * pen) / scale;
      g.stroke(this.outline);
      this.minimaps.set(key, art);
      // Only a handful of sizes are ever in use (solo, split screen, the spare cell); older ones are let go.
      if (this.minimaps.size > MAX_MINIMAPS) {
        const oldest = this.minimaps.keys().next().value as string;
        const gone = this.minimaps.get(oldest)!;
        gone.width = 0;
        gone.height = 0;
        this.minimaps.delete(oldest);
      }
    }
    return art;
  }

  dispose(): void {
    this.tileCache.dispose();
    for (const art of this.minimaps.values()) {
      art.width = 0;
      art.height = 0;
    }
    this.minimaps.clear();
  }

  /**
   * Paints the static layers directly (ground, road, kerbs, barriers, flat scenery) of the part of the world in `view`.
   * Used to build tiles. Only the runs of the track that reach the view are painted: the cost follows what is on the
   * tile, not the length of the track.
   */
  draw(ctx: CanvasRenderingContext2D, view: ViewRect, scale: number): void {
    const t = this.theme;
    const g = this.geometry;
    const pat = this.ensurePatterns(ctx);
    const px = 1 / scale;

    ctx.fillStyle = pat.ground;
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
    this.drawGroundScenery(ctx, view, 'flat');

    const runs = g.runsIn(view, this.runBuffer);
    if (runs.length) {
      const track = this.track;
      const hw = (i: number): number => track.hw[i % track.n]!;
      const edge = (i: number): number => hw(i) - 5;
      ctx.fillStyle = pat.shoulder;
      ctx.fill(this.ribbon(runs, (i) => hw(i) + track.shL[i % track.n]!, (i) => hw(i) + track.shR[i % track.n]!), 'evenodd');
      ctx.fillStyle = pat.road;
      ctx.fill(this.ribbon(runs, hw, hw), 'evenodd');
      if (this.pitArea && overlaps(this.pitArea, view)) this.drawPitLane(ctx);

      const edgeL = this.joined(runs.map((r) => this.line(r, edge, 1)));
      const edgeR = this.joined(runs.map((r) => this.line(r, edge, -1)));
      ctx.lineJoin = 'round';
      ctx.lineCap = 'butt';
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 12;
      ctx.stroke(edgeL);
      ctx.stroke(edgeR);

      this.drawCurbs(ctx, view);

      ctx.strokeStyle = rgba(t.edgeLine.startsWith('#') ? t.edgeLine : '#ffffff', 0.85);
      ctx.lineWidth = Math.max(4, 2.2 * px);
      ctx.stroke(edgeL);
      ctx.stroke(edgeR);

      ctx.strokeStyle = rgba(t.centerLine, 0.75);
      ctx.lineWidth = 4;
      ctx.setLineDash(CENTER_DASH);
      // Each run counts its dashes from where it would be in the whole loop, so they line up from tile to tile.
      const period = CENTER_DASH[0]! + CENTER_DASH[1]!;
      for (const r of runs) {
        ctx.lineDashOffset = g.centerLength[r.a]! % period;
        ctx.stroke(this.line(r, () => 0, 1));
      }
      ctx.lineDashOffset = 0;
      ctx.setLineDash([]);
    }

    if (overlaps(g.start, view)) this.drawStart(ctx);
    if (runs.length) this.drawBarrier(ctx, runs);
    if (this.pitArea && overlaps(this.pitArea, view)) this.drawGarages(ctx);
  }

  /** The lane beside the start straight: asphalt that eases in from the road and out again, with a box marked for each team. */
  private drawPitLane(ctx: CanvasRenderingContext2D): void {
    const pit = this.track.pit!;
    const t = this.theme;
    const p = this.scratch;
    const step = 20;
    const lane = (u: number, side: number): number => {
      this.track.pointAt(u, p);
      const fade = Math.min(1, Math.max(0, Math.min((u - pit.entry) / 240, (pit.exit - u) / 240)));
      const e = fade * fade * (3 - 2 * fade);
      return pit.side * (p.hw + pit.laneOffset + side * e * (pit.laneWidth / 2));
    };
    const strip = new Path2D();
    const edgeA = new Path2D();
    const edgeB = new Path2D();
    const pts = (side: number, target: Path2D, move: boolean): void => {
      for (let u = pit.entry; u <= pit.exit; u += step) {
        const d = lane(u, side);
        const x = p.x + p.nx * d;
        const y = p.y + p.ny * d;
        if (u === pit.entry && move) target.moveTo(x, y);
        else target.lineTo(x, y);
      }
    };
    pts(-1, strip, true);
    for (let u = pit.exit; u >= pit.entry; u -= step) {
      const d = lane(u, 1);
      strip.lineTo(p.x + p.nx * d, p.y + p.ny * d);
    }
    strip.closePath();
    ctx.fillStyle = shade(t.road, 0.08);
    ctx.fill(strip);
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    pts(-1, edgeA, true);
    pts(1, edgeB, true);
    ctx.stroke(edgeA);
    ctx.setLineDash([16, 14]);
    ctx.strokeStyle = '#ffd23f';
    ctx.stroke(edgeB);
    ctx.setLineDash([]);
    // The boxes: a team's colour on the ground beside the lane, with a place for each of its two cars.
    TEAMS.forEach((team, i) => {
      const u = pit.boxes[i]!;
      this.track.pointAt(u, p);
      ctx.save();
      ctx.translate(p.x + p.nx * pit.side * (p.hw + pit.boxOffset), p.y + p.ny * pit.side * (p.hw + pit.boxOffset));
      ctx.rotate(p.angle);
      ctx.fillStyle = rgba(team.livery.primary, 0.5);
      ctx.fillRect(-42, -15, 84, 30);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-42, -15, 84, 30);
      ctx.beginPath();
      ctx.moveTo(0, -15);
      ctx.lineTo(0, 15);
      ctx.stroke();
      ctx.restore();
    });
  }

  /** The garages behind the pit wall: a long low building with a door in each team's colour, behind the barrier. */
  private drawGarages(ctx: CanvasRenderingContext2D): void {
    const pit = this.track.pit!;
    const p = this.scratch;
    const t = this.track;
    const a = pit.entry + 80;
    const b = pit.exit - 80;
    const edge = (u: number, depth: number): [number, number] => {
      t.pointAt(u, p);
      const reach = p.hw + (pit.side === 1 ? p.shL : p.shR) + BARRIER_WIDTH / 2 + 12 + depth;
      return [p.x + p.nx * pit.side * reach, p.y + p.ny * pit.side * reach];
    };
    const ribbon = (d0: number, d1: number): Path2D => {
      const path = new Path2D();
      for (let u = a; u <= b; u += 20) {
        const [x, y] = edge(u, d0);
        if (u === a) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      for (let u = b; u >= a; u -= 20) {
        const [x, y] = edge(u, d1);
        path.lineTo(x, y);
      }
      path.closePath();
      return path;
    };
    ctx.save();
    ctx.translate(7, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fill(ribbon(0, 96));
    ctx.restore();
    ctx.fillStyle = '#7f8792';
    ctx.fill(ribbon(0, 96));
    ctx.fillStyle = '#a7aeb8';
    ctx.fill(ribbon(14, 82));
    ctx.fillStyle = '#4b525c';
    ctx.fill(ribbon(0, 12));
    TEAMS.forEach((team, i) => {
      const u = pit.boxes[i]!;
      for (const side of [-1, 1]) {
        const c = edge(u + side * 27, 0);
        t.pointAt(u + side * 27, p);
        ctx.save();
        ctx.translate(c[0], c[1]);
        ctx.rotate(p.angle);
        ctx.fillStyle = team.livery.primary;
        ctx.fillRect(-23, pit.side === 1 ? -1 : -10, 46, 11);
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(-23, pit.side === 1 ? -1 : -10, 46, 2);
        ctx.restore();
      }
    });
  }

  /** The stretch of the road that goes over another one, drawn over the cars that pass beneath it. */
  drawBridge(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    const bridge = this.track.bridge;
    if (!bridge || !this.bridgeArea || !overlaps(this.bridgeArea, view)) return;
    const p = this.scratch;
    const from = bridge.over - bridge.half;
    const to = bridge.over + bridge.half;
    const ribbon = (d: number): Path2D => {
      const path = new Path2D();
      for (let s = from; s <= to; s += 20) {
        this.track.pointAt(s, p);
        const x = p.x + p.nx * (p.hw + d);
        const y = p.y + p.ny * (p.hw + d);
        if (s === from) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      for (let s = to; s >= from; s -= 20) {
        this.track.pointAt(s, p);
        path.lineTo(p.x - p.nx * (p.hw + d), p.y - p.ny * (p.hw + d));
      }
      path.closePath();
      return path;
    };
    ctx.save();
    ctx.translate(10, 16);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fill(ribbon(14));
    ctx.restore();
    ctx.fillStyle = '#cfd4dc';
    ctx.fill(ribbon(13));
    ctx.fillStyle = '#585e68';
    ctx.fill(ribbon(7));
    ctx.fillStyle = this.theme.road;
    ctx.fill(ribbon(0));
    // The deck is painted like the road, with its edge line and the rails.
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    for (const side of [1, -1]) {
      ctx.beginPath();
      for (let s = from; s <= to; s += 20) {
        this.track.pointAt(s, p);
        const x = p.x + p.nx * side * (p.hw - 5);
        const y = p.y + p.ny * side * (p.hw - 5);
        if (s === from) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  /** The kerbs along the inside of the bends that reach `view`: red and white stripes. */
  private drawCurbs(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    const g = this.geometry;
    const curbs = g.curbsIn(view, this.curbBuffer);
    if (!curbs.length) return;
    const path = new Path2D();
    for (const c of curbs) {
      c.stations.forEach((i, k) => {
        const d = g.curbDistance(i) * c.side;
        if (k === 0) path.moveTo(g.pointX(i, d), g.pointY(i, d));
        else path.lineTo(g.pointX(i, d), g.pointY(i, d));
      });
    }
    const t = this.theme;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.lineWidth = 11;
    ctx.strokeStyle = t.curbA;
    ctx.stroke(path);
    // The stripes start again at the start of every curb, as they always have.
    ctx.setLineDash([15, 15]);
    ctx.strokeStyle = t.curbB;
    ctx.stroke(path);
    ctx.setLineDash([]);
  }

  /**
   * A band along each run, between the lines `left` (on the left of the centreline) and `right` units away from it.
   * The distances are asked for by sample of the track.
   */
  private ribbon(runs: readonly Run[], left: (i: number) => number, right: (i: number) => number): Path2D {
    const g = this.geometry;
    const p = new Path2D();
    for (const { a, b } of runs) {
      for (let v = a; v <= b; v++) {
        const i = g.stations[v]!;
        const d = left(i);
        if (v === a) p.moveTo(g.pointX(i, d), g.pointY(i, d));
        else p.lineTo(g.pointX(i, d), g.pointY(i, d));
      }
      for (let v = b; v >= a; v--) {
        const i = g.stations[v]!;
        const d = -right(i);
        p.lineTo(g.pointX(i, d), g.pointY(i, d));
      }
      p.closePath();
    }
    return p;
  }

  /** The line along one run at distance `dist(i)` to the left (`sign` 1) or right (-1) of the centreline. */
  private line(run: Run, dist: (i: number) => number, sign: 1 | -1): Path2D {
    const g = this.geometry;
    const p = new Path2D();
    for (let v = run.a; v <= run.b; v++) {
      const i = g.stations[v]!;
      const d = dist(i) * sign;
      if (v === run.a) p.moveTo(g.pointX(i, d), g.pointY(i, d));
      else p.lineTo(g.pointX(i, d), g.pointY(i, d));
    }
    return p;
  }

  /** Several paths as one, so a translucent stroke of them never darkens where they overlap. */
  private joined(paths: Path2D[]): Path2D {
    const all = new Path2D();
    for (const p of paths) all.addPath(p);
    return all;
  }

  /** Tall scenery is drawn after the cars so tree tops can overlap the road edge. */
  drawTop(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    this.drawGroundScenery(ctx, view, 'tall');
  }

  private drawStart(ctx: CanvasRenderingContext2D): void {
    const p = this.startPoint;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    const rows = Math.max(8, Math.round((p.hw * 2) / 12));
    const cell = (p.hw * 2) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f4f4' : '#15151a';
        ctx.fillRect(-cell + c * cell, -p.hw + r * cell, cell, cell + 0.5);
      }
    }
    ctx.restore();

    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    for (let k = 0; k < 22; k++) {
      const g = this.track.gridSlot(k);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.beginPath();
      ctx.moveTo(-26, -16);
      ctx.lineTo(-26, 16);
      ctx.moveTo(-26, -16);
      ctx.lineTo(-18, -16);
      ctx.moveTo(-26, 16);
      ctx.lineTo(-18, 16);
      ctx.moveTo(26, -16);
      ctx.lineTo(26, -8);
      ctx.moveTo(26, 16);
      ctx.lineTo(26, 8);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBarrier(ctx: CanvasRenderingContext2D, runs: readonly Run[]): void {
    const t = this.theme;
    const g = this.geometry;
    const left = runs.map((r) => this.line(r, (i) => g.barrierDistance(i, 1), 1));
    const right = runs.map((r) => this.line(r, (i) => g.barrierDistance(i, -1), -1));
    const allLeft = this.joined(left);
    const allRight = this.joined(right);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';

    ctx.save();
    ctx.translate(4, 5);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = BARRIER_WIDTH;
    ctx.stroke(allLeft);
    ctx.stroke(allRight);
    ctx.restore();

    const both = (width: number, color: string, dash: number[] = []): void => {
      ctx.setLineDash(dash);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      if (!dash.length) {
        ctx.stroke(allLeft);
        ctx.stroke(allRight);
        return;
      }
      // Every run counts its dashes from where it would be in the whole barrier, so they line up from tile to tile.
      const period = dash.reduce((sum, d) => sum + d, 0);
      runs.forEach((r, k) => {
        ctx.lineDashOffset = g.barrierLeft[r.a]! % period;
        ctx.stroke(left[k]!);
        ctx.lineDashOffset = g.barrierRight[r.a]! % period;
        ctx.stroke(right[k]!);
      });
      ctx.lineDashOffset = 0;
    };

    switch (t.barrier) {
      case 'tires':
        both(BARRIER_WIDTH, '#17171b');
        both(10, '#383840', [9, 5]);
        both(3, t.barrierColors[1], [14, 22]);
        break;
      case 'concrete':
        both(BARRIER_WIDTH, t.barrierColors[0]);
        both(BARRIER_WIDTH, t.barrierColors[1], [26, 26]);
        both(3, 'rgba(255,255,255,0.45)');
        break;
      case 'fence':
        both(5, t.barrierColors[0]);
        both(13, '#46301a', [4, 30]);
        both(2, t.barrierColors[1]);
        break;
      case 'snow':
        both(BARRIER_WIDTH + 6, t.barrierColors[1]);
        both(BARRIER_WIDTH + 2, t.barrierColors[0]);
        break;
      case 'rock':
        both(BARRIER_WIDTH + 2, t.barrierColors[0]);
        both(3, rgba(t.barrierColors[1], 0.75), [18, 9]);
        break;
    }
    ctx.setLineDash([]);
  }

  private drawGroundScenery(ctx: CanvasRenderingContext2D, view: ViewRect, pass: 'flat' | 'tall'): void {
    const margin = 120;
    const cx0 = Math.floor((view.x0 - margin) / CELL);
    const cx1 = Math.floor((view.x1 + margin) / CELL);
    const cy0 = Math.floor((view.y0 - margin) / CELL);
    const cy1 = Math.floor((view.y1 + margin) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const bucket = this.cells.get(cx * 4096 + cy);
        if (!bucket) continue;
        for (const it of bucket) {
          const tall = TALL.has(it.kind);
          if (tall !== (pass === 'tall')) continue;
          const art = getSceneryArt(it.kind, this.theme.id, it.variant);
          const w = art.w * it.scale;
          const h = art.h * it.scale;
          if (art.footprint) {
            ctx.save();
            ctx.translate(it.x + 12 * it.scale, it.y + 14 * it.scale);
            ctx.rotate(it.rot);
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.fillRect((-art.footprint.w * it.scale) / 2, (-art.footprint.h * it.scale) / 2, art.footprint.w * it.scale, art.footprint.h * it.scale);
            ctx.restore();
          }
          ctx.save();
          ctx.translate(it.x, it.y);
          if (ROTATES.has(it.kind)) ctx.rotate(it.rot);
          ctx.drawImage(art.canvas, -w / 2, -h / 2, w, h);
          ctx.restore();
        }
      }
    }
  }
}
