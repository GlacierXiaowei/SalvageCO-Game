import { voxelizeModel } from './voxelize.ts';
import { ARENA_TUNING, MONSTER_SCALE, MONSTER_STATS } from '../data/arena-gallery.ts';
import { MONSTER_MODELS, type MonsterModelId as Kind } from '../data/monster-models.ts';
import type { Point } from '../data/ship.ts';
import { inside, len3, offset, type Box, type Passage, type Region, type ShipGallery } from '../data/arena-ship-gallery.ts';

type Vec=[number,number,number];
type Body={width:number;height:number;mode:'swim3d'|'wall'|'floor'};
const scaledBody=(kind:Kind,width:number,height:number,mode:Body['mode']):Body=>{
  const scale=MONSTER_SCALE[kind];
  return {width:width*scale,height:height*scale,mode};
};
export const bodies:Record<Kind,Body>={
  drowned:scaledBody('drowned',.8,1.78,'swim3d'),eel:scaledBody('eel',.45,.45,'swim3d'),
  spider:scaledBody('spider',1.46,.78,'wall'),crab:scaledBody('crab',1.51,1.5,'floor'),
  juggernaut:scaledBody('juggernaut',1.78,2.36,'floor')
};
export const fitsDoor=(kind:Kind,d:Passage)=>!d.locked&&bodies[kind].width<=d.width&&bodies[kind].height<=d.height;
export interface Node {p:Point;r:Region;id:number;face:number;door?:Passage;hinge?:boolean}
interface Graph { nodes:Node[]; edges:number[][]; bins:Map<number,number[]>; hinges:Map<string,Point>; compSize:Int32Array }
const bin=(x:number,y:number,z:number)=>(x*128+y)*128+z;
/** Static collision bin size (m). Small bins keep the box list per sweep short in cluttered rooms. */
const CELL=1;
const mix=(a:Point,b:Point,t:number):Point=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];

const extents=(k:Kind,axis?:0|2):Vec=>{
  const {width:w,height:h}=bodies[k];
  return axis===0?[h/2,w/2,w/2]:axis===2?[w/2,w/2,h/2]:[w/2,h/2,w/2];
};
// Slab intersection against an expanded solid also checks the space between samples.
function sweep(a:Point,b:Point,box:Box,e:Point){
  let lo=0,hi=1;
  for(let i=0;i<3;i++){
    const d=b[i]-a[i],l=box.min[i]-e[i]+.00001,h=box.max[i]+e[i]-.00001;
    if(Math.abs(d)<1e-8){if(a[i]<l||a[i]>h)return false;}
    else{const x=(l-a[i])/d,y=(h-a[i])/d;lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));if(lo>hi)return false;}
  }
  return true;
}
export const SWIM_HEADROOM = 0.22;
export const SAFE_ENTER = 0.28, SAFE_EXIT = 0.16, SEA_MARGIN = 0.6;
const roomInset = (p: Point, room: Box) => Math.min(p[0] - room.min[0], room.max[0] - p[0], p[2] - room.min[2], room.max[2] - p[2]);

