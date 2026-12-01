import { COMBAT, CONTRACTS, CONTRACT_ORDER, ECONOMY, UPGRADES, type ContractId, type ItemId, type UpgradeId } from '../data/config.ts';
import { ZH } from '../data/zh.ts';
import type { Dive } from './dive.ts';
import { contractMerit, recordDiverSettlement, type DiverProfile } from './diver-profile.ts';
import { faceValue, trueValue } from './loot.ts';
import { createEquipmentBay, warehouseEquipmentLoot, wearEquipment, type EquipmentBay } from './equipment-bay.ts';
import { createTreasureState, type TreasureState } from './treasure-gacha.ts';
import { createCorePotentialState, type CorePotentialState } from './core-potential.ts';

/** 公司账本：跨局保留。没有结局，也没有失败结局（GDD §4.7）。 */
export interface Company {
  money: number; loan: number; sold: number; dives: number;
  /** 各升级项当前档位（UPGRADES[id].levels 的下标）。 */
  upgrades: Record<UpgradeId, number>;
  /** 库存的便携修复器；出发时带上，没用完的带回来。 */
  kits: number;
  refreshTickets: number;
  equipment: EquipmentBay;
  treasure: TreasureState;
  potential: CorePotentialState;
  profile?: DiverProfile;
}
export const INITIAL_REFRESH_TICKETS = 3;

export const createCompany = (): Company => ({ money: ECONOMY.startMoney, loan: ECONOMY.loan, sold: 0, dives: 0,
  upgrades: { capacity: 0, suit: 0 }, kits: 0, refreshTickets: INITIAL_REFRESH_TICKETS, equipment: createEquipmentBay(),
  treasure: createTreasureState(), potential: createCorePotentialState() });

export const upgradeValue = (company: Company, id: UpgradeId): number => UPGRADES[id].levels[company.upgrades[id]];
/** 下一档的价格；已满级返回 null。 */
export const upgradePrice = (company: Company, id: UpgradeId): number | null => UPGRADES[id].prices[company.upgrades[id]] ?? null;
/** 在装备台升级：钱不够或已满级时不改变任何状态。 */
export function buyUpgrade(company: Company, id: UpgradeId): boolean {
  const price = upgradePrice(company, id);
  if (price === null || company.money < price) return false;
  company.money -= price;
  if (company.profile) company.profile.stats.equipmentSpent += price;
  company.upgrades[id] += 1;
  company.equipment.levels[id === 'capacity' ? 'backpack' : 'suit'] = company.upgrades[id] + 1;
  return true;
}
/** 出发前购买便携修复器（GDD §7.3）；库存不超过一次能带的数量。 */
export function buyKit(company: Company): boolean {
  const { price, carryMax } = COMBAT.repairKit;
  if (company.kits >= carryMax || company.money < price) return false;
  company.money -= price;
  company.kits += 1;
  return true;
}

export type ContractProgress = 'profile' | 'legacy';
/** 大厅按结算功勋解锁，旧直接出发入口仍按原出售额规则。 */
export const isUnlocked = (company: Company, id: ContractId, progress: ContractProgress = 'profile'): boolean =>
  company.profile && progress === 'profile'
    ? company.profile.merit >= contractMerit(id)
    : company.sold >= ECONOMY.unlockAt[id];
export const unlockedContracts = (company: Company): ContractId[] => CONTRACT_ORDER.filter(id => isUnlocked(company, id));
/** 免费合同永远可接，所以玩家亏光也不会卡死（GDD §4.8）。 */
export const canTake = (company: Company, id: ContractId, fee = CONTRACTS[id].fee, progress?: ContractProgress): boolean =>
  isUnlocked(company, id, progress) && company.money >= fee;

/** 出发时付入场费：必付、不退（GDD §4.2）。付不起则不出发，账本不变。 */
export function payFee(company: Company, id: ContractId, feeOverride?: number, progress?: ContractProgress): boolean {
  const fee = feeOverride ?? CONTRACTS[id].fee;
  if (!canTake(company, id, fee, progress)) return false;
  company.money -= fee;
  if (company.profile) company.profile.stats.entryFeeSpent += fee;
  company.dives += 1;
  return true;
}

const roundMoney = (value: number): number => Math.round(value / 100) * 100;
export interface Bill { wear: number; breach: number; total: number }
/** 维护账单（GDD §4.9）：正常开销，不是惩罚。磨损按掉了多少耐久收小钱，破损加收，单次封顶。 */
export function maintenanceBill(lost: number, max: number, breached: boolean): Bill {
  const { wearMax, breach, cap } = ECONOMY.maintenance;
  const wear = roundMoney(Math.max(0, Math.min(1, max > 0 ? lost / max : 0)) * wearMax);
  const extra = breached ? breach : 0;
  return { wear, breach: extra, total: Math.min(cap, wear + extra) };
}

export interface SoldItem { id: ItemId; antique: boolean; face: number; value: number }
export interface Settlement {
  outcome: 'success' | 'failure'; failure: Dive['failure']; contract: ContractId;
  items: SoldItem[]; sales: number; fee: number; bill: Bill;
  /** 付不起的维护费挂账，记到船贷里，不让装备变差（GDD §4.9）。 */
  deferred: number;
  /** 净赚 = 出售 − 入场费 − 维护账单。 */
  net: number;
}

/**
 * 回船结算：鉴定战利品并计入打捞功勋。现代合同将战利品存入仓库，旧入口直接出售。
 * 紧急救援仅保留安全箱物品。入场费已在出发时扣除，这里只用于显示净赚。
 */
export function settle(
  company: Company, dive: Dive, fee = CONTRACTS[dive.contract].fee, warehouse = false, location = ZH.contractName(dive.contract),
): Settlement {
  const recovered = dive.phase === 'success' ? [...dive.bag.items] : [];
  if (dive.safetyBox?.item) recovered.push(dive.safetyBox.item);
  const items: SoldItem[] = recovered.map(loot => ({ id: loot.id, antique: loot.antique,
    face: faceValue(loot), value: trueValue(loot) }));
  const sales = items.reduce((sum, item) => sum + item.value, 0);
  if (company.profile) recordDiverSettlement(company.profile, dive, items, sales, fee, location);
  wearEquipment(company, dive.damageTaken, dive.explorationSeconds, dive.maxOxygen - dive.oxygen);
  if (warehouse) {
    warehouseEquipmentLoot(company, dive.seed, items);
    return { outcome: dive.phase === 'success' ? 'success' : 'failure', failure: dive.failure, contract: dive.contract,
      items, sales, fee, bill: { wear: 0, breach: 0, total: 0 }, deferred: 0, net: -fee };
  }
  const bill = maintenanceBill(dive.maxDurability - dive.durability, dive.maxDurability, dive.failure === 'breach');
  company.money += sales;
  company.sold += sales;
  const paid = Math.min(company.money, bill.total), deferred = bill.total - paid;
  company.money -= paid;
  company.loan += deferred;
  return { outcome: dive.phase === 'success' ? 'success' : 'failure', failure: dive.failure, contract: dive.contract,
    items, sales, fee, bill, deferred, net: sales - fee - bill.total };
}

/** 基地还款：不设期限（Jam 版）。返回实际还掉的金额。 */
export function repay(company: Company, amount: number): number {
  const paid = Math.max(0, Math.min(amount, company.money, company.loan));
  company.money -= paid;
  company.loan -= paid;
  return paid;
}
