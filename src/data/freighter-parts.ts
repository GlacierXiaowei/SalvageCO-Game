import { RoomParts, buildRoom, corridorEnd } from './room-models.ts';
import { B2_JUNCTIONS, SOCKET_SIZES, fixedRoomSockets, type JunctionId, ROOM_MODULES, type RoomModuleId, type Side, type Socket } from './room-modules.ts';
import { beam, precisionCeiling, precisionDeck, precisionWall, fittedFrame, type DeckGrid } from './room-kit.ts';
import { onWall } from './decals.ts';
import { assembleShip, type PlacedRoom } from '../logic/ship-assembler.ts';

export const ROOM_GROUPS = {
  junctions:['CON-01','CON-02','CON-03','CON-04'],
  small:['RM-S01','RM-S02','RM-S03','RM-S04','RM-S05'],
  medium:['RM-M01','RM-M02','RM-M03','RM-M04'],
  freight:['RM-L01'], breach:['RM-L02'], engine:['RM-L03'],
} as const satisfies Record<string,readonly RoomModuleId[]>;
type Spec = {grid?:DeckGrid; id:RoomModuleId; side:Side|'interior'; sockets:readonly Socket[]; mask:number; shaftX?:number;
  junction?:JunctionId; wear?:number; hydrant?:boolean; passage?:'open'|'portal'|'mouth'; hatch?:boolean; cap?:'floor'; variant?: import("./room-models.ts").ShipVariant; doorStyles?:readonly [number,number]};
