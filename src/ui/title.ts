import { BUILD } from '../core/build';
import type { Action } from '../core/input';
import { ROUNDS } from '../game/championship';
import { ROAD_CARS, STOP_PENALTY } from '../game/data';
import { RETIRE_AGE } from '../game/roster';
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
    const saved = app.careerSummary();
    if (saved) {
      const where = saved.over ? 'Season complete' : `Round ${saved.round + 1} of ${ROUNDS}`;
      addButton('CONTINUE', `${saved.year}  ·  ${where}  ·  ${saved.driver}  ·  ${saved.team}`, () => app.continueSeason());
    }
    addButton('NEW CAREER', `${ROUNDS} Grands Prix a season  ·  transfers`, () => app.openSetup('season'));
    addButton('QUICK RACE', 'one race on a circuit you pick', () => app.openSetup('race'));
    addButton('RECORDS & HONOURS', 'lap records  ·  champions', () => app.openRecords());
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
                row([key('BOOST')], 'Hold it to deploy electrical power while the battery has charge'),
                row([key('PIT')], 'Call the car into the pits at the end of the lap (tap again to cancel). In a qualifying session it sends the car out of the garage'),
                row([key('TYRES')], 'Choose the tyres that will be fitted at the stop'),
                row([key('RESET')], 'Put your car back on the road'),
                row([key('❚❚')], 'Pause'),
                h('p', { class: 'help-note' }, 'The game is best with the phone on its side. If the steering is too quick or too slow, change TOUCH SENSITIVITY in SETTINGS (or SENSITIVITY in the pause menu). TOUCH CONTROLS in SETTINGS turns all this off, for a keyboard or a game pad.'),
              ]
            : [
                row([key('W'), key('↑')], 'Accelerate'),
                row([key('S'), key('↓')], 'Brake, then reverse'),
                row([key('A'), key('D'), key('←'), key('→')], 'Steer left and right'),
                row([key('SPACE'), key('SHIFT')], 'Hold it to deploy electrical power while the battery has charge'),
                row([key('B')], 'Call the car into the pits at the end of the lap (press again to cancel). In a qualifying session it sends the car out of the garage'),
                row([key('T')], 'Choose the tyres that will be fitted at the stop'),
                row([key('R')], 'Put your car back on the road'),
                row([key('ENTER')], 'In the garage of a qualifying session: end it (press twice). After your race, or when you are out of it: the results'),
                row([key('P'), key('ESC')], 'Pause'),
                row([key('M')], 'Sound on / off'),
                row([key('F')], 'Show the frame rate'),
                h('h3', null, 'GAME PAD'),
                row([key('RT')], 'Accelerate'),
                row([key('LT')], 'Brake, then reverse'),
                row([key('STICK'), key('D-PAD')], 'Steer, and move around the menus'),
                row([key('RB'), key('LB')], 'Deploy the battery'),
                row([key('Y')], 'Call the pit stop (or leave the garage)'),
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
            h('li', null, `CAREER: name your pilot, choose their age, and take a seat with a team from the back of the grid. Race ${ROUNDS} Grands Prix a season alongside the rest of the 2026 field. Points go to the first ten (25, 18, 15, 12, 10, 8, 6, 4, 2, 1), and CONTINUE picks up your saved career. A season ends with two titles, the DRIVERS' and the CONSTRUCTORS' (the car builders'), the points of a team being those of its two drivers.`),
            h('li', null, `WINTER: between two seasons the grid changes. Drivers who are ${RETIRE_AGE} or more retire, and young drivers with new names come up. Those whose contract is over move to the teams that want them (the best teams choose first), and the teams build next year's cars, some better and some worse than before. When your own contract is over, you choose your next team among the offers you get (the better your season, the better the offers); if your driver retires, you choose his successor.`),
            h('li', null, 'QUICK RACE: one race on any of the 26 circuits, with the drivers of 2026. Nothing is saved, apart from the records.'),
            h('li', null, 'RECORDS: every circuit has a LAP RECORD (the fastest lap of a race) and a POLE RECORD (the fastest of a qualifying session), under the circuit when you choose it, on the dashboard in the race, and in the results when one falls. The computer drivers can break them too. RECORDS & HONOURS on the title screen has the book of the 26 circuits, and the HALL OF FAME with the champions of your career.'),
            h('li', null, 'QUALIFYING: before the race there is a five-minute session. Your car waits in its bay in the pit lane while the PIT EXIT TRAFFIC monitor counts the cars on the track and in the pits, and tells you how near the cars are in time to the moment you would be at the pit exit. Pick tyres (the soft ones are the quickest), go out, make an out lap, then one timed lap, and come back in. Cold tyres do not grip: on the out lap swing the car from side to side on the straights and brake hard now and then, as the real drivers do, until the temperature bar on the dashboard is in the green. A lap that has begun when the flag falls still counts. The grid of the race is the order of the best laps; with no time you start last. Set QUALIFYING to SKIP in the setup to go straight to a grid made from the pace of the cars.'),
            h('li', null, 'STARTING GRID: check whether the race starts dry or in the rain, then use START TYRES to pick your compound. You can change it as often as you like, even if you skipped qualifying. The countdown only starts when you choose START RACE.'),
            h('li', null, 'TYRES: SOFT grips the most and wears out the fastest, HARD lasts and is the slowest, MEDIUM is in between: over a Grand Prix the choice shows in the lap times. The tyres must suit the weather, too. In the rain only WET tyres grip: on slicks a car loses a third of its pace or more and slides in every corner. And WET tyres on a dry road are slow and melt. A set wears in proportion to the distance of the race (not to the laps you have run), so a long Grand Prix asks for tyres tough enough. The tyre bar on your dashboard shows what is left. TYRE TEMP is how warm they are: they only grip in the green. Cold ones (a new set, after a stop, a gentle out lap) slide and brake worse until the corners, the brakes and the sliding warm them; too hot, and they wear out faster.'),
            h('li', null, `PIT STOPS: in every race of two laps or more a stop for tyres is compulsory: finish without one and ${STOP_PENALTY} seconds are added to your time. ${touch ? 'Tap PIT' : 'Press the pit key'} and the car comes into the pit lane at the end of the lap: you do not need to steer in. It stops in the box of your team for new tyres and repairs (the more damaged the car, the longer it takes), then drives out. The star under the tyres on the pit panel is the set the pit wall advises. The speed limit in the pit lane is the limiter of the HUD, and the cars there follow one another and do not collide.`),
            h('li', null, 'OIL AND DEBRIS: a car that is badly damaged leaves oil behind it, the marshals sometimes miss a spill, and a hard crash drops pieces of the cars on the road. Drive over one and you spin (a piece of car damages yours too). The computer drivers go round them, and so can you: the OIL AHEAD / DEBRIS AHEAD badge warns you, and they show on the map.'),
            h('li', null, 'ACTIVE AERODYNAMICS: on a straight with the throttle down the wings open by themselves (X on the dashboard): less drag, more top speed, less grip. They close for the corners and the brakes (Z), and stay shut in the rain.'),
            h('li', null, 'ERS AND OVERTAKING: charge the battery by braking or lifting, then hold BOOST on throttle to deploy electrical power. Cross the purple detection point on the minimap within one second of a car ahead on the same lap to unlock extra deployment for the next lap. The dash shows OVERTAKE READY before you use it and OVERTAKE ACTIVE while deploying. The timing check is race-only.'),
            h('li', null, 'RAIN: AUTO weather gives mostly dry races, with occasional wet starts or mid-race showers. New setups start in AUTO; choose DRY or RAIN to force it. You can change WEATHER in the career paddock at any round. When it rains, only WET tyres grip: slicks slide wide and can spin in corners. Watch for dark clouds and stop for wets when the road gets slippery. ?rain forces a wet start and ?shower forces a shower in a race that starts dry.'),
            h('li', null, `NIGHT: the Grands Prix that are run under the lights at night are dark here too: floodlights along the road, headlights and brake lights. Set TIME OF DAY to NIGHT for every race, or switch NIGHT MODE in the pause menu during a race. Add ?night to the address to try it.`),
            h('li', null, 'SLIPSTREAM: stay close behind a car on a straight and you get its wake (the lines behind every fast car): more speed and acceleration. The SLIPSTREAM badge on the dashboard says you are in it.'),
            h('li', null, `CRASHES: knocks take armour off the car and it slows down (the pit crew repairs it all). But a really hard knock, from about 200 km/h against a barrier or another car (and the likelier the more hurt the car already is), can tear a wheel off or break the steering. The car cannot go on: YOU ARE OUT, and with no points (DNF) the race is over for you. It carries on without you until you ${touch ? 'tap RESULTS' : 'press ENTER'} to see the results. The computer drivers can crash out too, and their wrecks are on the road for a few seconds. Take the first corners with care: the grid is roomy, but 22 cars still have to get through the first bend.`),
            h('li', null, 'ENGINES: in Career, choose a fresh or used engine in the paddock. Wear costs speed and acceleration. Reuse costs nothing; the fifth new engine costs ten grid places, and each further new engine costs five. A blown engine ends that race and cannot be reused. A championship season has at most one random engine failure across the whole grid, and qualifying has none.'),
            h('li', null, 'FUEL: there is no refuelling in a race. A car starts with the load the setup says (FUEL LOAD: LEAN, STANDARD or FULL), and fuel is weight: the lighter the car, the faster it goes, so it quickens as the fuel burns off. The FUEL gauge on your dashboard shows the tank, a white tick where the flag needs it to be, and the laps you have to spare. LEAN is the quickest, but it has to be saved to get to the flag (lift and coast, and keep off the boost); a car that runs out of fuel is OUT. In qualifying the tank lasts about four laps and a half: come in before it runs dry.'),
            h('li', null, `DRIVING AIDS (on by default, in SETTINGS) brake for you when you are about to overshoot a corner. The road is normally ${ROAD_CARS} car widths across, and the cars are fast: a flat-out car is over 300 km/h, and it does ten of its own lengths in a second.`),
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
