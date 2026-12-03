import { FREIGHTER_PREVIEW_X } from './room-modules.ts';
import { RoomParts } from './room-models.ts';
import { COMBAT_SCENERY } from './combat-gallery.ts';
import type { MonsterModelId } from './monster-models.ts';
import type { V3 } from './voxel-shapes.ts';

/**
 * 实怪对战测试场（?room-lab=arena）：GDD danger.md §12.4 五种怪物的数值与招式节奏。
 * 血量、伤害、移速、前后摇、射程、冷却均照抄 §12.4；标「实现暂定」的是 GDD 未写、为打得出手感而补的值。
 */
export interface MonsterStats {
  name: string; hp: number; damage: number; speed: number;
  /** 前摇 / 后摇（秒）。 */
  windup: number; recover: number;
  /** 开始出招的中心距离（m）；出伤时玩家在 reach + 0.35 m 内且在正面才算命中（实现暂定）。 */
  reach: number;
  /** 碰撞盒（m，方形底面便于随转向近似）与模型脚底到盒心的高度。 */
  size: V3; center: number;
  /** 击退折算质量（实现暂定）。 */
  mass: number;
  /** 转向角速度 rad/s（实现暂定）。 */
  turn: number;
}
export const MONSTER_STATS: Record<MonsterModelId, MonsterStats> = {
  drowned: { name: '溺尸', hp: 40, damage: 8, speed: 1.8, windup: 0.3, recover: 0.9, reach: 1.25,
    size: [0.7, 1.78, 0.7], center: 0.9, mass: 1, turn: 4.2 },
  // 纯远程：射程 10 m，前摇 0.5 s，无后摇，发射后 8 s 冷却。
  eel: { name: '异化电鳗', hp: 50, damage: 30, speed: 2.2, windup: 0.5, recover: 0, reach: 10,
    size: [1.3, 0.8, 1.3], center: 0.39, mass: 1.1, turn: 3.2 },
  // 每次进攻连扑 3 次（每击前摇 0.2 / 后摇 0.3），之后 1.2 s 喘息；攻击期间以 50% 移速前压。
  spider: { name: '深海巨蛛', hp: 100, damage: 20, speed: 3.2, windup: 0.2, recover: 0.3, reach: 1.35,
    size: [1.5, 0.78, 1.5], center: 0.4, mass: 1.3, turn: 6.5 },
  // 护盾减伤 80%；伸钳前摇为实现暂定 0.55 s，后摇 0.9 s 内护盾失效。
  crab: { name: '锈钟寄居蟹', hp: 85, damage: 18, speed: 1.6, windup: 0.55, recover: 0.9, reach: 1.5,
    size: [1.4, 1.5, 1.4], center: 0.78, mass: 2.6, turn: 2.4 },
  juggernaut: { name: '锈铁重装潜航傀', hp: 160, damage: 30, speed: 1.5, windup: 0.8, recover: 1.0, reach: 1.75,
    size: [1.15, 2.36, 1.15], center: 1.18, mass: 3.6, turn: 1.9 },
};
export const MONSTER_KINDS = Object.keys(MONSTER_STATS) as MonsterModelId[];
export const ARENA_TUNING = {
  /** 巨蛛连扑次数与喘息、攻击期间前压移速倍率。 */
  spiderCombo: 3, spiderRest: 1.2, spiderPress: 0.5,
  /** 电鳗：冷却、电弹速度与判定半径、游弋保持距离（实现暂定）。 */
  eelCooldown: 8, boltSpeed: 15, boltRadius: 0.42, eelHold: [5.5, 8.5] as const,
  /** 电锯打断前摇后的踉跄（实现暂定）。 */
  staggerTime: 0.45,
  /** 每次收招后的最短喘息（实现暂定）。 */
  recoverGap: 0.2,
  /** 死亡演出时长与尸体保留时间。 */
  deathTime: 1.2, corpseTime: 3.2,
} as const;
/** F1–F5 单只刷怪的前方距离；F6 全员错位站。 */
export const ARENA_SPAWN_DISTANCE: Record<MonsterModelId, number> = {
  drowned: 5, eel: 8, spider: 6, crab: 5.5, juggernaut: 6,
};
export const ARENA_SQUAD: readonly { kind: MonsterModelId; ahead: number; side: number }[] = [
  { kind: 'drowned', ahead: 5, side: -2.2 }, { kind: 'spider', ahead: 6, side: 2.4 },
  { kind: 'crab', ahead: 5.5, side: 0 }, { kind: 'juggernaut', ahead: 8.5, side: -3.6 },
  { kind: 'eel', ahead: 10, side: 3.4 },
];

