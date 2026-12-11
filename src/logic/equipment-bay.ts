import { packRounds, SHELL_PACK } from './shell-packs.ts';
import { ARSENAL, LAB_NAMES } from '../data/combat-arsenal.ts';
import { ITEMS, COMBAT, UPGRADES, type ItemId, type Quality, type UpgradeId } from '../data/config.ts';
import { itemName } from '../data/zh.ts';
import type { Company, SoldItem } from './economy.ts';
import { chargeKey, GOGGLES_PRICE, GOGGLES_REPAIR_PER_MINUTE, GOGGLES_SECONDS, isGogglesSlot, MINE_PRICE, mineCount, REPAIR_KIT_KEY, REPAIR_KIT_PRICE, REPAIR_USE_PRICE, repairUses } from './consumable-slots.ts';
export { REPAIR_KIT_KEY } from './consumable-slots.ts';

export const EQUIPMENT_IDS = ['suit', 'helmet', 'backpack', 'oxygen'] as const;
export type EquipmentId = typeof EQUIPMENT_IDS[number];
export type RepairableEquipmentId = Exclude<EquipmentId, 'backpack'>;
export type EquipmentLevel = { value: number; floor: number; cost: number };

const level = (value: number, floor: number, cost = 0): EquipmentLevel => ({ value, floor, cost });
const minutes = (value: number) => value * 60;
/** 头盔和氧气罐使用秒，打捞背包使用 kg。 */
export const EQUIPMENT_LEVELS: Readonly<Record<EquipmentId, readonly EquipmentLevel[]>> = {
  suit: [level(100, 75), level(105, 80, 5000), level(110, 85, 10000), level(115, 90, 50000), level(125, 125, 100000)],
  helmet: [level(minutes(10), minutes(7.5)), level(minutes(11.5), minutes(8.625), 10000), level(Infinity, Infinity, 50000)],
  backpack: [level(15, 15), level(20, 20, 30000), level(25, 25, 150000), level(30, 30, 750000), level(35, 35, 3750000)],
  oxygen: [level(minutes(12), minutes(10)), level(minutes(13), minutes(11), 80000), level(minutes(14), minutes(12), 400000),
    level(minutes(14.5), minutes(12.5), 2000000), level(minutes(15), minutes(13), 5000000)],
};
export const EQUIPMENT_DURABILITY = { suit: 25, helmet: 25, oxygen: 20 } as const;
export const REPAIR_POINT_PRICE = 30;
const REPAIR_ORDER = ['suit', 'oxygen', 'helmet'] as const;
const LEGACY_LEVEL: Record<'suit' | 'backpack', UpgradeId> = { suit: 'suit', backpack: 'capacity' };
export const CARRY_MAX = 8;
export const REPAIR_KIT_MAX = COMBAT.repairKit.carryMax;
export const NIGHT_VISION_MAX_SECONDS = GOGGLES_SECONDS;
export const NIGHT_VISION_REPAIR_PRICE = GOGGLES_REPAIR_PER_MINUTE / 60;

type ProductCategory = 'weapon' | 'item';
export type EquipmentProduct = { id: string; name: string; category: ProductCategory; price: number; icon: string };
const weapon = (id: string, name: string, price: number, icon = id): EquipmentProduct => ({ id, name, category: 'weapon', price, icon });
const item = (id: string, name: string, price: number, icon = id): EquipmentProduct => ({ id, name, category: 'item', price, icon });
export const SHOP_PRODUCTS: readonly EquipmentProduct[] = [
  weapon('crowbar', LAB_NAMES.crowbar, 3000), weapon('harpoon', LAB_NAMES.harpoon, 15000), weapon('lance', LAB_NAMES.lance, 12000, 'shockSpear'),
  weapon('shotgun', LAB_NAMES.shotgun, 48000, 'harpoon'), weapon('saw', LAB_NAMES.saw, 90000, 'divingKnife'),
  item(SHELL_PACK, '气动霰弹组', ARSENAL.shotgun.shellRepairPrice * ARSENAL.shotgun.reservePack, 'spareTool'),
  item('shockMine', '震荡水雷×4', MINE_PRICE * ARSENAL.mine.capacity), item('repair', LAB_NAMES.repair, REPAIR_KIT_PRICE),
  item('goggles', LAB_NAMES.goggles, GOGGLES_PRICE, 'helmetLight'),
];
const products = new Map(SHOP_PRODUCTS.map(p => [p.id, p]));
const legacyFixed = ['fixed:crowbar', 'fixed:harpoon'];
const productKey = (id: string) => 'product:' + id;
export type CarriedSlot = string | null;
export function isStockRepairSlot(key: CarriedSlot): boolean {
  return key === REPAIR_KIT_KEY || !!key?.startsWith('inst:repair:');
}
export const emptyCarriedSlots = (): CarriedSlot[] => Array<CarriedSlot>(CARRY_MAX).fill(null);
export type EquipmentLoot = { key: string; id: ItemId; antique: boolean; value: number };

