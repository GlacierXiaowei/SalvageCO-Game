import { describe, expect, it } from 'vitest';
import { ARENA_LAYOUT, ARENA_FLOOR, MONSTER_STATS } from '../../data/arena-gallery.ts';
import { HIT_STOP } from '../../data/combat-arsenal.ts';
import { MONSTER_MODELS } from '../../data/monster-models.ts';
import { shielded, type CombatLabInput, type Target } from '../combat-sandbox.ts';
import { createArena, spawnArena, stepMonsterArena, type ArenaInput, type ArenaSandbox } from '../monster-arena.ts';
import { animateMonster, rigMonster } from '../../view/monster-animator.ts';

const DT = 1 / 60;
const idle = (o: Partial<ArenaInput> = {}): ArenaInput => ({
  forward: 0, right: 0, up: 0, sprint: false, yaw: 0, pitch: 0, held: false, pressed: false, released: false,
  dash: false, reload: false, recover: false, reset: false, hurt: false, ...o,
} as CombatLabInput);
/** 刷单只怪，并把它摆到玩家正前方 ahead 米处（玩家面朝 -Z）。 */
function arenaWith(slot: number, ahead: number, active = false): { s: ArenaSandbox; t: Target } {
  const s = createArena(ARENA_LAYOUT, []);
  stepMonsterArena(s, idle({ spawn: slot, toggleMode: active }), DT);
  const t = s.targets[0];
  t.pos = [s.position[0], t.pos[1], s.position[2] - ahead];
  t.monster!.yaw = Math.PI; // 面朝 +Z 的模型转半圈，正对玩家
  return { s, t };
}
const run = (s: ArenaSandbox, seconds: number, o: Partial<ArenaInput> = {}, until?: () => boolean) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { stepMonsterArena(s, idle(o), DT); if (until?.()) return true; }
  return false;
};

describe('monster arena: GDD §12.4 stats', () => {
  it('matches the five monsters hp, damage and timings', () => {
    expect(MONSTER_STATS.drowned).toMatchObject({ hp: 40, damage: 8, speed: 1.8, windup: 0.3, recover: 0.9 });
    expect(MONSTER_STATS.eel).toMatchObject({ hp: 50, damage: 30, reach: 10, windup: 0.5, recover: 0 });
    expect(MONSTER_STATS.spider).toMatchObject({ hp: 100, damage: 20, windup: 0.2, recover: 0.3 });
    expect(MONSTER_STATS.crab).toMatchObject({ hp: 85, damage: 18, recover: 0.9 });
    expect(MONSTER_STATS.juggernaut).toMatchObject({ hp: 160, damage: 30, speed: 1.5, windup: 0.8 });
    for (let slot = 1; slot <= 5; slot++) {
      const s = createArena(ARENA_LAYOUT, []);
      spawnArena(s, slot);
      expect(s.targets).toHaveLength(1);
      expect(s.targets[0].hp).toBe(s.targets[0].maxHp);
    }
    const s = createArena(ARENA_LAYOUT, []);
    spawnArena(s, 6);
    expect(s.targets.map(t => t.monster!.kind).sort()).toEqual(['crab', 'drowned', 'eel', 'juggernaut', 'spider']);
  });
});

describe('monster arena: crab shell', () => {
  it('cuts crowbar 8 → 1.6 and lance 20 → 4.0 in floating point, with no blood on the shell', () => {
    const { s, t } = arenaWith(4, 1.3);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.3);
    expect(t.hp).toBeCloseTo(85 - 1.6, 6);
    expect(s.events.find(e => e.kind === 'hit')?.shielded).toBe(true);
    run(s, 0.4);
    stepMonsterArena(s, idle({ slot: 2 }), DT);
    stepMonsterArena(s, idle({ pressed: true, held: true }), DT);
    stepMonsterArena(s, idle({ released: true }), DT);
    run(s, 0.3);
    expect(t.hp).toBeCloseTo(85 - 1.6 - 4.0, 6);
    expect(t.shield).toBe(true);
  });

  it('breaks after one second of continuous sawing, with an 80 ms break hit-stop', () => {
    const { s, t } = arenaWith(4, 1.2);
    stepMonsterArena(s, idle({ slot: 5 }), DT);
    let stop = 0;
    const broke = run(s, 1.6, { held: true }, () => { stop = s.hitStop; return !t.shield; });
    expect(broke).toBe(true);
    expect(stop).toBeGreaterThanOrEqual(HIT_STOP.shieldBreak - 1e-9);
    expect(s.events.some(e => e.kind === 'break')).toBe(true);
  });

  it('is broken outright by a concussion mine, which also slows it by 80% for 2 s', () => {
    const { s, t } = arenaWith(4, 8);
    stepMonsterArena(s, idle({ slot: 6 }), DT);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    const hit = run(s, 3, {}, () => !t.shield);
    expect(hit).toBe(true);
    expect(t.hp).toBeCloseTo(85 - 50, 6);
    expect(t.slow).toBeGreaterThan(1.9);
    const before = t.monster!.clock;
    run(s, 0.5);
    expect(t.monster!.clock - before).toBeLessThan(0.5 * 0.2 + 0.01);
  });

  it('loses shell protection only during the claw recovery window', () => {
    const { s, t } = arenaWith(4, 1.3, true);
    const m = t.monster!;
    expect(run(s, 3, {}, () => m.phase === 'recover')).toBe(true);
    expect(shielded(t)).toBe(false);
    expect(s.hp).toBe(100 - 18);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.2);
    expect(t.hp).toBeCloseTo(85 - 8, 6);
    expect(s.events.filter(e => e.kind === 'hit').pop()?.shielded).toBe(false);
    run(s, 1.2, {}, () => m.phase !== 'recover');
    expect(shielded(t)).toBe(true);
  });
});

