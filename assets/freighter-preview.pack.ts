import { definePack } from '@forgeax/engine/pack/source';
import { type EntityHandle, FixedUpdate, Time, Update } from '@forgeax/engine/ecs';
import { INPUT_SNAPSHOT_RESOURCE_KEY, type InputSnapshot } from '@forgeax/engine/input';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import type { Plugin } from '@forgeax/engine/plugin';
import { Camera, DirectionalLight, Fog, MeshFilter, MeshRenderer, PointLight, Skylight } from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { assembleShip } from '../src/logic/ship-assembler.ts';
import { FREIGHTER_PREVIEW_X as originX, BREACH_HOLD_X, B1_JUNCTIONS, L0_JUNCTIONS, type L0JunctionId, type B1JunctionId, SHIP_SHELLS, ROOM_MODULES, type RoomModuleId, type Side } from '../src/data/room-modules.ts';
import { b2LampSites, b1LampSites, l0LampSites, upperLampSites, ROOM_GROUPS, makePart, partKey, placedSpecs, roomSpecs, shipSpecs } from '../src/data/freighter-parts.ts';
import { L1_JUNCTIONS, L2_JUNCTIONS, type L1JunctionId, type L2JunctionId } from '../src/data/room-modules.ts';
import { deckPlates, hullPieces } from '../src/data/freighter-model.ts';
import { attachContainerPart } from '../src/view/objects.ts';
import type { ContainerKind } from '../src/data/config.ts';
import type { ContainerPart } from '../src/data/game-models.ts';
import { LAB_MESH_KEYS, MONSTER_MESHES } from '../src/data/game-models.ts';
import { combatGallery, COMBAT_SCENERY } from '../src/data/combat-gallery.ts';
import type { ArenaSandbox } from '../src/logic/monster-arena.ts';
import type { ShipAI } from '../src/logic/monster-ai.ts';
import { len3, shipGallery } from '../src/data/arena-ship-gallery.ts';
import { arenaGallery, ARENA_SCENERY } from '../src/data/arena-gallery.ts';
import { monsterLabView } from '../src/view/monster-lab-view.ts';
import { combatLabView } from '../src/view/combat-lab-view.ts';
import { containerGallery, heightGauge } from '../src/data/container-gallery.ts';
import { monsterGallery, MONSTER_SCENERY, MONSTER_OVERVIEW } from '../src/data/monster-gallery.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import type { Quat } from '../src/logic/placement.ts';
import { l0DeckGallery, l0DeckModels, l0ShipDeck } from '../src/data/l0-deck-assets.ts';
import { beamSillKey } from '../src/data/l0-bow.ts';
import { RoomParts, buildStairUvLamp, labReducer, stairUvLight, watertightFrame } from '../src/data/room-models.ts';
import { VOXEL_SAMPLES } from '../src/data/voxel-samples.ts';
import { lightColor } from '../src/data/palette.ts';
import { DECALS, onWall } from '../src/data/decals.ts';
import { airAt } from '../src/logic/atmosphere.ts';
import type { V3 } from '../src/data/voxel-shapes.ts';
import { VOXEL_MATERIALS, voxelMeshAsset, SEAM_OVERLAP } from './voxels.pack.ts';
import { PACKAGE_IDS, assetGuid, guidText } from './shared/asset-refs.ts';
import { resolveGameEntity } from './shared/scene-refs.ts';
import type {} from '../src/view/types.ts';
import { INSPECTION_DOOR_KEYS, INSPECTION_SECTIONS, FRAME_COUNT, finaleRoomIds, frameKey, beamDoorFrame, wideFrame, inspectionDoor,
  inspectionRoom, isFinaleRoom, rawDoorWall, sharedDoorMeshes, shortShaft, smallFrame, smallLabIds, supportsSharedFrame } from './room-lab.pack.ts';

const roomGroups=Object.entries(ROOM_GROUPS) as [keyof typeof ROOM_GROUPS,readonly RoomModuleId[]][];
const groupOf=(id:RoomModuleId)=>roomGroups.find(([,ids])=>ids.includes(id))![0];
const ref=(group:keyof typeof PACKAGE_IDS,key:string)=>guidText(assetGuid(PACKAGE_IDS[group],key));
const rotate=(p:V3,t:number):V3=>{
  let [x,y,z]=p;
  for(let i=0;i<t;i++) [x,z]=[-z,x];
  return [x,y,z];
};
const add=(a:V3,b:V3):V3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
type Piece={key:string; pos:V3; turns:number; parts:()=>RoomParts; outside:boolean; yaw?:number; exhibit?:{kind:ContainerKind;part:ContainerPart}; meshQuat?:Quat; deckSize?:V3;
  framePos?:V3; plates?:ReturnType<typeof deckPlates>; opened?:boolean; flipHinge?:boolean; openAngle?:number; hingeDepth?:number};
export function doorCenterOffset(half:number,angle:number,hingeDepth:number,flip=false):V3 {
  const sin=Math.sin(angle),cos=Math.cos(angle);
  return [hingeDepth*(1-cos)+half*sin,0,(flip?-1:1)*(hingeDepth*sin+half*(cos-1))];
}
type View={eye:V3; look:V3};
const modelIds=Object.keys(ROOM_MODULES) as RoomModuleId[];

function inspectionLayout() {
  const floor = -25;
  const pieces: Piece[] = INSPECTION_SECTIONS.map(section=>({
    key:section.key,pos:[section.x,floor,0],turns:0,parts:()=>inspectionRoom(section),outside:false,
  }));
  const door = inspectionDoor();
  for (const x of [-4.5,4.5])
    pieces.push({key:'inspection-door',pos:[x,floor+.125,0],turns:0,parts:()=>door,outside:false,opened:false});
  const shots: View[] = [
    {eye:[-10.03,1.51,.72],look:[-8.45,1.94,-1.14]},
    {eye:[-3.89,2.12,2.95],look:[.90,1.23,-.86]},
    {eye:[-2.37,1.15,1.38],look:[-.51,.70,.32]},
    {eye:[3.13,1.23,-1.02],look:[3.63,1.04,-2.69]},
    {eye:[1.72,1.70,.82],look:[-3.25,1.32,-2.00]},
    {eye:[8.35,.81,-.22],look:[9.58,.17,1.09]},
  ];
  return {pieces,views:shots.map(({eye,look})=>({eye:add(eye,[0,floor,0]),look:add(look,[0,floor,0])}))};
}

import { buildCeilingLamp, buildFreightContainer, holdRandom, rollHoldContainers, holdColors } from '../src/data/room-models.ts';

export function heavyInspectionLayout(seed:number) {
  const rng=holdRandom(seed^0x752bc);
  const frameRandom=holdRandom(seed^0x6b41);
  const north=Math.floor(frameRandom()*4),south=Math.floor(frameRandom()*3);
  const doorStyles=[north,south+(south>=north?1:0)] as const;
  const cargo=rollHoldContainers(seed);
  const floor=-25, pieces:Piece[]=[];
  for(const id of ['RM-L01','RM-L03'] as const){
    const hold=id==='RM-L01', join=hold?'stern':'bow';
    for(const spec of roomSpecs(id)){
      if(spec.mask!==(spec.side===join?3:0))continue;
      if(spec.side===join&&(!spec.doorStyles||spec.doorStyles[0]!==doorStyles[0]||spec.doorStyles[1]!==doorStyles[1]))continue;
      pieces.push({key:partKey(spec),pos:[hold?-8:8,floor,0],turns:0,parts:()=>makePart(spec),outside:false});
    }
  }
  for(const slot of cargo){
    const prop=buildFreightContainer(slot.color,slot.open);
    pieces.push({key:prop.model.id,pos:[-8+slot.x,floor,slot.z],turns:slot.turns,parts:()=>prop,outside:false});
  }
  for(const room of [-8,8])for(const x of [-4,4])for(const z of [-2.75,2.75]){
    const prop=buildCeilingLamp(rng()<.35);
    pieces.push({key:prop.model.id,pos:[room+x,floor+(room<0?6:6.5),z],turns:0,parts:()=>prop,outside:false});
  }
  const door=hullPieces().find(h=>h.key==='door-b')!.parts;
  for(const z of [-4,4])pieces.push({key:'door-b',pos:[0,floor+.125,z],turns:0,parts:()=>door,outside:false,opened:false});
  const chest=new RoomParts('chest-gold');
  chest.model=VOXEL_SAMPLES.find(m=>m.id==='chest-gold')!;
  pieces.push({key:'control-chest',pos:[14,floor+.125,4.5],turns:0,parts:()=>chest,outside:false});
  const shots:View[]=[
    {eye:[-14.8,4.75,4.65],look:[-7.3,2.18,-.85]},
    {eye:[-8.25,1.48,-1.83],look:[-11.92,1.13,-2.56]},
    {eye:[-7.95,2.25,4.94],look:[-4.1,3.86,-3.7]},
    {eye:[1.72,5.35,-4.67],look:[8.1,3.25,-.1]},
    {eye:[5.44,1.55,-2.81],look:[5.98,1.63,-1.24]},
    {eye:[13.76,1.74,-1.87],look:[15.22,1.12,-.95]},
  ];
  return {pieces,views:shots.map(({eye,look})=>({eye:add(eye,[0,floor,0]),look:add(look,[0,floor,0])}))};
}

