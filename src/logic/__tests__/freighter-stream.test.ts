import { expect, it } from 'vitest';
import { MeshRenderer, PointLight, SpotLight } from '@forgeax/engine/render';
import { Collider } from '@forgeax/engine/physics';
import { Transform } from '@forgeax/engine/scene';
import { upperHullPieces, upperLegacySolids } from '../../data/l1-l2-assets.ts';
import { BOARDING, SHIP_SHELLS, SUB_DIVE } from '../../data/room-modules.ts';
import { CEILING_UV_LAMP, RoomParts, STAIR_UV_LAMP, buildStairUvLamp } from '../../data/room-models.ts';
import { TUNING } from '../../data/config.ts';
import type { V3 } from '../../data/voxel-shapes.ts';
import { shipLayout, type Piece } from '../freighter-layout.ts';
import { createDive, targetAt } from '../dive.ts';
import { segmentBlocked } from '../navigation.ts';
import { createFreighterStream, divePieceRange, isEntryPiece, seaBarriers } from '../../view/freighter-streamer.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const piece = (key:string,pos:V3):Piece => ({key,pos,outside:false,turns:0,parts:()=>new RoomParts(key)});

it('shares 24 static boxes per update, cancels unloaded jobs and keeps surface handles until disposal',async()=>{
  const player={position:[0,0,0] as V3};
  const boxes=new Set<number>(),handles=new Set<number>(),loads:string[]=[];
  let serial=0;
  const ok=<T>(value:T)=>({unwrap:()=>value});
  const world={
    spawn(...fields:{component:unknown}[]){
      const id=++serial;
      if(fields.some(f=>f.component===Collider))boxes.add(id);
      return ok(id);
    },
    despawn(id:number){boxes.delete(id);return ok(undefined);},
  };
  const assets={parseGuid:(g:string)=>g,async load(g:string){
    loads.push(g);handles.add(++serial);return ok(serial);
  },release(id:number){expect(handles.delete(id)).toBe(true);return ok(undefined);}};
  const pieces=[1,2].map(x=>{
    const p=piece('wall',[x,0,0]),part=p.parts();
    for(let i=0;i<35;i++)part.solids.push({min:[0,0,i],max:[1,1,i+1]});
    part.decals.push({decal:'crew-notices',pos:[0,0,0],yaw:0});
    p.parts=()=>part;
    return p;
  });
  const stream=createFreighterStream({world,assets,salvagePlayer:player} as never,
    {meshes:{wall:'wall'},materials:['steel'],deckMaterial:'floor',
      decals:{'crew-notices':{mesh:'sign',mat:'paper'}},
      uvScatter:{wall:{mesh:'wall',mat:'uv'},ceiling:{mesh:'ceiling',mat:'uv'}}},pieces,0,false);
  const tick=async()=>{stream.update(.016,()=>10);await flush();};
  await stream.loadEntry();
  expect(loads.filter(g=>g==='paper'||g==='uv').sort()).toEqual(['paper','uv']);
  await tick();
  expect(boxes.size).toBe(6);
  await tick();
  expect(boxes.size).toBe(6+24);
  await tick();
  expect(boxes.size).toBe(6+48);
  player.position=[30,0,0];
  await tick();await tick();
  expect(boxes.size).toBe(6);
  player.position=[0,0,0];
  await tick();await tick();await tick();await tick();
  expect(boxes.size).toBe(6+70);
  expect(loads.filter(g=>g==='paper')).toHaveLength(1);
  stream.dispose();
  expect(handles.size).toBe(0);
  expect(boxes.size).toBe(0);
});

