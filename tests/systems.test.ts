import { describe, expect, it } from 'vitest';
import { AERO, DEFAULT_SETUP, ERS, STOP_PENALTY, TYRES, plannedStop, tyreForDistance } from '../src/game/data';
import { DEFAULT_RACE } from '../src/game/session';
import { drive, makeRace, run, alone } from './helpers';

describe('tyre wear and the stop that has to be made', () => {
  it('counts the wear in the length of the race: the same driving wears a set a quarter as much in a race four times as long', () => {
    const wear = (laps: number): number => {
      const race = makeRace('MNZ', { laps });
      run(race, 40, () => drive(race));
      return race.humans[0]!.car.wear;
    };
    const short = wear(3);
    const long = wear(12);
    expect(short).toBeGreaterThan(0.05);
    expect(short / long).toBeGreaterThan(3.3);
    expect(short / long).toBeLessThan(4.7);
  });

  it('wears a set of mediums most of the way out in the share of a race they are meant for', () => {
    const race = makeRace('MNZ', { laps: 3 });
    const car = race.humans[0]!.car;
    run(race, 120, () => {
      drive(race);
      if (car.lap >= 1) race.humans[0]!.keys.up = false;
    });
    // A lap of three: a third of the race, of mediums that last a little over half of it.
    expect(car.lap).toBeGreaterThanOrEqual(1);
    expect(car.wear).toBeGreaterThan(0.35);
    expect(car.wear).toBeLessThan(0.85);
    expect(TYRES.medium.life).toBeGreaterThan(TYRES.soft.life);
    expect(TYRES.hard.life).toBeGreaterThan(TYRES.medium.life);
  });

  it('has every computer driver stop for tyres, once, and fit what suits the rest of the race', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    const fitted: Record<number, string> = {};
    race.onEvent = (e) => {
      if (e.type === 'pit' && e.stage === 'go') fitted[e.car] = race.cars[e.car]!.pitTyre;
    };
    run(race, 400);
    expect(race.cars.every((c) => c.finished)).toBe(true);
    expect(race.cars.every((c) => c.pitStops >= 1 && c.pitStops <= 2)).toBe(true);
    for (const c of race.cars) expect(['soft', 'medium', 'hard']).toContain(fitted[c.index]);
    // Their first stop is planned by the tyres they started on, and they do not all go in together.
    const first = plannedStop('soft', 0);
    expect(plannedStop('hard', 0)).toBeGreaterThan(first);
    expect(plannedStop('medium', 0.1)).toBeGreaterThan(plannedStop('medium', 0));
    expect(tyreForDistance(0.2)).toBe('soft');
    expect(tyreForDistance(0.4)).toBe('medium');
    expect(tyreForDistance(0.7)).toBe('hard');
  });

  it('gives a player who finishes without a stop the penalty, and classifies them by the time with it', () => {
    const race = makeRace('MNZ', { laps: 2 });
    const me = race.humans[0]!.car;
    const events: string[] = [];
    race.onEvent = (e) => {
      if (e.type === 'penalty') events.push(`penalty ${e.seconds}`);
    };
    run(race, 400, () => drive(race));
    expect(race.phase).toBe('over');
    expect(me.finished).toBe(true);
    expect(me.pitStops).toBe(0);
    expect(me.penalty).toBe(STOP_PENALTY);
    expect(events).toEqual([`penalty ${STOP_PENALTY}`]);
    const results = race.results();
    const mine = results.find((r) => r.car === me.index)!;
    expect(mine.penalty).toBe(STOP_PENALTY);
    expect(mine.time).toBeCloseTo(me.finishTime + STOP_PENALTY, 5);
    // Every car finished, and the order is by the time on the board.
    expect(results.every((r) => r.finished)).toBe(true);
    for (let i = 1; i < results.length; i++) expect(results[i]!.time).toBeGreaterThanOrEqual(results[i - 1]!.time);
  });

  it('gives no penalty to a player who made the stop', () => {
    const race = makeRace('MNZ', { laps: 2 });
    const me = race.humans[0]!.car;
    race.humans[0]!.keys.up = false;
    run(race, 12);
    me.pitWant = true;
    run(race, 400, () => drive(race));
    expect(me.finished).toBe(true);
    expect(me.pitStops).toBe(1);
    expect(me.penalty).toBe(0);
  });

  it('asks for no stop in a race of a single lap, which has no room for one', () => {
    const race = makeRace('MNZ', { laps: 1 });
    expect(race.mandatoryStop).toBe(false);
    expect(makeRace('MNZ', { laps: 3 }).mandatoryStop).toBe(true);
  });
});

