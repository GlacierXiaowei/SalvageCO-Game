import { ARENA_BOUNDS, ARENA_FLOOR, ARENA_SPAWN_DISTANCE, ARENA_SQUAD, ARENA_TUNING as T, MONSTER_KINDS, MONSTER_STATS } from '../data/arena-gallery.ts';
import { ARSENAL } from '../data/combat-arsenal.ts';
import type { MonsterModelId } from '../data/monster-models.ts';
import type { Point } from '../data/ship.ts';
import { TUNING } from '../data/config.ts';
import {
  combatHud, createCombatSandbox, hurtPlayer, moveTarget, pushEffect, spawnTarget, stepCombatSandbox, wallTime,
  type CombatLabInput, type CombatLayout, type CombatSandbox, type Target,
} from './combat-sandbox.ts';

/**
 * 3B-1 实怪对战：开阔场地里怪物只做「平滑转向 → 直线 / 水下三维接近 → 进射程出招」，
 * 招式节奏严格按 GDD §12.4。寻路、贴壁、视野巡逻属于 3B-2，不在这里。
 */
export type MonsterPhase = 'idle' | 'chase' | 'windup' | 'recover' | 'rest' | 'stagger' | 'dead';
export interface MonsterState {
  kind: MonsterModelId; mass: number;
  phase: MonsterPhase;
  /** 当前阶段已进行时间与总长（怪物时钟，受顿挫 0.05x 与水雷 80% 减速同步拖慢）。 */
  phaseTime: number; phaseLength: number;
  /** 怪物自己的动画时钟：待机、步态、出招动作都读它。 */
  clock: number;
  /** 朝向：模型静止面朝 +Z，yaw 为绕 Y 轴转角，前方 = [sin yaw, 0, cos yaw]。 */
  yaw: number;
  /** 头部俯仰锁定玩家（电鳗蓄力）。 */
  aim: number;
  combo: number; cooldown: number;
  /** 步态：累计走过的距离与当前平滑速度（m/s）。 */
  stride: number; speed: number;
  /** 受击反应：方向（世界）、强度 0..1、已过时间。 */
  react: { dir: Point; strength: number; age: number } | null;
  /** 死亡后经过的真实秒数。 */
  deathTime: number;
  /** 电鳗最近一次放电的怪物时钟；出手瞬间（爪击 / 重砸）的怪物时钟。 */
  firedAt: number; strikeAt: number;
}
export interface Bolt { id: number; pos: Point; dir: Point; travelled: number }
export interface ArenaPlacement { kind: MonsterModelId; pos: Point; yaw: number }
export interface ArenaState {
  mode: 'active' | 'passive';
  placements: ArenaPlacement[];
  bolts: Bolt[];
  /** 熄灭的电弹（显示层放消散电火花）。 */
  spent: { id: number; pos: Point; at: number }[];
  count: number;
}
export interface ArenaSandbox extends CombatSandbox { arena: ArenaState }
export interface ArenaInput extends CombatLabInput {
  /** 1–5：单刷对应怪物；6：五只全员。 */
  spawn?: number;
  toggleMode?: boolean;
}

const ZERO: Point = [0, 0, 0];
const add = (a: Point, b: Point, k = 1): Point => [a[0]+b[0]*k, a[1]+b[1]*k, a[2]+b[2]*k];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const forwardOf = (yaw: number): Point => [Math.sin(yaw), 0, Math.cos(yaw)];
const walkers = (kind: MonsterModelId) => kind !== 'eel' && kind !== 'drowned';

export function createArena(layout: CombatLayout, kinds: readonly MonsterModelId[] = ['crab']): ArenaSandbox {
  const s = createCombatSandbox(layout) as ArenaSandbox;
  s.arena = { mode: 'passive', placements: [], bolts: [], spent: [], count: 0 };
  if (kinds.length) spawnSet(s, kinds.map(kind => ({ kind, ahead: ARENA_SPAWN_DISTANCE[kind], side: 0 })));
  return s;
}

