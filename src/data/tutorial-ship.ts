import type { CombatTargetSpec } from '../logic/combat-sandbox.ts';
import type { MonsterModelId } from './monster-models.ts';
import { buildCeilingUvLamp } from './room-models.ts';
import { SHIP, bulwarkRuns, type Berth, type Point, type Solid } from './ship.ts';
import { SHIP_CHUNKS, wreckPackKey, type ShipChunk } from './ship-model.ts';

/**
 * 新手单层旧木船场景数据（?tutorial-lab=1 / 首次下潜教学用）：
 * 复用旧木船顶层 10 块体素网格（00-top .. 09-top），封死主舱口并设外围与 3 段空气墙。
 */
export const TUTORIAL_SHIP = {
  length: SHIP.length,
  width: SHIP.width,
  deck: SHIP.deck,
  swimY: SHIP.laneY[0],
  slab: SHIP.slab,
  hull: SHIP.hull,
  wall: SHIP.wall,
  bulwark: SHIP.bulwark,
  hatchHalf: SHIP.hatchHalf,
  hatchHalfZ: SHIP.hatchHalfZ,
  bridge: SHIP.bridge,
} as const;

/** 教学海域总活动包络：x ∈ [-56, +42], z ∈ [-11, +11], y ∈ [-25.0, -18.5]。 */
export const TUTORIAL_BOUNDS = {
  min: [-56, -25.0, -11] as Point,
  max: [42, -18.5, 11] as Point,
} as const;

/** 仅加载顶层 10 块（00-top .. 09-top），省去 low/mid 共 20 块。 */
export const TUTORIAL_SHIP_CHUNKS: readonly ShipChunk[] = SHIP_CHUNKS.filter(c => c.band === 'top');

export const TUTORIAL_CHUNK_REFS = TUTORIAL_SHIP_CHUNKS.map(chunk => ({
  id: chunk.id,
  pack: wreckPackKey(chunk),
  meshKey: `mesh/chunk/${chunk.id}`,
}));

/** 甲板正中主舱口 x∈[-2, 2], z∈[-1.5, 1.5], y=-25.0 静态封板。 */
export const TUTORIAL_HATCH_PLUG: Solid = {
  id: 'tutorial-hatch-plug',
  pos: [0, -25.125, 0],
  size: [4.0, 0.25, 3.0],
  material: 'floor',
};

/**
 * 潜艇停泊与出生点：
 * 玩家出生在船头甲板面向 +X 船尾；movement.ts 中 swimDelta(yaw) 沿 [sin(yaw), 0, -cos(yaw)] 前进，
 * yaw = Math.PI / 2 时前进方向为 [+1, 0, 0]。
 */
export const TUTORIAL_SUB = {
  mooring: [-48.0, -24.0, 0.0] as Point,
  extraction: [-48.0, -22.25, 0.0] as Point,
  spawn: [-36.0, -23.6, 0.0] as Point,
  spawnYaw: Math.PI / 2,
} as const;

export type TutorialGateId = 'W1' | 'W2' | 'W3';

export interface TutorialGate {
  id: TutorialGateId;
  x: number;
  pos: Point;
  size: Point;
  min: Point;
  max: Point;
}

const GATE_THICKNESS = 0.5;
const gateAt = (id: TutorialGateId, x: number): TutorialGate => ({
  id,
  x,
  pos: [x, -21.75, 0],
  size: [GATE_THICKNESS, 6.5, 15.0],
  min: [x - GATE_THICKNESS / 2, -25.0, -7.5],
  max: [x + GATE_THICKNESS / 2, -18.5, 7.5],
});

/** 3 道分段空气墙：W1 (-18.0)、W2 (+6.0)、W3 (+26.0)，覆盖 z ∈ [-7.5, +7.5], y ∈ [-25.0, -18.5]。 */
export const TUTORIAL_GATES: readonly TutorialGate[] = [
  gateAt('W1', -18.0),
  gateAt('W2', 6.0),
  gateAt('W3', 26.0),
];

/** 5 个无护盾练习木桩（3 扎堆 + 2 分散，复用 mesh/combat-dummy，movable: false）。 */
export const TUTORIAL_DUMMIES: readonly CombatTargetSpec[] = [
  { id: 'tutorial-dummy-1', label: '训练木桩 1', pos: [-10.0, -24.10, 0.0], size: [0.72, 1.8, 0.72], shield: false, movable: false },
  { id: 'tutorial-dummy-2', label: '训练木桩 2', pos: [-8.9, -24.10, 0.0], size: [0.72, 1.8, 0.72], shield: false, movable: false },
  { id: 'tutorial-dummy-3', label: '训练木桩 3', pos: [-7.8, -24.10, 0.0], size: [0.72, 1.8, 0.72], shield: false, movable: false },
  { id: 'tutorial-dummy-4', label: '训练木桩 4', pos: [-2.0, -24.10, -3.2], size: [0.72, 1.8, 0.72], shield: false, movable: false },
  { id: 'tutorial-dummy-5', label: '训练木桩 5', pos: [-2.0, -24.10, 3.2], size: [0.72, 1.8, 0.72], shield: false, movable: false },
];

