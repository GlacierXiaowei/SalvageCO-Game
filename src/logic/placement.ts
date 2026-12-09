// 容器与散落物品的摆放。显示层按这里的结果摆放实体。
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
import type { ItemId } from '../data/config.ts';
import { COLLECTIBLE_BY_ID } from '../data/collectible-models.ts';

/** 拾取位置是中心，藏品展示实例以底部为原点。 */
export const itemLift = (id: ItemId): number => COLLECTIBLE_BY_ID[id].height / 2;
