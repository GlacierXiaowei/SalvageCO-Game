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
export function shaftMode(kind:Kind,shaft:'V4'|'V6'){
  if(kind==='spider')return 'wall';
  if(bodies[kind].mode==='swim3d')return shaft==='V4'?'stairs':'swim3d';
  return null;
}
export interface Node {p:Point;r:Region;id:number;face:number;door?:Passage}
interface Graph { nodes:Node[]; edges:number[][]; bins:Map<number,number[]>; hinges:Map<string,Point> }
const bin=(x:number,y:number,z:number)=>(x*128+y)*128+z;
const rotateAcross=(turns:number,sign:number):Point=>[[-0,0,sign],[-sign,0,0],[0,0,-sign],[sign,0,0]][turns] as Vec;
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
function doorBox(d:Passage):Box{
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
    for(let x=Math.floor(a[0]/2);x<=Math.floor(b[0]/2);x++)
      for(let y=Math.floor(a[1]/2);y<=Math.floor(b[1]/2);y++)
        for(let z=Math.floor(a[2]/2);z<=Math.floor(b[2]/2);z++)fn(bin(x,y,z));
  }
  region(p:Point){return this.gallery.regions.find(r=>inside(p,r));}
  clear(a:Point,b:Point,e:Point){
    let ok=true;
    const lo:Vec=[0,0,0],hi:Vec=[0,0,0];
    for(let i=0;i<3;i++){lo[i]=Math.min(a[i],b[i])-e[i];hi[i]=Math.max(a[i],b[i])+e[i];}
    this.cells(lo,hi,key=>{if(ok&&this.staticBins.get(key)?.some(box=>{
      if(!sweep(a,b,box,e))return false;
      if(e[0]!==bodies.drowned.width/2||e[1]!==bodies.drowned.height/2)return true;
      profile??=swimmerBands();
      return profile.some(({dy,e})=>sweep(offset(a,[0,dy,0]),offset(b,[0,dy,0]),box,e));
    }))ok=false;});
    return ok;
  }
  sight(a:Point,b:Point){
    return this.clear(a,b,[0,0,0])&&!this.gallery.doors.some(d=>d.hinged&&(
      d.progress<.65&&sweep(a,b,doorBox(d),[0,0,0])||leafBoxes(d).some(box=>sweep(a,b,box,[0,0,0]))));
  }
  extent(k:Kind,face=-1){return face===-3?[bodies[k].height/2,bodies[k].width/2,bodies[k].width/2] as Vec:extents(k,face<0?undefined:this.gallery.surfaces[face].axis);}
  canMove(k:Kind,a:Point,b:Point,face=-1){
    const e=this.extent(k,face);
    return !!this.region(b)&&this.clear(a,b,e)&&!this.gallery.doors.some(d=>d.hinged&&len3(a,d.pos)<4&&
      (d.progress<.65&&sweep(a,b,doorBox(d),e)||leafBoxes(d).some(box=>sweep(a,b,box,e))));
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
    const g:Graph={nodes:[],edges:[],bins:new Map(),hinges:new Map()},e=extents(k),mode=bodies[k].mode;
    const add=(p:Point,r:Region,face=-1,door?:Passage)=>{
      const n:Node={p,r,id:g.nodes.length,face,door};g.nodes.push(n);g.edges.push([]);
      const key=bin(Math.floor(p[0]),Math.floor(p[1]),Math.floor(p[2]));
      let group=g.bins.get(key);if(!group)g.bins.set(key,group=[]);group.push(n.id);return n;
    };
    const link=(a:Node,b:Node)=>{g.edges[a.id].push(b.id);g.edges[b.id].push(a.id);};
    for(const r of this.gallery.regions){
      for(let x=r.min[0]+.5;x<r.max[0];x+=.5)for(let z=r.min[2]+.5;z<r.max[2];z+=.5){
        // Walkers step onto shallow deck plates and sills. Swimmers have multiple depth layers.
        if(mode!=='swim3d'){
          for(const h of [.13,.19,.25,.32,.39]){
            const p:Point=[x,r.min[1]+h+e[1],z];
            if(this.horizontalClearance(p,e[1]*2)>=e[0]){add(p,r);break;}
          }
        }else for(let y=r.min[1]+(r.shaft ? .125 : e[1]+.2);y<r.max[1]-(r.shaft?0:e[1]);y+=r.shaft ? .125 : .5){
          const p:Point=[x,y,z];if(this.onStairRoute(p,r,k)&&this.clear(p,p,e))add(p,r);
        }
      }
    }
    // Offset the grid at the switchback: its landing lies between the regular half-metre columns.
    if(mode==='swim3d')for(const r of this.gallery.regions.filter(r=>r.shaft==='V4')){
      const x0=(r.min[0]+r.max[0])/2,z0=(r.min[2]+r.max[2])/2;
      for(let x=x0+1.75;x<=x0+3;x+=.25)for(let z=z0-.25;z<=z0+1.75;z+=.25)
        for(let y=r.min[1]+2;y<r.max[1];y+=.125){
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
      const neighbours=this.near(g,n.p,k==='spider'?2:1);
      for(const m of neighbours){
        const landing=(n.face<0)!==(m.face<0);
        if(m.id>=n.id||m.door||len3(m.p,n.p)>(landing?2.05:.89))continue;
        if(n.r.id==='B2-V4'&&m.r===n.r&&mode==='swim3d'){
          const landingX=n.r.min[0]+6.24, divider=n.r.min[2]+3.85;
          if((n.p[2]-divider)*(m.p[2]-divider)<0&&Math.max(n.p[0],m.p[0])<landingX&&
            Math.min(n.p[0],m.p[0])>n.r.min[0]+2.9)continue;
        }
        const across=m.r!==n.r;
        if(across&&(!n.r.shaft||m.r.shaft!==n.r.shaft||!shaftMode(k,n.r.shaft)))continue;
        if(across&&k==='spider'&&(m.face<0||n.face<0))continue;
        if(m.face>=0&&n.face>=0&&m.face!==n.face){
          const a=this.gallery.surfaces[m.face],b=this.gallery.surfaces[n.face];
          if(a.axis===b.axis?(Math.abs(a.at-b.at)>.35||a.sign!==b.sign):!a.neighbours.includes(n.face))continue;
        }
        if(landing){
          const wall=n.face>=0?n:m, floor=n.face<0?n:m;
          if(wall.p[1]<floor.p[1]||wall.p[1]-floor.p[1]>1.5)continue;
          const hinge=[.5,.6,.7,.8,.4,.3].map(t=>mix(wall.p,floor.p,t)).find(p=>
            this.clear(wall.p,p,this.extent(k,wall.face))&&this.clear(p,floor.p,e));
          if(!hinge)continue;
          g.hinges.set(n.id+'/'+m.id,hinge);g.hinges.set(m.id+'/'+n.id,hinge);

        }else if(n.face!==m.face&&(n.face===-3||m.face===-3)){
          const hinge=mix(n.p,m.p,.5);
          if(!this.clear(n.p,hinge,this.extent(k,n.face))||!this.clear(hinge,m.p,this.extent(k,m.face)))continue;
          g.hinges.set(n.id+'/'+m.id,hinge);g.hinges.set(m.id+'/'+n.id,hinge);
        }else if(!this.clear(n.p,m.p,this.extent(k,n.face))||(m.face!==n.face&&!this.clear(n.p,m.p,this.extent(k,m.face))))continue;
        link(n,m);
      }
    }
    for(const d of this.gallery.doors){
      if(!fitsDoor(k,d))continue;
      const hinge=rotateAcross(d.turns,d.flip?1:-1);
      const center=offset(offset(d.pos,[0,e[1]+.13,0]),hinge,d.hinged&&d.width-bodies[k].width<.17?-.035:0);
      const a=this.gallery.regions.find(r=>r.id===d.rooms[0])!,b=this.gallery.regions.find(r=>r.id===d.rooms[1])!;
      const middle=add(center,a,-1,d);
      for(const [side,r] of [[-1,a],[1,b]] as const){
        const p=offset(center,d.normal,.9*side);
        if(!this.clear(center,p,e))continue;
        const end=add(p,r,-1,d);link(end,middle);
        for(const n of this.near(g,p,2)){
          if(n.door||n.face>=0||n.r!==r||len3(p,n.p)>1.35||!this.clear(p,n.p,e))continue;
          link(n,end);
        }
      }
    }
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
  safe(n:Node){
    return !n.r.shaft&&!n.door&&this.gallery.doors.every(d=>Math.hypot(
      n.p[0]-d.pos[0],n.p[2]-d.pos[2])>1.35||Math.abs(n.p[1]-d.pos[1])>3.6);
  }
  refuge(k:Kind,from:Point,perch=false){
    const graph=this.graph(k),room=this.region(from);
    const start=this.nearest(k,from,n=>n.r===room&&this.clear(from,n.p,this.extent(k,n.face)));
    if(!start)return;
    const open=[start.id],seen=new Set(open);
    let best:Node|undefined,score=Infinity;
    while(open.length){
      const n=graph.nodes[open.pop()!];
      const wall=n.face>=0&&n.p[1]-n.r.min[1]>=2.1;
      if((this.safe(n)||perch&&wall&&n.r===room&&!!room.shaft)&&(!perch||wall)){
        const d=len3(n.p,from)+(room&&!room.shaft&&room!==n.r?100:0);
        if(d<score){score=d;best=n;}
      }
      for(const id of graph.edges[n.id])if(!seen.has(id)&&(!graph.nodes[id].door||fitsDoor(k,graph.nodes[id].door!))){
        seen.add(id);open.push(id);
      }
    }
    return best;
  }
  path(k:Kind,from:Point,to:Point,allow:(d:Passage)=>boolean=()=>true,bias=0,goalFace?:number){
    const g=this.graph(k),r=this.region(from),target=this.region(to);
    const start=this.nearest(k,from,n=>n.r===r&&this.clear(from,n.p,this.extent(k,n.face)));
    const barrier=r&&target&&this.gallery.doors.find(d=>d.rooms.includes(r.id)&&d.rooms.includes(target.id)&&r!==target&&!fitsDoor(k,d));
    const goal=barrier?this.nearest(k,offset(barrier.pos,[0,bodies[k].height/2,0]),n=>n.r===r&&!n.door):
      this.nearest(k,to,n=>n.r===target&&(goalFace===undefined||n.face===goalFace));
    if(!start||!goal)return {steps:[] as Node[],reached:false};
    const cost=new Float64Array(g.nodes.length).fill(Infinity),parent=new Int32Array(g.nodes.length).fill(-1);
    const done=new Uint8Array(g.nodes.length),heap=new Heap();let best=start;
    cost[start.id]=0;heap.push(start.id,0);
    while(heap.items.length){
      const id=heap.pop();if(done[id])continue;done[id]=1;
      const n=g.nodes[id];if(len3(n.p,goal.p)<len3(best.p,goal.p))best=n;
      if(id===goal.id)break;
      for(const next of g.edges[id]){
        const m=g.nodes[next];if(done[next]||m.door&&(!fitsDoor(k,m.door)||!allow(m.door)))continue;
        const c=cost[id]+len3(n.p,m.p)*(1+.015*Math.abs(Math.sin(next*bias)));
        if(c>=cost[next])continue;cost[next]=c;parent[next]=id;heap.push(next,c+len3(m.p,goal.p));
      }
    }
    if(best!==goal&&k==='spider'&&r&&target&&r.min[1]!==target.min[1]){
      const wall=this.nearest(k,to,n=>!!done[n.id]&&n.face>=0&&!!n.r.shaft);
      if(wall)best=wall;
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
