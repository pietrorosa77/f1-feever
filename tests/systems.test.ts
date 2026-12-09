import { describe, expect, it } from 'vitest';
import { TAU } from '../src/core/math';
import type { Car } from '../src/game/car';
import { buildCircuit } from '../src/game/circuit';
import { AERO, CAR_MODEL, DEFAULT_SETUP, PACE, SIM_DT, STOP_PENALTY, TYRES, TYRE_TEMP, WEATHERS, plannedStop, tempGrip, tyreForDistance } from '../src/game/data';
import type { Race } from '../src/game/race';
import { DEFAULT_RACE, createQualifying, createRace } from '../src/game/session';
import { TrackPoint } from '../src/game/track';
import { alone, drive, event, makeRace, makeSession, run } from './helpers';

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

  it('keeps the cars in the pit lane one behind the other, not through one another', () => {
    const race = makeRace('MNZ', { laps: 3 }, true);
    const pit = race.track.pit!;
    let closest = Infinity;
    let busiest = 0;
    run(race, 400, () => {
      // The cars driving along the lane, past the way in from the road and short of the way out to it.
      const lane = race.cars.filter((c) => (c.pitStage === 'in' || c.pitStage === 'out') && c.pitG < 0 && c.pitU > pit.entry + 600 && c.pitU < pit.exit - 200);
      busiest = Math.max(busiest, lane.length);
      for (let i = 0; i < lane.length; i++) {
        for (let j = i + 1; j < lane.length; j++) closest = Math.min(closest, Math.hypot(lane[i]!.x - lane[j]!.x, lane[i]!.y - lane[j]!.y));
      }
    });
    expect(race.cars.every((c) => c.pitStops >= 1)).toBe(true);
    // A crowd in the lane at once, and no two of them nearer than a car is wide.
    expect(busiest).toBeGreaterThanOrEqual(4);
    expect(closest).toBeGreaterThan(CAR_MODEL.width);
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
    // (Other cars crashing in the start pack drop debris of their own: it is the oil that must not catch the car twice.)
    expect(spins.filter((s) => s.car === car.index && s.cause === 'oil')).toHaveLength(1);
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
    const { race, h } = ahead('debris', 4000);
    run(race, 1);
    expect(race.hazards.list).toContain(h);
    h.life = 0.5;
    run(race, 1);
    expect(race.hazards.list).not.toContain(h);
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
    const x = car.x + Math.cos(car.angle) * 520 * PACE;
    const y = car.y + Math.sin(car.angle) * 520 * PACE;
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
    run(race, 5);
    return { race, car: race.humans[0]!.car, keys };
  }

  const point = new TrackPoint();
  function passPoint(race: Race, car: Car, from: number, to: number, lap: number): void {
    const p = race.track.pointAt(to, point);
    car.place(p.x, p.y, p.angle);
    car.seg = p.seg;
    car.lastS = from;
    car.lap = lap;
    car.maxLap = lap;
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
    const go = (mode: 'off' | 'boost' | 'overtake') => {
      const { race, car, keys } = straight();
      const from = car.progress;
      car.overtake = mode === 'overtake';
      keys.boost = mode !== 'off';
      run(race, 2.2);
      return { speed: car.speed, ers: car.ers, travelled: car.progress - from };
    };
    const plain = go('off');
    const pushed = go('boost');
    const overtake = go('overtake');
    expect(pushed.speed).toBeGreaterThan(plain.speed * 1.02);
    expect(pushed.speed).toBeLessThan(plain.speed * 1.1);
    expect(pushed.travelled).toBeGreaterThan(plain.travelled * 1.015);
    expect(overtake.speed).toBeGreaterThan(pushed.speed);
    expect(overtake.speed).toBeLessThan(plain.speed * 1.15);
    expect(overtake.travelled).toBeGreaterThan(pushed.travelled);
    expect(pushed.ers).toBeLessThan(plain.ers - 0.2);
    expect(overtake.ers).toBeCloseTo(pushed.ers);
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
    run(race, 0.5, () => expect(car.boost).toBe(0));
    expect(car.ers).toBe(0);
    keys.boost = false;
    run(race, 0.5);
    expect(car.ers).toBeGreaterThan(0);
  });

  it.each([0.75, 1.25])('uses the %.2fs gap at the line to decide Overtake Mode on the next lap only', (gap) => {
    const race = makeRace('MNZ', { laps: 3 });
    alone(race);
    run(race, 7);
    const me = race.humans[0]!.car;
    const ahead = race.cars.find((car) => car !== me)!;
    ahead.pitStage = 'none';
    const put = (car: Car, from: number, to: number, lap: number) => passPoint(race, car, from, to, lap);
    const d = race.detectionS;
    const L = race.track.length;
    put(ahead, d - 4, d + 130, 0);
    race.step();
    // The actual time at which the cars pass the same point matters, not their current separation.
    race.time += gap - SIM_DT;
    put(me, d - 4, d + 15, 0);
    race.step();
    expect(me.overtake).toBe(false);

    // Fall away before the flag; the time gap at detection is retained.
    put(ahead, 5000, 5000, 1);
    put(me, L - 4, 4, 0);
    race.step();
    expect(me.lap).toBe(1);
    expect(me.overtake).toBe(gap < 1);
    race.step();
    expect(me.overtake).toBe(gap < 1);

    // No valid crossing ahead on this lap, so the next one does not grant Overtake Mode.
    put(me, d - 4, d + 4, 1);
    race.step();
    expect(me.overtake).toBe(gap < 1);
    put(me, L - 4, 4, 1);
    race.step();
    expect(me.lap).toBe(2);
    expect(me.overtake).toBe(false);
  });

  it.each([
    { session: false, pitting: false, enabled: true },
    { session: false, pitting: true, enabled: false },
    { session: true, pitting: false, enabled: false },
  ])('handles same-tick detections with session=$session and pitting=$pitting', ({ session, pitting, enabled }) => {
    const race = session ? makeSession('MNZ') : makeRace('MNZ', { laps: 3 });
    alone(race);
    if (!session) run(race, 7);
    const me = race.humans[0]!.car;
    const ahead = race.cars.find((car) => car !== me)!;
    me.pitStage = 'none';
    ahead.pitStage = pitting ? 'garage' : 'none';
    const d = race.detectionS;
    passPoint(race, me, d - 8, d + 2, 0);
    passPoint(race, ahead, d - 2, d + 10, 0);
    const place = race.track.pointAt(d + 10, point);
    ahead.x += place.nx * 180;
    ahead.y += place.ny * 180;
    // The trailing car is processed first this tick; the crossing times, not iteration order, decide.
    race.order = [me, ahead, ...race.order.filter((car) => car !== me && car !== ahead)];
    race.step();
    expect(me.overtake).toBe(false);
    passPoint(race, me, race.track.length - 4, 4, 0);
    race.step();
    expect(me.overtake).toBe(enabled);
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

describe('tyre temperature', () => {
  it('gives all its grip to a tyre in the window, less to one that is cold, and less to one that is too hot', () => {
    expect(tempGrip(TYRE_TEMP.low)).toBe(1);
    expect(tempGrip(1)).toBe(1);
    expect(tempGrip(TYRE_TEMP.high)).toBe(1);
    expect(tempGrip(0.4)).toBeLessThan(0.9);
    expect(tempGrip(0.1)).toBeLessThan(tempGrip(0.4));
    expect(tempGrip(0)).toBeCloseTo(1 - TYRE_TEMP.cold, 2);
    expect(tempGrip(1.45)).toBeLessThan(1);
    expect(tempGrip(TYRE_TEMP.max)).toBeGreaterThan(1 - TYRE_TEMP.hot - 0.01);
    // A wet road keeps the tyres cooler, so the window is lower in the rain.
    expect(tempGrip(0.75, 1)).toBe(1);
    expect(tempGrip(0.75, 0)).toBeLessThan(1);
  });

  it('takes grip, braking and pull from a cold set of tyres', () => {
    const car = makeRace('MNZ').humans[0]!.car;
    car.temp = 1;
    car.refreshSpec(0);
    const warm = { ...car.spec };
    car.temp = 0.2;
    car.refreshSpec(0);
    expect(car.spec.gripClosed).toBeLessThan(warm.gripClosed * 0.8);
    expect(car.spec.brake).toBeLessThan(warm.brake * 0.92);
    expect(car.spec.accel).toBeLessThan(warm.accel);
  });

  it('starts a set fitted in a session cold, and one fitted in a stop of a race warm from the blankets', () => {
    for (const c of makeSession('MNZ').cars) expect(c.temp).toBeLessThan(0.3);
    const race = makeRace('MNZ');
    for (const c of race.cars) expect(c.temp).toBeGreaterThan(0.9);
    const car = race.humans[0]!.car;
    car.temp = 1.3;
    car.service('hard', TYRE_TEMP.stop);
    expect(car.temp).toBe(TYRE_TEMP.stop);
    expect(car.tyre).toBe('hard');
  });

  it('is warmed on an out lap by swinging the car from side to side, which the computer drivers do and a driver who only follows the road does not', () => {
    const session = makeSession('SIL');
    const atStart: number[] = [];
    const seen = new Set<number>();
    run(session, 220, () => {
      for (const c of session.cars) {
        if (c.human || seen.has(c.index) || c.quali!.lapStart < 0) continue;
        seen.add(c.index);
        atStart.push(c.temp);
      }
    });
    expect(atStart.length).toBeGreaterThan(5);
    expect(Math.min(...atStart)).toBeGreaterThan(0.75);

    // A person's out lap, as far as the line, at the gentle pace of one who is in no hurry: following the road, or swinging the car on the straights as well.
    const pt = new TrackPoint();
    const outLap = (weave: boolean): number => {
      const race = makeSession('SIL');
      const me = race.humans[0]!.car;
      const keys = race.humans[0]!.keys;
      race.goOut(me);
      let temp = -1;
      run(race, 160, () => {
        if (temp >= 0) return;
        if (me.pitStage === 'none') {
          drive(race, 0.5);
          race.track.pointAt(me.loc.s + 500 * PACE, pt);
          if (weave && me.speed > me.base.topSpeed * 0.35 && Math.abs(pt.kappa) < 1 / (2400 * PACE)) keys.stick = Math.max(-1, Math.min(1, (keys.stick ?? 0) + 0.75 * Math.sin((race.time * TAU) / 1.25)));
        }
        if (me.quali!.lapStart >= 0) temp = me.temp;
      });
      return temp;
    };
    const plain = outLap(false);
    const swung = outLap(true);
    expect(plain).toBeGreaterThan(0);
    expect(plain).toBeLessThan(0.78);
    expect(tempGrip(plain)).toBeLessThan(1);
    expect(swung).toBeGreaterThan(plain + 0.12);
  });
});

describe('slicks in the rain', () => {
  const pushed = (tyre: 'medium' | 'wet', caution: number): number => {
    const race = makeRace('SIL', { weather: 'rain', setup: { ...DEFAULT_RACE.setup, tyre } });
    alone(race);
    let spins = 0;
    race.onEvent = (e) => {
      if (e.type === 'spin' && e.cause === 'wet') spins++;
    };
    run(race, 200, () => drive(race, caution));
    return spins;
  };

  it('makes a slick as loose as the road is wet, and a wet tyre never', () => {
    const car = makeRace('MNZ').humans[0]!.car;
    car.refreshSpec(0);
    expect(car.loose).toBe(0);
    car.refreshSpec(0.5);
    expect(car.loose).toBe(0.5);
    car.refreshSpec(1);
    expect(car.loose).toBe(1);
    expect(car.spec.brake).toBeLessThan(car.base.brake * 0.8);
    car.tyre = 'wet';
    car.refreshSpec(1);
    expect(car.loose).toBe(0);
  });

  it('loses the rear of a driver who pushes slicks in a downpour, and not of one on wet tyres, nor of one who eases off', () => {
    expect(pushed('medium', 0.95)).toBeGreaterThanOrEqual(2);
    expect(pushed('wet', 0.95)).toBe(0);
    expect(pushed('medium', 0.6)).toBeLessThanOrEqual(1);
  });

  it('keeps the computer drivers on slicks mostly on the road: a good deal slower than on wets, and rarely spinning', () => {
    const laps = (tyre: 'medium' | 'wet', weather: 'dry' | 'rain'): { lap: number; spins: number; done: number } => {
      const race = makeRace('SIL', { laps: 2, weather }, true);
      // No pit lane to leave the tyres for: this is about the tyres. (The track is shared by every race on the circuit: it is given back.)
      const pit = race.track.pit;
      (race.track as { pit: unknown }).pit = null;
      try {
        for (const c of race.cars) c.tyre = c.startTyre = c.pitTyre = tyre;
        let spins = 0;
        race.onEvent = (e) => {
          if (e.type === 'spin' && e.cause === 'wet') spins++;
        };
        run(race, 220);
        const mean = race.cars.map((c) => (c.lapTimes.length ? c.lapTimes.reduce((a, b) => a + b, 0) / c.lapTimes.length : 0)).filter((t) => t > 0).sort((a, b) => a - b);
        return { lap: mean[Math.floor(mean.length / 2)]!, spins: spins / race.cars.reduce((a, c) => a + c.lapTimes.length + 0.5, 0), done: race.cars.filter((c) => c.finished).length };
      } finally {
        (race.track as { pit: unknown }).pit = pit;
      }
    };
    const dry = laps('medium', 'dry');
    const wets = laps('wet', 'rain');
    const slicks = laps('medium', 'rain');
    expect(slicks.lap).toBeGreaterThan(wets.lap * 1.2);
    expect(slicks.lap).toBeGreaterThan(dry.lap * 1.25);
    expect(wets.lap).toBeLessThan(dry.lap * 1.15);
    expect(slicks.spins).toBeLessThan(0.5);
    expect(wets.spins).toBe(0);
    expect(slicks.done).toBeGreaterThanOrEqual(20);
  });
});

describe('a shower in the middle of a race', () => {
  const rainy = (shower: number | null, laps: number, weather: 'dry' | 'rain' = 'dry') => {
    const e = event('SIL');
    const settings = { ...DEFAULT_RACE, laps, weather, time: 'day' as const };
    return createRace(buildCircuit(e), settings, { night: false, weather, shower }, 7, { attract: true, spills: false });
  };

  it('begins dry, darkens the sky, rains and soaks the road: the grip goes with it, and the wings stay closed', () => {
    const race = rainy(0.15, 3);
    const events: string[] = [];
    race.onEvent = (e) => {
      if (e.type === 'weather') events.push(e.stage);
    };
    expect(race.wetness).toBe(0);
    expect(race.rain).toBe(0);
    expect(race.isWet).toBe(false);
    const dryGrip = race.surface.roadGrip;
    let last = 0;
    let rising = true;
    run(race, 130, () => {
      if (race.wetness < last) rising = false;
      last = race.wetness;
    });
    expect(events).toEqual(['warning', 'rain']);
    expect(rising).toBe(true);
    expect(race.wetness).toBe(1);
    expect(race.rain).toBe(1);
    expect(race.isWet).toBe(true);
    expect(race.surface.roadGrip).toBeCloseTo(dryGrip * WEATHERS.rain.roadGrip, 3);
    expect(race.cars.every((c) => c.aero < 0.01)).toBe(true);
  });

  it('has the computer drivers stop for wet tyres once the road is wet, and fit them, not all in the same moment', () => {
    const race = rainy(0.12, 5);
    const stops: number[] = [];
    race.onEvent = (e) => {
      if (e.type === 'pit' && e.stage === 'enter') stops.push(race.time);
    };
    run(race, 190);
    expect(race.cars.filter((c) => c.tyre === 'wet').length).toBeGreaterThanOrEqual(18);
    expect(race.cars.filter((c) => c.pitStage !== 'none' || c.pitStops > 0).length).toBe(22);
    // Not a stop was made before the first drops fell.
    expect(Math.min(...stops)).toBeGreaterThan(5);
    expect(Math.max(...stops) - Math.min(...stops)).toBeGreaterThan(3);
    expect(race.recommendedTyre(race.cars[0]!)).toBe('wet');
  });

  it('keeps to the rules: no shower in a race set to dry or already in the rain, nor in a session', () => {
    const dry = rainy(null, 3);
    run(dry, 90);
    expect(dry.wetness).toBe(0);
    const wet = rainy(0.2, 3, 'rain');
    expect(wet.wetness).toBe(1);
    expect(wet.showerAt).toBeNull();
    const e = event('SIL');
    const settings = { ...DEFAULT_RACE, weather: 'dry' as const, time: 'day' as const };
    const session = createQualifying(buildCircuit(e), settings, { night: false, weather: 'dry', shower: 0.1 }, 7);
    run(session, 120);
    expect(session.wetness).toBe(0);
    expect(session.showerAt).toBeNull();
  });
});
