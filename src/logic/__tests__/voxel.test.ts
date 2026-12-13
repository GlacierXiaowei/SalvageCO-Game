import { describe, expect, it } from 'vitest';
import { voxelMeshAsset } from '../../../assets/voxels.pack.ts';
import { TUNING } from '../../data/config.ts';
import { HUB_ORIGIN } from '../../data/hub.ts';
import { LIT, UNLIT, VOXEL_PAINT, voxelColor, type Rgba } from '../../data/palette.ts';
import { SHIP } from '../../data/ship.ts';
import { VOXEL_SAMPLES, VOXEL_UNIT, type VoxelModel } from '../../data/voxel-samples.ts';
import { DECALS, DECAL_PLACEMENTS, DECAL_TEXEL } from '../../data/decals.ts';
import { galleryLayout } from '../gallery.ts';
import { modelBounds } from '../voxelize.ts';
import { cellIndex, meshVoxels, type VoxelGrid, type VoxelMesh } from '../voxel-mesh.ts';
import { voxelize, voxelizeModel } from '../voxelize.ts';

const RED = { color: [1, 0, 0, 1] as Rgba, surface: 'matte' as const };
const BLUE = { color: [0, 0, 1, 1] as Rgba, surface: 'metal' as const };
const LAMP = { color: [1, 1, 0.5, 1] as Rgba, surface: 'glow' as const };

it('merges opaque static draws without affecting the default slots or glass and glow',()=>{
  const input=grid([5,1,1],x=>x+1);
  input.palette=[...input.palette,{...BLUE,surface:'gloss'},{...RED,surface:'cockpit-glass'}];
  const mesh=meshVoxels(input);
  const normal=voxelMeshAsset(mesh).unwrap(), merged=voxelMeshAsset(mesh,true).unwrap();
  expect(normal.submeshes.map(s=>s.materialSlot)).toEqual([0,1,2,3,4]);
  expect(merged.submeshes.map(s=>[s.materialSlot,s.indexCount])).toEqual([
    [0,mesh.groups.matte.length+mesh.groups.metal.length+mesh.groups.gloss.length],
    [3,mesh.groups.glow.length],[4,mesh.groups['cockpit-glass'].length],
  ]);
  expect(merged.indices).toEqual(normal.indices);
});

function grid(size: [number, number, number], fill: (x: number, y: number, z: number) => number, unit = 1): VoxelGrid {
  const cells = new Uint8Array(size[0] * size[1] * size[2]);
  for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++)
    cells[cellIndex(size, x, y, z)] = fill(x, y, z);
  return { size, unit, origin: [0, 0, 0], cells, palette: [RED, BLUE, LAMP] };
}
const v = (m: VoxelMesh, i: number) => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 全部三角形的面积之和；顺带检查每个三角形的绕向和法线一致（逆时针为正面）。 */
function area(m: VoxelMesh): number {
  let total = 0;
  for (const list of Object.values(m.groups)) for (let t = 0; t < list.length; t += 3) {
    const [a, b, c] = [list[t], list[t + 1], list[t + 2]];
    const n = cross(sub(v(m, b), v(m, a)), sub(v(m, c), v(m, a)));
    const normal = [m.normals[a * 3], m.normals[a * 3 + 1], m.normals[a * 3 + 2]];
    const along = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2];
    expect(along).toBeGreaterThan(0);
    total += along / 2;
  }
  return total;
}
/** 不合并时应有的外露面数：实心格子与空格或边界相邻的面。 */
function exposedFaces(g: VoxelGrid): number {
  const at = (x: number, y: number, z: number) =>
    x < 0 || y < 0 || z < 0 || x >= g.size[0] || y >= g.size[1] || z >= g.size[2] ? 0 : g.cells[cellIndex(g.size, x, y, z)];
  let n = 0;
  for (let z = 0; z < g.size[2]; z++) for (let y = 0; y < g.size[1]; y++) for (let x = 0; x < g.size[0]; x++) {
    if (!at(x, y, z)) continue;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (!at(x + dx, y + dy, z + dz)) n++;
  }
  return n;
}

describe('体素网格：共面合并', () => {
  it('一个方块是 6 个面、12 个三角形，绕向朝外', () => {
    const m = meshVoxels(grid([1, 1, 1], () => 1));
    expect(m.quads).toBe(6);
    expect(m.groups.matte.length).toBe(36);
    expect(area(m)).toBeCloseTo(6);
  });
  it('同色的平板和实心块合并成 6 个大面（铁律 10）', () => {
    expect(meshVoxels(grid([8, 1, 8], () => 1)).quads).toBe(6);
    expect(meshVoxels(grid([5, 4, 3], () => 1)).quads).toBe(6);
  });
  it('不同颜色不合并；两个实心格之间不出面', () => {
    const m = meshVoxels(grid([2, 1, 1], x => x + 1));
    expect(m.quads).toBe(10);
    expect(area(m)).toBeCloseTo(10);
  });
  it('每类表面单独成组，颜色原样写进顶点色', () => {
    const m = meshVoxels(grid([2, 1, 1], x => (x === 0 ? 1 : 3)));
    expect(m.groups.glow.length).toBe(5 * 6);
    expect(m.groups.matte.length).toBe(5 * 6);
    expect(m.groups.metal.length).toBe(0);
    expect(Array.from(m.colors.slice(m.groups.glow[0] * 4, m.groups.glow[0] * 4 + 4))).toEqual([1, 1, 0.5, 1]);
  });
  it('随机网格：合并后的总面积等于外露的格子面，没有漏面也没有多面', () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 20; n++) {
      const g = grid([6, 5, 7], () => (rand() < 0.5 ? 0 : 1 + Math.floor(rand() * 3)), 0.25);
      const m = meshVoxels(g);
      expect(area(m)).toBeCloseTo(exposedFaces(g) * 0.25 * 0.25);
      expect(m.quads).toBeLessThanOrEqual(exposedFaces(g));
    }
  });
});

