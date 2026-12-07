import type { Action } from '../core/input';
import { loadSetup, saveSetup } from '../core/storage';
import { CIRCUITS, kmLabel } from '../game/calendar';
import { CAREER_STARTER_TEAMS, MIN_PILOT_AGE, PILOT_NAME_LIMIT } from '../game/career';
import { buildCircuit } from '../game/circuit';
import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  FUEL_BLURBS,
  FUEL_LEVELS,
  LAP_CHOICES,
  SPRING_BLURBS,
  SPRING_LEVELS,
  TYRES,
  TYRE_ORDER,
  WING_BLURBS,
  WING_LEVELS,
} from '../game/data';
import { ROUNDS } from '../game/championship';
import { RETIRE_AGE, TEAMS, teamOf, type Team } from '../game/roster';
import { TIME_CHOICES, WEATHER_CHOICES, QUALIFYING_CHOICES, type RaceSettings } from '../game/session';
import { drawTrackPreview } from '../render/preview';
import { carPreviewUrl, helmetUrl, lookOf } from '../render/sprites';
import { append, clear, h } from './dom';
import { Menu } from './menu';
import { circuitLinks } from './links';
import { recordLines } from './records';
import { selector, type Selector } from './selector';
import type { AppApi, Screen, SetupMode } from './types';

const wrap = (v: number, dir: number, n: number): number => (((v + dir) % n) + n) % n;

/** A rating of 3 to 5 as the share of a bar: the arcade ratings of the cars run from a little under half to full. */
const barOf = (rating: number): number => Math.round(((rating - 2) / 3) * 100);

const TITLE: Record<SetupMode, string> = { season: 'NEW CAREER', race: 'QUICK RACE' };
const START: Record<SetupMode, string> = { season: 'START CAREER', race: 'CONTINUE' };

const TIME_TEXT = {
  auto: ['AUTO', 'as the real race: the night races run under the lights'],
  day: ['DAY', 'every race in daylight'],
  night: ['NIGHT', 'every race under the floodlights'],
} as const;
const WEATHER_TEXT = {
  auto: ['AUTO', 'mostly dry, with occasional rain depending on the circuit'],
  dry: ['DRY', 'always dry, with no showers'],
  rain: ['RAIN', 'always wet; use wet tyres'],
} as const;
const QUALI_TEXT = {
  full: ['FULL SESSION', 'five minutes to set a lap: the grid is made from the times'],
  skip: ['SKIP', 'go to the starting grid, set by the pace of the cars'],
} as const;

export function weatherSelector(current: () => RaceSettings['weather'], choose: (weather: RaceSettings['weather']) => void): Selector {
  const row = selector(
    'WEATHER',
    () => {
      const [label, note] = WEATHER_TEXT[current()];
      return [h('strong', null, label), h('small', null, note)];
    },
    (dir) => {
      choose(WEATHER_CHOICES[wrap(WEATHER_CHOICES.indexOf(current()), dir, WEATHER_CHOICES.length)]!);
      row.refresh();
    },
  );
  return row;
}

