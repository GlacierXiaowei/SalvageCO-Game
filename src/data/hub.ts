import type { Point, Solid } from './ship.ts';

// 作业平台大厅：玩家出生、接合同、升级装备、上小船出发的地方（2026-11-10 新增方向）。
// 放在相机远裁剪面之外，和沉船互不可见、互不渲染。尺寸与摆位实现暂定，待试玩。
export const HUB_ORIGIN: Point = [0, 3, 400];
const at = (p: Point): Point => [p[0] + HUB_ORIGIN[0], p[1] + HUB_ORIGIN[1], p[2] + HUB_ORIGIN[2]];

export type StationId = 'board' | 'gear' | 'dock';
/** pos 是准星要对准的位置。 */
export interface Station { id: StationId; pos: Point }
export const STATIONS: Station[] = [
  { id: 'board', pos: at([-3, 1.7, -6.8]) },
  { id: 'gear', pos: at([-9.5, 1.4, 2]) },
  { id: 'dock', pos: at([4.2, 1.1, 0.5]) },
];
/** 潜水员球心高度：地面 + 碰撞球半径 + 一点余量。面朝公告板所在的北墙。 */
export const HUB_SPAWN: Point = at([0, 0.53, 3.5]);

/** solid：有碰撞。visible：画成一个纯色方盒（只有水面用）；其余的画面都在体素网格里（hub-model.ts）。 */
export interface HubSolid extends Solid { solid: boolean; visible: boolean }
export function hubSolids(): HubSolid[] {
  const out: HubSolid[] = [];
  const box = (id: string, pos: Point, size: Point, material: string, solid = true, visible = false) =>
    out.push({ id: `hub-${id}`, pos: at(pos), size, material, solid, visible });
  // 外壳
  box('floor', [0, -0.25, 0], [20.8, 0.5, 14.8], 'deck');
  box('ceiling', [0, 4.6, 0], [20.8, 0.4, 14.8], 'steel');
  box('wall-n', [0, 2.2, -7.2], [20.8, 4.4, 0.4], 'bulkhead');
  box('wall-s', [0, 2.2, 7.2], [20.8, 4.4, 0.4], 'bulkhead');
  box('wall-w', [-10.2, 2.2, 0], [0.4, 4.4, 14], 'bulkhead');
  box('wall-e', [10.2, 2.2, 0], [0.4, 4.4, 14], 'bulkhead');
  for (const [i, x] of [-6.8, 0, 6.8].entries()) box(`beam-${i}`, [x, 4.25, 0], [0.35, 0.3, 14], 'steel', false);
  for (const [i, [x, z]] of ([[-3.4, -3], [-3.4, 3], [3.4, -3], [3.4, 3]] as const).entries()) {
    box(`lamp-${i}`, [x, 4.34, z], [1.8, 0.1, 0.5], 'lamp', false);
  }
  // 公告板（北墙）
  box('board-frame', [-3, 1.7, -6.94], [3.7, 2.3, 0.12], 'wood');
  box('board-face', [-3, 1.7, -6.87], [3.4, 2, 0.04], 'paper', false);
  const sheets = ['white', 'white', 'blue', 'white', 'gold', 'white'];
  sheets.forEach((material, i) => box(`board-sheet-${i}`,
    [-4.2 + (i % 3) * 1.2, 2.15 - Math.floor(i / 3) * 0.95, -6.84], [0.8, 0.7, 0.02], material, false));
  // 装备架（西墙）：潜水服、头盔、气瓶
  box('rack-back', [-9.92, 1.6, 2], [0.12, 2.8, 3.6], 'steel');
  box('rack-bench', [-9.45, 0.25, 2], [0.9, 0.5, 3.6], 'steel');
  box('suit-torso', [-9.5, 1.15, 2], [0.5, 0.95, 0.75], 'suit', false);
  box('suit-helmet', [-9.5, 1.9, 2], [0.5, 0.5, 0.5], 'gold', false);
  box('suit-visor', [-9.24, 1.92, 2], [0.04, 0.24, 0.3], 'screen', false);
  for (const [i, z] of [0.8, 3.2].entries()) {
    box(`tank-${i}`, [-9.55, 1.05, z], [0.34, 1, 0.34], 'hazard', false);
    box(`tank-cap-${i}`, [-9.55, 1.62, z], [0.16, 0.14, 0.16], 'steel', false);
  }
  // 月池与潜水小船（东侧），旁边是下水控制台
  // 月池里的水面，和窗外的海面（从窗户看出去是海和天）。
  box('pool', [6.8, -0.14, 0], [4.3, 0.04, 6.2], 'water', false, true);
  box('sea', [0, -3.1, 0], [300, 1, 300], 'water', false, true);
  box('rim-n', [6.8, 0.15, -3.25], [4.9, 0.3, 0.3], 'hazard');
  box('rim-s', [6.8, 0.15, 3.25], [4.9, 0.3, 0.3], 'hazard');
  box('rim-w', [4.5, 0.15, 0], [0.3, 0.3, 6.2], 'hazard');
  box('rim-e', [9.1, 0.15, 0], [0.3, 0.3, 6.2], 'hazard');
  // 小船吊在月池上方（HUB_BOAT）：船身一个碰撞盒。
  box('boat-hull', [6.8, 0.85, 0], [1.7, 0.8, 4.4], 'boat');
  box('boat-cabin', [6.8, 1.5, -0.6], [1.6, 0.6, 1.8], 'steel', false);
  box('boat-glass', [6.8, 1.52, 0.32], [1.3, 0.4, 0.04], 'screen', false);
  for (const [i, z] of [-1.6, 1.6].entries()) box(`boat-sling-${i}`, [6.8, 2.8, z], [0.12, 3.2, 0.12], 'steel', false);
  box('console-base', [4.2, 0.5, 0.5], [0.55, 1, 0.55], 'steel');
  box('console-screen', [4.2, 1.06, 0.5], [0.7, 0.12, 0.7], 'screen', false);
  box('stripe', [2.4, 0.012, 0.5], [3, 0.02, 0.5], 'hazard', false);
  // 杂物
  box('crate-a', [-7.6, 0.5, 5.6], [1, 1, 1], 'wood');
  box('crate-b', [-6.4, 0.4, 5.9], [0.8, 0.8, 0.8], 'wood');
  box('crate-c', [-7.5, 1.35, 5.6], [0.7, 0.7, 0.7], 'wood');
  box('table-top', [1.6, 0.78, 6], [2.4, 0.08, 1], 'wood');
  for (const [i, [x, z]] of ([[0.5, 5.6], [2.7, 5.6], [0.5, 6.4], [2.7, 6.4]] as const).entries()) {
    box(`table-leg-${i}`, [x, 0.37, z], [0.08, 0.74, 0.08], 'steel', false);
  }
  return out;
}

/** 吊在月池上方的潜水小船：模型原点（船底中心）的位置。船头朝 -z。 */
export const HUB_BOAT: Point = at([6.8, 0.45, 0]);

export const HUB_LIGHTS: { id: string; pos: Point; color: Point; intensity: number; range: number }[] = [
  { id: 'board', pos: at([-3, 3.4, -4.6]), color: [1, 0.86, 0.66], intensity: 14, range: 10 },
  { id: 'gear', pos: at([-7.4, 3.2, 2]), color: [1, 0.8, 0.6], intensity: 12, range: 9 },
  { id: 'dock', pos: at([6.4, 3.4, 0]), color: [0.6, 0.95, 0.9], intensity: 16, range: 11 },
];
