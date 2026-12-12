import { describe, expect, it } from 'vitest';
import { ARENA_FLOOR, ARENA_LAYOUT, ARENA_TUNING, CLIMB_SURFACES, CRAB_RAGE, MONSTER_SCALE, MONSTER_STATS } from '../../data/arena-gallery.ts';
import { ARSENAL, HIT_STOP, SHIELD } from '../../data/combat-arsenal.ts';
import { MONSTER_MODELS } from '../../data/monster-models.ts';
import { combatHud, createCombatSandbox, shielded, stepCombatSandbox, type CombatLabInput, type Target } from '../combat-sandbox.ts';
import { createArena, eelRecoverPace, FLOOR, landOnFloor, liveStats, spawnArena, stepMonsterArena, type ArenaInput, type ArenaSandbox } from '../monster-arena.ts';
import { createDive, stepDive } from '../dive.ts';
import { createCombat } from '../combat.ts';
import { createRng } from '../loot.ts';
import { animateMonster, attackCurve, rigMonster } from '../../view/monster-animator.ts';
import { bodies } from '../ship-nav3d.ts';

const DT = 1 / 60;
const idle = (o: Partial<ArenaInput> = {}): ArenaInput => ({
  forward: 0, right: 0, up: 0, sprint: false, yaw: 0, pitch: 0, held: false, pressed: false, released: false,
  dash: false, reload: false, reset: false, hurt: false, ...o,
} as CombatLabInput);
/** 刷单只怪，摆到玩家正前方 ahead 米处（玩家面朝 -Z）并面朝玩家；巨蛛先放回地面。 */
function arenaWith(slot: number, ahead: number, active = false): { s: ArenaSandbox; t: Target } {
  const s = createArena(ARENA_LAYOUT, []);
  stepMonsterArena(s, idle({ spawn: slot, toggleMode: active }), DT);
  const t = s.targets[0], m = t.monster!;
  if (m.kind === 'spider') landOnFloor(t, m);
  t.pos = [s.position[0], t.pos[1], s.position[2] - ahead];
  m.yaw = 0; m.fwd = [0, 0, 1];
  return { s, t };
}
const run = (s: ArenaSandbox, seconds: number, o: Partial<ArenaInput> = {}, until?: () => boolean) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { stepMonsterArena(s, idle(o), DT); if (until?.()) return true; }
  return false;
};
/** 让怪物直接进入某一阶段的开头（用于分区判定）。 */
const begin = (t: Target, phase: 'windup', length: number) => Object.assign(t.monster!, { phase, phaseTime: 0, phaseLength: length });

it('cancels an arena windup and an on-target eel bolt in the extraction confirmation step', () => {
  const { s, t } = arenaWith(2, 4, true);
  const combat = Object.assign(createCombat('C', createRng(1)), s);
  const hatch = combat.position;
  const dive = createDive(1, { combat, extractionPoint: hatch });
  begin(t, 'windup', .1);
  t.monster!.alert = true;
  combat.arena.bolts.push({ id: 1, pos: hatch, dir: [0, 0, 1], travelled: 0 });
  combat.pendingStrike = { kind: 'crowbar', left: .01 };
  stepDive(dive, .1, hatch, { type: 'boat', id: 'boat' }, false, true);
  expect(dive.phase).toBe('success');
  expect(dive.damageTaken).toBe(0);
  expect(t.monster).toMatchObject({ phase: 'idle', alert: false });
  expect(combat.pendingStrike).toBeNull();
  expect(combat.arena.bolts).toEqual([]);
  const hp = combat.hp;
  run(combat, 4);
  stepDive(dive, .1, hatch, null, false, false);
  expect(combat.hp).toBe(hp);
  expect(dive.durability).toBe(dive.maxDurability);
});

describe('arsenal and monster tuning (GDD §12.2 / §12.4, 2026-12-04)', () => {
  it('harpoon deals 15 per spear (60 per 4-spear clip)', () => {
    expect(ARSENAL.harpoon.damage).toBe(15);
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [], targets: [{ id: 'd', pos: [0, 0, -4], size: [0.72, 1.8, 0.72], shield: false, movable: false }] });
    stepCombatSandbox(s, idle({ slot: 3, pressed: true }), DT);
    for (let i = 0; i < 30; i++) stepCombatSandbox(s, idle(), DT);
    expect(s.targets[0].maxHp - s.targets[0].hp).toBeCloseTo(15, 9);
  });

  it('spreads move speeds into five tiers and keeps hp, damage and timings', () => {
    expect(MONSTER_STATS.juggernaut).toMatchObject({ hp: 160, damage: 30, speed: 1.15, windup: 0.8, recover: 1.9 });
    expect(MONSTER_STATS.crab).toMatchObject({ hp: 85, damage: 18, speed: 1.4, windup: 0.3, recover: 1.5 });
    expect(MONSTER_STATS.drowned).toMatchObject({ hp: 40, damage: 8, speed: 1.8, windup: 0.3, recover: 0.9 });
    expect(MONSTER_STATS.eel).toMatchObject({ hp: 50, damage: 25, speed: 2.6, reach: 10, windup: 0.5, recover: 2.5 });
    expect(MONSTER_STATS.spider).toMatchObject({ hp: 100, damage: 20, speed: 4.3, windup: 0.2, recover: 0.3 });
    expect(ARENA_TUNING).toMatchObject({ leapRange: 5.5, leapCooldown: 5, slamFrontHeight: 3.5 * MONSTER_SCALE.juggernaut, slamFrontStun: 1.6, slamWaveStun: 1.2, packRadius: 12 });
    expect(SHIELD.breakDamage).toBe(20);
    expect(CRAB_RAGE).toMatchObject({ speed: 2.6, windup: 0.15, recover: 0.22, damage: 9, mass: 0.9 });
    expect(ARENA_TUNING.eelCooldown).toBe(1);
    const s = createArena(ARENA_LAYOUT, []);
    spawnArena(s, 6);
    expect(s.targets.map(t => t.monster!.kind).sort()).toEqual(['crab', 'drowned', 'eel', 'juggernaut', 'spider']);
  });
});