describe('oil and the pieces of cars on the road', () => {
  /** The race a few seconds after the start, with the player's car driving on and a hazard laid ahead of it. */
  function ahead(kind: 'oil' | 'debris', metres = 160) {
    const race = makeRace('MNZ', { laps: 3 });
    const car = race.humans[0]!.car;
    run(race, 9, () => drive(race));
    const spins: { cause: string; car: number }[] = [];
    race.onEvent = (e) => {
      if (e.type === 'spin') spins.push({ cause: e.cause, car: e.car });
    };
    const x = car.x + Math.cos(car.angle) * metres;
    const y = car.y + Math.sin(car.angle) * metres;
    const h = race.hazards.add(kind, x, y, kind === 'oil' ? 40 : 15, 30);
    return { race, car, spins, h };
  }

  it('spins a car that drives over oil, and does not spin it again at once', () => {
    const { race, car, spins } = ahead('oil');
    let spinning = 0;
    run(race, 4, () => {
      drive(race);
      if (car.spin > 0) spinning++;
    });
    expect(spins.filter((s) => s.car === car.index)).toHaveLength(1);
    expect(spins[0]!.cause).toBe('oil');
    expect(spinning).toBeGreaterThan(40);
    // The oil is still there, and the car has been through it, but it is let go for a while.
    expect(race.hazards.list.some((h) => h.kind === 'oil')).toBe(true);
    expect(car.slick).toBeGreaterThanOrEqual(0);
  });

  it('spins a car that drives over a piece of a car, hurts it, and knocks the piece off the road', () => {
    const { race, car, spins, h } = ahead('debris', 20);
    const before = car.hp;
    run(race, 1, () => drive(race));
    expect(spins.filter((s) => s.car === car.index)).toHaveLength(1);
    expect(spins[0]!.cause).toBe('debris');
    expect(car.hp).toBeLessThan(before);
    expect(race.hazards.list).not.toContain(h);
  });

  it('clears what lies on the road after a while', () => {
    const { race } = ahead('debris', 600);
    run(race, 1);
    race.hazards.list[0]!.life = 0.5;
    run(race, 1);
    expect(race.hazards.list.some((h) => h.kind === 'debris')).toBe(false);
  });

  it('leaves the pieces of a heavy knock behind the spot, not under the cars, and only once in a while', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    run(race, 12);
    const car = race.cars[0]!;
    race.hazards.list.length = 0;
    race.hazards.fromImpact(race, car, car.x, car.y, 400);
    const made = race.hazards.list.filter((h) => h.kind === 'debris');
    expect(made.length).toBeGreaterThanOrEqual(1);
    expect(made.length).toBeLessThanOrEqual(2);
    for (const h of made) {
      expect(h.color).toBe(car.color);
      expect(Math.abs(h.lat)).toBeLessThan(car.loc.hw);
    }
    race.hazards.fromImpact(race, car, car.x, car.y, 400);
    expect(race.hazards.list.filter((h) => h.kind === 'debris')).toHaveLength(made.length);
  });

  it('has a computer driver who sees the oil in front of it steer round it', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    run(race, 20);
    // A driver on its own, well clear of the others, with oil right in its way.
    const car = [...race.order].sort((a, b) => b.progress - a.progress)[0]!;
    car.ai.skill = 1;
    const x = car.x + Math.cos(car.angle) * 520;
    const y = car.y + Math.sin(car.angle) * 520;
    race.hazards.add('oil', x, y, 40, 30);
    let spun = false;
    race.onEvent = (e) => {
      if (e.type === 'spin' && e.car === car.index) spun = true;
    };
    run(race, 3);
    expect(spun).toBe(false);
  });

  it('leaves no oil in a qualifying session, and lets a spill of oil only into a race', () => {
    const quiet = makeRace('MNZ', { laps: 3 }, true);
    run(quiet, 60);
    expect(quiet.hazards.list.filter((h) => h.kind === 'oil').length).toBe(0);
    const race = makeRace('MNZ', { laps: 3 }, true, 7, true);
    run(race, 60);
    expect(race.hazards.list.filter((h) => h.kind === 'oil').length).toBeGreaterThan(0);
  });
});

