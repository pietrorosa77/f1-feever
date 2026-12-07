import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCareer, loadRecords, loadSetup, saveCareer, saveRecords, saveSetup } from '../src/core/storage';
import { completeOffseason, newCareer } from '../src/game/career';
import { newSeason, recordRound, standingsOf } from '../src/game/championship';
import { submitLap } from '../src/game/records';
import { GRID, applyRoster, resetRoster } from '../src/game/roster';
import { DEFAULT_RACE } from '../src/game/session';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetRoster();
});

const roundOf = (codes: string[], first: string) => ({ order: [first, ...codes.filter((c) => c !== first)], fastest: first, weather: 'dry' as const, night: false });

it('opens a new setup in AUTO even when the last setup forced rain', () => {
  const previous = { circuit: 2, race: { ...DEFAULT_RACE, laps: 5, weather: 'rain' as const } };
  store.set('f1-feever-setup', JSON.stringify(previous));
  const expected = { ...previous, race: { ...previous.race, weather: 'auto' } };
  expect(loadSetup()).toEqual(expected);

  saveSetup({ ...previous, race: { ...previous.race, weather: 'dry' } });
  expect(loadSetup()).toEqual(expected);
});

describe('the saved career', () => {
  it('is nothing at all until one is saved', () => {
    expect(loadCareer()).toBeNull();
    store.set('f1-feever-career', 'not json');
    expect(loadCareer()).toBeNull();
  });

  it('comes back with its season even when the grid of the season is not the one in the game now', () => {
    let career = newCareer('LEC', 12);
    const first = recordRound(newSeason({ ...DEFAULT_RACE, driver: 'LEC' }, 12), roundOf(GRID.map((e) => e.driver.code), 'LEC'));
    career = completeOffseason(career, standingsOf(first)).career;
    // Raced on the grid of the second season, saved, and then the game is closed: it starts again with the grid of 2026.
    applyRoster(career.teams);
    const codes = GRID.map((e) => e.driver.code);
    const season = recordRound(newSeason({ ...DEFAULT_RACE, driver: career.player }, 13), roundOf(codes, codes[3]!));
    saveCareer({ career, season });
    resetRoster();
    expect(GRID.some((e) => e.driver.code === 'HAM')).toBe(true);

    const loaded = loadCareer();
    expect(loaded).not.toBeNull();
    expect(loaded!.career).toEqual(career);
    expect(loaded!.season).toEqual(season);
    expect(loaded!.season!.rounds[0]!.order).toEqual(roundOf(codes, codes[3]!).order);
  });

  it('restores a custom pilot as the active driver without requiring their code on the original grid', () => {
    const career = newCareer({ name: 'Noa Martin', age: 19, team: 'cadillac' }, 12);
    applyRoster(career.teams);
    const result = roundOf(GRID.map((e) => e.driver.code), career.player);
    const season = recordRound(newSeason({ ...DEFAULT_RACE, driver: career.player, weather: 'rain' }, 13), result);
    saveCareer({ career, season });
    resetRoster();
    expect(loadCareer()).toEqual({ career, season });
  });

  it('is made from a championship saved before there were careers: it is the first season of one, on the grid of 2026', () => {
    const codes = GRID.map((e) => e.driver.code);
    const legacy = recordRound(newSeason({ ...DEFAULT_RACE, driver: 'NOR' }, 21), roundOf(codes, 'NOR'));
    store.set('f1-feever-season', JSON.stringify(legacy));
    const loaded = loadCareer();
    expect(loaded).not.toBeNull();
    expect(loaded!.season).toEqual(legacy);
    expect(loaded!.career.year).toBe(2026);
    expect(loaded!.career.player).toBe('NOR');
    expect(loaded!.career.history).toHaveLength(0);

    store.set('f1-feever-season', JSON.stringify({ ...legacy, rounds: [{ order: ['LEC'], fastest: 'LEC' }] }));
    expect(loadCareer()).toBeNull();
  });

  it('is kept as a career when both are there, and the game goes on when the browser will not save', () => {
    const career = newCareer('PIA', 3);
    store.set('f1-feever-season', JSON.stringify(newSeason({ ...DEFAULT_RACE, driver: 'NOR' }, 21)));
    saveCareer({ career, season: null });
    expect(loadCareer()).toEqual({ career, season: null });

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    });
    expect(loadCareer()).toBeNull();
    expect(() => saveCareer({ career, season: null })).not.toThrow();
    expect(loadRecords()).toEqual({});
  });
});

describe('the saved records', () => {
  it('come back as they were saved, and what is not a record is left out', () => {
    expect(loadRecords()).toEqual({});
    const book = submitLap({}, 'it-1922', 'race', { time: 40.123, driver: 'Mia Jansen', team: 'Ferrari', year: 2026, you: true }).book;
    saveRecords(book);
    expect(loadRecords()).toEqual(book);
    store.set('f1-feever-records', JSON.stringify({ 'it-1922': { race: { time: -4, driver: 'x', team: 'y' } }, 'gb-1948': 7 }));
    expect(loadRecords()).toEqual({});
  });
});
