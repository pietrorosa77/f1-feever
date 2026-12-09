import { clamp } from '../core/math';
import { AERO, CAR_INERTIA, CAR_MODEL, COMPOUND, DRAFT, ENGINE_POOL, ERS, FUEL, LOOSE, PACE, TYRES, TYRE_TEMP, tempGrip, type Setup, type TyreId } from './data';
import type { QualiState } from './qualifying';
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
  /** The grip the car has with its wings closed (the corner mode): what a corner can count on, however the wings are right now. */
  gripClosed: number;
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

export function buildSpec(entry: Entry, setup: Setup, engineWear = 0): CarSpec {
  const m = CAR_MODEL;
  const [speed, accel, grip4, tough] = entry.team.ratings;
  const wing = setup.wing - 1;
  const spring = setup.spring - 1;
  const radius = m.width / 2 + 1;
  const grip = m.grip * TUNING.grip * rate(grip4, 0.024) * (1 + 0.05 * wing) * (1 + 0.022 * spring);
  return {
    modelId: 'formula',
    length: m.length,
    width: m.width,
    radius,
    half: Math.max(0, (m.length - radius * 2) / 2),
    mass: m.mass,
    inertia: CAR_INERTIA,
    // Less wing is faster in a straight line and slides in the corners; more wing is the other way round.
    topSpeed: m.topSpeed * TUNING.speed * rate(speed, 0.018) * (1 - 0.034 * wing) * (1 - ENGINE_POOL.speedLoss * engineWear),
    accel: m.accel * rate(accel, 0.02) * (1 - 0.02 * wing) * (1 - ENGINE_POOL.accelLoss * engineWear),
    brake: m.brake * (1 + 0.012 * wing),
    grip,
    gripClosed: grip,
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
  /** The player (or the team) wants the battery deployed for more power. */
  boost: boolean;
}

export interface Surface {
  roadGrip: number;
  offroadGrip: number;
  offroadDrag: number;
  /** How wet the road is, from 0 (dry) to 1 (soaked): it cools the tyres, and a slick slides on it. */
  wet: number;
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
  engineWear?: number;
  human: boolean;
  ai: AIProfile;
}

const YAW_RESPONSE = 14;
const SLIP_PEAK = 0.15;
const REVERSE_ACCEL = 330 * PACE;
const REVERSE_MAX = 190 * PACE;
const MAX_SPEED = 1500 * PACE;
/** A car never falls below this share of its armour: it is damaged, not destroyed. */
const MIN_HEALTH = 0.04;

/**
 * Where a car is in the pit lane: `garage` is parked in its bay, waiting (a qualifying session), `park` is backing into it, the rest
 * are a stop: `in` the lane, `service` (in the box of a race, or in the bay when the tyres of a session are fitted), and `out`.
 */
export type PitStage = 'none' | 'garage' | 'park' | 'in' | 'service' | 'out';

/** Why a car cannot go on. */
export type OutReason = 'wheel' | 'steering' | 'fuel' | 'engine';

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
  private readonly ignoreOffroadDrag: boolean;

  x = 0;
  y = 0;
  angle = 0;
  vx = 0;
  vy = 0;
  w = 0;
  px = 0;
  py = 0;
  pa = 0;

  input: CarInput = { throttle: 0, brake: 0, steer: 0, boost: false };

  /** What the car is running on, and how worn those tyres are (0 new, 1 gone) and how much grass is stuck to them (0 clean, 1 muddy). */
  setup: Setup;
  tyre: TyreId;
  /** The tyres the car left the garage on (the computer drivers plan their first stop by them). */
  startTyre: TyreId;
  wear = 0;
  dirt = 0;
  /** How warm the tyres are (see `TYRE_TEMP`) and the share of their grip that is left by it. */
  temp: number = TYRE_TEMP.grid;
  tempGrip = 1;
  /** How loose the rear is, from 0 to 1: a slick on a wet road (see `LOOSE`). */
  loose = 0;
  /** The rear has just let go on a wet road, and the race has not told anybody yet. */
  lostRear = false;
  hp: number;
  /** How much of the slipstream of the car ahead the car is in, from 0 to 1. */
  draft = 0;
  /** The fuel in the tank, in laps (see `FUEL`), and the load its weight is counted against: what the race needs, or a session's load. */
  fuel = 0;
  fuelRef = 1;
  /** Why the car cannot go on (null while it can). */
  out: OutReason | null = null;
  /** Where the engine stopped racing, before the car coasts to a stop. */
  retiredProgress = 0;
  outTime = 0;
  gone = false;
  /** The wheel torn off (0 front left, 1 front right, 2 rear left, 3 rear right), or -1 when none was. */
  lostWheel = -1;
  /** Seconds the car has been sliding sideways: the rear light flares and the wheels squeal. */
  slide = 0;
  /** Seconds left of the flash after a knock. */
  flash = 0;

  /** Seconds left that the car is spinning out of control (oil, debris), which way, how fast, and for how long it cannot be spun again. */
  spin = 0;
  spinDir: 1 | -1 = 1;
  spinRate = 9;
  slick = 0;

  /** The wings: 0 is closed (Z mode, grip), 1 is open (X mode, low drag). */
  aero = 0;
  /** Battery charge, current electrical deployment, and Overtake Mode eligibility for this lap. */
  ers = 1;
  boost = 0;
  overtake = false;
  /** Seconds added to the time of the race for a rule broken, and the time of the finish without them. */
  penalty = 0;
  /** What a qualifying session knows of the car (null in a race). */
  quali: QualiState | null = null;

  pitStage: PitStage = 'none';
  /** The player (or the team) has asked for a stop: it happens at the next pit entry. */
  pitWant = false;
  pitStops = 0;
  /** Seconds of service left, and how long the whole stop takes (the HUD counts it down). */
  pitTime = 0;
  pitTotal = 0;
  /** The tyres that will be fitted at the stop, and whether the player has picked them (otherwise the ones that suit what is left are). */
  pitTyre: TyreId;
  pitTyreChosen = false;
  /** The car crossed the line for the last time in the pit lane: it finishes when it leaves it. */
  finishPending = false;
  /** Where along the pit lane the car is (the distance from the start line) and how much faster than the limit it was let in. */
  pitU = 0;
  pitFromLateral = 0;
  pitBlend = 0;
  pitBox = 0;
  pitSide = 0;
  /** In a session: where along the lane the car's bay is, and how far along the way between the bay and the lane the car is (-1 in the lane). */
  pitBay = 0;
  pitG = -1;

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
    this.ignoreOffroadDrag = this.human && this.fullName.trim().toLowerCase() === 'pietro rosa';
    this.ai = setup.ai;
    this.setup = { ...setup.setup };
    this.tyre = setup.setup.tyre;
    this.startTyre = setup.setup.tyre;
    this.pitTyre = setup.setup.tyre;
    this.base = buildSpec(setup.entry, setup.setup, setup.engineWear);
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

  /** Takes some armour off the car: it never goes below a sliver, so a knock that is not a bad one leaves a car that limps on. */
  hurt(amount: number): void {
    if (amount <= 0) return;
    this.hp = Math.max(this.base.maxHp * MIN_HEALTH, this.hp - amount);
    this.flash = 0.25;
  }

  /**
   * The car cannot go on and rolls to a stop. A wheel torn off sends it spinning one way or the other (`dir`).
   */
  breakDown(reason: OutReason, dir: 1 | -1 = 1, wheel = -1): void {
    if (this.out) return;
    this.out = reason;
    this.retiredProgress = this.progress;
    this.outTime = 0;
    this.lostWheel = reason === 'wheel' ? wheel : -1;
    this.pitWant = false;
    this.boost = 0;
    this.overtake = false;
    this.input = { throttle: 0, brake: 0, steer: 0, boost: false };
    if (reason === 'wheel' || reason === 'steering') this.hp = this.base.maxHp * MIN_HEALTH;
    if (reason === 'wheel') this.startSpin(dir, 1.3, 7);
    this.flash = 0.4;
  }

  /**
   * What the tyres, their temperature, the damage, the wet road, the wings and the fuel on board leave of the car's grip, speed and
   * acceleration (called every step before the car moves). `wet` is how wet the road is, from 0 to 1.
   */
  refreshSpec(wet: number): void {
    const t = TYRES[this.tyre];
    const damage = 1 - this.health;
    // A heavy car is slower, brakes worse and pulls away worse, and quickens as the fuel burns off (see `FUEL`).
    const heavy = FUEL.weight * Math.min(1.4, Math.max(0, this.fuel / this.fuelRef));
    // A slick on a wet road is loose: it has little grip and the rear goes (see `integrate`). A wet tyre is not.
    const loose = this.tyre === 'wet' ? 0 : wet;
    this.loose = loose;
    this.tempGrip = tempGrip(this.temp, wet);
    const tyre = t.dry + (t.rain - t.dry) * wet;
    const grip = tyre * this.tempGrip * (1 - 0.27 * this.wear * this.wear) * (1 - 0.16 * this.dirt) * (1 - 0.14 * damage) * (1 - 0.3 * heavy);
    // Against what the right tyre has in this weather (a dry set on a dry road, a wet set in the rain), the brakes and the traction
    // keep this much: a soft set stops later than a hard one, and a wet set on a dry road, or a slick in the rain, hardly bites.
    const fit = tyre / (1 + (TYRES.wet.rain - 1) * wet);
    const bite = (share: number): number => 1 + share * (fit - 1);
    // Open wings (X mode) are quick in a straight line and give less grip, and less to brake with.
    const open = this.aero;
    this.spec.gripClosed = this.base.grip * grip;
    this.spec.grip = this.spec.gripClosed * (1 - AERO.xGrip * open);
    this.spec.topSpeed = this.base.topSpeed * (1 - 0.2 * damage ** 1.3) * (1 - 0.03 * this.wear) * (1 + AERO.xTop * open) * (1 - LOOSE.top * loose) * (1 - 0.25 * heavy);
    // Cold tyres, and slicks on a wet road, pull away and stop worse.
    this.spec.accel = this.base.accel * (1 - 0.24 * damage) * (0.7 + 0.3 * this.tempGrip) * (1 - (1 - LOOSE.accel) * loose) * bite(COMPOUND.accel) * (1 - 1.4 * heavy);
    this.spec.brake = this.base.brake * (1 - 0.06 * this.wear) * (1 - 0.08 * damage) * (1 - AERO.xBrake * open) * (0.55 + 0.45 * this.tempGrip) * (1 - (1 - LOOSE.brake) * loose) * bite(COMPOUND.brake) * (1 - 0.9 * heavy);
    this.spec.steer = this.base.steer * (1 - 0.05 * damage);
  }

  /** Sends the car spinning out of control (on oil, or over a piece of a car), clockwise or not. */
  startSpin(dir: 1 | -1, time: number, rate: number): void {
    this.spin = time;
    this.spinDir = dir;
    this.spinRate = rate;
    this.w = dir * rate * 0.66;
  }

  /** Fits new tyres (of the chosen kind, at this temperature), mends the car and charges its battery. */
  service(tyre: TyreId, temp: number): void {
    this.tyre = tyre;
    this.wear = 0;
    this.dirt = 0;
    this.temp = temp;
    this.hp = this.base.maxHp;
    this.ers = 1;
    this.pitTyreChosen = false;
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
    const loose = this.loose;
    const onRoad = this.loc.dist <= this.loc.hw + 3;
    this.offroad = !onRoad;
    const surfGrip = onRoad ? surf.roadGrip : surf.offroadGrip;
    const extraDrag = onRoad || this.ignoreOffroadDrag ? 0 : surf.offroadDrag * spec.offroadFactor;

    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.slick = Math.max(0, this.slick - dt);
    if (this.spin > 0) this.spin = Math.max(0, this.spin - dt);
    const spinning = this.spin > 0;

    // Out of control (on oil, say) the pedals and the wheel do nothing.
    const throttle = spinning || this.input.brake > 0 ? 0 : this.input.throttle;
    const brake = spinning ? 0 : this.input.brake;
    const steer = spinning ? 0 : this.input.steer;

    let c = Math.cos(this.angle);
    let s = Math.sin(this.angle);
    let vf = this.vx * c + this.vy * s;
    const vAbs = Math.abs(vf);

    let wDes: number;
    if (spinning) {
      wDes = this.spinDir * this.spinRate * Math.min(1, this.spin / 0.35);
    } else {
      // Braking uses up some of the tyres' grip and so leaves less for turning (here a little; the sideways force below loses 30%).
      // On a wet road a slick can be turned further than it can hold: it is not kept to what the grip allows, and slides.
      const braking = brake > 0 && vf > 15 * PACE ? brake : 0;
      const gripLimit = spec.grip * surfGrip * 0.92 * (1 + LOOSE.yaw * loose) * (1 - TUNING.brakeYaw * braking);
      const wMax = Math.min(maxTurnRate(spec), Math.max((vAbs * spec.steer) / TUNING.turnRadius, TUNING.minTurnRate), gripLimit / Math.max(vAbs, 90 * PACE));
      wDes = steer * wMax * clamp(vAbs / (45 * PACE), 0, 1) * (vf < 0 ? -1 : 1);
    }
    const response = YAW_RESPONSE * (0.55 + 0.45 * surfGrip);
    this.w += (wDes - this.w) * Math.min(1, response * dt);
    this.angle += this.w * dt;
    this.steerVis += (steer - this.steerVis) * Math.min(1, 12 * dt);

    c = Math.cos(this.angle);
    s = Math.sin(this.angle);
    vf = this.vx * c + this.vy * s;
    let vr = -this.vx * s + this.vy * c;

    // The slipstream of the car ahead lets a car go faster and pull away harder, and the battery deployed (more of it in Overtake
    // mode) does the same.
    const push = this.boost;
    const vmax = spec.topSpeed * (1 + DRAFT.top * this.draft) * (1 + (this.overtake ? ERS.overtakeTop : ERS.top) * push);
    let a = 0;
    if (throttle > 0) {
      a = vf < -5 * PACE ? spec.brake * 0.8 * throttle : spec.accel * (1 + DRAFT.accel * this.draft) * (1 + (this.overtake ? ERS.overtakeAccel : ERS.accel) * push) * throttle * clamp(1 - vf / vmax, -0.6, 1);
    }
    let brakeEffect = 0;
    if (brake > 0) {
      if (vf > 15 * PACE) {
        vf = Math.max(0, vf - spec.brake * brake * (0.55 + 0.45 * surfGrip) * dt);
        brakeEffect = brake;
      } else if (vf > -REVERSE_MAX) {
        a -= REVERSE_ACCEL * brake;
      }
    }
    if (throttle <= 0 && brake <= 0) {
      // A car that cannot go on rolls to a stop a good deal quicker than one that is only coasting.
      const decel = Math.min(Math.abs(vf), (60 * PACE + 0.25 * Math.abs(vf)) * (this.out ? 2.4 : 1) * dt);
      vf -= Math.sign(vf) * decel;
    }
    a -= extraDrag * vf;
    vf += a * dt;
    if (spinning) vf *= Math.exp(-1.2 * dt);

    let aMax = spec.grip * surfGrip * (spinning ? 0.4 : 1) * (1 - 0.3 * brakeEffect);
    // On a wet road, pulling away uses up the grip a corner needs (the friction circle): a slick that gets on the throttle in a bend slides.
    if (loose > 0 && throttle > 0) {
      const drive = clamp(Math.abs(a) / Math.max(1, spec.grip * surfGrip), 0, 0.95);
      aMax *= 1 - loose * LOOSE.power * (1 - Math.sqrt(1 - drive * drive));
    }
    const vlong = Math.max(Math.abs(vf), 60 * PACE);
    const beta = Math.atan2(vr, vlong);
    // Once a tyre slides past its peak it holds less, and a slick on a wet road much less: the slide runs away.
    const overSlip = clamp((Math.abs(beta) - 1.2 * SLIP_PEAK) / SLIP_PEAK, 0, 1);
    const sideForce = aMax * Math.tanh(beta / SLIP_PEAK);
    vr += -sideForce * (1 - (0.06 + LOOSE.snap * loose) * overSlip) * dt;
    if (Math.abs(vf) < 30 * PACE) vr *= Math.exp(-6 * dt);

    // The rear lets go: the car swings round, whatever the driver does, and has a moment to get itself back before it can go again. A
    // person loses the car completely; a computer driver catches it, and is only thrown about for a moment.
    if (loose > 0.25 && !spinning && this.slick <= 0 && vlong > 100 * PACE && Math.abs(beta) > (LOOSE.spin / (0.5 + 0.5 * loose)) * (this.human ? 1 : LOOSE.skill)) {
      const dir: 1 | -1 = (Math.abs(this.w) > 0.2 ? Math.sign(this.w) : -Math.sign(beta)) > 0 ? 1 : -1;
      this.startSpin(dir, LOOSE.time * (this.human ? 1 : 0.6), LOOSE.rate * (this.human ? 1 : 0.8));
      this.slick = LOOSE.immune;
      this.lostRear = true;
    }

    this.slip = beta;
    this.skid = Math.abs(vf) > 110 * PACE ? clamp((Math.abs(beta) - 0.1) / 0.18, 0, 1) : 0;
    if (brakeEffect > 0.85 && Math.abs(vf) > 220 * PACE) this.skid = Math.max(this.skid, 0.6);
    this.slide = this.skid > 0.25 ? this.slide + dt : Math.max(0, this.slide - dt * 2);
    this.braking = brake > 0.2 && vf > 30 * PACE ? this.braking + dt : 0;

    this.warm(dt, surf.wet, Math.abs(vf) / this.base.topSpeed, (Math.abs(sideForce) / this.base.grip), beta, brakeEffect, throttle);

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

  /**
   * The temperature of the tyres: what the car asks of them heats them (the sideways force of a corner, the slide, the brakes, pulling
   * away, and just rolling, more the faster it goes), and the air cools them, the more the faster the car goes, and a wet road more.
   * `fast` is the speed as a share of the top speed and `side` the sideways force as a share of the grip of a new set.
   */
  private warm(dt: number, wet: number, fast: number, side: number, beta: number, braking: number, throttle: number): void {
    const T = TYRE_TEMP;
    const sf = clamp(fast, 0, 1.2);
    const slide = clamp((Math.abs(beta) - 0.05) / 0.2, 0, 1);
    // The heat of a corner goes with the square of the force: a hard corner heats a tyre far more than a gentle one.
    const lateral = Math.min(1.2, side);
    const heat =
      T.heatLat * lateral * lateral * (0.25 + 0.75 * sf) +
      T.heatSlide * slide * (0.3 + 0.7 * sf) +
      T.heatBrake * braking * sf +
      T.heatDrive * throttle * (1 - Math.min(1, sf)) +
      T.heatRoll * sf * sf;
    const cool = T.coolBase + T.coolAir * sf + T.coolWet * wet;
    this.temp = clamp(this.temp + (heat - cool * (this.temp - T.ambient)) * dt, 0, T.max);
  }
}
