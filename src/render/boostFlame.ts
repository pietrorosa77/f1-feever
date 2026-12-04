import { CAR_SCALE } from '../game/data';
import { SPRITE_SCALE, createCanvas } from './sprites';

/** The longest the flame of the electric boost gets, and how wide, in world units. */
const FLAME_LENGTH = 62 * CAR_SCALE;
const FLAME_WIDTH = 14 * CAR_SCALE;
/** How far the flame is tucked under the tail, so that its root is hidden by the car. */
const TUCK = 6;

const sprites = new Map<string, HTMLCanvasElement>();

/**
 * The flame as one picture, painted once for a colour: white-hot at the car, tinted in the middle and fading to nothing at the tip,
 * pointing left (towards -x) from its root at the right-hand edge. A burning car then costs one picture, not a stream of particles.
 */
function flameSprite(hot: string, cool: string): HTMLCanvasElement {
  const key = `${hot}|${cool}`;
  const cached = sprites.get(key);
  if (cached) return cached;
  const [canvas, ctx] = createCanvas(Math.ceil(FLAME_LENGTH * SPRITE_SCALE), Math.ceil(FLAME_WIDTH * SPRITE_SCALE));
  ctx.scale(SPRITE_SCALE, SPRITE_SCALE);
  const mid = FLAME_WIDTH / 2;
  /** A tongue of fire that starts at the right edge, swells quickly and tapers to a point `length` away. */
  const tongue = (length: number, half: number): void => {
    const x = FLAME_LENGTH;
    ctx.beginPath();
    ctx.moveTo(x, mid - half * 0.55);
    ctx.bezierCurveTo(x - length * 0.16, mid - half * 1.25, x - length * 0.45, mid - half * 0.85, x - length, mid);
    ctx.bezierCurveTo(x - length * 0.45, mid + half * 0.85, x - length * 0.16, mid + half * 1.25, x, mid + half * 0.55);
    ctx.closePath();
  };
  const body = ctx.createLinearGradient(FLAME_LENGTH, 0, 0, 0);
  body.addColorStop(0, 'rgba(235,248,255,0.95)');
  body.addColorStop(0.25, hot);
  body.addColorStop(0.65, cool);
  body.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = body;
  tongue(FLAME_LENGTH, mid * 0.9);
  ctx.fill();
  const core = ctx.createLinearGradient(FLAME_LENGTH, 0, FLAME_LENGTH * 0.4, 0);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(1, 'rgba(210,240,255,0)');
  ctx.fillStyle = core;
  tongue(FLAME_LENGTH * 0.62, mid * 0.45);
  ctx.fill();
  sprites.set(key, canvas);
  return canvas;
}

/**
 * Draws the flame of a car's battery boost with the middle of the car at the origin and its nose along +x, before the body so that
 * the tail covers its root. `burn` runs from 0 to 1 with how hard the battery is deployed; `override` makes it violet and longer.
 * Leaves the blending and the transparency of the context as they were.
 */
export function drawBoostFlame(ctx: CanvasRenderingContext2D, carLength: number, burn: number, override: boolean): void {
  const flicker = 0.86 + Math.random() * 0.2;
  const length = FLAME_LENGTH * (0.35 + 0.65 * burn) * (override ? 1.15 : 0.85) * flicker;
  const width = FLAME_WIDTH * (0.5 + 0.5 * burn) * (0.9 + Math.random() * 0.2);
  const alpha = ctx.globalAlpha;
  const blend = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha * (0.5 + 0.5 * burn);
  const sprite = override ? flameSprite('rgba(214,120,255,0.85)', 'rgba(150,60,255,0.5)') : flameSprite('rgba(110,205,255,0.85)', 'rgba(60,140,255,0.5)');
  // The picture is as long as the longest flame, with its root on its right edge.
  ctx.drawImage(sprite, -carLength / 2 + TUCK - length, -width / 2, length, width);
  ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = alpha;
}
