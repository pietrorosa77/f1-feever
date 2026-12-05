import { Rng, hashInts } from '../core/rng';
import { makeDriver, takenBy } from './names';

/**
 * The record book: the fastest lap of a Grand Prix and the fastest of a qualifying session, on each circuit. Every lap of every car
 * of a race or session the player plays is offered to it, so a computer driver can take a record as well as the player; the book
 * is kept between games. It starts with a record on each circuit, set by a driver of the past (made up for it): below what the
 * computer drivers do on the usual difficulty, so the first record that falls is the player's, or a computer driver's on the hardest
 * difficulty or in a later season, with better cars. The qualifying record is the harder one: it is a lap on new tyres on an empty road.
 */
export type RecordKind = 'race' | 'quali';

export interface LapRecord {
  /** The lap, in seconds. */
  time: number;
  /** The full name of the driver who set it. */
  driver: string;
  /** The team he drove for (empty when it is not known: the reference laps). */
  team: string;
  /** The season of a career it was set in, or null (a single race, a reference lap before the game). */
  year: number | null;
  /** The player's own driver set it. */
  you: boolean;
}

export type RecordBook = Record<string, Partial<Record<RecordKind, LapRecord>>>;

/** The quickest computer driver alone on a dry road, on soft tyres and low-drag wings (a lap, in seconds), by circuit. */
export const REFERENCE_LAPS: Readonly<Record<string, number>> = {
  'au-1953': 44.475,
  'cn-2004': 46.283,
  'jp-1962': 45.6,
  'us-2022': 45.575,
  'ca-1978': 44.092,
  'mc-1929': 45.625,
  'es-1991': 44.783,
  'at-1969': 43.667,
  'gb-1948': 45.283,
  'be-1925': 45.3,
  'hu-1986': 45.2,
  'nl-1948': 45.775,
  'it-1922': 43.575,
  'es-2026': 46.117,
  'az-2016': 44.8,
  'my-1999': 46.3,
  'sg-2008': 45.808,
  'us-2012': 46.992,
  'mx-1962': 44.9,
  'br-1940': 44.7,
  'us-2023': 44.025,
  'qa-2004': 45.542,
  'ae-2009': 45.258,
  'bh-2002': 45.558,
  'sa-2021': 44.975,
  'it-1953': 43.867,
};

/**
 * What each record starts out as, as a share of the reference lap. Measured on seven circuits of every kind: with the other cars on
 * the road, the best lap of the computer drivers in a race is 0.99 to 1.02 of the reference on the usual difficulty (0.98 to 1.02 on
 * the hardest), and in a session, where a driver goes out for one quick lap and has no wear to think of, their pole is 0.94 to 0.97 of
 * it (0.93 to 0.96). So the records start just under what they do. When the cars or the circuits change, measure them again.
 */
const START: Record<RecordKind, number> = { quali: 0.935, race: 0.98 };

const hashText = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = hashInts(h, s.charCodeAt(i));
  return h;
};

/** The record a circuit starts with, or null for a circuit the game has no reference lap for. */
export function startingRecord(circuit: string, kind: RecordKind): LapRecord | null {
  const reference = REFERENCE_LAPS[circuit];
  if (reference === undefined) return null;
  const rng = new Rng(hashInts(hashText(circuit), kind === 'race' ? 1 : 2));
  const holder = makeDriver(rng, takenBy([]), { age: 30, skill: 1, until: 0 });
  return { time: Math.round(reference * START[kind] * 1000) / 1000, driver: holder.name, team: '', year: 2019 + rng.int(0, 6), you: false };
}

/** The record of a circuit: the one in the book, or the one it started with. */
export function recordOf(book: RecordBook, circuit: string, kind: RecordKind): LapRecord | null {
  return book[circuit]?.[kind] ?? startingRecord(circuit, kind);
}

export interface Lap {
  time: number;
  driver: string;
  team: string;
  year: number | null;
  you: boolean;
}

export interface Submission {
  book: RecordBook;
  /** The lap is faster than the record was: it is the record now. */
  broken: boolean;
  /** The record the lap was up against. */
  previous: LapRecord | null;
}

/** Offers a lap to the book. The book it returns is a new one; the one given is not changed. */
export function submitLap(book: RecordBook, circuit: string, kind: RecordKind, lap: Lap): Submission {
  const previous = recordOf(book, circuit, kind);
  if (!Number.isFinite(lap.time) || lap.time <= 0 || (previous && lap.time >= previous.time)) return { book, broken: false, previous };
  const entry = { ...(book[circuit] ?? {}), [kind]: { ...lap, time: Math.round(lap.time * 1000) / 1000 } };
  return { book: { ...book, [circuit]: entry }, broken: true, previous };
}

const decodeRecord = (v: unknown): LapRecord | null => {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Partial<LapRecord>;
  if (typeof r.time !== 'number' || !Number.isFinite(r.time) || r.time <= 20 || r.time > 600 || typeof r.driver !== 'string' || typeof r.team !== 'string') return null;
  return { time: r.time, driver: r.driver.slice(0, 60), team: r.team.slice(0, 60), year: typeof r.year === 'number' && Number.isFinite(r.year) ? r.year : null, you: r.you === true };
};

/** A record book read from storage: what is not a lap the game could have saved is left out. */
export function decodeRecords(value: unknown): RecordBook {
  const book: RecordBook = {};
  if (typeof value !== 'object' || value === null) return book;
  for (const [circuit, row] of Object.entries(value as Record<string, unknown>)) {
    if (typeof row !== 'object' || row === null) continue;
    const entry: Partial<Record<RecordKind, LapRecord>> = {};
    for (const kind of ['race', 'quali'] as const) {
      const r = decodeRecord((row as Record<string, unknown>)[kind]);
      if (r) entry[kind] = r;
    }
    if (entry.race || entry.quali) book[circuit] = entry;
  }
  return book;
}
