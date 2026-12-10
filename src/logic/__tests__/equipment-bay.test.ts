import { describe, expect, it } from 'vitest';
import { ITEMS } from '../../data/config.ts';
import { createCompany } from '../economy.ts';
import {
  buyEquipmentProduct, buyEquipmentProducts, buyEquipmentIntoCarried, CARRY_MAX, equipmentLimits, equipmentView,
  equipFromBagToCarried, moveCarriedSlot, repairAllEquipment, repairPortableEquipment, sellEquipmentItems, unequipCarriedSlot, upgradeEquipment,
} from '../equipment-bay.ts';
import { damage, repair, stepDive, storeInSafetyBox } from '../dive.ts';
import { plain } from '../loot.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { abortDive, createSession, finishDive, launch, cancelFailedLaunch } from '../session.ts';
import { validateCarriedShellPacks } from '../shell-packs.ts';

describe('equipment bay', () => {
  it('prices twelve shells and keeps the partial pack through settlement, storage and reload', () => {
    const s = createSession(2), c = s.company;
    c.money = 200000;
    expect(buyEquipmentProducts(c,['shotgun','shellPack'])).toBe(true);
    expect(c.money).toBe(200000-48000-28800);
    equipFromBagToCarried(c,'product:shotgun');
    equipFromBagToCarried(c,'product:shellPack');
    const offer=s.board[0]; s.selectedOfferId=offer.id;
    expect(launch(s,offer.id)).toBe(true);
    const tick=(dt:number, input={})=>stepDive(s.dive,dt,[0,-9,38],null,false,false,input);
    tick(1.2,{toolSlot:0,attack:true});tick(1.2,{attack:true});
    tick(.01,{reload:true});tick(1.5);
    const saved = parseSave(toSave(s,true));
    expect(saved?.equipment?.carried[4]).toBe('product:shellPack:10');
    s.dive.phase='success'; finishDive(s);
    unequipCarriedSlot(c,4);
    const packs=equipmentView(c).stock.filter(item=>item.id==='shellPack');
    expect(packs.map(item=>item.key)).toEqual(['product:shellPack:10']);
    expect(equipFromBagToCarried(c,packs[0].key)).toBe(true);
    expect(parseSave(toSave(s,true))?.equipment?.carried[1]).toBe(packs[0].key);
  });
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
    s.dive.bag.items.push(plain('telescope'), plain('porcelain'));
    expect(storeInSafetyBox(s.dive, 0)).toBe(true);
    stepDive(s.dive, s.dive.oxygen, [0, -5, 4], null, false, false);
    const cash = s.company.money;
    expect(finishDive(s)?.items.map(i => i.id)).toEqual(['telescope']);
    expect(s.company.money).toBe(cash);
    const [silver] = equipmentView(s.company).stock;
    const keys = [silver.key, silver.key, 'fixed:crowbar'];
    expect(sellEquipmentItems(s.company, keys)).toBe(ITEMS.telescope.price);
    expect(sellEquipmentItems(s.company, keys)).toBe(0);
    expect(s.company.money).toBe(cash + ITEMS.telescope.price);
  });

  it('moves individual copies between the bag and indexed carry slots without duplicating them', () => {
    const c = createCompany();
    const cash = c.money;
    expect(buyEquipmentProduct(c, 'repair')).toBe(true);
    expect(c.money).toBe(cash - 4000);
    expect(c.kits).toBe(1);
    expect(buyEquipmentProduct(c, 'repair')).toBe(true);
    expect(equipFromBagToCarried(c, 'product:repair')).toBe(true);
    expect(equipmentView(c).stock.filter(item => item.id === 'repair')).toHaveLength(1);
    expect(moveCarriedSlot(c, 0, 7)).toBe(true);
    expect(equipFromBagToCarried(c, 'product:repair')).toBe(true);
    expect(equipFromBagToCarried(c, 'product:repair')).toBe(false);
    expect(equipmentView(c).stock.filter(item => item.id === 'repair')).toHaveLength(0);
    expect(equipmentView(c).carried.map(item => item?.id ?? null)).toEqual([
      'repair', null, null, null, null, null, null, 'repair',
    ]);
    expect(unequipCarriedSlot(c, 7)).toBe(true);
    expect(equipmentView(c).stock.map(item => item.key)).toEqual(['product:repair']);
    expect(equipFromBagToCarried(c, 'fixed:crowbar')).toBe(false);
  });

  it('checks out all pending items in place or rejects the purchase without changing cash or slots', () => {
    const c = createCompany();
    const pending = Array<string | null>(CARRY_MAX).fill(null);
    pending[7] = 'repair';
    pending[4] = 'flare';
    buyEquipmentProduct(c, 'crowbar');
    equipFromBagToCarried(c, 'product:crowbar');
    const cash = c.money;
    pending[0] = 'flare';
    expect(buyEquipmentIntoCarried(c, pending)).toBe(false);
    expect(c.money).toBe(cash);
    expect(c.equipment.owned.flare).toBeUndefined();
    pending[0] = null;
    expect(buyEquipmentIntoCarried(c, pending)).toBe(true);
    expect(c.money).toBe(cash - 4300);
    expect(c.equipment.carried).toEqual(['product:crowbar', null, null, null, 'product:flare', null, null, 'product:repair']);
    expect(equipmentView(c).stock).toEqual([]);
  });

  it('preserves the used repair kit with five uses through save and extraction and refills it for ¥600', () => {
    const s = createSession(2);
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    buyEquipmentProducts(s.company, ['repair', 'repair', 'repair', 'flare']);
    equipFromBagToCarried(s.company, 'product:repair');
    moveCarriedSlot(s.company, 0, 7);
    equipFromBagToCarried(s.company, 'product:repair');
    equipFromBagToCarried(s.company, 'product:flare');
    expect(launch(s, offer.id)).toBe(true);
    expect(s.dive.loadout).toEqual(['product:repair', 'product:flare', null, null, null, null, null, 'product:repair']);
    damage(s.dive, 20);
    stepDive(s.dive, 0, [0, -5, 4], null, false, false, { toolSlot: 7, attack: true });
    stepDive(s.dive, 5, [0, -5, 4], null, false, false);
    expect(s.dive.combat.kits).toBe(5);
    expect(s.dive.loadout?.[7]).toBe('product:repair:5');
    expect(parseSave(toSave(s, true))?.equipment.carried).toEqual(s.dive.loadout);
    s.dive.phase = 'success';
    finishDive(s);
    expect(s.company.kits).toBe(2);
    expect(s.company.equipment.carried[0]).toBe('product:repair');
    expect(s.company.equipment.carried[7]).toBe('product:repair:5');
    const cash = s.company.money;
    expect(repairPortableEquipment(s.company)).toBe(600);
    expect(s.company.money).toBe(cash - 600);
    expect(s.company.equipment.carried[7]).toBe('product:repair');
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
    expect(s.company.equipment.autoRepair).toBe(true);
    s.company.equipment.autoRepair = false;
    buyEquipmentProduct(s.company, 'repair');
    equipFromBagToCarried(s.company, 'product:repair');
    moveCarriedSlot(s.company, 2, 7);
    upgradeEquipment(s.company, 'suit');
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(2);
    expect(applySave(fresh, data)).toEqual(data);
    expect(equipmentView(fresh.company)).toEqual(equipmentView(s.company));
    expect(parseSave({ ...data, equipment: { ...data.equipment, carried: ['product:repair'] } })?.equipment.carried)
      .toEqual(['product:repair', null, null, null, null, null, null, null]);
    const { autoRepair: _autoRepair, ...withoutAutoRepair } = data.equipment;
    expect(parseSave({ ...data, equipment: withoutAutoRepair })?.equipment.autoRepair).toBe(true);
    expect(parseSave({ ...data, equipment: { ...data.equipment, durability: { suit: 26, helmet: 25, oxygen: 20 } } })).toBeNull();
    const { equipment: _, ...legacy } = data;
    expect(applySave(fresh, legacy)).not.toBeNull();
    expect(equipmentView(fresh.company).gear.find(g => g.id === 'suit')?.level).toBe(2);
    expect(fresh.company.equipment.autoRepair).toBe(true);
  });

  it('allows buying over-limit or unbacked shell packs but blocks launch until fixed, and organizes 1-4 packs into 5-8 on dive entry', () => {
    const s = createSession(2), c = s.company;
    c.money = 500_000;
    const offer = s.board[0];
    s.selectedOfferId = offer.id;

    // Buying a shell pack without a shotgun succeeds in shop, but launch is blocked without spending fee.
    expect(buyEquipmentIntoCarried(c, [null, null, 'shellPack', null, null, null, null, null])).toBe(true);
    expect(validateCarriedShellPacks(c.equipment.carried)).toBe('missing-shotgun');
    const cashAfterFirstBuy = c.money;
    expect(launch(s, offer.id)).toBe(false);
    expect(s.screen).toBe('base');
    expect(c.money).toBe(cashAfterFirstBuy);

    // Buying a shotgun + 2 more shell packs (total 3) also succeeds in shop, and launch is blocked for >2 packs.
    expect(buyEquipmentIntoCarried(c, [null, null, null, 'shotgun', 'shellPack', 'shellPack', null, null])).toBe(true);
    expect(validateCarriedShellPacks(c.equipment.carried)).toBe('too-many-shell-packs');
    expect(launch(s, offer.id)).toBe(false);
    expect(s.screen).toBe('base');

    // Unequipping 1 pack makes configuration valid; entering water swaps 1-4 packs to 5-8 preserving other items' order.
    expect(unequipCarriedSlot(c, 5)).toBe(true);
    expect(validateCarriedShellPacks(c.equipment.carried)).toBeNull();
    c.equipment.carried = [
      'fixed:crowbar', 'product:shellPack', 'fixed:harpoon', 'product:shotgun',
      'product:flare', 'product:repair', 'product:shellPack', 'product:repair',
    ];
    expect(launch(s, offer.id)).toBe(true);
    expect(s.dive.loadout).toEqual([
      'fixed:crowbar', 'product:flare', 'fixed:harpoon', 'product:shotgun',
      'product:shellPack', 'product:repair', 'product:shellPack', 'product:repair',
    ]);
  });

  it('organizes shell packs placed in 1-4 by legacy saves into 5-8 upon entering water', () => {
    const s = createSession(3), c = s.company;
    c.money = 500_000;
    expect(buyEquipmentProducts(c, ['shotgun', 'shellPack'])).toBe(true);
    c.equipment.carried = ['fixed:crowbar', 'product:shellPack', 'product:shotgun', null, null, null, null, null];
    const saved = JSON.parse(JSON.stringify(toSave(s, true)));
    delete saved.equipment.legacyFixed;

    const restored = createSession(3);
    expect(applySave(restored, saved)).not.toBeNull();
    expect(restored.company.equipment.carried).toEqual([
      'fixed:crowbar', 'product:shellPack', 'product:shotgun', null, null, null, null, null,
    ]);
    const offer = restored.board[0];
    restored.selectedOfferId = offer.id;
    expect(launch(restored, offer.id)).toBe(true);
    expect(restored.dive.loadout).toEqual([
      'fixed:crowbar', null, 'product:shotgun', null, 'product:shellPack', null, null, null,
    ]);
  });

  it.each(['abort', 'oxygen', 'breach'] as const)('loses the carried copy and goggles on %s, preserving a warehouse backup', outcome => {
    const s = createSession(2), c = s.company;
    expect(equipmentView(c).stock).toEqual([]);
    expect(c.equipment.carried.every(key => key === null)).toBe(true);
    expect(buyEquipmentProducts(c, ['crowbar', 'crowbar', 'repair', 'goggles'])).toBe(true);
    expect(equipFromBagToCarried(c, 'product:crowbar')).toBe(true);
    expect(equipFromBagToCarried(c, 'product:repair')).toBe(true);
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    expect(launch(s, offer.id)).toBe(true);
    if (outcome === 'abort') abortDive(s);
    else {
      if (outcome === 'oxygen') s.dive.oxygen = 0;
      else damage(s.dive, s.dive.durability);
      stepDive(s.dive, 0, [0, -5, 4], null, false, false);
      finishDive(s);
    }
    expect(s.settlement?.outcome).toBe('failure');
    expect(c.equipment.carried.every(key => key === null)).toBe(true);
    expect(equipmentView(c).stock.map(item => item.key)).toEqual(['product:crowbar']);
    expect(c.equipment.gogglesSeconds).toBeNull();
    expect(c.kits).toBe(0);
  });
});
