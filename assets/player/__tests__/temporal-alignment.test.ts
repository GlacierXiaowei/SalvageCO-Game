import { expect, it } from 'vitest';
import { swimDelta } from '../../../src/logic/movement.ts';
it('normal swim covers the same distance at 30 and 120 ticks per second', () => {
  const input = { forward: 1, right: 0, up: 0, sprint: false };
  const slow = swimDelta(0, 0, input, 0, 1 / 30)[2] * 300;
  const fast = swimDelta(0, 0, input, 0, 1 / 120)[2] * 1200;
  expect(slow).toBeCloseTo(-20);
  expect(fast).toBeCloseTo(-20);
});
