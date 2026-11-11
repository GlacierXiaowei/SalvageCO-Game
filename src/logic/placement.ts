// 容器和散落物品在场景里的摆放：朝向、箱盖与柜门的铰链、点光的位置。纯 TS，不 import 引擎；src/view/objects.ts 按这里的结果摆实体。
import type { ContainerModel } from '../data/game-models.ts';
import { OBJECT_TUNING, type Point } from '../data/ship.ts';

export type Quat = [number, number, number, number];
export const quatMul = (a: Readonly<Quat>, b: Readonly<Quat>): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** 绕 Y 轴转 angle 的四元数。 */
export const turnY = (angle: number): Quat => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];

/**
 * 容器正面朝着走廊（z = 0）：模型正面是 -Z，所以左舷（z < 0）的容器转半圈。和 dive.ts 里开箱物品落地的方向是同一个约定。
 */
export const containerFacing = (pos: Point): 1 | -1 => (pos[2] > 0 ? -1 : 1);
const baseQuat = (pos: Point): Quat => (containerFacing(pos) < 0 ? [0, 0, 0, 1] : [0, 1, 0, 0]);
/** 模型坐标里的一点在世界里的位置：转半圈就是 x、z 取反。 */
export function containerPoint(pos: Point, local: Point): [number, number, number] {
  const s = containerFacing(pos) < 0 ? 1 : -1;
  return [pos[0] + s * local[0], pos[1] + local[1], pos[2] + s * local[2]];
}

export interface ContainerPose {
  body: { pos: [number, number, number]; quat: Quat };
  lid: { pos: [number, number, number]; quat: Quat };
}
/** lid 为 0（关）到 1（全开）。箱盖绕后沿向上掀，柜门绕左侧的立轴向外拉。 */
export function containerPose(pos: Point, model: ContainerModel, lid: number): ContainerPose {
  const base = baseQuat(pos);
  const angle = lid * (model.axis === 'x' ? OBJECT_TUNING.lidAngle : OBJECT_TUNING.doorAngle);
  const swing: Quat = model.axis === 'x' ? [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)] : turnY(angle);
  return {
    body: { pos: [pos[0], pos[1], pos[2]], quat: base },
    lid: { pos: containerPoint(pos, model.hinge), quat: quatMul(base, swing) },
  };
}

// ---- 散落的物品 ----
import type { ItemId, Quality } from '../data/config.ts';
import { ITEM_MODELS } from '../data/item-models.ts';
import { modelBounds } from './voxelize.ts';

/** 物品的位置是它的中心；模型原点在底面中心，所以网格要往下放半个模型高。 */
const LIFT = Object.fromEntries(Object.entries(ITEM_MODELS).map(([id, model]) => {
  const [lo, hi] = modelBounds(model);
  return [id, (lo[1] + hi[1]) / 2];
})) as Record<ItemId, number>;
export const itemLift = (id: ItemId): number => LIFT[id];
/** 物品在水里慢慢转、微微浮动：转速（弧度 / 秒）、浮动幅度（米）和快慢。实现暂定。 */
export const ITEM_SPIN = { rate: 0.5, bob: 0.03, bobRate: 1.4 } as const;
/**
 * 紫色及以上的物品带一圈品质色的光（GDD §6.1 外观表现为【待定】，实现暂定）：黑暗里一眼看出掉了好东西。
 * 白、蓝不带，靠头灯照。above 是灯在物品中心上方多高。
 */
export const ITEM_AURA: Partial<Record<Quality, { color: string; intensity: number; range: number; above: number }>> = {
  purple: { color: 'amethyst', intensity: 0.12, range: 1.2, above: 0.25 },
  gold: { color: 'glow-gold', intensity: 0.2, range: 1.5, above: 0.25 },
  red: { color: 'glow-red', intensity: 0.25, range: 1.6, above: 0.25 },
};
