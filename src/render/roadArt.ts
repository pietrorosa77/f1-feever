import type { Hazard } from '../game/hazards';
import { shade } from './color';

const TAU = Math.PI * 2;

/** A dark, glossy puddle of oil, with a rainbow sheen: it spreads when it lands, and thins out before the marshals clear it. */
export function drawOilArt(ctx: CanvasRenderingContext2D, h: Hazard): void {
  const spread = Math.min(1, h.age / 0.35);
  const r = h.r * (0.3 + 0.7 * spread);
  const seed = h.id * 2.399;
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.globalAlpha = 0.92 * Math.min(1, h.life / 3);
  ctx.fillStyle = '#0c0a12';
  for (let i = 0; i < 6; i++) {
    const a = seed + i * 1.047;
    const k = 0.42 + 0.14 * Math.sin(seed * 3 + i * 2.3);
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, r * (0.62 + 0.12 * Math.sin(seed + i * 1.7)), r * k, a, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha *= 0.5;
  ctx.fillStyle = '#5b5fc9';
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -r * 0.2, r * 0.32, r * 0.16, -0.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#3fbf9a';
  ctx.beginPath();
  ctx.ellipse(r * 0.24, r * 0.2, r * 0.2, r * 0.09, -0.6, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** The pieces of a car that fell off in a crash: a few shards of its bodywork in its own colour, and some black carbon. */
export function drawDebrisArt(ctx: CanvasRenderingContext2D, h: Hazard): void {
  const seed = h.id * 2.399;
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(h.rot);
  ctx.globalAlpha = Math.min(1, h.life / 2);
  const pieces = 5;
  for (let i = 0; i < pieces; i++) {
    const a = seed + i * 2.3;
    const px = Math.cos(a) * h.r * 0.55;
    const py = Math.sin(a) * h.r * 0.55;
    const w = h.r * (0.62 + 0.3 * Math.sin(seed + i * 1.3));
    const t = h.r * (0.26 + 0.1 * Math.sin(seed * 2 + i));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a * 1.7);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-w / 2 + 2, -t / 2 + 3, w, t);
    ctx.fillStyle = i % 3 === 2 ? '#17171c' : i % 2 === 0 ? h.color : shade(h.color, -0.25);
    ctx.fillRect(-w / 2, -t / 2, w, t);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(-w / 2, -t / 2, w, Math.max(1, t * 0.18));
    ctx.restore();
  }
  ctx.restore();
}
