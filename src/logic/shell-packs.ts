import { ARSENAL } from '../data/combat-arsenal.ts';
import { isGogglesSlot } from './consumable-slots.ts';

export const SHELL_PACK = 'shellPack';
export const PERMANENT_SLOT_COUNT = 4;
export const SHELL_PACK_CARRY_MAX = 2;
export type CarriedValidationIssue = 'too-many-shell-packs' | 'missing-shotgun' | 'too-many-goggles';
// A partial pack keeps its remaining rounds when moved, unequipped or saved.
const capacity = ARSENAL.shotgun.reservePack;
const fullKey = 'product:' + SHELL_PACK;
const roundsByKey = new Map(Array.from({ length: capacity }, (_, i) => {
  const n = i + 1;
  return [shellPackKey(n), n] as const;
}));
export function shellPackKey(rounds: number): string {
  return rounds === capacity ? fullKey : fullKey + ':' + rounds;
}
export function packRounds(key: string | null): number {
  return key === null ? 0 : roundsByKey.get(key) ?? 0;
}
export function packReserve(slots: readonly (string | null)[]): number {
  return slots.reduce<number>((sum, key) => sum + packRounds(key), 0);
}
export function drawFromPacks(slots: (string | null)[], needed: number): number {
  let drawn = 0;
  for (let i = 0; i < slots.length && drawn < needed; i++) {
    const rounds = packRounds(slots[i]);
    if (!rounds) continue;
    const take = Math.min(rounds, needed - drawn);
    slots[i] = take === rounds ? null : shellPackKey(rounds - take);
    drawn += take;
  }
  return drawn;
}

export function validateCarriedLoadout(carried: readonly (string | null)[]): CarriedValidationIssue | null {
  let packs = 0;
  let goggles = 0;
  let hasShotgun = false;
  for (const key of carried) {
    if (key === null) continue;
    if (packRounds(key) > 0) packs++;
    else if (isGogglesSlot(key)) goggles++;
    else if (key.slice(key.indexOf(':') + 1) === 'shotgun' || key.startsWith('inst:shotgun:')) hasShotgun = true;
  }
  if (packs > 0 && !hasShotgun) return 'missing-shotgun';
  if (packs > SHELL_PACK_CARRY_MAX) return 'too-many-shell-packs';
  if (goggles > 1) return 'too-many-goggles';
  return null;
}

export function organizeDiveLoadout(carried: readonly (string | null)[]): (string | null)[] {
  const next = [...carried];
  const permanentLimit = Math.min(PERMANENT_SLOT_COUNT, next.length);
  for (let i = 0; i < permanentLimit; i++) {
    if (packRounds(next[i]) === 0) continue;
    let target = -1;
    for (let j = PERMANENT_SLOT_COUNT; j < next.length; j++) {
      if (next[j] === null) { target = j; break; }
    }
    if (target === -1) {
      for (let j = PERMANENT_SLOT_COUNT; j < next.length; j++) {
        if (!packRounds(next[j])) { target = j; break; }
      }
    }
    if (target !== -1) [next[i], next[target]] = [next[target], next[i]];
  }
  return next;
}
