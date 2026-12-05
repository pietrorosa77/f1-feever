import { clamp } from '../core/math';
import { Rng, hashInts } from '../core/rng';
import type { Car } from './car';
import { CAR_MODEL, PACE } from './data';
import type { Race } from './race';
import { TrackLocation, TrackPoint, type Track } from './track';

/**
 * Things on the road that a car does not want to drive over: the oil a damaged car leaves (and the odd spill the marshals have not
 * cleaned up yet), and the pieces that fall off a car in a crash. A car that drives over one spins; the computer drivers steer round
 * what they see (see `ai.ts`).
 */
export type HazardKind = 'oil' | 'debris';

export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  /** Where it lies along the lap and across the road (positive to the left), for the computer drivers to plan round it. */
  s: number;
  lat: number;
  /** How far it reaches. */
  r: number;
  /** Seconds since it landed, and seconds left before the marshals clear it. */
  age: number;
  life: number;
  /** For drawing: which way a piece of debris lies, and the colour of the car it fell off. */
  rot: number;
  color: string;
}

export const OIL_RADIUS = CAR_MODEL.width * 0.64;
export const DEBRIS_RADIUS = CAR_MODEL.width * 0.26;
const SPILL_LIFE = 40;
const DRIP_LIFE = 20;
const DEBRIS_LIFE = 14;
/** A wheel that came off a car stays on the road this long. */
const WHEEL_LIFE = 20;
const MAX_OIL = 6;
const MAX_DEBRIS = 24;
/** A car whose armour is below this share leaves a drip of oil every so often. */
const LEAK_HEALTH = 0.25;
const LEAK_EVERY = 2.2;
/** A car sheds pieces no more often than this (seconds), however long a knock goes on for. */
const DROP_EVERY = 3;

/** What a hazard does to a car that drives over it: how long and how fast it spins, and how long it cannot be spun again. */
export const SPIN = {
  oil: { time: 0.75, rate: 8, immune: 3, damage: 0 },
  debris: { time: 0.45, rate: 6.5, immune: 1.4, damage: 2 },
} as const;

/** The hazards of a race, and the rules that make them. */
export class HazardField {
  readonly list: Hazard[] = [];
  private nextId = 1;
  private spill: number;
  private readonly rng: Rng;
  private readonly leaks: number[] = [];
  private readonly drops: number[] = [];
  private readonly pt = new TrackPoint();
  private readonly loc = new TrackLocation();
  private readonly where = new TrackLocation();

  /** `spills`: whether oil is left on the road now and then (a race, not a qualifying session). */
  constructor(
    seed: number,
    private readonly spills: boolean,
    private readonly track: Track,
  ) {
    this.rng = new Rng(hashInts(seed, 0x011));
    this.spill = 14 + this.rng.range(0, 10);
  }

  add(kind: HazardKind, x: number, y: number, r: number, life: number, color = '#1d1d22'): Hazard {
    const where = this.track.locate(x, y, -1, this.where);
    const h: Hazard = { id: this.nextId++, kind, x, y, s: where.s, lat: where.lateral, r, age: 0, life, rot: this.rng.range(0, Math.PI * 2), color };
    this.list.push(h);
    this.trim(kind, kind === 'oil' ? MAX_OIL : MAX_DEBRIS);
    return h;
  }

  /** Keeps no more than `max` of a kind: the oldest go first. */
  private trim(kind: HazardKind, max: number): void {
    let count = 0;
    for (const h of this.list) if (h.kind === kind) count++;
    for (let i = 0; count > max && i < this.list.length; i++) {
      if (this.list[i]!.kind !== kind) continue;
      this.list.splice(i, 1);
      i--;
      count--;
    }
  }

  clear(): void {
    this.list.length = 0;
  }

