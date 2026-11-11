import { COMBAT, type ContractId, type Quality, type Tool } from '../data/config.ts';
import { MONSTER_DENS, shipSolids, type Point } from '../data/ship.ts';
import { distance, segmentBlocked } from './navigation.ts';
import type { Rng } from './loot.ts';

/** 鮟鱇（GDD §12.4）：诱饵灯模仿宝箱缝里透出的品质色光。怪物不掉东西。 */
export interface Monster {
  id: string; pos: Point; home: Point; hp: number;
  state: 'idle' | 'chase' | 'return' | 'dead';
  /** 最后一次看见玩家的位置；看不见时游向这里。 */
  seen: Point; bite: number; lure: Quality;
  /** 受击闪烁剩余秒数，仅供显示。 */
  hurt: number; age: number;
}
/** 射出去的叉子停在命中处，游近可以捡回来（GDD §12.2）。 */
export interface Spear { id: number; pos: Point; dir: Point; flying: boolean; travelled: number }
export interface Combat {
  tool: Tool; cooldown: number;
  /** spears 为可用叉子总数（含已上膛的一支）。 */
  loaded: boolean; reload: number; spears: number;
  kits: number; monsters: Monster[]; shots: Spear[]; shotCount: number;
  /** 挥击动画剩余秒数与累计命中数，仅供显示和音效。 */
  swing: number; hits: number;
}