/** 实战区刷怪范围（甲板空间 x ∈ [+6.5, +25.5], z ∈ [-6.4, +6.4], y = -25.0）。 */
export const TUTORIAL_ARENA_FLOOR = -25.0;
export const TUTORIAL_ARENA_BOUNDS = {
  min: [6.5, -25.0, -6.4] as Point,
  max: [25.5, -18.5, 6.4] as Point,
} as const;
export const TUTORIAL_CHECKPOINT: Point = [TUTORIAL_ARENA_BOUNDS.min[0] + 0.5, TUTORIAL_SHIP.swimY, 0];

export interface TutorialWaveSpawn {
  kind: MonsterModelId;
  pos: Point;
  yaw?: number;
}

/** 3 波刷怪表：第 1 波 1 溺尸，第 2 波 2 溺尸，第 3 波 1 寄居蟹。 */
export const TUTORIAL_WAVES: readonly (readonly TutorialWaveSpawn[])[] = [
  [{ kind: 'drowned', pos: [16.0, -24.115, 0.0] }],
  [
    { kind: 'drowned', pos: [17.0, -24.115, -1.0] },
    { kind: 'drowned', pos: [17.0, -24.115, 1.0] },
  ],
  [{ kind: 'crab', pos: [18.0, -24.376, 0.0] }],
];

/** 1 个测试铜宝箱，避开 x ∈ [30, 38] 驾驶楼。 */
export const TUTORIAL_CHEST: Berth & { kind: 'bronze' } = {
  id: 'tutorial-chest-1',
  kind: 'bronze',
  pos: [28.5, -25.0, 4.0],
  level: 1,
  zone: '后甲板',
};

const { x0, x1, halfZ, height } = SHIP.bridge;
const bridgeCeiling = SHIP.deck + height;
const bridgeCenterX = (x0 + x1) / 2;

export const TUTORIAL_DOOR: Point = [x0, SHIP.deck + SHIP.doorHeight / 2, 0];

// Hinge on the inside edge of the jamb, swinging into the bridge.
export function tutorialDoorPose(progress: number) {
  const angle = progress * progress * (3 - 2 * progress) * Math.PI / 2;
  // Leave clearance for the free corner as the full thickness swings past the jamb.
  const depth = .0625, half = SHIP.bridge.doorHalf - 1 / 128;
  const c = Math.cos(angle), s = Math.sin(angle);
  const x = x0 + SHIP.partition - depth * c + half * s;
  const z = -half + depth * s + half * c;
  return {
    pos: [x, SHIP.deck, z], quat: [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)],
    scale: [1, SHIP.doorHeight / 2.1875, half / .8125],
    body: { id: 'safe-door', material: 'hull', pos: [x, TUTORIAL_DOOR[1], z],
      size: [2 * depth, SHIP.doorHeight, 2 * half] } satisfies Solid,
  };
}

export const TUTORIAL_SAFE_ROOM = {
  min: [x0, SHIP.deck, -halfZ + SHIP.partition] as Point,
  max: [x1 - SHIP.partition, bridgeCeiling, halfZ - SHIP.partition] as Point,
};
export const TUTORIAL_SAFE_ROOM_LAMP_PARTS = buildCeilingUvLamp();
export const TUTORIAL_SAFE_ROOM_LAMPS: readonly { id: string; pos: Point; turns: number }[] = [
  { id: 'interior', pos: [bridgeCenterX, bridgeCeiling, 0], turns: 0 },
  { id: 'entrance', pos: [x0 - 0.14, bridgeCeiling, 0], turns: 1 },
];

export interface TutorialWaypoint {
  id: string;
  label?: string;
  pos: Point;
  halfSize: Point;
}

/** 留给后续引导步骤的穿墙信标。 */
export const TUTORIAL_SAFE_ROOM_WAYPOINT: Pick<TutorialWaypoint, 'id' | 'pos'> = {
  id: 'safe-room', pos: [bridgeCenterX, TUTORIAL_SHIP.swimY, 0],
};

/** 简单穿墙信标点，覆盖各教学段与碰撞盒到达判定。 */
export const TUTORIAL_WAYPOINTS: readonly TutorialWaypoint[] = [
  { id: 'gate-w1', pos: [-20.0, -23.6, 0.0], halfSize: [2.5, 2.5, 4.5] },
  { id: 'dummies', pos: [-9.0, -23.6, 0.0], halfSize: [3.5, 2.5, 5.0] },
  { id: 'combat', pos: [14.0, -23.6, 0.0], halfSize: [4.0, 2.5, 5.5] },
  { id: 'chest', pos: [28.5, -24.4, 4.0], halfSize: [2.2, 2.2, 2.2] },
  { id: 'extraction', pos: [-48.0, -22.25, 0.0], halfSize: [3.0, 2.5, 3.0] },
];

/**
 * 单层新手旧木船静态碰撞盒：
 * 包含顶层甲板（含主舱口封板，100% 实心无洞）、舷墙、驾驶楼、船底防钻板及外围空气墙。
 * 不含任何旧木船杂物（PROPS）或底层结构。
 */
