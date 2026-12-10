import { CONTRACTS, TUNING, type ContractId, type UpgradeId } from '../data/config.ts';
import { createDive, syncDiveInstances, type Dive } from './dive.ts';
import { applyGameModePreset, type GameMode } from './game-mode.ts';
import { buyKit, buyUpgrade, canTake, createCompany, payFee, repay, settle, upgradeValue, type Company, type ContractProgress, type Settlement } from './economy.ts';
import { loseAll } from './inventory.ts';
import { buyEquipmentIntoCarried, DEGRADABLE_SPECS, EQUIPMENT_DURABILITY, EQUIPMENT_LEVELS, equipFromBagToCarried, equipmentLimits,
  keepOwnedRepairSlots, moveCarriedSlot, NIGHT_VISION_MAX_SECONDS, productIdOfKey, repairAllEquipment, repairCarriedItems,
  repairEquipment, REPAIR_KIT_KEY, sellEquipmentItems, sortEquipmentStock, unequipCarriedSlot, upgradeEquipment,
  ownedAfterDive, type EquipmentBay, type EquipmentId, type RepairableEquipmentId } from './equipment-bay.ts';
import { validateCarriedShellPacks } from './shell-packs.ts';
import { generateContractBoard, type ContractOffer } from './contract-board.ts';
import { claimDiverReward, createDiverProfile, highestLicense, updateDiverProfile, type DiverProfile } from './diver-profile.ts';
import { toggleEquipPotential, upgradeCorePotential, type PotentialUpgradeResult } from './core-potential.ts';
import { drawTreasure, type TreasureBatch, type TreasureDrawResult } from './treasure-gacha.ts';

/** 核心循环（GDD §三）：作业平台大厅 → 选合同下潜 → 回船结算 → 回大厅。 */
export type Screen = 'base' | 'dive' | 'result';
/** 大厅里打开的面板：公告板（合同、账本、还款）或装备台（升级、补给）。 */
export type Panel = 'board' | 'gear';
export interface Session {
  company: Company & { profile: DiverProfile }; screen: Screen; dive: Dive; settlement: Settlement | null;
  gameMode: GameMode;
  /** 每次下潜递增，容器内容每局随机、同一种子可复现。 */
  seed: number;
  panel: Panel | null;
  /** 在公告板接下、尚未出发的合同。 */
  contract: ContractId | null;
  board: ContractOffer[];
  boardSeed: number;
  selectedOfferId: string | null;
  lastTreasureBatch: TreasureBatch | null;
  diveFee: number;
  diveLocation: string | undefined;
  diveDeepestMeters: number | null;
  warehouseLoot: boolean;
  launchRepair: { spent: number; durability: EquipmentBay['durability'] } | null;
  /** 进过的舱室（src/logic/minimap.ts 的房间 id）。跨潜水保留：熟悉这艘船是玩家攒下来的东西。 */
  explored: string[];
}

export function createSession(seed: number, gameMode: GameMode = 'normal'): Session {
  // 大厅阶段也保留一局占位潜水，显示层始终有可读的场景状态；它不会被结算。
  const company = { ...createCompany(), profile: createDiverProfile() };
  if (gameMode === 'fast') applyGameModePreset(company, 'fast');
  return { company, screen: 'base', dive: createDive(seed, { contract: 'C' }), settlement: null, gameMode, seed,
    panel: null, contract: null, board: generateContractBoard(seed, highestLicense(company.profile.merit)), boardSeed: seed, selectedOfferId: null, lastTreasureBatch: null,
    diveFee: 0, diveLocation: undefined, diveDeepestMeters: null, warehouseLoot: false, launchRepair: null, explored: [] };
}

export function setSessionGameMode(session: Session, mode: GameMode): void {
  session.gameMode = mode;
  applyGameModePreset(session.company, mode);
  session.contract = null;
  session.selectedOfferId = null;
  replaceBoard(session, session.boardSeed);
}

export function replaceBoard(session: Session, seed = session.boardSeed + 1): void {
  session.boardSeed = seed;
  session.board = generateContractBoard(seed, highestLicense(session.company.profile.merit));
  if (session.selectedOfferId !== null) session.contract = null;
  session.selectedOfferId = null;
}

