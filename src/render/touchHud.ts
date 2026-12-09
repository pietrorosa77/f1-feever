import { clamp } from '../core/math';
import type { Rect, TouchInput, TouchLayout } from '../core/touch';
import type { Car } from '../game/car';
import { TYRES } from '../game/data';
import { PIT_COLOR, BOOST_COLOR, DASH_HEIGHT, ERS_ACTIVE, PURPLE, drawTyre, outlined, panel, text, textWidth, type HudState } from './hud';

/** What the controls are drawn from: where they are (in CSS pixels), how big a CSS pixel is on the canvas, and which fingers are down. */
export interface TouchView {
  layout: TouchLayout;
  /** Canvas pixels per CSS pixel. */
  px: number;
  input: Pick<TouchInput, 'pressed' | 'fingerX'>;
}

const PRESSED_RING = 'rgba(255,225,120,0.95)';

/**
 * Draws the touch controls over the HUD: the steering strip, the brake and the two buttons of the pit wall under the right thumb,
 * and the small ones at the top. Every frame, after the HUD, so that a finger is answered at once.
 */
export function drawTouchControls(ctx: CanvasRenderingContext2D, s: HudState, v: TouchView): void {
  const { layout, px, input } = v;
  const car = s.focus;
  ctx.save();
  // From here on everything is in CSS pixels, the ones the layout and the fingers speak.
  ctx.scale(px, px);
  const driving = s.own;
  if (driving) drawStrip(ctx, layout, input.pressed('steer'), input.fingerX());
  for (const b of layout.buttons) {
    const pressed = input.pressed(b.id);
    switch (b.id) {
      case 'brake':
        if (driving) drawBrakeButton(ctx, b.rect, pressed);
        break;
      case 'boost':
        if (driving) drawBoostButton(ctx, b.rect, car, pressed);
        break;
      case 'pit':
        if (driving) drawPitButton(ctx, b.rect, car, pressed, s.time, s.race.kind === 'qualifying');
        break;
      case 'tyre':
        if (driving) drawTyreButton(ctx, b.rect, car, pressed);
        break;
      case 'pause':
        drawPauseButton(ctx, b.rect, pressed);
        break;
      case 'reset':
        drawResetButton(ctx, b.rect, pressed);
        break;
      case 'skip':
        drawLabelButton(ctx, b.rect, s.race.kind === 'qualifying' ? (s.endAsked ? 'SURE?  ▶' : 'END SESSION') : 'RESULTS  ▶', pressed, true);
        break;
    }
  }
  if (s.showHints && driving) drawHints(ctx, layout);
  ctx.restore();
}

function roundedPath(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, radius);
}

/** A button's body: the panel of the HUD, with a ring and a glow while a finger is on it. */
function body(ctx: CanvasRenderingContext2D, r: Rect, pressed: boolean, empty = false, ring = PRESSED_RING): void {
  const radius = Math.min(r.w, r.h) * 0.22;
  panel(ctx, r.x, r.y, r.w, r.h, radius, empty ? 0.7 : 0.55);
  if (pressed) {
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    roundedPath(ctx, r, radius);
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 2.5;
    roundedPath(ctx, r, radius);
    ctx.stroke();
  }
}

function drawBrakeButton(ctx: CanvasRenderingContext2D, r: Rect, pressed: boolean): void {
  body(ctx, r, pressed, false, '#ff8f6b');
  const cx = r.x + r.w / 2;
  const u = r.h;
  // A pedal: a chevron pointing down, over the word.
  ctx.strokeStyle = pressed ? '#ffb199' : 'rgba(255,255,255,0.85)';
  ctx.lineWidth = u * 0.07;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.17, r.y + u * 0.26);
  ctx.lineTo(cx, r.y + u * 0.42);
  ctx.lineTo(cx + u * 0.17, r.y + u * 0.26);
  ctx.stroke();
  text(ctx, 'BRAKE', cx, r.y + u * 0.68, u * 0.2, '#ffffff', 'center', '900');
  text(ctx, 'REVERSE', cx, r.y + u * 0.86, u * 0.12, 'rgba(255,255,255,0.6)', 'center', '700');
}

