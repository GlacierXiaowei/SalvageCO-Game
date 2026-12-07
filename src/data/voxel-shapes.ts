// 体素建模的类型和形状工具。纯 TS，不 import 引擎。
// 每个模型用米为单位的几何体描述，再按自己的体素边长栅格化（src/logic/voxelize.ts）。后写的形状盖过先写的。
// 颜色只用 palette.ts 里的名字。样张、游戏模型、沉船、大厅共用这里的工具。
import type { VoxelRole } from './palette.ts';

export type V3 = readonly [number, number, number];
/** material 为 null 时是挖空。 */
export type Shape =
  | { kind: 'box'; min: V3; max: V3; material: string | null }
  | { kind: 'ellipsoid'; center: V3; radius: V3; material: string | null }
  /** axis 为圆柱的轴（0 = X，1 = Y，2 = Z），half 是沿轴的半长。 */
  | { kind: 'cylinder'; axis: 0 | 1 | 2; center: V3; radius: number; half: number; material: string | null }
  /** 任意形状：只在 min–max 范围内用 inside 判断。 */
  | { kind: 'custom'; min: V3; max: V3; inside: (p: V3) => boolean; material: string | null }
  /** 一次扫描里按位置决定颜色：返回颜色名、null（挖空）或 undefined（不动）。大面积的木板、板缝用它，只扫一遍。 */
  | { kind: 'pattern'; min: V3; max: V3; materialAt: (p: V3) => string | null | undefined };

export interface VoxelModel {
  id: string;
  /** 体素边长（米）。 */
  unit: number;
  /** 预览场景里放在台子上（小件）还是直接放在地上（大件）。 */
  pedestal: boolean;
  /** 网格的原点（模型坐标，米）。箱盖、柜门把它放在铰链上，转动时不用再算偏移。默认是模型原点。 */
  pivot?: V3;
  /** 只保留这个范围里的格子（按格子中心判断）：把一个模型切成箱体和箱盖两个网格时用。 */
  clip?: (p: V3) => boolean;
  /** 可交互的（宝箱、打捞物、武器、怪物）颜色更饱和、更亮，见 palette.ts 的 VOXEL_ROLES。 */
  role: VoxelRole;
  shapes: Shape[];
  /** 发光的部位带的点光（模型坐标）：发光的东西要真的照亮周围。 */
  lights?: ModelLight[];
}
/** color 是 palette.ts 里的颜色名；intensity 单位坤德拉，range 单位米。数值为实现暂定。 */
export interface ModelLight {
  at: V3;
  color: string;
  intensity: number;
  range: number;
  kind?: 'point' | 'spot';
  direction?: V3;
  innerConeDeg?: number;
  outerConeDeg?: number;
}

/** 两档体素边长：场景与大件、以及需要更细的宝箱和小件。 */
export const VOXEL_UNIT = { standard: 1 / 32, detail: 1 / 64 } as const;

// ---- 形状工具 ----
export const box = (min: V3, max: V3, material: string | null): Shape => ({ kind: 'box', min, max, material });
export const ell = (center: V3, radius: V3, material: string | null): Shape => ({ kind: 'ellipsoid', center, radius, material });
export const cyl = (axis: 0 | 1 | 2, center: V3, radius: number, half: number, material: string | null): Shape =>
  ({ kind: 'cylinder', axis, center, radius, half, material });
export const custom = (min: V3, max: V3, inside: (p: V3) => boolean, material: string | null): Shape =>
  ({ kind: 'custom', min, max, inside, material });
