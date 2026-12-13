import { ARSENAL } from '../data/combat-arsenal.ts';
import { COMBAT, type ContractId, type Quality } from '../data/config.ts';
import { MONSTER_DENS, shipSolids, type Point } from '../data/ship.ts';
import { distance, segmentBlocked } from './navigation.ts';
import { createCombatSandbox, spawnTarget, type CombatSandbox, type Target } from './combat-sandbox.ts';
import { SUB_DIVE } from '../data/room-modules.ts';
import type { Rng } from './loot.ts';

/** 鮟鱇（GDD §12.4）：诱饵灯模仿宝箱缝里透出的品质色光。怪物不掉东西。 */
export interface Monster extends Target {
  id: string; pos: Point; home: Point; hp: number;
  state: 'idle' | 'chase' | 'return' | 'dead';
  /** 最后一次看见玩家的位置；看不见时游向这里。 */
  seen: Point; bite: number; lure: Quality;
  /** 受击闪烁剩余秒数，仅供显示。 */
  hurt: number; age: number;
}
export interface Combat extends CombatSandbox {
  monsters: Monster[]; hits: number; shotCount: number; swing: number;
  extracted?: true;
}
const solids = shipSolids();
/** 诱饵灯可能的颜色；显示层要为每一种准备发光材质和灯光颜色（src/data/game-models.ts 的 LURE_COLORS）。 */
export const LURES: readonly Quality[] = ['gold', 'purple', 'red'];
export function clearLegacyAggroOnExtract(c: Combat): void {
  c.extracted = true;
  c.pendingStrike = null;
  for (const m of c.monsters) {
    if (m.hp <= 0) continue;
    m.state = 'return';
    m.seen = m.home;
    m.bite = 0;
  }
}
const blockedAt = (p: Point, radius: number): boolean =>
  solids.some(s => [0, 1, 2].every(axis => Math.abs(p[axis] - s.pos[axis]) < s.size[axis] / 2 + radius));

/** 合同等级越高怪越多（GDD §4.8）；怪物住在固定的巢里。 */
export function createCombat(contract: ContractId, rng: Rng, kits = 0, legacy = true): Combat {
  const diameter = 2 * COMBAT.angler.radius;
  const monsters = MONSTER_DENS.slice(0, legacy ? COMBAT.monsters[contract] : 0).map((den): Monster => ({
    ...spawnTarget({ id: den.id, pos: den.pos, size: [diameter, diameter, diameter],
      movable: false, shield: false, hp: COMBAT.angler.hp }),
    home: den.pos, state: 'idle', seen: den.pos, bite: 0,
    lure: LURES[Math.floor(rng() * LURES.length)], age: rng() * 10 }));
  const weapons = createCombatSandbox({ spawn: SUB_DIVE.spawn, solids: legacy ? solids.map(({pos,size}) => ({
    min: [pos[0]-size[0]/2,pos[1]-size[1]/2,pos[2]-size[2]/2],
    max: [pos[0]+size[0]/2,pos[1]+size[1]/2,pos[2]+size[2]/2],
  })) : [], targets: [] });
  weapons.ammoSlots = [];
  return { ...weapons, kits: Math.max(0, Math.min(COMBAT.repairKit.carryMax,kits)),
    targets: monsters, monsters, hits: 0, shotCount: 0, swing: 0 };
}

function moveToward(m: Monster, target: Point, amount: number): void {
  const d = distance(m.pos, target);
  if (d < 1e-6) return;
  const k = Math.min(1, amount / d), r = COMBAT.angler.radius;
  const delta = target.map((v, i) => (v - m.pos[i]) * k);
  const full: Point = [m.pos[0] + delta[0], m.pos[1] + delta[1], m.pos[2] + delta[2]];
  if (!blockedAt(full, r)) { m.pos = full; return; }
  // 贴墙时逐轴尝试，沿墙滑过去而不是卡住。
  for (const axis of [0, 2, 1]) {
    const slid = m.pos.map((v, i) => i === axis ? v + delta[i] : v) as unknown as Point;
    if (!blockedAt(slid, r)) m.pos = slid;
  }
}

/** 推进怪物与叉子；返回这一步对潜水装备造成的耐久伤害（只扣耐久，不扣氧气，GDD §12.3）。 */
export function stepCombat(c: Combat, dt: number, player: Point, playerAvailable = true): number {
  const a = COMBAT.angler;
  let hurt = 0;
  for (const m of c.monsters) {
    m.age += dt; m.bite = Math.max(0, m.bite - dt);
    if (m.hp === 0) m.state = 'dead';
    if (m.state === 'dead') continue;
    if (!playerAvailable || c.extracted) {
      if (m.state === 'chase') m.state = 'return';
      if (m.state === 'return') {
        moveToward(m, m.home, a.speed * dt);
        if (distance(m.pos, m.home) < 0.3) m.state = 'idle';
      }
      continue;
    }
    if (m.freeze > 0) continue;
    if (m.lastHitAt === c.time) { m.state = 'chase'; m.seen = player; }
    const d = distance(m.pos, player);
    const sees = d < a.giveUp && !segmentBlocked(m.pos, player, solids);
    if (m.state === 'idle') {
      if (d < a.aggro && sees) { m.state = 'chase'; m.seen = player; }
      continue;
    }
    if (m.state === 'return') {
      moveToward(m, m.home, a.speed * dt * (m.slow > 0 ? ARSENAL.mine.slowFactor : 1));
      if (distance(m.pos, m.home) < 0.3) m.state = 'idle';
      continue;
    }
    if (sees) m.seen = player;
    // 追丢了、追太远都回巢：玩家游得够远就能甩掉它。
    if (d > a.giveUp || distance(m.pos, m.home) > a.leash || (!sees && distance(m.pos, m.seen) < 0.5)) {
      m.state = 'return'; continue;
    }
    if (d > a.reach * 0.8) moveToward(m, m.seen, a.speed * dt * (m.slow > 0 ? ARSENAL.mine.slowFactor : 1));
    if (c.rush?.kind !== 'dash' && d < a.reach && sees && m.bite === 0) { hurt += a.damage; m.bite = a.biteInterval; }
  }
  return hurt;
}
