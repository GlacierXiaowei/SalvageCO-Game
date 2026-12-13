import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { MeshAsset } from '@forgeax/engine/types';
import type { HullPiece } from '../data/freighter-model.ts';
import { BOARDING, BREACH_HOLD_X } from '../data/room-modules.ts';
import type { World, EntityHandle } from '@forgeax/engine/ecs';
import type { EngineContextServices } from '@forgeax/engine/plugin';
import type { AssetHandle } from '@forgeax/engine/types';
import { Instances, MeshFilter, MeshRenderer, ShadowParticipation, Visibility, VisibilityStateValue } from '@forgeax/engine/render';
import { Transform } from '@forgeax/engine/scene';
import type { Piece } from '../logic/freighter-layout.ts';
import type { V3 } from '../data/voxel-shapes.ts';

export function hullChunk({key,pos:[x,y],group}:Pick<HullPiece,'key'|'pos'|'group'>){
  if(!/^(b2-|freeboard-|weather-|house-)/.test(key))return;
  const entry=key.startsWith('weather-')?x<=BOARDING[0]&&BOARDING[0]<x+16&&y===BOARDING[1]:
    key.endsWith('-port')&&Math.abs(x-BOARDING[0])<=12;
  // Keep the intact replacement strips separate from the common hull.
  const layer=key.startsWith('b2-intact-')?'intact':key.split('-')[0];
  const side=layer==='b2'&&key.endsWith('-port')&&x<BREACH_HOLD_X[0]+4.75&&x+4>BREACH_HOLD_X[0]-4.75?'torn':'common';
  return ['batch',group,layer,y,Math.floor(x/16),side,entry?'entry':'stream'].join('-');
}

type Placement={mesh:MeshAsset;pos:V3;yaw:number;size?:V3};

// Cooked meshes can omit the separate attribute arrays. These are the two
// layouts emitted by voxelMeshAsset (with color) and mesh/box (without).
export function staticMesh(rows:Placement[]):MeshAsset{
  const plate=!!rows[0].size;
  const stride=plate?12:16;
  const count=rows.reduce((sum,r)=>sum+r.mesh.vertices.length/stride,0);
  const position=new Float32Array(count*3),normal=new Float32Array(count*3);
  const uv=new Float32Array(count*2),color=new Float32Array(plate?0:count*4);
  const indices=new Uint32Array(rows.reduce((sum,r)=>sum+r.mesh.indices!.length,0));
  let base=0,offset=0;
  for(const {mesh,pos,yaw,size} of rows){
    const c=Math.cos(yaw),s=Math.sin(yaw),v=mesh.vertices;
    const [sx,sy,sz]=size??[1,1,1];
    for(let i=0,j=base;i<v.length;i+=stride,j++){
      const x=v[i]*sx,z=v[i+2]*sz;
      position[j*3]=pos[0]+x*c+z*s;
      position[j*3+1]=pos[1]+v[i+1]*sy;
      position[j*3+2]=pos[2]+z*c-x*s;
      normal[j*3]=v[i+3]*c+v[i+5]*s;
      normal[j*3+1]=v[i+4];
      normal[j*3+2]=v[i+5]*c-v[i+3]*s;
      uv[j*2]=v[i+6];uv[j*2+1]=v[i+7];
      if(!plate)for(let k=0;k<4;k++)color[j*4+k]=v[i+12+k];
    }
    for(const index of mesh.indices!)indices[offset++]=base+index;
    base+=v.length/stride;
  }
  const builder=createMeshBuilder({materialSlots:rows[0].mesh.materialSlots});
  builder.appendVertices(plate?{position,normal,uv}:{position,normal,uv,color}).unwrap();
  builder.appendIndices(indices).unwrap();
  return builder.build().unwrap();
}

export function bakeHullChunks(out:Record<string,MeshAsset>,hull:Pick<HullPiece,'key'|'group'|'pos'>[]){
  const groups=new Map<string,Placement[]>();
  for(const h of hull){
    const id=hullChunk(h);
    if(!id)continue;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push({mesh:out['mesh/'+h.key],pos:h.pos,yaw:0});
  }
  for(const [id,rows] of groups)out['mesh/'+id]=staticMesh(rows);
}

