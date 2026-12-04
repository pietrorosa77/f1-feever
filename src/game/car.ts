import { clamp } from '../core/math';
import { CAR_MODEL, TYRES, type Setup, type TyreId, type Weather } from './data';
import type { Entry } from './roster';
import { TrackLocation } from './track';
import { TUNING } from './tuning';

/**
 * A car as the physics sees it: Turbo Mayhem's open-wheeler, a little better or worse at the things its team's rating says, and a
 * little changed by the pit wall's setup. `spec` is what the car is worth right now (worn tyres and damage take from it every step);
 * `base` is what it was worth when it left the garage.
 */
export interface CarSpec {
  modelId: 'formula';
  length: number;
  width: number;
  radius: number;
  /** Half distance between the two capsule end centres. */
  half: number;
  mass: number;
  inertia: number;
  topSpeed: number;
  accel: number;
  brake: number;
  grip: number;
  steer: number;
  maxHp: number;
  offroadFactor: number;
}

/** Fastest a car can swing round (rad/s) once it is moving: its steering rating limited by TUNING.yawCap. */
export function maxTurnRate(spec: CarSpec): number {
  return spec.steer * TUNING.yawCap;
}

/** A rating of 3 to 5 as a multiplier around 1: 4 is the car as Turbo Mayhem makes it. */
const rate = (r: number, step: number): number => 1 + step * (r - 4);

export function buildSpec(entry: Entry, setup: Setup): CarSpec {
  const m = CAR_MODEL;
  const [speed, accel, grip, tough] = entry.team.ratings;
  const wing = setup.wing - 1;
  const spring = setup.spring - 1;
  const radius = m.width / 2 + 1;
  return {
    modelId: 'formula',
    length: m.length,
    width: m.width,
    radius,
    half: Math.max(0, (m.length - radius * 2) / 2),
    mass: m.mass,
    inertia: (m.mass * (m.length * m.length + m.width * m.width)) / 12,
    // Less wing is faster in a straight line and slides in the corners; more wing is the other way round.
    topSpeed: m.topSpeed * TUNING.speed * rate(speed, 0.018) * (1 - 0.034 * wing),
    accel: m.accel * rate(accel, 0.02) * (1 - 0.02 * wing),
    brake: m.brake * (1 + 0.012 * wing),
    grip: m.grip * TUNING.grip * rate(grip, 0.024) * (1 + 0.05 * wing) * (1 + 0.022 * spring),
    steer: m.steer * (1 + 0.012 * wing),
    maxHp: m.hp * rate(tough, 0.06),
    // Soft springs ride the kerbs and the grass better; stiff ones are sharper on the road and worse off it.
    offroadFactor: m.offroad * (1 + 0.2 * spring),
  };
}

export interface CarInput {
  throttle: number;
  brake: number;
  steer: number;
}

export interface Surface {
  roadGrip: number;
  offroadGrip: number;
  offroadDrag: number;
}

export interface AIProfile {
  skill: number;
  aggression: number;
  laneBias: number;
  speedMul: number;
}

export interface CarSetup {
  /** The place of the car in the list of cars (the grid slot of its driver). */
  index: number;
  entry: Entry;
  setup: Setup;
  human: boolean;
  ai: AIProfile;
}

const YAW_RESPONSE = 14;
const SLIP_PEAK = 0.15;
const REVERSE_ACCEL = 330;
const REVERSE_MAX = 190;
const MAX_SPEED = 1500;
/** A car never falls below this share of its armour: it is damaged, not destroyed. */
const MIN_HEALTH = 0.04;

/** Where a car is in the pit lane. */
export type PitStage = 'none' | 'in' | 'service' | 'out';

export class Car {
  readonly index: number;
  readonly entry: Entry;
  readonly name: string;
  readonly fullName: string;
  readonly color: string;
  readonly number: number;
  readonly human: boolean;
  readonly ai: AIProfile;
  readonly base: CarSpec;
  spec: CarSpec;

  x = 0;
  y = 0;
  angle = 0;
  vx = 0;
  vy = 0;
  w = 0;
  px = 0;
  py = 0;
  pa = 0;

  input: CarInput = { throttle: 0, brake: 0, steer: 0 };

