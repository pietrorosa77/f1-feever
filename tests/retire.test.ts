import { describe, expect, it } from 'vitest';
import { buildCircuit } from '../src/game/circuit';
import type { Car, OutReason } from '../src/game/car';
import { BREAK, FUEL, PACE } from '../src/game/data';
import type { RaceEvent } from '../src/game/race';
import { entryFor } from '../src/game/roster';
import { DEFAULT_RACE, createRace } from '../src/game/session';
import { TrackPoint } from '../src/game/track';
import { alone, drive, event, makeRace, makeSession, run } from './helpers';

/** What a test reaches for in the race that the game does not: a knock and a breakdown are put where the test wants them. */
interface Inside {
  knock(car: Car, speed: number, rule: { from: number; to: number }, x: number, y: number): void;
  breakDown(car: Car, reason: OutReason, dir?: 1 | -1, wheel?: number): void;
}
const inside = (race: object): Inside => race as unknown as Inside;

describe('the fuel', () => {
  it('is loaded as the setup says for a person, with a margin for a computer driver, and light for a session', () => {
    const tank = (fuel: number): number => makeRace('MNZ', { laps: 4, setup: { ...DEFAULT_RACE.setup, fuel } }).humans[0]!.car.fuel;
    expect(tank(0)).toBeLessThan(tank(1));
    expect(tank(1)).toBeLessThan(tank(2));
    // The standard load is the laps, and the run from the grid, at a person's pace.
    expect(tank(1)).toBeCloseTo((4 + FUEL.start) * FUEL.perLap, 6);
    for (const car of makeRace('MNZ', { laps: 4 }).cars) if (!car.human) expect(car.fuel).toBeGreaterThan((4 + FUEL.start) * FUEL.aiLap);
    expect(makeSession('MNZ').cars.every((car) => car.fuel === FUEL.session.laps)).toBe(true);
  });

  it('makes a car with a full tank slower in every way than one that has burned it off', () => {
    const car = makeRace('MNZ', { laps: 4 }).humans[0]!.car;
    const specWith = (share: number) => {
      car.fuel = car.fuelRef * share;
      car.refreshSpec(0);
      return { ...car.spec };
    };
    const full = specWith(1.15);
    const light = specWith(0.05);
    expect(light.topSpeed).toBeGreaterThan(full.topSpeed);
    expect(light.accel).toBeGreaterThan(full.accel);
    expect(light.brake).toBeGreaterThan(full.brake);
    expect(light.grip).toBeGreaterThan(full.grip);
  });

  it('puts a car that runs dry out of the race: it tells the people watching, coasts to a stop, and the marshals take it away', () => {
    const race = makeRace('MNZ', { laps: 3 });
    alone(race);
    const me = race.humans[0]!.car;
    const events: RaceEvent[] = [];
    race.onEvent = (e) => events.push(e);
    run(race, 12, () => drive(race));
    me.fuel = 0.002;
    run(race, 6, () => drive(race));
    expect(me.out).toBe('fuel');
    expect(me.fuel).toBe(0);
    expect(events.filter((e) => e.type === 'out')).toEqual([expect.objectContaining({ car: me.index, reason: 'fuel' })]);
    expect(race.humansDone).toBe(true);
    // Whatever the pedals say.
    run(race, 40, () => {
      race.humans[0]!.keys.up = true;
    });
    expect(me.speed).toBeLessThan(40 * PACE);
    expect(me.gone).toBe(true);
  });

  it('puts a car that stays out too long in a session out of the session, and it keeps the lap it had set', () => {
    const race = makeSession('MNZ');
    const me = race.humans[0]!.car;
    race.goOut(me);
    run(race, 280, () => {
      if (me.pitStage === 'none' && me.out === null) drive(race);
    });
    expect(me.out).toBe('fuel');
    const entry = race.qualifyingResults().find((r) => r.car === me.index)!;
    expect(entry.out).toBe('fuel');
    expect(Number.isFinite(entry.best)).toBe(true);
  });

  it('gives the computer drivers the fuel to get to the flag', () => {
    for (const code of ['MNZ', 'SPA']) {
      const race = makeRace(code, { laps: 3 }, true, 5);
      run(race, 600);
      expect(race.phase).toBe('over');
      expect(race.cars.filter((car) => car.out === 'fuel').map((car) => car.name), code).toEqual([]);
    }
  });
});

