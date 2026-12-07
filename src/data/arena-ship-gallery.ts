import type { ClimbSurface } from './arena-gallery.ts';
import type { MonsterModelId } from './monster-models.ts';
import { FREIGHTER_PREVIEW_X, SOCKET_SIZES } from './room-modules.ts';
import type { Point } from './ship.ts';
import type { PlacedRoom } from '../logic/ship-assembler.ts';
import type { shipLayout } from '../../assets/freighter-preview.pack.ts';

export type Box = { min: Point; max: Point };
type Ship = ReturnType<typeof shipLayout>;
type Piece = Ship['pieces'][number];
export interface Region extends Box { id: string; name: string; corridor: boolean; shaft: 'V4'|'V6'|null }
export interface Passage {
  id: string; pos: Point; normal: Point; width: number; height: number; rooms: [string,string];
  hinged: boolean; locked: boolean; opened: boolean; progress: number; turns: number; flip: boolean;
}
export interface Face extends ClimbSurface { bottom: number; region: string; neighbours: number[] }
export interface ShipGallery {
  pieces: Piece[]; views: {eye:Point;look:Point}[]; regions: Region[]; solids: Box[]; seals: Box[];
  doors: Passage[]; surfaces: Face[]; spawn: Point; squad: {kind:MonsterModelId; pos:Point; region:string}[];
}
export const len3 = (a:Point,b:Point) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export const offset = (a:Point,b:Point,k=1):Point => [a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const world = (p:Point):Point => [p[0]+FREIGHTER_PREVIEW_X,p[1],p[2]];
const mid = (a:Point,b:Point):Point => [(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
export const inside = (p:Point,b:Box) => p.every((v,i)=>v>=b.min[i]&&v<=b.max[i]);
function rotate([x,y,z]:Point,q:number):Point {
  return ([[x,y,z],[-z,y,x],[-x,y,-z],[z,y,-x]] as Point[])[q];
}
const idOf=(r:PlacedRoom)=>r.junction??(r.module==='CON-03'?r.deck+'-V4':r.module);
const names:Record<string,string>={westCorridor:'B2 主走廊','RM-L02':'破口货舱','RM-M03':'工坊','RM-S04':'电工室',n1:'档案室',n2:'储藏室','B2-V4':'V4 下梯厅','B1-V4':'V4 上梯厅',b1StairLobby:'B1 楼梯走廊'};
function faces(regions:Region[],solids:Box[],doors:Passage[]) {
  const result:Face[]=[];
  for(const b of solids){
    if(b.max[1]-b.min[1]<2.4)continue;
    const center=mid(b.min,b.max);
    // Solid must belong to a cabin (prevents adjacent rooms' walls/furniture from leaking across partitions)
    // and reach the floor (prevents floating doorway/breach lintels from spawning mid-air climb paths).
    const r=regions.find(r=>inside(center,r));if(!r||b.min[1]>r.min[1]+.5)continue;
    const bottom=Math.max(b.min[1],r.min[1]),top=Math.min(b.max[1],r.max[1]);
    if(top-bottom<2.4)continue;
    for(const axis of [0,2] as const)for(const sign of [-1,1] as const){
      const lat=axis===0?2:0,at=sign===1?b.max[axis]:b.min[axis];
      const lo=Math.max(b.min[lat],r.min[lat]),hi=Math.min(b.max[lat],r.max[lat]);
      if(hi-lo<.65)continue;
      const nearWall=Math.abs(at-r.min[axis])<=.35||Math.abs(at-r.max[axis])<=.35;
      if(!nearWall&&b.max[axis]-b.min[axis]<.55)continue;
      const p=[...center] as [number,number,number];p[axis]=at+sign*.46;
      if(!inside(p,r))continue;
      let spans:[number,number][]=[[lo,hi]];
      for(const d of doors.filter(d=>d.rooms.includes(r.id)&&d.normal[axis]!==0&&Math.abs(d.pos[axis]-at)<.45)){
        const dLo=d.pos[lat]-d.width/2,dHi=d.pos[lat]+d.width/2;
        spans=spans.flatMap(([l,h])=>[[l,Math.min(dLo,h)],[Math.max(dHi,l),h]] as [number,number][]).filter(([l,h])=>h-l>=.65);
      }
      for(const span of spans)result.push({axis,sign,at,span,bottom,top,region:r.id,neighbours:[]});
    }
  }
  for(let i=0;i<result.length;i++)for(let j=0;j<i;j++){
    const a=result[i],b=result[j];
    if(a.region!==b.region||a.axis===b.axis||Math.min(a.top,b.top)-Math.max(a.bottom,b.bottom)<.6)continue;
    if(a.at<b.span[0]-.12||a.at>b.span[1]+.12||b.at<a.span[0]-.12||b.at>a.span[1]+.12)continue;
    a.neighbours.push(j);b.neighbours.push(i);
  }
  return result;
}
export function shipGallery(layout:Ship):ShipGallery {
  const rooms=layout.ship.rooms.filter(r=>(r.deck==='B2'||r.deck==='B1')&&Object.hasOwn(names,idOf(r)));
  const regions=rooms.map((r):Region=>{
    const [x,y,z]=world(r.pos),[sx,h,sz]=r.size;
    return {id:idOf(r),name:names[idOf(r)],min:[x-sx/2,y,z-sz/2],max:[x+sx/2,y+h,z+sz/2],
      corridor:r.junction==='westCorridor'||r.junction==='b1StairLobby',shaft:r.module==='CON-03'?'V4':null};
  });
  const doors:Passage[]=[],seals:Box[]=[];
  for(const r of rooms)for(const d of r.doors){
    const peer=Array.isArray(d.peer)?layout.ship.rooms[d.peer[0]]:undefined;
    const [w,h]=SOCKET_SIZES[d.type],pos=world(d.pos);
    if(!peer||!rooms.includes(peer)){
      const width=d.width??w;
      const ext:Point=d.normal[0]?[.12,2,width/2+.2]:[width/2+.2,2,.12];
      const center:Point=[pos[0],r.pos[1]+2,pos[2]];
      seals.push({min:offset(center,ext,-1),max:offset(center,ext)});continue;
    }
    if(rooms.indexOf(peer)<rooms.indexOf(r))continue;
    const leaf=layout.pieces.find(p=>p.opened!==undefined&&len3(p.framePos??p.pos,d.pos)<.02);
    doors.push({id:idOf(r)+'/'+idOf(peer),pos,normal:d.normal,width:d.width??w,height:h,rooms:[idOf(r),idOf(peer)],
      hinged:!!leaf,opened:!leaf,progress:leaf?0:1,locked:r.module==='RM-S05'||peer.module==='RM-S05',turns:leaf?.turns??0,flip:leaf?.flipHinge===true});
  }
  // Upper flight continues to L0 in the full ship. Cap the upper boundary, including its well.
  const upper=regions.find(r=>r.id==='B1-V4')!;
  seals.push({min:[upper.min[0],upper.max[1]-.125,upper.min[2]],max:upper.max});
  // Cap RM-L02's hull breach and upper B1 catwalk openings so neither player nor monsters exit the slice.
  const hold=regions.find(r=>r.id==='RM-L02');
  if(hold){
    seals.push(
      {min:[hold.min[0]+3.8,hold.min[1],hold.min[2]-.16],max:[hold.max[0]-3.8,hold.min[1]+3.6,hold.min[2]+.04]},
      {min:[hold.min[0]-.16,hold.min[1]+3.5,hold.max[2]-2.2],max:[hold.min[0]+.04,hold.max[1],hold.max[2]]},
      {min:[hold.max[0]-.04,hold.min[1]+3.5,hold.max[2]-2.2],max:[hold.max[0]+.16,hold.max[1],hold.max[2]]},
      {min:[hold.min[0]+5.8,hold.min[1]+3.5,hold.max[2]-.04],max:[hold.max[0]-5.8,hold.max[1],hold.max[2]+.16]},
    );
  }
  const pieces=layout.pieces.filter(p=>{
    if(p.outside)return false;
    if(rooms.some(r=>len3(r.pos,p.pos)<.01))return true;
    if(doors.some(d=>len3(world(p.framePos??p.pos),d.pos)<.15))return true;
    return p.key.startsWith('ceiling-lamp')&&regions.some(r=>inside(world(p.pos),r));
  });
  const solids:Box[]=[...seals];
  for(const p of pieces){
    if(p.opened!==undefined)continue;
    for(const b of p.parts().solids){
      const a=offset(world(p.pos),rotate(b.min,p.turns)),c=offset(world(p.pos),rotate(b.max,p.turns));
      solids.push({min:[Math.min(a[0],c[0]),Math.min(a[1],c[1]),Math.min(a[2],c[2])],max:[Math.max(a[0],c[0]),Math.max(a[1],c[1]),Math.max(a[2],c[2])]});
    }
  }
  const eye:Point=[15,-34.6,-1],specs:[MonsterModelId,string,Point][]=[
    ['drowned','westCorridor',[8,-34.65,-1]],['eel','westCorridor',[17,-33.8,-1]],
    ['juggernaut','RM-L02',[-1,-34.8,-2.5]],['spider','RM-M03',[4,-33.6,4]],
    ['crab','RM-S04',[12,-35,3]],['drowned','n1',[5,-34.6,-5]],['spider','n2',[11,-33.6,-5]],
    ['drowned','b1StairLobby',[24,-30.6,-4.5]]];
  return {pieces,views:[{eye,look:[8,-34.6,-1]}],regions,solids,seals,doors,surfaces:faces(regions,solids.slice(seals.length),doors),spawn:world(eye),
    squad:specs.map(([kind,region,pos])=>({kind,region,pos:world(pos)}))};
}
