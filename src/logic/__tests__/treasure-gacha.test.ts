import { describe, expect, it } from 'vitest';
import { publicSession } from '../projection.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { applyTreasureCommand, createSession } from '../session.ts';
import { drawTreasure, TREASURE_SKINS, type TreasureDrawCount, type TreasureState } from '../treasure-gacha.ts';
import type { GameMode } from '../game-mode.ts';

function funded(money = 800_000, state: Partial<TreasureState> = {}, refreshTickets = 0) {
  const session = createSession(42);
  session.company.money = money;
  session.company.refreshTickets = refreshTickets;
  Object.assign(session.company.treasure, state);
  return session;
}

function drawBatch(session: ReturnType<typeof funded>, count: TreasureDrawCount, mode?: GameMode) {
  const result = drawTreasure(session.company, count, mode);
  if (!result.ok) throw new Error(result.code);
  return result.batch;
}

describe('treasure ledger', () => {
  it.each([
    [1, 299_999, 0, 'threshold-single'],
    [10, 499_999, 0, 'threshold-ten'],
    [10, 799_999, 1, 'threshold-ten'],
  ] as const)(
    'rejects %i draws under the threshold without changing the ledger or the last batch',
    (count, money, totalDraws, code) => {
      const session = funded(money, { pityBlueSkin: 9, totalDraws });
      const before = toSave(session, true);
      expect(applyTreasureCommand(session, { action: 'treasure-draw', count })).toEqual({ ok: false, code });
      expect(toSave(session, true)).toEqual(before);
      expect(publicSession(session).treasure.lastBatch).toBeNull();
    },
  );

  it('allows the first ten-draw at ¥ 500,000 without the ¥ 300,000 reserve floor', () => {
    const session = funded(500_000, { totalDraws: 0 });
    const result = applyTreasureCommand(session, { action: 'treasure-draw', count: 10 });
    expect(result?.ok).toBe(true);
    expect(session.company.treasure.totalDraws).toBe(10);
    expect(applyTreasureCommand(session, { action: 'treasure-draw', count: 10 })).toEqual({
      ok: false, code: 'threshold-ten',
    });
  });

  it('settles a single cash draw at the threshold and tracks spending without adding merit or sales', () => {
    const session = funded(300_000, { drawSeed: 0 });
    session.company.sold = 17;
    session.company.profile.merit = 29;
    session.company.profile.stats.treasureSpent = 123;
    const result = applyTreasureCommand(session, { action: 'treasure-draw', count: 1 });
    expect(result).toMatchObject({
      ok: true,
      batch: { batchId: 1, count: 1, rewards: [{ rarity: 'white', kind: 'cash', amount: 500, triggeredPity: null }] },
    });
    expect(session.company).toMatchObject({ money: 250_500, sold: 17,
      profile: { merit: 29, stats: { treasureSpent: 50_123 } } });
    const projection = publicSession(session);
    expect(projection.treasure).toMatchObject({ totalDraws: 1, ownedSkinCount: 0, lastBatch: { batchId: 1 } });
    expect(projection.treasure).not.toHaveProperty('drawSeed');
    expect(projection.company.profile.stats.treasureSpent).toBe(50_123);
  });

  it('charges for a subsequent ten draw once at the threshold and settles ten rolls in sequence', () => {
    const ten = funded(800_000, { drawSeed: 6, totalDraws: 10 });
    const one = funded(800_000, { drawSeed: 6, totalDraws: 10 });
    const batch = drawBatch(ten, 10);
    const rewards = Array.from({ length: 10 }, () => {
      // Give each separately paid roll enough money while preserving its own accounting.
      one.company.money += 50_000;
      return drawBatch(one, 1).rewards[0];
    });
    expect(batch).toEqual({ batchId: 20, count: 10, rewards });
    expect(ten.company.treasure).toEqual(one.company.treasure);
    expect(ten.company.profile.stats.treasureSpent).toBe(500_000);
    expect(ten.company.money).toBe(300_000 + rewards.reduce((cash, reward) => cash + (reward.kind === 'cash' ? reward.amount : 0), 0));
    expect(ten.company.refreshTickets).toBe(rewards.filter(reward => reward.kind === 'ticket').length);
  });

  it('ignores unsupported draw counts and prevents draws outside the base', () => {
    const session = funded();
    const before = toSave(session, true);
    expect(applyTreasureCommand(session, { action: 'treasure-draw', count: 3 })).toBeNull();
    session.screen = 'result';
    expect(applyTreasureCommand(session, { action: 'treasure-draw', count: 10 })).toBeNull();
    expect(toSave(session, true)).toEqual(before);
  });
});