/** The battery boost: a bolt over the word, and the charge left in the battery as a bar under it. */
function drawBoostButton(ctx: CanvasRenderingContext2D, r: Rect, car: Car, pressed: boolean): void {
  const hot = car.overtake ? PURPLE : BOOST_COLOR;
  body(ctx, r, pressed, false, hot);
  const cx = r.x + r.w / 2;
  const u = r.h;
  ctx.fillStyle = car.boost > ERS_ACTIVE || car.overtake ? hot : 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.04, r.y + u * 0.12);
  ctx.lineTo(cx - u * 0.13, r.y + u * 0.38);
  ctx.lineTo(cx - u * 0.01, r.y + u * 0.38);
  ctx.lineTo(cx - u * 0.06, r.y + u * 0.58);
  ctx.lineTo(cx + u * 0.14, r.y + u * 0.3);
  ctx.lineTo(cx + u * 0.02, r.y + u * 0.3);
  ctx.closePath();
  ctx.fill();
  text(ctx, car.overtake ? 'OVERTAKE' : 'BOOST', cx, r.y + u * 0.74, u * (car.overtake ? 0.15 : 0.19), hot, 'center', '900');
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(r.x + u * 0.16, r.y + u * 0.84, u * 0.68, u * 0.07, u * 0.035);
  ctx.fill();
  ctx.fillStyle = car.ers < 0.15 ? '#ff5a4a' : hot;
  ctx.beginPath();
  ctx.roundRect(r.x + u * 0.16, r.y + u * 0.84, Math.max(u * 0.07, u * 0.68 * clamp(car.ers, 0, 1)), u * 0.07, u * 0.035);
  ctx.fill();
}

function drawPitButton(ctx: CanvasRenderingContext2D, r: Rect, car: Car, pressed: boolean, time: number, session: boolean): void {
  const stage = car.pitStage;
  const parked = stage === 'garage';
  const hot = car.pitWant || (stage !== 'none' && !parked);
  body(ctx, r, pressed || hot, false, PIT_COLOR);
  const cx = r.x + r.w / 2;
  const u = r.w;
  text(ctx, session ? (parked ? 'GO' : 'PIT') : 'PIT', cx, r.y + u * 0.3, u * 0.2, hot ? PIT_COLOR : 'rgba(255,255,255,0.85)', 'center', '900');
  const blink = car.pitWant && stage === 'none' && Math.floor(time * 3) % 2 === 0;
  // A pit board: what the pit wall says (the call, or the seconds the stop has left).
  ctx.fillStyle = hot ? (blink ? 'rgba(255,178,26,0.5)' : PIT_COLOR) : parked ? 'rgba(125,255,154,0.85)' : 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(cx - u * 0.3, r.y + u * 0.38, u * 0.6, u * 0.3, u * 0.06);
  ctx.fill();
  const label = stage === 'service' ? car.pitTime.toFixed(1) : parked ? 'OUT' : stage !== 'none' ? 'GO' : car.pitWant ? 'BOX' : session ? 'IN' : 'STOP';
  text(ctx, label, cx, r.y + u * 0.6, u * 0.2, hot || parked ? '#2a1700' : '#ffffff', 'center', '900');
  const note = parked ? 'tap: leave' : stage === 'none' ? (car.pitWant ? 'tap: cancel' : 'tap: call') : 'in the pits';
  text(ctx, note, cx, r.y + u * 0.88, u * 0.12, 'rgba(255,255,255,0.6)', 'center', '700');
}

function drawTyreButton(ctx: CanvasRenderingContext2D, r: Rect, car: Car, pressed: boolean): void {
  body(ctx, r, pressed);
  const cx = r.x + r.w / 2;
  const u = r.w;
  text(ctx, 'TYRES', cx, r.y + u * 0.22, u * 0.16, 'rgba(255,255,255,0.7)', 'center', '800');
  drawTyre(ctx, car.pitTyre, cx, r.y + u * 0.54, u * 0.22);
  text(ctx, TYRES[car.pitTyre].name.toUpperCase(), cx, r.y + u * 0.92, u * 0.14, 'rgba(255,255,255,0.75)', 'center', '800');
}

function drawPauseButton(ctx: CanvasRenderingContext2D, r: Rect, pressed: boolean): void {
  body(ctx, r, pressed);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const bar = r.w * 0.11;
  const tall = r.h * 0.34;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - bar * 1.7, cy - tall / 2, bar, tall);
  ctx.fillRect(cx + bar * 0.7, cy - tall / 2, bar, tall);
}

function drawResetButton(ctx: CanvasRenderingContext2D, r: Rect, pressed: boolean): void {
  body(ctx, r, pressed);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h * 0.44;
  const rad = r.w * 0.2;
  const end = Math.PI * 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = r.w * 0.06;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, rad, -Math.PI * 0.15, end);
  ctx.stroke();
  // The arrowhead at the end of the arc, which runs clockwise.
  const tx = cx + rad * Math.cos(end);
  const ty = cy + rad * Math.sin(end);
  const head = r.w * 0.13;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(tx - head * 0.2, ty - head * 0.9);
  ctx.lineTo(tx + head, ty);
  ctx.lineTo(tx - head * 0.2, ty + head * 0.9);
  ctx.closePath();
  ctx.fill();
  text(ctx, 'RESET', cx, r.y + r.h * 0.9, r.w * 0.17, 'rgba(255,255,255,0.7)', 'center', '800');
}

