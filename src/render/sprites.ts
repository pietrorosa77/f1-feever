import { TAU, clamp } from '../core/math';
import { Rng } from '../core/rng';
import { CAR_MODEL } from '../game/data';
import type { Driver, Livery, Team } from '../game/roster';
import { drawRoundel, polyPath, type CarKit, type Pt } from './carArt';
import { paintFormula } from './carPaint';
import { rgba, shade } from './color';

export { rgba, shade };

export function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext('2d')!];
}

/* ----------------------------------------------------------------- textures */

/** Seamless speckled texture used for ground, shoulder and tarmac. */
export function makeNoiseTile(base: string, specks: string[], seed: number, size = 256, count = 1100, blobs = 18): HTMLCanvasElement {
  const rng = new Rng(seed);
  const [cv, ctx] = createCanvas(size, size);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const wrapped = (x: number, y: number, r: number, draw: (px: number, py: number) => void): void => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px + r < 0 || py + r < 0 || px - r > size || py - r > size) continue;
        draw(px, py);
      }
    }
  };

  for (let i = 0; i < blobs; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(30, 80);
    const color = rng.pick(specks);
    wrapped(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, rgba(color, 0.22));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < count; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const s = rng.range(0.8, 2.6);
    ctx.globalAlpha = rng.range(0.25, 0.75);
    ctx.fillStyle = rng.pick(specks);
    wrapped(x, y, s, (px, py) => ctx.fillRect(px, py, s, s));
  }
  ctx.globalAlpha = 1;
  return cv;
}

/* --------------------------------------------------------------------- cars */

export const SPRITE_SCALE = 2;
const SPRITE_PAD = 8;

/** Who a car belongs to, for painting it: the team's colours, the driver's helmet and number. */
export interface CarLook {
  /** A key for the sprite: the driver, in the team he drives for (in a career a driver changes team, and a code can pass to another driver). */
  key: string;
  number: number;
  livery: Livery;
  helmet: string;
}

export const lookOf = (team: Team, driver: Driver): CarLook => ({ key: `${driver.code}|${team.id}|${driver.number}|${driver.helmet}`, number: driver.number, livery: team.livery, helmet: driver.helmet });

/** The outline from the tail (t = 0) to the nose (t = 1) as [t, half width as a fraction of the car's half width]. */
const PROFILE: [number, number][] = [[0, 0.28], [0.08, 0.4], [0.2, 0.48], [0.36, 0.6], [0.5, 0.58], [0.62, 0.42], [0.75, 0.3], [0.9, 0.22], [1, 0.16]];
const WHEEL = { len: 0.27, wid: 0.27, axle: 0.3, track: 0.5 };
const L = CAR_MODEL.length;
const W = CAR_MODEL.width;

/** The outline of a car: a closed loop around the middle of the car, starting at the tail and going over the nose. */
function bodyLoop(): Pt[] {
  const pts = PROFILE.map(([t, f]): Pt => [-L / 2 + t * L, (f * W) / 2]);
  return [...pts.map(([x, y]): Pt => [x, -y]), ...pts.slice().reverse().map(([x, y]): Pt => [x, y])];
}