describe('a crash', () => {
  /** Sends the car at the barrier on its right, nose first, at this speed from a standstill on the start straight. */
  const intoBarrier = (speed: number) => {
    const race = makeRace('MNZ');
    alone(race);
    run(race, 10);
    const car = race.humans[0]!.car;
    const pt = new TrackPoint();
    race.track.pointAt(car.loc.s, pt);
    const a = pt.angle + Math.PI / 2;
    car.angle = a;
    car.vx = Math.cos(a) * speed;
    car.vy = Math.sin(a) * speed;
    car.speed = speed;
    car.invuln = 0;
    let strength = 0;
    race.onEvent = (e) => {
      if (e.type === 'impact' && e.wall && e.car === car.index && !strength) strength = e.strength;
    };
    run(race, 4);
    return { car, strength };
  };

  it('does no harm to the car at a low speed, and at a high one breaks the steering of a car that hits the barrier nose first', () => {
    const gentle = intoBarrier(350 * PACE);
    expect(gentle.strength).toBeGreaterThan(0);
    expect(gentle.strength).toBeLessThan(BREAK.wall.from);
    expect(gentle.car.out).toBeNull();
    const hard = intoBarrier(980 * PACE);
    expect(hard.strength).toBeGreaterThan(BREAK.wall.to);
    expect(hard.car.out).toBe('steering');
  });

  it('tears off the wheel nearest to a knock on the side or the tail, and breaks the steering when it is on the nose', () => {
    const struck = (along: number, across: number): Car => {
      const race = makeRace('MNZ');
      const car = race.humans[0]!.car;
      const c = Math.cos(car.angle);
      const s = Math.sin(car.angle);
      inside(race).knock(car, BREAK.car.to * 1.1, BREAK.car, car.x + c * along - s * across, car.y + s * along + c * across);
      return car;
    };
    expect(struck(40, 0).out).toBe('steering');
    const right = struck(15, 30);
    const left = struck(15, -30);
    expect([right.out, left.out]).toEqual(['wheel', 'wheel']);
    // The right-hand wheels are the odd ones, and the front ones are the first two.
    expect(right.lostWheel % 2).toBe(1);
    expect(left.lostWheel % 2).toBe(0);
    expect(Math.max(right.lostWheel, left.lostWheel)).toBeLessThan(2);
    expect(struck(-40, 0).lostWheel).toBeGreaterThanOrEqual(2);
  });

  it('never breaks anything below the lowest speed of the rule', () => {
    const race = makeRace('MNZ');
    const car = race.humans[0]!.car;
    inside(race).knock(car, BREAK.car.from * 0.99, BREAK.car, car.x + 40, car.y);
    inside(race).knock(car, BREAK.wall.from * 0.99, BREAK.wall, car.x + 40, car.y);
    expect(car.out).toBeNull();
  });
});

describe('a mechanical failure', () => {
  it.each(['player', 'rival'] as const)('retires the selected %s when their engine fails', (driver) => {
    const settings = { ...DEFAULT_RACE, driver: driver === 'player' ? 'LEC' : 'NOR' };
    const track = buildCircuit(event('MNZ'));
    const carIndex = entryFor('LEC').slot;
    const at = 0.15;
    const race = createRace(track, settings, { night: false, weather: 'dry', shower: null }, 7, {
      engineFailure: { car: carIndex, at },
      spills: false,
    });
    const car = race.cars[carIndex]!;
    const progress: number[] = [];
    race.onEvent = (e) => {
      if (e.type === 'out' && e.reason === 'engine') {
        expect(e.car).toBe(carIndex);
        progress.push(car.progress / race.distance);
      }
    };
    const steer = () => drive(race);
    run(race, 12, steer);
    expect(car.out).toBeNull();
    run(race, 70, steer);
    expect(progress).toHaveLength(1);
    expect(progress[0]).toBeGreaterThanOrEqual(at);
    expect(progress[0]).toBeLessThan(at + 0.01);
    expect(race.results().find((r) => r.car === carIndex)).toMatchObject({ out: 'engine', finished: false });
    expect(car.fuel).toBeGreaterThan(0);
    expect(car.lostWheel).toBe(-1);
    expect(car.gone).toBe(true);
    expect(race.humansDone).toBe(driver === 'player');
  });
});

describe('a car that has broken down', () => {
  it('drops its wheel on the road, can fail only once, and is classified behind every car that is still racing', () => {
    const race = makeRace('MNZ', { laps: 2 });
    run(race, 12);
    const me = race.humans[0]!.car;
    const debris = (): number => race.hazards.list.filter((h) => h.kind === 'debris').length;
    const before = debris();
    inside(race).breakDown(me, 'wheel', 1, 1);
    expect(me.out).toBe('wheel');
    expect(me.lostWheel).toBe(1);
    expect(debris()).toBe(before + 1);
    expect(race.humansDone).toBe(true);
    inside(race).breakDown(me, 'steering');
    expect(me.out).toBe('wheel');
    run(race, 10);
    expect(race.order.slice(race.order.indexOf(me)).every((car) => car.out !== null)).toBe(true);
  });

  it('leaves the race to go on without the player, and the results say that he retired', () => {
    const race = makeRace('MNZ', { laps: 2 });
    run(race, 12);
    const me = race.humans[0]!.car;
    inside(race).breakDown(me, 'steering');
    race.skipAhead();
    expect(race.skipping).toBe(true);
    race.advance(25);
    expect(race.skipShare).toBeLessThan(1);
    for (let i = 0; i < 600 && !race.advance(25); i++);
    expect(race.phase).toBe('over');
    expect(race.skipShare).toBe(1);
    const results = race.results();
    expect(results.find((r) => r.car === me.index)).toMatchObject({ finished: false, out: 'steering' });
    expect(results.filter((r) => r.finished).length).toBeGreaterThanOrEqual(18);
    // The ones who finished are ahead of the one who did not.
    expect(results.slice(0, 18).every((r) => r.finished)).toBe(true);
  });
});
