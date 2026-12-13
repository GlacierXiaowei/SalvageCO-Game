import { definePack } from '@forgeax/engine/pack/source';
import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import { INPUT_SNAPSHOT_RESOURCE_KEY, type InputSnapshot } from '@forgeax/engine/input';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import type { Plugin } from '@forgeax/engine/plugin';
import { Camera, CameraView, DirectionalLight, Fog, MeshFilter, MeshRenderer, PointLight, RectAreaLight, Skylight, SpotLight, VolumetricFog, VolumetricFogSamplingValue } from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import { ok, type MeshAsset } from '@forgeax/engine/types';
import { FREIGHTER_PREVIEW_X as originX, BREACH_HOLD_X, ROOM_MODULES, type RoomModuleId, type Side } from '../src/data/room-modules.ts';
import { ROOM_GROUPS, makePart, partKey, roomSpecs, shipSpecs } from '../src/data/freighter-parts.ts';
import { LOBBY_CAMERAS, LOBBY_MOUNTS, LOBBY_SUB } from '../src/data/lobby-layout.ts';
import { evalLobbyCameraPose, LOBBY_STATIONS, lobbyCameraNow, sampleLobbyCameraTween } from '../src/logic/lobby-camera.ts';
import { HUB_CHUNKS, HUB_ASSETS } from '../src/data/hub-model.ts';
import { SLOT_ANCHOR, SLOT_PIVOT } from '../src/data/lobby/treasure-potential.ts';
import { intactPortModels, hullPieces, sub } from '../src/data/freighter-model.ts';
import { LAB_MESH_KEYS, MONSTER_MESHES } from '../src/data/game-models.ts';
import { combatGallery, COMBAT_SCENERY } from '../src/data/combat-gallery.ts';
import { arenaGallery, ARENA_SCENERY } from '../src/data/arena-gallery.ts';
import { monsterLabView } from '../src/view/monster-lab-view.ts';
import { combatLabView } from '../src/view/combat-lab-view.ts';
import type { ArenaSandbox } from '../src/logic/monster-arena.ts';
import { itemGallery, collectibleRadius, ITEM_VIEW, ITEM_ROWS, ROW_SIZE } from '../src/data/item-gallery.ts';
import { COLLECTIBLES } from '../src/data/collectible-models.ts';
import { collectibleAssetRefs } from './collectibles.pack.ts';
import { collectibleFx, type ItemRefs } from '../src/view/collectible-fx.ts';
import { containerGallery, heightGauge } from '../src/data/container-gallery.ts';
import { monsterGallery, MONSTER_SCENERY, MONSTER_OVERVIEW } from '../src/data/monster-gallery.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { l0DeckGallery, l0DeckModels } from '../src/data/l0-deck-assets.ts';
import { collisionLab, shipCollisionViews } from '../src/data/collision-lab.ts';
import { CEILING_UV_LAMP, withoutCabinLocker, RoomParts, labReducer } from '../src/data/room-models.ts';
import { lightColor } from '../src/data/palette.ts';
import { VOXEL_SAMPLES } from '../src/data/voxel-samples.ts';
import { DECALS } from '../src/data/decals.ts';
import { airAt, isInsideShip } from '../src/logic/atmosphere.ts';
import type { V3 } from '../src/data/voxel-shapes.ts';
import { VOXEL_MATERIALS, voxelMeshAsset, SEAM_OVERLAP } from './voxels.pack.ts';
import { PACKAGE_IDS, assetGuid, guidText } from './shared/asset-refs.ts';
import { resolveGameEntity } from './shared/scene-refs.ts';
import { INSPECTION_DOOR_KEYS, INSPECTION_SECTIONS, FRAME_COUNT, finaleRoomIds, inspectionDoor, inspectionRoom, rawDoorWall, sharedDoorMeshes, smallFrame, smallLabIds } from './room-lab.pack.ts';
import { buildCeilingLamp, buildFreightContainer, holdRandom, rollHoldContainers, holdColors } from '../src/data/room-models.ts';
import { add, rotate, modelIds, mountPassageLamp, sharedFramePiece, shipLayout, type Piece, type View } from '../src/logic/freighter-layout.ts';
export { shipLayout, doorCenterOffset } from '../src/logic/freighter-layout.ts';
import { createFreighterStream, divePieceRange, type Config } from '../src/view/freighter-streamer.ts';
import { hullChunk } from '../src/view/freighter-batches.ts';
import { createCollisionWireframe } from '../src/view/collision-wireframe.ts';
import {
  TUTORIAL_CHUNK_REFS, TUTORIAL_GATES, TUTORIAL_HATCH_PLUG, TUTORIAL_SAFE_ROOM_LAMPS, TUTORIAL_SAFE_ROOM_LAMP_PARTS, TUTORIAL_SUB, tutorialShipSolids,
  tutorialDoorPose, type TutorialGateId,
} from '../src/data/tutorial-ship.ts';