function restHeight(kind: MonsterModelId, playerY: number): number {
  const st = MONSTER_STATS[kind];
  if (kind === 'eel') return clamp(playerY - 0.1, ARENA_FLOOR + 0.8, ARENA_FLOOR + 4);
  return ARENA_FLOOR + st.center + (kind === 'drowned' ? 0.12 : 0);
}

function place(s: ArenaSandbox, p: ArenaPlacement): Target {
  const st = MONSTER_STATS[p.kind];
  const id = p.kind + '-' + ++s.arena.count;
  const monster: MonsterState = {
    kind: p.kind, mass: st.mass, phase: s.arena.mode === 'active' ? 'chase' : 'idle', phaseTime: 0, phaseLength: 0,
    clock: Math.random() * 10, yaw: p.yaw, aim: 0, combo: 0, cooldown: 0.6, stride: 0, speed: 0, react: null,
    deathTime: 0, firedAt: -10, strikeAt: -10,
  };
  const t = spawnTarget({ id, label: st.name, pos: p.pos, size: st.size, shield: p.kind === 'crab', movable: false, hp: st.hp }, monster);
  s.targets.push(t);
  return t;
}

/** 在玩家前方按「前方距离 / 横向偏移」刷一组怪，全部面朝玩家；先清空场上怪物与电弹。 */
function spawnSet(s: ArenaSandbox, set: readonly { kind: MonsterModelId; ahead: number; side: number }[]): void {
  s.targets = []; s.arena.bolts = []; s.lastHit = null; s.sawTarget = null;
  s.arena.placements = set.map(({ kind, ahead, side }) => placement(s, kind, ahead, side));
  for (const p of s.arena.placements) place(s, p);
}
function placement(s: ArenaSandbox, kind: MonsterModelId, ahead: number, side: number): ArenaPlacement {
  const look = s.lookYaw ?? 0;
  const f: Point = [Math.sin(look), 0, -Math.cos(look)], r: Point = [Math.cos(look), 0, Math.sin(look)];
  const st = MONSTER_STATS[kind];
  const at = add(add(s.position, f, ahead), r, side);
  const h = st.size[0] / 2;
  const pos: Point = [clamp(at[0], ARENA_BOUNDS.min[0] + h, ARENA_BOUNDS.max[0] - h), restHeight(kind, s.position[1]),
    clamp(at[2], ARENA_BOUNDS.min[2] + h, ARENA_BOUNDS.max[2] - h)];
  const to = add(s.position, pos, -1);
  return { kind, pos, yaw: Math.atan2(to[0], to[2]) };
}

export function spawnArena(s: ArenaSandbox, slot: number): void {
  if (slot >= 1 && slot <= 5) {
    const kind = MONSTER_KINDS[slot - 1];
    spawnSet(s, [{ kind, ahead: ARENA_SPAWN_DISTANCE[kind], side: 0 }]);
  } else if (slot === 6) spawnSet(s, ARENA_SQUAD);
}

function setPhase(m: MonsterState, phase: MonsterPhase, length = 0): void {
  m.phase = phase; m.phaseTime = 0; m.phaseLength = length;
}

/** 平面 + 竖直移动；不重叠玩家、不穿墙与其他怪（共用沙盒的扫掠碰撞）。返回实际平面位移。 */
function travel(s: ArenaSandbox, t: Target, m: MonsterState, dir: Point, speed: number, dt: number, vertical = 0): number {
  const before = t.pos;
  let delta = add(ZERO, dir, speed * dt);
  // 与玩家保持最小间距：只截掉向玩家逼近的那部分。
  const minGap = t.size[0] / 2 + TUNING.playerRadius + 0.12;
  const next = add(t.pos, delta);
  const gapNow = Math.hypot(s.position[0] - t.pos[0], s.position[2] - t.pos[2]);
  const gapNext = Math.hypot(s.position[0] - next[0], s.position[2] - next[2]);
  const overlapY = Math.abs(s.position[1] - t.pos[1]) < t.size[1] / 2 + TUNING.playerRadius;
  if (overlapY && gapNext < minGap && gapNext < gapNow) delta = [0, delta[1], 0];
  delta = [delta[0], delta[1] + vertical * dt, delta[2]];
  moveTarget(s, t, delta);
  const h = t.size[0] / 2;
  t.pos = [clamp(t.pos[0], ARENA_BOUNDS.min[0] + h, ARENA_BOUNDS.max[0] - h), t.pos[1],
    clamp(t.pos[2], ARENA_BOUNDS.min[2] + h, ARENA_BOUNDS.max[2] - h)];
  const moved = Math.hypot(t.pos[0] - before[0], t.pos[2] - before[2]);
  m.stride += moved;
  return moved;
}

