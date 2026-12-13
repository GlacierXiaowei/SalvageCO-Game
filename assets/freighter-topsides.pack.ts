import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { freighterModels } from './room-lab.pack.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { type HullPiece, subDetail } from '../src/data/freighter-model.ts';
import { bakeHullChunks } from '../src/view/freighter-batches.ts';
import { transformL0CargoMesh } from '../src/data/l0-cargo.ts';
import { VOXEL_SURFACE_ORDER } from '../src/data/palette.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { voxelMeshAsset, SEAM_OVERLAP } from './voxels.pack.ts';

export default definePack({schemaVersion:'2.0.0',packageId:PACKAGE_IDS.topsides,build(){
  const out:Record<string,MeshAsset>={};
  const hull:Pick<HullPiece,'key'|'group'|'pos'>[]=[];
  for(const [key,model] of freighterModels('topsides',hull)){
    const mesh=meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP);
    if(key==='submarine'){
      const detail=subDetail(),trim=meshVoxels(voxelizeModel(detail),detail.unit*SEAM_OVERLAP);
      const first=mesh.positions.length/3;
      for(const attr of ['positions','normals','colors'] as const){
        const a=mesh[attr],b=trim[attr],both=new Float32Array(a.length+b.length);
        both.set(a);both.set(b,a.length);mesh[attr]=both;
      }
      for(const slot of VOXEL_SURFACE_ORDER){
        const a=mesh.groups[slot],b=trim.groups[slot],both=new Uint32Array(a.length+b.length);
        both.set(a);both.set(b.map(i=>i+first),a.length);mesh.groups[slot]=both;
      }
      mesh.quads+=trim.quads;
    }
    const asset=voxelMeshAsset(transformL0CargoMesh(key,mesh),true);
    if(!asset.ok)return asset;
    out['mesh/'+key]=asset.value;
  }
  bakeHullChunks(out,hull);
  return ok(out);
}});
