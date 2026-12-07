import { afterEach, describe, expect, it } from 'vitest';
import { CALENDAR, CIRCUITS } from '../src/game/calendar';
import { ROUNDS, decodeSeason, driverStandings, engineFailureFor, newSeason, nextRound, recordRound, seasonOver, standingsOf, teamStandings } from '../src/game/championship';
import { completeOffseason, newCareer } from '../src/game/career';
import { POINTS_TABLE, SHOWER } from '../src/game/data';
import { GRID, TEAMS, applyRoster, entryFor, resetRoster } from '../src/game/roster';
import { DEFAULT_RACE, cleanRace, conditionsFor, gridOrder, roundSeed } from '../src/game/session';

const codes = GRID.map((e) => e.driver.code);
const roundOf = (first: string) => ({ order: [first, ...codes.filter((c) => c !== first)], fastest: first, weather: 'dry' as const, night: false });

describe('the grid', () => {
  it('is the 2026 field: 11 teams, 22 drivers with their numbers, and a box for each team', () => {
    expect(TEAMS).toHaveLength(11);
    expect(GRID).toHaveLength(22);
    expect(new Set(GRID.map((e) => e.driver.number)).size).toBe(22);
    expect(entryFor('HAM').team.name).toBe('Ferrari');
    expect(entryFor('PER').team.name).toBe('Cadillac');
    expect(GRID.map((e) => e.slot)).toEqual(Array.from({ length: 22 }, (_, i) => i));
  });

  it('is lined up by a qualifying session, quickest first, that always has the whole field and always the same for the same race', () => {
    const a = gridOrder(11, false);
    expect([...a].sort((x, y) => x - y)).toEqual(Array.from({ length: 22 }, (_, i) => i));
    expect(gridOrder(11, false)).toEqual(a);
    expect(gridOrder(12, false)).not.toEqual(a);
  });
});

describe('the conditions of a race', () => {
  it('runs the floodlit Grands Prix at night, and the same race in the same weather every time', () => {
    const night = (code: string) => conditionsFor(CIRCUITS.find((e) => e.code === code)!, { time: 'auto', weather: 'dry' }, 1).night;
    expect(['SIN', 'LAS', 'LUS', 'YAS', 'SAK', 'JED'].every(night)).toBe(true);
    expect(['MNZ', 'MCO', 'SPA', 'MEL'].some(night)).toBe(false);
    const spa = CIRCUITS.find((e) => e.code === 'SPA')!;
    expect(conditionsFor(spa, { time: 'auto', weather: 'auto' }, 5)).toEqual(conditionsFor(spa, { time: 'auto', weather: 'auto' }, 5));
    expect(conditionsFor(spa, { time: 'night', weather: 'rain' }, 5)).toEqual({ night: true, weather: 'rain', shower: null });
  });

  it('keeps rain to about one or two rounds per AUTO career season, including mid-race showers', () => {
    const seasons = 600;
    let rainy = 0;
    for (let seed = 0; seed < seasons; seed++) {
      CALENDAR.forEach((event, round) => {
        const { weather, shower } = conditionsFor(event, DEFAULT_RACE, roundSeed(seed, round));
        if (weather === 'rain' || shower !== null) rainy++;
      });
    }
    expect(rainy / seasons).toBeGreaterThan(1.4);
    expect(rainy / seasons).toBeLessThan(2);
  });

  it('keeps wet starts and showers occasional in AUTO, and honours manually chosen weather', () => {
    const spa = CIRCUITS.find((e) => e.code === 'SPA')!;
    const yas = CIRCUITS.find((e) => e.code === 'YAS')!;
    const sample = (event: typeof spa) => {
      const races = 3000;
      let dry = 0;
      let showers = 0;
      for (let seed = 0; seed < races; seed++) {
        const c = conditionsFor(event, DEFAULT_RACE, seed);
        if (c.weather !== 'dry') {
          expect(c.shower, 'a race that starts in the rain has no shower to come').toBeNull();
          continue;
        }
        dry++;
        if (c.shower === null) continue;
        showers++;
        expect(c.shower).toBeGreaterThanOrEqual(SHOWER.from);
        expect(c.shower).toBeLessThanOrEqual(SHOWER.to);
        expect(conditionsFor(event, DEFAULT_RACE, seed).shower).toBe(c.shower);
      }
      return { wet: (races - dry) / races, showers: showers / dry };
    };
    const wetCircuit = sample(spa);
    const dryCircuit = sample(yas);
    expect(wetCircuit.wet).toBeGreaterThan(0.05);
    expect(wetCircuit.wet).toBeLessThan(0.12);
    expect(wetCircuit.showers).toBeGreaterThan(0.02);
    expect(wetCircuit.showers).toBeLessThan(0.045);
    expect(dryCircuit.wet).toBeLessThan(0.01);
    expect(dryCircuit.showers).toBeLessThan(0.02);
    for (let seed = 0; seed < 500; seed++) {
      expect(conditionsFor(spa, { time: 'auto', weather: 'dry' }, seed)).toMatchObject({ weather: 'dry', shower: null });
      expect(conditionsFor(spa, { time: 'auto', weather: 'rain' }, seed)).toMatchObject({ weather: 'rain', shower: null });
    }
  });

  it('turns anything that is not a choice into the usual one', () => {
    expect(cleanRace({ driver: 'XXX', laps: 99, difficulty: 'nope', width: 3, time: 1, weather: 'snow', setup: { tyre: 'ice', wing: 7, spring: -1, fuel: 9 } })).toEqual(DEFAULT_RACE);
    expect(cleanRace(null)).toEqual(DEFAULT_RACE);
    expect(cleanRace({ ...DEFAULT_RACE, driver: 'NOR', laps: 5, weather: 'rain' })).toMatchObject({ driver: 'NOR', laps: 5, weather: 'rain' });
    expect(cleanRace({ ...DEFAULT_RACE, setup: { ...DEFAULT_RACE.setup, fuel: 0 } }).setup.fuel).toBe(0);
    // The setting of the width that was once there is simply gone: there is one road.
    expect(cleanRace({ ...DEFAULT_RACE, width: 'normal' })).not.toHaveProperty('width');
  });
});

