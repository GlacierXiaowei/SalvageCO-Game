// 作业平台的画面：一艘打捞母船的作业舱（负责人 11-11：不能是密闭空间，要是一艘比较大的船，至少有窗户）。
// 木板地面、白漆墙加海军蓝墙裙、两侧一排方窗和舷窗（挖穿，看得见外面的海和天）、木梁天花板。
// 公告板上钉着六份合同（纸、按等级上色的抬头、几行字、火漆印、铜图钉）；装备架上挂着潜水服；月池上吊着小船。
// 坐标是大厅局部坐标（原点在地面中心），1/32 米；碰撞仍用 hub.ts 的方盒。造型与摆位均为实现暂定。
import { HUB_LIGHTS, HUB_ORIGIN } from './hub.ts';
import { crate } from './ship-model.ts';
import { VOXEL_UNIT, box, cbox, cyl, ell, hash, rbox, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const idx = (v: number) => Math.round(v / U);
const mod = (a: number, n: number) => ((a % n) + n) % n;
/** 外壳：半长、半宽、墙厚、净高。和 hub.ts 的墙体碰撞盒一致。 */
export const HUB_SHELL = { halfX: 10.4, halfZ: 7.4, wall: 0.4, height: 4.4 } as const;
/** 月池（地面上的开口）和池里水面的高度。 */
export const HUB_POOL = { x0: 4.65, x1: 8.95, z0: -3.1, z1: 3.1, water: -0.12 } as const;
/** 窗外的海面高度（大厅局部坐标）。 */
export const HUB_SEA = -2.6;
/** 公告板上六份合同的抬头颜色，从 C 到 SSS。 */
const GRADE_COLORS = ['steel-bright', 'blue', 'purple', 'gold-bright', 'red', 'gem-red'] as const;

/** 白漆木板墙：下面一截海军蓝墙裙，一道黄铜压条，往上每 0.25 米一道板缝。 */
function paintedWall(min: V3, max: V3): Shape {
  return { kind: 'pattern', min, max, materialAt: p => {
    const yi = idx(p[1]);
    if (yi < 29) return 'paint-navy';
    if (yi < 32) return 'brass';
    return yi % 8 === 0 ? 'paint-grey' : 'paint-white';
  } };
}

export function hubModel(): VoxelModel {
  const { halfX: X, halfZ: Z, wall, height: H } = HUB_SHELL;
  const ix = X - wall, iz = Z - wall;
  const shapes: Shape[] = [];
  // 地面：柚木板沿船长方向铺；月池处挖空；通往下水控制台的一条黄黑地标。
  const z0 = idx(-Z);
  shapes.push({ kind: 'pattern', min: [-X, -0.25, -Z], max: [X, 0, Z], materialAt: p => {
    const yi = idx(p[1]);
    if (p[0] > HUB_POOL.x0 && p[0] < HUB_POOL.x1 && p[2] > HUB_POOL.z0 && p[2] < HUB_POOL.z1) return yi > -7 ? null : 'iron';
    if (yi < -1) return 'wood-dark';
    if (yi === 0 && p[0] > 0.9 && p[0] < 3.9 && Math.abs(p[2] - 0.5) < 0.25) return mod(idx(p[0]) + idx(p[2]), 16) < 8 ? 'hazard' : 'glove';
    const zi = idx(p[2]) - z0, plank = Math.floor(zi / 6), xi = idx(p[0]) + plank * 41;
    if (yi < 0 || zi % 6 === 0 || mod(xi, 96) === 0) return 'wood-dark';
    return hash(plank * 7.1 + Math.floor(xi / 96) * 3.3) < 0.3 ? 'wood-mid' : 'teak';
  } });
  // 四面墙和天花板。
  shapes.push(
    paintedWall([-X, 0, -Z], [X, H, -iz]), paintedWall([-X, 0, iz], [X, H, Z]),
    paintedWall([-X, 0, -Z], [-ix, H, Z]), paintedWall([ix, 0, -Z], [X, H, Z]),
    box([-X, H, -Z], [X, H + 0.2, Z], 'paint-white'),
    ...[-6.8, 0, 6.8].map(x => box([x - 0.175, H - 0.3, -iz], [x + 0.175, H, iz], 'wood-mid')),
    ...[-3.5, 3.5].map(z => box([-ix, H - 0.15, z - 0.1], [ix, H, z + 0.1], 'wood-mid')),
  );
  // 方窗（南北两面）：柚木窗框、十字窗棂，中间挖穿。北墙给公告板让出位置。
  const windowAt = (cx: number, a: number, b: number) => {
    const zc = (a + b) / 2;
    shapes.push(
      box([cx - 0.95, 1.25, a - U], [cx + 0.95, 2.95, b + U], 'teak'),
      rbox([cx - 0.8, 1.4, a - 1], [cx + 0.8, 2.8, b + 1], 0.12, null),
      box([cx - 0.03, 1.4, zc - 0.03], [cx + 0.03, 2.8, zc + 0.03], 'teak'),
      box([cx - 0.8, 2.07, zc - 0.03], [cx + 0.8, 2.13, zc + 0.03], 'teak'),
    );
  };
  for (const cx of [-7.5, 1.5, 4.5, 7.5]) windowAt(cx, -Z, -iz);
  for (const cx of [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]) windowAt(cx, iz, Z);
  // 舷窗（东西两面）：黄铜圈，中间挖穿。西墙给装备架让出位置。
  const porthole = (xc: number, z: number) => shapes.push(cyl(0, [xc, 2.3, z], 0.6, wall / 2 + 2 * U, 'brass'), cyl(0, [xc, 2.3, z], 0.45, 1, null));
  for (const z of [-5, -2.5, 0, 2.5, 5]) porthole(X - wall / 2, z);
  for (const z of [-5, -2.5, 5.6]) porthole(-X + wall / 2, z);
  // 舱外两侧的走道和白漆栏杆：从窗户看出去先是自己这艘船的舷边，再是海。
  for (const s of [-1, 1]) {
    const a = s > 0 ? Z : -Z - 1.8, b = s > 0 ? Z + 1.8 : -Z, edge = s > 0 ? b - 0.1 : a + 0.1;
    shapes.push(box([-X, -0.25, a], [X, -0.05, b], 'teak'));
    for (let x = -X + 0.4; x <= X - 0.3; x += 1.6) shapes.push(box([x - 0.03, -0.05, edge - 0.03], [x + 0.03, 1.0, edge + 0.03], 'paint-white'));
    for (const y of [0.5, 1.0]) shapes.push(box([-X, y - 0.03, edge - 0.03], [X, y + 0.03, edge + 0.03], 'paint-white'));
  }
  // 灯：每盏点光（HUB_LIGHTS）正上方一个吊在天花板上的灯罩，发光面朝下。
  for (const l of HUB_LIGHTS) {
    const x = l.pos[0] - HUB_ORIGIN[0], z = l.pos[2] - HUB_ORIGIN[2];
    shapes.push(cyl(1, [x, H - 0.25, z], 0.03, 0.25, 'iron'), cyl(1, [x, H - 0.5, z], 0.3, 0.06, 'iron'), cyl(1, [x, H - 0.57, z], 0.22, 0.02, 'lamp'));
  }
  // 公告板（北墙）：木框、软木底，上面钉六份合同。
  const bz = -iz;
  shapes.push(box([-4.85, 0.55, bz], [-1.15, 2.85, bz + 0.1], 'wood-mid'), box([-4.7, 0.7, bz + 0.07], [-1.3, 2.7, bz + 0.13], 'wood-light'));
  GRADE_COLORS.forEach((color, i) => {
    const cx = -4.2 + (i % 3) * 1.2, cy = 2.15 - Math.floor(i / 3) * 0.95, f = bz + 0.13;
    shapes.push(
      box([cx - 0.36, cy - 0.38, f], [cx + 0.36, cy + 0.38, f + 2 * U], 'paper'),
      box([cx - 0.36, cy + 0.22, f + U], [cx + 0.36, cy + 0.38, f + 3 * U], color),
      // 几行字：长短不一的深色横线。
      ...[0, 1, 2, 3].map(row => box([cx - 0.28, cy + 0.1 - row * 0.1, f + 2 * U], [cx - 0.28 + 0.3 + 0.26 * hash(i * 5 + row), cy + 0.1 - row * 0.1 + U, f + 3 * U], 'iron')),
      cyl(2, [cx + 0.22, cy - 0.25, f + 3 * U], 0.07, U, 'red'),
      cyl(2, [cx, cy + 0.33, f + 4 * U], 0.03, U, 'brass'),
    );
  });
  // 装备架（西墙）：钢背板和长凳，潜水服、黄铜头盔、两只气瓶。
  const gx = -ix;
  shapes.push(
    box([gx, 0.2, 0.2], [gx + 0.14, 3, 3.8], 'steel'), box([gx, 0, 0.2], [gx + 1, 0.45, 3.8], 'steel'), box([gx, 0.45, 0.2], [gx + 1, 0.5, 3.8], 'teak'),
    rbox([gx + 0.25, 0.62, 1.6], [gx + 0.75, 1.62, 2.4], 0.08, 'suit'),
    ...[1.45, 2.42].map(z => rbox([gx + 0.33, 0.7, z], [gx + 0.63, 1.55, z + 0.13], 0.05, 'suit')),
    box([gx + 0.25, 1.0, 1.6], [gx + 0.76, 1.08, 2.4], 'hazard'),
    ell([gx + 0.5, 1.95, 2], [0.3, 0.32, 0.3], 'brass'), cyl(1, [gx + 0.5, 1.66, 2], 0.24, 0.05, 'copper'),
    ell([gx + 0.74, 1.97, 2], [0.1, 0.17, 0.2], 'glass'),
    ...[0.8, 3.2].flatMap(z => [cyl(1, [gx + 0.45, 1.0, z], 0.17, 0.5, 'hazard'), ell([gx + 0.45, 1.5, z], [0.17, 0.1, 0.17], 'hazard'),
      cyl(1, [gx + 0.45, 1.64, z], 0.06, 0.07, 'steel-bright'), cyl(1, [gx + 0.45, 0.8, z], 0.18, 0.03, 'glove')]),
  );
  // 月池：一圈黄黑警示的池沿；小船吊在池子上方（小船是单独的网格），两根吊杆从天花板下来。
  const { x0, x1, z0: pz0, z1: pz1 } = HUB_POOL;
  const rim = (min: V3, max: V3): Shape => ({ kind: 'pattern', min, max,
    materialAt: p => (mod(idx(p[0]) + idx(p[1]) + idx(p[2]), 16) < 8 ? 'hazard' : 'glove') });
  shapes.push(rim([x0 - 0.3, 0, pz0 - 0.3], [x1 + 0.3, 0.3, pz0]), rim([x0 - 0.3, 0, pz1], [x1 + 0.3, 0.3, pz1 + 0.3]),
    rim([x0 - 0.3, 0, pz0], [x0, 0.3, pz1]), rim([x1, 0, pz0], [x1 + 0.3, 0.3, pz1]));
  for (const z of [-1.6, 1.6]) shapes.push(box([6.77, 1.4, z - 0.03], [6.83, H, z + 0.03], 'steel-bright'),
    box([5.85, 1.34, z - 0.04], [7.75, 1.42, z + 0.04], 'steel-bright'));
  // 下水控制台：钢座，顶上一块亮着的屏幕。
  shapes.push(cbox([3.93, 0, 0.23], [4.47, 1, 0.77], 0.04, 'steel'), box([3.9, 1, 0.2], [4.5, 1.06, 0.8], 'iron'), box([3.96, 1.06, 0.26], [4.44, 1.08, 0.74], 'screen'));
  // 杂物：三只木箱、一张长桌。
  shapes.push(...crate([-8.1, 0, 5.1], [-7.1, 1, 6.1]), ...crate([-6.8, 0, 5.5], [-6, 0.8, 6.3]), ...crate([-7.85, 1 + U, 5.25], [-7.15, 1.7, 5.95]),
    box([0.4, 0.74, 5.5], [2.8, 0.82, 6.5], 'teak'),
    ...[0.5, 2.64].flatMap(x => [5.6, 6.34].map(z => box([x, 0, z], [x + 0.06, 0.74, z + 0.06], 'iron'))),
    box([1.1, 0.82, 5.8], [1.7, 0.82 + U, 6.2], 'paper'), cyl(1, [2.3, 0.88, 6], 0.06, 0.06, 'brass'));
  return { id: 'hub', unit: U, pedestal: false, role: 'scenery', shapes };
}

/** 大厅沿长度方向分三块生成（每块约 1700 万格），做法同沉船。 */
export const HUB_CHUNKS: readonly { id: string; lo: readonly [number, number, number]; hi: readonly [number, number, number] }[] =
  [0, 1, 2].map(i => {
    const first = idx(-HUB_SHELL.halfX), span = 224;
    return { id: `hub-${i}`, lo: [i === 0 ? first - 8 : first + i * span, idx(-0.25) - 8, idx(-HUB_SHELL.halfZ) - 72],
      hi: [i === 2 ? idx(HUB_SHELL.halfX) + 8 : first + (i + 1) * span, idx(HUB_SHELL.height) + 16, idx(HUB_SHELL.halfZ) + 72] };
  });