export function isInsideSafeRoom(p: Point, room: Box, wasInside: boolean): boolean {
  return inside(p, room) && roomInset(p, room) >= (wasInside ? SAFE_EXIT : SAFE_ENTER);
}
export const doorClosed = (d: Passage) => d.hinged && !d.opened && d.progress <= 0.05;
const swimTopExtent = (k: Kind) => Math.max(bodies[k].height / 2, MONSTER_STATS[k].size[1] / 2);
export function doorBox(d:Passage):Box{
  const half:Point=d.normal[0]?[.07,d.height/2,d.width/2]:[d.width/2,d.height/2,.07];
  const c=offset(d.pos,[0,d.height/2,0]);return {min:offset(c,half,-1),max:offset(c,half)};
}
// Conservative boxes follow the actual hinged leaf, including its thickness at 90°.
export function leafBoxes(d:Passage):Box[]{
  const half=Math.round(d.width*16)/32,sign=d.flip?-1:1,phase=d.progress;
  const angle=phase*phase*(3-2*phase)*Math.PI/2,yaw=-d.turns*Math.PI/2;
  const transform=(x:number,z:number):Point=>[d.pos[0]+x*Math.cos(yaw)+z*Math.sin(yaw),d.pos[1],d.pos[2]-x*Math.sin(yaw)+z*Math.cos(yaw)];
  const boxes:Box[]=[];
  for(let i=0;i<8;i++){
    const points:Point[]=[];
    for(const u of [2*half*i/8,2*half*(i+1)/8])for(const t of [-.0625,.0625]){
      points.push(transform(u*Math.sin(angle)+t*Math.cos(angle),sign*(-half+u*Math.cos(angle)-t*Math.sin(angle))));
    }
    boxes.push({min:[Math.min(...points.map(p=>p[0])),d.pos[1],Math.min(...points.map(p=>p[2]))],
      max:[Math.max(...points.map(p=>p[0])),d.pos[1]+d.height,Math.max(...points.map(p=>p[2]))]});
  }
  return boxes;
}
// Rest-pose voxel bands preserve the broad shoulders while letting head and boots clear a stair nosing.
function swimmerBands(){
  const bands=new Map<number,number>();
  for(const {model} of MONSTER_MODELS.drowned){
    const {size,origin,unit,cells}=voxelizeModel(model);
    for(let z=0;z<size[2];z++)for(let y=0;y<size[1];y++)for(let x=0;x<size[0];x++){
      if(!cells[(z*size[1]+y)*size[0]+x])continue;
      const band=Math.floor((origin[1]+model.pivot[1]+(y+.5)*unit)/.2);
      const r=Math.hypot(origin[0]+model.pivot[0]+(x+.5)*unit,origin[2]+model.pivot[2]+(z+.5)*unit)+unit*.71;
      bands.set(band,Math.max(r,bands.get(band)??0));
    }
  }
  const scale=MONSTER_SCALE.drowned;
  return [...bands].map(([i,r])=>({dy:(i*.2+.1)*scale-MONSTER_STATS.drowned.center,e:[r*scale,.1*scale,r*scale] as Vec}));
}
let profile:ReturnType<typeof swimmerBands>;
class Heap {
  items:{id:number;cost:number}[]=[];
  push(id:number,cost:number){
    let i=this.items.length;this.items.push({id,cost});
    while(i){const p=(i-1)>>1;if(this.items[p].cost<=cost)break;this.items[i]=this.items[p];i=p;}
    this.items[i]={id,cost};
  }
  pop(){
    const first=this.items[0],last=this.items.pop()!;
    if(this.items.length){let i=0;while(2*i+1<this.items.length){
      let c=i*2+1;if(c+1<this.items.length&&this.items[c+1].cost<this.items[c].cost)c++;
      if(this.items[c].cost>=last.cost)break;this.items[i]=this.items[c];i=c;
    }this.items[i]=last;}
    return first.id;
  }
}
export class ShipNav {
  private staticBins=new Map<number,Box[]>();
  private graphs=new Map<Kind,Graph>();
  private clearance=new Map<string,number>();
  constructor(readonly gallery:ShipGallery){
    for(const b of gallery.solids)this.cells(b.min,b.max,key=>{
      let group=this.staticBins.get(key);if(!group)this.staticBins.set(key,group=[]);group.push(b);
    });
  }
  private cells(a:Point,b:Point,fn:(key:number)=>void){
    for(let x=Math.floor(a[0]/CELL);x<=Math.floor(b[0]/CELL);x++)
      for(let y=Math.floor(a[1]/CELL);y<=Math.floor(b[1]/CELL);y++)
        for(let z=Math.floor(a[2]/CELL);z<=Math.floor(b[2]/CELL);z++)fn(bin(x,y,z));
  }
  private get contains(){
    return (this.gallery as ShipGallery & {contains?:(r:Region,p:Point)=>boolean}).contains;
  }
  region(p:Point){return this.gallery.regions.find(r=>this.contains?this.contains(r,p):inside(p,r));}
  /** Open sea: further than SEA_MARGIN from every cabin box (breach and boarding openings lead here). */
  outsideShip(p:Point){
    if(this.contains)return !this.region(p);
    return this.gallery.regions.every(r=>Math.hypot(
      Math.max(r.min[0]-p[0],p[0]-r.max[0],0),Math.max(r.min[1]-p[1],p[1]-r.max[1],0),Math.max(r.min[2]-p[2],p[2]-r.max[2],0))>SEA_MARGIN);
  }
  /** Player safe zone with hysteresis: V4/V6 shaft interiors and all open sea outside the hull. `was` is last frame's result. */
  isInSafeZone(p:Point,was:boolean){
    if(this.outsideShip(p))return true;
    const shaft=this.gallery.regions.find(r=>r.shaft&&inside(p,r));
    return !!shaft&&isInsideSafeRoom(p,shaft,was);
  }
  /** Floors of both cabins match: used for sound / alarm checks that must not leak through deck plates. */
  sameDeck(a:Point,b:Point){
    const ra=this.region(a),rb=this.region(b);
    if(ra&&rb&&'deck' in ra&&'deck' in rb)return ra.deck===rb.deck;
    return !!ra&&!!rb&&Math.abs(ra.min[1]-rb.min[1])<.5;
  }
  /** Real 3D link between cabins: same box, or vertical extents overlapping (a tall cargo hold spans two decks). */
  verticallyLinked(a:Point,b:Point){
    const ra=this.region(a),rb=this.region(b);
    return !!ra&&!!rb&&(ra===rb||Math.min(ra.max[1],rb.max[1])-Math.max(ra.min[1],rb.min[1])>=.5);
  }
  clear(a:Point,b:Point,e:Point){
    // Hot path of every graph build: plain loops that stop at the first blocking box.
    const x0=Math.floor((Math.min(a[0],b[0])-e[0])/CELL),x1=Math.floor((Math.max(a[0],b[0])+e[0])/CELL);
    const y0=Math.floor((Math.min(a[1],b[1])-e[1])/CELL),y1=Math.floor((Math.max(a[1],b[1])+e[1])/CELL);
    const z0=Math.floor((Math.min(a[2],b[2])-e[2])/CELL),z1=Math.floor((Math.max(a[2],b[2])+e[2])/CELL);
    const swimmer=e[0]===bodies.drowned.width/2&&e[1]===bodies.drowned.height/2;
    for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++){
      const group=this.staticBins.get(bin(x,y,z));if(!group)continue;
      for(const box of group){
        if(!sweep(a,b,box,e))continue;
        if(!swimmer)return false;
        profile??=swimmerBands();
        for(const band of profile)if(sweep(offset(a,[0,band.dy,0]),offset(b,[0,band.dy,0]),box,band.e))return false;
      }
    }
    return true;
  }
  ceilingAt(k:Kind,p:Point,r:Region){
    const rad=bodies[k].width/2+.14;
    let top=r.max[1];
    this.cells([p[0]-rad,p[1],p[2]-rad],[p[0]+rad,r.max[1],p[2]+rad],key=>{
      for(const b of this.staticBins.get(key)??[]){
        if(b.min[1]<=p[1]||b.min[1]>=top)continue;
        if(b.max[0]>p[0]-rad&&b.min[0]<p[0]+rad&&b.max[2]>p[2]-rad&&b.min[2]<p[2]+rad)top=b.min[1];
      }
    });
    return top;
  }
  maxSwimY(k:Kind,p:Point,r=this.region(p)){
    if(!r)return p[1];
    return this.ceilingAt(k,p,r)-swimTopExtent(k)-SWIM_HEADROOM;
  }
  hasHeadroom(k:Kind,p:Point,r=this.region(p)){
    if(!r||bodies[k].mode!=='swim3d')return true;
    return p[1]<=this.maxSwimY(k,p,r)+1e-4;
  }
  sight(a:Point,b:Point){
    return this.clear(a,b,[0,0,0])&&!this.gallery.doors.some(d=>doorClosed(d)&&sweep(a,b,doorBox(d),[0,0,0]));
  }
  extent(k:Kind,face=-1){return extents(k,face<0?undefined:this.gallery.surfaces[face].axis);}
  /** Hard wall-face boundary check: keeps wall crawlers strictly on their climbable surface plane and span/[bottom, top]. */
  onSurface(k:Kind,p:Point,face:number,r=this.region(p)){
    if(face<0||face>=this.gallery.surfaces.length||!r||r.shaft)return false;
    const f=this.gallery.surfaces[face];
    if(r.id!==f.region)return false;
    const h=bodies[k].height/2,pad=bodies[k].width/2+.08,cornerPad=bodies[k].width/2+.36;
    const dn=(p[f.axis]-f.at)*f.sign;
    if(dn<h-.04||dn>cornerPad)return false;
    if(p[1]<f.bottom-.02||p[1]>f.top+.02)return false;
    const lat=f.axis===0?2:0;
    let lo=f.span[0],hi=f.span[1],inInnerCorner=false;
    // Allow convex pillar-corner swing pocket and concave inner-wall corner pocket only where an adjacent perpendicular face actually exists.
    for(const nbId of f.neighbours){
      const nb=this.gallery.surfaces[nbId];
      if(nb.axis!==lat||p[1]<nb.bottom-.02||p[1]>nb.top+.02)continue;
      if(nb.sign<0&&Math.abs(nb.at-f.span[0])<=.28)lo=Math.min(lo,nb.at-pad);
      if(nb.sign>0&&Math.abs(nb.at-f.span[1])<=.28)hi=Math.max(hi,nb.at+pad);
      const isInner=(nb.sign>0&&Math.abs(nb.at-f.span[0])<=.28)||(nb.sign<0&&Math.abs(nb.at-f.span[1])<=.28);
      if(isInner){
        const dNb=(p[lat]-nb.at)*nb.sign;
        if(dNb>=h-.04&&dNb<=cornerPad)inInnerCorner=true;
      }
    }
    if(!inInnerCorner&&dn>Math.max(h+.35,pad))return false;
    return p[lat]>=lo-.02&&p[lat]<=hi+.02;
  }
  /** Monster bodies never stand in or move into a stair shaft: that is the player's safe zone (3B2-P7). */
  isValid(k:Kind,p:Point,face=-1,transition=false){
    const r=this.region(p);if(!r||r.shaft)return false;
    if(face>=0&&!transition&&!this.onSurface(k,p,face,r))return false;
    if(bodies[k].mode==='swim3d'&&!this.hasHeadroom(k,p,r))return false;
    const e=this.extent(k,face);
    return this.clear(p,p,e)&&!this.gallery.doors.some(d=>doorClosed(d)&&len3(p,d.pos)<3&&sweep(p,p,doorBox(d),e));
  }
  canMove(k:Kind,a:Point,b:Point,face=-1,transition=false){
    const r=this.region(b);if(!r||r.shaft)return false;
    if(this.contains&&!this.sameDeck(a,b))return false;
    if(face>=0&&!transition&&!this.onSurface(k,b,face,r))return false;
    if(bodies[k].mode==='swim3d'&&!this.hasHeadroom(k,b,r))return false;
    const e=this.extent(k,face);
    return this.clear(a,b,e)&&!this.gallery.doors.some(d=>doorClosed(d)&&len3(a,d.pos)<4&&sweep(a,b,doorBox(d),e));
  }
  horizontalClearance(p:Point,height:number){
    const key=Math.round(p[0]*4)+'/'+Math.round(p[1]*4)+'/'+Math.round(p[2]*4)+'/'+Math.round(height*100);
    const cached=this.clearance.get(key);if(cached!==undefined)return cached;
    let gap=1.5;
    this.cells(offset(p,[-gap,-height/2,-gap]),offset(p,[gap,height/2,gap]),cellKey=>{
      for(const b of this.staticBins.get(cellKey)??[]){
        if(p[1]+height/2<=b.min[1]||p[1]-height/2>=b.max[1])continue;
        gap=Math.min(gap,Math.max(b.min[0]-p[0],p[0]-b.max[0],b.min[2]-p[2],p[2]-b.max[2],0));
      }
    });
    this.clearance.set(key,gap);return gap;
  }
  /** Eel forward mouth outpost (~0.92 m ahead of body center along yaw). */
  eelMouthPoint(pos:Point,yaw:number):Point{
    const [dx,dy,dz]=ARENA_TUNING.eelMouth,fx=Math.sin(yaw),fz=Math.cos(yaw);
    return [pos[0]+fx*dz+fz*dx,pos[1]+dy,pos[2]+fz*dz-fx*dx];
  }
  /** True when the eel's swept head-to-mouth outpost clears static walls, closed doors, hull bounds and stair shafts (open doors stay passable). */
  eelMouthClear(pos:Point,yaw:number){
    const dy=ARENA_TUNING.eelMouth[1],rad=ARENA_TUNING.eelMouthRadius,e:Point=[rad,rad,rad];
    const start:Point=[pos[0],pos[1]+dy,pos[2]],mouth=this.eelMouthPoint(pos,yaw);
    const rm=this.region(mouth);
    if(!rm||rm.shaft)return false;
    if(!this.clear(start,mouth,e))return false;
    return !this.gallery.doors.some(d=>doorClosed(d)&&len3(pos,d.pos)<4&&sweep(start,mouth,doorBox(d),e));
  }
  /** Comfortable mid-water cruise height with gentle ±0.5 m bob strictly inside [floor + bodyH/2 + 0.14, maxSwimY]. */
  eelCruiseY(p:Point,clock:number,r=this.region(p)){
    if(!r)return p[1];
    const minY=r.min[1]+bodies.eel.height/2+.14,maxY=Math.max(minY,this.maxSwimY('eel',p,r));
    const span=maxY-minY,amp=Math.min(ARENA_TUNING.eelBobAmp,span*.5);
    const pref=Math.min((minY+maxY)*.5,r.min[1]+2.25);
    const base=Math.max(minY+amp,Math.min(maxY-amp,pref));
    return Math.max(minY,Math.min(maxY,base+Math.sin(clock*ARENA_TUNING.eelBobRate)*amp));
  }
  /**
   * Smoothly pushes an eel's body away from walls/closed doors/safe-zone thresholds whenever its ~0.92 m forward mouth
   * outpost intrudes, without ever locking yaw rotation or violating canMove / SWIM_HEADROOM / hull bounds.
   */
  resolveEelMouth(pos:Point,yaw:number,maxStep:number):Point{
    if(this.eelMouthClear(pos,yaw)||maxStep<=1e-5)return pos;
    const dy=ARENA_TUNING.eelMouth[1],rad=ARENA_TUNING.eelMouthRadius,e:Point=[rad,rad,rad];
    const start:Point=[pos[0],pos[1]+dy,pos[2]],mouth=this.eelMouthPoint(pos,yaw);
    const push:[number,number,number]=[0,0,0];
    const applyBox=(box:Box)=>{
      if(!sweep(start,mouth,box,e))return;
      let hitAxis=-1,bestT=-Infinity,hitSign=0;
      for(let i=0;i<3;i++){
        const d=mouth[i]-start[i],lo=box.min[i]-rad,hi=box.max[i]+rad;
        if(Math.abs(d)<1e-8)continue;
        const tEnter=d>0?(lo-start[i])/d:(hi-start[i])/d;
        if(tEnter>bestT){bestT=tEnter;hitAxis=i;hitSign=d>0?-1:1;}
      }
      if(hitAxis<0||bestT<=-.5){
        let minPen=Infinity;
        for(const i of [0,2,1] as const){
          const loPen=(mouth[i]+rad)-box.min[i],hiPen=box.max[i]-(mouth[i]-rad);
          const sign=start[i]<=box.min[i]?-1:start[i]>=box.max[i]?1:loPen<=hiPen?-1:1;
          const pen=sign<0?loPen:hiPen;
          if(pen>0&&pen<minPen){minPen=pen;hitAxis=i;hitSign=sign;}
        }
      }
      if(hitAxis<0)return;
      const need=(hitSign<0?(mouth[hitAxis]+rad)-box.min[hitAxis]:box.max[hitAxis]-(mouth[hitAxis]-rad))+.02;
      if(need>0){
        if(hitSign<0)push[hitAxis]=Math.min(push[hitAxis],-need);
        else push[hitAxis]=Math.max(push[hitAxis],need);
      }
    };
    const seen=new Set<Box>();
    this.cells(
      [Math.min(start[0],mouth[0])-rad,Math.min(start[1],mouth[1])-rad,Math.min(start[2],mouth[2])-rad],
      [Math.max(start[0],mouth[0])+rad,Math.max(start[1],mouth[1])+rad,Math.max(start[2],mouth[2])+rad],
      cellKey=>{for(const b of this.staticBins.get(cellKey)??[])if(!seen.has(b)){seen.add(b);applyBox(b);}},
    );
    for(const d of this.gallery.doors)if(doorClosed(d)&&len3(pos,d.pos)<4)applyBox(doorBox(d));
    const rm=this.region(mouth);
    if(rm?.shaft)applyBox(rm);
    else if(!rm){
      const rNow=this.region(pos);
      if(rNow){
        if(mouth[0]+rad>rNow.max[0])push[0]=Math.min(push[0],rNow.max[0]-(mouth[0]+rad)-.02);
        if(mouth[0]-rad<rNow.min[0])push[0]=Math.max(push[0],rNow.min[0]-(mouth[0]-rad)+.02);
        if(mouth[2]+rad>rNow.max[2])push[2]=Math.min(push[2],rNow.max[2]-(mouth[2]+rad)-.02);
        if(mouth[2]-rad<rNow.min[2])push[2]=Math.max(push[2],rNow.min[2]-(mouth[2]-rad)+.02);
      }
    }
    const tryMove=(vec:Point)=>{
      const mag=Math.hypot(vec[0],vec[1],vec[2]);
      if(mag<1e-5)return null;
      const scale=Math.min(mag,maxStep)/mag;
      const cand:[number,number,number]=[pos[0]+vec[0]*scale,pos[1]+vec[1]*scale,pos[2]+vec[2]*scale];
      const rc=this.region(cand);if(!rc||rc.shaft)return null;
      const minY=rc.min[1]+bodies.eel.height/2+.14,maxY=Math.max(minY,this.maxSwimY('eel',cand,rc));
      cand[1]=Math.max(minY,Math.min(maxY,cand[1]));
      return this.canMove('eel',pos,cand,-1)?cand:null;
    };
    const direct=tryMove(push);
    if(direct&&this.eelMouthClear(direct,yaw))return direct;
    let best:Point|null=direct;
    // If combined push is partially blocked (e.g. narrow corridor back wall), test axis-separated, back-off and tangent slides.
    const fx=Math.sin(yaw),fz=Math.cos(yaw);
    const alts:Point[]=[
      [push[0],0,push[2]],[push[0],0,0],[0,0,push[2]],[0,push[1],0],
      [-fx*maxStep,0,-fz*maxStep],[-fz*maxStep,0,fx*maxStep],[fz*maxStep,0,-fx*maxStep],
    ];
    for(const alt of alts){
      const cand=tryMove(alt);
      if(!cand)continue;
      if(this.eelMouthClear(cand,yaw))return cand;
      if(!best)best=cand;
    }
    return best??pos;
  }
  private build(k:Kind):Graph{
    const g:Graph={nodes:[],edges:[],bins:new Map(),hinges:new Map(),compSize:new Int32Array(0)},e=extents(k),mode=bodies[k].mode;
    const add=(p:Point,r:Region,face=-1,door?:Passage)=>{
      const n:Node={p,r,id:g.nodes.length,face,door};g.nodes.push(n);g.edges.push([]);
      const key=bin(Math.floor(p[0]),Math.floor(p[1]),Math.floor(p[2]));
      let group=g.bins.get(key);if(!group)g.bins.set(key,group=[]);group.push(n.id);return n;
    };
    const link=(a:Node,b:Node)=>{g.edges[a.id].push(b.id);g.edges[b.id].push(a.id);};
    const hinge=(a:Node,b:Node,p:Point)=>{g.hinges.set(a.id+'/'+b.id,p);g.hinges.set(b.id+'/'+a.id,p);};
    // Stair shafts are a safe zone (3B2-P7): no monster ever gets a node inside one, so every deck is its own graph.
    for(const r of this.gallery.regions){
      if(r.shaft)continue;
      for(let x=r.min[0]+.5;x<r.max[0];x+=.5)for(let z=r.min[2]+.5;z<r.max[2];z+=.5){
        // Walkers step onto shallow deck plates and sills. Swimmers have multiple depth layers.
        if(mode!=='swim3d'){
          for(const h of [.13,.19,.25,.32,.39]){
            const p:Point=[x,r.min[1]+h+e[1],z];
            if(this.contains&&!this.contains(r,p))continue;
            if(this.horizontalClearance(p,e[1]*2)>=e[0]){add(p,r);break;}
          }
        }else{
          const yCap=r.max[1]-swimTopExtent(k)-SWIM_HEADROOM,tall=r.max[1]-r.min[1]>5;
          for(let y=r.min[1]+e[1]+.2;y<yCap;y+=tall&&y>r.min[1]+3.2?1:.5){
            const p:Point=[x,y,z];if(this.contains&&!this.contains(r,p))continue;
            if(this.clear(p,p,e)&&this.hasHeadroom(k,p,r))add(p,r);
          }
        }
      }
    }
    if(k==='spider')this.gallery.surfaces.forEach((f,i)=>{
      const r=this.gallery.regions.find(r=>r.id===f.region)!,lat=f.axis===0?2:0;
      if(r.shaft)return;
      for(let t=f.span[0]+.3;t<f.span[1];t+=.5)for(let y=f.bottom+.55;y<=f.top-.35;y+=.5){
        for(const margin of [.03,.16,.29]){
          const p:Vec=[0,y,0];p[f.axis]=f.at+f.sign*(e[1]+margin);p[lat]=t;
          if((this.contains?this.contains(r,p):inside(p,r))&&this.clear(p,p,this.extent(k,i))){add(p,r,i);break;}
        }
      }
    });
    for(const n of g.nodes){
      const wall=k==='spider'&&n.face>=0;
      // A spider wall spot links to its few nearest floor spots below (drop / climb), to its own face, and round a corner
      // onto a neighbouring face of the same region. Floor nodes only see their direct grid neighbours.
      const neighbours=wall?[
        ...this.near(g,n.p,3).filter(m=>m.face<0&&m.p[1]<=n.p[1]&&len3(m.p,n.p)<=3.2).sort((a,b)=>len3(a.p,n.p)-len3(b.p,n.p)),
        ...this.near(g,n.p,2).filter(m=>m.face>=0)]:this.near(g,n.p,1);
      let drops=0;
      for(const m of neighbours){
        if(m.id>=n.id||m.door||m.r!==n.r)continue;
        const landing=(n.face<0)!==(m.face<0);
        if(landing){
          if(wall&&drops>=4)continue;
          const top=n.face>=0?n:m, floor=n.face<0?n:m;
          if(len3(m.p,n.p)>(k==='spider'?3.2:2.05)||top.p[1]<floor.p[1]||top.p[1]-floor.p[1]>(k==='spider'?2.7:1.5))continue;
          const h=[.5,.6,.7,.8,.4,.3].map(t=>mix(top.p,floor.p,t)).find(p=>
            this.clear(top.p,p,this.extent(k,top.face))&&this.clear(p,floor.p,e));
          if(!h)continue;
          hinge(n,m,h);if(wall)drops++;
        }else if(n.face>=0&&m.face!==n.face){
          const a=this.gallery.surfaces[n.face],b=this.gallery.surfaces[m.face];
          if(a.axis===b.axis){
            // Coplanar faces of one wall split by a rib or doorway jamb: a plain crawl across the seam.
            if(a.sign!==b.sign||Math.abs(a.at-b.at)>.35||len3(m.p,n.p)>.89||!this.clear(n.p,m.p,this.extent(k,n.face))||
              !this.clear(n.p,m.p,this.extent(k,m.face)))continue;
          }else{
            // Round a corner: turn at the pocket that clears both walls (and corner wall fittings) under either orientation.
            if(!a.neighbours.includes(m.face)||Math.abs(m.p[1]-n.p[1])>.3)continue;
            let corner:Vec|null=null;
            for(const extra of [.03,.16,.29,.35]){
              const pad=bodies[k].width/2+extra;
              const c:Vec=[0,(n.p[1]+m.p[1])/2,0];
              c[a.axis]=a.at+a.sign*pad;c[b.axis]=b.at+b.sign*pad;
              if(Math.hypot(n.p[0]-c[0],n.p[2]-c[2])<=1.25&&Math.hypot(m.p[0]-c[0],m.p[2]-c[2])<=1.25&&
                this.clear(n.p,c,this.extent(k,n.face))&&this.clear(c,m.p,this.extent(k,m.face))){corner=c;break;}
            }
            if(!corner)continue;
            hinge(n,m,corner);
          }
        }else{
          const tallEdge=mode==='swim3d'&&n.r.max[1]-n.r.min[1]>5&&Math.max(n.p[1],m.p[1])>n.r.min[1]+3.1;
          const ext=this.extent(k,n.face);
          if(len3(m.p,n.p)>(tallEdge?1.25:.89)||(mode==='swim3d'&&!this.hasHeadroom(k,mix(n.p,m.p,.5),n.r)))continue;
          if(!this.clear(n.p,m.p,ext)){
            // Same-face wall step around a thin wall fitting (different normal margins): test an L-step elbow at the outer offset.
            if(n.face<0)continue;
            const f=this.gallery.surfaces[n.face];
            if(Math.abs(n.p[f.axis]-m.p[f.axis])<=.05)continue;
            const dnN=(n.p[f.axis]-f.at)*f.sign,dnM=(m.p[f.axis]-f.at)*f.sign;
            const elbow:Vec=dnN>=dnM?[m.p[0],m.p[1],m.p[2]]:[n.p[0],n.p[1],n.p[2]];
            elbow[f.axis]=dnN>=dnM?n.p[f.axis]:m.p[f.axis];
            if(!this.clear(n.p,elbow,ext)||!this.clear(elbow,m.p,ext))continue;
            hinge(n,m,elbow);
          }
        }
        link(n,m);
      }
    }
    for(const d of this.gallery.doors){
      if(!fitsDoor(k,d))continue;
      const a=this.gallery.regions.find(r=>r.id===d.rooms[0])!,b=this.gallery.regions.find(r=>r.id===d.rooms[1])!;
      // A shaft doorway is the edge of the safe zone: the room-side floor ends there, no node steps into it.
      if(a.shaft||b.shaft)continue;
      const center=offset(d.pos,[0,e[1]+.13,0]);
      const middle=add(center,a,-1,d);
      for(const [side,r] of [[-1,a],[1,b]] as const){
        const p=[.85,.72,1.0].map(dist=>offset(center,d.normal,dist*side)).find(q=>inside(q,r)&&this.clear(center,q,e));
        if(!p)continue;
        const end=add(p,r,-1,d);link(end,middle);
        const lat=d.normal[0]?2:0;
        for(const n of this.near(g,p,2)){
          if(n.door||n.face>=0||n.r!==r||len3(p,n.p)>1.55||!this.clear(p,n.p,e))continue;
          link(n,end);
          // Connect centered threshold nodes straight to doorway middle so repathing near a door never backtracks!
          if(len3(center,n.p)<=1.05&&Math.abs(n.p[lat]-center[lat])<=.22&&this.clear(center,n.p,e))link(n,middle);
        }
      }
    }
    // Compute connected component sizes so isolated pockets between furniture/crates never become landing or nav traps.
    const compSize=new Int32Array(g.nodes.length);
    const seen=new Uint8Array(g.nodes.length);
    for(let i=0;i<g.nodes.length;i++){
      if(seen[i])continue;
      const comp:number[]=[i];seen[i]=1;
      for(let q=0;q<comp.length;q++){
        for(const nb of g.edges[comp[q]])if(!seen[nb]){seen[nb]=1;comp.push(nb);}
      }
      for(const id of comp)compSize[id]=comp.length;
    }
    g.compSize=compSize;
    this.graphs.set(k,g);return g;
  }
  private graph(k:Kind){return this.graphs.get(k)??this.build(k);}
  private near(g:Graph,p:Point,r:number){
    const out:Node[]=[];
    for(let x=Math.floor(p[0])-r;x<=Math.floor(p[0])+r;x++)for(let y=Math.floor(p[1])-r;y<=Math.floor(p[1])+r;y++)
      for(let z=Math.floor(p[2])-r;z<=Math.floor(p[2])+r;z++){
        const group=g.bins.get(bin(x,y,z));if(group)for(const id of group)out.push(g.nodes[id]);
      }
    return out;
  }
  nodes(k:Kind){return this.graph(k).nodes;}
  nearest(k:Kind,p:Point,accept:(n:Node)=>boolean){
    let nearest:Node|undefined,d=Infinity;
    for(const n of this.nodes(k)){const v=len3(p,n.p);if(v<d&&accept(n)){d=v;nearest=n;}}
    return nearest;
  }
  /** Nodes reachable from `start` by graph walk within `radius` metres straight-line (doors the body fits included). */
  reachableAround(k:Kind,start:Node|undefined,radius:number){
    if(!start)return [] as Node[];
    const g=this.graph(k),open=[start.id],seen=new Set(open),out:Node[]=[];
    while(open.length){
      const n=g.nodes[open.pop()!];out.push(n);
      for(const id of g.edges[n.id]){
        const m=g.nodes[id];
        if(seen.has(id)||len3(m.p,start.p)>radius||m.face>=0||m.door&&(!fitsDoor(k,m.door)||doorClosed(m.door)&&m.door.locked))continue;
        seen.add(id);open.push(id);
      }
    }
    return out;
  }
  isReachableNode(k:Kind,n:Node){
    const g=this.graph(k);
    return g.edges[n.id].length>0&&g.compSize[n.id]>=3;
  }
  safe(n:Node){
    return !n.door&&this.gallery.doors.every(d=>Math.hypot(
      n.p[0]-d.pos[0],n.p[2]-d.pos[2])>1.35||Math.abs(n.p[1]-d.pos[1])>3.6);
  }
  startNode(k:Kind,from:Point,preferredFace?:number){
    const r=this.region(from);
    const live=(n:Node)=>this.isReachableNode(k,n);
    if(r){
      const matchFace=(n:Node)=>preferredFace===undefined||(preferredFace<0?n.face<0:n.face>=0);
      const exact=this.nearest(k,from,n=>n.r===r&&live(n)&&matchFace(n)&&this.clear(from,n.p,this.extent(k,n.face)));
      if(exact)return exact;
      const clearAny=this.nearest(k,from,n=>n.r===r&&live(n)&&this.clear(from,n.p,this.extent(k,n.face)));
      if(clearAny)return clearAny;
      const sameFace=this.nearest(k,from,n=>n.r===r&&live(n)&&matchFace(n));
      if(sameFace)return sameFace;
      const sameRoom=this.nearest(k,from,n=>n.r===r&&live(n));
      if(sameRoom)return sameRoom;
      const anyRoom=this.nearest(k,from,n=>n.r===r);
      if(anyRoom)return anyRoom;
    }
    return this.nearest(k,from,live)??this.nearest(k,from,()=>true);
  }
  projectSafe(k:Kind,pos:Point,face=-1):{pos:Point;face:number;projected:boolean}{
    if(this.isValid(k,pos,face))return {pos,face,projected:false};
    const r=this.region(pos);
    if(r){
      let base:Point=bodies[k].mode==='swim3d'?[pos[0],Math.min(pos[1],this.maxSwimY(k,pos,r)),pos[2]]:pos;
      if(face>=0&&face<this.gallery.surfaces.length){
        const f=this.gallery.surfaces[face],lat=f.axis===0?2:0,h=bodies[k].height/2;
        const clamped:[number,number,number]=[base[0],Math.max(f.bottom,Math.min(f.top,base[1])),base[2]];
        clamped[f.axis]=f.at+f.sign*(h+.05);
        clamped[lat]=Math.max(f.span[0],Math.min(f.span[1],clamped[lat]));
        base=clamped;
      }
      if(this.isValid(k,base,face))return {pos:base,face,projected:true};
      const dirs:readonly [number,number][]=[[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]];
      for(const rad of [.08,.18,.32,.5]){
        for(const [dx,dz] of dirs){
          const cand:Point=[base[0]+dx*rad,base[1],base[2]+dz*rad];
          if(this.isValid(k,cand,face))return {pos:cand,face,projected:true};
        }
      }
    }
    const fallback=this.startNode(k,pos,face);
    return fallback?{pos:fallback.p,face:fallback.face,projected:true}:{pos,face,projected:false};
  }
  blockingDoor(k:Kind,from?:Region,to?:Region){
    if(!from||!to||from===to)return undefined;
    return this.gallery.doors.find(d=>d.rooms.includes(from.id)&&d.rooms.includes(to.id)&&!fitsDoor(k,d));
  }
  anchorDistance(k:Kind,anchor:Point,pos:Point){
    const ra=this.region(anchor),rb=this.region(pos);
    if(ra&&ra===rb&&this.clear(anchor,pos,this.extent(k)))return len3(anchor,pos);
    const route=this.path(k,anchor,pos);
    if(!route.reached||!route.steps.length)return len3(anchor,pos);
    let total=len3(anchor,route.steps[0].p);
    for(let i=1;i<route.steps.length;i++)total+=len3(route.steps[i-1].p,route.steps[i].p);
    return total+len3(route.steps[route.steps.length-1].p,pos);
  }
  rayClearance(k:Kind,from:Point,dir:Point,maxDist:number,face=-1){
    const step=.25;let prev=from,moved=0;
    while(moved+1e-4<maxDist){
      const d=Math.min(step,maxDist-moved);
      const next=offset(prev,dir,d);
      if(!this.canMove(k,prev,next,face))break;
      prev=next;moved+=d;
    }
    return moved;
  }
  connectedGround(k:Kind,pos:Point){
    const r=this.region(pos);if(!r)return undefined;
    const e=this.extent(k,-1);
    return this.nearest(k,pos,n=>n.r===r&&!n.door&&n.face<0&&this.isReachableNode(k,n)&&
      Math.hypot(n.p[0]-pos[0],n.p[2]-pos[2])<=.75&&Math.abs(n.p[1]-pos[1])<=.48&&this.clear(pos,n.p,e));
  }
  findCover(k:Kind,from:Point,threat:Point,room=this.region(from)){
    if(!room)return undefined;
    const g=this.graph(k),start=this.startNode(k,from,-1);
    if(!start||start.r!==room)return undefined;
    const open=[start.id],seen=new Set(open);
    let best:Node|undefined,bestScore=Infinity;
    const bodyHalf=bodies[k].width/2*.6;
    while(open.length){
      const n=g.nodes[open.pop()!];
      if(n.r===room&&!n.door&&n.face<0&&!this.sight(n.p,threat)){
        const toT=offset(threat,n.p,-1),flat=Math.hypot(toT[0],toT[2])||1;
        const px=-toT[2]/flat*bodyHalf,pz=toT[0]/flat*bodyHalf;
        const fullHidden=!this.sight([n.p[0]+px,n.p[1],n.p[2]+pz],threat)&&!this.sight([n.p[0]-px,n.p[1],n.p[2]-pz],threat);
        const dist=len3(n.p,from);
        const score=dist+(fullHidden?0:3.5)+(dist<.9?1.2:0);
        if(score<bestScore){bestScore=score;best=n;}
      }
      for(const id of g.edges[n.id]){
        const m=g.nodes[id];
        if(!seen.has(id)&&m.r===room&&!m.door&&m.face<0){seen.add(id);open.push(id);}
      }
    }
    return best;
  }
  refuge(k:Kind,from:Point,perch=false){
    const graph=this.graph(k),room=this.region(from);
    const start=this.startNode(k,from);
    if(!start)return;
    const open=[start.id],seen=new Set(open);
    let best:Node|undefined,score=Infinity;
    while(open.length){
      const n=graph.nodes[open.pop()!];
      const wall=n.face>=0&&n.p[1]-n.r.min[1]>=2.1;
      // A perch is only taken in the current room; with none there the spider stays on the floor.
      if(this.safe(n)&&(!perch||wall&&n.r===room)){
        const d=len3(n.p,from)+(room&&room!==n.r?100:0);
        if(d<score){score=d;best=n;}
      }
      for(const id of graph.edges[n.id])if(!seen.has(id)&&(!graph.nodes[id].door||fitsDoor(k,graph.nodes[id].door!))){
        seen.add(id);open.push(id);
      }
    }
    return best;
  }
  private goalNode(k:Kind,to:Point,target:Region|undefined,goalFace?:number){
    return this.nearest(k,to,n=>n.r===target&&(goalFace===undefined?n.face<0:n.face===goalFace));
  }
  /** Route length from `from` to every node of its own region (floor and walls, no doorways); Infinity where unreachable. */
  regionCosts(k:Kind,from:Point){
    const g=this.graph(k),start=this.startNode(k,from),cost=new Float64Array(g.nodes.length).fill(Infinity);
    if(!start)return {nodes:g.nodes,cost};
    const heap=new Heap(),done=new Uint8Array(g.nodes.length);
    cost[start.id]=len3(from,start.p);heap.push(start.id,cost[start.id]);
    while(heap.items.length){
      const id=heap.pop();if(done[id])continue;done[id]=1;
      for(const next of g.edges[id]){
        const m=g.nodes[next];if(done[next]||m.door||m.r!==start.r)continue;
        const dropBias=k==='spider'&&(g.nodes[id].face<0)!==(m.face<0)?1.2:0;
        const c=cost[id]+len3(g.nodes[id].p,m.p)+dropBias;
        if(c<cost[next]){cost[next]=c;heap.push(next,c);}
      }
    }
    return {nodes:g.nodes,cost};
  }
  path(k:Kind,from:Point,to:Point,allow:(d:Passage)=>boolean=()=>true,bias=0,goalFace?:number){
    const g=this.graph(k),r=this.region(from),target=this.region(to);
    const start=this.startNode(k,from);
    const barrier=this.blockingDoor(k,r,target);
    const goal=barrier?this.nearest(k,offset(barrier.pos,[0,bodies[k].height/2,0]),n=>n.r===r&&!n.door):
      this.goalNode(k,to,target,goalFace);
    if(!start||!goal)return {steps:[] as Node[],reached:false};
    const cost=new Float64Array(g.nodes.length).fill(Infinity),parent=new Int32Array(g.nodes.length).fill(-1);
    const done=new Uint8Array(g.nodes.length),heap=new Heap();let best=start;
    cost[start.id]=0;heap.push(start.id,0);
    while(heap.items.length){
      const id=heap.pop();if(done[id])continue;done[id]=1;
      const n=g.nodes[id];if((n.face<0||goal.face>=0)&&len3(n.p,goal.p)<len3(best.p,goal.p))best=n;
      if(id===goal.id)break;
      for(const next of g.edges[id]){
        // Wall crawling stays inside the region the spider is in now; other rooms are reached over the floor.
        const m=g.nodes[next];if(done[next]||m.face>=0&&m.r!==start.r||m.door&&(!fitsDoor(k,m.door)||!allow(m.door)))continue;
        const wallPenalty=k==='eel'&&!m.door?Math.max(0,1.15-this.horizontalClearance(m.p,bodies.eel.height))*1.4:0;
        const dropBias=k==='spider'&&(n.face<0)!==(m.face<0)?1.2:0;
        const c=cost[id]+len3(n.p,m.p)*(1+.015*Math.abs(Math.sin(next*bias))+wallPenalty)+dropBias;
        if(c>=cost[next])continue;cost[next]=c;parent[next]=id;heap.push(next,c+len3(m.p,goal.p));
      }
    }
    const raw:Node[]=[];for(let i=best.id;i>=0;i=parent[i])raw.push(g.nodes[i]);raw.reverse();
    const steps:Node[]=[];
    for(let i=0;i<raw.length;){
      const a=raw[i];steps.push(a);let j=i+1;
      const baseExt=this.extent(k,a.face);
      const pullExt:Point=k==='eel'?[Math.max(baseExt[0],.62),baseExt[1],Math.max(baseExt[2],.62)]:baseExt;
      while(j+1<raw.length&&!a.door&&!raw[j].door&&!raw[j+1].door&&
        a.r===raw[j+1].r&&a.face===raw[j].face&&a.face===raw[j+1].face&&this.clear(a.p,raw[j+1].p,pullExt))j++;
      i=j;
    }
    const oriented:Node[]=[];
    for(const [i,n] of steps.entries()){
      if(i){const prev=steps[i-1],hinge=g.hinges.get(prev.id+'/'+n.id);
        if(hinge){
          if((prev.face<0)!==(n.face<0))oriented.push({...(prev.face<0?prev:n),p:hinge,hinge:true});
          else oriented.push({...prev,p:hinge,hinge:true},{...n,p:hinge,hinge:true});
        }
      }
      oriented.push(n);
    }
    return {steps:oriented,reached:best===goal&&!barrier};
  }
}
