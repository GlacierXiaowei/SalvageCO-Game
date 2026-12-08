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
  /** 基础出招距离（m）；命中余量另见 ARENA_TUNING。 */
  reach: number;
  /** 碰撞盒（m，方形底面便于随转向近似）与模型脚底到盒心的高度。 */
  size: V3; center: number;
  /** 击退折算质量（实现暂定）。 */
  mass: number;
  /** 转向角速度 rad/s（实现暂定）。 */
  turn: number;
}
export const MONSTER_SCALE: Record<MonsterModelId, number> = {
  drowned: 0.85, eel: 0.88, spider: 0.78, crab: 0.80, juggernaut: 0.95,
};

function scaledStats(kind: MonsterModelId, stats: MonsterStats): MonsterStats {
  const scale = MONSTER_SCALE[kind];
  const [x, y, z] = stats.size;
  return { ...stats, size: [x * scale, y * scale, z * scale], center: stats.center * scale,
    reach: kind === 'eel' ? stats.reach : stats.reach * scale };
}

export const MONSTER_STATS: Record<MonsterModelId, MonsterStats> = {
  drowned: scaledStats('drowned', { name: '溺尸', hp: 40, damage: 8, speed: 1.8, windup: 0.3, recover: 0.9, reach: 1.25,
    size: [0.7, 1.78, 0.7], center: 0.9, mass: 1, turn: 4.2 }),
  // 纯远程：射程 10 m，前摇 0.5 s，后摇 2.5 s（含原 1 s 冷却；期间减速游弋、不放电、不急退）；被突脸（< 4 m）时受惊甩尾急退。
  eel: scaledStats('eel', { name: '异化电鳗', hp: 50, damage: 25, speed: 2.6, windup: 0.5, recover: 2.5, reach: 10,
    size: [1.3, 0.8, 1.3], center: 0.39, mass: 1.1, turn: 3.2 }),
  // 每次进攻连扑 3 次（每击前摇 0.2 / 后摇 0.3），之后 1.2 s 喘息；攻击期间以 50% 移速前压。可爬墙、飞扑。
  spider: scaledStats('spider', { name: '深海巨蛛', hp: 100, damage: 20, speed: 4.3, windup: 0.2, recover: 0.3, reach: 1.35,
    size: [1.5, 0.78, 1.5], center: 0.4, mass: 1.3, turn: 6.5 }),
  // 护盾减伤 95%、5 点击破值；单侧重螯前摇 0.3 s，后摇 1.5 s 内护盾失效。破壳后见 CRAB_RAGE。
  crab: scaledStats('crab', { name: '锈钟寄居蟹', hp: 85, damage: 18, speed: 1.4, windup: 0.3, recover: 1.5, reach: 1.5,
    size: [1.4, 1.5, 1.4], center: 0.78, mass: 2.6, turn: 2.4 }),
  juggernaut: scaledStats('juggernaut', { name: '锈铁重装潜航傀', hp: 160, damage: 30, speed: 1.15, windup: 0.8, recover: 1.9, reach: 1.75,
    size: [1.15, 2.36, 1.15], center: 1.18, mass: 3.6, turn: 1.9 }),
};
/** 寄居蟹破壳狂暴：移速暴涨、短前后摇左右钳交替乱砍、单次伤害减半，失壳后极易被击退。 */
export const CRAB_RAGE = { speed: 2.6, windup: 0.15, recover: 0.22, damage: 9, mass: 0.9 } as const;
export const MONSTER_KINDS = Object.keys(MONSTER_STATS) as MonsterModelId[];
const spiderScale = MONSTER_SCALE.spider, juggernautScale = MONSTER_SCALE.juggernaut;
const wallReach = 1.7 * spiderScale;
const spiderBiteSlack = 0.45 * spiderScale;
const biteReach = MONSTER_STATS.spider.reach + spiderBiteSlack;
export const ARENA_TUNING = {
  /** 巨蛛连扑次数与喘息、攻击期间前压移速倍率。 */
  spiderCombo: 3, spiderRest: 1.2, spiderPress: 0.5,
  /** 电鳗：冷却 1 s；电弹速度与判定半径、游弋保持距离、嘴部前哨与中轴起伏为实现暂定。 */
  eelCooldown: 1, boltSpeed: 15, boltRadius: 0.42, eelHold: [5.5, 8.5] as const,
  eelMouth: [0, 0.05 * MONSTER_SCALE.eel, 1.05 * MONSTER_SCALE.eel] as const,
  eelMouthRadius: 0.28 * MONSTER_SCALE.eel, eelBobAmp: 0.5, eelBobRate: 1.35,
  /** 电鳗受惊甩尾急退：< 4 m 触发，4.8 m/s 斜向滑退 0.55 s，内置冷却 2.2 s。 */
  fleeRange: 4, fleeSpeed: 4.8, fleeTime: 0.55, fleeCooldown: 2.2,
  /** 电鳗后摇减速：前 1 s 移速 50%，之后 1 s 线性恢复到 100%，最后 0.5 s 正常速度。 */
  eelRecoverSlow: 0.5, eelRecoverHold: 1, eelRecoverRamp: 1,
  /** 潜航傀重砸：正面区扣血并眩晕；落锤点周围的贴地冲击波只眩晕。 */
  slamAhead: 1.1 * juggernautScale, slamFront: 2.4 * juggernautScale, slamFacing: 0.35,
  slamFrontHeight: 3.5 * juggernautScale, slamFrontStun: 1.6, slamSightHeight: 0.9 * juggernautScale,
  slamWave: 3.0 * juggernautScale, slamWaveHeight: 1.35 * juggernautScale, slamWaveStun: 1.2,
  deathWave: 2.2 * juggernautScale,
  /** 巨蛛：墙面刷出高度、墙上近战距离、飞扑触发距离 / 速度；落地后 5 s 内不能再扑（期间照常移动）。 */
  wallSpawnHeight: 2.4, wallReach, leapRange: 5.5, leapSpeed: 7.5, leapCooldown: 5,
  /** 巨蛛同房不穿墙球形感应半径、地面飞扑最大允许上升高度。 */
  spiderSenseRange: 8.0, spiderGroundLeapMaxRise: 2.2,
  /** 怪物广播总开关（默认开启）：统一控制同房目标共享（shareTargets）与同伴呼救拉人（callers）。 */
  broadcastAggro: true as boolean,
  wallMargin: 0.75 * spiderScale, wallBiteFacing: 0.35,
  biteReach, wallBiteReach: wallReach + spiderBiteSlack,
  airBiteReach: MONSTER_STATS.spider.reach + 0.15 * spiderScale,
  spiderApproachReach: biteReach - 0.1 * spiderScale, wallStayReach: wallReach + 0.2 * spiderScale,
  spiderAirHalf: [0.45 * spiderScale, 0.4 * spiderScale, 0.45 * spiderScale] as const,
  spiderSlideHalf: [0.42 * spiderScale, 0.36 * spiderScale, 0.42 * spiderScale] as const,
  leapWallOffset: 0.3 * spiderScale, leapFloorOffset: 0.15 * spiderScale,
  /** 巨蛛参战：视线内进入飞扑距离、被打中，或场上已有别的怪在追玩家且玩家在 12 m 内（实现暂定）。参战后不再潜伏。 */
  packRadius: 12,
  /** 巨蛛失去兴趣：参战后连续 12 s 没出手（咬 / 扑）也没挨打，就回最近的墙面高处重新潜伏；之后不再被「别的怪在追」拉入战斗。 */
  giveUp: 12,
  /** 地面绕障（巨蛛除外，它直接爬上挡路的柱面翻过去）：正面被挡时朝同一侧偏转 75° 走 0.45 s 再回到直线追击（实现暂定）。 */
  detourAngle: 75 * Math.PI / 180, detourMemory: 0.45,
  /** 电锯打断前摇后的踉跄（实现暂定）。 */
  staggerTime: 0.45,
  /** 每次收招后的最短喘息（实现暂定）。 */
  recoverGap: 0.2,
  /** 死亡演出时长与尸体保留时间。 */
  deathTime: 1.2, corpseTime: 3.2,
  /** 近战命中余量，竖直方向从攻击盒半高算起。 */
  meleeSlack: { drowned: 0.35 * MONSTER_SCALE.drowned, crab: 0.35 * MONSTER_SCALE.crab },
  meleeVerticalSlack: { drowned: 0.9 * MONSTER_SCALE.drowned, crab: 0.55 * MONSTER_SCALE.crab },
} as const;
/**
 * 楼梯井安全区（3B2-P7 负责人拍板）：追击者在门口张望 watch 秒后回原巡逻锚点（实现暂定 3 s）；
 * 玩家出门瞬间，同层（|Δy| ≤ 1.8 m）水平 startle 米内的怪前往出门点排查。
 */
