import { Rng } from '../core/rng';

/**
 * A qualifying session: a few minutes in which each driver goes out of the pit lane, makes an out lap, a timed lap (or two) and comes
 * back, and the grid of the race is the order of their best laps. This is what a car knows of its session; the rules are the race's
 * (see `race.ts`), and the plans of the computer drivers are made here.
 */
export interface QualiState {
  /** The best timed lap, in seconds (Infinity when there is none), the last one, and how many have been made. */
  best: number;
  last: number;
  laps: number;
  /** Trips out of the garage so far. */
  runs: number;
  /** When the lap being timed began, or -1 while none is (the garage, the out lap, the way back in). */
  lapStart: number;
  /** The plan of a computer driver: when it leaves the garage, and how many timed laps it makes before it comes in. */
  exitAt: number;
  flyLaps: number;
  /** How many timed laps this run has made. */
  runLaps: number;
}

export const newQualiState = (): QualiState => ({ best: Infinity, last: 0, laps: 0, runs: 0, lapStart: -1, exitAt: 0, flyLaps: 1, runLaps: 0 });

/** The length of a session, in seconds: five minutes, where a real one is an hour. */
export const QUALI_LENGTH = 300;
/** A timed lap can start up to this long before the end of the session at the latest, as the chequered flag falls. */
export const QUALI_GRACE = 150;
/** A computer driver does its out lap and its way back at this share of its pace, and is a touch quicker on its timed lap. */
export const SLOW_LAP_PACE = 0.8;
export const FLYING_LAP_PACE = 1.02;

/**
 * When the computer drivers go out. Most go early, while the track is empty and the tyres are new; the rest wait for the end and go
 * together, for a lap with the rubber down: the busiest part of a session.
 */
export function qualiPlan(rng: Rng, length: number): { exitAt: number; flyLaps: number } {
  const early = rng.chance(0.55);
  const exitAt = early ? rng.range(2, length * 0.32) : rng.range(length * 0.5, length * 0.72);
  return { exitAt, flyLaps: early && exitAt < length * 0.22 && rng.chance(0.4) ? 2 : 1 };
}

/** The grid of the race: the fastest lap first; the drivers with no time (they never went out, or never finished a lap) after them, quickest car first. */
export function gridFromQuali(entries: readonly { car: number; best: number; pace: number }[]): number[] {
  return [...entries]
    .sort((a, b) => {
      const ta = Number.isFinite(a.best);
      const tb = Number.isFinite(b.best);
      if (ta && tb) return a.best - b.best || b.pace - a.pace;
      if (ta) return -1;
      if (tb) return 1;
      return b.pace - a.pace;
    })
    .map((e) => e.car);
}
