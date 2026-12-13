import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { LAB_ROOMS, STAIR_UV_LAMP, RoomParts, buildCeilingUvLamp, buildRoom, buildStairUvLamp, labReducer, watertightFrame } from '../src/data/room-models.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';
import { intactPortModels, hullPieces, type HullGroup, type HullPiece } from '../src/data/freighter-model.ts';
import { l0DeckModels } from '../src/data/l0-deck-assets.ts';
import { transformL0CargoMesh } from '../src/data/l0-cargo.ts';
import { bakeHullChunks } from '../src/view/freighter-batches.ts';
import { ROOM_GROUPS, roomSpecs, shipSpecs, makePart, partKey, type placedSpecs } from '../src/data/freighter-parts.ts';
import type { V3, VoxelModel } from '../src/data/voxel-shapes.ts';
import { fittedFrame } from '../src/data/room-kit.ts';
import { BREACH_HOLD_X, SOCKET_SIZES, ROOM_MODULES, type RoomModuleId, type Side } from '../src/data/room-modules.ts';

export const INSPECTION_SECTIONS = [
  {key:'inspection-west',id:'CON-01',x:-8.5,size:[8,2.8125,3.25],open:['stern']},
  {key:'inspection-mess',id:'RM-M01',x:0,size:[9,3,7.25],open:['bow','stern']},
  {key:'inspection-east',id:'CON-01',x:8.5,size:[8,2.8125,3.25],open:['bow']},
] as const satisfies readonly {key:string;id:'CON-01'|'RM-M01';x:number;size:V3;open:readonly Side[]}[];

export function inspectionRoom({id,size,open,x}:typeof INSPECTION_SECTIONS[number]) {
  const sockets = ROOM_MODULES[id].sockets.map(s=>({...s,pos:[
    s.normal[0]*size[0]/2,s.pos[1],s.normal[2]*size[2]/2,
  ] as V3}));
  const doors = Object.fromEntries(open.map(side=>[`${side}:0`,'open' as const]));
  return buildRoom(id,doors,sockets,'full',undefined,size,Math.sign(x)+1,undefined,4,undefined,id==='CON-01'&&x<0);
}

// The inspection rig uses its own A leaf so entering it never constructs the freighter hull.
export const INSPECTION_DOOR_KEYS = ['inspection-door','inspection-door-1','inspection-door-2',
  'inspection-door-intact','inspection-door-gouged','inspection-door-creased','inspection-door-battered'] as const;
