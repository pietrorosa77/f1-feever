// Turns the surveyed circuits into arcade circuits: the same layouts, on a scale where a lap takes about a minute, with the corners
// opened up and the roads that run side by side pushed apart until a road as wide as Turbo Mayhem's WIDE one fits everywhere.
// Run once when the survey (src/game/layouts.json) changes:  node scripts/arcade-circuits.mjs  [circuit-id ...]
//
// Each centreline is a springy rod: it is pulled back to where the survey had it, it is not allowed to bend tighter than the
// radius the road needs, and no two parts of it may come closer than two roads (and their run-offs) need. What is left, after a
// few thousand rounds of those three rules, is a circuit that looks like the real one and can be driven on a road this wide.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const survey = JSON.parse(readFileSync(new URL('src/game/layouts.json', root), 'utf8'));

const TARGET = 25000; // the lap length wanted, in game units
const MIN_SCALE = 3.6;
const MAX_SCALE = 8;
const ELL = 40; // spacing of the rod
const OUT = 60; // spacing of what is saved
const HW = 170; // half the road it is made for (the WIDE road, 1.35 times Turbo Mayhem's usual)
const R_MIN = HW + 46 + 14;
const D_MIN = 2 * HW + 2 * 22 + 30;
const A_MIN = 560;
const PULL_ROUNDS = 3000;
const ITERATIONS = 40000;

const only = process.argv.slice(2);
const hyp = Math.hypot;

function polylineLength(p, closed = true) {
  let t = 0;
  for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    t += hyp(b.x - a.x, b.y - a.y);
  }
  return t;
}

function resample(poly, spacing) {
  const m = poly.length;
  const cum = [0];
  for (let i = 0; i < m; i++) {
    const a = poly[i], b = poly[(i + 1) % m];
    cum.push(cum[i] + hyp(b.x - a.x, b.y - a.y));
  }
  const total = cum[m];
  const n = Math.max(24, Math.round(total / spacing));
  const step = total / n;
  const out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const d = i * step;
    while (j < m - 1 && cum[j + 1] < d) j++;
    const seg = cum[j + 1] - cum[j];
    const u = seg > 0 ? (d - cum[j]) / seg : 0;
    const a = poly[j], b = poly[(j + 1) % m];
    out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  }
  return out;
}

function intersects(a, b, c, d) {
  const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** The pairs of segments of a closed polyline that cross each other (the one bridge of Suzuka). */
function crossings(P) {
  const n = P.length;
  const found = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) found.push([i, j]);
    }
  }
  return found;
}

function relax(P0, exempt) {
  const n = P0.length;
  const P = P0.map((p) => ({ x: p.x, y: p.y }));
  let it = 0;
  let stats = { excess: 0, sep: Infinity };
  for (; it < ITERATIONS; it++) {
    // The survey pulls the rod back to where it was, but only for the first part of the work: after that the rules alone decide.
    const beta = it < PULL_ROUNDS ? 0.0016 * (1 - it / PULL_ROUNDS) : 0;
    for (let i = 0; i < n; i++) {
      P[i].x += beta * (P0[i].x - P[i].x);
      P[i].y += beta * (P0[i].y - P[i].y);
    }
    // Two parts of the road that are too close push each other apart.
    const grid = new Map();
    for (let i = 0; i < n; i++) {
      const key = Math.floor(P[i].x / D_MIN) * 65536 + Math.floor(P[i].y / D_MIN);
      const bucket = grid.get(key);
      if (bucket) bucket.push(i);
      else grid.set(key, [i]);
    }
    let sep = Infinity;
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(P[i].x / D_MIN), cy = Math.floor(P[i].y / D_MIN);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const bucket = grid.get(gx * 65536 + gy);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const apart = Math.min(j - i, n - (j - i)) * (polylineLen / n);
            if (apart < A_MIN || exempt.has(i * n + j)) continue;
            const dx = P[j].x - P[i].x, dy = P[j].y - P[i].y;
            const d = hyp(dx, dy);
            if (d < sep) sep = d;
            if (d >= D_MIN || d < 1e-6) continue;
            const push = ((D_MIN - d) / d) * 0.3;
            P[i].x -= dx * push; P[i].y -= dy * push;
            P[j].x += dx * push; P[j].y += dy * push;
          }
        }
      }
    }
    // A bend that is tighter than the road allows is eased: the corner moves towards its neighbours, and they give way a little.
    let excessMax = 0;
    for (let i = 0; i < n; i++) {
      const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n];
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const l1 = hyp(ux, uy), l2 = hyp(vx, vy);
      if (l1 < 1e-6 || l2 < 1e-6) continue;
      const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
      const excess = turn / (((l1 + l2) / 2) / R_MIN);
      if (excess > excessMax) excessMax = excess;
      if (excess <= 1) continue;
      const w = Math.min(0.42, 0.55 * (excess - 1) + 0.04);
      const mx = (a.x + c.x) / 2 - b.x, my = (a.y + c.y) / 2 - b.y;
      b.x += mx * w; b.y += my * w;
      a.x -= mx * w * 0.5; a.y -= my * w * 0.5;
      c.x -= mx * w * 0.5; c.y -= my * w * 0.5;
    }
    // The rod stays about as springy as it was: its pieces keep their length, give or take a lot.
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[(i + 1) % n];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = hyp(dx, dy) || 1e-6;
        const want = Math.min(ELL * 1.6, Math.max(ELL * 0.55, d + 0.25 * (ELL - d)));
        const f = ((d - want) / d) * 0.5;
        a.x += dx * f; a.y += dy * f;
        b.x -= dx * f; b.y -= dy * f;
      }
    }
    if (it % 100 === 99) {
      stats = { excess: excessMax, sep };
      if (it > PULL_ROUNDS && excessMax <= 1.02 && sep >= D_MIN * 0.985) break;
    }
  }
  return { P, iterations: it, ...stats };
}

