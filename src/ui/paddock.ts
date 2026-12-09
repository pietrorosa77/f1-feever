import type { Action } from '../core/input';
import { kmLabel } from '../game/calendar';
import { buildCircuit } from '../game/circuit';
import { ROUNDS } from '../game/championship';
import { ENGINE_POOL, FUEL_BLURBS, FUEL_LEVELS, SPRING_BLURBS, SPRING_LEVELS, TYRES, TYRE_ORDER, WING_BLURBS, WING_LEVELS } from '../game/data';
import { defaultEngine, engineChoices } from '../game/engines';
import { RETIRE_AGE, entryFor } from '../game/roster';
import { drawTrackPreview } from '../render/preview';
import { carPreviewUrl, helmetUrl, lookOf } from '../render/sprites';
import { clear, h } from './dom';
import { Menu } from './menu';
import { circuitLinks } from './links';
import { recordLines } from './records';
import { selector, type Selector } from './selector';
import { weatherSelector } from './setup';
import type { AppApi, Screen } from './types';

const wrap = (v: number, dir: number, n: number): number => (((v + dir) % n) + n) % n;

/**
 * The paddock before a Grand Prix of the championship: the circuit and the forecast, and what the pit wall can still change (the
 * tyres to start on, the engine, the wings, the suspension) before the lights.
 */
