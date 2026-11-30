import { COMBAT, UPGRADES, type UpgradeId } from '../data/config.ts';
import { ROOM_IDS } from './minimap.ts';
import { INITIAL_REFRESH_TICKETS } from './economy.ts';
import { parseDiverProfile, type DiverProfile } from './diver-profile.ts';
import { equipmentLevel, keepOwnedRepairSlots, parseEquipmentBay, type EquipmentBay } from './equipment-bay.ts';
import { replaceBoard, type Session } from './session.ts';

// 存档：只存跨局保留的东西——公司账本、地图上去过的舱室、引导是否做完。
// 一局潜水不存，中途退出等于放弃这一趟（入场费已付，不退）；已接但没出发的合同也不存。
// 读写由界面侧通过造化 SDK storage 完成（引擎侧可能在 Worker 里，碰不到 DOM）；这里只负责取出和校验。
export const SAVE_KEY = 'deep-salvage/save';
export const SAVE_VERSION = 1;
export interface SaveData {
  version: number;
  money: number; loan: number; sold: number; dives: number;
  upgrades: Record<UpgradeId, number>; kits: number;
  equipment: EquipmentBay;
  profile: DiverProfile;
  seed: number; boardSeed: number; refreshTickets: number; tutorialDone: boolean;
  /** 去过的舱室 id。早期存档没有这一项，读回来按空处理。 */
  explored: string[];
}

export function toSave(session: Session, tutorialDone: boolean): SaveData {
  const { company } = session;
  // 带下水的修复器还没用完的也算库存：中途退出不该丢道具（GDD §7.3）。
  const carried = session.screen === 'dive' ? session.dive.combat.kits : 0;
  const kits = company.kits + carried;
  const bay = company.equipment;
  const loadout = session.screen === 'dive' ? session.dive.loadout : null;
  return { version: SAVE_VERSION, money: company.money, loan: company.loan, sold: company.sold, dives: company.dives,
    upgrades: { ...company.upgrades }, kits, seed: session.seed, boardSeed: session.boardSeed,
    equipment: { ...bay, levels: { ...bay.levels, suit: equipmentLevel(company, 'suit'), backpack: equipmentLevel(company, 'backpack') },
      durability: { ...bay.durability }, owned: { ...bay.owned },
      carried: loadout ? [...loadout] : keepOwnedRepairSlots(bay.carried, kits), loot: bay.loot.map(item => ({ ...item })) },
    profile: { ...company.profile, claimedLevels: [...company.profile.claimedLevels], stats: { ...company.profile.stats } },
    refreshTickets: company.refreshTickets, tutorialDone,
    explored: [...session.explored] };
}

const whole = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

/** 校验外部读回来的数据；任何一项不对就整份不要，按新档开始。 */
export function parseSave(raw: unknown): SaveData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = raw as Partial<SaveData>;
  if (data.version !== SAVE_VERSION || typeof data.tutorialDone !== 'boolean') return null;
  if (![data.money, data.loan, data.sold, data.dives, data.seed].every(v => whole(v))) return null;
  if (!whole(data.kits, COMBAT.repairKit.carryMax)) return null;
  const refreshTickets = data.refreshTickets === undefined ? INITIAL_REFRESH_TICKETS : data.refreshTickets;
  const boardSeed = data.boardSeed === undefined ? data.seed : data.boardSeed;
  if (!whole(refreshTickets) || !whole(boardSeed)) return null;
  const upgrades = data.upgrades as Record<string, unknown> | undefined;
  if (typeof upgrades !== 'object' || upgrades === null) return null;
  const ids = Object.keys(UPGRADES) as UpgradeId[];
  if (!ids.every(id => whole(upgrades[id], UPGRADES[id].levels.length - 1))) return null;
  const legacy = Object.fromEntries(ids.map(id => [id, upgrades[id]])) as Record<UpgradeId, number>;
  const equipment = parseEquipmentBay(data.equipment, data.kits, legacy);
  if (!equipment) return null;
  // Before profiles, the only records of recovered value were sales and unsold warehouse loot.
  const legacyMerit = data.profile === undefined ? equipment.loot.reduce((sum, item) => sum + item.value, data.sold!) : 0;
  const profile = parseDiverProfile(data.profile, legacyMerit);
  if (!profile) return null;
  const explored: unknown = data.explored ?? [];
  if (!Array.isArray(explored) || !explored.every(id => typeof id === 'string')) return null;
  return { version: SAVE_VERSION, money: data.money!, loan: data.loan!, sold: data.sold!, dives: data.dives!,
    upgrades: legacy,
    kits: data.kits!, seed: data.seed!, boardSeed, refreshTickets, tutorialDone: data.tutorialDone, equipment, profile,
    // 船的布局改过以后，旧存档里已经不存在的舱室直接丢掉，不影响其余数据。
    explored: [...new Set(explored as string[])].filter(id => ROOM_IDS.has(id)) };
}

/** 只在大厅里套用存档；返回套用的数据，数据不合格或不在大厅时返回 null 且不改任何状态。 */
export function applySave(session: Session, raw: unknown): SaveData | null {
  const data = parseSave(raw);
  if (!data || session.screen !== 'base') return null;
  Object.assign(session.company, { money: data.money, loan: data.loan, sold: data.sold, dives: data.dives,
    upgrades: { ...data.upgrades }, kits: data.kits, refreshTickets: data.refreshTickets, equipment: data.equipment, profile: data.profile });
  session.seed = Math.max(session.seed, data.seed);
  replaceBoard(session, data.boardSeed);
  session.explored = [...data.explored];
  return data;
}
