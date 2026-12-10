import { describe, expect, it } from 'vitest';
import { canUpgradePotential, createCorePotentialState, parseCorePotentialState, potentialModifiers, toggleEquipPotential, upgradeCorePotential } from '../core-potential.ts';
import { publicSession } from '../projection.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { applyPotentialCommand, createSession } from '../session.ts';

describe('core potential', () => {
  it('unlocks at exactly ¥ 10,000 without equipping the skill', () => {
    const { company } = createSession(1);
    company.money = 10_000;
    expect(canUpgradePotential(9_999, company.potential, 'swimmer')).toEqual({
      ok: false, reason: 'insufficient-funds', cost: 10_000, minRequired: 10_000,
    });
    expect(upgradeCorePotential(company, 'swimmer')).toEqual({ ok: true, nextLevel: 1, cost: 10_000, minRequired: 10_000 });
    expect(company.money).toBe(0);
    expect(company.potential).toEqual({ swimmerLevel: 1, equippedActive: null, firstUpgradeDiscountUsed: true });
  });

  it('applies first-upgrade ¥ 10,000 discount and reserve waiver at any level, then restores normal pricing', () => {
    const { company } = createSession(1);
    company.potential = { swimmerLevel: 3, equippedActive: 'surge', firstUpgradeDiscountUsed: false };
    company.money = 10_000;
    expect(canUpgradePotential(9_999, company.potential, 'swimmer')).toEqual({
      ok: false, reason: 'insufficient-funds', cost: 10_000, minRequired: 10_000,
    });
    expect(upgradeCorePotential(company, 'swimmer')).toEqual({
      ok: true, nextLevel: 4, cost: 10_000, minRequired: 10_000,
    });
    expect(company.money).toBe(0);
    expect(company.potential).toEqual({ swimmerLevel: 4, equippedActive: 'surge', firstUpgradeDiscountUsed: true });
    expect(canUpgradePotential(31_549_999, company.potential, 'swimmer')).toEqual({
      ok: false, reason: 'reserve-floor', cost: 31_250_000, minRequired: 31_550_000,
    });
  });

  it('reserves exactly ¥ 300,000 after upgrades after Lv.1', () => {
    const { company } = createSession(1);
    company.potential = { swimmerLevel: 1, equippedActive: null, firstUpgradeDiscountUsed: true };
    company.money = 549_999;
    expect(canUpgradePotential(249_999, company.potential, 'swimmer')).toMatchObject({ reason: 'insufficient-funds' });
    expect(upgradeCorePotential(company, 'swimmer')).toEqual({
      ok: false, reason: 'reserve-floor', cost: 250_000, minRequired: 550_000,
    });
    expect(company.money).toBe(549_999);
    expect(company.potential.swimmerLevel).toBe(1);
    company.money += 1;
    expect(upgradeCorePotential(company, 'swimmer')).toMatchObject({ ok: true, nextLevel: 2 });
    expect(company.money).toBe(300_000);
  });

  it('blocks upgrades at Lv.5 and only equips after unlocking', () => {
    const { company } = createSession(1);
    expect(toggleEquipPotential(company.potential, 'swimmer')).toBe(false);
    company.potential.swimmerLevel = 5;
    expect(upgradeCorePotential(company, 'swimmer')).toMatchObject({ ok: false, reason: 'max-level' });
    expect(toggleEquipPotential(company.potential, 'swimmer')).toBe(true);
    expect(company.potential.equippedActive).toBe('surge');
    expect(toggleEquipPotential(company.potential, 'swimmer')).toBe(true);
    expect(company.potential.equippedActive).toBeNull();
  });

  it.each([
    [0, 1, 1, 1], [1, 1.1, 1.2, 1], [2, 1.15, 1.4, .9],
    [3, 1.2, 1.6, .8], [4, 1.25, 1.8, .7], [5, 1.25, 2, .6],
  ])('exposes exact multiplier values at Lv.%i', (swimmerLevel, swimSpeedMultiplier, staminaDurationMultiplier, staminaRecoveryMultiplier) => {
    const activeSkill = swimmerLevel === 0 ? null : 'surge';
    expect(potentialModifiers({ swimmerLevel, equippedActive: activeSkill })).toEqual({
      swimSpeedMultiplier, staminaDurationMultiplier, staminaRecoveryMultiplier, activeSkill,
    });
  });

  it('migrates V1 and round-trips current potential without aliasing the live state', () => {
    const session = createSession(1);
    const { potential: _potential, ...old } = toSave(session, false);
    expect(old.version).toBe(1);
    expect(parseSave(old)?.potential).toEqual(createCorePotentialState());
    session.company.potential = { swimmerLevel: 2, equippedActive: 'surge' };
    const save = toSave(session, true);
    session.company.potential.equippedActive = null;
    expect(applySave(session, save)?.potential).toEqual({
      swimmerLevel: 2, equippedActive: 'surge', firstUpgradeDiscountUsed: true,
    });
    const projection = publicSession(session);
    expect(projection.potential).toEqual({ swimmerLevel: 2, equippedActive: 'surge', firstUpgradeDiscountUsed: true });
    expect(projection.potential).not.toBe(session.company.potential);
    expect(parseCorePotentialState({ swimmerLevel: 0, equippedActive: null })).toEqual({
      swimmerLevel: 0, equippedActive: null, firstUpgradeDiscountUsed: false,
    });
    expect(parseCorePotentialState({ swimmerLevel: 3, equippedActive: 'surge', firstUpgradeDiscountUsed: false })).toEqual({
      swimmerLevel: 3, equippedActive: 'surge', firstUpgradeDiscountUsed: false,
    });
  });

  it.each([null, [], { swimmerLevel: '1', equippedActive: null }, { swimmerLevel: 1.5, equippedActive: null },
    { swimmerLevel: 6, equippedActive: null }, { swimmerLevel: 0, equippedActive: 'surge' },
    { swimmerLevel: 1, equippedActive: 'unknown' }, { swimmerLevel: 1 },
    { swimmerLevel: 1, equippedActive: null, firstUpgradeDiscountUsed: 'yes' }])('rejects malformed saved potential %j', raw => {
    expect(parseCorePotentialState(raw)).toBeNull();
    expect(parseSave({ ...toSave(createSession(1), true), potential: raw })).toBeNull();
  });

  it('does not apply a repeated upgrade at an outdated price', () => {
    const session = createSession(1);
    session.company.money = 560_000;
    const command = { action: 'potential-upgrade', id: 'swimmer', fromLevel: 0 };
    expect(applyPotentialCommand(session, command)).toMatchObject({ ok: true, nextLevel: 1 });
    expect(applyPotentialCommand(session, command)).toBeNull();
    expect(session.company.money).toBe(550_000);
    expect(session.company.potential.swimmerLevel).toBe(1);
  });

  it('validates ids and runs UI commands only at base', () => {
    const session = createSession(1);
    session.company.money = 10_000;
    applyPotentialCommand(session, { action: 'potential-upgrade', id: 'locked' });
    session.screen = 'dive';
    applyPotentialCommand(session, { action: 'potential-upgrade', id: 'swimmer' });
    expect(session.company.money).toBe(10_000);
    session.screen = 'base';
    applyPotentialCommand(session, { action: 'potential-upgrade', id: 'swimmer' });
    applyPotentialCommand(session, { action: 'potential-equip', id: 'swimmer' });
    expect(session.company.potential).toEqual({
      swimmerLevel: 1, equippedActive: 'surge', firstUpgradeDiscountUsed: true,
    });
  });
});
