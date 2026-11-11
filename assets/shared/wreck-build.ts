import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { SHIP_CHUNKS, shipModel, wreckPackKey, type ShipBand, type ShipHalf } from '../../src/data/ship-model.ts';
import { meshVoxels } from '../../src/logic/voxel-mesh.ts';
import { voxelize } from '../../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from '../voxels.pack.ts';

/**
 * 沉船的画面网格：按 SHIP_CHUNKS 一块一块栅格化、共面合并，每块一个网格 mesh/chunk/<块名>，顶点已经是世界坐标。
 * 碰撞不用这些网格，用 ship.ts 的盒子。
 * 整船约 4 亿格，全部生成要 7 秒左右，机器忙的时候到过 21 秒（node scripts/ship-stats.ts），而引擎给一个 Pack 的构建时间上限是 15 秒：
 * 按三层、每层再分船头和船尾两半，拆成六个 Pack（assets/wreck-<层>-<bow|stern>.pack.ts），每个 1.2–3.5 秒，留足余量。
 */
export function wreckPack(band: ShipBand, half: ShipHalf) {
  return definePack({
    schemaVersion: '2.0.0', packageId: PACKAGE_IDS[wreckPackKey({ band, half })], name: `Salvage / Wreck (${band}, ${half})`,
    build() {
      const model = shipModel();
      const out: Record<string, MeshAsset> = {};
      for (const chunk of SHIP_CHUNKS.filter(c => c.band === band && c.half === half)) {
        const mesh = voxelMeshAsset(meshVoxels(voxelize(model, model.unit, chunk), model.unit * SEAM_OVERLAP));
        if (!mesh.ok) return mesh;
        out[`mesh/chunk/${chunk.id}`] = mesh.value;
      }
      return ok(out);
    },
  });
}
