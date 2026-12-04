import { describe, expect, it } from 'vitest';
import { COMBAT, CONTRACT_ORDER, TUNING } from '../../data/config.ts';
import { MONSTER_DENS, SHIP, shipSolids } from '../../data/ship.ts';
import { createCombat, reload, selectTool, spendKit, stepCombat, useTool, type Combat } from '../combat.ts';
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

describe('crowbar', () => {
  it('hits a monster in front within reach, respects its cooldown, and kills after enough hits', () => {
    const c = fresh();
    const pos = facing(2);
    expect(useTool(c, pos, 0, 0)).toBe('swing');
    expect(c.monsters[0].hp).toBe(COMBAT.angler.hp - COMBAT.crowbar.damage);
    expect(useTool(c, pos, 0, 0)).toBe(null);
    expect(c.monsters[0].hp).toBe(COMBAT.angler.hp - COMBAT.crowbar.damage);
    for (let n = 0; n < 5 && c.monsters[0].state !== 'dead'; n++) {
      c.cooldown = 0;
      useTool(c, pos, 0, 0);
    }
    expect(c.monsters[0].state).toBe('dead');
    expect(c.monsters[0].hp).toBe(0);
    // 死掉的怪不再咬人。
    for (let i = 0; i < 50; i++) expect(stepCombat(c, 0.1, pos)).toBe(0);
  });
  it('misses when facing away or out of reach', () => {
    const c = fresh();
    useTool(c, facing(2), Math.PI, 0);
    expect(c.monsters[0].hp).toBe(COMBAT.angler.hp);
    c.cooldown = 0;
    useTool(c, facing(COMBAT.crowbar.range + 3), 0, 0);
    expect(c.monsters[0].hp).toBe(COMBAT.angler.hp);
  });
  it('a hit monster wakes up and comes for the diver', () => {
    const c = fresh();
    useTool(c, facing(2), 0, 0);
    expect(c.monsters[0].state).toBe('chase');
  });
});

describe('harpoon gun', () => {
  it('fires one loaded spear, needs R to reload, and runs out when no spears are left', () => {
    const c = fresh('C');
    selectTool(c, 'harpoon');
    const pos: [number, number, number] = [0, -10, 30];
    expect(reload(c)).toBe(false);
    expect(useTool(c, pos, 0, 0)).toBe('fire');
    expect(c.spears).toBe(COMBAT.harpoon.spears - 1);
    c.cooldown = 0;
    expect(useTool(c, pos, 0, 0)).toBe(null);
    expect(reload(c)).toBe(true);
    expect(reload(c)).toBe(false);
    stepCombat(c, COMBAT.harpoon.reload + 0.01, [0, -10, 60]);
    expect(c.loaded).toBe(true);
    for (let n = 0; n < 20; n++) {
      c.cooldown = 0;
      if (useTool(c, pos, 0, 0) === 'fire') { reload(c); stepCombat(c, COMBAT.harpoon.reload + 0.01, [0, -10, 60]); }
    }
    expect(c.spears).toBe(0);
    expect(c.loaded).toBe(false);
    expect(reload(c)).toBe(false);
  });
  it('a spear damages the monster it hits and can be picked up again where it stopped', () => {
    const c = fresh();
    selectTool(c, 'harpoon');
    // 站位必须留在舱室内（走廊隔墙在 z = ±SHIP.aisle），否则叉子一出膛就撞墙。
    const pos = facing(3.5);
    expect(segmentBlocked(pos, den, shipSolids())).toBe(false);
    expect(useTool(c, pos, 0, 0)).toBe('fire');
    for (let i = 0; i < 30; i++) stepCombat(c, 0.02, pos);
    expect(c.monsters[0].hp).toBe(COMBAT.angler.hp - COMBAT.harpoon.damage);
    expect(c.shots).toHaveLength(1);
    expect(c.shots[0].flying).toBe(false);
    const before = c.spears;
    stepCombat(c, 0.02, c.shots[0].pos);
    expect(c.spears).toBe(before + 1);
    expect(c.shots).toHaveLength(0);
  });
  it('a spear stops at a wall instead of passing through it', () => {
    const c = fresh('C');
    selectTool(c, 'harpoon');
    // 从 3 号货舱朝正上方射：停在这一层的天花板下面。
    useTool(c, den, 0, Math.PI / 2);
    for (let i = 0; i < 100; i++) stepCombat(c, 0.02, [den[0], den[1], den[2] + 8]);
    expect(c.shots[0].flying).toBe(false);
    expect(c.shots[0].pos[1]).toBeLessThan(SHIP.middle - SHIP.slab);
    expect(c.shots[0].pos[1]).toBeGreaterThan(den[1]);
  });
  it('a spear that hits nothing stops at its maximum range', () => {
    const c = fresh('C');
    selectTool(c, 'harpoon');
    const pos: [number, number, number] = [0, -10, 40];
    useTool(c, pos, 0, 0);
    for (let i = 0; i < 200; i++) stepCombat(c, 0.02, [0, -10, 80]);
    expect(c.shots[0].flying).toBe(false);
    expect(distance(c.shots[0].pos, pos)).toBeCloseTo(COMBAT.harpoon.range, 0);
  });
});

