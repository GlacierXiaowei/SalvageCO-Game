import { breadth } from './freighter-model.ts';
import { add, rotate, shipLayout, type Piece } from '../logic/freighter-layout.ts';
import { inside, offset, type Box, type Face, type Passage, type Region, type ShipGallery } from './arena-ship-gallery.ts';
import { MONSTER_SPAWN_ROOMS, UPPER_SPAWN_DECKS } from './monster-spawns.ts';
import { SOCKET_SIZES, SUB_DIVE, type Deck } from './room-modules.ts';
import type { Point } from './ship.ts';

export interface ShipRegion extends Region { deck: Deck }
export interface FreighterNavGraph extends ShipGallery {
  regions: ShipRegion[];
  contains: (r: Region,p: Point)=>boolean;
  spawnZones: Map<string, Box[]>;
  availableRoomIds: Set<string>;
  containers: Box[];
  doorSweeps: Box[];
}

const mid = (a:Point,b:Point):Point => [(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const bounds = (a:Point,b:Point):Box => ({
  min:[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2])],
  max:[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.max(a[2],b[2])],
});

// Rotated cargo and fittings need the world AABB of the oriented collision box.
function worldBox(p:Piece, b:Box & {quat?:readonly number[]}):Box {
  let {min,max}=b;
  if(b.quat){
    const [x,y,z,w]=b.quat, c=mid(min,max);
    const radius=(a:number,d:number,e:number)=>Math.abs(a)*(max[0]-c[0])+Math.abs(d)*(max[1]-c[1])+Math.abs(e)*(max[2]-c[2]);
    const h:Point=[radius(1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y)),
      radius(2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x)),
      radius(2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y))];
    min=offset(c,h,-1);max=offset(c,h);
  }
  return bounds(add(p.pos,rotate([...min],p.turns)),add(p.pos,rotate([...max],p.turns)));
}
// Subdivide long inclined shell panels before bounding them; their lower edges project under B1.
function shellBoxes(p:Piece,b:Box & {quat:readonly number[]},out:Box[]){
  const c=mid(b.min,b.max),[x,y,z,w]=b.quat;
  const n=[0,1,2].map(i=>Math.ceil((b.max[i]-b.min[i])/.75));
  const h:Point=[0,1,2].map(i=>(b.max[i]-c[i])/n[i]) as [number,number,number];
  for(let i=0;i<n[0];i++)for(let j=0;j<n[1];j++)for(let k=0;k<n[2];k++){
    const [u,v,t]=[i,j,k].map((a,d)=>(2*a+1-n[d])*h[d]);
    const dx=2*(y*t-z*v),dy=2*(z*u-x*t),dz=2*(x*v-y*u);
    const center=offset(c,[u+w*dx+y*dz-z*dy,v+w*dy+z*dx-x*dz,t+w*dz+x*dy-y*dx]);
    out.push(worldBox(p,{min:offset(center,h,-1),max:offset(center,h),quat:b.quat}));
  }
}
function faces(regions:Region[],solids:Box[],doors:Passage[]) {
  const result:Face[]=[];
  for(const b of solids){
    if(b.max[1]-b.min[1]<2.4)continue;
    const center=mid(b.min,b.max);
    // Clip full-height walls to each adjoining room, including the B1 side of tall holds.
    for(const r of regions){
      if(r.shaft||b.min[1]>r.min[1]+.5)continue;
      const bottom=Math.max(b.min[1],r.min[1]),top=Math.min(b.max[1],r.max[1]);
      if(top-bottom<2.4)continue;
      for(const axis of [0,2] as const)for(const sign of [-1,1] as const){
        const lat=axis===0?2:0,at=sign===1?b.max[axis]:b.min[axis];
        const lo=Math.max(b.min[lat],r.min[lat]),hi=Math.min(b.max[lat],r.max[lat]);
        if(hi-lo<.65)continue;
        const nearWall=Math.abs(at-r.min[axis])<=.35||Math.abs(at-r.max[axis])<=.35;
        if(!nearWall&&b.max[axis]-b.min[axis]<.55)continue;
        const p=[...center] as [number,number,number];p[axis]=at+sign*.46;p[lat]=(lo+hi)/2;p[1]=(bottom+top)/2;
        if(!inside(p,r))continue;
        let spans:[number,number][]=[[lo,hi]];
        for(const d of doors.filter(d=>d.rooms.includes(r.id)&&d.normal[axis]!==0&&Math.abs(d.pos[axis]-at)<.45)){
          const dLo=d.pos[lat]-d.width/2,dHi=d.pos[lat]+d.width/2;
          spans=spans.flatMap(([l,h])=>[[l,Math.min(dLo,h)],[Math.max(dHi,l),h]] as [number,number][]).filter(([l,h])=>h-l>=.65);
        }
        for(const span of spans)result.push({axis,sign,at,span,bottom,top,region:r.id,neighbours:[]});
      }
    }
  }
  for(let i=0;i<result.length;i++)for(let j=0;j<i;j++){
    const a=result[i],b=result[j];
    if(a.region!==b.region||a.axis===b.axis||Math.min(a.top,b.top)-Math.max(a.bottom,b.bottom)<.6)continue;
    if(a.at<b.span[0]-.28||a.at>b.span[1]+.28||b.at<a.span[0]-.28||b.at>a.span[1]+.28)continue;
    a.neighbours.push(j);b.neighbours.push(i);
  }
  return result;
}

