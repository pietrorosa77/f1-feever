import { PACE } from './data';

/**
 * Handling constants in one place so they can be tuned together. tests/handling.test.ts drives cars with a
 * keyboard-like bot, so re-run it after changing anything here. What is a speed or a distance is in units of `PACE`.
 */
export const TUNING = {
  /** Multipliers on every car's lateral grip and top speed (computer cars included). */
  grip: 1.2,
  speed: 0.93,

  /**
   * Barrier response: bounce, sideways friction, slowdown while scraping, and when damage starts. Brushing a wall
   * should cost a little speed, not stop the car, since the tracks are new every race.
   */
  wallRestitution: 0.12,
  wallFriction: 0.12,
  wallScrape: 0.45,
  wallDamageSpeed: 220 * PACE,
  wallDamageRate: 0.025 / PACE,

  /** Driving aid: brake automatically when the car is this much faster than the next corner allows. */
  assistMargin: 0,
  /** Share of the car's braking power the aid plans with. */
  assistBrake: 0.8,
  /** Share of the car's turn rate the aid plans corners with. */
  assistYaw: 0.85,

  /**
   * Turning. The fastest a car may turn is its steering rating times `yawCap` (rad/s), and it may turn no
   * faster than speed * rating / `turnRadius` (a minimum turning radius, so a slow car cannot spin on the spot).
   * Without these a full-lock keyboard press turned a car about 130 degrees in under a second.
   */
  yawCap: 0.72,
  turnRadius: 320 * PACE,
  /** A slow car can still swing round at this rate (rad/s), so a pinned car can get itself out. */
  minTurnRate: 0.6,
  /** Keyboard steering: how fast full lock is reached, how fast it returns to centre, how fast it reverses. */
  steerRise: 4,
  steerReturn: 8,
  steerReverse: 11,
  /** Exponent of the steering curve (above 1: small taps give small corrections). */
  steerExpo: 1.3,
  /** Share of the turn rate lost while braking hard (the tyres cannot brake and turn at full strength). */
  brakeYaw: 0.15,
};
