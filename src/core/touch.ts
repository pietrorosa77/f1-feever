/**
 * Touch controls for phones and tablets: a strip to steer with under the left thumb, and under the right one the brake, the boost and
 * the two buttons of the pit wall. This is the geometry of them and the bookkeeping of the fingers; nothing here knows about the page,
 * so it is all tested without a browser. `ui/app.ts` listens to the screen and feeds it, and `render/touchHud.ts` draws what it says.
 *
 * Everything is in CSS pixels (what a finger reports), the size of the screen being `width` by `height`. The car goes by itself:
 * the pedal that is left is the brake (which also reverses), so that one thumb steers and the other can brake, deploy the battery and
 * call the pit stop.
 */

export const HOLD_BUTTONS = ['brake', 'boost'] as const;
/** A button that does its job while a finger is on it. */
export type HoldButton = (typeof HOLD_BUTTONS)[number];

export const TAP_BUTTONS = ['pause', 'reset', 'skip', 'pit', 'tyre'] as const;
/** A button that does its job once, when it is touched. */
export type TapButton = (typeof TAP_BUTTONS)[number];

export type TouchId = 'steer' | HoldButton | TapButton;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TouchButtonRect {
  id: HoldButton | TapButton;
  rect: Rect;
}

export interface TouchLayout {
  width: number;
  height: number;
  /** The size of the HUD that goes with the controls on a screen of this size, in CSS pixels per HUD unit. */
  k: number;
  /** The side of a big button. */
  unit: number;
  /** The steering strip. */
  steer: Rect;
  buttons: TouchButtonRect[];
  /** Where the speedometer goes, as its left edge and its bottom edge, clear of the controls. */
  speedo: { x: number; bottom: number };
}