describe('crab shell: 95% reduction and 5-point poise', () => {
  it('cuts crowbar 8 → 0.4 and lance 20 → 1.0, adding 0.5 / 1.0 poise shown on the HUD', () => {
    const { s, t } = arenaWith(4, 1.3);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.3);
    expect(t.hp).toBeCloseTo(85 - 0.4, 9);
    expect(t.poise).toBeCloseTo(0.5, 9);
    const hit = s.events.find(e => e.kind === 'hit');
    expect(hit?.shielded).toBe(true);
    expect(hit?.poise).toBeCloseTo(0.1, 9);
    expect(s.mark).toBe('shell');
    expect(combatHud(s).hit).toContain('护盾 4.5/5');
    run(s, 0.4);
    stepMonsterArena(s, idle({ slot: 2 }), DT);
    stepMonsterArena(s, idle({ pressed: true, held: true }), DT);
    stepMonsterArena(s, idle({ released: true }), DT);
    run(s, 0.3);
    expect(t.hp).toBeCloseTo(85 - 0.4 - 1.0, 9);
    expect(t.poise).toBeCloseTo(1.5, 9);
    expect(t.shield).toBe(true);
  });

  it('a concussion mine (5.0) shatters it in one blast (+20 shell-break damage) and slows the crab 80% for 2 s', () => {
    const { s, t } = arenaWith(4, 8);
    stepMonsterArena(s, idle({ slot: 6 }), DT);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    expect(run(s, 3, {}, () => !t.shield)).toBe(true);
    expect(t.hp).toBeCloseTo(85 - 50 - 20, 9);
    expect(s.lastHit?.damage).toBeCloseTo(70, 9);
    expect(t.slow).toBeGreaterThan(1.9);
    const before = t.monster!.clock;
    run(s, 0.5);
    expect(t.monster!.clock - before).toBeLessThan(0.5 * 0.2 + 0.01);
  });

  it('the saw (1.0 per 0.2 s bite) breaks it on the fifth bite, with an 80 ms break hit-stop', () => {
    const { s, t } = arenaWith(4, 1.2);
    stepMonsterArena(s, idle({ slot: 5 }), DT);
    let bites = 0, stop = 0;
    const broke = run(s, 1.6, { held: true }, () => { bites = s.events.filter(e => e.source === 'saw').length; stop = s.hitStop; return !t.shield; });
    expect(broke).toBe(true);
    expect(bites).toBe(5);
    expect(stop).toBeGreaterThanOrEqual(HIT_STOP.shieldBreak - 1e-9);
  });

  it('two point-blank shotgun blasts (2.5 each) break it; a far blast only adds about 1.0', () => {
    const near = arenaWith(4, 1.6);
    stepMonsterArena(near.s, idle({ slot: 4 }), DT);
    stepMonsterArena(near.s, idle({ pressed: true }), DT);
    expect(near.t.poise).toBeCloseTo(2.5, 9);
    const spot = [...near.s.position] as [number, number, number];
    run(near.s, 1.2);
    near.s.position = spot; near.s.recoilVel = [0, 0, 0];
    stepMonsterArena(near.s, idle({ pressed: true }), DT);
    expect(near.t.shield).toBe(false);
    const far = arenaWith(4, 7.9);
    stepMonsterArena(far.s, idle({ slot: 4 }), DT);
    stepMonsterArena(far.s, idle({ pressed: true }), DT);
    expect(far.t.poise).toBeGreaterThan(1.0);
    expect(far.t.poise).toBeLessThan(1.1);
  });

  it('a full lance thrust adds 1.5, the E dash 1.0 and a harpoon 0.5', () => {
    expect(SHIELD.hits).toMatchObject({ crowbar: 0.5, harpoon: 0.5, lance: 1.0, thrust: 1.5, saw: 1.0, mine: 5.0, dash: 1.0 });
    const thrust = arenaWith(4, 3.2);
    stepMonsterArena(thrust.s, idle({ slot: 2, pressed: true, held: true }), DT);
    run(thrust.s, 1.0, { held: true });
    stepMonsterArena(thrust.s, idle({ released: true }), DT);
    run(thrust.s, 0.6);
    expect(thrust.t.poise).toBeCloseTo(1.5, 9);
    const dash = arenaWith(4, 3);
    stepMonsterArena(dash.s, idle({ dash: true }), DT);
    run(dash.s, 0.4);
    expect(dash.t.poise).toBeCloseTo(1.0, 9);
    const harpoon = arenaWith(4, 5);
    stepMonsterArena(harpoon.s, idle({ slot: 3, pitch: -0.1, pressed: true }), DT);
    run(harpoon.s, 0.5);
    expect(harpoon.t.poise).toBeCloseTo(0.5, 9);
    expect(harpoon.t.hp).toBeCloseTo(85 - 0.75, 9);
  });

  it('loses shell protection only during the claw recovery window', () => {
    const { s, t } = arenaWith(4, 1.3, true);
    const m = t.monster!;
    expect(run(s, 3, {}, () => m.phase === 'recover')).toBe(true);
    expect(shielded(t)).toBe(false);
    expect(s.hp).toBe(100 - 18);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.2);
    expect(t.hp).toBeCloseTo(85 - 8, 9);
    run(s, 2, {}, () => m.phase !== 'recover');
    expect(shielded(t)).toBe(true);
  });

  it('turns into a 2.6 m/s, 9-damage, 0.15 s windup glass cannon once the shell breaks', () => {
    const { s, t } = arenaWith(4, 9, true);
    stepMonsterArena(s, idle({ slot: 6 }), DT);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    expect(run(s, 3, {}, () => !t.shield)).toBe(true);
    run(s, 2.5, {}, () => t.slow === 0);
    const m = t.monster!;
    expect(m.rage).toBe(true);
    expect(m.mass).toBe(0.9);
    expect(liveStats(m)).toMatchObject({ speed: 2.6, windup: 0.15, recover: 0.22, damage: 9 });
    t.pos = [s.position[0], t.pos[1], s.position[2] - 6];
    const z0 = t.pos[2];
    run(s, 0.5);
    expect((t.pos[2] - z0) / 0.5).toBeGreaterThan(2.2);
    expect(run(s, 3, {}, () => s.hp < 100)).toBe(true);
    expect(s.hp).toBe(91);
  });
});

