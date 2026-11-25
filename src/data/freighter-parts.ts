import { buildRoom } from './room-models.ts';
import { ROOM_MODULES, type RoomModuleId, type Side, type Socket } from './room-modules.ts';
import type { PlacedRoom } from '../logic/ship-assembler.ts';

export const ROOM_GROUPS = {
  junctions:['CON-01','CON-02','CON-03','CON-04'],
  small:['RM-S01','RM-S02','RM-S03','RM-S04','RM-S05'],
  medium:['RM-M01','RM-M02','RM-M03','RM-M04'],
  freight:['RM-L01'], breach:['RM-L02'], engine:['RM-L03'],
} as const satisfies Record<string,readonly RoomModuleId[]>;
type Spec = {id:RoomModuleId; side:Side|'interior'; sockets:readonly Socket[]; mask:number; shaftX?:number;
  doorStyles?:readonly [number,number]};
const sides=['bow','stern','port','starboard'] as const;
const offset=(s:Socket)=>s.pos[s.normal[0]===0?0:2];
export function partKey({id,side,sockets,mask,shaftX,doorStyles}:Spec) {
  const profile=side==='interior'?'':sockets.map(s=>`${s.type}${offset(s)}`).join('');
  const frames=doorStyles?`-frames-${doorStyles.join('')}`:'';
  return `${id.toLowerCase()}/${side}-${mask}${profile.toLowerCase()}${shaftX===undefined?'':shaftX<0?'-west':'-east'}${frames}`;
}
export function makePart(spec:Spec,shaftRise?:number) {
  const {id,side,sockets,mask}=spec;
  const states=Object.fromEntries(sockets.map((s,i)=>[`${s.side}:${offset(s)}`,mask&(1<<i)?'open' as const:'sealed' as const]));
  return buildRoom(id,states,sockets,side,spec.shaftX,undefined,undefined,spec.doorStyles,shaftRise);
}
export function* roomSpecs(id:RoomModuleId):Generator<Spec> {
  const all=ROOM_MODULES[id].sockets;
  const interiorSockets=id==='CON-01'?all.filter(s=>s.normal[2]!==0):[];
  for(let mask=0;mask<1<<interiorSockets.length;mask++)
    for(const shaftX of id==='RM-L02'?[-6,6]:[undefined])
      yield {id,side:'interior',sockets:interiorSockets,mask,shaftX};
  for(const side of sides) {
    const original=all.filter(s=>s.side===side);
    const profiles=[original];
    if(id==='CON-02') {
      profiles.push(original.map(s=>({...s,type:'B'})));
      profiles.push(original.map(s=>({...s,pos:[s.pos[0]+Math.abs(s.normal[2]),s.pos[1],s.pos[2]+Math.abs(s.normal[0])]})));
    }
    for(const sockets of profiles) for(let mask=0;mask<1<<sockets.length;mask++) yield {id,side,sockets,mask};
    if((id==='RM-L01'&&side==='stern')||(id==='RM-L03'&&side==='bow')){
      for(let north=0;north<4;north++)for(let south=0;south<4;south++){
        if(north!==south)yield {id,side,sockets:original,mask:3,doorStyles:[north,south]};
      }
    }
    if(id==='RM-L02'&&side==='stern'){
      for(let south=0;south<4;south++)yield {id,side,sockets:original,mask:2,doorStyles:[0,south]};
    }
    if(id==='CON-03'&&(side==='bow'||side==='port')){
      for(let style=0;style<4;style++)yield {id,side,sockets:original,mask:1,doorStyles:[style,0]};
    }
    if(((id==='RM-M02'||id==='RM-M04')&&side==='bow')||(id==='RM-M03'&&(side==='bow'||side==='port'))){
      for(let style=0;style<4;style++)yield {id,side,sockets:original,mask:1,doorStyles:[style,0]};
    }
  }
}
export function placedSpecs(room:PlacedRoom):Spec[] {
  const id=room.module;
  const sockets=ROOM_MODULES[id].sockets.map((s,i):Socket=>{
    const d=room.doors[i];
    let x=d.pos[0]-room.pos[0],z=d.pos[2]-room.pos[2];
    for(let t=0;t<room.turns;t++) [x,z]=[z,-x];
    return {...s,type:d.type,pos:[x,d.pos[1]-room.pos[1],z]};
  });
  return (['interior',...sides] as const).map(side=>{
    const chosen=sockets.filter(s=>side==='interior'?id==='CON-01'&&s.normal[2]!==0:s.side===side);
    const mask=chosen.reduce((m,s,i)=>m|(room.doors[sockets.indexOf(s)].state==='open'?1<<i:0),0);
    return {id,side,sockets:chosen,mask,shaftX:id==='RM-L02'&&side==='interior'?-4-room.pos[0]:undefined};
  });
}