export function createPaddockScreen(app: AppApi): Screen {
  const info = app.nextRound()!;
  const { event, round } = info;
  let { conditions } = info;
  const entry = entryFor(info.settings.driver);
  const setup = { ...info.settings.setup };
  const pools = app.season()!.engines;
  const engines = engineChoices(pools, entry.driver.code);
  let engineIx = engines.indexOf(defaultEngine(engines));
  const menu = new Menu((k) => app.sfx(k));

  const canvas = h('canvas', { class: 'track-preview', width: 360, height: 200 });
  drawTrackPreview(canvas, buildCircuit(event));
  const preview = h('img', { class: 'car-preview small', alt: 'Your car' });
  const car = h('div', { class: 'driver-card' });
  const refreshCar = (): void => {
    preview.src = carPreviewUrl(lookOf(entry.team, entry.driver), 300, TYRES[setup.tyre].color);
    clear(car);
    car.append(
      h('img', { src: helmetUrl(entry.team, entry.driver, 96), alt: '' }),
      h(
        'div',
        null,
        h('b', null, entry.driver.name),
        h('small', null, `#${entry.driver.number}  ·  ${entry.team.name}  ·  age ${entry.driver.age}  ·  ${entry.driver.age >= RETIRE_AGE ? 'retires after this season' : `contract to ${entry.driver.until}`}`),
      ),
    );
  };

  const weatherPill = h('span', { class: 'pill-tag' });
  const pills = h(
    'div',
    { class: 'forecast' },
    weatherPill,
    h('span', { class: `pill-tag${conditions.night ? ' night' : ''}` }, conditions.night ? 'NIGHT' : 'DAY'),
    h('span', { class: 'pill-tag' }, `${info.settings.laps} ${info.settings.laps === 1 ? 'LAP' : 'LAPS'}`),
    h('span', { class: 'pill-tag' }, info.settings.qualifying === 'full' ? 'QUALIFYING 5 MIN' : 'GRID BY PACE'),
  );
  const advice = h('p', { class: 'setup-tip' });
  const refreshForecast = (): void => {
    const wet = conditions.weather === 'rain';
    weatherPill.textContent = wet ? 'RAIN' : 'DRY';
    weatherPill.classList.toggle('rain', wet);
    advice.textContent =
      (wet ? 'The road is wet: only WET tyres grip. A slick is a third slower or worse, and it spins.' : 'A dry road: SOFT grips most, HARD lasts longest, and WET tyres are slow and melt.') +
      (!wet && info.settings.weather === 'auto' ? ' Keep an eye on the sky: a shower can come.' : '') +
      (info.settings.laps >= 2 ? ' A pit stop for tyres is compulsory.' : '') +
      ' There is no refuelling: a lean load is quicker, but run dry and you are out.' +
      (info.settings.qualifying === 'full' ? ' Qualifying comes first: warm the tyres on the out lap, and the grid is made from the lap times.' : '');
  };
  refreshForecast();

  const tyreSel: Selector = selector(
    'START TYRES',
    () => {
      const t = TYRES[setup.tyre];
      const advised = conditions.weather === 'rain' && t.id === 'wet';
      return [h('span', { class: 'sel-inline' }, h('span', { class: 'swatch', style: `background:${t.color}` }), h('strong', null, t.name), advised ? h('span', { class: 'star' }, '  ★ for the rain') : null), h('small', null, t.blurb)];
    },
    (d) => {
      setup.tyre = TYRE_ORDER[wrap(TYRE_ORDER.indexOf(setup.tyre), d, TYRE_ORDER.length)]!;
      tyreSel.refresh();
      refreshCar();
      app.setSeasonSetup(setup);
      app.sfx('move');
    },
  );
  const weatherSel = weatherSelector(() => info.settings.weather, (weather) => {
    conditions = app.setSeasonWeather(weather);
    refreshForecast();
    tyreSel.refresh();
    app.sfx('move');
  });
  const wingSel: Selector = selector(
    'WINGS',
    () => [h('strong', null, WING_LEVELS[setup.wing]!), h('small', null, WING_BLURBS[setup.wing]!)],
    (d) => {
      setup.wing = wrap(setup.wing, d, WING_LEVELS.length);
      wingSel.refresh();
      app.setSeasonSetup(setup);
      app.sfx('move');
    },
  );
  const springSel: Selector = selector(
    'SUSPENSION',
    () => [h('strong', null, SPRING_LEVELS[setup.spring]!), h('small', null, SPRING_BLURBS[setup.spring]!)],
    (d) => {
      setup.spring = wrap(setup.spring, d, SPRING_LEVELS.length);
      springSel.refresh();
      app.setSeasonSetup(setup);
      app.sfx('move');
    },
  );
  const fuelSel: Selector = selector(
    'FUEL LOAD',
    () => [h('strong', null, FUEL_LEVELS[setup.fuel]!), h('small', null, FUEL_BLURBS[setup.fuel]!)],
    (d) => {
      setup.fuel = wrap(setup.fuel, d, FUEL_LEVELS.length);
      fuelSel.refresh();
      app.setSeasonSetup(setup);
      app.sfx('move');
    },
  );
  const engineSel = selector(
    'ENGINE',
    () => {
      const engine = engines[engineIx]!;
      const state = engine.isNew ? 'FRESH' : `${Math.round(engine.wear * 100)}% WORN`;
      return [
        h('strong', null, `#${engine.number} ${state}`),
        engine.penalty ? h('span', { class: 'tag pen' }, `${engine.penalty}-PLACE GRID DROP`)
          : h('small', null, engine.isNew ? 'introduce a new engine' : 'reuse without penalty'),
      ];
    },
    (dir) => {
      engineIx = wrap(engineIx, dir, engines.length);
      engineSel.refresh();
      app.sfx('move');
    },
  );
  const usedEngines = pools[entry.driver.code] ?? [];
  const garage = h(
    'div',
    { class: 'forecast' },
    h('span', { class: 'pill-tag' }, `ENGINES USED: ${usedEngines.length} / ${ENGINE_POOL.allowance} ALLOWED`),
    ...usedEngines.map((engine, i) => h('span', { class: 'pill-tag' }, `#${i + 1} ${engine.failed ? 'FAILED' : `${Math.round(engine.wear * 100)}% WORN`}`)),
  );
  refreshCar();

  const nextRow = (): void => {
    menu.handle('down');
  };
  const arrows = (sel: Selector): { onLeft: () => void; onRight: () => void; onActivate: () => void } => ({
    onLeft: () => sel.step(-1),
    onRight: () => sel.step(1),
    onActivate: nextRow,
  });

  const standingsBtn = h('button', { class: 'btn pill', type: 'button' }, 'STANDINGS');
  menu.add({
    el: standingsBtn,
    onActivate: () => {
      app.sfx('select');
      app.openStandings();
    },
  });
  menu.add({ el: weatherSel.el, ...arrows(weatherSel) });
  menu.add({ el: tyreSel.el, ...arrows(tyreSel) });
  menu.select(2, false);
  menu.add({ el: wingSel.el, ...arrows(wingSel) });
  menu.add({ el: springSel.el, ...arrows(springSel) });
  menu.add({ el: fuelSel.el, ...arrows(fuelSel) });
  menu.add({ el: engineSel.el, ...arrows(engineSel) });
  const startBtn = h('button', { class: 'btn big primary', type: 'button' }, info.settings.qualifying === 'full' ? 'GO TO QUALIFYING' : 'GO TO STARTING GRID');
  const backBtn = h('button', { class: 'btn', type: 'button' }, 'QUIT TO MENU');
  menu.add({
    el: startBtn,
    onActivate: () => {
      app.sfx('select');
      app.beginRound(engines[engineIx]!.number);
    },
  });
  const quit = (): void => {
    app.sfx('back');
    app.toTitle();
  };
  menu.add({ el: backBtn, onActivate: quit });

  const el = h(
    'div',
    { class: 'screen setup paddock' },
    h(
      'div',
      { class: 'panel wide' },
      h('div', { class: 'panel-head' }, h('h2', null, `ROUND ${round + 1} OF ${ROUNDS}`), h('span', { class: 'label' }, String(app.career()?.year ?? '')), standingsBtn),
      h(
        'div',
        { class: 'setup-grid' },
        h(
          'div',
          { class: 'car-card' },
          h('div', { class: 'race-card' }, canvas, h('div', { class: 'race-name' }, event.gp), h('div', { class: 'race-info' }, `${event.venue}  ·  ${event.country}  ·  ${kmLabel(event)}`), recordLines(app.records(), event), circuitLinks(event)),
          pills,
          advice,
          preview,
          car,
        ),
        h('div', { class: 'rows' }, weatherSel.el, tyreSel.el, wingSel.el, springSel.el, fuelSel.el, engineSel.el, garage, h('div', { class: 'actions' }, startBtn, backBtn)),
      ),
      h('p', { class: 'hint kbd' }, '↑ ↓ select   ·   ← → change   ·   ENTER confirm'),
    ),
  );

  return {
    el,
    // The season is saved after every race: leaving the paddock loses nothing.
    onAction: (action: Action) => {
      if (action === 'pause') {
        quit();
        return true;
      }
      return menu.handle(action);
    },
  };
}
