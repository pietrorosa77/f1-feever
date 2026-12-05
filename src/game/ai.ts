import { TAU, clamp, wrapAngle } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import { maxTurnRate, type Car } from './car';
import { AERO, DRAFT, ERS, GRID_LAYOUT, LOOSE, PACE } from './data';
import { cornerSpeedLimit } from './planning';
import { FLYING_LAP_PACE, SLOW_LAP_PACE } from './qualifying';
import type { Race } from './race';
import { TrackPoint } from './track';

/** How a computer driver warms its tyres on an out lap: it swings from side to side (seconds for a swing, share of full lock) until they are this warm. */
const WEAVE_PERIOD = 1.25;
const WEAVE_AMOUNT = 0.75;
const WEAVE_UNTIL = 0.97;
/** The half width of the road that the line through a bend is made for: the road is wider than that now, and a driver does not cut a tighter inside line for it. */
const APEX_ROAD = 150;
/** How much slower than it could go a car is that is saving fuel: it lifts early and coasts into the corners. */
const SAVE_FUEL = 0.95;

/** Something on the road ahead that a car would rather not drive into: how far from its middle the car's middle has to stay, where across the road it is, and how far ahead. */
interface Obstacle {
  clear: number;
  lat: number;
  ds: number;
  car: boolean;
}

/** Drives a car that nobody is at the controls of: it reads the road ahead, brakes in time for the corners, and goes round slower cars. */
export class AIDriver {
  private readonly rng: Rng;
  private readonly startDelay: number;
  private readonly look = new TrackPoint();
  private readonly obstacles: Obstacle[] = [];
  /** Where on the road the racing line asks the car to be, before anything in the way is taken into account. */
  private wanted = 0;
  /** Where across the road the car was when it first moved: its place on the grid. */
  private gridLat: number | null = null;
  private tick = 0;
  private vTarget = 300 * PACE;
  private speedCap = Infinity;
  private avoidTimer = 0;
  private avoidLateral = 0;
  private stuckTime = 0;
  private reverseTime = 0;
  private stuckCount = 0;
  private stuckClock = 0;

  constructor(
    private readonly car: Car,
    private readonly race: Race,
  ) {
    this.rng = new Rng(hashInts(car.index, 0xa1d, car.number));
    // The cars at the back of the grid pull away a moment after the ones in front of them, as a field does.
    this.startDelay = this.rng.range(0.05, 0.4) + car.gridPos * GRID_LAYOUT.delay;
  }

  /** Whether the car is on an out lap or on its way in (a qualifying session): nothing is being timed, so it keeps out of the way. */
  private get slow(): boolean {
    const q = this.car.quali;
    return !!q && q.lapStart < 0;
  }

  update(dt: number): void {
    const { car, race } = this;
    const inp = car.input;
    if (race.phase !== 'running' || race.time < this.startDelay) {
      inp.throttle = 0;
      inp.brake = 0;
      inp.steer = 0;
      inp.boost = false;
      return;
    }

    this.tick++;
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    const vf = car.vx * c + car.vy * s;
    const speed = car.speed;

    if ((this.tick + car.index) % 4 === 0) this.perceive(vf, c, s);

    const loc = car.loc;
    const look = clamp(55 + speed * 0.3, 70, 280 * PACE);
    const pt = this.look;
    race.track.pointAt(loc.s + look, pt);
    let lat = car.ai.laneBias * pt.hw * 0.5;
    // Towards the inside of a bend, as far as a road of the usual width allows: on the wider stretches the corner is still the one the speed was planned for.
    lat += -Math.sign(pt.kappa) * Math.min(1, Math.abs(pt.kappa) * 260 * PACE) * Math.min(pt.hw, APEX_ROAD) * 0.45;
    // Out of the way of the cars that are on a timed lap: at the edge of the road, on the right.
    if (this.slow) lat = lat * 0.3 - pt.hw * 0.5;
    // On the grid, and up to the line, a car keeps to its own column: the cars of the other one are only a few feet away.
    if (this.gridLat === null) this.gridLat = loc.lateral;
    if (car.lap < 0 && race.kind === 'race') lat = this.gridLat;
    this.wanted = lat;
    if (this.avoidTimer > 0) {
      this.avoidTimer -= dt;
      lat = this.avoidLateral;
    }
    // Where the middle of the car may be: its whole width stays on the road.
    const limit = Math.max(10, pt.hw - car.spec.radius - 8);
    lat = clamp(lat, -limit, limit);
    const tx = pt.x + pt.nx * lat;
    const ty = pt.y + pt.ny * lat;
    const err = wrapAngle(Math.atan2(ty - car.y, tx - car.x) - car.angle);

    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      inp.throttle = 0;
      inp.brake = 1;
      inp.steer = clamp(-err * 2, -1, 1);
      inp.boost = false;
      return;
    }

