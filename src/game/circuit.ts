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
import { Track, TrackLocation, TrackPoint, type Bridge, type PitLane, type SceneryItem } from './track';
import { CAR_MODEL, CAR_SCALE, PACE, ROAD_WIDTH, THEMES, type SceneryKind, type ThemeId } from './data';

interface Pt {
  x: number;
  y: number;
}

/** The samples of the centreline are this far apart: the circuits are `PACE` times what they were, and so is the distance between samples, so that every window counted in samples covers the same stretch of lap. */
export const TRACK_SPACING = 20 * PACE;
/** What the layouts of the circuits were relaxed for (see scripts/arcade-circuits.mjs): the neighbours a road looks for scale with it. */
const LAYOUT_WIDTH = 252;
/** The run-off beside the road, between its edge and the barrier: at least about a car wide, and as much as five and more: the cars are fast, and take a moment to get back. */
export const MIN_SHOULDER = 20 * CAR_SCALE;
export const MAX_SHOULDER = 110 * CAR_SCALE * 1.4;
const INNER_MARGIN = 16 * CAR_SCALE;
const EXCLUDE_ARC = 450 * PACE;
/**
 * The pit lane, from the edge of the road outwards: a gap, the fast lane where the cars drive, and beside it a band as deep as a
 * car is long. In a race the band is the working lane, with the box of each team where a car stops to be serviced; in a session it
 * holds the garage bays, where a car waits nose to the lane. Then the barrier. It is all measured in cars, so what it holds are
 * whole cars: the fast lane is nearly two cars wide, and a bay is half as wide again as a car.
 */
const PIT_GAP = 30;
const FAST_LANE = CAR_MODEL.width * 1.8;
const WORK_LANE = CAR_MODEL.width * 1.9;
const BAY_WIDTH = CAR_MODEL.width * 1.5;
const BAY_DEPTH = CAR_MODEL.length + 4;
const PIT_WALL = 6;
/** The room the pit lane, the boxes and the bays need between the edge of the road and the barrier. */
export const PIT_SHOULDER = PIT_GAP + FAST_LANE + BAY_DEPTH + PIT_WALL;
/** The distance between the boxes of two teams along the lane: the two bays of a team, and a little more. */
export const PIT_BOX_GAP = BAY_WIDTH * 2 + 6;
/**
 * The lane runs this far either side of the middle of its boxes. The middle is put where the start straight is straightest and has
 * the most room, between these two distances from the line: the exit is always past the line, so that an out lap is a lap.
 */
const PIT_HALF = 1500;
const PIT_MIDDLE_FROM = -800;
const PIT_MIDDLE_TO = 100;
const PIT_MIDDLE_LIMIT = 1200;
/** Where the middle of the boxes is when the room is the same everywhere. */
const PIT_MIDDLE_USUAL = -300;
/** How much further apart than on a straight the bays may be put, normally and when the usual layout cannot fit. */
const PIT_STRETCH = { normal: 1.4, tight: 2.7 };
/**
 * Prefer placements that keep this share of the spacing of the boxes and bays on a straight. Even when the lane is squeezed,
 * the actual car positions must still clear one another.
 */