describe('repair kit', () => {
  it('is offered only when one is carried and is spent by the caller', () => {
    const none = fresh('A', 0);
    selectTool(none, 'repair');
    expect(useTool(none, facing(2), 0, 0)).toBe(null);
    const c = fresh('A', 99);
    expect(c.kits).toBe(COMBAT.repairKit.carryMax);
    selectTool(c, 'repair');
    expect(useTool(c, facing(2), 0, 0)).toBe('repair');
    expect(c.kits).toBe(COMBAT.repairKit.carryMax);
    spendKit(c);
    expect(c.kits).toBe(COMBAT.repairKit.carryMax - 1);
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

  it('starts with one reserve pack for each weapon and restores both full loads on reset', () => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [] });
    expect(ARSENAL.harpoon).toMatchObject({ capacity: 16, reservePack: 24 });
    expect(ARSENAL.shotgun).toMatchObject({ capacity: 8, reservePack: 12 });
    expect([s.loaded, s.reserve, s.shotgunLoaded, s.shotgunReserve]).toEqual([4, 36, 2, 18]);
    stepCombatSandbox(s, idleLabInput({ slot: 3, pressed: true }), 0.016);
    expect(combatHud(s).status).toContain('深海复合弓弩  ·  膛内 3/4 · 备用 36');
    stepCombatSandbox(s, idleLabInput(), 0.3);
    stepCombatSandbox(s, idleLabInput({ slot: 4, pressed: true }), 0.016);
    expect(combatHud(s).status).toContain('膛内 1/2 · 备用 18');
    stepCombatSandbox(s, idleLabInput({ reset: true }), 0.016);
    expect([s.loaded, s.reserve, s.shotgunLoaded, s.shotgunReserve]).toEqual([4, 36, 2, 18]);
    expect(s.projectiles).toHaveLength(0);
  });

  it('automatically retrieves a wall bolt at 2 m in 3D after launch protection, up to 40 carried', () => {
    const s = createCombatSandbox({
      spawn: [0, 0, 0], solids: [{ min: [-3, -3, -1.5], max: [3, 3, -1.2] }], targets: [],
    });
    stepCombatSandbox(s, idleLabInput({ slot: 3, pressed: true }), 0.05);
    expect(s.projectiles[0].flying).toBe(false);
    stepCombatSandbox(s, idleLabInput(), 0.19);
    expect(s.projectiles).toHaveLength(1);

    s.position = [0, 1.61, 0];
    stepCombatSandbox(s, idleLabInput(), 0.02);
    expect(s.reserve).toBe(36);
    s.position = [0, 1.6, 0];
    s.reserve++;
    stepCombatSandbox(s, idleLabInput({ yaw: Math.PI }), 0.016);
    expect(s.projectiles).toHaveLength(1);
    expect(s.loaded + s.reserve).toBe(40);

    s.reserve--;
    stepCombatSandbox(s, idleLabInput({ yaw: Math.PI }), 0.016);
    expect(s.projectiles).toHaveLength(0);
    expect(s.loaded + s.reserve).toBe(40);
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

  it('keeps lance charging state and scaled range when stamina depletes mid-charge', () => {
    expect(ARSENAL.lance.range).toBe(2.45);
    expect(ARSENAL.lance.minRush).toBe(0.90);
    const layout: CombatLayout = { spawn: [0, 0, 0], solids: [], targets: [] };
    const s = createCombatSandbox(layout);
    s.stamina = 10;
    stepCombatSandbox(s, idleLabInput({ slot: 2, pressed: true, held: true }), 0.016);
    for (let i = 0; i < 60; i++) {
      stepCombatSandbox(s, idleLabInput({ held: true }), 0.016);
    }
    expect(s.stamina).toBe(0);
    expect(s.exhausted).toBe(true);
    expect(s.charging).toBe(true);
    expect(s.charge).toBeCloseTo(10 / ARSENAL.lance.stamina, 4);
    expect(s.charge).toBeLessThan(1);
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

  it.each([2, 3])('refunds exactly one charge as soon as a dash kills, starting with %i charges', (charges) => {
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [
      { ...dummy('already dead', -0.4), hp: 0 }, dummy('survivor', -1),
      { ...dummy('first kill', -2), hp: 20 }, { ...dummy('second kill', -3.6), hp: 20 },
    ] });
    s.charges = charges;
    stepCombatSandbox(s, idleLabInput({ dash: true }), 0.025);
    expect(s.charges).toBe(charges - 1);
    while (s.targets[2].hp > 0 && s.rush) stepCombatSandbox(s, idleLabInput(), 0.016);
    expect(s.rush).not.toBeNull();
    expect(s.targets[2].hp).toBe(0);
    expect(s.targets[3].hp).toBeGreaterThan(0);
    expect(s.charges).toBe(charges);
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
});
