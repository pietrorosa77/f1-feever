import { Rng, hashInts } from '../core/rng';
import type { AIProfile, CarSetup } from './car';
import type { Event } from './calendar';
import { AUTO_RAIN_SCALE, DEFAULT_SETUP, DIFFICULTY_ORDER, ENGINE_POOL, LAP_CHOICES, SHOWER, type Difficulty, type Setup, type TyreId, type Weather } from './data';
import type { EngineRound } from './engines';
import { Race, type EngineFailurePlan } from './race';
import { GRID, entryFor, type Entry } from './roster';
import type { Track } from './track';

/** What a person chooses before a race: who they drive for and how, and what the race is like. */
export interface RaceSettings {
  /** The code of the driver (LEC, HAM...), who has the seat of the person playing. */
  driver: string;
  setup: Setup;
  laps: number;
  difficulty: Difficulty;
  /** `auto` follows the circuit's usual time of day. */
  time: 'auto' | 'day' | 'night';
  /** `auto` is mostly dry, with occasional rain. The other modes fix the weather. */
  weather: 'auto' | 'dry' | 'rain';
  /** `full`: a qualifying session sets the grid (the player goes out and sets a lap); `skip`: the grid is made from the pace of the cars. */
  qualifying: 'full' | 'skip';
}

export const DEFAULT_RACE: RaceSettings = {
  driver: 'LEC',
  setup: { ...DEFAULT_SETUP },
  laps: 3,
  difficulty: 'sport',
  time: 'auto',
  weather: 'auto',
  qualifying: 'full',
};

export const TIME_CHOICES = ['auto', 'day', 'night'] as const;
export const WEATHER_CHOICES = ['auto', 'dry', 'rain'] as const;
export const QUALIFYING_CHOICES = ['full', 'skip'] as const;

/**
 * A race settings value read from something saved (or typed), made safe: each field that is not one of the choices is the usual one.
 * `codes` are the drivers the setting may name (the grid of now, when it is not said); a driver who is not among them is the first of
 * the grid, so a saved setting can never name a driver who has retired.
 */
export function cleanRace(value: unknown, codes?: ReadonlySet<string>): RaceSettings {
  const v = (value ?? {}) as Partial<RaceSettings>;
  const setup = (value as { setup?: Partial<Setup> } | undefined)?.setup;
  const level = (n: unknown): number => (n === 0 || n === 1 || n === 2 ? n : 1);
  const tyre = setup?.tyre;
  const known = (code: unknown): code is string => typeof code === 'string' && (codes ? codes.has(code) : GRID.some((e) => e.driver.code === code));
  const usual = codes ? ([...codes][0] ?? DEFAULT_RACE.driver) : GRID.some((e) => e.driver.code === DEFAULT_RACE.driver) ? DEFAULT_RACE.driver : GRID[0]!.driver.code;
  return {
    driver: known(v.driver) ? v.driver : usual,
    setup: { tyre: tyre === 'soft' || tyre === 'medium' || tyre === 'hard' || tyre === 'wet' ? tyre : 'medium', wing: level(setup?.wing), spring: level(setup?.spring), fuel: level(setup?.fuel) },
    laps: typeof v.laps === 'number' && (LAP_CHOICES as readonly number[]).includes(v.laps) ? v.laps : DEFAULT_RACE.laps,
    difficulty: v.difficulty !== undefined && DIFFICULTY_ORDER.includes(v.difficulty) ? v.difficulty : DEFAULT_RACE.difficulty,
    time: v.time === 'day' || v.time === 'night' || v.time === 'auto' ? v.time : 'auto',
    weather: v.weather === 'dry' || v.weather === 'rain' || v.weather === 'auto' ? v.weather : 'auto',
    qualifying: v.qualifying === 'skip' || v.qualifying === 'full' ? v.qualifying : DEFAULT_RACE.qualifying,
  };
}

export interface Conditions {
  night: boolean;
  weather: Weather;
  /** The share of the race (from 0 to 1) at which a shower comes to a dry race, or null for none. */
  shower: number | null;
}

/**
 * The light and the weather of a race. `seed` decides the rain of a race left to chance, so the same race always has the same weather.
 * A race left to chance that starts dry may also get a shower in the middle of it: not likely (a few races in a hundred, more where it
 * rains more), and it comes when the leader has done between a fifth and two thirds of the distance. A race set to dry never does.
 */
