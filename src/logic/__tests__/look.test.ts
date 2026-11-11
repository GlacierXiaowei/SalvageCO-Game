import { expect, it } from 'vitest';
import { TUNING } from '../../data/config.ts';
import { turnLook } from '../look.ts';
it('horizontal and vertical movement change only their own angle', () => {
  const horizontal = turnLook(0.8, 0.3, -40, 0);
  expect(horizontal.yaw).toBeCloseTo(0.7);
  expect(horizontal.pitch).toBe(0.3);
  const vertical = turnLook(0.8, 0.3, 0, 40);
  expect(vertical.yaw).toBe(0.8);
  expect(vertical.pitch).toBeCloseTo(0.2);
});
it('turns by mouse distance regardless of event batching', () => {
  let split = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 20; i++) split = turnLook(split.yaw, split.pitch, 3, 2);
  const batched = turnLook(0, 0, 60, 40);
  expect(split.yaw).toBeCloseTo(batched.yaw);
  expect(split.pitch).toBeCloseTo(batched.pitch);
});
it('pitch stops short of the poles', () => {
  expect(turnLook(0, 1.47, 0, -10).pitch).toBe(TUNING.pitchLimit);
  expect(turnLook(0, -1.47, 0, 10).pitch).toBe(-TUNING.pitchLimit);
});
