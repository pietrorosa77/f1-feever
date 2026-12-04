import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { wrapAngle } from '../src/core/math';
import { CAR_MODEL } from '../src/game/data';
import { QUALI_LENGTH, gridFromQuali, qualiPlan } from '../src/game/qualifying';
import { cleanRace, DEFAULT_RACE, createRace } from '../src/game/session';
import { buildCircuit } from '../src/game/circuit';
import { TrackPoint } from '../src/game/track';
import { conditionsFor } from '../src/game/session';
import { alone, drive, event, makeSession, run } from './helpers';

describe('the grid from a qualifying session', () => {
  it('puts the fastest lap on pole, the drivers with no time after those with one, and the quicker car first among them', () => {
    const grid = gridFromQuali([
      { car: 0, best: Infinity, pace: 5 },
      { car: 1, best: 71.2, pace: 1 },
      { car: 2, best: Infinity, pace: 9 },
      { car: 3, best: 70.1, pace: 2 },
      { car: 4, best: 71.2, pace: 4 },
    ]);
    expect(grid).toEqual([3, 4, 1, 2, 0]);
  });

  it('sends most of the computer drivers out early and the rest at the end, and some for a second timed lap', () => {
    const rng = new Rng(3);
    const plans = Array.from({ length: 400 }, () => qualiPlan(rng, QUALI_LENGTH));
    const early = plans.filter((p) => p.exitAt < QUALI_LENGTH * 0.4).length;
    const late = plans.filter((p) => p.exitAt > QUALI_LENGTH * 0.45).length;
    expect(early + late).toBe(400);
    expect(early).toBeGreaterThan(160);
    expect(late).toBeGreaterThan(120);
    expect(Math.max(...plans.map((p) => p.exitAt))).toBeLessThan(QUALI_LENGTH * 0.75);
    expect(plans.filter((p) => p.flyLaps === 2).length).toBeGreaterThan(0);
    expect(plans.filter((p) => p.flyLaps === 2).every((p) => p.exitAt < QUALI_LENGTH * 0.22)).toBe(true);
  });

  it('knows the choice to skip it, and falls back to the full session for anything else', () => {
    expect(DEFAULT_RACE.qualifying).toBe('full');
    expect(cleanRace({ qualifying: 'skip' }).qualifying).toBe('skip');
    expect(cleanRace({ qualifying: 'maybe' }).qualifying).toBe('full');
    expect(cleanRace(undefined).qualifying).toBe('full');
  });
});

