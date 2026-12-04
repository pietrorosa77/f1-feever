import { describe, expect, it } from 'vitest';
import { readPad, type PadLike } from '../src/core/gamepad';
import { pressFor } from '../src/core/input';
import { controlAt, touchLayout } from '../src/core/touch';
import { CIRCUITS } from '../src/game/calendar';
import { buildCircuit } from '../src/game/circuit';
import { TYRE_ORDER } from '../src/game/data';
import { DEFAULT_RACE, conditionsFor, createRace } from '../src/game/session';

const pad = (over: Partial<PadLike> = {}, pressed: number[] = []): PadLike => ({
  index: 0,
  id: 'Test pad',
  connected: true,
  mapping: 'standard',
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
  ...over,
});

describe('the keys', () => {
  it('move around a menu with the arrows and W A S D, and drive the car with the same keys in a race', () => {
    expect(pressFor({ code: 'ArrowUp' }, false)).toBe('up');
    expect(pressFor({ code: 'KeyS' }, false)).toBe('down');
    expect(pressFor({ code: 'ArrowUp' }, true)).toBe('accel');
    expect(pressFor({ code: 'KeyA' }, true)).toBe('steerL');
    expect(pressFor({ code: 'ArrowRight' }, true)).toBe('steerR');
  });

  it('only call the pit stop, the boost, the tyres and the reset in a race, and pause, mute and confirm everywhere', () => {
    expect(pressFor({ code: 'KeyB' }, true)).toBe('pit');
    expect(pressFor({ code: 'Space' }, true)).toBe('boost');
    expect(pressFor({ code: 'ShiftLeft' }, true)).toBe('boost');
    expect(pressFor({ code: 'KeyT' }, true)).toBe('tyre');
    expect(pressFor({ code: 'KeyR' }, true)).toBe('reset');
    expect(pressFor({ code: 'KeyB' }, false)).toBeNull();
    expect(pressFor({ code: 'Space' }, false)).toBeNull();
    expect(pressFor({ code: 'Escape' }, true)).toBe('pause');
    expect(pressFor({ code: 'Enter' }, false)).toBe('confirm');
    expect(pressFor({ code: 'KeyM' }, false)).toBe('mute');
  });
});

describe('a game pad', () => {
  it('drives with the triggers and the left stick, deploys the battery with a bumper, and asks for the pit stop with Y and the tyres with X', () => {
    const state = readPad(pad({ axes: [-1, 0, 0, 0] }, [7, 3, 2, 9, 5]))!;
    expect(state.steer).toBe(-1);
    for (const action of ['accel', 'pit', 'tyre', 'pause', 'left', 'boost'] as const) expect(state.held.has(action)).toBe(true);
    expect(state.held.has('brake')).toBe(false);
    expect(readPad(pad({}, [4]))!.held.has('boost')).toBe(true);
    expect(readPad(pad({}, [0]))!.held.has('boost')).toBe(false);
  });

  it('ignores a stick that is only resting, lets the d-pad steer, and moves around the menus', () => {
    expect(readPad(pad({ axes: [0.1, 0.1, 0, 0] }))!.steer).toBe(0);
    const dpad = readPad(pad({}, [15]))!;
    expect(dpad.steer).toBe(1);
    expect(dpad.held.has('right')).toBe(true);
    expect(readPad(pad({}, [0]))!.held.has('confirm')).toBe(true);
  });

  it('is left alone when it is not a standard pad or is gone', () => {
    expect(readPad(pad({ mapping: '' }))).toBeNull();
    expect(readPad(pad({ connected: false }))).toBeNull();
  });
});

describe('the touch controls', () => {
  for (const [w, h] of [[844, 390], [667, 375], [390, 844], [1024, 768]] as const) {
    it(`fit a ${w} by ${h} screen without overlapping`, () => {
      const layout = touchLayout(w, h, { pit: true, skip: true });
      const ids = layout.buttons.map((b) => b.id);
      for (const id of ['brake', 'boost', 'pit', 'tyre', 'pause', 'reset', 'skip']) expect(ids).toContain(id);
      for (const b of layout.buttons) {
        expect(b.rect.x).toBeGreaterThanOrEqual(0);
        expect(b.rect.y).toBeGreaterThanOrEqual(0);
        expect(b.rect.x + b.rect.w).toBeLessThanOrEqual(w);
        expect(b.rect.y + b.rect.h).toBeLessThanOrEqual(h);
      }
      const centre = (id: string) => {
        const r = layout.buttons.find((b) => b.id === id)!.rect;
        return controlAt(layout, r.x + r.w / 2, r.y + r.h / 2);
      };
      for (const id of ['brake', 'boost', 'pit', 'tyre', 'pause', 'reset']) expect(centre(id)).toBe(id);
      expect(controlAt(layout, layout.steer.x + 10, layout.steer.y + layout.steer.h / 2)).toBe('steer');
    });
  }
});

describe('the calls to the pit wall', () => {
  const race = () => {
    const e = CIRCUITS.find((c) => c.code === 'MNZ')!;
    const settings = { ...DEFAULT_RACE, laps: 2, weather: 'dry' as const, time: 'day' as const };
    return createRace(buildCircuit(e, settings.width), settings, conditionsFor(e, settings, 3), 3);
  };

  it('asks for a stop, and takes the call back', () => {
    const r = race();
    const car = r.humans[0]!.car;
    expect(car.pitWant).toBe(false);
    expect(r.togglePit(car)).toBe(true);
    expect(car.pitWant).toBe(true);
    expect(r.togglePit(car)).toBe(false);
  });

  it('does not take a call from a car that is in the pit lane or has finished', () => {
    const r = race();
    const car = r.humans[0]!.car;
    car.pitStage = 'service';
    expect(r.togglePit(car)).toBe(false);
    car.pitStage = 'none';
    car.finished = true;
    expect(r.togglePit(car)).toBe(false);
  });

  it('goes round the tyres in both directions', () => {
    const r = race();
    const car = r.humans[0]!.car;
    const first = car.pitTyre;
    const seen = new Set<string>([first]);
    for (let i = 0; i < TYRE_ORDER.length; i++) seen.add(r.chooseTyre(car, 1));
    expect(seen.size).toBe(TYRE_ORDER.length);
    expect(car.pitTyre).toBe(first);
    expect(r.chooseTyre(car, -1)).toBe(TYRE_ORDER[(TYRE_ORDER.indexOf(first) + TYRE_ORDER.length - 1) % TYRE_ORDER.length]);
  });
});
