import { TAU } from '../core/math';
import { drawRoundel, fillPoly, inBody, type CarKit } from './carArt';
import { shade } from './color';

/*
 * The open-wheeler, painted in a team's colours. It is the Turbo Mayhem racer (a thin body between exposed wheels, a helmet in the
 * cockpit and a wing at each end) in the cartoon style of that game: bold colour blocks, a stripe down the nose, sponsor bars on the
 * sidepods and the driver's number on the engine cover. Positions are given as a fraction t of the length from the tail (0) to the nose
 * (1) and as multiples of the width.
 */

const DARK = '#0d0d11';
const METAL = '#15151a';

export function paintFormula(k: CarKit): void {
  const { ctx, L, W, color, livery, helmet } = k;
  const x = k.x;
  // The small details (lines, corners, bars) were drawn for a car 50 long: they grow with the car.
  const u = L / 50;

  // Wishbones from the body out to the wheels.
  ctx.strokeStyle = METAL;
  ctx.lineWidth = 0.8 * u;
  ctx.lineCap = 'round';
  for (const [t, v] of [[0.8, 0.14], [0.2, 0.23]] as const) {
    for (const s of [-1, 1]) {
      for (const d of [-0.04, 0.04]) {
        ctx.beginPath();
        ctx.moveTo(x(t + d), s * v * W);
        ctx.lineTo(x(t), s * 0.37 * W);
        ctx.stroke();
      }
    }
  }
  ctx.lineCap = 'butt';

  inBody(k, () => {
    // The nose and the engine cover in the second colour, with the sidepods' sponsor bars in the third.
    ctx.fillStyle = livery.secondary;
    ctx.fillRect(x(0.6), -0.07 * W, 0.4 * L, 0.14 * W);
    ctx.fillRect(x(0.02), -0.075 * W, 0.34 * L, 0.15 * W);
    ctx.fillStyle = livery.accent;
    for (const s of [-1, 1]) {
      ctx.fillRect(x(0.36), s * 0.2 * W - 0.5 * u, 0.18 * L, u);
      ctx.fillRect(x(0.14), s * 0.27 * W - 0.4 * u, 0.2 * L, 0.8 * u);
    }
    ctx.fillStyle = DARK;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(x(0.5), s > 0 ? 0.185 * W : -0.245 * W, 0.06 * L, 0.06 * W, 0.6 * u);
      ctx.fill();
    }
    // A bright edge along the top of the body, where the light would catch it.
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x(0.08), -0.3 * W, 0.5 * L, 0.05 * W);
  });

  // The airbox behind the driver, then the cockpit with the halo and the helmet in it.
  ctx.fillStyle = shade(color, -0.45);
  ctx.beginPath();
  ctx.roundRect(x(0.32), -0.09 * W, 0.1 * L, 0.18 * W, 1.2 * u);
  ctx.fill();
  ctx.fillStyle = '#050507';
  ctx.fillRect(x(0.405), -0.06 * W, 0.012 * L + 0.2 * u, 0.12 * W);
  ctx.fillStyle = '#08080c';
  ctx.beginPath();
  ctx.ellipse(x(0.52), 0, 0.075 * L, 0.12 * W, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = helmet;
  ctx.beginPath();
  ctx.arc(x(0.505), 0, 0.085 * W, 0, TAU);
  ctx.fill();
  ctx.fillStyle = livery.accent;
  ctx.fillRect(x(0.505) - 0.9 * u, -0.085 * W, 0.9 * u, 0.17 * W);
  ctx.fillStyle = '#1b2a3a';
  ctx.beginPath();
  ctx.ellipse(x(0.505) + 0.9 * u, 0, 0.8 * u, 1.3 * u, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#1b1b21';
  ctx.lineWidth = 0.75 * u;
  ctx.beginPath();
  ctx.moveTo(x(0.42), -0.13 * W);
  ctx.quadraticCurveTo(x(0.62), -0.12 * W, x(0.62), 0);
  ctx.quadraticCurveTo(x(0.62), 0.12 * W, x(0.42), 0.13 * W);
  ctx.stroke();

  // The front wing: a dark plane between end plates in the team's colour, and the rear wing on its pillar.
  ctx.fillStyle = METAL;
  ctx.fillRect(x(0.935), -0.46 * W, 0.05 * L, 0.92 * W);
  ctx.fillStyle = livery.accent;
  ctx.fillRect(x(0.985) - 0.7 * u, -0.46 * W, 0.7 * u, 0.92 * W);
  ctx.fillStyle = color;
  for (const s of [-1, 1]) ctx.fillRect(x(0.93), s * 0.46 * W - (s > 0 ? 1.2 * u : 0), 0.065 * L, 1.2 * u);

  ctx.fillStyle = METAL;
  ctx.fillRect(x(0.045), -0.03 * W, 0.04 * L, 0.06 * W);
  ctx.fillRect(x(-0.015), -0.44 * W, 0.075 * L, 0.88 * W);
  ctx.fillStyle = livery.accent;
  ctx.fillRect(x(-0.015), -0.44 * W, 0.7 * u, 0.88 * W);
  ctx.fillStyle = color;
  for (const s of [-1, 1]) fillPoly(ctx, [[x(-0.025), s * 0.44 * W - (s > 0 ? 1.3 * u : 0)], [x(0.075), s * 0.44 * W - (s > 0 ? 1.3 * u : 0)], [x(0.075), s * 0.44 * W + (s > 0 ? 0 : 1.3 * u)], [x(-0.025), s * 0.44 * W + (s > 0 ? 0 : 1.3 * u)]]);

  drawRoundel(ctx, k.number, x(0.19), 0, 0.17 * W);
}
