import type { Plugin } from '@forgeax/engine/plugin';
import { type EntityHandle } from '@forgeax/engine/ecs';
import { MeshFilter, MeshRenderer, PointLight, ShadowParticipation, SpotLight } from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import { lightColor } from '../data/palette.ts';
import { TUNING } from '../data/config.ts';
import { assembleShip } from '../logic/ship-assembler.ts';
import { exteriorOcclusion } from '../logic/freighter-occlusion.ts';
import { freighterBatches, hullChunk, section, staticKind } from './freighter-batches.ts';
import type { CargoSolid } from '../data/l0-cargo.ts';
import { hullActivationBounds, hullLegacySolids } from '../data/freighter-model.ts';
import { l0ExteriorLegacySolids, l0LegacyCollisionModels } from '../data/l0-deck-assets.ts';
import { upperLegacySolids } from '../data/l1-l2-assets.ts';
import { seabedLegacySolids } from '../data/seabed-model.ts';
import { indoorLegacySolids } from '../data/room-models.ts';
import { len3, type ShipGallery } from '../data/arena-ship-gallery.ts';
import { quatMul, type Quat } from '../logic/placement.ts';
import type { V3 } from '../data/voxel-shapes.ts';
import { BOARDING, DIVE_BOUNDS, SUB_DIVE } from '../data/room-modules.ts';
import { add, rotate, doorCenterOffset, type Piece } from '../logic/freighter-layout.ts';
import type { RedDoor } from '../logic/dive.ts';
import { attachContainerPart } from './objects.ts';
import { playSpatialSound } from './sound-view.ts';
import type {} from './types.ts';

const PIECE_LOAD_CONCURRENCY = 8;
const BOXES_PER_UPDATE = 24;

declare module './types.ts' {
  interface SalvagePlayer {
    freighterMoveReady?: (delta:ArrayLike<number>)=>boolean;
  }
}

export type Config={meshes:Record<string,string>;materials:string[];deckMaterial:string;decals:Record<string,{mesh:string;mat:string}>;uvScatter?:Record<string,{mesh:string;mat:string}>};

type Context=Parameters<Plugin.Object<Config>['apply']>[0];
export function seaBarriers(){
  const {min,max}=DIVE_BOUNDS;
  return [0,1,2].flatMap(axis=>[-1,1].map(side=>{
    const size=max.map((v,i)=>i===axis?1:v-min[i]);
    const pos=max.map((v,i)=>i===axis?(side<0?min[i]-.5:v+.5):(v+min[i])/2);
    return {pos,size};
  }));
}

export function isEntryPiece(p:Piece){
  if(p.key==='submarine')return true;
  const [x,y,z]=p.pos;
  if(/^(freeboard-|b2-).*port$/.test(p.key))return Math.abs(x-BOARDING[0])<=12;
  // Seabed coordinates are the south-west corner of each 32 m tile.
  if(p.key.startsWith('seabed-'))return [SUB_DIVE.spawn,BOARDING].some(([px,,pz])=>
    px>=x && px<x+32 && pz>=z && pz<z+32);
  if(p.key.startsWith('weather-'))return x<=BOARDING[0] && BOARDING[0]<x+16 && y===BOARDING[1];
  return Math.hypot(x-BOARDING[0],y-BOARDING[1],z-BOARDING[2])<=10;
}

export function divePieceRange(p:Pick<Piece,'key'|'outside'>){
  // Seabed tiles stream by distance to their origin, not the tile edge.
  if(p.key.startsWith('seabed-'))return 65;
  return p.outside||p.key.startsWith('rm-l')||p.key.startsWith('reef-')?32:31;
}

const receiveOnlyShadow={component:ShadowParticipation,data:{cast:false,receive:true}};

