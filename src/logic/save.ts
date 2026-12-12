import { COMBAT, UPGRADES, type ItemId, type UpgradeId } from '../data/config.ts';
import { createCorePotentialState, parseCorePotentialState, type CorePotentialState } from './core-potential.ts';
import { INITIAL_REFRESH_TICKETS } from './economy.ts';
import { copyDiverProfile, parseDiverProfile, type DiverProfile } from './diver-profile.ts';
import { syncDiveInstances } from './dive.ts';
import { equipmentLevel, inventoryAfterDive, isStockRepairSlot, keepOwnedRepairSlots, parseEquipmentBay, removeConsumedRepairInstances, type EquipmentBay } from './equipment-bay.ts';
import { replaceBoard, type Session } from './session.ts';
import { createTreasureState, TREASURE_PITY_CAPS, TREASURE_SKINS, type TreasureState } from './treasure-gacha.ts';

// 存档：只存跨局保留的东西——公司账本、引导是否做完。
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
  treasure?: TreasureState;
  potential?: CorePotentialState;
  seed: number; boardSeed: number; refreshTickets: number;
  tutorialDone?: boolean;
  skipTutorial?: boolean;
  contractGuideSeen?: boolean;
  gameMode?: 'normal' | 'fast';
  tutorial?: { completed: boolean; phase?: 'lobby_prep' | 'lobby_outro' };
}

export function toSave(session: Session, tutorialDone = session.tutorialDone) {
  const { company } = session;
  const bay = company.equipment;
  const liveDive = session.screen === 'dive' && !session.dive.tutorialMode ? session.dive : null;
  const loadout = liveDive?.loadout;
  const carriedKits = liveDive && session.warehouseLoot
    ? (loadout ? loadout.filter(isStockRepairSlot).length : liveDive.combat.kits)
    : 0;
  const inventory = loadout ? inventoryAfterDive(bay, loadout) : { owned: { ...bay.owned }, legacyFixed: [...bay.legacyFixed] };
  const instances = Object.fromEntries(Object.entries(bay.instances ?? {}).map(([k, v]) => [k, { ...v }]));
  const consumed = loadout ? removeConsumedRepairInstances(bay.carried, loadout, instances) : 0;
  const kits = company.kits + carriedKits - (session.warehouseLoot ? 0 : consumed);
  if (liveDive) Object.assign(instances, syncDiveInstances(liveDive));
  const nightVision = bay.nightVision
    ? { ...bay.nightVision, seconds: liveDive?.hasNightVision ? liveDive.nightVisionSeconds : bay.nightVision.seconds }
    : null;
  return { version: SAVE_VERSION, money: company.money, loan: company.loan, sold: company.sold, dives: company.dives,
    upgrades: { ...company.upgrades }, kits, seed: session.seed, boardSeed: session.boardSeed,
    equipment: { ...bay, levels: { ...bay.levels, suit: equipmentLevel(company, 'suit'), backpack: equipmentLevel(company, 'backpack') },
      durability: { ...bay.durability }, ...inventory,
      carried: loadout ? [...loadout] : keepOwnedRepairSlots(bay.carried, kits), loot: bay.loot.map(item => ({ ...item })),
      instances, nextInstanceId: bay.nextInstanceId ?? 1, nightVision },
    profile: copyDiverProfile(company.profile),
    potential: { ...company.potential },
    treasure: { ...company.treasure, ownedSkins: [...company.treasure.ownedSkins] },
    refreshTickets: company.refreshTickets, tutorialDone, skipTutorial: session.skipTutorial,
    contractGuideSeen: session.contractGuideSeen,
    ...(!tutorialDone && session.tutorialPhase !== 'done' ? {
      tutorial: { completed: false, phase: session.tutorialPhase === 'underwater' ? 'lobby_prep' : session.tutorialPhase },
    } : {}),
    ...(session.gameMode !== 'normal' ? { gameMode: session.gameMode } : {}) } satisfies SaveData;
}

const whole = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

const LEGACY_LOOT_IDS = new Map<string, ItemId>([
  ['valve', 'knife'], ['copperCoil', 'drone'], ['helm', 'drone'], ['silver', 'telescope'], ['silverIngot', 'casket'],
  ['vase', 'porcelain'], ['candlestick', 'candelabrum'], ['compass', 'amber'], ['goldBar', 'clipper'],
  ['coins', 'seal'], ['necklace', 'pearl'], ['bell', 'dumbbell'],
]);
const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw);

function migrateLootItem(raw: unknown): unknown {
  if (!isRecord(raw) || typeof raw.id !== 'string') return raw;
  const id = LEGACY_LOOT_IDS.get(raw.id);
  return id === undefined ? raw : { ...raw, id };
}

const RETIRED_EQUIPMENT_IDS = new Set([
  'divingKnife', 'shockSpear', 'anchorHook', 'strongOxygen', 'sonarBeacon', 'flare', 'sealant', 'grapple',
  'buoy', 'searchlight', 'spareTank', 'pulseBeacon', 'glowsticks', 'welder', 'netBag', 'stunGun',
]);

function migrateEquipmentSave(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  return {
    ...raw,
    owned: isRecord(raw.owned)
      ? Object.fromEntries(Object.entries(raw.owned).filter(([id]) => !RETIRED_EQUIPMENT_IDS.has(id)))
      : raw.owned,
    carried: Array.isArray(raw.carried) ? raw.carried.map(key =>
      typeof key === 'string' && key.startsWith('product:') && RETIRED_EQUIPMENT_IDS.has(key.slice('product:'.length))
        ? null : key) : raw.carried,
    loot: Array.isArray(raw.loot) ? raw.loot.map(migrateLootItem) : raw.loot,
  };
}

