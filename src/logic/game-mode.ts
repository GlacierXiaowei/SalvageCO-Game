import type { Company } from './economy.ts';
import type { CorePotentialState } from './core-potential.ts';
import type { EquipmentId } from './equipment-bay.ts';
import type { UpgradeId } from '../data/config.ts';

export type GameMode = 'normal' | 'fast';

export const UNIFIED_START_MONEY = 550_000;
export const UNIFIED_START_TICKETS = 0;
export const FAST_MODE_INITIAL_MERIT = 1_355_000;

interface GameModePreset {
  readonly equipmentLevels: Record<EquipmentId, number>;
  readonly upgrades: Record<UpgradeId, number>;
  readonly potential: CorePotentialState;
  readonly merit: number;
}

const MODE_PRESETS: Record<GameMode, GameModePreset> = {
  normal: {
    equipmentLevels: { suit: 1, helmet: 1, backpack: 1, oxygen: 1 },
    upgrades: { capacity: 0, suit: 0 },
    potential: { swimmerLevel: 0, equippedActive: null, firstUpgradeDiscountUsed: false },
    merit: 0,
  },
  fast: {
    equipmentLevels: { suit: 1, helmet: 3, backpack: 5, oxygen: 1 },
    upgrades: { capacity: 3, suit: 0 },
    potential: { swimmerLevel: 3, equippedActive: 'surge', firstUpgradeDiscountUsed: false },
    merit: FAST_MODE_INITIAL_MERIT,
  },
};

/** Apply starting economy, equipment, potential, and diver profile presets for the selected game mode. */
export function applyGameModePreset<T extends Company>(company: T, mode: GameMode): T {
  const preset = MODE_PRESETS[mode];
  company.money = UNIFIED_START_MONEY;
  company.refreshTickets = UNIFIED_START_TICKETS;
  company.equipment.levels = { ...preset.equipmentLevels };
  company.upgrades = { ...preset.upgrades };
  company.potential = { ...preset.potential };
  if (company.profile) {
    company.profile.merit = preset.merit;
    company.profile.claimedLevels = [];
  }
  return company;
}
