import { describe, expect, it } from 'vitest';
import { CIRCUITS } from '../src/game/calendar';
import { buildCircuit } from '../src/game/circuit';
import { CAR_MODEL } from '../src/game/data';
import { TrackLocation } from '../src/game/track';

describe('the starting grid', () => {
  it('has every car on the road, with its own room on every circuit: no two cars closer than a length and a half', () => {
    for (const e of CIRCUITS) {
      const track = buildCircuit(e);
      const slots = Array.from({ length: 22 }, (_, k) => track.gridSlot(k));
      const loc = new TrackLocation();
      for (let i = 0; i < slots.length; i++) {
        track.locate(slots[i]!.x, slots[i]!.y, -1, loc);
        // The whole width of the car is on the road, with a good deal to spare.
        expect(loc.hw - loc.dist - CAR_MODEL.width / 2, `${e.code} slot ${i}`).toBeGreaterThan(60);
        for (let j = i + 1; j < slots.length; j++) {
          expect(Math.hypot(slots[i]!.x - slots[j]!.x, slots[i]!.y - slots[j]!.y) / CAR_MODEL.length, `${e.code} slots ${i} and ${j}`).toBeGreaterThan(1.5);
        }
      }
      // Pole position is a car's length behind the line, and the cars behind it are further back, row by row.
      const back = slots.map((s) => (track.length - s.s) % track.length);
      expect(back[0]!).toBeGreaterThanOrEqual(CAR_MODEL.length * 0.99);
      for (let k = 2; k < back.length; k++) expect(back[k]!).toBeGreaterThan(back[k - 2]! + CAR_MODEL.length);
    }
  });
});
