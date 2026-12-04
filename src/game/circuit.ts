/**
 * Builds the road of a Grand Prix: the survey of the real circuit, made over (see scripts/arcade-circuits.mjs) so that a road as wide
 * as Turbo Mayhem's fits it, then given what a circuit has: a road that changes width, run-offs, kerbs, a pit lane on the start
 * straight with a box for each team, grandstands at the corners where people watch, and the scenery of the country.
 */
import { TAU, clamp, lerp } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import arcade from './arcade.json';
import type { Event } from './calendar';
import { TEAMS } from './roster';
import { THEMES, TRACK_WIDTHS, type SceneryKind, type ThemeId, type TrackWidth } from './data';
import { Track, TrackLocation, TrackPoint, type Bridge, type PitLane, type SceneryItem } from './track';

interface Pt {
  x: number;
  y: number;
}

export const TRACK_SPACING = 20;
/** The usual road of Turbo Mayhem, in units: 210 times its circuit scale of 1.2. */
export const BASE_WIDTH = 252;
export const MIN_SHOULDER = 22;
export const MAX_SHOULDER = 120;
const INNER_MARGIN = 18;
const EXCLUDE_ARC = 450;
/** The room the pit lane and the boxes need between the edge of the road and the barrier. */
export const PIT_SHOULDER = 142;
const PIT_ENTRY = -700;
const PIT_EXIT = 700;
const PIT_BOX_GAP = 88;
/** The narrowest a road may get where it is squeezed by another part of the circuit or by a tight corner. */
const MIN_HALF_WIDTH = 84;

/* ----------------------------------------------------------------- geometry */

function resampleClosed(poly: readonly Pt[], spacing: number): Pt[] {
  const m = poly.length;
  const cum = new Float64Array(m + 1);
  for (let i = 0; i < m; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % m]!;
    cum[i + 1] = cum[i]! + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const total = cum[m]!;
  const n = Math.max(24, Math.round(total / spacing));
  const step = total / n;
  const out: Pt[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const d = i * step;
    while (j < m - 1 && cum[j + 1]! < d) j++;
    const seg = cum[j + 1]! - cum[j]!;
    const u = seg > 0 ? (d - cum[j]!) / seg : 0;
    const a = poly[j]!;
    const b = poly[(j + 1) % m]!;
    out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  }
  return out;
}

/** Centripetal Catmull-Rom through a closed control polygon (Barry-Goldman evaluation). */
function catmullRomClosed(ctrl: readonly Pt[], sub: number): Pt[] {
  const m = ctrl.length;
  const out: Pt[] = [];
  const mix = (a: Pt, b: Pt, w: number): Pt => ({ x: a.x * (1 - w) + b.x * w, y: a.y * (1 - w) + b.y * w });
  for (let i = 0; i < m; i++) {
    const p0 = ctrl[(i - 1 + m) % m]!;
    const p1 = ctrl[i]!;
    const p2 = ctrl[(i + 1) % m]!;
    const p3 = ctrl[(i + 2) % m]!;
    const t0 = 0;
    const t1 = t0 + Math.sqrt(Math.max(Math.hypot(p1.x - p0.x, p1.y - p0.y), 1e-4));
    const t2 = t1 + Math.sqrt(Math.max(Math.hypot(p2.x - p1.x, p2.y - p1.y), 1e-4));
    const t3 = t2 + Math.sqrt(Math.max(Math.hypot(p3.x - p2.x, p3.y - p2.y), 1e-4));
    for (let j = 0; j < sub; j++) {
      const t = t1 + ((t2 - t1) * j) / sub;
      const a1 = mix(p0, p1, (t - t0) / (t1 - t0));
      const a2 = mix(p1, p2, (t - t1) / (t2 - t1));
      const a3 = mix(p2, p3, (t - t2) / (t3 - t2));
      const b1 = mix(a1, a2, (t - t0) / (t2 - t0));
      const b2 = mix(a2, a3, (t - t1) / (t3 - t1));
      out.push(mix(b1, b2, (t - t1) / (t2 - t1)));
    }
  }
  return out;
}

function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Signed curvature at every sample, averaged over five (positive turns right on the screen). */
function curvature(pts: readonly Pt[]): Float64Array {
  const n = pts.length;
  const theta = new Float64Array(n);
  const ds = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    theta[i] = Math.atan2(b.y - a.y, b.x - a.x);
    ds[i] = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6;
  }
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n;
    raw[i] = wrapAngle(theta[i]! - theta[p]!) / ((ds[p]! + ds[i]!) / 2);
  }
  const k = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let d = -2; d <= 2; d++) sum += raw[(i + d + n) % n]!;
    k[i] = sum / 5;
  }
  return k;
}

