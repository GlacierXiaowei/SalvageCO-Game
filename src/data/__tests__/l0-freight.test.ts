import { expect, it } from 'vitest';
import { l0ShipDeck } from '../l0-deck-assets.ts';

it('keeps the inward-opening share within 65–75% for each dive, all on accessible ground tiers', () => {
  const seen = new Set<string>();
  for (let seed = -32; seed < 224; seed++) {
    const inward = l0ShipDeck(seed).filter(box => box.key.endsWith('-inward-open'));
    expect(inward.length).toBeGreaterThanOrEqual(10);
    expect(inward.every(box => box.tier === 0)).toBe(true);
    for (const box of inward) seen.add(box.slot!);
  }
  expect(seen.size).toBeGreaterThanOrEqual(14);
  const count = l0ShipDeck(4).filter(box => box.key.endsWith('-inward-open')).length;
  expect(count / seen.size).toBeGreaterThanOrEqual(.65);
  expect(count / seen.size).toBeLessThanOrEqual(.75);
});
