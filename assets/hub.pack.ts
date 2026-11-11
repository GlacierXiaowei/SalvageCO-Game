import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { HUB_CHUNKS, hubModel } from '../src/data/hub-model.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelize } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';

// 作业平台（打捞母船的作业舱）的画面网格：分块生成，顶点是大厅局部坐标，实体放在 HUB_ORIGIN。
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.hub, name: 'Salvage / Hub',
  build() {
    const model = hubModel();
    const out: Record<string, MeshAsset> = {};
    for (const chunk of HUB_CHUNKS) {
      const mesh = voxelMeshAsset(meshVoxels(voxelize(model, model.unit, chunk), model.unit * SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out[`mesh/chunk/${chunk.id}`] = mesh.value;
    }
    return ok(out);
  },
});