export type EquipmentInstance = {
  id: string;
  uses?: number;
  ammo?: number;
  seconds?: number;
};
export type NightVisionSlot = {
  key: string;
  seconds: number;
  stowed?: true;
};

type DegradableField = 'uses' | 'ammo' | 'seconds';
type DegradableSpec = { field: DegradableField; max: number; unitPrice: number };
export const DEGRADABLE_SPECS: Readonly<Record<string, DegradableSpec>> = {
  crowbar: { field: 'uses', max: 3, unitPrice: 120 },
  harpoon: { field: 'ammo', max: ARSENAL.harpoon.capacity, unitPrice: 650 },
  shotgun: { field: 'ammo', max: ARSENAL.shotgun.capacity, unitPrice: ARSENAL.shotgun.shellRepairPrice },
  saw: { field: 'seconds', max: ARSENAL.saw.seconds, unitPrice: 1000 },
  repair: { field: 'uses', max: ARSENAL.repair.capacity, unitPrice: REPAIR_USE_PRICE },
  goggles: { field: 'seconds', max: NIGHT_VISION_MAX_SECONDS, unitPrice: NIGHT_VISION_REPAIR_PRICE },
};

export function productIdOfKey(key: string): string {
  if (packRounds(key) > 0) return SHELL_PACK;
  if (repairUses(key) > 0) return 'repair';
  if (mineCount(key) > 0) return 'shockMine';
  if (key.startsWith('inst:')) return key.split(':')[1] ?? '';
  return key.slice(key.indexOf(':') + 1);
}

export function parseInstanceKey(key: string): { id: string; seq: number } | null {
  const match = /^inst:([a-zA-Z]+):([1-9]\d*)$/.exec(key);
  if (!match) return null;
  const [, id, seqText] = match;
  if (!Object.hasOwn(DEGRADABLE_SPECS, id)) return null;
  const seq = Number(seqText);
  return Number.isSafeInteger(seq) ? { id, seq } : null;
}

export function createFullInstance(id: string): EquipmentInstance {
  const spec = DEGRADABLE_SPECS[id];
  if (!spec) return { id };
  return { id, [spec.field]: spec.max };
}

export function getInstanceValue(bay: EquipmentBay, key: string): number | null {
  const id = productIdOfKey(key);
  const spec = DEGRADABLE_SPECS[id];
  if (!spec || id === 'goggles') return null;
  const inst = bay.instances?.[key];
  const raw = inst?.[spec.field] ?? (id === 'repair' ? repairUses(key) || undefined : undefined);
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(spec.max, raw)) : spec.max;
}

export type EquipmentBay = {
  levels: Record<EquipmentId, number>;
  durability: Record<RepairableEquipmentId, number>;
  autoRepair: boolean;
  owned: Record<string, number>;
  carried: CarriedSlot[];
  loot: EquipmentLoot[];
  instances?: Record<string, EquipmentInstance>;
  nextInstanceId?: number;
  nightVision?: NightVisionSlot | null;
  legacyFixed: string[];
};

export function createEquipmentBay(kits = 0, upgrades: Record<UpgradeId, number> = { suit: 0, capacity: 0 }): EquipmentBay {
  const carried = emptyCarriedSlots();
  carried.fill(REPAIR_KIT_KEY, 0, kits);
  return {
    levels: { suit: upgrades.suit + 1, helmet: 1, backpack: upgrades.capacity + 1, oxygen: 1 },
    durability: { ...EQUIPMENT_DURABILITY }, autoRepair: true, owned: {}, carried, loot: [],
    legacyFixed: [], instances: {}, nextInstanceId: 1, nightVision: null,
  };
}

export function equipmentLevel(company: Company, id: EquipmentId): number {
  const level = company.equipment.levels[id];
  return id === 'suit' || id === 'backpack' ? Math.max(level, company.upgrades[LEGACY_LEVEL[id]] + 1) : level;
}

const upgradeTableIndex = (c: Company, id: EquipmentId) => equipmentLevel(c, id) - 1;
export function repairExempt(c: Company, id: RepairableEquipmentId): boolean {
  return (id === 'suit' || id === 'helmet') && equipmentLevel(c, id) === EQUIPMENT_LEVELS[id].length;
}
const missingDurability = (c: Company, id: RepairableEquipmentId): number =>
  repairExempt(c, id) ? 0 : EQUIPMENT_DURABILITY[id] - c.equipment.durability[id];

