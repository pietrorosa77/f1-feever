import { decodeCareer, newCareer, type Career } from '../game/career';
import { decodeSeason, type Season } from '../game/championship';
import { decodeRecords, type RecordBook } from '../game/records';
import { baseRoster } from '../game/roster';
import { DEFAULT_RACE, cleanRace, type RaceSettings } from '../game/session';
import { DEFAULT_STEER_LEVEL, steerLevel, type SteerLevel, type TouchSetting } from './touch';

const SETTINGS_KEY = 'f1-feever-settings';
const SETUP_KEY = 'f1-feever-setup';
/** The championship as it was saved before careers: still read, and made the first season of a career. */
const SEASON_KEY = 'f1-feever-season';
const CAREER_KEY = 'f1-feever-career';
const RECORDS_KEY = 'f1-feever-records';

export interface Settings {
  sound: boolean;
  music: boolean;
  /** Driving aid: brake automatically before corners that would be taken too fast. */
  aids: boolean;
  /** Whether game pads vibrate when the car is hit. */
  rumble: boolean;
  /** Touch controls: on a screen whose main pointer is a finger (`auto`), always, or never. */
  touch: TouchSetting;
  /** How far the car turns for a slide of the thumb on the steering bar, from 1 (gentle) to 5 (quick); only touch controls use it. */
  touchSteer: SteerLevel;
}

export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  music: true,
  aids: true,
  rumble: true,
  touch: 'auto',
  touchSteer: DEFAULT_STEER_LEVEL,
};

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, quota); the game still works without saving.
  }
}

export function loadSettings(): Settings {
  const saved = (read(SETTINGS_KEY) ?? {}) as Partial<Settings>;
  const bool = (v: unknown, usual: boolean): boolean => (typeof v === 'boolean' ? v : usual);
  return {
    sound: bool(saved.sound, DEFAULT_SETTINGS.sound),
    music: bool(saved.music, DEFAULT_SETTINGS.music),
    aids: bool(saved.aids, DEFAULT_SETTINGS.aids),
    rumble: bool(saved.rumble, DEFAULT_SETTINGS.rumble),
    touch: saved.touch === 'on' || saved.touch === 'off' ? saved.touch : 'auto',
    touchSteer: steerLevel(saved.touchSteer),
  };
}

export function saveSettings(settings: Settings): void {
  write(SETTINGS_KEY, settings);
}

/** What the setup screen offered last time, except that a new setup always starts in AUTO weather. */
export interface SetupMemory {
  race: RaceSettings;
  /** The circuit of the last single race, as an index into the list of circuits. */
  circuit: number;
}

export function loadSetup(): SetupMemory {
  const saved = (read(SETUP_KEY) ?? {}) as Partial<SetupMemory>;
  return { race: { ...cleanRace(saved.race), weather: DEFAULT_RACE.weather }, circuit: typeof saved.circuit === 'number' && Number.isInteger(saved.circuit) && saved.circuit >= 0 ? saved.circuit : 12 };
}

export function saveSetup(memory: SetupMemory): void {
  const { weather, ...race } = memory.race;
  write(SETUP_KEY, { race, circuit: memory.circuit });
}

/** The career in the save slot: the grid of its season and what has gone before, and the championship of the season in progress. */
export interface Saved {
  career: Career;
  season: Season | null;
}

export function loadCareer(): Saved | null {
  const raw = read(CAREER_KEY) as { career?: unknown; season?: unknown } | null;
  const career = raw ? decodeCareer(raw.career) : null;
  if (career) return { career, season: decodeSeason(raw!.season, new Set(career.teams.flatMap((t) => t.drivers.map((d) => d.code)))) };
  // A championship saved before there were careers was raced on the grid of 2026: it is the first season of one.
  const legacy = decodeSeason(read(SEASON_KEY), new Set(baseRoster().flatMap((t) => t.drivers.map((d) => d.code))));
  return legacy ? { career: newCareer(legacy.settings.driver, legacy.seed), season: legacy } : null;
}

export function saveCareer(saved: Saved): void {
  write(CAREER_KEY, saved);
}

export function loadRecords(): RecordBook {
  return decodeRecords(read(RECORDS_KEY));
}

export function saveRecords(book: RecordBook): void {
  write(RECORDS_KEY, book);
}
