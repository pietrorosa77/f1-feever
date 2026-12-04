/**
 * What a key press means. In the menus the arrows and W A S D move the selection, Enter confirms and Backspace goes back; in a race
 * the same keys drive the car. The rest are the same wherever you are: pause, mute and the frame rate, and in a race the pit stop,
 * the tyre for it and the reset.
 */
export type Action =
  | 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back'
  | 'accel' | 'brake' | 'steerL' | 'steerR'
  | 'boost' | 'pit' | 'tyre' | 'reset'
  | 'pause' | 'mute' | 'fps';

/** The parts of a keyboard event this needs, so that tests can make one up. */
export interface KeyLike {
  code: string;
}

/** Keys with a fixed meaning, in the menus and in a race. */
const FIXED = new Map<string, Action>([
  ['Escape', 'pause'],
  ['KeyP', 'pause'],
  ['Enter', 'confirm'],
  ['NumpadEnter', 'confirm'],
  ['Backspace', 'back'],
  ['KeyM', 'mute'],
  ['KeyF', 'fps'],
]);

/** What the keys that drive the car do in a menu, and in a race. */
const MOVE: ReadonlyMap<string, readonly [menu: Action, race: Action]> = new Map([
  ['ArrowUp', ['up', 'accel']],
  ['KeyW', ['up', 'accel']],
  ['ArrowDown', ['down', 'brake']],
  ['KeyS', ['down', 'brake']],
  ['ArrowLeft', ['left', 'steerL']],
  ['KeyA', ['left', 'steerL']],
  ['ArrowRight', ['right', 'steerR']],
  ['KeyD', ['right', 'steerR']],
]);

/** Keys that only mean something in a race. */
const RACE_ONLY = new Map<string, Action>([
  ['KeyB', 'pit'],
  ['Space', 'boost'],
  ['ShiftLeft', 'boost'],
  ['ShiftRight', 'boost'],
  ['KeyT', 'tyre'],
  ['KeyR', 'reset'],
]);

const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Backspace']);

/** One meaning per key event, or null for a key the game does not use. */
export function pressFor(e: KeyLike, playing: boolean): Action | null {
  const fixed = FIXED.get(e.code);
  if (fixed) return fixed;
  const move = MOVE.get(e.code);
  if (move) return playing ? move[1] : move[0];
  return playing ? (RACE_ONLY.get(e.code) ?? null) : null;
}

export type PressListener = (action: Action) => void;

export interface InputContext {
  /** True while a race is being driven, as opposed to a menu (or the pause screen) being up. */
  playing(): boolean;
}

export class Input {
  private readonly held = new Map<string, Action>();
  private readonly listeners = new Set<PressListener>();

  constructor(private readonly context: InputContext) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
    document.addEventListener('visibilitychange', this.releaseAll);
  }

  /** Whether a key for this action is being held. */
  isDown(action: Action): boolean {
    for (const a of this.held.values()) if (a === action) return true;
    return false;
  }

  /** Subscribe to key presses (auto-repeat ignored). Returns an unsubscribe function. */
  onPress(fn: PressListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  releaseAll = (): void => {
    this.held.clear();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (PREVENT.has(e.code) || PREVENT.has(e.key)) e.preventDefault();
    // Browser and system shortcuts (Ctrl+R, Cmd+F, Alt+Left...) are not game keys.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const action = pressFor(e, this.context.playing());
    if (!action) return;
    if (e.code !== 'Escape') e.preventDefault();
    this.held.set(e.code, action);
    if (e.repeat) return;
    for (const fn of this.listeners) fn(action);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };
}
