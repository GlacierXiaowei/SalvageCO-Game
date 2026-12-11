import { createDive, stepDive, swapLoadoutSlots, activeDiveTool, type DiveInput } from '../dive.ts';
import { publicDive } from '../projection.ts';
import { describe, expect, it } from 'vitest';
import { COMBAT, CONTRACT_ORDER, INSPECT, STAMINA, TUNING } from '../../data/config.ts';
import { MONSTER_DENS, SHIP, shipSolids } from '../../data/ship.ts';
import { createCombat, stepCombat, type Combat } from '../combat.ts';
import { createRng } from '../loot.ts';
import { distance, segmentBlocked } from '../navigation.ts';

const fresh = (contract: 'C' | 'B' | 'A' | 'SSS' = 'A', kits = 0): Combat => createCombat(contract, createRng(1), kits);
const den = MONSTER_DENS[0].pos;
/** 巢的正前方（-z 方向是 yaw=0 的前方），与巢同舱、无遮挡。 */
const facing = (gap: number): [number, number, number] => [den[0], den[1], den[2] + gap];

describe('monster dens', () => {
  it('monster count rises with the contract tier and the free contract has none', () => {
    const counts = CONTRACT_ORDER.map(id => createCombat(id, createRng(1)).monsters.length);
    expect(counts[0]).toBe(0);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
    expect(Math.max(...counts)).toBeLessThanOrEqual(MONSTER_DENS.length);
  });
  it('dens float in open water, away from the boat, and the first one is in hold 3', () => {
    const solids = shipSolids();
    expect(MONSTER_DENS[0].zone).toBe('3号货舱');
    for (const d of MONSTER_DENS) {
      const r = COMBAT.angler.radius;
      const inside = solids.some(s => [0, 1, 2].every(axis => Math.abs(d.pos[axis] - s.pos[axis]) < s.size[axis] / 2 + r));
      expect(inside, d.id).toBe(false);
      expect(distance(d.pos, TUNING.ladder), d.id).toBeGreaterThan(COMBAT.angler.giveUp);
    }
  });
});

describe('angler', () => {
  it('ignores a diver it cannot see or that is out of range', () => {
    const c = fresh();
    for (let i = 0; i < 100; i++) expect(stepCombat(c, 0.1, [den[0], den[1], den[2] + COMBAT.angler.aggro + 3])).toBe(0);
    expect(c.monsters[0].state).toBe('idle');
    // 隔着甲板：距离够近但看不见。
    const above: [number, number, number] = [den[0], den[1] + 6, den[2]];
    expect(segmentBlocked(den, above, shipSolids())).toBe(true);
    for (let i = 0; i < 100; i++) stepCombat(c, 0.1, above);
    expect(c.monsters[0].state).toBe('idle');
    expect(c.monsters[0].pos).toEqual(den);
  });
  it('chases a diver in sight and bites equipment durability at intervals, never oxygen', () => {
    const c = fresh();
    const player = facing(3);
    let total = 0, bites = 0;
    for (let i = 0; i < 100; i++) { const hurt = stepCombat(c, 0.1, player); total += hurt; if (hurt) bites++; }
    expect(c.monsters[0].state).toBe('chase');
    expect(distance(c.monsters[0].pos, player)).toBeLessThan(COMBAT.angler.reach);
    expect(bites).toBeGreaterThan(2);
    expect(total).toBe(bites * COMBAT.angler.damage);
    // 10 秒内最多咬 10 / biteInterval + 1 次。
    expect(bites).toBeLessThanOrEqual(Math.ceil(10 / COMBAT.angler.biteInterval) + 1);
  });
  it('gives up and swims home when the diver gets far enough away', () => {
    const c = fresh();
    for (let i = 0; i < 20; i++) stepCombat(c, 0.1, facing(3));
    expect(c.monsters[0].state).toBe('chase');
    const far: [number, number, number] = [0, -5, 2];
    for (let i = 0; i < 600; i++) stepCombat(c, 0.1, far);
    expect(c.monsters[0].state).toBe('idle');
    expect(distance(c.monsters[0].pos, den)).toBeLessThan(0.5);
  });
  it('never ends up inside a wall while chasing around the ship', () => {
    const c = fresh('SSS');
    const solids = shipSolids(), r = COMBAT.angler.radius;
    const route: [number, number, number][] = [facing(3), [den[0] - 6, den[1], 0], [den[0] + 8, den[1], -6], [30, SHIP.laneY[1], 0], facing(2)];
    for (const stop of route) {
      for (let i = 0; i < 80; i++) {
        stepCombat(c, 0.1, stop);
        for (const m of c.monsters) {
          const inside = solids.some(s => [0, 1, 2].every(axis => Math.abs(m.pos[axis] - s.pos[axis]) < s.size[axis] / 2 + r - 1e-6));
          expect(inside, `${m.id} at ${m.pos}`).toBe(false);
        }
      }
    }
  });
  it('is slower than a sprinting diver and faster than a walking one', () => {
    expect(COMBAT.angler.speed).toBeGreaterThan(2);
    expect(COMBAT.angler.speed).toBeLessThan(3.5);
  });
});