describe('eel: 2.5 s recovery and startled tail-flick retreat', () => {
  it('fires a 25 damage bolt after a 0.5 s windup, then recovers for 2.5 s without firing', () => {
    const { s, t } = arenaWith(2, 8, true);
    const m = t.monster!;
    expect(run(s, 3, {}, () => s.arena.bolts.length > 0)).toBe(true);
    expect(m.phase).toBe('recover');
    expect(m.phaseLength).toBe(2.5);
    expect(run(s, 1.5, {}, () => s.hp < 100)).toBe(true);
    expect(s.hp).toBe(75);
    expect(run(s, 0.8, {}, () => m.phase !== 'recover')).toBe(false);
    expect(run(s, 2, {}, () => m.phase === 'chase')).toBe(true);
    expect(m.cooldown).toBe(0);
  });

  it('swims at 50% speed for the first second of recovery, ramps back to 100% over the next second, then 0.5 s at full speed', () => {
    expect(eelRecoverPace(0)).toBe(0.5);
    expect(eelRecoverPace(0.99)).toBe(0.5);
    expect(eelRecoverPace(1.5)).toBeCloseTo(0.75, 9);
    expect(eelRecoverPace(2)).toBe(1);
    expect(eelRecoverPace(2.4)).toBe(1);
    const { s, t } = arenaWith(2, 8, true);
    const m = t.monster!;
    expect(run(s, 3, {}, () => m.phase === 'recover')).toBe(true);
    const at = [...t.pos];
    run(s, 0.9);
    const slow = Math.hypot(t.pos[0] - at[0], t.pos[2] - at[2]);
    expect(slow).toBeGreaterThan(0);
    expect(slow).toBeLessThanOrEqual(MONSTER_STATS.eel.speed * 0.5 * 0.9 + 1e-6);
  });

  it('cannot tail-flick away while recovering, even when the diver closes inside 4 m', () => {
    const { s, t } = arenaWith(2, 8, true);
    const m = t.monster!;
    expect(run(s, 3, {}, () => m.phase === 'recover')).toBe(true);
    t.pos = [s.position[0], s.position[1], s.position[2] - 2];
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.3);
    expect(m.phase).toBe('recover');
  });

  it('flees at 4.8 m/s for 0.55 s when the diver closes inside 4 m, then waits 2.2 s before fleeing again', () => {
    const { s, t } = arenaWith(2, 2.5, true);
    const m = t.monster!;
    stepMonsterArena(s, idle(), DT);
    expect(m.phase).toBe('flee');
    const start = Math.hypot(t.pos[0] - s.position[0], t.pos[2] - s.position[2]);
    run(s, ARENA_TUNING.fleeTime);
    const gained = Math.hypot(t.pos[0] - s.position[0], t.pos[2] - s.position[2]) - start;
    expect(gained).toBeGreaterThan(2.0);
    expect(m.fleeCooldown).toBeGreaterThan(1.5);
  });
});

