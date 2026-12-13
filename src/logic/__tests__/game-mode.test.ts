import { describe, expect, it } from 'vitest';
import { TUNING } from '../../data/config.ts';
import { generateContractBoard } from '../contract-board.ts';
import { canUpgradePotential, upgradeCorePotential } from '../core-potential.ts';
import { diverLevelProgress, diverProfileView } from '../diver-profile.ts';
import { createCompany } from '../economy.ts';
import {
  applyGameModePreset,
  FAST_MODE_INITIAL_MERIT,
  UNIFIED_START_MONEY,
  UNIFIED_START_TICKETS,
} from '../game-mode.ts';
import { applySave, toSave } from '../save.ts';
import { applyProfileCommand, applyTestAccountPreset, createSession, finishDive, launch, selectOffer } from '../session.ts';
import { drawTreasure } from '../treasure-gacha.ts';

describe('game mode presets', () => {
  it('applies normal mode preset with unified funds and Lv.1 baseline', () => {
    const session = createSession(1);
    const result = applyGameModePreset(session.company, 'normal');
    expect(result).toBe(session.company);
    expect(session.company.money).toBe(UNIFIED_START_MONEY);
    expect(session.company.refreshTickets).toBe(UNIFIED_START_TICKETS);
    expect(session.company.equipment.levels).toEqual({ suit: 1, helmet: 1, backpack: 1, oxygen: 1 });
    expect(session.company.upgrades).toEqual({ capacity: 0, suit: 0 });
    expect(session.company.potential).toEqual({
      swimmerLevel: 0,
      equippedActive: null,
      firstUpgradeDiscountUsed: false,
    });
    expect(session.company.profile.merit).toBe(0);
    expect(session.company.profile.claimedLevels).toEqual([]);
  });

  it('applies fast mode preset for immediate high-tier play and Lv.3->Lv.4 potential upgrade', () => {
    const session = createSession(2);
    applyGameModePreset(session.company, 'fast');
    expect(session.company.money).toBe(UNIFIED_START_MONEY);
    expect(session.company.refreshTickets).toBe(UNIFIED_START_TICKETS);
    expect(session.company.equipment.levels).toEqual({ suit: 1, helmet: 2, backpack: 5, oxygen: 1 });
    expect(session.company.upgrades).toEqual({ capacity: 3, suit: 0 });
    expect(session.company.potential).toEqual({
      swimmerLevel: 3,
      equippedActive: null,
      firstUpgradeDiscountUsed: false,
    });
    expect(FAST_MODE_INITIAL_MERIT).toBe(640_000);
    expect(diverLevelProgress(session.company.profile.merit)).toMatchObject({
      level: { level: 5 }, current: 310_000, target: 320_000, remaining: 10_000,
    });
    expect(session.company.profile.claimedLevels).toEqual([]);

    expect(canUpgradePotential(session.company.money, session.company.potential, 'swimmer')).toEqual({
      ok: true, nextLevel: 4, cost: 10_000, minRequired: 10_000,
    });
    expect(upgradeCorePotential(session.company, 'swimmer')).toEqual({
      ok: true, nextLevel: 4, cost: 10_000, minRequired: 10_000,
    });
    expect(session.company.money).toBe(570_000);
    expect(session.company.potential.firstUpgradeDiscountUsed).toBe(true);

    const draw = drawTreasure(session.company, 10, 'fast');
    expect(draw.ok).toBe(true);
  });

  it('handles a bare company without profile and sets C-tier client name', () => {
    const company = applyGameModePreset(createCompany(), 'fast');
    expect(company.money).toBe(580_000);
    expect(company.equipment.levels.backpack).toBe(5);
    const cOffer = generateContractBoard(1, 'C').find(offer => offer.tier === 'C');
    expect(cOffer?.client).toBe('海域管理集团外包部');
  });

  it('opens a max-level test account, plays an SSS contract and retains progress on reload', () => {
    const session = createSession(TUNING.seed);
    applyTestAccountPreset(session);
    expect(session.company.money).toBe(100_000_000);
    const profile = diverProfileView(session.company.profile, session.company.dives);
    expect(profile).toMatchObject({ merit: 7_550_000, level: 10, highestLicense: 'SSS', title: '深海传奇' });
    expect(profile.rewards.map(row => row.status)).toEqual(['claimed', ...Array(9).fill('claimable')]);
    expect(session.board.map(offer => offer.tier)).toEqual(expect.arrayContaining(['S', 'SS', 'SSS']));

    const offer = session.board[0];
    expect(offer.tier).toBe('SSS');
    expect(selectOffer(session, offer.id)).toBe(true);
    expect(launch(session, offer.id)).toBe(true);
    expect(session.company.money).toBe(100_000_000 - offer.fee);
    session.dive.phase = 'success';
    expect(finishDive(session)).not.toBeNull();
    expect(session.screen).toBe('result');

    const reloaded = createSession(TUNING.seed);
    expect(applySave(reloaded, JSON.parse(JSON.stringify(toSave(session, true))))).toMatchObject({ tutorialDone: true });
    expect(reloaded.company.money).toBe(session.company.money);
    expect(reloaded.company.profile.merit).toBe(7_550_000);
    applyProfileCommand(reloaded, { action: 'profile-claim', level: 10 });
    expect(diverProfileView(reloaded.company.profile, reloaded.company.dives).rewards[9].status).toBe('claimed');
  });
});