function migrateLootProfile(raw: unknown): unknown {
  if (!isRecord(raw) || !isRecord(raw.stats)) return raw;
  const { stats } = raw;
  const history = Array.isArray(stats.history) ? stats.history.map(row =>
    isRecord(row) && Array.isArray(row.items) ? { ...row, items: row.items.map(item =>
      migrateLootItem(isRecord(item) && item.antique === undefined ? { ...item, antique: false } : item)) } : row) : stats.history;
  return { ...raw, stats: { ...stats, bestItem: migrateLootItem(stats.bestItem), history } };
}

function parseTreasure(raw: unknown): TreasureState | null {
  if (raw === undefined) return createTreasureState();
  if (typeof raw !== 'object' || raw === null) return null;
  const { pityBlueSkin, pityPurpleSkin, pityGold, pityTicket, ownedSkins, totalDraws, drawSeed } = raw as Partial<TreasureState>;
  const purpleLimit = pityGold === undefined ? 60 : TREASURE_PITY_CAPS.pityPurpleSkin;
  if (!whole(pityBlueSkin, TREASURE_PITY_CAPS.pityBlueSkin) || !whole(pityPurpleSkin, purpleLimit)
    || (pityGold !== undefined && !whole(pityGold, TREASURE_PITY_CAPS.pityGold))
    || !whole(pityTicket, TREASURE_PITY_CAPS.pityTicket) || !whole(totalDraws) || !whole(drawSeed, 0xffff_ffff)) return null;
  if (!Array.isArray(ownedSkins) || new Set(ownedSkins).size !== ownedSkins.length
    || ![...ownedSkins].every(id => TREASURE_SKINS.some(skin => skin.id === id))) return null;
  return {
    pityBlueSkin, pityPurpleSkin: Math.min(pityPurpleSkin, TREASURE_PITY_CAPS.pityPurpleSkin),
    pityGold: pityGold ?? 0, pityTicket, ownedSkins: [...ownedSkins].sort(), totalDraws, drawSeed,
  };
}

/** 校验外部读回来的数据；任何一项不对就整份不要，按新档开始。 */
export function parseSave(raw: unknown): (SaveData & { treasure: TreasureState; potential: CorePotentialState; tutorialDone: boolean; contractGuideSeen: boolean }) | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = raw as Partial<SaveData>;
  if (data.version !== SAVE_VERSION) return null;
  if (data.tutorialDone !== undefined && typeof data.tutorialDone !== 'boolean') return null;
  if (data.skipTutorial !== undefined && typeof data.skipTutorial !== 'boolean') return null;
  if (data.contractGuideSeen !== undefined && typeof data.contractGuideSeen !== 'boolean') return null;
  if (data.gameMode !== undefined && data.gameMode !== 'normal' && data.gameMode !== 'fast') return null;
  if (data.tutorial !== undefined && (!isRecord(data.tutorial) || typeof data.tutorial.completed !== 'boolean')) return null;
  const tutorialPhase = data.tutorial?.phase;
  if (tutorialPhase !== undefined && tutorialPhase !== 'lobby_prep' && tutorialPhase !== 'lobby_outro') return null;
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
  const equipment = parseEquipmentBay(migrateEquipmentSave(data.equipment), data.kits, legacy);
  if (!equipment) return null;
  // Before profiles, the only records of recovered value were sales and unsold warehouse loot.
  const legacyMerit = data.profile === undefined ? equipment.loot.reduce((sum, item) => sum + item.value, data.sold!) : 0;
  const profile = parseDiverProfile(migrateLootProfile(data.profile), legacyMerit);
  if (!profile) return null;
  const treasure = parseTreasure(data.treasure);
  if (!treasure) return null;
  const potential = data.potential === undefined ? createCorePotentialState() : parseCorePotentialState(data.potential);
  if (!potential) return null;
  return { version: SAVE_VERSION, money: data.money!, loan: data.loan!, sold: data.sold!, dives: data.dives!,
    upgrades: legacy,
    kits: data.kits!, seed: data.seed!, boardSeed, refreshTickets,
    tutorialDone: data.tutorialDone ?? data.tutorial?.completed ?? false, skipTutorial: data.skipTutorial ?? false,
    contractGuideSeen: data.contractGuideSeen ?? false,
    ...(data.gameMode ? { gameMode: data.gameMode } : {}),
    ...(data.tutorial ? { tutorial: { ...data.tutorial } } : {}),
    equipment, profile, treasure, potential };
}

/** 只在大厅里套用存档；返回套用的数据，数据不合格或不在大厅时返回 null 且不改任何状态。 */
export function applySave(session: Session, raw: unknown): SaveData | null {
  const data = parseSave(raw);
  if (!data || session.screen !== 'base') return null;
  Object.assign(session.company, { money: data.money, loan: data.loan, sold: data.sold, dives: data.dives,
    upgrades: { ...data.upgrades }, kits: data.kits, refreshTickets: data.refreshTickets, equipment: data.equipment,
    profile: data.profile, treasure: data.treasure, potential: data.potential });
  session.lastTreasureBatch = null;
  session.gameMode = data.gameMode ?? 'normal';
  session.skipTutorial = data.skipTutorial ?? false;
  session.contractGuideSeen = data.contractGuideSeen ?? false;
  session.tutorialDone = data.tutorial?.completed ?? data.tutorialDone ?? false;
  session.tutorialPhase = !session.tutorialDone && !session.skipTutorial ? data.tutorial?.phase ?? 'done' : 'done';
  session.seed = Math.max(session.seed, data.seed);
  replaceBoard(session, data.boardSeed);
  return data;
}
