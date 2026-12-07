import { describe, expect, it } from 'vitest';
import { publicSession } from '../projection.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { applyTreasureCommand, createSession } from '../session.ts';
import { drawTreasure, TREASURE_SKINS, type TreasureDrawCount, type TreasureState } from '../treasure-gacha.ts';

function funded(money = 800_000, state: Partial<TreasureState> = {}) {
  const session = createSession(42);
  session.company.money = money;
  Object.assign(session.company.treasure, state);
  return session;
}

function drawBatch(session: ReturnType<typeof funded>, count: TreasureDrawCount) {
  const result = drawTreasure(session.company, count);
  if (!result.ok) throw new Error(result.code);
  return result.batch;
}

describe('treasure ledger', () => {
  it.each([[1, 299_999, 'threshold-single'], [10, 799_999, 'threshold-ten']] as const)(
    'rejects %i draws under the threshold without changing the ledger or the last batch',
    (count, money, code) => {
      const session = funded(money, { pityBlueSkin: 9 });
      const before = toSave(session, true);
      expect(applyTreasureCommand(session, { action: 'treasure-draw', count })).toEqual({ ok: false, code });
      expect(toSave(session, true)).toEqual(before);
      expect(publicSession(session).treasure.lastBatch).toBeNull();
    },
  );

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

  it('charges for a ten draw once at the threshold and settles ten rolls in sequence', () => {
    const ten = funded(800_000, { drawSeed: 6 });
    const one = funded(800_000, { drawSeed: 6 });
    const batch = drawBatch(ten, 10);
    const rewards = Array.from({ length: 10 }, () => {
      // Give each separately paid roll enough money while preserving its own accounting.
      one.company.money += 50_000;
      return drawBatch(one, 1).rewards[0];
    });
    expect(batch).toEqual({ batchId: 10, count: 10, rewards });
    expect(ten.company.treasure).toEqual(one.company.treasure);
    expect(ten.company.profile.stats.treasureSpent).toBe(500_000);
    expect(ten.company.money).toBe(300_000 + rewards.reduce((cash, reward) => cash + (reward.kind === 'cash' ? reward.amount : 0), 0));
    expect(ten.company.refreshTickets).toBe(3 + rewards.filter(reward => reward.kind === 'ticket').length);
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

describe('treasure pity', () => {
  it('gives a blue skin at the blue threshold and preserves the purple count', () => {
    const session = funded(800_000, { pityBlueSkin: 9, pityPurpleSkin: 18 });
    const [reward] = drawBatch(session, 1).rewards;
    expect(reward).toMatchObject({ kind: 'skin', rarity: 'blue', triggeredPity: 'blue10' });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 19, pityTicket: 1 });
  });

  it('clears both skin counts when blue pity awards a higher skin and then awards a deferred ticket', () => {
    const session = funded(800_000, { pityBlueSkin: 9, pityPurpleSkin: 24, pityTicket: 14, drawSeed: 2 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind: 'skin', rarity: 'purple', triggeredPity: 'blue10' });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 0, pityTicket: 15 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind: 'ticket', triggeredPity: 'ticket15' });
  });

  it('gives a purple-or-better skin at draw 60, then gives the deferred ticket immediately', () => {
    const session = funded(800_000, { pityBlueSkin: 9, pityPurpleSkin: 59, pityTicket: 14, totalDraws: 59 });
    expect(drawBatch(session, 1)).toMatchObject({
      batchId: 60, rewards: [{ kind: 'skin', rarity: 'purple', amount: 1, triggeredPity: 'purple60' }],
    });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 0, pityTicket: 15 });
    expect(drawBatch(session, 1)).toMatchObject({
      batchId: 61, rewards: [{ kind: 'ticket', rarity: 'blue', amount: 1, triggeredPity: 'ticket15' }],
    });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 1, pityPurpleSkin: 1, pityTicket: 0 });
    expect(session.company.refreshTickets).toBe(4);
  });

  it('triggers ticket pity independently when both skin counts are below their limit', () => {
    const session = funded(800_000, { pityBlueSkin: 2, pityPurpleSkin: 35, pityTicket: 14 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind: 'ticket', rarity: 'blue', triggeredPity: 'ticket15' });
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 3, pityPurpleSkin: 36, pityTicket: 0 });
  });

  it.each([
    [0, 'cash', 'white', 500, [4, 22, 7]],
    [12, 'cash', 'white', 2_000, [4, 22, 7]],
    [6, 'cash', 'white', 3_000, [4, 22, 7]],
    [1, 'cash', 'white', 5_000, [4, 22, 7]],
    [2, 'ticket', 'blue', 1, [4, 22, 0]],
    [41, 'skin', 'blue', 1, [0, 22, 7]],
    [30, 'cash', 'blue', 30_000, [4, 22, 7]],
    [4, 'skin', 'purple', 1, [0, 0, 7]],
    [36, 'cash', 'purple', 150_000, [4, 22, 7]],
    [67, 'skin', 'gold', 1, [0, 0, 7]],
    [104, 'cash', 'gold', 500_000, [4, 22, 7]],
    [373, 'skin', 'red', 1, [0, 0, 7]],
    [43, 'cash', 'red', 2_000_000, [4, 22, 7]],
  ] as const)('settles seed %i at its natural interval with only the applicable counters reset',
    (drawSeed, kind, rarity, amount, [pityBlueSkin, pityPurpleSkin, pityTicket]) => {
      const session = funded(800_000, { drawSeed, pityBlueSkin: 3, pityPurpleSkin: 21, pityTicket: 6 });
      expect(drawBatch(session, 1).rewards[0]).toMatchObject({ kind, rarity, amount, triggeredPity: null });
      expect(session.company.treasure).toMatchObject({ pityBlueSkin, pityPurpleSkin, pityTicket });
    });

  it('fills the last unowned slot of the selected rarity before paying out a duplicate', () => {
    const session = funded(800_000, { pityBlueSkin: 9, ownedSkins: ['blue-monster', 'blue-tool'] });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({
      kind: 'skin', skinId: 'blue-weapon', amount: 1, convertedFromDuplicate: false,
    });
    expect(session.company.treasure.ownedSkins).toEqual(['blue-monster', 'blue-tool', 'blue-weapon']);
    Object.assign(session.company.treasure, { pityBlueSkin: 9, drawSeed: 0 });
    expect(drawBatch(session, 1).rewards[0]).toMatchObject({
      kind: 'cash', rarity: 'blue', amount: 25_000, convertedFromDuplicate: true, triggeredPity: 'blue10',
    });
    expect(session.company.money).toBe(725_000);
    expect(session.company.treasure).toMatchObject({ pityBlueSkin: 0, pityPurpleSkin: 2, pityTicket: 2 });
    expect(session.company.treasure.ownedSkins).toHaveLength(3);
  });
});

