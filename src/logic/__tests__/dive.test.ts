import { ARSENAL } from '../../data/combat-arsenal.ts';
import { SUB_DIVE } from '../../data/room-modules.ts';
import { expect, it } from 'vitest';
import { COMBAT, CONTAINER_LIMITS, CONTRACTS, CONTRACT_ORDER, ITEMS, RULES, STAMINA, TEST_SUPPLEMENT, TUNING } from '../../data/config.ts';
import { CHEST_BERTHS, MONSTER_DENS, OBJECT_TUNING, ORDINARY_BERTHS, PLATINUM_BERTHS, RUBY_BERTHS, SAFE_BERTHS, type Point } from '../../data/ship.ts';
import { activeDiveTool, canSprint, containerCenter, createDive, createTutorialGates, damage, defaultPickupItem, dropItem, flyingLootPosition, inspectCollectible, inspectLoadoutTool, nearbyGroundItems, registerRedDoor, repair, sceneValue, stepDive, swapLoadoutSlots, targetAt } from '../dive.ts';
import { publicDive } from '../projection.ts';
import { stepCombat } from '../combat.ts';
import { addItem, bagValue } from '../inventory.ts';
import { faceValue, plain } from '../loot.ts';
import { createOpening } from '../opening.ts';
import { itemLift } from '../placement.ts';

const ids = (berths: { id: string }[]) => berths.map(b => b.id);
const count = (d: ReturnType<typeof createDive>, kind: string) => d.containers.filter(c => c.kind === kind && !c.test).length;