const roomGroups=Object.entries(ROOM_GROUPS) as [keyof typeof ROOM_GROUPS,readonly RoomModuleId[]][];
const groupOf=(id:RoomModuleId)=>roomGroups.find(([,ids])=>ids.includes(id))![0];
const ref=(group:keyof typeof PACKAGE_IDS,key:string)=>guidText(assetGuid(PACKAGE_IDS[group],key));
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
function drawVariants(seed:number,count:number){
  const first=Math.floor(holdRandom(seed)()*count);
  const second=Math.floor(holdRandom(seed+1)()*(count-1));
  return [first,second+(second>=first?1:0)];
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

function lobbyGallery(){
  const piece=(key:string,pos:V3,parts=()=>new RoomParts(key),yaw?:number):Piece=>({key,pos,yaw,turns:0,outside:false,parts});
  const pieces=HUB_CHUNKS.filter(({id})=>id!=='research-helix'&&id!=='treasure-lever').map(c=>piece('hub-'+c.id,c.pos,c.build,(c as {yaw?:number}).yaw));
  pieces.push(piece(LOBBY_SUB.key,LOBBY_SUB.start,sub));
  for(const mount of LOBBY_MOUNTS)for(const {key,pos} of mount.parts)pieces.push(piece(key,pos));
  return {pieces,views:Object.values(LOBBY_CAMERAS).map(({pos:eye,target:look})=>({eye,look}))};
}
export const preview:Plugin.Object<Config & {itemRefs:ItemRefs; itemRadii:number[]; lobbyWater:string[]; lobbyFogDensity:string; dnaTank:{mesh:string;mat:string}; dnaHelixMesh:string; slotCrt:{mesh:string;mat:string}}>={
  name:'salvage/freighter',inject:['world','assets','salvagePlayer','gameScene','gameHost'],
  async apply(ctx,config){
    const {world,assets,salvagePlayer:player}=ctx;
    if(!assets) throw new Error('Freighter preview requires assets');
    if(player.roomLab) await ctx.plugin(combatLabView,{}).await();
    const readLabParams=(search:string)=>{
      const q=new URLSearchParams(search);
      const inspection=q.get('room-lab')==='2.5';
      const heavy=q.get('room-lab')==='2.5b';
      const breach=q.get('room-lab')==='2.5c';
      const mediumLab=q.get('room-lab')==='2.5d', smallLab=q.get('room-lab')==='2.5e';
      const finale=q.get('room-lab')==='2.5f';
      const preset=inspection||heavy||breach||mediumLab||smallLab||finale||['lobby','l0','collision','containers','items','combat','monsters','arena','ai'].includes(q.get('room-lab')??'');
      const text=q.get('seed');
      if(q.has('room-lab') && text!==null && (!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))) throw new Error('Invalid room-lab seed');
      const seed=text===null?Math.floor(Math.random()*0x100000000):Number(text);
      return {query:q,inspection,heavy,breach,mediumLab,smallLab,finale,preset,seed};
    };
    let {query,inspection,heavy,breach,mediumLab,smallLab,finale,preset,seed}=readLabParams(player.roomLabSearch??globalThis.location?.search??'');
    const camera=resolveGameEntity(world,ctx.gameScene,'camera'), fog=resolveGameEntity(world,ctx.gameScene,'fog');
    const lobbyPreview=query.get('room-lab')==='lobby' && player.session.screen==='base';
    const lobby=player.sceneMode==='lobby'||lobbyPreview;
    const sun=resolveGameEntity(world,ctx.gameScene,'sun'),sky=resolveGameEntity(world,ctx.gameScene,'ambient');
    let appliedShortSide: number | undefined;
    const syncCameraView = () => {
      if (!world.hasComponent(camera, Camera) && !world.hasComponent(camera, CameraView)) return;
      const target = world.hasResource('salvage/render-scale')
        ? world.getResource<{ maxRenderShortSide: number }>('salvage/render-scale').maxRenderShortSide
        : 1080;
      if (target === appliedShortSide) return;
      if (world.hasComponent(camera, CameraView)) {
        world.set(camera, CameraView, { maxRenderShortSide: target }).unwrap();
        appliedShortSide = target;
      } else if (world.components.resolve(CameraView.name) === CameraView) {
        world.addComponent(camera, { component: CameraView, data: { maxRenderShortSide: target } }).unwrap();
        appliedShortSide = target;
      }
    };
    await ctx.effect(async function*(){
      syncCameraView();
      type Layout={pieces:Piece[];views:View[];viewIds?:RoomModuleId[];stationIds?:string[]};
      let arrangement:Layout|undefined,view=0,failure:unknown;
      let stream:ReturnType<typeof createFreighterStream>|undefined;
      let lobbyPiecesMounted=0;
      const collisionDebug=query.get('room-lab')==='collision'||query.get('collision-debug')==='1';
      let showCollision=collisionDebug&&query.get('collision-lines')==='1';
      let wireframe:ReturnType<typeof createCollisionWireframe>|undefined, legacyCargo=false;
      let collisionStats={cargoBodies:0,otherBodies:0,edges:0};
      const tutorialEntities: EntityHandle[] = [];
      const tutorialHandles: number[] = [];
      const gateBodies = new Map<TutorialGateId, EntityHandle>();
      let doorLeaf: EntityHandle, doorBody: EntityHandle | undefined, doorProgress = -1;
      function syncTutorialDoor(progress: number) {
        if (progress === doorProgress) return;
        doorProgress = progress;
        const { body, ...pose } = tutorialDoorPose(progress);
        world.set(doorLeaf, Transform, pose).unwrap();
        if (doorBody !== undefined) world.despawn(doorBody).unwrap();
        doorBody = world.spawn(
          { component: Transform, data: { pos: [...body.pos], quat: pose.quat } },
          { component: RigidBody, data: { type: RigidBodyTypeValue.static } },
          { component: Collider, data: { shape: ColliderShapeValue.cuboid, halfExtents: body.size.map(v => v / 2) } },
        ).unwrap();
      }
      const shipAI=query.get('room-lab')==='ai'&&player.roomLab
        ?world.getResource<ArenaSandbox>('salvage/combat-lab').arena.ship:undefined;
      let itemsDark=false, itemRow=ITEM_ROWS-1;
      let stopMonsterMist:(() => void)|undefined;
      let dnaHelixEntity:EntityHandle|undefined;
      let dnaHelixAngle=0;
      let slotTime=Infinity, updateSlot:((dt:number)=>void)|undefined;
      let slotBatch:number|undefined;
      let mode:'lab'|'dive'|undefined;
      let settledLobbyRequest:typeof player.lobbyCameraRequest;
      const unregister=ctx.gameHost?.gameProjection?.registerRead({id:'freighter',title:'Freighter',
        read:()=>({seed,view,active:lobby||!!stream,ready:lobby?player.sceneReady:stream?.ready??false,mounted:lobby?lobbyPiecesMounted:stream?.mounted??0,
          opened:arrangement?.pieces.filter(p=>p.opened).length??0,
          ...(collisionDebug?{cargoCollision:legacyCargo?'old':'new',showCollision,...collisionStats}:{})})});
      if(unregister)yield unregister;
      function jump(index:number,{eye,look}:View=arrangement!.views[index]){
        view=index;
        if(lobby){
          settledLobbyRequest=undefined;
          player.setLobbyStation?.(index);
        }
        if(query.get('room-lab')==='items' && index>=0 && index<COLLECTIBLES.length){
          itemRow=Math.floor(index/ROW_SIZE);
          console.info(`[items] 第${itemRow+1}批 · ${index%ROW_SIZE+1} · ${COLLECTIBLES[index].name}`);
        }else if(query.get('room-lab')==='items' && index>=ITEM_VIEW.firstRow){
          itemRow=index-ITEM_VIEW.firstRow;
          const names=COLLECTIBLES.slice(itemRow*ROW_SIZE,(itemRow+1)*ROW_SIZE).map(item=>item.name);
          console.info(`[items] 第${itemRow+1}排 · ${names.join('、')}`);
        }
        const debug=world.getResource<{place:(p:V3,yaw:number,pitch:number)=>void}>('salvage/debug');
        const dx=look[0]-eye[0],dz=look[2]-eye[2];
        debug.place(add(eye,[originX,0,0]),Math.atan2(dx,-dz),Math.atan2(look[1]-eye[1],Math.hypot(dx,dz)));
      }
      const stop=()=>{
        wireframe?.dispose();
        wireframe=undefined;
        if(stopMonsterMist){stopMonsterMist();stopMonsterMist=undefined;}
        dnaHelixEntity=undefined;
        stream?.dispose();
        stream=undefined;
        for (const body of gateBodies.values()) world.despawn(body).unwrap();
        gateBodies.clear();
        if (doorBody !== undefined) world.despawn(doorBody).unwrap();
        for (const e of tutorialEntities) world.despawn(e).unwrap();
        tutorialEntities.length = 0;
        for (const h of tutorialHandles.reverse()) assets.release(h).unwrap();
        tutorialHandles.length = 0;
        arrangement=undefined;
        mode=undefined;
        delete player.toggleFreighterDoor;
      };
      yield stop;
      mode=player.roomLab||lobby?'lab':'dive';
      if(mode==='lab'){
        const lab=query.get('room-lab');
        const deckGallery=lab==='l0'||lab==='collision', containers=lab==='containers', monsters=lab==='monsters';
        if(lobby){
          arrangement=lobbyGallery();
          const {pieces}=arrangement;
          type Kind='mesh'|'material'|'texture';
          type Handle<K extends Kind>=ReturnType<Awaited<ReturnType<typeof assets.load<K>>>['unwrap']>;
          const loaded=new Map<string,Handle<Kind>>();
          const meshAt=(guid:string)=>loaded.get(guid)! as Handle<'mesh'>;
          const materialAt=(guid:string)=>loaded.get(guid)! as Handle<'material'>;
          yield ()=>{for(const handle of loaded.values())assets.release(handle).unwrap();};
          const refs:Record<Kind,string[]>={
            mesh:[config.meshes.plate, config.dnaHelixMesh, config.meshes['hub-treasure-lever'], config.slotCrt.mesh,
              config.dnaTank.mesh, ...pieces.map(p=>config.meshes[p.key])],
            material:[...config.lobbyWater, ...config.materials, config.slotCrt.mat, config.dnaTank.mat],
            texture:[config.lobbyFogDensity],
          };
          const jobs=(Object.keys(refs) as Kind[]).flatMap(kind=>[...new Set(refs[kind])].map(guid=>({guid,kind})));
          const report=(percent:number, status:string)=>{
            if(player.sceneMode==='lobby')player.reportLoadProgress(percent,status);
          };
          let loadedCount=0;
          for(let i=0;i<jobs.length;i+=8){
            const results=await Promise.allSettled(jobs.slice(i,i+8).map(async ({guid,kind})=>{
              loaded.set(guid,(await assets.load(assets.parseGuid(guid),kind)).unwrap());
            }));
            for(const result of results)if(result.status==='rejected')throw result.reason;
            loadedCount+=results.length;
            report(20+Math.round(35*loadedCount/jobs.length),'LOADING // 正在加载母船资源');
            if(player.sceneMode!==player.desiredStage())return;
          }
          const mesh=meshAt(config.meshes.plate);
          const surfaces=[
            {name:'Moon pool water',pos:[originX,-.70,8.5],scale:[12,.02,7]},
            {name:'Open sea',pos:[originX,-1.57,0],scale:[204,.02,204]},
          ];
          for(const [i,{name,pos,scale}] of surfaces.entries()){
            const material=materialAt(config.lobbyWater[i]);
            const entity=world.spawn({component:Name,data:{value:name}},{component:Transform,data:{pos,scale}},
              {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{materials:[material]}}).unwrap();
            yield ()=>{world.despawn(entity).unwrap();};
          }
          const downQuat=[Math.SQRT1_2,0,0,Math.SQRT1_2] as const;
          for(const [name,pos,width,height,intensity] of [
            ['Ceiling light forward',[originX,6.75,-4.5],20,14,0.22],
            ['Ceiling light moonpool',[originX,8.20,7.5],18,10,0.10],
          ] as const){
            const area=world.spawn(
              {component:Name,data:{value:name}},
              {component:Transform,data:{pos,quat:downQuat}},
              {component:RectAreaLight,data:{color:[0.90,0.96,1.0],intensity,width,height,range:24}},
            ).unwrap();
            yield ()=>{world.despawn(area).unwrap();};
          }
          const fogDensity=loaded.get(config.lobbyFogDensity)! as Handle<'texture'>;
          const volFogEntity=world.spawn(
            {component:Name,data:{value:'Lobby portal volumetric light'}},
            {component:VolumetricFog,data:{
              light:sun,
              density:fogDensity,
              sampling:VolumetricFogSamplingValue.density,
              boundsMin:[originX-11.5,-0.6,-3.0],
              boundsMax:[originX+11.5,8.6,13.2],
              extinction:[0.014,0.014,0.014],
              albedo:[1.0,0.85,0.56],
              emission:[0,0,0],
              anisotropy:0.64,
              maxDistance:46,
            }},
          ).unwrap();
          yield ()=>{world.despawn(volFogEntity).unwrap();};
          const helixMesh=meshAt(config.dnaHelixMesh);
          const helixMats=config.materials.map(materialAt);
          const helixEntity=world.spawn(
            {component:Name,data:{value:'Lobby DNA helix'}},
            {component:Transform,data:{pos:[originX-11.8,0,2.55]}},
            {component:MeshFilter,data:{assetHandle:helixMesh}},
            {component:MeshRenderer,data:{materials:helixMats}},
          ).unwrap();
          dnaHelixEntity=helixEntity;
          yield ()=>{dnaHelixEntity=undefined;world.despawn(helixEntity).unwrap();};
          const leverMesh=meshAt(config.meshes['hub-treasure-lever']);
          const [sx,sy,sz]=SLOT_ANCHOR,[px,py,pz]=SLOT_PIVOT;
          const lever=world.spawn({component:Name,data:{value:'LEE-88 lever'}},
            {component:Transform,data:{pos:[originX+sx+px,sy+py,sz+pz]}},
            {component:MeshFilter,data:{assetHandle:leverMesh}},{component:MeshRenderer,data:{materials:helixMats}}).unwrap();
          yield ()=>{world.despawn(lever).unwrap();};
          const crtMesh=meshAt(config.slotCrt.mesh);
          const phosphor=materialAt(config.slotCrt.mat);
          const display=world.spawn({component:Name,data:{value:'LEE-88 display'}},
            {component:Transform,data:{pos:[originX+sx,sy,sz]}},
            {component:MeshFilter,data:{assetHandle:crtMesh}},{component:MeshRenderer,data:{materials:[phosphor]}}).unwrap();
          yield ()=>{world.despawn(display).unwrap();};
          let idle=0,base=0;
          updateSlot=(dt)=>{
            if(slotTime===Infinity){
              idle+=dt;
              if(idle>=2.4){idle=0;base=(base+1)%3;assets.update(phosphor,{values:{travel:[base,base,base]}}).unwrap();}
              return;
            }
            slotTime+=dt;
            const ease=(n:number)=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t);};
            const half=65*Math.PI/360*(ease(slotTime/.25)-ease((slotTime-.32)/.42));
            world.set(lever,Transform,{quat:[0,0,Math.sin(half),Math.cos(half)]}).unwrap();
            const travel=[1.1,1.42,1.74].map((duration,i)=>{
              const t=Math.max(0,Math.min(1,(slotTime-.25)/duration));
              return base+(4+3*i)*(1-(1-t)*(1-t));
            });
            assets.update(phosphor,{values:{travel}}).unwrap();
            if(slotTime>=2){
              slotTime=Infinity;base=(base+1)%3;idle=0;
              if(slotBatch!==undefined){
                player.lobbyTreasureSettled=slotBatch;
                slotBatch=undefined;
              }
            }
          };
          const tankMesh=meshAt(config.dnaTank.mesh);
          const tankMat=materialAt(config.dnaTank.mat);
          const tankEntity=world.spawn(
            {component:Name,data:{value:'Lobby DNA tank'}},
            {component:Transform,data:{pos:[originX-11.8,0,2.55]}},
            {component:MeshFilter,data:{assetHandle:tankMesh}},
            {component:MeshRenderer,data:{materials:[tankMat]}},
          ).unwrap();
          yield ()=>{world.despawn(tankEntity).unwrap();};
          const dnaLight=world.spawn(
            {component:Name,data:{value:'Lobby DNA glow'}},
            {component:Transform,data:{pos:[originX-11.8,2.20,2.55]}},
            {component:PointLight,data:{color:[0.22,0.82,1.0],intensity:3.2,range:7.5,decay:2}},
          ).unwrap();
          yield ()=>{world.despawn(dnaLight).unwrap();};
          const mounted:EntityHandle[]=[];
          yield ()=>{for(const entity of mounted.reverse())world.despawn(entity).unwrap();};
          function* mountPieces(){
            for(const p of pieces){
              const parts=p.parts();
              const yaw=p.yaw??0, quat=[0,Math.sin(yaw/2),0,Math.cos(yaw/2)];
              const position=([x,y,z]:V3)=>[originX+p.pos[0]+x*Math.cos(yaw)+z*Math.sin(yaw),
                p.pos[1]+y,p.pos[2]+z*Math.cos(yaw)-x*Math.sin(yaw)];
              mounted.push(world.spawn(
                {component:Name,data:{value:`Freighter ${p.key}`}},
                {component:Transform,data:{pos:position([0,0,0]),quat}},
                {component:MeshFilter,data:{assetHandle:meshAt(config.meshes[p.key])}},
                {component:MeshRenderer,data:{materials:helixMats}},
              ).unwrap());
              yield;
              for(const {min,max} of parts.solids){
                const center:V3=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
                mounted.push(world.spawn({component:Transform,data:{pos:position(center),quat}},
                  {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
                  {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:max.map((n,i)=>(n-min[i])/2)}}).unwrap());
                yield;
              }
              for(const light of parts.model.lights??[]){
                const transform={component:Transform,data:{pos:position(light.at)}};
                const color=lightColor(light.color);
                if(light.kind==='spot'){
                  const [x,y,z]=light.direction??[0,-1,0];
                  mounted.push(world.spawn(transform,{component:SpotLight,data:{
                    direction:[x*Math.cos(yaw)+z*Math.sin(yaw),y,z*Math.cos(yaw)-x*Math.sin(yaw)],
                    intensity:light.intensity,color,range:light.range,innerConeDeg:18,outerConeDeg:74,castShadow:false,
                  }}).unwrap());
                }else mounted.push(world.spawn(transform,{component:PointLight,data:{
                  intensity:light.intensity,color,range:light.range,
                }}).unwrap());
                yield;
              }
              lobbyPiecesMounted++;
            }
          }
          const mount=mountPieces();
          const frameSystem='salvage-lobby-mount';
          let resume:()=>void;
          world.addSystem(Update,{name:frameSystem,queries:[],fn(){resume();}}).unwrap();
          try{
            do{
              await new Promise<void>(resolve=>{resume=resolve;});
              if(player.sceneMode!==player.desiredStage())return;
              let done=false;
              for(let i=0;i<24&&!done;i++)done=!!mount.next().done;
              // Keep the last point for the frame that completes the whole layout.
              report(done?85:55+Math.floor(30*lobbyPiecesMounted/pieces.length),'LOADING // 正在挂接母船设施');
              if(done)break;
            }while(true);
          }finally{
            world.removeSystem(Update,frameSystem).unwrap();
          }
        }
        else if(shipAI){
          arrangement=shipAI.gallery;
          seed=player.roomLabSeed;
        } else if(lab==='items'){
          const gallery=itemGallery(config.itemRadii);
          arrangement=gallery;
          const sites=gallery.sites.map(s=>({...s,pos:add(s.pos,[originX,0,0])}));
          const fx=ctx.plugin(collectibleFx,{sites,refs:config.itemRefs});
          yield ()=>fx.dispose();
          await fx.await();
        }
        if(monsters){
          const gallery=monsterGallery();
          arrangement=gallery;
          const origins=gallery.mistOrigins.map(pos=>add(pos,[originX,0,0]));
          const visorOrigins=gallery.visorOrigins.map(pos=>add(pos,[originX,0,0]));
          const bubbleSites=gallery.bubbleSites.map(sites=>sites.map(pos=>add(pos,[originX,0,0])));
          const mist=ctx.plugin(monsterLabView,{origins,visorOrigins,bubbleSites});
          void mist.await().catch(error=>{failure=error;});
          stopMonsterMist=()=>{void mist.dispose();};
        }
        arrangement??=lab==='collision'?collisionLab(seed):lab==='combat'?combatGallery():lab==='arena'?arenaGallery():containers?containerGallery():deckGallery?l0DeckGallery():finale?finaleInspectionLayout(seed):smallLab?smallInspectionLayout(seed):mediumLab?mediumInspectionLayout(seed):breach?breachInspectionLayout(seed):heavy?heavyInspectionLayout(seed):inspection?inspectionLayout():shipLayout(seed,query.get('variant')==='deck'?'deck':'full');
        if(lab==='ship' && collisionDebug){
          for(const {name,eye,look} of shipCollisionViews(seed,BREACH_HOLD_X[0])){
            arrangement.stationIds!.push(name);
            arrangement.views.splice(-1,0,{eye,look});
          }
        }
        if(lab==='ship' && query.get('station')==='submarine'){
          const at=arrangement.pieces.find(p=>p.key==='submarine')!.pos;
          arrangement.views.push({eye:add(at,[4.4,1.8,3.7]),look:at});
        }
        player.roomLabSeed=seed;
        const requested=query.get('room');
        if(lobby) jump(Math.max(0,Object.keys(LOBBY_CAMERAS).indexOf((lobbyPreview ? query.get('station') : null)??'hub')));
        else if(lab==='ship' && query.get('station')==='submarine')jump(arrangement.views.length-1);
        else if(monsters) jump(-1,MONSTER_OVERVIEW);
        else if(lab==='items') jump(ITEM_VIEW.firstRow+itemRow);
        else if(containers) jump(3);
        else if(deckGallery) jump(Math.max(0,arrangement.stationIds!.indexOf(query.get('station')??'containers')));
        else if(inspection) jump(-1,{eye:[-11.65,-23.74,.22],look:[-4.5,-23.74,.22]});
        else if(!preset&&query.has('station')&&arrangement.stationIds!.includes(query.get('station')!))
          jump(arrangement.viewIds!.length+9+arrangement.stationIds!.indexOf(query.get('station')!));
        else if(!shipAI) jump(requested===null||preset?0:arrangement.viewIds!.indexOf(requested as RoomModuleId)+1);
      }else if (player.tutorialMode) {
        let disposedTutorial = false;
        tutorialHandles.length = 0;
        const loadMesh = async (guid: string) => {
          const handle = (await assets.load(assets.parseGuid(guid), 'mesh')).unwrap();
          if (disposedTutorial) { assets.release(handle).unwrap(); return null; }
          tutorialHandles.push(handle);
          return handle;
        };
        const loadMat = async (guid: string) => {
          const handle = (await assets.load(assets.parseGuid(guid), 'material')).unwrap();
          if (disposedTutorial) { assets.release(handle).unwrap(); return null; }
          tutorialHandles.push(handle);
          return handle;
        };
        const materials = await Promise.all(config.materials.map(loadMat));
        const deckMat = await loadMat(config.deckMaterial);
        const total = TUTORIAL_CHUNK_REFS.length + 3;
        let done = 0;
        const bump = () => player.reportLoadProgress(45 + Math.round((15 * ++done) / total), 'LOADING // 正在加载新手沉船');
        if (!materials.some(m => m === null) && deckMat !== null) {
          const voxelMats = materials as NonNullable<typeof materials[number]>[];
          const doorMesh = await loadMesh(config.meshes[INSPECTION_DOOR_KEYS[0]]);
          if (doorMesh === null) return;
          doorLeaf = world.spawn(
            { component: Name, data: { value: 'Tutorial Safe Room Door' } },
            { component: Transform, data: { pos: [0,0,0] } },
            { component: MeshFilter, data: { assetHandle: doorMesh } },
            { component: MeshRenderer, data: { materials: [...voxelMats] } },
          ).unwrap();
          tutorialEntities.push(doorLeaf);
          syncTutorialDoor(0);
          for (const chunk of TUTORIAL_CHUNK_REFS) {
            const mesh = await loadMesh(config.meshes[chunk.id]);
            if (mesh === null) { disposedTutorial = true; break; }
            tutorialEntities.push(world.spawn(
              { component: Name, data: { value: `Tutorial ${chunk.id}` } },
              { component: Transform, data: { pos: [0, 0, 0] } },
              { component: MeshFilter, data: { assetHandle: mesh } },
              { component: MeshRenderer, data: { materials: [...voxelMats] } },
            ).unwrap());
            bump();
          }
          if (!disposedTutorial) {
            const subMesh = await loadMesh(config.meshes.submarine);
            if (subMesh !== null) {
              tutorialEntities.push(world.spawn(
                { component: Name, data: { value: 'Tutorial Submarine' } },
                { component: Transform, data: { pos: [...TUTORIAL_SUB.mooring] } },
                { component: MeshFilter, data: { assetHandle: subMesh } },
                { component: MeshRenderer, data: { materials: [...voxelMats] } },
                { component: RigidBody, data: { type: RigidBodyTypeValue.static } },
                { component: Collider, data: { shape: ColliderShapeValue.cuboid, halfExtents: [4.5, 1.15, 1.15] } },
              ).unwrap());
            }
            bump();
          }
          if (!disposedTutorial) {
            const plateMesh = await loadMesh(config.meshes.plate);
            if (plateMesh !== null) {
              tutorialEntities.push(world.spawn(
                { component: Name, data: { value: 'Tutorial Hatch Plug' } },
                { component: Transform, data: { pos: [...TUTORIAL_HATCH_PLUG.pos], scale: [...TUTORIAL_HATCH_PLUG.size] } },
                { component: MeshFilter, data: { assetHandle: plateMesh } },
                { component: MeshRenderer, data: { materials: [deckMat] } },
              ).unwrap());
            }
            bump();
          }
          if (!disposedTutorial) {
            const parts = TUTORIAL_SAFE_ROOM_LAMP_PARTS;
            const [light] = parts.model.lights!;
            const [scatter] = parts.scatters;
            const refs = config.uvScatter![scatter.key];
            const [lampMesh, scatterMesh, scatterMat] = await Promise.all([
              loadMesh(config.meshes[CEILING_UV_LAMP]), loadMesh(refs.mesh), loadMat(refs.mat),
            ]);
            if (!disposedTutorial && lampMesh !== null && scatterMesh !== null && scatterMat !== null) {
              for (const { id, pos, turns } of TUTORIAL_SAFE_ROOM_LAMPS) {
                const angle = -turns * Math.PI / 4;
                const quat = [0, Math.sin(angle), 0, Math.cos(angle)];
              tutorialEntities.push(world.spawn(
                { component: Name, data: { value: `Tutorial Safe Room UV Lamp ${id}` } },
                { component: Transform, data: { pos: [...pos], quat } },
                { component: MeshFilter, data: { assetHandle: lampMesh } },
                { component: MeshRenderer, data: { materials: [...voxelMats] } },
              ).unwrap(), world.spawn(
                { component: Transform, data: { pos: add(pos, rotate(light.at, turns)) } },
                { component: SpotLight, data: { direction: rotate(light.direction!, turns), color: lightColor(light.color),
                  intensity: light.intensity, range: light.range, innerConeDeg: light.innerConeDeg!,
                  outerConeDeg: light.outerConeDeg!, castShadow: false } },
              ).unwrap(), world.spawn(
                { component: Transform, data: { pos: add(pos, rotate(scatter.pos, turns)), quat } },
                { component: MeshFilter, data: { assetHandle: scatterMesh } },
                { component: MeshRenderer, data: { materials: [scatterMat] } },
              ).unwrap());
              }
            }
            bump();
          }
          if (!disposedTutorial) {
            for (const s of tutorialShipSolids()) {
              tutorialEntities.push(world.spawn(
                { component: Name, data: { value: `Tutorial Solid ${s.id}` } },
                { component: Transform, data: { pos: [...s.pos] } },
                { component: RigidBody, data: { type: RigidBodyTypeValue.static } },
                { component: Collider, data: { shape: ColliderShapeValue.cuboid, halfExtents: s.size.map(v => v / 2) } },
              ).unwrap());
            }
          }
        }
      }else{
        seed=player.seed;
        arrangement=player.inspectLab?itemGallery(config.itemRadii):player.ship!.layout;
      }
      if (!player.tutorialMode && !lobby) {
        stream=createFreighterStream(ctx,config,arrangement!.pieces,mode==='lab'||player.inspectLab?originX:0,mode==='lab'&&mediumLab,
          mode==='dive'?(done,total)=>player.reportLoadProgress(45+Math.round(15*done/total),'LOADING // 正在加载登船区域'):undefined,
          shipAI?.gallery ?? player.ship?.graph,collisionDebug,mode==='dive'&&!player.inspectLab);
        if(mode==='dive'){
          await stream.loadEntry();
          if(!player.inspectLab)player.toggleFreighterDoor=stream.toggleDoor;
        }
      }
      world.addSystem(Update,{name:'salvage-freighter',
        after:preset?[FixedUpdate,'salvage-input']:[FixedUpdate,'salvage-input','salvage-camera'],
        before:preset?['salvage-camera']:[],queries:[],fn(){
        if(failure) throw failure;
        if(!player.sceneReady)return;
        syncCameraView();
        if (player.tutorialMode) {
          if (player.tutorialScene) {
            syncTutorialDoor(player.tutorialScene.doorProgress);
            for (const gate of TUTORIAL_GATES) {
              const existing = gateBodies.get(gate.id);
              if (player.tutorialScene.gates[gate.id]) {
                if (existing !== undefined) {
                  world.despawn(existing).unwrap();
                  gateBodies.delete(gate.id);
                }
                continue;
              }
              if (existing !== undefined) continue;
              const body = world.spawn(
                { component: Name, data: { value: `Tutorial Gate ${gate.id}` } },
                { component: Transform, data: { pos: [...gate.pos] } },
                { component: RigidBody, data: { type: RigidBodyTypeValue.static } },
                { component: Collider, data: { shape: ColliderShapeValue.cuboid, halfExtents: gate.size.map(v => v / 2) } },
              ).unwrap();
              gateBodies.set(gate.id, body);
            }
          }
          return;
        }
        if(!stream&&!lobby)return;
         const lobbyRequest=lobby?player.lobbyCameraRequest:undefined;
         const launchingLobby=lobbyRequest?.toStation==='launch';
         if(lobbyRequest)view=LOBBY_STATIONS.indexOf(lobbyRequest.toStation);
        const lab=query.get('room-lab');
        const combat=!!shipAI||lab==='combat'||lab==='arena';
        if(collisionDebug && stream){
          const input=world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY).keyboard;
          const swap=input.justPressedCode('KeyB'),toggle=input.justPressedCode('KeyV');
          if(swap)legacyCargo=stream.toggleCargoCollision();
          if(toggle)showCollision=!showCollision;
          if(swap||toggle){
            wireframe?.dispose();
            wireframe=undefined;
            console.info(`[collision] ${legacyCargo?'old':'new'} / wireframe ${showCollision?'on':'off'}`);
          }
          if(showCollision){
            wireframe??=createCollisionWireframe(world,assets,legacyCargo);
            collisionStats=wireframe.draw(stream.cargoBodies());
          }else if(toggle)collisionStats={cargoBodies:0,otherBodies:0,edges:0};
        }
        if(mode==='lab'&&(!lobby||lobbyPreview)&&!launchingLobby){
          const input=world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY).keyboard;
          const n=arrangement!.views.length;
          // 木桩靶场与实怪场：数字键、F、PageUp/Down 都归战斗沙盒，不做机位跳转。
          if(!combat && input.justPressedCode('PageDown'))jump((view+1)%n);
          if(!combat && input.justPressedCode('PageUp'))jump(view===-1 && lab==='monsters' ? n-1 : (view+n-1)%n);
          if(!preset){
            if(input.justPressedCode('Digit0'))jump(n-1);
            for(let i=0;i<8;i++)if(input.justPressedCode('F'+(i+2)))jump(arrangement!.viewIds!.length+1+i);
          }
          if(lab==='items'){
            if(input.justPressedCode('Tab'))jump(ITEM_VIEW.firstRow+(itemRow+ITEM_ROWS-1)%ITEM_ROWS);
            const start=itemRow*ROW_SIZE, count=Math.min(ROW_SIZE,COLLECTIBLES.length-start);
            for(let i=0;i<count;i++)if(input.justPressedCode(`Digit${i+1}`))jump(start+i);
            if(input.justPressedCode('Digit0'))jump(ITEM_VIEW.overview);
            if(input.justPressedCode('Digit7'))jump(ITEM_VIEW.comparison);
            if(input.justPressedCode('Digit8'))jump(ITEM_VIEW.bench);
            if(input.justPressedCode('KeyB'))jump(ITEM_VIEW.spectrum);
            if(input.justPressedCode('KeyN'))itemsDark=!itemsDark;
          }else for(let i=0;i<(lab==='lobby'?8:lab==='containers'?7:preset?6:5);i++)
            if(!combat && input.justPressedCode(`Digit${i+1}`)){
              const route=lobby?player.lobbyCameraRequest:undefined;
              if(LOBBY_STATIONS[i]==='prep' && lobby && (LOBBY_STATIONS[view]==='launch'
                || (route?.fromStation==='launch' && route!==settledLobbyRequest)))continue;
              jump(!preset&&i===1?arrangement!.viewIds!.indexOf('RM-L03')+1:i);
            }
          if(!lobby){
            const y=player.position[1], shipX=player.position[0]-originX;
            const outside=preset||isInsideShip([shipX,y,player.position[2]])?0:1;
            const air=airAt('dive',outside,player.nightVision);
            world.set(camera,Camera,{far:air.far,clearColor:[...air.color,1],exposure:air.exposure}).unwrap();
            world.set(fog,Fog,{near:air.fogNear,far:air.fogFar,color:air.color}).unwrap();
            world.set(sun,DirectionalLight,{intensity:air.sun*(itemsDark?.08:1),color:air.sunColor,castShadow:air.castShadow}).unwrap();
            world.set(sky,Skylight,{intensity:air.sky*(itemsDark?.08:1),color:air.skyColor,groundColor:air.groundColor}).unwrap();
          }
          if(lobby && view===Object.keys(LOBBY_CAMERAS).indexOf('treasure')){
            if(input.justPressedCode('KeyF') && slotTime===Infinity && player.lobbyTreasureSpin===undefined)slotTime=0;
          }else if((!combat||shipAI) && input.justPressedCode('KeyF'))stream?.toggleDoor();
        }
        if(lobbyRequest&&lobbyRequest!==settledLobbyRequest){
          const sampled=sampleLobbyCameraTween(lobbyRequest,lobbyCameraNow());
          const pose=evalLobbyCameraPose(lobbyRequest.fromStation,lobbyRequest.toStation,sampled.progress);
          world.getResource<{place:(p:V3,yaw:number,pitch:number)=>void}>('salvage/debug').place(
            add(pose.eye,[originX,0,0]),pose.yaw,pose.pitch,
          );
          if(sampled.done)settledLobbyRequest=lobbyRequest;
        }
         if(launchingLobby&&lobbyRequest===settledLobbyRequest&&player.lobbyResetRequested){
           delete player.lobbyResetRequested;
           jump(LOBBY_STATIONS.indexOf('hub'));
         }
         if(lobby&&player.lobbyTreasureSpin!==undefined){
           slotBatch=player.lobbyTreasureSpin;
           delete player.lobbyTreasureSpin;
           slotTime=0;
         }
        const dt=world.getResource(Time).delta;
        updateSlot?.(dt);
        if(lobby&&dnaHelixEntity!==undefined){
          dnaHelixAngle=(dnaHelixAngle+dt*0.55)%(Math.PI*2);
          world.set(dnaHelixEntity,Transform,{quat:[0,Math.sin(dnaHelixAngle/2),0,Math.cos(dnaHelixAngle/2)]}).unwrap();
        }
        stream?.update(dt,p=>{
          if(mode==='dive'&&!player.inspectLab)return divePieceRange(p);
          if(mode==='lab'){
            if(shipAI)return 55;
            if(combat||lab==='l0'||lab==='collision'||lab==='containers'||lab==='monsters')return 35;
            if(heavy||breach||mediumLab||smallLab||finale)return 48;
          }
          if(p.key.startsWith('seabed-'))return 65;
          if(p.outside||p.key.startsWith('rm-l'))return 48;
          return 31;
        });
      }}).unwrap();
      yield ()=>{world.removeSystem(Update,'salvage-freighter').unwrap();};
    });
  },
};

