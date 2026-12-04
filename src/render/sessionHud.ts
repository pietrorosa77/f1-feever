import { clamp } from '../core/math';
import type { Car } from '../game/car';
import { TYRES } from '../game/data';
import { BOOST_COLOR, PIT_COLOR, PURPLE, bar, formatLap, hudScale, panel, text, textWidth, type HudState } from './hud';

/*
 * What a qualifying session adds to the screen: the clock and the position of the player, the timing tower in place of the standings
 * of a race, a pill that says what the lap being driven is, and, while the car waits in its bay, the pit wall's traffic monitor: how
 * many cars are out, how soon each of them is at the pit exit, and when the player's own car would be there. It is drawn after the HUD
 * of the race (see `RaceView`), over the room the race's own position panel and standings leave.
 */

const FONT = '"Segoe UI", "Trebuchet MS", Arial, sans-serif';
const GREEN = '#7dff9a';
const AMBER = PIT_COLOR;
const RED = '#ff6b5a';

/** The clock of a session as the timing screens show it: minutes and seconds. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function drawSessionHud(ctx: CanvasRenderingContext2D, W: number, H: number, s: HudState): void {
  const t = s.touch;
  const k = t ? t.k : hudScale(W, H);
  ctx.save();
  drawPosition(ctx, k, s);
  if (!t) drawTower(ctx, W, k, s);
  drawLapPill(ctx, W, k, s);
  if (s.own && s.focus.pitStage === 'garage' && s.race.phase === 'running') drawMonitor(ctx, W, H, k, s, !!t);
  ctx.restore();
}

/** The clock and the position of the car being followed: top left, where a race has its position. */
function drawPosition(ctx: CanvasRenderingContext2D, k: number, s: HudState): void {
  const { race, focus } = s;
  const x = 16 * k;
  const y = 16 * k;
  panel(ctx, x, y, 244 * k, 104 * k, 12 * k);
  ctx.fillStyle = focus.color;
  ctx.beginPath();
  ctx.roundRect(x + 3 * k, y + 10 * k, 4 * k, 84 * k, 2 * k);
  ctx.fill();
  text(ctx, 'POS', x + 18 * k, y + 22 * k, 13 * k, 'rgba(255,255,255,0.6)');
  text(ctx, String(focus.position), x + 18 * k, y + 80 * k, 62 * k, '#ffffff');
  const nw = ctx.measureText(String(focus.position)).width;
  text(ctx, `/${race.cars.length}`, x + 24 * k + nw, y + 80 * k, 16 * k, 'rgba(255,255,255,0.65)');

  const cx = x + 178 * k;
  const left = race.timeLeft;
  text(ctx, 'QUALIFYING', cx, y + 24 * k, 13 * k, 'rgba(255,255,255,0.7)', 'center');
  if (race.chequered) {
    text(ctx, 'FLAG', cx, y + 56 * k, 30 * k, '#ffffff', 'center');
  } else {
    text(ctx, clock(left), cx, y + 56 * k, 32 * k, left < 30 ? RED : '#ffffff', 'center');
  }
  const best = focus.quali?.best ?? Infinity;
  text(ctx, Number.isFinite(best) ? formatLap(best) : 'NO TIME YET', cx, y + 80 * k, 12 * k, Number.isFinite(best) ? '#9fe3ff' : 'rgba(255,255,255,0.55)', 'center');
  // The share of the session that is gone.
  const share = clamp(race.time / race.sessionLength, 0, 1);
  bar(ctx, x + 18 * k, y + 92 * k, 224 * k - 36 * k, 5 * k, 1 - share, left < 30 ? RED : BOOST_COLOR);
}