function traceBody(ctx: CanvasRenderingContext2D): void {
  const loop = bodyLoop();
  ctx.beginPath();
  // A smooth curve through the middle of every edge, with the points of the loop as its controls.
  const n = loop.length;
  const first = loop[n - 1]!;
  const second = loop[0]!;
  ctx.moveTo((first[0] + second[0]) / 2, (first[1] + second[1]) / 2);
  for (let i = 0; i < n; i++) {
    const p = loop[i]!;
    const q = loop[(i + 1) % n]!;
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.closePath();
}

/** Traces the outline of the car as the current path, with the car's middle at the origin and its nose along +x. */
export function traceCarBody(ctx: CanvasRenderingContext2D): void {
  traceBody(ctx);
}

/** The body and the four wheels as one path, for a shadow that follows the shape of the car. */
function traceCarShadow(ctx: CanvasRenderingContext2D): void {
  traceBody(ctx);
  const wl = WHEEL.len * L;
  const ww = WHEEL.wid * W;
  for (const axle of [1, -1]) {
    for (const side of [1, -1]) {
      ctx.roundRect(axle * WHEEL.axle * L - wl / 2, side * WHEEL.track * W - ww / 2, wl, ww, ww * 0.3);
    }
  }
}

const carCache = new Map<string, HTMLCanvasElement>();
export const carSpriteSize = (): { w: number; h: number } => ({ w: L + SPRITE_PAD * 2, h: W + SPRITE_PAD * 2 });

/** Paints a car without its wheels, with its middle at the origin and its nose along +x, in world units. */
export function paintCarBody(ctx: CanvasRenderingContext2D, look: CarLook): void {
  const color = look.livery.primary;
  const g = ctx.createLinearGradient(0, -W / 2, 0, W / 2);
  g.addColorStop(0, shade(color, -0.3));
  g.addColorStop(0.32, shade(color, 0.2));
  g.addColorStop(0.68, shade(color, 0.06));
  g.addColorStop(1, shade(color, -0.36));
  traceBody(ctx);
  ctx.fillStyle = g;
  ctx.fill();
  const kit: CarKit = { ctx, L, W, color, number: look.number, livery: look.livery, helmet: look.helmet, x: (t) => -L / 2 + t * L, body: () => traceBody(ctx) };
  paintFormula(kit);
  traceBody(ctx);
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.lineWidth = 0.9 * (L / 50);
  ctx.stroke();
}

export function getCarSprite(look: CarLook, scale: number = SPRITE_SCALE): HTMLCanvasElement {
  const key = `${look.key}|${scale}`;
  const cached = carCache.get(key);
  if (cached) return cached;
  const size = carSpriteSize();
  const [cv, ctx] = createCanvas(size.w * scale, size.h * scale);
  ctx.scale(scale, scale);
  ctx.translate(size.w / 2, size.h / 2);
  paintCarBody(ctx, look);
  carCache.set(key, cv);
  return cv;
}

/** How far the front wheels turn either way, in steps: a car's steering is shown in nine positions. */
export const STEER_LEVELS = 4;
/** The full lock of the front wheels, in radians. */
const WHEEL_LOCK = 0.5;

/** The room the wheels and the shadow of a car need around its middle. */
function carUnderSize(): { w: number; h: number } {
  const wl = WHEEL.len * L;
  const ww = WHEEL.wid * W;
  const sin = Math.sin(WHEEL_LOCK);
  const cos = Math.cos(WHEEL_LOCK);
  const halfL = WHEEL.axle * L + (wl * cos + ww * sin) / 2 + 2;
  const halfW = WHEEL.track * W + (wl * sin + ww * cos) / 2 + 2;
  const body = carSpriteSize();
  return { w: Math.max(body.w, halfL * 2), h: Math.max(body.h, halfW * 2) };
}

const underCache = new Map<string, HTMLCanvasElement>();

function underSprite(key: string, scale: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const cached = underCache.get(key);
  if (cached) return cached;
  const size = carUnderSize();
  const [cv, ctx] = createCanvas(size.w * scale, size.h * scale);
  ctx.scale(scale, scale);
  ctx.translate(size.w / 2, size.h / 2);
  paint(ctx);
  underCache.set(key, cv);
  return cv;
}

/** The four wheels as one picture, the front pair turned by `level` steps (-STEER_LEVELS to STEER_LEVELS); a wheel torn off (0 to 3, front pair first) is not there. */
export function getWheelSprite(level: number, tyre: string, scale: number = SPRITE_SCALE, lost = -1): HTMLCanvasElement {
  return underSprite(`wheels|${level}|${tyre}|${scale}|${lost}`, scale, (ctx) => {
    const wl = WHEEL.len * L;
    const ww = WHEEL.wid * W;
    for (const axle of [1, -1]) {
      for (const side of [1, -1]) {
        if (lost === (axle === 1 ? 0 : 2) + (side === 1 ? 1 : 0)) continue;
        ctx.save();
        ctx.translate(axle * WHEEL.axle * L, side * WHEEL.track * W);
        if (axle === 1) ctx.rotate((level / STEER_LEVELS) * WHEEL_LOCK);
        ctx.fillStyle = '#121214';
        ctx.beginPath();
        ctx.roundRect(-wl / 2, -ww / 2, wl, ww, ww * 0.3);
        ctx.fill();
        // The colour of the compound on the sidewall, as on a real tyre: a stripe the length of the tread.
        ctx.fillStyle = tyre;
        ctx.beginPath();
        ctx.roundRect(-wl * 0.34, -ww * 0.12, wl * 0.68, ww * 0.24, ww * 0.12);
        ctx.fill();
        ctx.restore();
      }
    }
  });
}

/** The soft shadow of the body and the wheels together, as it falls on the ground. */
function getShadowSprite(scale: number = SPRITE_SCALE): HTMLCanvasElement {
  return underSprite(`shadow|${scale}`, scale, (ctx) => {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    traceCarShadow(ctx);
    ctx.fill();
  });
}

/** Draws the shadow of a car, with its middle at the origin and its nose along +x. */
export function drawCarShadow(ctx: CanvasRenderingContext2D): void {
  const size = carUnderSize();
  ctx.drawImage(getShadowSprite(), -size.w / 2, -size.h / 2, size.w, size.h);
}

/** Makes the pictures a race will need up front, so that none of them has to be painted in the middle of a frame. */
export function prepareCarSprites(looks: readonly CarLook[], tyres: readonly string[]): void {
  for (const look of looks) getCarSprite(look);
  getShadowSprite();
  for (let level = -STEER_LEVELS; level <= STEER_LEVELS; level++) for (const t of tyres) getWheelSprite(level, t);
}

/** Draws wheels and body at the origin, nose pointing +x, in world units. Rotate/translate the context first. A wheel torn off (see `getWheelSprite`) is left out. */
export function drawCarSprite(ctx: CanvasRenderingContext2D, look: CarLook, steer: number, tyre: string, spriteScale: number = SPRITE_SCALE, lost = -1): void {
  const level = Math.round(clamp(steer, -1, 1) * STEER_LEVELS);
  const under = carUnderSize();
  ctx.drawImage(getWheelSprite(level, tyre, spriteScale, lost), -under.w / 2, -under.h / 2, under.w, under.h);
  const size = carSpriteSize();
  ctx.drawImage(getCarSprite(look, spriteScale), -size.w / 2, -size.h / 2, size.w, size.h);
}

/** A picture of a car for the menus, as a data URL: `px` wide. */
export function carPreviewUrl(look: CarLook, px = 240, tyre = '#ffd23f'): string {
  const height = Math.round(px * 0.55);
  const [cv, ctx] = createCanvas(px, height);
  const reach = Math.max(W / 2, (WHEEL.track + WHEEL.wid / 2) * W);
  const scale = Math.min((px * 0.82) / L, (height * 0.46) / reach);
  ctx.translate(px / 2, height / 2);
  ctx.scale(scale, scale);
  drawCarSprite(ctx, look, 0, tyre, Math.min(10, Math.ceil(scale * 1.5)));
  return cv.toDataURL();
}

/** A driver's helmet seen from the side, for the menus, as a data URL: the colour of the driver, the stripe of the team, the number. */
export function helmetUrl(team: Team, driver: Driver, px = 120): string {
  const [cv, ctx] = createCanvas(px, px);
  const s = px / 100;
  ctx.scale(s, s);
  ctx.translate(50, 54);
  // The shell.
  const g = ctx.createRadialGradient(-14, -18, 4, 0, 0, 46);
  g.addColorStop(0, shade(driver.helmet, 0.35));
  g.addColorStop(0.55, driver.helmet);
  g.addColorStop(1, shade(driver.helmet, -0.4));
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(4, 42, 34, 7, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-40, 14);
  ctx.bezierCurveTo(-46, -34, -10, -48, 14, -44);
  ctx.bezierCurveTo(36, -40, 48, -14, 46, 8);
  ctx.lineTo(48, 28);
  ctx.quadraticCurveTo(30, 40, -8, 38);
  ctx.quadraticCurveTo(-34, 36, -40, 14);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.clip();
  // The team's stripes.
  ctx.fillStyle = team.livery.primary;
  ctx.fillRect(-60, -6, 130, 9);
  ctx.fillStyle = team.livery.accent;
  ctx.fillRect(-60, 5, 130, 4);
  ctx.restore();
  // The visor.
  const v = ctx.createLinearGradient(0, -22, 0, 10);
  v.addColorStop(0, '#2a3a4a');
  v.addColorStop(0.5, '#0b141d');
  v.addColorStop(1, '#25384a');
  ctx.fillStyle = v;
  ctx.beginPath();
  ctx.moveTo(4, -22);
  ctx.bezierCurveTo(24, -30, 46, -20, 47, -2);
  ctx.lineTo(46, 12);
  ctx.quadraticCurveTo(24, 18, 2, 10);
  ctx.quadraticCurveTo(-2, -6, 4, -22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(12, -19);
  ctx.quadraticCurveTo(30, -22, 41, -10);
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.8)';
  ctx.font = 'italic 900 15px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(driver.number), -18, 31);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-40, 14);
  ctx.bezierCurveTo(-46, -34, -10, -48, 14, -44);
  ctx.bezierCurveTo(36, -40, 48, -14, 46, 8);
  ctx.lineTo(48, 28);
  ctx.quadraticCurveTo(30, 40, -8, 38);
  ctx.quadraticCurveTo(-34, 36, -40, 14);
  ctx.stroke();
  return cv.toDataURL();
}

export { drawRoundel, polyPath };
