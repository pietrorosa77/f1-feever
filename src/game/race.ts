import { clamp, lerp, moveToward, wrapAngle } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import { AIDriver } from './ai';
import { Car, maxTurnRate, type CarSetup, type OutReason, type Surface } from './car';
import {
  AERO,
  BREAK,
  CAR_MODEL,
  DIFFICULTIES,
  DRAFT,
  ERS,
  FUEL,
  PACE,
  SHOWER,
  SIM_DT,
  STOP_PENALTY,
  THEMES,
  TYRES,
  TYRE_ORDER,
  TYRE_TEMP,
  WEATHERS,
  WET_MELTDOWN,
  plannedStop,
  tyreForDistance,
  type Difficulty,
  type TyreId,
  type Weather,
} from './data';
import { HazardField, type HazardKind } from './hazards';
import { collideCars, collideWalls, makeContact } from './physics';
import { cornerSpeedLimit } from './planning';
import { QUALI_GRACE, QUALI_LENGTH, gridFromQuali, newQualiState, qualiPlan } from './qualifying';
import { Track, TrackLocation, TrackPoint, bayStation } from './track';
import { TUNING } from './tuning';

export type RacePhase = 'countdown' | 'running' | 'over';
/** A Grand Prix, or the qualifying session that sets its grid. */
export type RaceKind = 'race' | 'qualifying';

export type RaceEvent =
  /** `n` of the five start lights are lit. */
  | { type: 'light'; n: number }
  | { type: 'go' }
  | { type: 'impact'; x: number; y: number; car: number; strength: number; wall: boolean }
  | { type: 'lap'; car: number; lap: number; time: number; best: boolean; fastest: boolean }
  | { type: 'finish'; car: number; position: number }
  | { type: 'overtake'; car: number }
  | { type: 'respawn'; car: number; x: number; y: number }
  | { type: 'pit'; car: number; stage: 'enter' | 'stop' | 'go' | 'leave' }
  /** A car went over oil, or a piece of a car, and spun; or lost the rear of a slick on a wet road. */
  | { type: 'spin'; car: number; cause: HazardKind | 'wet'; x: number; y: number }
  /** A car finished a race without the stop it had to make: its time is given these seconds more. */
  | { type: 'penalty'; car: number; seconds: number }
  /** The chequered flag falls on a qualifying session: whoever has started a timed lap may finish it. */
  | { type: 'flag' }
  /** A car cannot go on and is out of the race or qualifying session. */
  | { type: 'out'; car: number; reason: OutReason; x: number; y: number }
  /** The sky is darkening over a dry race (`warning`), and then the rain starts (`rain`). */
  | { type: 'weather'; stage: 'warning' | 'rain' };

export interface HumanKeys {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /** The electrical boost button is down. */
  boost: boolean;
  /** Analog steering from a game pad stick (-1 full left, 1 full right), or null to steer with the left and right keys. */
  stick: number | null;
}

export function emptyKeys(): HumanKeys {
  return { up: false, down: false, left: false, right: false, boost: false, stick: null };
}

/** One person at the controls of a car. */
export interface HumanDriver {
  readonly car: Car;
  /** What the player is pressing right now. Whoever owns the input device writes it every frame. */
  readonly keys: HumanKeys;
  /** Where the steering wheel is, from -1 (full left) to 1: it eases towards what the keys ask for. */
  steer: number;
  /** Seconds left that the driving aid is visibly braking for this player (drives the HUD indicator). */
  assisting: number;
}

export interface EngineFailurePlan {
  /** The car's roster index, not its starting position. */
  car: number;
  /** The fraction of the race this driver completes before the engine fails. */
  at: number;
}

interface DetectionCrossing {
  car: Car;
  lap: number;
  time: number;
  eligible: boolean;
}

export interface RaceConfig {
  track: Track;
  laps: number;
  setups: CarSetup[];
  /** Car indices from pole position to the back of the grid. */
  grid: number[];
  seed: number;
  difficulty: Difficulty;
  weather: Weather;
  /** The share of the distance of the race (from 0 to 1) at which a shower begins, in a race that starts dry; or null for none. */
  shower?: number | null;
  engineFailure?: EngineFailurePlan | null;
  /** Driving aid for the human: brake automatically before a corner that would be taken too fast. */
  assist?: boolean;
  /** `qualifying`: a timed session that starts with every car in its box in the pit lane, instead of a race from the grid. */
  kind?: RaceKind;
  /** How long a qualifying session lasts, in seconds. */
  sessionLength?: number;
  /** Whether oil is left on the road now and then in a race (on unless this says otherwise). */
  spills?: boolean;
}

export interface RaceResultEntry {
  car: number;
  name: string;
  fullName: string;
  team: string;
  color: string;
  position: number;
  grid: number;
  finished: boolean;
  /** Why the car did not finish, if it could not go on. */
  out: OutReason | null;
  /** The time of the race, with any penalty added. */
  time: number;
  /** Seconds that were added to the time for a rule broken (the stop that was not made). */
  penalty: number;
  bestLap: number;
  fastestLap: boolean;
  lapsDone: number;
  stops: number;
  /** How much of its armour the car has left. */
  health: number;
}

/** One line of the result of a qualifying session. */
export interface QualiResultEntry {
  car: number;
  name: string;
  fullName: string;
  team: string;
  color: string;
  position: number;
  /** The best lap, or Infinity for a driver who made none. */
  best: number;
  laps: number;
  /** Why the car could not go on in the session (no fuel left, or a crash), or null. */
  out: OutReason | null;
}

/** The five lights of a start, the seconds they come on at, and how long they stay on before they go out. */
export const LIGHT_TIMES = [1, 1.8, 2.6, 3.4, 4.2] as const;
const HOLD_MIN = 0.7;
const HOLD_MAX = 1.6;
const FINISH_GRACE = 9;
const MAX_RACE_TIME = 1500;
/**
 * The speed limit in the pit lane (80 km/h on the HUD), and how hard a car brakes for it and for its box, and how hard it pulls away.
 * The lane is slower than the road by more than it was: a car that did not slow down would go through it in a moment.
 */
const PIT_PACE = 1.5;
export const PIT_LIMIT = 190 * PIT_PACE;
const PIT_BRAKE = 640 * PIT_PACE;
const PIT_ACCEL = 520 * PIT_PACE;
const PIT_RAMP = 480;
const PIT_APPROACH = 150;
/** How far behind another car in the lane a car keeps: the lane has no room to pass in, so cars follow one another, a car and a little more apart. */
const PIT_FOLLOW = CAR_MODEL.length + 40;
/** The turn out of a bay into the lane (the radius of the quarter of a circle), and how fast a car goes through it, backwards or forwards. */
const BAY_TURN = 70;
const BAY_SPEED = 120 * PIT_PACE;
/** How long a stop takes: the wheels, and the repairs. */
const PIT_SERVICE = 2.4;
const PIT_REPAIR = 2.6;
const CAR_RESTITUTION_SPEED = 70 * PACE;
/** What a car's impact has to be to knock pieces off it. */
const DEBRIS_CAR_HIT = 250 * PACE;
const DEBRIS_WALL_HIT = 300 * PACE;
/** The tyres of a qualifying session wear as if it were this many laps long: they are only needed for a few. */
const QUALI_WEAR_LAPS = 50;
/** Whether a race has a stop that has to be made: only a race of more than a lap or two. */
const MANDATORY_STOP_FROM = 2;

const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

export class Race {
  readonly track: Track;
  readonly laps: number;
  readonly cars: Car[] = [];
  readonly surface: Surface;
  /** The weather the race began in: wet or dry (see `wetness` for what it is now). */
  readonly weather: Weather;
  /** How wet the road is, from 0 (dry) to 1 (soaked), and how hard it is raining: both are 1 all through a race that starts in the rain, and rise from 0 in one that gets a shower. */
  wetness = 0;
  rain = 0;
  /** The share of the race at which a shower is due (null for none), and the time of the race at which it began (-1 until it has). */
  readonly showerAt: number | null;
  private rainFrom = -1;
  private warned = false;
  private readonly roadGrip: number;
  private readonly offroadGrip: number;
  readonly difficulty: Difficulty;
  readonly aiSpeed: number;
  readonly catchUp: number;
  readonly rng: Rng;
  /** Whether the human's driving aid is on. It can be switched during a race. */
  assist: boolean;
  order: Car[] = [];
  phase: RacePhase = 'countdown';
  /** Seconds since the start of the countdown (the lights go out when it reaches `goAt`). */
  clock = 0;
  readonly goAt: number;
  /** How many of the five start lights are lit. */
  lights = 0;
  time = 0;
  readonly humans: HumanDriver[] = [];
  onEvent: ((e: RaceEvent) => void) | null = null;
  finishedCount = 0;