/** The best laps in order, under the minimap: the first of them with its time, the rest with the gap to it, then the car being followed. */
function drawTower(ctx: CanvasRenderingContext2D, W: number, k: number, s: HudState): void {
  const { race, focus } = s;
  const pw = 206 * k;
  const x = W - pw - 16 * k;
  const y = 16 * k + 150 * k + 8 * k;
  const rowH = 19 * k;
  const rows = race.order.slice(0, 7);
  if (!rows.includes(focus)) rows.push(focus);
  const pole = race.order[0]!.quali?.best ?? Infinity;
  panel(ctx, x, y, pw, rows.length * rowH + 10 * k, 10 * k, 0.45);
  rows.forEach((car, i) => {
    const ry = y + 5 * k + i * rowH;
    if (car === focus) {
      ctx.fillStyle = 'rgba(255,210,63,0.22)';
      ctx.fillRect(x + 4 * k, ry, pw - 8 * k, rowH);
    }
    text(ctx, String(car.position), x + 12 * k, ry + 14 * k, 13 * k, '#ffffff', 'left', '800', false);
    ctx.fillStyle = car.color;
    ctx.fillRect(x + 34 * k, ry + 4 * k, 6 * k, 11 * k);
    ctx.fillStyle = car.entry.team.livery.secondary;
    ctx.fillRect(x + 40 * k, ry + 4 * k, 3 * k, 11 * k);
    text(ctx, car.entry.driver.code, x + 50 * k, ry + 14 * k, 12.5 * k, car === focus ? '#ffd23f' : 'rgba(255,255,255,0.88)', 'left', '700', false);
    const q = car.quali;
    const best = q?.best ?? Infinity;
    const lapping = !!q && q.lapStart >= 0 && car.pitStage === 'none';
    if (lapping) {
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.arc(x + 100 * k, ry + 9.5 * k, 3 * k, 0, Math.PI * 2);
      ctx.fill();
    } else if (car.pitStage !== 'none') {
      text(ctx, 'PIT', x + 100 * k, ry + 14 * k, 10 * k, 'rgba(255,178,26,0.8)', 'left', '900', false);
    }
    const label = !Number.isFinite(best) ? '' : car === race.order[0] ? formatLap(best) : `+${(best - pole).toFixed(3)}`;
    text(ctx, label, x + pw - 10 * k, ry + 14 * k, 11.5 * k, car === race.order[0] ? PURPLE : 'rgba(255,255,255,0.7)', 'right', '700', false);
  });
}

/** What the car is doing, in a pill under the labels at the top: the out lap, the timed lap as it runs, the way back, or the flag. */
function drawLapPill(ctx: CanvasRenderingContext2D, W: number, k: number, s: HudState): void {
  const { race, focus } = s;
  const q = focus.quali;
  if (!q || race.phase !== 'running') return;
  let label = '';
  let fill = 'rgba(255,255,255,0.18)';
  let ink = '#ffffff';
  if (focus.pitStage === 'none') {
    if (q.lapStart >= 0) {
      label = `TIMED LAP  ${formatLap(Math.max(0, race.time - q.lapStart))}`;
      fill = 'rgba(125,255,154,0.92)';
      ink = '#06210f';
    } else if (focus.pitWant) {
      label = 'COMING IN AT THE END OF THE LAP';
      fill = 'rgba(255,170,40,0.92)';
      ink = '#2a1700';
    } else if (race.chequered) {
      label = 'FLAG  -  GO IN';
      fill = 'rgba(255,255,255,0.9)';
      ink = '#15151a';
    } else {
      label = 'OUT LAP  -  THE NEXT LAP IS TIMED';
    }
  } else if (race.chequered && focus.pitStage === 'garage') {
    label = 'SESSION OVER';
  } else {
    return;
  }
  const h = 24 * k;
  // Under the labels of the conditions, and under the pit lane limit when it is up.
  const y = 14 * k + 24 * k + 6 * k + (focus.pitStage !== 'none' ? 30 * k : 0);
  ctx.font = `italic 800 ${12 * k}px ${FONT}`;
  const w = ctx.measureText(label).width + 30 * k;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect((W - w) / 2, y, w, h, h / 2);
  ctx.fill();
  text(ctx, label, W / 2, y + h * 0.7, 12 * k, ink, 'center', '900');
}

/** A key as a white chip with what it does beside it; returns how wide it came out. */
function chipLabel(ctx: CanvasRenderingContext2D, k: number, key: string, label: string, x: number, y: number): number {
  const size = key.length <= 1 ? 13 : key.length <= 3 ? 11 : 9.5;
  const chipW = Math.max(20 * k, textWidth(ctx, key, size * k) + 10 * k);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.roundRect(x, y, chipW, 20 * k, 6 * k);
  ctx.fill();
  text(ctx, key, x + chipW / 2, y + 14.5 * k, size * k, '#15151a', 'center', '900', false);
  text(ctx, label, x + chipW + 6 * k, y + 14.5 * k, 11 * k, 'rgba(255,255,255,0.85)', 'left', '700', false);
  return chipW + 6 * k + textWidth(ctx, label, 11 * k);
}

/**
 * The traffic monitor of the pit wall, while the player's car waits in its bay: how many cars are on the track and how many in the
 * pits, a dot for each, how long the car needs to be at the pit exit if it goes now, and how near that is to the cars that will be
 * there: the moment to go is one with no car close to it in time. `compact` leaves out the dots and the keys (a phone has buttons).
 */
