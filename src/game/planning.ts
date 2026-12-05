import { PACE } from './data';
import type { Track } from './track';

const cache = new WeakMap<Track, Float64Array>();

/** Peak absolute curvature in a small window around each sample, so braking starts before the apex. */
export function kappaAbs(track: Track): Float64Array {
  let arr = cache.get(track);
  if (!arr) {
    const n = track.n;
    arr = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let d = -4; d <= 4; d++) m = Math.max(m, Math.abs(track.kappa[(i + d + n) % n]!));
      arr[i] = m;
    }
    cache.set(track, arr);
  }
  return arr;
}

/**
 * Fastest speed that still lets a car brake in time for every corner within `samples` track samples ahead.
 * `gripEff` is the sideways acceleration corners may demand of the car, `decel` the braking it plans with and
 * `yawLimit` the fastest it can swing round (rad/s): a corner of curvature k cannot be taken faster than yawLimit / k.
 */
export function cornerSpeedLimit(
  track: Track,
  seg: number,
  s0: number,
  gripEff: number,
  decel: number,
  top: number,
  samples = 48,
  yawLimit = Infinity,
): number {
  const kab = kappaAbs(track);
  const n = track.n;
  const L = track.length;
  let target = top;
  for (let k = 0; k < samples; k++) {
    const idx = (seg + k) % n;
    const kk = kab[idx]!;
    if (kk < 1 / (4000 * PACE)) continue;
    let ds = track.s[idx]! - s0;
    if (ds < -L / 2) ds += L;
    if (ds < 0) ds = 0;
    const vSafe = Math.max(150 * PACE, Math.min(Math.sqrt(gripEff / kk), yawLimit / kk));
    const allowed = Math.sqrt(vSafe * vSafe + 2 * decel * ds);
    if (allowed < target) target = allowed;
  }
  return target;
}