type Mesh=AssetHandle<'mesh'>;
type Material=AssetHandle<'material'>;
type Row={mesh:Mesh;pos:V3;yaw:number;size?:V3};
type Bucket={
  key:string;kind:'cooked'|'static'|'instances';outside:boolean;cast:boolean;
  materials:Material[];rows:Set<Row>;entity?:EntityHandle;
};

export function instanceTransforms(rows:Set<Row>){
  const transforms=new Float32Array(rows.size*16);
  let i=0;
  for(const {pos,yaw} of rows){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    transforms.set([c,0,-s,0,0,1,0,0,s,0,c,0,...pos,1],i);
    i+=16;
  }
  return transforms;
}

export function freighterBatches(world:World,assets:NonNullable<EngineContextServices['assets']>){
  const buckets=new Map<string,Bucket>(),dirty=new Set<Bucket>();
  const exterior=new Set<EntityHandle>();
  let hidden=false;
  const visibility=()=>({component:Visibility,data:{state:hidden?VisibilityStateValue.hidden:VisibilityStateValue.visible}});
  function add(kind:Bucket['kind'],id:string,outside:boolean,cast:boolean,materials:Material[],row:Row){
    const key=[kind,id,outside,cast,...materials].join(':');
    let bucket=buckets.get(key);
    if(!bucket){
      bucket={key,kind,outside,cast,materials,rows:new Set()};
      buckets.set(key,bucket);
    }
    bucket.rows.add(row);
    if(kind!=='cooked'||bucket.rows.size===1)dirty.add(bucket);
    return ()=>{
      bucket.rows.delete(row);
      if(kind!=='cooked'||!bucket.rows.size)dirty.add(bucket);
    };
  }
  function flush(){
    for(const b of dirty){
      const {rows,kind,materials,cast,outside,entity}=b;
      if(entity!==undefined){
        if(rows.size&&kind==='instances'){
          world.set(entity,Instances,{transforms:instanceTransforms(rows)}).unwrap();
          continue;
        }
        exterior.delete(entity);
        world.despawn(entity).unwrap();
      }
      if(!rows.size){buckets.delete(b.key);continue;}
      let mesh=rows.values().next().value!.mesh;
      if(kind==='static'){
        const sources=new Map<Mesh,MeshAsset>();
        mesh=assets.create(staticMesh(Array.from(rows,row=>{
          if(!sources.has(row.mesh))sources.set(row.mesh,assets.read(row.mesh).unwrap());
          return {...row,mesh:sources.get(row.mesh)!};
        }))).unwrap();
      }
      b.entity=world.spawn({component:Transform,data:{pos:[0,0,0]}},
        {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{materials}},
        {component:ShadowParticipation,data:{cast,receive:true}},
        ...(outside?[visibility()]:[]),
        ...(kind==='instances'?[{component:Instances,data:{transforms:instanceTransforms(rows)}}]:[])).unwrap();
      if(kind==='static')assets.release(mesh).unwrap();
      if(outside)exterior.add(b.entity);
    }
    dirty.clear();
  }
  function hide(next:boolean){
    if(next===hidden)return;
    hidden=next;
    for(const entity of exterior)world.set(entity,Visibility,visibility().data).unwrap();
  }
  return {add,flush,hide,visibility,exterior};
}

export function staticKind(p:Piece){
  if(p.opened!==undefined||p.exhibit||p.meshQuat||p.key==='submarine'||p.key.startsWith('l0-v6-'))return;
  if(/^(watertight-frame-|beam-(doorway|sill)-|l0-door-frame-|ceiling-lamp-|stair-uv-lamp|reef-|keel-weed-|ship-reducer|l0-(strapped-crate|stern-bitts|hatch-bearers|hatch-mark-))/.test(p.key))return 'instances';
  if(p.outside&&!p.key.startsWith('seabed-'))return 'static';
}

export function section([x,y]:V3){
  return Math.floor(x/16)+'/'+Math.floor((y+.25)/4);
}
