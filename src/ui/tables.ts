import { driverStandings, teamStandings, type Season } from '../game/championship';
import { POINTS_TABLE } from '../game/data';
import { entryFor, teamOf } from '../game/roster';
import { h } from './dom';

export type TableKind = 'drivers' | 'teams';

const chip = (color: string): HTMLElement => h('span', { class: 'chip-color', style: `background:${color}` });

/** The points the last Grand Prix gave each driver, by driver code. */
function lastGains(season: Season): Map<string, number> {
  const last = season.rounds[season.rounds.length - 1];
  return new Map((last?.order ?? []).map((code, i) => [code, POINTS_TABLE[i] ?? 0]));
}

/** The drivers' championship as a table; the player's own driver is picked out, and the points of the last race shown beside the total. */
export function driversTable(season: Season, mine: string, showGain: boolean): HTMLElement {
  const gain = lastGains(season);
  const rows = driverStandings(season).map((row, i) => {
    const entry = entryFor(row.code);
    return h(
      'tr',
      { class: row.code === mine ? 'me' : '' },
      h('td', { class: 'pos' }, String(i + 1)),
      h('td', null, chip(entry.team.livery.primary), h('span', { class: 'name' }, entry.driver.surname)),
      h('td', { class: 'num' }, String(row.wins || '-')),
      h('td', { class: 'num pts' }, String(row.points)),
      showGain ? h('td', { class: 'num dim gain' }, `+${gain.get(row.code) ?? 0}`) : null,
    );
  });
  return h(
    'table',
    { class: 'tbl' },
    h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'DRIVER'), h('th', { class: 'num' }, 'WINS'), h('th', { class: 'num' }, 'PTS'), showGain ? h('th', { class: 'num gain' }, '') : null)),
    h('tbody', null, ...rows),
  );
}

/** The constructors' championship: the two drivers of a team together. */
export function teamsTable(season: Season, mine: string): HTMLElement {
  const own = teamOf(mine);
  const rows = teamStandings(season).map((row, i) =>
    h(
      'tr',
      { class: row.team.id === own.id ? 'me' : '' },
      h('td', { class: 'pos' }, String(i + 1)),
      h('td', null, chip(row.team.livery.primary), h('span', { class: 'name' }, row.team.name)),
      h('td', { class: 'num' }, ''),
      h('td', { class: 'num pts' }, String(row.points)),
    ),
  );
  return h(
    'table',
    { class: 'tbl' },
    h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'CONSTRUCTOR'), h('th', { class: 'num' }, ''), h('th', { class: 'num' }, 'PTS'))),
    h('tbody', null, ...rows),
  );
}