describe('a championship', () => {
  it('has 23 rounds in the order of the real calendar', () => {
    expect(ROUNDS).toBe(23);
    expect(CALENDAR[0]!.venue).toBe('Albert Park');
    expect(CALENDAR[22]!.venue).toBe('Yas Marina');
  });

  it('schedules no more than one engine failure per season and can pick any seat or round', () => {
    const seasons = 2000;
    const affectedSeats = new Set<number>();
    const affectedRounds = new Set<number>();
    let affectedSeasons = 0;
    for (let seed = 0; seed < seasons; seed++) {
      let failures = 0;
      for (let round = 0; round < ROUNDS; round++) {
        const plan = engineFailureFor(seed, round);
        if (!plan) continue;
        failures++;
        affectedSeats.add(plan.car);
        affectedRounds.add(round);
        expect(engineFailureFor(seed, round)).toEqual(plan);
      }
      expect(failures, `seed ${seed}`).toBeLessThanOrEqual(1);
      if (failures) affectedSeasons++;
    }
    expect(affectedSeasons / seasons).toBeGreaterThan(0.15);
    expect(affectedSeasons / seasons).toBeLessThan(0.25);
    expect(affectedSeats).toEqual(new Set(GRID.map((e) => e.slot)));
    expect(affectedRounds.size).toBe(ROUNDS);
  });

  it('keeps engine failures rare in Quick Race too', () => {
    const races = 10_000;
    let affected = 0;
    for (let seed = 0; seed < races; seed++) {
      if (engineFailureFor(seed, null)) affected++;
    }
    expect(affected / races).toBeGreaterThan(0.004);
    expect(affected / races).toBeLessThan(0.012);
  });

  it('scores 25, 18, 15... for the first ten, ranks by wins when points are level, and gives the teams the sum of their drivers', () => {
    let season = newSeason(DEFAULT_RACE, 3);
    season = recordRound(season, roundOf('LEC'));
    season = recordRound(season, roundOf('HAM'));
    const table = driverStandings(season);
    // Level on points, wins and podiums, the drivers are ranked by their codes.
    expect(table[0]).toMatchObject({ code: 'HAM', points: 25 + POINTS_TABLE[1]!, wins: 1 });
    expect(table[1]).toMatchObject({ code: 'LEC', points: 25 + POINTS_TABLE[1]!, wins: 1 });
    expect(table.reduce((sum, d) => sum + d.points, 0)).toBe(2 * POINTS_TABLE.reduce((a, b) => a + b, 0));
    const teams = teamStandings(season);
    expect(teams[0]!.team.name).toBe('Ferrari');
    expect(teams[0]!.points).toBe(2 * 25 + 2 * 18);
    expect(nextRound(season)).toBe(2);
  });

  it('gives no points to a driver who did not finish, and keeps who they were through storage', () => {
    const second = codes.find((c) => c !== 'LEC')!;
    let season = recordRound(newSeason(DEFAULT_RACE, 3), { ...roundOf('LEC'), out: [second, 'XXX', second] });
    expect(season.rounds[0]!.out).toEqual([second]);
    const table = driverStandings(season);
    expect(table.find((d) => d.code === second)).toMatchObject({ points: 0, podiums: 0 });
    expect(table.find((d) => d.code === 'LEC')).toMatchObject({ points: 25, wins: 1 });
    expect(decodeSeason(JSON.parse(JSON.stringify(season)))).toEqual(season);
    // A race that everybody finished keeps no list.
    season = recordRound(newSeason(DEFAULT_RACE, 3), roundOf('LEC'));
    expect(season.rounds[0]).not.toHaveProperty('out');
  });

  it('refuses a result that is not a whole grid, and a round after the last', () => {
    const season = newSeason(DEFAULT_RACE, 3);
    expect(() => recordRound(season, { ...roundOf('LEC'), order: codes.slice(1) })).toThrow();
    expect(() => recordRound(season, { ...roundOf('LEC'), order: codes.map(() => 'LEC') })).toThrow();
    let full = season;
    for (let i = 0; i < ROUNDS; i++) full = recordRound(full, roundOf(codes[i % 22]!));
    expect(seasonOver(full)).toBe(true);
    expect(() => recordRound(full, roundOf('LEC'))).toThrow();
  });

  it('comes back from storage as it went in, and rejects what it did not write', () => {
    let season = newSeason({ ...DEFAULT_RACE, driver: 'NOR', laps: 5 }, 9);
    season = recordRound(season, { ...roundOf('NOR'), weather: 'rain', night: true });
    const loaded = decodeSeason(JSON.parse(JSON.stringify(season)));
    expect(loaded).toEqual(season);
    expect(decodeSeason({ ...season, version: 1 })).toBeNull();
    expect(decodeSeason({ ...season, rounds: [{ order: ['LEC'], fastest: 'LEC' }] })).toBeNull();
    expect(decodeSeason('save')).toBeNull();
    expect(decodeSeason(null)).toBeNull();
  });
});