describe('formal dive weapon wiring', () => {
  const slots = ['fixed:crowbar','fixed:harpoon','product:lance','product:shotgun','product:saw','product:shockMine','product:repair',null];
  const dive = () => createDive(1, { contract: 'B', loadout: slots, kits: 1 });
  const tick = (d: ReturnType<typeof dive>, dt: number, input: DiveInput = {}, pos = facing(2)) =>
    stepDive(d, dt, pos, null, false, false, input);
  it('swings at the real angler only once the windup reaches contact', () => {
    const d = dive(), target = d.combat.monsters[0];
    tick(d, .01, { attack: true });
    expect(target.hp).toBe(COMBAT.angler.hp);
    tick(d, .16);
    expect(target.hp).toBe(COMBAT.angler.hp - ARSENAL.crowbar.damage);
    expect(d.combat.hits).toBe(1);
  });
  it('projects a fresh kill mark when the formal dive angler reaches zero HP', () => {
    const d = dive(), target = d.combat.monsters[0];
    target.hp = 1;
    tick(d, .01, { attack: true });
    tick(d, .16);
    expect({ hp: target.hp, mark: publicDive(d).mark, at: publicDive(d).markAt })
      .toEqual({ hp: 0, mark: 'kill', at: d.combat.time });
  });
  it('misses a target behind the diver', () => {
    const d = dive();
    tick(d, .01, { attack: true, yaw: Math.PI });
    tick(d, .16, { yaw: Math.PI });
    expect(d.combat.hits).toBe(0);
  });
  it('fires the loaded bolt, attaches it to its actual victim and reloads from reserve', () => {
    const d = dive(), c = d.combat;
    tick(d,.01,{ toolSlot:1, attack:true });
    expect(c.loaded).toBe(ARSENAL.harpoon.clip-1);
    tick(d,.1);
    expect(c.projectiles[0].target).toBe(c.monsters[0]);
    expect(c.monsters[0].hp).toBe(COMBAT.angler.hp-ARSENAL.harpoon.damage);
    tick(d,.01,{reload:true});
    expect(publicDive(d).diveToolProgress?.ratio).toBe(0);
    tick(d,ARSENAL.harpoon.reload);
    expect(c.loaded).toBe(ARSENAL.harpoon.clip);
    expect(publicDive(d).spears).toBe(ARSENAL.harpoon.capacity-1);
  });
  it.each([[0, 25, 10], [1, 20.8333333333, 8.3333333333], [5, 12.5, 5]] as const)(
    'applies Lv.%i stamina savings without changing lance charge time', (swimmerLevel, lanceCost, sprintCost) => {
    const d = createDive(1, { contract: 'C', loadout: slots, potential: { swimmerLevel, equippedActive: null } });
    tick(d, .10, { toolSlot: 2, attack: true, attackHeld: true });
    expect(d.stamina).toBe(STAMINA.max);
    tick(d, .05, { attackHeld: true });
    for (let i = 0; i < 14; i++) tick(d, .05, { attackHeld: true });
    expect(publicDive(d).spearCharge).toBeLessThan(1);
    tick(d, .05, { attackHeld: true });
    expect(publicDive(d).spearCharge).toBeCloseTo(1, 8);
    expect(STAMINA.max - d.stamina).toBeCloseTo(lanceCost, 8);
    tick(d, .05, { attackHeld: true, moving: true, sprinting: true });
    expect(STAMINA.max - d.stamina - lanceCost).toBeCloseTo(sprintCost * .05, 8);
    tick(d,.02,{attackReleased:true});
    expect(d.combat.rush?.kind).toBe('thrust');
  });
  it('fires the pneumatic shotgun and cannot fire again in cooldown', () => {
    const d = dive();
    tick(d,.01,{toolSlot:3,attack:true});
    expect(publicDive(d).shotgunAmmo).toBe(ARSENAL.shotgun.capacity-1);
    expect(d.combat.events.some(e=>e.kind==='shotgun')).toBe(true);
    tick(d,.01,{attack:true});
    expect(d.combat.shotCount).toBe(1);
  });
  it('swaps a reserve saw into the hotbar and cancels it on an empty slot', () => {
    const d = dive();
    swapLoadoutSlots(d,0,4);
    tick(d,.21,{attackHeld:true});
    expect(d.combat.sawSeconds).toBeLessThan(ARSENAL.saw.seconds);
    expect(publicDive(d).diveToolProgress?.label).toBe('电锯发动中');
    swapLoadoutSlots(d,0,7);
    tick(d,.1,{attackHeld:true});
    expect(activeDiveTool(d)).toBeUndefined();
    expect(d.combat.sawing).toBe(false);
  });
  it('keeps a thrown mine alive after switching and detonates it once', () => {
    const d = dive();
    swapLoadoutSlots(d,0,5);
    const pos: [number,number,number] = [0,-10,40];
    tick(d,.01,{attack:true},pos);
    tick(d,.15,{},pos);
    expect(d.combat.projectiles[0].kind).toBe('mine');
    tick(d,.01,{toolSlot:1},pos);
    expect(d.loadout?.[0]).toBe('product:shockMine:3');
    const blasts = new Set<number>();
    for(let i=0;i<120;i++) {
      tick(d,.02,{},pos);
      for (const e of d.combat.events) if (e.kind === 'blast') blasts.add(e.id);
    }
    expect(d.combat.projectiles).toHaveLength(0);
    expect(blasts.size).toBe(1);
  });
});