export function upgradeEquipment(c: Company, id: EquipmentId): boolean {
  const next = EQUIPMENT_LEVELS[id][equipmentLevel(c, id)];
  if (!next || c.money < next.cost) return false;
  c.money -= next.cost;
  if (c.profile) c.profile.stats.equipmentSpent += next.cost;
  c.equipment.levels[id] = equipmentLevel(c, id) + 1;
  if (id === 'suit' || id === 'backpack') {
    const legacy = LEGACY_LEVEL[id];
    c.upgrades[legacy] = Math.min(c.equipment.levels[id] - 1, UPGRADES[legacy].levels.length - 1);
  }
  if (id !== 'backpack' && repairExempt(c, id)) c.equipment.durability[id] = EQUIPMENT_DURABILITY[id];
  return true;
}

export function repairEquipment(c: Company, id: RepairableEquipmentId): number {
  const points = Math.min(missingDurability(c, id), Math.floor(c.money / REPAIR_POINT_PRICE));
  c.equipment.durability[id] += points;
  const spent = points * REPAIR_POINT_PRICE;
  c.money -= spent;
  if (c.profile) c.profile.stats.equipmentSpent += spent;
  return spent;
}

export function repairAllEquipment(c: Company): number {
  return REPAIR_ORDER.reduce((spent, id) => spent + repairEquipment(c, id), 0);
}

export function equipmentLimits(c: Company) {
  const effective = (id: RepairableEquipmentId) => {
    const { value, floor } = EQUIPMENT_LEVELS[id][upgradeTableIndex(c, id)];
    return floor === value ? value : value - (value - floor) * missingDurability(c, id) / EQUIPMENT_DURABILITY[id];
  };
  return { maxDurability: effective('suit'), lightSeconds: effective('helmet'), oxygenSeconds: effective('oxygen'),
    capacityKg: EQUIPMENT_LEVELS.backpack[upgradeTableIndex(c, 'backpack')].value,
    safetyBox: equipmentLevel(c, 'backpack') === EQUIPMENT_LEVELS.backpack.length };
}

export function wearEquipment(c: Company, damage: number, explorationSeconds: number, oxygenUsed: number): void {
  const losses = { suit: Math.floor(damage / 4), helmet: Math.floor((explorationSeconds + 1e-6) / 60),
    oxygen: Math.floor((oxygenUsed + 1e-6) / 120) };
  for (const id of REPAIR_ORDER) if (!repairExempt(c, id)) c.equipment.durability[id] = Math.max(0, c.equipment.durability[id] - losses[id]);
}

function purchaseProducts(c: Company, ids: readonly string[]): string[] | null {
  const entries: EquipmentProduct[] = [];
  let total = 0;
  let kits = c.kits;
  let buyingGoggles = false;
  for (const id of ids) {
    const product = products.get(id);
    if (!product) return null;
    if (id === 'repair') kits++;
    if (id === 'goggles') {
      if (buyingGoggles || c.equipment.nightVision) return null;
      buyingGoggles = true;
    }
    total += product.price;
    entries.push(product);
  }
  if (!entries.length || total > c.money || kits + legacyRepairKeys(c.equipment).length > REPAIR_KIT_MAX) return null;
  c.money -= total;
  c.kits = kits;
  const instances = (c.equipment.instances ??= {});
  let nextSeq = c.equipment.nextInstanceId ?? 1;
  const allocatedKeys: string[] = [];
  for (const { id } of entries) {
    if (id === 'goggles') {
      const key = `inst:goggles:${nextSeq++}`;
      c.equipment.nightVision = { key, seconds: NIGHT_VISION_MAX_SECONDS };
      allocatedKeys.push(key);
    } else if (Object.hasOwn(DEGRADABLE_SPECS, id)) {
      const key = `inst:${id}:${nextSeq++}`;
      instances[key] = createFullInstance(id);
      allocatedKeys.push(key);
    } else {
      c.equipment.owned[id] = (c.equipment.owned[id] ?? 0) + 1;
      allocatedKeys.push(productKey(id));
    }
  }
  c.equipment.nextInstanceId = nextSeq;
  return allocatedKeys;
}

export function buyEquipmentProduct(c: Company, id: string): boolean {
  return buyEquipmentProducts(c, [id]);
}

export function buyEquipmentProducts(c: Company, ids: readonly string[]): boolean {
  const index = ids.indexOf('goggles');
  const slot = c.equipment.carried.indexOf(null);
  if (index !== -1 && slot === -1) return false;
  const keys = purchaseProducts(c, ids);
  if (!keys) return false;
  if (index !== -1) c.equipment.carried[slot] = keys[index];
  return true;
}