export function tutorialShipSolids(): Solid[] {
  const out: Solid[] = [];
  const HL = SHIP.length / 2;
  const HW = SHIP.width / 2;
  const { slab, wall, partition, doorHeight, hatchHalf, hatchHalfZ } = SHIP;
  const span = (id: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, material = 'hull') =>
    out.push({ id, pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0], material });

  // 顶层甲板地板（保留与 shipSolids 一致的分区并嵌入主舱口静态封板，保证 100% 实心无洞）
  const deckXs = [-HL, -hatchHalf, hatchHalf, HL];
  for (let i = 1; i < deckXs.length; i++) {
    const a = deckXs[i - 1], b = deckXs[i], mid = (a + b) / 2;
    if (Math.abs(mid) < hatchHalf) {
      span(`deck-${i}-port`, a, b, SHIP.deck - slab, SHIP.deck, -HW, -hatchHalfZ, 'floor');
      span(`deck-${i}-star`, a, b, SHIP.deck - slab, SHIP.deck, hatchHalfZ, HW, 'floor');
    } else {
      span(`deck-${i}`, a, b, SHIP.deck - slab, SHIP.deck, -HW, HW, 'floor');
    }
  }
  out.push({ ...TUTORIAL_HATCH_PLUG });

  // 甲板四周舷墙
  const railTop = SHIP.deck + SHIP.bulwark;
  for (const [a, b] of bulwarkRuns('port')) span(`rail-port-${a}`, a, b, SHIP.deck, railTop, -HW, -HW + wall);
  for (const [a, b] of bulwarkRuns('star')) span(`rail-star-${a}`, a, b, SHIP.deck, railTop, HW - wall, HW);
  span('rail-bow', -HL, -HL + wall, SHIP.deck, railTop, -HW, HW);
  span('rail-stern', HL - wall, HL, SHIP.deck, railTop, -HW, HW);

  // 船尾驾驶楼
  const { x0, x1, halfZ, height, doorHalf: bd } = SHIP.bridge;
  const roof = SHIP.deck + height;
  span('bridge-roof', x0, x1, roof, roof + slab, -halfZ, halfZ);
  span('bridge-back', x1 - partition, x1, SHIP.deck, roof, -halfZ, halfZ);
  for (const s of [-1, 1]) {
    span(`bridge-side-${s}`, x0, x1, SHIP.deck, roof, s > 0 ? halfZ - partition : -halfZ, s > 0 ? halfZ : -halfZ + partition);
    span(`bridge-front-${s}`, x0, x0 + partition, SHIP.deck, roof, s > 0 ? bd : -halfZ, s > 0 ? halfZ : -bd);
  }
  span('bridge-lintel', x0, x0 + partition, SHIP.deck + doorHeight, roof, -bd, bd);
  for (const { id, pos: [lx, ly, lz], turns } of TUTORIAL_SAFE_ROOM_LAMPS) {
    TUTORIAL_SAFE_ROOM_LAMP_PARTS.solids.forEach(({ min, max }, index) => {
      const [ax, az, bx, bz] = turns ? [-max[2], min[0], -min[2], max[0]] : [min[0], min[2], max[0], max[2]];
      span(`bridge-uv-lamp-${id}-${index}`, lx + ax, lx + bx, ly + min[1], ly + max[1], lz + az, lz + bz);
    });
  }

  // 船底防钻板（y <= -25.25 实心封底）与船体四周海床空气墙（封至 y = -25.0）
  const [bx0, by0, bz0] = TUTORIAL_BOUNDS.min;
  const [bx1, by1, bz1] = TUTORIAL_BOUNDS.max;
  const pad = 1.0;
  const floorBase = SHIP.deck - slab - pad;
  span('under-hull-seal', -HL, HL, floorBase, SHIP.deck - slab, -HW, HW, 'floor');
  span('perimeter-floor-bow', bx0, -HL, floorBase, by0, bz0, bz1, 'floor');
  span('perimeter-floor-stern', HL, bx1, floorBase, by0, bz0, bz1, 'floor');
  span('perimeter-floor-port', -HL, HL, floorBase, by0, bz0, -HW, 'floor');
  span('perimeter-floor-star', -HL, HL, floorBase, by0, HW, bz1, 'floor');

  // 外围 4 面侧墙 + 顶部封顶空气墙，锁定活动总包络 x∈[-56,+42], z∈[-11,+11], y∈[-25.0,-18.5]
  span('perimeter-bow', bx0 - pad, bx0, floorBase, by1 + pad, bz0 - pad, bz1 + pad, 'hull');
  span('perimeter-stern', bx1, bx1 + pad, floorBase, by1 + pad, bz0 - pad, bz1 + pad, 'hull');
  span('perimeter-port', bx0, bx1, floorBase, by1 + pad, bz0 - pad, bz0, 'hull');
  span('perimeter-star', bx0, bx1, floorBase, by1 + pad, bz1, bz1 + pad, 'hull');
  span('perimeter-top', bx0 - pad, bx1 + pad, by1, by1 + pad, bz0 - pad, bz1 + pad, 'hull');

  return out;
}