let polylineLen = 0;
const result = {};
const report = [];
const ids = Object.keys(survey).filter((id) => only.length === 0 || only.includes(id));

for (const id of ids) {
  let pts = [];
  for (let i = 0; i < survey[id].length; i += 2) pts.push({ x: survey[id][i], y: survey[id][i + 1] });
  // The Marina Bay survey follows the streets in the opposite direction to the race.
  if (id === 'sg-2008') pts = [pts[0], ...pts.slice(1).reverse()];
  const metres = polylineLength(pts);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, TARGET / metres));
  const scaled = pts.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  const P0 = resample(scaled, ELL);
  polylineLen = polylineLength(P0);
  const n = P0.length;

  // Where the survey crosses itself (a bridge), the two roads may pass through each other.
  const exempt = new Set();
  const cross = crossings(P0);
  const W = Math.ceil(D_MIN / ELL) + 6;
  for (const [i, j] of cross) {
    for (let a = -W; a <= W; a++) {
      for (let b = -W; b <= W; b++) {
        const p = (i + a + n) % n, q = (j + b + n) % n;
        exempt.add(Math.min(p, q) * n + Math.max(p, q));
      }
    }
  }

  const { P, iterations, excess, sep } = relax(P0, exempt);
  const length = polylineLength(P);
  let sum = 0, worst = 0;
  for (let i = 0; i < n; i++) {
    const d = hyp(P[i].x - P0[i].x, P[i].y - P0[i].y);
    sum += d;
    if (d > worst) worst = d;
  }
  const saved = resample(P, OUT);
  const flat = [];
  for (const p of saved) flat.push(Math.round(p.x), Math.round(p.y));
  // Where the finished circuit crosses itself, as distances along it: the road that comes second goes over the first.
  const after = crossings(saved);
  let bridge = null;
  if (after.length) {
    const [i, j] = after[0];
    bridge = [Math.round((i + 0.5) * (length / saved.length)), Math.round((j + 0.5) * (length / saved.length))];
  }
  result[id] = { scale: Math.round(scale * 1000) / 1000, bridge, pts: flat };
  report.push({
    id,
    scale: scale.toFixed(2),
    lapBefore: Math.round(polylineLen),
    lapAfter: Math.round(length),
    iters: iterations,
    bend: excess.toFixed(2),
    gap: (sep / D_MIN).toFixed(3),
    meanShift: Math.round(sum / n),
    maxShift: Math.round(worst),
    crossings: cross.length,
  });
}

console.table(report);
if (only.length === 0) {
  writeFileSync(new URL('src/game/arcade.json', root), '{\n' + Object.entries(result).map(([k, v]) => `  "${k}": {"scale":${v.scale},"bridge":${JSON.stringify(v.bridge)},"pts":[${v.pts.join(',')}]}`).join(',\n') + '\n}\n');
  console.log('Wrote src/game/arcade.json');
}

// A picture of every circuit before and after, for looking at: one page, one outline per circuit.
const preview = process.env.PREVIEW;
if (preview) {
  mkdirSync(new URL('.', 'file:///' + preview.replace(/\\/g, '/')), { recursive: true });
  const cards = ids.map((id) => {
    const r = result[id];
    const pts = [];
    for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i], r.pts[i + 1]]);
    let raw = [];
    for (let i = 0; i < survey[id].length; i += 2) raw.push([survey[id][i] * r.scale, survey[id][i + 1] * r.scale]);
    if (id === 'sg-2008') raw = [raw[0], ...raw.slice(1).reverse()];
    const all = pts.concat(raw);
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs) - 300, y0 = Math.min(...ys) - 300, w = Math.max(...xs) - x0 + 300, h = Math.max(...ys) - y0 + 300;
    const d = (a) => 'M' + a.map((p) => p.join(' ')).join('L') + 'Z';
    return `<figure><svg viewBox="${x0} ${y0} ${w} ${h}"><path d="${d(raw)}" fill="none" stroke="#777" stroke-width="${w / 400}"/><path d="${d(pts)}" fill="none" stroke="#ff7a1a" stroke-width="${w / 220}" stroke-linejoin="round"/><circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${w / 70}" fill="#fff"/></svg><figcaption>${id}</figcaption></figure>`;
  });
  writeFileSync(preview, `<!doctype html><meta charset=utf-8><style>body{background:#10141c;color:#ddd;font:12px sans-serif;margin:8px;display:grid;grid-template-columns:repeat(5,1fr);gap:8px}figure{margin:0;background:#171d29;padding:4px}svg{width:100%;height:230px}</style>${cards.join('')}`);
  console.log('Preview:', preview);
}