/** Running minimum then running average, so the result never exceeds the raw limit at any sample. */
function filterShoulder(raw: Float64Array, minWindow = 6, avgWindow = 4): Float64Array {
  const n = raw.length;
  const minned = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = Infinity;
    for (let d = -minWindow; d <= minWindow; d++) m = Math.min(m, raw[(i + d + n) % n]!);
    minned[i] = m;
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let d = -avgWindow; d <= avgWindow; d++) sum += minned[(i + d + n) % n]!;
    out[i] = sum / (2 * avgWindow + 1);
  }
  return out;
}

function intersects(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Where a closed polyline crosses itself: the sample numbers of the two roads that meet (the first and then the second pass). */
export function findCrossing(pts: readonly Pt[]): [number, number] | null {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!)) return [i, j];
    }
  }
  return null;
}

/** The start line goes where the road is straightest, but near where the real one is. */
function pickStart(kappa: Float64Array): number {
  const n = kappa.length;
  const back = Math.round(900 / TRACK_SPACING);
  const fwd = 8;
  const window = Math.round(1800 / TRACK_SPACING);
  let best = Infinity;
  let bestAt = 0;
  for (let k = -window; k <= window; k++) {
    let cost = 0;
    for (let d = -back; d <= fwd; d++) cost += Math.abs(kappa[(((k + d) % n) + n) % n]!);
    cost += Math.abs(k) * 0.00002;
    if (cost < best) {
      best = cost;
      bestAt = ((k % n) + n) % n;
    }
  }
  return bestAt;
}

const seedOf = (id: string): number => hashInts(...Array.from(id, (c) => c.charCodeAt(0)));

/* -------------------------------------------------------------------- build */

const cache = new Map<string, Track>();