it('swaps actual exterior colliders and leaves the mesh and its lighting mounted', async () => {
  const {key,parts}=upperHullPieces().find(p=>p.key==='l1-boat-port')!;
  parts.model.lights=[{kind:'point',at:[0,2,0],intensity:1,color:'hull-steel',range:3}];
  const boat:Piece={...piece(key,[0,0,0]),parts:()=>parts};
  const spawned=new Map<number,unknown[]>();
  let serial=0;
  const ok=<T>(value:T)=>({unwrap:()=>value});
  const world={
    spawn(...fields:{component:unknown}[]){spawned.set(++serial,fields.map(f=>f.component));return ok(serial);},
    despawn(id:number){expect(spawned.delete(id)).toBe(true);return ok(undefined);},
  };
  const assets={parseGuid:(g:string)=>g,async load(){return ok(++serial);},release(){return ok(undefined);}};
  const stream=createFreighterStream({world,assets,salvagePlayer:{position:[0,0,0]}} as never,
    {meshes:{[key]:key},materials:['steel'],deckMaterial:'deck',decals:{}},[boat],1,false,undefined,undefined,true);
  await stream.loadEntry([boat]);
  const entitiesWith=(component:unknown)=>[...spawned].filter(([,fields])=>fields.includes(component)).map(([id])=>id);
  const light=entitiesWith(PointLight), mesh=entitiesWith(MeshRenderer), initial=entitiesWith(Collider);
  expect(light).toHaveLength(1);
  expect(mesh).toHaveLength(1);
  expect([...stream.cargoBodies()]).toEqual(initial);
  expect(initial).toHaveLength(parts.solids.length);
  expect(stream.toggleCargoCollision()).toBe(true);
  expect([...stream.cargoBodies()]).toEqual(entitiesWith(Collider));
  expect(entitiesWith(Collider)).toHaveLength(upperLegacySolids.get(parts)!.length);
  expect(initial.some(id=>spawned.has(id))).toBe(false);
  expect(stream.toggleCargoCollision()).toBe(false);
  expect(entitiesWith(Collider)).toHaveLength(initial.length);
  expect(entitiesWith(PointLight)).toEqual(light);
  expect(entitiesWith(MeshRenderer)).toEqual(mesh);
  stream.dispose();
  expect(spawned.size).toBe(0);
});

it('finishes entry first, retains pieces across the dead band, and releases late loads after exit', async () => {
  const sub=piece('submarine', SUB_DIVE.mooring), cabin=piece('cabin',[10,-20,0]), late=piece('late',[50,-20,0]);
  let serial=0, finishLoad!:()=>void;
  const entities=new Set<number>(), handles=new Map<number,string>(), requests:string[]=[];
  const ok=<T>(value:T)=>({unwrap:()=>value});
  const player={position:SUB_DIVE.spawn as V3};
  const world={
    spawn(){const id=++serial;entities.add(id);return ok(id);},
    despawn(id:number){expect(entities.delete(id)).toBe(true);return ok(undefined);},
  };
  const assets={
    parseGuid:(guid:string)=>guid,
    async load(guid:string){
      requests.push(guid);
      if(guid==='late')await new Promise<void>(resolve=>{finishLoad=resolve;});
      const id=++serial;handles.set(id,guid);return ok(id);
    },
    release(id:number){expect(handles.delete(id)).toBe(true);return ok(undefined);},
  };
  const reports:number[][]=[];
  const stream=createFreighterStream({world,assets,salvagePlayer:player} as never,
    {meshes:{submarine:'submarine',cabin:'cabin',late:'late'},materials:['steel'],deckMaterial:'deck',decals:{}},
    [cabin,late,sub],0,false,(loaded,total)=>reports.push([loaded,total]));
  const tick=async()=>{stream.update(.016,()=>10);await flush();};
  player.position=cabin.pos;
  await tick();
  expect(requests).toContain('submarine');
  expect(requests).not.toContain('cabin');
  expect(reports).toEqual([[0,1],[1,1]]);
  expect(stream.ready).toBe(true);
  await tick();
  expect([...handles.values()]).toContain('cabin');
  player.position=[22,-20,0];
  await tick();
  expect([...handles.values()]).toContain('cabin');
  player.position=late.pos;
  await tick();
  expect([...handles.values()]).not.toContain('cabin');
  expect(requests).toContain('late');
  stream.dispose();
  expect(entities.size).toBe(0);
  finishLoad();await flush();
  expect(handles.size).toBe(0);
  expect(stream.mounted).toBe(0);
});

