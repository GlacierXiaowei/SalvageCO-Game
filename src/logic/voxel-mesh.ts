// 体素网格生成（美术铁律 9、10）：三维数组进，共面合并后的网格出。纯 TS，不 import 引擎；
// assets/voxels.pack.ts 把结果交给引擎的 createMeshBuilder。
import { VOXEL_SURFACE_ORDER, type Rgba, type VoxelSurface } from '../data/palette.ts';

/** 一格体素的颜色和表面类别；同一类的面归到同一个子网格。 */
export interface VoxelColor { color: Rgba; surface: VoxelSurface }

/**
 * cells[x + nx * (y + ny * z)]：0 为空，k 为 palette[k - 1]。
 * origin 是 (0, 0, 0) 号格子的最小角，单位米；unit 是一格的边长。
 */
export interface VoxelGrid {
  size: readonly [number, number, number];
  unit: number;
  origin: readonly [number, number, number];
  cells: Uint8Array;
  palette: readonly VoxelColor[];
  /** 四周多算的一圈格子的厚度（分块生成时为 1）：只用来判断邻居是不是实心，不为它们出面。 */
  pad?: number;
}

/** 每个顶点 3 个位置、3 个法线、4 个颜色分量；groups 是每类表面的三角形顶点下标。 */
export interface VoxelMesh {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  groups: Record<VoxelSurface, Uint32Array>;
  /** 合并后的矩形面数（每个面两个三角形）。 */
  quads: number;
}

export function cellIndex(size: readonly [number, number, number], x: number, y: number, z: number): number {
  return x + size[0] * (y + size[1] * z);
}

/**
 * 贪心共面合并：沿三个轴逐层扫描，只在实心格与空格（或边界）之间出面，
 * 同一层里同色、同朝向的面合并成尽量大的矩形。两个实心格之间的面不出。
 *
 * 合并后大面的边上会落着旁边小面的顶点（T 形接缝），光栅化时这里会漏出零星的像素，把背后的亮面透出来。
 * overlap（米）把每个面在面内向四周各放大一点，盖住这些缝。
 */
export function meshVoxels(grid: VoxelGrid, overlap = 0): VoxelMesh {
  const { size, unit, origin, cells, palette } = grid, pad = grid.pad ?? 0;
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  const groups = Object.fromEntries(VOXEL_SURFACE_ORDER.map(s => [s, [] as number[]])) as Record<VoxelSurface, number[]>;
  let quads = 0;
  // 整艘沉船有 4 亿格：这里直接按步长算下标，不经过函数和临时数组；整层没有面就跳过合并。
  const stride = [1, size[0], size[0] * size[1]];
  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3, v = (d + 2) % 3;
    const nu = size[u], nv = size[v], nd = size[d];
    const su = stride[u], sv = stride[v], sd = stride[d];
    // 正数：朝 +d 的面（下方格子的颜色）；负数：朝 -d 的面。
    const mask = new Int32Array(nu * nv);
    for (let layer = 0; layer <= nd; layer++) {
      // 面属于实心的那一格；那一格落在多算的一圈里就不出面（由相邻的块来出）。
      const below = layer > 0 && layer - 1 >= pad && layer - 1 < nd - pad;
      const above = layer < nd && layer >= pad && layer < nd - pad;
      let any = false;
      for (let j = 0; j < nv; j++) {
        const edgeRow = pad > 0 && (j < pad || j >= nv - pad);
        let index = j * sv + layer * sd;
        for (let i = 0; i < nu; i++, index += su) {
          const a = layer > 0 ? cells[index - sd] : 0, b = layer < nd ? cells[index] : 0;
          let m = 0;
          if (a !== 0 && b === 0) { if (below) m = a; } else if (a === 0 && b !== 0) { if (above) m = -b; }
          if (m !== 0 && pad > 0 && (edgeRow || i < pad || i >= nu - pad)) m = 0;
          mask[i + j * nu] = m;
          if (m !== 0) any = true;
        }
      }
      if (!any) continue;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu;) {
        const m = mask[i + j * nu];
        if (!m) { i++; continue; }
        let w = 1;
        while (i + w < nu && mask[i + w + j * nu] === m) w++;
        let h = 1;
        grow: while (j + h < nv) {
          for (let k = 0; k < w; k++) if (mask[i + k + (j + h) * nu] !== m) break grow;
          h++;
        }
        for (let y = 0; y < h; y++) for (let k = 0; k < w; k++) mask[i + k + (j + y) * nu] = 0;
        emit(d, u, v, layer, i, j, w, h, m);
        i += w;
      }
    }
  }
  function emit(d: number, u: number, v: number, layer: number, i: number, j: number, w: number, h: number, m: number): void {
    const entry = palette[Math.abs(m) - 1];
    const sign = m > 0 ? 1 : -1;
    const corner = (du: number, dv: number): number[] => {
      const c = [0, 0, 0], grow = [0, 0, 0];
      c[d] = layer; c[u] = i + du; c[v] = j + dv;
      grow[u] = du ? overlap : -overlap; grow[v] = dv ? overlap : -overlap;
      return [0, 1, 2].map(k => origin[k] + c[k] * unit + grow[k]);
    };
    // u × v = d，所以 (0,0)→(w,0)→(w,h)→(0,h) 绕 +d 逆时针；朝 -d 的面反过来。
    const quad = sign > 0 ? [corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)]
      : [corner(0, 0), corner(0, h), corner(w, h), corner(w, 0)];
    const normal = [0, 0, 0]; normal[d] = sign;
    const base = positions.length / 3;
    for (const q of quad) { positions.push(...q); normals.push(...normal); colors.push(...entry.color); }
    groups[entry.surface].push(base, base + 1, base + 2, base, base + 2, base + 3);
    quads++;
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors),
    groups: Object.fromEntries(VOXEL_SURFACE_ORDER.map(s => [s, new Uint32Array(groups[s])])) as Record<VoxelSurface, Uint32Array>, quads };
}
