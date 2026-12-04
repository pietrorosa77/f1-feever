import { describe, expect, it } from 'vitest';
import { wrapAngle } from '../src/core/math';
import { buildCircuit } from '../src/game/circuit';
import { CIRCUITS } from '../src/game/calendar';
import { maxTurnRate } from '../src/game/car';
import { SIM_DT } from '../src/game/data';
import { cornerSpeedLimit } from '../src/game/planning';
import type { Race, RaceEvent } from '../src/game/race';
import { DEFAULT_RACE, conditionsFor, createRace, type RaceSettings } from '../src/game/session';
import { TrackPoint } from '../src/game/track';

const event = (code: string) => CIRCUITS.find((e) => e.code === code)!;

function makeRace(code: string, over: Partial<RaceSettings> = {}, attract = false, seed = 7): Race {
  const e = event(code);
  const settings: RaceSettings = { ...DEFAULT_RACE, laps: 1, weather: 'dry', time: 'day', ...over };
  return createRace(buildCircuit(e, settings.width), settings, conditionsFor(e, settings, seed), seed, { attract });
}

/** A careful keyboard driver: steers at a point on the road ahead, and brakes for what the corners ahead allow. */
function drive(race: Race, caution = 0.8): void {
  const human = race.humans[0]!;
  const car = human.car;
  const spec = car.spec;
  const pt = new TrackPoint();
  race.track.pointAt(car.loc.s + Math.min(260, Math.max(80, 60 + car.speed * 0.25)), pt);
  const lat = -Math.sign(pt.kappa) * Math.min(1, Math.abs(pt.kappa) * 260) * pt.hw * 0.35;
  const err = wrapAngle(Math.atan2(pt.y + pt.ny * lat - car.y, pt.x + pt.nx * lat - car.x) - car.angle);
  human.keys.stick = Math.max(-1, Math.min(1, err * 2.2 - car.w * 0.18));
  const vf = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
  const target = cornerSpeedLimit(race.track, car.loc.seg, car.loc.s, spec.grip * race.surface.roadGrip * caution, spec.brake * 0.7 * race.surface.roadGrip, spec.topSpeed, 52, maxTurnRate(spec) * caution);
  human.keys.up = vf < target;
  human.keys.down = vf > target + 18;
}

function run(race: Race, seconds: number, each?: () => void): void {
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps && race.phase !== 'over'; i++) {
    each?.();
    race.step(SIM_DT);
  }
}

describe('a race of 22 computer drivers', () => {
  for (const code of ['MNZ', 'MCO', 'SUZ']) {
    it(`gets every car round ${event(code).venue} and over the line, in a plausible time`, () => {
      const race = makeRace(code, { laps: 2 }, true);
      run(race, 400);
      expect(race.phase).toBe('over');
      expect(race.cars.every((c) => c.finished)).toBe(true);
      const times = race.cars.map((c) => c.finishTime).sort((a, b) => a - b);
      // Two laps of a circuit that takes about a minute.
      expect(times[0]).toBeGreaterThan(70);
      expect(times.at(-1)).toBeLessThan(260);
      for (const c of race.cars) {
        expect(c.hp).toBeGreaterThan(0);
        expect(Number.isFinite(c.x + c.y)).toBe(true);
      }
      expect(new Set(race.cars.map((c) => c.finishPos)).size).toBe(22);
    });
  }
});

