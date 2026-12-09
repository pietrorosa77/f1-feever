import { clamp } from '../core/math';
import type { ControlLabels } from '../core/controls';
import type { Car, OutReason } from '../game/car';
import { FUEL, KMH, PACE, STOP_PENALTY, TYRES, TYRE_ORDER, TYRE_TEMP, tempGrip, type TyreId } from '../game/data';
import type { HazardKind } from '../game/hazards';
import { PIT_LIMIT, type Race } from '../game/race';
import type { TrackView } from './trackView';

export interface FeedItem {
  text: string;
  color: string;
  ttl: number;
}

export interface Banner {
  text: string;
  sub?: string;
  color: string;
  age: number;
  ttl: number;
  /** Pop-in scale animation when true. */
  pop?: boolean;
}

/** What each control is called on screen, for the player's device (the keyboard, or a game pad). */
export type HudKeys = ControlLabels;

/**
 * How the HUD is laid out for a phone (touch controls): its own size, because a phone is small for its pixels; the speedometer
 * where the controls leave room for it; and no keyboard hints, no standings, and no pit panel, which the buttons are.
 */
export interface HudTouch {
  /** The size of the HUD, in canvas pixels per HUD unit. */
  k: number;
  /** Where the speedometer goes, in canvas pixels: its left edge and its bottom edge. */
  speedoX: number;
  speedoBottom: number;
}

export interface HudState {
  race: Race;
  /** The car this view follows. */
  focus: Car;
  /** Whether the view is of the player's own car (otherwise it is of the leader, say after the player has finished). */
  own: boolean;
  trackView: TrackView;
  feed: FeedItem[];
  banner: Banner | null;
  showHints: boolean;
  /** The player has finished and the others have not. */
  skipHint: boolean;
  wrongWay: boolean;
  stuckHint: boolean;
  /** The driving aid is braking for the player right now. */
  autoBrake: boolean;
  /** In a session: the confirm key has been pressed once, and a second press ends the session. */
  endAsked: boolean;
  /** What is printed for each control the player uses. */
  keys: HudKeys;
  /** Set when the player drives by touch: the HUD is then laid out for a phone (see `HudTouch`). */
  touch?: HudTouch;
  /** The name and code of the circuit, for the little label at the top. */
  venue: { name: string; code: string };
  /** The record of the circuit to beat (the lap of a race, or of a session), or null when there is none. */
  record: { time: number; driver: string; you: boolean } | null;
  night: boolean;
  time: number;
}

const FONT = '"Segoe UI", "Trebuchet MS", Arial, sans-serif';
const ORDINAL = ['TH', 'ST', 'ND', 'RD'];
export const PIT_COLOR = '#ffb21a';
export const RAIN_COLOR = '#8cc8ff';
export const PURPLE = '#d28bff';
export const BOOST_COLOR = '#59e0ff';
export const ERS_ACTIVE = 0.15;

export const WHY_OUT: Record<OutReason, { tag: string; badge: string; banner: string; long: string }> = {
  wheel: { tag: 'WHEEL OFF', badge: 'WHEEL TORN OFF', banner: 'A WHEEL HAS COME OFF', long: 'a wheel was torn off in a crash' },
  steering: { tag: 'STEERING', badge: 'STEERING BROKEN', banner: 'THE STEERING HAS BROKEN', long: 'the steering was broken in a crash' },
  fuel: { tag: 'NO FUEL', badge: 'OUT OF FUEL', banner: 'OUT OF FUEL', long: 'the tank ran dry' },
  engine: { tag: 'ENGINE FAILURE', badge: 'ENGINE FAILURE', banner: 'THE ENGINE HAS BLOWN', long: 'the engine failed during the race' },
};

/** How tall the speedometer panel is, in HUD units. */
export const DASH_HEIGHT = 176;

export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return 'TH';
  return ORDINAL[n % 10 > 3 ? 0 : n % 10]!;
}