export const SAFE_ZONE = { watch: 3, startle: 10 } as const;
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

/**
 * 巨蛛可攀爬的竖直面（世界坐标）：四面舱壁内侧与四根参照柱的四个侧面。
 * axis 为法线所在水平轴（0 = X，2 = Z），sign 为法线朝向，at 为面所在坐标，span 为另一水平轴上的范围，top 为顶高。
 */
export interface ClimbSurface { axis: 0 | 2; sign: 1 | -1; at: number; span: readonly [number, number]; top: number }
const wallFace = .18, pillarHalf = .3;
const X0 = FREIGHTER_PREVIEW_X;
export const CLIMB_SURFACES: readonly ClimbSurface[] = [
  { axis: 2, sign: 1, at: -half + wallFace, span: [X0 - half + 1, X0 + half - 1], top: deck + 3.25 },
  { axis: 2, sign: -1, at: half - wallFace, span: [X0 - half + 1, X0 + half - 1], top: deck + 3.25 },
  { axis: 0, sign: 1, at: X0 - half + wallFace, span: [-half + 1, half - 1], top: deck + 3.25 },
  { axis: 0, sign: -1, at: X0 + half - wallFace, span: [-half + 1, half - 1], top: deck + 3.25 },
  ...([[-6.5, -5.5], [6.5, -5.5], [-6.5, 6.5], [6.5, 6.5]] as const).flatMap(([x, z]): ClimbSurface[] => [
    { axis: 0, sign: 1, at: X0 + x + pillarHalf, span: [z, z], top: deck + 3.6 },
    { axis: 0, sign: -1, at: X0 + x - pillarHalf, span: [z, z], top: deck + 3.6 },
    { axis: 2, sign: 1, at: z + pillarHalf, span: [X0 + x, X0 + x], top: deck + 3.6 },
    { axis: 2, sign: -1, at: z - pillarHalf, span: [X0 + x, X0 + x], top: deck + 3.6 },
  ]),
];
export const surfaceNormal = (c: ClimbSurface): V3 => c.axis === 0 ? [c.sign, 0, 0] : [0, 0, c.sign];
