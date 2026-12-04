/**
 * Vibration for game pads, through the browser's Gamepad API (Chrome and Edge have it; elsewhere nothing happens).
 * The camera shake of a view says how hard something hit, and the same number makes the pad rumble.
 */

/** What a browser game pad offers for vibration, as far as this needs: tests make one up. */
export interface RumblePad {
  readonly vibrationActuator?: {
    playEffect(
      type: 'dual-rumble',
      params: { startDelay: number; duration: number; weakMagnitude: number; strongMagnitude: number },
    ): Promise<unknown> | unknown;
  } | null;
}

export interface Pulse {
  /** The heavy motor, from 0 to 1. */
  strong: number;
  /** The light motor, from 0 to 1. */
  weak: number;
  /** How long it lasts, in milliseconds. */
  ms: number;
}

/** A shake smaller than this is not felt in the hands (a flame licking the car shakes it by 0.5 many times a second). */
const MIN_SHAKE = 0.9;
/** The shake of a big blast or a wreck: the hardest the pad is asked to rumble. */
const MAX_SHAKE = 9;

/** How a camera shake of this size feels: a knock is short and light, a wreck long and heavy. Null when it is too small to feel. */
export function pulseForShake(amount: number): Pulse | null {
  if (!(amount >= MIN_SHAKE)) return null;
  const t = Math.min(1, amount / MAX_SHAKE);
  return { strong: 0.25 + 0.75 * t, weak: 0.15 + 0.5 * t, ms: Math.round(70 + 330 * t) };
}

export interface HapticsSource {
  /** Which pad each player uses: the pad's number, or null for the keyboard. */
  pads(): readonly (number | null)[];
  /** The browser's list of pads (navigator.getGamepads). */
  read(): readonly (RumblePad | null)[];
  /** Whether the player wants vibration at all. */
  enabled(): boolean;
  /** A clock, in milliseconds. */
  now(): number;
}

/** Makes the pads of the players rumble. A player without a pad, or with one that cannot vibrate, feels nothing and nothing breaks. */
export class Haptics {
  /** The effect each pad is playing: when it ends and how strong it is. */
  private readonly playing = new Map<number, { until: number; strength: number }>();

  constructor(private readonly source: HapticsSource) {}

  /** Rumbles the pad of `player` the way a camera shake of this size feels. */
  shake(player: number, amount: number): void {
    const pulse = pulseForShake(amount);
    if (pulse) this.pulse(player, pulse);
  }

  pulse(player: number, pulse: Pulse): void {
    if (!this.source.enabled()) return;
    const index = this.source.pads()[player];
    if (index === null || index === undefined) return;
    const actuator = this.source.read()[index]?.vibrationActuator;
    if (!actuator) return;
    const now = this.source.now();
    const strength = pulse.strong + pulse.weak;
    const busy = this.playing.get(index);
    // A new effect replaces the one that is playing, so a light knock must not cut a heavy blow short.
    if (busy && now < busy.until && strength <= busy.strength) return;
    this.playing.set(index, { until: now + pulse.ms, strength });
    try {
      const result = actuator.playEffect('dual-rumble', { startDelay: 0, duration: pulse.ms, weakMagnitude: pulse.weak, strongMagnitude: pulse.strong });
      void Promise.resolve(result).catch(() => undefined);
    } catch {
      // A pad that cannot rumble, or has just been unplugged, is no reason to stop the game.
    }
  }
}
