import { clamp } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import { ENGINE_POOL } from './data';
import { GRID } from './roster';

export interface Engine {
  wear: number;
  failed: boolean;
}

/** Engines already used this season, in introduction order, keyed by driver code. */
export type EnginePools = Record<string, Engine[]>;

export interface EngineChoice {
  /** One-based engine number within the driver's pool. */
  number: number;
  wear: number;
  isNew: boolean;
  penalty: number;
}

export type EngineRound = readonly EngineChoice[];

export interface EngineRun {
  car: number;
  /** The fraction of race distance covered, including a partial lap on retirement. */
  distance: number;
  failed: boolean;
}

export const defaultEngine = (choices: readonly EngineChoice[]): EngineChoice => choices.at(-2) ?? choices.at(-1)!;

/** The usable units, plus the option of introducing the next new unit. */
export function engineChoices(pools: EnginePools, code: string): EngineChoice[] {
  const pool = pools[code] ?? [];
  const choices = pool.flatMap((engine, i): EngineChoice[] => engine.failed ? [] : [
    { number: i + 1, wear: engine.wear, isNew: false, penalty: 0 },
  ]);
  const number = pool.length + 1;
  choices.push({
    number, wear: 0, isNew: true,
    penalty: number <= ENGINE_POOL.allowance ? 0 : number === ENGINE_POOL.allowance + 1 ? 10 : 5,
  });
  return choices;
}

/** The AI also rotates its equipment, with slightly different wear tolerances across the field. */
export function planEngines(pools: EnginePools, driver: string, number: number, seed: number, round: number): EngineRound {
  return GRID.map(({ driver: { code }, slot }) => {
    const choices = engineChoices(pools, code);
    const fresh = choices.at(-1)!;
    if (code === driver) {
      const choice = choices.find((unit) => unit.number === number);
      if (!choice) throw new Error('The selected engine is not available.');
      return choice;
    }
    const reusable = choices.slice(0, -1);
    const current = reusable.at(-1);
    if (!current) return fresh;
    const threshold = new Rng(hashInts(seed, slot, 0x1ce)).range(0.62, 0.86);
    if (!fresh.penalty) return current.wear >= threshold ? fresh : current;
    const best = reusable.reduce((a, b) => a.wear <= b.wear ? a : b);
    // A spare used engine buys time before taking a penalty. Late in the season, accept one for a badly worn unit.
    return round >= 17 && best.wear >= threshold + 0.05 ? fresh : best;
  });
}

/** Results and engine wear are saved together. Restarting or quitting an unfinished weekend doesn't consume a unit. */
export function recordEngines(pools: EnginePools, choices: EngineRound, runs: readonly EngineRun[]): EnginePools {
  if (runs.length !== GRID.length || new Set(runs.map(({ car }) => car)).size !== GRID.length) {
    throw new Error('The engine report must cover the whole grid.');
  }
  const updated = { ...pools };
  for (const { car, distance, failed } of runs) {
    const entry = GRID[car];
    const choice = choices[car];
    if (!entry || !choice) throw new Error('The engine result does not match the grid.');
    const code = entry.driver.code;
    const pool = [...(pools[code] ?? [])];
    const i = choice.number - 1;
    const existing = pool[i];
    if (!Number.isInteger(i) || i < 0 || i > pool.length || existing?.failed || !Number.isFinite(distance)) {
      throw new Error('The engine result does not match the driver pool.');
    }
    pool[i] = {
      wear: clamp((existing?.wear ?? 0) + ENGINE_POOL.wearPerRace * clamp(distance, 0, 1), 0, 1),
      failed,
    };
    updated[code] = pool;
  }
  return updated;
}

/** Apply drops to the race grid without changing the qualifying classification. */
export function engineGrid(order: readonly number[], engines: EngineRound): number[] {
  const grid = new Array<number | undefined>(order.length).fill(undefined);
  const penalties: { car: number; position: number; target: number }[] = [];
  const unpenalized: number[] = [];
  order.forEach((car, position) => {
    const engine = engines[car];
    if (!engine) throw new Error('The engine plan does not match the starting grid.');
    const drop = engine.penalty;
    if (drop) penalties.push({ car, position, target: Math.min(position + drop, order.length - 1) });
    else unpenalized.push(car);
  });
  penalties.sort((a, b) => b.target - a.target || b.position - a.position);
  for (const penalty of penalties) {
    let target = penalty.target;
    while (target >= 0 && grid[target] !== undefined) target--;
    if (target < 0) throw new Error('The engine penalties exceed the available grid slots.');
    grid[target] = penalty.car;
  }
  let next = 0;
  return grid.map((car) => car ?? unpenalized[next++]!);
}

/** Older saves have no engine data; their existing results are not affected. */
export function decodeEngines(value: unknown, codes: ReadonlySet<string>, rounds: number): EnginePools | null {
  const pools: EnginePools = {};
  if (value === undefined) return pools;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  for (const [code, units] of Object.entries(value)) {
    if (!codes.has(code) || !Array.isArray(units) || units.length > rounds) return null;
    const pool: Engine[] = [];
    for (const unit of units) {
      if (!unit || typeof unit !== 'object' || !('wear' in unit) || typeof unit.wear !== 'number' ||
          !(unit.wear >= 0 && unit.wear <= 1) || !('failed' in unit) || typeof unit.failed !== 'boolean') return null;
      pool.push({ wear: unit.wear, failed: unit.failed });
    }
    pools[code] = pool;
  }
  return pools;
}