describe('treasure pity and pure-cash pool', () => {
  it('gives blue+ cash at the blue threshold and preserves the purple count when blue drops', () => {
    const session = funded(800_000, { pityBlueSkin: 9, pityPurpleSkin: 18 });
    const [reward] = drawBatch(session, 1).rewards;
    expect(reward).toMatchObject({ kind: 'cash', rarity: 'blue', amount: 30_000, triggeredPity: 'blue10' });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 19, pityTicket: 1 });
  });

  it('clears both rarity pity counts when blue pity awards purple+ cash and then awards a deferred ticket', () => {
    const session = funded(800_000, { pityBlueSkin: 9, pityPurpleSkin: 24, pityTicket: 14, drawSeed: 2 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({
      kind: 'cash', rarity: 'purple', amount: 200_000, triggeredPity: 'blue10',
    });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 0, pityTicket: 15 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind: 'ticket', triggeredPity: 'ticket15' });
  });

  it.each([
    ['purple', 30, 200_000, { pityPurpleSkin: 29 }, 'purple30'],
    ['gold', 60, 1_200_000, { pityPurpleSkin: 29, pityGold: 59 }, 'gold60'],
  ] as const)('gives %s cash at draw %i, then gives the deferred ticket', (rarity, draw, amount, counters, pity) => {
    const session = funded(800_000, { pityBlueSkin: 9, pityTicket: 14, totalDraws: draw - 1, ...counters });
    expect(drawBatch(session, 1)).toMatchObject({
      batchId: draw, rewards: [{ kind: 'cash', rarity, amount, triggeredPity: pity }],
    });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 0, pityTicket: 15 });
    expect(drawBatch(session, 1)).toMatchObject({
      batchId: draw + 1, rewards: [{ kind: 'ticket', rarity: 'blue', amount: 1, triggeredPity: 'ticket15' }],
    });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 1, pityTicket: 0 });
    expect(session.company.refreshTickets).toBe(1);
  });

  it('triggers ticket pity independently when both rarity counts are below their limit', () => {
    const session = funded(800_000, { pityBlueSkin: 2, pityPurpleSkin: 25, pityTicket: 14 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind: 'ticket', rarity: 'blue', triggeredPity: 'ticket15' });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 26, pityTicket: 0 });
  });

  it.each([
    [0, 'cash', 'white', 500, [4, 22, 7]],
    [12, 'cash', 'white', 2_000, [4, 22, 7]],
    [6, 'cash', 'white', 3_000, [4, 22, 7]],
    [1, 'cash', 'white', 5_000, [4, 22, 7]],
    [2, 'ticket', 'blue', 1, [0, 22, 0, 59]],
    [41, 'cash', 'blue', 30_000, [0, 22, 7]],
    [30, 'cash', 'blue', 30_000, [0, 22, 7]],
    [4, 'cash', 'purple', 200_000, [0, 0, 7, 59]],
    [36, 'cash', 'purple', 200_000, [0, 0, 7, 59]],
    [67, 'cash', 'gold', 1_200_000, [0, 0, 7, 0]],
    [104, 'cash', 'gold', 1_200_000, [0, 0, 7, 0]],
    [373, 'cash', 'red', 80_000_000, [0, 0, 7, 0]],
    [43, 'cash', 'red', 80_000_000, [0, 0, 7, 0]],
  ] as const)('settles seed %i at its natural interval with only the applicable counters reset',
    (drawSeed, kind, rarity, amount, [pityBlueSkin, pityPurpleSkin, pityTicket, pityGold = 59]) => {
      const session = funded(800_000, { drawSeed, pityBlueSkin: 3, pityPurpleSkin: 21, pityTicket: 6, pityGold: 58 });
      expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind, rarity, amount, triggeredPity: null });
      expect(session.company.treasure).toMatchObject({ pityBlueSkin, pityPurpleSkin, pityTicket, pityGold });
    });

  it('never drops skins in natural draws', () => {
    const session = funded(100_000_000, { totalDraws: 1 });
    for (let i = 0; i < 200; i += 1) {
      const batch = drawBatch(session, 1);
      expect(batch.rewards[0].kind).not.toBe('skin');
    }
    expect(session.company.treasure.ownedSkins).toEqual([]);
  });

  it('guarantees at least purple cash in normal mode first ten-draw and keeps higher natural rolls', () => {
    const upgraded = funded(550_000, { drawSeed: 5, totalDraws: 0 });
    const normalBatch = drawBatch(upgraded, 10, 'normal');
    expect(normalBatch.rewards).toHaveLength(10);
    expect(normalBatch.rewards.some(r => r.kind === 'cash' && r.rarity === 'purple' && r.amount === 150_000)).toBe(true);
    const cashSum = normalBatch.rewards.reduce((sum, r) => sum + (r.kind === 'cash' ? r.amount : 0), 0);
    expect(upgraded.company.money).toBe(550_000 - 500_000 + cashSum);

    // Seed 67 hits gold on draw 0; normal first ten-draw must preserve that gold reward.
    const higher = funded(550_000, { drawSeed: 67, totalDraws: 0 });
    const higherBatch = drawBatch(higher, 10, 'normal');
    expect(higherBatch.rewards[0]).toMatchObject({ kind: 'cash', rarity: 'gold', amount: 1_200_000 });
  });

  it('guarantees gold cash and 3 extra tickets in fast mode first ten-draw without altering later rolls', () => {
    const fast = funded(550_000, { drawSeed: 0, totalDraws: 0 });
    fast.company.refreshTickets = 0;
    const batch = drawBatch(fast, 10, 'fast');
    expect(batch.batchId).toBe(10);
    expect(batch.rewards).toHaveLength(10);
    expect(batch.rewards.filter(r => r.kind === 'cash' && r.rarity === 'gold' && r.amount === 500_000).length).toBeGreaterThanOrEqual(1);
    const tickets = batch.rewards.filter(r => r.kind === 'ticket' && r.rarity === 'blue');
    expect(tickets.length).toBeGreaterThanOrEqual(3);
    expect(fast.company.refreshTickets).toBe(tickets.length);
    const cashSum = batch.rewards.reduce((sum, r) => sum + (r.kind === 'cash' ? r.amount : 0), 0);
    expect(fast.company.money).toBe(550_000 - 500_000 + cashSum);

    // Subsequent ten-draw runs normal natural pool & pity with no fast-mode bonus.
    fast.company.money = 1_000_000;
    const expected = funded(1_000_000, { ...fast.company.treasure });
    expect(drawBatch(fast, 10, 'fast')).toEqual(drawBatch(expected, 10, 'normal'));
  });
});

