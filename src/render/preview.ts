import { THEMES } from '../game/data';
import { TrackPoint, type Track } from '../game/track';

function ring(ctx: CanvasRenderingContext2D, track: Track, left: (i: number) => number, right: (i: number) => number): void {
  ctx.beginPath();
  for (let i = 0; i < track.n; i++) {
    const x = track.x[i]! + track.nx[i]! * left(i);
    const y = track.y[i]! + track.ny[i]! * left(i);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  for (let i = 0; i < track.n; i++) {
    const x = track.x[i]! - track.nx[i]! * right(i);
    const y = track.y[i]! - track.ny[i]! * right(i);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** A small top-down map of a circuit in its theme colours: the road, the start line, the pit lane and the grandstands. */
export function drawTrackPreview(canvas: HTMLCanvasElement, track: Track): void {
  const ctx = canvas.getContext('2d')!;
  const theme = THEMES[track.theme];
  const b = track.bounds;
  const pad = 70;
  const scale = Math.min(canvas.width / (b.maxX - b.minX + pad * 2), canvas.height / (b.maxY - b.minY + pad * 2));

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(b.minX + b.maxX) / 2, -(b.minY + b.maxY) / 2);

  ctx.fillStyle = theme.shoulder;
  ring(ctx, track, (i) => track.hw[i]! + track.shL[i]!, (i) => track.hw[i]! + track.shR[i]!);
  ctx.fill('evenodd');
  ctx.fillStyle = theme.road;
  ring(ctx, track, (i) => track.hw[i]!, (i) => track.hw[i]!);
  ctx.fill('evenodd');

  // The grandstands.
  ctx.fillStyle = '#c2c7d1';
  for (const item of track.scenery) {
    if (item.kind !== 'stand') continue;
    ctx.save();
    ctx.translate(item.x, item.y);
    ctx.rotate(item.rot);
    ctx.fillRect(-150, -34, 300, 68);
    ctx.restore();
  }

  ctx.strokeStyle = theme.centerLine;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.5 / scale;
  ctx.setLineDash([6 / scale, 7 / scale]);
  ctx.beginPath();
  for (let i = 0; i < track.n; i++) {
    if (i === 0) ctx.moveTo(track.x[i]!, track.y[i]!);
    else ctx.lineTo(track.x[i]!, track.y[i]!);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // The pit lane: a yellow line beside the start straight.
  const pit = track.pit;
  if (pit) {
    const p = new TrackPoint();
    ctx.strokeStyle = '#ffb21a';
    ctx.lineWidth = 3 / scale;
    ctx.beginPath();
    for (let u = pit.entry; u <= pit.exit; u += 60) {
      track.pointAt(u, p);
      const d = pit.side * (p.hw + pit.laneOffset);
      if (u === pit.entry) ctx.moveTo(p.x + p.nx * d, p.y + p.ny * d);
      else ctx.lineTo(p.x + p.nx * d, p.y + p.ny * d);
    }
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(track.x[0]!, track.y[0]!);
  ctx.rotate(Math.atan2(track.sdy[0]!, track.sdx[0]!));
  const hw = track.hw[0]!;
  const rows = 6;
  const cell = (hw * 2) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#111111';
      ctx.fillRect(-cell + c * cell, -hw + r * cell, cell, cell);
    }
  }
  ctx.restore();
  ctx.restore();
}
