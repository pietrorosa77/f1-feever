import { TAU, clamp, lerp } from '../core/math';
import type { Car } from '../game/car';
import { CAR_SCALE, PACE } from '../game/data';
import type { Race, RaceEvent } from '../game/race';
import { SkidTrails, type Trail } from './skidMarks';
import type { ViewRect } from './trackView';

type Kind = 'smoke' | 'spark' | 'dust' | 'spray' | 'splash' | 'debris' | 'flash' | 'ring' | 'streak';

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  rot: number;
  vr: number;
  color: string;
  alpha: number;
  drag: number;
}

const MAX_PARTICLES = 1500;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
/** The particles were made for a car 50 long: the puffs and the pieces grow with the car. */
const S = CAR_SCALE;
/** How many points a car's wake keeps, how far apart in time they are (seconds), and the speed below which a car leaves none. */
const WAKE_POINTS = 14;
const WAKE_EVERY = 0.032;
const WAKE_SPEED = 260 * PACE;
/** The streaks of air that fly past a car at speed: the most there are at once, the share of the top speed they start at, and what each one is made of. */
const AIR_LINES = 90;
const AIR_FROM = 0.34;
const AIR_STRIDE = 7;

/** A soft round puff of one colour, made once: smoke and spray are drawn from it, which is cheaper than a gradient each and has no hard edge. */
const puffs = new Map<string, HTMLCanvasElement>();
function puff(color: string): HTMLCanvasElement {
  let sprite = puffs.get(color);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = 64;
    const g = sprite.getContext('2d')!;
    g.fillStyle = color;
    g.fillRect(0, 0, 64, 64);
    // The edge fades to nothing: the colour is kept and only the alpha is shaped.
    g.globalCompositeOperation = 'destination-in';
    const alpha = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    alpha.addColorStop(0, 'rgba(0,0,0,1)');
    alpha.addColorStop(0.45, 'rgba(0,0,0,0.7)');
    alpha.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = alpha;
    g.fillRect(0, 0, 64, 64);
    puffs.set(color, sprite);
  }
  return sprite;
}

export class Effects {
  private pool: Particle[] = [];
  private count = 0;
  private readonly additive: Particle[] = [];
  private readonly skids = new SkidTrails();
  /** The path of the rear wing tips of every car, which the wake behind it is drawn from. */
  private readonly wakes: { pts: Float32Array; count: number; clock: number }[] = [];
  /** The streaks of air: where each starts, which way and how far it runs, how long it has left and lives in all, and how bright it is. */
  private readonly air = new Float32Array(AIR_LINES * AIR_STRIDE);
  private airCount = 0;
  private airCredit = 0;

  clear(): void {
    this.count = 0;
    this.airCount = 0;
    this.skids.clear();
    for (const w of this.wakes) w.count = 0;
  }

  /** The tyre marks made since the last call, to be printed into the ground. */
  takeSkids(): Trail[] {
    return this.skids.take();
  }

  private spawn(kind: Kind, x: number, y: number, vx: number, vy: number, life: number, size: number, grow: number, color: string, alpha = 1, drag = 0): Particle | null {
    if (this.count >= MAX_PARTICLES) return null;
    let p = this.pool[this.count];
    if (!p) {
      p = { kind, x, y, vx, vy, life, max: life, size, grow, rot: 0, vr: 0, color, alpha, drag };
      this.pool[this.count] = p;
    } else {
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.life = life;
      p.max = life;
      p.size = size;
      p.grow = grow;
      p.rot = 0;
      p.vr = 0;
      p.color = color;
      p.alpha = alpha;
      p.drag = drag;
    }
    this.count++;
    return p;
  }

  /* ---------------------------------------------------------- event reactions */

