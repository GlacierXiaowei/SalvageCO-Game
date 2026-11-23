import { expect, it } from 'vitest';
import { RoomParts } from '../../data/room-models.ts';
import { precisionCeiling } from '../../data/room-kit.ts';

it.each([
  ['CON-01', 2, 1.21875, 2.8125, 1],
  ['CON-01', 4, 1.625, 2.8125, 1],
  ['RM-M01', 4, 3, 3, 2],
  ['RM-M01', 4.5, 3.625, 3, 2],
] as const)('%s has one straight conduit and flush vents (half-length %s)', (id, hx, hz, height, count) => {
  const parts = new RoomParts(id);
  precisionCeiling(parts, hx, hz, height, () => {});
  const shapes = parts.model.shapes;
  expect(shapes.some(s => s.kind !== 'pattern' && s.material === 'galvanized-pipe')).toBe(false);
  const copper = shapes.filter(s => s.kind !== 'pattern' && s.material === 'copper-pipe');
  expect(copper).toHaveLength(1);
  const [line] = copper;
  if (line.kind !== 'cylinder') throw new Error('Expected a straight conduit');
  expect(line.axis).toBe(0);
  expect(hz + line.center[2]).toBeLessThan(.5);
  expect(line.center[1]).toBeGreaterThan(height - .35);
  expect(line.half).toBeGreaterThan(hx - .85);

  const grilles = shapes.filter(s => s.kind === 'box' && s.material === 'wall-skirt');
  expect(grilles).toHaveLength(count);
  for (const grille of grilles) {
    if (grille.kind !== 'box') throw new Error('Expected a grille panel');
    expect(grille.min[1]).toBeGreaterThanOrEqual(height);
  }
});