describe('juggernaut slam zones and stun', () => {
  const slam = (yaw: number, height: number) => {
    const { s, t } = arenaWith(5, 1.5, true);
    s.position = [s.position[0], ARENA_FLOOR + height, s.position[2]];
    t.monster!.yaw = yaw;
    begin(t, 'windup', MONSTER_STATS.juggernaut.windup);
    run(s, 0.85);
    return s;
  };

  it('a frontal hit deals 30 and stuns for 1.6 s', () => {
    const s = slam(0, 1.25);
    expect(s.hp).toBe(70);
    expect(s.stun).toBeGreaterThan(1.5);
    expect(combatHud(s).status).toContain('眩晕');
  });

  it('the frontal zone reaches the scaled height above its feet', () => {
    const limit = 3.5 * MONSTER_SCALE.juggernaut;
    expect(slam(0, limit - 0.05).hp).toBe(70);
    expect(slam(0, limit + 0.05).hp).toBe(100);
  });

  it('the ground shockwave behind it stuns for 1.2 s; swimming above its scaled height dodges it', () => {
    const low = slam(Math.PI, 1.25);
    expect(low.hp).toBe(100);
    expect(low.stun).toBeGreaterThan(1.1);
    expect(low.stun).toBeLessThanOrEqual(1.2);
    const high = slam(Math.PI, 1.35 * MONSTER_SCALE.juggernaut + 0.05);
    expect(high.hp).toBe(100);
    expect(high.stun).toBe(0);
  });

  it('stun locks movement and attacks; E dash i-frames make the diver immune', () => {
    const s = slam(0, 1.25);
    const pos = [...s.position], actionAt = s.actionAt;
    run(s, 0.3, { forward: 1, pressed: true });
    expect(s.position).toEqual(pos);
    expect(s.actionAt).toBe(actionAt);
    const { s: d, t } = arenaWith(5, 1.5, true);
    begin(t, 'windup', MONSTER_STATS.juggernaut.windup);
    run(d, 0.75);
    stepMonsterArena(d, idle({ dash: true, yaw: Math.PI / 2 }), DT);
    run(d, 0.1);
    expect(d.stun).toBe(0);
  });
});

