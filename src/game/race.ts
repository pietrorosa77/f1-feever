import { clamp, lerp, moveToward, wrapAngle } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import { AIDriver } from './ai';
import { Car, maxTurnRate, type CarSetup, type Surface } from './car';
import { DIFFICULTIES, SIM_DT, THEMES, TYRES, TYRE_ORDER, WEATHERS, type Difficulty, type TyreId, type Weather } from './data';
import { collideCars, collideWalls, makeContact } from './physics';
import { cornerSpeedLimit } from './planning';
import { Track, TrackLocation, TrackPoint } from './track';
import { TUNING } from './tuning';

export type RacePhase = 'countdown' | 'running' | 'over';

export type RaceEvent =
  /** `n` of the five start lights are lit. */
  | { type: 'light'; n: number }
  | { type: 'go' }
  | { type: 'impact'; x: number; y: number; car: number; strength: number; wall: boolean }
  | { type: 'lap'; car: number; lap: number; time: number; best: boolean; fastest: boolean }
  | { type: 'finish'; car: number; position: number }
  | { type: 'respawn'; car: number; x: number; y: number }
  | { type: 'pit'; car: number; stage: 'enter' | 'stop' | 'go' | 'leave' };

export interface HumanKeys {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  /** Analog steering from a game pad stick (-1 full left, 1 full right), or null to steer with the left and right keys. */
  stick: number | null;
}

