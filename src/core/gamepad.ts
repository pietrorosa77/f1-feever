import type { Action } from './input';

/**
 * Game pads, read from the browser's Gamepad API. Only pads with the standard layout (every Xbox, PlayStation and Switch pad the
 * browsers know) are used: the right trigger is the throttle and the left one the brake (and reverse), the left stick or the d-pad
 * steers, the right bumper (or A) deploys the battery boost, Y asks for a pit stop (and sends the car out of the garage in a qualifying
 * session), X picks the tyres for it, BACK puts the car back on the road and START pauses. In the menus the stick and the d-pad move
 * around, A confirms and B goes back.
 */

/** The parts of a browser Gamepad this needs, so that tests can make one up. */
export interface PadLike {
  readonly index: number;
  readonly id: string;
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

/** Button numbers of the standard layout. */
const BUTTON = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

/** A stick closer to the middle than this is not touched. */
const DEADZONE = 0.16;
/** How far a stick must go to count as a menu key. */
const NAV_LEVEL = 0.55;
/** How far a trigger must go to count as pressed. */
const TRIGGER_LEVEL = 0.25;

/** A menu direction held down repeats after this long, then at this rate (milliseconds). */
const REPEAT_FIRST = 420;
const REPEAT_NEXT = 120;
const REPEATING: ReadonlySet<Action> = new Set<Action>(['up', 'down', 'left', 'right']);

export interface PadState {
  readonly index: number;
  readonly id: string;
  /** From -1 (full left) to 1 (full right): the left stick, or the d-pad. 0 when it is centred. */
  readonly steer: number;
  /** What is held right now, in the terms of the keyboard actions. */
  readonly held: ReadonlySet<Action>;
}

const curve = (v: number): number => {
  const a = Math.abs(v);
  return a < DEADZONE ? 0 : Math.sign(v) * Math.min(1, (a - DEADZONE) / (1 - DEADZONE));
};

/** What a pad is asking for, or null when it is gone or does not use the standard layout. */
export function readPad(pad: PadLike): PadState | null {
  if (!pad.connected || pad.mapping !== 'standard') return null;
  const down = (i: number, level = 0.5): boolean => {
    const b = pad.buttons[i];
    return !!b && (b.pressed || b.value > level);
  };
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  const dpad = (down(BUTTON.right) ? 1 : 0) - (down(BUTTON.left) ? 1 : 0);
  const held = new Set<Action>();
  const hold = (action: Action, on: boolean): void => {
    if (on) held.add(action);
  };
  hold('accel', down(BUTTON.rt, TRIGGER_LEVEL));
  hold('brake', down(BUTTON.lt, TRIGGER_LEVEL));
  hold('boost', down(BUTTON.rb) || down(BUTTON.lb));
  hold('tyre', down(BUTTON.x));
  hold('pit', down(BUTTON.y));
  hold('reset', down(BUTTON.back));
  hold('pause', down(BUTTON.start));
  hold('confirm', down(BUTTON.a));
  hold('back', down(BUTTON.b));
  hold('up', y < -NAV_LEVEL || down(BUTTON.up));
  hold('down', y > NAV_LEVEL || down(BUTTON.down));
  hold('left', x < -NAV_LEVEL || down(BUTTON.left));
  hold('right', x > NAV_LEVEL || down(BUTTON.right));
  return { index: pad.index, id: pad.id, steer: dpad !== 0 ? dpad : curve(x), held };
}

/** A name for a pad that fits on a menu row: the browser's description without the vendor and product numbers. */
export function padName(id: string): string {
  const name = id
    .replace(/\((?:[^)]*vendor|[^)]*product)[^)]*\)/gi, '')
    .replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (name || 'Game pad').slice(0, 34);
}

export type PadPressListener = (action: Action) => void;

export interface PadSource {
  /** The browser's list of pads (navigator.getGamepads). */
  read(): readonly (PadLike | null)[];
}

/**
 * Looks at the pads once a frame. The first pad that is plugged in is the player's: what it holds is read with `state`, and its
 * presses (the moment a button goes down, with key repeat for the directions) are handed to the listeners. Any other pad can still
 * move around the menus.
 */
export class PadInput {
  private readonly memory = new Map<number, { held: ReadonlySet<Action>; next: Map<Action, number> }>();
  private readonly states = new Map<number, PadState>();
  private readonly listeners = new Set<PadPressListener>();

  constructor(private readonly source: PadSource) {}

  onPress(fn: PadPressListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** What the pad of the player is doing, or null if there is none (or it is unplugged). */
  state(): PadState | null {
    return this.connected()[0] ?? null;
  }

  /** Every pad that can be used right now. */
  connected(): PadState[] {
    return [...this.states.values()].sort((a, b) => a.index - b.index);
  }

  /** The number of the pad that drives the car, for the rumble. */
  index(): number | null {
    return this.state()?.index ?? null;
  }

  poll(now: number): void {
    const live = new Set<number>();
    for (const pad of this.source.read()) {
      if (!pad) continue;
      const state = readPad(pad);
      if (!state) continue;
      live.add(pad.index);
      this.states.set(pad.index, state);
      const mem = this.memory.get(pad.index);
      // A pad seen for the first time may have a trigger at rest or a button held: that is not a press.
      if (!mem) {
        this.memory.set(pad.index, { held: state.held, next: new Map() });
        continue;
      }
      for (const action of state.held) {
        let press = !mem.held.has(action);
        if (REPEATING.has(action)) {
          if (press) mem.next.set(action, now + REPEAT_FIRST);
          else if (now >= (mem.next.get(action) ?? Infinity)) {
            press = true;
            mem.next.set(action, now + REPEAT_NEXT);
          }
        }
        if (press) for (const fn of this.listeners) fn(action);
      }
      mem.held = state.held;
    }
    for (const index of [...this.memory.keys()]) {
      if (live.has(index)) continue;
      this.memory.delete(index);
      this.states.delete(index);
    }
  }
}