type DoorScar=readonly [z:number,y:number,halfWidth:number,halfHeight:number,kind:'scrape'|'dent'|'crease'];
const DOOR_SCARS:readonly (readonly DoorScar[])[]=[
  [[-.26,1.66,.20,.14,'scrape'],[.30,.58,.15,.13,'dent']],
  [[.24,1.56,.22,.16,'dent'],[-.28,.66,.18,.12,'scrape']],
  [[-.22,.44,.14,.11,'dent']],
  [],
  [[-.32,1.82,.24,.19,'dent'],[.15,1.31,.32,.16,'scrape'],[.33,.40,.14,.20,'crease']],
  [[.17,1.54,.35,.28,'crease']],
  [[.31,1.90,.20,.12,'scrape'],[-.33,1.29,.16,.24,'crease'],[-.12,.47,.26,.18,'dent']],
];
export function inspectionDoor(variant=0,wide=false) {
  const door = new RoomParts(INSPECTION_DOOR_KEYS[variant]+(wide?'-b':''));
  const half=wide?1:.8125, top=wide?2.3125:2.1875;
  const U = 1 / 32;
  door.block([-.0625,0,-half],[.0625,top,half],'door-leaf');
  // Flush bottom kick-plate band (same X thickness, y >= 0, zero bottom protrusion).
  door.block([-.0625,0,-half],[.0625,.15625,half],'wall-skirt',false);
  // Procedural battle-damage: inward-carved dents/scrapes exposing oxidized core + rust wear patches.
  const scars=DOOR_SCARS[variant];
  for (const sign of [-1,1]) {
    const faceX = sign > 0 ? U : -2 * U;
    const innerX = sign > 0 ? 0 : -U;
    for (const [zc, yc, hw, hh, kind] of scars) {
      door.model.shapes.push({
        kind: 'pattern',
        min: [Math.min(faceX, innerX), yc - hh, zc - hw],
        max: [Math.max(faceX, innerX), yc + hh, zc + hw],
        materialAt([x, y, z]) {
          const u = (z - zc) / hw, v = (y - yc) / hh;
          const depth = kind === 'scrape'
            ? 1 - Math.max(Math.abs(v - u * .45) * 2.4, Math.abs(u) * 1.05) + .08 * Math.sin(u * 14)
            : kind==='crease' ? 1-Math.max(Math.abs(u+.32*v-.18*Math.abs(v))*2.9,Math.abs(v))
            : 1 - Math.hypot(u * 1.15, (v - u * .15) * 1.18) + .09 * Math.sin(9 * u + 7 * v);
          if (depth < .25) return;
          const isOuter = Math.abs(x - faceX) < U * .5;
          if (isOuter && depth > .48) return null;
          if (!isOuter && depth > .48) return depth > .72 ? 'oxidized-steel' : 'worn-steel';
          return isOuter ? 'oxidized-steel' : undefined;
        },
      });
    }
    // Subtle localized rust/grime staining on the lower door panel, clear of bars and wheel.
    const stainZ = variant === 1 ? -.28 : .26;
    if(scars.length)door.model.shapes.push({
      kind: 'pattern',
      min: [faceX, .1875, stainZ - .20],
      max: [faceX, .6875, stainZ + .20],
      materialAt([, y, z]) {
        const d = Math.hypot((z - stainZ) / .19, (y - .38) / .24) + .12 * Math.sin(17 * z + 11 * y);
        if (d < .65) return 'oxidized-steel';
        if (d < .92) return 'worn-steel';
      },
    });
    for (const z of [-.53,.53])
      door.bar([sign*.075,.23,z],[sign*.075,1.96,z],.035,'wall-rib');
    door.drum(0,[sign*.09,1.08,0],.125,.04,'marine-brass');
    door.bar([sign*.13,1.08,-.19],[sign*.13,1.08,.19],.035,'marine-brass');
  }
  return door;
}

import { buildCeilingLamp, buildFreightContainer, holdColors } from '../src/data/room-models.ts';

export const smallLabIds=['RM-S03','RM-S04','RM-S05'] as const;
export const finaleRoomIds=['CON-02','CON-04','RM-S01','RM-S02'] as const;
export const isFinaleRoom=(id:RoomModuleId):id is typeof finaleRoomIds[number]=>finaleRoomIds.some(key=>key===id);
export const FRAME_COUNT=8;
export const frameKey=(style:number,wide=false)=>`watertight-frame-${style}${wide?'-b':''}`;
export function wideFrame(style:number){
  const p=new RoomParts(frameKey(style,true));
  fittedFrame(p,style,SOCKET_SIZES.B[0],.125,.125+SOCKET_SIZES.B[1],
    (a,b,y,h,back,front)=>[[back-.125,y,a],[front-.125,h,b]]);
  return p;
}
// The three steel sections fit between the two interior wall faces.
export function beamDoorFrame(wide:boolean){
  const size=SOCKET_SIZES[wide?'B':'A'];
  const half=Math.round(size[0]*16)/32, head=Math.round((.125+size[1])*32)/32;
  const section=5/32, outer=half+section;
  const key=wide?'beam-doorway-b':'beam-doorway-a';
  const p=new RoomParts(key);
  // Both visible flanges end flush with the wall. A central web connects them.
  const strips=[[-.125,-.09375,0,section],[-.09375,.09375,2/32,3/32],[.09375,.125,0,section]];
  for(const [back,front,inner,edge] of strips){
    for(const sign of [-1,1]){
      const z0=sign*(half+inner),z1=sign*(half+edge);
      p.block([back,0,Math.min(z0,z1)],[front,head,Math.max(z0,z1)],'wall-rib');
    }
    p.block([back,head+inner,-outer],[front,head+edge,outer],'wall-rib');
  }
  return {key,parts:()=>p};
}
type RoomSpec=ReturnType<typeof placedSpecs>[number];

