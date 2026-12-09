import type { Action } from '../core/input';
import type { Event } from '../game/calendar';
import { TYRES, TYRE_ORDER, type TyreId, type Weather } from '../game/data';
import type { EngineRound } from '../game/engines';
import type { QualiResultEntry } from '../game/race';
import { GRID } from '../game/roster';
import { WHY_OUT, formatLap } from '../render/hud';
import { h } from './dom';
import { Menu } from './menu';
import { holderText } from './records';
import { place } from './results';
import { selector } from './selector';
import type { AppApi, RecordNote, Screen } from './types';

type GridEntry = Pick<QualiResultEntry, 'car' | 'position' | 'color' | 'fullName' | 'team'> &
  Partial<Pick<QualiResultEntry, 'best' | 'laps' | 'out'>>;

/** The order and starting conditions of the upcoming race. */
export interface GridData {
  entries: readonly GridEntry[];
  grid: readonly number[];
  engines?: EngineRound;
  event: Event;
  /** The code of the driver the player had. */
  driver: string;
  weather: Weather;
  tyre: TyreId;
  qualifying?: { length: number; record: RecordNote | null };
}

const chip = (color: string): HTMLElement => h('span', { class: 'chip-color', style: `background:${color}` });
const line = (label: string, value: string, cls = ''): HTMLElement => h('div', { class: `pay-line ${cls}` }, h('span', null, label), h('b', null, value));

const gapText = (best: number, pole: number): string => (!Number.isFinite(best) ? '' : best === pole ? '' : `+${(best - pole).toFixed(3)}`);

