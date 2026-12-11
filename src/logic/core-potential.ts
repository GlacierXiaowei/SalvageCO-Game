import { ARSENAL } from '../data/combat-arsenal.ts';
import type { Company } from './economy.ts';

export type CorePotentialId = 'swimmer';
export type CoreActiveSkillId = 'surge';

export interface CorePotentialLevelSpec {
  readonly level: number;
  readonly cost: number;
  readonly reserveFloor: number;
  readonly speedBonus: number;
  readonly staminaBonus: number;
  readonly recoveryReduction: number;
  readonly cooldownSeconds: number | null;
}

export interface CorePotentialState {
  swimmerLevel: number;
  equippedActive: CoreActiveSkillId | null;
  firstUpgradeDiscountUsed?: boolean;
}

export const RESERVE_FLOOR = 300_000;
export const FIRST_POTENTIAL_UPGRADE_COST = 10_000;
export const CORE_POTENTIAL_LEVELS: Record<CorePotentialId, readonly CorePotentialLevelSpec[]> = {
  swimmer: [
    { level: 0, cost: 0, reserveFloor: 0, speedBonus: 0, staminaBonus: 0, recoveryReduction: 0, cooldownSeconds: null },
    { level: 1, cost: 10_000, reserveFloor: 0, speedBonus: .10, staminaBonus: .20, recoveryReduction: 0, cooldownSeconds: 30 },
    { level: 2, cost: 250_000, reserveFloor: RESERVE_FLOOR, speedBonus: .15, staminaBonus: .40, recoveryReduction: .10, cooldownSeconds: 25 },
    { level: 3, cost: 1_250_000, reserveFloor: RESERVE_FLOOR, speedBonus: .20, staminaBonus: .60, recoveryReduction: .20, cooldownSeconds: 20 },
    { level: 4, cost: 6_250_000, reserveFloor: RESERVE_FLOOR, speedBonus: .25, staminaBonus: .80, recoveryReduction: .30, cooldownSeconds: 15 },
    { level: 5, cost: 31_250_000, reserveFloor: RESERVE_FLOOR, speedBonus: .25, staminaBonus: 1, recoveryReduction: .40, cooldownSeconds: ARSENAL.dash.recharge },
  ],
};
export const SURGE_SPEC = { key: 'E', maxCharges: ARSENAL.dash.max } as const;

export type PotentialUpgradeResult =
  | { ok: true; nextLevel: number; cost: number; minRequired: number }
  | { ok: false; reason: 'max-level' | 'insufficient-funds' | 'reserve-floor'; cost: number; minRequired: number };
export type PotentialUpgradeRejection = Extract<PotentialUpgradeResult, { ok: false }>;

export function createCorePotentialState(): CorePotentialState {
  return { swimmerLevel: 0, equippedActive: null, firstUpgradeDiscountUsed: false };
}

export function potentialUpgradeTerms(state: CorePotentialState, id: CorePotentialId): {
  next: CorePotentialLevelSpec;
  cost: number;
  reserveFloor: number;
  discounted: boolean;
} | null {
  const next = CORE_POTENTIAL_LEVELS[id][state.swimmerLevel + 1];
  if (!next) return null;
  const discounted = !state.firstUpgradeDiscountUsed;
  return {
    next,
    cost: discounted ? FIRST_POTENTIAL_UPGRADE_COST : next.cost,
    reserveFloor: discounted ? 0 : next.reserveFloor,
    discounted,
  };
}

export function canUpgradePotential(money: number, state: CorePotentialState, id: CorePotentialId): PotentialUpgradeResult {
  const terms = potentialUpgradeTerms(state, id);
  if (!terms) return { ok: false, reason: 'max-level', cost: 0, minRequired: 0 };
  const { next, cost, reserveFloor } = terms;
  const minRequired = cost + reserveFloor;
  if (money < cost) return { ok: false, reason: 'insufficient-funds', cost, minRequired };
  if (money < minRequired) return { ok: false, reason: 'reserve-floor', cost, minRequired };
  return { ok: true, nextLevel: next.level, cost, minRequired };
}

export function upgradeCorePotential(company: Pick<Company, 'money' | 'potential'>, id: CorePotentialId): PotentialUpgradeResult {
  const result = canUpgradePotential(company.money, company.potential, id);
  if (result.ok) {
    company.money -= result.cost;
    company.potential.swimmerLevel = result.nextLevel;
    company.potential.firstUpgradeDiscountUsed = true;
  }
  return result;
}

const ACTIVE_SKILLS: Record<CorePotentialId, CoreActiveSkillId> = { swimmer: 'surge' };

export function toggleEquipPotential(state: CorePotentialState, id: CorePotentialId): boolean {
  if (state.swimmerLevel === 0) return false;
  const skill = ACTIVE_SKILLS[id];
  state.equippedActive = state.equippedActive === skill ? null : skill;
  return true;
}

export function potentialModifiers(state: CorePotentialState) {
  const spec = CORE_POTENTIAL_LEVELS.swimmer[state.swimmerLevel];
  return {
    swimSpeedMultiplier: 1 + spec.speedBonus,
    staminaDurationMultiplier: 1 + spec.staminaBonus,
    staminaRecoveryMultiplier: 1 - spec.recoveryReduction,
    activeSkill: state.equippedActive,
  };
}

export function parseCorePotentialState(raw: unknown): CorePotentialState | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { swimmerLevel, equippedActive, firstUpgradeDiscountUsed } = raw as Partial<CorePotentialState>;
  if (typeof swimmerLevel !== 'number' || !Number.isInteger(swimmerLevel)
    || swimmerLevel < 0 || swimmerLevel >= CORE_POTENTIAL_LEVELS.swimmer.length) return null;
  if (equippedActive !== null && (equippedActive !== 'surge' || swimmerLevel === 0)) return null;
  if (firstUpgradeDiscountUsed !== undefined && typeof firstUpgradeDiscountUsed !== 'boolean') return null;
  return {
    swimmerLevel,
    equippedActive,
    firstUpgradeDiscountUsed: firstUpgradeDiscountUsed ?? (swimmerLevel > 0),
  };
}
