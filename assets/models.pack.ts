import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { GAME_MESHES } from '../src/data/game-models.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';

// 游戏里的小模型（容器、打捞物、鮟鱇、手和工具、叉子、小船）：清单在 src/data/game-models.ts 的 GAME_MESHES。
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.models, name: 'Salvage / Game models',
  build() {
    const out: Record<string, MeshAsset> = {};
    for (const [key, model] of Object.entries(GAME_MESHES)) {
      const mesh = voxelMeshAsset(meshVoxels(voxelizeModel(model), model.unit * SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out[key] = mesh.value;
    }
    return ok(out);
  },
});
