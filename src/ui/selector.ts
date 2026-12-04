import { append, clear, h } from './dom';

export interface Selector {
  el: HTMLElement;
  refresh: () => void;
  step: (dir: number) => void;
}

/** A menu row that cycles through choices: a label, an arrow each side and the current value between them. */
export function selector(label: string, render: () => (string | Node)[], step: (dir: number) => void): Selector {
  const value = h('div', { class: 'sel-value' });
  const arrow = (dir: number, glyph: string): HTMLElement =>
    h('button', {
      class: 'arrow',
      type: 'button',
      tabindex: -1,
      onclick: (e: Event) => {
        e.stopPropagation();
        step(dir);
        (e.currentTarget as HTMLElement).blur();
      },
    }, glyph);
  const el = h('div', { class: 'row selector' }, h('span', { class: 'row-label' }, label), arrow(-1, '◀'), value, arrow(1, '▶'));
  const refresh = (): void => {
    clear(value);
    append(value, render());
  };
  refresh();
  return { el, refresh, step };
}