export function emptyKeys(): HumanKeys {
  return { up: false, down: false, left: false, right: false, stick: null };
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

export interface RaceConfig {
  track: Track;
  laps: number;
  setups: CarSetup[];
  /** Car indices from pole position to the back of the grid. */
  grid: number[];
  seed: number;
  difficulty: Difficulty;
  weather: Weather;
  /** Driving aid for the human: brake automatically before a corner that would be taken too fast. */
  assist?: boolean;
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
  time: number;
  bestLap: number;
  fastestLap: boolean;
  lapsDone: number;
  stops: number;
  /** How much of its armour the car has left. */
  health: number;
}

/** The five lights of a start, the seconds they come on at, and how long they stay on before they go out. */
export const LIGHT_TIMES = [1, 1.8, 2.6, 3.4, 4.2] as const;
const HOLD_MIN = 0.7;
const HOLD_MAX = 1.6;
const FINISH_GRACE = 9;
const MAX_RACE_TIME = 1500;
/** The speed limit in the pit lane, and how hard a car brakes for it and for its box, and how hard it pulls away. */
export const PIT_LIMIT = 190;
const PIT_BRAKE = 640;
const PIT_ACCEL = 520;
const PIT_RAMP = 300;
const PIT_APPROACH = 100;
/** How long a stop takes: the wheels, and the repairs. */
const PIT_SERVICE = 2.4;
const PIT_REPAIR = 2.6;
const CAR_RESTITUTION_SPEED = 70;

const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

export class Race {
  readonly track: Track;
  readonly laps: number;
  readonly cars: Car[] = [];
  readonly surface: Surface;
  readonly weather: Weather;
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

  private readonly humanAt: (HumanDriver | undefined)[] = [];
  private readonly drivers: AIDriver[] = [];
  private finishGrace = 0;
  private skipRequested = false;
  private readonly contact = makeContact();
  private readonly tmpLoc = new TrackLocation();
  private readonly tmpPt = new TrackPoint();
  private readonly pose = new TrackPoint();
  private readonly pose2 = new TrackPoint();
  private fastest = Infinity;
  private pitCheck = 0;

  constructor(cfg: RaceConfig) {
    this.track = cfg.track;
    this.laps = cfg.laps;
    this.difficulty = cfg.difficulty;
    this.weather = cfg.weather;
    const diff = DIFFICULTIES[cfg.difficulty];
    this.aiSpeed = diff.aiSpeed;
    this.catchUp = diff.catchUp;
    this.rng = new Rng(hashInts(cfg.seed, 0xace));
    this.goAt = LIGHT_TIMES[LIGHT_TIMES.length - 1]! + lerp(HOLD_MIN, HOLD_MAX, new Rng(hashInts(cfg.seed, 0x11a7)).next());
    this.assist = cfg.assist ?? false;
    const theme = THEMES[cfg.track.theme];
    const wet = WEATHERS[cfg.weather];
    this.surface = { roadGrip: theme.roadGrip * wet.roadGrip, offroadGrip: theme.offroadGrip * wet.offroadGrip, offroadDrag: theme.offroadDrag };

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

    cfg.grid.forEach((carIndex, slotIndex) => {
      const car = this.cars[carIndex]!;
      const slot = cfg.track.gridSlot(slotIndex);
      car.place(slot.x, slot.y, slot.angle);
      car.gridPos = slotIndex + 1;
      cfg.track.locate(car.x, car.y, -1, car.loc);
      car.seg = car.loc.seg;
      car.lastS = car.loc.s;
      car.progress = -cfg.track.length + car.loc.s;
      car.refreshSpec(cfg.weather);
    });
    for (const car of this.cars) this.drivers[car.index] = new AIDriver(car, this);
    this.sortOrder();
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

  /** Jump to the results once every human has finished. */
  skip(): void {
    this.skipRequested = true;
  }

  /** Whether every human has finished: there is nothing left for them to do in the race. */
  get humansDone(): boolean {
    return this.humans.length > 0 && this.humans.every((h) => h.car.finished);
  }

  step(dt: number = SIM_DT): void {
    if (this.phase === 'countdown') {
      this.stepCountdown(dt);
      return;
    }
    if (this.phase === 'over') return;

    this.time += dt;
    this.readInputs(dt);
    for (const car of this.cars) {
      car.refreshSpec(this.weather);
      if (car.pitStage !== 'none') this.stepPit(car, dt);
      else car.integrate(dt, this.surface);
    }
    this.collide(dt);
    this.updateTracking();
    this.updateDraft(dt);
    this.updateTyres(dt);
    this.updatePits(dt);
    this.sortOrder();
    this.checkEnd(dt);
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
      if (car.pitStage !== 'none') {
        car.input.throttle = 0;
        car.input.brake = 0;
        car.input.steer = 0;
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
    human.assisting = Math.max(0, human.assisting - SIM_DT);
    if (this.assist && !k.down) this.autoBrake(human);
  }

  /** Brakes for a player when the car is clearly too fast for the corner ahead, like a driving aid in a racing game. */
  private autoBrake(human: HumanDriver): void {
    const car = human.car;
    const spec = car.spec;
    const grip = spec.grip * this.surface.roadGrip;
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
    car.input.brake = clamp(over / 45 + 0.25, 0.25, 1);
    human.assisting = 0.25;
  }

  private collide(dt: number): void {
    const cars = this.cars;
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i]!;
        const b = cars[j]!;
        // A freshly respawned (flashing) car phases through traffic instead of ramming it, and the cars in the pit lane keep to themselves.
        if (a.invuln > 0 || b.invuln > 0 || a.pitStage !== 'none' || b.pitStage !== 'none') continue;
        const speed = collideCars(a, b, this.contact);
        if (speed <= 0) continue;
        if (speed > CAR_RESTITUTION_SPEED) this.emit({ type: 'impact', x: this.contact.x, y: this.contact.y, car: a.index, strength: speed, wall: false });
        const base = Math.max(0, speed - 110) * 0.045;
        if (base > 0) {
          a.hurt(base * clamp(b.spec.mass / a.spec.mass, 0.5, 2));
          b.hurt(base * clamp(a.spec.mass / b.spec.mass, 0.5, 2));
          a.lastHitBy = b.index;
          b.lastHitBy = a.index;
        }
      }
    }

    const scrape = Math.exp(-TUNING.wallScrape * dt);
    for (const car of cars) {
      if (car.pitStage !== 'none') continue;
      const speed = collideWalls(car, this.track, this.tmpLoc, this.contact);
      if (this.contact.touched) {
        car.vx *= scrape;
        car.vy *= scrape;
      }
      if (speed > 90) this.emit({ type: 'impact', x: this.contact.x, y: this.contact.y, car: car.index, strength: speed, wall: true });
      const dmg = Math.max(0, speed - TUNING.wallDamageSpeed) * TUNING.wallDamageRate;
      if (dmg > 0) car.hurt(dmg);
    }
  }

  private updateTracking(): void {
    const L = this.track.length;
    // Race order, so cars crossing the line within the same tick keep their on-track order.
    for (const car of this.order) {
      this.track.locate(car.x, car.y, car.seg, car.loc);
      car.seg = car.loc.seg;
      const s = car.loc.s;
      const ds = s - car.lastS;
      if (ds < -L / 2) {
        car.lap++;
        this.onLineCrossed(car);
      } else if (ds > L / 2) {
        car.lap--;
      }
      car.lastS = s;
      car.progress = car.lap * L + s;
    }
  }

  private onLineCrossed(car: Car): void {
    if (car.lap <= car.maxLap) return;
    car.maxLap = car.lap;
    // Cars keep circulating after the flag; those extra laps must not affect times.
    if (car.finished) return;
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
      car.finished = true;
      car.finishTime = this.time;
      car.finishPos = ++this.finishedCount;
      car.pitWant = false;
      this.emit({ type: 'finish', car: car.index, position: car.finishPos });
      if (car.human) car.autopilot = true;
    }
  }

  /** A car that is close behind another one, in its wake, goes faster: the slipstream. */
  private updateDraft(dt: number): void {
    const cars = this.cars;
    for (const car of cars) {
      let target = 0;
      if (car.speed > 220 && car.pitStage === 'none') {
        const c = Math.cos(car.angle);
        const s = Math.sin(car.angle);
        for (const o of cars) {
          if (o === car || o.pitStage !== 'none' || o.speed < 160) continue;
          const dx = o.x - car.x;
          const dy = o.y - car.y;
          const ahead = dx * c + dy * s;
          if (ahead < 34 || ahead > 340) continue;
          const across = Math.abs(-dx * s + dy * c);
          if (across > 34) continue;
          target = Math.max(target, (1 - (ahead - 34) / 306) * (1 - across / 46));
        }
      }
      car.draft += (target - car.draft) * Math.min(1, 4 * dt);
    }
  }

  /** Tyres wear with the distance, with the corners and the sliding, and with the wrong kind for the weather; grass sticks to them. */
  private updateTyres(dt: number): void {
    const dry = this.weather === 'dry';
    for (const car of this.cars) {
      if (car.pitStage !== 'none' || car.finished) continue;
      const t = TYRES[car.tyre];
      const meltdown = t.id === 'wet' && dry ? 1.7 : 1;
      const slide = Math.min(1, Math.abs(car.slip) * 4) + (car.offroad ? 0.6 : 0);
      car.wear = Math.min(1, car.wear + dt * 0.0016 * t.wear * meltdown * (car.speed / 450) * (1 + 1.5 * slide));
      car.dirt = clamp(car.dirt + (car.offroad ? 0.35 : -0.12) * dt, 0, 1);
    }
  }

  /* ---------------------------------------------------------------------- pits */

  /** The distance of a point of the lap from the start line, negative before it. */
  private signed(s: number): number {
    return s > this.track.length / 2 ? s - this.track.length : s;
  }

  /** The tyres a computer driver would fit now. */
  private tyreFor(car: Car): TyreId {
    if (this.weather === 'rain') return 'wet';
    const left = this.laps - Math.max(0, car.lap) - (car.loc.s / this.track.length);
    return left > 3.5 ? 'hard' : left > 1.8 ? 'medium' : 'soft';
  }

  /** The computer drivers ask for a stop when their tyres or their car are done, or the weather has changed what is fast. */
  private updatePits(dt: number): void {
    const pit = this.track.pit;
    if (!pit) return;
    this.pitCheck -= dt;
    const decide = this.pitCheck <= 0;
    if (decide) this.pitCheck = 0.5;
    for (const car of this.cars) {
      if (car.pitStage !== 'none' || car.finished) continue;
      if (decide && (!car.human || car.autopilot) && !car.pitWant) {
        const left = this.laps - Math.max(0, car.lap) - car.loc.s / this.track.length;
        const spread = ((car.index * 37) % 11) / 100;
        const wrongTyre = (this.weather === 'rain' && car.tyre !== 'wet') || (this.weather === 'dry' && car.tyre === 'wet');
        if (left > 1.15 && (car.wear > 0.6 + spread || car.health < 0.4 || wrongTyre)) {
          car.pitWant = true;
          car.pitTyre = this.tyreFor(car);
        }
      }
      if (!car.pitWant) continue;
      const u = this.signed(car.loc.s);
      if (u >= pit.entry && u < pit.entry + 70 && car.speed > 20) this.enterPit(car);
    }
  }

  private enterPit(car: Car): void {
    const pit = this.track.pit!;
    car.pitStage = 'in';
    car.pitWant = false;
    car.pitU = this.signed(car.loc.s);
    car.pitFromLateral = car.loc.lateral;
    car.pitBlend = 0;
    const team = this.teamIndex(car);
    const second = car.entry.team.drivers[1] === car.entry.driver ? 1 : -1;
    car.pitBox = pit.boxes[team]! + second * 27;
    car.pitSide = pit.side;
    this.emit({ type: 'pit', car: car.index, stage: 'enter' });
  }

  private teamIndex(car: Car): number {
    return Math.floor(car.entry.slot / 2);
  }

  /** The pose of a car at distance `u` from the line with this much lateral offset: its place, and the way the road runs there. */
  private place(u: number, lateral: number, out: TrackPoint): TrackPoint {
    this.track.pointAt(u, out);
    out.x += out.nx * lateral;
    out.y += out.ny * lateral;
    return out;
  }

  /** How far from the centreline the car is at distance `u`: the road, then the lane, then the box, and back. */
  private pitLateral(car: Car, u: number, leaving: boolean): number {
    const pit = this.track.pit!;
    this.track.pointAt(u, this.tmpPt);
    const hw = this.tmpPt.hw;
    const lane = pit.side * (hw + pit.laneOffset);
    const box = pit.side * (hw + pit.boxOffset);
    if (!leaving) {
      const road = u < pit.entry + PIT_RAMP ? lerp(car.pitFromLateral, lane, smooth((u - pit.entry) / PIT_RAMP)) : lane;
      return lerp(road, box, smooth((u - (car.pitBox - PIT_APPROACH)) / (PIT_APPROACH * 0.8)));
    }
    const away = u > pit.exit - PIT_RAMP ? lerp(lane, pit.side * hw * 0.55, smooth((u - (pit.exit - PIT_RAMP)) / PIT_RAMP)) : lane;
    return lerp(box, away, smooth((u - car.pitBox) / PIT_APPROACH));
  }

  /** A car in the pit lane is driven along the lane by the race: it brakes for the limit and for its box, is serviced, and pulls away. */
  private stepPit(car: Car, dt: number): void {
    const pit = this.track.pit!;
    car.px = car.x;
    car.py = car.y;
    car.pa = car.angle;
    let v = car.speed;
    if (car.pitStage === 'service') {
      car.pitTime -= dt;
      v = 0;
      if (car.pitTime <= 0) {
        car.service(car.pitTyre);
        car.pitStops++;
        car.pitStage = 'out';
        this.emit({ type: 'pit', car: car.index, stage: 'go' });
      }
    } else if (car.pitStage === 'in') {
      // Brake for the limit, and for the box, so as to stop on it.
      const toBox = Math.max(0, car.pitBox - car.pitU);
      const brakeTo = Math.sqrt(2 * PIT_BRAKE * 0.8 * toBox) + 8;
      const want = Math.min(PIT_LIMIT, brakeTo);
      v = v > want ? Math.max(want, v - PIT_BRAKE * 1.6 * dt) : Math.min(want, v + PIT_ACCEL * dt);
      if (toBox < 1.5 && v < 25) {
        car.pitU = car.pitBox;
        v = 0;
        car.pitStage = 'service';
        const damage = 1 - car.health;
        car.pitTotal = car.pitTime = PIT_SERVICE + PIT_REPAIR * damage;
        this.emit({ type: 'pit', car: car.index, stage: 'stop' });
      }
    } else {
      v = Math.min(PIT_LIMIT * 1.1, v + PIT_ACCEL * dt);
    }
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
      this.emit({ type: 'pit', car: car.index, stage: 'leave' });
    }
  }

  /* ------------------------------------------------------------------- the rest */

  /** The player asks for a stop at the next pit entry, or takes the call back. Returns whether a stop is now wanted. */
  togglePit(car: Car): boolean {
    if (!this.track.pit || car.finished || car.pitStage !== 'none') return car.pitWant;
    car.pitWant = !car.pitWant;
    return car.pitWant;
  }

  /** Picks the tyres to fit at the next stop: the next kind of tyre in the list, or the one before. */
  chooseTyre(car: Car, dir = 1): TyreId {
    const at = TYRE_ORDER.indexOf(car.pitTyre);
    car.pitTyre = TYRE_ORDER[(at + dir + TYRE_ORDER.length) % TYRE_ORDER.length]!;
    return car.pitTyre;
  }

  /** Put a car back on the road slightly behind where it was (the reset key, and a computer car that is stuck). */
  respawn(car: Car): void {
    if (car.pitStage !== 'none') return;
    const track = this.track;
    const sNew = car.loc.s - 70;
    if (sNew < 0) car.lap--;
    track.pointAt(sNew, this.tmpPt);
    car.place(this.tmpPt.x, this.tmpPt.y, this.tmpPt.angle);
    car.invuln = 2.5;
    car.lastHitBy = -1;
    track.locate(car.x, car.y, -1, car.loc);
    car.seg = car.loc.seg;
    car.lastS = car.loc.s;
    car.progress = car.lap * track.length + car.loc.s;
    this.emit({ type: 'respawn', car: car.index, x: car.x, y: car.y });
  }

  /** Finished cars first, in the order they crossed the line, then the cars still racing, by how far they have got. */
  private sortOrder(): void {
    const order = this.order.length ? this.order : (this.order = [...this.cars]);
    order.sort((a, b) => {
      if (a.finished && b.finished) return a.finishPos - b.finishPos;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    for (let i = 0; i < order.length; i++) order[i]!.position = i + 1;
  }

  /** Ends once every human has finished and the rest of the field has had a moment to follow (or the players skip). */
  private checkEnd(dt: number): void {
    const allDone = this.cars.every((c) => c.finished);
    if (this.humans.length) {
      if (this.humansDone) {
        this.finishGrace += dt;
        if (allDone || this.finishGrace > FINISH_GRACE || this.skipRequested) this.phase = 'over';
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
      time: c.finished ? c.finishTime : 0,
      bestLap: c.bestLap,
      fastestLap: c.index === fastest,
      lapsDone: Math.max(0, Math.min(this.laps, c.lap)),
      stops: c.pitStops,
      health: c.health,
    }));
  }
}
