import { STEER_LEVELS, stepSteerLevel } from '../core/touch';
import { clear, h } from './dom';
import type { Menu } from './menu';
import type { AppApi } from './types';

/**
 * A row of a menu that says how gently the steering bar is read, from 1 to 5 (see `SteerLevel`). A tap goes round, and the arrows stop at
 * the ends. The new level is kept at once, so in the pause menu it is felt as soon as the race goes on.
 */
export function addSteeringRow(app: AppApi, list: HTMLElement, menu: Menu, opts: { label: string; note?: string }): void {
  const el = h('button', { class: opts.note ? 'btn stack' : 'btn', type: 'button' });
  const refresh = (): void => {
    const text = `${opts.label}: ${app.settings().touchSteer} / ${STEER_LEVELS.length}`;
    if (!opts.note) {
      el.textContent = text;
      return;
    }
    clear(el);
    el.append(h('span', { class: 'btn-label' }, text), h('span', { class: 'btn-sub' }, opts.note));
  };
  const step = (dir: number, wrap: boolean): void => {
    const was = app.settings().touchSteer;
    const to = stepSteerLevel(was, dir, wrap);
    if (to === was) return;
    app.setSettings({ touchSteer: to });
    app.sfx(wrap ? 'select' : 'move');
    refresh();
  };
  refresh();
  list.append(el);
  menu.add({ el, onActivate: () => step(1, true), onLeft: () => step(-1, false), onRight: () => step(1, false) });
}
