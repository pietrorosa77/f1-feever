import type { Action } from '../core/input';
import { h } from './dom';
import { fullscreenAvailable, inFullscreen, setFullscreen } from './fullscreen';
import { Menu } from './menu';
import { addSteeringRow } from './steeringRow';
import type { AppApi, Screen } from './types';

export function createPauseScreen(app: AppApi, opts: { quick: boolean; session?: boolean }): Screen {
  const menu = new Menu((k) => app.sfx(k));
  const list = h('div', { class: 'menu' });

  const add = (label: string, fn: () => void, sound: 'select' | 'back' = 'select'): HTMLElement => {
    const el = h('button', { class: 'btn', type: 'button' }, label);
    list.append(el);
    menu.add({
      el,
      onActivate: () => {
        app.sfx(sound);
        fn();
      },
    });
    return el;
  };

  add('RESUME', () => app.resume());
  // A qualifying session can be ended here: the rest of it is run at once, and the grid it makes is shown.
  if (opts.session) add('END SESSION', () => app.endSession());
  add(opts.session ? 'RESTART SESSION' : 'RESTART RACE', () => app.restartRace());
  // What a thumb has to say is how gently the steering bar is read.
  if (app.touchOn()) addSteeringRow(app, list, menu, { label: 'SENSITIVITY' });

  const toggle = (label: string, get: () => boolean, set: (on: boolean) => void): void => {
    const btn = h('button', { class: 'btn', type: 'button' });
    const refresh = (): void => {
      btn.textContent = `${label}: ${get() ? 'ON' : 'OFF'}`;
    };
    const flip = (): void => {
      set(!get());
      app.sfx('select');
      refresh();
    };
    refresh();
    list.append(btn);
    menu.add({ el: btn, onActivate: flip, onLeft: flip, onRight: flip });
  };
  toggle('SOUND', () => app.settings().sound, (on) => app.setSettings({ sound: on }));
  toggle('MUSIC', () => app.settings().music, (on) => app.setSettings({ music: on }));
  toggle('DRIVING AIDS', () => app.settings().aids, (on) => app.setSettings({ aids: on }));
  // Night mode only changes how the race looks, so it can be switched here and seen at once.
  toggle('NIGHT MODE', () => app.nightOn(), (on) => app.setNight(on));

  // With fingers on the screen the address bar is room the road could have: the game can take the whole screen, and turn it on its side.
  const screenChanged = (): void => fullscreenButton?.refresh();
  const fullscreenButton = app.touchOn() && fullscreenAvailable() ? addFullscreen() : null;
  if (fullscreenButton) document.addEventListener('fullscreenchange', screenChanged);

  function addFullscreen(): { refresh: () => void } {
    const btn = h('button', { class: 'btn', type: 'button' });
    const refresh = (): void => {
      btn.textContent = `FULLSCREEN: ${inFullscreen() ? 'ON' : 'OFF'}`;
    };
    refresh();
    list.append(btn);
    menu.add({
      el: btn,
      onActivate: () => {
        app.sfx('select');
        void setFullscreen(!inFullscreen()).then(refresh);
      },
    });
    return { refresh };
  }

  add(opts.quick ? 'QUIT TO MENU' : 'QUIT TO MENU (SEASON IS SAVED)', () => app.toTitle(), 'back');

  const el = h('div', { class: 'screen pause' }, h('div', { class: 'panel' }, h('h2', null, 'PAUSED'), list, h('p', { class: 'hint kbd' }, 'ESC to resume')));

  return {
    el,
    onAction: (action: Action) => {
      if (action === 'pause') {
        app.resume();
        return true;
      }
      return menu.handle(action);
    },
    dispose: () => document.removeEventListener('fullscreenchange', screenChanged),
  };
}