/** What the car and the race need the controls to offer right now. */
export interface TouchWants {
  /** The circuit has a pit lane: the buttons to call a stop and pick the tyres for it. */
  pit: boolean;
  /** The player has finished and the race goes on without them: a button shows the results. */
  skip: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The HUD's own sizes are drawn for a 1280 by 900 screen; this is how much of that fits a phone, which is about half. */
export function touchHudScale(width: number, height: number): number {
  return clamp(Math.min(height / 640, width / 700), 0.55, 1);
}

/**
 * How much closer the camera is on a screen as short as a phone's on its side: a car is tiny when the whole height of the screen
 * is a few centimetres, and the road has to be seen from nearer to be driven by thumbs. Upright, or on a bigger screen, nothing changes.
 */
export function touchZoom(height: number): number {
  return clamp(1 + (640 - height) / 640, 1, 1.4);
}

/** A button on its own: the rectangle grown by `pad` all round, which is how much a thumb is forgiven for missing. */
const inside = (r: Rect, x: number, y: number, pad = 0): boolean => x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

/**
 * Where everything goes for a screen of `width` by `height`. Side by side (a phone on its side) the strip is bottom left and the
 * buttons bottom right; upright, the strip takes the whole width at the bottom and the buttons ride above it.
 */
export function touchLayout(width: number, height: number, wants: TouchWants): TouchLayout {
  const portrait = height > width * 1.05;
  const unit = Math.round(clamp(Math.min(width, height) * 0.165, 50, 78));
  const gap = Math.max(6, Math.round(unit * 0.12));
  const margin = Math.max(10, Math.round(unit * 0.22));
  const k = touchHudScale(width, height);

  const stripH = Math.round(unit * 1.4);
  const stripW = portrait ? width - 2 * margin : Math.round(Math.min(width * 0.4, unit * 4.6));
  const steer: Rect = { x: margin, y: height - margin - stripH, w: stripW, h: stripH };

  // The buttons, from the bottom right corner: the brake and the boost along the bottom, and the pit wall's two above them.
  const bottom = height - margin - (portrait ? stripH + 2 * gap : 0);
  const rowY = [bottom - unit, bottom - 2 * unit - gap];
  const pairW = 2 * unit + gap;
  const buttons: TouchButtonRect[] = [
    { id: 'brake', rect: { x: width - margin - pairW, y: rowY[0]!, w: unit, h: unit } },
    { id: 'boost', rect: { x: width - margin - unit, y: rowY[0]!, w: unit, h: unit } },
  ];
  if (wants.pit) {
    buttons.push({ id: 'pit', rect: { x: width - margin - unit, y: rowY[1]!, w: unit, h: unit } });
    buttons.push({ id: 'tyre', rect: { x: width - margin - pairW, y: rowY[1]!, w: unit, h: unit } });
  }

  // Under the position panel, top left, out of the way of both thumbs: the pause and the reset.
  const small = Math.max(44, Math.round(unit * 0.7));
  const topY = Math.round(16 * k + 104 * k + gap);
  buttons.push({ id: 'pause', rect: { x: Math.round(16 * k), y: topY, w: small, h: small } });
  buttons.push({ id: 'reset', rect: { x: Math.round(16 * k) + small + gap, y: topY, w: small, h: small } });

  const speedoW = 252 * k;
  const clusterLeft = width - margin - pairW;
  if (wants.skip) {
    // In the middle of the screen, and above the buttons when the screen is too narrow for it to be beside them. It comes first, because
    // it is there when the race is over for the player, and a touch near it can only be for it.
    const w = Math.round(unit * 3.4);
    const h = Math.round(unit * 0.95);
    const x = Math.round((width - w) / 2);
    const y = x + w > clusterLeft - gap ? Math.round(rowY[1]! - gap - h) : Math.round(height * 0.58);
    buttons.unshift({ id: 'skip', rect: { x, y, w, h } });
  }

  // The speedometer sits between the strip and the buttons when there is room for it there. Upright it is above the strip, beside the
  // buttons, and above them when the screen is too narrow even for that.
  let speedo: { x: number; bottom: number };
  if (portrait) {
    speedo = clusterLeft - gap >= margin + speedoW ? { x: margin, bottom: steer.y - gap } : { x: Math.round(width - margin - speedoW), bottom: rowY[1]! - gap };
  } else {
    const lowest = steer.x + steer.w + gap;
    const highest = clusterLeft - speedoW - gap;
    speedo = { x: Math.round(clamp((width - speedoW) / 2, lowest, Math.max(lowest, highest))), bottom: height - margin };
  }
  return { width, height, k, unit, steer, buttons, speedo };
}

/** Which control a finger put down at (x, y) would be on, or null when it is on none. Buttons first: the strip takes what is left of its side. */
export function controlAt(layout: TouchLayout, x: number, y: number): TouchId | null {
  const pad = Math.round(layout.unit * 0.07);
  for (const b of layout.buttons) if (inside(b.rect, x, y, pad)) return b.id;
  const s = layout.steer;
  // A thumb finds the strip by feel: all the way to the edge of the screen on its left and down, a little above it.
  if (x >= 0 && x <= s.x + s.w + pad && y >= s.y - 2 * pad && y <= layout.height) return 'steer';
  return null;
}

/**
 * How far the car turns for a slide of the thumb, from 1 (gentle: it takes a long slide) to 5 (quick). The game bends what the bar
 * gives it once more (`TUNING.steerExpo`), so a level is a way of reading the bar before that.
 */
export type SteerLevel = 1 | 2 | 3 | 4 | 5;
export const STEER_LEVELS: readonly SteerLevel[] = [1, 2, 3, 4, 5];
/** 5 is the bar as it first was, which was found too quick on a phone; the middle one is where it starts. */
export const DEFAULT_STEER_LEVEL: SteerLevel = 3;

interface SteerFeel {
  /** How far the thumb goes for full lock, as a share of half the bar: 1 is the end of the bar. */
  reach: number;
  /** How much gentler the middle is than the ends: 1 answers in proportion to the thumb. */
  curve: number;
}

/** Each level steers less than the one above it for the same place of the thumb: about 14% less a step, 28% less at the middle one, and half as much at the first. */
const STEER_FEEL: Readonly<Record<SteerLevel, SteerFeel>> = {
  1: { reach: 1, curve: 1.2 },
  2: { reach: 1, curve: 1 },
  3: { reach: 0.9, curve: 1 },
  4: { reach: 0.8, curve: 1 },
  5: { reach: 0.72, curve: 1 },
};

/** A level read from what was saved: a whole number from 1 to 5, and the usual one for anything else. */
export function steerLevel(value: unknown): SteerLevel {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? (value as SteerLevel) : DEFAULT_STEER_LEVEL;
}

/** The level a step away: the arrows stop at the ends, and a tap goes round (`wrap`). */
export function stepSteerLevel(level: SteerLevel, dir: number, wrap: boolean): SteerLevel {
  const n = STEER_LEVELS.length;
  const to = level + Math.sign(dir);
  return steerLevel(wrap ? ((to - 1 + n) % n) + 1 : Math.min(n, Math.max(1, to)));
}

/** The middle of the strip that does not steer, as a share of how far the thumb goes for full lock. */
const STEER_DEAD = 0.06;

/** From -1 (full left) to 1 (full right): where a finger is along the strip, as the level says it is read. */
export function steerValue(strip: Rect, x: number, level: SteerLevel = DEFAULT_STEER_LEVEL): number {
  const feel = STEER_FEEL[steerLevel(level)];
  const half = strip.w / 2;
  const v = (x - (strip.x + half)) / (half * feel.reach);
  const a = Math.abs(v);
  if (a < STEER_DEAD) return 0;
  return Math.sign(v) * Math.pow(Math.min(1, (a - STEER_DEAD) / (1 - STEER_DEAD)), feel.curve);
}

/** Whether this screen is played by touch: not at all with the kill switch, always with `?touch`, and otherwise as the setting says (`auto` is a screen whose main pointer is a finger). */
export type TouchSetting = 'auto' | 'on' | 'off';

export function touchWanted(featureOn: boolean, setting: TouchSetting, coarsePointer: boolean, inAddress: boolean): boolean {
  if (!featureOn) return false;
  if (inAddress) return true;
  return setting === 'on' || (setting === 'auto' && coarsePointer);
}

export interface TouchHost {
  /** The controls as they are laid out now, or null while there are none to touch (a menu, a race with nobody to drive). */
  layout(): TouchLayout | null;
  /** A tap button was touched. */
  tap(id: TapButton): void;
}

interface Finger {
  /** What the finger holds: a button that is held (`HoldButton`), a button that was tapped, the strip, or nothing. */
  control: TouchId | null;
  x: number;
  y: number;
}

const isHold = (id: TouchId | null): id is HoldButton => id !== null && (HOLD_BUTTONS as readonly string[]).includes(id);

/** The fingers on the screen and what each of them is doing. */
export class TouchInput {
  private readonly fingers = new Map<number, Finger>();
  private steerFinger: number | null = null;