describe('monster arena: attacks and interrupts', () => {
  it('a saw bite interrupts the drowned windup so the claw never lands', () => {
    const { s, t } = arenaWith(1, 1.0, true);
    const m = t.monster!;
    stepMonsterArena(s, idle({ slot: 5 }), DT);
    expect(run(s, 2, { held: true, yaw: Math.PI }, () => m.phase === 'windup')).toBe(true);
    expect(run(s, 0.5, { held: true }, () => m.phase === 'stagger')).toBe(true);
    expect(s.hp).toBe(100);
  });

  it('the spider bites three times while pressing forward, then pants for 1.2 s', () => {
    const { s, t } = arenaWith(3, 1.2, true);
    const m = t.monster!;
    expect(run(s, 4, {}, () => m.phase === 'rest')).toBe(true);
    expect(s.events.filter(e => e.kind === 'monsterStrike').length).toBe(3);
    expect(s.hp).toBe(100 - 60);
    expect(m.phaseLength).toBeCloseTo(1.2, 6);
  });

  it('the juggernaut needs the full 0.8 s windup before its 30 damage slam', () => {
    const { s, t } = arenaWith(5, 1.5, true);
    const m = t.monster!;
    expect(run(s, 2, {}, () => m.phase === 'windup')).toBe(true);
    run(s, 0.75);
    expect(s.hp).toBe(100);
    run(s, 0.1);
    expect(s.hp).toBe(70);
  });

  it('the eel fires a 30 damage bolt after a 0.5 s windup and then cools down for 8 s', () => {
    const { s, t } = arenaWith(2, 8, true);
    const m = t.monster!;
    expect(run(s, 3, {}, () => s.arena.bolts.length > 0)).toBe(true);
    expect(m.cooldown).toBeGreaterThan(7.9);
    expect(run(s, 1.5, {}, () => s.hp < 100)).toBe(true);
    expect(s.hp).toBe(70);
  });

  it('E dash i-frames let the diver pass through a bolt unharmed', () => {
    const { s } = arenaWith(2, 8, true);
    expect(run(s, 3, {}, () => s.arena.bolts.length > 0)).toBe(true);
    const near = () => { const b = s.arena.bolts[0]; return !!b && Math.hypot(b.pos[0] - s.position[0], b.pos[2] - s.position[2]) < 2.6; };
    expect(run(s, 1, {}, near)).toBe(true);
    stepMonsterArena(s, idle({ dash: true }), DT);
    run(s, 1);
    expect(s.hp).toBe(100);
  });

  it('passive mode keeps every monster still and harmless', () => {
    const { s, t } = arenaWith(3, 1.2);
    const start = [...t.pos];
    run(s, 3);
    expect(t.pos).toEqual(start);
    expect(s.hp).toBe(100);
  });
});

describe('monster arena: hit-stop', () => {
  it('a crowbar hit freezes the weapon and the target for ~35 ms, slowing the monster clock to 0.05x', () => {
    const { s, t } = arenaWith(1, 1.1);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.3, {}, () => t.hp < 40);
    expect(t.hp).toBeCloseTo(32, 6);
    expect(s.hitStop).toBeCloseTo(HIT_STOP.crowbar, 6);
    expect(t.freeze).toBeCloseTo(HIT_STOP.crowbar, 6);
    const before = t.monster!.clock;
    stepMonsterArena(s, idle(), DT);
    expect(t.monster!.clock - before).toBeCloseTo(DT * 0.05, 6);
    run(s, 0.1);
    expect(s.hitStop).toBe(0);
  });

  it('ranged hits only freeze the target, never the held weapon', () => {
    const { s, t } = arenaWith(1, 4);
    stepMonsterArena(s, idle({ slot: 3 }), DT);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.5, {}, () => t.hp < 40);
    expect(t.freeze).toBeGreaterThan(0);
    expect(s.hitStop).toBe(0);
  });
});

describe('monster animator', () => {
  it('rigs all 38 joints with the 3A parent/pivot chain', () => {
    const all = Object.values(MONSTER_MODELS).flat();
    expect(all).toHaveLength(38);
    for (const [kind, parts] of Object.entries(MONSTER_MODELS)) {
      const rig = rigMonster(kind as keyof typeof MONSTER_MODELS, [1, 2, 3], [0, 0, 0, 1], {});
      rig.forEach((r, i) => {
        const pivot = parts[i].model.pivot;
        expect(r.pos[0]).toBeCloseTo(1 + pivot[0], 9);
        expect(r.pos[1]).toBeCloseTo(2 + pivot[1], 9);
        expect(r.pos[2]).toBeCloseTo(3 + pivot[2], 9);
      });
    }
  });

  it('opens the eel maw and lights its organ during windup, and swaps the crab bell when broken', () => {
    const { s, t } = arenaWith(2, 8, true);
    run(s, 3, {}, () => t.monster!.phase === 'windup');
    const view = animateMonster(t.monster!, t, t.pos[1] - MONSTER_STATS.eel.center - ARENA_FLOOR);
    expect(view.hidden.has('organ-dim')).toBe(true);
    expect(view.hidden.has('organ-lit')).toBe(false);
    const crab = arenaWith(4, 3).t;
    expect(animateMonster(crab.monster!, crab, 0).hidden.has('shell-broken')).toBe(true);
    crab.shield = false;
    expect(animateMonster(crab.monster!, crab, 0).hidden.has('shell')).toBe(true);
  });
});