export function refreshBoard(session: Session): boolean {
  if (session.screen !== 'base' || session.company.refreshTickets === 0) return false;
  session.company.refreshTickets -= 1;
  replaceBoard(session);
  return true;
}

export function selectOffer(session: Session, offerId: string): boolean {
  const offer = session.board.find(candidate => candidate.id === offerId);
  if (!offer || session.screen !== 'base' || !canTake(session.company, offer.tier, offer.fee)) return false;
  session.selectedOfferId = offer.id;
  session.contract = offer.tier;
  return true;
}

export function openPanel(session: Session, panel: Panel): boolean {
  if (session.screen !== 'base') return false;
  session.panel = panel;
  return true;
}
export function closePanel(session: Session): void { session.panel = null; }

/** 在公告板接合同：只是选定，入场费到出发时才付。未解锁或付不起的接不了。 */
export function acceptContract(session: Session, contract: ContractId, progress: ContractProgress = 'legacy'): boolean {
  if (session.screen !== 'base' || !canTake(session.company, contract, undefined, progress)) return false;
  session.contract = contract;
  session.selectedOfferId = null;
  return true;
}

/** 出发：付入场费（不退），按当前装备生成本局。付不起或未解锁则原地不动。 */
export function startDive(session: Session, contract: ContractId, feeOverride?: number, warehouseLoot = false,
  progress: ContractProgress = warehouseLoot ? 'profile' : 'legacy', location?: string): boolean {
  if (session.screen !== 'base') return false;
  if (warehouseLoot && validateCarriedShellPacks(session.company.equipment.carried) !== null) return false;
  if (!payFee(session.company, contract, feeOverride, progress)) return false;
  session.diveFee = feeOverride ?? CONTRACTS[contract].fee;
  session.diveLocation = location;
  session.diveDeepestMeters = null;
  const { company } = session;
  session.warehouseLoot = warehouseLoot;
  session.launchRepair = null;
  if (company.equipment.autoRepair) {
    const durability = { ...company.equipment.durability };
    const spent = repairAllEquipment(company);
    if (spent) session.launchRepair = { spent, durability };
  }
  session.seed += 1;
  const loadout = warehouseLoot ? company.equipment.carried : undefined;
  const kits = loadout ? loadout.filter(key => key === REPAIR_KIT_KEY).length : company.kits;
  const repairItemCount = loadout ? loadout.filter(key => key !== null && productIdOfKey(key) === 'repair').length : company.kits;
  const limits = equipmentLimits(company);
  // The legacy contract entry keeps the original upgrade stats for existing callers.
  if (!warehouseLoot) {
    limits.capacityKg = upgradeValue(company, 'capacity');
    limits.maxDurability = upgradeValue(company, 'suit');
  }
  const hasNightVision = warehouseLoot ? Boolean(company.equipment.nightVision) : false;
  const nightVisionSeconds = warehouseLoot ? (company.equipment.nightVision?.seconds ?? 0) : 0;
  session.dive = createDive(session.seed, {
    contract, kits, loadout, ...limits,
    instances: warehouseLoot ? company.equipment.instances : undefined,
    hasNightVision, nightVisionSeconds, maxNightVisionSeconds: NIGHT_VISION_MAX_SECONDS,
  });
  // 带上的修复器先出库，回来时把没用完的还回去。
  company.kits = Math.max(0, company.kits - repairItemCount);
  session.settlement = null;
  session.panel = null;
  session.screen = 'dive';
  return true;
}

/** 在月池控制台下水：用公告板上接下的那份合同出发。 */
export function launch(session: Session, offerId?: string, progress: ContractProgress = 'legacy'): boolean {
  const requestedOffer = offerId ?? session.selectedOfferId;
  if (requestedOffer !== null) {
    const offer = session.board.find(candidate => candidate.id === requestedOffer);
    if (!offer || session.selectedOfferId !== offer.id) return false;
    return startDive(session, offer.tier, offer.fee, true, 'profile', offer.location);
  }
  if (!session.contract) return false;
  if (startDive(session, session.contract, undefined, false, progress)) return true;
  // 接下之后钱被花掉了：这份合同作废，回公告板重新选。
  if (!canTake(session.company, session.contract, undefined, progress)) session.contract = null;
  return false;
}