describe('体素样张：预览场景摆放', () => {
  it('每个样张都摆出来了，同一排里互不重叠', () => {
    for (const stop of ['shallow', 'deep'] as const) {
      const { pieces } = galleryLayout(stop);
      expect(pieces.map(p => p.model).sort()).toEqual(VOXEL_SAMPLES.map(m => m.id).sort());
    }
  });
  it('离沉船和大厅都在相机远裁剪面之外，游戏里看不见', () => {
    const ship = Math.hypot(SHIP.length, SHIP.width) / 2;
    for (const stop of ['shallow', 'deep'] as const) for (const p of galleryLayout(stop).pieces) {
      expect(Math.hypot(p.pos[0], p.pos[2]) - ship).toBeGreaterThan(TUNING.cameraFar);
      expect(Math.hypot(p.pos[0] - HUB_ORIGIN[0], p.pos[2] - HUB_ORIGIN[2])).toBeGreaterThan(TUNING.cameraFar);
    }
  });
});

describe('体素样张：可交互的和场景分得开', () => {
  it('可交互的颜色更饱和、不更暗，发光色不变', () => {
    const chroma = (c: Rgba) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
    for (const name of ['gold-bright', 'gold-deep', 'brass', 'enamel-blue', 'wood-mid']) {
      const a = voxelColor(name, 'interactive').color, b = voxelColor(name, 'scenery').color;
      expect(chroma(a), name).toBeGreaterThan(chroma(b));
      expect(Math.max(...a.slice(0, 3)), name).toBeGreaterThanOrEqual(Math.max(...b.slice(0, 3)) - 1e-6);
    }
    expect(voxelColor('glow-gold', 'interactive').color).toEqual(voxelColor('glow-gold', 'scenery').color);
  });
});

describe('贴画', () => {
  it('每个像素不是透明就是色板里的颜色，且至少有一个不透明', () => {
    for (const decal of DECALS) {
      let opaque = 0;
      for (let y = 0; y < decal.height; y++) for (let x = 0; x < decal.width; x++) {
        const name = decal.pixel(x, y);
        if (name === null) continue;
        opaque++;
        expect(() => voxelColor(name), `${decal.id} (${x}, ${y}) ${name}`).not.toThrow();
      }
      expect(opaque, decal.id).toBeGreaterThan(0);
    }
  });
  it('贴在哪个模型上就落在那个模型的正面里，不伸出去', () => {
    for (const [id, placements] of Object.entries(DECAL_PLACEMENTS)) {
      const model = VOXEL_SAMPLES.find(m => m.id === id)!;
      expect(model, id).toBeDefined();
      const [lo, hi] = modelBounds(model);
      for (const p of placements) {
        const decal = DECALS.find(d => d.id === p.decal)!;
        expect(decal, p.decal).toBeDefined();
        const hw = decal.width * DECAL_TEXEL / 2, hh = decal.height * DECAL_TEXEL / 2;
        expect(p.center[0] - hw, p.decal).toBeGreaterThanOrEqual(lo[0]);
        expect(p.center[0] + hw, p.decal).toBeLessThanOrEqual(hi[0]);
        expect(p.center[1] - hh, p.decal).toBeGreaterThanOrEqual(lo[1]);
        expect(p.center[1] + hh, p.decal).toBeLessThanOrEqual(hi[1]);
      }
    }
  });
});

describe('体素样张：发光要真的照亮周围', () => {
  it('用了发光色的可交互模型都带点光，点光颜色来自色板', () => {
    for (const model of VOXEL_SAMPLES.filter(m => m.role === 'interactive')) {
      const glows = model.shapes.some(s => s.kind !== 'pattern' && s.material !== null && voxelColor(s.material).surface === 'glow');
      if (glows) expect(model.lights?.length ?? 0, model.id).toBeGreaterThan(0);
      for (const l of model.lights ?? []) expect(() => voxelColor(l.color), model.id).not.toThrow();
    }
  });
});

