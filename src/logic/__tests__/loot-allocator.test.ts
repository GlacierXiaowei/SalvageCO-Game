import { describe, expect, it } from 'vitest';
import { CONTRACTS, CONTRACT_ORDER, ITEMS, type ContainerKind, type LootDeck } from '../../data/config.ts';
import { allocateLoot, type LootAllocationInput, type LootSlot } from '../loot-allocator.ts';
import { faceValue, trueValue } from '../loot.ts';

const low = ['small', 'locker', 'bronze', 'gold'] as const;
const premium = [...low, 'platinum', 'safe', 'ruby'] as const;
const upperDecks = ['L0', 'L+1', 'L+2'] as const;
const allDecks = ['L0', 'B1', 'B2', 'L+1', 'L+2'] as const;
const red = (kind: ContainerKind) => kind === 'safe' || kind === 'ruby';

function fixture(decks: readonly LootDeck[]): Pick<LootAllocationInput, 'slots' | 'groundSlots'> {
  const slots: LootSlot[] = [];
  const add = (deck: LootDeck, roomId: string, tier: LootSlot['tier'], allowedKinds: readonly ContainerKind[],
    isDeckFallback = false, treasureRoomId?: string) => {
    slots.push({ id: `box-${slots.length}`, deck, roomId, tier, allowedKinds, isDeckFallback,
      isTreasureRoom: treasureRoomId !== undefined, treasureRoomId });
  };
  for (const deck of decks) {
    for (let i = 0; i < 5; i++) add(deck, `${deck}-daily-${i}`, 'T1', ['small', 'locker']);
    for (let i = 0; i < 6; i++) add(deck, `${deck}-standard-${i}`, 'T2', ['bronze', 'gold']);
    for (let i = 0; i < 2; i++) add(deck, `${deck}-key-${i}`, 'T3', premium);
  }
  for (let i = 0; i < 3; i++) add('L0', 'deck-fallback', 'T1', ['small'], true);
  // Deck-only acceptance fixture provides both authored treasure candidates on open decks.
  const lower: LootDeck = decks.includes('B2') ? 'B2' : 'L0';
  for (const [deck, roomId] of [[lower, 'vault'], ['L+2', 'captain']] as const) {
    for (let i = 0; i < 2; i++) add(deck, roomId, 'T3', premium, false, roomId);
  }
  return { slots, groundSlots: decks.map(deck => ({ id: `ground-${deck}`, deck })) };
}

const layouts = [
  { name: 'five decks', ...fixture(allDecks) },
  { name: 'upper decks only', ...fixture(upperDecks) },
];

