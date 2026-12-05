/**
 * Night mode: the world is drawn as usual and then covered with the dark, which every light cuts open. It only changes how a race
 * looks (nothing in the race knows about it), so it can be switched on and off in the middle of one, and a race that is not run at
 * night does none of this work.
 *
 * A Grand Prix at night is run under floodlights: masts along the road light it, the grandstands and the pit lane glow, and the cars
 * carry a headlight and the red lights at the back (brighter under the brakes, and a rain light when the road is wet). The picture
 * of the light is made at a fraction of the size of the view (light is soft, so it loses nothing, and it costs far less); coloured
 * glows go on top of it.
 */
import { clamp, wrapAngle } from '../core/math';
import { PACE } from '../game/data';
import type { Race } from '../game/race';
import { TrackPoint, type Track } from '../game/track';
import type { Effects } from './effects';
import { createCanvas } from './sprites';
import type { ViewRect } from './trackView';

/** How dark it is where no light reaches: 0 would be day and 1 pitch black. The road stays readable by its floodlights. */
export const NIGHT_DARKNESS = 0.8;
/** The colour of the night, as the red, green and blue of the dark. */
const NIGHT_COLOR = '4, 8, 30';
/** The light is painted at this share of the size of the view, and no wider than the second number (pixels). */
const LIGHT_SCALE = 0.4;
const MAX_LIGHTMAP_WIDTH = 960;
/** The most lights a view has: what comes last is the first to be left out. */
export const MAX_LIGHTS = 320;
/** Floodlight masts stand this far apart along the road (world units), one side and then the other. */
export const LAMP_SPACING = 480;
/** How far a mast lights the road, and how far outside the barrier it stands (world units). */
const LAMP_REACH = 400;
export const LAMP_SETBACK = 34;

/** The three kinds of light: a cone (a headlight), a glow that cuts the dark, and a coloured glow that is added on top of it. */
export const CONE = 0;
export const GLOW = 1;
export const TINT = 2;

/** One light, in the pixels of the view. A cone reaches `len` ahead of (x, y) in the direction of `angle`, `wid` across at its end. */
export interface Light {
  kind: number;
  x: number;
  y: number;
  angle: number;
  /** The length of a cone, or the radius of a glow. */
  len: number;
  wid: number;
  /** How bright, from 0 to 1. */
  a: number;
  /** The colour of a coloured glow. */
  color: string;
}

/** What the layer needs to know of one view of one frame. */
export interface NightFrame {
  race: Race;
  fx: Effects;
  /** The world rectangle the view shows. */
  view: ViewRect;
  camX: number;
  camY: number;
  /** Pixels to a world unit. */
  scale: number;
  /** The size of the view in pixels, and how far the picture is shaken off centre in this frame. */
  w: number;
  h: number;
  shakeX: number;
  shakeY: number;
  /** How far the picture is between the last two steps of the race (0 to 1), and the clock of the view in seconds. */
  alpha: number;
  time: number;
  /** Set when frames have been running late: the coloured glows are then left out, which saves the most. */
  lean?: boolean;
}

/** Where the floodlight masts of a track stand, as x and y one after the other: just outside the barrier, one side and then the other. */
export function lampPositions(track: Track): number[] {
  const pt = new TrackPoint();
  const out: number[] = [];
  for (let i = 0, s = LAMP_SPACING / 2; s < track.length; s += LAMP_SPACING, i++) {
    track.pointAt(s, pt);
    const side = i % 2 === 0 ? 1 : -1;
    const sh = side === 1 ? pt.shL : pt.shR;
    const lateral = side * (pt.hw + sh + LAMP_SETBACK);
    out.push(pt.x + pt.nx * lateral, pt.y + pt.ny * lateral);
  }
  return out;
}

type MakeCanvas = (w: number, h: number) => [HTMLCanvasElement, CanvasRenderingContext2D];

/** How bright the pale beam of a headlight is added on top of the road it lights. */
const BEAM_LEVEL = 0.34;
const GLOW_SIZE = 128;
const CONE_W = 256;
const CONE_H = 160;
const WHITE = '#ffffff';
/** Coloured glows are painted once for each colour; the colours of the game are few, and past this many the rest glow white. */
const MAX_TINTS = 64;

export class NightLayer {
  /** The lights of the last frame (the first `count` of them). Kept for the tests; the layer reuses these records every frame. */
  readonly lights: Light[] = Array.from({ length: MAX_LIGHTS }, () => ({ kind: CONE, x: 0, y: 0, angle: 0, len: 0, wid: 0, a: 0, color: '' }));
  count = 0;