describe('driving by hand', () => {
  for (const code of ['MEL', 'MCO', 'SPA', 'SIN', 'LAS', 'BAK']) {
    it(`takes the car round ${event(code).venue} without hitting the barriers hard`, () => {
      const race = makeRace(code);
      const car = race.humans[0]!.car;
      run(race, 220, () => drive(race));
      expect(car.finished).toBe(true);
      expect(car.finishTime).toBeLessThan(150);
      expect(car.health).toBeGreaterThan(0.55);
    });
  }

  it('slows a car on slick tyres in the rain', () => {
    const time = (weather: 'dry' | 'rain'): number => {
      const race = makeRace('MNZ', { weather });
      run(race, 240, () => drive(race, 0.78));
      return race.humans[0]!.car.finishTime;
    };
    expect(time('rain')).toBeGreaterThan(time('dry') * 1.03);
  });

  it('gives wet tyres the grip in the rain that slicks lack, and takes it away on a dry road', () => {
    const gripOf = (weather: 'dry' | 'rain', tyre: 'medium' | 'wet'): number => {
      const race = makeRace('MNZ', { weather, setup: { ...DEFAULT_RACE.setup, tyre } });
      const car = race.humans[0]!.car;
      car.refreshSpec(weather);
      return car.spec.grip * race.surface.roadGrip;
    };
    expect(gripOf('rain', 'wet')).toBeGreaterThan(gripOf('rain', 'medium') * 1.25);
    expect(gripOf('dry', 'wet')).toBeLessThan(gripOf('dry', 'medium') * 0.85);
    expect(gripOf('rain', 'medium')).toBeLessThan(gripOf('dry', 'medium') * 0.75);
  });

  it('wears the tyres with the distance, the soft ones faster than the hard ones, and lets a wet tyre melt on a dry road', () => {
    const worn = (tyre: 'soft' | 'hard' | 'wet'): number => {
      const race = makeRace('MNZ', { laps: 3, setup: { ...DEFAULT_RACE.setup, tyre } });
      run(race, 90, () => drive(race));
      return race.humans[0]!.car.wear;
    };
    const soft = worn('soft');
    const hard = worn('hard');
    expect(soft).toBeGreaterThan(hard * 1.8);
    expect(worn('wet')).toBeGreaterThan(soft);
    expect(hard).toBeGreaterThan(0.03);
  });
});

describe('a pit stop', () => {
  it('takes the car through the lane to its box, fits new tyres and mends it, and puts it back on the road', () => {
    const race = makeRace('SIL', { laps: 3 });
    const car = race.humans[0]!.car;
    const stages: string[] = [];
    race.onEvent = (e: RaceEvent) => {
      if (e.type === 'pit') stages.push(e.stage);
    };
    run(race, 20, () => drive(race));
    car.wear = 0.7;
    car.hp = car.base.maxHp * 0.5;
    car.pitWant = true;
    car.pitTyre = 'hard';
    let service = 0;
    let slowest = Infinity;
    let fastestInLane = 0;
    run(race, 90, () => {
      drive(race);
      if (car.pitStage === 'service') service += SIM_DT;
      if (car.pitStage === 'out') fastestInLane = Math.max(fastestInLane, car.speed);
      if (car.pitStage === 'none' && car.pitStops > 0) slowest = Math.min(slowest, car.speed);
    });
    expect(stages).toEqual(['enter', 'stop', 'go', 'leave']);
    expect(service).toBeGreaterThan(2.5);
    expect(service).toBeLessThan(6);
    expect(car.pitStops).toBe(1);
    expect(car.tyre).toBe('hard');
    expect(car.health).toBeGreaterThan(0.9);
    expect(car.wear).toBeLessThan(0.15);
    expect(fastestInLane).toBeLessThanOrEqual(230);
    expect(car.pitStage).toBe('none');
    // Back in the race, driving on its own again.
    expect(car.speed).toBeGreaterThan(100);
    expect(car.loc.dist).toBeLessThan(car.loc.hw + 5);
  });

  it('is asked for by the computer drivers once their tyres are gone, and every one of them leaves the lane', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    for (const c of race.cars) c.wear = 0.8;
    const stops = new Set<number>();
    race.onEvent = (e) => {
      if (e.type === 'pit' && e.stage === 'leave') stops.add(e.car);
    };
    run(race, 80);
    expect(stops.size).toBeGreaterThan(15);
    expect(race.cars.every((c) => c.pitStage === 'none' || c.pitStage === 'in' || c.pitStage === 'out' || c.pitStage === 'service')).toBe(true);
    run(race, 400);
    expect(race.cars.every((c) => c.finished)).toBe(true);
  });
});
