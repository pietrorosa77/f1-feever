import { afterEach, describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { CAREER_VERSION, completeOffseason, decodeCareer, newCareer, planOffseason, playerSeat, type Career, type Standings } from '../src/game/career';
import { makeDriver, takenBy } from '../src/game/names';
import { FIRST_YEAR, GRID, RETIRE_AGE, TEAMS, applyRoster, resetRoster, strengthOf, type Driver } from '../src/game/roster';

afterEach(() => resetRoster());

/** How a season might end: the quicker cars and drivers score more, with some luck in it. */
function standingsOf(career: Career, seed: number): Standings {
  const rng = new Rng(seed);
  const rows = career.teams
    .flatMap((t, i) => t.drivers.map((d) => ({ code: d.code, team: i, score: strengthOf(t.ratings) * 0.6 + d.skill * 4 + rng.range(-0.3, 0.3) })))
    .sort((a, b) => b.score - a.score);
  const drivers = rows.map((r, i) => ({ code: r.code, points: Math.max(0, 400 - i * 18), wins: Math.max(0, 8 - i), podiums: Math.max(0, 12 - i * 2) }));
  const byTeam = new Map<string, number>(TEAMS.map((t) => [t.id, 0]));
  rows.forEach((r, i) => byTeam.set(TEAMS[r.team]!.id, byTeam.get(TEAMS[r.team]!.id)! + drivers[i]!.points));
  const teams = TEAMS.map((t) => ({ id: t.id, points: byTeam.get(t.id)! })).sort((a, b) => b.points - a.points);
  return { drivers, teams };
}

const drivers = (c: Career) => c.teams.flatMap((t) => t.drivers);

/** Everything that must be true of any grid. */
function checkGrid(c: Career, label: string): void {
  const all = drivers(c);
  expect(all, label).toHaveLength(22);
  expect(new Set(all.map((d) => d.code)).size, `${label}: codes`).toBe(22);
  expect(new Set(all.map((d) => d.number)).size, `${label}: numbers`).toBe(22);
  expect(new Set(all.map((d) => d.surname)).size, `${label}: surnames`).toBe(22);
  for (const d of all) {
    expect(d.code, label).toMatch(/^[A-Z]{3}$/);
    expect(d.skill, `${label} ${d.name}`).toBeGreaterThanOrEqual(0.86);
    expect(d.skill, `${label} ${d.name}`).toBeLessThanOrEqual(1);
    expect(d.potential, `${label} ${d.name}`).toBeGreaterThanOrEqual(d.skill);
    expect(d.until, `${label} ${d.name} has a contract`).toBeGreaterThanOrEqual(c.year);
  }
  for (const t of c.teams) for (const r of t.ratings) expect(r, label).toBeGreaterThanOrEqual(3), expect(r, label).toBeLessThanOrEqual(5);
  expect(all.some((d) => d.code === c.player), `${label}: the player has a seat`).toBe(true);
}

describe('a career', () => {
  it('starts on the 2026 grid, with a three-season contract for the player', () => {
    const c = newCareer('LEC', 5);
    expect(c.year).toBe(FIRST_YEAR);
    checkGrid(c, 'start');
    expect(playerSeat(c).driver.until).toBeGreaterThanOrEqual(FIRST_YEAR + 2);
    expect(c.version).toBe(CAREER_VERSION);
  });

  it('adds a custom pilot to the chosen starter team without changing the quick race roster', () => {
    const c = newCareer({ name: '  Mia   de Vries  ', age: 24, team: 'haas' }, 31);
    const { team, driver } = playerSeat(c);
    expect(TEAMS[team]!.id).toBe('haas');
    expect(driver).toMatchObject({ name: 'Mia de Vries', surname: 'de Vries', age: 24, until: FIRST_YEAR + 2, slug: '' });
    checkGrid(c, 'custom pilot');
    expect(GRID.some((e) => e.driver.code === c.player)).toBe(false);

    applyRoster(c.teams);
    expect(GRID.find((e) => e.driver.code === c.player)?.driver).toEqual(driver);
    resetRoster();
    expect(GRID.some((e) => e.driver.code === 'CAM')).toBe(true);
    expect(GRID.some((e) => e.driver.code === c.player)).toBe(false);
  });

  it('rejects blank names, ages outside the career range, and teams without a starter offer', () => {
    const pilot = { name: 'Rookie', age: 20, team: 'audi' };
    expect(() => newCareer({ ...pilot, name: '  ' }, 31)).toThrow('pilot name');
    expect(() => newCareer({ ...pilot, age: 17 }, 31)).toThrow('Choose an age');
    expect(() => newCareer({ ...pilot, age: 36 }, 31)).toThrow('Choose an age');
    expect(() => newCareer({ ...pilot, team: 'ferrari' }, 31)).toThrow('starting seat');

    const c = newCareer({ ...pilot, age: RETIRE_AGE }, 31);
    expect(playerSeat(c).driver.surname).toBe('Rookie');
    expect(planOffseason(c, standingsOf(c, 1)).fate).toBe('retires');
  });

  it('retires every driver who is 35 or more at the end of the season, and brings up new ones with new names', () => {
    const c = newCareer('LEC', 11);
    const old = drivers(c).filter((d) => d.age >= RETIRE_AGE).map((d) => d.code);
    // Alonso, Hamilton, Hülkenberg, Pérez and Bottas.
    expect(old.sort()).toEqual(['ALO', 'BOT', 'HAM', 'HUL', 'PER']);
    const { career: next, report } = completeOffseason(c, standingsOf(c, 1));
    expect(next.year).toBe(FIRST_YEAR + 1);
    checkGrid(next, 'first winter');
    const now = new Set(drivers(next).map((d) => d.code));
    for (const code of old) expect(now.has(code), `${code} has retired`).toBe(false);
    expect(report.retired.map((r) => r.name).sort()).toEqual(['Fernando Alonso', 'Lewis Hamilton', 'Nico Hülkenberg', 'Sergio Pérez', 'Valtteri Bottas']);
    expect(report.rookies).toHaveLength(5);
    for (const r of report.rookies) {
      expect(r.age).toBeGreaterThanOrEqual(18);
      expect(r.age).toBeLessThanOrEqual(22);
    }
    // The 22 are in 11 teams of two, and nobody on the grid is older than 35.
    for (const d of drivers(next)) expect(d.age).toBeLessThanOrEqual(RETIRE_AGE);
    expect(next.history).toHaveLength(1);
    expect(next.history[0]!.year).toBe(FIRST_YEAR);
  });

  it('keeps a full grid for thirty seasons: no one is older than 35, and the same career always goes the same way', () => {
    const run = (): Career => {
      let c = newCareer('NOR', 99);
      for (let s = 0; s < 30; s++) {
        const st = standingsOf(c, 1000 + s);
        const plan = planOffseason(c, st);
        let choice = null;
        if (plan.fate === 'retires') choice = { kind: 'successor' as const, code: plan.successors[1]!.code };
        else if (plan.fate === 'contract-ends' && plan.offers.length > 1) choice = { kind: 'join' as const, team: plan.offers[1]!.team };
        c = completeOffseason(c, st, choice).career;
        checkGrid(c, `season ${c.year}`);
        for (const d of drivers(c)) expect(d.age).toBeLessThanOrEqual(RETIRE_AGE);
      }
      return c;
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(a.history).toHaveLength(30);
    expect(a.year).toBe(FIRST_YEAR + 30);
    // Over thirty winters a lot of new people came and went: the names are all new, the numbers are not all the old ones.
    expect(drivers(a).some((d) => d.slug === '')).toBe(true);
  });

  it('moves drivers whose contract is over to the teams that want them, and the best teams choose first', () => {
    const c = newCareer('VER', 3);
    const st = standingsOf(c, 21);
    const { career: next, report } = completeOffseason(c, st);
    // Everyone whose contract ran out signed with a team (the same one or another); the drivers under contract did not move.
    const out = new Set(drivers(c).filter((d) => d.until <= c.year && d.age < RETIRE_AGE).map((d) => d.name));
    const touched = new Set([...report.moves.map((m) => m.name), ...report.stays.map((s) => s.name)]);
    for (const name of out) expect(touched.has(name), `${name} signed`).toBe(true);
    for (const t of c.teams) for (const d of t.drivers) {
      if (d.until > c.year && d.age < RETIRE_AGE) {
        const now = next.teams.find((n) => n.drivers.some((x) => x.code === d.code));
        expect(now, `${d.name} still on the grid`).toBeDefined();
        expect(now!.drivers.some((x) => x.code === d.code)).toBe(true);
      }
    }
    // The champions' team had its pick of the market: it ended with a driver who is at least as good as the one that team that finished last got.
    const best = st.teams[0]!.id;
    const worst = st.teams.at(-1)!.id;
    const skillOf = (id: string): number => Math.max(...next.teams[TEAMS.findIndex((t) => t.id === id)]!.drivers.map((d) => d.skill));
    expect(skillOf(best)).toBeGreaterThanOrEqual(skillOf(worst) - 0.001);
  });

  it('makes the player an offer from the teams that have a seat when his contract is over, and lets him take it', () => {
    let c = newCareer('NOR', 8);
    // The contract of a new career runs three seasons: go to the end of the third, and win the title, so that every team will have him.
    for (let s = 0; s < 2; s++) c = completeOffseason(c, standingsOf(c, 50 + s)).career;
    expect(c.year).toBe(FIRST_YEAR + 2);
    const st = standingsOf(c, 77);
    // Put the player on top of the table.
    const me = c.player;
    st.drivers.sort((a, b) => Number(b.code === me) - Number(a.code === me));
    const plan = planOffseason(c, st);
    expect(plan.fate).toBe('contract-ends');
    expect(plan.offers[0]!.stay).toBe(true);
    expect(plan.offers.length).toBeGreaterThan(1);
    for (const o of plan.offers) expect(o.until).toBeGreaterThan(c.year);
    const target = plan.offers[1]!;
    const { career: next, report } = completeOffseason(c, st, { kind: 'join', team: target.team });
    const seat = playerSeat(next);
    expect(TEAMS[seat.team]!.id).toBe(target.team);
    expect(report.player.event).toBe('joins');
    expect(seat.driver.until).toBe(target.until);
    checkGrid(next, 'after the move');
    // Staying instead keeps him where he is, with a new contract.
    const stay = completeOffseason(c, st, { kind: 'stay' });
    expect(TEAMS[playerSeat(stay.career).team]!.id).toBe(TEAMS[playerSeat(c).team]!.id);
    expect(stay.report.player.event).toBe('stays');
    expect(playerSeat(stay.career).driver.until).toBeGreaterThan(c.year);
  });

  it('gives a player whose driver retires a choice of successors, who takes the same seat', () => {
    const c = newCareer('HAM', 4);
    const st = standingsOf(c, 5);
    const plan = planOffseason(c, st);
    expect(plan.fate).toBe('retires');
    expect(plan.successors).toHaveLength(3);
    // A real choice: the younger the driver, the less he does now and the more he will grow into.
    const [young, middle, old] = plan.successors as [Driver, Driver, Driver];
    expect([young.age < middle.age, middle.age < old.age, young.skill < middle.skill, middle.skill < old.skill, young.potential > middle.potential, middle.potential > old.potential]).toEqual(Array(6).fill(true));
    expect(old.potential).toBe(old.skill);
    const pick = plan.successors[2]!;
    const seat = playerSeat(c);
    const { career: next, report } = completeOffseason(c, st, { kind: 'successor', code: pick.code });
    expect(next.player).toBe(pick.code);
    expect(playerSeat(next).team).toBe(seat.team);
    expect(report.player.event).toBe('successor');
    checkGrid(next, 'after the retirement');
    // Whatever the player does not choose, the same winter is the same.
    expect(completeOffseason(c, st, { kind: 'successor', code: pick.code }).career).toEqual(next);
    expect(completeOffseason(c, st, null).career.player).toBe(plan.successors[0]!.code);
  });

  it('builds the cars for next season from where the teams finished, within the ratings the game has', () => {
    const c = newCareer('LEC', 2);
    const st = standingsOf(c, 9);
    const { report } = completeOffseason(c, st);
    expect(report.cars).toHaveLength(11);
    // Not all the same: some cars gain and some lose, and none by much in a year.
    const deltas = report.cars.map((x) => x.after - x.before);
    expect(Math.max(...deltas)).toBeGreaterThan(0);
    expect(Math.min(...deltas)).toBeLessThan(0);
    for (const dlt of deltas) expect(Math.abs(dlt)).toBeLessThan(0.5);
  });

  it('is saved and read back whole, and refuses what it did not save', () => {
    let c = newCareer('PIA', 6);
    c = completeOffseason(c, standingsOf(c, 4)).career;
    const back = decodeCareer(JSON.parse(JSON.stringify(c)));
    expect(back).toEqual(c);
    expect(decodeCareer(null)).toBeNull();
    expect(decodeCareer({ ...c, version: 99 })).toBeNull();
    expect(decodeCareer({ ...c, player: 'ZZZ' })).toBeNull();
    expect(decodeCareer({ ...c, teams: c.teams.slice(1) })).toBeNull();
  });

  it('puts a career on the grid and takes it off again', () => {
    let c = newCareer('LEC', 1);
    c = completeOffseason(c, standingsOf(c, 1)).career;
    applyRoster(c.teams);
    expect(GRID.map((e) => e.driver.code)).toEqual(drivers(c).map((d) => d.code));
    expect(GRID.some((e) => e.driver.code === 'HAM')).toBe(false);
    resetRoster();
    expect(GRID.some((e) => e.driver.code === 'HAM')).toBe(true);
    expect(GRID).toHaveLength(22);
  });
});

describe('the names of new drivers', () => {
  it('gives every driver a code, a number and a name that nobody on the grid has', () => {
    const base = newCareer('LEC', 1);
    const taken = takenBy(drivers(base));
    const rng = new Rng(7);
    const made = Array.from({ length: 150 }, () => makeDriver(rng, taken, { age: 20, skill: 0.9, until: 2030 }));
    expect(new Set(made.map((d) => d.code)).size).toBe(150);
    expect(new Set(made.map((d) => d.number)).size).toBeLessThanOrEqual(98);
    for (const d of made) {
      expect(d.code).toMatch(/^[A-Z]{3}$/);
      expect(d.name).toContain(' ');
      expect(d.slug).toBe('');
      expect(d.helmet).toMatch(/^#[0-9a-f]{6}$/);
      expect(drivers(base).some((x) => x.code === d.code || x.name === d.name)).toBe(false);
    }
  });
});
