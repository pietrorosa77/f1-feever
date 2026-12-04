import { clamp, closestSegmentPoints, makeSegmentClosest } from '../core/math';
import type { Car } from './car';
import type { Track, TrackLocation } from './track';
import { TUNING } from './tuning';

const scratch = makeSegmentClosest();

const CAR_RESTITUTION = 0.35;
const CAR_FRICTION = 0.3;

export interface Contact {
  x: number;
  y: number;
  speed: number;
  touched: boolean;
}

export const makeContact = (): Contact => ({ x: 0, y: 0, speed: 0, touched: false });

/** Capsule vs capsule. Returns the closing speed along the contact normal, or 0 when nothing happened. */
export function collideCars(a: Car, b: Car, out: Contact): number {
  const reach = a.spec.half + a.spec.radius + b.spec.half + b.spec.radius;
  const ddx = b.x - a.x;
  const ddy = b.y - a.y;
  if (ddx * ddx + ddy * ddy > reach * reach) return 0;

  const ac = Math.cos(a.angle);
  const as = Math.sin(a.angle);
  const bc = Math.cos(b.angle);
  const bs = Math.sin(b.angle);
  const ah = a.spec.half;
  const bh = b.spec.half;
  closestSegmentPoints(
    a.x + ac * ah, a.y + as * ah, a.x - ac * ah, a.y - as * ah,
    b.x + bc * bh, b.y + bs * bh, b.x - bc * bh, b.y - bs * bh,
    scratch,
  );
  const rsum = a.spec.radius + b.spec.radius;
  if (scratch.d2 >= rsum * rsum) return 0;

  const dist = Math.sqrt(scratch.d2);
  let nx: number;
  let ny: number;
  if (dist > 1e-4) {
    nx = (scratch.c2x - scratch.c1x) / dist;
    ny = (scratch.c2y - scratch.c1y) / dist;
  } else {
    const l = Math.hypot(ddx, ddy);
    if (l > 1e-6) {
      nx = ddx / l;
      ny = ddy / l;
    } else {
      // Exactly stacked cars: push apart sideways so they can always separate.
      nx = -as;
      ny = ac;
    }
  }
  const pen = rsum - dist;
  const invA = 1 / a.spec.mass;
  const invB = 1 / b.spec.mass;
  const invSum = invA + invB;
  const move = pen * 0.8;
  a.x -= nx * move * (invA / invSum);
  a.y -= ny * move * (invA / invSum);
  b.x += nx * move * (invB / invSum);
  b.y += ny * move * (invB / invSum);

  const cx = scratch.c1x + nx * (a.spec.radius - pen / 2);
  const cy = scratch.c1y + ny * (a.spec.radius - pen / 2);
  out.x = cx;
  out.y = cy;

  const rax = cx - a.x;
  const ray = cy - a.y;
  const rbx = cx - b.x;
  const rby = cy - b.y;
  const rvx = b.vx - b.w * rby - (a.vx - a.w * ray);
  const rvy = b.vy + b.w * rbx - (a.vy + a.w * rax);
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return 0;

  const Ia = a.spec.inertia;
  const Ib = b.spec.inertia;
  const raN = rax * ny - ray * nx;
  const rbN = rbx * ny - rby * nx;
  const kN = invSum + (raN * raN) / Ia + (rbN * rbN) / Ib;
  const j = (-(1 + CAR_RESTITUTION) * vn) / kN;
  a.vx -= nx * j * invA;
  a.vy -= ny * j * invA;
  a.w -= (raN * j) / Ia;
  b.vx += nx * j * invB;
  b.vy += ny * j * invB;
  b.w += (rbN * j) / Ib;

  const tx = -ny;
  const ty = nx;
  const vt = rvx * tx + rvy * ty;
  const raT = rax * ty - ray * tx;
  const rbT = rbx * ty - rby * tx;
  const kT = invSum + (raT * raT) / Ia + (rbT * rbT) / Ib;
  const maxF = CAR_FRICTION * j;
  const jt = clamp(-vt / kT, -maxF, maxF);
  a.vx -= tx * jt * invA;
  a.vy -= ty * jt * invA;
  a.w -= (raT * jt) / Ia;
  b.vx += tx * jt * invB;
  b.vy += ty * jt * invB;
  b.w += (rbT * jt) / Ib;

  out.speed = -vn;
  return -vn;
}

function wallEnd(car: Car, sign: number, track: Track, loc: TrackLocation, out: Contact): number {
  const ex = car.endX(sign);
  const ey = car.endY(sign);
  track.locate(ex, ey, car.seg, loc);
  const r = car.spec.radius;
  const over = loc.dist + r - loc.barrier;
  if (over <= 0) return 0;

  let nx = loc.cx - ex;
  let ny = loc.cy - ey;
  const l = Math.hypot(nx, ny);
  if (l < 1e-6) return 0;
  nx /= l;
  ny /= l;
  car.x += nx * over;
  car.y += ny * over;
  out.touched = true;

  const cx = ex + nx * over - nx * r;
  const cy = ey + ny * over - ny * r;
  out.x = cx;
  out.y = cy;
  const rax = cx - car.x;
  const ray = cy - car.y;
  const vcx = car.vx - car.w * ray;
  const vcy = car.vy + car.w * rax;
  const vn = vcx * nx + vcy * ny;
  if (vn >= 0) return 0;

  const invM = 1 / car.spec.mass;
  const I = car.spec.inertia;
  const raN = rax * ny - ray * nx;
  const kN = invM + (raN * raN) / I;
  const j = (-(1 + TUNING.wallRestitution) * vn) / kN;
  car.vx += nx * j * invM;
  car.vy += ny * j * invM;
  car.w += (raN * j) / I;

  const tx = -ny;
  const ty = nx;
  const vt = vcx * tx + vcy * ty;
  const raT = rax * ty - ray * tx;
  const kT = invM + (raT * raT) / I;
  const maxF = TUNING.wallFriction * j;
  const jt = clamp(-vt / kT, -maxF, maxF);
  car.vx += tx * jt * invM;
  car.vy += ty * jt * invM;
  car.w += (raT * jt) / I;
  return -vn;
}

/** Keep both capsule ends inside the barriers. Returns the strongest impact speed. */
export function collideWalls(car: Car, track: Track, loc: TrackLocation, out: Contact): number {
  out.touched = false;
  const front = wallEnd(car, 1, track, loc, out);
  const rear = wallEnd(car, -1, track, loc, out);
  return Math.max(front, rear);
}