  /** What the car is running on, and how worn those tyres are (0 new, 1 gone) and how much grass is stuck to them (0 clean, 1 muddy). */
  setup: Setup;
  tyre: TyreId;
  wear = 0;
  dirt = 0;
  hp: number;
  /** How much of the slipstream of the car ahead the car is in, from 0 to 1. */
  draft = 0;
  /** Seconds the car has been sliding sideways: the rear light flares and the wheels squeal. */
  slide = 0;
  /** Seconds left of the flash after a knock. */
  flash = 0;

  pitStage: PitStage = 'none';
  /** The player (or the team) has asked for a stop: it happens at the next pit entry. */
  pitWant = false;
  pitStops = 0;
  /** Seconds of service left, and how long the whole stop takes (the HUD counts it down). */
  pitTime = 0;
  pitTotal = 0;
  /** The tyres that will be fitted at the stop. */
  pitTyre: TyreId;
  /** Where along the pit lane the car is (the distance from the start line) and how much faster than the limit it was let in. */
  pitU = 0;
  pitFromLateral = 0;
  pitBlend = 0;
  pitBox = 0;
  pitSide = 0;

  loc = new TrackLocation();
  seg = 0;
  lap = -1;
  maxLap = -1;
  lastS = 0;
  progress = 0;
  lapStart = 0;
  lapTimes: number[] = [];
  bestLap = Infinity;
  finished = false;
  finishTime = 0;
  finishPos = 0;
  position = 0;
  gridPos = 0;
  /** Set once the human's car crosses the line so the computer takes over. */
  autopilot = false;
  lastHitBy = -1;
  /** Seconds a freshly respawned car phases through traffic. */
  invuln = 0;

  speed = 0;
  slip = 0;
  skid = 0;
  offroad = false;
  steerVis = 0;
  /** Seconds the brakes have been on, for the brake light. */
  braking = 0;

  constructor(setup: CarSetup) {
    this.index = setup.index;
    this.entry = setup.entry;
    this.name = setup.entry.driver.surname;
    this.fullName = setup.entry.driver.name;
    this.color = setup.entry.team.livery.primary;
    this.number = setup.entry.driver.number;
    this.human = setup.human;
    this.ai = setup.ai;
    this.setup = { ...setup.setup };
    this.tyre = setup.setup.tyre;
    this.pitTyre = setup.setup.tyre;
    this.base = buildSpec(setup.entry, setup.setup);
    this.spec = { ...this.base };
    this.hp = this.base.maxHp;
  }

  get radius(): number {
    return this.spec.radius;
  }

  /** How much of its armour the car has left, from 0 to 1. */
  get health(): number {
    return clamp(this.hp / this.base.maxHp, 0, 1);
  }

  /** Takes some armour off the car: it never goes below a sliver, so a knocked car limps on instead of being wrecked. */
  hurt(amount: number): void {
    if (amount <= 0) return;
    this.hp = Math.max(this.base.maxHp * MIN_HEALTH, this.hp - amount);
    this.flash = 0.25;
  }

  /** What the tyres, the damage and the weather leave of the car's grip, speed and acceleration (called every step before the car moves). */
  refreshSpec(weather: Weather): void {
    const t = TYRES[this.tyre];
    const damage = 1 - this.health;
    const grip = t[weather === 'rain' ? 'rain' : 'dry'] * (1 - 0.27 * this.wear * this.wear) * (1 - 0.16 * this.dirt) * (1 - 0.14 * damage);
    this.spec.grip = this.base.grip * grip;
    this.spec.topSpeed = this.base.topSpeed * (1 - 0.2 * damage ** 1.3) * (1 - 0.03 * this.wear);
    this.spec.accel = this.base.accel * (1 - 0.24 * damage);
    this.spec.brake = this.base.brake * (1 - 0.06 * this.wear) * (1 - 0.08 * damage);
    this.spec.steer = this.base.steer * (1 - 0.05 * damage);
  }

  /** Fits new tyres (of the chosen kind) and mends the car. */
  service(tyre: TyreId): void {
    this.tyre = tyre;
    this.wear = 0;
    this.dirt = 0;
    this.hp = this.base.maxHp;
  }

  place(x: number, y: number, angle: number): void {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.px = x;
    this.py = y;
    this.pa = angle;
    this.vx = 0;
    this.vy = 0;
    this.w = 0;
  }

  /** Front (sign = 1) or rear (sign = -1) capsule end centre. */
  endX(sign: number): number {
    return this.x + Math.cos(this.angle) * this.spec.half * sign;
  }