export function breachInspectionLayout(seed:number) {
  const rng=holdRandom(seed^0x4c023);
  const frameRandom=holdRandom(seed^0x3b81);
  const cargoStyle=Math.floor(frameRandom()*4);
  const stairsBowStyle=Math.floor(frameRandom()*4);
  const stairsPortStyle=(stairsBowStyle+1+Math.floor(frameRandom()*3))%4;
  const floor=-25, pieces:Piece[]=[];
  for(const spec of roomSpecs('RM-L02')){
    if(spec.side==='interior'){
      if(spec.shaftX!==-6)continue;
    }else if(spec.side==='stern'){
      if(spec.mask!==2||spec.doorStyles?.[1]!==cargoStyle)continue;
    }else if(spec.mask!==0)continue;
    pieces.push({key:partKey(spec),pos:[-8,floor,-4],turns:0,parts:()=>makePart(spec),outside:false});
  }
  for(const spec of roomSpecs('CON-03')){
    if(spec.side==='bow'){
      if(spec.mask!==1||spec.doorStyles?.[0]!==stairsBowStyle)continue;
    }else if(spec.side==='port'){
      if(spec.mask!==1||spec.doorStyles?.[0]!==stairsPortStyle)continue;
    }else if(spec.mask!==0)continue;
    pieces.push({key:partKey(spec),pos:[4,floor,0],turns:0,parts:()=>makePart(spec),outside:false});
  }
  const reducer=labReducer(), door=inspectionDoor();
  pieces.push({key:'reducer',pos:[0,floor,0],turns:0,parts:()=>reducer,outside:false});
  pieces.push({key:'inspection-door',pos:[0,floor+.125,0],turns:0,parts:()=>door,outside:false,opened:false});
  for(const x of [-4,4])for(const z of [-2.75,2.75]){
    const prop=buildCeilingLamp(rng()<.35);
    pieces.push({key:prop.model.id,pos:[-8+x,floor+6,-4+z],turns:0,parts:()=>prop,outside:false});
  }
  for(const [lx,lz] of [[0,-1.75],[-1.10,1.75]] as const){
    const prop=buildCeilingLamp(rng()<.35);
    pieces.push({key:prop.model.id,pos:[4+lx,floor+3.25,lz],turns:0,parts:()=>prop,outside:false});
  }
  const shots:View[]=[
    {eye:[-12.2,2.85,-1.2],look:[-7.6,1.35,-9.8]},
    {eye:[-5.75,1.42,-1.15],look:[-7.75,.72,-4.45]},
    {eye:[-11.5,4.35,-8.3],look:[-4.8,2.55,-1.2]},
    {eye:[1.15,1.78,1.65],look:[4.35,1.75,-1.75]},
    {eye:[4.35,1.12,.35],look:[6.05,.92,2.35]},
    {eye:[-3.25,1.58,-1.75],look:[-.05,1.42,-1.35]},
  ];
  return {pieces,views:shots.map(({eye,look})=>({eye:add(eye,[0,floor,0]),look:add(look,[0,floor,0])}))};
}

export function mediumInspectionLayout(seed:number) {
  const rng=holdRandom(seed^0x5d24);
  const frameRandom=holdRandom(seed^0x2e91);
  const westStyle=Math.floor(frameRandom()*4);
  const northStyle=(westStyle+1+Math.floor(frameRandom()*3))%4;
  const [westDoorVar,northDoorVar]=doorPair(frameRandom);
  const floor=-25, pieces:Piece[]=[];
  const rooms:{id:'RM-M02'|'RM-M03'|'RM-M04';pos:V3;turns:number;open:Partial<Record<string,number>>}[]=[
    {id:'RM-M03',pos:[0,floor,0],turns:0,open:{bow:westStyle,port:northStyle}},
    {id:'RM-M02',pos:[-8,floor,0],turns:2,open:{bow:westStyle}},
    {id:'RM-M04',pos:[0,floor,-7],turns:3,open:{bow:northStyle}},
  ];
  for(const r of rooms){
    for(const spec of roomSpecs(r.id)){
      if(spec.side==='interior'){/* always mount interior */}
      else if(spec.side in r.open){
        if(spec.mask!==1||spec.doorStyles?.[0]!==r.open[spec.side])continue;
      }else if(spec.mask!==0)continue;
      pieces.push({key:partKey(spec),pos:r.pos,turns:r.turns,parts:()=>makePart(spec),outside:false});
    }
    for(const lx of [-.95,.95]){
      const prop=buildCeilingLamp(rng()<.35);
      pieces.push({key:prop.model.id,pos:add(r.pos,rotate([lx,3,0],r.turns)),turns:r.turns,parts:()=>prop,outside:false});
    }
  }
  const westDoor=inspectionDoor(westDoorVar), northDoor=inspectionDoor(northDoorVar);
  pieces.push({key:INSPECTION_DOOR_KEYS[westDoorVar],pos:[-4,floor+.125,0],turns:0,parts:()=>westDoor,outside:false,opened:false});
  pieces.push({key:INSPECTION_DOOR_KEYS[northDoorVar],pos:[0,floor+.125,-3],turns:1,parts:()=>northDoor,outside:false,opened:false});
  const chest=new RoomParts('chest-gold');
  chest.model=VOXEL_SAMPLES.find(m=>m.id==='chest-gold')!;
  pieces.push({key:'control-chest',pos:add([0,floor,-7],rotate([3,0,1.5],3)),turns:3,parts:()=>chest,outside:false});
  const shots:View[]=[
    {eye:[-10.98,2.30,1.09],look:[-7.64,1.03,-2.30]},
    {eye:[-7.65,1.52,-.35],look:[-9.85,1.82,2.15]},
    {eye:[-3.32,2.15,-1.75],look:[.55,.95,1.10]},
    {eye:[-1.03,1.50,-.14],look:[-2.55,1.00,-2.45]},
    {eye:[-.80,1.65,-5.50],look:[.95,.95,-8.35]},
    {eye:[-.75,1.52,-6.50],look:[2.30,.64,-4.56]},
  ];
  return {pieces,views:shots.map(({eye,look})=>({eye:add(eye,[0,floor,0]),look:add(look,[0,floor,0])}))};
}

function doorPair(random:()=>number){
  const count=INSPECTION_DOOR_KEYS.length;
  const first=Math.floor(random()*count);
  return [first,(first+1+Math.floor(random()*(count-1)))%count] as const;
}
export const smallLabCenters=[
  -(ROOM_MODULES['RM-S04'].size[0]+ROOM_MODULES['RM-S03'].size[0])/2,0,
  (ROOM_MODULES['RM-S04'].size[0]+ROOM_MODULES['RM-S05'].size[0])/2,
] as const;
export function smallInspectionLayout(seed:number){
  const floor=-25, pieces:Piece[]=[], rng=holdRandom(seed^0x5e31);
  const styles=[0,1].map(i=>Math.floor(holdRandom((seed+i)^0x6d35)()*4));
  for(const [i,id] of smallLabIds.entries()){
    const pos:V3=[smallLabCenters[i],floor,0];
    for(const spec of roomSpecs(id)){
      const open=(spec.side==='stern'&&i<2)||(spec.side==='bow'&&i>0);
      if(spec.mask!==Number(open))continue;
      const piece=open?smallFrame(id,spec.side as 'bow'|'stern',styles[spec.side==='stern'?i:i-1]):
        {key:partKey(spec),parts:()=>makePart(spec)};
      pieces.push({...piece,pos,turns:0,outside:false});
    }
    const sites=i===0?[[-.90,.50],[.90,.50]]:i===1?[[-.90,-.66],[.90,.83]]:[[.90,0]];
    for(const [x,z] of sites){
      const lamp=buildCeilingLamp(rng()<.35);
      pieces.push({key:lamp.model.id,pos:add(pos,[x,90/32,z]),turns:0,outside:false,parts:()=>lamp});
    }
  }
  for(const [i,variant] of doorPair(rng).entries()){
    const door=inspectionDoor(variant);
    pieces.push({key:door.model.id,pos:[4*i-2,floor+.125,0],turns:0,outside:false,opened:i===1,parts:()=>door});
  }
  const chest=new RoomParts('chest-gold');
  chest.model=VOXEL_SAMPLES.find(m=>m.id==='chest-gold')!;
  chest.solids.push({min:[-.48,0,-.32],max:[.48,.51,.31]},{min:[-.45,.51,-.28],max:[.45,.74,.28]});
  pieces.push({key:'control-chest',pos:add([4,floor+chest.model.unit/2,0],ROOM_MODULES['RM-S05'].chests[0].pos),turns:0,outside:false,parts:()=>chest});
  const shots:View[]=[
    {eye:[-2.30,1.56,.87],look:[-2.30,.95,-1.96]},
    {eye:[.30,1.50,.01],look:[1.14,.99,2.35]},
    {eye:[-1.56,1.53,.18],look:[.90,1.30,-1.65]},
    {eye:[-.75,1.50,.25],look:[.05,.90,2.55]},
    {eye:[-3.12,1.50,.03],look:[1.55,1.10,-.65]},
    {eye:[-1.55,1.55,-.64],look:[.42,.94,.53]},
  ];
  return {pieces,views:shots.map(({eye,look},i)=>{
    const pos:V3=[smallLabCenters[Math.floor(i/2)],floor,0];
    return {eye:add(pos,eye),look:add(pos,look)};
  })};
}