  private map: HTMLCanvasElement | null = null;
  private mapCtx: CanvasRenderingContext2D | null = null;
  private glowCanvas: HTMLCanvasElement | null = null;
  private glowCtx: CanvasRenderingContext2D | null = null;
  private glow: HTMLCanvasElement | null = null;
  private cone: HTMLCanvasElement | null = null;
  private beam: HTMLCanvasElement | null = null;
  private readonly tints = new Map<string, HTMLCanvasElement>();
  private lampTrack: Track | null = null;
  private lamps: number[] = [];
  private stands: number[] = [];

  constructor(private readonly make: MakeCanvas = createCanvas) {}

  private add(kind: number, x: number, y: number, angle: number, len: number, wid: number, a: number, color: string): void {
    if (this.count >= MAX_LIGHTS || a <= 0.01 || len < 1) return;
    const l = this.lights[this.count++]!;
    l.kind = kind;
    l.x = x;
    l.y = y;
    l.angle = angle;
    l.len = len;
    l.wid = wid;
    l.a = a;
    l.color = color;
  }

  /** Works out everything that shines in this view of this frame; returns how many lights that is. */
  collect(f: NightFrame): number {
    this.count = 0;
    const { race, view, camX, camY, scale, alpha, time } = f;
    const ox = f.w / 2 + f.shakeX;
    const oy = f.h / 2 + f.shakeY;
    const near = (x: number, y: number, m: number): boolean => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;
    const rain = race.wetness > 0.35;

    // The cars first: they are what the dark is for.
    for (const car of race.cars) {
      const wx = car.px + (car.x - car.px) * alpha;
      const wy = car.py + (car.y - car.py) * alpha;
      // A car out of the view may still throw its light into it.
      if (!near(wx, wy, 900)) continue;
      const x = (wx - camX) * scale + ox;
      const y = (wy - camY) * scale + oy;
      const a = car.pa + wrapAngle(car.angle - car.pa) * alpha;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const fast = clamp(car.speed / (650 * PACE), 0, 1);
      const len = (car.human ? 430 + 380 * fast : 280 + 220 * fast) * scale;
      const nose = car.spec.length * 0.42 * scale;
      this.add(CONE, x + c * nose, y + s * nose, a, len, len * 0.55, car.human ? 1 : 0.8, '');
      this.add(GLOW, x, y, 0, (car.human ? 100 : 86) * scale, 0, 0.95, '');
      // The red lights at the back: two small ones that are brighter under the brakes, and in the rain the big rain light in the middle.
      const rear = car.spec.length * 0.48 * scale;
      const side = car.spec.width * 0.3 * scale;
      const bright = car.braking > 0 ? 0.95 : 0.45;
      const rx = x - c * rear;
      const ry = y - s * rear;
      this.add(TINT, rx - s * side, ry + c * side, 0, Math.max(4, 14 * scale), 0, bright, '#ff2a2a');
      this.add(TINT, rx + s * side, ry - c * side, 0, Math.max(4, 14 * scale), 0, bright, '#ff2a2a');
      if (rain) this.add(TINT, rx, ry, 0, Math.max(6, 24 * scale), 0, 0.95, '#ff3b30');
    }

    // The floodlight masts.
    if (this.lampTrack !== race.track) {
      this.lampTrack = race.track;
      this.lamps = lampPositions(race.track);
      this.stands = [];
      for (const it of race.track.scenery) if (it.kind === 'stand') this.stands.push(it.x, it.y);
    }
    const lamps = this.lamps;
    for (let i = 0; i < lamps.length; i += 2) {
      const lx = lamps[i]!;
      const ly = lamps[i + 1]!;
      if (!near(lx, ly, LAMP_REACH)) continue;
      const x = (lx - camX) * scale + ox;
      const y = (ly - camY) * scale + oy;
      this.add(GLOW, x, y, 0, LAMP_REACH * scale, 0, 0.85, '');
      this.add(TINT, x, y, 0, 320 * scale, 0, rain ? 0.28 : 0.22, rain ? '#cfe6ff' : '#fff0cf');
      this.add(TINT, x, y, 0, Math.max(5, 24 * scale), 0, 0.95, '#ffffff');
    }

    // The grandstands glow warm, and the pit lane is lit like a workshop.
    const stands = this.stands;
    for (let i = 0; i < stands.length; i += 2) {
      const sx = stands[i]!;
      const sy = stands[i + 1]!;
      if (!near(sx, sy, 330)) continue;
      const x = (sx - camX) * scale + ox;
      const y = (sy - camY) * scale + oy;
      this.add(GLOW, x, y, 0, 260 * scale, 0, 0.75, '');
      this.add(TINT, x, y, 0, 240 * scale, 0, 0.18, '#ffd9a0');
    }
    const pit = race.track.pit;
    if (pit) {
      const p = new TrackPoint();
      for (let u = pit.entry; u <= pit.exit; u += 240) {
        race.track.pointAt(u, p);
        const d = pit.side * (p.hw + pit.bayOffset);
        const wx = p.x + p.nx * d;
        const wy = p.y + p.ny * d;
        if (!near(wx, wy, 440)) continue;
        const x = (wx - camX) * scale + ox;
        const y = (wy - camY) * scale + oy;
        this.add(GLOW, x, y, 0, 330 * scale, 0, 0.8, '');
        this.add(TINT, x, y, 0, 270 * scale, 0, 0.16, '#d6ecff');
      }
    }

    // Sparks and the like, last: they are the first to go when there are too many lights.
    f.fx.eachGlow(view, (wx, wy, radius, brightness, color) => {
      const x = (wx - camX) * scale + ox;
      const y = (wy - camY) * scale + oy;
      this.add(GLOW, x, y, 0, radius * scale, 0, Math.min(1, brightness), '');
      this.add(TINT, x, y, 0, radius * 0.9 * scale, 0, brightness * 0.5, color);
    });
    void time;
    return this.count;
  }

