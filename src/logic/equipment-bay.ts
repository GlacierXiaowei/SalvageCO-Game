import { packRounds, SHELL_PACK } from './shell-packs.ts';
import { ARSENAL, LAB_NAMES } from '../data/combat-arsenal.ts';
import { ITEMS, COMBAT, UPGRADES, type ItemId, type Quality, type UpgradeId } from '../data/config.ts';
import { itemName } from '../data/zh.ts';
import type { Company, SoldItem } from './economy.ts';
import { chargeKey, GOGGLES_PRICE, GOGGLES_REPAIR_PER_MINUTE, GOGGLES_SECONDS, MINE_KEY, MINE_PRICE, mineCount, REPAIR_KIT_KEY, REPAIR_KIT_PRICE, REPAIR_USE_PRICE, repairUses } from './consumable-slots.ts';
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

type ProductCategory = 'weapon' | 'item';
export type EquipmentProduct = { id: string; name: string; category: ProductCategory; price: number; icon: string };
const weapon = (id: string, name: string, price: number, icon = id): EquipmentProduct => ({ id, name, category: 'weapon', price, icon });
const item = (id: string, name: string, price: number, icon = id): EquipmentProduct => ({ id, name, category: 'item', price, icon });
export const SHOP_PRODUCTS: readonly EquipmentProduct[] = [
  weapon('crowbar', LAB_NAMES.crowbar, 3000), weapon('harpoon', LAB_NAMES.harpoon, 15000), weapon('lance', LAB_NAMES.lance, 12000, 'shockSpear'),
  weapon('shotgun', LAB_NAMES.shotgun, 48000, 'harpoon'), weapon('saw', LAB_NAMES.saw, 90000, 'divingKnife'),
  weapon('divingKnife', '潜水刀', 600),
  weapon('shockSpear', '电击矛', 2400), weapon('anchorHook', '磁力锚钩', 3200, 'harpoon'),
  item(SHELL_PACK, '气动霰弹组', ARSENAL.shotgun.shellRepairPrice * ARSENAL.shotgun.reservePack, 'spareTool'),
  item('shockMine', '震荡水雷×4', MINE_PRICE * ARSENAL.mine.capacity), item('repair', LAB_NAMES.repair, REPAIR_KIT_PRICE),
  item('goggles', LAB_NAMES.goggles, GOGGLES_PRICE), item('strongOxygen', '强效氧气瓶', 500, 'oxygenTank'),
  item('sonarBeacon', '声呐信标', 650), item('flare', '照明信号弹', 300), item('sealant', '防水密封胶', 450, 'repair'),
  item('grapple', '磁力抓钩', 950, 'harpoon'), item('buoy', '应急浮标', 350, 'shockMine'),
  item('searchlight', '强光探照灯', 400, 'helmetLight'), item('spareTank', '备用气罐', 700, 'oxygenTank'),
  item('pulseBeacon', '脉冲信标', 550, 'sonarBeacon'), item('glowsticks', '冷光棒×4', 250, 'flare'),
  item('welder', '快速焊枪', 600, 'repair'), item('netBag', '扩容网袋', 900, 'repair'),
  item('stunGun', '高压电击枪', 1100, 'shockSpear'),
];
const products = new Map(SHOP_PRODUCTS.map(p => [p.id, p]));
const legacyFixed = ['fixed:crowbar', 'fixed:harpoon'];
const productKey = (id: string) => 'product:' + id;
export type CarriedSlot = string | null;
export const emptyCarriedSlots = (): CarriedSlot[] => Array<CarriedSlot>(CARRY_MAX).fill(null);
export type EquipmentLoot = { key: string; id: ItemId; antique: boolean; value: number };

export type EquipmentBay = {
  levels: Record<EquipmentId, number>;
  durability: Record<RepairableEquipmentId, number>;
  autoRepair: boolean;
  owned: Record<string, number>;
  carried: CarriedSlot[];
  loot: EquipmentLoot[];
  legacyFixed: string[];
  gogglesSeconds: number | null;
};