type FinaleId=typeof finaleRoomIds[number];
type FinaleRoom={id:FinaleId;pos:V3;turns:number;open:Side[];pieces:Piece[]};
function sharedFramePiece(style:number,pos:V3,turns:number,wide=false):Piece {
  return {key:frameKey(style,wide),pos,turns,parts:()=>wide?wideFrame(style):watertightFrame(style),outside:false};
}
function drawVariants(seed:number,count:number){
  const first=Math.floor(holdRandom(seed)()*count);
  const second=Math.floor(holdRandom(seed+1)()*(count-1));
  return [first,second+(second>=first?1:0)];
}
function mountPassageLamp(pieces:Piece[],id:'CON-02'|'CON-04',origin:V3,turns:number,broken:boolean){
  const shaft=id==='CON-04';
  // Hub: the strip of flat ceiling between the axial pipe and the corner grilles.
  // Shaft: the negative-X bay on the ladder wall, below the shortest deck's overhead gussets.
  const site:V3=shaft?[-1,2.59375,-1.59375]:[1.125,2.75,.53125];
  const pos=add(origin,rotate(site,turns)),lamp=buildCeilingLamp(broken);
  if(shaft)lamp.model.lights=[stairUvLight([0,-.14,0])];
  const mount=new RoomParts('lamp-mount'),plates:NonNullable<Piece['plates']>=[];
  function block(min:V3,max:V3){
    mount.block(min,max,'worn-steel');
    const center:V3=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
    const size:V3=[max[0]-min[0],max[1]-min[1],max[2]-min[2]];
    plates.push({pos:add(pos,rotate(center,turns)),size:turns%2?[size[2],size[1],size[0]]:size});
  }
  for(const x of [-.375,.375]){
    if(shaft){
      // The upright's rear face bears on the bulkhead skin. Its folded shelf meets the lamp housing.
      block([x-.0625,-.1875,-.28125],[x+.0625,.0625,-.21875]);
      block([x-.0625,0,-.21875],[x+.0625,.0625,.09375]);
    }else block([x-.09375,0,-.09375],[x+.09375,.0625,.09375]);
  }
  pieces.push({key:'plate',pos,turns,outside:false,parts:()=>mount,plates},
    {key:lamp.model.id,pos,turns,outside:false,parts:()=>lamp});
}
export function finaleInspectionLayout(seed:number){
  const floor=-25,rooms:FinaleRoom[]=[
    {id:'CON-02',pos:[0,floor,0],turns:0,open:['bow','stern'],pieces:[]},
    {id:'CON-04',pos:[-4,floor,0],turns:0,open:['bow','stern'],pieces:[]},
    {id:'CON-04',pos:[-4,floor-4,0],turns:0,open:[],pieces:[]},
    // Opposite ends of the upper passage leave both 6 m cabin walls unobstructed.
    {id:'RM-S01',pos:[-8,floor,0],turns:2,open:['bow'],pieces:[]},
    {id:'RM-S02',pos:[4,floor,0],turns:0,open:['bow'],pieces:[]},
  ];
  const lamps=holdRandom(seed^0x462ae);
  for(const room of rooms){
    const {id,pos,turns,pieces}=room;
    for(const spec of roomSpecs(id)){
      // CON-02 also cooks B sockets and offset A sockets for the assembled ship.
      if(spec.sockets.some(s=>s.type!=='A'||s.pos[s.normal[0]===0?0:2]!==0))continue;
      const opened=spec.side!=='interior'&&room.open.includes(spec.side);
      if(spec.mask!==Number(opened))continue;
      const prop=opened?rawDoorWall(spec):{key:partKey(spec),parts:()=>makePart(spec)};
      pieces.push({...prop,pos,turns,outside:false});
    }
    if(id==='CON-02'||id==='CON-04'){
      mountPassageLamp(pieces,id,pos,turns,lamps()<.35);
      continue;
    }
    for(const site of [[-.6875,90/32,.625],[.84375,90/32,-.6875]] as const){
      const lamp=buildCeilingLamp(lamps()<.35);
      if(id==='RM-S02') pieces.push({key:lamp.model.id,pos:add(pos,rotate(site,turns)),turns,
        outside:false,parts:()=>lamp});
    }
  }
  // Close the outside ends only. The lower platform's underside braces project below its floor.
  for(const [index,y] of [[1,floor+4+.0625],[2,floor-4-.875-.0625]]){
    const pos:V3=[-4,y,0],cap=new RoomParts('shaft-cap');
    cap.block([-2,-.0625,-2],[2,.0625,2],'wall-rib');
    const plates=[{pos,size:[4,.125,4] as V3}];
    if(index===2){
      for(const sign of [-1,1]){
        for(const [offset,size] of [
          [[sign*1.9375,.50,0],[.125,.875,4]],[[0,.50,sign*1.9375],[3.75,.875,.125]],
        ] as const){
          plates.push({pos:add(pos,offset),size});
          cap.block(offset.map((v,i)=>v-size[i]/2) as unknown as V3,offset.map((v,i)=>v+size[i]/2) as unknown as V3,'wall-rib');
        }
      }
    }
    rooms[index].pieces.push({key:'plate',pos,turns:0,outside:false,parts:()=>cap,plates});
  }
  const pieces=rooms.flatMap(r=>r.pieces);
  const frames=drawVariants(seed^0xad75,FRAME_COUNT),leaves=drawVariants(seed^0x9bd3,INSPECTION_DOOR_KEYS.length);
  for(const [index,room] of rooms.slice(3).entries()){
    const sill=add(room.pos,rotate(ROOM_MODULES[room.id].sockets[0].pos,room.turns));
    pieces.push(sharedFramePiece(frames[index],add(sill,[0,-.125,0]),room.turns));
    const leaf=inspectionDoor(leaves[index]);
    pieces.push({key:leaf.model.id,pos:sill,turns:room.turns,parts:()=>leaf,outside:false,opened:false});
  }
  pieces.push(sharedFramePiece(Math.floor(holdRandom(seed^0x582a)()*FRAME_COUNT),[-2,floor,0],0));
  const chest=new RoomParts('chest-gold'),rig=rooms[4];
  chest.model=VOXEL_SAMPLES.find(m=>m.id==='chest-gold')!;
  chest.solids.push({min:[-.48,0,-.32],max:[.48,.51,.31]},{min:[-.45,.51,-.28],max:[.45,.74,.28]});
  const chestPos=add(rig.pos,ROOM_MODULES['RM-S02'].chests[0].pos);
  pieces.push({key:'control-chest',pos:add(chestPos,[0,chest.model.unit/2,0]),turns:0,parts:()=>chest,outside:false});
  const shots:{room:number;eye:V3;look:V3}[]=[
    {room:0,eye:[-.16,1.48,-1.62],look:[.14,1.37,1.86]},
    {room:1,eye:[.65,1.05,.69],look:[-.20,-.98,-1.13]},
    {room:3,eye:[-.95,1.52,-.40],look:[1.68,1.30,.34]},
    {room:3,eye:[.68,1.16,-.22],look:[.81,1.06,2.42]},
    {room:4,eye:[-1.48,1.52,-.42],look:[.62,1.05,1.20]},
    {room:4,eye:[-.97,1.44,.55],look:[.64,1.04,-1.98]},
    // PageDown from stop 6 visits the eight rework details in acceptance order.
    {room:1,eye:[.80,.63,.52],look:[1.71,-.66,1.81]},
    {room:0,eye:[.45,1.28,.63],look:[0,2.55,0]},
    {room:4,eye:[-.52,1.40,.46],look:[-1.74,1.40,1.34]},
    {room:3,eye:[.48,.96,.12],look:[0,2.74,.20]},
    {room:3,eye:[-.95,1.04,2.27],look:[.95,1.02,2.18]},
    {room:3,eye:[-.56,1.62,-1.35],look:[-.62,1.81,-2.72]},
    {room:3,eye:[.18,1.85,-.53],look:[1.62,2.15,-.89]},
    {room:4,eye:[-.72,1.34,-1.34],look:[-.96,1.11,-2.46]},
    {room:3,eye:[.44,.23,.92],look:[.84,.13,2.30]},
    {room:3,eye:[.51,2.09,.43],look:[-1.58,1.65,2.49]},
    {room:4,eye:[.76,2.35,.51],look:[-1.44,1.53,-2.68]},
    {room:0,eye:[-.90,1.50,.22],look:[-1.50,1.80,1.48]},
    {room:2,eye:[-1.33,1.38,-1.45],look:[-.50,3.94,-1.48]},
    {room:2,eye:[-.80,3.19,-1.41],look:[-.50,3.94,-1.48]},
  ];
  const views=shots.map(({room,eye,look})=>{
    const {pos,turns}=rooms[room];
    return {eye:add(pos,rotate(eye,turns)),look:add(pos,rotate(look,turns))};
  });
  return {rooms,pieces,views};
}

