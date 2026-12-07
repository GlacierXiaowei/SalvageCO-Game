import { ARSENAL } from '../data/combat-arsenal.ts';

export const SHELL_PACK = 'shellPack';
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