export function buyEquipmentIntoCarried(c: Company, pending: readonly CarriedSlot[], goggles = false): boolean {
  const { carried } = c.equipment;
  if (pending.length !== CARRY_MAX || pending.some((id, i) => id !== null && carried[i] !== null)) return false;
  const entries = pending.flatMap((id, index) => id === null ? [] : [{ id, index }]);
  if (goggles && !pending.includes('goggles')) {
    const index = pending.findIndex((id, i) => id === null && carried[i] === null);
    if (index === -1) return false;
    entries.push({ id: 'goggles', index });
  }
  const ids = entries.map(({ id }) => id);
  const keys = purchaseProducts(c, ids);
  if (!keys) return false;
  entries.forEach(({ index }, i) => { c.equipment.carried[index] = keys[i]; });
  return true;
}

function itemRepairCost(missing: number, unitPrice: number, continuous: boolean): number {
  if (missing <= 1e-6) return 0;
  return continuous ? Math.max(1, Math.ceil(missing * unitPrice - 1e-6)) : Math.round(missing) * unitPrice;
}

function carriedRepairSummary(c: Company): { cost: number; minUnit: number } {
  const bay = c.equipment;
  let cost = 0;
  let minUnit = Infinity;
  for (const key of bay.carried) {
    if (key === null) continue;
    const id = productIdOfKey(key);
    const spec = DEGRADABLE_SPECS[id];
    if (!spec || id === 'goggles') continue;
    const cur = getInstanceValue(bay, key);
    if (cur === null) continue;
    const itemCost = itemRepairCost(spec.max - cur, spec.unitPrice, spec.field === 'seconds');
    if (itemCost > 0) {
      cost += itemCost;
      minUnit = Math.min(minUnit, Math.min(itemCost, spec.unitPrice));
    }
  }
  if (bay.nightVision && bay.carried.includes(bay.nightVision.key)) {
    const itemCost = itemRepairCost(NIGHT_VISION_MAX_SECONDS - bay.nightVision.seconds, NIGHT_VISION_REPAIR_PRICE, true);
    if (itemCost > 0) {
      cost += itemCost;
      minUnit = Math.min(minUnit, Math.min(itemCost, NIGHT_VISION_REPAIR_PRICE));
    }
  }
  return { cost, minUnit: minUnit === Infinity ? 0 : minUnit };
}

export function carriedRepairCost(c: Company): number {
  return carriedRepairSummary(c).cost;
}

/** 只修复当前携带的装备和道具。 */
export function repairCarriedItems(c: Company): number {
  const { carried, nightVision } = c.equipment;
  return repairItems(c, carried, nightVision != null && carried.includes(nightVision.key));
}

function repairItems(c: Company, keys: readonly CarriedSlot[], repairNightVision: boolean): number {
  const bay = c.equipment;
  const instances = (bay.instances ??= {});
  let spent = 0;
  for (const key of keys) {
    if (key === null) continue;
    const id = productIdOfKey(key);
    const spec = DEGRADABLE_SPECS[id];
    if (!spec || id === 'goggles') continue;
    const cur = getInstanceValue(bay, key);
    if (cur === null) continue;
    const missing = spec.max - cur;
    if (id === 'repair' && key.startsWith(REPAIR_KIT_KEY + ':')) {
      const restored = Math.min(missing, Math.floor(c.money / spec.unitPrice));
      if (restored === 0) continue;
      const oldId = key.slice('product:'.length);
      const nextKey = chargeKey(REPAIR_KIT_KEY, cur + restored, spec.max)!;
      if (--bay.owned[oldId] === 0) delete bay.owned[oldId];
      if (nextKey === REPAIR_KIT_KEY) c.kits++;
      else {
        const nextId = nextKey.slice('product:'.length);
        bay.owned[nextId] = (bay.owned[nextId] ?? 0) + 1;
      }
      const slot = bay.carried.indexOf(key);
      if (slot !== -1) bay.carried[slot] = nextKey;
      const cost = restored * spec.unitPrice;
      c.money -= cost;
      spent += cost;
      continue;
    }
    const fullCost = itemRepairCost(missing, spec.unitPrice, spec.field === 'seconds');
    if (fullCost <= 0) continue;
    if (c.money >= fullCost) {
      c.money -= fullCost;
      spent += fullCost;
      if (key.startsWith('fixed:') || key.startsWith('product:')) {
        delete instances[key];
      } else {
        instances[key] = { ...(instances[key] ?? { id }), id, [spec.field]: spec.max };
      }
    } else {
      const units = Math.floor(c.money / spec.unitPrice);
      if (units > 0) {
        const partCost = units * spec.unitPrice;
        c.money -= partCost;
        spent += partCost;
        const nextVal = Math.min(spec.max, cur + units);
        instances[key] = { ...(instances[key] ?? { id }), id, [spec.field]: nextVal };
      }
    }
  }
  if (repairNightVision && bay.nightVision) {
    const missing = NIGHT_VISION_MAX_SECONDS - bay.nightVision.seconds;
    const fullCost = itemRepairCost(missing, NIGHT_VISION_REPAIR_PRICE, true);
    if (fullCost > 0) {
      if (c.money >= fullCost) {
        c.money -= fullCost;
        spent += fullCost;
        bay.nightVision.seconds = NIGHT_VISION_MAX_SECONDS;
      } else {
        const units = Math.floor(c.money / NIGHT_VISION_REPAIR_PRICE);
        if (units > 0) {
          const partCost = units * NIGHT_VISION_REPAIR_PRICE;
          c.money -= partCost;
          spent += partCost;
          bay.nightVision.seconds = Math.min(NIGHT_VISION_MAX_SECONDS, bay.nightVision.seconds + units);
        }
      }
    }
  }
  if (spent > 0 && c.profile) c.profile.stats.equipmentSpent += spent;
  return spent;
}