const PIT_KEPT = 0.85;
/** How deep a garage behind the barrier is when the circuit has the room for it. */
const GARAGE_DEPTH = 96;
/** Parts of the road this far away along the lap are other roads, as far as the room beside the start straight goes. */
const NEIGHBOUR_ARC = 700 * PACE;
/** The narrowest a road may get where it is squeezed by another part of the circuit or by a tight corner: three cars across, no less. */
const MIN_HALF_WIDTH = CAR_MODEL.width * 1.5;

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
  // The whole grid, 22 cars of a car and a fifth of road each two by two, has to fit on the straight behind the line.
  const back = Math.round((CAR_MODEL.length * 14) / TRACK_SPACING);
  const fwd = 8;
  const window = Math.round((1800 * PACE) / TRACK_SPACING);
  let best = Infinity;
  let bestAt = 0;
  for (let k = -window; k <= window; k++) {
    let cost = 0;
    for (let d = -back; d <= fwd; d++) cost += Math.abs(kappa[(((k + d) % n) + n) % n]!);
    cost += (Math.abs(k) * 0.00002) / PACE;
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

/** The track of a Grand Prix. The same circuit always gives the same track. */
export function buildCircuit(event: Event): Track {
  const hit = cache.get(event.id);
  if (hit) return hit;
  const track = make(event);
  cache.set(event.id, track);
  return track;
}

function make(event: Event): Track {
  const survey = arcade[event.id];
  const seed = seedOf(event.id);
  const rng = new Rng(seed);

  const ctrl: Pt[] = [];
  for (let i = 0; i < survey.pts.length; i += 2) ctrl.push({ x: survey.pts[i]! * PACE, y: survey.pts[i + 1]! * PACE });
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
  if (crossing) bridge = { under: (s[crossing[0]]! + s[crossing[0] + 1]!) / 2, over: (s[crossing[1]]! + s[crossing[1] + 1]!) / 2, half: 340 * PACE };
  const nearBridge = (si: number, sj: number): boolean => {
    if (!bridge) return false;
    const near = (a: number, b: number): boolean => Math.min(Math.abs(a - b), L - Math.abs(a - b)) < bridge.half + 200 * PACE;
    return (near(si, bridge.under) && near(sj, bridge.over)) || (near(sj, bridge.under) && near(si, bridge.over));
  };

  const w0 = ROAD_WIDTH;
  // The layouts were relaxed for a road `LAYOUT_WIDTH` wide at their old size: scaled up, a road this wide has the room of a narrower one.
  const widen = Math.max(1, w0 / (LAYOUT_WIDTH * PACE));
  const k1 = rng.int(2, 3);
  const k2 = rng.int(5, 7);
  const ph1 = rng.range(0, TAU);
  const ph2 = rng.range(0, TAU);
  const a1 = rng.range(0.03, 0.06);
  const a2 = rng.range(0.012, 0.025);
  const gridCenter = L - 420;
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
  const pit = planPit(L, s, n, x, y, kappa, hw, shL, shR);

  const track = new Track(seed, event.theme, event.venue, { x, y, hw, shL, shR, kappa });
  track.pit = pit;
  track.bridge = bridge;
  const stands = placeStands(track, rng, pit);
  track.scenery = [...stands, ...scatterScenery(track, rng, event.theme, stands)];
  return track;
}

/** Position along the lap of a distance from the line (negative before it). */
const wrapLap = (u: number, L: number): number => ((u % L) + L) % L;

function planPit(L: number, s: Float64Array, n: number, x: Float64Array, y: Float64Array, kappa: Float64Array, hw: Float64Array, shL: Float64Array, shR: Float64Array): PitLane {
  const signed = (i: number): number => (s[i]! > L / 2 ? s[i]! - L : s[i]!);
  // Room on each side of the road at the samples where a lane might be, from the edge of the road: what the rest of the circuit
  // leaves, and for a corner what the inside of it leaves (the road turns right with a positive curvature, so its inside is its right).
  const reach = PIT_HALF + 120;
  const zone: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = signed(i);
    if (Math.abs(u) <= PIT_MIDDLE_LIMIT + reach) zone.push(i);
  }
  const gap = [new Float64Array(n).fill(Infinity), new Float64Array(n).fill(Infinity)];
  const bend = [new Float64Array(n).fill(Infinity), new Float64Array(n).fill(Infinity)];
  for (const i of zone) {
    const tx = x[(i + 1) % n]! - x[(i - 1 + n) % n]!;
    const ty = y[(i + 1) % n]! - y[(i - 1 + n) % n]!;
    const len = Math.hypot(tx, ty) || 1;
    for (const [k, side] of [[0, 1], [1, -1]] as const) {
      const px = x[i]! + (ty / len) * side * hw[i]!;
      const py = y[i]! - (tx / len) * side * hw[i]!;
      let least = Infinity;
      for (let j = 0; j < n; j++) {
        let da = Math.abs(s[j]! - s[i]!);
        if (da > L / 2) da = L - da;
        if (da < NEIGHBOUR_ARC) continue;
        least = Math.min(least, Math.hypot(x[j]! - px, y[j]! - py) - hw[j]!);
      }
      gap[k]![i] = least;
      const inside = kappa[i]! > 1e-6 ? -1 : kappa[i]! < -1e-6 ? 1 : 0;
      if (inside === side) bend[k]![i] = 1 / Math.abs(kappa[i]!) - hw[i]! - INNER_MARGIN;
    }
  }
  // Where the boxes and the bays are along a lane on side `sd` that has its middle at `mid`. They are an even distance apart along
  // their own line, which on the inside of a bend is shorter than the road. A candidate must also leave room at the actual
  // car positions: a bent or folded offset line can have plenty of arc length even when two cars are too close.
  const ordered = zone.slice().sort((a, b) => signed(a) - signed(b));
  const us = ordered.map(signed);
  // The way the road's normal points at each of these samples, as the track will have it: the middle of the two roads that meet there.
  const normals = ordered.map((i): [number, number] => {
    const p = (i - 1 + n) % n;
    const q = (i + 1) % n;
    const l0 = Math.hypot(x[i]! - x[p]!, y[i]! - y[p]!) || 1e-6;
    const l1 = Math.hypot(x[q]! - x[i]!, y[q]! - y[i]!) || 1e-6;
    const tx = (x[i]! - x[p]!) / l0 + (x[q]! - x[i]!) / l1;
    const ty = (y[i]! - y[p]!) / l0 + (y[q]! - y[i]!) / l1;
    const l = Math.hypot(tx, ty) || 1;
    return [ty / l, -tx / l];
  });
  const rows = TEAMS.map((_, t) => (t - (TEAMS.length - 1) / 2) * PIT_BOX_GAP);
  const bayRows = rows.flatMap((a) => [a - BAY_WIDTH / 2, a + BAY_WIDTH / 2]);
  const far = PIT_GAP + FAST_LANE + BAY_DEPTH;
  const boxOffset = PIT_GAP + FAST_LANE + WORK_LANE / 2;
  const bayOffset = PIT_GAP + FAST_LANE + BAY_DEPTH / 2;
  const lay = (sd: 1 | -1, mid: number, stretch: number, arcs: readonly number[], offset: number, farthest = offset) => {
    // The line `farthest` from the edge of the road, as it is drawn: how long each stretch of it is next to the same stretch of the road.
    const cum = new Float64Array(us.length);
    let px = 0;
    let py = 0;
    for (let j = 0; j < us.length; j++) {
      const i = ordered[j]!;
      const d = sd * (hw[i]! + farthest);
      const qx = x[i]! + normals[j]![0] * d;
      const qy = y[i]! + normals[j]![1] * d;
      if (j > 0) {
        const du = us[j]! - us[j - 1]!;
        const chord = Math.hypot(qx - px, qy - py);
        cum[j] = cum[j - 1]! + du * clamp(chord / du, 1 / stretch, 1);
      }
      px = qx;
      py = qy;
    }
    // The length of a line up to the distance u from the line, and the distance for a given length (both by sample).
    const lengthAt = (u: number): number => {
      let j = 1;
      while (j < us.length - 1 && us[j]! < u) j++;
      const t = clamp((u - us[j - 1]!) / Math.max(1e-6, us[j]! - us[j - 1]!), 0, 1);
      return lerp(cum[j - 1]!, cum[j]!, t);
    };
    const distanceAt = (length: number): number => {
      let j = 1;
      while (j < us.length - 1 && cum[j]! < length) j++;
      const t = clamp((length - cum[j - 1]!) / Math.max(1e-6, cum[j]! - cum[j - 1]!), 0, 1);
      return lerp(us[j - 1]!, us[j]!, t);
    };
    const spot = (u: number): Pt => {
      let j = 1;
      while (j < us.length - 1 && us[j]! < u) j++;
      const a = ordered[j - 1]!;
      const b = ordered[j]!;
      const t = clamp((u - us[j - 1]!) / (us[j]! - us[j - 1]!), 0, 1);
      const nx = lerp(normals[j - 1]![0], normals[j]![0], t);
      const ny = lerp(normals[j - 1]![1], normals[j]![1], t);
      const d = sd * (lerp(hw[a]!, hw[b]!, t) + offset) / (Math.hypot(nx, ny) || 1);
      return { x: lerp(x[a]!, x[b]!, t) + nx * d, y: lerp(y[a]!, y[b]!, t) + ny * d };
    };
    const from = lengthAt(mid);
    const at = arcs.map((a) => distanceAt(from + a));
    const spots = at.map(spot);
    let kept = 1;
    let clearance = Infinity;
    for (let j = 1; j < spots.length; j++) {
      const a = spots[j - 1]!;
      const b = spots[j]!;
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      kept = Math.min(kept, distance / (arcs[j]! - arcs[j - 1]!));
      clearance = Math.min(clearance, distance);
    }
    return { at, kept, clearance };
  };

  // The middle of the boxes goes where the lane falls the least short of the room it needs, on whichever side that is: the lane is
  // long, and another part of the circuit in it leaves the bays no place, and the inside of a corner folds them over one another (a
  // gentle bend is no matter; a tight one is the worse the further from the road, so it counts for more). Before any of that, the
  // bays have to stand clear of one another: a place where a bend squeezes them too much is the last to be chosen.
  const wantGap = PIT_SHOULDER + 30;
  const wantBend = PIT_SHOULDER * 3;
  interface Placement {
    middle: number;
    side: 1 | -1;
    boxes: number[];
    bays: number[];
    fits: boolean;
    score: number;
  }
  const search = (from: number, to: number, step: number, stretch: number, best: Placement | null = null): Placement | null => {
    for (let c = from; c <= to; c += step) {
      for (const [k, sd] of [[1, -1], [0, 1]] as const) {
        const service = lay(sd, c, stretch, rows, boxOffset);
        const garage = lay(sd, c, stretch, bayRows, bayOffset, far);
        if (service.clearance <= CAR_MODEL.length + 8 || garage.clearance <= CAR_MODEL.width + 4) continue;
        if (service.at[0]! - BAY_WIDTH <= c - PIT_HALF || service.at.at(-1)! + BAY_WIDTH + 80 >= c + PIT_HALF ||
            garage.at[0]! - BAY_WIDTH / 2 <= c - PIT_HALF || garage.at.at(-1)! + BAY_WIDTH / 2 >= c + PIT_HALF) continue;
        const kept = Math.min(service.kept, garage.kept);
        const fits = kept >= PIT_KEPT;
        let short = 0;
        for (const i of zone) {
          const u = signed(i);
          if (u < c - reach || u > c + reach) continue;
          short += Math.max(0, wantGap - gap[k]![i]!) + Math.max(0, wantBend - bend[k]![i]!) * 0.5;
        }
        // Prefer room for the full lane; if the bays are squeezed, choose the least squeezed layout that still clears the cars.
        const score = fits ? -short * (TRACK_SPACING / 100) - Math.abs(c - PIT_MIDDLE_USUAL) * 0.05 : kept;
        if (!best || (fits && !best.fits) || (fits === best.fits && score > best.score)) {
          best = { middle: c, side: sd, boxes: service.at, bays: garage.at, fits, score };
        }
      }
    }
    return best;
  };
  let placement = search(PIT_MIDDLE_FROM, PIT_MIDDLE_TO, 100, PIT_STRETCH.normal);
  if (!placement?.fits) placement = search(-PIT_MIDDLE_LIMIT, PIT_MIDDLE_LIMIT, 50, PIT_STRETCH.tight, placement);
  if (!placement) throw new Error('No pit lane fits around the start line.');
  const { middle, side, boxes, bays } = placement;
  const entry = middle - PIT_HALF;
  const exit = middle + PIT_HALF;
  const arr = side === 1 ? shL : shR;
  const fullFrom = us[us.findIndex((u) => u > entry) - 1]!;
  const fullTo = us.find((u) => u >= exit)!;
  for (let i = 0; i < n; i++) {
    const u = signed(i);
    // Keep both samples at each end of the lane wide enough when the shoulder is interpolated.
    const fade = clamp(1 + Math.min(u - fullFrom, fullTo - u) / 220, 0, 1);
    if (fade > 0) arr[i] = Math.max(arr[i]!, lerp(arr[i]!, PIT_SHOULDER, fade));
  }

  // Behind the barrier, the garages: as deep as the room along the length of the boxes allows (a barrier and a margin are in
  // between), or not at all.
  const beside = side === 1 ? 0 : 1;
  const garageFrom = boxes[0]! - BAY_WIDTH - 60;
  const garageTo = boxes[boxes.length - 1]! + BAY_WIDTH + 60;
  let room = Infinity;
  for (const i of zone) {
    const u = signed(i);
    if (u >= garageFrom && u <= garageTo) room = Math.min(room, gap[beside]![i]!, bend[beside]![i]!);
  }
  const spare = room - PIT_SHOULDER - 40;
  const garage = spare >= 40 ? Math.min(GARAGE_DEPTH, spare) : 0;
  return {
    side,
    entry,
    exit,
    laneOffset: PIT_GAP + FAST_LANE / 2,
    laneWidth: FAST_LANE,
    boxOffset,
    workWidth: WORK_LANE,
    bayOffset,
    bayWidth: BAY_WIDTH,
    bayDepth: BAY_DEPTH,
    garage,
    boxes,
    bays,
  };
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
  const around = Math.max(2, Math.round(12 / PACE));
  for (let i = 0; i < track.n; i++) {
    const s = track.s[i]!;
    const u = s > L / 2 ? s - L : s;
    if (u > -2400 && u < 1700) continue;
    const k = Math.abs(track.kappa[i]!);
    if (k < 1 / (900 * PACE)) continue;
    let top = true;
    for (let d = -around; d <= around && top; d++) if (Math.abs(track.kappa[(i + d + track.n) % track.n]!) > k) top = false;
    if (top) corners.push({ s, k, signed: track.kappa[i]! });
  }
  corners.sort((a, b) => b.k - a.k);
  const want = clamp(Math.round((L / 1000) * CORNER_STANDS_PER_KM), 4, 8);
  const taken: number[] = [];
  for (const c of corners) {
    if (taken.length >= want) break;
    if (taken.some((t) => Math.min(Math.abs(t - c.s), L - Math.abs(t - c.s)) < 2200 * PACE)) continue;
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

  for (let i = 0; i < track.n; i += Math.max(1, Math.round(2 / PACE))) {
    for (const side of [1, -1]) {
      if (!rng.chance(0.7)) continue;
      const reach = track.hw[i]! + (side > 0 ? track.shL[i]! : track.shR[i]!);
      const off = reach + 50 + Math.pow(rng.next(), 1.5) * 800;
      const along = rng.range(-14 * PACE, 14 * PACE);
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