it('normal A layouts and the separately switchable supplement respect the container caps', () => {
  for (let seed = 0; seed < 50; seed++) {
    const normal = createDive(seed, false), test = createDive(seed, true);
    expect(count(normal, 'bronze')).toBeGreaterThanOrEqual(CONTRACTS.A.bronze[0]);
    expect(count(normal, 'bronze')).toBeLessThanOrEqual(CONTRACTS.A.bronze[1]);
    expect(count(normal, 'gold')).toBeLessThanOrEqual(CONTRACTS.A.gold[1]);
    expect(normal.containers.some(c => ['safe', 'ruby'].includes(c.kind))).toBe(false);
    expect(test.containers.filter(c => !c.test)).toEqual(normal.containers);
    expect(test.containers.filter(c => c.test).map(c => c.kind)).toEqual(TEST_SUPPLEMENT);
    for (const [kind, limit] of Object.entries(CONTAINER_LIMITS)) expect(test.containers.filter(c => c.kind === kind).length).toBeLessThanOrEqual(limit);
  }
});
it('the legacy dive spawns on authorized berths, bounded by its existing capacity', () => {
  for (const id of CONTRACT_ORDER) {
    const rule = CONTRACTS[id];
    for (let seed = 0; seed < 60; seed++) {
      const d = createDive(seed, { contract: id, supplement: false });
      expect(d.contract).toBe(id);
      const ordinary = count(d, 'small') + count(d, 'locker');
      expect(ordinary).toBeLessThanOrEqual(Math.min(rule.ordinary[1], ORDINARY_BERTHS.length));
      for (const kind of ['bronze', 'gold', 'platinum', 'safe', 'ruby'] as const)
        expect(count(d, kind), `${id} ${kind}`).toBeLessThanOrEqual(rule[kind][1]);
      expect(count(d, 'gold')).toBeLessThanOrEqual(CONTAINER_LIMITS.gold);
      expect(count(d, 'platinum')).toBeLessThanOrEqual(CONTAINER_LIMITS.platinum);
      for (const c of d.containers) {
        if (c.kind === 'small' || c.kind === 'locker')
          expect(ORDINARY_BERTHS.some(b => b.id === c.id && b.kind === c.kind)).toBe(true);
        if (c.kind === 'gold') expect(ids(CHEST_BERTHS.filter(b => b.gold))).toContain(c.id);
        if (c.kind === 'bronze') expect(ids(CHEST_BERTHS)).toContain(c.id);
        if (c.kind === 'platinum') expect(ids(PLATINUM_BERTHS)).toContain(c.id);
        if (c.kind === 'safe') expect(ids(SAFE_BERTHS)).toContain(c.id);
        if (c.kind === 'ruby') expect(ids(RUBY_BERTHS)).toContain(c.id);
      }
      expect(new Set(d.containers.map(c => c.id)).size).toBe(d.containers.length);
    }
  }
});
it('probability-gated safes and ruby chests appear on some dives and not others', () => {
  const seen = (id: 'S' | 'SS', kind: string) => {
    let n = 0;
    for (let seed = 0; seed < 200; seed++) if (count(createDive(seed, { contract: id, supplement: false }), kind)) n++;
    return n;
  };
  expect(seen('S', 'safe')).toBeGreaterThan(60);
  expect(seen('S', 'safe')).toBeLessThan(140);
  expect(seen('SS', 'ruby')).toBeGreaterThan(20);
  expect(seen('SS', 'ruby')).toBeLessThan(90);
  expect(seen('SS', 'safe')).toBe(200);
});
it('limits free contract ordinary containers to white and blue', () => {
  const qualities = new Set<string>();
  for (let seed = 0; seed < 200; seed++) {
    for (const c of createDive(seed, { contract: 'C' }).containers) {
      if (c.kind === 'small' || c.kind === 'locker')
        for (const loot of c.contents) qualities.add(ITEMS[loot.id].quality);
    }
  }
  expect(qualities).toEqual(new Set(['white', 'blue']));
});
it('launches all chest loot once at half lid, excludes it from F, G and aim for 0.9 s, then lets F take it', () => {
  const d = createDive(1, true), c = d.containers.find(c => c.id === 'test-small')!;
  d.containers = [c];
  c.contents = [plain('watch'), plain('knife')];
  const target = { type: 'container', id: c.id } as const;
  const [x, y, z] = c.pos;
  const atChest: Point = [x, y + 0.4, z - 0.9];
  const launchTime = TUNING.lidSeconds / 2;
  stepDive(d, launchTime - .01, atChest, target, true, true);
  expect(c.opening.done).toBe(true);
  expect(d.flyingLoot).toHaveLength(0);
  const value = sceneValue(d);
  stepDive(d, .011, atChest, null, false, false);
  expect(d.flyingLoot).toHaveLength(2);
  const [flight] = d.flyingLoot;
  const [fx, fy, fz] = flyingLootPosition(flight);
  const position: Point = [fx, fy, fz - 0.7];
  d.ground = [...d.ground, { ...plain('chip'), uid: 'other', pos: [fx, fy, fz - 1], taken: false }];
  expect(targetAt(d, position, Math.PI, 0)?.type).not.toBe('item');
  expect(nearbyGroundItems(d, position).map(i => i.uid)).toEqual(['other']);
  stepDive(d, .4, position, null, false, true, { yaw: Math.PI, pitch: 0 });
  expect(d.bag.items).toHaveLength(0);
  expect(d.selectedPickupUid).toBe('other');
  d.ground = d.ground.filter(i => i.uid !== 'other');
  stepDive(d, .498, atChest, null, false, false, { takeAll: true });
  expect(d.bag.items).toHaveLength(0);
  expect(d.flyingLoot).toHaveLength(2);
  expect(sceneValue(d)).toBe(value);
  stepDive(d, .002, atChest, null, false, false);
  expect(d.flyingLoot).toHaveLength(0);
  expect(d.ground.filter(i => i.uid.startsWith(c.id))).toHaveLength(2);
  expect(sceneValue(d)).toBe(value);
  const item = defaultPickupItem(nearbyGroundItems(d, atChest), faceValue)!;
  expect(d.selectedPickupUid).toBe(item.uid);
  stepDive(d, .1, atChest, null, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual([item.id]);
});
it('a single locker press completes opening immediately and starts the door animation', () => {
  const d = createDive(1, true), c = d.containers.find(c => c.id === 'test-locker')!;
  stepDive(d, 0.01, [0, -30, 0], { type: 'container', id: c.id }, false, true);
  expect(c.opening.done).toBe(true);
  expect(c.opening.progress).toBe(1);
  expect(c.lid).toBeGreaterThan(0);
  expect(c.lid).toBeLessThan(1);
  stepDive(d, TUNING.lidSeconds, [0, -30, 0], null, false, false);
  expect(c.lid).toBe(1);
});
it('a full bag leaves an item that is not worth more than the cheapest one in the world', () => {
  const d = createDive(1);
  for (let i = 0; i < RULES.slots; i++) addItem(d.bag, plain('knife'));
  d.ground = [{ ...plain('chip'), uid: 'cheap', pos: [0, -24, 1], taken: false }];
  stepDive(d, 0.1, [0, -24, 0], null, false, true);
  expect(d.full).toBe(true);
  expect(d.ground[0].taken).toBe(false);
  expect(d.notice).toBe(null);
});
it('a full bag swaps out its cheapest item for a pricier one and leaves the old one on the spot', () => {
  const d = createDive(1);
  for (let i = 0; i < RULES.slots - 1; i++) addItem(d.bag, plain('telescope'));
  addItem(d.bag, plain('watch'));
  d.ground = [{ ...plain('amber'), uid: 'better', pos: [1, -24, 0], taken: false }];
  stepDive(d, 0.1, [0, -24, 0], { type: 'item', id: 'better' }, false, true);
  expect(d.bag.items).toHaveLength(RULES.slots);
  expect(d.bag.items.map(i => i.id)).toContain('amber');
  expect(d.bag.items.map(i => i.id)).not.toContain('watch');
  const left = d.ground.filter(i => !i.taken);
  expect(left.map(i => i.id)).toEqual(['watch']);
  expect(left[0].pos).toEqual([1, -24, 0]);
  expect(d.notice).toEqual({
    dropped: { id: 'watch', antique: false, price: 1500 }, taken: { id: 'amber', antique: false, price: 25000 },
  });
  expect(d.full).toBe(false);
  // 提示只停留一小段时间。
  stepDive(d, TUNING.noticeSeconds + 0.1, [0, -24, 0], null, false, false);
  expect(d.notice).toBe(null);
});
it('G takes everything in reach, most valuable first, through the same swap rule as F', () => {
  const d = createDive(1);
  d.ground = [
    { ...plain('knife'), uid: 'a', pos: [1, -24, 0], taken: false },
    { ...plain('seal'), uid: 'b', pos: [0, -24, 1], taken: false },
    { ...plain('ruby'), uid: 'far', pos: [40, -24, 0], taken: false },
  ];
  stepDive(d, 0.1, [0, -24, 0], null, false, false, { takeAll: true });
  expect(d.bag.items.map(i => i.id)).toEqual(['seal', 'knife']);
  expect(d.ground.find(i => i.uid === 'far')!.taken).toBe(false);
  // 满包时 G 也只换进更值钱的。
  const full = createDive(1);
  for (let i = 0; i < RULES.slots; i++) addItem(full.bag, plain('telescope'));
  full.ground = [
    { ...plain('knife'), uid: 'cheap', pos: [1, -24, 0], taken: false },
    { ...plain('clipper'), uid: 'rich', pos: [0, -24, 1], taken: false },
  ];
  stepDive(full, 0.1, [0, -24, 0], null, false, false, { takeAll: true });
  expect(full.bag.items).toHaveLength(RULES.slots);
  expect(full.bag.items.filter(i => i.id === 'clipper')).toHaveLength(1);
  expect(full.ground.find(i => i.uid === 'cheap')!.taken).toBe(false);
  expect(full.ground.filter(i => !i.taken && i.id === 'telescope')).toHaveLength(1);
});
it('G does not reach loot through a deck', () => {
  const d = createDive(1);
  d.ground = [{ ...plain('ruby'), uid: 'below', pos: [20, -26, 0], taken: false }];
  stepDive(d, 0.1, [20, -24, 0], null, false, false, { takeAll: true });
  expect(d.bag.items).toHaveLength(0);
});
it('dropping leaves the item in the world where it can be picked up again', () => {
  const d = createDive(1);
  d.ground = [];
  addItem(d.bag, plain('knife')); addItem(d.bag, plain('seal'));
  const dropped = dropItem(d, 0, [5, -30, 0])!;
  expect(dropped.id).toBe('knife');
  expect(d.bag.items.map(i => i.id)).toEqual(['seal']);
  expect(Math.hypot(dropped.pos[0] - 5, dropped.pos[2])).toBeLessThan(1);
  expect(dropItem(d, 7, [5, -30, 0])).toBe(null);
  stepDive(d, 0.1, [5, -30, 0], { type: 'item', id: dropped.uid }, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual(['seal', 'knife']);
});
it('oxygen starts in water, continues without input, and rescue clears the bag', () => {
  const d = createDive(1);
  addItem(d.bag, plain('ruby'));
  stepDive(d, 10, SUB_DIVE.spawn, null, false, false);
  expect(d.oxygen).toBe(350);
  stepDive(d, 250, [0, -1, 4], null, false, false);
  expect(d.oxygen).toBe(100);
  stepDive(d, 100, [0, -1, 4], null, false, false);
  expect(d.phase).toBe('failure');
  expect(d.failure).toBe('oxygen');
  expect(d.bag.items).toHaveLength(0);
  expect(bagValue(d.bag)).toBe(0);
});
it('equipment breach is the same single failure: rescue, bag lost, oxygen untouched', () => {
  const d = createDive(1);
  addItem(d.bag, plain('seal'));
  stepDive(d, 1, [0, -5, 4], null, false, false);
  const oxygen = d.oxygen;
  damage(d, 30);
  expect(d.durability).toBe(70);
  expect(d.oxygen).toBe(oxygen);
  expect(repair(d, 50)).toBe(30);
  expect(d.durability).toBe(d.maxDurability);
  damage(d, 500);
  stepDive(d, 0.1, [0, -5, 4], null, false, false);
  expect(d.phase).toBe('failure');
  expect(d.failure).toBe('breach');
  expect(d.bag.items).toHaveLength(0);
});
it('only sprinting drains stamina; it recovers after a pause and locks out when empty', () => {
  const d = createDive(1);
  // 超重不耗体力。
  for (let i = 0; i < RULES.slots; i++) addItem(d.bag, plain('clipper'));
  for (let i = 0; i < 100; i++) stepDive(d, 0.1, [0, -5, 4], null, false, false);
  expect(d.stamina).toBe(STAMINA.max);
  for (let i = 0; i < 20; i++) stepDive(d, 0.1, [0, -5, 4], null, false, false, { sprinting: true });
  expect(d.stamina).toBeCloseTo(STAMINA.max - STAMINA.drainPerSecond * 2);
  for (let i = 0; i < 200 && canSprint(d); i++) stepDive(d, 0.1, [0, -5, 4], null, false, false, { sprinting: true });
  expect(d.stamina).toBe(0);
  expect(canSprint(d)).toBe(false);
  const oxygenBefore = d.oxygen;
  stepDive(d, 0.1, [0, -5, 4], null, false, false, { sprinting: true });
  expect(d.oxygen).toBeCloseTo(oxygenBefore - 0.1);
  // 松手后先等一会儿再回复，回到门槛才能再加速。
  for (let i = 0; i < 5; i++) stepDive(d, 0.1, [0, -5, 4], null, false, false);
  expect(d.stamina).toBe(0);
  for (let i = 0; i < 400 && !canSprint(d); i++) stepDive(d, 0.1, [0, -5, 4], null, false, false);
  expect(d.stamina).toBeGreaterThanOrEqual(STAMINA.resumeAt);
  expect(d.phase).toBe('playing');
});
it('blocks interaction during stun without stopping oxygen or the stun timer', () => {
  const d = createDive(1);
  d.combat.stun = 1.2;
  const hatch = { type: 'boat', id: 'boat' } as const;
  stepDive(d, 0.2, SUB_DIVE.extraction, hatch, true, true, { toolSlot: 1, sprinting: true });
  expect(d.phase).toBe('playing');
  expect(d.combat.stun).toBeCloseTo(1);
  expect(d.oxygen).toBeCloseTo(d.maxOxygen - 0.2);
  stepDive(d, 1, SUB_DIVE.extraction, hatch, true, false);
  stepDive(d, 0.1, SUB_DIVE.extraction, hatch, true, true);
  expect(d.phase).toBe('success');
});

it('can leave immediately, but cannot extract remotely; success preserves loot and stops the clock', () => {
  const d = createDive(1);
  addItem(d.bag, plain('telescope'));
  stepDive(d, 1, [50, -30, 0], { type: 'boat', id: 'boat' }, false, true);
  expect(d.phase).toBe('playing');
  stepDive(d, 1, SUB_DIVE.extraction, { type: 'boat', id: 'boat' }, false, true);
  expect(d.phase).toBe('success');
  expect(bagValue(d.bag)).toBe(5000);
  const oxygen = d.oxygen;
  stepDive(d, 600, SUB_DIVE.extraction, null, false, false);
  expect(d.oxygen).toBe(oxygen);
  const fresh = createDive(2);
  stepDive(fresh, 0.1, SUB_DIVE.spawn, { type: 'boat', id: 'boat' }, false, true);
  expect(fresh.phase).toBe('playing');
  stepDive(fresh, 0.1, SUB_DIVE.extraction, { type: 'boat', id: 'boat' }, false, true);
  expect(fresh.phase).toBe('success');
});
it('shares two crowbar uses between safes and red doors, while ruby chests and swings stay free', () => {
  const d = createDive(1, { contract: 'SS', loadout: ['fixed:crowbar'] });
  d.combat.monsters.length = 0;
  const safe = d.containers.find(c => c.kind === 'safe')!;
  const pos: Point = [0, -1, 0];
  const open = (target: NonNullable<typeof d.target>) => {
    for (let i = 0; i <= 21; i++) stepDive(d, 0.2, pos, target, false, true);
  };
  const first = registerRedDoor(d, 'first', [0, -1, -1]);
  const second = registerRedDoor(d, 'second', [0, -1, -1]);
  const crowbar = d.slotInstances!['fixed:crowbar'];
  expect(crowbar.uses).toBe(2);
  stepDive(d, 0.2, pos, null, false, false, { attack: true });
  expect(d.combat.swing).toBeGreaterThan(0);
  expect(crowbar.uses).toBe(2);
  open({ type: 'container', id: safe.id });
  expect(safe.opening.done).toBe(true);
  expect(crowbar.uses).toBe(1);
  open({ type: 'red-door', id: first.id });
  open({ type: 'red-door', id: first.id });
  expect(first.locked).toBe(false);
  expect(registerRedDoor(d, first.id, first.pos)).toBe(first);
  expect(crowbar.uses).toBe(0);
  expect(d.loadout?.[0]).toBeNull();
  expect(d.slotInstances!['fixed:crowbar']).toBeUndefined();
  expect(d.combat.hand).toBe('empty');
  open({ type: 'red-door', id: second.id });
  expect(second.locked).toBe(true);
  expect(second.opening.progress).toBe(0);
  expect(crowbar.uses).toBe(0);
  const ruby = { ...safe, id: 'ruby-chest', kind: 'ruby' as const, lid: 0, opening: createOpening() };
  d.containers.push(ruby);
  open({ type: 'container', id: ruby.id });
  expect(ruby.opening.done).toBe(true);
});

it('gates safes and red doors and projects a missing-crowbar prompt from the red door tap', () => {
  const d = createDive(7, { contract: 'SS', loadout: [null, null, null, null] });
  const safe = d.containers.find(c => c.kind === 'safe')!;
  const pos: Point = [0, -1, 0];
  d.ground = [];
  const redDoor = registerRedDoor(d, 'treasure-door', [0, -1, -1.2]);
  stepDive(d, 0.2, pos, { type: 'container', id: safe.id }, false, true);
  expect(safe.opening.started).toBe(false);
  expect(publicDive(d).redDoorPrompt).toBeNull();
  const target = targetAt(d, pos, 0, 0);
  expect(target).toEqual({ type: 'red-door', id: redDoor.id });
  expect(targetAt(d, [0, -1, .01], 0, 0)).not.toEqual(target);
  expect(targetAt(d, pos, Math.PI, 0)).not.toEqual(target);
  stepDive(d, 0.2, pos, target, false, true);
  expect(redDoor.opening.started).toBe(false);
  expect(publicDive(d).redDoorPrompt).toBe('似乎需要使用撬棍才能打开');
  stepDive(d, 0.2, pos, null, false, false);
  expect(publicDive(d).redDoorPrompt).toBeNull();
});

it('paces red-door taps and consumes the equipped crowbar before checking reserve slots in order', () => {
  const early = 'inst:crowbar:1', held = 'inst:crowbar:2', later = 'inst:crowbar:3';
  const d = createDive(1, { loadout: [null, held, null, null, early, later], instances: {
    [held]: { id: 'crowbar', uses: 1 }, [early]: { id: 'crowbar', uses: 2 }, [later]: { id: 'crowbar', uses: 2 },
  } });
  const pos: Point = [0, -1, 0];
  const door = registerRedDoor(d, 'door', [0, -1, -1]);
  const tap = (dt: number, pressed = true) => stepDive(d, dt, pos, { type: 'red-door', id: door.id }, true, pressed);
  stepDive(d, 0, pos, null, false, false, { toolSlot: 1 });
  tap(0);
  expect(door.opening.progress).toBeCloseTo(.05);
  tap(.1);
  expect(door.opening.progress).toBeCloseTo(.047);
  tap(.1);
  expect(door.opening.progress).toBeCloseTo(.097);
  tap(1, false);
  expect(door.opening.progress).toBeCloseTo(.067);
  for (let i = 0; i < 13; i++) tap(.2);
  expect(door.locked).toBe(true);
  expect(d.slotInstances![held].uses).toBe(1);
  for (let i = 0; i < 8; i++) tap(.2);
  expect(door.locked).toBe(false);
  expect(d.loadout![1]).toBeNull();
  expect(d.slotInstances![held]).toBeUndefined();
  const safeDive = createDive(1, { contract: 'SS', loadout: d.loadout!, instances: d.slotInstances! });
  const safe = safeDive.containers.find(c => c.kind === 'safe')!;
  for (let i = 0; i <= 21; i++) stepDive(safeDive, .2, pos, { type: 'container', id: safe.id }, false, true);
  expect(safe.opening.done).toBe(true);
  expect(safeDive.slotInstances![early].uses).toBe(1);
  expect(safeDive.slotInstances![later].uses).toBe(2);
});

it('clears legacy aggro only on confirmed extraction, before the combat step can bite', () => {
  const d = createDive(1, { contract: 'SS', tutorialMode: true });
  d.tutorialGates = createTutorialGates();
  const hatch = SUB_DIVE.extraction;
  const target = { type: 'boat', id: 'boat' } as const;
  const monster = d.combat.monsters[0];
  monster.pos = hatch;
  monster.home = hatch;
  d.combat.monsters.splice(1);
  monster.state = 'chase';
  monster.bite = 1;
  stepDive(d, .1, hatch, target, false, false);
  stepDive(d, .1, hatch, target, false, true);
  expect(d.phase).toBe('playing');
  expect(monster.state).toBe('chase');
  d.tutorialGates.allowExtract = true;
  monster.bite = 0;
  stepDive(d, .1, hatch, target, false, true);
  expect(d.phase).toBe('success');
  expect(monster.state).toBe('return');
  expect(d.damageTaken).toBe(0);
  for (let i = 0; i < 20; i++) expect(stepCombat(d.combat, .1, hatch)).toBe(0);
});
it('selection cannot reach loot through a deck', () => {
  const d = createDive(1);
  d.ground = [{ ...plain('ruby'), uid: 'below', pos: [20, -26, 0], taken: false }];
  expect(targetAt(d, [20, -24, 0], 0, -Math.PI / 2)).toBe(null);
});
it('scene value rises with the contract tier', () => {
  const mean = (id: 'C' | 'A' | 'SSS') => {
    let sum = 0;
    for (let seed = 0; seed < 200; seed++) sum += sceneValue(createDive(seed, { contract: id, supplement: false }));
    return sum / 200;
  };
  const c = mean('C'), a = mean('A'), sss = mean('SSS');
  expect(a).toBeGreaterThan(c);
  expect(sss).toBeGreaterThan(a);
});
it('an angler wears down equipment, not oxygen, and enough bites end in the same rescue', () => {
  const d = createDive(1, { contract: 'A' });
  addItem(d.bag, plain('seal'));
  // 站在巢所在的舱室里（走廊隔墙在 z = ±SHIP.aisle，再远就被墙挡住视线）。
  const den = MONSTER_DENS[0].pos, pos = [den[0], den[1], den[2] + 3] as const;
  stepDive(d, 0.1, pos, null, false, false);
  const oxygen = d.oxygen;
  for (let i = 0; i < 60; i++) stepDive(d, 0.1, pos, null, false, false);
  expect(d.durability).toBeLessThan(d.maxDurability);
  expect(d.oxygen).toBeCloseTo(oxygen - 6);
  for (let i = 0; i < 400 && d.phase === 'playing'; i++) stepDive(d, 0.1, pos, null, false, false);
  expect(d.phase).toBe('failure');
  expect(d.failure).toBe('breach');
  expect(d.bag.items).toHaveLength(0);
});
it('the crowbar kills the angler before it breaches the suit, and a repair kit restores durability once', () => {
  const d = createDive(1, { contract: 'A', kits: 1 });
  const den = MONSTER_DENS[0].pos, pos = [den[0], den[1], den[2] + 2] as const;
  for (let i = 0; i < 300 && d.combat.monsters[0].state !== 'dead'; i++) {
    stepDive(d, 0.1, pos, null, false, false, { attack: true, yaw: 0, pitch: 0 });
  }
  expect(d.combat.monsters[0].state).toBe('dead');
  expect(d.phase).toBe('playing');
  expect(d.durability).toBeLessThan(d.maxDurability);
  const hurt = d.durability;
  stepDive(d, 1, pos, null, false, false, { tool: 'repair' });
  stepDive(d, 0.1, pos, null, false, false, { attack: true });
  stepDive(d, 5, pos, null, false, false);
  expect(d.durability).toBe(Math.min(d.maxDurability, hurt + ARSENAL.repair.heal));
  expect(d.combat.kits).toBe(0);
  // 没有修复器了，再按也没有效果。
  const after = d.durability;
  stepDive(d, 1, pos, null, false, false, { attack: true });
  expect(d.durability).toBe(after);
});
it('a repair kit is not consumed at full durability', () => {
  const d = createDive(1, { contract: 'C', kits: 2 });
  stepDive(d, 0.1, [0, -5, 4], null, false, false, { tool: 'repair' });
  stepDive(d, 0.1, [0, -5, 4], null, false, false, { attack: true });
  expect(d.combat.kits).toBe(2);
});
it('adding monsters does not change the container layout for a seed', () => {
  const a = createDive(7, { contract: 'A' }), sss = createDive(7, { contract: 'A', kits: 3 });
  expect(sss.containers).toEqual(a.containers);
});
it('defaults selectedPickupUid to nearest item without crosshair aim, picks up with F, and advances', () => {
  const d = createDive(1);
  d.ground = [
    { ...plain('knife'), uid: 'b-far', pos: [0, -24, .8], taken: false },
    { ...plain('seal'), uid: 'a-near', pos: [0, -24, .4], taken: false },
    { ...plain('watch'), uid: 'c-end', pos: [0, -24, 1.1], taken: false },
    { ...plain('ruby'), uid: 'too-far', pos: [0, -24, 5], taken: false },
  ];
  expect(nearbyGroundItems(d, [0, -24, 0]).map(i => i.uid)).toEqual(['a-near', 'b-far', 'c-end']);
  stepDive(d, 0.1, [0, -24, 0], null, false, false);
  expect(d.selectedPickupUid).toBe('a-near');
  stepDive(d, 0.1, [0, -24, 0], null, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual(['seal']);
  expect(d.selectedPickupUid).toBe('b-far');
  // Stepped to end, then picks up end and falls back to remaining item, then null when empty.
  stepDive(d, 0.1, [0, -24, 0], null, false, false, { pickupStep: 1 });
  expect(d.selectedPickupUid).toBe('c-end');
  stepDive(d, 0.1, [0, -24, 0], null, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual(['seal', 'watch']);
  expect(d.selectedPickupUid).toBe('b-far');
  stepDive(d, 0.1, [0, -24, 0], null, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual(['seal', 'watch', 'knife']);
  expect(d.selectedPickupUid).toBe(null);
});
it('limits ground pickups to 1.2 m and opening to 1.2 m along the crosshair', () => {
  const d = createDive(1, true);
  const position: Point = [0, -24, 0];
  const far = { ...plain('watch'), uid: 'far', pos: [OBJECT_TUNING.itemSize[0] / 2, -24, -1.18] as Point, taken: false };
  d.ground = [far];
  expect(targetAt(d, position, 0, 0)).toBeNull();
  stepDive(d, .01, position, { type: 'item', id: far.uid }, false, true, { takeAll: true });
  expect(far.taken).toBe(false);
  const near = { ...far, uid: 'near', pos: [0, -24, -1.2] as Point };
  d.ground = [far, near];
  expect(targetAt(d, position, 0, 0)).toEqual({ type: 'item', id: near.uid });
  stepDive(d, .01, position, null, false, true);
  expect(near.taken).toBe(true);
  d.ground = [];
  for (const c of d.containers.filter(c => c.test)) {
    const [x, y, z] = containerCenter(c);
    const front = z > 0 ? -1 : 1, yaw = front < 0 ? Math.PI : 0;
    const target = { type: 'container', id: c.id };
    expect(targetAt(d, [x, y, z + front * 1.21], yaw, 0)).not.toEqual(target);
    expect(targetAt(d, [x, y, z + front * 0.9], yaw, 0)).toEqual(target);
  }
});
it('still offers and accepts extraction strictly within 3 m of the hatch', () => {
  const d = createDive(1);
  const [x, y, z] = SUB_DIVE.extraction;
  const outside: Point = [x + 3.01, y, z], inside: Point = [x + 2.99, y, z];
  const boat = { type: 'boat', id: 'boat' } as const;
  expect(targetAt(d, outside, 0, 0)).not.toEqual(boat);
  stepDive(d, .01, outside, boat, false, true);
  expect(d.phase).toBe('playing');
  expect(targetAt(d, inside, 0, 0)).toEqual(boat);
  stepDive(d, .01, inside, boat, false, true);
  expect(d.phase).toBe('success');
});
it('cycles selectedPickupUid with pickupStep and still prioritizes unfinished container opening on F', () => {
  const d = createDive(1, true);
  const c = d.containers.find(item => item.id === 'test-locker')!;
  const pos = [c.pos[0], c.pos[1] + 1.2, c.pos[2] - 0.8] as const;
  d.ground = [
    { ...plain('knife'), uid: 'first', pos: [pos[0], pos[1], pos[2] - 0.3], taken: false },
    { ...plain('seal'), uid: 'second', pos: [pos[0] + 0.4, pos[1], pos[2] - 0.3], taken: false },
    { ...plain('watch'), uid: 'third', pos: [pos[0] + 0.8, pos[1], pos[2] - 0.3], taken: false },
  ];
  stepDive(d, 0.1, pos, { type: 'container', id: c.id }, false, true);
  expect(c.opening.started).toBe(true);
  expect(d.bag.items).toHaveLength(0);
  expect(d.selectedPickupUid).toBe('second');
  stepDive(d, 0.1, pos, null, false, false, { pickupStep: -1 });
  expect(d.selectedPickupUid).toBe('first');
  stepDive(d, 0.1, pos, null, false, false, { pickupStep: -1 });
  expect(d.selectedPickupUid).toBe('third');
  stepDive(d, 0.1, pos, null, false, false, { pickupStep: 1 });
  expect(d.selectedPickupUid).toBe('first');
  stepDive(d, 0.1, pos, null, false, false, { pickupStep: 1 });
  expect(d.selectedPickupUid).toBe('second');
  stepDive(d, 0.1, pos, null, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual(['seal']);
  expect(d.selectedPickupUid).toBe('first');
});

it('swaps permanent and reserve loadout slots and updates the active tool', () => {
  const d = createDive(1, { loadout: ['fixed:crowbar', null, null, null, 'fixed:harpoon', null, null, null] });
  expect(activeDiveTool(d)).toBe('crowbar');
  expect(swapLoadoutSlots(d, 0, 4)).toBe(true);
  expect(d.loadout?.[0]).toBe('fixed:harpoon');
  expect(d.loadout?.[4]).toBe('fixed:crowbar');
  expect(activeDiveTool(d)).toBe('harpoon');
  expect(swapLoadoutSlots(d, 1, 5)).toBe(false);
  expect(swapLoadoutSlots(d, -1, 4)).toBe(false);
});

it('rejects swapping a shell pack into 1-4 underwater, ignores holding a shell pack slot, and clears hand if swapped onto active reserve slot', () => {
  const d = createDive(1, {
    loadout: ['fixed:crowbar', 'product:shotgun', null, null, 'product:repair', 'product:shellPack', null, null],
  });
  expect(d.activeSlot).toBe(0);
  expect(d.combat.hand).toBe('weapon');

  // Cannot swap shell pack from reserve (5) into permanent slots (0..3).
  expect(swapLoadoutSlots(d, 5, 2)).toBe(false);
  expect(swapLoadoutSlots(d, 2, 5)).toBe(false);
  expect(d.loadout?.[5]).toBe('product:shellPack');
  expect(d.loadout?.[2]).toBeNull();

  // Pressing the shell pack slot digit (6 -> toolSlot 5) keeps activeSlot and held weapon unchanged.
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 5 });
  expect(d.activeSlot).toBe(0);
  expect(d.combat.hand).toBe('weapon');
  expect(d.combat.tool).toBe('crowbar');

  // Switch to reserve repair kit (slot 4), then swap shell pack (slot 5) onto active slot 4 -> hand becomes empty.
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 4 });
  expect(d.activeSlot).toBe(4);
  expect(d.combat.hand).toBe('weapon');
  expect(swapLoadoutSlots(d, 5, 4)).toBe(true);
  expect(d.loadout?.[4]).toBe('product:shellPack');
  expect(d.combat.hand).toBe('empty');
});

it('defaults selectedPickupUid to highest displayed price in 1.2m and breaks ties by nearest distance', () => {
  const d = createDive(1);
  const pos: Point = [0, -24, 0];
  d.ground = [
    { ...plain('watch'), uid: 'near-cheap', pos: [0, -24, 0.3], taken: false },
    { ...plain('candelabrum'), uid: 'mid-plain', pos: [0, -24, 0.6], taken: false },
    { id: 'amber', antique: true, appraisal: 1.5, uid: 'far-antique', pos: [0, -24, 1.0], taken: false },
    { ...plain('ruby'), uid: 'out-of-range', pos: [0, -24, 1.3], taken: false },
  ];
  stepDive(d, 0.1, pos, null, false, false);
  // Antique amber faceValue is 37500 > candelabrum 30000 > watch 1500.
  expect(d.selectedPickupUid).toBe('far-antique');
  stepDive(d, 0.1, pos, null, false, true);
  expect(d.bag.items.map(i => i.id)).toEqual(['amber']);

  // Tie-break by nearest distance when top price matches.
  d.ground = [
    { ...plain('knife'), uid: 'tie-far', pos: [0, -24, 0.9], taken: false },
    { ...plain('knife'), uid: 'tie-near', pos: [0, -24, 0.4], taken: false },
    { ...plain('watch'), uid: 'cheaper', pos: [0, -24, 0.2], taken: false },
  ];
  d.selectedPickupUid = null;
  stepDive(d, 0.1, pos, null, false, false);
  expect(d.selectedPickupUid).toBe('tie-near');
});

it('keeps manual pickup selection until the item is taken or leaves 1.2m, then returns to highest price', () => {
  const d = createDive(1);
  const pos: Point = [0, -24, 0];
  d.ground = [
    { ...plain('watch'), uid: 'near-watch', pos: [0, -24, 0.3], taken: false },
    { ...plain('chip'), uid: 'mid-chip', pos: [0, -24, 0.5], taken: false },
    { ...plain('seal'), uid: 'far-seal', pos: [0, -24, 0.9], taken: false },
  ];
  stepDive(d, 0.1, pos, null, false, false);
  expect(d.selectedPickupUid).toBe('far-seal');

  // Manually move up to mid-chip; even when a pricier ruby enters range, stay on mid-chip.
  stepDive(d, 0.1, pos, null, false, false, { pickupStep: -1 });
  expect(d.selectedPickupUid).toBe('mid-chip');
  d.ground.push({ ...plain('ruby'), uid: 'new-ruby', pos: [0, -24, 0.8], taken: false });
  stepDive(d, 0.1, pos, null, false, false);
  expect(d.selectedPickupUid).toBe('mid-chip');

  // Taking mid-chip with F resets back to highest-price priority (new-ruby).
  stepDive(d, 0.1, pos, null, false, true);
  expect(d.selectedPickupUid).toBe('new-ruby');

  // Manually select near-watch, then move out of 1.2m of near-watch while far-seal & new-ruby stay within 1.2m.
  stepDive(d, 0.1, pos, null, false, false, { pickupStep: -1 });
  expect(d.selectedPickupUid).toBe('near-watch');
  stepDive(d, 0.1, [0, -24, 1.6], null, false, false);
  expect(d.selectedPickupUid).toBe('new-ruby');
});

it('keeps nearbyGroundItems ordered by distance ascending even when the farthest item is default-selected', () => {
  const d = createDive(1);
  const pos: Point = [0, -24, 0];
  d.ground = [
    { ...plain('ruby'), uid: 'far-ruby', pos: [0, -24, 1.0], taken: false },
    { ...plain('chip'), uid: 'near-chip', pos: [0, -24, 0.2], taken: false },
    { ...plain('knife'), uid: 'mid-knife', pos: [0, -24, 0.5], taken: false },
  ];
  expect(nearbyGroundItems(d, pos).map(i => i.uid)).toEqual(['near-chip', 'mid-knife', 'far-ruby']);
  stepDive(d, 0.1, pos, null, false, false);
  expect(d.selectedPickupUid).toBe('far-ruby');
});

it('handles weapon and collectible inspect lifecycle, interrupts, and non-interrupts in dive', () => {
  const d = createDive(1, {
    loadout: ['fixed:crowbar', 'fixed:harpoon', 'product:repair', null, null, 'product:shellPack', null, null],
  });
  d.bag.items.push({ id: 'amber', antique: true, appraisal: 1 });
  d.combat.loaded = 2;

  // A supported tool can be inspected; empty slots and shell packs cannot.
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 2, inspect: true });
  expect(d.combat.hand).toBe('weapon');
  expect(d.combat.inspect?.target).toEqual({ kind: 'weapon', tool: 'repair' });
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 3, inspect: true });
  expect(d.combat.hand).toBe('empty');
  expect(d.combat.inspect).toBeNull();
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 5, inspect: true });
  expect(d.combat.inspect).toBeNull();

  // Hold harpoon (slot 1), trigger collectible inspect from bag, finish 8.0s -> restores harpoon.
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 1 });
  expect(d.combat.tool).toBe('harpoon');
  expect(inspectCollectible(d, 0)).toBe(true);
  expect(d.combat.inspect?.target).toEqual({ kind: 'collectible', itemId: 'amber', antique: true });
  // Swim & Shift sprint do not interrupt.
  for (let i = 0; i < 40; i++) stepDive(d, 0.1, [0, -5, 4], null, false, false, { moving: true, sprinting: true });
  expect(d.combat.inspect).not.toBeNull();
  for (let i = 0; i < 40; i++) stepDive(d, 0.1, [0, -5, 4], null, false, false, { moving: true, sprinting: true });
  expect(d.combat.inspect).toBeNull();
  expect(d.combat.hand).toBe('weapon');
  expect(d.combat.tool).toBe('harpoon');

  // Inspecting another weapon (slot 0 crowbar) from bag keeps activeSlot=1 and restores harpoon after 8.0s.
  expect(inspectLoadoutTool(d, 0)).toBe(true);
  expect(d.activeSlot).toBe(1);
  expect(d.combat.tool).toBe('harpoon');
  expect(d.combat.inspect?.target).toEqual({ kind: 'weapon', tool: 'crowbar' });
  for (let i = 0; i < 80; i++) stepDive(d, 0.1, [0, -5, 4], null, false, false, { moving: true });
  expect(d.combat.inspect).toBeNull();
  expect(d.activeSlot).toBe(1);
  expect(d.combat.tool).toBe('harpoon');
  expect(inspectLoadoutTool(d, 3)).toBe(false);
  expect(inspectLoadoutTool(d, 5)).toBe(false);

  // First left click during inspect cancels WITHOUT firing, and restores prior weapon.
  expect(inspectCollectible(d, 0)).toBe(true);
  const boltsBefore = d.combat.loaded;
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { attack: true, attackHeld: true });
  expect(d.combat.inspect).toBeNull();
  expect(d.combat.loaded).toBe(boltsBefore);

  // R cancels and reloads; digit cancels and switches; wheel / bagOpen / damage / E dash each cancel.
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { inspect: true });
  expect(d.combat.inspect?.target).toEqual({ kind: 'weapon', tool: 'harpoon' });
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { reload: true });
  expect(d.combat.inspect).toBeNull();
  expect(d.combat.reloadLeft).toBeGreaterThan(0);

  stepDive(d, 0.05, [0, -5, 4], null, false, false, { inspect: true });
  stepDive(d, 0.05, [0, -5, 4], null, false, false, { toolSlot: 0 });
  expect(d.combat.inspect).toBeNull();
  expect(d.activeSlot).toBe(0);
  expect(d.combat.tool).toBe('crowbar');

  for (const interrupt of [{ wheel: true }, { bagOpen: true }] as const) {
    stepDive(d, 0.05, [0, -5, 4], null, false, false, { inspect: true });
    expect(d.combat.inspect).not.toBeNull();
    stepDive(d, 0.05, [0, -5, 4], null, false, false, interrupt);
    expect(d.combat.inspect).toBeNull();
  }
  stepDive(d, 0.35, [0, -5, 4], null, false, false);

  stepDive(d, 0.05, [0, -5, 4], null, false, false, { inspect: true });
  expect(d.combat.inspect).not.toBeNull();
  damage(d, 10);
  expect(d.combat.inspect).toBeNull();
});