const validSlot = (i: number) => Number.isInteger(i) && i >= 0 && i < CARRY_MAX;
export function moveCarriedSlot(c: Company, fromIndex: number, toIndex: number): boolean {
  const { carried } = c.equipment;
  if (!validSlot(fromIndex) || !validSlot(toIndex) || fromIndex === toIndex || carried[fromIndex] === null) return false;
  [carried[fromIndex], carried[toIndex]] = [carried[toIndex], carried[fromIndex]];
  return true;
}

const countCarried = (carried: readonly CarriedSlot[], key: string) => carried.filter(slot => slot === key).length;
export function equipFromBagToCarried(c: Company, key: string): boolean {
  const { carried } = c.equipment;
  const index = carried.indexOf(null);
  if (index === -1 || !equipmentStock(c).some(item => item.key === key && item.category !== 'loot')) return false;
  carried[index] = key;
  if (c.equipment.nightVision?.key === key) delete c.equipment.nightVision.stowed;
  return true;
}

export function unequipCarriedSlot(c: Company, slotIndex: number): boolean {
  if (!validSlot(slotIndex) || c.equipment.carried[slotIndex] === null) return false;
  const { carried, nightVision } = c.equipment;
  if (nightVision?.key === carried[slotIndex]) nightVision.stowed = true;
  carried[slotIndex] = null;
  return true;
}

/** Replace carried inventory with what actually returned; warehouse copies stay put. */
export function inventoryAfterDive(bay: EquipmentBay, loadout: readonly CarriedSlot[]) {
  const owned = { ...bay.owned };
  function adjust(key: CarriedSlot, delta: number) {
    if (!key?.startsWith('product:') || key === REPAIR_KIT_KEY || isGogglesSlot(key)) return;
    const id = key.slice('product:'.length);
    const count = (owned[id] ?? 0) + delta;
    if (count === 0) delete owned[id];
    else owned[id] = count;
  }
  for (const key of bay.carried) adjust(key, -1);
  for (const key of loadout) adjust(key, 1);
  const legacy = bay.legacyFixed.filter(key => !bay.carried.includes(key) || loadout.includes(key));
  return { owned, legacyFixed: legacy };
}

export function removeConsumedRepairInstances(
  before: readonly CarriedSlot[], after: readonly CarriedSlot[], instances: Record<string, EquipmentInstance>,
): number {
  let consumed = 0;
  for (const key of before) {
    if (key?.startsWith('inst:repair:') && !after.includes(key)) {
      delete instances[key];
      consumed++;
    }
  }
  return consumed;
}

export function keepOwnedRepairSlots(carried: readonly CarriedSlot[], kits: number): CarriedSlot[] {
  return carried.map(key => key === REPAIR_KIT_KEY && kits-- <= 0 ? null : key);
}

const legacyRepairKeys = (bay: EquipmentBay) => Object.entries(bay.owned)
  .flatMap(([id, count]) => {
    const key = productKey(id);
    return repairUses(key) ? Array<string>(count).fill(key) : [];
  });

export function repairPortableEquipment(c: Company): number {
  const keys = Object.entries(c.equipment.instances ?? {})
    .filter(([, item]) => item.id === 'repair')
    .map(([key]) => key);
  return repairItems(c, [...keys, ...legacyRepairKeys(c.equipment)], false);
}

export function repairGoggles(c: Company): number {
  return repairItems(c, [], true);
}

export function warehouseEquipmentLoot(c: Company, seed: number, items: readonly SoldItem[]): void {
  c.equipment.loot.push(...items.map(({ id, antique, value }, index) => ({ key: 'loot:' + seed + ':' + index, id, antique, value })));
}