it('loads exterior and reef meshes at 32m and keeps them mounted through 37m',async()=>{
  const candidates=[{...piece('outside',[0,0,0]),outside:true},piece('reef-0',[0,0,0])];
  const player={position:[34,0,0] as V3};
  let id=0;
  const ok=<T>(value:T)=>({unwrap:()=>value});
  const world={spawn:()=>ok(++id),despawn:()=>ok(undefined)};
  const assets={parseGuid:(guid:string)=>guid,load:async()=>ok(++id),release:()=>ok(undefined)};
  const stream=createFreighterStream({world,assets,salvagePlayer:player} as never,
    {meshes:{outside:'outside','reef-0':'reef-0'},materials:['steel'],deckMaterial:'deck',decals:{}},candidates,1,false);
  const counts=[];
  for(const distance of [33,32,37,37.01]){
    player.position=[distance+1,0,0];
    stream.update(.016,divePieceRange);
    await flush();
    counts.push(stream.mounted);
  }
  expect(counts).toEqual([0,2,2,0]);
  expect(divePieceRange({key:'seabed-0-0',outside:true})).toBe(65);
  stream.dispose();
});

it('faces the port entrance from offshore and encloses both return routes',()=>{
  const {pieces,ship}=shipLayout(4);
  const sub=pieces.find(p=>p.key==='submarine')!;
  const {spawn,extraction,yaw,pitch}=SUB_DIVE;
  expect(Math.hypot(...sub.pos.map((v,i)=>v-spawn[i]))).toBeCloseTo(7.55,2);
  expect(Math.hypot(...extraction.map((v,i)=>v-spawn[i]))).toBeCloseTo(7.21,2);
  const forward=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch)];
  const delta=BOARDING.map((v,i)=>v+(i===1?1.2:0)-spawn[i]);
  expect(forward.reduce((sum,v,i)=>sum+v*delta[i],0)/Math.hypot(...delta)).toBeCloseTo(1);
  expect(spawn[1]).toBeLessThan(TUNING.surfaceY);
  for(const point of [extraction,spawn]){
    const [x,y,z]=point.map((v,i)=>v-sub.pos[i]),a=sub.yaw!;
    const local=[x*Math.cos(a)-z*Math.sin(a),y,x*Math.sin(a)+z*Math.cos(a)];
    for(const {min,max} of sub.parts().solids){
      const clearance=Math.hypot(...local.map((v,i)=>Math.max(min[i]-v,0,v-max[i])));
      expect(clearance).toBeGreaterThan(TUNING.playerRadius);
    }
  }
  expect(targetAt(createDive(4),extraction,0,0)?.type).toBe('boat');
  expect(targetAt(createDive(4),BOARDING,0,0)?.type).not.toBe('boat');
  const entry=pieces.filter(isEntryPiece);
  for(const key of ['submarine','l0-boarding-gate'])expect(entry.some(p=>p.key===key)).toBe(true);
  for(const prefix of ['seabed-','freeboard-','con-'])expect(entry.some(p=>p.key.startsWith(prefix))).toBe(true);
  const walls=seaBarriers().map((w,i)=>({...w,pos:w.pos as unknown as V3,size:w.size as unknown as V3,id:String(i),material:'steel'}));
  expect(walls).toHaveLength(6);
  const points=[spawn,extraction,ship.breach,BOARDING,...[-58,58].flatMap(x=>[-11,11].map(z=>[x,SHIP_SHELLS.L0.floor,z] as V3))];
  for(const p of points)expect(segmentBlocked(spawn,p,walls,TUNING.playerRadius)).toBe(false);
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
    const outside=[...spawn];outside[axis]+=sign*200;
    expect(segmentBlocked(spawn,outside as unknown as V3,walls)).toBe(true);
  }
});

