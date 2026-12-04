import type { Action } from '../core/input';
import type { TouchSetting } from '../core/touch';
import { clear, h } from './dom';
import { Menu } from './menu';
import { addSteeringRow } from './steeringRow';
import type { AppApi, Screen } from './types';

/** What the setting for touch controls is called, and what it does. */
const TOUCH_CHOICES: readonly { setting: TouchSetting; label: string; note: string }[] = [
  { setting: 'auto', label: 'AUTO', note: 'buttons on the screen when this screen is a phone or a tablet' },
  { setting: 'on', label: 'ON', note: 'always buttons on the screen' },
  { setting: 'off', label: 'OFF', note: 'keyboard and game pad only' },
];

/** Sound, music, driving aids, pad rumble, touch controls, and a word on the game pad. */
export function createSettingsScreen(app: AppApi): Screen {
  const menu = new Menu((k) => app.sfx(k));
  const list = h('div', { class: 'menu' });

  const toggle = (label: string, key: 'sound' | 'music' | 'aids' | 'rumble'): void => {
    const el = h('button', { class: 'btn', type: 'button' });
    const refresh = (): void => {
      el.textContent = `${label}: ${app.settings()[key] ? 'ON' : 'OFF'}`;
    };
    const flip = (): void => {
      app.setSettings({ [key]: !app.settings()[key] });
      app.sfx('select');
      refresh();
    };
    refresh();
    list.append(el);
    menu.add({ el, onActivate: flip, onLeft: flip, onRight: flip });
  };
  toggle('SOUND', 'sound');
  toggle('MUSIC', 'music');
  toggle('DRIVING AIDS', 'aids');
  toggle('PAD RUMBLE', 'rumble');

  // Playing with fingers: by itself on a phone or a tablet, or as the player says. Not offered to a screen with nothing to touch
  // (unless it is being played that way anyway: a link with ?touch in it, or a setting already made).
  if (navigator.maxTouchPoints > 0 || app.touchOn() || app.settings().touch !== 'auto') {
    const touchEl = h('button', { class: 'btn stack', type: 'button' });
    const refreshTouch = (): void => {
      const now = TOUCH_CHOICES.find((c) => c.setting === app.settings().touch) ?? TOUCH_CHOICES[0]!;
      clear(touchEl);
      touchEl.append(h('span', { class: 'btn-label' }, `TOUCH CONTROLS: ${now.label}`), h('span', { class: 'btn-sub' }, now.note));
    };
    const stepTouch = (dir: number): void => {
      const at = TOUCH_CHOICES.findIndex((c) => c.setting === app.settings().touch);
      app.setSettings({ touch: TOUCH_CHOICES[(Math.max(0, at) + dir + TOUCH_CHOICES.length) % TOUCH_CHOICES.length]!.setting });
      app.sfx('select');
      refreshTouch();
    };
    refreshTouch();
    list.append(touchEl);
    menu.add({ el: touchEl, onActivate: () => stepTouch(1), onLeft: () => stepTouch(-1), onRight: () => stepTouch(1) });
    // How far the car turns for a slide of the thumb, which is the thing a phone player finds too much or too little.
    addSteeringRow(app, list, menu, { label: 'TOUCH SENSITIVITY', note: 'how far the car turns for a slide of the thumb: less is gentler' });
  }

  const close = (): void => {
    app.sfx('back');
    app.closeOverlay();
  };
  const backEl = h('button', { class: 'btn', type: 'button' }, 'BACK');
  list.append(backEl);
  menu.add({ el: backEl, onActivate: close });

  const pad = app.padName();
  const el = h(
    'div',
    { class: 'screen settings' },
    h(
      'div',
      { class: 'panel' },
      h('h2', null, 'SETTINGS'),
      list,
      h('p', { class: 'pad-note' }, pad ? `Game pad found: ${pad}` : 'No game pad found: connect one and press a button on it.'),
      h('p', { class: 'hint kbd' }, '↑ ↓ select   ·   ← → change   ·   ENTER confirm'),
    ),
  );

  return {
    el,
    onAction: (action: Action) => {
      if (action === 'pause' || action === 'back') {
        close();
        return true;
      }
      return menu.handle(action);
    },
  };
}