describe('loot allocation', () => {
  for (const { name, slots, groundSlots } of layouts) {
    for (const contract of CONTRACT_ORDER) it(`${name}: ${contract}, 200 consecutive seeds`, () => {
      const rule = CONTRACTS[contract];
      const open: readonly LootDeck[] = contract === 'C' || contract === 'B' ? upperDecks : allDecks;
      const slotById = new Map(slots.map(slot => [slot.id, slot]));
      const roomIds = [...new Set(slots.filter(slot => slot.treasureRoomId && open.includes(slot.deck))
        .map(slot => slot.treasureRoomId!))];
      const hits = { gold: 0, safe: 0, ruby: 0, treasure: 0, double: 0, twinCrates: 0 };
      for (let seed = 0; seed < 200; seed++) {
        const input = { seed, contract, slots, groundSlots };
        const result = allocateLoot(input);
        if (!result.ok) throw new Error(JSON.stringify(result.error));
        expect(result).toEqual(allocateLoot(input));
        const { containers, ground, treasureRoomIds, totalValue } = result;
        const count = (kind: ContainerKind) => containers.filter(box => box.kind === kind).length;
        const bounds = (n: number, [min, max]: readonly [number, number]) => {
          expect(n).toBeGreaterThanOrEqual(min);
          expect(n).toBeLessThanOrEqual(max);
        };
        bounds(containers.length, rule.total);
        bounds(ground.length, rule.ground);
        bounds(count('small') + count('locker'), rule.ordinary);
        for (const kind of ['bronze', 'gold', 'platinum', 'safe', 'ruby'] as const) bounds(count(kind), rule[kind]);
        expect(new Set([...containers, ...ground].map(entry => entry.slotId)).size).toBe(containers.length + ground.length);
        for (const box of containers) {
          const slot = slotById.get(box.slotId)!;
          expect(open).toContain(slot.deck);
          expect(slot.allowedKinds).toContain(box.kind);
          if (box.kind === 'platinum' || red(box.kind)) expect(box.contents.map(item => item.id)).not.toContain('dumbbell');
          if (box.kind === 'safe') expect(box.contents.every(item => !item.antique)).toBe(true);
          if (box.kind === 'ruby') expect(box.contents.every(item => item.antique)).toBe(true);
        }
        for (const { slotId, loot } of ground) {
          expect(groundSlots.some(slot => slot.id === slotId && open.includes(slot.deck))).toBe(true);
          expect(['white', 'blue']).toContain(ITEMS[loot.id].quality);
        }
        expect(totalValue).toBe([...containers.flatMap(box => box.contents), ...ground.map(entry => entry.loot)]
          .reduce((sum, loot) => {
            expect(faceValue(loot)).toBe(trueValue(loot));
            return sum + trueValue(loot);
          }, 0));
        expect(totalValue).toBeGreaterThanOrEqual(rule.minValue);
        expect(new Set(treasureRoomIds).size).toBe(treasureRoomIds.length);
        expect(treasureRoomIds.every(id => roomIds.includes(id))).toBe(true);
        const active = treasureRoomIds.length;
        if (contract === 'C' || contract === 'B') expect(active).toBe(0);
        if (contract === 'A') expect(count('platinum')).toBe(active);
        if (contract === 'A' || contract === 'S') bounds(active, [0, 1]);
        if (contract === 'SS') bounds(active, [1, 2]);
        if (contract === 'SSS') expect(active).toBe(2);

        let activeSafes = 0, activeRubies = 0;
        for (const roomId of roomIds) {
          const kinds = containers.filter(box => slotById.get(box.slotId)?.treasureRoomId === roomId).map(box => box.kind);
          expect(kinds).toHaveLength(2);
          if (!treasureRoomIds.includes(roomId)) {
            expect(kinds.some(red)).toBe(false);
            if (kinds.every(kind => kind === 'small')) hits.twinCrates++;
          } else {
            if (contract === 'A') expect([...kinds].sort()).toEqual(['gold', 'platinum']);
            if (contract === 'S' || contract === 'SS') expect(kinds).toContain('platinum');
            if (contract === 'SSS') expect(kinds).toContain('safe');
            activeSafes += Number(kinds.includes('safe'));
            activeRubies += Number(kinds.includes('ruby'));
          }
        }
        if (contract === 'S' || contract === 'SS' || contract === 'SSS') {
          expect(activeSafes).toBe(Math.min(count('safe'), active));
          expect(activeRubies).toBe(Math.min(count('ruby'), contract === 'SSS' ? active : active - activeSafes));
        }
        hits.treasure += Number(active > 0);
        hits.double += Number(active === 2);
        for (const kind of ['gold', 'safe', 'ruby'] as const) hits[kind] += Number(count(kind) > 0);
      }
      const around = (observed: number, probability: number) => expect(Math.abs(observed / 200 - probability)).toBeLessThan(0.12);
      if (contract === 'C') expect(hits.twinCrates).toBeGreaterThan(0);
      if (contract === 'B') around(hits.gold, 0.4);
      if (contract === 'A') around(hits.treasure, 0.5);
      if (contract === 'S') { around(hits.treasure, 0.8); around(hits.safe, 0.6); }
      if (contract === 'SS') { around(hits.double, 0.5); around(hits.ruby, 0.35); }
      if (contract === 'SSS') around(hits.ruby, 0.8);
    });
  }

  it('reports missing treasure rooms instead of reducing a guaranteed double-room roll', () => {
    const { slots, groundSlots } = fixture(allDecks);
    expect(allocateLoot({ seed: 4, contract: 'SSS', groundSlots, slots: slots.filter(slot => slot.treasureRoomId !== 'vault') }))
      .toEqual({ ok: false, error: { seed: 4, contract: 'SSS', shortfall: 2600000,
        violations: [{ code: 'treasure-rooms', required: 2, available: 1 }] } });
  });

  it('returns a quota failure without inventing new locations', () => {
    const { slots, groundSlots } = fixture(allDecks);
    const result = allocateLoot({ seed: 6, contract: 'C', groundSlots, slots: slots.filter(slot => slot.isTreasureRoom) });
    expect(result).toEqual({ ok: false, error: { seed: 6, contract: 'C', shortfall: 20000,
      violations: [{ code: 'incompatible-quota' }] } });
  });

  it('fills compatible ordinary key positions even when red containers are prohibited', () => {
    const { slots, groundSlots } = fixture(allDecks);
    const result = allocateLoot({ seed: 6, contract: 'C', groundSlots, slots });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const keyIds = new Set(slots.filter(s => s.tier === 'T3' && upperDecks.some(deck => deck === s.deck)).map(s => s.id));
    const filled = result.containers.filter(box => keyIds.has(box.slotId) && low.some(kind => kind === box.kind));
    expect(filled).toHaveLength(Math.min(keyIds.size, result.containers.length));
  });
});
