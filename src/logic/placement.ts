// 容器与散落物品的摆放。显示层按这里的结果摆放实体。
import type { ContainerModel } from '../data/game-models.ts';
import { CONTAINER_SIZE, OBJECT_TUNING, type Point } from '../data/ship.ts';
import type { ContainerKind } from '../data/config.ts';

export type Quat = [number, number, number, number];
export const quatMul = (a: Readonly<Quat>, b: Readonly<Quat>): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** 绕 Y 轴转 angle 的四元数。 */
export const turnY = (angle: number): Quat => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];

export type Facing = 'north' | 'east' | 'south' | 'west';
const front = { north:[0,-1], east:[1,0], south:[0,1], west:[-1,0] } as const;
// Legacy callers consume only the sign of the Z component.
export function containerFacing(pos: Point): 1 | -1;
export function containerFacing(pos: Point, facing: Facing): readonly [number, number];
export function containerFacing(pos: Point, facing?: Facing): 1 | -1 | readonly [number, number] {
  return facing ? front[facing] : pos[2] > 0 ? -1 : 1;
}
function direction(pos: Point, facing?: Facing): Facing {
  return facing ?? (containerFacing(pos) < 0 ? 'north' : 'south');
}
export function containerPoint(pos: Point, local: Point, facing?: Facing): [number, number, number] {
  const [x,z] = front[direction(pos,facing)];
  return [pos[0] - z*local[0] - x*local[2], pos[1] + local[1], pos[2] + x*local[0] - z*local[2]];
}

export function containerDrop(pos: Point, kind: ContainerKind, lift: number, index: number, count: number, facing?: Facing) {
  const [,height,depth] = CONTAINER_SIZE[kind];
  const lateral = (index - (count - 1)/2) * OBJECT_TUNING.dropSpacing;
  const point = (x:number, y:number, forward:number) => containerPoint(pos,[x,y,-forward],facing);
  return {
    from: point(0,lift + (kind === 'locker' ? .85 : height),depth/3),
    probeOrigin: point(0,lift,depth/2 + .12),
    desired: point(direction(pos,facing) === 'south' ? -lateral : lateral,lift,OBJECT_TUNING.dropForward),
  };
}

export interface ContainerPose {
  body: { pos: [number, number, number]; quat: Quat };
  lid: { pos: [number, number, number]; quat: Quat };
}
/** lid 为 0（关）到 1（全开）。箱盖绕后沿向上掀，柜门绕左侧的立轴向外拉。 */
export function containerPose(pos: Point, model: ContainerModel, lid: number, facing?: Facing): ContainerPose {
  const [x,z] = front[direction(pos,facing)];
  const base: Quat = x ? turnY(-x*Math.PI/2) : z < 0 ? [0,0,0,1] : [0,1,0,0];
  // Voxel centres on y=0 extend half a cell below the support plane, except the recessed safe.
  const origin = containerPoint(pos,[0,facing && model.body.id !== 'safe-body' ? model.body.unit/2 : 0,0]);
  const angle = lid * (model.axis === 'x' ? OBJECT_TUNING.lidAngle : OBJECT_TUNING.doorAngle);
  const swing: Quat = model.axis === 'x' ? [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)] : turnY(angle);
  return {
    body: { pos: origin, quat: base },
    lid: { pos: containerPoint(origin, model.hinge, facing), quat: quatMul(base, swing) },
  };
}

// ---- 散落的物品 ----
import type { ItemId } from '../data/config.ts';
import { COLLECTIBLE_BY_ID } from '../data/collectible-models.ts';

/** 拾取位置是中心，藏品展示实例以底部为原点。 */
export const itemLift = (id: ItemId): number => COLLECTIBLE_BY_ID[id].height / 2;