const sides=['bow','stern','port','starboard'] as const;
const offset=(s:Socket)=>s.pos[s.normal[0]===0?0:2];
export function partKey({id,side,sockets,mask,shaftX,doorStyles,variant,hatch,cap,wear,hydrant,passage,junction,grid}:Spec) {
  if(junction)return `con-02/join-${junction.toLowerCase()}`;
  const profile=side==='interior'?'':sockets.map(s=>`${s.type}${offset(s)}`).join('');
  const frames=doorStyles?`-frames-${doorStyles.join('')}`:'';
  return `${id.toLowerCase()}/${side}-${mask}${profile.toLowerCase()}${shaftX===undefined?'':shaftX<0?'-west':'-east'}${hatch?'-hatch':''}${cap?`-${cap}`:''}${frames}${variant?`-${variant}`:''}${wear?`-wear${wear}`:''}${hydrant?'-hydrant':''}${passage?`-${passage}`:''}${grid?'-b2':''}`;
}
function builtJunction(id:JunctionId){
  const site=B2_JUNCTIONS[id],p=new RoomParts('CON-02');
  const hx=site.size[0]/2,hz=site.size[2]/2,ceiling=3.75;
  const grid={x:site.x,z:site.z,turns:0};
  const placeholder=id==='n1'||id==='n2'||id==='n3';
  precisionDeck(p,hx,hz,true,[],undefined,grid);
  if (!placeholder) {
    // Frame stations land on solid web between the door jambs. The aft station in the
    // west corridor spans the full open turn, from the north wall to the south wall.
    const stations = {
      foreCorridor: [-36.5, -33.5], westCorridor: [3.25, 8.5, 13.5],
      southTurn: [], portGallery: [21.75, 25.75], starboardGallery: [21.75, 25.75],
    }[id].map(x => x - site.x);
    precisionCeiling(p, hx, hz, ceiling, () => {}, 0, {
      topY: 3.875, noLamp: true, noServices: true, beamStations: stations,
    });
    const acrossTurn = 18.75 - site.x;
    if (id === 'westCorridor') {
      const north = site.z - hz;
      const south = B2_JUNCTIONS.southTurn.z + B2_JUNCTIONS.southTurn.size[2] / 2;
      p.translated([0, 0, (north + south)/2 - site.z], span => {
        beam(span, acrossTurn, ceiling, (south - north)/2, 0, 4/32, 0, undefined, true);
      });
    }

    for (const side of sides) {
      const end = side === 'bow' || side === 'stern';
      let half = end ? hz : hx;
      const face = (side === 'bow' || side === 'port' ? -1 : 1) * (end ? hx : hz);
      let centerShift = 0;
      if (side === 'stern' && id === 'southTurn') continue;
      if (side === 'stern' && id === 'westCorridor') {
        // One X=20 wall owns both sides of Z=1. Its south end is the open passage at Z=3.
        const north = site.z - hz;
        const south = B2_JUNCTIONS.starboardGallery.z - B2_JUNCTIONS.starboardGallery.size[2]/2;
        half = (south - north)/2;
        centerShift = (south + north)/2 - site.z;
      }
      const openings = site.sockets.filter(s => s.side === side).map(socket => {
        const [width,height] = SOCKET_SIZES[socket.type];
        const clear = socket.passage === 'clear';
        const span = socket.width ?? (2*Math.round(width*16) + 10)/32;
        const head = (Math.round((socket.pos[1] + height)*32) + 5)/32;
        return { mid: offset(socket) - centerShift, width: span, sill: 0,
          top: clear && span >= 3 ? ceiling : head, open: true, raw: true };
      });
      if (openings.some(d => d.top === ceiling && d.width >= 2*half)) continue;
      const ribs = end ? [] : [...stations];
      if ((side === 'port' && id === 'westCorridor') || (side === 'starboard' && id === 'southTurn')) {
        ribs.push(acrossTurn);
      }
      p.translated([0,0,centerShift], wall => {
        // At the open turn there is no transverse wall to fill the usual corner rebate.
        const returns: [boolean, boolean] = [id !== 'starboardGallery', id !== 'southTurn'];
        precisionWall(wall, side, face, half, ceiling, openings, false, 0, undefined, undefined, ribs, returns);
        wall.precisionPatina(side, face, half, openings);
      });
    }
    return p;
  }
  p.block([-hx,ceiling,-hz],[hx,3.875,hz],'door-frame');
  for(const side of sides){
    const end=side==='bow'||side==='stern';
    const half=end?hz:hx,face=(side==='bow'||side==='port'?-1:1)*(end?hx:hz);
    const bounds=(a:number,b:number,y:number,top:number,back:number,front:number):
      [[number,number,number],[number,number,number]]=>{
      const low=face>0?face-front:face+back,high=face>0?face-back:face+front;
      return end?[[low,y,a],[high,top,b]]:[[a,y,low],[b,top,high]];
    };
    const skin=(a:number,b:number,base:number,top:number)=>{
      if(b<=a||top<=base)return;
      p.block(...bounds(a,b,base,top,0,.125),'wall-top');
      if(base<1.25)p.block(...bounds(a,b,base,Math.min(1.25,top),0,.125),'wall-mid',false);
      if(base<.25)p.block(...bounds(a,b,base,Math.min(.25,top),0,.125),'wall-skirt',false);
    };
    const sockets=site.sockets.filter(s=>s.side===side).sort((a,b)=>offset(a)-offset(b));
    let cursor=-half;
    for(const socket of sockets){
      const mid=offset(socket),[width,height]=SOCKET_SIZES[socket.type];
      const clear=socket.passage==='clear',span=socket.width??(2*Math.round(width*16)/32+10/32);
      const head=Math.round((socket.pos[1]+height)*32)/32;
      const bottom=clear&&span>=3?ceiling:head+5/32;
      const a=Math.max(-half,mid-span/2),b=Math.min(half,mid+span/2);
      if(a-cursor>1/32)skin(cursor,a,0,ceiling);
      skin(a,b,bottom,ceiling);
      if(placeholder&&socket.passage==='blocked'){
        fittedFrame(p,0,width,socket.pos[1],head,(a,b,y,t,back,front)=>bounds(a+mid,b+mid,y,t,back+.125,front+.125));
        const w=Math.round(width*16)/32;
        p.cbox(...bounds(mid-w,mid+w,socket.pos[1],head,.0625,.1875),1/32,'door-leaf',true);
        p.block(...bounds(mid-w,mid+w,0,socket.pos[1],.0625,.1875),'worn-steel');
      }
      cursor=b;
    }
    if(half-cursor>1/32)skin(cursor,half,0,ceiling);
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
export function makePart(spec:Spec,shaftRise?:number) {
  const {id,side,sockets,mask}=spec;
  if(spec.junction)return builtJunction(spec.junction);
  const states=Object.fromEntries(sockets.map((s,i)=>[`${s.side}:${offset(s)}`,mask&(1<<i)?'open' as const:'sealed' as const]));
  if(spec.hatch){
    const p=new RoomParts('hatch'), r=1.09375;
    // The north ladder lands through the same deck notch as B1. Its weather house exits east.
    for(const [x,z,a,b] of [[-2,-2,-r,2],[r,-2,2,2],[-r,-2,r,-1.875],[-r,r,r,2]])
      p.block([x,-.125,z],[a,0,b],'deck-plate-b');
    for(const [x,z,a,b] of [[-2,-2,-1.875,2],[-1.875,-2,1.875,-1.875],[-1.875,1.875,1.875,2],
      [1.875,-2,2,-.90625],[1.875,.90625,2,2]])
      p.block([x,0,z],[a,3.75,b],'wall-top');
    p.block([1.875,2.46875,-.90625],[2,3.75,.90625],'wall-top');
    p.block([-2,3.75,-2],[2,4,2],'deck-plate-b');
    p.decals.push(onWall('lab-exit','-x',1.875,0,2.76));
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
  const p=buildRoom(id,states,sockets,side,spec.shaftX,undefined,spec.wear,spec.doorStyles,shaftRise,spec.variant,spec.hydrant,spec.grid);
  // The full-width B/B leaves swing into the breach hold. Trim the low growth
  // in front of its two jambs without touching the wall skin or cargo fittings.
  if(id==='RM-L02'&&spec.variant&&side==='bow')
    for(const z of [-4,4])fitOpening(p,[-7.78125,0,z-1.25],[-7.5,.6875,z+1.25]);
  if(id==='RM-L02'&&spec.variant&&side==='starboard')
    fitOpening(p,[-.96875,4.125,5.625],[.96875,6.46875,6]);
  if(spec.variant){
    // The upper landing owns the 4U deck sheet. Reserve that thickness in
    // the lower wall/ceiling, but keep the outgoing stairs inside the well.
    const top=id.startsWith('RM-L')?8:4, lip=top-.125;
    const stairs=id==='CON-03'&&side==='interior'&&spec.variant!=='top';
    const shaft=id==='CON-04'&&side==='interior';
    const minY=shaft?(spec.cap==='floor'?-.5:-.125):stairs&&!spec.grid?-.125:-Infinity;
    const openFlight=(x:number,z:number)=>x>=-2.15625&&x<2.25&&z>=-.875&&z<.875;
    const prior=p.model.clip;
    p.model.clip=v=>v[1]>=minY&&
      (v[1]<lip||stairs&&openFlight(v[0],v[2])||shaft&&Math.abs(v[0])<1&&v[2]>=-1.875&&v[2]<1)&&(!prior||prior(v));
    p.solids=p.solids.flatMap(b=>{
      const min=[...b.min] as [number,number,number],max=[...b.max] as [number,number,number];
      min[1]=Math.max(minY,min[1]);
      if(max[1]<=min[1])return [];
      if(max[1]<=lip)return [{min,max}];
      const result:typeof p.solids=[];
      if(min[1]<lip)result.push({min,max:[max[0],lip,max[2]]});
      if(stairs||shaft){
        const x0=stairs?-2.15625:-1,x1=stairs?2.25:1,z0=stairs?-.875:-1.875,z1=stairs?.875:1;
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
  const sockets=fixedRoomSockets(id,room.deck).map((s,i):Socket=>{
    const d=room.doors[i];
    let x=d.pos[0]-room.pos[0],z=d.pos[2]-room.pos[2];
    for(let t=0;t<room.turns;t++) [x,z]=[z,-x];
    return {...s,type:d.type,pos:[x,d.pos[1]-room.pos[1],z]};
  });
  const hatch=id==='CON-04'&&room.deck==='L0'&&room.pos[2]<20;
  return (hatch?['interior'] as const:['interior',...sides] as const).map(side=>{
    const chosen=sockets.filter(s=>side==='interior'?id==='CON-01'&&s.normal[2]!==0:s.side===side);
    const mask=chosen.reduce((m,s,i)=>m|(room.doors[sockets.indexOf(s)].state==='open'?1<<i:0),0);
    const variant:Spec['variant']=id!=='CON-03'?'ship':room.deck==='B2'?'bottom':room.deck==='L+2'?'top':'middle';
    const cap=id==='CON-04'&&side==='interior'?(room.deck==='B2'?'floor' as const:undefined):undefined;
    const grid=room.deck==='B2'?{x:room.pos[0],z:room.pos[2],turns:room.turns}:undefined;
    const wallVariant=id==='CON-03'&&side==='stern'&&room.deck!=='B1'?'ship':variant;
    const spec:Spec=shipGeometry({id,side,sockets:chosen,mask,variant:wallVariant,cap,hatch,grid});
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