export function recordDiveDepth(session: Session, y: number): void {
  if (session.screen !== 'dive' || session.dive.phase !== 'playing' || y >= TUNING.surfaceY) return;
  session.diveDeepestMeters = Math.max(session.diveDeepestMeters ?? 0, TUNING.surfaceY - y);
}

/** 每个固定步调用：潜水一结束（撤离或紧急救援）就结算一次，且只结算一次。 */
export function finishDive(session: Session): Settlement | null {
  if (session.screen !== 'dive' || session.dive.phase === 'playing') return null;
  session.settlement = settle(session.company, session.dive, session.diveFee, session.warehouseLoot, session.diveLocation);
  if (session.diveDeepestMeters !== null) {
    const stats = session.company.profile.stats;
    stats.deepestMeters = Math.max(stats.deepestMeters ?? 0, session.diveDeepestMeters);
  }
  session.launchRepair = null;
  const bay = session.company.equipment;
  const instances = (bay.instances ??= {});
  if (session.dive.loadout) {
    if (session.dive.phase === 'success') {
      const synced = syncDiveInstances(session.dive);
      for (const key of session.dive.loadout) {
        if (key === null || !synced?.[key]) continue;
        const id = productIdOfKey(key);
        const spec = DEGRADABLE_SPECS[id];
        if (key.startsWith('fixed:') && spec && synced[key][spec.field] === spec.max) {
          delete instances[key];
        } else {
          instances[key] = { ...synced[key] };
        }
      }
      if (bay.nightVision) {
        bay.nightVision.seconds = Math.max(0, Math.min(NIGHT_VISION_MAX_SECONDS, session.dive.nightVisionSeconds));
      }
      session.company.kits += session.dive.loadout.filter(key => key !== null && productIdOfKey(key) === 'repair').length;
      bay.owned = ownedAfterDive(bay, session.dive.loadout);
      bay.carried = [...session.dive.loadout];
    } else {
      if (bay.nightVision) {
        delete instances[bay.nightVision.key];
        bay.nightVision = null;
      }
      const nextCarried = session.dive.loadout.map(key => {
        if (key !== null && key.startsWith('inst:')) {
          delete instances[key];
          return null;
        }
        return key;
      });
      session.company.kits += nextCarried.filter(key => key === REPAIR_KIT_KEY).length;
      bay.owned = ownedAfterDive(bay, nextCarried);
      bay.carried = nextCarried;
    }
  } else {
    // 道具栏不属于战利品背包，紧急救援也不丢（GDD §7.3）。
    session.company.kits += session.dive.combat.kits;
    bay.carried = keepOwnedRepairSlots(bay.carried, session.company.kits);
    if (session.dive.phase === 'failure' && bay.nightVision) {
      delete instances[bay.nightVision.key];
      bay.nightVision = null;
    }
  }
  session.dive.combat.kits = 0;
  session.screen = 'result';
  return session.settlement;
}

/** 水下直接放弃：清空普通背包，安全箱随紧急救援结算。 */
export function abortDive(session: Session): Settlement | null {
  if (session.screen !== 'dive' || session.dive.phase !== 'playing') return null;
  loseAll(session.dive.bag);
  session.dive.phase = 'failure';
  session.dive.failure = 'oxygen';
  session.dive.target = null;
  session.dive.notice = null;
  return finishDive(session);
}

/** The scene loader failed before the simulation could begin. Undo the launch transaction. */
export function cancelFailedLaunch(session: Session): boolean {
  if (session.screen !== 'dive') return false;
  session.company.money += session.diveFee;
  if (session.launchRepair) {
    session.company.money += session.launchRepair.spent;
    session.company.equipment.durability = session.launchRepair.durability;
    session.launchRepair = null;
  }
  session.company.dives -= 1;
  session.company.kits += session.dive.loadout
    ? session.dive.loadout.filter(key => key !== null && productIdOfKey(key) === 'repair').length
    : session.dive.combat.kits;
  session.dive.combat.kits = 0;
  session.screen = 'base';
  return true;
}