export function createFreighterStream(ctx:Context,config:Config,pieces:Piece[],originX:number,mediumLab:boolean,
  report?:(loaded:number,total:number)=>void, aiGallery?:ShipGallery, collisionDebug=false, diveShadows=false){
  const {world,assets:assetsApi,salvagePlayer:player}=ctx;
  if(!assetsApi)throw new Error('Freighter requires assets');
  type Mesh=ReturnType<Awaited<ReturnType<typeof assetsApi.load<'mesh'>>>['unwrap']>;
  type Material=ReturnType<Awaited<ReturnType<typeof assetsApi.load<'material'>>>['unwrap']>;
  let disposed=false,ready=false,failure:unknown;
  const batches=diveShadows?freighterBatches(world,assetsApi):undefined;
  const mounted=new Map<Piece,{entities:EntityHandle[];handles:(Mesh|Material)[];detach:(()=>void)[]}>();
  const barriers=aiGallery && originX!==0
    ?aiGallery.seals.map(({min,max})=>({pos:min.map((v,i)=>(v+max[i])/2),size:min.map((v,i)=>max[i]-v)}))
    :originX===0?seaBarriers():[];
  const walls=barriers.map(({pos,size})=>world.spawn(
    {component:Transform,data:{pos}},{component:RigidBody,data:{type:RigidBodyTypeValue.static}},
    {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:size.map(v=>v/2)}}).unwrap());
  const pending=new Set<Piece>();
  const priority=originX===0?pieces.filter(isEntryPiece).sort((a,b)=>Number(b.key==='submarine')-Number(a.key==='submarine')):[];
  const entryPieces=new Set(priority);
  const remaining=new Set(priority);
  const shared:Material[]=[];
  async function material(guid:string){
    const handle=(await assetsApi!.load(assetsApi!.parseGuid(guid),'material')).unwrap();
    if(disposed)assetsApi!.release(handle).unwrap();
    else shared.push(handle);
    return handle;
  }
  const surfaceGuids=[...config.materials,config.deckMaterial];
  const overlays=new Map<string,Promise<Material>>();
  function overlay(guid:string){
    let handle=overlays.get(guid);
    if(!handle){
      handle=material(guid);
      overlays.set(guid,handle);
    }
    return handle;
  }
  // Only the formal route uses these signs. Lab and sample decals stay on demand.
  if(originX===0){
    for(const {mat} of Object.values(config.uvScatter??{}))overlay(mat);
    for(const [id,{mat}] of Object.entries(config.decals)){
      if(/^(crew-notices|mess-(menu|roster|soda)|lab-(first-aid|stripes|exit|exit-intact)|algae-base|deck-(l[012]|b[12]))$/.test(id))overlay(mat);
    }
  }
  const surfaces=Promise.all([...surfaceGuids.map(material),...overlays.values()]);
  report?.(0,priority.length);
  const nearbyPhysics=new Map<Piece,{create:()=>void;distance:()=>number;bodies:EntityHandle[]}>();
  const staticBodies=new Map<Piece,EntityHandle[]>();
  const builds=new Map<Piece,{bodies:EntityHandle[];count:number;make:(i:number)=>EntityHandle;distance:()=>number}>();
  function schedule(p:Piece,bodies:EntityHandle[],count:number,make:(i:number)=>EntityHandle,distance:()=>number){
    if(!count)return;
    if(originX!==0 || remaining.has(p)){
      for(let i=0;i<count;i++)bodies.push(make(i));
    }else builds.set(p,{bodies,count,make,distance});
  }
  function buildNearby(){
    let budget=BOXES_PER_UPDATE;
    const sorted=[...builds].map(([p,job])=>({p,job,d:job.distance()})).sort((a,b)=>a.d-b.d);
    for(const {p,job} of sorted){
      while(budget && job.bodies.length<job.count){
        job.bodies.push(job.make(job.bodies.length));
        budget--;
      }
      if(job.bodies.length===job.count)builds.delete(p);
      if(!budget)break;
    }
  }
  const cargoDebug=collisionDebug?new Map<Piece,{bodies:()=>EntityHandle[];swap:()=>void}>():undefined;
  const lampDebug=new Map<Piece,EntityHandle[]>();
  let legacyCargo=false;
  const gap=(p:Piece)=>Math.hypot(p.pos[0]+originX-player.position[0],p.pos[1]-player.position[1],p.pos[2]-player.position[2]);
  // Check room boundaries even before mesh I/O completes. The layout attaches
  // every wall and interior part to its owning room's floor centre.
  const roomDistance=new Map<Piece,()=>number>();
  let occluded:ReturnType<typeof exteriorOcclusion>|undefined;
  if(originX===0 && player.sceneMode==='dive' && !player.inspectLab){
    const ship=assembleShip(player.seed,player.contract);
    if(batches)occluded=exteriorOcclusion(ship);
    const rooms=ship.rooms.map(({pos,size})=>{
      const parts=pieces.filter(p=>!p.outside && p.opened===undefined &&
        p.pos.every((v,i)=>v===pos[i]) && /^(rm-|con-)/.test(p.key));
      const distance=(at:readonly number[])=>Math.hypot(
        Math.max(0,Math.abs(at[0]-pos[0])-size[0]/2),
        Math.max(0,pos[1]-at[1],at[1]-pos[1]-size[1]),
        Math.max(0,Math.abs(at[2]-pos[2])-size[2]/2));
      for(const p of parts)roomDistance.set(p,()=>distance(player.position));
      return {parts,distance};
    });
    player.freighterMoveReady=delta=>{
      const from=player.position;
      const next=from.map((v,i)=>v+delta[i]);
      for(const {parts,distance} of rooms){
        const d=distance(next);
        if(d<=TUNING.playerRadius && d<distance(from) &&
          parts.some(p=>!mounted.has(p)||builds.has(p)))return false;
      }
      return true;
    };
  }
  const swings=new Map<Piece,{animate:(dt:number)=>void; aimAway:()=>void}>();
  const doorCenter=(p:Piece):V3=>{
    const [x,y,z]=p.framePos??p.pos;
    return [x+originX,y+1.10,z];
  };
  const doorDistance=(p:Piece)=>len3(doorCenter(p),player.position);
  const matchesRedDoor=(p:Piece,door:RedDoor)=>len3(doorCenter(p),door.pos)<.1;
  const aiDoor=(p:Piece)=>aiGallery?.doors.find(d=>d.hinged&&len3(d.pos,add(p.framePos??p.pos,[originX,0,0]))<.1);
  const doorColliders=new Map<Piece,EntityHandle[]>();
  const release=(p:Piece)=>{
    const entry=mounted.get(p)!;
    builds.delete(p);
    for(const body of staticBodies.get(p)??[])world.despawn(body).unwrap();
    staticBodies.delete(p);
    cargoDebug?.delete(p);
    lampDebug.delete(p);
    swings.delete(p);
    const freight=nearbyPhysics.get(p);
    if(freight){for(const body of freight.bodies)world.despawn(body).unwrap();nearbyPhysics.delete(p);}
    const bodies=doorColliders.get(p);
    if(bodies){for(const body of bodies)world.despawn(body).unwrap();doorColliders.delete(p);}
    for(const detach of entry.detach)detach();
    for(const e of entry.entities){
      batches?.exterior.delete(e);
      world.despawn(e).unwrap();
    }
    for(const handle of entry.handles)assetsApi!.release(handle).unwrap();
    mounted.delete(p);
  };

  async function load(p:Piece){
    const palette=await surfaces;
    if(disposed)return;
    const materials=palette.slice(0,config.materials.length),deckMaterial=palette[config.materials.length];
    const entry={entities:[] as EntityHandle[],handles:[] as (Mesh|Material)[],detach:[] as (()=>void)[]};
    const {entities,handles,detach}=entry;
    const red=originX===0 && p.opened!==undefined && player.redDoors.some(d=>matchesRedDoor(p,d));
    const chunk=batches&&p.group?hullChunk({...p,group:p.group}):undefined;
    const mesh=(await assetsApi!.load(assetsApi!.parseGuid(config.meshes[red?'red-'+p.key:(chunk??p.key)]),'mesh')).unwrap();
    if(disposed){assetsApi!.release(mesh).unwrap();return;}
    mounted.set(p,entry);
    handles.push(mesh);
    const half=p.key.endsWith('-b')?1:.8125;
    const travel=p.openAngle??Math.PI/2;
    const shared=p.opened!==undefined?aiDoor(p):undefined;
    const ease=(t:number)=>(p.swingDirection??1)*travel*t*t*(3-2*t);
    let progress=shared?shared.progress:p.opened?1:0;
    const openAngle=ease(progress);
    const hingeSign=p.flipHinge?-1:1;
    let pivot=add(p.pos,rotate(doorCenterOffset(half,openAngle,p.hingeDepth??0,p.flipHinge),p.turns));
    const parts=p.parts();
    let yaw=(p.yaw??-p.turns*Math.PI/2)+hingeSign*openAngle;
    let quat:Quat=[0,Math.sin(yaw/2),0,Math.cos(yaw/2)];
    const position=(v:V3):V3=>[originX+pivot[0]+v[0]*Math.cos(yaw)+v[2]*Math.sin(yaw),
      pivot[1]+v[1],pivot[2]-v[0]*Math.sin(yaw)+v[2]*Math.cos(yaw)];

    const fixed:EntityHandle[]=[];
    staticBodies.set(p,fixed);
    const shadow=diveShadows&&!p.diveShadowCaster?[receiveOnlyShadow]:[];
    const outside=p.outside&&p.key!=='submarine'&&!p.plates;
    const cast=!!p.diveShadowCaster;
    if(batches&&(p.plates||p.deckSize)){
      const plates=p.plates??[{pos:p.pos,size:p.deckSize!}];
      for(const {pos,size} of plates)
        detach.push(batches.add('static','plate/'+section(pos),outside,cast,[deckMaterial],{mesh,pos,size,yaw:0}));
    }
    if(p.deckSize){
      const pos=add(p.pos,[originX,0,0]);
      if(!batches)entities.push(world.spawn({component:Transform,data:{pos,scale:p.deckSize}},
        {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{materials:[deckMaterial]}},...shadow).unwrap());
      schedule(p,fixed,1,()=>world.spawn({component:Transform,data:{pos}},
        {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
        {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:p.deckSize!.map(n=>n/2)}}).unwrap(),()=>gap(p));
      return;
    }
    if(p.plates){
      const plates=p.plates;
      schedule(p,fixed,plates.length,i=>{
        const plate=plates[i];
        return world.spawn(
        {component:Transform,data:{pos:add(plate.pos,[originX,0,0]),scale:plate.size}},
        ...(batches?[]:[{component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{materials:[deckMaterial]}}]),
        {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
        {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:[.5,.5,.5]}},...shadow).unwrap();
      },()=>gap(p));
      return;
    }
    const matteCabin=/^rm-m0[234]\//.test(p.key) ||
      (mediumLab && (p.key.startsWith('ceiling-lamp') || p.key.startsWith('inspection-door')));
    const kind=chunk?'cooked':staticKind(p);
    if(batches&&kind){
      const id=chunk??(kind==='instances'?config.meshes[p.key]:p.key.startsWith('l0-freight-')?'cargo/'+section([p.pos[0],-28,0]):section(p.pos));
      detach.push(batches.add(kind,id,outside,cast,materials,{mesh,pos:p.pos,yaw}));
    }else{
      entities.push(world.spawn({component:Name,data:{value:`Freighter ${p.key}`}},
        {component:Transform,data:{pos:position([0,0,0]),quat:p.meshQuat??quat}},
        {component:MeshFilter,data:{assetHandle:mesh}},{component:MeshRenderer,data:{
          materials:matteCabin ? materials.map(()=>materials[0]) : [...materials]}},...shadow,
        ...(outside&&batches?[batches.visibility()]:[])).unwrap());
      if(outside&&batches)batches.exterior.add(entities[0]);
    }
    if(p.exhibit) attachContainerPart(world,entities[0],p.exhibit.kind,p.exhibit.part);
    const moving:{entity:EntityHandle;local:V3;heading:number}[]=[];
    if(p.opened!==undefined)moving.push({entity:entities[0],local:[0,0,0],heading:0});
    const hullLegacy=hullLegacySolids.get(parts);
    const seabedLegacy=seabedLegacySolids.get(parts);
    const registeredLegacy=hullLegacy??(collisionDebug?(indoorLegacySolids.get(parts)??seabedLegacy??upperLegacySolids.get(parts)??l0ExteriorLegacySolids.get(parts)):undefined);
    const oldModel=collisionDebug&&Object.hasOwn(l0LegacyCollisionModels,p.key)
      ?l0LegacyCollisionModels[p.key]:undefined;
    const compare=collisionDebug&&(registeredLegacy!==undefined||oldModel!==undefined);
    let oldSolids=registeredLegacy;
    const solids=()=>((compare&&legacyCargo
      ? (oldSolids??=oldModel!().solids)
      : parts.solids) as CargoSolid[]);
    const spawnSolid=({min,max,quat:localQuat}:CargoSolid)=>{
      const local:V3=[(min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2];
      const entity=world.spawn({component:Transform,data:{pos:position(local),quat:localQuat?quatMul(quat,localQuat):quat}},
        {component:RigidBody,data:{type:RigidBodyTypeValue.static}},
        {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:max.map((n,i)=>(n-min[i])/2)}}).unwrap();
      return entity;
    };
    const spawnSolids=()=>solids().map(spawnSolid);
    const syncDoorColliders=()=>{
      const resting=progress===((shared?.opened??p.opened)?1:0);
      const bodies=doorColliders.get(p)!;
      if(resting&&!bodies.length)bodies.push(...spawnSolids());
      else if(!resting)for(const body of bodies.splice(0))world.despawn(body).unwrap();
    };
    if(p.opened!==undefined){
      doorColliders.set(p,[]);
      syncDoorColliders();
    }else if(p.outside && /^(seabed-|b2-|freeboard-|l0-freight-)/.test(p.key)){
      // Hull strips and mud tiles have off-centre origins. Keep the exact
      // solids active around the diver, even at a neighbouring tile corner.
      const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
      const span=hullActivationBounds.get(parts);
      for(const {min,max} of span?[span]:hullLegacy??(compare&&seabedLegacy?[...seabedLegacy,...parts.solids]:parts.solids))for(let i=0;i<3;i++){
        low[i]=Math.min(low[i],min[i]);high[i]=Math.max(high[i],max[i]);
      }
      const distance=p.key.startsWith('l0-freight-')?()=>gap(p):()=>Math.hypot(...player.position.map((v,i)=>{
        const q=v-p.pos[i]-(i===0?originX:0);return Math.max(low[i]-q,0,q-high[i]);
      }));
      if(parts.solids.length||compare){
        const bodies:EntityHandle[]=[];
        const create=()=>schedule(p,bodies,solids().length,i=>spawnSolid(solids()[i]),distance);
        nearbyPhysics.set(p,{create,distance,bodies});
        if(distance()<9)create();
      }
    }else{
      schedule(p,fixed,parts.solids.length,i=>spawnSolid(solids()[i]),roomDistance.get(p)??(()=>gap(p)));
      if(collisionDebug&&/^(ceiling-lamp-|stair-uv-lamp$)/.test(p.key)&&parts.solids.length)lampDebug.set(p,fixed);
    }
    if(compare){
      const nearby=nearbyPhysics.get(p);
      const bodies=()=>nearby?nearby.bodies:fixed;
      cargoDebug!.set(p,{bodies,swap(){
        const active=bodies();
        if(nearby&&!active.length&&nearby.distance()>=9)return;
        for(const entity of active)world.despawn(entity).unwrap();
        builds.delete(p);
        active.length=0;
        active.push(...spawnSolids());
      }});
    }
    if(p.opened!==undefined){
      const aimAway=()=>{
        if(p.fixedSwing||progress!==0)return;
        const [x,,z]=p.framePos??p.pos;
        const [side]=rotate([player.position[0]-originX-x,0,player.position[2]-z],(4-p.turns)%4);
        p.swingDirection=side>0?-1:1;
      };
      const animate=(dt:number)=>{
        if(shared)p.opened=shared.opened;
        const target=shared?shared.progress:p.opened?1:0;
        if(progress===target){syncDoorColliders();return;}
        const step=dt/.25;
        const next=shared||Math.abs(target-progress)<=step?target:progress+Math.sign(target-progress)*step;
        progress=next;
        const angle=ease(next);
        pivot=add(p.pos,rotate(doorCenterOffset(half,angle,p.hingeDepth??0,p.flipHinge),p.turns));
        yaw=(p.yaw??-p.turns*Math.PI/2)+hingeSign*angle;
        quat=[0,Math.sin(yaw/2),0,Math.cos(yaw/2)];
        syncDoorColliders();
        for(const {entity,local,heading} of moving){
          const a=(yaw+heading)/2;
          world.set(entity,Transform,{pos:position(local),quat:heading?[0,Math.sin(a),0,Math.cos(a)]:quat}).unwrap();
        }
      };
      swings.set(p,{animate,aimAway});
    }
    for(const l of parts.model.lights??[]){
      if(l.kind==='spot'){
        const d=l.direction??[0,-1,0];
        const dir:V3=[d[0]*Math.cos(yaw)+d[2]*Math.sin(yaw),d[1],-d[0]*Math.sin(yaw)+d[2]*Math.cos(yaw)];
        entities.push(world.spawn({component:Transform,data:{pos:position(l.at)}},
          {component:SpotLight,data:{direction:dir,intensity:l.intensity,color:lightColor(l.color),range:l.range,
            innerConeDeg:l.innerConeDeg??18,outerConeDeg:l.outerConeDeg??74,castShadow:false}}).unwrap());
      }else{
        entities.push(world.spawn({component:Transform,data:{pos:position(l.at)}},
          {component:PointLight,data:{intensity:l.intensity,color:lightColor(l.color),range:l.range}}).unwrap());
      }
    }

    for(const s of parts.scatters){
      const refs=config.uvScatter?.[s.key];
      if(!refs)continue;
      const sm=(await assetsApi!.load(assetsApi!.parseGuid(refs.mesh),'mesh')).unwrap();
      if(mounted.get(p)!==entry){assetsApi!.release(sm).unwrap();return;}
      handles.push(sm);
      const mat=await overlay(refs.mat);
      if(mounted.get(p)!==entry)return;
      const angle=(yaw+(s.yaw??0))/2;
      if(batches&&p.opened===undefined){
        detach.push(batches.add('instances',refs.mesh+':'+refs.mat,outside,false,[mat],{mesh:sm,pos:position(s.pos),yaw:angle*2}));
        continue;
      }
      entities.push(world.spawn({component:Transform,data:{pos:position(s.pos),quat:[0,Math.sin(angle),0,Math.cos(angle)]}},
        {component:MeshFilter,data:{assetHandle:sm}},{component:MeshRenderer,data:{materials:[mat]}},
        ...(diveShadows?[receiveOnlyShadow]:[])).unwrap());
    }

    for(const d of parts.decals){
      const refs=config.decals[d.decal];
      const dm=(await assetsApi!.load(assetsApi!.parseGuid(refs.mesh),'mesh')).unwrap();
      if(mounted.get(p)!==entry){assetsApi!.release(dm).unwrap();return;}
      handles.push(dm);
      const mat=await overlay(refs.mat);
      if(mounted.get(p)!==entry)return;
      const angle=(yaw+d.yaw)/2;
      if(batches&&p.opened===undefined){
        detach.push(batches.add('instances',refs.mesh+':'+refs.mat,outside,false,[mat],{mesh:dm,pos:position(d.pos),yaw:angle*2}));
        continue;
      }
      entities.push(world.spawn({component:Transform,data:{pos:position(d.pos),quat:[0,Math.sin(angle),0,Math.cos(angle)]}},
        {component:MeshFilter,data:{assetHandle:dm}},{component:MeshRenderer,data:{materials:[mat]}},
        ...(diveShadows?[receiveOnlyShadow]:[])).unwrap());
      if(p.opened!==undefined)moving.push({entity:entities[entities.length-1],local:d.pos,heading:d.yaw});
    }
  }
  async function loadPiece(p:Piece){
    await load(p);
    if(!disposed && remaining.delete(p)){
      ready=remaining.size===0;
      report?.(priority.length-remaining.size,priority.length);
    }
  }
  return {
    async loadEntry(entry:Piece[]=priority){
      if(occluded)batches!.hide(occluded(player.position));
      await surfaces;
      let next=0;
      await Promise.all(Array.from({length:Math.min(entry.length,PIECE_LOAD_CONCURRENCY)},async()=>{
        while(!disposed&&next<entry.length)await loadPiece(entry[next++]);
      }));
      batches?.flush();
    },
    get mounted(){return mounted.size;}, get ready(){return ready;},
    *cargoBodies(){
      if(cargoDebug)for(const entry of cargoDebug.values())yield* entry.bodies();
      for(const bodies of lampDebug.values())yield* bodies;
    },
    toggleCargoCollision(){
      legacyCargo=!legacyCargo;
      if(cargoDebug)for(const entry of cargoDebug.values())entry.swap();
      return legacyCargo;
    },
    toggleDoor(redDoors:readonly RedDoor[]=[], breached?:RedDoor){
      const nearby=breached
        ? pieces.find(p=>p.opened!==undefined&&matchesRedDoor(p,breached))
        : [...swings.keys()].filter(p=>doorDistance(p)<=3)
          .sort((a,b)=>doorDistance(a)-doorDistance(b))[0];
      if(!nearby)return;
      if(!breached&&redDoors.some(d=>d.locked&&matchesRedDoor(nearby,d)))return;
      const motion=swings.get(nearby);
      const door=aiDoor(nearby);
      let nextOpened:boolean|undefined;
      if(breached){
        nearby.opened=nextOpened=true;
        if(door){door.locked=false;door.opened=true;}
      }
      else if(!door){nearby.opened=!nearby.opened;nextOpened=nearby.opened;}
      else if(!door.locked){door.opened=!door.opened;nextOpened=door.opened;}
      if(nextOpened===undefined)return;
      if(nextOpened)motion?.aimAway();
      motion?.animate(0);
      playSpatialSound(world,breached?'door-pry':nextOpened?'door-open':'door-close',doorCenter(nearby));
    },
    update(dt:number,range:(p:Piece)=>number){
      if(failure)throw failure;
      for(const [p,physics] of nearbyPhysics){
        const distance=physics.distance();
        if(distance<9&&!physics.bodies.length&&!builds.has(p))physics.create();
        else if(distance>12){
          builds.delete(p);
          for(const body of physics.bodies)world.despawn(body).unwrap();
          physics.bodies.length=0;
        }
      }

      for(const {animate} of swings.values())animate(dt);
      const keepEntry=!ready||Math.hypot(...player.position.map((v,i)=>v-SUB_DIVE.spawn[i]))<12;
      for(const p of mounted.keys()){
        if(entryPieces.has(p)&&keepEntry)continue;
        if(gap(p)>range(p)+5)release(p);
      }
      buildNearby();
      if(occluded)batches!.hide(occluded(player.position));
      batches?.flush();
      const candidates=remaining.size?[...remaining]:
        pieces.filter(p=>!mounted.has(p)&&gap(p)<=range(p)).sort((a,b)=>gap(a)-gap(b));
      if(originX!==0)ready=!candidates.length&&!pending.size;
      for(const p of candidates){
        if(pending.size>=PIECE_LOAD_CONCURRENCY)break;
        if(pending.has(p))continue;
        pending.add(p);
        void loadPiece(p).catch(e=>{failure=e;}).finally(()=>pending.delete(p));
      }
    },
    dispose(){
      disposed=true;
      if(originX===0)delete player.freighterMoveReady;
      for(const wall of walls)world.despawn(wall).unwrap();
      for(const p of mounted.keys())release(p);
      batches?.flush();
      for(const handle of shared)assetsApi.release(handle).unwrap();
    },
  };
}