  /** A race, or the qualifying session before it; and how long a session lasts. */
  readonly kind: RaceKind;
  readonly sessionLength: number;
  /** The oil and the pieces of cars that lie on the road. */
  readonly hazards: HazardField;
  /** The distance the tyres are counted over: a set lasts a share of it. */
  readonly distance: number;
  /** Whether a car has to stop for tyres at least once, on pain of a penalty. */
  readonly mandatoryStop: boolean;
  /** The laps of fuel (see `FUEL`) that the race needs at an ordinary pace, or that a car carries in a session. */
  readonly fuelNeed: number;
  /** Distance along the centreline where the Overtake Mode gap is measured. */
  readonly detectionS: number;
  /** The chequered flag has fallen on a qualifying session. */
  chequered = false;

  private readonly humanAt: (HumanDriver | undefined)[] = [];
  private readonly drivers: AIDriver[] = [];
  private finishGrace = 0;
  /** The player skipped to the results: the rest of the race is run on by `advance`, until this time of the race at the most. */
  skipping = false;
  private skipUntil = 0;
  private readonly contact = makeContact();
  private readonly tmpLoc = new TrackLocation();
  private readonly tmpPt = new TrackPoint();
  private readonly pose = new TrackPoint();
  private readonly pose2 = new TrackPoint();
  private fastest = Infinity;
  private pitCheck = 0;
  private readonly seed: number;
  private readonly engineFailure: { car: Car; at: number } | null;
  /** Last forward crossing at the ERS detection point, by roster index. */
  private readonly detections: (DetectionCrossing | undefined)[] = [];
  private readonly crossings: DetectionCrossing[] = [];

  constructor(cfg: RaceConfig) {
    this.track = cfg.track;
    this.detectionS = cfg.track.length * ERS.detection;
    this.kind = cfg.kind ?? 'race';
    this.sessionLength = cfg.sessionLength ?? QUALI_LENGTH;
    this.seed = cfg.seed;
    this.laps = this.kind === 'qualifying' ? 99 : cfg.laps;
    this.distance = (this.kind === 'qualifying' ? QUALI_WEAR_LAPS : this.laps) * cfg.track.length;
    this.mandatoryStop = this.kind === 'race' && this.laps >= MANDATORY_STOP_FROM && !!cfg.track.pit;
    this.fuelNeed = this.kind === 'qualifying' ? FUEL.session.laps : (this.laps + FUEL.start) * FUEL.perLap;
    this.difficulty = cfg.difficulty;
    this.weather = cfg.weather;
    const diff = DIFFICULTIES[cfg.difficulty];
    this.aiSpeed = diff.aiSpeed;
    this.catchUp = diff.catchUp;
    this.rng = new Rng(hashInts(cfg.seed, 0xace));
    this.goAt = LIGHT_TIMES[LIGHT_TIMES.length - 1]! + lerp(HOLD_MIN, HOLD_MAX, new Rng(hashInts(cfg.seed, 0x11a7)).next());
    this.assist = cfg.assist ?? false;
    this.hazards = new HazardField(cfg.seed, this.kind === 'race' && (cfg.spills ?? true), cfg.track);
    const theme = THEMES[cfg.track.theme];
    this.roadGrip = theme.roadGrip;
    this.offroadGrip = theme.offroadGrip;
    this.wetness = this.rain = cfg.weather === 'rain' ? 1 : 0;
    // Only a race that starts dry gets a shower, and a qualifying session never does.
    this.showerAt = this.kind === 'race' && cfg.weather === 'dry' ? (cfg.shower ?? null) : null;
    this.surface = { roadGrip: 1, offroadGrip: 1, offroadDrag: theme.offroadDrag, wet: this.wetness };
    this.updateSurface();

    const setups = [...cfg.setups].sort((a, b) => a.index - b.index);
    for (const setup of setups) {
      const car = new Car(setup);
      this.cars.push(car);
      if (setup.human) {
        const human: HumanDriver = { car, keys: emptyKeys(), steer: 0, assisting: 0 };
        this.humans.push(human);
        this.humanAt[car.index] = human;
      }
    }

    const fault = this.kind === 'race' ? cfg.engineFailure : null;
    if (fault) {
      const car = this.cars[fault.car];
      if (!car || !(fault.at > 0 && fault.at < 1)) throw new Error('Invalid engine failure plan.');
      this.engineFailure = { car, at: fault.at };
    } else {
      this.engineFailure = null;
    }

    cfg.grid.forEach((carIndex, slotIndex) => {
      const car = this.cars[carIndex]!;
      car.gridPos = slotIndex + 1;
      if (this.kind === 'qualifying') return;
      const slot = cfg.track.gridSlot(slotIndex);
      car.place(slot.x, slot.y, slot.angle);
      cfg.track.locate(car.x, car.y, -1, car.loc);
      car.seg = car.loc.seg;
      car.lastS = car.loc.s;
      car.progress = -cfg.track.length + car.loc.s;
      car.refreshSpec(this.wetness);
    });
    for (const car of this.cars) this.drivers[car.index] = new AIDriver(car, this);
    this.loadFuel(cfg.seed);
    if (this.kind === 'qualifying') this.openSession();
    this.sortOrder();
  }

  /**
   * The tank of every car: a person's is what the setup picked, a share of what the race needs; a computer driver takes a little more
   * than it needs, the less the better the driver. In a session every car goes out with the same light load (a session is run light).
   */
  private loadFuel(seed: number): void {
    const rng = new Rng(hashInts(seed, 0xf0e1));
    for (const car of this.cars) {
      if (this.kind === 'qualifying') {
        car.fuelRef = FUEL.session.ref;
        car.fuel = FUEL.session.laps;
        continue;
      }
      car.fuelRef = this.fuelNeed;
      const margin = lerp(FUEL.margin.most, FUEL.margin.least, car.ai.skill) + rng.range(-0.015, 0.015);
      car.fuel = car.human ? this.fuelNeed * (FUEL.levels[car.setup.fuel] ?? 1) : (this.laps + FUEL.start) * FUEL.aiLap * (1 + margin);
      car.refreshSpec(this.wetness);
    }
  }

  /** What the road gives a car now: the grip of the theme, and less of it the wetter the road is. */
  private updateSurface(): void {
    const wet = WEATHERS.rain;
    this.surface.roadGrip = this.roadGrip * lerp(1, wet.roadGrip, this.wetness);
    this.surface.offroadGrip = this.offroadGrip * lerp(1, wet.offroadGrip, this.wetness);
    this.surface.wet = this.wetness;
  }

  /**
   * A shower, when one is due: the sky darkens as the leader nears the share of the race it was due at, then the rain builds up, the
   * road is soaked a little after, and it does not stop. (The wetness only ever goes up.)
   */
  private updateWeather(): void {
    if (this.showerAt === null || this.phase !== 'running') return;
    if (this.rainFrom < 0) {
      const lead = this.order[0];
      const share = lead ? lead.progress / (this.laps * this.track.length) : 0;
      if (!this.warned && share >= this.showerAt - SHOWER.warn) {
        this.warned = true;
        this.emit({ type: 'weather', stage: 'warning' });
      }
      if (share < this.showerAt) return;
      this.rainFrom = this.time;
      this.emit({ type: 'weather', stage: 'rain' });
    }
    const since = this.time - this.rainFrom;
    this.rain = Math.max(this.rain, smooth(since / SHOWER.build));
    this.wetness = Math.max(this.wetness, smooth((since - 4) / SHOWER.soak));
    this.updateSurface();
  }

  /** Whether the road is wet enough to be called wet: the wings stay closed, and the computer drivers want wet tyres. */
  get isWet(): boolean {
    return this.wetness >= SHOWER.wet;
  }

  emit(e: RaceEvent): void {
    if (this.onEvent) this.onEvent(e);
  }