/** A time of the race: minutes, seconds and tenths. */
export function formatTime(t: number): string {
  if (!Number.isFinite(t) || t <= 0) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

/** A lap time, to the thousandth as the timing screens show it. */
export function formatLap(t: number): string {
  if (!Number.isFinite(t) || t <= 0) return '-:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`;
}

/** How far behind the leader a car is: seconds at the speed it is going, or whole laps. */
export function formatGap(car: Car, leader: Car, length: number): string {
  if (car === leader) return 'LEADER';
  const d = leader.progress - car.progress;
  if (d >= length) {
    const n = Math.floor(d / length);
    return `+${n} LAP${n > 1 ? 'S' : ''}`;
  }
  return `+${(d / Math.max(220 * PACE, car.speed)).toFixed(1)}s`;
}

export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, alpha = 0.55): void {
  ctx.fillStyle = `rgba(8,10,18,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = '800', italic = true): void {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

export function textWidth(ctx: CanvasRenderingContext2D, s: string, size: number): number {
  ctx.font = `900 ${size}px ${FONT}`;
  return ctx.measureText(s).width;
}

export function outlined(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center'): void {
  ctx.font = `italic 900 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

/** HUD size for a view of W x H pixels: the same layout, scaled to fit. */
export function hudScale(W: number, H: number): number {
  return clamp(Math.min(H / 900, W / 1280), 0.42, 1.6);
}

/**
 * Draws the HUD into the rectangle at the origin of the current transform, W x H pixels big.
 */
export function drawHud(ctx: CanvasRenderingContext2D, W: number, H: number, s: HudState): void {
  const t = s.touch;
  const k = t ? t.k : hudScale(W, H);
  const { race, focus } = s;
  // A qualifying session has its own position panel, timing tower and garage panel (see `sessionHud.ts`).
  const session = race.kind === 'qualifying';
  ctx.save();

  if (!session) drawPosition(ctx, k, s);
  drawRecord(ctx, k, s);
  const pw = 206 * k;
  const ph = 150 * k;
  const x = W - pw - 16 * k;
  drawMinimap(ctx, x, 16 * k, pw, ph, k, race, s.trackView, focus);
  // On a phone the standings stay out: the room is for the road.
  if (!t && !session) drawLeaderboard(ctx, x, 16 * k + ph + 8 * k, pw, k, race, focus, 6);

  drawConditions(ctx, W, k, s);
  if (t) {
    drawDash(ctx, H, k, focus, race, { x: t.speedoX, bottom: t.speedoBottom });
    drawBadges(ctx, H, k, s, { x: t.speedoX, bottom: t.speedoBottom });
  } else {
    drawDash(ctx, H, k, focus, race);
    drawBadges(ctx, H, k, s);
    if (race.track.pit) drawPitPanel(ctx, W, H, k, s);
  }
  drawFeed(ctx, W, k, s.feed);
  if (race.phase === 'countdown') drawLights(ctx, W, H, k, race.lights);
  if (s.showHints && !t && race.phase !== 'over') drawHints(ctx, W, H, k, s.keys, !!race.track.pit, session);
  if (s.skipHint) {
    if (!t) outlined(ctx, 'PRESS  ENTER  FOR  RESULTS', W / 2, H - 170 * k, 20 * k, '#ffe08a');
  } else if (race.skipping && race.phase !== 'over') {
    outlined(ctx, `RUNNING THE REST OF THE ${session ? 'SESSION' : 'RACE'}  ${Math.round(race.skipShare * 100)}%`, W / 2, H - 170 * k, 20 * k, '#ffe08a');
  } else if (!s.own && race.phase !== 'over') outlined(ctx, `WATCHING  ${focus.fullName.toUpperCase()}`, W / 2, H - 170 * k, 17 * k, '#ffe08a');
  if (s.banner) drawBanner(ctx, W, H, k, s.banner);
  if (s.wrongWay && race.phase === 'running' && s.own) {
    if (Math.floor(s.time * 3) % 2 === 0) outlined(ctx, 'WRONG WAY', W / 2, H * 0.3, 46 * k, '#ff4d4d');
  }
  if (s.stuckHint && s.own) {
    outlined(ctx, t ? 'STUCK?  TAP  RESET' : `STUCK?  PRESS  ${s.keys.reset}  TO RESET`, W / 2, H * 0.36, 22 * k, '#ffe08a');
  }
  ctx.restore();
}

function drawPosition(ctx: CanvasRenderingContext2D, k: number, s: HudState): void {
  const { race, focus } = s;
  const x = 16 * k;
  const y = 16 * k;
  panel(ctx, x, y, 244 * k, 104 * k, 12 * k);
  // The colour of the team down the edge of the panel.
  ctx.fillStyle = focus.color;
  ctx.beginPath();
  ctx.roundRect(x + 3 * k, y + 10 * k, 4 * k, 84 * k, 2 * k);
  ctx.fill();
  text(ctx, 'POS', x + 18 * k, y + 22 * k, 13 * k, 'rgba(255,255,255,0.6)');
  text(ctx, String(focus.position), x + 18 * k, y + 80 * k, 62 * k, '#ffffff');
  const nw = ctx.measureText(String(focus.position)).width;
  text(ctx, ordinal(focus.position), x + 24 * k + nw, y + 50 * k, 20 * k, '#ffd23f');
  text(ctx, `/${race.cars.length}`, x + 24 * k + nw, y + 78 * k, 16 * k, 'rgba(255,255,255,0.65)');

  const cx = x + 186 * k;
  const lap = clamp(focus.lap + 1, 1, race.laps);
  text(ctx, `LAP ${lap}/${race.laps}`, cx, y + 36 * k, 18 * k, '#ffffff', 'center');
  const lapNow = race.phase === 'countdown' ? 0 : race.time - focus.lapStart;
  text(ctx, formatLap(focus.lap < 0 || focus.finished || focus.out !== null ? 0 : lapNow), cx, y + 62 * k, 16 * k, '#9fe3ff', 'center');
  text(ctx, `BEST ${formatLap(focus.bestLap)}`, cx, y + 86 * k, 11 * k, 'rgba(255,255,255,0.6)', 'center');
}

/** The record of the circuit, in a slim pill under the position: the lap to beat, and who set it (in gold when it is the player's). */
function drawRecord(ctx: CanvasRenderingContext2D, k: number, s: HudState): void {
  const r = s.record;
  if (!r) return;
  const x = 16 * k;
  const y = 16 * k + 104 * k + 6 * k;
  const w = 244 * k;
  const h = 22 * k;
  panel(ctx, x, y, w, h, h / 2, 0.5);
  const parts = r.driver.split(' ');
  const who = parts.length < 2 ? r.driver : `${parts[0]![0]}. ${parts.slice(1).join(' ')}`;
  text(ctx, s.race.kind === 'qualifying' ? 'POLE REC' : 'REC', x + 12 * k, y + 15.5 * k, 10.5 * k, 'rgba(255,255,255,0.6)', 'left', '900');
  const tag = s.race.kind === 'qualifying' ? 62 * k : 34 * k;
  text(ctx, formatLap(r.time), x + 12 * k + tag, y + 15.5 * k, 12.5 * k, r.you ? '#ffd23f' : '#ffffff', 'left', '900', false);
  text(ctx, who, x + w - 12 * k, y + 15.5 * k, 10.5 * k, r.you ? '#ffd23f' : 'rgba(255,255,255,0.7)', 'right', '700', false);
}

/** The sky and the light of the race, and the lap limiter when the car is in the pit lane. */
function drawConditions(ctx: CanvasRenderingContext2D, W: number, k: number, s: HudState): void {
  const wet = s.race.rain > 0.05;
  const items: { color: string; draw: (cx: number, cy: number) => void; label: string }[] = [];
  items.push({ label: s.venue.code, color: '#ffffff', draw: () => undefined });
  if (wet) items.push({ label: 'RAIN', color: RAIN_COLOR, draw: (cx, cy) => drawCloud(ctx, cx, cy, 7 * k) });
  if (s.night) items.push({ label: 'NIGHT', color: '#b9c4ff', draw: (cx, cy) => drawMoon(ctx, cx, cy, 6 * k) });
  const h = 24 * k;
  const y = 14 * k;
  ctx.font = `italic 800 ${12 * k}px ${FONT}`;
  const widths = items.map((it) => ctx.measureText(it.label).width + (it.label === s.venue.code ? 22 * k : 40 * k));
  const total = widths.reduce((a, b) => a + b, 0) + 6 * k * (items.length - 1);
  let x = (W - total) / 2;
  items.forEach((it, i) => {
    const w = widths[i]!;
    panel(ctx, x, y, w, h, h / 2, 0.6);
    if (it.label === s.venue.code) {
      text(ctx, it.label, x + w / 2, y + h * 0.68, 12 * k, '#ffffff', 'center', '900');
    } else {
      it.draw(x + 16 * k, y + h / 2);
      text(ctx, it.label, x + 28 * k, y + h * 0.68, 12 * k, it.color, 'left', '900');
    }
    x += w + 6 * k;
  });
  const car = s.focus;
  if (car.pitStage !== 'none') {
    const label = `PIT LANE  ·  LIMIT ${Math.round(PIT_LIMIT * KMH)} KM/H`;
    ctx.font = `italic 800 ${12 * k}px ${FONT}`;
    const w = ctx.measureText(label).width + 28 * k;
    const px = (W - w) / 2;
    const py = y + h + 6 * k;
    ctx.fillStyle = 'rgba(255,170,40,0.92)';
    ctx.beginPath();
    ctx.roundRect(px, py, w, 24 * k, 12 * k);
    ctx.fill();
    text(ctx, label, W / 2, py + 17 * k, 12 * k, '#2a1700', 'center', '900');
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = RAIN_COLOR;
  ctx.beginPath();
  ctx.arc(x - r * 0.5, y, r * 0.65, 0, Math.PI * 2);
  ctx.arc(x + r * 0.35, y - r * 0.25, r * 0.8, 0, Math.PI * 2);
  ctx.arc(x + r * 0.95, y + r * 0.05, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = RAIN_COLOR;
  ctx.lineWidth = Math.max(1, r * 0.2);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const dx of [-0.4, 0.3, 1]) {
    ctx.moveTo(x + dx * r, y + r * 0.85);
    ctx.lineTo(x + (dx - 0.2) * r, y + r * 1.35);
  }
  ctx.stroke();
  ctx.restore();
}

function drawMoon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#b9c4ff';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(x + r * 0.55, y - r * 0.25, r * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * The circuit with every car on it, in the panel at (x, y). The cars are dots in the colour of their team; the car being followed
 * is the biggest, and ringed.
 */
function drawMinimap(ctx: CanvasRenderingContext2D, x: number, y: number, pw: number, ph: number, k: number, race: Race, trackView: TrackView, own: Car): void {
  panel(ctx, x, y, pw, ph, 12 * k);

  const b = race.track.bounds;
  const bw = b.maxX - b.minX;
  const bh = b.maxY - b.minY;
  const pad = 14 * k;
  const sc = Math.min((pw - pad * 2) / bw, (ph - pad * 2) / bh);
  const ox = x + pw / 2 - ((b.minX + b.maxX) / 2) * sc;
  const oy = y + ph / 2 - ((b.minY + b.maxY) / 2) * sc;

  // The outline never changes, so it is painted once as an image and only blitted here.
  const ix = Math.round(x);
  const iy = Math.round(y);
  const art = trackView.minimapArt(pw + 2, ph + 2, ox - ix, oy - iy, sc, k);
  if (art) ctx.drawImage(art, ix, iy);
  else {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = (11 * k) / sc;
    ctx.stroke(trackView.outline);
    ctx.strokeStyle = '#c9ced8';
    ctx.lineWidth = (6.5 * k) / sc;
    ctx.stroke(trackView.outline);
    ctx.restore();
  }

  // The start line.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(ox + race.track.x[0]! * sc - 5 * k, oy + race.track.y[0]! * sc - 1.5 * k, 10 * k, 3 * k);
  if (race.kind === 'race' && race.laps > 1) {
    const point = trackView.detectionPoint;
    ctx.fillStyle = PURPLE;
    ctx.fillRect(ox + point.x * sc - 2.5 * k, oy + point.y * sc - 2.5 * k, 5 * k, 5 * k);
  }

  // What lies on the road: oil, and the pieces of cars.
  for (const h of race.hazards.list) {
    ctx.fillStyle = h.kind === 'oil' ? '#c49bff' : '#ffb21a';
    ctx.beginPath();
    ctx.arc(ox + h.x * sc, oy + h.y * sc, (h.kind === 'oil' ? 3.2 : 2.2) * k, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const car of race.cars) {
    if (car === own || car.gone) continue;
    ctx.fillStyle = car.out !== null ? '#ff4d3d' : car.color;
    ctx.beginPath();
    ctx.arc(ox + car.x * sc, oy + car.y * sc, 3.1 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // The car of the player last, so that it is never hidden behind the others.
  if (!own.gone) {
    ctx.fillStyle = own.color;
    ctx.beginPath();
    ctx.arc(ox + own.x * sc, oy + own.y * sc, 5 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 * k;
    ctx.stroke();
  }
}

/** The first `count` places, then the car being followed when it is further back. */
function drawLeaderboard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, k: number, race: Race, focus: Car, count: number): void {
  const rowH = 19 * k;
  const rows = race.order.slice(0, count);
  if (!rows.includes(focus)) rows.push(focus);
  const leader = race.order[0]!;
  panel(ctx, x, y, w, rows.length * rowH + 10 * k, 10 * k, 0.45);
  rows.forEach((car, i) => {
    const ry = y + 5 * k + i * rowH;
    const highlighted = car === focus;
    if (highlighted) {
      ctx.fillStyle = 'rgba(255,210,63,0.22)';
      ctx.fillRect(x + 4 * k, ry, w - 8 * k, rowH);
    }
    text(ctx, String(car.position), x + 12 * k, ry + 14 * k, 13 * k, '#ffffff', 'left', '800', false);
    ctx.fillStyle = car.color;
    ctx.fillRect(x + 34 * k, ry + 4 * k, 6 * k, 11 * k);
    ctx.fillStyle = car.entry.team.livery.secondary;
    ctx.fillRect(x + 40 * k, ry + 4 * k, 3 * k, 11 * k);
    text(ctx, car.entry.driver.code, x + 50 * k, ry + 14 * k, 12.5 * k, highlighted ? '#ffd23f' : 'rgba(255,255,255,0.88)', 'left', '700', false);
    if (car.out !== null) {
      text(ctx, 'OUT', x + w - 10 * k, ry + 14 * k, 11 * k, '#ff6b5a', 'right', '900', false);
    } else if (car.pitStage !== 'none') {
      text(ctx, 'PIT', x + w - 10 * k, ry + 14 * k, 11 * k, PIT_COLOR, 'right', '900', false);
    } else if (car.finished) {
      text(ctx, 'FIN', x + w - 10 * k, ry + 14 * k, 11 * k, '#ffffff', 'right', '800', false);
    } else {
      text(ctx, formatGap(car, leader, race.track.length), x + w - 10 * k, ry + 14 * k, 11.5 * k, 'rgba(255,255,255,0.6)', 'right', '700', false);
    }
  });
}

/** The nearest oil or debris on the car's way, within a little over a straight's length and not far from its line, or null. */
function hazardAhead(race: Race, car: Car): { kind: HazardKind; ahead: number } | null {
  if (car.pitStage !== 'none' || car.finished || race.phase !== 'running') return null;
  const L = race.track.length;
  let best: { kind: HazardKind; ahead: number } | null = null;
  for (const h of race.hazards.list) {
    const ahead = (((h.s - car.loc.s) % L) + L) % L;
    if (ahead < 40 || ahead > 1100 * PACE || Math.abs(h.lat - car.loc.lateral) > h.r + car.spec.width * 1.4) continue;
    if (!best || ahead < best.ahead) best = { kind: h.kind, ahead };
  }
  return best;
}

/** Little pills above the speedometer: hazards, slipstream, driving aids, and warnings about the car's condition. */
function drawBadges(ctx: CanvasRenderingContext2D, H: number, k: number, s: HudState, at?: { x: number; bottom: number }): void {
  const x = at ? at.x : 16 * k;
  let bottom = (at ? at.bottom : H - 16 * k) - DASH_HEIGHT * k - 8 * k;
  const car = s.focus;
  const race = s.race;
  const pills: { label: string; fill: string; ink: string; blink?: boolean }[] = [];
  const hazard = hazardAhead(race, car);
  if (hazard) {
    const near = hazard.ahead < 420 * PACE;
    pills.push({ label: `${hazard.kind === 'oil' ? 'OIL' : 'DEBRIS'} AHEAD`, fill: near ? 'rgba(255,90,70,0.95)' : 'rgba(255,170,40,0.92)', ink: near ? '#2a0505' : '#2a1700', blink: near });
  }
  if (s.autoBrake) pills.push({ label: 'AUTO-BRAKE', fill: 'rgba(255,170,40,0.92)', ink: '#2a1700' });
  if (car.draft > 0.25 && car.pitStage === 'none') pills.push({ label: 'SLIPSTREAM', fill: 'rgba(89,224,255,0.92)', ink: '#04202a' });
  const slicks = car.tyre !== 'wet' && race.wetness > 0.3;
  if (car.pitStage === 'none' && (slicks || (car.tyre === 'wet' && race.wetness < 0.2))) {
    pills.push({ label: slicks ? 'SLICKS IN THE RAIN' : 'WETS ON A DRY ROAD', fill: 'rgba(255,90,90,0.92)', ink: '#2a0505', blink: slicks && car.loose > 0.6 });
  } else if (race.kind === 'race' && car.pitStage === 'none' && car.tyre !== 'wet' && race.rain > 0.02 && race.wetness <= 0.3) {
    // The first drops: the road is not wet yet, and there is time to stop for wets.
    pills.push({ label: 'RAIN COMING  -  WET TYRES?', fill: 'rgba(120,190,255,0.95)', ink: '#04202a', blink: true });
  }
  // The tyres are only as good as they are warm: the out lap of a session is for warming them, and they can be too hot as well.
  if (car.pitStage === 'none' && race.phase === 'running') {
    const heat = tyreHeat(car, race.wetness);
    const outLap = race.kind === 'qualifying' && !!car.quali && car.quali.lapStart < 0;
    if (heat.state === 'cold') {
      // On the out lap of a session the coaching is always there; in a race only when the cold costs something that is felt.
      if (outLap) pills.push({ label: 'WARM THE TYRES: SWING LEFT AND RIGHT, BRAKE HARD', fill: 'rgba(120,190,255,0.95)', ink: '#04202a', blink: true });
      else if (heat.loss >= 7) pills.push({ label: `COLD TYRES  -${heat.loss}% GRIP`, fill: 'rgba(255,170,40,0.92)', ink: '#2a1700' });
    } else if (heat.state === 'hot') {
      if (heat.loss >= 5) pills.push({ label: `TYRES TOO HOT  -${heat.loss}% GRIP`, fill: 'rgba(255,120,80,0.92)', ink: '#2a0505' });
    } else if (outLap) {
      pills.push({ label: 'TYRES READY  -  GO FOR THE LAP', fill: 'rgba(125,255,154,0.92)', ink: '#04200c' });
    }
  }
  // Late in a race, a stop that is still to be made: the time it costs not to.
  const late = car.progress / (race.laps * race.track.length) > 0.55;
  if (race.kind === 'race' && race.mandatoryStop && car.pitStops === 0 && late && !car.finished && car.pitStage === 'none' && car.out === null) {
    pills.push({ label: `PIT STOP STILL NEEDED  +${STOP_PENALTY}s`, fill: 'rgba(255,90,90,0.92)', ink: '#2a0505', blink: true });
  }
  // The fuel: a car that will not get to the flag on what it has is told to save it; in a session, to come in with a lap left.
  if (car.pitStage === 'none' && !car.finished && car.out === null && race.phase === 'running') {
    const fuel = fuelState(car, race);
    if (race.kind === 'race' && fuel.short > 0.03) {
      pills.push({ label: `SHORT OF FUEL ${fuel.label}  -  LIFT AND COAST`, fill: fuel.short > 0.25 ? 'rgba(255,90,90,0.92)' : 'rgba(255,170,40,0.92)', ink: fuel.short > 0.25 ? '#2a0505' : '#2a1700', blink: fuel.short > 0.25 });
    } else if (race.kind === 'qualifying' && fuel.short > 0) {
      pills.push({ label: 'LOW FUEL  -  ABOUT A LAP LEFT: COME IN', fill: 'rgba(255,90,90,0.92)', ink: '#2a0505', blink: true });
    }
  }
  if (car.out !== null) pills.push({ label: `${WHY_OUT[car.out].badge}  -  OUT OF THE ${race.kind === 'qualifying' ? 'SESSION' : 'RACE'}`, fill: 'rgba(255,90,90,0.95)', ink: '#2a0505' });
  for (const p of pills) {
    if (p.blink && Math.floor(s.time * 4) % 2 === 0) {
      bottom -= 26 * k + 6 * k;
      continue;
    }
    ctx.font = `italic 900 ${13 * k}px ${FONT}`;
    const w = Math.max(150 * k, ctx.measureText(p.label).width + 28 * k);
    const h = 26 * k;
    ctx.fillStyle = p.fill;
    ctx.beginPath();
    ctx.roundRect(x, bottom - h, w, h, h / 2);
    ctx.fill();
    text(ctx, p.label, x + w / 2, bottom - h + h * 0.7, 13 * k, p.ink, 'center', '900');
    bottom -= h + 6 * k;
  }
}

/** The mark of a tyre: a dark tyre with the colour of its compound on the sidewall and the letter of it in the middle. */
export function drawTyre(ctx: CanvasRenderingContext2D, id: TyreId, cx: number, cy: number, r: number): void {
  const def = TYRES[id];
  ctx.fillStyle = '#15161b';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = def.color;
  ctx.lineWidth = r * 0.26;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  ctx.stroke();
  text(ctx, def.name[0]!.toUpperCase(), cx, cy + r * 0.36, r * 1.05, '#ffffff', 'center', '900', false);
}

/** The gear of a car at this speed: a number from 1 to 8 (an arcade car has no gearbox, but a car in the pits looks silly without one). */
function gearOf(car: Car): string {
  if (car.speed < 12 * PACE) return 'N';
  const along = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
  if (along < -6 * PACE) return 'R';
  return String(clamp(1 + Math.floor((car.speed / Math.max(1, car.spec.topSpeed)) * 7.4), 1, 8));
}

function drawDash(ctx: CanvasRenderingContext2D, H: number, k: number, car: Car, race: Race, at?: { x: number; bottom: number }): void {
  const wet = race.wetness;
  const w = 252 * k;
  const h = DASH_HEIGHT * k;
  const x = at ? at.x : 16 * k;
  const y = at ? at.bottom - h : H - h - 16 * k;
  panel(ctx, x, y, w, h, 12 * k);
  const kmh = Math.round(car.speed * KMH);
  text(ctx, String(kmh), x + 14 * k, y + 50 * k, 50 * k, '#ffffff');
  const sw = ctx.measureText(String(kmh)).width;
  text(ctx, 'KM/H', x + 20 * k + sw, y + 50 * k, 14 * k, 'rgba(255,255,255,0.65)');
  text(ctx, 'GEAR', x + w - 14 * k, y + 20 * k, 11 * k, 'rgba(255,255,255,0.6)', 'right');
  text(ctx, gearOf(car), x + w - 14 * k, y + 50 * k, 34 * k, '#ffd23f', 'right');

  const bx = x + 46 * k;
  const bw = w - 46 * k - 14 * k;
  const life = clamp(1 - car.wear, 0, 1);
  drawTyre(ctx, car.tyre, x + 27 * k, y + 80 * k, 12 * k);
  bar(ctx, bx, y + 76 * k, bw, 10 * k, life, `hsl(${120 * life}, 85%, ${life < 0.3 ? 52 : 46}%)`);
  text(ctx, `${TYRES[car.tyre].name.toUpperCase()} TYRES`, bx, y + 72 * k, 11 * k, 'rgba(255,255,255,0.6)');
  text(ctx, `${Math.round(life * 100)}%`, bx + bw, y + 72 * k, 12 * k, 'rgba(255,255,255,0.85)', 'right', '700', false);

  // How warm the tyres are: they only grip in the green, and a car on cold ones slides.
  const tyre = tyreHeat(car, wet);
  text(ctx, 'TYRE TEMP', bx, y + 100 * k, 11 * k, 'rgba(255,255,255,0.6)');
  text(ctx, tyre.label, bx + bw, y + 100 * k, 11.5 * k, tyre.color, 'right', '800', false);
  drawTempGauge(ctx, bx, y + 105 * k, bw, 8 * k, k, car.temp, wet);

  // The armour of the car, and the fuel it has left: how much, against what the flag needs (the tick), and in laps of fuel.
  const ratio = car.health;
  const half = (w - 28 * k - 10 * k) / 2;
  bar(ctx, x + 14 * k, y + 130 * k, half, 10 * k, ratio, `hsl(${120 * ratio}, 85%, ${ratio < 0.3 ? 52 : 46}%)`);
  text(ctx, 'CHASSIS', x + 14 * k, y + 126 * k, 11 * k, 'rgba(255,255,255,0.6)');
  text(ctx, `${Math.ceil(ratio * 100)}%`, x + 14 * k + half, y + 126 * k, 12 * k, 'rgba(255,255,255,0.85)', 'right', '700', false);
  drawFuelGauge(ctx, x + 24 * k + half, y + 126 * k, half, k, car, race);

  // ERS deployment and charge, and the state of the wings: X (open, low drag) or Z (shut, high downforce).
  const ers = clamp(car.ers, 0, 1);
  const deploying = car.boost > ERS_ACTIVE;
  const hot = car.overtake ? PURPLE : BOOST_COLOR;
  const label = car.overtake ? (deploying ? 'OVERTAKE ACTIVE' : 'OVERTAKE READY') : (deploying ? 'ERS DEPLOYING' : 'ERS BATTERY');
  const chipW = 38 * k;
  const barW = w - 28 * k - chipW - 8 * k;
  text(ctx, label, x + 14 * k, y + 156 * k, 11 * k, deploying || car.overtake ? hot : 'rgba(255,255,255,0.6)');
  text(ctx, `${Math.round(ers * 100)}%`, x + 14 * k + barW, y + 156 * k, 12 * k, 'rgba(255,255,255,0.85)', 'right', '700', false);
  bar(ctx, x + 14 * k, y + 162 * k, barW, 10 * k, ers, ers < 0.15 ? '#ff5a4a' : hot);
  const open = car.aero > 0.5;
  const cx = x + w - 14 * k - chipW;
  ctx.fillStyle = open ? 'rgba(89,224,255,0.95)' : 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.roundRect(cx, y + 150 * k, chipW, 24 * k, 8 * k);
  ctx.fill();
  text(ctx, open ? 'X' : 'Z', cx + chipW / 2, y + 168 * k, 16 * k, open ? '#04202a' : 'rgba(255,255,255,0.8)', 'center', '900');
}

/** What the fuel gauge says of a car: the share of the gauge that is full, where the flag needs it to be (a tick), the colour, and the words. */
export function fuelState(car: Car, race: Race): { fill: number; need: number; color: string; label: string; short: number } {
  const session = race.kind === 'qualifying';
  const scale = session ? FUEL.session.laps : race.fuelNeed * 1.2;
  const need = race.fuelToFinish(car);
  // In a race: the laps to spare (or to save) against what the rest of the race needs. In a session: the laps that are left.
  const spare = car.fuel - need;
  const short = session ? Math.max(0, 1 - car.fuel) : Math.max(0, -spare);
  const shown = Math.round((session ? car.fuel : spare) * 10) / 10;
  const label = session ? `${shown.toFixed(1)} LAPS` : `${shown >= 0 ? '+' : '-'}${Math.abs(shown).toFixed(1)}`;
  const color = car.out === 'fuel' || short > 0.25 ? '#ff5a4a' : short > 0.03 ? '#ffb21a' : '#7dff9a';
  return { fill: clamp(car.fuel / scale, 0, 1), need: clamp(need / scale, 0, 1), color, label, short };
}

/** The fuel of a car: a bar with a tick where the flag needs it to be, and the laps to spare or to save beside it. */
function drawFuelGauge(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, k: number, car: Car, race: Race): void {
  const f = fuelState(car, race);
  text(ctx, 'FUEL', x, y, 11 * k, 'rgba(255,255,255,0.6)');
  text(ctx, f.label, x + w, y, 12 * k, f.color, 'right', '700', false);
  bar(ctx, x, y + 4 * k, w, 10 * k, f.fill, f.color);
  if (race.kind === 'race' && f.need > 0 && !car.finished) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + w * f.need - 1.2 * k, y + 1 * k, 2.4 * k, 16 * k);
  }
}

/** What the tyres' temperature is doing to the grip of a car: `cold`, `hot` or `ready`, the share of grip that is lost, and the words and colour for the dash. */
export function tyreHeat(car: Car, wet: number): { state: 'cold' | 'ready' | 'hot'; loss: number; label: string; color: string } {
  const k = 1 - TYRE_TEMP.wetShift * wet;
  const grip = tempGrip(car.temp, wet);
  const loss = Math.round((1 - grip) * 100);
  if (car.temp < TYRE_TEMP.low * k - 0.03) return { state: 'cold', loss, label: loss > 0 ? `COLD  -${loss}% GRIP` : 'COLD', color: '#8fd0ff' };
  if (car.temp > TYRE_TEMP.high * k + 0.03) return { state: 'hot', loss, label: loss > 0 ? `HOT  -${loss}% GRIP` : 'HOT', color: '#ff9a66' };
  return { state: 'ready', loss, label: 'READY', color: '#7dff9a' };
}

/** The gauge of the temperature of the tyres: the cold side, the window they grip best in (green), the hot side, and a marker where they are now. */
function drawTempGauge(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k: number, temp: number, wet: number): void {
  const shift = 1 - TYRE_TEMP.wetShift * wet;
  const lo = clamp((TYRE_TEMP.low * shift) / TYRE_TEMP.max, 0, 1);
  const hi = clamp((TYRE_TEMP.high * shift) / TYRE_TEMP.max, 0, 1);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(86,172,255,0.5)';
  ctx.fillRect(x, y, w * lo, h);
  ctx.fillStyle = 'rgba(96,232,128,0.78)';
  ctx.fillRect(x + w * lo, y, w * (hi - lo), h);
  ctx.fillStyle = 'rgba(255,100,70,0.55)';
  ctx.fillRect(x + w * hi, y, w * (1 - hi), h);
  ctx.restore();
  const mx = x + w * clamp(temp / TYRE_TEMP.max, 0, 1);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(mx - 1.5 * k, y - 2 * k, 3 * k, h + 4 * k);
  ctx.beginPath();
  ctx.moveTo(mx - 4 * k, y - 5 * k);
  ctx.lineTo(mx + 4 * k, y - 5 * k);
  ctx.lineTo(mx, y - 1 * k);
  ctx.closePath();
  ctx.fill();
}

export function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frac: number, color: string): void {
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(h, w * clamp(frac, 0, 1)), h, h / 2);
  ctx.fill();
}

/** The key (or button) of a control as a white chip in the corner of a panel; a long name gets a smaller print and a wider chip. */
export function keyChip(ctx: CanvasRenderingContext2D, k: number, key: string, x: number, y: number): number {
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  const keySize = key.length <= 1 ? 16 : key.length <= 3 ? 13 : 10;
  const chipW = key.length <= 1 ? 22 * k : Math.max(22 * k, textWidth(ctx, key, keySize * k) + 10 * k);
  ctx.beginPath();
  ctx.roundRect(x + 8 * k, y + 8 * k, chipW, 22 * k, 6 * k);
  ctx.fill();
  text(ctx, key, x + 8 * k + chipW / 2, y + (19 + keySize * 0.36) * k, keySize * k, '#15151a', 'center', '900', false);
  return chipW;
}

/**
 * The two panels of the pit wall, bottom right: the stop (asking for it, going through it) and the tyres that will be fitted. In a
 * qualifying session the first is the way out of the garage, and the second the tyres for the next run.
 */
function drawPitPanel(ctx: CanvasRenderingContext2D, W: number, H: number, k: number, s: HudState): void {
  const car = s.focus;
  const race = s.race;
  const session = race.kind === 'qualifying';
  const bh = 88 * k;
  const y = H - bh - 16 * k;
  // The tyres the pit wall would fit: the ones that suit the weather and the distance left; for a session, the soft ones for a quick lap.
  const advice: TyreId = session ? (race.wetness > 0.5 ? 'wet' : 'soft') : race.recommendedTyre(car);

  // The tyres to fit: one chip for each, the chosen one ringed, and a star under the one that is advised.
  const tw = 172 * k;
  const tx = W - tw - 16 * k;
  panel(ctx, tx, y, tw, bh, 12 * k);
  keyChip(ctx, k, s.keys.tyre, tx, y);
  text(ctx, session ? 'TYRES TO FIT' : 'PIT TYRES', tx + tw - 10 * k, y + 22 * k, 11 * k, 'rgba(255,255,255,0.55)', 'right');
  const step = (tw - 20 * k) / TYRE_ORDER.length;
  TYRE_ORDER.forEach((id, i) => {
    const cx = tx + 10 * k + step * (i + 0.5);
    const chosen = id === car.pitTyre;
    const suits = race.isWet === (id === 'wet');
    ctx.globalAlpha = chosen ? 1 : 0.55;
    drawTyre(ctx, id, cx, y + 48 * k, (chosen ? 14 : 11.5) * k);
    ctx.globalAlpha = 1;
    if (chosen) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.arc(cx, y + 48 * k, 17 * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (!suits && chosen) text(ctx, '!', cx + 14 * k, y + 38 * k, 14 * k, '#ff6b6b', 'center', '900');
    if (id === advice) text(ctx, '★', cx, y + 74 * k, 11 * k, '#ffd23f', 'center', '900', false);
  });
  text(ctx, TYRES[car.pitTyre].name.toUpperCase(), tx + tw / 2, y + bh - 7 * k, 10.5 * k, 'rgba(255,255,255,0.7)', 'center', '700', false);

  // The stop, or the way out of the garage.
  const pw = 168 * k;
  const px = tx - pw - 8 * k;
  const stage = car.pitStage;
  const parked = stage === 'garage';
  const owes = race.kind === 'race' && race.mandatoryStop && car.pitStops === 0 && !car.finished;
  const hot = (stage !== 'none' && !parked) || car.pitWant;
  panel(ctx, px, y, pw, bh, 12 * k, hot ? 0.7 : 0.55);
  if (hot || (owes && stage === 'none' && !car.pitWant) || (parked && race.phase === 'running' && !race.chequered)) {
    ctx.strokeStyle = hot ? 'rgba(255,178,26,0.95)' : parked ? 'rgba(125,255,154,0.9)' : 'rgba(255,107,90,0.8)';
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.roundRect(px, y, pw, bh, 12 * k);
    ctx.stroke();
  }
  keyChip(ctx, k, s.keys.pit, px, y);
  text(ctx, session ? (parked ? 'GO OUT' : 'PIT') : 'PIT STOP', px + pw - 10 * k, y + 22 * k, 11 * k, 'rgba(255,255,255,0.55)', 'right');
  const sub = (label: string, color = 'rgba(255,255,255,0.7)'): void => text(ctx, label, px + 14 * k, y + bh - 10 * k, 10.5 * k, color, 'left', '700', false);
  if (stage === 'service') {
    text(ctx, car.pitTime.toFixed(1), px + 14 * k, y + 62 * k, 34 * k, PIT_COLOR);
    text(ctx, 'S', px + 14 * k + ctx.measureText(car.pitTime.toFixed(1)).width + 4 * k, y + 62 * k, 14 * k, PIT_COLOR);
    bar(ctx, px + 10 * k, y + bh - 16 * k, pw - 20 * k, 6 * k, 1 - car.pitTime / Math.max(0.1, car.pitTotal), PIT_COLOR);
  } else if (parked) {
    const open = race.phase === 'running' && !race.chequered;
    text(ctx, open ? 'READY' : 'CLOSED', px + 14 * k, y + 56 * k, 22 * k, open ? '#7dff9a' : 'rgba(255,255,255,0.6)');
    sub(open ? `${TYRES[car.pitTyre].name.toLowerCase()} tyres on the next run` : 'the flag has fallen');
  } else if (stage !== 'none') {
    text(ctx, stage === 'out' ? 'GO GO GO' : 'PIT LANE', px + 14 * k, y + 56 * k, 20 * k, PIT_COLOR);
    sub(stage === 'out' ? 'leaving the pits' : session ? 'backing into your bay' : 'braking for your box', 'rgba(255,255,255,0.7)');
  } else if (car.pitWant) {
    text(ctx, 'BOX BOX', px + 14 * k, y + 56 * k, 22 * k, PIT_COLOR);
    sub(session ? 'in at the end of the lap' : `at the end of the lap: ${TYRES[car.pitTyre].name.toLowerCase()}`, 'rgba(255,255,255,0.75)');
  } else if (session) {
    text(ctx, 'ON TRACK', px + 14 * k, y + 56 * k, 20 * k, '#ffffff');
    sub('call the car in when you are done');
  } else if (owes) {
    // A Grand Prix needs a stop for tyres: not making one costs time at the flag.
    text(ctx, 'MUST PIT', px + 14 * k, y + 56 * k, 22 * k, '#ff8f7a');
    sub(`+${STOP_PENALTY} s if the stop is not made`, '#ffb4a6');
  } else {
    text(ctx, 'READY', px + 14 * k, y + 56 * k, 22 * k, '#ffffff');
    sub(`${car.pitStops} stop${car.pitStops === 1 ? '' : 's'} so far`, 'rgba(255,255,255,0.6)');
  }
}

/** The five lights of a start, which come on one by one and go out together. */
function drawLights(ctx: CanvasRenderingContext2D, W: number, H: number, k: number, lit: number): void {
  const n = 5;
  const r = 17 * k;
  const gap = 14 * k;
  const pad = 15 * k;
  const w = pad * 2 + n * 2 * r + (n - 1) * gap;
  const h = 2 * r + pad * 2;
  const x = (W - w) / 2;
  const y = H * 0.13;
  panel(ctx, x, y, w, h, 16 * k, 0.78);
  for (let i = 0; i < n; i++) {
    const cx = x + pad + r + i * (2 * r + gap);
    const cy = y + h / 2;
    const on = i < lit;
    ctx.fillStyle = on ? '#ff2a1f' : '#3a0d0f';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (on) {
      const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.4);
      g.addColorStop(0, 'rgba(255,60,40,0.55)');
      g.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy - r * 0.35, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  outlined(ctx, lit >= n ? 'LIGHTS  OUT  IN  A  MOMENT' : 'GET  READY', W / 2, y + h + 22 * k, 16 * k, '#ffe08a');
}

function drawFeed(ctx: CanvasRenderingContext2D, W: number, k: number, feed: FeedItem[]): void {
  let y = 100 * k;
  for (const item of feed.slice(-4)) {
    const a = clamp(item.ttl / 0.6, 0, 1);
    ctx.globalAlpha = a;
    outlined(ctx, item.text, W / 2, y, 17 * k, item.color);
    y += 24 * k;
  }
  ctx.globalAlpha = 1;
}

function drawHints(ctx: CanvasRenderingContext2D, W: number, H: number, k: number, keys: HudKeys, pit: boolean, session: boolean): void {
  const items = session
    ? [`${keys.accel} GAS`, `${keys.brake} BRAKE`, `${keys.steer} STEER`, `${keys.boost} BOOST`, `${keys.pit} GO OUT / COME IN`, `${keys.tyre} TYRES`, `${keys.reset} RESET`]
    : [`${keys.accel} GAS`, `${keys.brake} BRAKE / REVERSE`, `${keys.steer} STEER`, `${keys.boost} BOOST`, ...(pit ? [`${keys.pit} PIT STOP`, `${keys.tyre} PIT TYRES`] : []), `${keys.reset} RESET`];
  ctx.font = `700 ${13 * k}px ${FONT}`;
  const pad = 14 * k;
  const gap = 18 * k;
  const widths = items.map((t) => ctx.measureText(t).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1) + pad * 2;
  const x = W / 2 - total / 2;
  const y = H - 150 * k;
  panel(ctx, x, y, total, 34 * k, 10 * k, 0.6);
  let cx = x + pad;
  items.forEach((t, i) => {
    text(ctx, t, cx, y + 22 * k, 13 * k, '#ffffff', 'left', '700', false);
    cx += widths[i]! + gap;
  });
}

function drawBanner(ctx: CanvasRenderingContext2D, W: number, H: number, k: number, b: Banner): void {
  const fadeIn = clamp(b.age / 0.12, 0, 1);
  const fadeOut = clamp((b.ttl - b.age) / 0.35, 0, 1);
  const pop = b.pop ? 1 + 0.45 * Math.max(0, 1 - b.age / 0.28) : 1;
  ctx.save();
  ctx.globalAlpha = Math.min(fadeIn, fadeOut);
  ctx.translate(W / 2, H * 0.42);
  ctx.scale(pop, pop);
  outlined(ctx, b.text, 0, 0, (b.text.length <= 3 ? 150 : 64) * k, b.color);
  if (b.sub) outlined(ctx, b.sub, 0, 62 * k, 24 * k, '#ffffff');
  ctx.restore();
}
