import { describe, expect, it } from 'vitest';
import { speedFactor, swimDelta } from '../movement.ts';
describe('swimming and weight', () => {
  it('keeps WASD horizontal regardless of pitch, uses Space/C for vertical, and preserves diagonal speed', () => {
    const input = { forward: 1, right: 0, up: 0, sprint: false };
    expect(swimDelta(0, 0, input, 0, 1)).toEqual([0, 0, -2]);
    const pitchedDown = swimDelta(0, -Math.PI / 4, input, 0, 1);
    expect(pitchedDown[0]).toBeCloseTo(0);
    expect(pitchedDown[1]).toBeCloseTo(0);
    expect(pitchedDown[2]).toBeCloseTo(-2);
    const pitchedUp = swimDelta(Math.PI / 2, Math.PI / 3, input, 0, 1);
    expect(pitchedUp[0]).toBeCloseTo(2);
    expect(pitchedUp[1]).toBeCloseTo(0);
    expect(pitchedUp[2]).toBeCloseTo(0);
    expect(swimDelta(0, 0, { forward: 0, right: 0, up: 1, sprint: false }, 0, 1)).toEqual([0, 2, 0]);
    expect(swimDelta(0, 0, { forward: 0, right: 0, up: -1, sprint: false }, 0, 1)).toEqual([0, -2, 0]);
    expect(Math.hypot(...swimDelta(0, 0, { ...input, right: 1, up: 1 }, 0, 1))).toBeCloseTo(2);
  });
  it('applies the same burden factor to normal and sprint without a stamina rule', () => {
    expect(speedFactor(15)).toBe(1);
    expect(speedFactor(16)).toBeCloseTo(0.975);
    expect(speedFactor(25)).toBeCloseTo(0.75);
    expect(speedFactor(100)).toBe(0.4);
    expect(Math.hypot(...swimDelta(0, 0, { forward: 1, right: 0, up: 0, sprint: true }, 25, 1))).toBeCloseTo(2.625);
  });
});
