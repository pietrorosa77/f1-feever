import { describe, expect, it } from 'vitest';
import { CIRCUITS } from '../src/game/calendar';
import { DEFAULT_SETUP } from '../src/game/data';
import { REFERENCE_LAPS, decodeRecords, recordOf, startingRecord, submitLap, type Lap, type RecordBook } from '../src/game/records';
import { alone, event, makeRace, makeSession, run } from './helpers';

const lap = (time: number, over: Partial<Lap> = {}): Lap => ({ time, driver: 'Mia Jansen', team: 'Scuderia Test', year: 2027, you: false, ...over });

describe('the record book', () => {
  it('starts every circuit of the game with a record to beat in a race and in a session, the session one being the harder', () => {
    for (const e of CIRCUITS) {
      const race = startingRecord(e.id, 'race')!;
      const quali = startingRecord(e.id, 'quali')!;
      expect(race, e.venue).not.toBeNull();
      expect(quali.time, e.venue).toBeLessThan(race.time);
      expect(race.driver.length).toBeGreaterThan(4);
      expect(race.you).toBe(false);
      expect(race.year).toBeGreaterThanOrEqual(2019);
    }
    expect(startingRecord('nowhere-0000', 'race')).toBeNull();
    // The same record every time, and not the same holder on every circuit.
    expect(startingRecord('it-1922', 'race')).toEqual(startingRecord('it-1922', 'race'));
    expect(new Set(CIRCUITS.map((e) => startingRecord(e.id, 'race')!.driver)).size).toBeGreaterThan(20);
  });

  it('keeps a lap only when it beats the record, and does not touch the book it was given', () => {
    const book: RecordBook = {};
    const start = recordOf(book, 'it-1922', 'race')!;

    const slow = submitLap(book, 'it-1922', 'race', lap(start.time + 0.5));
    expect(slow.broken).toBe(false);
    expect(slow.book).toBe(book);
    expect(submitLap(book, 'it-1922', 'race', lap(start.time)).broken).toBe(false);

    const fast = submitLap(book, 'it-1922', 'race', lap(start.time - 0.1234, { you: true }));
    expect(fast.broken).toBe(true);
    expect(fast.previous).toEqual(start);
    expect(book).toEqual({});
    expect(recordOf(fast.book, 'it-1922', 'race')).toMatchObject({ time: Math.round((start.time - 0.1234) * 1000) / 1000, you: true, driver: 'Mia Jansen' });

    // The other kind of record, and the other circuits, are as they were.
    expect(recordOf(fast.book, 'it-1922', 'quali')).toEqual(startingRecord('it-1922', 'quali'));
    expect(recordOf(fast.book, 'gb-1948', 'race')).toEqual(startingRecord('gb-1948', 'race'));

    const faster = submitLap(fast.book, 'it-1922', 'race', lap(start.time - 1));
    expect(faster.broken).toBe(true);
    expect(faster.previous!.you).toBe(true);
  });

  it('turns down a lap that is not a time', () => {
    for (const time of [NaN, Infinity, 0, -3]) expect(submitLap({}, 'it-1922', 'race', lap(time)).broken).toBe(false);
  });

  it('reads the book back as it was saved, and leaves out what the game could not have saved', () => {
    let book: RecordBook = {};
    book = submitLap(book, 'it-1922', 'quali', lap(40.5, { you: true, year: null })).book;
    book = submitLap(book, 'mc-1929', 'race', lap(41.25)).book;
    expect(decodeRecords(JSON.parse(JSON.stringify(book)))).toEqual(book);

    expect(decodeRecords(null)).toEqual({});
    expect(decodeRecords('records')).toEqual({});
    expect(decodeRecords({ 'it-1922': { race: { time: 'fast', driver: 'x', team: '' }, quali: { time: 3, driver: 'x', team: '' } } })).toEqual({});
    expect(decodeRecords({ 'it-1922': 4, 'mc-1929': { race: { time: 50, driver: 'x'.repeat(200), team: 't', year: 'last' } } })).toEqual({
      'mc-1929': { race: { time: 50, driver: 'x'.repeat(60), team: 't', year: null, you: false } },
    });
  });
});

describe('the reference laps', () => {
  it('are what the quickest computer driver does alone on the road today, so a record is not out of reach or given away', () => {
    expect(Object.keys(REFERENCE_LAPS).sort()).toEqual(CIRCUITS.map((e) => e.id).sort());
    for (const code of ['MNZ', 'MCO', 'SPA']) {
      const race = makeRace(code, { driver: 'NOR', laps: 3, setup: { ...DEFAULT_SETUP, tyre: 'soft', wing: 0 } });
      alone(race);
      const car = race.humans[0]!.car;
      car.autopilot = true;
      run(race, 400);
      // A change to the cars or the circuits that moves this needs the table in records.ts measured again.
      expect(car.bestLap / REFERENCE_LAPS[event(code).id]!, code).toBeGreaterThan(0.975);
      expect(car.bestLap / REFERENCE_LAPS[event(code).id]!, code).toBeLessThan(1.025);
    }
  });

  it('start below what the computer drivers do on the usual difficulty, so that no record is given away by the first session or race', () => {
    // Monza is where they are quickest against the reference.
    const session = makeSession('MNZ', {}, 7);
    run(session, 340);
    expect(Math.min(...session.cars.map((c) => c.quali?.best ?? Infinity))).toBeGreaterThan(startingRecord('it-1922', 'quali')!.time);
    const race = makeRace('MNZ', { laps: 4 }, true, 7);
    run(race, 400);
    expect(Math.min(...race.cars.map((c) => c.bestLap).filter((t) => t > 0))).toBeGreaterThan(startingRecord('it-1922', 'race')!.time);
  });
});
