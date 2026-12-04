import type { Action } from '../core/input';

export interface MenuItem {
  el: HTMLElement;
  onActivate?: () => void;
  onLeft?: () => void;
  onRight?: () => void;
  disabled?: boolean;
  /** Set to false for rows that must only be selected, not activated, by a mouse click (e.g. a text field). */
  activateOnClick?: boolean;
  onFocus?: (focused: boolean) => void;
}

export type MenuSound = (kind: 'move' | 'select' | 'error') => void;

/** Keyboard (and mouse) driven vertical list. Selection is drawn by toggling the "selected" class. */
export class Menu {
  readonly items: MenuItem[] = [];
  index = 0;
  private pointerX = Number.NaN;
  private pointerY = Number.NaN;

  constructor(private readonly sound: MenuSound = () => undefined) {}

  /** Forgets every item and goes back to the first, for screens that rebuild their list. */
  clear(): void {
    this.items.length = 0;
    this.index = 0;
  }

  add(item: MenuItem): MenuItem {
    const i = this.items.length;
    this.items.push(item);
    item.el.classList.add('menu-item');
    // Browsers emit a synthetic mousemove when content appears or scrolls under a resting pointer.
    // Only a real movement may change the selection, so the keyboard stays in charge.
    item.el.addEventListener('mousemove', (e) => {
      const first = Number.isNaN(this.pointerX);
      const moved = !first && Math.hypot(e.clientX - this.pointerX, e.clientY - this.pointerY) >= 4;
      if (first || moved) {
        this.pointerX = e.clientX;
        this.pointerY = e.clientY;
      }
      if (moved && !item.disabled && this.index !== i) this.select(i, true);
    });
    item.el.addEventListener('click', (e) => {
      this.select(i, false);
      if (item.activateOnClick !== false) this.activate();
      (e.currentTarget as HTMLElement).blur();
    });
    if (i === 0) this.select(0, false, true);
    return item;
  }

  select(i: number, audible = true, force = false): void {
    if (!this.items.length) return;
    const next = ((i % this.items.length) + this.items.length) % this.items.length;
    if (next === this.index && !force) return;
    const prev = this.items[this.index];
    prev?.el.classList.remove('selected');
    prev?.onFocus?.(false);
    this.index = next;
    const cur = this.items[next]!;
    cur.el.classList.add('selected');
    cur.onFocus?.(true);
    cur.el.scrollIntoView({ block: 'nearest' });
    if (audible) this.sound('move');
  }

  private move(dir: number): void {
    if (!this.items.length) return;
    let i = this.index;
    for (let n = 0; n < this.items.length; n++) {
      i = (i + dir + this.items.length) % this.items.length;
      if (!this.items[i]!.disabled) break;
    }
    this.select(i);
  }

  activate(): void {
    const item = this.items[this.index];
    if (!item) return;
    if (item.disabled || !item.onActivate) {
      this.sound('error');
      return;
    }
    item.onActivate();
  }

  handle(action: Action): boolean {
    const item = this.items[this.index];
    switch (action) {
      case 'up':
        this.move(-1);
        return true;
      case 'down':
        this.move(1);
        return true;
      case 'left':
        if (item?.onLeft) {
          item.onLeft();
          return true;
        }
        return false;
      case 'right':
        if (item?.onRight) {
          item.onRight();
          return true;
        }
        return false;
      case 'confirm':
        this.activate();
        return true;
      default:
        return false;
    }
  }
}