  constructor(private readonly host: TouchHost) {}

  /** A finger touched down at (x, y): true when a control took it, so the touch is not for anything else. */
  down(id: number, x: number, y: number): boolean {
    const layout = this.host.layout();
    if (!layout) return false;
    const control = controlAt(layout, x, y);
    if (!control) return false;
    if (control === 'steer') {
      // One thumb steers: a second finger on the strip is taken, and does nothing.
      if (this.steerFinger === null) {
        this.steerFinger = id;
        this.fingers.set(id, { control, x, y });
      }
      return true;
    }
    this.fingers.set(id, { control, x, y });
    if (!isHold(control)) this.host.tap(control);
    return true;
  }

  move(id: number, x: number, y: number): void {
    const finger = this.fingers.get(id);
    if (!finger) return;
    finger.x = x;
    finger.y = y;
    // A thumb rolling from one button to the next takes the next, and one that slides off every button lets go.
    if (isHold(finger.control) || finger.control === null) {
      const layout = this.host.layout();
      const now = layout ? controlAt(layout, x, y) : null;
      finger.control = isHold(now) ? now : null;
    }
  }

  up(id: number): void {
    if (this.steerFinger === id) this.steerFinger = null;
    this.fingers.delete(id);
  }

  /** Every finger lets go: the race was paused, the page was hidden, the controls went away. */
  cancel(): void {
    this.fingers.clear();
    this.steerFinger = null;
  }

  /** Whether a finger is on this button right now. */
  held(button: HoldButton): boolean {
    for (const f of this.fingers.values()) if (f.control === button) return true;
    return false;
  }

  /** Whether this control is being touched (for drawing it pressed): a button, a tap that has not been lifted, or the strip. */
  pressed(id: TouchId): boolean {
    if (id === 'steer') return this.steerFinger !== null;
    for (const f of this.fingers.values()) if (f.control === id) return true;
    return false;
  }

  /** From -1 to 1 while a finger is on the strip, and null while none is; `level` is how gently it is read (see `SteerLevel`). */
  steer(level: SteerLevel = DEFAULT_STEER_LEVEL): number | null {
    const x = this.fingerX();
    const layout = this.host.layout();
    return x === null || !layout ? null : steerValue(layout.steer, x, level);
  }

  /** Where the finger on the strip is, along the screen. */
  fingerX(): number | null {
    return this.steerFinger === null ? null : (this.fingers.get(this.steerFinger)?.x ?? null);
  }

  /** The car goes by itself, except while the brake is held. */
  accelerating(): boolean {
    return !this.held('brake');
  }
}