import { ARSENAL } from '../../data/combat-arsenal.ts';
import { combatHud, createCombatSandbox, stepCombatSandbox, type CombatLabInput, type CombatLayout } from '../combat-sandbox.ts';

const idleLabInput = (overrides: Partial<CombatLabInput> = {}): CombatLabInput => ({
  forward: 0, right: 0, up: 0, sprint: false,
  yaw: 0, pitch: 0, held: false, pressed: false, released: false,
  dash: false, reload: false, reset: false, hurt: false,
  ...overrides,
});

describe('combat sandbox arsenal tuning', () => {
  it('gives the hydraulic saw 64 seconds of total durability', () => {
    const layout: CombatLayout = { spawn: [0, 0, 0], solids: [], targets: [] };
    const s = createCombatSandbox(layout);
    expect(ARSENAL.saw.seconds).toBe(64);
    expect(s.sawSeconds).toBe(64);
  });

  it('starts with built-in crossbow bolts and one shotgun reserve pack and restores both on reset', () => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [] });
    expect(ARSENAL.harpoon.capacity).toBe(16);
    expect(ARSENAL.shotgun).toMatchObject({ capacity: 8, reservePack: 12 });
    expect([s.loaded, s.reserve, s.shotgunLoaded, s.shotgunReserve]).toEqual([4, 12, 2, 6]);
    stepCombatSandbox(s, idleLabInput({ slot: 3, pressed: true }), 0.016);
    expect(combatHud(s).status).toContain('深海复合弓弩  ·  3/12');
    stepCombatSandbox(s, idleLabInput(), 0.3);
    stepCombatSandbox(s, idleLabInput({ slot: 4, pressed: true }), 0.016);
    expect(combatHud(s).status).toContain('1/18');
    stepCombatSandbox(s, idleLabInput({ reset: true }), 0.016);
    expect([s.loaded, s.reserve, s.shotgunLoaded, s.shotgunReserve]).toEqual([4, 12, 2, 6]);
    expect(s.projectiles).toHaveLength(0);
  });

  it('uses the same empty hand and slot transitions in the range and a dive', () => {
    const lab = createCombatSandbox({spawn:[0,0,0],solids:[],targets:[]});
    stepCombatSandbox(lab,idleLabInput({slot:8,pressed:true}),.01);
    expect(lab.hand).toBe('empty');
    expect(lab.emptySwingAt).toBe(lab.time);
    expect(lab.events).toHaveLength(0);
    stepCombatSandbox(lab,idleLabInput({slot:1}),.01);
    expect(lab.hand).toBe('weapon');
    const d = createDive(1,{contract:'C', loadout:[null,'fixed:harpoon','product:repair']});
    for (const [slot, hand] of [[0,'empty'],[1,'weapon'],[2,'weapon']] as const) {
      stepDive(d,.01,[0,-9,38],null,false,false,{toolSlot:slot,attack:true});
      expect(d.combat.hand).toBe(hand);
    }
  });
  it.each([[false, 2], [true, 0.1]] as const)('punches after windup, respects cooldown and adds no poise (shield=%s)', (shield, damage) => {
    const s = createCombatSandbox({spawn:[0,0,0],solids:[],targets:[
      {id:'dummy',pos:[0,0,-1.2],size:[.5,1,.5],shield,movable:true},
    ]});
    const target = s.targets[0], hp = target.hp;
    const step = (dt: number, pressed = false) => stepCombatSandbox(s,idleLabInput({slot:8,pressed}),dt);
    step(.01,true);
    const started = s.emptySwingAt;
    step(.09,true);
    expect(target.hp).toBe(hp);
    step(.011,true);
    expect(target.hp).toBeCloseTo(hp-damage);
    expect(target).toMatchObject({shield, poise:0, lastSource:'fist', lastHeavy:false});
    expect(s.hitStop).toBeCloseTo(.02);
    step(.09,true);
    expect(s.emptySwingAt).toBe(started);
    step(.01,true);
    expect(s.emptySwingAt).toBe(s.time);
  });

  it('only transfers the bolts needed to fill the magazine', () => {
    const s = createCombatSandbox({spawn:[0,0,0],solids:[],targets:[]});
    const fire = () => stepCombatSandbox(s,idleLabInput({slot:3,pressed:true}),.31);
    const refill = () => {
      stepCombatSandbox(s,idleLabInput({reload:true}),.01);
      stepCombatSandbox(s,idleLabInput(),ARSENAL.harpoon.reload);
    };
    expect([s.loaded,s.reserve]).toEqual([4,12]);
    fire(); fire();
    expect([s.loaded,s.reserve]).toEqual([2,12]);
    refill();
    expect([s.loaded,s.reserve]).toEqual([4,10]);
    fire(); fire(); refill();
    expect([s.loaded,s.reserve]).toEqual([4,8]);
  });
  it('reloads from multiple carried packs in slot order, then from the gun', () => {
    const d = createDive(1,{contract:'C',loadout:['product:shotgun',null,null,null,null,null,'product:shellPack','product:shellPack:1']});
    const c = d.combat;
    const tick = (dt:number,input:DiveInput={}) => stepDive(d,dt,[0,-9,38],null,false,false,input);
    const cycle = () => {tick(1.2,{attack:true});tick(1.2,{attack:true});tick(.01,{reload:true});tick(1.5);};
    const empty = createDive(1,{contract:'C',loadout:['product:shotgun']});
    expect(publicDive(empty).shotgunReserve).toBe(6);
    swapLoadoutSlots(d,6,4);
    for(let i=0;i<6;i++) cycle();
    expect(d.loadout![4]).toBeNull();
    expect(c.shotgunReserve).toBe(6);
    expect(publicDive(d).shotgunReserve).toBe(7);
    cycle();
    expect(d.loadout![7]).toBeNull();
    expect([c.shotgunLoaded,c.shotgunReserve]).toEqual([2,5]);
  });

  it('automatically retrieves a wall bolt at 2 m in 3D after launch protection, up to 16 carried', () => {
    const s = createCombatSandbox({
      spawn: [0, 0, 0], solids: [{ min: [-3, -3, -1.5], max: [3, 3, -1.2] }], targets: [],
    });
    stepCombatSandbox(s, idleLabInput({ slot: 3, pressed: true }), 0.05);
    expect(s.projectiles[0].flying).toBe(false);
    stepCombatSandbox(s, idleLabInput(), 0.19);
    expect(s.projectiles).toHaveLength(1);

    s.position = [0, 1.61, 0];
    stepCombatSandbox(s, idleLabInput(), 0.02);
    expect(s.reserve).toBe(12);
    s.position = [0, 1.6, 0];
    s.reserve++;
    stepCombatSandbox(s, idleLabInput({ yaw: Math.PI }), 0.016);
    expect(s.projectiles).toHaveLength(1);
    expect(s.loaded + s.reserve).toBe(16);

    s.reserve--;
    stepCombatSandbox(s, idleLabInput({ yaw: Math.PI }), 0.016);
    expect(s.projectiles).toHaveLength(0);
    expect(s.loaded + s.reserve).toBe(16);
  });

  it('completes six five-second repairs of 40 each and restores six uses on reset', () => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [] });
    for (let remaining = 5; remaining >= 0; remaining--) {
      stepCombatSandbox(s, idleLabInput({ slot: 7, hurt: true, pressed: true }), 4.99);
      expect(s.hp).toBe(60);
      expect(s.kits).toBe(remaining + 1);
      stepCombatSandbox(s, idleLabInput(), 0.01);
      expect(s.hp).toBe(100);
      expect(s.kits).toBe(remaining);
    }
    stepCombatSandbox(s, idleLabInput({ pressed: true, hurt: true }), 5);
    expect(s.hp).toBe(60);
    expect(combatHud(s).status).toContain('剩余 0/6 次');
    stepCombatSandbox(s, idleLabInput({ reset: true }), 0.016);
    expect(combatHud(s).status).toContain('剩余 6/6 次');
  });

  it('uses a truncated cone (frustum) and 2.2 m full-damage sweet spot up to 8.0 m for the pneumatic shotgun', () => {
    const shootAt = (x: number, z: number) => {
      const layout: CombatLayout = {
        spawn: [0, 0, 0],
        solids: [],
        targets: [{ id: 'dummy', pos: [x, 0, -z], size: [0.72, 1.8, 0.72], shield: false, movable: true }],
      };
      const s = createCombatSandbox(layout);
      stepCombatSandbox(s, idleLabInput({ slot: 4, pressed: true }), 0.016);
      return { hp: s.targets[0].hp, damage: s.targets[0].maxHp - s.targets[0].hp };
    };

    // Close off-center inside frustum nearRadius (0.40) + halfWidth (0.36) + depth*0.24 -> full 60 damage within 2.2 m.
    expect(shootAt(0.75, 1.0).damage).toBeCloseTo(60, 4);
    expect(shootAt(0, 2.2).damage).toBeCloseTo(60, 4);
    // Midpoint between 2.2 m and 8.0 m (5.1 m): falloff = 0.5 -> intensity = 0.575 -> 34.5 damage.
    expect(shootAt(0, 5.1).damage).toBeCloseTo(60 * (0.15 + 0.85 * 0.5), 4);
    // Hard range cap at 8.0 m: 8.0 m gets 15% (9 dmg), 8.05 m misses completely.
    expect(shootAt(0, 8.0).damage).toBeCloseTo(60 * 0.15, 4);
    expect(shootAt(0, 8.05).damage).toBe(0);
  });

  it.each([[1, .4], [2, .8]])('keeps partial lance charge when stamina depletes at %ix endurance', (durationMultiplier, charge) => {
    expect(ARSENAL.lance.range).toBe(2.45);
    expect(ARSENAL.lance.minRush).toBe(0.90);
    const layout: CombatLayout = { spawn: [0, 0, 0], solids: [], targets: [] };
    const s = createCombatSandbox(layout);
    s.stamina = 10;
    const swim = { moving: false, sprinting: false, durationMultiplier };
    stepCombatSandbox(s, idleLabInput({ slot: 2, pressed: true, held: true }), 0.016, swim);
    for (let i = 0; i < 60; i++) {
      stepCombatSandbox(s, idleLabInput({ held: true }), 0.016, swim);
    }
    expect(s.stamina).toBe(0);
    expect(s.exhausted).toBe(true);
    expect(s.charging).toBe(true);
    expect(s.charge).toBeCloseTo(charge, 4);
  });

  it('flies the harpoon straight for dropAfter and curves down until hitting the floor instead of hovering mid-air', () => {
    const layout: CombatLayout = {
      spawn: [0, 0, 0],
      solids: [{ min: [-30, -1.25, -50], max: [30, -1.0, 30] }],
      targets: [],
    };
    const s = createCombatSandbox(layout);
    stepCombatSandbox(s, idleLabInput({ slot: 3, pressed: true }), 0.016);
    for (let i = 0; i < 40; i++) {
      stepCombatSandbox(s, idleLabInput(), 0.016);
    }
    const p = s.projectiles[0];
    // Past 12.6 m (old range cap), still flying and dropping smoothly under gravity
    expect(p.travelled).toBeGreaterThan(12.6);
    expect(p.flying).toBe(true);
    expect(p.pos[1]).toBeLessThan(0);
    // Continues flying until hitting the floor at y = -1.0
    for (let i = 0; i < 60 && p.flying; i++) {
      stepCombatSandbox(s, idleLabInput(), 0.016);
    }
    expect(p.flying).toBe(false);
    expect(p.pos[1]).toBeCloseTo(-1.0, 2);
  });
});