export function shipLayout(seed:number) {
  const ship=assembleShip(seed,'A'), pieces:Piece[]=[],views:View[]=[
    {eye:[ship.breach[0]-2,-33.8,-10.7],look:[ship.breach[0]+.8,-34.3,-4]}];
  const hull=hullPieces(ship.breach[0]);
  for(const h of hull){
    if(h.key.startsWith('shaft-')||h.key.startsWith('door-')||h.key.endsWith('-collar'))continue;
    const yaw=h.key==='submarine'?Math.atan2(31,-6):0;
    pieces.push({key:h.key,pos:h.pos,turns:0,yaw,parts:()=>h.parts,outside:true});
  }
  for(const piece of l0ShipDeck(seed)){
    if(piece.key==='l0-v6-companionway'){
      const build=piece.parts;
      piece.parts=()=>{
        const p=build();
        p.model.lights=[stairUvLight([0,84/32-.14,0])];
        return p;
      };
    }
    pieces.push(piece);
  }
  for(const room of ship.rooms){
    if((room.module!=='CON-03'&&room.module!=='CON-04')||room.junction)continue;
    for(const door of room.doors){
      if(door.state!=='open')continue;
      const weatherHouse=room.module==='CON-04'&&room.deck==='L0';
      const inward=weatherHouse?door.normal:door.normal.map(n=>-n);
      // The weather house uses the outer lintel face so the interior EXIT stays visible.
      const wallInset=weatherHouse?0:.125;
      const pos:V3=[door.pos[0]+inward[0]*wallInset,room.pos[1]+(weatherHouse?2.46875:2.78125),
        door.pos[2]+inward[2]*wallInset];
      const turns=inward[0]>0?0:inward[2]>0?1:inward[0]<0?2:3;
      const lamp=buildStairUvLamp();
      pieces.push({key:lamp.model.id,pos,turns,framePos:door.pos,outside:weatherHouse,parts:()=>lamp});
    }
  }
  const empty=new RoomParts('deck');
  const plateGroups=new Map<string,Piece>();
  for(const plate of deckPlates(ship.rooms).filter(p=>p.pos[1]+p.size[1]/2< -28)){
    const x=8*Math.floor(plate.pos[0]/8)+4, group=`${x}/${plate.pos[1]}`;
    let piece=plateGroups.get(group);
    if(!piece){
      piece={key:'plate',pos:[x,plate.pos[1],0],turns:0,parts:()=>empty,outside:true,plates:[]};
      plateGroups.set(group,piece);pieces.push(piece);
    }
    piece.plates!.push(plate);
  }
  let doorNumber=0;
  for(const [i,room] of ship.rooms.entries()){
    for(const [d,door] of room.doors.entries()){
      if(door.state!=='open')continue;
      const peer=Array.isArray(door.peer)?ship.rooms[door.peer[0]]:undefined;
      if(Array.isArray(door.peer)&&door.peer[0]<=i)continue;
      if(door.passage==='clear'){
        // Keep the seeded engine control door variant after removing the lounge door.
        if(room.junction==='b1StairLobby'&&peer?.junction==='crewLounge')doorNumber++;
        continue;
      }
      const b2Cabin=room.deck==='B2' && [room,peer].find(r=>r?.junction==='n1'||r?.junction==='n2'||r?.junction==='n3');
      if(room.deck==='B2' && !b2Cabin && peer && !room.module.startsWith('RM') && !peer.module.startsWith('RM') &&
        !['CON-03','CON-04'].includes(room.module) && !['CON-03','CON-04'].includes(peer.module))continue;
      const ordinal=b2Cabin?0x4d00+b2Cabin.pos[0]:doorNumber++, turns=door.normal[0]===0?1:0;
      const sill=add(door.pos,[0,-.125,0]);
      const style=Math.floor(holdRandom((seed+ordinal)^0xad75)()*FRAME_COUNT);
      const wide=door.type==='B';
      const peerWide=Array.isArray(door.peer)&&ship.rooms[door.peer[0]].doors[door.peer[1]].type==='B';
      const upper=room.deck==='L+1'||room.deck==='L+2';
      const deckFrameDoor=upper||room.deck==='L0';
      const fullWidth=wide&&peerWide || deckFrameDoor&&door.width===2;
      const controlDoor=room.junction==='engineControl'||peer?.junction==='engineControl';
      const tallyDoor=room.junction==='tallyOffice'||peer?.junction==='tallyOffice';
      // Flush jambs keep the ribs and the tally office's broken panes clear.
      const deckFrame=fullWidth?'l0-door-frame-b':'l0-door-frame-a';
      const frame=deckFrameDoor?{key:deckFrame,parts:l0DeckModels[deckFrame],pos:sill,turns,outside:false}
        : room.deck==='B2'||controlDoor||tallyDoor
        ? {...beamDoorFrame(fullWidth),pos:sill,turns,outside:false}
        : sharedFramePiece(style,sill,turns,fullWidth);
      pieces.push(frame);
      const sillKey=beamSillKey(fullWidth,tallyDoor||controlDoor);
      const beamSill=frame.key.startsWith('beam-doorway-')
        ? {key:sillKey,parts:l0DeckModels[sillKey],pos:sill,turns,outside:false}:undefined;
      if(beamSill)pieces.push(beamSill);
      const stair=room.module==='CON-03'||peer?.module==='CON-03';
      if(stair && (room.deck==='B2'||door.normal[0]!==0))continue;
      if(wide!==peerWide && door.peer!=='deck'){
        const sign=wide?door.normal:door.normal.map(n=>-n);
        pieces.push({key:'ship-reducer',pos:sill,turns:sign[0]>0?0:sign[0]<0?2:sign[2]>0?1:3,
          outside:false,parts:()=>labReducer(true)});
      }
      const leaf=inspectionDoor(Math.floor(holdRandom((seed+ordinal)^0x9bd3)()*INSPECTION_DOOR_KEYS.length),fullWidth);
      // The tally door swings out past 90 degrees to keep the catwalk clear.
      const cabin=[room,peer].find(r=>r?.module==='RM-S01'||r?.junction &&
        ['anchorLocker','paintLocker','damageControl','tallyOffice','washroom','engineControl'].includes(r.junction));
      const b1SwingRoom=tallyDoor
        ? [room,peer].find(r=>r?.junction==='cargoCatwalkEast')
        : cabin;
      const inward=upper?(door.peer==='deck'?room:[room,peer].find(r=>r?.module.startsWith('RM')||r?.junction==='l1Briefing'||r?.junction==='l2Radio')):
        room.junction==='l0Entrance'&&door.peer==='deck'?room:room.deck==='B1'?b1SwingRoom:room.deck==='B2'
        ? (b2Cabin || [room,peer].find(r=>r?.module==='RM-L02')) ?? [room,peer].find(r=>r?.module.startsWith('RM'))
        : undefined;
      const reverse=inward===room || (!inward && door.peer==='catwalk') ||
        (!inward && peer?.module==='CON-03');
      const swing=reverse?door.normal.map(n=>-n):door.normal;
      const leafTurns=swing[0]>0?0:swing[0]<0?2:swing[2]>0?1:3;
      if(deckFrameDoor)frame.turns=leafTurns;
      if(beamSill)beamSill.turns=leafTurns;
      if(upper&&door.peer==='deck'){
        // +X is the inward swing direction in the frame's local coordinates.
        frame.parts=()=>{
          const parts=l0DeckModels[deckFrame]();
          parts.decals.push(onWall('lab-exit-intact','+x',.25,0,fullWidth?2.75:2.625));
          return parts;
        };
      }
      // Recess the hinge barrel into the cabin at the two tight passage returns.
      const recessed=cabin?.junction==='anchorLocker'||controlDoor;
      const mountDepth=tallyDoor||controlDoor?.1875:recessed?.0625:0;
      const leafPos=add(door.pos,rotate([mountDepth,0,0],leafTurns));
      const flipHinge=recessed||[room,peer].some(r=>r?.module==='RM-L03');
      pieces.push({key:leaf.model.id,pos:leafPos,framePos:door.pos,turns:leafTurns,flipHinge,
        openAngle:tallyDoor?5*Math.PI/6:undefined,hingeDepth:deckFrameDoor?.0625:tallyDoor?1/32:0,parts:()=>leaf,outside:false,opened:false});
    }
  }
  const rooms=ship.rooms;
  const viewIds=modelIds.filter(id=>rooms.some(r=>r.module===id));
  for(const id of viewIds){
    const room=rooms.find(r=>r.module===id&&r.deck==='B2')??rooms.find(r=>r.module===id)!;
    const sight=(v:V3)=>add(room.pos,rotate(v,room.turns));
    const [l,,w]=ROOM_MODULES[id].size;
    views.push(id==='RM-S02'?{eye:sight([-1,1.25,0]),look:sight([-3,1.25,0])}:
      id==='CON-04'?{eye:add(room.pos,[-.12,1.3,0]),look:add(room.pos,[-.13,-2,0])}:
      id==='RM-L03'?{eye:sight([-6.9,4.8,4.72]),look:sight([.72,3.51,-.15])}:
      {eye:sight([-l*.38,1.45,w*.26]),look:sight([l*.15,1.34,0])});
  }
  for(const [index,room] of rooms.entries())for(const spec of placedSpecs(room,rooms)){
    const id=room.module;
    const piece={key:partKey(spec),parts:()=>makePart(spec)};
    const turns=room.turns;
    pieces.push({...piece,pos:room.pos,turns,outside:false});
    if(!room.junction&&spec.side==='interior'&&(id==='CON-02'||id==='CON-04'))
      mountPassageLamp(pieces,id,room.pos,turns,holdRandom((seed+index)^0x462ae)()<.35);
  }
  for(const [index,room] of ship.rooms.entries()){
    const {module:id,pos,turns}=room;
    const containerDoors=holdRandom(seed^0x8242a);
    if(id==='RM-L01')for(const slot of rollHoldContainers(4)){
      const prop=buildFreightContainer(slot.color,containerDoors()<.5);
      pieces.push({key:prop.model.id,pos:add(pos,rotate([slot.x,0,slot.z],turns)),
        turns:(turns+slot.turns)%4,parts:()=>prop,outside:false});
    }
    if(room.deck==='B2' && room.junction){
      const rng=holdRandom(seed+index);
      for(const site of b2LampSites(room.junction)){
        const lamp=buildCeilingLamp(rng()<.35);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns:0,outside:false,parts:()=>lamp});
      }
    }
    if(room.junction && Object.hasOwn(L0_JUNCTIONS,room.junction)){
      const rng=holdRandom(seed+index);
      for(const site of l0LampSites(room.junction as L0JunctionId)){
        const lamp=buildCeilingLamp(rng()<.33);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns:0,outside:false,parts:()=>lamp});
      }
    }
    if(room.junction && (Object.hasOwn(L1_JUNCTIONS,room.junction)||Object.hasOwn(L2_JUNCTIONS,room.junction))){
      const rng=holdRandom(seed+index);
      const turns=room.junction==='l1Foyer'||room.junction==='l1Cross'?1:0;
      for(const site of upperLampSites(room.junction as L1JunctionId|L2JunctionId)){
        const lamp=buildCeilingLamp(rng()<.33);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns,outside:false,parts:()=>lamp});
      }
      continue;
    }
    if(room.junction && Object.hasOwn(B1_JUNCTIONS,room.junction)){
      const rng=holdRandom(seed+index);
      for(const site of b1LampSites(room.junction as B1JunctionId)){
        const lamp=buildCeilingLamp(rng()<.33);
        pieces.push({key:lamp.model.id,pos:add(pos,site),turns:0,outside:false,parts:()=>lamp});
      }
    }
    if(id==='CON-02'||id==='CON-04')continue;
    const rng=holdRandom(seed+index);
    const large=id.startsWith('RM-L');
    const sites:V3[]=id==='RM-L02'?[[-4,7.75,-2.75],[-4,7.75,2.75],[0,7.75,-4.875],[4,7.75,-4.875]]:large?[-4,4].flatMap(x=>[-2.75,2.75].map(z=>[x,7.75,z] as V3)):
      [[id==='CON-03'?-3:id==='CON-01'?.625:.75,3.75,0]];
    for(const site of sites){
      const lamp=buildCeilingLamp(id!=='CON-01'&&rng()<.35);
      pieces.push({key:lamp.model.id,pos:add(pos,rotate(site,turns)),turns,outside:false,parts:()=>lamp});
    }
  }
  // Keep the lamp brackets in the bays between transverse frames. Each run
  // uses the same disconnected fixtures as the finished cabins.
  const lampWear=holdRandom(seed^0x462ae);
  for(const [z,stations] of [
    [0,[-35,-31.5]],[-1,[5.75,10.75,15.25,17.5]],[3.5,[16.75]],
    [-4.5,[23.25,27.25]],[4.5,[23.25,27.25]],
  ] as const){
    for(const x of stations){
      const lamp=buildCeilingLamp(lampWear()<.35);
      pieces.push({key:lamp.model.id,pos:[x,SHIP_SHELLS.B2.floor+3.75,z],turns:0,parts:()=>lamp,outside:false});
    }
  }
  const breachRoom=ship.rooms[ship.catwalk.room];
  views.push(
    {eye:[23.1,-26.35,-1.9],look:[24,-31.6,.65]},
    {eye:[22,-30.6,-1.8],look:[25,-32.5,.6]},
    {eye:[26.9,-34.3,-1.85],look:[23,-34,.9]},
    {eye:[-37.2,-34.15,.2],look:[-40,-33.4,-1.6]},
    {eye:add(breachRoom.pos,[1.1,5.1,3.3]),look:add(breachRoom.pos,[0,4.05,5.85])},
    {eye:[27.68,-30.51,-1.52],look:[35,-32.6,-.55]},
    {eye:[12.7,-34.5,-.25],look:[19,-34.3,2.8]},
    {eye:[ship.breach[0]-6,-24,-24],look:ship.breach}
  );
  const stations:Record<string,View>={
    polishV6:{eye:[-38.65,-26.65,.7],look:[-40,-25.43,0]},
    polishWing:{eye:[13,-23.15,11.8],look:[17.5,-20.52,7.45]},
    polishBoat:{eye:[43,-18.8,11.65],look:[43,-23.5,9]},
    polishBoatKeel:{eye:[40,-25.55,12.8],look:[43,-23.5,9]},
    polishStern:{eye:[50.6,-21.7,-8.4],look:[46.5,-21.9,-6]},
    polishMedicLight:{eye:[42.9,-22.35,-3.35],look:[41.1,-21.15,-4.8]},
    polishMedicGas:{eye:[45.1,-22.35,-2.1],look:[47.45,-21.9,-.5]},
    polishL0Buoy:{eye:[22.6,-26.4,-10.1],look:[25,-26.625,-8]},
    polishL1Buoy:{eye:[39.5,-22.45,6.65],look:[42,-23.18,7.91]},
    breachJoint:{eye:[-2.94,-34.82,-7.45],look:[1,-35.05,-7.43]},
    portJoint:{eye:[12.99,-19.01,-9.36],look:[12.99,-28,-9.58]},
    portCargoLines:{eye:[-.68,-17.29,-9.90],look:[-.46,-28,-9.90]},
    starboardCargoLines:{eye:[1.11,-20.50,5.28],look:[.89,-28,5.28]},
    portRailEye:{eye:[12.99,-26.5,-9.36],look:[18,-27,-11]},
    markedBoarding:{eye:[-20,-26.7,-12],look:[-20,-26.7,-8]},
    hullPort:{eye:[-9,-10,-77],look:[0,-30,0]},
    hullStarboard:{eye:[10,-10,77],look:[0,-30,0]},
    hullBow:{eye:[-68,-26,-15],look:[-43,-32,0]},
    hullStern:{eye:[64,-31,-11],look:[50,-33,0]},
    hullBreach:{eye:[ship.breach[0],-34.5,-17],look:[ship.breach[0],-34.5,-6]},
    hullBoarding:{eye:[-24,-25.5,-15],look:[-18,-28,-8]},
    weatherWalk:{eye:[14.6,-26.65,-6.9],look:[15,-28,1]},
    weatherUpper:{eye:[21,-15.5,-12],look:[30,-23,-6]},
    closeFacade:{eye:[26,-21.9,-7.65],look:[26,-21.9,-6]},
    closeStripe:{eye:[-14,-30.75,-12.35],look:[-14,-30.75,-9]},
    bottomReef:{eye:[-17,-34.75,-18],look:[-13,-36.5,-23]},
    b1Ladder:{eye:[-38.35,-30.58,.68],look:[-40.05,-31.88,-1.49]},
    b2Ladder:{eye:[-38.34,-34.59,.71],look:[-40.21,-34.03,-1.52]},
    b1Dorm:{eye:[6.38,-30.48,-2.05],look:[4.82,-30.6,-4.68]},
    b1Hall:{eye:[3.02,-31.44,-.44],look:[16,-30.05,.66]},
    b1Beams:{eye:[12.2,-30.91,-.33],look:[15.3,-28.33,1.18]},
    b1Grate:{eye:[-23,-29.06,3.99],look:[-28.67,-32.05,2.55]},
    b1Tally:{eye:[-6.86,-30.51,3.40],look:[-5.68,-30.37,6.63]},
    b1Stair:{eye:[26.82,-29.12,0],look:[34.18,-29.12,0]},
    b1StairSign:{eye:[23.3,-30.56,-1.6],look:[20.1,-30.15,-1.73]},
    b2StairSign:{eye:[23.3,-34.56,-1.6],look:[20.1,-34.15,-1.73]},
    b1Control:{eye:[47.91,-30.34,1.16],look:[41.25,-30.35,.3]},
    b1Engine:{eye:[41.05,-29.3,-4.58],look:[47.22,-30.33,-2.76]},
    b1BowSeam:{eye:[-28.17,-30.45,.35],look:[-30.5,-28.25,0]},
    b1LandingRail:{eye:[-29.13,-30.26,-3.53],look:[-29,-31.4,-1.4]},
    b1TallyFront:{eye:[-5.79,-29.83,2.15],look:[-6,-30.21,5]},
    b1TallyJamb:{eye:[-8.81,-29.74,3.04],look:[-6,-30.55,5.04]},
    b1TallySwing:{eye:[-6.3,-30.65,3.75],look:[-6,-30.65,5.02]},
    b1EngineWestPortal:{eye:[29.48,-31.33,-4.58],look:[27.35,-28.53,-4.55]},
    b1EngineEastPortal:{eye:[42.19,-30.91,-4.25],look:[44.65,-28.62,-4.46]},
    b1HallWest:{eye:[3.35,-30.3,.45],look:[2,-29.18,1.55]},
    b1HallEast:{eye:[17.45,-30.46,.12],look:[20.55,-29.5,.04]},
    b1Anchor:{eye:[-42.66,-29.72,.32],look:[-47.43,-30.44,0]},
    b1ChainWell:{eye:[-44.97,-29.28,.60],look:[-47.18,-31.11,2.13]},
    b1ChainPipe:{eye:[-45.66,-30.86,-.54],look:[-47.63,-29.05,-2.08]},
    b1Paint:{eye:[-33.30,-29.89,2.08],look:[-33.75,-30.43,6.79]},
    b1PaintBench:{eye:[-33.89,-30.16,5.36],look:[-30.83,-30.88,3.02]},
    b1PaintStock:{eye:[-32.71,-31.01,3.75],look:[-36.35,-30.02,4.81]},
    b1Damage:{eye:[-24.9,-29.77,5.49],look:[-21.20,-30.48,7.48]},
    b1DamageStores:{eye:[-22.72,-29.75,5.65],look:[-26.94,-30.62,7.31]},
    b1RescueWall:{eye:[-23.74,-30.73,5.45],look:[-24.34,-30.15,8.17]},
    b1CrewLounge:{eye:[24,-29.95,-3.47],look:[24,-31.0,-7.42]},
    b1CargoEastSeam:{eye:[2.26,-29.89,3.34],look:[2,-29.80,1.5]},
    b1CargoMidSeam:{eye:[-13.32,-29.57,1.97],look:[-14.1,-29,4.94]},
    b1StairGlazing:{eye:[25.16,-29.69,-2.41],look:[28,-30.2,0]},
    b1ControlGlazing:{eye:[39.78,-29.57,-.46],look:[44,-30.04,.42]},
    b1ControlTurn:{eye:[44.6,-29.1,-4.7],look:[49,-31.09,-4.45]},
    engineServiceJoin:{eye:[30.58,-29.68,-1.18],look:[33.5,-32.2,-2.64]},
    engineServiceSteps:{eye:[33.5,-30.37,-4.85],look:[33.5,-32.35,-2.63]},
    engineServiceLadder:{eye:[28.9,-34.05,-2.0],look:[31.6,-33.56,-2.21]},
    engineServiceOpposite:{eye:[30.4,-30.45,4.64],look:[34.65,-32.7,2.75]},
    engineControlDoor:{eye:[47,-30.45,-5.25],look:[47,-30.4,-3]},
    beamPair:{eye:[6.96,-35.63,-.61],look:[3.45,-33.32,1.25]},
    wallJoint:{eye:[18.14,-33.94,2.73],look:[20.45,-33.94,5.95]},
    engineCrown:{eye:[33,-29.79,-4.96],look:[36.4,-28.9,.7]},
    tornSill:{eye:[-8.57,-32.59,-9.48],look:[-5.5,-35.7,-5.9]},
    corridorRibs:{eye:[7.58,-34.45,-.95],look:[14,-33.1,-1.55]},
    stairFrame:{eye:[17.28,-33.38,1.73],look:[20.5,-34.3,-.1]},
    corridor:{eye:[3.5,-34.4,-1.25],look:[16,-34.3,-2]},
    secret:{eye:[-33.7,-34.45,.55],look:[-32,-34.6,-2.1]},
    v6:{eye:[-36.1,-34.45,.35],look:[-40.1,-33.9,-.85]},
    foreDoors:{eye:[-37.5,-34.45,-.1],look:[-30,-34.55,0]},
    rigging:{eye:[-41,-31.5,9],look:[-37,-34.7,5.4]},
    b2Archive:{eye:[5.65,-34.18,-3.46],look:[4.65,-34.76,-6.38]},
    b2Recorder:{eye:[4.8,-34.38,-4.05],look:[7.35,-34.8,-5.6]},
    b2Stores:{eye:[11.4,-34.08,-3.43],look:[10.03,-34.62,-6.38]},
    b2Supplies:{eye:[10.15,-34.37,-4.24],look:[13.26,-34.75,-5.12]},
    b2Wash:{eye:[17.65,-34.06,-3.47],look:[16.1,-34.81,-6.23]},
    b2Lockers:{eye:[17.15,-34.40,-5.52],look:[19.38,-34.86,-4.27]},
    b2Stalls:{eye:[16.68,-33.05,-4.15],look:[15.23,-35.57,-6.08]},
    b2ArchiveDoor:{eye:[5,-34.6,-1.75],look:[5,-34.8,-4]},
    b2StoresDoor:{eye:[11,-34.6,-1.75],look:[11,-34.8,-4]},
    b2WashDoor:{eye:[17,-34.6,-1.75],look:[17,-34.8,-4]},
    placeholders:{eye:[3.15,-34.35,.35],look:[11,-34.5,-3.1]},
    southTurn:{eye:[15,-34.4,.55],look:[20,-34.4,4.5]},
    northShortcut:{eye:[20.6,-34.5,-4.8],look:[27.4,-34.55,-4.5]},
    l0Top:{eye:[-6,17,2.5],look:[-6,-27,0]},
    l0Bow:{eye:[-29,-21,12],look:[-45,-26,0]},
    l0Under:{eye:[-4,-31.1,1],look:[-4,-23,2.5]},
    l0Cargo:{eye:[12,-23.5,11.8],look:[-10,-24,0]},
    l0Exit:{eye:[18.7,-26.5,-.7],look:[16,-25.5,0]},
    l0North:{eye:[31,-26.7,-6.4],look:[44,-26,-6.2]},
    l0Lounge:{eye:[40,-26.5,-2],look:[47,-26.6,-6.7]},
    l0Mess:{eye:[39,-26.4,1.1],look:[46,-26.8,5.2]},
    l0Cold:{eye:[31,-26.5,2.4],look:[31,-26.2,-3]},
    l0Kitchen:{eye:[21,-26.5,6.3],look:[32,-26.4,4.8]},
    l0GalleyRange:{eye:[29.7,-26.22,6.48],look:[24.5,-26.34,3.7]},
    l0GalleyPrep:{eye:[22.1,-26.2,4.65],look:[25.5,-26.95,7.38]},
    l0Pantry:{eye:[29.4,-26.4,4.55],look:[31.9,-26.65,7.43]},
    l0Pump:{eye:[-39.85,-26.42,-5.68],look:[-43.1,-26.92,-7.15]},
    l0FireStation:{eye:[-40.15,-26.48,-6.67],look:[-43.1,-26.78,-4.42]},
    l0Stair:{eye:[25.4,-26.3,-1.4],look:[20.5,-26.05,-2.1]},
    l0V5:{eye:[36,-23,0],look:[36,-31,.45]},
    l0V6:{eye:[-40.6,-26.65,-.4],look:[-38,-25.65,0]},
    l1Stair:{eye:[23.4,-22.5,-1.35],look:[20.15,-22.05,-2.2]},
    l1PortExit:{eye:[30.4,-22.4,-3.75],look:[31,-21.55,-6]},
    l1BoatExit:{eye:[40.3,-22.4,3.65],look:[41,-21.55,6]},
    l1MedicExit:{eye:[45.8,-22.4,-3.1],look:[48,-21.55,-3]},
    l2Stair:{eye:[23.4,-18.5,-1.35],look:[20.15,-18.05,-2.2]},
    l2PortExit:{eye:[17.7,-18.4,-3.65],look:[17,-17.55,-6]},
    l2WingExit:{eye:[16.4,-18.4,3.65],look:[17,-17.55,6]},
    l2RadarExit:{eye:[31.6,-18.4,-4.4],look:[34,-17.55,-4]},
    l2Window:{eye:[18.8,-18.25,.75],look:[-32,-22,0]},
    l2Bridge:{eye:[18.25,-18.1,3.65],look:[15.5,-19.28,-.38]},
    l2Radio:{eye:[21,-18.27,4.05],look:[25,-18.62,5.06]},
    l1Briefing:{eye:[29.2,-21.95,4.93],look:[33.5,-22.58,3.85]},
    l2Foredeck:{eye:[-18,-5,-39],look:[27,-19,0]},
    l2Overhead:{eye:[18,46,1],look:[16,-25,0]},
    l1StairCornerWest:{eye:[25.2,-22.4,-4.3],look:[28,-22.35,-3]},
    l1StairCornerEast:{eye:[30.8,-22.4,-3.65],look:[27.9,-22.35,-2.8]},
    l1FoyerNorth:{eye:[19,-22.4,-1],look:[20,-22.35,-3]},
    l1NorthFoyer:{eye:[22,-22.4,-4.65],look:[20,-22.35,-3]},
    l1FoyerSouth:{eye:[19,-22.4,.9],look:[20,-22.35,3]},
    l1SouthFoyer:{eye:[22,-22.4,4.6],look:[20,-22.35,3]},
    l1NorthWell:{eye:[35.4,-22.4,-3.5],look:[38,-22.35,-2]},
    l1CrossWell:{eye:[39.2,-22.4,-.5],look:[38,-22.35,-2]},
    l1CrossMedic:{eye:[39,-22.4,-2.3],look:[40,-22.35,0]},
    l1MusterMedic:{eye:[42.5,-22.4,1.5],look:[40,-22.35,0]},
    l1CrossBrief:{eye:[39.2,-22.4,-.4],look:[38,-22.35,2]},
    l1MusterBrief:{eye:[39.4,-22.4,4.6],look:[38,-22.35,2]},
    l2BridgeNorth:{eye:[18,-18.4,-1.5],look:[20,-18.35,-3]},
    l2NorthBridge:{eye:[22.6,-18.4,-4.3],look:[20,-18.35,-3]},
    l2StairCornerWest:{eye:[25.2,-18.4,-4.3],look:[28,-18.35,-3]},
    l2StairCornerEast:{eye:[30.8,-18.4,-3.65],look:[27.9,-18.35,-2.8]},
    cargo:{eye:[-8.27,-31.43,-.60],look:[-14,-34.6,-1.3]},
    breach:{eye:[-4.1,-33.7,-2.85],look:[-6.8,-34.3,-7.7]},
    workshop:{eye:[3.0,-34.5,2.95],look:[7,-34.65,2.50]},
    battery:{eye:[12,-34.5,-.85],look:[12,-34.5,2.2]},
    engine:{eye:[24.55,-34.55,4.86],look:[32,-34.48,3.75]},
    portEngine:{eye:[26.2,-34.55,-4.3],look:[32,-34.48,-3.8]},
    b1TallyDesk:{eye:[-4.48,-29.78,7.78],look:[-6.83,-30.96,5.43]},
    b1TallyPlan:{eye:[-6.82,-30.43,5.90],look:[-5.86,-30.52,8.18]},
    b1TallyInstruments:{eye:[-5.62,-30.74,6.30],look:[-7.30,-31.05,5.43]},
    b1WashStalls:{eye:[7.35,-29.26,5.87],look:[3.95,-31.0,7.91]},
    b1WashBasins:{eye:[4.53,-30.52,7.04],look:[6.87,-30.81,5.36]},
    b1WashAisle:{eye:[2.55,-30.70,6.49],look:[7.03,-30.59,6.35]},
    b1EcrConsole:{eye:[48.64,-29.82,-1.97],look:[44.99,-30.98,1.32]},
    b1EcrSwitchboard:{eye:[45.65,-30.59,-1.91],look:[49.46,-30.37,.98]},
    b1EcrLog:{eye:[47.50,-30.24,-.47],look:[46.97,-30.76,3.58]},
  };
  views.push(...Object.values(stations));
  views.push({eye:[-43,-3,-87],look:[0,-26,0]});
  return {pieces,views,ship,viewIds,stationIds:Object.keys(stations)};
}

