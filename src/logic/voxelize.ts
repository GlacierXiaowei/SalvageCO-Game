// 把用米描述的几何体栅格化成体素网格。纯 TS，不 import 引擎。
import { voxelColor } from '../data/palette.ts';
import type { Shape, V3, VoxelModel } from '../data/voxel-shapes.ts';
import { cellIndex, type VoxelColor, type VoxelGrid } from './voxel-mesh.ts';

function bounds(shape: Shape): [V3, V3] {
  switch (shape.kind) {
    case 'box': case 'custom': case 'pattern': return [shape.min, shape.max];
    case 'ellipsoid': {
      const [c, r] = [shape.center, shape.radius];
      return [[c[0] - r[0], c[1] - r[1], c[2] - r[2]], [c[0] + r[0], c[1] + r[1], c[2] + r[2]]];
    }
    case 'cylinder': {
      const ext = [shape.radius, shape.radius, shape.radius]; ext[shape.axis] = shape.half;
      const c = shape.center;
      return [[c[0] - ext[0], c[1] - ext[1], c[2] - ext[2]], [c[0] + ext[0], c[1] + ext[1], c[2] + ext[2]]];
    }
  }
}
/** 模型在自己坐标系里的包围盒（米），不含挖空的形状。 */
export function modelBounds(model: VoxelModel): [V3, V3] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const shape of model.shapes) {
    if (shape.kind !== 'pattern' && shape.material === null) continue;
    const [a, b] = bounds(shape);
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], a[i]); hi[i] = Math.max(hi[i], b[i]); }
  }
  return [lo as unknown as V3, hi as unknown as V3];
}
const EPS = 1e-9;
function contains(shape: Exclude<Shape, { kind: 'pattern' }>, p: V3): boolean {
  switch (shape.kind) {
    case 'box': return true;
    case 'custom': return shape.inside(p);
    case 'ellipsoid': {
      const { center: c, radius: r } = shape;
      return ((p[0] - c[0]) / r[0]) ** 2 + ((p[1] - c[1]) / r[1]) ** 2 + ((p[2] - c[2]) / r[2]) ** 2 <= 1 + EPS;
    }
    case 'cylinder': {
      const { axis, center: c, radius } = shape;
      let d = 0;
      for (let i = 0; i < 3; i++) if (i !== axis) d += (p[i] - c[i]) ** 2;
      return d <= radius * radius + EPS;
    }
  }
}

/** 分块：格子下标的半开区间 [lo, hi)。第 k 格的中心在 k × unit。 */
export interface CellRange { lo: readonly [number, number, number]; hi: readonly [number, number, number] }
/** 模型占到的格子下标范围（闭区间）。 */
export function modelCells(model: VoxelModel, unit: number): { first: number[]; last: number[] } {
  const [lo, hi] = modelBounds(model);
  return { first: lo.map(v => Math.ceil(v / unit - EPS)), last: hi.map(v => Math.floor(v / unit + EPS)) };
}

/**
 * 格子 k 的中心在 k × unit（三个轴都是），所以贴着模型中线的细件在任何一档都至少占一格。
 * 一个格子属于包含它中心的最后一个形状；挖空的形状把格子清空。
 *
 * 给了 range 就只栅格化这一块，并向四周多算一圈格子（grid.pad = 1）：网格生成时用这一圈判断邻居是不是实心，
 * 但不为它们出面。相邻两块在交界处各出各的面，既不重复也不漏。整艘沉船就是这样一块一块生成的。
 */
export function voxelize(model: VoxelModel, unit: number, range?: CellRange): VoxelGrid {
  const whole = modelCells(model, unit), pad = range ? 1 : 0;
  const first = range ? range.lo.map((v, i) => Math.max(v, whole.first[i]) - pad) : whole.first;
  const last = range ? range.hi.map((v, i) => Math.min(v - 1, whole.last[i]) + pad) : whole.last;
  const size = [0, 1, 2].map(i => Math.max(1, last[i] - first[i] + 1)) as [number, number, number];
  const cells = new Uint8Array(size[0] * size[1] * size[2]);
  const index = new Map<string, number>();
  const valueOf = (name: string | null): number => {
    if (name === null) return 0;
    let v = index.get(name);
    if (v === undefined) { v = index.size + 1; index.set(name, v); }
    return v;
  };
  const p: [number, number, number] = [0, 0, 0];
  for (const shape of model.shapes) {
    const [a, b] = bounds(shape);
    const from = a.map((v, i) => Math.max(0, Math.ceil(v / unit - EPS) - first[i]));
    const to = b.map((v, i) => Math.min(size[i] - 1, Math.floor(v / unit + EPS) - first[i]));
    if (from[0] > to[0] || from[1] > to[1] || from[2] > to[2]) continue;
    if (shape.kind === 'pattern') {
      // 相邻的格子多半是同一种颜色：记住上一次查到的，省掉大部分查表。
      let lastName: string | null = null, lastValue = 0;
      for (let z = from[2]; z <= to[2]; z++) for (let y = from[1]; y <= to[1]; y++) for (let x = from[0]; x <= to[0]; x++) {
        p[0] = (x + first[0]) * unit; p[1] = (y + first[1]) * unit; p[2] = (z + first[2]) * unit;
        const name = shape.materialAt(p);
        if (name === undefined) continue;
        if (name !== lastName) { lastName = name; lastValue = valueOf(name); }
        cells[cellIndex(size, x, y, z)] = lastValue;
      }
      continue;
    }
    const value = valueOf(shape.material);
    if (shape.kind === 'box') {
      for (let z = from[2]; z <= to[2]; z++) for (let y = from[1]; y <= to[1]; y++)
        cells.fill(value, cellIndex(size, from[0], y, z), cellIndex(size, to[0], y, z) + 1);
      continue;
    }
    for (let z = from[2]; z <= to[2]; z++) for (let y = from[1]; y <= to[1]; y++) for (let x = from[0]; x <= to[0]; x++) {
      p[0] = (x + first[0]) * unit; p[1] = (y + first[1]) * unit; p[2] = (z + first[2]) * unit;
      if (contains(shape, p)) cells[cellIndex(size, x, y, z)] = value;
    }
  }
  if (model.clip) {
    for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
      p[0] = (x + first[0]) * unit; p[1] = (y + first[1]) * unit; p[2] = (z + first[2]) * unit;
      if (!model.clip(p)) cells[cellIndex(size, x, y, z)] = 0;
    }
  }
  if (index.size > 255) throw new Error(`${model.id} uses more than 255 colors`);
  const palette: VoxelColor[] = [...index.keys()].map(name => voxelColor(name, model.role));
  const pivot = model.pivot ?? [0, 0, 0];
  const origin = first.map((k, i) => (k - 0.5) * unit - pivot[i]) as [number, number, number];
  return { size, unit, origin, cells, palette, pad };
}

/** 按模型自己的体素边长栅格化。 */
export const voxelizeModel = (model: VoxelModel): VoxelGrid => voxelize(model, model.unit);