describe('spider: wall spawn, wall bites and 3D pounce', () => {
  it('F3 spawns it 2.4 m up the nearest bulkhead with its belly against the wall', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3 }), DT);
    const t = s.targets[0], m = t.monster!;
    expect(m.surface).toBeGreaterThanOrEqual(0);
    const wall = CLIMB_SURFACES[m.surface];
    expect(wall.axis).toBe(2); // 玩家在 z = 9，最近的是南墙
    expect(m.up).toEqual([0, 0, -1]);
    expect(t.pos[1]).toBeCloseTo(ARENA_FLOOR + 2.4, 9);
    run(s, 2);
    expect(m.surface).toBe(CLIMB_SURFACES.indexOf(wall));
  });

  it('bites three times straight from the wall when the diver hovers next to it', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!, wall = CLIMB_SURFACES[m.surface];
    s.position = [s.position[0], ARENA_FLOOR + 2.3, wall.at - 1.1];
    expect(run(s, 4, {}, () => m.phase === 'rest')).toBe(true);
    expect(m.surface).toBeGreaterThanOrEqual(0);
    expect(s.hp).toBe(40);
  });

  it('a wall bite misses a diver that crosses behind the spider during windup', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!;
    const [x, y, z] = t.pos;
    s.position = [x + 0.65, y, z - 0.6];
    expect(run(s, 1, {}, () => m.phase === 'windup')).toBe(true);
    s.position = [x - 0.65, y, z - 0.6];
    expect(run(s, 1, {}, () => m.phase === 'recover')).toBe(true);
    expect(s.hp).toBe(100);
  });

  it('lurks motionless on the wall until the diver comes into sight within 5.5 m, even as the diver strafes', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!, wall = CLIMB_SURFACES[m.surface];
    s.position = [s.position[0], ARENA_FLOOR + 1.2, wall.at - 6.5];
    const at = [...t.pos];
    run(s, 1.5);
    s.position = [s.position[0] + 3, s.position[1], s.position[2]];
    run(s, 1.5);
    expect(t.pos).toEqual(at);
    expect(m.speed).toBe(0);
    expect(m.alert).toBe(false);
    s.position = [at[0], ARENA_FLOOR + 1.2, wall.at - 4.5];
    stepMonsterArena(s, idle(), DT);
    expect(m.alert).toBe(true);
    expect(m.phase).toBe('leap');
  });

  it('joins the fight when another monster is already chasing a diver within 12 m', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 6, toggleMode: true }), DT);
    const spider = s.targets.find(t => t.monster!.kind === 'spider')!;
    const d = Math.hypot(...[0, 1, 2].map(k => s.position[k] - spider.pos[k]));
    expect(d).toBeLessThanOrEqual(ARENA_TUNING.packRadius);
    stepMonsterArena(s, idle(), DT);
    expect(spider.monster!.alert).toBe(true);
  });

  it('once engaged it never goes back to lurking: a diver running off makes it climb down and give chase', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!, wall = CLIMB_SURFACES[m.surface];
    m.alert = true; m.leapCooldown = 5;
    s.position = [s.position[0], ARENA_FLOOR + 1.2, wall.at - 12];
    expect(run(s, 3, {}, () => m.surface === FLOOR)).toBe(true);
    const gap = Math.hypot(t.pos[0] - s.position[0], t.pos[2] - s.position[2]);
    run(s, 1);
    expect(Math.hypot(t.pos[0] - s.position[0], t.pos[2] - s.position[2])).toBeLessThan(gap - 2);
    expect(m.alert).toBe(true);
  });

  it('does not pounce from beyond 5.5 m', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!, wall = CLIMB_SURFACES[m.surface];
    m.alert = true;
    s.position = [t.pos[0], t.pos[1], wall.at - 6.3];
    expect(run(s, 0.3, {}, () => m.phase === 'leap')).toBe(false);
  });

  it('pounces along a straight 3D line, bites in the air, lands ready to move, and cannot pounce again for 5 s', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!, wall = CLIMB_SURFACES[m.surface];
    s.position = [s.position[0], ARENA_FLOOR + 2.6, wall.at - 3.2];
    let peak = 0;
    expect(run(s, 3, {}, () => { if (m.phase === 'leap') peak = Math.max(peak, Math.hypot(...m.velocity)); return s.hp < 100; })).toBe(true);
    expect(peak).toBeCloseTo(ARENA_TUNING.leapSpeed, 6);
    expect(s.hp).toBe(80);
    expect(t.pos[1]).toBeGreaterThan(ARENA_FLOOR + 1.5);
    expect(run(s, 2, {}, () => m.surface === FLOOR)).toBe(true);
    expect(m.phase).toBe('chase');
    expect(m.leapCooldown).toBeCloseTo(ARENA_TUNING.leapCooldown, 1);
    s.position = [s.position[0] + 2, s.position[1], s.position[2] - 2];
    const at = [...t.pos];
    expect(run(s, 4.5, {}, () => m.phase === 'leap')).toBe(false);
    expect(t.pos).not.toEqual(at);
  });

  it('bites three times straight from a pillar face after hopping round its corner', () => {
    const s = createArena(ARENA_LAYOUT, []);
    stepMonsterArena(s, idle({ spawn: 3, toggleMode: true }), DT);
    const t = s.targets[0], m = t.monster!;
    const east = CLIMB_SURFACES.findIndex((c, i) => i >= 4 && c.axis === 0 && c.sign === 1);
    const pillar = CLIMB_SURFACES[east], north = east + 3;
    landOnFloor(t, m);
    t.pos = [pillar.at + 0.4, ARENA_FLOOR + 2, pillar.span[0]];
    Object.assign(m, { surface: east, up: [1, 0, 0], fwd: [0, 1, 0], alert: true, cooldown: 0, leapCooldown: 5 });
    const face = CLIMB_SURFACES[north];
    s.position = [pillar.at - 0.3, ARENA_FLOOR + 2, face.at - 1.5];
    expect(run(s, 2, {}, () => m.surface === north)).toBe(true);
    expect(run(s, 2, {}, () => s.hp < 100)).toBe(true);
  });

  it('a floor spider bites a diver hovering 1.6 m up and pounces straight up at one hovering 2.6 m up', () => {
    const { s } = arenaWith(3, 4, true);
    s.position = [s.position[0], ARENA_FLOOR + 1.6, s.position[2]];
    expect(run(s, 3, {}, () => s.hp < 100)).toBe(true);
    const { s: high, t: h } = arenaWith(3, 4, true);
    high.position = [high.position[0], ARENA_FLOOR + 2.6, high.position[2]];
    expect(run(high, 1, {}, () => h.monster!.phase === 'leap')).toBe(true);
  });

  it('with the pounce on cooldown it climbs the nearest wall or pillar to reach a high diver', () => {
    const { s, t } = arenaWith(3, 4, true);
    const m = t.monster!, wall = CLIMB_SURFACES[1];
    m.leapCooldown = 5;
    s.position = [s.position[0], ARENA_FLOOR + 2.8, wall.at - 1.5];
    t.pos = [s.position[0] + 3, t.pos[1], s.position[2] - 4];
    expect(run(s, 4, {}, () => m.surface >= 0)).toBe(true);
    expect(run(s, 3, {}, () => s.hp < 100)).toBe(true);
  });

  it('climbs over a pillar standing between it and the diver instead of pushing into it', () => {
    const { s, t } = arenaWith(3, 4, true);
    const p = CLIMB_SURFACES[4 + 4 * 3 + 3]; // (6.5, 6.5) 柱的 -Z 面
    t.monster!.leapCooldown = 5;
    t.pos = [p.span[0], t.pos[1], p.at + 0.6 + 2.2];
    s.position = [p.span[0], ARENA_FLOOR + 1.2, p.at - 1.2];
    let climbed = false;
    expect(run(s, 5, {}, () => { climbed ||= t.monster!.surface >= 0; return s.hp < 100; })).toBe(true);
    expect(climbed).toBe(true);
  });

  it('really leaves the floor when pouncing up at a diver hovering 4.2 m overhead (no one-frame twitch)', () => {
    const { s, t } = arenaWith(3, 3, true);
    const m = t.monster!;
    s.position = [s.position[0], ARENA_FLOOR + 4.2, s.position[2]];
    let peak = -Infinity;
    expect(run(s, 3, {}, () => { peak = Math.max(peak, t.pos[1]); return s.hp < 100; })).toBe(true);
    expect(peak).toBeGreaterThan(ARENA_FLOOR + 2.4);
    expect(m.leapCooldown).toBe(0);
    expect(run(s, 2, {}, () => m.surface === FLOOR)).toBe(true);
  });

  it('gives up after 12 s without a chance to strike and goes back to lurk 2.4 m up the nearest wall', () => {
    const { s, t } = arenaWith(3, 2, true);
    const m = t.monster!;
    s.position = [s.position[0], ARENA_FLOOR + 6.5, s.position[2] - 2];
    expect(run(s, 11, {}, () => m.retreat)).toBe(false);
    expect(run(s, 2, {}, () => m.retreat)).toBe(true);
    expect(run(s, 12, {}, () => m.surface >= 0 && !m.retreat)).toBe(true);
    expect(m.alert).toBe(false);
    expect(t.pos[1]).toBeCloseTo(ARENA_FLOOR + ARENA_TUNING.wallSpawnHeight, 6);
    // 失去兴趣后不再被「别的怪在追」拉回，只有被打中或进入视线范围才会再参战。
    stepMonsterArena(s, idle(), DT);
    expect(m.alert).toBe(false);
  });

  it('the killing blow gets a longer 0.1 s hit-stop and is flagged for the kill effect', () => {
    const { s, t } = arenaWith(1, 1.1);
    t.hp = 1;
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.3, {}, () => t.hp <= 0);
    expect(t.freeze).toBeGreaterThan(HIT_STOP.crowbar);
    expect(s.events.find(e => e.kind === 'hit')?.kill).toBe(true);
    expect(s.mark).toBe('kill');
    expect(combatHud(s).mark).toBe('kill');
    expect(HIT_STOP.kill).toBe(0.1);
  });

  it('a floor spider bites a diver who just stands still', () => {
    const { s, t } = arenaWith(3, 5, true);
    expect(t.monster!.surface).toBe(FLOOR);
    expect(run(s, 3, {}, () => s.hp < 100)).toBe(true);
  });
});