/** 左右对称：给出右边（x > 0）的形状，再生成左边那个。 */
export function mirrorX(shape: Shape): Shape[] {
  const flip = (p: V3): V3 => [-p[0], p[1], p[2]];
  switch (shape.kind) {
    case 'box': return [shape, box([-shape.max[0], shape.min[1], shape.min[2]], [-shape.min[0], shape.max[1], shape.max[2]], shape.material)];
    case 'ellipsoid': return [shape, { ...shape, center: flip(shape.center) }];
    case 'cylinder': return [shape, { ...shape, center: flip(shape.center) }];
    case 'custom': return [shape, custom([-shape.max[0], shape.min[1], shape.min[2]], [-shape.min[0], shape.max[1], shape.max[2]],
      p => shape.inside(flip(p)), shape.material)];
    case 'pattern': return [shape, { kind: 'pattern', min: [-shape.max[0], shape.min[1], shape.min[2]], max: [-shape.min[0], shape.max[1], shape.max[2]],
      materialAt: p => shape.materialAt(flip(p)) }];
  }
}
/** 倒角箱：12 条棱切掉宽 c 的斜边，边缘不再是一条生硬的直角。 */
export function cbox(min: V3, max: V3, c: number, material: string | null): Shape {
  const center = [0, 1, 2].map(i => (min[i] + max[i]) / 2), half = [0, 1, 2].map(i => (max[i] - min[i]) / 2);
  return custom(min, max, p => {
    const e = [0, 1, 2].map(i => Math.max(0, Math.abs(p[i] - center[i]) - (half[i] - c)));
    return e[0] + e[1] <= c && e[1] + e[2] <= c && e[0] + e[2] <= c;
  }, material);
}
/** 圆角箱：棱和角都是半径 r 的圆弧。 */
export function rbox(min: V3, max: V3, r: number, material: string | null): Shape {
  const center = [0, 1, 2].map(i => (min[i] + max[i]) / 2), half = [0, 1, 2].map(i => (max[i] - min[i]) / 2);
  return custom(min, max, p => Math.hypot(...[0, 1, 2].map(i => Math.max(0, Math.abs(p[i] - center[i]) - (half[i] - r)))) <= r, material);
}
/** 从 a 到 b 的圆杆（两头圆的胶囊），用来做斜的杆、牙、鳍条。 */
export function rod(a: V3, b: V3, r: number, material: string | null): Shape {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return custom([0, 1, 2].map(i => Math.min(a[i], b[i]) - r) as unknown as V3, [0, 1, 2].map(i => Math.max(a[i], b[i]) + r) as unknown as V3, p => {
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2));
    return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t) <= r;
  }, material);
}
/** 从 a 到 b 变粗细的锥杆：a 端半径 ra，b 端半径 rb。牙、刺、晶体。 */
export function spike(a: V3, b: V3, ra: number, rb: number, material: string | null): Shape {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, r = Math.max(ra, rb);
  return custom([0, 1, 2].map(i => Math.min(a[i], b[i]) - r) as unknown as V3, [0, 1, 2].map(i => Math.max(a[i], b[i]) + r) as unknown as V3, p => {
    const t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2;
    if (t < 0 || t > 1) return false;
    return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t) <= ra + (rb - ra) * t;
  }, material);
}
/** 绕 axis 的圆环（圆环体）：R 是环的半径，r 是管的半径。 */
export function torus(axis: 0 | 1 | 2, center: V3, R: number, r: number, material: string | null, keep: (angle: number) => boolean = () => true): Shape {
  const ext = [R + r, R + r, R + r]; ext[axis] = r;
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  return custom([0, 1, 2].map(i => center[i] - ext[i]) as unknown as V3, [0, 1, 2].map(i => center[i] + ext[i]) as unknown as V3, p => {
    const a = p[u] - center[u], b = p[v] - center[v];
    return Math.hypot(Math.hypot(a, b) - R, p[axis] - center[axis]) <= r && keep(Math.atan2(b, a));
  }, material);
}
/** 绕 Y 轴的旋转体：radius(y) 给出每个高度的半径；shell > 0 时只取表面一层厚 shell 的壳（用来画花纹）。 */
export function lathe(y0: number, y1: number, rMax: number, radius: (y: number) => number, material: string | null,
  pattern: (angle: number, y: number) => boolean = () => true, shell = 0): Shape {
  return custom([-rMax, y0, -rMax], [rMax, y1, rMax], ([x, y, z]) => {
    const d = Math.hypot(x, z), r = radius(y);
    return d <= r && (shell === 0 || d >= r - shell) && pattern(Math.atan2(z, x), y);
  }, material);
}
/** 余弦过渡的分段曲线：points 为 [x, f(x)]，按 x 升序。 */
export function curve(points: readonly (readonly [number, number])[]): (x: number) => number {
  return x => {
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i];
      if (x <= x1) return y0 + (y1 - y0) * (1 - Math.cos(Math.PI * (x - x0) / (x1 - x0))) / 2;
    }
    return points[points.length - 1][1];
  };
}
/** 铺在一个面上的花纹：在 min–max 范围内，把 (u, v) 二维坐标交给 pattern 判断。plane 是花纹所在的两个轴。 */
export function relief(min: V3, max: V3, plane: [0 | 1 | 2, 0 | 1 | 2], pattern: (u: number, v: number) => boolean, material: string): Shape {
  const cu = (min[plane[0]] + max[plane[0]]) / 2, cv = (min[plane[1]] + max[plane[1]]) / 2;
  return custom(min, max, p => pattern(p[plane[0]] - cu, p[plane[1]] - cv), material);
}
/** 位于 d 附近一条宽 w 的线。 */
export const near = (value: number, d: number, w: number) => Math.abs(value - d) <= w / 2;
/** 确定性的伪随机数（0–1），用来让牙、瘤不要排得太整齐。 */
export const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
