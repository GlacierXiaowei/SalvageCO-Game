// 沉船分块生成的实测：每块的格子数、三角数、顶点数、子网格数、生成时间，以及整船合计和内存峰值。不开浏览器。
// 用法：node scripts/ship-stats.ts [--flat]   （--flat：板缝不凹进，只画深色线，用来对比三角数）
// 对照 docs/performance.md：场景三角数 < 50 万，draw call < 300 / 帧，网页进程内存 < 1.5 G，首次加载 < 15 秒。
import { SHIP_CHUNKS, SHIP_DETAIL, shipModel } from '../src/data/ship-model.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelize } from '../src/logic/voxelize.ts';

const flat = process.argv.includes('--flat');
const detail = flat ? { ...SHIP_DETAIL, hullGroove: false, wallGroove: false } : SHIP_DETAIL;
const model = shipModel(detail);
const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
let tris = 0, verts = 0, draws = 0, cells = 0, maxCells = 0, bytes = 0, peak = 0, slowest = 0, fillMs = 0, meshMs = 0;
const start = performance.now();
console.log(['chunk', 'grid', 'cells', 'tris', 'verts', 'submeshes', 'ms'].join('\t'));
for (const chunk of SHIP_CHUNKS) {
  const t0 = performance.now();
  const grid = voxelize(model, model.unit, chunk);
  const t1 = performance.now();
  const mesh = meshVoxels(grid);
  const t2 = performance.now();
  fillMs += t1 - t0; meshMs += t2 - t1;
  const ms = t2 - t0;
  const groups = Object.values(mesh.groups).filter(g => g.length);
  const n = groups.reduce((sum, g) => sum + g.length, 0) / 3;
  tris += n; verts += mesh.positions.length / 3; draws += groups.length;
  cells += grid.cells.length; maxCells = Math.max(maxCells, grid.cells.length);
  // 交给引擎的数据：位置、法线、顶点色（float32）和 32 位下标。
  bytes += mesh.positions.byteLength + mesh.normals.byteLength + mesh.colors.byteLength + n * 3 * 4;
  slowest = Math.max(slowest, ms);
  peak = Math.max(peak, process.memoryUsage().rss);
  console.log([chunk.id, grid.size.join('x'), grid.cells.length, n, mesh.positions.length / 3, groups.length, ms.toFixed(0)].join('\t'));
}
const total = performance.now() - start;
console.log('');
console.log(`mode\t${flat ? 'flat seams' : 'grooved seams'}`);
console.log(`chunks\t${SHIP_CHUNKS.length}`);
console.log(`cells\t${cells} total, ${maxCells} in the largest chunk (${mb(maxCells)} MB while it is being built)`);
console.log(`tris\t${tris}`);
console.log(`verts\t${verts}`);
console.log(`submeshes\t${draws}`);
console.log(`mesh data\t${mb(bytes)} MB`);
console.log(`time\t${total.toFixed(0)} ms total (rasterize ${fillMs.toFixed(0)}, mesh ${meshMs.toFixed(0)}), slowest chunk ${slowest.toFixed(0)} ms`);
console.log(`peak rss\t${mb(peak)} MB (node process, includes the runtime)`);