describe('active aerodynamics and the battery', () => {
  /** A player's car going straight down the start straight with the throttle down, with the road to itself. */
  function straight(weather: 'dry' | 'rain' = 'dry') {
    const race = makeRace('MNZ', { laps: 3, weather });
    alone(race);
    const keys = race.humans[0]!.keys;
    keys.up = true;
    keys.stick = 0;
    run(race, 7);
    return { race, car: race.humans[0]!.car, keys };
  }

  it('opens the wings on a straight in the dry, and gains top speed by it', () => {
    const { race, car } = straight();
    run(race, 1.6);
    expect(car.speed).toBeGreaterThan(AERO.minSpeed);
    expect(car.aero).toBe(1);
    expect(car.spec.topSpeed).toBeGreaterThan(car.base.topSpeed * (1 + AERO.xTop * 0.98) * 0.97);
    expect(car.spec.gripClosed).toBeGreaterThan(car.spec.grip * 1.1);
  });

  it('closes them for the brakes, and for a corner, in a moment', () => {
    const { race, car, keys } = straight();
    run(race, 1.6);
    expect(car.aero).toBe(1);
    keys.up = false;
    keys.down = true;
    run(race, 0.25);
    expect(car.aero).toBe(0);
  });

  it('keeps them closed in the rain', () => {
    const { race, car } = straight('rain');
    run(race, 1.6);
    expect(car.speed).toBeGreaterThan(AERO.minSpeed);
    expect(car.aero).toBe(0);
  });

  it('gives a push when the battery is deployed, and spends the battery on it', () => {
    const go = (boost: boolean): { speed: number; ers: number; travelled: number } => {
      const race = makeRace('MNZ', { laps: 3 });
      alone(race);
      const keys = race.humans[0]!.keys;
      keys.up = true;
      keys.stick = 0;
      run(race, 7);
      const car = race.humans[0]!.car;
      const from = car.progress;
      keys.boost = boost;
      run(race, 2.2);
      return { speed: car.speed, ers: car.ers, travelled: car.progress - from };
    };
    const plain = go(false);
    const pushed = go(true);
    expect(pushed.speed).toBeGreaterThan(plain.speed * 1.04);
    expect(pushed.travelled).toBeGreaterThan(plain.travelled * 1.02);
    expect(pushed.ers).toBeLessThan(plain.ers - 0.2);
    expect(plain.ers).toBeGreaterThan(0.95);
  });

  it('charges the battery under the brakes, and lets nothing be deployed from an empty one', () => {
    const { race, car, keys } = straight();
    run(race, 1);
    car.ers = 0.1;
    keys.up = false;
    keys.down = true;
    run(race, 1.5);
    expect(car.ers).toBeGreaterThan(0.2);
    car.ers = 0;
    keys.down = false;
    keys.up = true;
    keys.boost = true;
    run(race, 0.5);
    expect(car.boost).toBeLessThan(0.05);
  });

  it('turns the Override mode on for a car within a second of the car in front, from the second lap, and never otherwise', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    let seen = 0;
    let wrong = 0;
    run(race, 120, () => {
      for (const c of race.cars) {
        if (!c.overtake) continue;
        seen++;
        // The order moves as the step goes on: a car that has just been passed may be a step late in giving the mode up.
        const ahead = race.order[c.position - 2];
        if (c.lap < 1 || !ahead || (ahead.progress - c.progress) / Math.max(180, c.speed) > ERS.gap + 0.3) wrong++;
      }
    });
    expect(seen).toBeGreaterThan(50);
    expect(wrong / seen).toBeLessThan(0.1);
  });

  it('lets a car in the wake of another go faster, and only one that is close behind it', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    let drafting = 0;
    let lonely = 0;
    run(race, 60, () => {
      for (const c of race.cars) {
        if (c.draft < 0.7) continue;
        drafting++;
        const near = race.cars.some((o) => {
          if (o === c) return false;
          const dx = o.x - c.x;
          const dy = o.y - c.y;
          const along = dx * Math.cos(c.angle) + dy * Math.sin(c.angle);
          return along > 0 && along < c.spec.length * 4.5 && Math.abs(-dx * Math.sin(c.angle) + dy * Math.cos(c.angle)) < c.spec.width * 1.2;
        });
        if (!near) lonely++;
      }
    });
    expect(drafting).toBeGreaterThan(20);
    expect(lonely / drafting).toBeLessThan(0.05);
  });

  it('keeps the setup of the player as it was', () => {
    expect(DEFAULT_RACE.setup).toEqual(DEFAULT_SETUP);
  });
});
