import { wrapAngle } from '../src/core/math';
import { CIRCUITS } from '../src/game/calendar';
import { buildCircuit } from '../src/game/circuit';
import { maxTurnRate } from '../src/game/car';
import { SIM_DT } from '../src/game/data';
import { cornerSpeedLimit } from '../src/game/planning';
import type { Race } from '../src/game/race';
import { DEFAULT_RACE, conditionsFor, createQualifying, createRace, type RaceSettings } from '../src/game/session';
import { TrackPoint } from '../src/game/track';

export const event = (code: string) => CIRCUITS.find((e) => e.code === code)!;

/** A race on a circuit; by default one lap, in the dry and by day, with no oil left on the road. */
export function makeRace(code: string, over: Partial<RaceSettings> = {}, attract = false, seed = 7, spills = false): Race {
  const e = event(code);
  const settings: RaceSettings = { ...DEFAULT_RACE, laps: 1, weather: 'dry', time: 'day', ...over };
  return createRace(buildCircuit(e, settings.width), settings, conditionsFor(e, settings, seed), seed, { attract, spills });
}

/** A qualifying session on a circuit, with the player in the car of the default driver. */
export function makeSession(code: string, over: Partial<RaceSettings> = {}, seed = 7, length?: number): Race {
  const e = event(code);
  const settings: RaceSettings = { ...DEFAULT_RACE, laps: 3, weather: 'dry', time: 'day', ...over };
  return createQualifying(buildCircuit(e, settings.width), settings, conditionsFor(e, settings, seed), seed, { length });
}

/** A careful keyboard driver: steers at a point on the road ahead, and brakes for what the corners ahead allow. */
export function drive(race: Race, caution = 0.8): void {
  const human = race.humans[0]!;
  const car = human.car;
  const spec = car.spec;
  const pt = new TrackPoint();
  race.track.pointAt(car.loc.s + Math.min(260, Math.max(80, 60 + car.speed * 0.25)), pt);
  const lat = -Math.sign(pt.kappa) * Math.min(1, Math.abs(pt.kappa) * 260) * pt.hw * 0.35;
  const err = wrapAngle(Math.atan2(pt.y + pt.ny * lat - car.y, pt.x + pt.nx * lat - car.x) - car.angle);
  human.keys.stick = Math.max(-1, Math.min(1, err * 2.2 - car.w * 0.18));
  const vf = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
  const target = cornerSpeedLimit(race.track, car.loc.seg, car.loc.s, spec.gripClosed * 0.93 * race.surface.roadGrip * caution, spec.brake * 0.7 * race.surface.roadGrip, spec.topSpeed, 52, maxTurnRate(spec) * caution);
  human.keys.up = vf < target;
  human.keys.down = vf > target + 18;
}

/** Steps the race for this many seconds (or until it is over), calling `each` before every step. */
export function run(race: Race, seconds: number, each?: () => void): void {
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps && race.phase !== 'over'; i++) {
    each?.();
    race.step(SIM_DT);
  }
}

/** Clears the road for the player: every computer driver stays in the garage, out of the way. */
export function alone(race: Race): void {
  for (const c of race.cars) {
    if (c.human) continue;
    c.pitStage = 'garage';
    c.vx = 0;
    c.vy = 0;
  }
}