const deck = -25;
const half = 15;
const add = (a: V3, b: V3): V3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const worldAt = (p: V3): V3 => add(p, [FREIGHTER_PREVIEW_X, 0, 0]);
export const ARENA_FLOOR = deck;

function pillar() {
  const p = new RoomParts('arena-pillar');
  p.cbox([-.3,0,-.3],[.3,3.6,.3],.06,'oxidized-steel',true);
  p.cbox([-.42,0,-.42],[.42,.22,.42],.05,'door-frame',true);
  p.cbox([-.4,3.38,-.4],[.4,3.6,.4],.05,'door-frame',true);
  for (const y of [.9,1.8,2.7]) p.block([-.32,y,-.32],[.32,y+.08,.32],'hazard',false);
  for (const [x,z] of [[-.3,0],[.3,0],[0,-.3],[0,.3]] as const) p.drum(2,[x,1.35,z],.04,.03,'worn-steel');
  return p;
}
export const ARENA_SCENERY = [pillar()];
const [bulkhead] = [COMBAT_SCENERY[1]];
const pillarParts = ARENA_SCENERY[0];
type Block = { parts: RoomParts; pos: V3; turns: number };
const blocks: Block[] = [];
// 四周用 3 m 舱壁围成 30 × 30 m 场地，四根稀疏参照柱放在中圈外，保证 10 m 电鳗射程与 8 m 喷子都打得开。
for (let x = -half + 1.5; x < half; x += 3) {
  blocks.push({ parts: bulkhead, pos: [x, deck, -half], turns: 0 }, { parts: bulkhead, pos: [x, deck, half], turns: 0 });
  blocks.push({ parts: bulkhead, pos: [-half, deck, x], turns: 1 }, { parts: bulkhead, pos: [half, deck, x], turns: 1 });
}
for (const [x, z] of [[-6.5, -5.5], [6.5, -5.5], [-6.5, 6.5], [6.5, 6.5]] as const) blocks.push({ parts: pillarParts, pos: [x, deck, z], turns: 0 });

const turnBox = (min: V3, max: V3, turns: number): { min: V3; max: V3 } =>
  // 与预览挂载一致：yaw = -turns·π/2，一刻转把 (x, z) 映到 (-z, x)。
  turns % 2 === 0 ? { min, max } : { min: [-max[2], min[1], min[0]], max: [-min[2], max[1], max[0]] };

export const ARENA_SPAWN: V3 = worldAt([0, deck + 1.25, 9]);
export const ARENA_LAYOUT = {
  spawn: ARENA_SPAWN,
  solids: [
    { min: worldAt([-half - 1, deck - .25, -half - 1]), max: worldAt([half + 1, deck, half + 1]) },
    ...blocks.flatMap(({ parts, pos, turns }) => parts.solids.map(({ min, max }) => {
      const b = turnBox(min, max, turns);
      return { min: worldAt(add(b.min, pos)), max: worldAt(add(b.max, pos)) };
    })),
  ],
  targets: [],
};
/** 实怪场开阔范围（怪物游动的软边界，m，相对 FREIGHTER_PREVIEW_X）。 */
export const ARENA_BOUNDS = { min: worldAt([-half + .9, deck, -half + .9]), max: worldAt([half - .9, deck + 4.5, half - .9]) };

export function arenaGallery() {
  type Piece = { key: string; pos: V3; turns: number; outside: false; parts: () => RoomParts; deckSize?: V3 };
  const pieces: Piece[] = blocks.map(({ parts, pos, turns }) => ({ key: parts.model.id, pos, turns, outside: false, parts: () => parts }));
  pieces.push({ key: 'plate', pos: [0, deck - .125, 0], deckSize: [2 * half + 2, .25, 2 * half + 2], turns: 0, outside: false, parts: () => new RoomParts('plate') });
  return { pieces, views: [{ eye: [0, deck + 1.25, 9] as V3, look: [0, deck + 1.25, 0] as V3 }] };
}