export function createEquipmentBay(kits = 0, upgrades: Record<UpgradeId, number> = { suit: 0, capacity: 0 }): EquipmentBay {
  const carried = emptyCarriedSlots();
  carried.fill(REPAIR_KIT_KEY, 0, kits);
  return {
    levels: { suit: upgrades.suit + 1, helmet: 1, backpack: upgrades.capacity + 1, oxygen: 1 },
    durability: { ...EQUIPMENT_DURABILITY }, autoRepair: true, owned: {}, carried, loot: [], legacyFixed: [], gogglesSeconds: null,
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

export function buyEquipmentProduct(c: Company, id: string): boolean {
  return buyEquipmentProducts(c, [id]);
}

export function buyEquipmentProducts(c: Company, ids: readonly string[]): boolean {
  const entries: EquipmentProduct[] = [];
  let total = 0;
  let kits = c.kits;
  let goggles = c.equipment.gogglesSeconds;
  for (const id of ids) {
    const product = products.get(id);
    if (!product) return false;
    if (id === 'repair') kits++;
    if (id === 'goggles') {
      if (goggles !== null) return false;
      goggles = GOGGLES_SECONDS;
    }
    total += product.price;
    entries.push(product);
  }
  if (!entries.length || total > c.money || kits + partialRepairCount(c.equipment.owned) > REPAIR_KIT_MAX) return false;
  c.money -= total;
  c.kits = kits;
  c.equipment.gogglesSeconds = goggles;
  for (const { id } of entries) if (id !== 'repair' && id !== 'goggles') c.equipment.owned[id] = (c.equipment.owned[id] ?? 0) + 1;
  return true;
}

export function buyEquipmentIntoCarried(c: Company, pending: readonly CarriedSlot[], goggles = false): boolean {
  if (pending.length !== CARRY_MAX || pending.some((id, i) => id !== null && (id === 'goggles' || c.equipment.carried[i] !== null))) return false;
  const products = pending.filter(id => id !== null);
  if (goggles) products.push('goggles');
  if (!buyEquipmentProducts(c, products)) return false;
  pending.forEach((id, i) => { if (id !== null) c.equipment.carried[i] = productKey(id); });
  return true;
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
  return true;
}

export function unequipCarriedSlot(c: Company, slotIndex: number): boolean {
  if (!validSlot(slotIndex) || c.equipment.carried[slotIndex] === null) return false;
  c.equipment.carried[slotIndex] = null;
  return true;
}

const partialRepairCount = (owned: EquipmentBay['owned']) =>
  Object.entries(owned).reduce((sum, [id, count]) => sum + (repairUses(productKey(id)) ? count : 0), 0);

/** Replace carried inventory with what actually returned; warehouse copies stay put. */
export function inventoryAfterDive(bay: EquipmentBay, kits: number, loadout: readonly CarriedSlot[]) {
  const owned = { ...bay.owned };
  function adjust(key: CarriedSlot, delta: number) {
    if (!key?.startsWith('product:')) return;
    if (key === REPAIR_KIT_KEY) { kits += delta; return; }
    const id = key.slice('product:'.length);
    const count = (owned[id] ?? 0) + delta;
    if (count === 0) delete owned[id];
    else owned[id] = count;
  }
  for (const key of bay.carried) adjust(key, -1);
  for (const key of loadout) adjust(key, 1);
  const legacy = bay.legacyFixed.filter(key => !bay.carried.includes(key) || loadout.includes(key));
  return { owned, kits, legacyFixed: legacy };
}

export function repairPortableEquipment(c: Company): number {
  const { owned, carried } = c.equipment;
  let spent = 0;
  for (let n = 1; n < ARSENAL.repair.capacity; n++) {
    const key = chargeKey(REPAIR_KIT_KEY, n, ARSENAL.repair.capacity)!;
    const id = key.slice('product:'.length);
    const count = owned[id] ?? 0;
    const slots = carried.flatMap((slot, i) => slot === key ? [i] : []);
    for (let i = 0; i < count; i++) {
      const uses = Math.min(ARSENAL.repair.capacity - n, Math.floor(c.money / REPAIR_USE_PRICE));
      if (uses === 0) return spent;
      const next = chargeKey(REPAIR_KIT_KEY, n + uses, ARSENAL.repair.capacity)!;
      if (--owned[id] === 0) delete owned[id];
      if (next === REPAIR_KIT_KEY) c.kits++;
      else {
        const nextId = next.slice('product:'.length);
        owned[nextId] = (owned[nextId] ?? 0) + 1;
      }
      if (i < slots.length) carried[slots[i]] = next;
      const price = uses * REPAIR_USE_PRICE;
      c.money -= price;
      spent += price;
      if (c.profile) c.profile.stats.equipmentSpent += price;
    }
  }
  return spent;
}

export function repairGoggles(c: Company): number {
  const seconds = c.equipment.gogglesSeconds;
  if (seconds === null) return 0;
  const perSecond = GOGGLES_REPAIR_PER_MINUTE / 60;
  const restored = Math.min(GOGGLES_SECONDS - seconds, Math.floor(c.money / perSecond));
  const spent = Math.round(restored * perSecond);
  c.equipment.gogglesSeconds = seconds + restored;
  c.money -= spent;
  if (c.profile) c.profile.stats.equipmentSpent += spent;
  return spent;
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

export type EquipmentToolView = Omit<EquipmentProduct, 'price'> & { key: string };
export type EquipmentStockView = EquipmentToolView |
  { key: string; id: ItemId; name: string; category: 'loot'; icon: string; quality: Quality; price: number; antique: boolean };
export type EquipmentGearView = {
  id: EquipmentId; level: number; maxLevel: number; current: EquipmentLevel; next: EquipmentLevel | null;
  durability: number | null; durabilityMax: number | null; repairCost: number;
};
export type EquipmentBayView = {
  money: number; autoRepair: boolean; repairCost: number; gear: EquipmentGearView[];
  stock: EquipmentStockView[]; carried: (EquipmentToolView | null)[]; carryMax: number; kitStock: number;
  portableRepairCost?: number; gogglesRepairCost?: number; gogglesOwned?: boolean;
};

const toolView = ({ id, name, category, icon }: EquipmentProduct, key: string): EquipmentToolView => ({ id, name, category, icon, key });

export function carriedToolView(key: string): EquipmentToolView {
  const rounds = packRounds(key);
  const uses = repairUses(key), mines = mineCount(key);
  const product = products.get(rounds ? SHELL_PACK : key.split(':')[1])!;
  const view = toolView(product, key);
  if (uses) view.name += ` ${uses}/${ARSENAL.repair.capacity}`;
  else if (mines) view.name = LAB_NAMES.mine + ' ×' + mines;
  else if (rounds) view.name += ' ×' + rounds;
  return view;
}

function equipmentStock(c: Company): EquipmentStockView[] {
  const { owned, carried } = c.equipment;
  const fixed = c.equipment.legacyFixed.filter(key => !carried.includes(key)).map(carriedToolView);
  const uncarried = Object.entries({ ...owned, repair: c.kits }).flatMap(([id,count]) => {
    const key = productKey(id);
    return Array.from({ length: count - countCarried(carried, key) }, () => carriedToolView(key));
  });
  return [...fixed, ...uncarried, ...c.equipment.loot.map(
    ({ key, id, antique, value }): EquipmentStockView => ({ key, id, name: itemName({ id, antique }),
      category: 'loot', icon: id, price: value, quality: ITEMS[id].quality, antique }))];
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
  return { money: c.money, autoRepair: c.equipment.autoRepair, gear, stock: equipmentStock(c),
    carried: c.equipment.carried.map(key => key === null ? null : carriedToolView(key)),
    carryMax: CARRY_MAX, kitStock: c.kits + partialRepairCount(c.equipment.owned),
    portableRepairCost: Object.entries(c.equipment.owned).reduce((sum, [id, count]) => {
      const uses = repairUses(productKey(id));
      return sum + (uses ? (ARSENAL.repair.capacity - uses) * count * REPAIR_USE_PRICE : 0);
    }, 0),
    gogglesOwned: c.equipment.gogglesSeconds !== null,
    gogglesRepairCost: c.equipment.gogglesSeconds === null ? 0 : Math.round((GOGGLES_SECONDS - c.equipment.gogglesSeconds) * GOGGLES_REPAIR_PER_MINUTE / 60),
    repairCost: gear.reduce((total, entry) => total + entry.repairCost, 0) };
}

export function parseEquipmentBay(raw: unknown, kits: number, upgrades: Record<UpgradeId, number>): EquipmentBay | null {
  if (raw === undefined) return createEquipmentBay(kits, upgrades);
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
  const whole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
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
  if (raw.carried.length > CARRY_MAX) return null;
  const available = new Map(Object.entries(owned).map(([id, count]) => [productKey(id), count]));
  available.set(REPAIR_KIT_KEY, kits);
  const fixed = raw.legacyFixed === undefined ? legacyFixed : raw.legacyFixed;
  if (!Array.isArray(fixed) || fixed.some(key => !legacyFixed.includes(key)) || new Set(fixed).size !== fixed.length) return null;
  for (const key of fixed) available.set(key, 1);
  const gogglesSeconds = raw.gogglesSeconds === undefined ? null : raw.gogglesSeconds;
  if (gogglesSeconds !== null && (typeof gogglesSeconds !== 'number' || !Number.isFinite(gogglesSeconds) || gogglesSeconds < 0 || gogglesSeconds > GOGGLES_SECONDS)) return null;
  const carried = emptyCarriedSlots();
  for (const [index, key] of raw.carried.entries()) {
    if (key === null) continue;
    if (typeof key !== 'string') return null;
    const count = available.get(key);
    if (!count) return null;
    available.set(key, count - 1);
    carried[index] = key;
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
  return { levels, durability, autoRepair, owned, carried, loot, legacyFixed: [...fixed], gogglesSeconds };
}