describe('treasure V1 saves', () => {
  it('initializes missing treasure data while keeping the existing ledger', () => {
    const { treasure: _treasure, ...legacy } = toSave(createSession(42), true);
    expect(parseSave({ ...legacy, money: 800_000 })).toMatchObject({
      money: 800_000,
      treasure: { pityBlueSkin: 0, pityPurpleSkin: 0, pityGold: 0, pityTicket: 0, ownedSkins: [], totalDraws: 0, drawSeed: 0 },
    });
    const target = createSession(7);
    expect(applySave(target, legacy)).not.toBeNull();
    expect(publicSession(target)).toMatchObject({
      treasure: { totalDraws: 0, ownedSkinCount: 0, totalSkinCount: 12, lastBatch: null },
    });
  });

  it('loads a V1 save with the old purple limit without discarding progress', () => {
    const session = funded(800_000, { pityBlueSkin: 8, pityPurpleSkin: 59, pityTicket: 11, totalDraws: 250 });
    const { pityGold: _pityGold, ...oldTreasure } = session.company.treasure;
    const save = { ...toSave(session, true), treasure: oldTreasure };
    const target = createSession(7);
    expect(applySave(target, save)).not.toBeNull();
    expect(target.company.money).toBe(800_000);
    expect(target.company.treasure).toMatchObject({
      pityBlueSkin: 8, pityPurpleSkin: 30, pityGold: 0, pityTicket: 11, totalDraws: 250,
    });
    expect(drawBatch(target, 1).rewards[0].triggeredPity).toBe('purple30');
  });

  it('round-trips the next roll and copies the owned skin list for storage', () => {
    const session = funded(800_000, { pityBlueSkin: 9, pityGold: 58, totalDraws: 80, drawSeed: 0 });
    applyTreasureCommand(session, { action: 'treasure-draw', count: 1 });
    const save = toSave(session, true);
    expect(save.treasure?.ownedSkins).not.toBe(session.company.treasure.ownedSkins);
    const target = createSession(7);
    expect(applySave(target, JSON.parse(JSON.stringify(save)))).not.toBeNull();
    expect(target.company.treasure).toEqual(session.company.treasure);
    expect(publicSession(target).treasure.lastBatch).toBeNull();
    expect(drawBatch(target, 1)).toEqual(drawBatch(session, 1));
  });

  it.each([
    { pityBlueSkin: 11 }, { pityPurpleSkin: 31 }, { pityGold: 61 }, { pityTicket: -1 },
    { totalDraws: Infinity }, { drawSeed: 0x1_0000_0000 },
    { ownedSkins: ['missing-skin'] }, { ownedSkins: [TREASURE_SKINS[0].id, TREASURE_SKINS[0].id] },
  ])('rejects present treasure data with invalid fields (%o)', (invalid) => {
    const session = funded();
    expect(parseSave({ ...toSave(session, true), treasure: { ...session.company.treasure, ...invalid } })).toBeNull();
  });
});