function turnToward(m: MonsterState, yaw: number, rate: number, dt: number): number {
  const diff = wrap(yaw - m.yaw), step = rate * dt;
  m.yaw = wrap(m.yaw + clamp(diff, -step, step));
  return Math.abs(wrap(yaw - m.yaw));
}

/** 出伤瞬间：近战看距离与正面夹角，电鳗放出电弹。 */
function release(s: ArenaSandbox, t: Target, m: MonsterState): void {
  const st = MONSTER_STATS[m.kind];
  m.strikeAt = m.clock;
  if (m.kind === 'eel') {
    const mouth = add(add(t.pos, forwardOf(m.yaw), 1.05), [0, 0.05, 0]);
    const to = add(s.position, mouth, -1), d = Math.hypot(...to) || 1;
    const dir = add(ZERO, to, 1 / d);
    s.arena.bolts.push({ id: ++s.serial, pos: mouth, dir, travelled: 0 });
    pushEffect(s, 'bolt', mouth, dir);
    m.firedAt = m.clock;
    return;
  }
  const to = add(s.position, t.pos, -1), flat = Math.hypot(to[0], to[2]);
  const facing = flat > 1e-4 ? (to[0] * Math.sin(m.yaw) + to[2] * Math.cos(m.yaw)) / flat : 1;
  const heavy = m.kind === 'juggernaut';
  pushEffect(s, 'monsterStrike', add(t.pos, forwardOf(m.yaw), st.size[0] * 0.55), forwardOf(m.yaw), m.kind, heavy);
  const vertical = Math.abs(to[1]) <= t.size[1] / 2 + 0.9;
  if (flat <= st.reach + 0.35 && facing >= 0.35 && vertical) hurtPlayer(s, st.damage, t.pos, m.kind, heavy);
}

function startAttack(m: MonsterState): void {
  setPhase(m, 'windup', MONSTER_STATS[m.kind].windup);
}