  /** Paints the dark over what the current transform of `ctx` has drawn in the view (`w` by `h` pixels), lights cut out of it. */
  draw(ctx: CanvasRenderingContext2D, f: NightFrame): void {
    const n = this.collect(f);
    const k = Math.min(LIGHT_SCALE, MAX_LIGHTMAP_WIDTH / Math.max(1, f.w));
    const lw = Math.max(1, Math.ceil(f.w * k));
    const lh = Math.max(1, Math.ceil(f.h * k));
    const lc = this.lightmap(lw, lh);

    // The dark everywhere, then the light cut out of it.
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.globalCompositeOperation = 'source-over';
    lc.globalAlpha = 1;
    lc.clearRect(0, 0, lw, lh);
    lc.fillStyle = `rgba(${NIGHT_COLOR}, ${NIGHT_DARKNESS})`;
    lc.fillRect(0, 0, lw, lh);
    lc.globalCompositeOperation = 'destination-out';
    const glow = this.glowSprite();
    const cone = this.coneSprite();
    let tints = 0;
    for (let i = 0; i < n; i++) {
      const l = this.lights[i]!;
      if (l.kind === TINT) {
        tints++;
        continue;
      }
      if (l.kind === CONE) tints++;
      lc.globalAlpha = l.a;
      if (l.kind === CONE) {
        const c = Math.cos(l.angle) * k;
        const s = Math.sin(l.angle) * k;
        lc.setTransform(c, s, -s, c, l.x * k, l.y * k);
        lc.drawImage(cone, 0, -l.wid / 2, l.len, l.wid);
      } else {
        lc.setTransform(k, 0, 0, k, 0, 0);
        lc.drawImage(glow, l.x - l.len, l.y - l.len, l.len * 2, l.len * 2);
      }
    }
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.globalAlpha = 1;
    lc.globalCompositeOperation = 'source-over';

    // The coloured glows of lamps, tail lights and the rest are added up in a picture of their own, at the same small size, so that
    // the big ones cost no more than the small ones; late frames go without them. A headlight is added here too, as a pale beam:
    // a wet road is dark even where it is lit, and the beam is what shows that it is.
    const coloured = tints > 0 && !f.lean;
    if (coloured) {
      const gc = this.glowmap(lw, lh);
      gc.setTransform(1, 0, 0, 1, 0, 0);
      gc.globalCompositeOperation = 'source-over';
      gc.globalAlpha = 1;
      gc.clearRect(0, 0, lw, lh);
      gc.globalCompositeOperation = 'lighter';
      const beam = this.beamSprite();
      for (let i = 0; i < n; i++) {
        const l = this.lights[i]!;
        if (l.kind === CONE) {
          const c = Math.cos(l.angle) * k;
          const s = Math.sin(l.angle) * k;
          gc.setTransform(c, s, -s, c, l.x * k, l.y * k);
          gc.globalAlpha = l.a * BEAM_LEVEL;
          gc.drawImage(beam, 0, -l.wid / 2, l.len, l.wid);
          continue;
        }
        if (l.kind !== TINT) continue;
        gc.setTransform(k, 0, 0, k, 0, 0);
        gc.globalAlpha = l.a;
        gc.drawImage(this.tintSprite(l.color), l.x - l.len, l.y - l.len, l.len * 2, l.len * 2);
      }
      gc.setTransform(1, 0, 0, 1, 0, 0);
      gc.globalAlpha = 1;
      gc.globalCompositeOperation = 'source-over';
    }

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.map!, 0, 0, lw, lh, 0, 0, f.w, f.h);
    if (coloured) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.glowCanvas!, 0, 0, lw, lh, 0, 0, f.w, f.h);
    }
    ctx.restore();
  }

  /** The picture of the light, at least `lw` by `lh` pixels: made when first needed and only ever made bigger. */
  private lightmap(lw: number, lh: number): CanvasRenderingContext2D {
    if (!this.map || !this.mapCtx) {
      [this.map, this.mapCtx] = this.make(lw, lh);
    } else if (this.map.width < lw || this.map.height < lh) {
      this.map.width = Math.max(this.map.width, lw);
      this.map.height = Math.max(this.map.height, lh);
    }
    return this.mapCtx!;
  }

  /** The picture of the coloured glows, the same way. */
  private glowmap(lw: number, lh: number): CanvasRenderingContext2D {
    if (!this.glowCanvas || !this.glowCtx) {
      [this.glowCanvas, this.glowCtx] = this.make(lw, lh);
    } else if (this.glowCanvas.width < lw || this.glowCanvas.height < lh) {
      this.glowCanvas.width = Math.max(this.glowCanvas.width, lw);
      this.glowCanvas.height = Math.max(this.glowCanvas.height, lh);
    }
    return this.glowCtx!;
  }

  /** A soft white disc that fades to nothing at its edge: the mould of every glow. */
  private glowSprite(): HTMLCanvasElement {
    if (!this.glow) {
      const [canvas, g] = this.make(GLOW_SIZE, GLOW_SIZE);
      const r = GLOW_SIZE / 2;
      const fade = g.createRadialGradient(r, r, 0, r, r, r);
      fade.addColorStop(0, 'rgba(255,255,255,1)');
      fade.addColorStop(0.35, 'rgba(255,255,255,0.7)');
      fade.addColorStop(0.7, 'rgba(255,255,255,0.22)');
      fade.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fade;
      g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
      this.glow = canvas;
    }
    return this.glow;
  }

  /** A headlight: a beam that starts narrow at the left edge, in the middle, spreads out and fades with the distance. */
  private coneSprite(): HTMLCanvasElement {
    if (!this.cone) {
      const [canvas, g] = this.make(CONE_W, CONE_H);
      const mid = CONE_H / 2;
      // Several beams, each wider and fainter than the last, so that the middle is bright and the edges soft.
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = 'rgba(255,255,255,0.2)';
      for (let i = 0; i < 7; i++) {
        const spread = 0.35 + 0.65 * (i / 6);
        g.beginPath();
        g.moveTo(0, mid - 6);
        g.lineTo(CONE_W, mid - mid * spread);
        g.lineTo(CONE_W, mid + mid * spread);
        g.lineTo(0, mid + 6);
        g.closePath();
        g.fill();
      }
      g.globalCompositeOperation = 'destination-in';
      const fade = g.createLinearGradient(0, 0, CONE_W, 0);
      fade.addColorStop(0, 'rgba(255,255,255,1)');
      fade.addColorStop(0.55, 'rgba(255,255,255,0.7)');
      fade.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fade;
      g.fillRect(0, 0, CONE_W, CONE_H);
      this.cone = canvas;
    }
    return this.cone;
  }

  /** The pale warm light of a headlight, the shape of the cone that cuts the dark. */
  private beamSprite(): HTMLCanvasElement {
    if (!this.beam) {
      const [canvas, g] = this.make(CONE_W, CONE_H);
      g.fillStyle = '#fff1c8';
      g.fillRect(0, 0, CONE_W, CONE_H);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(this.coneSprite(), 0, 0);
      this.beam = canvas;
    }
    return this.beam;
  }

  /** A glow of one colour: the white glow, coloured in. */
  private tintSprite(color: string): HTMLCanvasElement {
    let sprite = this.tints.get(color);
    if (sprite) return sprite;
    if (color !== WHITE && this.tints.size >= MAX_TINTS) return this.tintSprite(WHITE);
    const [canvas, g] = this.make(GLOW_SIZE, GLOW_SIZE);
    g.fillStyle = color;
    g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.glowSprite(), 0, 0);
    this.tints.set(color, canvas);
    sprite = canvas;
    return sprite;
  }
}
