import { BUILD } from '../core/build';
import type { Action } from '../core/input';
import { ROUNDS, nextRound, seasonOver } from '../game/championship';
import { entryFor } from '../game/roster';
import { clear, h } from './dom';
import { Menu } from './menu';
import type { AppApi, Screen } from './types';

/** Where the other games of the collection are. */
const COLLECTION_URL = 'https://pietrorosa77.github.io/tank-arena/arcade/';

export function createTitleScreen(app: AppApi): Screen {
  const menu = new Menu((k) => app.sfx(k));
  const list = h('div', { class: 'menu' });

  const addButton = (label: string, sub: string | null, onActivate: () => void): void => {
    const el = h('button', { class: 'btn big', type: 'button' }, h('span', { class: 'btn-label' }, label), sub ? h('span', { class: 'btn-sub' }, sub) : null);
    list.append(el);
    menu.add({
      el,
      onActivate: () => {
        app.sfx('select');
        onActivate();
      },
    });
  };

  /** Draws the list of buttons. It is drawn again when an overlay closes, because what the save holds may have changed under it. */
  const build = (): void => {
    clear(list);
    menu.clear();
    const saved = app.savedSeason();
    if (saved) {
      const who = entryFor(saved.settings.driver);
      const where = seasonOver(saved) ? 'Season complete' : `Round ${nextRound(saved) + 1} of ${ROUNDS}`;
      addButton('CONTINUE', `${where}  ·  ${who.driver.name}  ·  ${who.team.name}`, () => app.continueSeason());
    }
    addButton('NEW CHAMPIONSHIP', `${ROUNDS} Grands Prix  ·  22 cars`, () => app.openSetup('season'));
    addButton('QUICK RACE', 'one race on a circuit you pick', () => app.openSetup('race'));
    addButton('HOW TO PLAY', null, () => app.openHelp());
    addButton('SETTINGS', app.touchOn() ? 'sound  ·  music  ·  touch' : 'sound  ·  music  ·  game pad', () => app.openSettings());
    addButton('BACK TO GAME COLLECTION', null, () => window.location.assign(COLLECTION_URL));
    addButton('CREDITS', null, () => app.openCredits());
  };
  build();

  const rebuild = (): void => {
    const keep = menu.index;
    build();
    menu.select(Math.min(keep, menu.items.length - 1), false, true);
  };

  const pad = app.padName();
  const el = h(
    'div',
    { class: 'screen title' },
    h('div', { class: 'logo' }, h('span', { class: 'logo-top' }, 'F1'), h('span', { class: 'logo-bottom' }, 'FEEVER')),
    h('p', { class: 'tagline' }, '22 cars. 26 circuits. Rain, night and one title.'),
    list,
    h('p', { class: 'hint' }, h('span', { class: 'kbd' }, pad ? `Game pad ready  ·  stick or D-pad select  ·  A confirm` : '↑ ↓ select   ·   ENTER confirm'), h('span', { class: 'build' }, `build ${BUILD}`)),
  );

  return { el, onAction: (action: Action) => menu.handle(action), onResume: rebuild };
}