  /** The person driving `car`, or undefined for a computer driver. */
  humanOf(car: Car): HumanDriver | undefined {
    return this.humanAt[car.index];
  }

  /** The human whose position on the track is closest to `progress` (the computer drivers adapt to them), or null. */
  nearestHuman(progress: number): Car | null {
    let best: Car | null = null;
    let bestGap = Infinity;
    for (const { car } of this.humans) {
      const gap = Math.abs(car.progress - progress);
      if (gap < bestGap) {
        bestGap = gap;
        best = car;
      }
    }
    return best;
  }

  /** Skips to the results at once: the rest of the race (or of the session) is run on in one go (see `skipAhead` for the game's way). */
  skip(): void {
    this.finishQuickly();
  }

  /**
   * Skips to the results without a stop in the picture: the rest of the race (or of the session) is run on a little each frame, by
   * `advance`, and a player still at the wheel is handed to the computer.
   */
  skipAhead(): void {
    if (this.phase === 'over' || this.skipping) return;
    if (this.phase === 'countdown') {
      this.phase = 'running';
      this.lights = 0;
    }
    for (const h of this.humans) h.car.autopilot = true;
    this.skipping = true;
    this.skipUntil = this.time + this.skipLength();
  }

  /** How far a skipped race has got, from 0 to 1: the car that has the farthest to go to the flag (a session: the share of its time). */
  get skipShare(): number {
    if (this.kind === 'qualifying') return clamp(this.time / (this.sessionLength + QUALI_GRACE), 0, 1);
    const distance = this.laps * this.track.length;
    let least = 1;
    for (const car of this.cars) if (!car.finished && car.out === null) least = Math.min(least, car.progress / distance);
    return clamp(least, 0, 1);
  }

  /** How long the rest of the race can take at the most. */
  private skipLength(): number {
    return this.kind === 'qualifying' ? this.sessionLength + QUALI_GRACE + 30 : MAX_RACE_TIME;
  }

  /**
   * Runs a race that was skipped on (see `skipAhead`) for up to `ms` milliseconds of the computer's time. Returns true once it is over:
   * every car has got to the line (or is out), so that the result is the real one.
   */
  advance(ms: number): boolean {
    if (this.isOver()) return true;
    if (!this.skipping) return false;
    const start = performance.now();
    while (!this.isOver() && performance.now() - start < ms) {
      if ((this.kind === 'race' && this.cars.every((c) => c.finished || c.out !== null)) || this.time >= this.skipUntil) {
        this.phase = 'over';
        break;
      }
      this.step(SIM_DT);
    }
    if (this.isOver()) this.sortOrder();
    return this.isOver();
  }

  /** Whether every human has finished or retired. */
  get humansDone(): boolean {
    return this.humans.length > 0 && this.humans.every((h) => h.car.finished || h.car.out !== null);
  }

  step(dt: number = SIM_DT): void {
    if (this.phase === 'countdown') {
      this.stepCountdown(dt);
      return;
    }
    if (this.phase === 'over') return;

    this.time += dt;
    this.updateWeather();
    this.readInputs(dt);
    for (const car of this.cars) {
      if (car.gone) continue;
      this.updateSystems(car, dt);
      this.updateFuel(car, dt);
      car.refreshSpec(this.wetness);
      if (car.pitStage === 'garage') this.stepGarage(car);
      else if (car.pitStage !== 'none') this.stepPit(car, dt);
      else {
        car.integrate(dt, this.surface);
        // A slick on a wet road has lost its rear: the people watching are told.
        if (car.lostRear) {
          car.lostRear = false;
          this.emit({ type: 'spin', car: car.index, cause: 'wet', x: car.x, y: car.y });
        }
      }
    }
    this.collide(dt);
    this.updateTracking(dt);
    this.updateEngineFailure();
    this.updateDraft(dt);
    this.updateTyres(dt);
    this.updateWrecks(dt);
    this.hazards.update(this, dt);
    if (this.kind === 'qualifying') this.updateSession();
    else this.updatePits(dt);
    this.sortOrder();
    this.checkEnd(dt);
  }

  /**
   * Runs what is left of the race (or the session) at once, without anybody watching (the game does it a little at a time: see
   * `skipAhead` and `advance`). Every car gets to the line, so that the result is the real one, and a player still at the wheel is
   * handed to the computer.
   */
  finishQuickly(maxSeconds = this.skipLength()): void {
    if (this.isOver()) return;
    if (this.phase === 'countdown') {
      this.phase = 'running';
      this.lights = 0;
    }
    for (const h of this.humans) h.car.autopilot = true;
    const steps = Math.round(maxSeconds / SIM_DT);
    for (let i = 0; i < steps && !this.isOver(); i++) {
      if (this.kind === 'race' && this.cars.every((c) => c.finished || c.out !== null)) break;
      this.step(SIM_DT);
    }
    this.phase = 'over';
    this.sortOrder();
  }

  /** `phase` is changed by the steps, which the compiler cannot see from a loop that runs them. */
  private isOver(): boolean {
    return this.phase === 'over';
  }

  private stepCountdown(dt: number): void {
    this.clock += dt;
    for (let n = this.lights; n < LIGHT_TIMES.length; n++) {
      if (this.clock >= LIGHT_TIMES[n]!) {
        this.lights = n + 1;
        this.emit({ type: 'light', n: this.lights });
      }
    }
    for (const car of this.cars) {
      car.px = car.x;
      car.py = car.y;
      car.pa = car.angle;
    }
    if (this.clock >= this.goAt) {
      this.lights = 0;
      this.phase = 'running';
      this.emit({ type: 'go' });
    }
  }

  /* ------------------------------------------------------------------ driving */

  private readInputs(dt: number): void {
    for (const car of this.cars) {
      if (car.pitStage !== 'none' || car.out !== null) {
        car.input.throttle = 0;
        car.input.brake = 0;
        car.input.steer = 0;
        car.input.boost = false;
        continue;
      }
      const human = this.humanAt[car.index];
      if (human && !car.autopilot) this.readHuman(human, dt);
      else this.drivers[car.index]!.update(dt);
    }
  }

  private readHuman(human: HumanDriver, dt: number): void {
    const { car, keys: k } = human;
    const target = k.stick ?? (k.right ? 1 : 0) - (k.left ? 1 : 0);
    const turningFurther = target !== 0 && (human.steer === 0 || Math.sign(target) === Math.sign(human.steer));
    const rate = target === 0 ? TUNING.steerReturn : turningFurther ? TUNING.steerRise : TUNING.steerReverse;
    human.steer = moveToward(human.steer, target, rate * dt);
    // A curve rather than a straight line: a quick tap nudges the car, only a held key reaches full lock.
    car.input.steer = Math.sign(human.steer) * Math.pow(Math.abs(human.steer), TUNING.steerExpo);
    car.input.throttle = k.up ? 1 : 0;
    car.input.brake = k.down ? 1 : 0;
    car.input.boost = k.boost;
    human.assisting = Math.max(0, human.assisting - SIM_DT);
    if (this.assist && !k.down) this.autoBrake(human);
  }

  /** Brakes for a player when the car is clearly too fast for the corner ahead, like a driving aid in a racing game. */
  private autoBrake(human: HumanDriver): void {
    const car = human.car;
    const spec = car.spec;
    // The wings will be closed in the corner: that is the grip to plan with.
    const grip = spec.gripClosed * this.surface.roadGrip;
    const limit = cornerSpeedLimit(
      this.track,
      car.loc.seg,
      car.loc.s,
      grip * 0.92,
      spec.brake * TUNING.assistBrake * this.surface.roadGrip,
      Infinity,
      56,
      maxTurnRate(spec) * TUNING.assistYaw,
    );
    const vf = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
    const over = vf - limit * (1 + TUNING.assistMargin);
    if (over <= 0) return;
    car.input.throttle = 0;
    car.input.brake = clamp(over / (45 * PACE) + 0.25, 0.25, 1);
    human.assisting = 0.25;
  }

