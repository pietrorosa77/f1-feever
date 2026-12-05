import type { Action } from '../core/input';
import type { OutReason } from '../game/car';
import { ROUNDS, driverStandings, nextRound, seasonOver, teamStandings, type Season } from '../game/championship';
import { pointsFor } from '../game/data';
import { FIRST_YEAR, GRID, RETIRE_AGE, entryFor, teamOf } from '../game/roster';
import { formatLap, formatTime } from '../render/hud';
import { h } from './dom';
import { Menu } from './menu';
import { holderText } from './records';
import { selector, type Selector } from './selector';
import { driversTable, teamsTable, type TableKind } from './tables';
import type { AppApi, ResultsData, Screen } from './types';

/** 1st, 2nd, 3rd, 4th... */
export const place = (n: number): string => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;
};

const chip = (color: string): HTMLElement => h('span', { class: 'chip-color', style: `background:${color}` });
const line = (label: string, value: string, cls = ''): HTMLElement => h('div', { class: `pay-line ${cls}` }, h('span', null, label), h('b', null, value));

/** A table of the championship with the arrows to switch it between the drivers and the constructors. */
function standingsBlock(season: Season, mine: string, showGain: boolean, onMove: () => void): { el: HTMLElement; sel: Selector } {
  let kind: TableKind = 'drivers';
  const holder = h('div', { class: 'table-scroll' });
  const draw = (): void => {
    holder.replaceChildren(kind === 'drivers' ? driversTable(season, mine, showGain) : teamsTable(season, mine));
  };
  const sel: Selector = selector(
    'SHOW',
    () => [h('strong', null, kind === 'drivers' ? 'DRIVERS' : 'CONSTRUCTORS'), h('small', null, 'the championship table')],
    () => {
      kind = kind === 'drivers' ? 'teams' : 'drivers';
      sel.refresh();
      draw();
      onMove();
    },
  );
  draw();
  return { el: h('div', { class: 'table-wrap' }, sel.el, holder), sel };
}

/** Why a car did not finish a race, for the tables and the notes. */
export const WHY_OUT: Record<OutReason, { tag: string; long: string }> = {
  wheel: { tag: 'WHEEL OFF', long: 'a wheel was torn off in a crash' },
  steering: { tag: 'STEERING', long: 'the steering was broken in a crash' },
  fuel: { tag: 'NO FUEL', long: 'the tank ran dry' },
};

