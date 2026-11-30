import { describe, expect, it } from 'vitest';
import { ITEMS } from '../../data/config.ts';
import { createCompany } from '../economy.ts';
import {
  buyEquipmentProduct, buyEquipmentProducts, equipmentLimits, equipmentView, quoteEquipmentSale, repairAllEquipment,
  sellEquipmentItems, setEquipmentCarried, upgradeEquipment,
} from '../equipment-bay.ts';
import { damage, repair, stepDive, storeInSafetyBox } from '../dive.ts';
import { plain } from '../loot.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { createSession, finishDive, launch, cancelFailedLaunch } from '../session.ts';

describe('equipment bay', () => {
  it.each([
    ['suit', [100, 105, 110, 115, 125], [5000, 10000, 50000, 100000]],
    ['helmet', [600, 690, Infinity], [10000, 50000]],
    ['backpack', [15, 20, 25, 30, 35], [30000, 150000, 750000, 3750000]],
    ['oxygen', [720, 780, 840, 870, 900], [80000, 400000, 2000000, 5000000]],
  ] as const)('upgrades %s through the published levels and prices', (id, values, prices) => {
    const c = createCompany();
    c.money = 20_000_000;
    const gear = () => equipmentView(c).gear.find(g => g.id === id)!;
    expect(gear().current.value).toBe(values[0]);
    prices.forEach((price, i) => {
      const cash = c.money;
      expect(gear().next?.cost).toBe(price);
      expect(upgradeEquipment(c, id)).toBe(true);
      expect(c.money).toBe(cash - price);
      expect(gear()).toMatchObject({ level: i + 2, current: { value: values[i + 1] } });
    });
    expect(upgradeEquipment(c, id)).toBe(false);
    expect(gear().next).toBeNull();
  });

  it('interpolates worn equipment and locks full durability at the suit and helmet caps', () => {
    const c = createCompany();
    c.equipment.durability = { suit: 12, helmet: 10, oxygen: 5 };
    expect(equipmentLimits(c)).toMatchObject({ maxDurability: 87, lightSeconds: 510, oxygenSeconds: 630, capacityKg: 15 });
    c.equipment.durability = { suit: 0, helmet: 0, oxygen: 0 };
    expect(equipmentLimits(c)).toMatchObject({ maxDurability: 75, lightSeconds: 450, oxygenSeconds: 600 });
    c.money = 20_000_000;
    for (const [id, count] of [['suit', 4], ['helmet', 2], ['backpack', 4]] as const)
      for (let i = 0; i < count; i++) expect(upgradeEquipment(c, id)).toBe(true);
    expect(c.equipment.durability).toEqual({ suit: 25, helmet: 25, oxygen: 0 });
    expect(equipmentLimits(c)).toMatchObject({ maxDurability: 125, lightSeconds: Infinity, safetyBox: true });
  });

  it('repairs whole points in priority order, preserving cash below the price of one point', () => {
    const c = createCompany();
    c.equipment.durability = { suit: 0, helmet: 0, oxygen: 0 };
    c.money = 800;
    expect(equipmentView(c).repairCost).toBe(2100);
    expect(repairAllEquipment(c)).toBe(780);
    expect(c.money).toBe(20);
    expect(c.equipment.durability).toEqual({ suit: 25, helmet: 0, oxygen: 1 });
  });

  it('repairs from post-fee cash, undoes it on a failed launch and accumulates wear after repair in the dive', () => {
    const s = createSession(3);
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    s.company.equipment.autoRepair = true;
    s.company.equipment.durability = { suit: 5, helmet: 5, oxygen: 5 };
    s.company.money = 0;
    if (offer.fee > 0) {
      expect(launch(s, offer.id)).toBe(false);
      expect(s.company.equipment.durability.suit).toBe(5);
    }
    s.company.money = offer.fee + 300;
    expect(launch(s, offer.id)).toBe(true);
    expect(s.company.money).toBe(0);
    expect(s.dive.maxDurability).toBe(90);
    expect(cancelFailedLaunch(s)).toBe(true);
    expect(s.company.money).toBe(offer.fee + 300);
    expect(s.company.equipment.durability.suit).toBe(5);
    expect(launch(s, offer.id)).toBe(true);
    damage(s.dive, 12);
    repair(s.dive, 12);
    stepDive(s.dive, 120, [0, -5, 4], null, false, false);
    s.dive.phase = 'success';
    expect(finishDive(s)?.bill.total).toBe(0);
    expect(s.company.equipment.durability).toEqual({ suit: 12, helmet: 3, oxygen: 4 });
  });

  it('retains the safety box on rescue, warehouses treasure, and sells only the quoted selection', () => {
    const s = createSession(4);
    s.company.money = 20_000_000;
    for (let i = 0; i < 4; i++) upgradeEquipment(s.company, 'backpack');
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    expect(launch(s, offer.id)).toBe(true);
    s.dive.bag.items.push(plain('silver'), plain('vase'));
    expect(storeInSafetyBox(s.dive, 0)).toBe(true);
    stepDive(s.dive, s.dive.oxygen, [0, -5, 4], null, false, false);
    const cash = s.company.money;
    expect(finishDive(s)?.items.map(i => i.id)).toEqual(['silver']);
    expect(s.company.money).toBe(cash);
    const quote = quoteEquipmentSale(equipmentView(s.company).stock, { quality: 'blue', category: 'loot' });
    expect(quote).toMatchObject({ count: 1, total: ITEMS.silver.price });
    expect(sellEquipmentItems(s.company, quote.keys)).toBe(ITEMS.silver.price);
    expect(sellEquipmentItems(s.company, quote.keys)).toBe(0);
    expect(s.company.money).toBe(cash + ITEMS.silver.price);
  });

  it('buys and carries a repair kit via the legacy count and protects the fixed tool', () => {
    const c = createCompany();
    const cash = c.money;
    expect(buyEquipmentProduct(c, 'repair')).toBe(true);
    expect(c.money).toBe(cash - 800);
    expect(c.kits).toBe(1);
    expect(setEquipmentCarried(c, 'product:repair', true)).toBe(true);
    expect(equipmentView(c).carried.some(item => item.id === 'repair')).toBe(true);
    expect(setEquipmentCarried(c, 'fixed:crowbar', false)).toBe(false);
    expect(sellEquipmentItems(c, ['fixed:crowbar'])).toBe(0);
  });

  it('leaves other selected goods and cash untouched when a batch exceeds the kit stock limit', () => {
    const c = createCompany();
    expect(buyEquipmentProducts(c, ['repair', 'repair', 'repair'])).toBe(true);
    const cash = c.money;
    expect(buyEquipmentProducts(c, ['repair', 'shockMine'])).toBe(false);
    expect(c.equipment.owned.shockMine).toBeUndefined();
    expect(c.kits).toBe(3);
    expect(c.money).toBe(cash);
  });

  it('validates new V1 equipment data and migrates older saves', () => {
    const s = createSession(2);
    s.company.equipment.autoRepair = true;
    buyEquipmentProduct(s.company, 'repair');
    setEquipmentCarried(s.company, 'product:repair', true);
    upgradeEquipment(s.company, 'suit');
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(2);
    expect(applySave(fresh, data)).toEqual(data);
    expect(equipmentView(fresh.company)).toEqual(equipmentView(s.company));
    expect(parseSave({ ...data, equipment: { ...data.equipment, durability: { suit: 26, helmet: 25, oxygen: 20 } } })).toBeNull();
    const { equipment: _, ...legacy } = data;
    expect(applySave(fresh, legacy)).not.toBeNull();
    expect(equipmentView(fresh.company).gear.find(g => g.id === 'suit')?.level).toBe(2);
    expect(fresh.company.equipment.autoRepair).toBe(false);
  });
});