function stepMonster(s: ArenaSandbox, t: Target, m: MonsterState, dt: number): void {
  if (t.hp <= 0) {
    if (m.phase !== 'dead') {
      setPhase(m, 'dead'); m.deathTime = 0; t.exposed = false; t.velocity = ZERO; t.knock = ZERO;
      pushEffect(s, 'death', t.pos, [0, 1, 0], m.kind);
    }
    m.deathTime += dt; m.clock += dt;
    return;
  }
  const st = MONSTER_STATS[m.kind];
  // 顿挫把动作压到 0.05x；水雷减速 80% 时动作与移动同步变慢。
  const scale = (t.freeze > 0 ? 0.05 : 1) * (t.slow > 0 ? ARSENAL.mine.slowFactor : 1);
  const mdt = dt * scale;
  m.clock += mdt; m.phaseTime += mdt; m.cooldown = Math.max(0, m.cooldown - mdt);
  if (m.react) { m.react.age += mdt; if (m.react.age > 0.7) m.react = null; }
  if (t.lastHitAt === s.time) {
    const guarded = t.lastGuarded;
    const strength = guarded ? 0.14 : t.lastHeavy ? 1 : t.lastSource === 'saw' ? 0.3 : 0.55;
    if (!m.react || m.react.age > 0.08 || strength > m.react.strength) m.react = { dir: t.lastHitDir, strength, age: 0 };
    // 电锯锯中血肉或护盾：打断普通 / 蓄力前摇。
    if (t.lastSource === 'saw' && m.phase === 'windup') { setPhase(m, 'stagger', T.staggerTime); m.combo = 0; }
  }
  // 行走类怪物贴地；击退的竖直分量不保留。
  if (walkers(m.kind)) t.pos = [t.pos[0], ARENA_FLOOR + st.center, t.pos[2]];
  const to = add(s.position, t.pos, -1), flat = Math.hypot(to[0], to[2]), dist = Math.hypot(...to);
  const toward: Point = flat > 1e-4 ? [to[0] / flat, 0, to[2] / flat] : forwardOf(m.yaw);
  const wantYaw = Math.atan2(to[0], to[2]);
  m.aim = clamp(Math.atan2(to[1], Math.max(0.3, flat)), -0.75, 0.75);
  let moved = 0;
  if (s.arena.mode === 'passive') {
    if (m.phase !== 'idle') { setPhase(m, 'idle'); t.exposed = false; m.combo = 0; }
    m.speed += (0 - m.speed) * Math.min(1, dt * 6);
    return;
  }
  if (m.phase === 'idle') setPhase(m, 'chase');
  const heightGoal = m.kind === 'eel'
    ? clamp(s.position[1] - 0.1, ARENA_FLOOR + 0.8, ARENA_FLOOR + 4)
    : m.kind === 'drowned' ? clamp(s.position[1] - 0.35, ARENA_FLOOR + st.center + 0.1, ARENA_FLOOR + st.center + 1.6) : t.pos[1];
  const climb = clamp((heightGoal - t.pos[1]) * 2, -0.9, 0.9);
  switch (m.phase) {
    case 'chase': {
      const off = turnToward(m, wantYaw, st.turn, mdt);
      if (m.kind === 'eel') {
        const [near, far] = T.eelHold;
        const dirSign = flat > far ? 1 : flat < near ? -0.8 : 0;
        // 中距离游弋：保持 5.5–8.5 m，缓慢横移，不贴脸硬撞。
        const side: Point = [-toward[2], 0, toward[0]];
        const weave = Math.sin(m.clock * 0.7) * 0.45;
        const dir = add(add(ZERO, toward, dirSign), side, weave);
        const len = Math.hypot(dir[0], dir[2]) || 1;
        moved = travel(s, t, m, add(ZERO, dir, 1 / len), st.speed * Math.min(1, len), mdt, climb);
        const clear = wallTime(s, add(t.pos, forwardOf(m.yaw), 1.05), add(s.position, add(t.pos, forwardOf(m.yaw), 1.05), -1)) > 1;
        if (m.cooldown === 0 && dist <= st.reach && off < 0.35 && clear) startAttack(m);
      } else {
        if (flat > st.reach * 0.85) moved = travel(s, t, m, toward, st.speed * (off < 1.2 ? 1 : 0.35), mdt, climb);
        else if (m.kind === 'drowned') moved = travel(s, t, m, ZERO, 0, mdt, climb);
        if (m.cooldown === 0 && flat <= st.reach && off < 0.5) startAttack(m);
      }
      break;
    }
    case 'windup': {
      // 蓄力期间重型怪只微调朝向（读得懂要出招），电鳗与巨蛛持续锁定。
      const rate = m.kind === 'eel' || m.kind === 'spider' ? st.turn : st.turn * 0.35;
      turnToward(m, wantYaw, rate, mdt);
      if (m.kind === 'spider') moved = travel(s, t, m, toward, st.speed * T.spiderPress, mdt);
      if (m.phaseTime >= m.phaseLength - 1e-8) {
        release(s, t, m);
        if (m.kind === 'eel') { m.cooldown = T.eelCooldown; setPhase(m, 'chase'); }
        else {
          setPhase(m, 'recover', st.recover);
          if (m.kind === 'crab' && t.shield) t.exposed = true;
        }
      }
      break;
    }
    case 'recover': {
      if (m.kind === 'spider') { turnToward(m, wantYaw, st.turn, mdt); moved = travel(s, t, m, toward, st.speed * T.spiderPress, mdt); }
      if (m.phaseTime >= m.phaseLength - 1e-8) {
        t.exposed = false;
        if (m.kind === 'spider') {
          m.combo++;
          if (m.combo < T.spiderCombo) setPhase(m, 'windup', st.windup);
          else { m.combo = 0; setPhase(m, 'rest', T.spiderRest); }
        } else { m.cooldown = T.recoverGap; setPhase(m, 'chase'); }
      }
      break;
    }
    case 'rest': case 'stagger': {
      if (m.phaseTime >= m.phaseLength - 1e-8) { m.cooldown = T.recoverGap; setPhase(m, 'chase'); if (m.kind === 'eel') m.cooldown = 1.5; }
      break;
    }
  }
  const speed = mdt > 0 ? moved / dt : 0;
  m.speed += (speed - m.speed) * Math.min(1, dt * 8);
}