it('only releases a carried surge and applies passive stamina bonuses without carrying it', () => {
  const p: Point = [0, 0, 0];
  const step = (d: ReturnType<typeof createDive>, dash = false) =>
    stepDive(d, 0.05, p, null, false, false, { dash, sprinting: true, moving: true });
  const base = createDive(1, { contract: 'C' });
  const passive = createDive(1, { contract: 'C', potential: { swimmerLevel: 2, equippedActive: null } });
  step(base, true);
  step(passive, true);
  expect(passive.combat.rush).toBeNull();
  expect(base.stamina).toBeCloseTo(99.5);
  expect(100 - passive.stamina).toBeCloseTo(0.5 / 1.4);
  const equipped = createDive(1, { contract: 'C', potential: { swimmerLevel: 2, equippedActive: 'surge' } });
  expect(equipped.combat.surgeCooldown).toBe(25);
  step(equipped, true);
  expect(equipped.combat.rush?.kind).toBe('dash');
  expect(equipped.combat.rush).toMatchObject({ distance: 4.5, duration: 0.28, damage: 25 });
  expect(equipped.combat.charges).toBe(1);
  expect(equipped.combat.recharging).toBeCloseTo(0.05);
});

it('keeps manual drops above B1 floor, on player side of walls, and unchanged in open water', () => {
  // 1. B1 floor at y = -32: player resting at y = -31.64
  const dFloor = createDive(1);
  dFloor.ground = [];
  addItem(dFloor.bag, plain('knife'));
  dFloor.combat.layout.traceWall = (from, delta) => {
    if (delta[1] >= 0) return Infinity;
    const hitT = (-32 - from[1]) / delta[1];
    return hitT >= 0 && hitT <= 1 ? hitT : Infinity;
  };
  const floorDrop = dropItem(dFloor, 0, [0, -31.64, 0])!;
  expect(floorDrop.pos[1]).toBeGreaterThan(-32);
  expect(nearbyGroundItems(dFloor, [0, -31.64, 0]).map(i => i.uid)).toEqual([floorDrop.uid]);
  stepDive(dFloor, 0.1, [0, -31.64, 0], null, false, true);
  expect(dFloor.bag.items.map(i => i.id)).toEqual(['knife']);

  // 2. Wall at x = 0.25: player at [0, -30, 0] drops toward +x
  const dWall = createDive(1);
  dWall.ground = [];
  addItem(dWall.bag, plain('watch'));
  dWall.combat.layout.traceWall = (from, delta) => {
    if (delta[0] <= 0) return Infinity;
    const hitT = (0.25 - from[0]) / delta[0];
    return hitT >= 0 && hitT <= 1 ? hitT : Infinity;
  };
  const wallDrop = dropItem(dWall, 0, [0, -30, 0])!;
  expect(wallDrop.pos[0]).toBeLessThan(0.25);
  expect(nearbyGroundItems(dWall, [0, -30, 0]).map(i => i.uid)).toEqual([wallDrop.uid]);
  stepDive(dWall, 0.1, [0, -30, 0], null, false, true);
  expect(dWall.bag.items.map(i => i.id)).toEqual(['watch']);

  // 3. Open water: keeps original drop point, >1.2m out of list, <=1.2m picks up
  const dOpen = createDive(1);
  dOpen.ground = [];
  addItem(dOpen.bag, plain('chip'));
  dOpen.combat.layout.traceWall = () => Infinity;
  const openDrop = dropItem(dOpen, 0, [0, -24, 0])!;
  expect(openDrop.pos[0]).toBeCloseTo(TUNING.dropSpread, 5);
  expect(openDrop.pos[1]).toBeCloseTo(-24 - TUNING.dropBelow, 5);
  expect(openDrop.pos[2]).toBeCloseTo(0, 5);
  expect(nearbyGroundItems(dOpen, [openDrop.pos[0] + 1.3, openDrop.pos[1], openDrop.pos[2]])).toEqual([]);
  expect(nearbyGroundItems(dOpen, [0, -24, 0]).map(i => i.uid)).toEqual([openDrop.uid]);
  stepDive(dOpen, 0.1, [0, -24, 0], null, false, true);
  expect(dOpen.bag.items.map(i => i.id)).toEqual(['chip']);
});

