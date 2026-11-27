import { RoomParts, buildRoom, corridorEnd, galleryChannel } from './room-models.ts';
import { B2_JUNCTIONS, type JunctionId, ROOM_MODULES, type RoomModuleId, type Side, type Socket } from './room-modules.ts';
import { precisionDeck, precisionWall } from './room-kit.ts';
import { assembleShip, type PlacedRoom } from '../logic/ship-assembler.ts';

export const ROOM_GROUPS = {
  junctions:['CON-01','CON-02','CON-03','CON-04'],
  small:['RM-S01','RM-S02','RM-S03','RM-S04','RM-S05'],
  medium:['RM-M01','RM-M02','RM-M03','RM-M04'],
  freight:['RM-L01'], breach:['RM-L02'], engine:['RM-L03'],
} as const satisfies Record<string,readonly RoomModuleId[]>;
type Spec = {id:RoomModuleId; side:Side|'interior'; sockets:readonly Socket[]; mask:number; shaftX?:number;
  junction?:JunctionId; wear?:number; hydrant?:boolean; passage?:'open'|'portal'|'mouth'; hatch?:boolean; cap?:'floor'|'roof'; variant?: import("./room-models.ts").ShipVariant; doorStyles?:readonly [number,number]};
const sides=['bow','stern','port','starboard'] as const;
const offset=(s:Socket)=>s.pos[s.normal[0]===0?0:2];
export function partKey({id,side,sockets,mask,shaftX,doorStyles,variant,hatch,cap,wear,hydrant,passage,junction}:Spec) {
  if(junction)return `con-02/join-${junction.toLowerCase()}`;
  const profile=side==='interior'?'':sockets.map(s=>`${s.type}${offset(s)}`).join('');
  const frames=doorStyles?`-frames-${doorStyles.join('')}`:'';
  return `${id.toLowerCase()}/${side}-${mask}${profile.toLowerCase()}${shaftX===undefined?'':shaftX<0?'-west':'-east'}${hatch?'-hatch':''}${cap?`-${cap}`:''}${frames}${variant?`-${variant}`:''}${wear?`-wear${wear}`:''}${hydrant?'-hydrant':''}${passage?`-${passage}`:''}`;
}
function builtJunction(id:JunctionId){
  const site=B2_JUNCTIONS[id],p=new RoomParts('CON-02');
  const hx=site.size[0]/2,hz=site.size[2]/2,h=2.8125;
  precisionDeck(p,hx,hz,true,[]);
  p.block([-hx,h,-hz],[hx,3.875,hz],'door-frame');
  for(const side of sides){
    const end=side==='bow'||side==='stern';
    const face=(side==='bow'||side==='port'?-1:1)*(end?hx:hz);
    const holes=site.sockets.filter(s=>s.side===side).map(s=>{
      const full=id==='portGallery'&&side==='bow';
      return {mid:offset(s),width:full?3.25:1.9375,top:full?h:2.46875,sill:0,open:true,raw:true};
    });
    precisionWall(p,side,face,end?hz:hx,h,holes,false,0,undefined,()=>h,[]);
  }
  if(id==='portGallery'){
    galleryChannel(p,-hx+.125,hx-.125,-hz);
    // Return the channel around the step where the 3.25 m gallery widens to 4 m.
    galleryChannel(p,-hx,-hx+.125,-1.625);
    p.block([-hx+.125,h-.5625,-hz+.21875],[-hx+.1875,h-.4375,-1.625+.21875],'copper-pipe');
  }
  return p;
}