    if (speed < 30 * PACE && race.time > 2.5 && car.spin <= 0) this.stuckTime += dt;
    else this.stuckTime = Math.max(0, this.stuckTime - dt * 2);
    this.stuckClock += dt;
    if (this.stuckClock > 14) {
      this.stuckClock = 0;
      this.stuckCount = 0;
    }
    if (this.stuckTime > 1.4) {
      this.stuckTime = 0;
      this.stuckCount++;
      if (this.stuckCount >= 3) {
        this.stuckCount = 0;
        race.respawn(car);
      } else {
        this.reverseTime = 0.9;
      }
      return;
    }

    const target = Math.min(this.vTarget, this.speedCap);
    const diff = target - vf;
    let throttle = 0;
    let brake = 0;
    if (diff > 3 * PACE) throttle = clamp(diff / (35 * PACE), 0.25, 1);
    else if (diff < -10 * PACE) brake = clamp((-diff - 10 * PACE) / (55 * PACE) + 0.15, 0.15, 1);
    throttle *= 1 - 0.35 * Math.min(1, Math.abs(err));

    inp.throttle = throttle;
    inp.brake = brake;
    inp.steer = clamp(err * 2.6 - car.w * 0.22 + this.weave(speed, pt.kappa), -1, 1);
    inp.boost = this.wantsBoost(throttle, brake, err);
  }

  /**
   * On the out lap of a session the tyres are cold, and a driver gets heat into them by swinging the car from side to side, as the
   * real drivers do: the computer drivers weave on the straights until their tyres are in the window, and not in the bends.
   */
  private weave(speed: number, kappa: number): number {
    const { car, race } = this;
    if (race.kind !== 'qualifying' || !this.slow || car.pitStage !== 'none' || car.temp >= WEAVE_UNTIL) return 0;
    if (speed < car.spec.topSpeed * 0.35 || Math.abs(kappa) > 1 / (2400 * PACE)) return 0;
    return WEAVE_AMOUNT * Math.sin((race.time * TAU) / WEAVE_PERIOD + car.index * 1.7);
  }

  /**
   * Whether the battery is deployed: only on a straight with the throttle down. On a timed lap of a session everything is spent; in a
   * race it is for attacking (the Override mode is on, within a second of the car in front), for defending against a car right behind,
   * and for not letting a full battery go to waste.
   */
  private wantsBoost(throttle: number, brake: number, err: number): boolean {
    const { car, race } = this;
    if (car.ers < 0.08 || brake > 0 || throttle < 0.85 || Math.abs(err) > 0.12 || car.spin > 0) return false;
    if (race.kind === 'qualifying') return !this.slow;
    // A car that is short of fuel does not burn more on the battery.
    if (race.fuelShort(car)) return false;
    // Not on the first lap, when the field is packed together and a push from the battery would only put cars into each other.
    if (car.lap < 1) return false;
    if (car.overtake) return true;
    const behind = race.order[car.position];
    const chased = !!behind && !behind.finished && behind.pitStage === 'none' && (car.progress - behind.progress) / Math.max(180 * PACE, behind.speed) < ERS.gap;
    return (chased && car.ers > 0.45) || car.ers > 0.92;
  }

  /** Slower decisions: speed plan, obstacle avoidance. */
  private perceive(vf: number, c: number, s: number): void {
    const { car, race } = this;
    this.vTarget = this.planSpeed();

    // What is ahead has to be seen from as far as the car needs to stop from the speed it is going at, and more than its own length.
    const len = car.spec.length;
    const reach = len + 60 + Math.max(0, vf) * 0.7;
    const L = race.track.length;
    const loc = car.loc;
    let blocker: Car | null = null;
    let blockDs = Infinity;
    for (const o of race.cars) {
      if (o === car || o.pitStage !== 'none' || o.gone) continue;
      const ds = (((o.loc.s - loc.s) % L) + L) % L;
      if (ds <= 0 || ds > reach || ds >= blockDs) continue;
      if (Math.abs(o.loc.lateral - loc.lateral) > car.spec.radius + o.spec.radius + 4) continue;
      blockDs = ds;
      blocker = o;
    }

    // A car in the way is not run into: the car is only as fast as it can be and still stop behind it, which is its own speed when
    // there is no road left between them.
    this.speedCap = Infinity;
    if (blocker) {
      const bv = blocker.vx * c + blocker.vy * s;
      const free = Math.max(0, blockDs - len - 30);
      this.speedCap = Math.max(30 * PACE, bv + Math.sqrt(2 * car.spec.brake * 0.45 * race.surface.roadGrip * free));
    }
    this.planLateral(reach);
  }

  /**
   * Where on the road to go to keep clear of what is ahead: the cars, and the oil and the pieces of cars that lie on the road (a driver
   * who sees one steers round it; the better the driver, the likelier it is to see it). The way the car wants to go is kept unless
   * something is in it; then it is the free place on the road nearest to it.
   */
  private planLateral(reach: number): void {
    const { car, race } = this;
    const L = race.track.length;
    const loc = car.loc;
    const radius = car.spec.radius;
    const obs = this.obstacles;
    obs.length = 0;
    const ahead = (s: number): number => ((((s - loc.s + L / 2) % L) + L) % L) - L / 2;
    // The cars alongside are kept clear of: a car that has crept over to its neighbour's side is moved back. The cars ahead are steered
    // round only if the car is closing on them: it follows the others (see the speed cap), and the cars behind are not in the way.
    for (const o of race.cars) {
      if (o === car || o.pitStage !== 'none' || o.gone) continue;
      const ds = ahead(o.loc.s);
      const alongside = ds > -car.spec.length * 0.8 && ds < car.spec.length * 0.3;
      if (!alongside && (ds < car.spec.length * 0.3 || ds > reach || car.speed - o.speed < 60 * PACE)) continue;
      obs.push({ clear: o.spec.radius + radius + 4, lat: o.loc.lateral, ds: Math.max(0, ds), car: true });
    }
    const far = reach + 160;
    for (const h of race.hazards.list) {
      const ds = ahead(h.s);
      if (ds < -radius || ds > far) continue;
      if (((h.id * 7 + car.index * 13) % 100) / 100 >= 0.8 + 0.2 * car.ai.skill) continue;
      // The car spins when its middle is within this of the hazard (see `hazards.ts`); and some room besides.
      const spins = h.kind === 'oil' ? h.r * 0.9 + radius * 0.5 : h.r + radius * 0.35;
      obs.push({ clear: spins + 12, lat: h.lat, ds, car: false });
    }
    if (!obs.length) return;

    const lim = Math.max(10, loc.hw - radius - 8);
    const wanted = clamp(this.wanted, -lim, lim);
    const cost = (lat: number): number => {
      let sum = 0;
      for (const o of obs) {
        const gap = Math.abs(lat - o.lat) - o.clear;
        if (gap >= 0) continue;
        sum += (o.car ? 120 : 90) * (1 - Math.max(0, o.ds) / far) * (1 + -gap / 40);
      }
      return sum;
    };
    let best = wanted;
    let bestCost = cost(wanted);
    // Nothing is in the way of the line the car wants.
    if (bestCost <= 0) return;
    for (let k = 0; k <= 10; k++) {
      const lat = -lim + (2 * lim * k) / 10;
      const total = cost(lat) + 0.02 * Math.abs(lat - loc.lateral) + 0.01 * Math.abs(lat - wanted);
      if (total < bestCost) {
        bestCost = total;
        best = lat;
      }
    }
    this.avoidLateral = best;
    this.avoidTimer = 0.55;
  }

  /** What the speed plan can count on: the sideways grip corners may ask for (with the wings closed), the braking, and how fast the car can swing round. */
  private limits(): { gripEff: number; decel: number; yawLimit: number } {
    const { car, race } = this;
    const spec = car.spec;
    // On a slick in the wet a driver leaves the room that a car that can lose its rear needs.
    const corner = (1 - 0.03 * race.wetness - LOOSE.care * car.loose) * (0.78 + 0.14 * car.ai.skill);
    return {
      gripEff: spec.gripClosed * race.surface.roadGrip * corner,
      decel: spec.brake * 0.72 * race.surface.roadGrip,
      // A corner also cannot be taken faster than the car can swing round, however good the grip.
      yawLimit: maxTurnRate(spec) * (0.8 + 0.12 * car.ai.skill),
    };
  }

  /** Fastest speed that still lets the car brake in time for every corner ahead. */
  private planSpeed(): number {
    const { car, race } = this;
    const spec = car.spec;
    const { gripEff, decel, yawLimit } = this.limits();
    // On a straight the wings open (in the dry), so that is the speed to aim for; the battery adds to it while it is deployed.
    const wings = (race.wetness < 0.3 ? 1 + AERO.xTop : 1) / (1 + AERO.xTop * car.aero);
    const push = 1 + (car.overtake ? ERS.overtakeTop : ERS.top) * car.boost;
    const top = spec.topSpeed * wings * push * car.ai.speedMul * race.aiSpeed * (1 + 0.6 * DRAFT.top * car.draft);
    let target = cornerSpeedLimit(race.track, car.loc.seg, car.loc.s, gripEff, decel, top, 48, yawLimit);
    // A session: an out lap and the way back in are driven well within the car, a timed lap a little beyond what a race asks.
    if (race.kind === 'qualifying' && car.quali) target *= car.quali.lapStart < 0 ? SLOW_LAP_PACE : FLYING_LAP_PACE;
    // A car that will not get to the flag on the fuel it has lifts, and coasts a little into the corners: it saves fuel.
    if (race.fuelShort(car)) target *= SAVE_FUEL;

    // The field stays together: a computer car far behind the person gets a little quicker, one far ahead a little slower.
    const human = race.nearestHuman(car.progress);
    if (race.kind === 'race' && human && !car.human && race.catchUp > 0) {
      const gap = human.progress - car.progress;
      target *= 1 + clamp(gap / (2400 * PACE), -1, 1) * race.catchUp;
    }
    return target;
  }
}
