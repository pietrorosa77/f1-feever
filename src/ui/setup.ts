import type { Action } from '../core/input';
import { loadSetup, saveSetup } from '../core/storage';
import { CIRCUITS, kmLabel } from '../game/calendar';
import { buildCircuit } from '../game/circuit';
import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  LAP_CHOICES,
  SPRING_BLURBS,
  SPRING_LEVELS,
  TRACK_WIDTHS,
  TRACK_WIDTH_ORDER,
  TYRES,
  TYRE_ORDER,
  WING_BLURBS,
  WING_LEVELS,
} from '../game/data';
import { ROUNDS } from '../game/championship';
import { TEAMS, teamOf, type Team } from '../game/roster';
import { TIME_CHOICES, WEATHER_CHOICES, QUALIFYING_CHOICES, type RaceSettings } from '../game/session';
import { drawTrackPreview } from '../render/preview';
import { carPreviewUrl, helmetUrl, lookOf } from '../render/sprites';
import { append, clear, h } from './dom';
import { Menu } from './menu';
import { circuitLinks } from './links';
import { selector, type Selector } from './selector';
import type { AppApi, Screen, SetupMode } from './types';

const wrap = (v: number, dir: number, n: number): number => (((v + dir) % n) + n) % n;

/** A rating of 3 to 5 as the share of a bar: the arcade ratings of the cars run from a little under half to full. */
const barOf = (rating: number): number => Math.round(((rating - 2) / 3) * 100);

const TITLE: Record<SetupMode, string> = { season: 'NEW CHAMPIONSHIP', race: 'QUICK RACE' };
const START: Record<SetupMode, string> = { season: 'START CHAMPIONSHIP', race: 'START RACE' };

const TIME_TEXT = {
  auto: ['AUTO', 'as the real race: the night races run under the lights'],
  day: ['DAY', 'every race in daylight'],
  night: ['NIGHT', 'every race under the floodlights'],
} as const;
const WEATHER_TEXT = {
  auto: ['AUTO', 'the usual weather of each circuit: some races are wet'],
  dry: ['DRY', 'a dry road at every race'],
  rain: ['RAIN', 'a wet road: less grip, the cars slide and the rain lights are on'],
} as const;
const QUALI_TEXT = {
  full: ['FULL SESSION', 'five minutes to set a lap: the grid is made from the times'],
  skip: ['SKIP', 'the grid is made from the pace of the cars'],
} as const;

