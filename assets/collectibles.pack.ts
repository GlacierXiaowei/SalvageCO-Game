import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { COLLECTIBLES } from '../src/data/collectible-models.ts';
import { exhibitBench } from '../src/data/item-gallery.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { BEAMS, RAINBOW } from '../src/view/collectible-fx.ts';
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

// Vertex alpha fades the continuous taper to zero; the material adds it over the water.
function tail(rgb:readonly number[],alpha:number) {
  const p:number[]=[],c:number[]=[],idx:number[]=[];
  for(let j=0;j<=8;j++)for(let i=0;i<12;i++){
    const t=j/8, a=Math.PI*2*i/12, radius=(1-t)**1.45;
    p.push(Math.cos(a)*radius,t,Math.sin(a)*radius);
    c.push(...rgb,alpha*(1-t)**1.8);
    if(j<8){const k=j*12+i,n=j*12+(i+1)%12;idx.push(k,k+12,n,n,k+12,n+12);}
  }
  return coloredMesh(p,c,idx);
}
function glints(colors:readonly (readonly number[])[],ring:boolean) {
  const p:number[]=[],c:number[]=[],idx:number[]=[];
  for(let i=0;i<colors.length;i++){
    const a=i*2.39996, r=ring?.16+.024*Math.sin(3*a):0;
    const x=r*Math.cos(a),y=ring?.15+.092*Math.sin(a*1.8):0,z=r*Math.sin(a);
    const b=p.length/3, w=ring?.0065:.005;
    p.push(x,y+2*w,z,x+w,y,z,x,y,z+w,x-w,y,z,x,y,z-w,x,y-2*w,z);
    for(let k=0;k<6;k++)c.push(...colors[i],.88);
    for(let k=0;k<4;k++)idx.push(b,b+1+k,b+1+(k+1)%4,b+5,b+1+(k+1)%4,b+1+k);
  }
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
    for(const [grade,fx] of Object.entries(BEAMS)){
      const beam=tail(fx.rgb,fx.alpha), mote=glints([fx.rgb],false);
      if(!beam.ok)return beam;
      if(!mote.ok)return mote;
      out['mesh/tail-'+grade]=beam.value;
      out['mesh/mote-'+grade]=mote.value;
    }
    const rainbow=glints([...RAINBOW,...RAINBOW,...RAINBOW],true);
    if(!rainbow.ok)return rainbow;
    out['mesh/antique-glints']=rainbow.value;
    return ok(out);
  },
});
