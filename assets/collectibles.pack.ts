import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { COLLECTIBLES, type ItemPart } from '../src/data/collectible-models.ts';
import { exhibitBench } from '../src/data/item-gallery.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { cubeLife, ITEM_MATS, ITEM_MESHES, LIFE_VARIANTS } from '../src/view/collectible-fx.ts';
import { assetGuid, guidText, PACKAGE_IDS } from './shared/asset-refs.ts';
import { voxelMeshAsset } from './voxels.pack.ts';

function coloredMesh(position:number[],color:number[],indices:number[]) {
  const b=createMeshBuilder({materialSlots:[{slotName:'light'}]});
  const vertices=b.appendVertices({position:new Float32Array(position),color:new Float32Array(color)});
  if(!vertices.ok)return vertices;
  const faces=b.appendIndices(new Uint32Array(indices));
  if(!faces.ok)return faces;
  const section=b.addSubmesh({indexOffset:0,indexCount:indices.length,materialSlot:0,topology:'triangle-list'});
  return section.ok?b.build():section;
}

// Unit voxel cube, centred. Each of the LIFE_VARIANTS meshes carries its own life cycle in the vertex colour
// (r = phase, g = period selector) so salvage_lab::collectible_fx can fade every particle on its own schedule.
function cube(variant:number) {
  const {phase,selector}=cubeLife(variant);
  const p:number[]=[],c:number[]=[],idx:number[]=[];
  for(let k=0;k<8;k++){p.push(k&1?.5:-.5,k&2?.5:-.5,k&4?.5:-.5);c.push(phase,selector,1,1);}
  for(const [a,b,d,e] of [[0,1,3,2],[4,6,7,5],[0,2,6,4],[1,5,7,3],[0,4,5,1],[2,3,7,6]])
    idx.push(a,b,d,a,d,e);
  return coloredMesh(p,c,idx);
}
export function bakeCollectiblePart({model,crystal,backFaceZ}:ItemPart){
  const mesh=meshVoxels(voxelizeModel(model));
  // Keep the broad viewing faces clear and retain denser color on the narrow stepped edges.
  if(crystal)for(let v=0;v<mesh.positions.length/3;v++){
    const nz=Math.abs(mesh.normals[v*3+2]);
    mesh.colors[v*4+3]=nz>.5?.52:1;
  }
  if(backFaceZ!==undefined){
    // The opaque seat supplies this face. Keep every exposed step of the cut crystal.
    mesh.groups.gloss=mesh.groups.gloss.filter(v=>mesh.normals[v*3+2]!==1||mesh.positions[v*3+2]!==backFaceZ);
  }
  return voxelMeshAsset(mesh);
}

export function collectibleAssetRefs() {
  const keys = [...COLLECTIBLES.flatMap(item => item.parts.map(({ model }) => model.id)), ...ITEM_MESHES];
  return {
    meshes: Object.fromEntries(keys.map(key => [key,
      { $asset: guidText(assetGuid(PACKAGE_IDS.collectibles, "mesh/" + key)) }])),
    materials: ITEM_MATS.map(key => ({ $asset: guidText(assetGuid(PACKAGE_IDS.materials, "material/" + key)) })),
  };
}

export default definePack({
  schemaVersion:'2.0.0', packageId:PACKAGE_IDS.collectibles, name:'Salvage / Collectibles',
  build(){
    const out:Record<string,MeshAsset>={};
    for(const part of [...COLLECTIBLES.flatMap(item=>item.parts),{model:exhibitBench().model,crystal:false}]){
      const result=bakeCollectiblePart(part);
      if(!result.ok)return result;
      out['mesh/'+part.model.id]=result.value;
    }
    for(let k=0;k<LIFE_VARIANTS;k++){
      const fxCube=cube(k);
      if(!fxCube.ok)return fxCube;
      out['mesh/fx-cube-'+k]=fxCube.value;
    }
    return ok(out);
  },
});