export default definePack({schemaVersion:'2.0.0',packageId:PACKAGE_IDS.preview,plugins:true,build(){
  const meshes:Record<string,{$asset:string}>={};
  for(const {id} of HUB_ASSETS)meshes['hub-'+id]={$asset:ref('hub','mesh/chunk/'+id)};
  const sceneryMeshes: Record<string,MeshAsset>={};
  const variants = INSPECTION_DOOR_KEYS.map((key,i)=>{
    const {model}=inspectionDoor(i);
    for(const shape of model.shapes) if('material' in shape && shape.material==='door-leaf') shape.material='paint-red';
    return {id:'red-'+key,model};
  });
  for(const spec of shipSpecs('RM-S01')){
    const key=partKey(spec);
    if(key.startsWith('rm-s01/interior-') && key.includes('-ship-b1-'))
      variants.push({id:key+'-empty',model:withoutCabinLocker(makePart(spec)).model});
  }
  for(const {id,model} of variants){
    const key='mesh/'+id;
    const mesh=voxelMeshAsset(meshVoxels(voxelizeModel(model),model.unit*SEAM_OVERLAP));
    if(!mesh.ok)return mesh;
    sceneryMeshes[key]=mesh.value;
    meshes[id]={$asset:ref('preview',key)};
  }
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
    'ceiling-lamp-intact','ceiling-lamp-broken','ceiling-lamp-uv'])meshes[key]={$asset:ref('freight',`mesh/${key}`)};
  for(const id of smallLabIds)for(const {side} of ROOM_MODULES[id].sockets)for(let style=0;style<4;style++){
    const {key}=smallFrame(id,side,style);
    meshes[key]={$asset:ref('small',`mesh/${key}`)};
  }
  for(const h of BREACH_HOLD_X.flatMap(x=>hullPieces(x)).concat(intactPortModels())){
    meshes[h.key]={$asset:ref(h.group,`mesh/${h.key}`)};
    const id=hullChunk(h);
    if(id)meshes[id]={$asset:ref(h.group,`mesh/${id}`)};
  }
  for(const key of INSPECTION_DOOR_KEYS)meshes[key]={$asset:ref('roomLab',`mesh/${key}`)};
  meshes['ship-reducer']={$asset:ref('roomLab','mesh/ship-reducer')};
  meshes['reducer']={$asset:ref('roomLab','mesh/reducer')};
  for(const {key} of INSPECTION_SECTIONS)meshes[key]={$asset:ref('roomLab',`mesh/${key}`)};
  meshes['control-chest']={$asset:ref('voxels','mesh/sample/chest-gold')};
  meshes['item-bench']={$asset:ref('collectibles','mesh/item-bench')};
  const itemRefs=collectibleAssetRefs();
  meshes.plate={$asset:ref('geometry','mesh/box')};
  for (const chunk of TUTORIAL_CHUNK_REFS) meshes[chunk.id] = { $asset: ref(chunk.pack, chunk.meshKey) };
  return ok({...sceneryMeshes,[`mesh/${gauge.id}`]:gaugeMesh.value,'plugin/room-lab':{kind:'plugin',module:{specifier:'./freighter-preview.pack.ts',export:'preview'},
    config:{meshes,itemRefs,itemRadii:COLLECTIBLES.map(collectibleRadius),
      lobbyWater:['pool-water','open-water'].map(name=>({$asset:ref('hub','material/'+name)})),
      lobbyFogDensity:{$asset:ref('hub','texture/lobby-fog-density')},
      dnaTank:{mesh:{$asset:ref('hub','mesh/dna-tank')},mat:{$asset:ref('hub','material/dna-tank')}},
      dnaHelixMesh:{$asset:ref('hub','mesh/chunk/research-helix')},
      slotCrt:{mesh:{$asset:ref('hub','mesh/slot-crt')},mat:{$asset:ref('hub','material/slot-crt')}},
      deckMaterial:{$asset:ref('materials','material/floor')},materials:VOXEL_MATERIALS.map(name=>({$asset:ref('materials',`material/${name}`)})),
      decals:Object.fromEntries(DECALS.map(({id})=>[id,{mesh:{$asset:ref('decals',`mesh/${id}`)},mat:{$asset:ref('decals',`material/${id}`)}}])),
      uvScatter:{
        'uv-scatter-wall':{mesh:{$asset:ref('junctions','mesh/uv-scatter-wall')},mat:{$asset:ref('materials','material/uv-scatter')}},
        'uv-scatter-ceiling':{mesh:{$asset:ref('freight','mesh/uv-scatter-ceiling')},mat:{$asset:ref('materials','material/uv-scatter')}},
      }}}});
}});