  private collide(dt: number): void {
    const cars = this.cars;
    const session = this.kind === 'qualifying';
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i]!;
        const b = cars[j]!;
        // A freshly respawned (flashing) car phases through traffic instead of ramming it, the cars in the pit lane keep to themselves, and a wreck that the marshals have taken away is not there.
        if (a.invuln > 0 || b.invuln > 0 || a.pitStage !== 'none' || b.pitStage !== 'none' || a.gone || b.gone) continue;
        // In a session the computer drivers leave each other alone: each is on a lap of its own, and only a person can be in their way.
        if (session && !a.human && !b.human) continue;
        const speed = collideCars(a, b, this.contact);
        if (speed <= 0) continue;
        if (speed > CAR_RESTITUTION_SPEED) this.emit({ type: 'impact', x: this.contact.x, y: this.contact.y, car: a.index, strength: speed, wall: false });
        if (speed > DEBRIS_CAR_HIT) {
          this.hazards.fromImpact(this, a, this.contact.x, this.contact.y, speed);
          this.hazards.fromImpact(this, b, this.contact.x, this.contact.y, speed * 0.8);
        }
        const base = Math.max(0, speed - 110 * PACE) * (0.045 / PACE);
        if (base > 0) {
          a.hurt(base * clamp(b.spec.mass / a.spec.mass, 0.5, 2));
          b.hurt(base * clamp(a.spec.mass / b.spec.mass, 0.5, 2));
          a.lastHitBy = b.index;
          b.lastHitBy = a.index;
        }
        this.knock(a, speed, BREAK.car, this.contact.x, this.contact.y);
        this.knock(b, speed, BREAK.car, this.contact.x, this.contact.y);
      }
    }

    const scrape = Math.exp(-TUNING.wallScrape * dt);
    for (const car of cars) {
      if (car.pitStage !== 'none' || car.gone) continue;
      const speed = collideWalls(car, this.track, this.tmpLoc, this.contact);
      if (this.contact.touched) {
        car.vx *= scrape;
        car.vy *= scrape;
      }
      if (speed > 90 * PACE) this.emit({ type: 'impact', x: this.contact.x, y: this.contact.y, car: car.index, strength: speed, wall: true });
      if (speed > DEBRIS_WALL_HIT) this.hazards.fromImpact(this, car, this.contact.x, this.contact.y, speed);
      const dmg = Math.max(0, speed - TUNING.wallDamageSpeed) * TUNING.wallDamageRate;
      if (dmg > 0) car.hurt(dmg);
      this.knock(car, speed, BREAK.wall, this.contact.x, this.contact.y);
    }
  }

  /**
   * A knock hard enough tears a wheel off a car or breaks its steering, and the car cannot go on (see `BREAK`): the harder the knock,
   * and the more hurt the car, the likelier. Where on the car it fell says which: the nose breaks the steering, the sides and the tail
   * a wheel (the one nearest the knock).
   */
  private knock(car: Car, speed: number, rule: { from: number; to: number }, x: number, y: number): void {
    if (car.out !== null || car.finished || car.invuln > 0 || car.gone) return;
    const hit = (speed - rule.from) / (rule.to - rule.from);
    if (hit <= 0) return;
    const fragile = 1 + BREAK.hurt * (1 - car.health);
    if (this.rng.next() >= Math.pow(Math.min(1, hit), 1.5) * fragile) return;
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    const along = (x - car.x) * c + (y - car.y) * s;
    const across = -(x - car.x) * s + (y - car.y) * c;
    if (Math.atan2(Math.abs(across), along) < 0.5) this.breakDown(car, 'steering');
    else this.breakDown(car, 'wheel', across >= 0 ? 1 : -1, (along >= 0 ? 0 : 2) + (across >= 0 ? 1 : 0));
  }

  /** A car that cannot go on: it is told so, the people watching are, and a wheel that was torn off lies on the road. */
  private breakDown(car: Car, reason: OutReason, dir: 1 | -1 = 1, wheel = -1): void {
    if (car.out !== null || car.finished) return;
    car.breakDown(reason, dir, wheel);
    // A lap that was being timed is not now, and the car is not on its way to the pits.
    if (car.quali) car.quali.lapStart = -1;
    if (reason === 'wheel') this.hazards.dropWheel(car);
    this.emit({ type: 'out', car: car.index, reason, x: car.x, y: car.y });
  }

  private updateEngineFailure(): void {
    const plan = this.engineFailure;
    if (!plan) return;
    const { car, at } = plan;
    if (car.pitStage === 'none' && car.out === null && !car.finished && this.done(car) >= at) {
      this.breakDown(car, 'engine');
    }
  }

  /** The fuel a car burns this step: by the distance it covers, less with the foot off the throttle and more with the battery deployed. A car with none left is out. */
  private updateFuel(car: Car, dt: number): void {
    if (car.out !== null || car.finished || car.pitStage !== 'none' || car.speed < 1) return;
    const load = FUEL.idle + (1 - FUEL.idle) * clamp(car.input.throttle, 0, 1) + FUEL.boost * car.boost;
    car.fuel -= ((car.speed * dt) / this.track.length) * load;
    if (car.fuel <= 0) {
      car.fuel = 0;
      this.breakDown(car, 'fuel');
    }
  }

  /** A car that cannot go on rolls to a stop, and the marshals take it off the road a few seconds after. */
  private updateWrecks(dt: number): void {
    for (const car of this.cars) {
      if (car.out === null || car.gone) continue;
      car.outTime += dt;
      if (car.outTime > BREAK.clear && car.speed < 40 * PACE) car.gone = true;
    }
  }

  private updateTracking(dt: number): void {
    const L = this.track.length;
    const crossings = this.crossings;
    // Race order, so cars crossing the line within the same tick keep their on-track order.
    for (const car of this.order) {
      this.track.locate(car.x, car.y, car.seg, car.loc);
      car.seg = car.loc.seg;
      const s = car.loc.s;
      const last = car.lastS;
      const ds = s - last;
      if (ds < -L / 2) {
        car.lap++;
        this.onLineCrossed(car);
      } else if (ds > L / 2) {
        car.lap--;
        car.overtake = false;
      } else if (last < this.detectionS && s >= this.detectionS) {
        this.crossDetection(car, last, s, dt);
      }
      car.lastS = s;
      car.progress = car.lap * L + s;
    }
    if (crossings.length) this.updateDetections();
  }

  private crossDetection(car: Car, last: number, s: number, dt: number): void {
    const lap = car.lap;
    if (this.kind !== 'race' || lap < 0 || lap >= this.laps - 1 || car.out !== null || car.finished || car.pitStage !== 'none' ||
        this.detections[car.index]?.lap === lap) return;
    // Cars that cross in the same tick still get the gap at the line, not their previous race order.
    const time = this.time - dt * (s - this.detectionS) / (s - last);
    this.crossings.push({ car, lap, time, eligible: false });
  }

  private updateDetections(): void {
    const prior = this.detections;
    this.crossings.sort((a, b) => a.time - b.time || a.car.position - b.car.position);
    for (const crossing of this.crossings) {
      const { car, lap, time } = crossing;
      const marker = lap * this.track.length + this.detectionS;
      crossing.eligible = prior.some((ahead) => {
        if (!ahead || ahead.car === car || ahead.lap !== lap || ahead.car.progress < marker ||
            ahead.car.finished || ahead.car.out !== null || ahead.car.pitStage !== 'none') return false;
        const gap = time - ahead.time;
        return gap >= 0 && gap <= ERS.gap;
      });
      prior[car.index] = crossing;
    }
    this.crossings.length = 0;
  }

  private onLineCrossed(car: Car): void {
    if (car.lap <= car.maxLap) return;
    car.maxLap = car.lap;
    // A car that cannot go on may roll over the line, and it does not count for anything.
    if (car.out !== null) return;
    if (this.kind === 'qualifying') {
      this.onSessionLine(car);
      return;
    }
    // Cars keep circulating after the flag; those extra laps must not affect times.
    if (car.finished) return;
    this.enableOvertake(car);
    if (car.lap >= 1) {
      const lapTime = this.time - car.lapStart;
      const best = lapTime < car.bestLap;
      if (best) car.bestLap = lapTime;
      car.lapTimes.push(lapTime);
      const fastest = lapTime < this.fastest;
      if (fastest) this.fastest = lapTime;
      this.emit({ type: 'lap', car: car.index, lap: car.lap, time: lapTime, best, fastest });
    }
    car.lapStart = this.time;
    if (car.lap >= this.laps && !car.finished) {
      // A car in the pit lane as it crosses the line for the last time finishes when it is out of it: its stop is part of its race.
      if (car.pitStage !== 'none') car.finishPending = true;
      else this.finishCar(car);
    }
  }

  private enableOvertake(car: Car): void {
    const detection = this.detections[car.index];
    car.overtake = car.lap < this.laps && detection?.lap === car.lap - 1 && detection.eligible;
    if (car.overtake) this.emit({ type: 'overtake', car: car.index });
  }

  /** A car takes the flag: its time, the penalty if it has not made the stop, and its place in the order of the finish. */
  private finishCar(car: Car): void {
    car.finishPending = false;
    car.finished = true;
    car.overtake = false;
    car.finishTime = this.time;
    // A Grand Prix needs a stop for tyres: whoever finishes without having made one has this much added to their time.
    if (this.mandatoryStop && car.pitStops === 0) {
      car.penalty = STOP_PENALTY;
      this.emit({ type: 'penalty', car: car.index, seconds: STOP_PENALTY });
    }
    car.finishPos = ++this.finishedCount;
    car.pitWant = false;
    this.emit({ type: 'finish', car: car.index, position: car.finishPos });
    if (car.human) car.autopilot = true;
  }

  /** What the wings, the battery and the boost of a car do this step, from what the driver is asking for. */
  private updateSystems(car: Car, dt: number): void {
    const inp = car.input;
    const free = car.pitStage === 'none' && car.spin <= 0 && car.out === null;
    // The wings open on a straight with the throttle down, and close for the brakes and the corners; in the wet they stay closed.
    const open = free && this.wetness < 0.3 && car.speed > AERO.minSpeed && inp.throttle >= (car.aero > 0.5 ? AERO.stayThrottle : AERO.minThrottle) && inp.brake <= 0 && Math.abs(inp.steer) <= AERO.maxSteer;
    car.aero = moveToward(car.aero, open ? 1 : 0, dt / (open ? AERO.open : AERO.close));

    // The battery: deployed on the button, with the throttle down, and charged by the brakes and by coasting.
    const canDeploy = free && inp.brake <= 0 && inp.throttle > 0 && car.ers > 0;
    if (canDeploy) {
      car.boost = moveToward(car.boost, inp.boost ? 1 : 0, dt / (inp.boost ? ERS.rise : ERS.fall));
      if (car.boost > 0) {
        const fullCost = ERS.drain * dt;
        car.boost = Math.min(car.boost, car.ers / fullCost);
        car.ers = Math.max(0, car.ers - fullCost * car.boost);
        return;
      }
    } else {
      car.boost = 0;
    }
    let rate: number;
    if (inp.brake > 0 && car.speed > 80 * PACE) {
      rate = ERS.regenBrake * inp.brake;
    } else if (inp.throttle <= 0 && inp.brake <= 0 && car.speed > 60 * PACE) {
      rate = ERS.regenCoast;
    } else {
      // Don't oscillate between tiny bursts and trickle-charging if the button stays down after the battery runs flat.
      rate = inp.boost && inp.throttle > 0 ? 0 : ERS.regenIdle;
    }
    car.ers = clamp(car.ers + rate * dt, 0, 1);
  }

  /** A car that is close behind another one, in its wake, goes faster: the slipstream. */
  private updateDraft(dt: number): void {
    const cars = this.cars;
    for (const car of cars) {
      let target = 0;
      if (car.speed > 220 * PACE && car.pitStage === 'none') {
        const c = Math.cos(car.angle);
        const s = Math.sin(car.angle);
        const len = car.spec.length;
        for (const o of cars) {
          if (o === car || o.pitStage !== 'none' || o.speed < 160 * PACE) continue;
          const dx = o.x - car.x;
          const dy = o.y - car.y;
          const ahead = dx * c + dy * s;
          if (ahead < len * DRAFT.near || ahead > len * DRAFT.far) continue;
          // The wake is as wide as a car at first, and spreads out the further behind the car in front it goes.
          const reach = car.spec.width * (DRAFT.width + DRAFT.spread * (ahead / len));
          const across = Math.abs(-dx * s + dy * c);
          if (across > reach) continue;
          const along = (ahead - len * DRAFT.near) / (len * (DRAFT.far - DRAFT.near));
          target = Math.max(target, (1 - along) * (1 - across / reach));
        }
      }
      car.draft += (target - car.draft) * Math.min(1, 4 * dt);
    }
  }

  /**
   * Tyres wear with the distance and with the corners and the sliding, and with the wrong kind for the weather (and with too much
   * heat); grass sticks to them. The wear is counted in the length of the race: a set of tyres lasts a share of a Grand Prix,
   * whatever the number of laps.
   */
  private updateTyres(dt: number): void {
    const dry = 1 - this.wetness;
    for (const car of this.cars) {
      if (car.pitStage !== 'none' || car.finished || car.out !== null) continue;
      const t = TYRES[car.tyre];
      // A wet tyre melts on a dry road: the drier it is, the faster.
      const meltdown = t.id === 'wet' ? 1 + (WET_MELTDOWN - 1) * dry : 1;
      const hot = 1 + TYRE_TEMP.hotWear * clamp((car.temp - TYRE_TEMP.high) / (0.4 * TYRE_TEMP.high), 0, 1);
      const slide = Math.min(1, Math.abs(car.slip) * 4) + (car.offroad ? 0.6 : 0);
      // A steady pace wears a set out over its share of the race; a car that slides wears it faster.
      const load = 0.75 + 1.25 * slide;
      car.wear = Math.min(1, car.wear + ((car.speed * dt) / (t.life * this.distance)) * load * meltdown * hot);
      car.dirt = clamp(car.dirt + (car.offroad ? 0.35 : -0.12) * dt, 0, 1);
    }
  }

  /* ---------------------------------------------------------------------- pits */

  /** The distance of a point of the lap from the start line, negative before it. */
  private signed(s: number): number {
    return s > this.track.length / 2 ? s - this.track.length : s;
  }

  /** The share of the distance of the race that a car has done, from 0 at the line to 1 at the flag. */
  private done(car: Car): number {
    return clamp(car.progress / (this.laps * this.track.length), 0, 1);
  }

  /** The laps of fuel (see `FUEL`) a car needs to get from where it is to the flag at an ordinary pace; none in a session, which has no flag to get to. */
  fuelToFinish(car: Car): number {
    if (this.kind === 'qualifying') return 0;
    return Math.max(0, (this.laps * this.track.length - car.progress) / this.track.length) * (car.human ? FUEL.perLap : FUEL.aiLap);
  }

  /** Whether a car will not get to the flag on the fuel it has at an ordinary pace: a computer driver lifts and coasts to save it. */
  fuelShort(car: Car): boolean {
    return this.kind === 'race' && car.out === null && !car.finished && car.fuel < this.fuelToFinish(car) * 1.01;
  }

  /** The dry tyres (or the wet ones, once the road is wet) that get a car from here to the flag with some of their life to spare. */
  recommendedTyre(car: Car): TyreId {
    if (this.isWet) return 'wet';
    return tyreForDistance(1 - this.done(car));
  }

  /** The tyres a computer driver would fit now. */
  private tyreFor(car: Car): TyreId {
    return this.recommendedTyre(car);
  }

  /** The computer drivers ask for a stop when it is the time they planned for it, or their tyres or their car are done, or the weather has changed what is fast. */
  private updatePits(dt: number): void {
    const pit = this.track.pit;
    if (!pit) return;
    this.pitCheck -= dt;
    const decide = this.pitCheck <= 0;
    if (decide) this.pitCheck = 0.5;
    for (const car of this.cars) {
      if (car.pitStage !== 'none' || car.finished || car.out !== null) continue;
      if (decide && (!car.human || car.autopilot) && !car.pitWant) {
        const done = this.done(car);
        const left = 1 - done;
        const spread = ((car.index * 37) % 11) / 100;
        // The teams do not all come in at once when it starts to rain: some read the sky sooner than others.
        const wrongTyre = (this.wetness > SHOWER.wet + spread * 2 && car.tyre !== 'wet') || (this.wetness < 0.15 && car.tyre === 'wet');
        // The first stop is planned for the tyres the car started on; later ones are for tyres that are gone, or for a car that is hurt.
        const planned = this.mandatoryStop && car.pitStops === 0 && done >= plannedStop(car.startTyre, spread);
        const worn = car.wear > 0.62 + spread && left > 0.2;
        if (planned || worn || ((car.health < 0.4 || wrongTyre) && left > 0.15)) {
          car.pitWant = true;
          car.pitTyre = this.tyreFor(car);
        }
      }
      this.tryEnterPit(car);
    }
  }

  /** A car that wants to stop turns into the pit lane at its entry. */
  private tryEnterPit(car: Car): void {
    const pit = this.track.pit;
    if (!pit || !car.pitWant || car.pitStage !== 'none') return;
    const u = this.signed(car.loc.s);
    if (u < pit.entry || u >= pit.entry + 70 * PACE || car.speed <= 20 * PACE) return;
    // Two cars of a team cannot be serviced in the same box at once: the computer driver goes round again.
    if (this.kind === 'race' && (!car.human || car.autopilot) && this.cars.some((o) => o !== car && o.pitStage !== 'none' && this.teamIndex(o) === this.teamIndex(car))) return;
    this.enterPit(car);
  }

  private enterPit(car: Car): void {
    const pit = this.track.pit!;
    car.pitStage = 'in';
    car.pitWant = false;
    // A lap that has the pit lane in it is not a timed one.
    if (car.quali) car.quali.lapStart = -1;
    car.pitU = this.signed(car.loc.s);
    car.pitFromLateral = car.loc.lateral;
    car.pitBlend = 0;
    car.pitG = -1;
    if (this.kind === 'qualifying') {
      // A car that is back stops in the lane just past its bay, and reverses into it.
      car.pitBay = this.bayAt(car);
      car.pitBox = car.pitBay + BAY_TURN;
    } else {
      car.pitBox = pit.boxes[this.teamIndex(car)]!;
    }
    car.pitSide = pit.side;
    this.emit({ type: 'pit', car: car.index, stage: 'enter' });
  }

  private teamIndex(car: Car): number {
    return Math.floor(car.entry.slot / 2);
  }

  /** Where along the lane the bay of a car is: the two cars of a team have a bay each, side by side in front of their garage. */
  private bayAt(car: Car): number {
    const second = car.entry.team.drivers[1] === car.entry.driver ? 1 : -1;
    return bayStation(this.track.pit!, this.teamIndex(car), second);
  }

  /** The pose of a car at distance `u` from the line with this much lateral offset: its place, and the way the road runs there. */
  private place(u: number, lateral: number, out: TrackPoint): TrackPoint {
    this.track.pointAt(u, out);
    out.x += out.nx * lateral;
    out.y += out.ny * lateral;
    return out;
  }

  /** How long the way between a bay and the lane is: straight out of the bay, then a quarter of a circle into the lane. */
  private bayLength(): number {
    return this.bayStraight() + (Math.PI / 2) * BAY_TURN;
  }

  private bayStraight(): number {
    const pit = this.track.pit!;
    return Math.max(0, pit.bayOffset - pit.laneOffset - BAY_TURN);
  }

  /**
   * Where a car is, `p` units along the way from its bay to the lane, and the way it faces: out of the bay nose first, then round
   * into the direction of the lane. The pose is put in `out` (its `angle` is the car's).
   */
  private bayPose(car: Car, p: number, out: TrackPoint): TrackPoint {
    const pit = this.track.pit!;
    const straight = this.bayStraight();
    const q = clamp(p, 0, this.bayLength());
    let u = car.pitBay;
    let off = pit.bayOffset - Math.min(q, straight);
    let turned = 0;
    if (q > straight) {
      turned = (q - straight) / BAY_TURN;
      u += BAY_TURN * Math.sin(turned);
      off -= BAY_TURN * (1 - Math.cos(turned));
    }
    this.track.pointAt(u, out);
    const lateral = pit.side * (out.hw + off);
    out.x += out.nx * lateral;
    out.y += out.ny * lateral;
    out.angle += pit.side * (Math.PI / 2 - turned);
    return out;
  }

  /** How far from the centreline the car is at distance `u`: the road, then the lane, then the box, and back. */
  private pitLateral(car: Car, u: number, leaving: boolean): number {
    const pit = this.track.pit!;
    this.track.pointAt(u, this.tmpPt);
    const hw = this.tmpPt.hw;
    const lane = pit.side * (hw + pit.laneOffset);
    // A race stop is made in the working lane, in the box; in a session the car stays in the lane until it backs into its bay.
    const box = this.kind === 'qualifying' ? lane : pit.side * (hw + pit.boxOffset);
    if (!leaving) {
      const road = u < pit.entry + PIT_RAMP ? lerp(car.pitFromLateral, lane, smooth((u - pit.entry) / PIT_RAMP)) : lane;
      return lerp(road, box, smooth((u - (car.pitBox - PIT_APPROACH)) / (PIT_APPROACH * 0.8)));
    }
    const away = u > pit.exit - PIT_RAMP ? lerp(lane, pit.side * hw * 0.55, smooth((u - (pit.exit - PIT_RAMP)) / PIT_RAMP)) : lane;
    return lerp(box, away, smooth((u - car.pitBox) / PIT_APPROACH));
  }

  /**
   * How fast a car in the pit lane may go for it not to run into the car in front of it: it stops short of it, as far as it can brake,
   * and a car that is too close drops back until it has the room.
   */
  private laneCap(car: Car): number {
    let cap = Infinity;
    for (const o of this.cars) {
      if (o === car || o.pitG >= 0 || (o.pitStage !== 'in' && o.pitStage !== 'out')) continue;
      const ahead = o.pitU - car.pitU;
      if (ahead < 0 || (ahead === 0 && o.index > car.index) || ahead > PIT_FOLLOW * 4) continue;
      // On the inside of a bend the lane is shorter than the distance along the road says, so the gap is the least of the two.
      const room = Math.min(ahead, Math.hypot(o.x - car.x, o.y - car.y)) - PIT_FOLLOW;
      cap = Math.min(cap, Math.max(0, o.speed + (room >= 0 ? Math.sqrt(2 * PIT_BRAKE * 0.5 * room) : 2 * room)));
    }
    return cap;
  }

  /** A car in the pit lane is driven along the lane by the race: it brakes for the limit and for its box, is serviced, and pulls away. */
  private stepPit(car: Car, dt: number): void {
    const pit = this.track.pit!;
    const session = this.kind === 'qualifying';
    car.px = car.x;
    car.py = car.y;
    car.pa = car.angle;
    if (car.pitStage === 'park') {
      this.stepPark(car, dt);
      return;
    }
    let v = car.speed;
    if (car.pitStage === 'service') {
      car.pitTime -= dt;
      v = 0;
      if (car.pitTime <= 0) {
        car.service(car.pitTyre, this.kind === 'qualifying' ? TYRE_TEMP.garage : TYRE_TEMP.stop);
        car.pitStops++;
        car.pitStage = 'out';
        this.emit({ type: 'pit', car: car.index, stage: 'go' });
      }
    } else if (car.pitStage === 'in') {
      // Brake for the limit, and for the box, so as to stop on it.
      const toBox = Math.max(0, car.pitBox - car.pitU);
      const brakeTo = Math.sqrt(2 * PIT_BRAKE * 0.8 * toBox) + 8 * PIT_PACE;
      const want = Math.min(PIT_LIMIT, brakeTo, this.laneCap(car));
      v = v > want ? Math.max(want, v - PIT_BRAKE * 1.6 * dt) : Math.min(want, v + PIT_ACCEL * dt);
      if (toBox < 1.5 && v < 25 * PIT_PACE) {
        car.pitU = car.pitBox;
        v = 0;
        if (session) {
          // In a session the car backs into its bay and waits there until it is sent out again.
          car.pitStage = 'park';
          car.pitG = this.bayLength();
          car.pitWant = false;
        } else {
          car.pitStage = 'service';
          const damage = 1 - car.health;
          car.pitTotal = car.pitTime = PIT_SERVICE + PIT_REPAIR * damage;
        }
        this.emit({ type: 'pit', car: car.index, stage: 'stop' });
      }
    } else {
      const top = car.pitG >= 0 ? BAY_SPEED : PIT_LIMIT * 1.1;
      const cap = car.pitG >= 0 ? Infinity : this.laneCap(car);
      v = v > cap ? Math.max(cap, v - PIT_BRAKE * dt) : Math.min(top, cap, v + PIT_ACCEL * dt);
    }
    if (car.pitG >= 0) {
      // Still on the way from the bay to the lane (or in the bay, being serviced): the car follows that way, and faces along it.
      if (car.pitStage === 'out') {
        car.pitG += v * dt;
        if (car.pitG >= this.bayLength()) {
          car.pitU = car.pitBay + BAY_TURN;
          car.pitG = -1;
        }
      }
      const at = this.bayPose(car, car.pitG, this.pose);
      car.x = at.x;
      car.y = at.y;
      car.angle = at.angle;
    } else {
      if (v > 0) car.pitU += v * dt;
      const leaving = car.pitStage === 'out';
      const lateral = this.pitLateral(car, car.pitU, leaving);
      const here = this.place(car.pitU, lateral, this.pose);
      const next = this.place(car.pitU + 12, this.pitLateral(car, car.pitU + 12, leaving), this.pose2);
      const heading = Math.atan2(next.y - here.y, next.x - here.x);
      // The car turns into the lane over the first moments, not in a single step.
      car.pitBlend = Math.min(1, car.pitBlend + dt / 0.5);
      car.angle += wrapAngle(heading - car.angle) * Math.min(1, smooth(car.pitBlend) * 12 * dt + (car.pitStage === 'service' ? 1 : 0));
      car.x = here.x;
      car.y = here.y;
    }
    car.vx = Math.cos(car.angle) * v;
    car.vy = Math.sin(car.angle) * v;
    car.speed = v;
    car.w = 0;
    car.skid = 0;
    car.slip = 0;
    car.offroad = false;
    car.steerVis *= 0.9;
    car.draft = 0;
    if (car.pitStage === 'out' && car.pitU >= pit.exit) {
      car.pitStage = 'none';
      car.invuln = 1.2;
      const q = car.quali;
      // A run of a session: the out lap is not timed; the next time the car crosses the line starts a lap that is.
      if (q) {
        q.runs++;
        q.runLaps = 0;
        q.lapStart = -1;
      }
      this.emit({ type: 'pit', car: car.index, stage: 'leave' });
      if (car.finishPending) this.finishCar(car);
    }
  }

  /** In a session a car that is back reverses into its bay, the way it came out. */
  private stepPark(car: Car, dt: number): void {
    // Quick at first, then easing in as it gets there.
    const rate = BAY_SPEED * (0.3 + 0.7 * clamp(car.pitG / 50, 0, 1));
    car.pitG = Math.max(0, car.pitG - rate * dt);
    const at = this.bayPose(car, car.pitG, this.pose);
    car.x = at.x;
    car.y = at.y;
    car.angle = at.angle;
    car.vx = 0;
    car.vy = 0;
    car.speed = 0;
    car.w = 0;
    car.skid = 0;
    car.slip = 0;
    car.offroad = false;
    car.steerVis *= 0.9;
    car.draft = 0;
    if (car.pitG <= 0) {
      car.pitStage = 'garage';
      car.pitU = car.pitBay;
    }
  }

  /* ------------------------------------------------------------------- the rest */

  /**
   * The player asks for a stop at the next pit entry, or takes the call back. Returns whether a stop is now wanted. (In a session
   * a car waiting in its box is sent out instead: see `goOut`.)
   */
  togglePit(car: Car): boolean {
    if (!this.track.pit || car.finished || car.out !== null || car.pitStage !== 'none') return car.pitWant;
    car.pitWant = !car.pitWant;
    // Unless the player has picked tyres, the ones that suit what is left of the race are fitted.
    if (car.pitWant && !car.pitTyreChosen && this.kind === 'race') car.pitTyre = this.recommendedTyre(car);
    return car.pitWant;
  }

  /** Picks the tyres to fit at the next stop: the next kind of tyre in the list, or the one before. */
  chooseTyre(car: Car, dir = 1): TyreId {
    const at = TYRE_ORDER.indexOf(car.pitTyre);
    car.pitTyre = TYRE_ORDER[(at + dir + TYRE_ORDER.length) % TYRE_ORDER.length]!;
    car.pitTyreChosen = true;
    return car.pitTyre;
  }

  /** Put a car back on the road slightly behind where it was (the reset key, and a computer car that is stuck). */
  respawn(car: Car): void {
    if (car.pitStage !== 'none' || car.out !== null) return;
    const track = this.track;
    const sNew = car.loc.s - 70;
    if (sNew < 0) car.lap--;
    track.pointAt(sNew, this.tmpPt);
    car.place(this.tmpPt.x, this.tmpPt.y, this.tmpPt.angle);
    car.invuln = 2.5;
    car.lastHitBy = -1;
    car.spin = 0;
    car.overtake = false;
    this.detections[car.index] = undefined;
    track.locate(car.x, car.y, -1, car.loc);
    car.seg = car.loc.seg;
    car.lastS = car.loc.s;
    car.progress = car.lap * track.length + car.loc.s;
    // A lap that was cut short by a reset is not a timed one.
    if (car.quali) car.quali.lapStart = -1;
    this.emit({ type: 'respawn', car: car.index, x: car.x, y: car.y });
  }

  /**
   * The race in order: finished cars first, by their time with any penalty (for an equal time, the one that crossed the line first),
   * then the cars still racing, by how far they have got, then the cars that are out, by how far they got. In a session, by the best lap.
   */
  private sortOrder(): void {
    const order = this.order.length ? this.order : (this.order = [...this.cars]);
    if (this.kind === 'qualifying') {
      order.sort((a, b) => {
        const ta = a.quali!.best;
        const tb = b.quali!.best;
        if (ta !== tb) return ta < tb ? -1 : 1;
        return b.progress - a.progress;
      });
    } else {
      order.sort((a, b) => {
        if (a.finished && b.finished) return a.finishTime + a.penalty - (b.finishTime + b.penalty) || a.finishPos - b.finishPos;
        if (a.finished) return -1;
        if (b.finished) return 1;
        if ((a.out !== null) !== (b.out !== null)) return a.out !== null ? 1 : -1;
        return b.progress - a.progress;
      });
    }
    for (let i = 0; i < order.length; i++) order[i]!.position = i + 1;
  }

  /**
   * Ends once every human has finished and the rest of the field has had a moment to follow (or the players skip). A race the
   * person is out of goes on until the others are done (or the player skips to the results).
   */
  private checkEnd(dt: number): void {
    if (this.kind === 'qualifying') {
      this.checkSessionEnd(dt);
      return;
    }
    const allDone = this.cars.every((c) => c.finished || c.out !== null);
    if (this.humans.length) {
      if (this.humansDone && this.humans.some((h) => h.car.finished)) {
        // A player who was given a penalty is classified behind the cars that finish within it: they are given the time to.
        const owed = Math.max(0, ...this.humans.map((h) => h.car.penalty));
        this.finishGrace += dt;
        if (allDone || this.finishGrace > FINISH_GRACE + owed) this.phase = 'over';
      } else if (allDone) {
        this.phase = 'over';
      }
    } else if (allDone) {
      this.phase = 'over';
    }
    if (this.time > MAX_RACE_TIME) this.phase = 'over';
  }

  results(): RaceResultEntry[] {
    this.sortOrder();
    let fastest = -1;
    let fastestTime = Infinity;
    for (const c of this.cars) {
      if (c.bestLap < fastestTime) {
        fastestTime = c.bestLap;
        fastest = c.index;
      }
    }
    return this.order.map((c, i) => ({
      car: c.index,
      name: c.name,
      fullName: c.fullName,
      team: c.entry.team.name,
      color: c.color,
      position: i + 1,
      grid: c.gridPos,
      finished: c.finished,
      out: c.out,
      time: c.finished ? c.finishTime + c.penalty : 0,
      penalty: c.penalty,
      bestLap: c.bestLap,
      fastestLap: c.index === fastest,
      lapsDone: Math.max(0, Math.min(this.laps, c.lap)),
      stops: c.pitStops,
      health: c.health,
    }));
  }

  /* ------------------------------------------------------------ the qualifying session */

  /** Seconds left of a qualifying session (0 once the flag has fallen). */
  get timeLeft(): number {
    return Math.max(0, this.sessionLength - this.time);
  }

  /** The cars out on the track, and the ones in the pits: what the pit wall's traffic monitor counts (a wreck the marshals have taken away is neither). */
  traffic(): { onTrack: number; inPits: number } {
    let onTrack = 0;
    let gone = 0;
    for (const c of this.cars) {
      if (c.gone) gone++;
      else if (c.pitStage === 'none') onTrack++;
    }
    return { onTrack, inPits: this.cars.length - onTrack - gone };
  }

  /**
   * The cars on the track, soonest first, with the seconds each is from the pit exit and whether it is on a timed lap: what a driver
   * waiting in the pits has to choose a moment out of.
   */
  exitTraffic(): { car: Car; seconds: number; flying: boolean }[] {
    const pit = this.track.pit;
    if (!pit) return [];
    const L = this.track.length;
    const out: { car: Car; seconds: number; flying: boolean }[] = [];
    for (const c of this.cars) {
      if (c.pitStage !== 'none' || c.gone) continue;
      const gap = (((pit.exit - c.loc.s) % L) + L) % L;
      out.push({ car: c, seconds: gap / Math.max(180 * PACE, c.speed), flying: !!c.quali && c.quali.lapStart >= 0 });
    }
    return out.sort((a, b) => a.seconds - b.seconds);
  }

  /** How long a car in its bay needs to be at the pit exit if it is sent out now: the tyres, the way out of the bay and the lane. */
  exitTime(car: Car): number {
    const pit = this.track.pit;
    if (!pit) return 0;
    const lane = Math.max(0, pit.exit - (car.pitBay + BAY_TURN));
    return PIT_SERVICE + this.bayLength() / BAY_SPEED + lane / PIT_LIMIT;
  }

  /**
   * How many seconds the next car on the circuit is from the pit exit (and which one it is): the car a driver waiting in the pit lane
   * would meet first when it pulled out. `null` when there is nobody out.
   */
  nextToExit(): { car: Car; seconds: number; flying: boolean } | null {
    return this.exitTraffic()[0] ?? null;
  }

  /** Puts every car in its bay, in the garage, and gives each computer driver the plan of its session. */
  private openSession(): void {
    const track = this.track;
    const pit = track.pit!;
    const pt = this.pose;
    const L = track.length;
    this.phase = 'running';
    for (const car of this.cars) {
      car.pitBay = this.bayAt(car);
      car.pitBox = car.pitBay + BAY_TURN;
      car.pitU = car.pitBay;
      car.pitG = 0;
      car.pitSide = pit.side;
      const here = this.bayPose(car, 0, pt);
      car.place(here.x, here.y, here.angle);
      car.pitStage = 'garage';
      track.locate(car.x, car.y, -1, car.loc);
      car.seg = car.loc.seg;
      car.lastS = car.loc.s;
      car.lap = car.pitBay < 0 ? -1 : 0;
      car.progress = car.lap * L + car.loc.s;
      const q = newQualiState();
      const plan = qualiPlan(new Rng(hashInts(this.seed, 0x9a11, car.index)), this.sessionLength);
      // The computer drivers go out on slicks, or on wets in the rain; a person has the tyres they chose to start on.
      if (!car.human) {
        car.tyre = car.startTyre = car.pitTyre = this.weather === 'rain' ? 'wet' : 'soft';
        q.exitAt = plan.exitAt;
        q.flyLaps = plan.flyLaps;
      } else {
        car.pitTyre = car.tyre;
        q.exitAt = Infinity;
      }
      car.quali = q;
      // The tyres of a session are cold when the car leaves its bay: warming them is what the out lap is for.
      car.temp = TYRE_TEMP.garage;
      car.refreshSpec(this.wetness);
    }
  }

  /** A car in its box (parked in the pit lane in a session) stays where it is. */
  private stepGarage(car: Car): void {
    car.px = car.x;
    car.py = car.y;
    car.pa = car.angle;
    car.vx = 0;
    car.vy = 0;
    car.w = 0;
    car.speed = 0;
    car.skid = 0;
    car.slip = 0;
    car.offroad = false;
    car.steerVis *= 0.9;
    car.draft = 0;
  }

  /** Sends a car out of its bay: the tyres it is to run are fitted, and it drives out into the lane and away. */
  private sendOut(car: Car): void {
    car.pitStage = 'service';
    car.pitTime = car.pitTotal = PIT_SERVICE;
    car.pitBlend = 0;
    car.pitG = 0;
    this.emit({ type: 'pit', car: car.index, stage: 'stop' });
  }

  /** The player leaves the garage (the session goes on, and the flag has not fallen). Returns whether the car is on its way. */
  goOut(car: Car): boolean {
    if (this.kind !== 'qualifying' || car.pitStage !== 'garage' || this.chequered || this.phase !== 'running') return false;
    this.sendOut(car);
    return true;
  }

  /** A person who is back in the garage may end the session there: the rest of it is run at once (see `skip`). */
  get canEndSession(): boolean {
    return this.kind === 'qualifying' && this.phase === 'running' && this.humans.length > 0 && this.humans.every((h) => h.car.pitStage === 'garage');
  }

  /** The session's own rules, every step: the flag, and the computer drivers going out and coming in. */
  private updateSession(): void {
    if (!this.chequered && this.time >= this.sessionLength) {
      this.chequered = true;
      this.emit({ type: 'flag' });
    }
    for (const car of this.cars) {
      if (car.out !== null) continue;
      const q = car.quali!;
      const driven = car.human && !car.autopilot;
      if (!driven) {
        if (car.pitStage === 'garage') {
          if (!this.chequered && q.runs === 0 && this.time >= q.exitAt) this.sendOut(car);
        } else if (car.pitStage === 'none' && !car.pitWant && q.runs > 0) {
          // Back in when the planned laps are made, or when the flag has fallen and no lap is left to finish.
          if (q.runLaps >= q.flyLaps || (this.chequered && q.lapStart < 0)) car.pitWant = true;
        }
      }
      this.tryEnterPit(car);
    }
  }

  /** A car crossed the line out on the circuit: the end of an out lap, which starts a timed lap, or the end of a timed one. */
  private onSessionLine(car: Car): void {
    const q = car.quali!;
    if (car.pitStage !== 'none') return;
    if (q.lapStart < 0) {
      if (this.time < this.sessionLength) q.lapStart = this.time;
      return;
    }
    const lapTime = this.time - q.lapStart;
    const best = lapTime < q.best;
    q.last = lapTime;
    q.laps++;
    q.runLaps++;
    if (best) {
      q.best = lapTime;
      car.bestLap = lapTime;
    }
    const fastest = lapTime < this.fastest;
    if (fastest) this.fastest = lapTime;
    car.lapTimes.push(lapTime);
    this.emit({ type: 'lap', car: car.index, lap: q.laps, time: lapTime, best, fastest });
    // The next lap is timed as well while there is time to start one: a driver may keep pushing.
    q.lapStart = this.time < this.sessionLength ? this.time : -1;
  }

  /** The session is over once the flag has fallen and every timed lap that was begun has been finished (or when it has waited long enough). */
  private checkSessionEnd(dt: number): void {
    if (!this.chequered) return;
    const live = this.cars.some((c) => c.quali!.lapStart >= 0);
    this.finishGrace = live ? 0 : this.finishGrace + dt;
    if (this.finishGrace > 1.5 || this.time > this.sessionLength + QUALI_GRACE) this.phase = 'over';
  }

  /** How the session stands (or ended): the best laps in order, and the drivers who never set one at the back. */
  qualifyingResults(): QualiResultEntry[] {
    const pace = (c: Car): number => {
      const [speed, accel, grip] = c.entry.team.ratings;
      return (speed + accel + 1.3 * grip) / 3.3 + c.entry.driver.skill * 3;
    };
    const grid = gridFromQuali(this.cars.map((c) => ({ car: c.index, best: c.quali?.best ?? Infinity, pace: pace(c) })));
    return grid.map((index, i) => {
      const c = this.cars[index]!;
      return {
        car: c.index,
        name: c.name,
        fullName: c.fullName,
        team: c.entry.team.name,
        color: c.color,
        position: i + 1,
        best: c.quali?.best ?? Infinity,
        laps: c.quali?.laps ?? 0,
        out: c.out,
      };
    });
  }

  /** The cars of the grid of the race, from pole position to the back, as the session left them. */
  gridFromSession(): number[] {
    return this.qualifyingResults().map((r) => r.car);
  }
}