export function sortEquipmentStock(c: Company): void {
  const qualityOrder: readonly Quality[] = ['red', 'gold', 'purple', 'blue', 'white'];
  c.equipment.loot.sort((a, b) => qualityOrder.indexOf(ITEMS[a.id].quality) - qualityOrder.indexOf(ITEMS[b.id].quality) || b.value - a.value);
}

export function sellEquipmentItems(c: Company, keys: readonly string[]): number {
  const selected = new Set(keys);
  let total = 0;
  c.equipment.loot = c.equipment.loot.filter(entry => {
    if (!selected.has(entry.key)) return true;
    total += entry.value;
    return false;
  });
  c.money += total;
  c.sold += total;
  return total;
}

export type EquipmentToolView = Omit<EquipmentProduct, 'price'> & { key: string; durabilityRatio?: number };
export type EquipmentStockView = EquipmentToolView |
  { key: string; id: ItemId; name: string; category: 'loot'; icon: string; quality: Quality; price: number; antique: boolean };
export type EquipmentGearView = {
  id: EquipmentId; level: number; maxLevel: number; current: EquipmentLevel; next: EquipmentLevel | null;
  durability: number | null; durabilityMax: number | null; repairCost: number;
};
export type EquipmentNightVisionView = {
  key: string; seconds: number; maxSeconds: number; repairCost: number;
};
export type EquipmentBayView = {
  money: number; autoRepair: boolean; repairCost: number;
  carriedRepairCost: number; carriedRepairMinUnit: number;
  nightVision: EquipmentNightVisionView | null;
  gear: EquipmentGearView[];
  stock: EquipmentStockView[]; carried: (EquipmentToolView | null)[]; carryMax: number; kitStock: number;
  portableRepairCost?: number; gogglesRepairCost?: number;
};

const toolView = ({ id, name, category, icon }: EquipmentProduct, key: string): EquipmentToolView => ({ id, name, category, icon, key });

export function carriedToolView(key: string, instance?: EquipmentInstance): EquipmentToolView {
  const rounds = packRounds(key);
  const mines = mineCount(key);
  const product = products.get(productIdOfKey(key))!;
  const view = toolView(product, key);
  if (product.id === 'saw') view.durabilityRatio = (instance?.seconds ?? ARSENAL.saw.seconds) / ARSENAL.saw.seconds;
  if (product.id === 'goggles') view.durabilityRatio = (instance?.seconds ?? NIGHT_VISION_MAX_SECONDS) / NIGHT_VISION_MAX_SECONDS;
  if (product.id === 'repair') view.durabilityRatio = (instance?.uses ?? (repairUses(key) || ARSENAL.repair.capacity)) / ARSENAL.repair.capacity;
  if (product.id === 'repair') view.name += ' ' + (instance?.uses ?? (repairUses(key) || ARSENAL.repair.capacity)) + '/' + ARSENAL.repair.capacity;
  else if (mines) view.name = LAB_NAMES.mine + ' ×' + mines;
  else if (rounds) view.name += ' ×' + rounds;
  return view;
}

function countInstancedById(instances: Readonly<Record<string, EquipmentInstance>> | undefined, targetId: string): number {
  if (!instances) return 0;
  let count = 0;
  for (const [key, inst] of Object.entries(instances)) {
    if (key.startsWith('inst:') && inst.id === targetId) count++;
  }
  return count;
}

function equipmentStock(c: Company): EquipmentStockView[] {
  const { owned, carried, instances, nightVision } = c.equipment;
  const fixed = c.equipment.legacyFixed.filter(key => !carried.includes(key)).map(key => carriedToolView(key, instances?.[key]));
  const instanced = Object.entries(instances ?? {})
    .filter(([key, inst]) => key.startsWith('inst:') && inst.id !== 'goggles' && nightVision?.key !== key && !carried.includes(key))
    .map(([key, instance]) => carriedToolView(key, instance));
  const legacyRepairCount = Math.max(0, c.kits - countInstancedById(instances, 'repair'));
  const uncarriedOwned = Object.entries(owned).flatMap(([id, count]) => {
    if (id === 'repair') return [];
    const key = productKey(id);
    return Array.from({ length: Math.max(0, count - countCarried(carried, key)) }, () => carriedToolView(key, instances?.[key]));
  });
  const uncarriedLegacyRepairs = Array.from(
    { length: Math.max(0, legacyRepairCount - countCarried(carried, REPAIR_KIT_KEY)) },
    () => carriedToolView(REPAIR_KIT_KEY),
  );
  const stowedGoggles = nightVision && !carried.includes(nightVision.key)
    ? [gogglesToolView(nightVision)] : [];
  return [...fixed, ...instanced, ...uncarriedOwned, ...uncarriedLegacyRepairs, ...stowedGoggles, ...c.equipment.loot.map(
    ({ key, id, antique, value }): EquipmentStockView => ({ key, id, name: itemName({ id, antique }),
      category: 'loot', icon: id, price: value, quality: ITEMS[id].quality, antique }))];
}