  handle(e: RaceEvent): void {
    switch (e.type) {
      case 'impact': {
        const n = Math.min(14, Math.round(e.strength / 40));
        for (let i = 0; i < n; i++) {
          const a = Math.random() * TAU;
          const s = rnd(80, 320);
          this.spawn('spark', e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.15, 0.4), 2, 0, '#ffc857', 1, 2.5);
        }
        if (e.strength > 160) {
          for (let i = 0; i < 3; i++) this.spawn('dust', e.x, e.y, rnd(-50, 50), rnd(-50, 50), rnd(0.4, 0.8), 6 * S, 22 * S, '#c8c0b0', 0.55);
          for (let i = 0; i < 4; i++) {
            const p = this.spawn('debris', e.x, e.y, rnd(-220, 220), rnd(-220, 220), rnd(0.6, 1.2), rnd(1.5, 3) * S, 0, '#1d1d22', 1, 1.6);
            if (p) {
              p.rot = rnd(0, TAU);
              p.vr = rnd(-12, 12);
            }
          }
        }
        break;
      }
      case 'respawn':
        this.spawn('ring', e.x, e.y, 0, 0, 0.6, 14 * S, 120 * S, '#ffffff', 0.8);
        break;
      case 'out': {
        // A car that cannot go on: a burst of sparks, a cloud of dust and the pieces of the break; an empty tank is only a puff of steam.
        if (e.reason === 'fuel') {
          for (let i = 0; i < 5; i++) this.spawn('smoke', e.x + rnd(-20, 20), e.y + rnd(-20, 20), rnd(-20, 20), rnd(-20, 20), rnd(0.8, 1.4), 5 * S, 14 * S, '#e4e8ee', 0.45);
          break;
        }
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * TAU;
          const s = rnd(120, 420);
          this.spawn('spark', e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.2, 0.6), 2, 0, '#ffc857', 1, 2.2);
        }
        for (let i = 0; i < 6; i++) this.spawn('dust', e.x, e.y, rnd(-70, 70), rnd(-70, 70), rnd(0.6, 1.1), 7 * S, 26 * S, '#c8c0b0', 0.6);
        for (let i = 0; i < 8; i++) {
          const p = this.spawn('debris', e.x, e.y, rnd(-300, 300), rnd(-300, 300), rnd(0.8, 1.5), rnd(1.5, 3.5) * S, 0, '#1d1d22', 1, 1.5);
          if (p) {
            p.rot = rnd(0, TAU);
            p.vr = rnd(-14, 14);
          }
        }
        this.spawn('ring', e.x, e.y, 0, 0, 0.5, 12 * S, 150 * S, '#ffd9a0', 0.8);
        break;
      }
      case 'spin':
        // Oil flies up in dark drops, a piece of car in sparks, a slick that lost its rear on a wet road in a cloud of spray; either way the car throws up a cloud.
        if (e.cause === 'wet') {
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * TAU;
            const s = rnd(30, 150);
            this.spawn('spray', e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.5, 1), 5 * S, 20 * S, '#dbe6f3', 0.5, 1.6);
          }
        } else if (e.cause === 'oil') {
          for (let i = 0; i < 9; i++) {
            const a = Math.random() * TAU;
            const s = rnd(40, 170);
            this.spawn('smoke', e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.45, 0.9), 4 * S, 6 * S, '#15131c', 0.7, 1.8);
          }
          this.spawn('ring', e.x, e.y, 0, 0, 0.7, 10 * S, 70 * S, '#8d8fe0', 0.55);
        } else {
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * TAU;
            const s = rnd(120, 340);
            this.spawn('spark', e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.15, 0.4), 2, 0, '#ffc857', 1, 2.5);
          }
        }
        break;
      default:
        break;
    }
  }

  /* -------------------------------------------------------------------- update */

  /** `views` are the world rectangles the players are looking at: weather is only made where somebody can see it. */
  update(dt: number, race: Race, views: readonly ViewRect[], dustColor: string): void {
    // The road is wet (spray, dull smoke, faint marks) a little after the rain has started; the drops fall as it rains.
    const rain = race.wetness > 0.25;
    for (const car of race.cars) if (!car.gone) this.emitFromCar(car, dt, dustColor, rain, views);
    if (race.rain > 0.02) for (const view of views) this.emitRain(dt * race.rain, view);

    for (let i = this.count - 1; i >= 0; i--) {
      const p = this.pool[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        const last = this.pool[this.count - 1]!;
        this.pool[this.count - 1] = p;
        this.pool[i] = last;
        this.count--;
        continue;
      }
      const damp = p.drag > 0 ? Math.exp(-p.drag * dt) : 1;
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size = Math.max(0, p.size + p.grow * dt);
      p.rot += p.vr * dt;
    }
  }

  private emitFromCar(car: Car, dt: number, dustColor: string, rain: boolean, views: readonly ViewRect[]): void {
    const near = views.some((v) => car.x > v.x0 - 500 && car.x < v.x1 + 500 && car.y > v.y0 - 500 && car.y < v.y1 + 500);
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    const half = car.spec.length / 2;
    const rx = car.x - c * half * 0.62;
    const ry = car.y - s * half * 0.62;
    const lateral = car.spec.width * 0.42;

    const wheel = car.index * 2;
    if (car.skid > 0.2 && car.pitStage === 'none') {
      [-1, 1].forEach((side, k) => {
        const wx = rx - s * lateral * side;
        const wy = ry + c * lateral * side;
        this.skids.add(wheel + k, wx, wy, (0.18 + 0.3 * car.skid) * (rain ? 0.4 : 1));
        if (near && Math.random() < dt * 38 * car.skid) {
          this.spawn('smoke', wx, wy, rnd(-12, 12) - car.vx * 0.05, rnd(-12, 12) - car.vy * 0.05, rnd(0.45, 0.9), 5 * S, 16 * S, rain ? '#cdd9e6' : '#e4e4e8', 0.4 * car.skid + 0.1);
        }
      });
    } else {
      this.skids.end(wheel);
      this.skids.end(wheel + 1);
    }
    this.updateWake(car, dt, near);
    if (!near) return;

    if (car.offroad && car.speed > 130 * PACE && Math.random() < dt * 40) {
      this.spawn('dust', rx, ry, rnd(-25, 25), rnd(-25, 25), rnd(0.5, 1), 5 * S, 18 * S, dustColor, 0.45);
    }

    // A car that has lost it on oil or debris smokes from every tyre.
    if (car.spin > 0 && Math.random() < dt * 70) {
      this.spawn('smoke', car.x + rnd(-half, half) * 0.6, car.y + rnd(-half, half) * 0.6, rnd(-30, 30), rnd(-30, 30), rnd(0.5, 1), 6 * S, 18 * S, rain ? '#cdd9e6' : '#d8d8de', 0.5);
    }

    // The air rushing past a car in the slipstream of the one ahead: streaks along its flanks, going the other way.
    if (car.draft > 0.3 && car.speed > 200 * PACE && Math.random() < dt * 46 * car.draft) {
      const along = rnd(-0.2, 0.55) * car.spec.length;
      const side = (Math.random() < 0.5 ? -1 : 1) * rnd(0.7, 1.5) * car.spec.width * 0.5;
      const px = car.x + c * along - s * side;
      const py = car.y + s * along + c * side;
      this.spawn('streak', px, py, -c * car.speed * 0.9, -s * car.speed * 0.9, rnd(0.14, 0.26), 2, 0, '#bfe6ff', 0.5);
    }

    // The spray a car throws up in the rain, from behind its wheels: a cloud that hangs where the car has been.
    if (rain && car.speed > 120 * PACE && !car.offroad && car.pitStage === 'none') {
      const rate = dt * (22 + 46 * clamp(car.speed / (520 * PACE), 0, 1));
      for (const side of [-1, 1]) {
        if (Math.random() >= rate * 0.5) continue;
        const wx = rx - s * lateral * side * 0.8;
        const wy = ry + c * lateral * side * 0.8;
        this.spawn('spray', wx, wy, -c * rnd(10, 60) + rnd(-18, 18), -s * rnd(10, 60) + rnd(-18, 18), rnd(0.5, 0.95), 4 * S, rnd(26, 44) * S, '#dbe6f3', 0.26 * clamp(0.4 + car.speed / (500 * PACE), 0.4, 1), 1.4);
      }
    }

    // A car that has been knocked about smokes.
    const health = car.health;
    if (health < 0.5 && car.pitStage === 'none' && car.out === null) {
      const rate = (0.5 - health) * 90;
      if (Math.random() < dt * rate) {
        const g = 30 + 10 * Math.floor(rnd(0, 5));
        this.spawn('smoke', car.x + c * half * 0.3, car.y + s * half * 0.3, rnd(-14, 14), rnd(-14, 14), rnd(0.6, 1.2), 5 * S, 14 * S, `rgb(${g},${g},${g})`, 0.65);
      }
    }
    // A car that cannot go on smokes from the break (more at first, then a thin trail from the wreck), and a car with a wheel missing
    // or the steering gone throws sparks while it scrapes to a stop.
    if (car.out === 'wheel' || car.out === 'steering') {
      if (Math.random() < dt * (car.speed > 40 * PACE ? 60 : 24)) {
        const g = 24 + 8 * Math.floor(rnd(0, 4));
        this.spawn('smoke', car.x + rnd(-1, 1) * half * 0.5, car.y + rnd(-1, 1) * half * 0.5, rnd(-18, 18), rnd(-18, 18), rnd(0.9, 1.6), 6 * S, 16 * S, `rgb(${g},${g},${g})`, 0.7);
      }
      if (car.out === 'wheel' && car.lostWheel >= 0 && car.speed > 30 * PACE && Math.random() < dt * 70) {
        const axle = car.lostWheel < 2 ? 1 : -1;
        const side = car.lostWheel % 2 === 1 ? 1 : -1;
        this.spawn('spark', car.x + c * half * 0.6 * axle - s * lateral * side * 1.3, car.y + s * half * 0.6 * axle + c * lateral * side * 1.3, -c * rnd(60, 220) + rnd(-80, 80), -s * rnd(60, 220) + rnd(-80, 80), rnd(0.12, 0.3), 2, 0, '#ffc857', 1, 2.5);
      }
    }
    // The wheel guns at a stop.
    if (car.pitStage === 'service' && Math.random() < dt * 22) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const axle = Math.random() < 0.5 ? 1 : -1;
      this.spawn('spark', car.x + c * half * 0.6 * axle - s * lateral * side * 1.3, car.y + s * half * 0.6 * axle + c * lateral * side * 1.3, rnd(-90, 90), rnd(-90, 90), rnd(0.12, 0.25), 2, 0, '#ffe08a', 1, 2);
    }
  }

  /** Remembers where the tips of the rear wing have been, for the wake: a line behind each tip that fades away. */
  private updateWake(car: Car, dt: number, near: boolean): void {
    const wake = (this.wakes[car.index] ??= { pts: new Float32Array(WAKE_POINTS * 4), count: 0, clock: 0 });
    if (!near || car.speed < WAKE_SPEED || car.pitStage !== 'none' || car.spin > 0) {
      wake.count = 0;
      wake.clock = 0;
      return;
    }
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    const tail = car.spec.length * 0.5;
    const tip = car.spec.width * 0.44;
    const x = car.x - c * tail;
    const y = car.y - s * tail;
    wake.clock += dt;
    if (wake.count === 0 || wake.clock >= WAKE_EVERY) {
      wake.clock = 0;
      wake.pts.copyWithin(4, 0, (WAKE_POINTS - 1) * 4);
      wake.count = Math.min(WAKE_POINTS, wake.count + 1);
    }
    // The newest point is always where the car is now, so the wake stays joined to it.
    const p = wake.pts;
    p[0] = x - s * tip;
    p[1] = y + c * tip;
    p[2] = x + s * tip;
    p[3] = y - c * tip;
  }

  /**
   * The air at speed: thin streaks that appear in the view of a fast car and stay where they are in the world, long in the way the car
   * goes, so that the ground seems to rush by the faster it does. Made only for the car being followed, and only above a third of its
   * top speed: the closer to it, the more of them there are.
   */
  emitAir(dt: number, car: Car, view: ViewRect): void {
    const air = this.air;
    for (let i = this.airCount - 1; i >= 0; i--) {
      const o = i * AIR_STRIDE;
      air[o + 4] = air[o + 4]! - dt;
      if (air[o + 4]! > 0) continue;
      this.airCount--;
      const last = this.airCount * AIR_STRIDE;
      for (let k = 0; k < AIR_STRIDE; k++) air[o + k] = air[last + k]!;
    }
    const speed = car.speed;
    const amount = clamp((speed / car.base.topSpeed - AIR_FROM) / (1 - AIR_FROM), 0, 1);
    if (amount <= 0 || car.pitStage !== 'none' || car.spin > 0) {
      this.airCredit = 0;
      return;
    }
    const dx = car.vx / speed;
    const dy = car.vy / speed;
    this.airCredit = Math.min(this.airCredit + dt * (16 + 110 * amount * amount), 3);
    while (this.airCredit >= 1) {
      this.airCredit -= 1;
      if (this.airCount >= AIR_LINES) break;
      const x = lerp(view.x0, view.x1, Math.random());
      const y = lerp(view.y0, view.y1, Math.random());
      // Not on top of the car, where it would only hide it.
      if (Math.hypot(x - car.x, y - car.y) < car.spec.length * 1.2) continue;
      const len = speed * rnd(0.05, 0.1);
      const life = rnd(0.28, 0.55);
      const o = this.airCount++ * AIR_STRIDE;
      air[o] = x;
      air[o + 1] = y;
      air[o + 2] = dx * len;
      air[o + 3] = dy * len;
      air[o + 4] = life;
      air[o + 5] = life;
      air[o + 6] = (0.1 + 0.2 * Math.random()) * (0.45 + 0.55 * amount);
    }
  }

  /** Drops landing on the road in view: little rings that open and fade. */
  private emitRain(dt: number, view: ViewRect): void {
    const w = view.x1 - view.x0;
    const h = view.y1 - view.y0;
    let n = (w * h * dt) / 9000;
    while (n > 0) {
      if (n < 1 && Math.random() >= n) break;
      n--;
      this.spawn('splash', view.x0 + Math.random() * w, view.y0 + Math.random() * h, 0, 0, rnd(0.18, 0.34), 0.6, rnd(18, 28), '#dbe9f7', 0.55);
    }
  }

  /* --------------------------------------------------------------------- draw */

  /** The bright particles, for night mode to light the dark with: where, how far it shines, how brightly and in what colour. */
  eachGlow(view: ViewRect, fn: (x: number, y: number, radius: number, brightness: number, color: string) => void): void {
    const m = 200;
    for (let i = 0; i < this.count; i++) {
      const p = this.pool[i]!;
      if (p.kind !== 'spark') continue;
      if (p.x < view.x0 - m || p.x > view.x1 + m || p.y < view.y0 - m || p.y > view.y1 + m) continue;
      const brightness = Math.min(1, p.life * 4) * 0.8;
      if (brightness > 0.05) fn(p.x, p.y, 26, brightness, p.color);
    }
  }

  drawParticles(ctx: CanvasRenderingContext2D, view: ViewRect): void {
    const m = 80;
    const additive = this.additive;
    additive.length = 0;
    for (let i = 0; i < this.count; i++) {
      const p = this.pool[i]!;
      if (p.x < view.x0 - m || p.x > view.x1 + m || p.y < view.y0 - m || p.y > view.y1 + m) continue;
      switch (p.kind) {
        case 'smoke':
        case 'dust':
        case 'spray': {
          const t = 1 - p.life / p.max;
          ctx.globalAlpha = p.alpha * (1 - t) * Math.min(1, t * 6 + 0.35);
          // The sprite is a puff 64 pixels across, drawn as big as the particle is.
          ctx.drawImage(puff(p.color), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
          break;
        }
        case 'debris': {
          ctx.globalAlpha = Math.min(1, p.life * 2);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
          ctx.restore();
          break;
        }
        default:
          additive.push(p);
      }
    }

    ctx.globalCompositeOperation = 'lighter';
    for (const p of additive) {
      const t = 1 - p.life / p.max;
      switch (p.kind) {
        case 'flash': {
          ctx.globalAlpha = p.alpha * (1 - t);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.1, p.size), 0, TAU);
          ctx.fill();
          break;
        }
        case 'ring':
        case 'splash': {
          ctx.globalAlpha = p.alpha * (1 - t);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.kind === 'splash' ? 0.9 : 1 + 4 * (1 - t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.stroke();
          break;
        }
        case 'spark': {
          ctx.globalAlpha = Math.min(1, p.life * 5);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          ctx.stroke();
          break;
        }
        case 'streak': {
          ctx.globalAlpha = p.alpha * Math.min(1, p.life * 8) * (1 - t * 0.5);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 0.075, p.y + p.vy * 0.075);
          ctx.stroke();
          break;
        }
        default:
          break;
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /** The streaks of air (see `emitAir`), over the ground and under the cars. `rgb` is their colour, `width` how thick they are in world units. */
  drawAir(ctx: CanvasRenderingContext2D, view: ViewRect, rgb: string, width: number): void {
    if (this.airCount === 0) return;
    const air = this.air;
    const m = 160;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    for (let i = 0; i < this.airCount; i++) {
      const o = i * AIR_STRIDE;
      const x = air[o]!;
      const y = air[o + 1]!;
      if (x < view.x0 - m || x > view.x1 + m || y < view.y0 - m || y > view.y1 + m) continue;
      const life = air[o + 4]!;
      const max = air[o + 5]!;
      // In and out quickly, so a streak is never seen to pop.
      const fade = Math.min(1, life / 0.12, (max - life) / 0.08 + 0.05);
      ctx.strokeStyle = `rgba(${rgb},${(air[o + 6]! * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + air[o + 2]!, y + air[o + 3]!);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * The wake behind each fast car: a faint line behind each tip of its rear wing, like the vortices the wing leaves in the air. It is
   * brighter the faster the car goes, and blue (violet in Override) while the car deploys its battery.
   */
  drawWakes(ctx: CanvasRenderingContext2D, view: ViewRect, race: Race): void {
    const m = 120;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const car of race.cars) {
      const wake = this.wakes[car.index];
      if (!wake || wake.count < 2) continue;
      if (car.x < view.x0 - m || car.x > view.x1 + m || car.y < view.y0 - m || car.y > view.y1 + m) continue;
      const power = clamp((car.speed - WAKE_SPEED) / (320 * PACE), 0, 1);
      const boosting = car.boost > 0.2;
      const wet = race.wetness > 0.5;
      const rgb = boosting ? (car.overtake ? '214,140,255' : '120,225,255') : wet ? '220,232,246' : '255,255,255';
      const alpha = (wet ? 0.1 : 0.07) + 0.16 * power + (boosting ? 0.22 * car.boost : 0);
      ctx.lineWidth = (boosting ? 3.2 : 2.2) * (S / 2.2) * (1 + (boosting ? car.boost : 0));
      const last = wake.count - 1;
      for (let side = 0; side < 2; side++) {
        const p = wake.pts;
        const x0 = p[side * 2]!;
        const y0 = p[side * 2 + 1]!;
        const x1 = p[last * 4 + side * 2]!;
        const y1 = p[last * 4 + side * 2 + 1]!;
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, `rgba(${rgb},${alpha})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        for (let i = 1; i <= last; i++) ctx.lineTo(p[i * 4 + side * 2]!, p[i * 4 + side * 2 + 1]!);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/* -------------------------------------------------------------- rain on the lens */

const STREAKS = 150;
const streakX = new Float32Array(STREAKS);
const streakY = new Float32Array(STREAKS);
const streakLen = new Float32Array(STREAKS);
const streakSpeed = new Float32Array(STREAKS);
for (let i = 0; i < STREAKS; i++) {
  streakX[i] = Math.random();
  streakY[i] = Math.random();
  streakLen[i] = 0.6 + Math.random() * 0.8;
  streakSpeed[i] = 0.75 + Math.random() * 0.6;
}

/** Streaks of rain falling across the screen, slanted by the wind: drawn over the picture of the world, in pixels. `amount` is how hard it rains, from 0 to 1. */
export function drawRainOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, time: number, k: number, amount = 1): void {
  if (amount < 0.01) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(205,222,240,${(0.34 * Math.min(1, 0.3 + amount)).toFixed(3)})`;
  ctx.lineWidth = Math.max(1, 1.3 * k);
  ctx.beginPath();
  const slant = 0.3;
  const len = 34 * k;
  const n = Math.ceil(STREAKS * amount);
  for (let i = 0; i < n; i++) {
    const fall = (time * 1.45 * streakSpeed[i]! + streakY[i]!) % 1;
    const y = fall * (h + len * 2) - len;
    const x = (((streakX[i]! * (w + h * slant) - fall * h * slant * 0.2) % (w + h * slant)) + w + h * slant) % (w + h * slant) - h * slant * 0.5;
    const l = len * streakLen[i]!;
    ctx.moveTo(x, y);
    ctx.lineTo(x - l * slant, y + l);
  }
  ctx.stroke();
  // The sky is dull: a cool tint over everything, darker at the edges.
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, `rgba(40,58,82,${(0.12 * amount).toFixed(3)})`);
  g.addColorStop(1, `rgba(20,32,52,${(0.34 * amount).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** The edges of the picture darken as a car goes flat out: the faster, the more, and the middle of the road stays clear. `speed` is the share of the top speed. */
export function drawSpeedVignette(ctx: CanvasRenderingContext2D, w: number, h: number, speed: number): void {
  const amount = clamp((speed - 0.5) / 0.5, 0, 1);
  if (amount < 0.02) return;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${(0.36 * amount * amount).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