export function conditionsFor(event: Event, settings: Pick<RaceSettings, 'time' | 'weather'>, seed: number): Conditions {
  const night = settings.time === 'auto' ? event.night : settings.time === 'night';
  if (settings.weather !== 'auto') return { night, weather: settings.weather, shower: null };
  if (new Rng(hashInts(seed, 0x7a1)).chance(event.rain * AUTO_RAIN_SCALE)) return { night, weather: 'rain', shower: null };

  const rng = new Rng(hashInts(seed, 0x5b0e));
  const chance = AUTO_RAIN_SCALE * Math.min(SHOWER.max, SHOWER.chance + SHOWER.perRain * event.rain);
  const shower = rng.chance(chance) ? rng.range(SHOWER.from, SHOWER.to) : null;
  return { night, weather: 'dry', shower };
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
export function gridOrder(seed: number, wet: boolean, engines?: EngineRound): number[] {
  const rng = new Rng(hashInts(seed, 0x9a1d));
  const luck = wet ? 0.24 : 0.14;
  return GRID.map((e) => {
    const wear = engines ? engines[e.slot]!.wear : 0;
    return { slot: e.slot, score: pace(e) * (1 - ENGINE_POOL.speedLoss * wear) + (rng.next() - 0.5) * 2 * luck };
  })
    .sort((a, b) => b.score - a.score)
    .map((p) => p.slot);
}

export interface RaceOptions {
  /** Computer drivers only, for the race behind the menus. */
  attract?: boolean;
  assist?: boolean;
  /** The grid of the race, from pole to the back, as a qualifying session left it (otherwise the grid is made from the pace of the cars). */
  grid?: readonly number[];
  /** Whether oil is left on the road now and then (on unless this says otherwise). */
  spills?: boolean;
  engineFailure?: EngineFailurePlan | null;
  engines?: EngineRound;
}

const rivalSetup = (index: number, tyre: TyreId): Setup => ({ tyre, wing: index % 3, spring: (index * 5) % 3, fuel: 1 });

/** The cars of a race or a session: the person's, and a computer driver for every other seat. */
function carSetups(settings: RaceSettings, conditions: Conditions, seed: number, attract: boolean, engines?: EngineRound): CarSetup[] {
  const mine = entryFor(settings.driver);
  const rng = new Rng(hashInts(seed, 0xca75));
  const dry: TyreId[] = ['medium', 'soft', 'hard'];
  return GRID.map((e) => {
    const human = !attract && e.slot === mine.slot;
    const skill = skillOf(e);
    const ai: AIProfile = { skill, aggression: 0.5 + 0.5 * skill, laneBias: (rng.next() - 0.5) * 1.1, speedMul: 0.93 + 0.07 * skill };
    // The people choose their own tyres; the computer drivers choose what suits the weather.
    const tyre: TyreId = conditions.weather === 'rain' ? 'wet' : dry[(e.slot + (seed % 3)) % 3]!;
    return { index: e.slot, entry: e, setup: human ? { ...settings.setup } : rivalSetup(e.slot, tyre), human, ai, engineWear: engines ? engines[e.slot]!.wear : undefined };
  });
}

/** Everything a race needs from what was chosen: the cars, the grid, the weather. */
export function createRace(track: Track, settings: RaceSettings, conditions: Conditions, seed: number, opts: RaceOptions = {}): Race {
  const setups = carSetups(settings, conditions, seed, opts.attract ?? false, opts.engines);
  const grid = opts.grid ? [...opts.grid] : gridOrder(seed, conditions.weather === 'rain', opts.engines);
  return new Race({
    track, laps: settings.laps, setups, grid, seed, difficulty: settings.difficulty, weather: conditions.weather,
    shower: conditions.shower, assist: opts.assist ?? false, spills: opts.spills, engineFailure: opts.engineFailure,
  });
}

/** The qualifying session before a race: every car in its box in the pit lane, a few minutes to set a lap, and the grid of the race is the result. */
export function createQualifying(track: Track, settings: RaceSettings, conditions: Conditions, seed: number, opts: { assist?: boolean; length?: number; engines?: EngineRound } = {}): Race {
  const setups = carSetups(settings, conditions, seed, false, opts.engines);
  return new Race({
    track,
    laps: settings.laps,
    setups,
    grid: setups.map((s) => s.index),
    seed,
    difficulty: settings.difficulty,
    weather: conditions.weather,
    assist: opts.assist ?? false,
    kind: 'qualifying',
    sessionLength: opts.length,
  });
}
