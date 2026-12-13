import { describe, expect, it } from 'vitest';
import { ITEMS } from '../../data/config.ts';
import { createCompany } from '../economy.ts';
import {
  buyEquipmentProduct, buyEquipmentProducts, buyEquipmentIntoCarried, carriedRepairCost, CARRY_MAX, equipmentLimits,
  equipmentView, equipFromBagToCarried, moveCarriedSlot, NIGHT_VISION_MAX_SECONDS, repairAllEquipment,
  repairPortableEquipment, sellEquipmentItems, unequipCarriedSlot, upgradeEquipment,
} from '../equipment-bay.ts';
import { createDive, damage, registerRedDoor, repair, stepDive, storeInSafetyBox, toggleDiveNightVision } from '../dive.ts';
import { plain } from '../loot.ts';
import { publicDive, publicSession } from '../projection.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { abortDive, applyEquipmentCommand, createSession, finishDive, launch, cancelFailedLaunch, returnToBase, startDive } from '../session.ts';
import { validateCarriedLoadout } from '../shell-packs.ts';

describe('equipment bay', () => {
  it('prices twelve shells and keeps the partial pack through settlement, storage and reload', () => {
    const s = createSession(2), c = s.company;
    c.money = 200000;
    expect(buyEquipmentProducts(c,['shotgun','shellPack'])).toBe(true);
    expect(c.money).toBe(200000-48000-28800);
    const shotgunKey = equipmentView(c).stock.find(item => item.id === 'shotgun')!.key;
    expect(shotgunKey).toMatch(/^inst:shotgun:\d+$/);
    equipFromBagToCarried(c,shotgunKey);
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
    ['helmet', [360, 450, Infinity], [10000, 50000]],
    ['backpack', [15, 20, 25, 30, 35], [30000, 150000, 750000, 3750000]],
    ['oxygen', [360, 390, 420, 480, 540], [80000, 400000, 2000000, 5000000]],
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
    expect(equipmentLimits(c)).toMatchObject({ maxDurability: 87, lightSeconds: 306, oxygenSeconds: 292.5, capacityKg: 15 });
    c.equipment.durability = { suit: 0, helmet: 0, oxygen: 0 };
    expect(equipmentLimits(c)).toMatchObject({ maxDurability: 75, lightSeconds: 270, oxygenSeconds: 270 });
    c.money = 20_000_000;
    for (const [id, count] of [['suit', 4], ['helmet', 2], ['backpack', 4]] as const)
      for (let i = 0; i < count; i++) expect(upgradeEquipment(c, id)).toBe(true);
    expect(c.equipment.durability).toEqual({ suit: 25, helmet: 25, oxygen: 0 });
    expect(equipmentLimits(c)).toMatchObject({ maxDurability: 125, lightSeconds: Infinity, safetyBox: true });
  });

  it('repairs whole points in priority order, preserving cash below the price of one point', () => {
    const c = createCompany();
    c.equipment.durability = { suit: 0, helmet: 0, oxygen: 0 };
    c.money = 2360;
    expect(equipmentView(c).repairCost).toBe(6300);
    expect(repairAllEquipment(c)).toBe(2340);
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
    s.company.money = offer.fee + 900;
    expect(launch(s, offer.id)).toBe(true);
    expect(s.company.money).toBe(0);
    expect(s.dive.maxDurability).toBe(90);
    expect(cancelFailedLaunch(s)).toBe(true);
    expect(s.company.money).toBe(offer.fee + 900);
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
    const [firstRepair, secondRepair] = equipmentView(c).stock.filter(item => item.id === 'repair').map(item => item.key);
    expect(firstRepair).not.toBe(secondRepair);
    expect(equipFromBagToCarried(c, firstRepair)).toBe(true);
    expect(equipmentView(c).stock.filter(item => item.id === 'repair')).toHaveLength(1);
    expect(moveCarriedSlot(c, 0, 7)).toBe(true);
    expect(equipFromBagToCarried(c, secondRepair)).toBe(true);
    expect(equipFromBagToCarried(c, firstRepair)).toBe(false);
    expect(equipmentView(c).stock.filter(item => item.id === 'repair')).toHaveLength(0);
    expect(equipmentView(c).carried.map(item => item?.id ?? null)).toEqual([
      'repair', null, null, null, null, null, null, 'repair',
    ]);
    expect(unequipCarriedSlot(c, 7)).toBe(true);
    expect(equipmentView(c).stock.map(item => item.key)).toEqual([firstRepair]);
    expect(equipFromBagToCarried(c, 'fixed:crowbar')).toBe(false);
  });

  it('checks out all pending items in place or rejects the purchase without changing cash or slots', () => {
    const c = createCompany();
    const pending = Array<string | null>(CARRY_MAX).fill(null);
    pending[7] = 'repair';
    pending[4] = 'shockMine';
    buyEquipmentProduct(c, 'crowbar');
    const crowbarKey = equipmentView(c).stock.find(item => item.id === 'crowbar')!.key;
    equipFromBagToCarried(c, crowbarKey);
    const cash = c.money;
    pending[0] = 'shockMine';
    expect(buyEquipmentIntoCarried(c, pending)).toBe(false);
    expect(c.money).toBe(cash);
    expect(c.equipment.owned.shockMine).toBeUndefined();
    pending[0] = null;
    expect(buyEquipmentIntoCarried(c, pending)).toBe(true);
    expect(c.money).toBe(cash - 20_000);
    expect(c.equipment.carried).toEqual([crowbarKey, null, null, null, 'product:shockMine', null, null, 'inst:repair:2']);
    expect(equipmentView(c).stock).toEqual([]);
  });

  it('clamps legacy tool saves and refills only whole missing uses in carried order', () => {
    const s = createSession(2), c = s.company;
    expect(buyEquipmentIntoCarried(c, ['crowbar', 'repair', null, null, null, null, null, null])).toBe(true);
    const bar = c.equipment.carried[0]!, kit = c.equipment.carried[1]!;
    const items = c.equipment.instances!;
    expect([items[bar].uses, items[kit].uses]).toEqual([2, 4]);
    items[bar].uses = 3;
    items[kit].uses = 6;
    const restored = parseSave(toSave(s))!.equipment.instances!;
    expect([restored[bar].uses, restored[kit].uses]).toEqual([2, 4]);
    items[bar].uses = 0;
    expect(carriedRepairCost(c)).toBe(2000);
    items[kit].uses = 1;
    expect(carriedRepairCost(c)).toBe(2000 + 2700);
    c.money = 1500;
    applyEquipmentCommand(s, { action: 'equipment-repair-carried' });
    expect([c.money, items[bar].uses, items[kit].uses]).toEqual([500, 1, 1]);
    expect(equipmentView(c).carried[0]?.durabilityRatio).toBe(.5);
  });

  it('preserves remaining uses for individual repair kits through save and extraction and refills each use for ¥900', () => {
    const s = createSession(2);
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    buyEquipmentProducts(s.company, ['repair', 'repair', 'repair', 'shockMine']);
    const repairs = equipmentView(s.company).stock.filter(item => item.id === 'repair').map(item => item.key);
    equipFromBagToCarried(s.company, repairs[0]);
    moveCarriedSlot(s.company, 0, 7);
    equipFromBagToCarried(s.company, repairs[1]);
    equipFromBagToCarried(s.company, 'product:shockMine');
    expect(launch(s, offer.id)).toBe(true);
    expect(s.company.kits).toBe(1);
    expect(s.dive.loadout).toEqual([repairs[1], 'product:shockMine', null, null, null, null, null, repairs[0]]);
    expect(s.dive.combat.kits).toBe(4);
    damage(s.dive, 20);
    stepDive(s.dive, 0, [0, -5, 4], null, false, false, { toolSlot: 7, attack: true });
    stepDive(s.dive, 5, [0, -5, 4], null, false, false);
    expect(s.dive.combat.kits).toBe(3);
    expect(s.dive.loadout?.[7]).toBe(repairs[0]);
    const saved = parseSave(toSave(s, true));
    expect(saved?.equipment.carried).toEqual(s.dive.loadout);
    expect(saved?.equipment.instances?.[repairs[0]]?.uses).toBe(3);
    s.dive.phase = 'success';
    finishDive(s);
    expect(s.company.kits).toBe(3);
    expect(s.company.equipment.carried[0]).toBe(repairs[1]);
    expect(s.company.equipment.carried[7]).toBe(repairs[0]);
    expect(s.company.equipment.instances?.[repairs[0]]?.uses).toBe(3);
    expect(carriedRepairCost(s.company)).toBe(900);
    const cash = s.company.money;
    expect(repairPortableEquipment(s.company)).toBe(900);
    expect(s.company.money).toBe(cash - 900);
    expect(s.company.equipment.instances?.[repairs[0]]?.uses).toBe(4);
  });

  it('removes a spent repair kit from the dive, save and returned inventory', () => {
    const s = createSession(2);
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    buyEquipmentProducts(s.company, ['repair', 'repair']);
    const [key, spare] = equipmentView(s.company).stock.filter(item => item.id === 'repair').map(item => item.key);
    equipFromBagToCarried(s.company, key);
    s.company.equipment.instances![key].uses = 1;
    expect(launch(s, offer.id)).toBe(true);
    damage(s.dive, 20);
    const pos = [0, -5, 4] as const;
    stepDive(s.dive, 0, pos, null, false, false, { attack: true });
    expect(s.dive.loadout?.[0]).toBe(key);
    stepDive(s.dive, 5, pos, null, false, false);
    expect(s.dive.loadout?.[0]).toBeNull();
    const saved = parseSave(toSave(s, true));
    expect(saved?.equipment.instances?.[key]).toBeUndefined();
    expect(saved?.equipment.instances?.[spare]?.uses).toBe(4);
    s.dive.phase = 'success';
    finishDive(s);
    expect(s.company.kits).toBe(1);
    expect(equipmentView(s.company).stock.filter(item => item.id === 'repair').map(item => item.key)).toEqual([spare]);
  });

  it('saves and restores charges for a pre-instance repair kit through a dive', () => {
    const s = createSession(2);
    const c = s.company;
    c.kits = 1;
    c.equipment.carried[0] = 'product:repair';
    s.selectedOfferId = s.board[0].id;
    expect(launch(s, s.board[0].id)).toBe(true);
    damage(s.dive, 20);
    stepDive(s.dive, 0, [0, -5, 4], null, false, false, { attack: true });
    stepDive(s.dive, 5, [0, -5, 4], null, false, false);
    const saved = parseSave(toSave(s, true));
    expect(saved?.equipment.carried[0]).toBe('product:repair:3');
    expect(saved?.equipment.owned).toEqual({ 'repair:3': 1 });

    s.dive.phase = 'success';
    finishDive(s);
    expect(repairPortableEquipment(c)).toBe(900);
    expect(c.kits).toBe(1);
    expect(c.equipment.carried[0]).toBe('product:repair');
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
    const repairKey = equipmentView(s.company).stock.find(item => item.id === 'repair')!.key;
    equipFromBagToCarried(s.company, repairKey);
    moveCarriedSlot(s.company, 0, 7);
    upgradeEquipment(s.company, 'suit');
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(2);
    expect(applySave(fresh, data)).toEqual(data);
    expect(equipmentView(fresh.company)).toEqual(equipmentView(s.company));
    expect(parseSave({ ...data, equipment: { ...data.equipment, carried: [repairKey] } })?.equipment.carried)
      .toEqual([repairKey, null, null, null, null, null, null, null]);
    const { autoRepair: _autoRepair, instances: _inst, nextInstanceId: _next, nightVision: _nv, legacyFixed: _fixed, ...withoutNewFields } = data.equipment;
    const legacyCompatible = {
      ...data,
      equipment: { ...withoutNewFields, carried: ['fixed:crowbar', 'fixed:harpoon', 'product:repair', null, null, null, null, null] },
    };
    expect(parseSave(legacyCompatible)?.equipment.autoRepair).toBe(true);
    expect(parseSave(legacyCompatible)?.equipment.carried[2]).toBe('product:repair');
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
    expect(validateCarriedLoadout(c.equipment.carried)).toBe('missing-shotgun');
    const cashAfterFirstBuy = c.money;
    expect(launch(s, offer.id)).toBe(false);
    expect(s.screen).toBe('base');
    expect(c.money).toBe(cashAfterFirstBuy);

    // Buying a shotgun + 2 more shell packs (total 3) also succeeds in shop, and launch is blocked for >2 packs.
    expect(buyEquipmentIntoCarried(c, [null, null, null, 'shotgun', 'shellPack', 'shellPack', null, null])).toBe(true);
    expect(validateCarriedLoadout(c.equipment.carried)).toBe('too-many-shell-packs');
    expect(launch(s, offer.id)).toBe(false);
    expect(s.screen).toBe('base');

    // Unequipping 1 pack makes configuration valid; entering water swaps 1-4 packs to 5-8 preserving other items' order.
    expect(unequipCarriedSlot(c, 5)).toBe(true);
    expect(validateCarriedLoadout(c.equipment.carried)).toBeNull();
    c.equipment.carried = [
      'fixed:crowbar', 'product:shellPack', 'fixed:harpoon', 'product:shotgun',
      'product:shockMine', 'product:repair', 'product:shellPack', 'product:repair',
    ];
    expect(launch(s, offer.id)).toBe(true);
    expect(s.dive.loadout).toEqual([
      'fixed:crowbar', 'product:shockMine', 'fixed:harpoon', 'product:shotgun',
      'product:shellPack', 'product:repair', 'product:shellPack', 'product:repair',
    ]);
  });

  it('organizes shell packs placed in 1-4 by legacy saves into 5-8 upon entering water', () => {
    const s = createSession(3), c = s.company;
    c.money = 500_000;
    c.equipment.owned = { shotgun: 1, shellPack: 1 };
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

  it('depletes nightVisionSeconds vs lightSeconds mutually exclusively and auto-switches back to headlamp at 0', () => {
    const d = createDive(1, {
      contract: 'C', hasNightVision: true, nightVisionActive: true, nightVisionSeconds: 10,
      maxNightVisionSeconds: NIGHT_VISION_MAX_SECONDS, lightSeconds: 100,
    });
    expect(publicDive(d)).toMatchObject({ hasNightVision: true, nightVisionActive: true });
    expect(publicDive(d).nightVisionRatio).toBeCloseTo(10 / 360);

    // Above water: neither drains.
    stepDive(d, 5, [0, 0, 0], null, false, false);
    expect(d.nightVisionSeconds).toBe(10);
    expect(d.lightSeconds).toBe(100);

    // Underwater with NV active: only nightVisionSeconds drains, lightSeconds untouched.
    stepDive(d, 4, [0, -5, 4], null, false, false);
    expect(d.nightVisionSeconds).toBe(6);
    expect(d.lightSeconds).toBe(100);
    expect(d.nightVisionActive).toBe(true);

    // Draining NV to 0 auto-disables nightVisionActive without draining lightSeconds yet.
    stepDive(d, 10, [0, -5, 4], null, false, false);
    expect(d.nightVisionSeconds).toBe(0);
    expect(d.nightVisionActive).toBe(false);
    expect(d.lightSeconds).toBe(100);

    // Next step uses headlamp: lightSeconds drains, nightVisionSeconds stays 0.
    stepDive(d, 10, [0, -5, 4], null, false, false);
    expect(d.lightSeconds).toBe(90);
    expect(d.nightVisionSeconds).toBe(0);
  });

  it('buys goggles into one carried slot, repairs carried only, and clears on rescue', () => {
    const s = createSession(5), c = s.company;
    c.money = 500_000;
    const pending = ['crowbar', 'harpoon', 'shotgun', 'saw', 'repair', 'shockMine', 'shockMine', 'shockMine'];
    expect(buyEquipmentIntoCarried(c, [...pending.slice(0, 7), null])).toBe(true);
    const crowbarKey = c.equipment.carried[0]!;
    const harpoonKey = c.equipment.carried[1]!;
    const shotgunKey = c.equipment.carried[2]!;
    const sawKey = c.equipment.carried[3]!;
    const repairKey = c.equipment.carried[4]!;
    expect(shotgunKey).toMatch(/^inst:shotgun:\d+$/);
    expect(sawKey).toMatch(/^inst:saw:\d+$/);
    expect(repairKey).toMatch(/^inst:repair:\d+$/);

    // Buy a second saw into warehouse stock; warehouse wear must never be repaired by carriedRepairItems.
    expect(buyEquipmentProduct(c, 'saw')).toBe(true);
    const warehouseSawKey = equipmentView(c).stock.find(item => item.id === 'saw')!.key;
    c.equipment.instances![warehouseSawKey].seconds = 10;

    // Buy goggles via shop pending array.
    expect(buyEquipmentIntoCarried(c, [null, null, null, null, null, null, null, 'goggles'])).toBe(true);
    const gogglesKey = c.equipment.carried[7]!;
    expect(gogglesKey).toMatch(/^inst:goggles:\d+$/);
    expect(c.equipment.instances![gogglesKey]).toEqual({ id: 'goggles', seconds: NIGHT_VISION_MAX_SECONDS });

    // Simulate wear on carried items + nightVision, launch, extract safely, verify writeback & carried-only repair.
    c.equipment.instances![crowbarKey] = { id: 'crowbar', uses: 1 }; // missing 1 * 1000
    c.equipment.instances![harpoonKey] = { id: 'harpoon', ammo: 8 }; // missing 8 * 650 = 5200
    c.equipment.instances![shotgunKey].ammo = 5; // missing 3 * 2400 = 7200
    c.equipment.instances![sawKey].seconds = 60; // missing 4 * 1000 = 4000
    c.equipment.instances![repairKey].uses = 2; // missing 2 * 900 = 1800
    c.equipment.instances![gogglesKey].seconds = 340; // missing 20 * 25 = 500
    expect(carriedRepairCost(c)).toBe(1000 + 5200 + 7200 + 4000 + 1800 + 500);
    expect(equipmentView(c).carriedRepairCost).toBe(19700);

    // Launch injects carried instances & nightVision into Dive and CombatSandbox.
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    expect(launch(s, offer.id)).toBe(true);
    expect(s.dive.hasNightVision).toBe(true);
    expect(s.dive.nightVisionSeconds).toBe(340);
    expect(s.dive.combat.loaded + s.dive.combat.reserve).toBe(8);
    expect(s.dive.combat.shotgunLoaded + s.dive.combat.shotgunReserve).toBe(5);
    expect(s.dive.combat.sawSeconds).toBe(60);

    // Fire 1 harpoon bolt, drain 10s night vision underwater, then extract safely -> writes back remaining values.
    expect(toggleDiveNightVision(s.dive)).toBe(true);
    stepDive(s.dive, 10, [0, -5, 4], null, false, false, { toolSlot: 1, attack: true });
    const nv = publicDive(s.dive);
    expect(nv.loadout?.[7]?.durabilityRatio).toBe(nv.nightVisionRatio);
    expect(parseSave(toSave(s))?.equipment.instances?.[gogglesKey].seconds).toBe(330);
    s.dive.phase = 'success';
    finishDive(s);
    expect(c.equipment.instances![harpoonKey]?.ammo).toBe(7);
    expect(c.equipment.instances![gogglesKey].seconds).toBe(330);
    expect(carriedRepairCost(c)).toBe(19700 + 650 + 250);

    // Execute repair via session command back at base; warehouseSawKey must stay untouched at 10s.
    expect(returnToBase(s)).toBe(true);
    const cashBeforeRepair = c.money;
    applyEquipmentCommand(s, { action: 'equipment-repair-carried' });
    expect(c.money).toBe(cashBeforeRepair - (19700 + 650 + 250));
    expect(c.equipment.instances![harpoonKey].ammo).toBe(16);
    expect(carriedRepairCost(c)).toBe(0);
    expect(c.equipment.instances![gogglesKey].seconds).toBe(360);
    expect(c.equipment.instances![crowbarKey].uses).toBe(2);
    expect(c.equipment.instances![shotgunKey].ammo).toBe(8);
    expect(c.equipment.instances![sawKey].seconds).toBe(64);
    expect(c.equipment.instances![repairKey].uses).toBe(4);
    expect(c.equipment.instances![warehouseSawKey].seconds).toBe(10);

    // An empty crossbow is refilled by the exact number of missing bolts.
    c.equipment.instances![harpoonKey].ammo = 0;
    const cashBeforeRefill = c.money;
    expect(carriedRepairCost(c)).toBe(10400);
    applyEquipmentCommand(s, { action: 'equipment-repair-carried' });
    expect(c.money).toBe(cashBeforeRefill - 10400);
    expect(c.equipment.instances![harpoonKey].ammo).toBe(16);

    // Emergency rescue clears carried gear and night vision while preserving warehouse stock.
    s.selectedOfferId = s.board[0].id;
    expect(launch(s, s.board[0].id)).toBe(true);
    s.dive.phase = 'failure';
    s.dive.failure = 'oxygen';
    finishDive(s);
    expect(c.equipment.instances![gogglesKey]).toBeUndefined();
    expect(equipmentView(c).stock.some(item => item.id === 'goggles')).toBe(false);
    expect(c.equipment.carried.every(key => key === null)).toBe(true);
    expect(c.equipment.instances![shotgunKey]).toBeUndefined();
    expect(c.equipment.instances![sawKey]).toBeUndefined();
    expect(c.equipment.instances![repairKey]).toBeUndefined();
    expect(c.equipment.instances![warehouseSawKey].seconds).toBe(10);
  });

  it('migrates dedicated-slot saves and keeps intentionally stowed goggles out of the dive', () => {
    const s = createSession(2), c = s.company;
    const data = toSave(s);
    const goggles = { key: 'inst:goggles:3', seconds: 420 };
    const legacy = { ...data, equipment: { ...data.equipment, nightVision: goggles } };
    expect(parseSave(legacy)?.equipment).toMatchObject({
      carried: [goggles.key, null, null, null, null, null, null, null],
      instances: { [goggles.key]: { id: 'goggles', seconds: 360 } },
      nextInstanceId: 4,
    });
    const full = Array<string>(CARRY_MAX).fill('product:lance');
    const fullSave = { ...legacy, equipment: { ...legacy.equipment, carried: full, owned: { lance: CARRY_MAX } } };
    expect(parseSave(fullSave)?.equipment).toMatchObject({
      carried: full, instances: { [goggles.key]: { id: 'goggles', seconds: 360 } },
    });
    expect(parseSave({
      ...data, equipment: { ...data.equipment, gogglesSeconds: 123, carried: [null, 'product:goggles'] },
    })?.equipment).toMatchObject({
      carried: [null, 'inst:goggles:1', null, null, null, null, null, null],
      instances: { 'inst:goggles:1': { id: 'goggles', seconds: 123 } },
      nextInstanceId: 2,
    });
    const stowed = { ...legacy, equipment: { ...legacy.equipment, nightVision: { ...goggles, stowed: true } } };
    expect(applySave(s, stowed)?.equipment.carried[0]).toBeNull();
    expect(equipmentView(s.company).stock[0]).toMatchObject({ key: goggles.key, durabilityRatio: 1 });
    const offer = s.board[0];
    s.selectedOfferId = offer.id;
    expect(launch(s, offer.id)).toBe(true);
    expect(toggleDiveNightVision(s.dive)).toBe(false);
    expect(toSave(s).equipment.instances?.[goggles.key].seconds).toBe(360);
    abortDive(s);
    expect(equipmentView(s.company).stock[0]?.key).toBe(goggles.key);
  });

  it('keeps separately purchased goggles and blocks an invalid launch before charging', () => {
    const s = createSession(2), c = s.company;
    c.money = 500_000;
    expect(buyEquipmentIntoCarried(c, ['goggles', null, null, null, null, null, null, 'goggles'])).toBe(true);
    expect(c.money).toBe(450_000);
    const first = c.equipment.carried[0]!, second = c.equipment.carried[7]!;
    expect(first).not.toBe(second);
    const packs = Array<string>(3).fill('product:shellPack');
    expect(validateCarriedLoadout([first, second, ...packs])).toBe('missing-shotgun');
    expect(validateCarriedLoadout([first, second, 'inst:shotgun:9', ...packs])).toBe('too-many-shell-packs');
    expect(validateCarriedLoadout(c.equipment.carried)).toBe('too-many-goggles');
    expect(startDive(s, 'C', 500)).toBe(false);
    expect(c.money).toBe(450_000);
    expect(c.equipment.carried[7]).toBe(second);
    c.equipment.instances![first].seconds = 180;
    c.equipment.instances![second].seconds = 360;
    expect(unequipCarriedSlot(c, 7)).toBe(true);
    expect(equipFromBagToCarried(c, second)).toBe(true);
    expect(c.equipment.carried[1]).toBe(second);
    expect(unequipCarriedSlot(c, 1)).toBe(true);
    expect(parseSave(toSave(s))?.equipment.instances).toEqual({
      [first]: { id: 'goggles', seconds: 180 }, [second]: { id: 'goggles', seconds: 360 },
    });
    expect(startDive(s, 'C', 500)).toBe(true);
    expect(s.dive.nightVisionSeconds).toBe(180);
    stepDive(s.dive, 0, [0, -5, 4], null, false, false, { attack: true });
    expect(s.dive.nightVisionActive).toBe(true);
    abortDive(s);
    expect(c.equipment.instances).toEqual({ [second]: { id: 'goggles', seconds: 360 } });
  });

  it('omits the depleted crowbar from the live save and successful return, preserving the warehouse backup', () => {
    const s = createSession(2), c = s.company;
    c.money = 200000;
    expect(buyEquipmentProducts(c, ['crowbar', 'crowbar'])).toBe(true);
    const [carried, backup] = equipmentView(c).stock.map(item => item.key);
    expect(equipFromBagToCarried(c, carried)).toBe(true);
    c.equipment.instances![carried].uses = 1;
    expect(startDive(s, 'C')).toBe(true);
    const d = s.dive, pos = [0, -1, 0] as const;
    const door = registerRedDoor(d, 'test-door', [0, -1, -1]);
    for (let i = 0; i < 22; i++) stepDive(d, .2, pos, { type: 'red-door', id: door.id }, false, true);
    expect(door.locked).toBe(false);
    expect(toSave(s).equipment.instances[carried]).toBeUndefined();
    d.phase = 'success';
    finishDive(s);
    expect(c.equipment.carried).not.toContain(carried);
    expect(c.equipment.instances![carried]).toBeUndefined();
    expect(equipmentView(c).stock.map(item => item.key)).toEqual([backup]);
  });

  it.each(['abort', 'oxygen', 'breach'] as const)('loses the carried copy and goggles on %s, preserving a warehouse backup', outcome => {
    const s = createSession(2), c = s.company;
    expect(equipmentView(c).stock).toEqual([]);
    expect(c.equipment.carried.every(key => key === null)).toBe(true);
    expect(buyEquipmentProducts(c, ['crowbar', 'crowbar', 'repair', 'goggles'])).toBe(true);
    const crowbars = equipmentView(c).stock.filter(item => item.id === 'crowbar').map(item => item.key);
    const gogglesKey = equipmentView(c).stock.find(item => item.id === 'goggles')!.key;
    expect(equipFromBagToCarried(c, gogglesKey)).toBe(true);
    expect(equipFromBagToCarried(c, crowbars[0])).toBe(true);
    expect(equipFromBagToCarried(c, equipmentView(c).stock.find(item => item.id === 'repair')!.key)).toBe(true);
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
    expect(equipmentView(c).stock.map(item => item.key)).toEqual([crowbars[1]]);
    expect(c.equipment.instances![gogglesKey]).toBeUndefined();
    expect(c.kits).toBe(0);
  });
});