it('opens away from either side and restores the water door collider in both resting poses',async()=>{
  const p=piece('leaf',[0,0,0]);
  const leaf=p.parts();
  leaf.solids.push({min:[-.05,0,-.75],max:[.05,2,.75]});
  p.parts=()=>leaf;
  p.turns=1;
  p.opened=false;
  const player={position:[0,1,-1.5] as V3};
  let serial=0, visualZ=0;
  const colliders=new Map<number,V3>();
  const ok=<T>(value:T)=>({unwrap:()=>value});
  const world={
    spawn(...cs:{component:unknown;data:{pos?:V3}}[]){
      const id=++serial;
      if(cs.some(c=>c.component===Collider))colliders.set(id,cs.find(c=>c.component===Transform)!.data.pos!);
      return ok(id);
    },
    despawn(id:number){colliders.delete(id);return ok(undefined);},
    set(_id:number,_component:typeof Transform,data:{pos:V3}){visualZ=data.pos[2];return ok(undefined);},
    hasResource(){return false;},
  };
  const assets={parseGuid:(g:string)=>g,async load(){return ok(++serial);},release(){return ok(undefined);}};
  const stream=createFreighterStream({world,assets,salvagePlayer:player} as never,
    {meshes:{leaf:'leaf'},materials:['steel'],deckMaterial:'deck',decals:{}},[p],0,false);
  const tick=(dt:number)=>stream.update(dt,()=>10);
  await stream.loadEntry([p]);
  for(const side of [-1,1]){
    player.position=[0,1,side*1.5];
    expect(colliders.size).toBe(7); // six sea walls and the leaf
    stream.toggleDoor();
    expect(colliders.size).toBe(6);
    tick(.1);
    expect(side*visualZ).toBeLessThan(0);
    expect(colliders.size).toBe(6);
    tick(.25);
    tick(.25);
    expect(colliders.size).toBe(7);
    expect([...colliders.values()].at(-1)?.[2]).toBeCloseTo(visualZ);
    player.position=[.24,1,-side*.57];
    stream.toggleDoor();
    expect(colliders.size).toBe(6);
    tick(.1);
    expect(colliders.size).toBe(6);
    tick(.25);
  }
  expect(colliders.size).toBe(7);
  expect([...colliders.values()].at(-1)?.[2]).toBeCloseTo(0);
  stream.dispose();
});

it('mounts safe-room UV strip lamps with downward SpotLights, volumetric scatters, and L+1 side-wall pair', async () => {
  const {pieces}=shipLayout(4);
  const uvPieces=pieces.filter(p=>p.key===STAIR_UV_LAMP||p.key===CEILING_UV_LAMP||p.key==='l0-v6-companionway');
  expect(uvPieces.length).toBeGreaterThan(0);
  for(const p of uvPieces){
    const parts=p.parts();
    expect(parts.model.lights?.length).toBeGreaterThan(0);
    for(const l of parts.model.lights??[]){
      expect(l.kind).toBe('spot');
      expect(l.color).toBe('uv-purple');
    }
    expect(parts.scatters.length).toBeGreaterThan(0);
  }
  const l1Pair=pieces.filter(p=>p.key===STAIR_UV_LAMP&&Math.abs(p.pos[0]-21.5)<.01&&Math.abs(p.pos[2])>2.5);
  expect(l1Pair.map(p=>p.turns).sort()).toEqual([1,3]);

  const spawned:Array<Array<{component:unknown;data:Record<string,unknown>}>>=[];
  let serial=0;
  const ok=<T>(value:T)=>({unwrap:()=>value});
  const world={
    spawn(...components:Array<{component:unknown;data:Record<string,unknown>}>){spawned.push(components);return ok(++serial);},
    despawn(){return ok(undefined);},
  };
  const assets={parseGuid:(g:string)=>g,async load(){return ok(++serial);},release(){return ok(undefined);}};
  const lamp:Piece={key:STAIR_UV_LAMP,pos:[0,0,0],outside:false,turns:1,parts:buildStairUvLamp};
  const stream=createFreighterStream({world,assets,salvagePlayer:{position:[0,0,0] as V3}} as never,
    {meshes:{[STAIR_UV_LAMP]:STAIR_UV_LAMP},materials:['steel'],deckMaterial:'deck',decals:{},
      uvScatter:{'uv-scatter-wall':{mesh:'scatter-mesh',mat:'scatter-mat'}}},
    [lamp],0,false);
  stream.update(.016,()=>10);
  await flush();
  const spot=spawned.flat().find(c=>c.component===SpotLight);
  expect(spot).toBeDefined();
  expect(spot!.data.castShadow).toBe(false);
  const dir=spot!.data.direction as V3;
  expect(dir[0]).toBeCloseTo(0,5);
  expect(dir[1]).toBeLessThan(0);
  expect(dir[2]).toBeGreaterThan(0.2);
  expect(spawned.flat().filter(c=>c.component===PointLight)).toHaveLength(0);
  expect(spawned.flat().filter(c=>c.component===MeshRenderer)).toHaveLength(2); // lamp mesh + scatter mesh
  stream.dispose();
});
