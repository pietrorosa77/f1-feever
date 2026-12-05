import type { Action } from '../core/input';
import { playerSeat, ratingOf, type Offer } from '../game/career';
import { TEAMS, type Driver, type Team } from '../game/roster';
import { carPreviewUrl, helmetUrl, lookOf } from '../render/sprites';
import { append, clear, h } from './dom';
import { Menu } from './menu';
import { selector, type Selector } from './selector';
import type { AppApi, Screen } from './types';

const wrap = (v: number, dir: number, n: number): number => (((v + dir) % n) + n) % n;

const place = (n: number): string => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;
};

/** A rating of 3 to 5 as the share of a bar (the same one the setup screen draws). */
const barOf = (rating: number): number => Math.round(((rating - 2) / 3) * 100);
/** A skill (0.88 to 1) as the share of a bar. */
const skillBar = (skill: number): number => Math.round(Math.min(1, Math.max(0, (skill - 0.88) / 0.12)) * 100);

const bar = (label: string, value: number, text?: string): HTMLElement =>
  h('div', { class: 'stat' }, h('span', null, label), h('div', { class: 'bar' }, h('i', { style: `width:${value}%` })), text ? h('b', null, text) : null);

const teamById = (id: string): Team => TEAMS.find((t) => t.id === id)!;

/**
 * What the winter asks of the player, when it asks him something: his contract is over and teams make him offers, or his driver
 * retires and he picks who takes the seat. The cars and the drivers are drawn for what is on offer.
 */