export function rawDoorWall(spec:RoomSpec){
  return {key:`${partKey(spec)}-bare`,parts:(shaftRise?:number)=>makePart({...spec,doorStyles:[-1,-1]},shaftRise)};
}
export function supportsSharedFrame(spec:RoomSpec){
  return isFinaleRoom(spec.id)&&spec.side!=='interior'&&spec.mask===1&&spec.sockets[0].type==='A';
}
type RoomMesh={key:string;parts:(shaftRise?:number)=>RoomParts};
export function shortShaft(piece:RoomMesh):RoomMesh{
  return {key:piece.key+'-rise35',parts:()=>{
    const cut=3.5, p=piece.parts(cut);
    p.carve([-2,cut,-2],[2,4.125,2]);
    p.solids=p.solids.filter(s=>s.min[1]<cut).map(({min,max})=>({min,max:[max[0],Math.min(max[1],cut),max[2]]}));
    p.decals=p.decals.filter(d=>d.pos[1]<cut);
    return p;
  }};
}
export function* sharedDoorMeshes(group:keyof typeof ROOM_GROUPS|HullGroup){
  if(group!=='junctions'&&group!=='small')return;
  if(group==='junctions')yield {key:STAIR_UV_LAMP,parts:buildStairUvLamp};
  if(group==='junctions')for(const [i,key] of INSPECTION_DOOR_KEYS.entries())
    yield {key:key+'-b',parts:()=>inspectionDoor(i,true)};
  if(group==='junctions')for(const wide of [false,true])yield beamDoorFrame(wide);
  if(group==='junctions')for(let style=0;style<FRAME_COUNT;style++)
    for(const wide of [false,true])yield {key:frameKey(style,wide),parts:()=>wide?wideFrame(style):watertightFrame(style)};
  for(const id of finaleRoomIds){
    if(!(ROOM_GROUPS[group] as readonly RoomModuleId[]).includes(id))continue;
    for(const spec of roomSpecs(id)){
      if(supportsSharedFrame(spec)){
        const bare=rawDoorWall(spec);
        yield bare;
        if(id==='CON-04')yield shortShaft(bare);
      }
      if(id==='CON-04')yield shortShaft({key:partKey(spec),parts:rise=>makePart(spec,rise)});
    }
  }
}
type SmallRoom=typeof smallLabIds[number];
export function smallFrame(id:SmallRoom,side:Side,style:number){
  const key=`${id.toLowerCase()}/${side}-frames-${style}`;
  return {key,parts:()=>buildRoom(id,{[`${side}:0`]:'open'},ROOM_MODULES[id].sockets,side,undefined,undefined,0,[style,style])};
}

export function* freightProps(){
  for(const color of holdColors)for(const open of [false,true]){
    const prop=buildFreightContainer(color,open);
    yield prop.model;
  }
  for(const broken of [false,true])yield buildCeilingLamp(broken).model;
  yield buildCeilingUvLamp().model;
}

/** Smooth flared elliptical cone for WGSL volumetric UV scatter (zero hard silhouette edges). */
function uvScatterMesh(rxTop:number,rzTop:number,rxBot:number,rzBot:number,height:number,tiltX=0){
  const segs=24, rings=8;
  const positions:number[]=[], normals:number[]=[], uvs:number[]=[], indices:number[]=[];
  for(let r=0;r<=rings;r++){
    const v=r/rings, flare=v**0.85, dFlare=r===0?0.85:0.85*(v**-0.15);
    const rx=rxTop+(rxBot-rxTop)*flare, rz=rzTop+(rzBot-rzTop)*flare;
    const drx=(rxBot-rxTop)*dFlare, drz=(rzBot-rzTop)*dFlare;
    const cx=tiltX*v, y=-height*v;
    for(let s=0;s<=segs;s++){
      const u=s/segs, theta=u*Math.PI*2, ct=Math.cos(theta), st=Math.sin(theta);
      positions.push(cx+rx*ct, y, rz*st);
      // T_theta = (-rx*st, 0, rz*ct), T_v = (tiltX + drx*ct, -height, drz*st); outward = T_theta x T_v.
      const tx=-rx*st, tz=rz*ct;
      const vx=tiltX+drx*ct, vy=-height, vz=drz*st;
      let nx=-tz*vy, ny=tz*vx-tx*vz, nz=tx*vy;
      const len=Math.hypot(nx,ny,nz)||1;
      normals.push(nx/len,ny/len,nz/len);
      uvs.push(u,v);
    }
  }
  const stride=segs+1;
  for(let r=0;r<rings;r++)for(let s=0;s<segs;s++){
    const a=r*stride+s, b=a+1, c=a+stride, d=c+1;
    indices.push(a,c,b, b,c,d);
  }
  const builder=createMeshBuilder();
  const verts=builder.appendVertices({
    position:new Float32Array(positions),
    normal:new Float32Array(normals),
    uv:new Float32Array(uvs),
  });
  if(!verts.ok)return verts;
  const idx=builder.appendIndices(indices);
  if(!idx.ok)return idx;
  return builder.build();
}