function fitOpening(p:RoomParts,lo:[number,number,number],hi:[number,number,number]){
  p.carve(lo,hi);
  p.solids=p.solids.flatMap(b=>{
    if(lo.some((v,i)=>v>=b.max[i]||hi[i]<=b.min[i]))return [b];
    const min=[...b.min] as [number,number,number],max=[...b.max] as [number,number,number],out:typeof p.solids=[];
    for(const i of [0,1,2] as const){
      if(min[i]<lo[i]){const at=[...max] as typeof max;at[i]=lo[i];out.push({min:[...min],max:at});min[i]=lo[i];}
      if(max[i]>hi[i]){const at=[...min] as typeof min;at[i]=hi[i];out.push({min:at,max:[...max]});max[i]=hi[i];}
    }
    return out;
  });
}
// Fit the new V2 landing into the existing rail, leaving the perimeter grating and equipment intact.
function bridgeV2(p:RoomParts,x:number){
  const left=x-.625,right=x+.625,z0=-3.6875,z1=-2.09375;
  fitOpening(p,[left,3.5,z0-.09375],[right,4.875,z0+.09375]);
  for(const edge of [left,right-.0625])p.block([edge,3.3125,z0],[edge+.0625,3.5,z1],'door-frame');
  for(let z=z0;z<z1;z+=.25)p.block([left,3.40625,z],[right,3.5,Math.min(z+.09375,z1)],'worn-steel');
}
export function makePart(spec:Spec,shaftRise?:number) {
  const {id,side,sockets,mask}=spec;
  if(spec.junction)return builtJunction(spec.junction);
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
  if(spec.passage==='mouth'){
    // The hub has a 4 m envelope; return both flanks onto the corridor's 3.25 m shell.
    const p=new RoomParts(id), sign=side==='bow'||side==='port'?-1:1;
    const xFace=side==='bow'||side==='stern';
    const ledge=(lo:number,hi:number,y:number,top:number)=>{
      const face=sign<0?-2:1.875;
      p.block(xFace?[face,y,lo]:[lo,y,face],xFace?[face+.125,top,hi]:[hi,top,face+.125],'wall-mid');
    };
    for(const [lo,hi] of [[-2,-1.625],[1.625,2]])ledge(lo,hi,0,3.875);
    ledge(-1.625,1.625,2.8125,3.875);
    return p;
  }
  if(spec.passage){
    const p=new RoomParts(id);
    corridorEnd(p,side as 'bow'|'stern',true,spec.passage==='portal');
    return p;
  }
  const p=buildRoom(id,states,sockets,side,spec.shaftX,undefined,spec.wear,spec.doorStyles,shaftRise,spec.variant,spec.hydrant);
  // The full-width B/B leaves swing into the breach hold. Trim the low growth
  // in front of its two jambs without touching the wall skin or cargo fittings.
  if(id==='RM-L02'&&spec.variant&&side==='bow')
    for(const z of [-4,4])fitOpening(p,[-7.78125,0,z-1.25],[-7.5,.6875,z+1.25]);
  if(id==='RM-L02'&&spec.variant&&side==='starboard')
    fitOpening(p,[-.96875,4.125,5.625],[.96875,6.46875,6]);
  if(id==='RM-L02'&&spec.variant&&side==='interior')bridgeV2(p,spec.shaftX!);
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
let installed:PlacedRoom[]|undefined;
function installedRooms(){return installed??=assembleShip(42,'A').rooms;}
export function* shipSpecs(id:RoomModuleId):Generator<Spec> {
  const seen=new Set<string>();
  for(const room of installedRooms())if(room.module===id){
    for(const spec of placedSpecs(room,installedRooms())){
      const key=partKey(spec);
      if(!seen.has(key)){seen.add(key);yield spec;}
    }
  }
}
export function placedSpecs(room:PlacedRoom,rooms:readonly PlacedRoom[]=[room]):Spec[] {
  const id=room.module;
  if(room.junction)return [{id,side:'interior',sockets:[],mask:0,junction:room.junction}];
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
    const spec:Spec=shipGeometry({id,side,sockets:chosen,mask,variant,cap,hatch,shaftX:id==='RM-L02'&&side==='interior'?-4-room.pos[0]:undefined});
    if(id==='CON-02' && mask===0 && side!=='interior'){
      const firstBlind=room.doors.findIndex(d=>d.state==='sealed');
      if(firstBlind>=0 && sockets[firstBlind].side===side)spec.hydrant=true;
    }
    if(id==='CON-01'){
      const [x,y,z]=room.pos;
      const cellX=Math.floor(x/4),cellZ=Math.floor(z/4);
      const hash=Math.imul(cellX,73856093)^Math.imul(cellZ,19349663)^Math.imul(y,83492791)^11;
      const mixed=Math.imul(hash^(hash>>>16),0x85ebca6b);
      const wear=((cellX+cellZ)&1)*3+((mixed^(mixed>>>13))>>>0)%3;
      if(side==='interior'&&(wear===4||wear===5))spec.wear=wear;
      if(side==='starboard'||side==='port')spec.wear=wear;
      if(side==='port'&&room.hydrant)spec.hydrant=true;
    }
    if(side!=='interior'&&(id==='CON-01'||id==='CON-02')){
      const link=chosen.length?room.doors[sockets.indexOf(chosen[0])].peer:undefined;
      const peer=typeof link==='object'?rooms[link[0]]:undefined;
      if(peer?.module==='CON-01'||id==='CON-01'&&peer?.module==='CON-02')
        spec.passage=id==='CON-02'?'mouth':peer.module==='CON-02'||side==='stern'?'portal':'open';
    }
    return spec;
  });
}
