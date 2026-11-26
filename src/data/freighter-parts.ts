import {RoomParts} from './room-models.ts';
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
  hatch?:boolean; cap?:'floor'|'roof'; variant?: import("./room-models.ts").ShipVariant; doorStyles?:readonly [number,number]};
const sides=['bow','stern','port','starboard'] as const;
const offset=(s:Socket)=>s.pos[s.normal[0]===0?0:2];
export function partKey({id,side,sockets,mask,shaftX,doorStyles,variant,hatch,cap}:Spec) {
  const profile=side==='interior'?'':sockets.map(s=>`${s.type}${offset(s)}`).join('');
  const frames=doorStyles?`-frames-${doorStyles.join('')}`:'';
  return `${id.toLowerCase()}/${side}-${mask}${profile.toLowerCase()}${shaftX===undefined?'':shaftX<0?'-west':'-east'}${hatch?'-hatch':''}${cap?`-${cap}`:''}${frames}${variant?`-${variant}`:''}`;
}
export function makePart(spec:Spec,shaftRise?:number) {
  const {id,side,sockets,mask}=spec;
  const states=Object.fromEntries(sockets.map((s,i)=>[`${s.side}:${offset(s)}`,mask&(1<<i)?'open' as const:'sealed' as const]));
  if(spec.hatch){
    const p=new RoomParts('hatch'), r=1.09375;
    for(const [x,z,a,b] of [[-2,-2,-r,2],[r,-2,2,2],[-r,-2,r,-r],[-r,r,r,2]]){
      p.block([x,-.125,z],[a,0,b],'deck-plate-b');
      const wx=x===-2&&a===-r?-r-.125:x, wz=z===-2&&b===-r?-r-.125:z;
      const X=x===r?r+.125:a, Z=z===r?r+.125:b;
      p.block([wx,0,wz],[X,1,Z],'door-frame');
    }
    p.block([0,1,-r],[r+.1875,1.125,r],'deck-plate-b');
    return p;
  }
  const p=buildRoom(id,states,sockets,side,spec.shaftX,undefined,undefined,spec.doorStyles,shaftRise,spec.variant);
  if(spec.cap==='floor') p.block([-1.875,-.375,-1.875],[1.875,-.25,1.875],'deck-plate-b');
  if(spec.cap==='roof') p.block([-2,3.875,-2],[2,4,2],'deck-plate-b');
  if(spec.variant){
    // The upper landing owns the 4U deck sheet. Reserve that thickness in
    // the lower wall/ceiling, but keep the outgoing stairs inside the well.
    const top=id.startsWith('RM-L')?8:4, lip=top-.125;
    const stairs=id==='CON-03'&&side==='interior'&&spec.variant!=='top';
    const shaft=id==='CON-04'&&side==='interior';
    const minY=shaft?(spec.cap==='floor'?-.5:-.125):stairs?-.125:-Infinity;
    const openFlight=(x:number,z:number)=>x>=-2.15625&&x<2.25&&z>=-.875&&z<.875;
    const prior=p.model.clip;
    p.model.clip=v=>v[1]>=minY&&
      (v[1]<lip||stairs&&openFlight(v[0],v[2])||shaft&&Math.abs(v[0])<1&&Math.abs(v[2])<1)&&(!prior||prior(v));
    p.solids=p.solids.flatMap(b=>{
      const min=[...b.min] as [number,number,number],max=[...b.max] as [number,number,number];
      min[1]=Math.max(minY,min[1]);
      if(max[1]<=min[1])return [];
      if(max[1]<=lip)return [{min,max}];
      const result:typeof p.solids=[];
      if(min[1]<lip)result.push({min,max:[max[0],lip,max[2]]});
      if(stairs||shaft){
        const x0=stairs?-2.15625:-1,x1=stairs?2.25:1,z0=stairs?-.875:-1,z1=stairs?.875:1;
        const a=Math.max(x0,min[0]),b=Math.min(x1,max[0]),c=Math.max(z0,min[2]),d=Math.min(z1,max[2]);
        if(a<b&&c<d)result.push({min:[a,Math.max(lip,min[1]),c],max:[b,max[1],d]});
      }
      return result;
    });
  }
  return p;
}
function* baseSpecs(id:RoomModuleId):Generator<Spec> {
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
export function* roomSpecs(id:RoomModuleId):Generator<Spec> {
  for(const spec of baseSpecs(id)) yield spec;
}
// Stair floors and the middle observation wall vary by level. The other ship walls share the same cut.
function shipGeometry(spec:Spec):Spec {
  if(spec.id==='CON-03' && spec.side!=='interior' && !(spec.side==='stern' && spec.variant==='middle'))
    return {...spec,variant:'ship'};
  return spec;
}
export function* shipSpecs(id:RoomModuleId):Generator<Spec> {
  const seen=new Set<string>();
  for(const spec of baseSpecs(id)){
    if(spec.doorStyles)continue;
    let variants:Spec[];
    if(id==='CON-03') variants=(['bottom','middle','top'] as const).map(variant=>({...spec,variant}));
    else if(id==='CON-04'&&spec.side==='interior') variants=[
      {...spec,variant:'ship'}, {...spec,variant:'ship',hatch:true}, {...spec,variant:'ship',cap:'roof'}, {...spec,variant:'ship',cap:'floor'}];
    else variants=[{...spec,variant:'ship'}];
    for(const candidate of variants){
      const part=shipGeometry(candidate),key=partKey(part);
      if(seen.has(key))continue;
      seen.add(key);
      yield part;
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
  const hatch=id==='CON-04'&&room.deck==='L0'&&room.pos[2]<20;
  return (hatch?['interior'] as const:['interior',...sides] as const).map(side=>{
    const chosen=sockets.filter(s=>side==='interior'?id==='CON-01'&&s.normal[2]!==0:s.side===side);
    const mask=chosen.reduce((m,s,i)=>m|(room.doors[sockets.indexOf(s)].state==='open'?1<<i:0),0);
    const variant:Spec['variant']=id!=='CON-03'?'ship':room.deck==='L0'?'top':room.deck==='B2'||room.pos[0]<0?'bottom':'middle';
    const cap=id==='CON-04'&&side==='interior'?(room.deck==='B2'?'floor' as const:room.deck==='B1'&&room.pos[0]===-32?'roof' as const:undefined):undefined;
    return shipGeometry({id,side,sockets:chosen,mask,variant,cap,hatch,shaftX:id==='RM-L02'&&side==='interior'?-4-room.pos[0]:undefined});
  });
}
