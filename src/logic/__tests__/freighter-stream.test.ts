import { expect, it } from 'vitest';
import { BOARDING, SHIP_SHELLS, SUB_DIVE } from '../../data/room-modules.ts';
import { RoomParts } from '../../data/room-models.ts';
import { TUNING } from '../../data/config.ts';
import type { V3 } from '../../data/voxel-shapes.ts';
import { shipLayout, type Piece } from '../freighter-layout.ts';
import { createDive, targetAt } from '../dive.ts';
import { segmentBlocked } from '../navigation.ts';
import { createFreighterStream, isEntryPiece, seaBarriers } from '../../view/freighter-streamer.ts';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const piece = (key:string,pos:V3):Piece => ({key,pos,outside:false,turns:0,parts:()=>new RoomParts(key)});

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

it('faces the port entrance from clear water at the submarine and encloses both return routes',()=>{
  const {pieces,ship}=shipLayout(4);
  const sub=pieces.find(p=>p.key==='submarine')!;
  const {spawn,extraction,yaw,pitch}=SUB_DIVE;
  const forward=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch)];
  const delta=BOARDING.map((v,i)=>v+(i===1?1.1:0)-spawn[i]);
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