const solids = shipSolids();
/** 诱饵灯可能的颜色；显示层要为每一种准备发光材质和灯光颜色（src/data/game-models.ts 的 LURE_COLORS）。 */
export const LURES: readonly Quality[] = ['gold', 'purple', 'red'];
const forwardOf = (yaw: number, pitch: number): Point =>
  [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const blockedAt = (p: Point, radius: number): boolean =>
  solids.some(s => [0, 1, 2].every(axis => Math.abs(p[axis] - s.pos[axis]) < s.size[axis] / 2 + radius));

/** 合同等级越高怪越多（GDD §4.8）；怪物住在固定的巢里。 */
export function createCombat(contract: ContractId, rng: Rng, kits = 0): Combat {
  const monsters = MONSTER_DENS.slice(0, COMBAT.monsters[contract]).map((den): Monster => ({
    id: den.id, pos: den.pos, home: den.pos, hp: COMBAT.angler.hp, state: 'idle', seen: den.pos, bite: 0,
    lure: LURES[Math.floor(rng() * LURES.length)], hurt: 0, age: rng() * 10 }));
  return { tool: 'crowbar', cooldown: 0, loaded: true, reload: 0, spears: COMBAT.harpoon.spears,
    kits: Math.max(0, Math.min(COMBAT.repairKit.carryMax, kits)), monsters, shots: [], shotCount: 0, swing: 0, hits: 0 };
}

export function selectTool(c: Combat, tool: Tool): void {
  if (COMBAT.tools.includes(tool)) c.tool = tool;
}
/** R 换弹：枪里没有叉子且还有备用时才开始。 */
export function reload(c: Combat): boolean {
  if (c.tool !== 'harpoon' || c.loaded || c.reload > 0 || c.spears <= 0) return false;
  c.reload = COMBAT.harpoon.reload;
  return true;
}

function hit(c: Combat, m: Monster, amount: number, from: Point): void {
  m.hp = Math.max(0, m.hp - amount);
  m.hurt = 0.25; c.hits += 1;
  if (m.hp === 0) m.state = 'dead';
  else { m.state = 'chase'; m.seen = from; }
}

export type UseResult = 'swing' | 'fire' | 'repair' | null;
/** 左键：撬棍挥击 / 鱼叉枪发射 / 使用便携修复器。修复器是否真的用掉由调用方按耐久决定。 */
export function useTool(c: Combat, pos: Point, yaw: number, pitch: number): UseResult {
  if (c.cooldown > 0) return null;
  const forward = forwardOf(yaw, pitch);
  if (c.tool === 'crowbar') {
    const { damage, range, cone, cooldown } = COMBAT.crowbar;
    c.cooldown = cooldown; c.swing = 0.25;
    for (const m of c.monsters) {
      if (m.state === 'dead') continue;
      const d = distance(m.pos, pos);
      if (d > range + COMBAT.angler.radius) continue;
      const facing = d < 1e-6 ? 1 : m.pos.reduce((sum, v, i) => sum + (v - pos[i]) * forward[i], 0) / d;
      if (facing >= cone && !segmentBlocked(pos, m.pos, solids)) hit(c, m, damage, pos);
    }
    return 'swing';
  }
  if (c.tool === 'harpoon') {
    if (!c.loaded || c.reload > 0 || c.spears <= 0) return null;
    c.loaded = false; c.spears -= 1; c.cooldown = 0.2;
    c.shots.push({ id: c.shotCount++, pos, dir: forward, flying: true, travelled: 0 });
    return 'fire';
  }
  return c.kits > 0 ? 'repair' : null;
}
/** 调用方确认修复器生效后扣掉一个。 */
export function spendKit(c: Combat): void { c.kits = Math.max(0, c.kits - 1); c.cooldown = 0.6; }

function stepSpears(c: Combat, dt: number, player: Point): void {
  const { speed, range, damage, hitRadius, collectRadius } = COMBAT.harpoon;
  for (const s of c.shots) {
    if (!s.flying) continue;
    // 分小段推进，避免高速叉子一步穿过怪物或薄墙。
    let left = speed * dt;
    while (s.flying && left > 0) {
      const step = Math.min(left, 0.4); left -= step;
      const next: Point = [s.pos[0] + s.dir[0] * step, s.pos[1] + s.dir[1] * step, s.pos[2] + s.dir[2] * step];
      if (segmentBlocked(s.pos, next, solids)) { s.flying = false; break; }
      s.pos = next; s.travelled += step;
      const target = c.monsters.find(m => m.state !== 'dead' && distance(m.pos, s.pos) < hitRadius + COMBAT.angler.radius * 0.5);
      if (target) { hit(c, target, damage, player); s.flying = false; }
      else if (s.travelled >= range) s.flying = false;
    }
  }
  const kept: Spear[] = [];
  for (const s of c.shots) {
    if (!s.flying && distance(s.pos, player) < collectRadius) c.spears += 1;
    else kept.push(s);
  }
  c.shots = kept;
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
export function stepCombat(c: Combat, dt: number, player: Point): number {
  c.cooldown = Math.max(0, c.cooldown - dt);
  c.swing = Math.max(0, c.swing - dt);
  if (c.reload > 0 && (c.reload -= dt) <= 0) { c.reload = 0; c.loaded = c.spears > 0; }
  stepSpears(c, dt, player);
  const a = COMBAT.angler;
  let hurt = 0;
  for (const m of c.monsters) {
    m.age += dt; m.hurt = Math.max(0, m.hurt - dt); m.bite = Math.max(0, m.bite - dt);
    if (m.state === 'dead') continue;
    const d = distance(m.pos, player);
    const sees = d < a.giveUp && !segmentBlocked(m.pos, player, solids);
    if (m.state === 'idle') {
      if (d < a.aggro && sees) { m.state = 'chase'; m.seen = player; }
      continue;
    }
    if (m.state === 'return') {
      moveToward(m, m.home, a.speed * dt);
      if (distance(m.pos, m.home) < 0.3) m.state = 'idle';
      continue;
    }
    if (sees) m.seen = player;
    // 追丢了、追太远都回巢：玩家游得够远就能甩掉它。
    if (d > a.giveUp || distance(m.pos, m.home) > a.leash || (!sees && distance(m.pos, m.seen) < 0.5)) {
      m.state = 'return'; continue;
    }
    if (d > a.reach * 0.8) moveToward(m, m.seen, a.speed * dt);
    if (d < a.reach && sees && m.bite === 0) { hurt += a.damage; m.bite = a.biteInterval; }
  }
  return hurt;
}