function gogglesToolView(nv: NightVisionSlot): EquipmentToolView {
  return carriedToolView(nv.key, { id: 'goggles', seconds: nv.seconds });
}

export function equipmentView(c: Company): EquipmentBayView {
  const gear = EQUIPMENT_IDS.map((id): EquipmentGearView => {
    const index = upgradeTableIndex(c, id);
    const table = EQUIPMENT_LEVELS[id];
    const durabilityMax = id === 'backpack' ? null : EQUIPMENT_DURABILITY[id];
    return { id, level: index + 1, maxLevel: table.length, current: { ...table[index] },
      next: table[index + 1] ? { ...table[index + 1] } : null,
      durability: id === 'backpack' ? null : repairExempt(c, id) ? EQUIPMENT_DURABILITY[id] : c.equipment.durability[id],
      durabilityMax, repairCost: id === 'backpack' ? 0 : missingDurability(c, id) * REPAIR_POINT_PRICE };
  });
  const { cost: carriedRepair, minUnit: carriedRepairMinUnit } = carriedRepairSummary(c);
  const nv = c.equipment.nightVision ?? null;
  const nightVision = nv ? {
    key: nv.key,
    seconds: nv.seconds,
    maxSeconds: NIGHT_VISION_MAX_SECONDS,
    repairCost: itemRepairCost(NIGHT_VISION_MAX_SECONDS - nv.seconds, NIGHT_VISION_REPAIR_PRICE, true),
  } : null;
  return { money: c.money, autoRepair: c.equipment.autoRepair, gear, stock: equipmentStock(c),
    carried: c.equipment.carried.map(key => key === null ? null : nv?.key === key ? gogglesToolView(nv) : carriedToolView(key, c.equipment.instances?.[key])),
    carryMax: CARRY_MAX, kitStock: c.kits + legacyRepairKeys(c.equipment).length,
    repairCost: gear.reduce((total, entry) => total + entry.repairCost, 0),
    carriedRepairCost: carriedRepair,
    carriedRepairMinUnit,
    portableRepairCost: Object.values(c.equipment.instances ?? {}).reduce((sum, item) => item.id === 'repair'
      ? sum + itemRepairCost(ARSENAL.repair.capacity - item.uses!, REPAIR_USE_PRICE, false) : sum, 0)
      + legacyRepairKeys(c.equipment).reduce((sum, key) => sum + (ARSENAL.repair.capacity - repairUses(key)) * REPAIR_USE_PRICE, 0),
    gogglesRepairCost: nightVision?.repairCost,
    nightVision };
}

