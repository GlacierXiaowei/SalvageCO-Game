// 体素样张的网格规模：格子数、合并后的三角形和顶点、draw call。不开浏览器。
// 用法：node scripts/voxel-stats.ts
import { VOXEL_SAMPLES } from '../src/data/voxel-samples.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';

let tris = 0, draws = 0;
console.log(['model', 'voxel', 'grid', 'tris', 'verts', 'draw calls', 'ms'].join('	'));
for (const model of VOXEL_SAMPLES) {
  const t0 = performance.now();
  const grid = voxelizeModel(model);
  const mesh = meshVoxels(grid);
  const ms = performance.now() - t0;
  const groups = Object.values(mesh.groups).filter(g => g.length);
  const n = groups.reduce((sum, g) => sum + g.length, 0) / 3;
  // 每类表面一个子网格，一个子网格一次 draw call。
  tris += n; draws += groups.length;
  console.log([model.id, `${(model.unit * 100).toFixed(2)} cm`, grid.size.join('x'), n, mesh.positions.length / 3, groups.length, ms.toFixed(0)].join('	'));
}
console.log(['total', '', '', tris, '', draws, ''].join('	'));