export function returnToBase(session: Session, progress: ContractProgress = 'profile'): boolean {
  if (session.screen !== 'result') return false;
  session.screen = 'base';
  replaceBoard(session);
  // 付不起下一趟的合同不保留。
  if (session.contract && !canTake(session.company, session.contract, undefined, progress)) session.contract = null;
  return true;
}

/** 以下操作只能在大厅进行。 */
export function repayLoan(session: Session, amount: number): number {
  return session.screen === 'base' ? repay(session.company, amount) : 0;
}
export function purchaseUpgrade(session: Session, id: UpgradeId): boolean {
  return session.screen === 'base' && buyUpgrade(session.company, id);
}
export function purchaseKit(session: Session): boolean {
  if (session.screen !== 'base' || !buyKit(session.company)) return false;
  equipFromBagToCarried(session.company, REPAIR_KIT_KEY);
  return true;
}

export function applyProfileCommand(session: Session, message: Record<string, unknown>): void {
  if (session.screen !== 'base') return;
  if (message.action === 'profile-update') updateDiverProfile(session.company.profile, message);
  else if (message.action === 'profile-claim') claimDiverReward(session.company, message.level);
}

export function applyTreasureCommand(session: Session, message: Record<string, unknown>): TreasureDrawResult | null {
  const { action, count } = message;
  if (session.screen !== 'base' || action !== 'treasure-draw' || (count !== 1 && count !== 10)) return null;
  const result = drawTreasure(session.company, count, session.gameMode);
  if (result.ok) session.lastTreasureBatch = result.batch;
  return result;
}

export function applyPotentialCommand(session: Session, message: Record<string, unknown>): PotentialUpgradeResult | null {
  const { action, id } = message;
  if (session.screen !== 'base' || id !== 'swimmer') return null;
  if (action === 'potential-upgrade') {
    if (message.fromLevel !== undefined && message.fromLevel !== session.company.potential.swimmerLevel) return null;
    return upgradeCorePotential(session.company, id);
  }
  if (action === 'potential-equip') toggleEquipPotential(session.company.potential, id);
  return null;
}

/** 整顿装备只接受基地阶段的 UI 命令。 */
export function applyEquipmentCommand(session: Session, message: Record<string, unknown>): void {
  if (session.screen !== 'base') return;
  const c = session.company;
  const { action, id, pending, key, keys, fromIndex, toIndex, slotIndex, enabled } = message;
  switch (action) {
    case 'equipment-upgrade':
      if (typeof id === 'string' && Object.hasOwn(EQUIPMENT_LEVELS, id)) upgradeEquipment(c, id as EquipmentId);
      break;
    case 'equipment-repair':
      if (id === undefined) repairAllEquipment(c);
      else if (typeof id === 'string' && Object.hasOwn(EQUIPMENT_DURABILITY, id)) repairEquipment(c, id as RepairableEquipmentId);
      break;
    case 'equipment-repair-carried':
      repairCarriedItems(c);
      break;
    case 'equipment-auto-repair':
      if (typeof enabled === 'boolean') c.equipment.autoRepair = enabled;
      break;
    case 'equipment-buy':
      if (Array.isArray(pending) && pending.every(id => id === null || typeof id === 'string')) buyEquipmentIntoCarried(c, pending);
      break;
    case 'equipment-equip':
      if (typeof key === 'string') equipFromBagToCarried(c, key);
      break;
    case 'equipment-unequip':
      if (typeof slotIndex === 'number') unequipCarriedSlot(c, slotIndex);
      break;
    case 'equipment-move':
      if (typeof fromIndex === 'number' && typeof toIndex === 'number') moveCarriedSlot(c, fromIndex, toIndex);
      break;
    case 'equipment-sell':
      if (Array.isArray(keys) && keys.every(key => typeof key === 'string')) sellEquipmentItems(c, keys);
      break;
    case 'equipment-sort':
      sortEquipmentStock(c);
      break;
  }
}