describe('combat lab: lance thrust, shotgun recoil and hit events', () => {
  const dummy = (id: string, z: number, shield = false) => ({ id, pos: [0, 0, z] as [number, number, number], size: [0.72, 1.8, 0.72] as [number, number, number], shield, movable: false });

  it('keeps a lethal lab hit visible to the HUD despite a later hit before the next snapshot', () => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [
      { ...dummy('first target', -2), hp: 20 }, dummy('second target', -3.6),
    ] });
    stepCombatSandbox(s, idleLabInput({ dash: true }), .025);
    while (s.rush && s.targets[0].hp > 0) stepCombatSandbox(s, idleLabInput(), .016);
    const markAt = s.time;
    const hp = s.targets[1].hp;
    while (s.rush && s.targets[1].hp === hp) stepCombatSandbox(s, idleLabInput(), .016);
    expect([s.targets[0].hp, s.targets[1].hp < hp, s.time > markAt]).toEqual([0, true, true]);
    expect(combatHud(s)).toMatchObject({ mark: 'kill', markAt });
  });

  it.each([2, 3])('refunds exactly one charge as soon as a dash kills, starting with %i charges', (charges) => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [
      { ...dummy('already dead', -0.4), hp: 0 }, dummy('survivor', -1),
      { ...dummy('first kill', -2), hp: 20 }, { ...dummy('second kill', -3.6), hp: 20 },
    ] });
    s.charges = charges;
    s.surgeCooldown = 30;
    s.recharging = charges === 2 ? 15 : 0;
    stepCombatSandbox(s, idleLabInput({ dash: true }), 0.025);
    expect(s.charges).toBe(charges - 1);
    while (s.targets[2].hp > 0 && s.rush) stepCombatSandbox(s, idleLabInput(), 0.016);
    expect(s.rush).not.toBeNull();
    expect(s.targets[2].hp).toBe(0);
    expect(s.targets[3].hp).toBeGreaterThan(0);
    expect(s.charges).toBe(charges);
    if (charges === 2) expect(s.recharging).toBeCloseTo(15 + s.time);
    else expect(s.recharging).toBe(0);
    while (s.rush) stepCombatSandbox(s, idleLabInput(), 0.016);
    expect(s.targets[1].hp).toBeGreaterThan(0);
    expect(s.targets[3].hp).toBe(0);
    expect(s.charges).toBe(charges);
  });
  const fullThrust = (layout: CombatLayout) => {
    const s = createCombatSandbox(layout);
    stepCombatSandbox(s, idleLabInput({ slot: 2, pressed: true, held: true }), 0.016);
    for (let i = 0; i < 80; i++) stepCombatSandbox(s, idleLabInput({ held: true }), 0.016);
    expect(s.charge).toBe(1);
    stepCombatSandbox(s, idleLabInput({ released: true }), 0.016);
    return s;
  };

  it('rushes the full 3.3 m over 0.42 s, front-loaded rather than at constant speed', () => {
    const s = fullThrust({ spawn: [0, 0, 0], solids: [], targets: [] });
    let steps = 1;
    let half = 0;
    while (s.rush) {
      stepCombatSandbox(s, idleLabInput(), 0.016);
      steps++;
      if (steps * 0.016 <= ARSENAL.lance.travelTime / 2) half = -s.position[2];
    }
    expect(-s.position[2]).toBeCloseTo(ARSENAL.lance.rushRange, 3);
    expect(steps * 0.016).toBeCloseTo(ARSENAL.lance.travelTime, 1);
    expect(half).toBeGreaterThan(ARSENAL.lance.rushRange * 0.58);
  });

  it('lets the extended spear tip land hits the diver body never reaches, but no further', () => {
    const s = fullThrust({ spawn: [0, 0, 0], solids: [], targets: [dummy('near-tip', -5.3), dummy('too-far', -7.0)] });
    while (s.rush) stepCombatSandbox(s, idleLabInput(), 0.016);
    const hp = Object.fromEntries(s.targets.map(t => [t.id, t.hp]));
    expect(hp['near-tip']).toBeLessThan(160);
    expect(hp['too-far']).toBe(160);
    const hit = s.events.find(e => e.kind === 'hit');
    expect(hit?.source).toBe('lance');
    expect(hit?.shielded).toBe(false);
  });

  it('pushes the diver back along the reverse fire direction even while swimming forward', () => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [dummy('shielded', -2, true)] });
    stepCombatSandbox(s, idleLabInput({ slot: 4 }), 0.016);
    stepCombatSandbox(s, idleLabInput({ pressed: true, forward: 1 }), 0.016);
    const hit = s.events.find(e => e.kind === 'hit');
    expect(hit?.source).toBe('shotgun');
    expect(hit?.shielded).toBe(true);
    for (let i = 0; i < 15; i++) stepCombatSandbox(s, idleLabInput({ forward: 1 }), 0.016);
    expect(s.position[2]).toBeGreaterThan(0.3);
    for (let i = 0; i < 120; i++) stepCombatSandbox(s, idleLabInput({ forward: 1 }), 0.016);
    expect(s.recoilVel).toEqual([0, 0, 0]);
  });

  it('inspects held weapons for 8.0s, ignores empty/item hand, handles interrupts, and ignores swim/sprint', () => {
    expect(INSPECT.stages).toEqual({ raise: 0.4, palmUp: 0.8, faceA: 3.0, faceB: 3.0, putBack: 0.8 });
    const stageSum = Object.values(INSPECT.stages).reduce((acc, v) => acc + v, 0);
    expect(stageSum).toBeCloseTo(8.0, 6);
    expect(INSPECT.duration).toBe(8.0);

    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [dummy('target', -1.8)] });
    stepCombatSandbox(s, idleLabInput({ slot: 3 }), 0.016);
    expect(s.hand).toBe('weapon');
    expect(s.tool).toBe('harpoon');

    // Y enters inspect, swim + Shift sprint keep inspect active, and 8.0s finishes cleanly back to weapon.
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).toMatchObject({ target: { kind: 'weapon', tool: 'harpoon' } });
    for (let i = 0; i < 40; i++) stepCombatSandbox(s, idleLabInput({ forward: 1, sprint: true }), 0.1);
    expect(s.inspect).not.toBeNull();
    for (let i = 0; i < 40; i++) stepCombatSandbox(s, idleLabInput({ forward: 1, sprint: true }), 0.1);
    expect(s.inspect).toBeNull();
    expect(s.hand).toBe('weapon');
    expect(s.tool).toBe('harpoon');

    // Empty or item hand ignores Y.
    s.hand = 'empty';
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).toBeNull();
    s.hand = 'item';
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).toBeNull();

    // First left click cancels inspect WITHOUT firing, swinging, or punching; next click fires normally.
    stepCombatSandbox(s, idleLabInput({ slot: 3 }), 0.016);
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).not.toBeNull();
    const shotsBefore = s.loaded;
    const eventsBefore = s.events.length;
    stepCombatSandbox(s, idleLabInput({ pressed: true, held: true }), 0.016);
    expect(s.inspect).toBeNull();
    expect(s.loaded).toBe(shotsBefore);
    expect(s.events.length).toBe(eventsBefore);
    stepCombatSandbox(s, idleLabInput({ held: false, released: true }), 0.016);
    stepCombatSandbox(s, idleLabInput({ pressed: true, held: true }), 0.016);
    expect(s.loaded).toBe(shotsBefore - 1);

    // R cancels inspect AND triggers reload simultaneously.
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).not.toBeNull();
    stepCombatSandbox(s, idleLabInput({ reload: true }), 0.016);
    expect(s.inspect).toBeNull();
    expect(s.reloadLeft).toBeGreaterThan(0);

    // Digit key cancels inspect AND switches weapon simultaneously.
    stepCombatSandbox(s, idleLabInput({ slot: 1 }), 0.016);
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).not.toBeNull();
    stepCombatSandbox(s, idleLabInput({ slot: 4 }), 0.016);
    expect(s.inspect).toBeNull();
    expect(s.tool).toBe('shotgun');

    // Hurt and E dash each cancel inspect.
    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).not.toBeNull();
    stepCombatSandbox(s, idleLabInput({ hurt: true }), 0.016);
    expect(s.inspect).toBeNull();

    stepCombatSandbox(s, idleLabInput({ inspect: true }), 0.016);
    expect(s.inspect).not.toBeNull();
    stepCombatSandbox(s, idleLabInput({ dash: true }), 0.016);
    expect(s.inspect).toBeNull();
    expect(s.rush?.kind).toBe('dash');
  });
});
