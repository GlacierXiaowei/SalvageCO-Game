import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { COLLECTIBLES } from '../src/data/collectible-models.ts';
import { exhibitBench } from '../src/data/item-gallery.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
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

// Unit FX meshes (scaled per instance). All colour and alpha come from salvage_lab::collectible_fx.
const WHITE=[1,1,1,1];
// Open tapered shell: radius 1 at y=0 narrowing to 0 at y=1.
function tail() {
  const p:number[]=[],c:number[]=[],idx:number[]=[];
  const rings=16, sides=16;
  for(let j=0;j<=rings;j++)for(let i=0;i<sides;i++){
    const t=j/rings, a=Math.PI*2*i/sides, radius=(1-t)**1.45;
    p.push(Math.cos(a)*radius,t,Math.sin(a)*radius);
    c.push(...WHITE);
    if(j<rings){const k=j*sides+i,n=j*sides+(i+1)%sides;idx.push(k,k+sides,n,n,k+sides,n+sides);}
  }
  return coloredMesh(p,c,idx);
}
// Unit-radius UV sphere (smooth radial falloff is done in the shader).
function sphere() {
  const p:number[]=[],c:number[]=[],idx:number[]=[];
  const rows=14, cols=20;
  for(let j=0;j<=rows;j++)for(let i=0;i<cols;i++){
    const v=Math.PI*j/rows, a=Math.PI*2*i/cols;
    p.push(Math.sin(v)*Math.cos(a),Math.cos(v),Math.sin(v)*Math.sin(a));
    c.push(...WHITE);
    if(j<rows){const k=j*cols+i,n=j*cols+(i+1)%cols;idx.push(k,k+cols,n,n,k+cols,n+cols);}
  }
  return coloredMesh(p,c,idx);
}
// Unit voxel cube, centred.
function cube() {
  const p:number[]=[],c:number[]=[],idx:number[]=[];
  for(let k=0;k<8;k++){p.push(k&1?.5:-.5,k&2?.5:-.5,k&4?.5:-.5);c.push(...WHITE);}
  for(const [a,b,d,e] of [[0,1,3,2],[4,6,7,5],[0,2,6,4],[1,5,7,3],[0,4,5,1],[2,3,7,6]])
    idx.push(a,b,d,a,d,e);
  return coloredMesh(p,c,idx);
}
export default definePack({
  schemaVersion:'2.0.0', packageId:PACKAGE_IDS.collectibles, name:'Salvage / Collectibles',
  build(){
    const out:Record<string,MeshAsset>={};
    for(const {model,crystal} of [...COLLECTIBLES.flatMap(item=>item.parts),{model:exhibitBench().model,crystal:false}]){
      const mesh=meshVoxels(voxelizeModel(model));
      // Keep the broad viewing faces clear and retain denser color on the narrow stepped edges.
      if(crystal)for(let v=0;v<mesh.positions.length/3;v++){
        const nz=Math.abs(mesh.normals[v*3+2]);
        mesh.colors[v*4+3]=nz>.5?.52:1;
      }
      const result=voxelMeshAsset(mesh);
      if(!result.ok)return result;
      out['mesh/'+model.id]=result.value;
    }
    for(const [key,build] of [['fx-tail',tail],['fx-sphere',sphere],['fx-cube',cube]] as const){
      const mesh=build();
      if(!mesh.ok)return mesh;
      out['mesh/'+key]=mesh.value;
    }
    return ok(out);
  },
});
