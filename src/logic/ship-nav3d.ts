import { voxelizeModel } from './voxelize.ts';
import { MONSTER_SCALE, MONSTER_STATS } from '../data/arena-gallery.ts';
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
/** V4 斜梯对所有怪开放，能否通过由导航图按缩放体型 vs 踏面实测净宽决定；V6 直梯只许水下游动。 */
export function shaftMode(kind:Kind,shaft:'V4'|'V6'){
  if(shaft==='V4')return 'stairs';
  return bodies[kind].mode==='swim3d'?'swim3d':null;
}
/** V4 踏面坡度（每级 0.25 m 升 / 0.31 m 进深）。地面怪在梯井里按半身长 × 坡度 + 一级踏步抬起碰撞盒底部，横向净宽照常实测。 */
const STAIR_SLOPE=.82;
const walker=(k:Kind)=>bodies[k].mode!=='swim3d';
export interface Node {p:Point;r:Region;id:number;face:number;door?:Passage}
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
  region(p:Point){return this.gallery.regions.find(r=>inside(p,r));}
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
    if(r.shaft)return r.max[1]-bodies[k].height/2;
    return this.ceilingAt(k,p,r)-swimTopExtent(k)-SWIM_HEADROOM;
  }
  hasHeadroom(k:Kind,p:Point,r=this.region(p)){
    if(!r||r.shaft||bodies[k].mode!=='swim3d')return true;
    return p[1]<=this.maxSwimY(k,p,r)+1e-4;
  }
  sight(a:Point,b:Point){
    return this.clear(a,b,[0,0,0])&&!this.gallery.doors.some(d=>doorClosed(d)&&sweep(a,b,doorBox(d),[0,0,0]));
  }
  extent(k:Kind,face=-1){return face===-3?[bodies[k].height/2,bodies[k].width/2,bodies[k].width/2] as Vec:extents(k,face<0?undefined:this.gallery.surfaces[face].axis);}
  /** Body sweep. Walkers inside a stair shaft lift the box bottom by half-length × slope + one tread so treads count as floor. */
  bodyClear(k:Kind,a:Point,b:Point,face=-1){
    const e=this.extent(k,face);
    if(face>=0||!walker(k)||!(this.region(a)?.shaft||this.region(b)?.shaft))return this.clear(a,b,e);
    // Box bottom rises by the knee; a body shorter than knee + 0.2 m tilts up the slope (its top rises too).
    const knee=Math.max(e[0],e[2])*STAIR_SLOPE+.28,top=Math.max(e[1]*2,knee+.2),half=(top-knee)/2,up:Point=[0,knee+half-e[1],0];
    return this.clear(offset(a,up),offset(b,up),[e[0],half,e[2]]);
  }
  isValid(k:Kind,p:Point,face=-1){
    const r=this.region(p);if(!r)return false;
    if(bodies[k].mode==='swim3d'&&!r.shaft&&!this.hasHeadroom(k,p,r))return false;
    const e=this.extent(k,face);
    return this.bodyClear(k,p,p,face)&&!this.gallery.doors.some(d=>doorClosed(d)&&len3(p,d.pos)<3&&sweep(p,p,doorBox(d),e));
  }
  canMove(k:Kind,a:Point,b:Point,face=-1){
    const r=this.region(b);if(!r)return false;
    if(bodies[k].mode==='swim3d'&&!r.shaft&&!this.hasHeadroom(k,b,r))return false;
    const e=this.extent(k,face);
    return this.bodyClear(k,a,b,face)&&!this.gallery.doors.some(d=>doorClosed(d)&&len3(a,d.pos)<4&&sweep(a,b,doorBox(d),e));
  }
  // Swimmers follow the two real V4 runs and their east return landing. The adjacent
  // void under the stairs is swimmable locally but is not an inter-deck shortcut.
  private horizontalClearance(p:Point,height:number){
    const key=p.join('/')+'/'+height;
    const cached=this.clearance.get(key);if(cached!==undefined)return cached;
    let gap=1.5;
    this.cells(offset(p,[-gap,-height/2,-gap]),offset(p,[gap,height/2,gap]),key=>{
      for(const b of this.staticBins.get(key)??[]){
        if(p[1]+height/2<=b.min[1]||p[1]-height/2>=b.max[1])continue;
        gap=Math.min(gap,Math.max(b.min[0]-p[0],p[0]-b.max[0],b.min[2]-p[2],p[2]-b.max[2],0));
      }
    });
    this.clearance.set(key,gap);return gap;
  }
  private onStairRoute(p:Point,r:Region,k:Kind){
    if(r.id!=='B2-V4'||bodies[k].mode!=='swim3d')return true;
    const x=p[0]-(r.min[0]+4),z=p[2]-(r.min[2]+3),h=p[1]-r.min[1];
    if(x<-.9)return true;
    if(x>2.1&&z>-.55&&z<2.4)return true;
    if(z>.95&&z<2.45)return h>=.3+(x+.96)*.50;
    return Math.abs(z)<.68&&h>=1.95+(2.24-x)*.70;
  }
  private build(k:Kind):Graph{
    const g:Graph={nodes:[],edges:[],bins:new Map(),hinges:new Map(),compSize:new Int32Array(0)},e=extents(k),mode=bodies[k].mode;
    const add=(p:Point,r:Region,face=-1,door?:Passage)=>{
      const n:Node={p,r,id:g.nodes.length,face,door};g.nodes.push(n);g.edges.push([]);
      const key=bin(Math.floor(p[0]),Math.floor(p[1]),Math.floor(p[2]));
      let group=g.bins.get(key);if(!group)g.bins.set(key,group=[]);group.push(n.id);return n;
    };
    const link=(a:Node,b:Node)=>{g.edges[a.id].push(b.id);g.edges[b.id].push(a.id);};
    // Shaft swim layers: the tall drowned needs 0.125 m to thread the switchback head beam; the small eel does not.
    const shaftStep=Math.max(.125,Math.min(.25,(.5-e[1])));
    for(const r of this.gallery.regions){
      for(let x=r.min[0]+.5;x<r.max[0];x+=.5)for(let z=r.min[2]+.5;z<r.max[2];z+=.5){
        // Walkers step onto shallow deck plates and sills. Swimmers have multiple depth layers.
        if(mode!=='swim3d'){
          if(r.shaft==='V4')continue;
          for(const h of [.13,.19,.25,.32,.39]){
            const p:Point=[x,r.min[1]+h+e[1],z];
            if(this.horizontalClearance(p,e[1]*2)>=e[0]){add(p,r);break;}
          }
        }else{
          const yStart=r.min[1]+(r.shaft?.125:e[1]+.2);
          const yCap=r.shaft?r.max[1]:r.max[1]-swimTopExtent(k)-SWIM_HEADROOM;
          const tall=r.max[1]-r.min[1]>5;
          for(let y=yStart;y<yCap;y+=r.shaft?shaftStep:tall&&y>r.min[1]+3.2?1:.5){
            const p:Point=[x,y,z];if(this.onStairRoute(p,r,k)&&this.clear(p,p,e)&&this.hasHeadroom(k,p,r))add(p,r);
          }
        }
      }
    }
    // Walkers on V4: one node per real tread / landing / floor top that the scaled body fits on.
    // Width is never hard-coded per kind: a body wider than the clear tread run simply yields no node.
    if(mode!=='swim3d')for(const r of this.gallery.regions.filter(r=>r.shaft==='V4')){
      const supports=this.gallery.solids.filter(b=>b.max[0]>r.min[0]&&b.min[0]<r.max[0]&&b.max[2]>r.min[2]&&b.min[2]<r.max[2]&&
        b.max[1]>=r.min[1]-.2&&b.max[1]<r.max[1]-.3&&b.max[0]-b.min[0]>=.25&&b.max[2]-b.min[2]>=.25);
      for(let x=r.min[0]+.25;x<r.max[0];x+=.25)for(let z=r.min[2]+.125;z<r.max[2];z+=.125){
        const tops=[...new Set(supports.filter(b=>x>=b.min[0]&&x<=b.max[0]&&z>=b.min[2]&&z<=b.max[2]).map(b=>b.max[1]))];
        for(const top of tops){
          const p:Point=[x,top+e[1]+.02,z],rr=this.region(p);
          if(rr?.shaft==='V4'&&this.bodyClear(k,p,p))add(p,rr);
        }
      }
    }
    // Offset the grid at the switchback: its landing lies between the regular half-metre columns.
    if(mode==='swim3d')for(const r of this.gallery.regions.filter(r=>r.shaft==='V4')){
      const x0=(r.min[0]+r.max[0])/2,z0=(r.min[2]+r.max[2])/2;
      for(let x=x0+1.75;x<=x0+3;x+=.25)for(let z=z0-.25;z<=z0+1.75;z+=.25)
        for(let y=r.min[1]+2;y<r.max[1];y+=shaftStep){
          const p:Point=[x,y,z];if(this.onStairRoute(p,r,k)&&this.clear(p,p,e))add(p,r);
        }
    }

    // At the return-flight head beam a swimmer turns lengthwise along X. Retain the full body length.
    if(k==='drowned')for(const r of this.gallery.regions.filter(r=>r.id==='B2-V4')){
      const cx=(r.min[0]+r.max[0])/2,cz=(r.min[2]+r.max[2])/2;
      for(let x=cx+1;x<=cx+2.75;x+=.25)for(const z of [cz,cz+.25])
        for(let y=r.min[1]+2.625;y<r.max[1];y+=.125){
          const p:Point=[x,y,z];if(this.clear(p,p,this.extent(k,-3)))add(p,r,-3);
        }
    }
    if(k==='spider')this.gallery.surfaces.forEach((f,i)=>{
      const r=this.gallery.regions.find(r=>r.id===f.region)!,lat=f.axis===0?2:0;
      for(let t=f.span[0]+.3;t<f.span[1];t+=.5)for(let y=f.bottom+(r.shaft ? .25 : .55);y<=f.top-(r.shaft ? .2 : .35);y+=.5){
        for(const margin of [.03,.16,.29]){
          const p:Vec=[0,y,0];p[f.axis]=f.at+f.sign*(e[1]+margin);p[lat]=t;
          if(inside(p,r)&&this.clear(p,p,this.extent(k,i))){add(p,r,i);break;}
        }
      }
    });
    for(const n of g.nodes){
      // Only spider perches need the long drop/climb reach (perches are added after floors, so they own the edge).
      let neighbours=this.near(g,n.p,k==='spider'&&n.face>=0?3:1);
      // A spider perch drops to its nearest few floor spots below; testing every floor node within 3 m is wasted work.
      let drops=0;
      if(k==='spider'&&n.face>=0)neighbours=neighbours.filter(m=>m.face<0&&m.p[1]<=n.p[1]&&len3(m.p,n.p)<=3.2).sort((a,b)=>len3(a.p,n.p)-len3(b.p,n.p));
      for(const m of neighbours){
        if(drops>=4)break;
        const landing=(n.face<0)!==(m.face<0);
        const tallEdge=mode==='swim3d'&&!n.r.shaft&&n.r.max[1]-n.r.min[1]>5&&Math.max(n.p[1],m.p[1])>n.r.min[1]+3.1;
        // Spider walls are only perches: no wall-to-wall crawling, just a drop/climb edge to the floor below.
        if(k==='spider'&&n.face>=0&&m.face>=0)continue;
        if(m.id>=n.id||m.door||len3(m.p,n.p)>(landing?(k==='spider'?3.2:2.05):tallEdge?1.25:.89))continue;
        // Inside a shaft a steep edge only duplicates the chain through the swim layers between its ends
        // (rise kept within 0.9 × run; a straight vertical move links one layer up).
        if(mode==='swim3d'&&n.r.shaft&&m.r.shaft&&!landing&&Math.abs(m.p[1]-n.p[1])>Math.max(shaftStep+.01,Math.hypot(m.p[0]-n.p[0],m.p[2]-n.p[2])*.9))continue;
        if(n.r.id==='B2-V4'&&m.r===n.r&&mode==='swim3d'){
          const landingX=n.r.min[0]+6.24, divider=n.r.min[2]+3.85;
          if((n.p[2]-divider)*(m.p[2]-divider)<0&&Math.max(n.p[0],m.p[0])<landingX&&
            Math.min(n.p[0],m.p[0])>n.r.min[0]+2.9)continue;
        }
        const across=m.r!==n.r;
        if(across&&(!n.r.shaft||m.r.shaft!==n.r.shaft||!shaftMode(k,n.r.shaft)))continue;
        if(across&&(m.face>=0||n.face>=0))continue;
        if(m.face>=0&&n.face>=0&&m.face!==n.face){
          const a=this.gallery.surfaces[m.face],b=this.gallery.surfaces[n.face];
          if(a.axis===b.axis?(Math.abs(a.at-b.at)>.35||a.sign!==b.sign):!a.neighbours.includes(n.face))continue;
        }
        if(landing){
          const wall=n.face>=0?n:m, floor=n.face<0?n:m;
          if(wall.p[1]<floor.p[1]||wall.p[1]-floor.p[1]>(k==='spider'?2.7:1.5))continue;
          const hinge=[.5,.6,.7,.8,.4,.3].map(t=>mix(wall.p,floor.p,t)).find(p=>
            this.clear(wall.p,p,this.extent(k,wall.face))&&this.clear(p,floor.p,e));
          if(!hinge)continue;
          g.hinges.set(n.id+'/'+m.id,hinge);g.hinges.set(m.id+'/'+n.id,hinge);
          if(k==='spider'&&n.face>=0)drops++;

        }else if(n.face!==m.face&&(n.face===-3||m.face===-3)){
          const hinge=mix(n.p,m.p,.5);
          if(!this.clear(n.p,hinge,this.extent(k,n.face))||!this.clear(hinge,m.p,this.extent(k,m.face)))continue;
          g.hinges.set(n.id+'/'+m.id,hinge);g.hinges.set(m.id+'/'+n.id,hinge);
        }else if(!this.bodyClear(k,n.p,m.p,n.face)||(m.face!==n.face&&!this.bodyClear(k,n.p,m.p,m.face))||
          (mode==='swim3d'&&!n.r.shaft&&!this.hasHeadroom(k,mix(n.p,m.p,.5),n.r)))continue;
        link(n,m);
      }
    }
    for(const d of this.gallery.doors){
      if(!fitsDoor(k,d))continue;
      const center=offset(d.pos,[0,e[1]+.13,0]);
      const a=this.gallery.regions.find(r=>r.id===d.rooms[0])!,b=this.gallery.regions.find(r=>r.id===d.rooms[1])!;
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
    return !n.r.shaft&&!n.door&&this.gallery.doors.every(d=>Math.hypot(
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
      const base:Point=bodies[k].mode==='swim3d'&&!r.shaft?[pos[0],Math.min(pos[1],this.maxSwimY(k,pos,r)),pos[2]]:pos;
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
      if((this.safe(n)||perch&&wall&&n.r===room&&!!room.shaft)&&(!perch||wall&&n.r===room)){
        const d=len3(n.p,from)+(room&&!room.shaft&&room!==n.r?100:0);
        if(d<score){score=d;best=n;}
      }
      for(const id of graph.edges[n.id])if(!seen.has(id)&&(!graph.nodes[id].door||fitsDoor(k,graph.nodes[id].door!))){
        seen.add(id);open.push(id);
      }
    }
    return best;
  }
  /**
   * Goal node for a target point: prefer the nearest node with a clear straight line to the target, so a diver hovering
   * beside the V4 flights is never snapped through a railing / tread onto the stairs. Falls back to the plain nearest.
   */
  private goalNode(k:Kind,to:Point,target:Region|undefined,goalFace?:number){
    const faceOk=(n:Node)=>n.r===target&&(goalFace===undefined?n.face<0:n.face===goalFace);
    const plain=this.nearest(k,to,faceOk);
    if(!plain||this.sight(to,plain.p))return plain;
    const cap=len3(to,plain.p)+3;
    const open=this.nearest(k,to,n=>faceOk(n)&&len3(to,n.p)<=cap&&this.sight(to,n.p));
    return open??plain;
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
      // Perches are endpoints only: never route floor -> wall -> floor.
      if(n.face>=0&&id!==start.id)continue;
      for(const next of g.edges[id]){
        const m=g.nodes[next];if(done[next]||m.door&&(!fitsDoor(k,m.door)||!allow(m.door)))continue;
        const c=cost[id]+len3(n.p,m.p)*(1+.015*Math.abs(Math.sin(next*bias)));
        if(c>=cost[next])continue;cost[next]=c;parent[next]=id;heap.push(next,c+len3(m.p,goal.p));
      }
    }
    const raw:Node[]=[];for(let i=best.id;i>=0;i=parent[i])raw.push(g.nodes[i]);raw.reverse();
    const steps:Node[]=[];
    for(let i=0;i<raw.length;){
      const a=raw[i];steps.push(a);let j=i+1;
      while(j+1<raw.length&&!a.door&&!raw[j].door&&!raw[j+1].door&&!a.r.shaft&&
        a.r===raw[j+1].r&&a.face===raw[j].face&&a.face===raw[j+1].face&&this.clear(a.p,raw[j+1].p,this.extent(k,a.face)))j++;
      i=j;
    }
    const oriented:Node[]=[];
    for(const [i,n] of steps.entries()){
      if(i){const prev=steps[i-1],hinge=g.hinges.get(prev.id+'/'+n.id);
        if(hinge)oriented.push({...prev,p:hinge},{...n,p:hinge});
      }
      oriented.push(n);
    }
    return {steps:oriented,reached:best===goal&&!barrier};
  }
}
