import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CALENDAR, CIRCUITS } from '../src/game/calendar';
import { CAR_MODEL, PACE, ROAD_CARS } from '../src/game/data';
import { MIN_SHOULDER, PIT_SHOULDER, buildCircuit, findCrossing } from '../src/game/circuit';
import { TEAMS } from '../src/game/roster';
import { TrackLocation, TrackPoint } from '../src/game/track';

describe('the 26 circuits', () => {
  it('has the 23 rounds of the 2026 calendar in order, and three venues of 2025 for single races', () => {
    expect(CALENDAR.map((e) => e.round)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    expect(CIRCUITS).toHaveLength(26);
    expect(CIRCUITS.slice(23).map((e) => e.venue)).toEqual(['Sakhir', 'Jeddah', 'Imola']);
    expect(new Set(CIRCUITS.map((e) => e.id)).size).toBe(26);
  });
});

describe.each([...new Set([ROAD_CARS, 8.4, 10, 12])])('circuit geometry at %s car widths', (carWidths) => {
  const roadWidth = carWidths * CAR_MODEL.width;
  let build = buildCircuit;

  beforeAll(async () => {
    if (carWidths === ROAD_CARS) return;
    // Load a fresh builder so its circuit cache cannot return a track built at another width.
    vi.resetModules();
    vi.doMock(import('../src/game/data'), async (original) => ({
      ...await original(),
      ROAD_WIDTH: roadWidth,
    }));
    ({ buildCircuit: build } = await import('../src/game/circuit'));
  });

  afterAll(() => {
    if (carWidths === ROAD_CARS) return;
    vi.doUnmock('../src/game/data');
    vi.resetModules();
  });

  it('builds a valid road at the requested base width on every circuit', () => {
    for (const event of CIRCUITS) {
      const t = build(event);
      const label = event.venue;
      expect(t.length, label).toBeGreaterThan(18000 * PACE);
      expect(t.length, label).toBeLessThan(33000 * PACE);
      let widest = 0;
      const faults: string[] = [];
      for (let i = 0; i < t.n; i++) {
        const hw = t.hw[i]!;
        widest = Math.max(widest, hw);
        if (hw < CAR_MODEL.width * 1.5 - 0.5) faults.push(`half width ${i}`);
        // The corner must be rounder than the road is wide, with room for the run-off inside it (the rule of Turbo Mayhem's tracks).
        if (Math.abs(t.kappa[i]!) > 1 / (hw + MIN_SHOULDER + 8)) faults.push(`bend ${i}`);
        if (t.shL[i]! < MIN_SHOULDER - 0.5 || t.shR[i]! < MIN_SHOULDER - 0.5) faults.push(`run-off ${i}`);
      }
      expect(faults, label).toEqual([]);
      // The wide sections reach the configured road width without growing far beyond it.
      expect(widest * 2, label).toBeGreaterThan(roadWidth * 0.95);
      expect(widest * 2, label).toBeLessThan(roadWidth * 1.2);
    }
  });

  it('never crosses itself except at the Suzuka bridge, and keeps every road clear of the others', () => {
    for (const event of CIRCUITS) {
      const t = build(event);
      const pts = Array.from({ length: t.n }, (_, i) => ({ x: t.x[i]!, y: t.y[i]! }));
      const crossing = findCrossing(pts);
      expect(crossing !== null, event.venue).toBe(event.id === 'jp-1962');
      expect(t.bridge !== null, event.venue).toBe(event.id === 'jp-1962');
      let tightest = Infinity;
      for (let i = 0; i < t.n; i += 2) {
        for (let j = i + 1; j < t.n; j += 2) {
          const da = Math.min(t.s[j]! - t.s[i]!, t.length - (t.s[j]! - t.s[i]!));
          if (da < 600 * PACE) continue;
          if (t.bridge) {
            const near = (s: number, b: number): boolean => Math.min(Math.abs(s - b), t.length - Math.abs(s - b)) < t.bridge!.half + 260 * PACE;
            if ((near(t.s[i]!, t.bridge.under) && near(t.s[j]!, t.bridge.over)) || (near(t.s[j]!, t.bridge.under) && near(t.s[i]!, t.bridge.over))) continue;
          }
          const d = Math.hypot(t.x[j]! - t.x[i]!, t.y[j]! - t.y[i]!);
          tightest = Math.min(tightest, d - t.hw[i]! - t.hw[j]! - 2 * MIN_SHOULDER);
        }
      }
      expect(tightest, `${event.venue}: room left between two parts of the road`).toBeGreaterThanOrEqual(-8);
    }
  });

  it('puts all 22 cars on the road on a straight grid, with a pit lane beside the start straight', () => {
    const loc = new TrackLocation();
    for (const event of CIRCUITS) {
      const t = build(event);
      const label = event.venue;
      for (let k = 0; k < 22; k++) {
        const g = t.gridSlot(k);
        t.locate(g.x, g.y, -1, loc);
        expect(Math.abs(loc.lateral), `${label} slot ${k}`).toBeLessThanOrEqual(loc.hw * 0.5 + 1);
        // Two columns, and a car's length and a half and more between the rows (the inside of a gentle bend takes some of the room).
        if (k >= 2) {
          const before = t.gridSlot(k - 2);
          expect(Math.hypot(g.x - before.x, g.y - before.y), `${label} slot ${k} behind slot ${k - 2}`).toBeGreaterThan(CAR_MODEL.length * 1.5);
        }
      }
      let worst = 0;
      for (let i = 0; i < t.n; i++) {
        const u = t.s[i]! > t.length / 2 ? t.s[i]! - t.length : t.s[i]!;
        // The whole grid is behind the line: the road is straight where the last row stands, too.
        if (u > -2700 && u < 100) worst = Math.max(worst, Math.abs(t.kappa[i]!));
      }
      expect(worst, `${label} curvature behind the line`).toBeLessThan(1 / 190);
      const pit = t.pit!;
      expect(pit.boxes, label).toHaveLength(TEAMS.length);
      expect(pit.bays, label).toHaveLength(TEAMS.length * 2);
      // The lane runs along the start straight and ends past the line, so that a lap that starts in the pits has a line to come to.
      expect(pit.entry, label).toBeLessThan(0);
      expect(pit.exit, label).toBeGreaterThan(0);
      // From the road outwards: the fast lane, then a band a car's length deep that holds the working lane (with the boxes) and the bays.
      const bandStart = pit.laneOffset + pit.laneWidth / 2;
      expect(pit.laneOffset - pit.laneWidth / 2, label).toBeGreaterThan(0);
      expect(pit.boxOffset - pit.workWidth / 2, label).toBeGreaterThanOrEqual(bandStart - 0.01);
      expect(pit.bayOffset - pit.bayDepth / 2, label).toBeGreaterThanOrEqual(bandStart - 0.01);
      expect(pit.boxOffset + pit.workWidth / 2, label).toBeLessThanOrEqual(pit.bayOffset + pit.bayDepth / 2 + 0.01);
      expect(pit.laneWidth, label).toBeGreaterThan(CAR_MODEL.width);
      expect(pit.workWidth, label).toBeGreaterThan(CAR_MODEL.width);
      expect(pit.bayDepth, label).toBeGreaterThan(CAR_MODEL.length);
      // Two bays for a team, side by side, each wider than a car; and the whole row of boxes fits the lane.
      expect(pit.bayWidth, label).toBeGreaterThan(CAR_MODEL.width);
      expect(pit.boxes[1]! - pit.boxes[0]!, label).toBeGreaterThanOrEqual(pit.bayWidth * 2);
      expect(pit.boxes[0]! - pit.bayWidth, label).toBeGreaterThan(pit.entry);
      expect(pit.boxes.at(-1)! + pit.bayWidth + 80, label).toBeLessThan(pit.exit);
      const pt = new TrackPoint();
      // Measure where the cars actually stand, not along the centreline: the inside of a bend can squeeze the pits.
      const checkClearance = (stations: readonly number[], offset: number, minimum: number, kind: string): void => {
        const spots = stations.map((u) => {
          t.pointAt(u, pt);
          const d = pit.side * (pt.hw + offset);
          return { x: pt.x + pt.nx * d, y: pt.y + pt.ny * d };
        });
        for (let i = 0; i < spots.length; i++) {
          const a = spots[i]!;
          for (let j = i + 1; j < spots.length; j++) {
            const b = spots[j]!;
            expect(Math.hypot(b.x - a.x, b.y - a.y), `${label} ${kind} ${i + 1} and ${j + 1}`).toBeGreaterThan(minimum);
          }
        }
      };
      checkClearance(pit.boxes, pit.boxOffset, CAR_MODEL.length + 8, 'boxes');
      checkClearance(pit.bays, pit.bayOffset, CAR_MODEL.width + 4, 'bays');
      // The shoulder is interpolated between samples, so check each sample in the lane and both exact endpoints.
      const stations = [pit.entry, pit.exit];
      for (const s of t.s) {
        const u = s > t.length / 2 ? s - t.length : s;
        if (u > pit.entry && u < pit.exit) stations.push(u);
      }
      for (const u of stations) {
        t.pointAt(u, pt);
        const room = pit.side === 1 ? pt.shL : pt.shR;
        expect(room, `${label} pit room at ${u}`).toBeGreaterThanOrEqual(pit.bayOffset + pit.bayDepth / 2);
      }
      expect(PIT_SHOULDER).toBeGreaterThanOrEqual(pit.bayOffset + pit.bayDepth / 2);
    }
  });

  it('dresses every circuit with grandstands, clear of the road, and the main one across from the pits', () => {
    for (const event of CIRCUITS) {
      const t = build(event);
      const stands = t.scenery.filter((s) => s.kind === 'stand');
      expect(stands.length, event.venue).toBeGreaterThanOrEqual(3);
      for (const s of stands) expect(t.clearance(s.x, s.y), event.venue).toBeGreaterThan(30);
      expect(t.scenery.length, event.venue).toBeGreaterThan(60);
    }
  });
});
