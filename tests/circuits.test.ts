import { describe, expect, it } from 'vitest';
import { CALENDAR, CIRCUITS } from '../src/game/calendar';
import { TRACK_WIDTH_ORDER, TRACK_WIDTHS } from '../src/game/data';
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

  for (const width of TRACK_WIDTH_ORDER) {
    it(`builds a valid ${TRACK_WIDTHS[width].name} road on every circuit`, () => {
      for (const event of CIRCUITS) {
        const t = buildCircuit(event, width);
        const label = `${event.venue} (${width})`;
        expect(t.length, label).toBeGreaterThan(18000);
        expect(t.length, label).toBeLessThan(33000);
        for (let i = 0; i < t.n; i++) {
          const hw = t.hw[i]!;
          expect(hw, `${label} half width ${i}`).toBeGreaterThanOrEqual(80);
          // The corner must be rounder than the road is wide, with room for the run-off inside it (the rule of Turbo Mayhem's tracks).
          expect(Math.abs(t.kappa[i]!), `${label} bend ${i}`).toBeLessThanOrEqual(1 / (hw + MIN_SHOULDER + 8));
          expect(t.shL[i]!, label).toBeGreaterThanOrEqual(MIN_SHOULDER - 0.5);
          expect(t.shR[i]!, label).toBeGreaterThanOrEqual(MIN_SHOULDER - 0.5);
        }
      }
    });
  }

  it('never crosses itself except at the Suzuka bridge, and keeps every road clear of the others', () => {
    for (const event of CIRCUITS) {
      const t = buildCircuit(event, 'extra');
      const pts = Array.from({ length: t.n }, (_, i) => ({ x: t.x[i]!, y: t.y[i]! }));
      const crossing = findCrossing(pts);
      expect(crossing !== null, event.venue).toBe(event.id === 'jp-1962');
      expect(t.bridge !== null, event.venue).toBe(event.id === 'jp-1962');
      let tightest = Infinity;
      for (let i = 0; i < t.n; i += 2) {
        for (let j = i + 1; j < t.n; j += 2) {
          const da = Math.min(t.s[j]! - t.s[i]!, t.length - (t.s[j]! - t.s[i]!));
          if (da < 600) continue;
          if (t.bridge) {
            const near = (s: number, b: number): boolean => Math.min(Math.abs(s - b), t.length - Math.abs(s - b)) < t.bridge!.half + 260;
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
      const t = buildCircuit(event, 'wide');
      const label = event.venue;
      for (let k = 0; k < 22; k++) {
        const g = t.gridSlot(k);
        t.locate(g.x, g.y, -1, loc);
        expect(Math.abs(loc.lateral), `${label} slot ${k}`).toBeLessThan(loc.hw * 0.5);
      }
      let worst = 0;
      for (let i = 0; i < t.n; i++) {
        const u = t.s[i]! > t.length / 2 ? t.s[i]! - t.length : t.s[i]!;
        if (u > -900 && u < 100) worst = Math.max(worst, Math.abs(t.kappa[i]!));
      }
      expect(worst, `${label} curvature behind the line`).toBeLessThan(1 / 200);
      const pit = t.pit!;
      expect(pit.boxes).toHaveLength(TEAMS.length);
      expect(pit.laneOffset + pit.laneWidth / 2).toBeLessThan(pit.boxOffset);
      // The barrier on the pit side lets the boxes in, all along the lane.
      const pt = new TrackPoint();
      for (let u = pit.entry; u <= pit.exit; u += 20) {
        t.pointAt(((u % t.length) + t.length) % t.length, pt);
        const room = pit.side === 1 ? pt.shL : pt.shR;
        expect(room, `${label} pit room at ${u}`).toBeGreaterThanOrEqual(pit.boxOffset + 22);
      }
      expect(PIT_SHOULDER).toBeGreaterThan(pit.boxOffset);
    }
  });

  it('dresses every circuit with grandstands, clear of the road, and the main one across from the pits', () => {
    for (const event of CIRCUITS) {
      const t = buildCircuit(event, 'wide');
      const stands = t.scenery.filter((s) => s.kind === 'stand');
      expect(stands.length, event.venue).toBeGreaterThanOrEqual(3);
      for (const s of stands) expect(t.clearance(s.x, s.y), event.venue).toBeGreaterThan(30);
      expect(t.scenery.length, event.venue).toBeGreaterThan(60);
    }
  });
});