export function createHelpScreen(app: AppApi): Screen {
  /** Played with fingers: the controls on this page are the buttons on the screen, not keys. */
  const touch = app.touchOn();
  const key = (k: string): HTMLElement => h('kbd', null, k);
  const row = (keys: HTMLElement[], text: string): HTMLElement =>
    h('div', { class: 'help-row' }, h('div', { class: 'help-keys' }, ...keys), h('div', { class: 'help-text' }, text));

  const close = (): void => {
    app.sfx('back');
    app.closeOverlay();
  };
  const back = h('button', { class: 'btn', type: 'button', onclick: close }, 'BACK');
  const menu = new Menu((k) => app.sfx(k));
  menu.add({ el: back, onActivate: close });

  const el = h(
    'div',
    { class: 'screen help' },
    h(
      'div',
      { class: 'panel wide' },
      h('div', { class: 'panel-head' }, h('h2', null, 'HOW TO PLAY')),
      h(
        'div',
        { class: 'help-grid' },
        h(
          'div',
          null,
          h('h3', null, 'CONTROLS'),
          ...(touch
            ? [
                row([key('AUTO')], 'The car accelerates by itself'),
                row([key('SLIDE')], 'Slide your left thumb along the bar to steer: the further from the middle, the harder the wheels turn'),
                row([key('BRAKE')], 'Hold it to slow down, then reverse'),
                row([key('PIT')], 'Call the car into the pits at the end of the lap (tap again to cancel)'),
                row([key('TYRES')], 'Choose the tyres that will be fitted at the stop'),
                row([key('RESET')], 'Put your car back on the road'),
                row([key('❚❚')], 'Pause'),
                h('p', { class: 'help-note' }, 'The game is best with the phone on its side. If the steering is too quick or too slow, change TOUCH SENSITIVITY in SETTINGS (or SENSITIVITY in the pause menu). TOUCH CONTROLS in SETTINGS turns all this off, for a keyboard or a game pad.'),
              ]
            : [
                row([key('W'), key('↑')], 'Accelerate'),
                row([key('S'), key('↓')], 'Brake, then reverse'),
                row([key('A'), key('D'), key('←'), key('→')], 'Steer left and right'),
                row([key('B'), key('SPACE')], 'Call the car into the pits at the end of the lap (press again to cancel)'),
                row([key('T')], 'Choose the tyres that will be fitted at the stop'),
                row([key('R')], 'Put your car back on the road'),
                row([key('P'), key('ESC')], 'Pause'),
                row([key('M')], 'Sound on / off'),
                row([key('F')], 'Show the frame rate'),
                h('h3', null, 'GAME PAD'),
                row([key('RT')], 'Accelerate'),
                row([key('LT')], 'Brake, then reverse'),
                row([key('STICK'), key('D-PAD')], 'Steer, and move around the menus'),
                row([key('Y')], 'Call the pit stop'),
                row([key('X')], 'Choose the pit tyres'),
                row([key('BACK')], 'Reset the car'),
                row([key('START')], 'Pause'),
                row([key('A'), key('B')], 'Confirm and go back in the menus'),
                h('p', { class: 'help-note' }, 'Any game pad with the standard layout (Xbox, PlayStation, Switch) works as soon as you touch it. It rumbles when you hit something (PAD RUMBLE in SETTINGS).'),
              ]),
        ),
        h(
          'div',
          null,
          h('h3', null, 'THE RACE'),
          h('ul', { class: 'rules' },
            h('li', null, 'CHAMPIONSHIP: the 23 Grands Prix of the season in the order of the calendar, with the real teams and drivers. Points go to the first ten (25, 18, 15, 12, 10, 8, 6, 4, 2, 1), and the season is saved after each race: CONTINUE picks it up where you left it.'),
            h('li', null, 'QUICK RACE: one race on any of the 26 circuits. Nothing is saved.'),
            h('li', null, 'TYRES: SOFT grips the most and wears out the fastest, HARD lasts, MEDIUM is in between. WET tyres are the only ones that grip in the rain, and they melt on a dry road. The tyre bar on your dashboard shows what is left.'),
            h('li', null, `PIT STOPS: ${touch ? 'tap PIT' : 'press the pit key'} and the car comes into the pit lane at the end of the lap: you do not need to steer in. It stops in the box of your team for new tyres and repairs (the more damaged the car, the longer it takes), then drives out. The speed limit in the pit lane is the limiter of the HUD, and the cars there do not collide.`),
            h('li', null, 'RAIN: the road is wet, the cars slide and brake later, the rain lights at the back are on, and spray hangs behind the cars. Fit WET tyres. Set WEATHER to RAIN (or AUTO, where each circuit has its own chances) in the setup.'),
            h('li', null, `NIGHT: the Grands Prix that are run under the lights at night are dark here too: floodlights along the road, headlights and brake lights. Set TIME OF DAY to NIGHT for every race, or switch NIGHT MODE in the pause menu during a race. Add ?night to the address to try it.`),
            h('li', null, 'SLIPSTREAM: stay close behind a car on a straight and you get its wake: a little more speed and acceleration. The SLIPSTREAM badge on the dashboard says you are in it.'),
            h('li', null, 'DAMAGE: knocks take armour off the car and it slows down; it never breaks. The pit crew repairs it all.'),
            h('li', null, 'DRIVING AIDS (on by default, in SETTINGS) brake for you when you are about to overshoot a corner. TRACK WIDTH in the setup gives you more or less room to race: the circuits are the real ones, redrawn wider and gentler for an arcade car.'),
            h('li', null, 'WINGS and SUSPENSION in the setup trade top speed for grip, and the kerbs for the road. The grandstands, the Suzuka bridge and the pit lane are all there to look at.'),
          ),
        ),
      ),
      h('div', { class: 'actions' }, back),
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