function drawMonitor(ctx: CanvasRenderingContext2D, W: number, H: number, k: number, s: HudState, compact: boolean): void {
  const { race, focus } = s;
  const traffic = race.traffic();
  const cars = race.exitTraffic();
  const mine = race.exitTime(focus);
  // The car closest in time to the one the player would have at the exit, ahead of it or behind it.
  let near: { car: Car; seconds: number; flying: boolean } | null = null;
  for (const c of cars) if (!near || Math.abs(c.seconds - mine) < Math.abs(near.seconds - mine)) near = c;
  const gap = near ? near.seconds - mine : Infinity;
  const open = race.phase === 'running' && !race.chequered;
  let verdict = 'EMPTY';
  let color = GREEN;
  if (!open) {
    verdict = 'CLOSED';
    color = 'rgba(255,255,255,0.6)';
  } else if (near) {
    const a = Math.abs(gap);
    verdict = a > 10 ? 'CLEAR' : a > 5 ? 'BUSY' : 'TRAFFIC';
    color = a > 10 ? GREEN : a > 5 ? AMBER : RED;
  }

  const w = (compact ? 250 : 340) * k;
  const h = (compact ? 62 : 132) * k;
  const x = (W - w) / 2;
  const y = compact ? 14 * k + 24 * k + 36 * k : H - h - 16 * k;
  panel(ctx, x, y, w, h, 12 * k, 0.68);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2 * k;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12 * k);
  ctx.stroke();
  ctx.globalAlpha = 1;
  text(ctx, 'PIT EXIT TRAFFIC', x + 14 * k, y + 22 * k, 11 * k, 'rgba(255,255,255,0.6)');
  text(ctx, verdict, x + w - 14 * k, y + 24 * k, 17 * k, color, 'right', '900');
  text(ctx, `ON TRACK ${traffic.onTrack}`, x + 14 * k, y + 46 * k, 15 * k, '#ffffff');
  text(ctx, `IN THE PITS ${traffic.inPits}`, x + w - 14 * k, y + 46 * k, 15 * k, 'rgba(255,255,255,0.75)', 'right');
  if (compact) {
    text(ctx, near ? `YOU AT THE EXIT IN ${mine.toFixed(0)} s  ·  ${near.car.entry.driver.code} ${Math.abs(gap).toFixed(0)} s ${gap >= 0 ? 'AFTER' : 'BEFORE'}` : `YOU AT THE EXIT IN ${mine.toFixed(0)} s`, x + w / 2, y + 58 * k, 10.5 * k, 'rgba(255,255,255,0.75)', 'center', '700', false);
    return;
  }

  // A dot for each of the cars: on the track in the colour of its team, in the pits dim; the player's is ringed.
  const dot = 4.6 * k;
  const step = (w - 28 * k) / race.cars.length;
  race.cars.forEach((c, i) => {
    const cx = x + 14 * k + step * (i + 0.5);
    const cy = y + 66 * k;
    const out = c.pitStage === 'none';
    ctx.fillStyle = out ? c.color : 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(cx, cy, dot, 0, Math.PI * 2);
    ctx.fill();
    if (out && c.quali && c.quali.lapStart >= 0) {
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 1.4 * k;
      ctx.stroke();
    }
    if (c === focus) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.arc(cx, cy, dot + 2.6 * k, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  const info = near
    ? `YOU AT THE EXIT IN ${mine.toFixed(0)} s   ·   ${near.car.entry.driver.code} ${Math.abs(gap).toFixed(0)} s ${gap >= 0 ? 'AFTER' : 'BEFORE'} YOU${near.flying ? ' ON A FLYING LAP' : ''}`
    : `YOU AT THE EXIT IN ${mine.toFixed(0)} s   ·   THE TRACK IS EMPTY`;
  text(ctx, info, x + w / 2, y + 88 * k, 10.5 * k, 'rgba(255,255,255,0.8)', 'center', '700', false);

  // The keys of the garage.
  let cx = x + 14 * k;
  const ky = y + h - 28 * k;
  cx += chipLabel(ctx, k, s.keys.pit, open ? 'GO OUT' : 'CLOSED', cx, ky) + 14 * k;
  cx += chipLabel(ctx, k, s.keys.tyre, TYRES[focus.pitTyre].name.toUpperCase(), cx, ky) + 14 * k;
  chipLabel(ctx, k, s.keys.confirm, s.endAsked ? 'AGAIN: END SESSION' : 'END SESSION', cx, ky);
}
