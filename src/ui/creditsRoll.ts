/**
 * How the credits roll moves. Only numbers, so that the rules can be tested without a browser.
 *
 * A position is where the top of the roll is, in pixels from the top of the window: 0 puts the first line at the top,
 * a negative number has scrolled the roll up, and the height of the window puts the whole roll below it.
 */

export interface RollSize {
  /** Height of the window the roll moves in. */
  view: number;
  /** Height of the whole roll. */
  roll: number;
}

/** Share of the window height where the roll starts, so that the logo is already on screen when the credits open. */
const START_SHARE = 0.38;
/** When the roll is moved by hand to the end, its last line stops at this share of the window height. */
const END_SHARE = 0.5;
const MIN_SPEED = 34;
const SPEED_SHARE = 0.058;

export const rollStart = (size: RollSize): number => size.view * START_SHARE;

/** Pixels per second. A tall window gets a faster roll, so it takes about as long to cross a small window as a big one. */
export const rollSpeed = (view: number): number => Math.max(MIN_SPEED, view * SPEED_SHARE);

/** Runs the roll for `dt` seconds. Once the last line has gone off the top, the roll comes back in from the bottom. */
export function rollAdvance(y: number, dt: number, size: RollSize): number {
  const next = y - rollSpeed(size.view) * dt;
  return next < -size.roll ? size.view : next;
}

/** Moves the roll by hand (the wheel, the arrows, a drag), but never out of sight: between the first and the last line. */
export function rollMove(y: number, delta: number, size: RollSize): number {
  const top = rollStart(size);
  const bottom = Math.min(top, size.view * END_SHARE - size.roll);
  return Math.max(bottom, Math.min(top, y + delta));
}
