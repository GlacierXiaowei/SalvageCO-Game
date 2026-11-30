import { describe, expect, it } from 'vitest';
import { isUnlocked } from '../economy.ts';
import { addItem } from '../inventory.ts';
import { plain } from '../loot.ts';
import { publicSession } from '../projection.ts';
import { applySave, toSave } from '../save.ts';
import { abortDive, acceptContract, applyEquipmentCommand, applyProfileCommand, createSession, finishDive, launch,
  openPanel, recordDiveDepth, refreshBoard, returnToBase, selectOffer, type Session } from '../session.ts';

const profile = (session: Session) => publicSession(session).company.profile;
const depart = (session: Session, tier = 'C') => {
  const offer = session.board.find(offer => offer.tier === tier)!;
  expect(selectOffer(session, offer.id)).toBe(true);
  expect(launch(session, offer.id)).toBe(true);
};

describe('diver profile', () => {
  it.each([
    [0, 1, '实习打捞员', 'C', 0, 0],
    [25_000, 2, '见习潜水员', 'B', 10_000, 2],
    [80_000, 3, '正式打捞员', 'B', 15_000, 3],
    [180_000, 4, '资深潜水员', 'A', 25_000, 0],
    [380_000, 5, '精锐潜航员', 'A', 40_000, 5],
    [700_000, 6, '深海先锋', 'S', 60_000, 0],
    [1_300_000, 7, '深海猎手', 'S', 100_000, 5],
    [2_200_000, 8, '王牌打捞官', 'SS', 150_000, 0],
    [4_000_000, 9, '深渊主宰', 'SSS', 300_000, 0],
    [10_000_000, 10, '深海传奇', 'SSS', 500_000, 10],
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

  it('credits appraised loot once at settlement and unlocks offers before claiming a reward', () => {
    const session = createSession(32);
    expect(isUnlocked(session.company, 'B')).toBe(false);
    depart(session);
    addItem(session.dive.bag, plain('silver'));
    addItem(session.dive.bag, { id: 'compass', antique: true, appraisal: 2 });
    session.dive.phase = 'success';
    const cash = session.company.money;
    expect(finishDive(session)?.sales).toBe(80_000);
    expect(finishDive(session)).toBeNull();
    expect(profile(session)).toMatchObject({ merit: 80_000, level: 3, highestLicense: 'B', hasUnclaimedLevelRewards: true });
    expect(isUnlocked(session.company, 'B')).toBe(true);
    expect(session.company.money).toBe(cash);
    expect(session.company.sold).toBe(0);
    expect(returnToBase(session)).toBe(true);
    expect(session.board).toHaveLength(5);
    const keys = session.company.equipment.loot.map(item => item.key);
    applyEquipmentCommand(session, { action: 'equipment-sell', keys });
    expect(session.company.money).toBe(cash + 80_000);
    expect(profile(session).merit).toBe(80_000);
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
    { merit: 25_000, level: 2, license: 'B', slots: 5, rewardCash: 10_000, rewardTickets: 2 },
    { merit: 180_000, level: 4, license: 'A', slots: 6, rewardCash: 25_000, rewardTickets: 0 },
  ])('uses the unclaimed Lv.$level license on the first board, manual refresh, and return', ({
    merit, level, license, slots, rewardCash, rewardTickets,
  }) => {
    const saved = createSession(32);
    saved.company.profile.merit = merit;
    saved.company.money = 100_000;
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
    session.company.profile.merit = 700_000;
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
    dive.safetyBox!.item = plain('silverIngot');
    addItem(dive.bag, plain('goldBar'));
    dive.containers[0].opening.done = true;
    dive.combat.monsters[0].state = 'dead';
    dive.explorationSeconds = 30;
    expect(abortDive(session)?.sales).toBe(45_000);
    expect(fee).toBeGreaterThan(0);
    expect(profile(session).merit).toBe(70_000);
    returnToBase(session);
    depart(session);
    addItem(session.dive.bag, plain('silver'));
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
    session.company.profile.merit = 80_000;
    const cash = session.company.money;
    applyProfileCommand(session, { action: 'profile-claim', level: 4 });
    expect(session.company.money).toBe(cash);
    expect(profile(session).hasUnclaimedLevelRewards).toBe(true);
    applyProfileCommand(session, { action: 'profile-claim', level: 3 });
    applyProfileCommand(session, { action: 'profile-claim', level: 3 });
    expect(session.company.money).toBe(cash + 15_000);
    expect(profile(session).hasUnclaimedLevelRewards).toBe(true);
    applyProfileCommand(session, { action: 'profile-claim', level: 2 });
    expect(profile(session)).toMatchObject({ merit: 80_000, claimedLevels: [1, 2, 3], hasUnclaimedLevelRewards: false });
    expect(session.company.money).toBe(cash + 25_000);
    expect(session.company.refreshTickets).toBe(8);
  });

  it('edits one field at a time, rejects invalid updates, and preserves valid profile data on reload', () => {
    const session = createSession(32);
    applyProfileCommand(session, { action: 'profile-update', nickname: '  阿潜  ' });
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
    addItem(session.dive.bag, plain('silverIngot'));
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
    expect(applySave(session, { ...old, sold: 180_000, dives: 8 })).not.toBeNull();
    expect(session.board).toHaveLength(6);
    expect(profile(session)).toMatchObject({
      merit: 180_000, level: 4, highestLicense: 'A', claimedLevels: [1], hasUnclaimedLevelRewards: true,
      stats: { dives: 8, successfulDives: 0, rescues: 0, openedChests: 0, rareLoot: 0, defeatedMonsters: 0, averageExplorationSeconds: 0 },
    });
    expect(profile(session).nickname.length).toBeGreaterThan(0);
    expect(profile(session).avatarId).toBe(0);
  });
});
