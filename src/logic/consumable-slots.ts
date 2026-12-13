import { ARSENAL } from '../data/combat-arsenal.ts';

export const REPAIR_KIT_KEY = 'product:repair';
export const MINE_KEY = 'product:shockMine';
export const REPAIR_KIT_PRICE = 4000;
export const REPAIR_USE_PRICE = 900;
export const MINE_PRICE = 4000;
export const GOGGLES_PRICE = 25000;
export const GOGGLES_REPAIR_PER_MINUTE = 1500;
export const GOGGLES_SECONDS = 6 * 60;
export const isGogglesSlot = (key: string | null) => key === 'product:goggles' || key?.startsWith('inst:goggles:') === true;

export function chargeKey(key: string, count: number, max: number): string | null {
  return count === 0 ? null : count === max ? key : key + ':' + count;
}

function charges(key: string | null, base: string, max: number): number {
  if (key === base) return max;
  if (!key?.startsWith(base + ':')) return 0;
  const n = Number(key.slice(base.length + 1));
  return Number.isInteger(n) && n > 0 && n < max && key === chargeKey(base, n, max) ? n : 0;
}

// Legacy partial kits used a suffix up to :5; keep their inventory keys readable.
export const repairUses = (key: string | null) => Math.min(charges(key, REPAIR_KIT_KEY, 6), ARSENAL.repair.capacity);
export const mineCount = (key: string | null) => charges(key, MINE_KEY, ARSENAL.mine.capacity);