describe('a qualifying session', () => {
  it('starts with every car in its box in the pit lane, the clock at five minutes, and nobody timed', () => {
    const race = makeSession('MNZ');
    expect(race.kind).toBe('qualifying');
    expect(race.phase).toBe('running');
    expect(race.timeLeft).toBe(300);
    expect(race.cars.every((c) => c.pitStage === 'garage' && c.speed === 0)).toBe(true);
    expect(race.cars.every((c) => c.quali && c.quali.best === Infinity && c.quali.runs === 0)).toBe(true);
    expect(race.traffic()).toEqual({ onTrack: 0, inPits: 22 });
    expect(race.nextToExit()).toBeNull();
    // In the bays behind the lane: one for each driver, side by side in front of the team's garage, nose to the road.
    const pit = race.track.pit!;
    const along = new TrackPoint();
    for (const c of race.cars) {
      const side = c.loc.lateral * pit.side;
      expect(side, c.name).toBeGreaterThan(c.loc.hw + pit.bayOffset - 6);
      expect(Number.isFinite(c.progress)).toBe(true);
      race.track.pointAt(c.loc.s, along);
      expect(Math.abs(wrapAngle(c.angle - along.angle - pit.side * (Math.PI / 2))), c.name).toBeLessThan(0.05);
    }
    // No two of the 22 cars touch.
    for (let i = 0; i < race.cars.length; i++) {
      for (let j = i + 1; j < race.cars.length; j++) {
        const a = race.cars[i]!;
        const b = race.cars[j]!;
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.name} and ${b.name}`).toBeGreaterThanOrEqual(CAR_MODEL.width);
      }
    }
    const mates = race.cars.filter((c) => c.entry.team === race.humans[0]!.car.entry.team);
    expect(mates).toHaveLength(2);
    // A bay each, side by side: a little further apart than they are wide, and more on the inside of a bend.
    const apart = Math.hypot(mates[0]!.x - mates[1]!.x, mates[0]!.y - mates[1]!.y);
    expect(apart).toBeGreaterThan(pit.bayWidth * 0.8);
    expect(apart).toBeLessThan(pit.bayWidth * 1.2);
  });

  it('lets the computer drivers out in turn, times their laps, and ends with a grid made from them', () => {
    const race = makeSession('MNZ');
    let flag = 0;
    race.onEvent = (e) => {
      if (e.type === 'flag') flag++;
    };
    run(race, 480);
    expect(race.phase).toBe('over');
    expect(flag).toBe(1);
    expect(race.chequered).toBe(true);
    const me = race.humans[0]!.car;
    const timed = race.cars.filter((c) => c !== me && Number.isFinite(c.quali!.best));
    // Nearly every computer driver has set a lap, and in the time a lap takes.
    expect(timed.length).toBeGreaterThanOrEqual(20);
    for (const c of timed) {
      expect(c.quali!.best).toBeGreaterThan(35);
      expect(c.quali!.best).toBeLessThan(110);
    }
    const results = race.qualifyingResults();
    expect(results).toHaveLength(22);
    // The player never left the box: last.
    expect(results.at(-1)!.car).toBe(me.index);
    expect(results.at(-1)!.best).toBe(Infinity);
    for (let i = 1; i < results.length; i++) {
      if (Number.isFinite(results[i]!.best)) expect(results[i]!.best).toBeGreaterThanOrEqual(results[i - 1]!.best);
    }
    const grid = race.gridFromSession();
    expect([...grid].sort((a, b) => a - b)).toEqual(Array.from({ length: 22 }, (_, i) => i));
  });

  it('counts the cars on the track and in the pits, and tells how soon the next one is at the pit exit', () => {
    const race = makeSession('MNZ');
    run(race, 70);
    const traffic = race.traffic();
    expect(traffic.onTrack).toBeGreaterThan(0);
    expect(traffic.onTrack + traffic.inPits).toBe(22);
    const next = race.nextToExit();
    expect(next).not.toBeNull();
    expect(next!.seconds).toBeGreaterThanOrEqual(0);
    expect(next!.seconds).toBeLessThan(80);
  });

  it('lets the player leave the box, make an out lap and a timed lap, and come back in', () => {
    const race = makeSession('MNZ');
    const me = race.humans[0]!.car;
    const stages: string[] = [];
    race.onEvent = (e) => {
      if (e.type === 'pit' && e.car === me.index) stages.push(e.stage);
    };
    expect(race.goOut(me)).toBe(true);
    expect(me.pitStage).toBe('service');
    let asked = false;
    run(race, 280, () => {
      if (me.pitStage === 'none') drive(race);
      if (!asked && me.quali!.laps >= 1 && me.pitStage === 'none') {
        asked = true;
        race.togglePit(me);
      }
    });
    expect(me.quali!.runs).toBe(1);
    expect(me.quali!.laps).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(me.quali!.best)).toBe(true);
    // The out lap is not timed: the lap that was is about a lap of the circuit.
    expect(me.quali!.best).toBeGreaterThan(35);
    expect(me.quali!.best).toBeLessThan(120);
    expect(stages.slice(0, 3)).toEqual(['stop', 'go', 'leave']);
    // After the timed lap it goes into the pit lane, and parks in its box.
    expect(stages).toContain('enter');
    expect(me.pitStage).toBe('garage');
    const grid = race.qualifyingResults();
    expect(grid.findIndex((r) => r.car === me.index)).toBeLessThan(22);
    expect(Number.isFinite(grid.find((r) => r.car === me.index)!.best)).toBe(true);
  });

  it('ends the session at once when the player asks for it, with every car given its lap', () => {
    const race = makeSession('MNZ');
    const started = Date.now();
    race.skip();
    expect(race.phase).toBe('over');
    expect(Date.now() - started).toBeLessThan(15000);
    const timed = race.cars.filter((c) => Number.isFinite(c.quali!.best));
    expect(timed.length).toBeGreaterThanOrEqual(20);
  });

  it('keeps a person who has gone out away from the computer cars that are not in their way: only they can be hit', () => {
    const race = makeSession('MNZ');
    const me = race.humans[0]!.car;
    let aiHits = 0;
    race.onEvent = (e) => {
      if (e.type === 'impact' && !e.wall && race.cars[e.car] !== me) aiHits++;
    };
    run(race, 200);
    // The computer drivers are on laps of their own: they may meet the player, but never each other.
    expect(aiHits).toBe(0);
  });

  it('sets the grid of the race from the session', () => {
    const race = makeSession('MNZ');
    run(race, 420);
    const grid = race.gridFromSession();
    const e = event('MNZ');
    const settings = { ...DEFAULT_RACE, laps: 3, weather: 'dry' as const, time: 'day' as const };
    const next = createRace(buildCircuit(e, settings.width), settings, conditionsFor(e, settings, 7), 7, { grid, spills: false });
    next.cars.forEach((c) => expect(c.gridPos).toBe(grid.indexOf(c.index) + 1));
    alone(next);
  });
});
