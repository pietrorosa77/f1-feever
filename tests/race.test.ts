import { describe, expect, it } from 'vitest';
import { newCareer } from '../src/game/career';
import { SIM_DT } from '../src/game/data';
import { PIT_LIMIT, type RaceEvent } from '../src/game/race';
import { applyRoster, resetRoster } from '../src/game/roster';
import { DEFAULT_RACE } from '../src/game/session';
import { alone, drive, event, makeRace, run } from './helpers';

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
  it.each([
    { name: '  PIETRO   ROSA  ', human: true, keepsSpeed: true },
    { name: 'Pietro Rossi', human: true, keepsSpeed: false },
    { name: 'Pietro Rosa', human: false, keepsSpeed: false },
  ])('applies the off-track slowdown for $name (human: $human) unless the cheat is active', ({ name, human, keepsSpeed }) => {
    const career = newCareer({ name, age: 21, team: 'haas' }, 7);
    applyRoster(career.teams);
    try {
      const race = makeRace('MNZ', { driver: career.player }, !human);
      const car = race.cars.find((c) => c.entry.driver.code === career.player)!;
      const speedAfter = (offroad: boolean): number => {
        car.place(0, 0, 0);
        car.loc.dist = offroad ? car.loc.hw + 30 : 0;
        car.vx = car.spec.topSpeed;
        car.input.throttle = 1;
        for (let i = 0; i < 30; i++) car.integrate(SIM_DT, race.surface);
        expect(car.offroad).toBe(offroad);
        return car.speed;
      };
      const onRoad = speedAfter(false);
      const offRoad = speedAfter(true);
      if (keepsSpeed) expect(offRoad).toBeCloseTo(onRoad, 6);
      else expect(offRoad).toBeLessThan(onRoad * 0.9);
    } finally {
      resetRoster();
    }
  });

  for (const code of ['MEL', 'MCO', 'SPA', 'SIN', 'LAS', 'BAK']) {
    it(`takes the car round ${event(code).venue} without hitting the barriers hard`, () => {
      // On a clear road: this is about the barriers, and a driver who does not look at the traffic is knocked about in the pack at the start.
      const race = makeRace(code);
      alone(race);
      const car = race.humans[0]!.car;
      run(race, 220, () => drive(race));
      expect(car.finished).toBe(true);
      expect(car.finishTime).toBeLessThan(150);
      expect(car.health).toBeGreaterThan(0.9);
    });
  }

  it('makes the wrong tyres a disaster: a slick in the rain is far slower than a wet, and a wet on a dry road than a slick', () => {
    // On a clear road, over two laps: it is the tyres that are measured, not the traffic of the start.
    const time = (weather: 'dry' | 'rain', tyre: 'soft' | 'medium' | 'hard' | 'wet'): number => {
      const race = makeRace('MNZ', { weather, laps: 2, setup: { ...DEFAULT_RACE.setup, tyre } });
      alone(race);
      run(race, 300, () => drive(race, 0.78));
      return race.humans[0]!.car.finishTime;
    };
    const dry = time('dry', 'medium');
    const rain = { wet: time('rain', 'wet'), soft: time('rain', 'soft'), hard: time('rain', 'hard') };
    // The right tyres in the rain cost a few per cent; the wrong ones a third more or worse, whichever the compound.
    expect(rain.wet).toBeLessThan(dry * 1.12);
    expect(rain.soft).toBeGreaterThan(rain.wet * 1.3);
    expect(rain.hard).toBeGreaterThan(rain.wet * 1.3);
    // And the other way: wets on a dry road are well off the pace.
    expect(time('dry', 'wet')).toBeGreaterThan(dry * 1.06);
  });

  it('makes the dry compounds count: the soft is the quickest, the hard the slowest, over the same distance', () => {
    const time = (tyre: 'soft' | 'medium' | 'hard'): number => {
      const race = makeRace('MCO', { laps: 2, setup: { ...DEFAULT_RACE.setup, tyre } });
      alone(race);
      race.humans[0]!.car.autopilot = true;
      run(race, 300);
      return race.humans[0]!.car.bestLap;
    };
    const soft = time('soft');
    const medium = time('medium');
    const hard = time('hard');
    expect(soft).toBeLessThan(medium * 0.998);
    expect(hard).toBeGreaterThan(medium * 1.008);
  });

  it('gives wet tyres the grip in the rain that slicks lack, and takes it away on a dry road', () => {
    const gripOf = (weather: 'dry' | 'rain', tyre: 'medium' | 'wet'): number => {
      const race = makeRace('MNZ', { weather, setup: { ...DEFAULT_RACE.setup, tyre } });
      const car = race.humans[0]!.car;
      car.refreshSpec(weather === 'rain' ? 1 : 0);
      return car.spec.grip * race.surface.roadGrip;
    };
    expect(gripOf('rain', 'wet')).toBeGreaterThan(gripOf('rain', 'medium') * 1.25);
    expect(gripOf('dry', 'wet')).toBeLessThan(gripOf('dry', 'medium') * 0.85);
    expect(gripOf('rain', 'medium')).toBeLessThan(gripOf('dry', 'medium') * 0.75);
  });

  it('wears the tyres with the distance, the soft ones faster than the hard ones, and lets a wet tyre melt on a dry road', () => {
    const worn = (tyre: 'soft' | 'hard' | 'wet'): number => {
      const race = makeRace('MNZ', { laps: 8, setup: { ...DEFAULT_RACE.setup, tyre } });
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
      if (e.type === 'pit' && e.car === car.index) stages.push(e.stage);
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
    expect(car.wear).toBeLessThan(0.45);
    // The limit, and the 10% a car is let to pull away at.
    expect(fastestInLane).toBeLessThanOrEqual(PIT_LIMIT * 1.12);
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
    // The two cars of a team cannot be in the pit lane at the same moment: they have one box, and the second one goes round again.
    let clash = 0;
    run(race, 80, () => {
      for (let team = 0; team < 11; team++) {
        const inLane = race.cars.filter((c) => Math.floor(c.entry.slot / 2) === team && c.pitStage !== 'none');
        if (inLane.length > 1) clash++;
      }
    });
    expect(clash).toBe(0);
    expect(stops.size).toBeGreaterThanOrEqual(11);
    expect(race.cars.every((c) => c.pitStage === 'none' || c.pitStage === 'in' || c.pitStage === 'out' || c.pitStage === 'service')).toBe(true);
    run(race, 400);
    expect(race.cars.every((c) => c.finished)).toBe(true);
  });
});