export function createResultsScreen(app: AppApi, data: ResultsData): Screen {
  const { results, laps, season, event, conditions, record } = data;
  const menu = new Menu((k) => app.sfx(k));
  const winnerTime = results.find((r) => r.finished)?.time ?? 0;
  const mine = results.find((r) => GRID[r.car]!.driver.code === data.driver)!;
  const raceRows = results.map((r) => {
    const code = GRID[r.car]!.driver.code;
    const time = r.finished ? (r.position === 1 || r.time === winnerTime ? formatTime(r.time) : `+${(r.time - winnerTime).toFixed(1)}s`) : r.out ? 'DNF' : `Lap ${Math.min(laps, r.lapsDone + 1)}/${laps}`;
    return h(
      'tr',
      { class: code === data.driver ? 'me' : '' },
      h('td', { class: 'pos' }, String(r.position)),
      h(
        'td',
        null,
        chip(r.color),
        h('span', { class: 'name' }, r.fullName),
        r.fastestLap && laps > 1 ? h('span', { class: 'tag fast' }, 'FASTEST LAP') : null,
        r.penalty > 0 ? h('span', { class: 'tag pen' }, `+${r.penalty} s  NO STOP`) : null,
        r.out ? h('span', { class: 'tag pen' }, WHY_OUT[r.out].tag) : null,
      ),
      h('td', { class: 'dim car' }, r.team),
      h('td', { class: r.finished ? '' : 'dim' }, time),
      h('td', { class: 'num stops' }, r.stops > 0 ? String(r.stops) : '-'),
      season ? h('td', { class: 'num pts' }, `+${r.out ? 0 : pointsFor(r.position)}`) : null,
    );
  });
  const raceTable = h(
    'table',
    { class: 'tbl' },
    h(
      'thead',
      null,
      h('tr', null, h('th', null, 'P'), h('th', null, 'DRIVER'), h('th', { class: 'car' }, 'TEAM'), h('th', null, 'TIME'), h('th', { class: 'num stops' }, 'PIT'), season ? h('th', { class: 'num' }, 'PTS') : null),
    ),
    h('tbody', null, ...raceRows),
  );

  const over = season ? seasonOver(season) : false;
  // The switch between the two championship tables is the first row of the menu: the buttons below it stay the ones selected.
  const block = season ? standingsBlock(season, data.driver, true, () => undefined) : null;
  if (block) menu.add({ el: block.sel.el, onLeft: () => block.sel.step(1), onRight: () => block.sel.step(1), onActivate: () => block.sel.step(1) });
  const actions: HTMLElement[] = [];
  if (season) {
    const next = h('button', { class: 'btn big primary', type: 'button' }, over ? 'SEASON RESULT' : 'CONTINUE');
    menu.add({
      el: next,
      onActivate: () => {
        app.sfx('select');
        app.afterResults();
      },
    });
    actions.push(next);
  } else {
    const again = h('button', { class: 'btn big primary', type: 'button' }, 'RACE AGAIN');
    const change = h('button', { class: 'btn', type: 'button' }, 'CHANGE RACE');
    const quit = h('button', { class: 'btn', type: 'button' }, 'MAIN MENU');
    menu.add({ el: again, onActivate: () => (app.sfx('select'), app.raceAgain()) });
    menu.add({ el: change, onActivate: () => (app.sfx('select'), app.openSetup('race')) });
    menu.add({ el: quit, onActivate: () => (app.sfx('back'), app.toTitle()) });
    actions.push(again, change, quit);
  }

  const notes: HTMLElement[] = [];
  if (mine.out) notes.push(h('p', { class: 'note' }, '✖ RETIRED', h('small', null, WHY_OUT[mine.out].long)));
  else if (mine.position === 1) notes.push(h('p', { class: 'note earned' }, '★ WINNER', h('small', null, `${event.gp}`)));
  else if (mine.position <= 3) notes.push(h('p', { class: 'note earned' }, '★ PODIUM', h('small', null, 'a place on the rostrum')));
  if (mine.fastestLap && laps > 1) notes.push(h('p', { class: 'note earned' }, '★ FASTEST LAP', h('small', null, formatLap(mine.bestLap))));
  if (record?.broken) {
    notes.push(h('p', { class: 'note earned' }, record.record.you ? '★ NEW TRACK RECORD' : '★ NEW TRACK RECORD  (A COMPUTER DRIVER)', h('small', null, `${formatLap(record.record.time)}  ·  ${holderText(record.record)}`)));
  }

  const payout = h(
    'div',
    { class: 'payout' },
    h('div', { class: 'big-pos' }, mine.out ? 'DNF' : mine.finished ? place(mine.position) : `${place(mine.position)}*`),
    h('div', { class: 'big-label' }, 'YOUR RESULT'),
    line('Started', place(mine.grid)),
    line('Best lap', formatLap(mine.bestLap)),
    record ? line('Track record', `${formatLap(record.record.time)}${record.record.you ? '  (yours)' : ''}`, record.record.you ? 'total' : '') : null,
    line('Pit stops', String(mine.stops)),
    mine.penalty > 0 ? line('Penalty', `+${mine.penalty} s  (no pit stop)`, 'bad') : null,
    line('Chassis', `${Math.round(mine.health * 100)}%`),
    line('Conditions', `${conditions.weather === 'rain' ? 'RAIN' : conditions.shower !== null ? 'DRY, THEN RAIN' : 'DRY'} · ${conditions.night ? 'NIGHT' : 'DAY'}`),
    season ? line('Points', `+${mine.out ? 0 : pointsFor(mine.position)}`, 'total') : null,
    ...notes,
    h('div', { class: 'actions' }, ...actions),
  );

  const columns: HTMLElement[] = [h('div', { class: 'table-wrap' }, h('h3', { class: 'section' }, 'RACE'), h('div', { class: 'table-scroll' }, raceTable))];
  // A player who came in far down the order, or retired, has the row out of sight: the table is scrolled to it once the screen is up.
  const mineRow = raceRows.find((row) => row.classList.contains('me'));
  if (mineRow) requestAnimationFrame(() => mineRow.scrollIntoView({ block: 'nearest' }));
  if (block) {
    columns.push(block.el);
    menu.select(1, false, true);
  }

  const el = h(
    'div',
    { class: 'screen results' },
    h(
      'div',
      { class: 'panel full' },
      h('div', { class: 'garage-head' }, h('h2', null, 'RACE RESULTS'), h('div', { class: 'head-right' }, h('span', { class: 'label' }, `${event.venue.toUpperCase()}  ·  ${event.gp.toUpperCase()}`))),
      h('div', { class: `results-body${season ? '' : ' single'}` }, ...columns, payout),
    ),
  );

  return {
    el,
    onAction: (action: Action) => {
      if (action === 'back') return true;
      return menu.handle(action);
    },
  };
}

