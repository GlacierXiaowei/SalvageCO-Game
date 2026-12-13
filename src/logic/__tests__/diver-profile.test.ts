import { describe, expect, it } from 'vitest';
import { allocateDiveLoot, createDive } from '../dive.ts';
import { buyUpgrade, isUnlocked, payFee } from '../economy.ts';
import { repairAllEquipment, repairEquipment, upgradeEquipment } from '../equipment-bay.ts';
import { DIVER_LEVELS, diverLevelProgress } from '../diver-profile.ts';
import { addItem } from '../inventory.ts';
import { plain } from '../loot.ts';
import { publicSession } from '../projection.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { abortDive, acceptContract, applyEquipmentCommand, applyProfileCommand, createSession, finishDive, launch,
  openPanel, recordDiveDepth, refreshBoard, returnToBase, selectOffer, type Session } from '../session.ts';

const profile = (session: Session) => publicSession(session).company.profile;
const depart = (session: Session, tier = 'C') => {
  const offer = session.board.find(offer => offer.tier === tier)!;
  expect(selectOffer(session, offer.id)).toBe(true);
  expect(launch(session, offer.id)).toBe(true);
};

describe('diver profile', () => {
  it('counts only money actually spent on entry fees, upgrades and repairs', () => {
    const session = createSession(32);
    const { company } = session;
    company.money = 1_000_000;
    company.profile.merit = 25_000;
    expect(payFee(company, 'B', 4_500)).toBe(true);
    expect(payFee(company, 'B', company.money + 1)).toBe(false);
    const before = company.money;
    expect(buyUpgrade(company, 'suit')).toBe(true);
    expect(upgradeEquipment(company, 'helmet')).toBe(true);
    company.equipment.durability.suit -= 2;
    company.equipment.durability.oxygen -= 3;
    expect(repairEquipment(company, 'suit')).toBeGreaterThan(0);
    expect(repairAllEquipment(company)).toBeGreaterThan(0);
    expect(repairAllEquipment(company)).toBe(0);
    expect(profile(session).stats).toMatchObject({ entryFeeSpent: 4_500, equipmentSpent: before - company.money });
  });

  it('records the recovered loot, actual contract terms and completed dives', () => {
    const session = createSession(32);
    session.company.profile.merit = 25_000;
    const offer = session.board.find(offer => offer.tier === 'C')!;
    depart(session);
    const { dive } = session;
    allocateDiveLoot(dive);
    dive.containers = (['small', 'locker', 'bronze', 'gold', 'platinum', 'safe', 'ruby'] as const).map(kind =>
      ({ ...dive.containers[0], kind, opening: { ...dive.containers[0].opening, done: true } }));
    const monster = createDive(32, { contract: 'B' }).combat.monsters[0];
    dive.combat.monsters.push({ ...monster, state: 'dead' });
    dive.explorationSeconds = 62.5;
    dive.bag.items.push(plain('watch'), plain('telescope'), { id: 'amber', antique: true, appraisal: 2 },
      { id: 'seal', antique: true, appraisal: 2.4 }, plain('ruby'));
    dive.phase = 'success';
    const result = finishDive(session)!;
    const stats = profile(session).stats;
    expect(stats).toMatchObject({
      antiquesAppraised: 2, bestAntiqueMultiplier: 2.4, longestExplorationSeconds: 62.5, extractionRate: 100,
      containersByKind: { crate: 1, locker: 1, copper: 1, gold: 1, platinum: 1, safe: 1, ruby: 1 },
      lootByQuality: { white: 1, blue: 1, purple: 1, gold: 1, red: 1 },
    });
    const best = result.items.reduce((a, b) => a.value > b.value ? a : b);
    expect(stats.bestItem).toMatchObject({ id: best.id, value: best.value });
    expect(stats.history).toEqual([expect.objectContaining({
      contract: offer.tier, location: offer.location, timestamp: expect.any(Number), durationSeconds: 62.5,
      outcome: 'success', net: result.sales - offer.fee,
      defeatedMonsters: [{ kind: 'angler', count: 1 }],
      items: result.items.map(({ id, value, antique }) => ({ id, value, antique })),
    })]);
    returnToBase(session);
    const rescueOffer = session.board.find(offer => offer.tier === 'B')!;
    depart(session, 'B');
    abortDive(session);
    expect(profile(session).stats).toMatchObject({ extractionRate: 50, longestExplorationSeconds: 62.5, bestItem: stats.bestItem,
      history: [expect.objectContaining({ outcome: 'rescue', net: -rescueOffer.fee, items: [] }), stats.history[0]] });
  });

  it('keeps the latest 50 settlements and saves nested stats by value', () => {
    const session = createSession(32);
    for (let i = 1; i <= 52; i += 1) {
      depart(session);
      session.dive.explorationSeconds = i;
      session.dive.bag.items.push(plain('watch'));
      session.dive.phase = 'success';
      finishDive(session);
      returnToBase(session);
    }
    const saved = toSave(session, true);
    const { history, bestItem, lootByQuality, containersByKind } = saved.profile.stats;
    expect(history).toHaveLength(50);
    expect(new Set(history.map(row => row.id)).size).toBe(50);
    expect([history[0].durationSeconds, history.at(-1)!.durationSeconds]).toEqual([52, 3]);
    expect(parseSave(JSON.parse(JSON.stringify(saved)))?.profile).toEqual(saved.profile);
    const live = session.company.profile.stats;
    live.history.shift();
    live.bestItem!.value += 1;
    live.lootByQuality.white = 0;
    live.containersByKind.crate = 1;
    expect(history).toHaveLength(50);
    expect(history[0].items).toEqual([{ id: 'watch', value: bestItem!.value, antique: false }]);
    expect(history[1].items[0]).not.toBe(live.history[0].items[0]);
    expect(bestItem!.value).toBe(live.bestItem!.value - 1);
    expect(lootByQuality.white).toBe(52);
    expect(containersByKind.crate).toBe(0);
  });

  it('migrates legacy loot IDs in the warehouse and history without changing recorded values', () => {
    const session = createSession(32);
    depart(session);
    session.dive.bag.items.push(plain('amber'));
    session.dive.phase = 'success';
    finishDive(session);
    const saved = toSave(session, true), stats = saved.profile.stats;
    const old = { ...saved, equipment: { ...saved.equipment, loot: [
      { key: 'loot:1:0', id: 'silverIngot', antique: false, value: 45000 },
    ] }, profile: { ...saved.profile, stats: { ...stats,
      bestItem: { ...stats.bestItem!, id: 'compass' },
      history: stats.history.map(row => ({ ...row, items: [{ id: 'compass', value: 25000 }] })),
    } } };
    const migrated = parseSave(old);
    expect(migrated?.equipment.loot).toEqual([{ key: 'loot:1:0', id: 'casket', antique: false, value: 45000 }]);
    expect(migrated?.profile.stats.bestItem).toMatchObject({ id: 'amber', value: 25000 });
    expect(migrated?.profile.stats.history[0].items).toEqual([{ id: 'amber', value: 25000, antique: false }]);
    expect(old.profile.stats.bestItem.id).toBe('compass');
  });

  it('defaults missing fields in a V1 profile and rejects malformed fields when present', () => {
    const save = toSave(createSession(32), true);
    const savedProfile = { ...save.profile, stats: {
      successfulDives: 3, rescues: 1, openedChests: 10, rareLoot: 2, defeatedMonsters: 1, explorationSeconds: 71, bestSalvage: 400,
    } };
    const old = { ...save, profile: savedProfile };
    expect(parseSave(old)?.profile.stats).toMatchObject({
      successfulDives: 3, treasureSpent: 0, entryFeeSpent: 0, equipmentSpent: 0, antiquesAppraised: 0,
      bestAntiqueMultiplier: 0, longestExplorationSeconds: 0, bestItem: null, history: [],
      containersByKind: { crate: 0, locker: 0, copper: 0, gold: 0, platinum: 0, safe: 0, ruby: 0 },
      lootByQuality: { white: 0, blue: 0, purple: 0, gold: 0, red: 0 },
    });
    for (const invalid of [
      { entryFeeSpent: -1 }, { bestAntiqueMultiplier: Infinity }, { longestExplorationSeconds: NaN },
      { containersByKind: { crate: 1 } }, { lootByQuality: null }, { bestItem: { id: 'missing' } }, { history: [{ id: 'fake' }] },
    ]) expect(parseSave({ ...old, profile: { ...savedProfile, stats: { ...savedProfile.stats, ...invalid } } })).toBeNull();
  });

  it.each([
    [0, 1, '实习打捞员', 'C', 0, 0],
    [15_000, 2, '见习潜水员', 'B', 100_000, 2],
    [60_000, 3, '正式打捞员', 'B', 200_000, 3],
    [150_000, 4, '资深潜水员', 'A', 400_000, 0],
    [330_000, 5, '精锐潜航员', 'A', 800_000, 5],
    [650_000, 6, '深海先锋', 'S', 1_500_000, 0],
    [1_250_000, 7, '深海猎手', 'S', 2_000_000, 5],
    [2_250_000, 8, '王牌打捞官', 'SS', 3_000_000, 0],
    [4_050_000, 9, '深渊主宰', 'SSS', 4_000_000, 0],
    [7_550_000, 10, '深海传奇', 'SSS', 8_000_000, 10],
  ] as const)('at ¥%i, reaches Lv.%i %s, with a %s contract license', (merit, level, title, highestLicense, money, tickets) => {
    const session = createSession(32);
    const current = profile(session);
    expect(current).toBeDefined();
    if (merit) {
      session.company.profile.merit = merit - 1;
      expect(profile(session).level).toBe(level - 1);
    }
    session.company.profile.merit = merit;
    expect(profile(session)).toMatchObject({ level, title, highestLicense, hasUnclaimedLevelRewards: level > 1 });
    const previousBalance = session.company.money;
    const previousTickets = session.company.refreshTickets;
    applyProfileCommand(session, { action: 'profile-claim', level });
    expect(session.company.money).toBe(previousBalance + money);
    expect(session.company.refreshTickets).toBe(previousTickets + tickets);
    expect(profile(session).merit).toBe(merit);
  });

  it('tracks non-cumulative per-level merit progress and carries overflow into subsequent levels', () => {
    expect(DIVER_LEVELS.reduce((sum, level) => sum + level.money, 0)).toBe(20_000_000);
    expect(diverLevelProgress(0)).toMatchObject({ level: { level: 1 }, current: 0, target: 15_000, remaining: 15_000, ratio: 0 });
    expect(diverLevelProgress(15_000)).toMatchObject({ level: { level: 2 }, current: 0, target: 45_000, remaining: 45_000, ratio: 0 });
    expect(diverLevelProgress(55_000)).toMatchObject({ level: { level: 2 }, current: 40_000, target: 45_000, remaining: 5_000 });
    expect(diverLevelProgress(60_000)).toMatchObject({ level: { level: 3 }, current: 0, target: 90_000, remaining: 90_000, ratio: 0 });
    expect(diverLevelProgress(7_550_000)).toMatchObject({ level: { level: 10 }, next: null, current: 3_500_000, target: 3_500_000, remaining: 0, ratio: 1 });
  });

  it('credits appraised loot once at settlement and unlocks offers before claiming a reward', () => {
    const session = createSession(32);
    expect(isUnlocked(session.company, 'B')).toBe(false);
    depart(session);
    addItem(session.dive.bag, plain('telescope'));
    addItem(session.dive.bag, { id: 'amber', antique: true, appraisal: 2 });
    session.dive.phase = 'success';
    const cash = session.company.money;
    expect(finishDive(session)?.sales).toBe(55_000);
    expect(finishDive(session)).toBeNull();
    expect(profile(session)).toMatchObject({ merit: 55_000, level: 2, highestLicense: 'B', hasUnclaimedLevelRewards: true });
    expect(isUnlocked(session.company, 'B')).toBe(true);
    expect(session.company.money).toBe(cash);
    expect(session.company.sold).toBe(0);
    expect(returnToBase(session)).toBe(true);
    expect(session.board).toHaveLength(5);
    const keys = session.company.equipment.loot.map(item => item.key);
    applyEquipmentCommand(session, { action: 'equipment-sell', keys });
    expect(session.company.money).toBe(cash + 55_000);
    expect(profile(session).merit).toBe(55_000);
    depart(session, 'B');
  });

  it('keeps active permits independent from the cumulative sales ledger', () => {
    const session = createSession(32);
    session.company.sold = 4_000_000;
    const loaded = createSession(32);
    applySave(loaded, toSave(session, true));
    expect(profile(loaded)).toMatchObject({ merit: 0, highestLicense: 'C' });
    expect(loaded.board).toHaveLength(3);
    expect(isUnlocked(loaded.company, 'S')).toBe(false);
  });

  it.each([
    { merit: 25_000, level: 2, license: 'B', slots: 5, rewardCash: 100_000, rewardTickets: 2 },
    { merit: 285_000, level: 4, license: 'A', slots: 6, rewardCash: 400_000, rewardTickets: 0 },
  ])('uses the unclaimed Lv.$level license on the first board, manual refresh, and return', ({
    merit, level, license, slots, rewardCash, rewardTickets,
  }) => {
    const saved = createSession(32);
    saved.company.profile.merit = merit;
    saved.company.money = 100_000;
    saved.company.refreshTickets = 3;
    const session = createSession(1);
    applySave(session, toSave(saved, true));
    const { money, refreshTickets } = session.company;
    const checkBoard = () => {
      expect(session.board).toHaveLength(slots);
      expect(session.board.slice(-2)).toMatchObject([{ tier: 'C', fee: 0 }, { tier: 'C', fee: 0 }]);
      const paid = session.board.slice(0, -2).map(offer => offer.tier);
      if (license === 'B') expect(paid).toEqual(['B', 'B', 'B']);
      else {
        expect(paid[0]).toBe('A');
        expect(paid.every(tier => tier === 'A' || tier === 'B')).toBe(true);
      }
      expect(profile(session).claimedLevels).not.toContain(level);
    };

    expect(openPanel(session, 'board')).toBe(true);
    checkBoard();
    const firstOffer = session.board[0];
    expect(refreshBoard(session)).toBe(true);
    checkBoard();
    const refreshed = session.board[0];
    expect(refreshed.id).not.toBe(firstOffer.id);
    expect(selectOffer(session, refreshed.id)).toBe(true);
    expect(launch(session, refreshed.id)).toBe(true);
    expect(session.dive.contract).toBe(license);
    session.dive.phase = 'success';
    finishDive(session);
    expect(returnToBase(session)).toBe(true);
    checkBoard();
    expect(session.board[0].id).not.toBe(refreshed.id);
    expect(session.company.money).toBe(money - refreshed.fee);
    expect(session.company.refreshTickets).toBe(refreshTickets - 1);

    applyProfileCommand(session, { action: 'profile-claim', level });
    expect(session.company.money).toBe(money - refreshed.fee + rewardCash);
    expect(session.company.refreshTickets).toBe(refreshTickets - 1 + rewardTickets);
  });

  it('uses merit for direct browser contract selection and launch while charging the direct fee', () => {
    const session = createSession(32);
    expect(acceptContract(session, 'B', 'profile')).toBe(false);
    session.company.money = 300_000;
    session.company.profile.merit = 650_000;
    expect(session.company.sold).toBe(0);
    expect(acceptContract(session, 'S', 'profile')).toBe(true);
    expect(launch(session, undefined, 'profile')).toBe(true);
    expect(session.diveFee).toBeGreaterThan(0);
    expect(session.company.money).toBe(300_000 - session.diveFee);
    expect(session.warehouseLoot).toBe(false);
    session.dive.phase = 'success';
    finishDive(session);
    expect(returnToBase(session)).toBe(true);
    expect(session.contract).toBe('S');
  });

  it('counts safety box loot on rescue, completed openings, defeated monsters, and per-dive time', () => {
    const session = createSession(32);
    session.company.profile.merit = 25_000;
    session.company.equipment.levels.backpack = 5;
    const seeded = toSave(session, true);
    applySave(session, seeded);
    depart(session, 'B');
    const dive = session.dive;
    const fee = session.diveFee;
    expect(dive.safetyBox).not.toBeNull();
    dive.safetyBox!.item = plain('casket');
    addItem(dive.bag, plain('clipper'));
    allocateDiveLoot(dive);
    dive.containers[0].opening.done = true;
    dive.combat.monsters.push({ ...createDive(32, { contract: 'B' }).combat.monsters[0], state: 'dead' });
    dive.explorationSeconds = 30;
    expect(abortDive(session)?.sales).toBe(45_000);
    expect(fee).toBeGreaterThan(0);
    expect(profile(session).merit).toBe(70_000);
    returnToBase(session);
    depart(session);
    addItem(session.dive.bag, plain('telescope'));
    session.dive.explorationSeconds = 60;
    session.dive.phase = 'success';
    finishDive(session);
    expect(profile(session)).toMatchObject({
      merit: 75_000,
      stats: { dives: 2, successfulDives: 1, rescues: 1, openedChests: 1, rareLoot: 1, defeatedMonsters: 1, averageExplorationSeconds: 45 },
    });
  });

  it('only pays each unlocked reward once and clears the red dot after the last claim', () => {
    const session = createSession(32);
    session.company.profile.merit = 105_000;
    const cash = session.company.money;
    applyProfileCommand(session, { action: 'profile-claim', level: 4 });
    expect(session.company.money).toBe(cash);
    expect(profile(session).hasUnclaimedLevelRewards).toBe(true);
    applyProfileCommand(session, { action: 'profile-claim', level: 3 });
    applyProfileCommand(session, { action: 'profile-claim', level: 3 });
    expect(session.company.money).toBe(cash + 200_000);
    expect(profile(session).hasUnclaimedLevelRewards).toBe(true);
    applyProfileCommand(session, { action: 'profile-claim', level: 2 });
    expect(profile(session)).toMatchObject({ merit: 105_000, claimedLevels: [1, 2, 3], hasUnclaimedLevelRewards: false });
    expect(session.company.money).toBe(cash + 300_000);
    expect(session.company.refreshTickets).toBe(5);
  });

  it('edits one field at a time, rejects invalid updates, and preserves valid profile data on reload', () => {
    const session = createSession(32);
    applyProfileCommand(session, { action: 'profile-update', nickname: '  阿潜  ' });
    applyProfileCommand(session, { action: 'profile-update', signature: '海'.repeat(64) });
    expect(profile(session).signature).toBe('海'.repeat(64));
    applyProfileCommand(session, { action: 'profile-update', signature: '海'.repeat(65) });
    expect(profile(session).signature).toBe('海'.repeat(64));
    applyProfileCommand(session, { action: 'profile-update', signature: '  水下见  ' });
    applyProfileCommand(session, { action: 'profile-update', avatarId: 2 });
    applyProfileCommand(session, { action: 'profile-update', nickname: '  ' });
    applyProfileCommand(session, { action: 'profile-update', signature: '海'.repeat(120) });
    applyProfileCommand(session, { action: 'profile-update', avatarId: -1 });
    applyProfileCommand(session, { action: 'profile-update', avatarId: 3 });
    applyProfileCommand(session, { action: 'profile-update', avatarId: 1, nickname: '同时修改' });
    session.company.profile.merit = 25_000;
    applyProfileCommand(session, { action: 'profile-claim', level: 2 });
    depart(session);
    applyProfileCommand(session, { action: 'profile-update', nickname: '水下修改' });
    session.dive.phase = 'success';
    session.dive.explorationSeconds = 12.5;
    finishDive(session);
    const fresh = createSession(32);
    expect(applySave(fresh, JSON.parse(JSON.stringify(toSave(session, true))))).not.toBeNull();
    expect(profile(fresh)).toMatchObject({
      nickname: '阿潜', signature: '水下见', avatarId: 2, merit: 25_000, claimedLevels: [1, 2],
      stats: { dives: 1, successfulDives: 1, averageExplorationSeconds: 12.5 },
    });
  });

  it('records the deepest submerged position across settled dives and preserves it on reload', () => {
    const session = createSession(32);
    expect(profile(session).stats.deepestMeters).toBeNull();
    depart(session);
    recordDiveDepth(session, 0.7);
    recordDiveDepth(session, -6);
    recordDiveDepth(session, -23.5);
    recordDiveDepth(session, -11);
    expect(profile(session).stats.deepestMeters).toBeNull();
    expect(abortDive(session)).not.toBeNull();
    expect(profile(session).stats.deepestMeters).toBe(23.5);
    returnToBase(session);
    depart(session);
    recordDiveDepth(session, -12);
    session.dive.phase = 'success';
    finishDive(session);
    const loaded = createSession(32);
    expect(applySave(loaded, JSON.parse(JSON.stringify(toSave(session, true))))).not.toBeNull();
    expect(profile(loaded).stats.deepestMeters).toBe(23.5);
  });

  it('credits unsold V1 warehouse recoveries once and preserves that value when sold and reloaded', () => {
    const session = createSession(32);
    depart(session);
    addItem(session.dive.bag, plain('casket'));
    session.dive.phase = 'success';
    finishDive(session);
    const { profile: _profile, ...old } = toSave(session, true);
    const loaded = createSession(32);
    expect(applySave(loaded, { ...old, sold: 10_000 })).not.toBeNull();
    expect(profile(loaded)).toMatchObject({ merit: 55_000, highestLicense: 'B' });
    expect(profile(loaded).stats.deepestMeters).toBeNull();
    const keys = loaded.company.equipment.loot.map(item => item.key);
    applyEquipmentCommand(loaded, { action: 'equipment-sell', keys });
    expect(loaded.company.sold).toBe(55_000);
    expect(loaded.company.equipment.loot).toHaveLength(0);
    expect(profile(loaded).merit).toBe(55_000);
    const reloaded = createSession(32);
    expect(applySave(reloaded, toSave(loaded, true))).not.toBeNull();
    expect(profile(reloaded).merit).toBe(55_000);
  });

  it('migrates an old V1 ledger once without inventing historical outcomes', () => {
    const session = createSession(32);
    const { profile: _profile, ...old } = toSave(session, true);
    expect(applySave(session, { ...old, sold: 285_000, dives: 8 })).not.toBeNull();
    expect(session.board).toHaveLength(6);
    expect(profile(session)).toMatchObject({
      merit: 285_000, level: 4, highestLicense: 'A', claimedLevels: [1], hasUnclaimedLevelRewards: true,
      stats: { dives: 8, successfulDives: 0, rescues: 0, openedChests: 0, rareLoot: 0, defeatedMonsters: 0, averageExplorationSeconds: 0 },
    });
    expect(profile(session).nickname.length).toBeGreaterThan(0);
    expect(profile(session).avatarId).toBe(0);
  });
});
