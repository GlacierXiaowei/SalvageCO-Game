import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { LAB_ROOMS, buildRoom, labReducer } from '../src/data/room-models.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';

export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.roomLab, name: 'Salvage / S4 room lab',
  build() {
    const out: Record<string,MeshAsset> = {};
    for(const {model} of [...LAB_ROOMS.map(r=>buildRoom(r.id,r.doors)),labReducer()]) {
      const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out[`mesh/${model.id.toLowerCase()}`]=mesh.value;
    }
    return ok(out);
  },
});