describe('a championship on the grid of a career', () => {
  afterEach(() => resetRoster());

  it('is scored for the drivers and the cars of that season, and what it leaves goes to the winter', () => {
    const career = newCareer('LEC', 4);
    applyRoster(career.teams);
    let season = newSeason({ ...DEFAULT_RACE, driver: 'LEC' }, 4);
    for (let i = 0; i < ROUNDS; i++) {
      const live = GRID.map((e) => e.driver.code);
      const first = live[(i * 5) % live.length]!;
      season = recordRound(season, { order: [first, ...live.filter((c) => c !== first)], fastest: first, weather: 'dry', night: false });
    }
    expect(seasonOver(season)).toBe(true);
    const standings = standingsOf(season);
    expect(standings.drivers).toHaveLength(22);
    expect(standings.teams).toHaveLength(11);
    expect(standings.teams.reduce((sum, t) => sum + t.points, 0)).toBe(standings.drivers.reduce((sum, d) => sum + d.points, 0));
    expect(standings.drivers.map((d) => d.points)).toEqual([...standings.drivers.map((d) => d.points)].sort((a, b) => b - a));

    // The next season is raced by another grid: those who retired are not on it, and a result of last season is not one of this.
    const { career: next } = completeOffseason(career, standings);
    applyRoster(next.teams);
    expect(GRID.some((e) => ['ALO', 'BOT', 'HAM', 'HUL', 'PER'].includes(e.driver.code))).toBe(false);
    expect(() => recordRound(newSeason(DEFAULT_RACE, 5), season.rounds[0]!)).toThrow();
    const live = GRID.map((e) => e.driver.code);
    expect(() => recordRound(newSeason(DEFAULT_RACE, 5), { order: live, fastest: live[0]!, weather: 'dry', night: false })).not.toThrow();
  });

  it('is read back against the grid it was raced on, and a saved driver who is gone is replaced by the first of the grid', () => {
    const career = newCareer('LEC', 4);
    applyRoster(career.teams);
    const before = new Set(GRID.map((e) => e.driver.code));
    const season = recordRound(newSeason({ ...DEFAULT_RACE, driver: 'HAM' }, 4), roundOf('HAM'));
    const saved = JSON.parse(JSON.stringify(season));
    const { career: next } = completeOffseason(career, standingsOf(season));
    applyRoster(next.teams);
    const now = new Set(GRID.map((e) => e.driver.code));
    expect(decodeSeason(saved)).toBeNull();
    expect(decodeSeason(saved, before)).toEqual(season);
    expect(cleanRace({ ...DEFAULT_RACE, driver: 'HAM' }, now).driver).toBe(GRID[0]!.driver.code);
    expect(cleanRace({ ...DEFAULT_RACE, driver: 'HAM' }).driver).toBe(GRID[0]!.driver.code);
    expect(cleanRace({ ...DEFAULT_RACE, driver: GRID[7]!.driver.code }, now).driver).toBe(GRID[7]!.driver.code);
  });
});
