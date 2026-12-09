import { describe, expect, it } from 'vitest';
import { buildCircuit } from '../src/game/circuit';
import { decodeSeason, newSeason, recordRound } from '../src/game/championship';
import { defaultEngine, engineChoices, engineGrid, planEngines, type EnginePools, type EngineRound } from '../src/game/engines';
import { GRID, entryFor } from '../src/game/roster';
import { DEFAULT_RACE, createQualifying, createRace } from '../src/game/session';
import { event } from './helpers';

const player = DEFAULT_RACE.driver;
const slot = entryFor(player).slot;
const result = { order: GRID.map((e) => e.driver.code), fastest: player, weather: 'dry' as const, night: false };
const report = (choices: EngineRound, retirement?: { car: number; distance: number }) => ({
  choices,
  runs: GRID.map(({ slot }) => ({
    car: slot,
    distance: retirement?.car === slot ? retirement.distance : 1,
    failed: retirement?.car === slot,
  })),
});

describe('the career engine pool', () => {
  it('charges ten places for the fifth engine and five for the sixth, but never charges for reuse', () => {
    const used: EnginePools = {};
    for (let n = 0; n < 4; n++) {
      used[player] = Array.from({ length: n }, () => ({ wear: 0.5, failed: false }));
      expect(engineChoices(used, player).at(-1)).toMatchObject({ number: n + 1, penalty: 0 });
    }
    used[player]!.push({ wear: 0.1, failed: false });
    expect(engineChoices(used, player).at(-1)).toMatchObject({ number: 5, penalty: 10 });

    let season = { ...newSeason(DEFAULT_RACE, 9), engines: used };
    const plan = planEngines(used, player, 5, season.seed, 0);
    season = recordRound(season, result, report(plan));
    const options = engineChoices(season.engines, player);
    expect(options.find((choice) => choice.number === 5)).toMatchObject({ penalty: 0, isNew: false });
    expect(options.at(-1)).toMatchObject({ number: 6, penalty: 5 });
    expect(defaultEngine(options).number).toBe(5);
    expect(used[player]).toHaveLength(4);
  });

  it('saves partial engine wear and removes a failed unit from the choices in a resumed career', () => {
    const season = newSeason(DEFAULT_RACE, 9);
    const first = recordRound(season, { ...result, out: [player] }, report(planEngines(season.engines, player, 1, season.seed, 0), { car: slot, distance: 0.5 }));
    const saved = decodeSeason(JSON.parse(JSON.stringify(first)));
    expect(saved).toEqual(first);
    expect(saved!.engines[player]).toEqual([{ wear: 0.07, failed: true }]);
    expect(engineChoices(saved!.engines, player)).toEqual([{ number: 2, wear: 0, isNew: true, penalty: 0 }]);
    expect(() => planEngines(saved!.engines, player, 1, season.seed, 1)).toThrow('not available');

    const next = recordRound(saved!, result, report(planEngines(saved!.engines, player, 2, season.seed, 1)));
    expect(next.engines[player]).toEqual([{ wear: 0.07, failed: true }, { wear: 0.14, failed: false }]);
    expect(decodeSeason({ ...first, engines: undefined })).toEqual({ ...first, engines: {} });
    expect(decodeSeason({ ...first, engines: { [player]: [{ wear: 2, failed: false }] } })).toBeNull();
  });

  it('has rivals rotate their units, save a penalty until it is worth taking, and reuse it afterwards', () => {
    let season = newSeason(DEFAULT_RACE, 9);
    const changes: number[] = [];
    for (let round = 0; round < 23; round++) {
      const choice = defaultEngine(engineChoices(season.engines, player));
      const plan = planEngines(season.engines, player, choice.number, season.seed, round);
      if (plan.some(({ penalty }) => penalty)) changes.push(round);
      season = recordRound(season, result, report(plan));
    }
    for (const { driver: { code } } of GRID) {
      if (code !== player) expect(season.engines[code]!.length, code).toBeGreaterThanOrEqual(4);
    }
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]).toBeGreaterThanOrEqual(17);
  });

  it('applies wear to the selected car in qualifying and on the race grid', () => {
    const pools = { [player]: [{ wear: 0.8, failed: false }] };
    const used = planEngines(pools, player, 1, 9, 8);
    const fresh = planEngines(pools, player, 2, 9, 8);
    const track = buildCircuit(event('MNZ'));
    const conditions = { night: false, shower: null, weather: 'dry' as const };
    const q = createQualifying(track, DEFAULT_RACE, conditions, 7, { engines: used });
    const order = q.gridFromSession();
    const race = createRace(track, DEFAULT_RACE, conditions, 7, { engines: used, grid: order });
    const withoutWear = createRace(track, DEFAULT_RACE, conditions, 7, { engines: fresh, grid: order });
    expect(race.cars[slot]!.base).toEqual(q.cars[slot]!.base);
    expect(race.cars[slot]!.base.topSpeed).toBeLessThan(withoutWear.cars[slot]!.base.topSpeed * 0.98);
    expect(race.cars[slot]!.base.accel).toBeLessThan(withoutWear.cars[slot]!.base.accel * 0.95);
  });

  it('keeps qualifying intact and resolves competing grid penalties in qualifying order', () => {
    const order = GRID.map((e) => e.slot);
    const penalties = new Map([[0, 10], [5, 5], [20, 10], [21, 5]]);
    const plan = order.map((car) => ({ number: 5, wear: 0, isNew: true, penalty: penalties.get(car) ?? 0 }));
    const grid = engineGrid(order, plan);
    expect(grid.slice().sort((a, b) => a - b)).toEqual(order);
    expect(grid.slice(9, 11)).toEqual([0, 5]);
    expect(grid.slice(-2)).toEqual([20, 21]);
    expect(order.slice(0, 6)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(grid.filter((car) => !penalties.has(car))).toEqual(order.filter((car) => !penalties.has(car)));
  });
});