/** The track of a Grand Prix, for a road of this width. The same circuit and width always give the same track. */
export function buildCircuit(event: Event, width: TrackWidth = 'wide'): Track {
  const key = `${event.id}|${width}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const track = make(event, width);
  cache.set(key, track);
  return track;
}

function make(event: Event, width: TrackWidth): Track {
  const survey = arcade[event.id];
  const seed = seedOf(event.id);
  const rng = new Rng(seed);

  const ctrl: Pt[] = [];
  for (let i = 0; i < survey.pts.length; i += 2) ctrl.push({ x: survey.pts[i]!, y: survey.pts[i + 1]! });
  let pts = resampleClosed(catmullRomClosed(ctrl, 6), TRACK_SPACING);

  const start = pickStart(curvature(pts));
  pts = pts.slice(start).concat(pts.slice(0, start));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const ox = (minX + maxX) / 2;
  const oy = (minY + maxY) / 2;

  const n = pts.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const s = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    x[i] = pts[i]!.x - ox;
    y[i] = pts[i]!.y - oy;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s[i + 1] = s[i]! + Math.hypot(x[j]! - x[i]!, y[j]! - y[i]!);
  }
  const L = s[n]!;
  const kappa = curvature(pts);

  // The place where the circuit goes over itself, if it does (Suzuka): the later road crosses above the earlier one.
  let bridge: Bridge | null = null;
  const crossing = findCrossing(pts);
  if (crossing) bridge = { under: (s[crossing[0]]! + s[crossing[0] + 1]!) / 2, over: (s[crossing[1]]! + s[crossing[1] + 1]!) / 2, half: 340 };
  const nearBridge = (si: number, sj: number): boolean => {
    if (!bridge) return false;
    const near = (a: number, b: number): boolean => Math.min(Math.abs(a - b), L - Math.abs(a - b)) < bridge.half + 200;
    return (near(si, bridge.under) && near(sj, bridge.over)) || (near(sj, bridge.under) && near(si, bridge.over));
  };

  const factor = TRACK_WIDTHS[width].factor;
  const widen = Math.max(1, factor);
  const w0 = BASE_WIDTH * factor;
  const k1 = rng.int(2, 3);
  const k2 = rng.int(5, 7);
  const ph1 = rng.range(0, TAU);
  const ph2 = rng.range(0, TAU);
  const a1 = rng.range(0.03, 0.06);
  const a2 = rng.range(0.012, 0.025);
  const gridCenter = L - 330;
  const hw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const si = s[i]!;
    const variation = 1 + a1 * Math.sin((TAU * k1 * si) / L + ph1) + a2 * Math.sin((TAU * k2 * si) / L + ph2);
    const raw = Math.abs(si - gridCenter);
    const d = Math.min(raw, L - raw);
    hw[i] = 0.5 * w0 * lerp(variation, 1.08, clamp(1 - (d - 450) / 300, 0, 1));
  }

  // A road cannot be wider than its corner is round, nor than the room another part of the circuit leaves it.
  const cap = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    let worst = 0;
    for (let d = -4; d <= 4; d++) worst = Math.max(worst, Math.abs(kappa[(i + d + n) % n]!));
    if (worst > 1e-6) cap[i] = 1 / worst - MIN_SHOULDER - INNER_MARGIN - 6;
  }
  const exclude = EXCLUDE_ARC * widen;
  const reach2 = (900 + 600 * widen) ** 2;
  const spread = (): void => {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let da = s[j]! - s[i]!;
        if (da > L / 2) da = L - da;
        if (da < exclude || nearBridge(s[i]!, s[j]!)) continue;
        const dx = x[j]! - x[i]!;
        const dy = y[j]! - y[i]!;
        const d2 = dx * dx + dy * dy;
        if (d2 > reach2) continue;
        const room = Math.sqrt(d2) / 2 - MIN_SHOULDER - 2;
        if (room < cap[i]!) cap[i] = room;
        if (room < cap[j]!) cap[j] = room;
      }
    }
  };
  spread();
  const limited = new Float64Array(n);
  for (let i = 0; i < n; i++) limited[i] = Math.min(hw[i]!, Math.max(MIN_HALF_WIDTH, cap[i]!));
  hw.set(filterShoulder(limited, 8, 5));
  for (let i = 0; i < n; i++) hw[i] = Math.min(hw[i]!, Math.max(MIN_HALF_WIDTH, cap[i]!));

  // What is left between the road and the next part of the circuit, for the run-offs.
  const gapHalf = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let da = s[j]! - s[i]!;
      if (da > L / 2) da = L - da;
      if (da < exclude || nearBridge(s[i]!, s[j]!)) continue;
      const dx = x[j]! - x[i]!;
      const dy = y[j]! - y[i]!;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach2) continue;
      const half = (Math.sqrt(d2) - hw[i]! - hw[j]!) / 2;
      if (half < gapHalf[i]!) gapHalf[i] = half;
      if (half < gapHalf[j]!) gapHalf[j] = half;
    }
  }

  const rawL = new Float64Array(n);
  const rawR = new Float64Array(n);
  const maxShoulder = MAX_SHOULDER * rng.range(0.8, 1.0);
  for (let i = 0; i < n; i++) {
    const base = Math.max(MIN_SHOULDER, Math.min(maxShoulder, gapHalf[i]!));
    let l = base;
    let r = base;
    const k = kappa[i]!;
    if (Math.abs(k) > 1e-6) {
      const lim = Math.max(MIN_SHOULDER, 1 / Math.abs(k) - hw[i]! - INNER_MARGIN);
      if (k > 0) r = Math.min(r, lim);
      else l = Math.min(l, lim);
    }
    const di = Math.min(Math.abs(s[i]! - gridCenter), L - Math.abs(s[i]! - gridCenter));
    if (di < 600) {
      l = Math.max(l, Math.min(45, gapHalf[i]!));
      r = Math.max(r, Math.min(45, gapHalf[i]!));
    }
    rawL[i] = l;
    rawR[i] = r;
  }
  const shL = filterShoulder(rawL);
  const shR = filterShoulder(rawR);

  // The pit lane is on whichever side of the start straight has the room for it.
  const pit = planPit(L, s, n, kappa, gapHalf, hw, shL, shR);

  const track = new Track(seed, event.theme, event.venue, { x, y, hw, shL, shR, kappa }, width);
  track.pit = pit;
  track.bridge = bridge;
  const stands = placeStands(track, rng, pit);
  track.scenery = [...stands, ...scatterScenery(track, rng, event.theme, stands)];
  return track;
}

/** Position along the lap of a distance from the line (negative before it). */
const wrapLap = (u: number, L: number): number => ((u % L) + L) % L;

function planPit(L: number, s: Float64Array, n: number, kappa: Float64Array, gapHalf: Float64Array, hw: Float64Array, shL: Float64Array, shR: Float64Array): PitLane {
  const zone: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = s[i]! > L / 2 ? s[i]! - L : s[i]!;
    if (u >= PIT_ENTRY - 160 && u <= PIT_EXIT + 160) zone.push(i);
  }
  // Room on a side: what the other roads leave, and for a corner what the inside of it leaves (the road turns right with a positive curvature, so its inside is its right).
  const room = (side: 1 | -1): number => {
    let least = Infinity;
    for (const i of zone) {
      const inside = kappa[i]! > 1e-6 ? -1 : kappa[i]! < -1e-6 ? 1 : 0;
      const bend = inside === side ? 1 / Math.abs(kappa[i]!) - hw[i]! - INNER_MARGIN : Infinity;
      least = Math.min(least, gapHalf[i]!, bend);
    }
    return least;
  };
  const right = room(-1);
  const left = room(1);
  const side: 1 | -1 = left > right * 1.15 ? 1 : -1;
  const free = Math.min(PIT_SHOULDER, Math.max(0, side === 1 ? left : right) - 6);
  const k = clamp(free / PIT_SHOULDER, 0.66, 1);
  const need = PIT_SHOULDER * k;
  const arr = side === 1 ? shL : shR;
  for (let i = 0; i < n; i++) {
    const u = s[i]! > L / 2 ? s[i]! - L : s[i]!;
    // Wide at the straight, easing back to the usual run-off over 200 units either way.
    const fade = clamp(Math.min((u - (PIT_ENTRY - 220)) / 220, (PIT_EXIT + 220 - u) / 220), 0, 1);
    if (fade > 0) arr[i] = Math.max(arr[i]!, lerp(arr[i]!, need, fade));
  }
  const boxes = TEAMS.map((_, t) => -((TEAMS.length - 1) * PIT_BOX_GAP) / 2 + t * PIT_BOX_GAP);
  return { side, entry: PIT_ENTRY, exit: PIT_EXIT, laneOffset: 62 * k, boxOffset: 108 * k, laneWidth: 52 * k, boxes };
}

/* ------------------------------------------------------------------- stands */

export const STAND_SIZES: readonly (readonly [number, number])[] = [
  [300, 88],
  [380, 90],
  [460, 92],
  [560, 96],
];
const CORNER_STANDS_PER_KM = 0.18;

/**
 * Grandstands: a long one across from the pits on the start straight, and the rest on the outside of the corners that bite, as
 * far apart as they can be, where a crowd would be. They are placed by the circuit, not scattered.
 */
function placeStands(track: Track, rng: Rng, pit: PitLane): SceneryItem[] {
  const out: SceneryItem[] = [];
  const pt = new TrackPoint();
  const L = track.length;
  const reachAt = (i: number, side: 1 | -1): number => track.hw[i]! + (side === 1 ? track.shL[i]! : track.shR[i]!);
  const free = (cx: number, cy: number, ang: number, w: number, h: number): boolean => {
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0], [-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]] as const) {
      const px = cx + c * u * w - sn * v * h;
      const py = cy + sn * u * w + c * v * h;
      if (track.clearance(px, py) < 16) return false;
    }
    return true;
  };
  const tryStand = (s: number, side: 1 | -1, variant: number, extra = 0): boolean => {
    const [w, h] = STAND_SIZES[variant]!;
    track.pointAt(s, pt);
    for (let attempt = 0; attempt < 4; attempt++) {
      const off = reachAt(pt.seg, side) + 7 + 44 + extra + attempt * 46 + h / 2;
      const cx = pt.x + pt.nx * side * off;
      const cy = pt.y + pt.ny * side * off;
      // The front of the stand faces the road: the sprite is drawn facing +y, which is the right-hand side of the way the road goes.
      const ang = pt.angle + (side === 1 ? 0 : Math.PI);
      if (!free(cx, cy, ang, w, h)) continue;
      out.push({ x: cx, y: cy, kind: 'stand', rot: ang, scale: 1, variant });
      return true;
    }
    return false;
  };

  // Across from the pits: two long stands along the start straight, with a gap for the cameras.
  const across: 1 | -1 = pit.side === 1 ? -1 : 1;
  tryStand(wrapLap(-130, L), across, 3);
  tryStand(wrapLap(470, L), across, 2);
  tryStand(wrapLap(-650, L), across, 1);

  // The corners that bite: the tightest of every stretch of the lap, away from the start straight.
  const corners: { s: number; k: number; signed: number }[] = [];
  for (let i = 0; i < track.n; i++) {
    const s = track.s[i]!;
    const u = s > L / 2 ? s - L : s;
    if (u > -1000 && u < 900) continue;
    const k = Math.abs(track.kappa[i]!);
    if (k < 1 / 900) continue;
    let top = true;
    for (let d = -12; d <= 12 && top; d++) if (Math.abs(track.kappa[(i + d + track.n) % track.n]!) > k) top = false;
    if (top) corners.push({ s, k, signed: track.kappa[i]! });
  }
  corners.sort((a, b) => b.k - a.k);
  const want = clamp(Math.round((L / 1000) * CORNER_STANDS_PER_KM), 4, 8);
  const taken: number[] = [];
  for (const c of corners) {
    if (taken.length >= want) break;
    if (taken.some((t) => Math.min(Math.abs(t - c.s), L - Math.abs(t - c.s)) < 2200)) continue;
    // The outside of a right-hand corner (positive curvature) is on its left.
    const side: 1 | -1 = c.signed > 0 ? 1 : -1;
    if (tryStand(c.s, side, rng.int(0, 2), rng.range(0, 30))) taken.push(c.s);
  }
  return out;
}

/* ----------------------------------------------------------------- scenery */

function scatterScenery(track: Track, rng: Rng, theme: ThemeId, placed: readonly SceneryItem[]): SceneryItem[] {
  const kinds: SceneryKind[] = THEMES[theme].scenery;
  const items: SceneryItem[] = [];
  const occupied = new Map<number, SceneryItem[]>();
  const CELL = 90;
  const key = (cx: number, cy: number): number => (cx + 4096) * 8192 + (cy + 4096);
  const radiusOf = (kind: SceneryKind, scale: number): number =>
    (kind === 'stand' ? 230 : kind === 'building' ? 78 : kind === 'tree' || kind === 'palm' ? 34 : 24) * (kind === 'stand' ? 1 : scale);
  const remember = (item: SceneryItem): void => {
    const k = key(Math.floor(item.x / CELL), Math.floor(item.y / CELL));
    const bucket = occupied.get(k);
    if (bucket) bucket.push(item);
    else occupied.set(k, [item]);
  };
  for (const item of placed) remember(item);
  const pit = track.pit;

  const tryAdd = (x: number, y: number, kind: SceneryKind, rot: number): void => {
    const scale = kind === 'building' ? rng.range(0.9, 1.5) : kind === 'tree' || kind === 'palm' ? rng.range(0.8, 1.5) : rng.range(0.7, 1.3);
    const radius = radiusOf(kind, scale);
    if (track.clearance(x, y) < radius + 22) return;
    if (pit) {
      // The garages stand behind the pit lane.
      const here = track.locate(x, y, -1, scratch);
      const u = here.s > track.length / 2 ? here.s - track.length : here.s;
      const onPitSide = (here.lateral > 0 ? 1 : -1) === pit.side;
      if (onPitSide && u > pit.entry - 120 && u < pit.exit + 120 && here.dist < here.barrier + 240) return;
    }
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    for (let gx = cx - 2; gx <= cx + 2; gx++) {
      for (let gy = cy - 2; gy <= cy + 2; gy++) {
        const bucket = occupied.get(key(gx, gy));
        if (!bucket) continue;
        for (const o of bucket) {
          const or = radiusOf(o.kind, o.scale);
          if (Math.hypot(o.x - x, o.y - y) < (or + radius) * 0.8) return;
        }
      }
    }
    const item: SceneryItem = { x, y, kind, rot, scale, variant: rng.int(0, 3) };
    items.push(item);
    remember(item);
  };

  for (let i = 0; i < track.n; i += 2) {
    for (const side of [1, -1]) {
      if (!rng.chance(0.7)) continue;
      const reach = track.hw[i]! + (side > 0 ? track.shL[i]! : track.shR[i]!);
      const off = reach + 50 + Math.pow(rng.next(), 1.5) * 600;
      const along = rng.range(-14, 14);
      const x = track.x[i]! + track.nx[i]! * side * off + track.sdx[i]! * along;
      const y = track.y[i]! + track.ny[i]! * side * off + track.sdy[i]! * along;
      const kind = rng.pick(kinds);
      const rot = kind === 'building' ? Math.atan2(track.sdy[i]!, track.sdx[i]!) + rng.range(-0.05, 0.05) : rng.range(0, TAU);
      tryAdd(x, y, kind, rot);
    }
  }
  return items;
}

const scratch = new TrackLocation();
