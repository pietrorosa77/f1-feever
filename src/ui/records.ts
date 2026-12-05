import type { Action } from '../core/input';
import { CIRCUITS, type Event } from '../game/calendar';
import type { Honours } from '../game/career';
import { recordOf, type LapRecord, type RecordBook, type RecordKind } from '../game/records';
import { formatLap } from '../render/hud';
import { h } from './dom';
import { Menu } from './menu';
import { selector, type Selector } from './selector';
import type { AppApi, CareerSummary, Screen } from './types';

/** "M. Hartmann": the initial and the family name, for the places where the whole name is too long. */
export const shortName = (name: string): string => {
  const parts = name.split(' ');
  return parts.length < 2 ? name : `${parts[0]![0]}. ${parts.slice(1).join(' ')}`;
};

/** Who set a record, and when: "M. Hartmann  ·  2024". */
export const holderText = (r: LapRecord): string => `${shortName(r.driver)}${r.year ? `  ·  ${r.year}` : ''}`;

/** The two records of a circuit, as the menus show them under the circuit: the lap of a race, and the lap of a session (the pole). */
export function recordLines(book: RecordBook, event: Event): HTMLElement {
  const line = (label: string, kind: RecordKind): HTMLElement => {
    const r = recordOf(book, event.id, kind);
    return h(
      'div',
      { class: `rec-line${r?.you ? ' mine' : ''}` },
      h('span', { class: 'rec-tag' }, label),
      h('b', null, r ? formatLap(r.time) : '-:--.---'),
      h('small', null, r ? holderText(r) : ''),
    );
  };
  return h('div', { class: 'records' }, line('LAP RECORD', 'race'), line('POLE RECORD', 'quali'));
}

type Page = 'records' | 'fame';

const place = (n: number): string => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;
};

/** Every circuit with the fastest race lap and the fastest qualifying lap on it, and who set them. The records of the player are picked out. */
function recordsTable(book: RecordBook): HTMLElement {
  const cell = (r: LapRecord | null): HTMLElement[] => [
    h('td', { class: `num lap${r?.you ? ' mine' : ''}` }, r ? formatLap(r.time) : '-'),
    h('td', { class: `dim who${r?.you ? ' mine' : ''}` }, r ? holderText(r) : ''),
  ];
  const rows = CIRCUITS.map((e) => h('tr', null, h('td', null, h('span', { class: 'name' }, e.venue), h('span', { class: 'dim code' }, `  ${e.code}`)), ...cell(recordOf(book, e.id, 'race')), ...cell(recordOf(book, e.id, 'quali'))));
  return h(
    'table',
    { class: 'tbl records-tbl' },
    h('thead', null, h('tr', null, h('th', null, 'CIRCUIT'), h('th', { class: 'num' }, 'LAP RECORD'), h('th', null, 'BY'), h('th', { class: 'num' }, 'POLE RECORD'), h('th', null, 'BY'))),
    h('tbody', null, ...rows),
  );
}

/** The champions of every season of the career, and what it has made of the player. */
function fameBlock(summary: CareerSummary | null): HTMLElement {
  const history: Honours[] = summary?.history ?? [];
  if (!history.length) {
    return h('p', { class: 'setup-tip' }, 'No season has been completed yet. The champions of every season of your career, drivers and constructors, are kept here.');
  }
  const mine = history.map((x) => x.player).filter((p): p is NonNullable<typeof p> => !!p);
  const titles = mine.filter((p) => p.position === 1).length;
  const wins = mine.reduce((n, p) => n + p.wins, 0);
  const podiums = mine.reduce((n, p) => n + p.podiums, 0);
  const best = mine.length ? Math.min(...mine.map((p) => p.position)) : 0;
  const byTeam = new Map<string, number>();
  for (const x of history) byTeam.set(x.constructors.name, (byTeam.get(x.constructors.name) ?? 0) + 1);
  const top = [...byTeam.entries()].sort((a, b) => b[1] - a[1])[0];
  const stat = (label: string, value: string): HTMLElement => h('div', { class: 'pay-line' }, h('span', null, label), h('b', null, value));
  const rows = history
    .slice()
    .reverse()
    .map((x) =>
      h(
        'tr',
        { class: x.player?.position === 1 ? 'me' : '' },
        h('td', { class: 'pos' }, String(x.year)),
        h('td', null, h('span', { class: 'name' }, x.champion.name), h('span', { class: 'dim' }, `  ${x.champion.team}`)),
        h('td', null, h('span', { class: 'name' }, x.constructors.name)),
        h('td', { class: 'dim' }, x.player ? `${place(x.player.position)}  ·  ${x.player.team}` : '-'),
      ),
    );
  return h(
    'div',
    { class: 'fame' },
    h(
      'div',
      { class: 'fame-stats' },
      stat('Seasons', String(history.length)),
      stat('Your titles', String(titles)),
      stat('Wins', String(wins)),
      stat('Podiums', String(podiums)),
      stat('Best finish', best ? place(best) : '-'),
      stat('Most titles, constructors', top ? `${top[0]}  ·  ${top[1]}` : '-'),
    ),
    h(
      'table',
      { class: 'tbl' },
      h('thead', null, h('tr', null, h('th', null, 'YEAR'), h('th', null, "DRIVERS' CHAMPION"), h('th', null, "CONSTRUCTORS' CHAMPION"), h('th', null, 'YOU'))),
      h('tbody', null, ...rows),
    ),
  );
}

/** The record book and the honours of the career, over whatever screen is under them. */
export function createRecordsScreen(app: AppApi, start: Page = 'records'): Screen {
  const menu = new Menu((k) => app.sfx(k));
  let page: Page = start;
  const holder = h('div', { class: 'table-scroll' });
  const draw = (): void => {
    holder.replaceChildren(page === 'records' ? recordsTable(app.records()) : fameBlock(app.careerSummary()));
  };
  const sel: Selector = selector(
    'SHOW',
    () => (page === 'records' ? [h('strong', null, 'LAP RECORDS'), h('small', null, 'the fastest lap of a race and of a session, on every circuit')] : [h('strong', null, 'HALL OF FAME'), h('small', null, 'the champions of your career')]),
    () => {
      page = page === 'records' ? 'fame' : 'records';
      sel.refresh();
      draw();
      app.sfx('move');
    },
  );
  draw();
  const close = (): void => {
    app.sfx('back');
    app.closeOverlay();
  };
  const back = h('button', { class: 'btn', type: 'button', onclick: close }, 'BACK');
  menu.add({ el: sel.el, onLeft: () => sel.step(1), onRight: () => sel.step(1), onActivate: () => sel.step(1) });
  menu.add({ el: back, onActivate: close });
  const scroller = h('div', { class: 'table-wrap' }, sel.el, holder);
  const el = h(
    'div',
    { class: 'screen standings records-screen' },
    h(
      'div',
      { class: 'panel wide' },
      h('div', { class: 'panel-head' }, h('h2', null, 'RECORDS & HONOURS')),
      scroller,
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
      // On the row that switches the page, up and down read the table: there are more circuits than the window shows.
      if ((action === 'up' || action === 'down') && menu.index === 0) {
        const dir = action === 'down' ? 1 : -1;
        const end = dir > 0 ? scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2 : scroller.scrollTop <= 0;
        if (!end) {
          scroller.scrollBy({ top: dir * 140, behavior: 'smooth' });
          return true;
        }
      }
      return menu.handle(action);
    },
  };
}