  update(race: Race, dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const h = this.list[i]!;
      h.age += dt;
      h.life -= dt;
      if (h.life <= 0) this.list.splice(i, 1);
    }
    if (this.spills && race.phase === 'running') {
      this.spill -= dt;
      if (this.spill <= 0) {
        this.spill = this.rng.range(28, 50);
        this.spillOil(race);
      }
    }
    for (const car of race.cars) {
      this.leak(race, car, dt);
      this.drive(race, car);
    }
  }

  /** The marshals have not cleaned up some oil yet: it lies on the road a little ahead of whoever the race is about. */
  private spillOil(race: Race): void {
    const ref = race.humans[0]?.car ?? race.order[0];
    if (!ref) return;
    const L = race.track.length;
    let oil = 0;
    for (const h of this.list) if (h.kind === 'oil') oil++;
    if (oil >= 2) return;
    for (let attempt = 0; attempt < 8; attempt++) {
      const s = (((ref.progress + this.rng.range(1300 * PACE, 3400 * PACE)) % L) + L) % L;
      const u = s > L / 2 ? s - L : s;
      // Not on the start straight, where the grid and the pit lane are.
      if (u > -2700 && u < 2000) continue;
      const pt = race.track.pointAt(s, this.pt);
      // Always to one side of the middle, so there is room to go round it.
      const lateral = this.rng.sign() * pt.hw * this.rng.range(0.22, 0.6);
      this.add('oil', pt.x + pt.nx * lateral, pt.y + pt.ny * lateral, OIL_RADIUS * this.rng.range(0.85, 1.2), SPILL_LIFE);
      return;
    }
  }

  /** A badly damaged car leaves a drip of oil behind it every so often. */
  private leak(race: Race, car: Car, dt: number): void {
    if (car.health >= LEAK_HEALTH || car.pitStage !== 'none' || car.speed < 120 * PACE || car.gone) {
      this.leaks[car.index] = 0;
      return;
    }
    const t = (this.leaks[car.index] ?? 0) + dt;
    if (t < LEAK_EVERY) {
      this.leaks[car.index] = t;
      return;
    }
    this.leaks[car.index] = 0;
    if (race.track.locate(car.x, car.y, car.seg, this.loc).dist > this.loc.hw) return;
    const back = car.spec.length * 0.6;
    this.add('oil', car.x - Math.cos(car.angle) * back, car.y - Math.sin(car.angle) * back, OIL_RADIUS * 0.5, DRIP_LIFE);
  }

  /** Whatever the car is driving over spins it, or breaks it a little more. */
  private drive(race: Race, car: Car): void {
    if (car.pitStage !== 'none' || car.invuln > 0 || car.slick > 0 || car.spin > 0 || car.speed < 40 * PACE || car.out !== null) return;
    const hx = car.endX(1);
    const hy = car.endY(1);
    const tx = car.endX(-1);
    const ty = car.endY(-1);
    const dx = hx - tx;
    const dy = hy - ty;
    const l2 = dx * dx + dy * dy || 1;
    for (let i = 0; i < this.list.length; i++) {
      const h = this.list[i]!;
      const t = clamp(((h.x - tx) * dx + (h.y - ty) * dy) / l2, 0, 1);
      const px = tx + dx * t - h.x;
      const py = ty + dy * t - h.y;
      const reach = h.kind === 'oil' ? h.r * 0.9 + car.spec.radius * 0.5 : h.r + car.spec.radius * 0.35;
      if (px * px + py * py >= reach * reach) continue;
      const rule = SPIN[h.kind];
      // A person loses the car completely; a computer driver catches it, and is only thrown about for a moment.
      const mild = car.human ? 1 : 0.55;
      car.startSpin(race.rng.sign(), rule.time * mild, rule.rate * (car.human ? 1 : 0.8));
      car.slick = rule.immune;
      if (rule.damage > 0) car.hurt(rule.damage);
      // A piece of debris is knocked away; oil stays where it is.
      if (h.kind === 'debris') this.list.splice(i, 1);
      race.emit({ type: 'spin', car: car.index, cause: h.kind, x: h.x, y: h.y });
      return;
    }
  }

  /**
   * A wheel torn off a car lies on the road a little behind the place where the car lost it, black, and as big as a piece of car and
   * more: it spins whoever drives over it, as any other piece does.
   */
  dropWheel(car: Car): void {
    const side = car.lostWheel >= 0 && car.lostWheel % 2 === 0 ? -1 : 1;
    const back = car.spec.length * 0.9;
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    const x = car.x - c * back - s * side * car.spec.width * 0.9;
    const y = car.y - s * back + c * side * car.spec.width * 0.9;
    this.add('debris', x, y, DEBRIS_RADIUS * 1.5, WHEEL_LIFE, '#15151a');
  }

  /**
   * What falls off a car in a heavy knock: a few pieces on the road, in the colour of the car, a little behind the spot (the car has
   * moved on) and never under the car itself. A knock that goes on for a moment sheds pieces once, not at every step of it.
   */
  fromImpact(race: Race, car: Car, x: number, y: number, strength: number): void {
    if (race.time - (this.drops[car.index] ?? -DROP_EVERY) < DROP_EVERY) return;
    this.drops[car.index] = race.time;
    const n = strength > 330 * PACE ? 2 : 1;
    const loc = race.track.locate(x, y, car.seg, this.loc);
    const pt = race.track.pointAt(loc.s, this.pt);
    for (let i = 0; i < n; i++) {
      const along = this.rng.range(-230 * PACE, -70 * PACE);
      const lateral = clamp(loc.lateral + this.rng.range(-40, 40), -pt.hw * 0.8, pt.hw * 0.8);
      const c = Math.cos(pt.angle);
      const s = Math.sin(pt.angle);
      this.add('debris', pt.x + pt.nx * lateral + c * along, pt.y + pt.ny * lateral + s * along, DEBRIS_RADIUS * this.rng.range(0.8, 1.25), DEBRIS_LIFE, car.color);
    }
  }
}