export function createFutureScreen(app: AppApi): Screen {
  const winter = app.winter()!;
  const plan = winter.plan;
  const career = app.career()!;
  const seat = playerSeat(career);
  const me: Driver = seat.driver;
  const ownTeam = TEAMS[seat.team]!;
  const retire = plan.fate === 'retires';
  const menu = new Menu((k) => app.sfx(k));
  let ix = 0;
  const count = (): number => (retire ? plan.successors.length : plan.offers.length);

  const preview = h('img', { class: 'car-preview', alt: '' });
  const carName = h('h3', { class: 'car-name' });
  const blurb = h('p', { class: 'blurb' });
  const stats = h('div', { class: 'stats' });
  const card = h('div', { class: 'driver-card' });
  const tip = h('p', { class: 'setup-tip' });

  const offer = (): Offer => plan.offers[ix]!;
  const kinds = ['A PRODIGY: not ready yet, with a great deal to grow into and a long career ahead', 'THE COMPLETE DRIVER: good now, and good for years', 'A SAFE PAIR OF HANDS: the quickest now, and no better to come'];

  const refresh = (): void => {
    clear(stats);
    if (retire) {
      const s = plan.successors[ix]!;
      preview.src = carPreviewUrl(lookOf(ownTeam, s), 360);
      carName.textContent = s.name;
      blurb.textContent = `${s.country}  ·  age ${s.age}  ·  #${s.number}`;
      append(stats, [bar('RATING', skillBar(s.skill), String(ratingOf(s.skill))), bar('POTENTIAL', skillBar(s.potential), String(ratingOf(s.potential)))]);
      clear(card);
      append(card, [h('img', { src: helmetUrl(ownTeam, s, 96), alt: '' }), h('div', null, h('b', null, s.name), h('small', null, `contract to ${s.until}  ·  ${ownTeam.name}`))]);
      tip.textContent = kinds[ix] ?? '';
    } else {
      const o = offer();
      const t = teamById(o.team);
      preview.src = carPreviewUrl(lookOf(t, me), 360);
      carName.textContent = t.name;
      blurb.textContent = `${t.chassis}  ·  ${t.engine} power unit  ·  ${t.base}`;
      const [speed, accel, grip, tough] = t.ratings;
      append(stats, [bar('SPEED', barOf(speed)), bar('ACCELERATION', barOf(accel)), bar('GRIP', barOf(grip)), bar('TOUGHNESS', barOf(tough))]);
      clear(card);
      append(card, [h('img', { src: helmetUrl(t, me, 96), alt: '' }), h('div', null, h('b', null, me.name), h('small', null, `${o.stay ? 'a new contract' : 'a contract'} to ${o.until}`))]);
      tip.textContent = `${o.stay ? 'Your own team wants you to stay. ' : ''}${t.name} finished ${place(o.rank)} in the constructors' championship${o.stay ? '' : ` and has ${o.seats === 1 ? 'a seat' : `${o.seats} seats`} to fill`}.`;
    }
  };

  const sel: Selector = selector(
    retire ? 'SUCCESSOR' : 'OFFER',
    () => {
      if (retire) {
        const s = plan.successors[ix]!;
        return [h('strong', null, s.name), h('small', null, `${s.country}  ·  age ${s.age}  ·  rating ${ratingOf(s.skill)}`)];
      }
      const o = offer();
      return [h('strong', null, `${o.stay ? 'STAY AT ' : ''}${teamById(o.team).name}`), h('small', null, `contract to ${o.until}  ·  ${place(o.rank)} in the constructors'`)];
    },
    (d) => {
      ix = wrap(ix, d, count());
      sel.refresh();
      refresh();
      app.sfx('move');
    },
  );

  const confirm = h('button', { class: 'btn big primary', type: 'button' }, retire ? 'TAKE THE SEAT' : 'SIGN THE CONTRACT');
  const back = h('button', { class: 'btn', type: 'button' }, 'BACK');
  const decide = (): void => {
    app.sfx('select');
    if (retire) app.decideFuture({ kind: 'successor', code: plan.successors[ix]!.code });
    else app.decideFuture(offer().stay ? { kind: 'stay' } : { kind: 'join', team: offer().team });
  };
  const goBack = (): void => {
    app.sfx('back');
    app.afterResults();
  };
  menu.add({ el: sel.el, onLeft: () => sel.step(-1), onRight: () => sel.step(1), onActivate: () => menu.handle('down') });
  menu.add({ el: confirm, onActivate: decide });
  menu.add({ el: back, onActivate: goBack });
  menu.select(0, false, true);
  refresh();

  const headline = retire ? `${me.name.toUpperCase()} RETIRES` : 'YOUR CONTRACT IS OVER';
  const note = retire
    ? `${me.name} is ${me.age} and retires after this season. ${ownTeam.name} needs a driver for the seat: you take the wheel of the one you pick.`
    : `${me.name}'s contract with ${ownTeam.name} ends this season. These teams want you: you finished ${place(plan.position)} in the drivers' championship, and the better you finish, the better the team that wants you.`;

  const el = h(
    'div',
    { class: 'screen setup future' },
    h(
      'div',
      { class: 'panel wide' },
      h('div', { class: 'panel-head' }, h('h2', null, headline), h('span', { class: 'label' }, `${plan.year}  ·  THE WINTER`)),
      h(
        'div',
        { class: 'setup-grid' },
        h('div', { class: 'car-card' }, preview, carName, blurb, stats, card, tip),
        h('div', { class: 'rows' }, h('p', { class: 'setup-tip' }, note), sel.el, h('div', { class: 'actions' }, confirm, back)),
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
  };
}

/** The news of the winter: who retires, who comes in, who moves, and how the cars of next season compare with this one's. */
export function createOffseasonScreen(app: AppApi): Screen {
  const report = app.winter()!.report!;
  const menu = new Menu((k) => app.sfx(k));
  const list = (items: HTMLElement[], none: string): HTMLElement => h('ul', { class: 'news-list' }, ...(items.length ? items : [h('li', { class: 'dim' }, none)]));
  const li = (mine: boolean, ...children: (string | HTMLElement)[]): HTMLElement => h('li', { class: mine ? 'me' : '' }, ...children);

  const retired = report.retired.map((r) => li(r.player, h('b', null, r.name), h('small', null, `age ${r.age}  ·  ${r.team}`)));
  const rookies = report.rookies.map((r) =>
    li(r.player, h('b', null, r.name), h('small', null, `${r.country}  ·  age ${r.age}  ·  rating ${ratingOf(r.skill)}  ·  ${r.team}`)),
  );
  const moves = report.moves.map((m) => li(m.player, h('b', null, m.name), h('small', null, `${m.from}  →  ${m.to}`)));
  const stays = report.stays.map((s) => li(s.player, h('b', null, s.name), h('small', null, `stays at ${s.team}  ·  to ${s.until}`)));
  const cars = report.cars
    .slice()
    .sort((a, b) => b.after - a.after)
    .map((c) => {
      const delta = c.after - c.before;
      const mine = c.id === report.player.teamId;
      return li(
        mine,
        h('b', null, c.name),
        h('small', null, `${c.before.toFixed(2)}  →  ${c.after.toFixed(2)}  `, h('span', { class: delta >= 0 ? 'up' : 'down' }, `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(2)}`)),
      );
    });

  const event = report.player.event;
  const headline =
    event === 'successor'
      ? `YOU TAKE OVER AT ${report.player.team.toUpperCase()} AS ${report.player.name.toUpperCase()}`
      : event === 'joins'
        ? `YOU MOVE TO ${report.player.team.toUpperCase()}`
        : event === 'stays'
          ? `YOU STAY AT ${report.player.team.toUpperCase()}`
          : `YOU DRIVE FOR ${report.player.team.toUpperCase()} AGAIN`;

  const next = h('button', { class: 'btn big primary', type: 'button' }, `GO TO ${report.year}`);
  menu.add({
    el: next,
    onActivate: () => {
      app.sfx('select');
      app.startNewSeason();
    },
  });

  const column = (title: string, ...body: HTMLElement[]): HTMLElement => h('div', { class: 'news-col' }, h('h3', { class: 'section' }, title), ...body);
  const grid = h(
    'div',
    { class: 'news-grid' },
    column('RETIREMENTS', list(retired, 'nobody retires this winter: no driver is old enough'), h('h3', { class: 'section' }, 'NEW DRIVERS'), list(rookies, 'nobody new')),
    column('TRANSFERS', list(moves, 'nobody changes team'), h('h3', { class: 'section' }, 'NEW CONTRACTS'), list(stays, 'no contract was signed')),
    column(`THE CARS OF ${report.year}`, list(cars, '')),
  );
  const el = h(
    'div',
    { class: 'screen results winter' },
    h(
      'div',
      { class: 'panel full' },
      h('div', { class: 'garage-head' }, h('h2', null, `THE WINTER  ·  ${report.year - 1}  →  ${report.year}`), h('div', { class: 'head-right' }, h('span', { class: 'label' }, headline))),
      grid,
      h('p', { class: 'setup-tip' }, `You drive for ${report.player.team} in ${report.year}, with a contract to ${report.player.until}.`),
      h('div', { class: 'actions footer-actions' }, next),
    ),
  );
  return {
    el,
    onAction: (action: Action) => {
      if (action === 'back') return true;
      // The only button is the one that goes on, so the up and down of a keyboard or a game pad read the news.
      if (action === 'up' || action === 'down') {
        grid.scrollBy({ top: action === 'down' ? 140 : -140, behavior: 'smooth' });
        return true;
      }
      return menu.handle(action);
    },
  };
}
