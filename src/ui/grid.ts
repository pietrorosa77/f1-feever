import type { Action } from '../core/input';
import type { Event } from '../game/calendar';
import type { QualiResultEntry } from '../game/race';
import { GRID } from '../game/roster';
import { formatLap } from '../render/hud';
import { h } from './dom';
import { Menu } from './menu';
import { holderText } from './records';
import { place, WHY_OUT } from './results';
import type { AppApi, RecordNote, Screen } from './types';

/** What the grid screen shows: how the qualifying session ended. */
export interface GridData {
  entries: QualiResultEntry[];
  event: Event;
  /** The code of the driver the player had. */
  driver: string;
  /** The length of the session, in seconds. */
  length: number;
  /** The record of the lap of a session on this circuit, after this one. */
  record: RecordNote | null;
}

const chip = (color: string): HTMLElement => h('span', { class: 'chip-color', style: `background:${color}` });
const line = (label: string, value: string, cls = ''): HTMLElement => h('div', { class: `pay-line ${cls}` }, h('span', null, label), h('b', null, value));

const gapText = (best: number, pole: number): string => (!Number.isFinite(best) ? '' : best === pole ? '' : `+${(best - pole).toFixed(3)}`);

/** The starting grid of the race, from the qualifying session: who is on pole, and where the player starts. */
export function createGridScreen(app: AppApi, data: GridData): Screen {
  const { entries, event } = data;
  const menu = new Menu((k) => app.sfx(k));
  const pole = entries[0]!;
  const mine = entries.find((r) => GRID[r.car]!.driver.code === data.driver)!;
  const rows = entries.map((r) => {
    const code = GRID[r.car]!.driver.code;
    return h(
      'tr',
      { class: code === data.driver ? 'me' : '' },
      h('td', { class: 'pos' }, String(r.position)),
      h('td', null, chip(r.color), h('span', { class: 'name' }, r.fullName), r.out ? h('span', { class: 'tag pen' }, WHY_OUT[r.out].tag) : null),
      h('td', { class: 'dim car' }, r.team),
      h('td', { class: Number.isFinite(r.best) ? '' : 'dim' }, Number.isFinite(r.best) ? formatLap(r.best) : 'NO TIME'),
      h('td', { class: 'dim gap' }, gapText(r.best, pole.best)),
    );
  });
  const table = h(
    'table',
    { class: 'tbl' },
    h('thead', null, h('tr', null, h('th', null, 'P'), h('th', null, 'DRIVER'), h('th', { class: 'car' }, 'TEAM'), h('th', null, 'BEST LAP'), h('th', null, 'GAP'))),
    h('tbody', null, ...rows),
  );

  const start = h('button', { class: 'btn big primary', type: 'button' }, 'START RACE');
  const quit = h('button', { class: 'btn', type: 'button' }, 'MAIN MENU');
  menu.add({ el: start, onActivate: () => (app.sfx('select'), app.startFromGrid()) });
  menu.add({ el: quit, onActivate: () => (app.sfx('back'), app.toTitle()) });

  const notes: HTMLElement[] = [];
  const rec = data.record;
  if (rec?.broken) notes.push(h('p', { class: 'note earned' }, rec.record.you ? '★ NEW TRACK RECORD' : '★ NEW TRACK RECORD  (SET BY A COMPUTER DRIVER)', h('small', null, `${formatLap(rec.record.time)}  ·  ${holderText(rec.record)}`)));
  if (mine.position === 1) notes.push(h('p', { class: 'note earned' }, '★ POLE POSITION', h('small', null, formatLap(mine.best))));
  else if (mine.out) notes.push(h('p', { class: 'note' }, '✖ OUT OF THE SESSION', h('small', null, `${WHY_OUT[mine.out].long}${Number.isFinite(mine.best) ? '' : ': you start from the back of the grid'}`)));
  else if (!Number.isFinite(mine.best)) notes.push(h('p', { class: 'note' }, 'NO TIME SET', h('small', null, 'you start from the back of the grid')));

  const payout = h(
    'div',
    { class: 'payout' },
    h('div', { class: 'big-pos' }, place(mine.position)),
    h('div', { class: 'big-label' }, 'YOU START'),
    line('Your lap', Number.isFinite(mine.best) ? formatLap(mine.best) : 'NO TIME'),
    line('Laps run', String(mine.laps)),
    line('Pole', `${GRID[pole.car]!.driver.code}  ${Number.isFinite(pole.best) ? formatLap(pole.best) : ''}`),
    rec ? line('Pole record', `${formatLap(rec.record.time)}  ${rec.record.you ? '(yours)' : ''}`.trim(), rec.record.you ? 'total' : '') : null,
    line('Session', `${Math.round(data.length / 60)} min`),
    ...notes,
    h('div', { class: 'actions' }, start, quit),
  );

  // A player who starts far down the grid has the row out of sight: the table is scrolled to it once the screen is up.
  const mineRow = rows.find((row) => row.classList.contains('me'));
  if (mineRow) requestAnimationFrame(() => mineRow.scrollIntoView({ block: 'nearest' }));

  const el = h(
    'div',
    { class: 'screen results grid' },
    h(
      'div',
      { class: 'panel full' },
      h('div', { class: 'garage-head' }, h('h2', null, 'STARTING GRID'), h('div', { class: 'head-right' }, h('span', { class: 'label' }, `QUALIFYING  ·  ${event.venue.toUpperCase()}`))),
      h('div', { class: 'results-body single' }, h('div', { class: 'table-wrap' }, h('h3', { class: 'section' }, 'QUALIFYING'), h('div', { class: 'table-scroll' }, table)), payout),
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