/** The championship so far, over the paddock: the drivers' table and the constructors'. */
export function createStandingsScreen(app: AppApi): Screen {
  const season = app.season()!;
  const menu = new Menu((k) => app.sfx(k));
  const block = standingsBlock(season, season.settings.driver, false, () => undefined);
  const close = (): void => {
    app.sfx('back');
    app.closeOverlay();
  };
  const back = h('button', { class: 'btn', type: 'button', onclick: close }, 'BACK');
  menu.add({ el: block.sel.el, onLeft: () => block.sel.step(1), onRight: () => block.sel.step(1), onActivate: () => block.sel.step(1) });
  menu.add({ el: back, onActivate: close });
  const round = nextRound(season);
  const el = h(
    'div',
    { class: 'screen standings' },
    h(
      'div',
      { class: 'panel wide' },
      h('div', { class: 'panel-head' }, h('h2', null, 'STANDINGS'), h('span', { class: 'label' }, `${app.career()?.year ?? FIRST_YEAR}  ·  after ${round} of ${ROUNDS} Grands Prix`)),
      block.el,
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

/** The end of the season: who took the titles, the drivers' and the constructors', and what the winter will bring. */
export function createFinaleScreen(app: AppApi): Screen {
  const season = app.season()!;
  const year = app.career()?.year ?? FIRST_YEAR;
  const menu = new Menu((k) => app.sfx(k));
  const drivers = driverStandings(season);
  const teams = teamStandings(season);
  const champion = entryFor(drivers[0]!.code);
  const builder = teams[0]!.team;
  const mine = entryFor(season.settings.driver);
  const won = champion.driver.code === mine.driver.code;
  const teamWon = builder.id === teamOf(mine.driver.code).id;
  const place1 = drivers.findIndex((d) => d.code === mine.driver.code) + 1;

  const next = h('button', { class: 'btn big primary', type: 'button' }, `NEXT SEASON  ·  ${year + 1}`);
  const fame = h('button', { class: 'btn', type: 'button' }, 'HALL OF FAME');
  const quit = h('button', { class: 'btn', type: 'button' }, 'MAIN MENU');
  menu.add({ el: next, onActivate: () => (app.sfx('select'), app.nextSeason()) });
  menu.add({ el: fame, onActivate: () => (app.sfx('select'), app.openRecords('fame')) });
  menu.add({ el: quit, onActivate: () => (app.sfx('back'), app.toTitle()) });

  // What the winter will ask of the player, so that he is not surprised by it.
  const ahead: string[] = [];
  if (mine.driver.age >= RETIRE_AGE) ahead.push(`${mine.driver.name} is ${mine.driver.age} and retires after this season: you will pick the driver who takes his seat.`);
  else if (mine.driver.until <= year) ahead.push(`${mine.driver.name}'s contract is over: teams will make you offers.`);
  const trophy = (title: string, who: string, sub: string, color: string): HTMLElement =>
    h('div', { class: 'trophy-card' }, h('div', { class: 'trophy gold' }, '🏆'), h('small', null, title), h('b', { style: `color:${color}` }, who), h('small', null, sub));

  const el = h(
    'div',
    { class: 'screen results finale' },
    h(
      'div',
      { class: 'panel full' },
      h('div', { class: 'garage-head' }, h('h2', null, 'SEASON COMPLETE'), h('div', { class: 'head-right' }, h('span', { class: 'label' }, `${year}  ·  ${ROUNDS} GRANDS PRIX`))),
      h(
        'div',
        { class: 'finale-body' },
        h(
          'div',
          { class: 'champion' },
          h(
            'div',
            { class: 'trophies' },
            trophy("DRIVERS' CHAMPION", champion.driver.name, `${champion.team.name}  ·  ${drivers[0]!.points} pts`, champion.team.livery.primary === '#2a4fb0' ? '#9db8ff' : champion.team.livery.primary),
            trophy("CONSTRUCTORS' CHAMPION", builder.name, `${builder.chassis}  ·  ${teams[0]!.points} pts`, builder.livery.primary === '#2a4fb0' ? '#9db8ff' : builder.livery.primary),
          ),
          h('h2', null, won ? 'YOU ARE THE WORLD CHAMPION!' : `${champion.driver.name.toUpperCase()} IS THE WORLD CHAMPION`),
          h('p', { class: 'note' }, won ? `${mine.driver.name} wins the drivers' title for ${mine.team.name}.` : `You finished ${place(place1)} in the drivers' championship with ${mine.team.name}.`),
          h('p', { class: 'note' }, teamWon ? `${builder.name} take the constructors' title too.` : `${builder.name} are the constructors' champions.`),
          ...ahead.map((t) => h('p', { class: 'note earned' }, t)),
        ),
        h(
          'div',
          { class: 'finale-tables' },
          h('div', { class: 'table-wrap' }, h('h3', { class: 'section' }, "DRIVERS' CHAMPIONSHIP"), h('div', { class: 'table-scroll' }, driversTable(season, mine.driver.code, false))),
          h('div', { class: 'table-wrap' }, h('h3', { class: 'section' }, "CONSTRUCTORS' CHAMPIONSHIP"), h('div', { class: 'table-scroll' }, teamsTable(season, mine.driver.code))),
        ),
      ),
      h('div', { class: 'actions footer-actions' }, next, fame, quit),
    ),
  );
  return {
    el,
    onAction: (action: Action) => {
      if (action === 'back') return true;
      return menu.handle(action);
    },
  };
}