export function createSetupScreen(app: AppApi, startMode: SetupMode): Screen {
  const memory = loadSetup();
  let mode = startMode;
  const race: RaceSettings = { ...memory.race, setup: { ...memory.race.setup } };
  let circuitIx = Math.min(memory.circuit, CIRCUITS.length - 1);
  let teamIx = Math.max(0, TEAMS.indexOf(teamOf(race.driver)));
  let starterIx = 0;
  let pilotAge = 20;
  const menu = new Menu((k) => app.sfx(k));

  const team = (): Team => mode === 'season' ? CAREER_STARTER_TEAMS[starterIx]! : TEAMS[teamIx]!;
  const driverIx = (): number => Math.max(0, TEAMS[teamIx]!.drivers.findIndex((d) => d.code === race.driver));

  const preview = h('img', { class: 'car-preview', alt: 'The car of the team' });
  const carName = h('h3', { class: 'car-name' });
  const blurb = h('p', { class: 'blurb' });
  const stats = h('div', { class: 'stats' });
  const driverCard = h('div', { class: 'driver-card' });
  const trackCanvas = h('canvas', { class: 'track-preview', width: 360, height: 200 });
  const trackName = h('div', { class: 'race-name' });
  const trackInfo = h('div', { class: 'race-info' });
  const trackLinks = h('div', { class: 'race-links-holder' });
  const trackRecords = h('div', { class: 'race-records-holder' });
  const trackCard = h('div', { class: 'race-card' }, trackCanvas, trackName, trackInfo, trackRecords, trackLinks);
  const saved = app.careerSummary();
  const seasonNote = h('p', { class: 'setup-tip' }, `Create a pilot and start with a team from the back of the grid. Race for both titles across ${ROUNDS} Grands Prix a season and earn offers from other teams.${saved ? ' Starting a career replaces the one you have saved.' : ''}`);
  const nameInput = h('input', { id: 'career-pilot-name', class: 'pilot-name', type: 'text', value: 'Rookie', maxlength: PILOT_NAME_LIMIT, autocomplete: 'off', enterkeyhint: 'done' });
  const nameRow = h('div', { class: 'row' }, h('label', { class: 'row-label', for: nameInput.id }, 'PILOT NAME'), nameInput);
  nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));
  nameInput.addEventListener('keydown', (e) => {
    // Let the browser edit the name instead of interpreting letters and Backspace as game controls.
    e.stopPropagation();
    if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    e.preventDefault();
    nameInput.blur();
    if (e.key === 'Enter') menu.handle('down');
  });

  const bar = (label: string, value: number): HTMLElement =>
    h('div', { class: 'stat' }, h('span', null, label), h('div', { class: 'bar' }, h('i', { style: `width:${value}%` })));

  const driverLine = (d: { number: number; country: string; age: number }): string =>
    `#${d.number}  ·  ${d.country}  ·  age ${d.age}`;

  const refreshCar = (): void => {
    const t = team();
    const d = t.drivers[mode === 'season' ? 0 : driverIx()]!;
    preview.src = carPreviewUrl(lookOf(t, d), 360, TYRES[race.setup.tyre].color);
    carName.textContent = t.name;
    blurb.textContent = `${t.chassis}  ·  ${t.engine} power unit  ·  ${t.base}`;
    clear(stats);
    const [speed, accel, grip, tough] = t.ratings;
    append(stats, [bar('SPEED', barOf(speed)), bar('ACCELERATION', barOf(accel)), bar('GRIP', barOf(grip)), bar('TOUGHNESS', barOf(tough))]);
    clear(driverCard);
    if (mode === 'race') append(driverCard, [
      h('img', { src: helmetUrl(t, d, 96), alt: '' }),
      h('div', null, h('b', null, d.name), h('small', null, driverLine(d))),
    ]);
  };

  const refreshTrack = (): void => {
    const event = CIRCUITS[circuitIx]!;
    drawTrackPreview(trackCanvas, buildCircuit(event));
    trackName.textContent = event.venue;
    trackInfo.textContent = `${event.gp}  ·  ${kmLabel(event)}`;
    clear(trackRecords);
    trackRecords.append(recordLines(app.records(), event));
    clear(trackLinks);
    trackLinks.append(circuitLinks(event));
  };

  const teamSel: Selector = selector(
    'TEAM',
    () => [h('strong', null, team().name), h('small', null, mode === 'season' ? 'offers a seat to new pilots' : `${team().chassis}  ·  ${team().engine} power`)],
    (d) => {
      if (mode === 'season') starterIx = wrap(starterIx, d, CAREER_STARTER_TEAMS.length);
      else {
        const seat = driverIx();
        teamIx = wrap(teamIx, d, TEAMS.length);
        race.driver = team().drivers[seat]!.code;
      }
      refreshAll();
      app.sfx('move');
    },
  );
  const driverSel: Selector = selector(
    'DRIVER',
    () => {
      const d = TEAMS[teamIx]!.drivers[driverIx()]!;
      return [h('strong', null, d.name), h('small', null, driverLine(d))];
    },
    (d) => {
      race.driver = team().drivers[wrap(driverIx(), d, 2)]!.code;
      refreshAll();
      app.sfx('move');
    },
  );
  const ageSel: Selector = selector(
    'PILOT AGE',
    () => [h('strong', null, pilotAge), h('small', null, pilotAge >= RETIRE_AGE ? 'retires after the first season' : 'age at the start of the career')],
    (d) => {
      pilotAge = MIN_PILOT_AGE + wrap(pilotAge - MIN_PILOT_AGE, d, RETIRE_AGE - MIN_PILOT_AGE + 1);
      ageSel.refresh();
      app.sfx('move');
    },
  );
  const circuitSel: Selector = selector(
    'CIRCUIT',
    () => {
      const e = CIRCUITS[circuitIx]!;
      return [h('strong', null, e.venue), h('small', null, `${e.gp}  ·  ${kmLabel(e)}${e.round === null ? '  ·  2025 calendar' : ''}`)];
    },
    (d) => {
      circuitIx = wrap(circuitIx, d, CIRCUITS.length);
      circuitSel.refresh();
      refreshTrack();
      app.sfx('move');
    },
  );
  const lapsSel: Selector = selector(
    'LAPS',
    () => [h('strong', null, `${race.laps} ${race.laps === 1 ? 'LAP' : 'LAPS'}`), h('small', null, race.laps >= 2 ? 'a pit stop for tyres is compulsory' : 'a sprint: no stop needed')],
    (d) => {
      const choices: readonly number[] = LAP_CHOICES;
      race.laps = choices[wrap(Math.max(0, choices.indexOf(race.laps)), d, choices.length)]!;
      lapsSel.refresh();
      app.sfx('move');
    },
  );
  const qualiSel: Selector = selector(
    'QUALIFYING',
    () => [h('strong', null, QUALI_TEXT[race.qualifying][0]), h('small', null, QUALI_TEXT[race.qualifying][1])],
    (d) => {
      race.qualifying = QUALIFYING_CHOICES[wrap(QUALIFYING_CHOICES.indexOf(race.qualifying), d, QUALIFYING_CHOICES.length)]!;
      qualiSel.refresh();
      app.sfx('move');
    },
  );
  const diffSel: Selector = selector(
    'DIFFICULTY',
    () => {
      const d = DIFFICULTIES[race.difficulty];
      return [h('strong', null, d.name), h('small', null, d.blurb)];
    },
    (d) => {
      race.difficulty = DIFFICULTY_ORDER[wrap(DIFFICULTY_ORDER.indexOf(race.difficulty), d, DIFFICULTY_ORDER.length)]!;
      diffSel.refresh();
      app.sfx('move');
    },
  );
  const timeSel: Selector = selector(
    'TIME OF DAY',
    () => [h('strong', null, TIME_TEXT[race.time][0]), h('small', null, TIME_TEXT[race.time][1])],
    (d) => {
      race.time = TIME_CHOICES[wrap(TIME_CHOICES.indexOf(race.time), d, TIME_CHOICES.length)]!;
      timeSel.refresh();
      app.sfx('move');
    },
  );
  const weatherSel = weatherSelector(() => race.weather, (weather) => {
    race.weather = weather;
    app.sfx('move');
  });
  const tyreSel: Selector = selector(
    'START TYRES',
    () => {
      const t = TYRES[race.setup.tyre];
      return [h('span', { class: 'sel-inline' }, h('span', { class: 'swatch', style: `background:${t.color}` }), h('strong', null, t.name)), h('small', null, t.blurb)];
    },
    (d) => {
      race.setup.tyre = TYRE_ORDER[wrap(TYRE_ORDER.indexOf(race.setup.tyre), d, TYRE_ORDER.length)]!;
      tyreSel.refresh();
      refreshCar();
      app.sfx('move');
    },
  );
  const wingSel: Selector = selector(
    'WINGS',
    () => [h('strong', null, WING_LEVELS[race.setup.wing]!), h('small', null, WING_BLURBS[race.setup.wing]!)],
    (d) => {
      race.setup.wing = wrap(race.setup.wing, d, WING_LEVELS.length);
      wingSel.refresh();
      app.sfx('move');
    },
  );
  const springSel: Selector = selector(
    'SUSPENSION',
    () => [h('strong', null, SPRING_LEVELS[race.setup.spring]!), h('small', null, SPRING_BLURBS[race.setup.spring]!)],
    (d) => {
      race.setup.spring = wrap(race.setup.spring, d, SPRING_LEVELS.length);
      springSel.refresh();
      app.sfx('move');
    },
  );
  const fuelSel: Selector = selector(
    'FUEL LOAD',
    () => [h('strong', null, FUEL_LEVELS[race.setup.fuel]!), h('small', null, FUEL_BLURBS[race.setup.fuel]!)],
    (d) => {
      race.setup.fuel = wrap(race.setup.fuel, d, FUEL_LEVELS.length);
      fuelSel.refresh();
      app.sfx('move');
    },
  );

  const start = (): void => {
    const name = nameInput.value.trim();
    if (mode === 'season' && !name) {
      nameInput.setCustomValidity('Enter a name for your pilot.');
      nameInput.reportValidity();
      app.sfx('error');
      return;
    }
    app.sfx('select');
    if (mode === 'season') app.startSeason(race, { name, age: pilotAge, team: team().id });
    else app.startQuickRace(race, circuitIx);
  };
  const startBtn = h('button', { class: 'btn big primary', type: 'button' });
  const backBtn = h('button', { class: 'btn', type: 'button' }, 'BACK');
  const goBack = (): void => {
    app.sfx('back');
    app.toTitle();
  };
  const nextRow = (): void => {
    menu.handle('down');
  };
  const arrows = (sel: Selector): { onLeft: () => void; onRight: () => void; onActivate: () => void } => ({
    onLeft: () => sel.step(-1),
    onRight: () => sel.step(1),
    onActivate: nextRow,
  });

  const modeSel: Selector = selector(
    'MODE',
    () => [h('strong', null, mode === 'season' ? 'CAREER' : 'QUICK RACE'), h('small', null, mode === 'season' ? `${ROUNDS} Grands Prix a season, season after season, saved after each race` : 'one race on a circuit you pick')],
    () => {
      mode = mode === 'season' ? 'race' : 'season';
      refreshAll();
      app.sfx('move');
    },
  );

  const helpBtn = h('button', { class: 'btn pill', type: 'button' }, 'HOW TO PLAY');
  menu.add({
    el: helpBtn,
    onActivate: () => {
      app.sfx('select');
      app.openHelp();
    },
  });
  menu.add({ el: modeSel.el, ...arrows(modeSel) });
  menu.select(1, false);
  menu.add({ el: teamSel.el, ...arrows(teamSel) });
  const driverItem = menu.add({ el: driverSel.el, ...arrows(driverSel) });
  const nameItem = menu.add({
    el: nameRow,
    onActivate: () => nameInput.focus(),
    onFocus: (focused) => { if (!focused) nameInput.blur(); },
    activateOnClick: false,
  });
  const ageItem = menu.add({ el: ageSel.el, ...arrows(ageSel) });
  nameInput.addEventListener('focus', () => menu.select(menu.items.indexOf(nameItem), false));
  /** The row that only matters in a quick race. */
  const circuitItem = menu.add({ el: circuitSel.el, ...arrows(circuitSel) });
  menu.add({ el: lapsSel.el, ...arrows(lapsSel) });
  menu.add({ el: qualiSel.el, ...arrows(qualiSel) });
  menu.add({ el: diffSel.el, ...arrows(diffSel) });
  menu.add({ el: timeSel.el, ...arrows(timeSel) });
  menu.add({ el: weatherSel.el, ...arrows(weatherSel) });
  menu.add({ el: tyreSel.el, ...arrows(tyreSel) });
  menu.add({ el: wingSel.el, ...arrows(wingSel) });
  menu.add({ el: springSel.el, ...arrows(springSel) });
  menu.add({ el: fuelSel.el, ...arrows(fuelSel) });
  menu.add({ el: startBtn, onActivate: start });
  menu.add({ el: backBtn, onActivate: goBack });

  const heading = h('h2', null, TITLE[mode]);

  const refreshAll = (): void => {
    heading.textContent = TITLE[mode];
    startBtn.textContent = START[mode];
    const quick = mode === 'race';
    for (const item of [driverItem, circuitItem]) {
      item.disabled = !quick;
      item.el.style.display = quick ? '' : 'none';
    }
    for (const item of [nameItem, ageItem]) {
      item.disabled = quick;
      item.el.style.display = quick ? 'none' : '';
    }
    trackCard.style.display = quick ? '' : 'none';
    driverCard.style.display = quick ? '' : 'none';
    seasonNote.style.display = quick ? 'none' : '';
    for (const sel of [modeSel, teamSel, driverSel, ageSel, circuitSel, lapsSel, qualiSel, diffSel, timeSel, weatherSel, tyreSel, wingSel, springSel, fuelSel]) sel.refresh();
    refreshCar();
    if (quick) refreshTrack();
  };
  refreshAll();

  const el = h(
    'div',
    { class: 'screen setup' },
    h(
      'div',
      { class: 'panel wide' },
      h('div', { class: 'panel-head' }, heading, helpBtn),
      h(
        'div',
        { class: 'setup-grid' },
        h('div', { class: 'car-card' }, trackCard, preview, carName, blurb, stats, driverCard, seasonNote),
        h(
          'div',
          { class: 'rows' },
          modeSel.el,
          teamSel.el,
          driverSel.el,
          nameRow,
          ageSel.el,
          circuitSel.el,
          lapsSel.el,
          qualiSel.el,
          diffSel.el,
          timeSel.el,
          weatherSel.el,
          tyreSel.el,
          wingSel.el,
          springSel.el,
          fuelSel.el,
          h('div', { class: 'actions' }, startBtn, backBtn),
        ),
      ),
      h('p', { class: 'hint kbd' }, '↑ ↓ select   ·   ← → change   ·   ENTER edit or confirm'),
    ),
  );

  return {
    el,
    onAction: (action: Action) => {
      if (action === 'pause') {
        goBack();
        return true;
      }
      return menu.handle(action);
    },
    dispose: () => saveSetup({ race: { ...race, setup: { ...race.setup } }, circuit: circuitIx }),
  };
}
