import { Rng, hashInts } from '../core/rng';
import { CALENDAR } from './calendar';
import type { Standings } from './career';
import { ENGINE_FAILURE, POINTS_TABLE, type Weather } from './data';
import { decodeEngines, recordEngines, type EnginePools, type EngineRound, type EngineRun } from './engines';
import type { EngineFailurePlan } from './race';
import { cleanRace, type RaceSettings } from './session';
import { GRID, TEAMS, teamOf, type Team } from './roster';

export const SEASON_VERSION = 2;

/** One Grand Prix of the season, as it finished: the drivers in the order they took the flag, and the lap that was fastest. */
export interface RoundRecord {
  order: string[];
  fastest: string;
  weather: Weather;
  night: boolean;
  /** The drivers who retired: they are at the back of the order and score nothing. */
  out?: string[];
}

/** A championship: 23 Grands Prix in the order of the real calendar, for one driver and one car setup. */
export interface Season {
  version: typeof SEASON_VERSION;
  seed: number;
  settings: RaceSettings;
  rounds: RoundRecord[];
  engines: EnginePools;
}

export const ROUNDS = CALENDAR.length;

/**
 * One roll for the entire season, with at most one affected round and one affected driver.
 * Quick Race instead uses its own seed and the same average chance per round.
 */
export function engineFailureFor(seed: number, round: number | null): EngineFailurePlan | null {
  const rng = new Rng(hashInts(seed, 0xe661));
  const chance = round === null ? ENGINE_FAILURE.seasonChance / ROUNDS : ENGINE_FAILURE.seasonChance;
  if (!rng.chance(chance) || (round !== null && round !== rng.int(0, ROUNDS - 1))) return null;
  return { car: rng.pick(GRID).slot, at: rng.range(ENGINE_FAILURE.from, ENGINE_FAILURE.to) };
}

export function newSeason(settings: RaceSettings, seed: number): Season {
  return { version: SEASON_VERSION, seed, settings: { ...settings, setup: { ...settings.setup } }, rounds: [], engines: {} };
}

/** The Grand Prix to run next (0 for the first). */
export const nextRound = (season: Season): number => season.rounds.length;
export const seasonOver = (season: Season): boolean => season.rounds.length >= ROUNDS;

/** The codes of the drivers on the grid being raced now. */
const liveCodes = (): Set<string> => new Set(GRID.map((e) => e.driver.code));
const isOrder = (order: unknown, codes: ReadonlySet<string>): order is string[] =>
  Array.isArray(order) && order.length === codes.size && new Set(order).size === codes.size && order.every((c) => typeof c === 'string' && codes.has(c));

/** The drivers of a result who did not finish, as the season keeps them: nobody at all, and then nothing is kept. */
const outOf = (codes: ReadonlySet<string>, out: unknown): { out?: string[] } => {
  const list = Array.isArray(out) ? [...new Set(out.filter((c): c is string => typeof c === 'string' && codes.has(c)))] : [];
  return list.length ? { out: list } : {};
};

/** Adds a Grand Prix to the season. It refuses a result that is not a full grid, or a season that is over. */
export function recordRound(season: Season, record: RoundRecord, engineReport?: { choices: EngineRound; runs: readonly EngineRun[] }): Season {
  const codes = liveCodes();
  if (seasonOver(season) || !isOrder(record.order, codes) || !codes.has(record.fastest)) throw new Error('That result does not belong to the next Grand Prix.');
  const engines = engineReport ? recordEngines(season.engines, engineReport.choices, engineReport.runs) : season.engines;
  return { ...season, engines, rounds: [...season.rounds, { order: record.order.slice(), fastest: record.fastest, weather: record.weather, night: record.night, ...outOf(codes, record.out) }] };
}

/**
 * A season read from storage, or null for anything that is not one the game could have saved. `codes` are the drivers of the grid
 * the season was raced on (the grid of now, when it is not said): the drivers of a career are not the drivers of 2026.
 */
export function decodeSeason(value: unknown, codes: ReadonlySet<string> = liveCodes()): Season | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<Season>;
  if (v.version !== SEASON_VERSION || typeof v.seed !== 'number' || !Array.isArray(v.rounds) || v.rounds.length > ROUNDS) return null;
  const rounds: RoundRecord[] = [];
  for (const r of v.rounds as Partial<RoundRecord>[]) {
    if (!r || !isOrder(r.order, codes) || typeof r.fastest !== 'string' || !codes.has(r.fastest)) return null;
    rounds.push({ order: r.order.slice(), fastest: r.fastest, weather: r.weather === 'rain' ? 'rain' : 'dry', night: r.night === true, ...outOf(codes, r.out) });
  }
  const engines = decodeEngines(v.engines, codes, rounds.length);
  if (!engines) return null;
  return { version: SEASON_VERSION, seed: v.seed, settings: cleanRace(v.settings, codes), rounds, engines };
}

export interface DriverScore {
  code: string;
  points: number;
  wins: number;
  podiums: number;
}

/** The drivers' championship: points, then wins, then podiums, then the drivers' own order, so a table is never a coin toss. */
export function driverStandings(season: Season): DriverScore[] {
  const table = new Map<string, DriverScore>(GRID.map((e) => [e.driver.code, { code: e.driver.code, points: 0, wins: 0, podiums: 0 }]));
  for (const round of season.rounds) {
    round.order.forEach((code, i) => {
      // A driver who did not finish scores nothing, wherever the order has put him.
      if (round.out?.includes(code)) return;
      const row = table.get(code)!;
      row.points += POINTS_TABLE[i] ?? 0;
      if (i === 0) row.wins++;
      if (i < 3) row.podiums++;
    });
  }
  return [...table.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums || a.code.localeCompare(b.code));
}

export interface TeamScore {
  team: Team;
  points: number;
}

export function teamStandings(season: Season): TeamScore[] {
  const points = new Map<string, number>(TEAMS.map((t) => [t.id, 0]));
  for (const d of driverStandings(season)) {
    const team = teamOf(d.code);
    points.set(team.id, (points.get(team.id) ?? 0) + d.points);
  }
  return TEAMS.map((team, i) => ({ team, points: points.get(team.id)!, i }))
    .sort((a, b) => b.points - a.points || a.i - b.i)
    .map(({ team, points: p }) => ({ team, points: p }));
}

/** The standings as the winter of a career reads them: the two tables, the best first. */
export function standingsOf(season: Season): Standings {
  return {
    drivers: driverStandings(season).map(({ code, points, wins, podiums }) => ({ code, points, wins, podiums })),
    teams: teamStandings(season).map((t) => ({ id: t.team.id, points: t.points })),
  };
}