/** The starting grid and tyre choice. The countdown doesn't start until the player confirms. */
export function createGridScreen(app: AppApi, data: GridData): Screen {
  const { entries, event, qualifying } = data;
  const menu = new Menu((k) => app.sfx(k));
  const pole = entries[0]!;
  const poleCode = GRID[pole.car]!.driver.code;
  const mine = entries.find((r) => GRID[r.car]!.driver.code === data.driver)!;
  const startingPosition = data.grid.indexOf(mine.car) + 1;
  const myEngine = data.engines?.[mine.car];
  const showsPenalties = data.engines?.some((engine) => engine.penalty > 0) ?? false;
  const mineBest = mine.best ?? Infinity;
  const poleBest = pole.best ?? Infinity;
  const rows = entries.map((r) => {
    const code = GRID[r.car]!.driver.code;
    const best = r.best ?? Infinity;
    const drop = data.engines?.[r.car]?.penalty;
    return h(
      'tr',
      { class: code === data.driver ? 'me' : '' },
      h('td', { class: 'pos' }, String(r.position)),
      showsPenalties ? h('td', { class: 'num' }, String(data.grid.indexOf(r.car) + 1)) : null,
      h('td', null, chip(r.color), h('span', { class: 'name' }, r.fullName), r.out ? h('span', { class: 'tag pen' }, WHY_OUT[r.out].tag) : null,
        drop ? h('span', { class: 'tag pen' }, `ENGINE -${drop}`) : null),
      h('td', { class: 'dim car' }, r.team),
      qualifying ? h('td', { class: Number.isFinite(best) ? '' : 'dim' }, Number.isFinite(best) ? formatLap(best) : 'NO TIME') : null,
      qualifying ? h('td', { class: 'dim gap' }, gapText(best, poleBest)) : null,
    );
  });
  const table = h(
    'table',
    { class: 'tbl' },
    h('thead', null, h('tr', null, h('th', null, showsPenalties ? (qualifying ? 'QUALI' : 'PACE') : 'P'), showsPenalties ? h('th', { class: 'num' }, 'GRID') : null,
      h('th', null, 'DRIVER'), h('th', { class: 'car' }, 'TEAM'), qualifying ? h('th', null, 'BEST LAP') : null, qualifying ? h('th', null, 'GAP') : null)),
    h('tbody', null, ...rows),
  );

  let tyre = data.tyre;
  const wet = data.weather === 'rain';
  const advice = h('p', { class: 'grid-tyre-advice', role: 'status' });
  const refreshAdvice = (): void => {
    advice.textContent = wet
      ? tyre === 'wet' ? 'Wet tyres recommended for this start.' : 'Wet tyres recommended: slicks have very little grip in rain.'
      : tyre === 'wet' ? 'Choose a slick for the dry start; wets wear quickly on dry asphalt.' : 'Slicks are recommended for the dry start.';
  };
  const tyreSel = selector(
    'START TYRES',
    () => [h('span', { class: 'sel-inline' }, h('span', { class: 'swatch', style: `background:${TYRES[tyre].color}` }), h('strong', null, TYRES[tyre].name))],
    (dir) => {
      tyre = TYRE_ORDER[(TYRE_ORDER.indexOf(tyre) + dir + TYRE_ORDER.length) % TYRE_ORDER.length]!;
      tyreSel.refresh();
      refreshAdvice();
      app.sfx('move');
    },
  );
  refreshAdvice();
  const start = h('button', { class: 'btn big primary', type: 'button' }, 'START RACE');
  const quit = h('button', { class: 'btn', type: 'button' }, 'MAIN MENU');
  menu.add({ el: tyreSel.el, onLeft: () => tyreSel.step(-1), onRight: () => tyreSel.step(1), onActivate: () => menu.handle('down') });
  menu.add({ el: start, onActivate: () => (app.sfx('select'), app.startFromGrid(tyre)) });
  menu.add({ el: quit, onActivate: () => (app.sfx('back'), app.toTitle()) });

  const notes: HTMLElement[] = [];
  const rec = qualifying?.record;
  if (rec?.broken) notes.push(h('p', { class: 'note earned' }, rec.record.you ? '★ NEW TRACK RECORD' : '★ NEW TRACK RECORD  (SET BY A COMPUTER DRIVER)', h('small', null, `${formatLap(rec.record.time)}  ·  ${holderText(rec.record)}`)));
  if (mine.position === 1 && (!qualifying || Number.isFinite(mineBest))) {
    const title = startingPosition === 1 ? '★ POLE POSITION' : qualifying ? '★ FASTEST IN QUALIFYING' : '★ FASTEST BY PACE';
    notes.push(h('p', { class: 'note earned' }, title, qualifying ? h('small', null, formatLap(mineBest)) : null));
  }
  else if (mine.out) notes.push(h('p', { class: 'note' }, '✖ OUT OF THE SESSION', h('small', null, `${WHY_OUT[mine.out].long}${Number.isFinite(mineBest) ? '' : ': you start from the back of the grid'}`)));
  else if (qualifying && !Number.isFinite(mineBest)) notes.push(h('p', { class: 'note' }, 'NO TIME SET', h('small', null, 'you start from the back of the grid')));

  const payout = h(
    'div',
    { class: 'payout' },
    h('div', { class: 'big-pos' }, place(startingPosition)),
    h('div', { class: 'big-label' }, 'YOU START'),
    h('div', { class: 'forecast' }, h('span', { class: `pill-tag${wet ? ' rain' : ''}` }, wet ? 'RAIN AT START' : 'DRY AT START')),
    tyreSel.el,
    advice,
    h('div', { class: 'actions' }, start, quit),
    showsPenalties ? line(qualifying ? 'Qualified' : 'By pace', place(mine.position)) : null,
    myEngine?.penalty ? line('Engine penalty', `${myEngine.penalty} grid places`, 'bad') : null,
    qualifying ? line('Your lap', Number.isFinite(mineBest) ? formatLap(mineBest) : 'NO TIME') : null,
    qualifying ? line('Laps run', String(mine.laps ?? 0)) : null,
    line(showsPenalties ? (qualifying ? 'Fastest qualifier' : 'Top by pace') : 'Pole', Number.isFinite(poleBest) ? `${poleCode}  ${formatLap(poleBest)}` : poleCode),
    rec ? line('Pole record', `${formatLap(rec.record.time)}  ${rec.record.you ? '(yours)' : ''}`.trim(), rec.record.you ? 'total' : '') : null,
    qualifying ? line('Session', `${Math.round(qualifying.length / 60)} min`) : null,
    ...notes,
  );

  const tableWrap = h('div', { class: 'table-wrap' }, h('h3', { class: 'section' }, qualifying ? 'QUALIFYING' : 'GRID BY PACE'), h('div', { class: 'table-scroll' }, table));
  // Scroll the grid table, not the whole screen: the tyre choice stays in view on phones.
  const mineRow = rows.find((row) => row.classList.contains('me'));
  if (mineRow) requestAnimationFrame(() => {
    const hidden = mineRow.getBoundingClientRect().bottom - tableWrap.getBoundingClientRect().bottom;
    if (hidden > 0) tableWrap.scrollTop += hidden;
  });

  const el = h(
    'div',
    { class: 'screen results grid' },
    h(
      'div',
      { class: 'panel full' },
      h('div', { class: 'garage-head' }, h('h2', null, 'STARTING GRID'), h('div', { class: 'head-right' }, h('span', { class: 'label' }, `${qualifying ? 'QUALIFYING' : 'GRID BY PACE'}  ·  ${event.venue.toUpperCase()}`))),
      h('div', { class: 'results-body single' }, tableWrap, payout),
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
