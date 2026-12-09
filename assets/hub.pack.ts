import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { HUB_CHUNKS, hubPart, seaModel } from '../src/data/hub-model.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';

export default definePack({schemaVersion:'2.0.0',packageId:PACKAGE_IDS.hub,name:'Salvage / Survey vessel',
  build(){
    const out:Record<string,MeshAsset>={};
    for(const model of [...HUB_CHUNKS.map((_,i)=>hubPart(i).model),seaModel()]){
      const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
      if(!mesh.ok)return mesh;
      out['mesh/chunk/'+model.id]=mesh.value;
    }
    return ok(out);
  },
});
