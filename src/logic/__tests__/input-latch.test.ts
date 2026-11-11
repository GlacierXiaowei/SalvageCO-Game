import { expect, it } from 'vitest';
import { createEdgeLatch } from '../input-latch.ts';

it('keeps a press across render frames that have no fixed step', () => {
  const l = createEdgeLatch();
  l.push(true);
  l.push(false);
  l.push(false);
  expect(l.consume()).toBe(true);
});

it('consumes exactly once', () => {
  const l = createEdgeLatch();
  l.push(true);
  expect(l.consume()).toBe(true);
  expect(l.consume()).toBe(false);
});

it('does not invent presses', () => {
  const l = createEdgeLatch();
  l.push(false);
  expect(l.consume()).toBe(false);
});