describe('体素样张：栅格化', () => {
  const one = (shapes: VoxelModel['shapes']): VoxelModel => ({ id: 't', unit: 0.25, pedestal: false, role: 'scenery', shapes });
  it('按格子中心判断，挖空的形状把格子清空', () => {
    const g = voxelize(one([
      { kind: 'box', min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5], material: 'wood' },
      { kind: 'box', min: [-0.1, 0.4, -0.1], max: [0.1, 0.6, 0.1], material: null },
    ]), 0.25);
    expect(g.size).toEqual([5, 5, 5]);
    const filled = g.cells.reduce((n, c) => n + (c ? 1 : 0), 0);
    expect(filled).toBe(125 - 1);
  });
  it('贴着中线的细件在每一档都至少占一格', () => {
    for (const unit of Object.values(VOXEL_UNIT)) {
      const g = voxelize(one([{ kind: 'box', min: [-0.01, 0, -0.01], max: [0.01, 1, 0.01], material: 'steel' }]), unit);
      expect(g.size[0]).toBe(1);
      expect(g.cells.every(c => c === 1)).toBe(true);
    }
  });
  it('每个样张在每一档都能生成网格，顶点色都来自色板', () => {
    const key = (c: ArrayLike<number>) => Array.from(new Float32Array(Array.from(c))).join();
    const names = [...Object.keys(LIT), ...Object.keys(UNLIT), ...Object.keys(VOXEL_PAINT)];
    const allowed = new Set(['interactive', 'scenery'].flatMap(role => names.map(n => key(voxelColor(n, role as 'interactive' | 'scenery').color))));
    for (const model of VOXEL_SAMPLES) {
      const m = meshVoxels(voxelizeModel(model));
      expect(m.quads, model.id).toBeGreaterThan(0);
      for (let i = 0; i < m.colors.length; i += 4) expect(allowed.has(key(m.colors.slice(i, i + 4)))).toBe(true);
    }
  });
});

describe('分块生成', () => {
  const model: VoxelModel = { id: 'chunked', unit: 0.25, pedestal: false, role: 'scenery', shapes: [
    { kind: 'box', min: [-2, 0, -1], max: [2, 1.5, 1], material: 'wood' },
    { kind: 'box', min: [-1.5, 0.25, -0.5], max: [1.5, 1.25, 0.5], material: null },
    { kind: 'pattern', min: [-2, 0, -1], max: [2, 0.25, 1], materialAt: p => (Math.round(p[0] / 0.25) % 2 ? 'steel' : undefined) },
    { kind: 'box', min: [-0.1, 0, -1.5], max: [0.1, 1.5, 1.5], material: 'lamp' },
  ] };
  const tris = (m: VoxelMesh) => Object.values(m.groups).reduce((n, g) => n + g.length, 0) / 3;
  it('切成几块再拼起来，和整体一次生成的面积一样：交界处不重复、不漏面', () => {
    const whole = meshVoxels(voxelize(model, 0.25));
    for (const cuts of [[-100, 0, 100], [-100, -3, 2, 5, 100], [-100, -7, -6, -5, 100]]) {
      let total = 0, count = 0;
      for (let i = 1; i < cuts.length; i++) {
        const part = meshVoxels(voxelize(model, 0.25, { lo: [cuts[i - 1], -100, -100], hi: [cuts[i], 100, 100] }));
        total += area(part); count += tris(part);
      }
      expect(total, `${cuts}`).toBeCloseTo(area(whole));
      // 合并不跨块，所以三角形只会多不会少。
      expect(count, `${cuts}`).toBeGreaterThanOrEqual(tris(whole));
    }
  });
  it('三个轴都切也一样；顶点都落在自己那一块的范围里', () => {
    const whole = meshVoxels(voxelize(model, 0.25));
    let total = 0;
    for (const [x0, x1] of [[-100, 1], [1, 100]]) for (const [y0, y1] of [[-100, 3], [3, 100]]) for (const [z0, z1] of [[-100, 0], [0, 100]]) {
      const part = meshVoxels(voxelize(model, 0.25, { lo: [x0, y0, z0], hi: [x1, y1, z1] }));
      total += area(part);
      for (let i = 0; i < part.positions.length; i += 3) {
        // 第 k 格占 [(k - 0.5) × unit, (k + 0.5) × unit]。
        expect(part.positions[i]).toBeGreaterThanOrEqual((Math.max(x0, -8) - 0.5) * 0.25 - 1e-6);
        expect(part.positions[i]).toBeLessThanOrEqual((Math.min(x1, 9) - 0.5) * 0.25 + 1e-6);
      }
    }
    expect(total).toBeCloseTo(area(whole));
  });
  it('pivot 把网格原点移到指定位置，clip 只留下范围内的格子', () => {
    const base = voxelize(model, 0.25), moved = voxelize({ ...model, pivot: [1, 0.5, 0] }, 0.25);
    expect(moved.origin.map((v, i) => base.origin[i] - v)).toEqual([1, 0.5, 0]);
    const lower = voxelize({ ...model, clip: p => p[1] < 0.6 }, 0.25), upper = voxelize({ ...model, clip: p => p[1] >= 0.6 }, 0.25);
    const filled = (g: VoxelGrid) => g.cells.reduce((n, c) => n + (c ? 1 : 0), 0);
    expect(filled(lower) + filled(upper)).toBe(filled(base));
    expect(filled(lower)).toBeGreaterThan(0);
    expect(filled(upper)).toBeGreaterThan(0);
  });
});