export function* freighterModels(group:keyof typeof ROOM_GROUPS|HullGroup,hull:Pick<HullPiece,'key'|'group'|'pos'>[]=[]):Generator<[string,VoxelModel]> {
  if(group==='topsides')for(const [key,build] of Object.entries(l0DeckModels)) yield [key,build().model];
  for(const prop of sharedDoorMeshes(group))yield [prop.key,prop.parts().model];
  if(group==='freight')for(const model of freightProps())yield [model.id,model];
  if(group==='small')for(const id of smallLabIds)for(const {side} of ROOM_MODULES[id].sockets)
    for(let style=0;style<4;style++){
      const frame=smallFrame(id,side,style);
      yield [frame.key,frame.parts().model];
    }
  if(Object.hasOwn(ROOM_GROUPS,group)){
    for(const id of ROOM_GROUPS[group as keyof typeof ROOM_GROUPS]) for(const spec of [...roomSpecs(id),...shipSpecs(id)])
      yield [partKey(spec),makePart(spec).model];
  } else {
    const unique=new Map(BREACH_HOLD_X.flatMap(x=>hullPieces(x)).concat(group==='mid'?intactPortModels():[]).filter(p=>p.group===group).map(p=>[p.key,p]));
    for(const [key,p] of unique){
      hull.push({key,group:p.group,pos:p.pos});
      yield [key,p.parts.model];
    }
  }
}
export function freighterPack(group:keyof typeof ROOM_GROUPS|HullGroup) {
  return definePack({schemaVersion:'2.0.0',packageId:PACKAGE_IDS[group],name:`Salvage / Freighter ${group}`,
    build(){
      const out:Record<string,MeshAsset>={};
      const hull:Pick<HullPiece,'key'|'group'|'pos'>[]=[];
      for(const [key,model] of freighterModels(group,hull)){
        const geometry=meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP);
        const mesh=voxelMeshAsset(transformL0CargoMesh(key,geometry),true);
        if(!mesh.ok) return mesh;
        out[`mesh/${key}`]=mesh.value;
      }
      bakeHullChunks(out,hull);
      if(group==='junctions'){
        const scatter=uvScatterMesh(.06,.28,.42,.72,1.25,.34);
        if(!scatter.ok)return scatter;
        out['mesh/uv-scatter-wall']=scatter.value;
      }
      if(group==='freight'){
        const scatter=uvScatterMesh(.46,.12,.86,.52,1.35,0);
        if(!scatter.ok)return scatter;
        out['mesh/uv-scatter-ceiling']=scatter.value;
      }
      return ok(out);
    }});
}

export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.roomLab, name: 'Salvage / S4 room lab',
  build() {
    const out: Record<string,MeshAsset> = {};
    for(const {model} of [...LAB_ROOMS.map(r=>buildRoom(r.id,r.doors)),labReducer(),labReducer(true),
      ...INSPECTION_DOOR_KEYS.map((_,i)=>inspectionDoor(i))]) {
      const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out[`mesh/${model.id.toLowerCase()}`]=mesh.value;
    }
    for(const section of INSPECTION_SECTIONS) {
      const {model}=inspectionRoom(section);
      const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
      if(!mesh.ok)return mesh;
      out[`mesh/${section.key}`]=mesh.value;
    }
    return ok(out);
  },
});
