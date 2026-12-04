import { TAU } from '../core/math';
import { Rng } from '../core/rng';
import type { SceneryKind, ThemeId } from '../game/data';
import { STAND_SIZES } from '../game/circuit';
import { createCanvas, shade } from './sprites';

export interface SceneryArt {
  canvas: HTMLCanvasElement;
  /** World size of the sprite's width/height at scale 1. */
  w: number;
  h: number;
  /** Solid footprint (buildings only), used to cast a shadow along world axes. */
  footprint?: { w: number; h: number };
}

const sceneryCache = new Map<string, SceneryArt>();
const SCENERY_RES = 2;
const STAND_PAD = 16;

const ROCK_PALETTE: Record<ThemeId, [string, string]> = {
  meadow: ['#8a8f98', '#c0c5cc'],
  coast: ['#9a9486', '#d2ccbc'],
  desert: ['#b9966b', '#dcc197'],
  city: ['#7b8088', '#aab0b9'],
};

function blob(ctx: CanvasRenderingContext2D, rng: Rng, cx: number, cy: number, radius: number, verts: number, jitter: number): void {
  ctx.beginPath();
  for (let i = 0; i < verts; i++) {
    const a = (i / verts) * TAU;
    const r = radius * (1 - jitter + rng.next() * jitter * 2);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

const CROWD = ['#e23b3b', '#f4f4f4', '#3a72d8', '#ffd23f', '#2bb673', '#ff7a1a', '#101014', '#a05cd8', '#f08aa8'];
const ROOFS = ['#e8ebf0', '#d9dfe8', '#f1e8de', '#dfe8e2'];
const BANDS = ['#e10600', '#1d5fd6', '#ff7a1a', '#14a36f'];

/** A grandstand seen from above, its front towards +y (the road): rows of spectators, with a roof over the back of them. */
function drawStand(variant: number): SceneryArt {
  const [w, h] = STAND_SIZES[variant % STAND_SIZES.length]!;
  const rng = new Rng(variant * 4421 + 17);
  const R = 2;
  const cw = w + STAND_PAD * 2;
  const ch = h + STAND_PAD * 2;
  const [cv, ctx] = createCanvas(cw * R, ch * R);
  ctx.scale(R, R);
  ctx.translate(cw / 2, ch / 2);
  const x0 = -w / 2;
  const y0 = -h / 2;

  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x0 + 7, y0 + 10, w, h);
  // The terrace.
  ctx.fillStyle = '#9ba2ac';
  ctx.fillRect(x0, y0, w, h);
  const rows = 7;
  const front = y0 + h - 7;
  const back = y0 + 14;
  const section = 38 + (variant % 2) * 8;
  for (let r = 0; r < rows; r++) {
    const y = back + ((front - back) * r) / (rows - 1);
    ctx.fillStyle = r % 2 ? '#8a919b' : '#a3aab4';
    ctx.fillRect(x0 + 3, y - 4.2, w - 6, 8.4);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x0 + 3, y - 4.2, w - 6, 1);
    for (let x = x0 + 6; x < x0 + w - 6; x += 4.3) {
      const sec = Math.floor((x - x0) / section);
      const seat = CROWD[(sec * 3 + variant) % CROWD.length]!;
      if (rng.chance(0.08)) continue;
      ctx.fillStyle = seat;
      ctx.fillRect(x, y - 1.2, 3, 2.4);
      // A head, and a body that is the colour of the shirt.
      ctx.fillStyle = rng.chance(0.55) ? CROWD[rng.int(0, CROWD.length - 1)]! : '#e0b690';
      ctx.beginPath();
      ctx.arc(x + 1.5, y - 1.6, 1.5, 0, TAU);
      ctx.fill();
    }
  }
  // The roof over the back rows, with its shadow on the people beneath its edge.
  const roofH = h * 0.56;
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x0 - 2, y0 + roofH, w + 4, 9);
  ctx.fillStyle = ROOFS[variant % ROOFS.length]!;
  ctx.fillRect(x0 - 4, y0 - 4, w + 8, roofH + 4);
  ctx.strokeStyle = 'rgba(80,90,105,0.35)';
  ctx.lineWidth = 0.8;
  for (let x = x0 + 18; x < x0 + w; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x, y0 - 4);
    ctx.lineTo(x, y0 + roofH);
    ctx.stroke();
  }
  ctx.fillStyle = BANDS[variant % BANDS.length]!;
  ctx.fillRect(x0 - 4, y0 + roofH - 7, w + 8, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(x0 - 4, y0 + roofH - 7, w + 8, 1.4);
  ctx.save();
  ctx.fillStyle = shade(BANDS[variant % BANDS.length]!, -0.25);
  ctx.font = `italic 900 ${Math.round(roofH * 0.46)}px "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = 0.85;
  ctx.fillText(['FEEVER', 'GRAND PRIX', 'F1  FEEVER', 'PIETRO’S ARCADE'][variant % 4]!, 0, y0 + roofH * 0.45);
  ctx.restore();
  // The rail along the front.
  ctx.fillStyle = '#2a2d33';
  ctx.fillRect(x0, y0 + h - 2.5, w, 2.5);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  for (let x = x0 + 6; x < x0 + w; x += 22) ctx.fillRect(x, y0 + h - 2.5, 1.3, 2.5);
  return { canvas: cv, w: cw, h: ch };
}

function drawScenery(kind: SceneryKind, theme: ThemeId, variant: number): SceneryArt {
  if (kind === 'stand') return drawStand(variant);
  const rng = new Rng(variant * 7919 + kind.length * 131 + theme.length);
  const R = SCENERY_RES;
  const dims: Record<Exclude<SceneryKind, 'stand'>, [number, number]> = {
    tree: [96, 96], bush: [64, 64], rock: [56, 56], flowers: [64, 64], cactus: [60, 60], palm: [104, 104], building: [190, 150], crates: [64, 64],
  };
  const [w, h] = dims[kind];
  const [cv, ctx] = createCanvas(w * R, h * R);
  ctx.scale(R, R);
  ctx.translate(w / 2, h / 2);
  let footprint: { w: number; h: number } | undefined;

  const shadow = (rx: number, ry: number, ox = 5, oy = 7): void => {
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath();
    ctx.ellipse(ox, oy, rx, ry, 0, 0, TAU);
    ctx.fill();
  };

  switch (kind) {
    case 'tree': {
      shadow(34, 30);
      const greens = ['#1f5e2a', '#2f7d32', '#3e9a3c', '#58b04b'];
      for (let i = 0; i < 7; i++) {
        const a = rng.range(0, TAU);
        const d = rng.range(0, 18);
        const r = rng.range(15, 22);
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d;
        const g = ctx.createRadialGradient(x - 5, y - 6, 1, x, y, r);
        g.addColorStop(0, greens[3]!);
        g.addColorStop(0.55, greens[rng.int(1, 2)]!);
        g.addColorStop(1, greens[0]!);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'palm': {
      shadow(40, 34, 8, 10);
      const fronds = 9;
      for (let i = 0; i < fronds; i++) {
        const a = (i / fronds) * TAU + rng.range(-0.15, 0.15);
        const len = rng.range(30, 40);
        ctx.save();
        ctx.rotate(a);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, '#2e7d32');
        g.addColorStop(1, '#6cc04a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(2, 0);
        ctx.quadraticCurveTo(len * 0.5, -9, len, 0);
        ctx.quadraticCurveTo(len * 0.5, 9, 2, 0);
        ctx.fill();
        ctx.strokeStyle = 'rgba(20,70,25,0.7)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(2, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#7a5a34';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, TAU);
      ctx.fill();
      break;
    }
    case 'bush': {
      shadow(22, 18, 3, 5);
      for (let i = 0; i < 5; i++) {
        const a = rng.range(0, TAU);
        const d = rng.range(0, 11);
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d;
        const g = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, 12);
        g.addColorStop(0, '#5cb552');
        g.addColorStop(1, '#25652f');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, rng.range(9, 13), 0, TAU);
        ctx.fill();
      }
      if (variant % 2 === 1) {
        ctx.fillStyle = '#e8445a';
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.arc(rng.range(-12, 12), rng.range(-12, 12), 1.6, 0, TAU);
          ctx.fill();
        }
      }
      break;
    }
    case 'rock': {
      const [dark, light] = ROCK_PALETTE[theme];
      shadow(20, 16, 4, 6);
      blob(ctx, rng, 0, 0, 19, 8, 0.22);
      const g = ctx.createLinearGradient(-16, -16, 16, 16);
      g.addColorStop(0, light);
      g.addColorStop(1, dark);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
      break;
    }
    case 'flowers': {
      ctx.fillStyle = 'rgba(40,110,45,0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, 25, 0, TAU);
      ctx.fill();
      const colors = ['#ffffff', '#ffd23f', '#ff7aa8', '#b48cff'];
      for (let i = 0; i < 22; i++) {
        const a = rng.range(0, TAU);
        const d = Math.sqrt(rng.next()) * 22;
        ctx.fillStyle = colors[rng.int(0, 3)]!;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d, rng.range(2, 3.6), 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'cactus': {
      shadow(15, 15, 3, 5);
      ctx.fillStyle = '#3f8a3c';
      ctx.strokeStyle = '#27602a';
      ctx.lineWidth = 1.2;
      const arm = (angle: number, len: number): void => {
        ctx.save();
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.roundRect(0, -3.2, len, 6.4, 3.2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };
      arm(0, 20);
      arm(Math.PI * 0.9, 17);
      arm(-Math.PI * 0.55, 14);
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ff6fa0';
      ctx.beginPath();
      ctx.arc(0, 0, 2.4, 0, TAU);
      ctx.fill();
      break;
    }
    case 'building': {
      const bw = rng.range(120, 170);
      const bh = rng.range(84, 120);
      footprint = { w: bw, h: bh };
      const roofs = ['#7d8794', '#9a8f84', '#6f7a88', '#a1887f'];
      const roof = roofs[variant % roofs.length]!;
      ctx.fillStyle = shade(roof, 0.22);
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
      ctx.fillStyle = roof;
      ctx.fillRect(-bw / 2 + 5, -bh / 2 + 5, bw - 10, bh - 10);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let i = 0; i < 3; i++) {
        const ux = rng.range(-bw / 2 + 12, bw / 2 - 30);
        const uy = rng.range(-bh / 2 + 12, bh / 2 - 26);
        ctx.fillRect(ux, uy, rng.range(14, 26), rng.range(12, 20));
      }
      break;
    }
    case 'crates': {
      shadow(26, 22, 4, 6);
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(rng.range(-9, 9), rng.range(-9, 9));
        ctx.rotate(rng.range(-0.5, 0.5));
        ctx.fillStyle = '#a47a43';
        ctx.strokeStyle = '#5b3f1d';
        ctx.lineWidth = 1.4;
        ctx.fillRect(-10, -10, 20, 20);
        ctx.strokeRect(-10, -10, 20, 20);
        ctx.beginPath();
        ctx.moveTo(-10, -10);
        ctx.lineTo(10, 10);
        ctx.moveTo(10, -10);
        ctx.lineTo(-10, 10);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
  }
  return { canvas: cv, w, h, footprint };
}

export function getSceneryArt(kind: SceneryKind, theme: ThemeId, variant: number): SceneryArt {
  const key = `${kind}|${theme}|${variant}`;
  let art = sceneryCache.get(key);
  if (!art) {
    art = drawScenery(kind, theme, variant);
    sceneryCache.set(key, art);
  }
  return art;
}