export function createSetupScreen(app: AppApi, startMode: SetupMode): Screen {
  const memory = loadSetup();
  let mode = startMode;
  const race: RaceSettings = { ...memory.race, setup: { ...memory.race.setup } };
  let circuitIx = Math.min(memory.circuit, CIRCUITS.length - 1);
  let teamIx = Math.max(0, TEAMS.indexOf(teamOf(race.driver)));
  const menu = new Menu((k) => app.sfx(k));

  const team = (): Team => TEAMS[teamIx]!;
  const driverIx = (): number => Math.max(0, team().drivers.findIndex((d) => d.code === race.driver));

  const preview = h('img', { class: 'car-preview', alt: 'The car of the team' });
  const carName = h('h3', { class: 'car-name' });
  const blurb = h('p', { class: 'blurb' });
  const stats = h('div', { class: 'stats' });
  const driverCard = h('div', { class: 'driver-card' });
  const trackCanvas = h('canvas', { class: 'track-preview', width: 360, height: 200 });
  const trackName = h('div', { class: 'race-name' });
  const trackInfo = h('div', { class: 'race-info' });
  const trackLinks = h('div', { class: 'race-links-holder' });
  const trackCard = h('div', { class: 'race-card' }, trackCanvas, trackName, trackInfo, trackLinks);
  const seasonNote = h('p', { class: 'setup-tip' });
  const saved = app.savedSeason();
  seasonNote.textContent = `${ROUNDS} Grands Prix, from Melbourne to Abu Dhabi: points for the first ten, a drivers' and a constructors' title.${saved ? ' Starting one replaces the championship you have saved.' : ''}`;

  const bar = (label: string, value: number): HTMLElement =>
    h('div', { class: 'stat' }, h('span', null, label), h('div', { class: 'bar' }, h('i', { style: `width:${value}%` })));

  const refreshCar = (): void => {
    const t = team();
    const d = t.drivers[driverIx()]!;
    preview.src = carPreviewUrl(lookOf(t, d), 360, TYRES[race.setup.tyre].color);
    carName.textContent = t.name;
    blurb.textContent = `${t.chassis}  ·  ${t.engine} power unit  ·  ${t.base}`;
    clear(stats);
    const [speed, accel, grip, tough] = t.ratings;
    append(stats, [bar('SPEED', barOf(speed)), bar('ACCELERATION', barOf(accel)), bar('GRIP', barOf(grip)), bar('TOUGHNESS', barOf(tough))]);
    clear(driverCard);
    append(driverCard, [
      h('img', { src: helmetUrl(t, d, 96), alt: '' }),
      h('div', null, h('b', null, d.name), h('small', null, `#${d.number}  ·  ${d.country}`)),
    ]);
  };

  const refreshTrack = (): void => {
    const event = CIRCUITS[circuitIx]!;
    drawTrackPreview(trackCanvas, buildCircuit(event, race.width));
    trackName.textContent = event.venue;
    trackInfo.textContent = `${event.gp}  ·  ${kmLabel(event)}`;
    clear(trackLinks);
    trackLinks.append(circuitLinks(event));
  };

  const teamSel: Selector = selector(
    'TEAM',
    () => [h('strong', null, team().name), h('small', null, `${team().chassis}  ·  ${team().engine} power`)],
    (d) => {
      // The new team's drivers are in the same order: the same seat of the garage keeps the player.
      const seat = driverIx();
      teamIx = wrap(teamIx, d, TEAMS.length);
      race.driver = team().drivers[seat]!.code;
      refreshAll();
      app.sfx('move');
    },
  );
  const driverSel: Selector = selector(
    'DRIVER',
    () => {
      const d = team().drivers[driverIx()]!;
      return [h('strong', null, d.name), h('small', null, `#${d.number}  ·  ${d.country}`)];
    },
    (d) => {
      race.driver = team().drivers[wrap(driverIx(), d, 2)]!.code;
      refreshAll();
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
  const weatherSel: Selector = selector(
    'WEATHER',
    () => [h('strong', null, WEATHER_TEXT[race.weather][0]), h('small', null, WEATHER_TEXT[race.weather][1])],
    (d) => {
      race.weather = WEATHER_CHOICES[wrap(WEATHER_CHOICES.indexOf(race.weather), d, WEATHER_CHOICES.length)]!;
      weatherSel.refresh();
      app.sfx('move');
    },
  );
  const widthSel: Selector = selector(
    'TRACK WIDTH',
    () => [h('strong', null, TRACK_WIDTHS[race.width].name), h('small', null, TRACK_WIDTHS[race.width].blurb)],
    (d) => {
      race.width = TRACK_WIDTH_ORDER[wrap(TRACK_WIDTH_ORDER.indexOf(race.width), d, TRACK_WIDTH_ORDER.length)]!;
      widthSel.refresh();
      if (mode === 'race') refreshTrack();
      app.sfx('move');
    },
  );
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

  const start = (): void => {
    app.sfx('select');
    if (mode === 'season') app.startSeason(race);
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
    () => [h('strong', null, mode === 'season' ? 'CHAMPIONSHIP' : 'QUICK RACE'), h('small', null, mode === 'season' ? `${ROUNDS} Grands Prix, saved after each one` : 'one race on a circuit you pick')],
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
  menu.add({ el: driverSel.el, ...arrows(driverSel) });
  /** The row that only matters in a quick race. */
  const circuitItem = menu.add({ el: circuitSel.el, ...arrows(circuitSel) });
  menu.add({ el: lapsSel.el, ...arrows(lapsSel) });
  menu.add({ el: qualiSel.el, ...arrows(qualiSel) });
  menu.add({ el: diffSel.el, ...arrows(diffSel) });
  menu.add({ el: timeSel.el, ...arrows(timeSel) });
  menu.add({ el: weatherSel.el, ...arrows(weatherSel) });
  menu.add({ el: widthSel.el, ...arrows(widthSel) });
  menu.add({ el: tyreSel.el, ...arrows(tyreSel) });
  menu.add({ el: wingSel.el, ...arrows(wingSel) });
  menu.add({ el: springSel.el, ...arrows(springSel) });
  menu.add({ el: startBtn, onActivate: start });
  menu.add({ el: backBtn, onActivate: goBack });

  const heading = h('h2', null, TITLE[mode]);

  const refreshAll = (): void => {
    heading.textContent = TITLE[mode];
    startBtn.textContent = START[mode];
    const quick = mode === 'race';
    circuitItem.disabled = !quick;
    circuitSel.el.style.display = quick ? '' : 'none';
    trackCard.style.display = quick ? '' : 'none';
    seasonNote.style.display = quick ? 'none' : '';
    for (const sel of [modeSel, teamSel, driverSel, circuitSel, lapsSel, qualiSel, diffSel, timeSel, weatherSel, widthSel, tyreSel, wingSel, springSel]) sel.refresh();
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
          circuitSel.el,
          lapsSel.el,
          qualiSel.el,
          diffSel.el,
          timeSel.el,
          weatherSel.el,
          widthSel.el,
          tyreSel.el,
          wingSel.el,
          springSel.el,
          h('div', { class: 'actions' }, startBtn, backBtn),
        ),
      ),
      h('p', { class: 'hint kbd' }, '↑ ↓ select   ·   ← → change   ·   ENTER confirm'),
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