function area(x:number,X:number,z:number,Z:number,y=-28):Box {
  return {min:[x,y,z],max:[X,y+4,Z]};
}

export function buildFreighterNavGraph(seed:number,mode:'full'|'deck',layout=shipLayout(seed,mode)):FreighterNavGraph {
  const {ship,pieces,views}=layout;
  const regions:ShipRegion[]=[],doors:Passage[]=[],solids:Box[]=[],seals:Box[]=[],doorSweeps:Box[]=[];
  const rooms=new Map<number,ShipRegion>();
  for(const [i,r] of ship.rooms.entries()){
    if(mode==='deck'&&!UPPER_SPAWN_DECKS.includes(r.deck))continue;
    if(r.junction?.endsWith('V5')||r.junction?.endsWith('PipeBand'))continue;
    const [x,y,z]=r.pos,[w,h,d]=r.size;
    const shaft=r.junction?null:r.module==='CON-03'?'V4':r.module==='CON-04'?'V6':null;
    const id=r.junction??(shaft?r.deck+'-'+shaft:r.module==='RM-S01'?[r.module,r.deck,x,z].join(':'):r.module);
    const region:ShipRegion={id,name:id,deck:r.deck,shaft,corridor:!!r.junction&&r.doors.length>1,
      min:[x-w/2,y,z-d/2],max:[x+w/2,y+h,z+d/2]};
    regions.push(region);rooms.set(i,region);
  }
  // Catwalks own the upper part of the double-height hold wherever their footprints overlap.
  regions.sort((a,b)=>b.min[1]-a.min[1]);
  const exterior:ShipRegion[]=[];
  function outside(id:string,deck:Deck,box:Box){
    const r:ShipRegion={id,name:id,deck,...box,corridor:true,shaft:null,
      max:deck==='L0'?[box.max[0],-17,box.max[2]]:box.max};
    exterior.push(r);regions.push(r);
  }
  outside('forecastle','L0',area(-58,-45,-11,11,-26));
  outside('bowPort','L0',area(-45,-39,-11,-8));
  outside('bowCenter','L0',area(-45,-42,-4,11));
  outside('bowNorth','L0',area(-42,-39,-4,-2));
  outside('bowSouth','L0',area(-42,-38,2,11));
  outside('pumpExit','L0',area(-39,-38,-11,-2));
  outside('deckCargoLanes','L0',area(-38,16,-11,11));
  outside('portWalk','L0',area(16,50,-11,-8));
  outside('l0MessOuter','L0',area(16,50,8,11));
  outside('stern','L0',area(50,58,-11,11));
  outside('l1Port','L+1',area(18,48,-8,-6,-24));
  outside('l1Starboard','L+1',area(18,48,6,8,-24));
  outside('l1Fore','L+1',area(16,18,-8,8,-24));
  outside('l1Aft','L+1',area(48,50,-8,8,-24));
  outside('l2PortWing','L+2',area(14,20,-11,-6,-20));
  outside('l2StarboardWing','L+2',area(14,20,6,11,-20));
  outside('l2RadarDeck','L+2',area(34,46,-6,6,-20));

  function link(a:ShipRegion,b:ShipRegion,pos:Point,normal:Point,width:number,height:number,leaf?:Piece){
    const locked=[a,b].some(r=>r.id==='RM-S05'||r.id==='RM-M04');
    doors.push({id:a.id+'/'+b.id+'@'+pos.join(','),rooms:[a.id,b.id],pos,normal,width,height,locked,
      hinged:!!leaf,opened:!leaf,progress:leaf?0:1,turns:leaf?leaf.turns:0,flip:leaf?.flipHinge===true});
    if(leaf){
      const half=width/2,extra=leaf.openAngle?width*Math.abs(Math.cos(leaf.openAngle)):0;
      doorSweeps.push(worldBox(leaf,{min:[-.125,0,-half-.125-extra],max:[width+.125,height,half+.125]}));
    }
  }
  for(const [i,a] of rooms)for(const d of ship.rooms[i].doors){
    if(d.state!=='open'||(Array.isArray(d.peer)&&d.peer[0]<i))continue;
    const b=Array.isArray(d.peer)?rooms.get(d.peer[0]):exterior.find(r=>r.deck===a.deck&&inside(offset(d.pos,d.normal,.1),r));
    if(!b||a.deck!==b.deck)throw new Error('Unpaired passage '+a.id+' '+d.pos);
    const leaf=pieces.find(p=>p.opened!==undefined&&p.framePos!.every((v,k)=>v===d.pos[k]));
    const [w,h]=SOCKET_SIZES[d.type];
    link(a,b,d.pos,d.normal,d.width??w,h,leaf);
  }
  // Join touching outdoor strips across the full common edge, never across deck levels.
  for(const a of exterior)for(const b of exterior)for(const axis of [0,2] as const){
    if(a.deck!==b.deck||a.max[axis]!==b.min[axis])continue;
    const lat=2-axis,lo=Math.max(a.min[lat],b.min[lat]),hi=Math.min(a.max[lat],b.max[lat]);
    if(hi<=lo)continue;
    const y=Math.max(a.min[1],b.min[1]),at=a.max[axis];
    for(let t=lo;t<hi;t+=3){
      const width=Math.min(3,hi-t),c=t+width/2;
      link(a,b,axis===0?[at,y,c]:[c,y,at],axis===0?[1,0,0]:[0,0,1],width,4);
    }
  }

  const containers:Box[]=[],open:Box[]=[];
  const active=pieces.filter(p=>!/^(seabed-|reef-|submarine|keel-weed-)/.test(p.key)&&
    (mode==='full'||p.pos[1]>=-28));
  for(const p of active){
    if(p.opened!==undefined)continue;
    for(const plate of p.plates??[]){
      solids.push(bounds(offset(plate.pos,plate.size,-.5),offset(plate.pos,plate.size,.5)));
    }
    const parts=p.parts();
    for(const box of parts.solids as (Box & {quat?:readonly number[]})[]){
      if(box.quat&&/^(b2-|freeboard-)/.test(p.key))shellBoxes(p,{...box,quat:box.quat},solids);
      else solids.push(worldBox(p,box));
    }
    if(p.key.startsWith('l0-freight-')){
      const box=worldBox(p,{min:[-3,0,-1.25],max:[3,2.59375,1.25]});
      containers.push(box);
      if(p.key.endsWith('-open')||p.key.endsWith('-ruptured'))open.push(box);
    }
  }
  if(mode==='full'){
    seals.push({min:[-14,-36,-7.05],max:[2,-28,-7]});
    for(const r of regions.filter(r=>r.deck==='B1')){
      for(const hold of regions.filter(h=>h.deck==='B2'&&h.max[1]===-28)){
        const x=Math.max(r.min[0],hold.min[0]),X=Math.min(r.max[0],hold.max[0]);
        const z=Math.max(r.min[2],hold.min[2]),Z=Math.min(r.max[2],hold.max[2]);
        if(X<=x||Z<=z)continue;
        seals.push({min:[x,-32.05,z],max:[X,-32,Z]});
        // Only the edges internal to a hold separate decks. Other edges carry B1 passages.
        for(const at of [x,X])if(at>hold.min[0]&&at<hold.max[0])
          seals.push({min:[at-.01,-32,z],max:[at+.01,-28,Z]});
        for(const at of [z,Z])if(at>hold.min[2]&&at<hold.max[2]){
          const gap=doors.find(d=>d.rooms.includes(r.id)&&d.normal[2]!==0&&d.pos[2]===at);
          const spans=gap?[[x,gap.pos[0]-gap.width/2],[gap.pos[0]+gap.width/2,X]]:[[x,X]];
          for(const [lo,hi] of spans)if(hi>lo)
            seals.push({min:[lo,-32,at-.01],max:[hi,-28,at+.01]});
        }
      }
    }
  }
  seals.push({min:[-13.5,-28.05,-6.5],max:[1.5,-28,4.5]});
  const spawnZones=new Map<string,Box[]>(regions.map(r=>[r.id,[r]]));
  spawnZones.set('openDeckContainer',open);
  spawnZones.set('crane1',[area(-37,-30,-6,6)]);
  spawnZones.set('deckCrossLane',[area(-17,-14,-11,11)]);
  spawnZones.set('deckA5Outer',[area(-30,-23,5,11)]);
  spawnZones.set('deckB5Outer',[area(-23,-17,5,11)]);
  spawnZones.set('brokenBridgeDeck',[area(4,10,-7,7)]);
  spawnZones.set('l0KitchenPrep',[area(22,30,5.5,8)]);
  spawnZones.set('l0MessOuter',[area(38,50,8,11)]);
  const availableRoomIds=new Set(MONSTER_SPAWN_ROOMS.filter(r=>spawnZones.get(r.id)?.length).map(r=>r.id));
  const surfaces=faces(regions,solids,doors);
  solids.push(...seals);
  const upperDecks=regions.filter(r=>r.deck==='L+1'||r.deck==='L+2');
  const contains=(r:Region,p:Point)=>{
    if(!inside(p,r))return false;
    // The raised L0 envelope must not claim upper walkways or bridge wings.
    if(r.max[1]===-17&&p[1]>=-24&&upperDecks.some(upper=>inside(p,upper)))return false;
    if(r.min[1]===-26||r.min[1]===-28){
      return Math.abs(p[2])<=breadth(p[0],58,11);
    }
    if(r.min[1]===-36&&p[1]>=-32)return !regions.some(other=>other.deck==='B1'&&inside(p,other));
    return true;
  };
  return {contains,regions,doors,solids,surfaces,seals,containers,spawnZones,availableRoomIds,doorSweeps,
    spawn:SUB_DIVE.spawn,squad:[],views,pieces:active};
}