describe('stair-shaft safe zone (3B2-P7)', () => {
  const runSafe = (s: ArenaSandbox, seconds: number, o: Partial<ArenaInput> = {}) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) { s.safe = true; stepMonsterArena(s, idle(o), DT); }
  };
  it('blocks attacks and mines and clears spear charge until a fresh press outside', () => {
    for (const slot of [1, 2, 3, 4, 5, 6, 8]) {
      const { s, t } = arenaWith(4, 1.6);
      s.hp = 60;
      runSafe(s, DT, { slot });
      const hp = t.hp, poise = t.poise, mines = s.mines, kits = s.kits, loaded = s.loaded, shells = s.shotgunLoaded, saw = s.sawSeconds;
      runSafe(s, DT, { pressed: true, held: true });
      runSafe(s, 1.2, { held: true });
      runSafe(s, DT, { released: true });
      runSafe(s, 0.8);
      expect([t.hp, t.poise, s.mines, s.kits, s.loaded, s.shotgunLoaded, s.sawSeconds, s.hp], 'slot ' + slot).toEqual([hp, poise, mines, kits, loaded, shells, saw, 60]);
      expect(s.projectiles).toHaveLength(0);
      expect(combatHud(s).safe).toBe(true);
    }
    const { s: spear } = arenaWith(4, 3);
    stepMonsterArena(spear, idle({ slot: 2, pressed: true, held: true }), DT);
    run(spear, 0.7, { held: true });
    expect(combatHud(spear).spear.active).toBe(true);
    runSafe(spear, 0.7, { held: true });
    expect(combatHud(spear).spear).toEqual({ active: false, progress: 0 });
    spear.safe = false;
    run(spear, 0.7, { held: true });
    expect(combatHud(spear).spear.active).toBe(false);
    stepMonsterArena(spear, idle({ pressed: true, held: true }), DT);
    run(spear, 0.7, { held: true });
    expect(combatHud(spear).spear.active).toBe(true);
  });

  it('blocks a new dash inside but keeps an incoming dash moving without hitting inside', () => {
    const { s, t } = arenaWith(4, 3);
    const start = s.position, hp = t.hp, poise = t.poise, charges = s.charges;
    s.layout = { ...s.layout, safeRoom: {
      min: [start[0] - 2, start[1] - 2, start[2] - 6],
      max: [start[0] + 2, start[1] + 2, start[2] - 1],
    } };
    s.position = [start[0], start[1], start[2] - 2];
    const inside = s.position;
    stepMonsterArena(s, idle({ dash: true }), DT);
    expect([s.safe, s.position, s.rush, s.charges]).toEqual([true, inside, null, charges]);

    s.position = start;
    stepMonsterArena(s, idle({ dash: true }), DT);
    expect(s.rush?.kind).toBe('dash');
    expect(run(s, 0.25, {}, () => s.safe)).toBe(true);
    const atEntry = s.position[2];
    expect(s.rush?.kind).toBe('dash');
    run(s, 0.4);
    expect(s.position[2]).toBeLessThan(atEntry);
    expect([t.hp, t.poise]).toEqual([hp, poise]);
  });
  it('starts a stationary repair inside the safe zone and preserves one already in progress on entry', () => {
    for (const startInside of [true, false]) {
      const { s } = arenaWith(4, 3);
      s.hp = 60;
      s.safe = startInside;
      const kits = s.kits;
      stepMonsterArena(s, idle({ slot: 7, pressed: true }), DT);
      expect(s.repairing).toBe(true);
      expect(combatHud(s).bar?.label).toBe('便携修复中');
      runSafe(s, ARSENAL.repair.time);
      expect([s.hp, s.kits, s.repairing]).toEqual([Math.min(s.maxHp, 60 + ARSENAL.repair.heal), kits - 1, false]);
    }
  });
});