  endY(sign: number): number {
    return this.y + Math.sin(this.angle) * this.spec.half * sign;
  }

  /** Advance the car's own dynamics by dt. Collisions are resolved separately. */
  integrate(dt: number, surf: Surface): void {
    this.px = this.x;
    this.py = this.y;
    this.pa = this.angle;

    const spec = this.spec;
    const onRoad = this.loc.dist <= this.loc.hw + 3;
    this.offroad = !onRoad;
    const surfGrip = onRoad ? surf.roadGrip : surf.offroadGrip;
    const extraDrag = onRoad ? 0 : surf.offroadDrag * spec.offroadFactor;

    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);

    const throttle = this.input.brake > 0 ? 0 : this.input.throttle;
    const brake = this.input.brake;
    const steer = this.input.steer;

    let c = Math.cos(this.angle);
    let s = Math.sin(this.angle);
    let vf = this.vx * c + this.vy * s;
    const vAbs = Math.abs(vf);

    // Braking uses up some of the tyres' grip and so leaves less for turning (here a little; the sideways force below loses 30%).
    const braking = brake > 0 && vf > 15 ? brake : 0;
    const gripLimit = spec.grip * surfGrip * 0.92 * (1 - TUNING.brakeYaw * braking);
    const wMax = Math.min(maxTurnRate(spec), Math.max((vAbs * spec.steer) / TUNING.turnRadius, TUNING.minTurnRate), gripLimit / Math.max(vAbs, 90));
    const wDes = steer * wMax * clamp(vAbs / 45, 0, 1) * (vf < 0 ? -1 : 1);
    const response = YAW_RESPONSE * (0.55 + 0.45 * surfGrip);
    this.w += (wDes - this.w) * Math.min(1, response * dt);
    this.angle += this.w * dt;
    this.steerVis += (steer - this.steerVis) * Math.min(1, 12 * dt);

    c = Math.cos(this.angle);
    s = Math.sin(this.angle);
    vf = this.vx * c + this.vy * s;
    let vr = -this.vx * s + this.vy * c;

    // The slipstream of the car ahead lets a car go a little faster and pull away a little harder.
    const vmax = spec.topSpeed * (1 + 0.07 * this.draft);
    let a = 0;
    if (throttle > 0) {
      a = vf < -5 ? spec.brake * 0.8 * throttle : spec.accel * (1 + 0.16 * this.draft) * throttle * clamp(1 - vf / vmax, -0.6, 1);
    }
    let brakeEffect = 0;
    if (brake > 0) {
      if (vf > 15) {
        vf = Math.max(0, vf - spec.brake * brake * (0.55 + 0.45 * surfGrip) * dt);
        brakeEffect = brake;
      } else if (vf > -REVERSE_MAX) {
        a -= REVERSE_ACCEL * brake;
      }
    }
    if (throttle <= 0 && brake <= 0) {
      const decel = Math.min(Math.abs(vf), (60 + 0.25 * Math.abs(vf)) * dt);
      vf -= Math.sign(vf) * decel;
    }
    a -= extraDrag * vf;
    vf += a * dt;

    const aMax = spec.grip * surfGrip * (1 - 0.3 * brakeEffect);
    const vlong = Math.max(Math.abs(vf), 60);
    const beta = Math.atan2(vr, vlong);
    const overSlip = clamp((Math.abs(beta) - 1.2 * SLIP_PEAK) / SLIP_PEAK, 0, 1);
    vr += -aMax * (1 - 0.06 * overSlip) * Math.tanh(beta / SLIP_PEAK) * dt;
    if (Math.abs(vf) < 30) vr *= Math.exp(-6 * dt);

    this.slip = beta;
    this.skid = Math.abs(vf) > 110 ? clamp((Math.abs(beta) - 0.1) / 0.18, 0, 1) : 0;
    if (brakeEffect > 0.85 && Math.abs(vf) > 220) this.skid = Math.max(this.skid, 0.6);
    this.slide = this.skid > 0.25 ? this.slide + dt : Math.max(0, this.slide - dt * 2);
    this.braking = brake > 0.2 && vf > 30 ? this.braking + dt : 0;

    this.vx = vf * c - vr * s;
    this.vy = vf * s + vr * c;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > MAX_SPEED) {
      this.vx *= MAX_SPEED / sp;
      this.vy *= MAX_SPEED / sp;
    }
    this.speed = Math.min(sp, MAX_SPEED);

    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}