type Config={meshes:Record<string,string>;materials:string[];deckMaterial:string;decals:Record<string,{mesh:string;mat:string}>};
export const preview:Plugin.Object<Config>={
  name:'salvage/freighter-preview',inject:['world','assets','salvagePlayer','gameScene','gameHost'],
  async apply(ctx,config){
    const {world,assets,salvagePlayer:player}=ctx;
    if(!assets) throw new Error('Freighter preview requires assets');
    await ctx.plugin(combatLabView,{}).await();
    const readLabParams=(search:string)=>{
      const q=new URLSearchParams(search);
      const inspection=q.get('room-lab')==='2.5';
      const heavy=q.get('room-lab')==='2.5b';
      const breach=q.get('room-lab')==='2.5c';
      const mediumLab=q.get('room-lab')==='2.5d', smallLab=q.get('room-lab')==='2.5e';
      const finale=q.get('room-lab')==='2.5f';
      const preset=inspection||heavy||breach||mediumLab||smallLab||finale||['l0','containers','combat','monsters','arena','ai'].includes(q.get('room-lab')??'');
      const text=q.get('seed');
      if(q.has('room-lab') && text!==null && (!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))) throw new Error('Invalid room-lab seed');
      const seed=text===null?Math.floor(Math.random()*0x100000000):Number(text);
      return {query:q,inspection,heavy,breach,mediumLab,smallLab,finale,preset,seed};
    };
    let {query,inspection,heavy,breach,mediumLab,smallLab,finale,preset,seed}=readLabParams(globalThis.location?.search??'');
    const camera=resolveGameEntity(world,ctx.gameScene,'camera'), fog=resolveGameEntity(world,ctx.gameScene,'fog');
    const sun=resolveGameEntity(world,ctx.gameScene,'sun'),sky=resolveGameEntity(world,ctx.gameScene,'ambient');
    const assetsApi=assets;
    type Mesh=ReturnType<Awaited<ReturnType<typeof assets.load<'mesh'>>>['unwrap']>;
    type Material=ReturnType<Awaited<ReturnType<typeof assets.load<'material'>>>['unwrap']>;
    await ctx.effect(async function*(){
      let arrangement:{pieces:Piece[]; views:View[];viewIds?:RoomModuleId[];stationIds?:string[]}|undefined, view=0, active=false,disposed=false,busy=false,failure:unknown,ready=false;
      world.insertResource('salvage/ship-ai-layout',(seed:number)=>shipGallery(shipLayout(seed)));
      yield ()=>world.removeResource('salvage/ship-ai-layout');
      const seals:EntityHandle[]=[];
      const releaseSeals=()=>{for(const body of seals.splice(0))world.despawn(body).unwrap();};
      let shipAI:ShipAI|undefined;
      const logicalDoor=(p:Piece)=>shipAI?.gallery.doors.find(d=>d.hinged&&len3(d.pos,add(p.framePos??p.pos,[originX,0,0]))<.1);
      let stopMonsterMist: (() => void) | undefined;
      const materials:Material[]=[];
      let deckMaterial:Material|undefined;
      const decalAssets=new Map<string,{mesh:Mesh;mat:Material}>();
      const mounted=new Map<Piece,{mesh:Mesh;entities:EntityHandle[];doorSolids?:EntityHandle[]}>();
      // Draw the complete box canyon from above. Only nearby boxes need individual steel colliders.
      const nearbyPhysics=new Map<Piece,{create:()=>EntityHandle[];distance:()=>number;bodies:EntityHandle[]}>();
      const gap=(p:Piece)=>Math.hypot(p.pos[0]+originX-player.position[0],p.pos[1]-player.position[1],p.pos[2]-player.position[2]);
      const swings=new Map<Piece,(dt:number)=>void>();
      const doorDistance=(p:Piece)=>{
        const [x,y,z]=p.framePos??p.pos;
        return Math.hypot(x+originX-player.position[0],y+1.10-player.position[1],z-player.position[2]);
      };
      const unregister=ctx.gameHost?.gameProjection?.registerRead({id:'freighter',title:'Freighter inspection',
        read:()=>({seed,view,active,ready,mounted:mounted.size,opened:arrangement?.pieces.filter(p=>p.opened).length??0})});
      if(unregister)yield unregister;
      const release=(p:Piece)=>{
        const entry=mounted.get(p)!;
        swings.delete(p);
        const freight=nearbyPhysics.get(p);
        if(freight){for(const body of freight.bodies)world.despawn(body).unwrap();nearbyPhysics.delete(p);}
        if(entry.doorSolids){for(const body of entry.doorSolids.splice(0))world.despawn(body).unwrap();}
        for(const e of entry.entities) world.despawn(e).unwrap();
        assetsApi.release(entry.mesh).unwrap();
        mounted.delete(p);
      };
      function jump(index:number,{eye,look}:View=arrangement!.views[index]){
        view=index;ready=false;
        const debug=world.getResource<{place:(p:V3,yaw:number,pitch:number)=>void}>('salvage/debug');
        const dx=look[0]-eye[0],dz=look[2]-eye[2];
        debug.place(add(eye,[originX,0,0]),Math.atan2(dx,-dz),Math.atan2(look[1]-eye[1],Math.hypot(dx,dz)));
      }
      async function load(p:Piece){
        if(!materials.length){
          for(const guid of config.materials){
            const handle=(await assetsApi.load(assetsApi.parseGuid(guid),'material')).unwrap();
            if(disposed){assetsApi.release(handle).unwrap();return;}
            materials.push(handle);
          }
        }
        if((p.plates||p.deckSize)&&deckMaterial===undefined)deckMaterial=(await assetsApi.load(assetsApi.parseGuid(config.deckMaterial),'material')).unwrap();
        const mesh=(await assetsApi.load(assetsApi.parseGuid(config.meshes[p.key]),'mesh')).unwrap();
        if(disposed||!active){assetsApi.release(mesh).unwrap();return;}
        const half=p.key.endsWith('-b')?1:.8125;
        const travel=p.openAngle??Math.PI/2;
        const shared=p.opened!==undefined?logicalDoor(p):undefined;
        let progress=shared?shared.progress:p.opened?1:0;
        const openAngle=progress*travel;
        const hingeSign=p.flipHinge?-1:1;
        let pivot=add(p.pos,rotate(doorCenterOffset(half,openAngle,p.hingeDepth??0,p.flipHinge),p.turns));
        const entities:EntityHandle[]=[],parts=p.parts();
        let yaw=(p.yaw??-p.turns*Math.PI/2)+hingeSign*openAngle;
        let quat=[0,Math.sin(yaw/2),0,Math.cos(yaw/2)];
        const position=(v:V3)=>[originX+pivot[0]+v[0]*Math.cos(yaw)+v[2]*Math.sin(yaw),
          pivot[1]+v[1],pivot[2]-v[0]*Math.sin(yaw)+v[2]*Math.cos(yaw)];
        mounted.set(p,{mesh,entities});
        if(p.deckSize){
          const pos=add(p.pos,[originX,0,0]);
          entities.push(world.spawn({component:Transform,data:{pos,scale:p.deckSize}},
            {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{materials:[deckMaterial!]}}).unwrap());
          entities.push(world.spawn({component:Transform,data:{pos}},
            {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
            {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:p.deckSize.map(n=>n/2)}}).unwrap());
          return;
        }
        if(p.plates){
          for(const plate of p.plates)entities.push(world.spawn(
            {component:Transform,data:{pos:add(plate.pos,[originX,0,0]),scale:plate.size}},
            {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{materials:[deckMaterial!]}},
            {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
            {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:[.5,.5,.5]}}).unwrap());
          return;
        }
        const matteCabin=/^rm-m0[234]\//.test(p.key) ||
          (mediumLab && (p.key.startsWith('ceiling-lamp') || p.key.startsWith('inspection-door')));
        entities.push(world.spawn({component:Name,data:{value:`Freighter ${p.key}`}},
          {component:Transform,data:{pos:position([0,0,0]),quat:p.meshQuat??quat}},
          {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{
            materials:matteCabin ? materials.map(()=>materials[0]) : [...materials]}}).unwrap());
        if(p.exhibit) attachContainerPart(world,entities[0],p.exhibit.kind,p.exhibit.part);
        const moving:{entity:EntityHandle;local:V3;heading:number}[]=[];
        if(p.opened!==undefined)moving.push({entity:entities[0],local:[0,0,0],heading:0});
        const spawnSolids=(asDoor=false)=>parts.solids.map(({min,max})=>{
          const local:V3=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
          return world.spawn({component:Transform,data:{pos:position(local),quat}},
            {component:RigidBody,data:{type:asDoor?RigidBodyTypeValue.kinematic:RigidBodyTypeValue.static}},
            {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:max.map((n,i)=>(n-min[i])/2)}}).unwrap();
        });
        const doorSolids:EntityHandle[]=[];
        const syncDoorSolids=(closed:boolean)=>{
          if(closed&&!doorSolids.length)doorSolids.push(...spawnSolids(true));
          else if(!closed&&doorSolids.length){for(const body of doorSolids.splice(0))world.despawn(body).unwrap();}
        };
        if(p.opened!==undefined){
          mounted.get(p)!.doorSolids=doorSolids;
          syncDoorSolids(!((shared?shared.opened:p.opened)||progress>.05));
        }else if(p.outside && /^(seabed-|b2-|freeboard-|l0-freight-)/.test(p.key)){
          // Hull strips and mud tiles have off-centre origins. Keep the exact
          // solids active around the diver, even at a neighbouring tile corner.
          const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
          for(const {min,max} of parts.solids)for(let i=0;i<3;i++){
            low[i]=Math.min(low[i],min[i]);high[i]=Math.max(high[i],max[i]);
          }
          const distance=p.key.startsWith('l0-freight-')?()=>gap(p):()=>Math.hypot(...player.position.map((v,i)=>{
            const q=v-p.pos[i]-(i===0?originX:0);return Math.max(low[i]-q,0,q-high[i]);
          }));
          nearbyPhysics.set(p,{create:spawnSolids,distance,bodies:distance()<9?spawnSolids():[]});
        }else entities.push(...spawnSolids());
        if(p.opened!==undefined)swings.set(p,dt=>{
          if(shared)p.opened=shared.opened;
          const openedNow=shared?shared.opened:!!p.opened;
          const target=shared?shared.progress:openedNow?1:0;
          syncDoorSolids(!(openedNow||progress>.05||target>.05));
          if(progress===target)return;
          const next=shared?target:progress+Math.sign(target-progress)*Math.min(dt/.25,Math.abs(target-progress));
          const ease=(t:number)=>travel*t*t*(3-2*t);
          const depth=p.hingeDepth??0;
          progress=next;
          syncDoorSolids(!(openedNow||progress>.05));
          const angle=ease(next);
          pivot=add(p.pos,rotate(doorCenterOffset(half,angle,depth,p.flipHinge),p.turns));
          yaw=(p.yaw??-p.turns*Math.PI/2)+hingeSign*angle;
          quat=[0,Math.sin(yaw/2),0,Math.cos(yaw/2)];
          for(const {entity,local,heading} of moving){
            const a=(yaw+heading)/2;
            world.set(entity,Transform,{pos:position(local),quat:heading?[0,Math.sin(a),0,Math.cos(a)]:quat}).unwrap();
          }
        });
        for(const l of parts.model.lights??[]) entities.push(world.spawn({component:Transform,data:{pos:position(l.at)}},
          {component:PointLight,data:{intensity:l.intensity,color:lightColor(l.color),range:l.range}}).unwrap());
        for(const d of parts.decals){
          if(!decalAssets.has(d.decal)){
            const refs=config.decals[d.decal];
            const dm=(await assetsApi.load(assetsApi.parseGuid(refs.mesh),'mesh')).unwrap();
            const material=await assetsApi.load(assetsApi.parseGuid(refs.mat),'material');
            if(!material.ok){assetsApi.release(dm).unwrap();throw material.error;}
            if(disposed){assetsApi.release(dm).unwrap();assetsApi.release(material.value).unwrap();return;}
            decalAssets.set(d.decal,{mesh:dm,mat:material.value});
          }
          if(!mounted.has(p))return;
          const decal=decalAssets.get(d.decal)!,angle=(yaw+d.yaw)/2;
          entities.push(world.spawn({component:Transform,data:{pos:position(d.pos),quat:[0,Math.sin(angle),0,Math.cos(angle)]}},
            {component:MeshFilter,data:{assetHandle:decal.mesh}},{component:MeshRenderer,data:{materials:[decal.mat]}}).unwrap());
          if(p.opened!==undefined)moving.push({entity:entities[entities.length-1],local:d.pos,heading:d.yaw});
        }
      }
      world.addSystem(Update,{name:'salvage-freighter-lab',
        after:preset?[FixedUpdate,'salvage-input']:[FixedUpdate,'salvage-input','salvage-camera'],
        before:preset?['salvage-camera']:[],queries:[],fn(){
        if(failure) throw failure;
        if(!player.roomLab){
          if(active){
            active=false;
            if(shipAI){releaseSeals();shipAI=undefined;arrangement=undefined;}
            if (stopMonsterMist) { stopMonsterMist(); stopMonsterMist=undefined; arrangement=undefined; }
            for(const p of mounted.keys())release(p);
          }
          return;
        }
        if(!active){
          if(player.roomLabSearch) ({query,inspection,heavy,breach,mediumLab,smallLab,finale,preset,seed}=readLabParams(player.roomLabSearch));
          const deckGallery=query.get('room-lab')==='l0';
          const containers=query.get('room-lab')==='containers';
          const monsters=query.get('room-lab')==='monsters';
          if (monsters) {
            const gallery=monsterGallery();
            arrangement=gallery;
            const origins=gallery.mistOrigins.map(pos=>add(pos,[originX,0,0]));
            const visorOrigins=gallery.visorOrigins.map(pos=>add(pos,[originX,0,0]));
            const bubbleSites=gallery.bubbleSites.map(sites=>sites.map(pos=>add(pos,[originX,0,0])));
            const mist=ctx.plugin(monsterLabView,{origins,visorOrigins,bubbleSites});
            void mist.await().catch(error=>{failure=error;});
            stopMonsterMist=()=>{void mist.dispose();};
          }
          if(query.get('room-lab')==='ai'){
            shipAI=world.getResource<ArenaSandbox>('salvage/combat-lab').arena.ship!;
            arrangement=shipAI.gallery;seed=player.roomLabSeed;
            for(const {min,max} of shipAI.gallery.seals){
              seals.push(world.spawn({component:Transform,data:{pos:min.map((v,i)=>(v+max[i])/2)}},
                {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
                {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:min.map((v,i)=>(max[i]-v)/2)}}).unwrap());
            }
          }
          arrangement??=query.get('room-lab')==='combat'?combatGallery():query.get('room-lab')==='arena'?arenaGallery():containers?containerGallery():deckGallery?l0DeckGallery():finale?finaleInspectionLayout(seed):smallLab?smallInspectionLayout(seed):mediumLab?mediumInspectionLayout(seed):breach?breachInspectionLayout(seed):heavy?heavyInspectionLayout(seed):inspection?inspectionLayout():shipLayout(seed);active=true;player.roomLabSeed=seed;
          const requested=query.get('room');
          if (monsters) jump(-1,MONSTER_OVERVIEW);
          else if (containers) jump(3);
          else if (deckGallery) jump(Math.max(0,arrangement.stationIds!.indexOf(query.get('station')??'containers')));
          else if (inspection) jump(-1,{eye:[-11.65,-23.74,.22],look:[-4.5,-23.74,.22]});
          else if(!preset&&query.has('station')&&arrangement.stationIds!.includes(query.get('station')!))
            jump(arrangement.viewIds!.length+9+arrangement.stationIds!.indexOf(query.get('station')!));
          else jump(requested===null||preset?0:arrangement.viewIds!.indexOf(requested as RoomModuleId)+1);
        }
        const input=world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY).keyboard;
        const n=arrangement!.views.length;
        // 木桩靶场与实怪场：数字键、F、PageUp/Down 都归战斗沙盒，不做机位跳转。
        const combat=!!shipAI||query.get('room-lab')==='combat'||query.get('room-lab')==='arena';
        if(!combat && input.justPressedCode('PageDown'))jump((view+1)%n);
        if(!combat && input.justPressedCode('PageUp'))jump(view===-1 && query.get('room-lab')==='monsters' ? n-1 : (view+n-1)%n);
        if(!preset){
          if(input.justPressedCode('Digit0'))jump(n-1);
          for(let i=0;i<8;i++)if(input.justPressedCode('F'+(i+2)))jump(arrangement!.viewIds!.length+1+i);
        }
        for(let i=0;i<(query.get('room-lab')==='containers'?7:preset?6:5);i++)
          if(!combat && input.justPressedCode(`Digit${i+1}`))jump(!preset&&i===1?arrangement!.viewIds!.indexOf('RM-L03')+1:i);
        const shipX=player.position[0]-originX, y=player.position[1];
        const bridgeLookout=!preset&&y>-19.0&&y<-16&&shipX>=13.5&&shipX<=20&&Math.abs(player.position[2])<=11;
        const exterior=y>-17||bridgeLookout;
        const air=airAt('dive',player.position[1],player.nightVision);
        world.set(camera,Camera,{far:exterior?155:air.far,clearColor:[...air.color,1],exposure:air.exposure}).unwrap();
        world.set(fog,Fog,{near:exterior?47:air.fogNear,far:exterior?155:air.fogFar,color:air.color}).unwrap();
        world.set(sun,DirectionalLight,{intensity:air.sun,color:air.sunColor,castShadow:air.castShadow}).unwrap();
        world.set(sky,Skylight,{intensity:air.sky,color:air.skyColor,groundColor:air.groundColor}).unwrap();
        for(const physics of nearbyPhysics.values()){
          const distance=physics.distance();
          if(distance<9&&!physics.bodies.length)physics.bodies=physics.create();
          else if(distance>12&&physics.bodies.length){
            for(const body of physics.bodies)world.despawn(body).unwrap();
            physics.bodies=[];
          }
        }
        if((!combat||shipAI) && input.justPressedCode('KeyF')){
          const nearby=[...swings.keys()].filter(p=>doorDistance(p)<=3).sort((a,b)=>doorDistance(a)-doorDistance(b))[0];
          if(nearby){const d=logicalDoor(nearby);if(d&&!d.locked)d.opened=!d.opened;else if(!d)nearby.opened=!nearby.opened;}
        }
        const dt=world.getResource(Time).delta;
        for(const animate of swings.values())animate(dt);
        const range=(p:Piece)=>shipAI?55:(combat||query.get('room-lab')==='l0'||query.get('room-lab')==='containers'||query.get('room-lab')==='monsters')?35:heavy||breach||mediumLab||smallLab||finale?48:(p.outside||exterior&&p.pos[1]>=SHIP_SHELLS.L0.floor)?(exterior?160:47):p.key.startsWith('rm-l')?48:21;
        for(const p of mounted.keys())if(gap(p)>range(p)+5)release(p);
        if(busy)return;
        const next=arrangement!.pieces.filter(p=>!mounted.has(p)&&gap(p)<=range(p)).sort((a,b)=>gap(a)-gap(b))[0];
        ready=!next;
        if(next){busy=true;void load(next).catch(e=>{failure=e;}).finally(()=>{busy=false;});}
      }}).unwrap();
      yield ()=>{
        releaseSeals();disposed=true;world.removeSystem(Update,'salvage-freighter-lab').unwrap();
        for(const p of mounted.keys())release(p);
        for(const m of materials)assetsApi.release(m).unwrap();
        if(deckMaterial!==undefined)assetsApi.release(deckMaterial).unwrap();
        for(const d of decalAssets.values()){assetsApi.release(d.mesh).unwrap();assetsApi.release(d.mat).unwrap();}
      };
    });
  },
};
export default definePack({schemaVersion:'2.0.0',packageId:PACKAGE_IDS.preview,plugins:true,build(){
  const meshes:Record<string,{$asset:string}>={};
  const sceneryMeshes: Record<string,MeshAsset>={};
  for(const {model} of [...COMBAT_SCENERY,...MONSTER_SCENERY,...ARENA_SCENERY]){
    const key='mesh/'+model.id;
    const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
    if(!mesh.ok)return mesh;
    sceneryMeshes[key]=mesh.value;
    meshes[model.id]={$asset:ref('preview',key)};
  }
  for(const key of LAB_MESH_KEYS) meshes[key]={$asset:ref('models',key)};
  for(const key of Object.keys(MONSTER_MESHES)) meshes[key]={$asset:ref('models',key)};
  const gauge=heightGauge().model;
  const gaugeMesh=voxelMeshAsset(meshVoxels(voxelizeModel(gauge),gauge.unit*SEAM_OVERLAP));
  if(!gaugeMesh.ok)return gaugeMesh;
  meshes[gauge.id]={$asset:ref('preview',`mesh/${gauge.id}`)};
  for(const p of containerGallery().pieces) if(p.meshQuat) meshes[p.key]={$asset:ref('models',p.key)};
  for(const key of Object.keys(l0DeckModels)) meshes[key]={$asset:ref('topsides',`mesh/${key}`)};
  for(const id of modelIds)for(const spec of [...roomSpecs(id),...shipSpecs(id)]){
    const key=partKey(spec);meshes[key]={$asset:ref(groupOf(id),`mesh/${key}`)};
  }
  for(const group of ['junctions','small'] as const)for(const {key} of sharedDoorMeshes(group))
    meshes[key]={$asset:ref(group,`mesh/${key}`)};
  for(const key of [...holdColors.flatMap(c=>['open','closed'].map(state=>`hold-${c}-${state}`)),
    'ceiling-lamp-intact','ceiling-lamp-broken'])meshes[key]={$asset:ref('freight',`mesh/${key}`)};
  for(const id of smallLabIds)for(const {side} of ROOM_MODULES[id].sockets)for(let style=0;style<4;style++){
    const {key}=smallFrame(id,side,style);
    meshes[key]={$asset:ref('small',`mesh/${key}`)};
  }
  for(const h of BREACH_HOLD_X.flatMap(x=>hullPieces(x)))meshes[h.key]={$asset:ref(h.group,`mesh/${h.key}`)};
  for(const key of INSPECTION_DOOR_KEYS)meshes[key]={$asset:ref('roomLab',`mesh/${key}`)};
  meshes['ship-reducer']={$asset:ref('roomLab','mesh/ship-reducer')};
  meshes['reducer']={$asset:ref('roomLab','mesh/reducer')};
  for(const {key} of INSPECTION_SECTIONS)meshes[key]={$asset:ref('roomLab',`mesh/${key}`)};
  meshes['control-chest']={$asset:ref('voxels','mesh/sample/chest-gold')};
  meshes.plate={$asset:ref('geometry','mesh/box')};
  return ok({...sceneryMeshes,[`mesh/${gauge.id}`]:gaugeMesh.value,'plugin/room-lab':{kind:'plugin',module:{specifier:'./freighter-preview.pack.ts',export:'preview'},
    config:{meshes,deckMaterial:{$asset:ref('materials','material/floor')},materials:VOXEL_MATERIALS.map(name=>({$asset:ref('materials',`material/${name}`)})),
      decals:Object.fromEntries(DECALS.map(({id})=>[id,{mesh:{$asset:ref('decals',`mesh/${id}`)},mat:{$asset:ref('decals',`material/${id}`)}}]))}}});
}});