describe('treasure V1 saves', () => {
  it('initializes missing treasure data while keeping the existing ledger', () => {
    const { treasure: _treasure, ...legacy } = toSave(createSession(42), true);
    expect(parseSave({ ...legacy, money: 800_000 })).toMatchObject({
      money: 800_000,
      treasure: { pityBlueSkin: 0, pityPurpleSkin: 0, pityTicket: 0, ownedSkins: [], totalDraws: 0, drawSeed: 0 },
    });
    const target = createSession(7);
    expect(applySave(target, legacy)).not.toBeNull();
    expect(publicSession(target)).toMatchObject({
      treasure: { totalDraws: 0, ownedSkinCount: 0, totalSkinCount: 12, lastBatch: null },
    });
  });

  it('round-trips the next roll and copies the owned skin list for storage', () => {
    const session = funded(800_000, { pityBlueSkin: 9, totalDraws: 10, drawSeed: 0 });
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
    { pityBlueSkin: 11 }, { pityPurpleSkin: 60.5 }, { pityTicket: -1 },
    { totalDraws: Infinity }, { drawSeed: 0x1_0000_0000 },
    { ownedSkins: ['missing-skin'] }, { ownedSkins: [TREASURE_SKINS[0].id, TREASURE_SKINS[0].id] },
  ])('rejects present treasure data with invalid fields (%o)', (invalid) => {
    const session = funded();
    expect(parseSave({ ...toSave(session, true), treasure: { ...session.company.treasure, ...invalid } })).toBeNull();
  });
});