describe('hit-stop', () => {
  it('a crowbar hit freezes the weapon and the target for ~35 ms, slowing the monster clock to 0.05x', () => {
    const { s, t } = arenaWith(1, 1.1);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.3, {}, () => t.hp < 40);
    expect(t.hp).toBeCloseTo(32, 9);
    expect(s.hitStop).toBeCloseTo(HIT_STOP.crowbar, 9);
    expect(t.freeze).toBeCloseTo(HIT_STOP.crowbar, 9);
    const before = t.monster!.clock;
    stepMonsterArena(s, idle(), DT);
    expect(t.monster!.clock - before).toBeCloseTo(DT * 0.05, 9);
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

  it('bolts stay attached to a moving monster and can all be recovered once it dies', () => {
    const { s, t } = arenaWith(1, 1);
    t.hp = 30;
    stepMonsterArena(s, idle({ slot: 3, pressed: true }), DT);
    run(s, 0.4);
    const bolt = s.projectiles[0];
    expect(bolt.target).toBe(t);
    expect(s.reserve).toBe(12);
    t.pos = [t.pos[0] + 0.3, t.pos[1], t.pos[2]];
    stepMonsterArena(s, idle(), DT);
    expect(bolt.pos[0]).toBeCloseTo(t.pos[0]);

    s.position = [t.pos[0], s.position[1], s.position[2]];
    stepMonsterArena(s, idle({ pressed: true }), DT);
    run(s, 0.4);
    expect(t.hp).toBe(0);
    expect(s.projectiles).toHaveLength(0);
    expect([s.loaded, s.reserve]).toEqual([2, 14]);
  });

  it('a saw bite interrupts the drowned windup so the claw never lands', () => {
    const { s, t } = arenaWith(1, 1.0, true);
    const m = t.monster!;
    stepMonsterArena(s, idle({ slot: 5 }), DT);
    expect(run(s, 2, {}, () => m.phase === 'windup')).toBe(true);
    expect(run(s, 0.5, { held: true }, () => m.phase === 'stagger')).toBe(true);
    expect(s.hp).toBe(100);
  });

  it('saws flesh and shell together on one tick, interrupts both windups and pays once', () => {
    const s = createArena(ARENA_LAYOUT, ['drowned', 'crab']);
    stepMonsterArena(s, idle({ slot: 5, toggleMode: true }), DT);
    const [drowned, crab] = s.targets;
    const [x, , z] = s.position;
    drowned.pos = [x - 0.4, drowned.pos[1], z - 1];
    crab.pos = [x + 0.4, crab.pos[1], z - 1.55];
    begin(drowned, 'windup', 0.3);
    begin(crab, 'windup', 0.3);
    run(s, 0.2, { held: true });
    expect(drowned.hp).toBe(28);
    expect(crab.hp).toBeCloseTo(84.4);
    expect(crab.poise).toBe(1);
    expect(s.targets.map(t => t.monster!.phase)).toEqual(['stagger', 'stagger']);
    expect(s.events.filter(e => e.source === 'saw').map(e => [e.at, e.shielded])).toEqual([[s.time, false], [s.time, true]]);
    expect(s.hitStop).toBe(0.018);
    expect(s.sawSeconds).toBe(63.8);
    expect(s.hp).toBe(100);
  });

  it('keeps the saw in front, within range and radius, and on the open side of a wall', () => {
    const positions: Target['pos'][] = [[-0.79, 0, -2.44], [0.3, 0, -1.2], [0.81, 0, -0.7], [0, 0, -2.46], [0, 0, 0.1]];
    const s = createCombatSandbox({ spawn: [0, 0, 0], solids: [{ min: [0.1, -1, -0.82], max: [0.5, 1, -0.8] }],
      targets: positions.map((pos, i) => ({
        id: String(i), pos, size: [0.1, 0.1, 0.1], shield: false, movable: false, hp: 20,
      })),
    });
    stepCombatSandbox(s, idle({ slot: 5, held: true }), 0.2);
    expect(s.targets.map(t => t.hp)).toEqual([8, 20, 20, 20, 20]);
  });

  it('saws the near face of a long box whose center is out of range', () => {
    const s = createCombatSandbox({
      spawn: [0, 0, 0], solids: [],
      targets: [{ id: 'long', pos: [0, 0, -3.5], size: [0.4, 0.4, 3], shield: false, movable: false, hp: 20 }],
    });
    stepCombatSandbox(s, idle({ slot: 5, held: true }), 0.2);
    expect(s.targets[0].hp).toBe(8);
  });
});

describe('monster animator', () => {
  it('scales all five hitboxes, ship sections and joints by the same factor without changing hp or damage', () => {
    const originals = [
      ['drowned', [0.7, 1.78, 0.7], 0.9, [0.8, 1.78], 40, 8],
      ['eel', [1.3, 0.8, 1.3], 0.39, [0.45, 0.45], 50, 25],
      ['spider', [1.5, 0.78, 1.5], 0.4, [1.46, 0.78], 100, 20],
      ['crab', [1.4, 1.5, 1.4], 0.78, [1.51, 1.5], 85, 18],
      ['juggernaut', [1.15, 2.36, 1.15], 1.18, [1.78, 2.36], 160, 30],
    ] as const;
    for (const [kind, size, center, [width, height], hp, damage] of originals) {
      const scale = MONSTER_SCALE[kind];
      expect(MONSTER_STATS[kind]).toMatchObject({ size: size.map(x => x * scale), center: center * scale, hp, damage });
      expect(bodies[kind]).toMatchObject({ width: width * scale, height: height * scale });
      const base = [1, 2, 3] as [number, number, number];
      const rig = rigMonster(kind, base, [0, 0, 0, 1], {}, scale);
      rig.forEach((joint, i) => MONSTER_MODELS[kind][i].model.pivot.forEach((x, axis) => {
        expect(joint.pos[axis]).toBeCloseTo(base[axis] + x * scale, 9);
      }));
    }
  });

  it('rigs all 38 joints with the 3A parent/pivot chain', () => {
    expect(Object.values(MONSTER_MODELS).flat()).toHaveLength(38);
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

  it('windups build smoothly with no tremble: the drowned and juggernaut cock curves never dip early', () => {
    for (const slot of [1, 5]) {
      const { t } = arenaWith(slot, 3);
      const m = t.monster!;
      begin(t, 'windup', MONSTER_STATS[m.kind].windup);
      let last = -1;
      for (let i = 0; i <= 40; i++) {
        m.phaseTime = m.phaseLength * i / 40 * 0.8;
        const { cock } = attackCurve(m);
        expect(cock).toBeGreaterThanOrEqual(last - 1e-9);
        last = cock;
      }
    }
  });

  it('alternates the drowned swiping arm and swings the juggernaut arms down, not up', () => {
    const { t } = arenaWith(1, 3);
    const m = t.monster!;
    begin(t, 'windup', 0.3); m.phaseTime = 0.3;
    const first = animateMonster(m, t, 0).pose;
    m.swing = 1;
    const second = animateMonster(m, t, 0).pose;
    // 先出左臂（roll 外张为负），下一次换右臂。
    expect(first['arm-l'][2]).toBeLessThan(-0.3);
    expect(second['arm-r'][2]).toBeGreaterThan(0.3);
    const jug = arenaWith(5, 3).t, j = jug.monster!;
    begin(jug, 'windup', 0.8); j.phaseTime = 0.8;
    const raised = animateMonster(j, jug, 0).pose['arm-l'];
    Object.assign(j, { phase: 'recover', phaseTime: 0.08, phaseLength: 1, swing: 1 });
    const slammed = animateMonster(j, jug, 0).pose['arm-l'];
    // 绕 X 轴的转角：过顶约 -2.85 rad，砸下后回到身前下方（约 -0.7 rad）。
    const pitchOf = (q: readonly number[]) => 2 * Math.atan2(q[0], q[3]);
    expect(pitchOf(raised)).toBeLessThan(-2.5);
    expect(pitchOf(slammed)).toBeGreaterThan(-1.2);
    expect(pitchOf(slammed)).toBeLessThan(0);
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
