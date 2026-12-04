import { clamp, wrapAngle } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import { maxTurnRate, type Car } from './car';
import { cornerSpeedLimit } from './planning';
import type { Race } from './race';
import { TrackPoint } from './track';

/** Drives a car that nobody is at the controls of: it reads the road ahead, brakes in time for the corners, and goes round slower cars. */
export class AIDriver {
  private readonly rng: Rng;
  private readonly startDelay: number;
  private readonly look = new TrackPoint();
  private tick = 0;
  private vTarget = 300;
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
    this.startDelay = this.rng.range(0.05, 0.45);
  }

  update(dt: number): void {
    const { car, race } = this;
    const inp = car.input;
    if (race.phase !== 'running' || race.time < this.startDelay) {
      inp.throttle = 0;
      inp.brake = 0;
      inp.steer = 0;
      return;
    }

    this.tick++;
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    const vf = car.vx * c + car.vy * s;
    const speed = car.speed;

    if ((this.tick + car.index) % 4 === 0) this.perceive(vf, c, s);

    const loc = car.loc;
    const look = clamp(55 + speed * 0.3, 70, 280);
    const pt = this.look;
    race.track.pointAt(loc.s + look, pt);
    let lat = car.ai.laneBias * pt.hw * 0.5;
    lat += -Math.sign(pt.kappa) * Math.min(1, Math.abs(pt.kappa) * 260) * pt.hw * 0.45;
    if (this.avoidTimer > 0) {
      this.avoidTimer -= dt;
      lat = this.avoidLateral;
    }
    const limit = Math.max(10, pt.hw - 30);
    lat = clamp(lat, -limit, limit);
    const tx = pt.x + pt.nx * lat;
    const ty = pt.y + pt.ny * lat;
    const err = wrapAngle(Math.atan2(ty - car.y, tx - car.x) - car.angle);

    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      inp.throttle = 0;
      inp.brake = 1;
      inp.steer = clamp(-err * 2, -1, 1);
      return;
    }

    if (speed < 30 && race.time > 2.5) this.stuckTime += dt;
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
    if (diff > 3) throttle = clamp(diff / 35, 0.25, 1);
    else if (diff < -10) brake = clamp((-diff - 10) / 55 + 0.15, 0.15, 1);
    throttle *= 1 - 0.35 * Math.min(1, Math.abs(err));

    inp.throttle = throttle;
    inp.brake = brake;
    inp.steer = clamp(err * 2.6 - car.w * 0.22, -1, 1);
  }

  /** Slower decisions: speed plan, obstacle avoidance. */
  private perceive(vf: number, c: number, s: number): void {
    const { car, race } = this;
    this.vTarget = this.planSpeed();

    const reach = 55 + Math.max(0, vf) * 0.32;
    let blocker: Car | null = null;
    let blockFx = Infinity;
    for (const o of race.cars) {
      if (o === car || o.pitStage !== 'none') continue;
      const dx = o.x - car.x;
      const dy = o.y - car.y;
      const fx = dx * c + dy * s;
      if (fx < 0 || fx > reach) continue;
      const ry = -dx * s + dy * c;
      if (Math.abs(ry) > car.spec.radius + o.spec.radius + 14) continue;
      if (fx < blockFx) {
        blockFx = fx;
        blocker = o;
      }
    }

    this.speedCap = Infinity;
    if (blocker) {
      this.dodge(blocker.loc.lateral, car.spec.radius + blocker.spec.radius + 30);
      if (blockFx < 70) {
        const bv = blocker.vx * c + blocker.vy * s;
        this.speedCap = Math.max(60, bv + 20);
      }
    }
  }

  private dodge(obstacleLateral: number, clearance: number): void {
    const loc = this.car.loc;
    const lim = Math.max(10, loc.hw - 28);
    let dir = obstacleLateral > loc.lateral ? -1 : 1;
    let target = obstacleLateral + dir * clearance;
    if (Math.abs(target) > lim) {
      dir = -dir;
      target = obstacleLateral + dir * clearance;
    }
    this.avoidLateral = clamp(target, -lim, lim);
    this.avoidTimer = 0.55;
  }

  /** What the speed plan can count on: the sideways grip corners may ask for, the braking, and how fast the car can swing round. */
  private limits(): { gripEff: number; decel: number; yawLimit: number } {
    const { car, race } = this;
    const spec = car.spec;
    const corner = (race.weather === 'rain' ? 0.97 : 1) * (0.78 + 0.14 * car.ai.skill);
    return {
      gripEff: spec.grip * race.surface.roadGrip * corner,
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
    const top = spec.topSpeed * car.ai.speedMul * race.aiSpeed * (1 + 0.05 * car.draft);
    let target = cornerSpeedLimit(race.track, car.loc.seg, car.loc.s, gripEff, decel, top, 48, yawLimit);

    // The field stays together: a computer car far behind the person gets a little quicker, one far ahead a little slower.
    const human = race.nearestHuman(car.progress);
    if (human && !car.human && race.catchUp > 0) {
      const gap = human.progress - car.progress;
      target *= 1 + clamp(gap / 2400, -1, 1) * race.catchUp;
    }
    return target;
  }
}
