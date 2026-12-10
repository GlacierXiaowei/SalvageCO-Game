import { describe, expect, it } from 'vitest';
import { generateContractBoard } from '../contract-board.ts';
import { canUpgradePotential, upgradeCorePotential } from '../core-potential.ts';
import { createCompany } from '../economy.ts';
import {
  applyGameModePreset,
  FAST_MODE_INITIAL_MERIT,
  UNIFIED_START_MONEY,
  UNIFIED_START_TICKETS,
} from '../game-mode.ts';
import { createSession } from '../session.ts';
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
    expect(session.company.equipment.levels).toEqual({ suit: 1, helmet: 3, backpack: 5, oxygen: 1 });
    expect(session.company.upgrades).toEqual({ capacity: 3, suit: 0 });
    expect(session.company.potential).toEqual({
      swimmerLevel: 3,
      equippedActive: 'surge',
      firstUpgradeDiscountUsed: false,
    });
    expect(session.company.profile.merit).toBe(FAST_MODE_INITIAL_MERIT);
    expect(session.company.profile.claimedLevels).toEqual([]);

    expect(canUpgradePotential(session.company.money, session.company.potential, 'swimmer')).toEqual({
      ok: true, nextLevel: 4, cost: 10_000, minRequired: 10_000,
    });
    expect(upgradeCorePotential(session.company, 'swimmer')).toEqual({
      ok: true, nextLevel: 4, cost: 10_000, minRequired: 10_000,
    });
    expect(session.company.money).toBe(540_000);
    expect(session.company.potential.firstUpgradeDiscountUsed).toBe(true);

    const draw = drawTreasure(session.company, 10, 'fast');
    expect(draw.ok).toBe(true);
  });

  it('handles a bare company without profile and sets C-tier client name', () => {
    const company = applyGameModePreset(createCompany(), 'fast');
    expect(company.money).toBe(550_000);
    expect(company.equipment.levels.backpack).toBe(5);
    const cOffer = generateContractBoard(1, 'C').find(offer => offer.tier === 'C');
    expect(cOffer?.client).toBe('海域管理集团外包部');
  });
});