it('blocks pickup across an intact deck slab even within 1.2m', () => {
  const d = createDive(1);
  d.ground = [{ ...plain('knife'), uid: 'below-deck', pos: [0, -32.4, 0], taken: false }];
  // Deck slab at y = -32.0 between player (-31.5) and item (-32.4), distance = 0.9m <= 1.2m
  d.combat.layout.traceWall = (from, delta) => {
    const endY = from[1] + delta[1];
    if ((from[1] > -32 && endY < -32) || (from[1] < -32 && endY > -32)) {
      return (-32 - from[1]) / delta[1];
    }
    return Infinity;
  };
  expect(nearbyGroundItems(d, [0, -31.5, 0])).toEqual([]);
  stepDive(d, 0.1, [0, -31.5, 0], null, false, true);
  expect(d.bag.items).toHaveLength(0);
});

it('targets containers when raycast hits their own collider, but blocks through walls', () => {
  const d = createDive(1);
  const c = d.containers[0];
  const center = containerCenter(c);
  const playerPos: [number, number, number] = [center[0], center[1], center[2] + 0.9];

  // Ray hits container's own outer face (0.2m from center, inside container bounds) -> still targetable
  d.combat.layout.traceWall = (_from, delta) => (0.9 - 0.2) / Math.hypot(...delta);
  expect(targetAt(d, playerPos, 0, 0)).toEqual({ type: 'container', id: c.id });

  // Ray hits a wall 0.5m in front of center (outside container bounds) -> blocked
  d.combat.layout.traceWall = (_from, delta) => (0.9 - 0.5) / Math.hypot(...delta);
  expect(targetAt(d, playerPos, 0, 0)).toBe(null);
});

it('launches locker loot from door height (0.85m) and clamps chest landing in front of walls', () => {
  const d = createDive(1);
  d.ground = [];
  d.containers = [{
    id: 'locker-1', kind: 'locker', pos: [0, -25, 4], level: 1, zone: 'test', test: true,
    opening: createOpening(), contents: [plain('knife')], lid: 0,
  }];
  // Wall at z = 3.5 (0.5m in front of locker at z = 4 facing -Z)
  d.combat.layout.traceWall = (from, delta) => {
    if (delta[2] >= 0) return Infinity;
    const hitT = (3.5 - from[2]) / delta[2];
    return hitT >= 0 && hitT <= 1 ? hitT : Infinity;
  };
  const pos: [number, number, number] = [0, -24.64, 3.6];
  stepDive(d, 0.1, pos, { type: 'container', id: 'locker-1' }, true, true);
  stepDive(d, 0.6, pos, { type: 'container', id: 'locker-1' }, false, false);
  expect(d.flyingLoot).toHaveLength(1);
  const flight = d.flyingLoot[0];
  expect(flight.from[1]).toBeCloseTo(-25 + itemLift('knife') + 0.85, 4);
  expect(flight.item.pos[2]).toBeGreaterThan(3.5);
});