function drawLabelButton(ctx: CanvasRenderingContext2D, r: Rect, label: string, pressed: boolean, primary: boolean): void {
  if (primary) {
    const radius = r.h * 0.3;
    const g = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0);
    g.addColorStop(0, pressed ? '#ffd23f' : '#ff7a1a');
    g.addColorStop(1, '#ffb21a');
    ctx.fillStyle = g;
    roundedPath(ctx, r, radius);
    ctx.fill();
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2;
    roundedPath(ctx, r, radius);
    ctx.stroke();
    text(ctx, label, r.x + r.w / 2, r.y + r.h * 0.64, r.h * 0.38, '#1a1204', 'center', '900');
    return;
  }
  body(ctx, r, pressed);
  text(ctx, label, r.x + r.w / 2, r.y + r.h * 0.64, r.h * 0.3, '#ffffff', 'center', '900');
}

/** The strip to steer with: a pill with a chevron at each end, and a knob that follows the thumb. */
function drawStrip(ctx: CanvasRenderingContext2D, layout: TouchLayout, pressed: boolean, fingerX: number | null): void {
  const r = layout.steer;
  panel(ctx, r.x, r.y, r.w, r.h, r.h / 2, pressed ? 0.62 : 0.45);
  const cy = r.y + r.h / 2;
  const reach = r.h * 0.34;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = r.h * 0.06;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const chevron = (x: number, dir: number): void => {
    ctx.beginPath();
    ctx.moveTo(x - dir * reach * 0.3, cy - reach * 0.5);
    ctx.lineTo(x + dir * reach * 0.3, cy);
    ctx.lineTo(x - dir * reach * 0.3, cy + reach * 0.5);
    ctx.stroke();
  };
  chevron(r.x + r.h * 0.5, -1);
  chevron(r.x + r.w - r.h * 0.5, 1);
  // The middle, where the wheels point straight.
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  ctx.moveTo(r.x + r.w / 2, r.y + r.h * 0.16);
  ctx.lineTo(r.x + r.w / 2, r.y + r.h * 0.3);
  ctx.moveTo(r.x + r.w / 2, r.y + r.h * 0.7);
  ctx.lineTo(r.x + r.w / 2, r.y + r.h * 0.84);
  ctx.stroke();
  // The knob goes where the thumb is, and as far as the ends of the strip.
  const rad = r.h * 0.36;
  const kx = fingerX === null ? r.x + r.w / 2 : clamp(fingerX, r.x + rad, r.x + r.w - rad);
  ctx.beginPath();
  ctx.arc(kx, cy, rad, 0, Math.PI * 2);
  ctx.fillStyle = pressed ? 'rgba(255,178,26,0.9)' : 'rgba(255,255,255,0.2)';
  ctx.fill();
  ctx.strokeStyle = pressed ? '#ffd23f' : 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

const HINT_LINES = ['SLIDE  ALONG  THE  BAR  TO  STEER', 'THE  CAR  GOES  BY  ITSELF', 'HOLD  BRAKE  TO  SLOW  DOWN', 'HOLD  BOOST  FOR  BATTERY  POWER'];

/** A few words for the first seconds of a race, where the controls are: above the speedometer, between the two thumbs. */
function drawHints(ctx: CanvasRenderingContext2D, layout: TouchLayout): void {
  const { steer, unit, width, height, k, speedo } = layout;
  const portrait = height > width * 1.05;
  const holds = layout.buttons.filter((b) => b.id === 'brake' || b.id === 'boost' || b.id === 'pit' || b.id === 'tyre');
  const left = Math.min(...holds.map((b) => b.rect.x));
  const top = Math.min(...holds.map((b) => b.rect.y));
  // Sideways the room is between the strip and the buttons, above the speedometer and the badges that stand on it. Upright it is above
  // the buttons in the middle, unless the speedometer has been put over them for lack of room, and then it is above that.
  const cx = portrait ? width / 2 : (steer.x + steer.w + left) / 2;
  const room = portrait ? width - unit * 0.6 : left - (steer.x + steer.w) - unit * 0.3;
  const besideButtons = portrait && speedo.bottom > top;
  const low = (besideButtons ? top : speedo.bottom - (DASH_HEIGHT + 34) * k) - unit * 0.3;
  // On a small screen the words are made smaller to fit, rather than run under the buttons.
  let size = unit * 0.22;
  const widest = Math.max(...HINT_LINES.map((line) => textWidth(ctx, line, size)));
  if (widest > room) size = Math.max(unit * 0.12, (size * room) / widest);
  HINT_LINES.forEach((line, i) => outlined(ctx, line, cx, low - (HINT_LINES.length - 1 - i) * size * 1.25, size, '#ffe08a'));
  // Upright, the game is a narrow slice of the track, and sideways it is a good deal better. The words go under the top buttons.
  if (portrait) {
    const tip = Math.min(unit * 0.2, (width * 0.9) / 30);
    const pause = layout.buttons.find((b) => b.id === 'pause');
    const y = Math.max(height * 0.2, pause ? pause.rect.y + pause.rect.h + tip * 1.6 : 0);
    outlined(ctx, 'TURN  YOUR  PHONE  SIDEWAYS  FOR  A  BETTER  VIEW', width / 2, y, tip, '#ffffff');
  }
}