export function parseEquipmentBay(raw: unknown, kits: number, upgrades: Record<UpgradeId, number>): EquipmentBay | null {
  if (raw === undefined) return createEquipmentBay(kits, upgrades);
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
  const whole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
  const finiteInRange = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
  const autoRepair = record(raw) && raw.autoRepair === undefined ? true : record(raw) ? raw.autoRepair : null;
  if (!record(raw) || typeof autoRepair !== 'boolean' || !record(raw.levels) || !record(raw.durability) || !record(raw.owned)
    || !Array.isArray(raw.carried) || !Array.isArray(raw.loot)) return null;
  const levels = {} as EquipmentBay['levels'];
  for (const id of EQUIPMENT_IDS) {
    const value = raw.levels[id];
    if (!whole(value, 1, EQUIPMENT_LEVELS[id].length)) return null;
    levels[id] = value;
  }
  const durability = {} as EquipmentBay['durability'];
  for (const id of REPAIR_ORDER) {
    const points = raw.durability[id];
    if (!whole(points, 0, EQUIPMENT_DURABILITY[id])) return null;
    durability[id] = points;
  }
  const owned: EquipmentBay['owned'] = {};
  for (const [id, count] of Object.entries(raw.owned)) {
    const key = productKey(id);
    if (id === 'repair' || id === 'goggles' || (!products.has(id) && !packRounds(key) && !repairUses(key) && !mineCount(key)) || !whole(count, 1)) return null;
    owned[id] = count;
  }
  const instances: Record<string, EquipmentInstance> = {};
  let maxSeq = 0;
  if (raw.instances !== undefined) {
    if (!record(raw.instances)) return null;
    for (const [key, entry] of Object.entries(raw.instances)) {
      if (!record(entry) || typeof entry.id !== 'string') return null;
      const instParsed = parseInstanceKey(key);
      const isFixed = key === 'fixed:crowbar' || key === 'fixed:harpoon';
      const isProduct = key.startsWith('product:') && Object.hasOwn(DEGRADABLE_SPECS, key.slice('product:'.length));
      if (!instParsed && !isFixed && !isProduct) return null;
      const expectedId = instParsed ? instParsed.id : key.slice(key.indexOf(':') + 1);
      if (entry.id !== expectedId) return null;
      if (instParsed) maxSeq = Math.max(maxSeq, instParsed.seq);
      const spec = DEGRADABLE_SPECS[expectedId];
      if (!spec) return null;
      const val = entry[spec.field];
      const validVal = spec.field === 'seconds' ? finiteInRange(val, 0, spec.max) : whole(val, 0, spec.max);
      if (!validVal) return null;
      instances[key] = { id: expectedId, [spec.field]: val };
    }
  }
  let nextInstanceId = Math.max(1, maxSeq + 1);
  if (raw.nextInstanceId !== undefined) {
    if (!whole(raw.nextInstanceId, 1)) return null;
    nextInstanceId = Math.max(nextInstanceId, raw.nextInstanceId);
  }
  let nightVision: NightVisionSlot | null = null;
  if (raw.nightVision === undefined && raw.gogglesSeconds !== undefined && raw.gogglesSeconds !== null) {
    if (!finiteInRange(raw.gogglesSeconds, 0, NIGHT_VISION_MAX_SECONDS)) return null;
    nightVision = { key: 'product:goggles', seconds: raw.gogglesSeconds };
  }
  if (raw.nightVision !== undefined && raw.nightVision !== null) {
    if (!record(raw.nightVision) || typeof raw.nightVision.key !== 'string'
      || !finiteInRange(raw.nightVision.seconds, 0, NIGHT_VISION_MAX_SECONDS)
      || (raw.nightVision.stowed !== undefined && raw.nightVision.stowed !== true)) return null;
    const nvInst = parseInstanceKey(raw.nightVision.key);
    if (nvInst) {
      if (nvInst.id !== 'goggles') return null;
      nextInstanceId = Math.max(nextInstanceId, nvInst.seq + 1);
    } else if (raw.nightVision.key !== 'product:goggles') {
      return null;
    }
    nightVision = { key: raw.nightVision.key, seconds: raw.nightVision.seconds,
      ...(raw.nightVision.stowed ? { stowed: true as const } : {}) };
  }
  const instRepairCount = countInstancedById(instances, 'repair');
  if (instRepairCount > kits) return null;
  if (raw.carried.length > CARRY_MAX) return null;
  const available = new Map(Object.entries(owned).map(([id, count]) => [productKey(id), count]));
  const fixed = raw.legacyFixed === undefined ? legacyFixed : raw.legacyFixed;
  if (!Array.isArray(fixed) || fixed.some(key => !legacyFixed.includes(key)) || new Set(fixed).size !== fixed.length) return null;
  available.set(REPAIR_KIT_KEY, kits - instRepairCount);
  for (const key of fixed) available.set(key, 1);
  for (const [key, inst] of Object.entries(instances)) {
    if (key.startsWith('inst:') && inst.id !== 'goggles' && nightVision?.key !== key) available.set(key, 1);
  }
  if (nightVision) available.set(nightVision.key, 1);
  const carried = emptyCarriedSlots();
  for (const [index, key] of raw.carried.entries()) {
    if (key === null) continue;
    if (typeof key !== 'string') return null;
    const count = available.get(key);
    if (!count) return null;
    available.set(key, count - 1);
    carried[index] = key;
  }
  if (nightVision && !carried.includes(nightVision.key) && !nightVision.stowed) {
    // Older saves equipped goggles outside the eight slots.
    const index = carried.indexOf(null);
    if (index === -1) nightVision.stowed = true;
    else carried[index] = nightVision.key;
  }
  const loot: EquipmentLoot[] = [];
  const keys = new Set<string>();
  for (const value of raw.loot) {
    if (!record(value) || typeof value.key !== 'string' || !/^loot:\d+:\d+$/.test(value.key) || keys.has(value.key)
      || typeof value.id !== 'string' || !Object.hasOwn(ITEMS, value.id) || typeof value.antique !== 'boolean'
      || !whole(value.value, 0)) return null;
    keys.add(value.key);
    loot.push({ key: value.key, id: value.id as ItemId, antique: value.antique, value: value.value });
  }
  return { levels, durability, legacyFixed: [...fixed], autoRepair, owned, carried, loot, instances, nextInstanceId, nightVision };
}