function stepBolts(s: ArenaSandbox, dt: number): void {
  const a = s.arena;
  a.spent = a.spent.filter(b => s.time - b.at < 1);
  const keep: Bolt[] = [];
  for (const b of a.bolts) {
    const step = T.boltSpeed * dt;
    const delta = add(ZERO, b.dir, step);
    const wall = wallTime(s, b.pos, delta);
    // 线段到玩家球心的最近距离。
    const rel = add(s.position, b.pos, -1);
    const along = clamp(rel[0] * b.dir[0] + rel[1] * b.dir[1] + rel[2] * b.dir[2], 0, Math.min(step, wall * step));
    const close = add(b.pos, b.dir, along);
    const miss = Math.hypot(s.position[0] - close[0], s.position[1] - close[1], s.position[2] - close[2]);
    if (miss <= T.boltRadius && hurtPlayer(s, MONSTER_STATS.eel.damage, close, 'eel')) { a.spent.push({ id: b.id, pos: close, at: s.time }); continue; }
    if (wall <= 1) { a.spent.push({ id: b.id, pos: add(b.pos, delta, wall), at: s.time }); continue; }
    b.pos = add(b.pos, delta); b.travelled += step;
    if (b.travelled > MONSTER_STATS.eel.reach + 4) { a.spent.push({ id: b.id, pos: b.pos, at: s.time }); continue; }
    keep.push(b);
  }
  a.bolts = keep;
}

export function stepMonsterArena(s: ArenaSandbox, i: ArenaInput, dt: number): void {
  s.lookYaw = i.yaw;
  const placements = s.arena.placements;
  stepCombatSandbox(s, i, dt);
  if (i.reset) {
    // T：满血满弹，并把当前这组怪按原站位重新刷出（满盾）。
    s.arena.bolts = [];
    s.targets = [];
    s.arena.placements = placements;
    for (const p of placements) place(s, p);
    return;
  }
  if (i.spawn !== undefined) spawnArena(s, i.spawn);
  if (i.toggleMode) s.arena.mode = s.arena.mode === 'active' ? 'passive' : 'active';
  stepBolts(s, dt);
  for (const t of s.targets) if (t.monster) stepMonster(s, t, t.monster, dt);
  s.targets = s.targets.filter(t => !t.monster || t.monster.phase !== 'dead' || t.monster.deathTime < T.corpseTime);
}

export function arenaHud(s: ArenaSandbox) {
  const hud = combatHud(s);
  const alive = s.targets.filter(t => t.monster && t.hp > 0).length;
  const mode = s.arena.mode === 'active' ? '[K] 主动交战' : '[K] 木桩呆立';
  return {
    ...hud,
    status: mode + '  ·  场上 ' + alive + ' 只  |  ' + hud.status,
    keys: 'F1 溺尸　F2 电鳗　F3 巨蛛　F4 寄居蟹　F5 潜航傀　F6 全员　K 切换模式\n1–7 换装　E 突进　R 装填　F 回收　H 受伤　T 复位',
  };
}
