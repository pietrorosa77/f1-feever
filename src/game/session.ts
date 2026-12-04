import { Rng, hashInts } from '../core/rng';
import type { AIProfile, CarSetup } from './car';
import type { Event } from './calendar';
import { DEFAULT_SETUP, DIFFICULTY_ORDER, LAP_CHOICES, TRACK_WIDTH_ORDER, type Difficulty, type Setup, type TrackWidth, type TyreId, type Weather } from './data';
import { Race } from './race';
import { GRID, entryFor, type Entry } from './roster';
import type { Track } from './track';

/** What a person chooses before a race: who they drive for and how, and what the race is like. */
export interface RaceSettings {
  /** The code of the driver (LEC, HAM...), who has the seat of the person playing. */
  driver: string;
  setup: Setup;
  laps: number;
  difficulty: Difficulty;
  width: TrackWidth;
  /** `auto` runs the race as the real one is run (the night races at night, the weather as the circuit's weather goes). */
  time: 'auto' | 'day' | 'night';
  weather: 'auto' | 'dry' | 'rain';
}

export const DEFAULT_RACE: RaceSettings = {
  driver: 'LEC',
  setup: { ...DEFAULT_SETUP },
  laps: 3,
  difficulty: 'sport',
  width: 'wide',
  time: 'auto',
  weather: 'auto',
};

export const TIME_CHOICES = ['auto', 'day', 'night'] as const;
export const WEATHER_CHOICES = ['auto', 'dry', 'rain'] as const;

/** A race settings value read from something saved (or typed), made safe: each field that is not one of the choices is the usual one. */
export function cleanRace(value: unknown): RaceSettings {
  const v = (value ?? {}) as Partial<RaceSettings>;
  const setup = (value as { setup?: Partial<Setup> } | undefined)?.setup;
  const level = (n: unknown): number => (n === 0 || n === 1 || n === 2 ? n : 1);
  const tyre = setup?.tyre;
  return {
    driver: typeof v.driver === 'string' && GRID.some((e) => e.driver.code === v.driver) ? v.driver : DEFAULT_RACE.driver,
    setup: { tyre: tyre === 'soft' || tyre === 'medium' || tyre === 'hard' || tyre === 'wet' ? tyre : 'medium', wing: level(setup?.wing), spring: level(setup?.spring) },
    laps: typeof v.laps === 'number' && (LAP_CHOICES as readonly number[]).includes(v.laps) ? v.laps : DEFAULT_RACE.laps,
    difficulty: v.difficulty !== undefined && DIFFICULTY_ORDER.includes(v.difficulty) ? v.difficulty : DEFAULT_RACE.difficulty,
    width: v.width !== undefined && TRACK_WIDTH_ORDER.includes(v.width) ? v.width : DEFAULT_RACE.width,
    time: v.time === 'day' || v.time === 'night' || v.time === 'auto' ? v.time : 'auto',
    weather: v.weather === 'dry' || v.weather === 'rain' || v.weather === 'auto' ? v.weather : 'auto',
  };
}

export interface Conditions {
  night: boolean;
  weather: Weather;
}

/** The light and the weather of a race. `seed` decides the rain of a race left to chance, so the same race always has the same weather. */
export function conditionsFor(event: Event, settings: Pick<RaceSettings, 'time' | 'weather'>, seed: number): Conditions {
  const night = settings.time === 'auto' ? event.night : settings.time === 'night';
  const weather: Weather = settings.weather === 'auto' ? (new Rng(hashInts(seed, 0x7a1)).next() < event.rain ? 'rain' : 'dry') : settings.weather;
  return { night, weather };
}

/** The seed of a round of the championship, or of a single race. */
export const roundSeed = (base: number, round: number): number => hashInts(base, round, 0x5eed);

const skillOf = (e: Entry): number => Math.min(1, Math.max(0, (e.driver.skill - 0.88) / 0.12));

/** How quick a car and driver are: the rating the grid is made from. */
export function pace(e: Entry): number {
  const [speed, accel, grip] = e.team.ratings;
  return 0.55 * ((speed + accel + 1.3 * grip) / 3.3 - 3) / 2 + 0.45 * skillOf(e);
}

/** From pole to the back: the quickest first, with a little luck, as a qualifying session would have it. */
export function gridOrder(seed: number, wet: boolean): number[] {
  const rng = new Rng(hashInts(seed, 0x9a1d));
  const luck = wet ? 0.24 : 0.14;
  return GRID.map((e) => ({ slot: e.slot, score: pace(e) + (rng.next() - 0.5) * 2 * luck }))
    .sort((a, b) => b.score - a.score)
    .map((p) => p.slot);
}

export interface RaceOptions {
  /** Computer drivers only, for the race behind the menus. */
  attract?: boolean;
  assist?: boolean;
}

const rivalSetup = (index: number, tyre: TyreId): Setup => ({ tyre, wing: index % 3, spring: (index * 5) % 3 });

/** Everything a race needs from what was chosen: the cars, the grid, the weather. */
export function createRace(track: Track, settings: RaceSettings, conditions: Conditions, seed: number, opts: RaceOptions = {}): Race {
  const mine = entryFor(settings.driver);
  const rng = new Rng(hashInts(seed, 0xca75));
  const dry: TyreId[] = ['medium', 'soft', 'hard'];
  const setups: CarSetup[] = GRID.map((e) => {
    const human = !opts.attract && e.slot === mine.slot;
    const skill = skillOf(e);
    const ai: AIProfile = { skill, aggression: 0.5 + 0.5 * skill, laneBias: (rng.next() - 0.5) * 0.6, speedMul: 0.93 + 0.07 * skill };
    // The people choose their own tyres; the computer drivers choose what suits the weather.
    const tyre: TyreId = conditions.weather === 'rain' ? 'wet' : dry[(e.slot + (seed % 3)) % 3]!;
    return { index: e.slot, entry: e, setup: human ? { ...settings.setup } : rivalSetup(e.slot, tyre), human, ai };
  });
  const grid = gridOrder(seed, conditions.weather === 'rain');
  return new Race({ track, laps: settings.laps, setups, grid, seed, difficulty: settings.difficulty, weather: conditions.weather, assist: opts.assist ?? false });
}
