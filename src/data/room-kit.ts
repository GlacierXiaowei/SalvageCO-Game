import { VOXEL_UNIT, box, cbox, custom, hash, lathe, rbox, relief, spike, torus, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';
import type { RoomParts } from './room-models.ts';
import type { Side } from './room-modules.ts';

const U = VOXEL_UNIT.standard;
type Axis = 0|1|2;
const coord = (p:V3, f:(n:number)=>number):V3 => [f(p[0]),f(p[1]),f(p[2])];
const snap = (n:number) => Math.round(n/U)*U;
const lower = (p:V3) => coord(p,snap);
const upper = (p:V3) => coord(p,n=>snap(n)-U);
const center = (p:V3) => coord(p,n=>n-U/2);
const add = (a:V3,b:V3):V3 => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];

export abstract class RoomCarving {
  abstract model:VoxelModel;
  abstract solids:{min:V3;max:V3}[];
  abstract drum(axis:Axis,center:V3,radius:number,half:number,paint:string,solid?:boolean):void;
  cbox(lo:V3,hi:V3,bevel:number,paint:string,solid=false) {
    this.model.shapes.push(cbox(lower(lo),upper(hi),bevel,paint));
    if(solid) this.solids.push({min:lower(lo),max:lower(hi)});
  }
  rbox(lo:V3,hi:V3,radius:number,paint:string,solid=false) {
    this.model.shapes.push(rbox(lower(lo),upper(hi),radius,paint));
    if(solid) this.solids.push({min:lower(lo),max:lower(hi)});
  }
  carve(lo:V3,hi:V3,inside?:(world:V3)=>boolean) {
    this.model.shapes.push(inside?custom(lower(lo),upper(hi),q=>inside(coord(q,n=>n+U/2)),null):box(lower(lo),upper(hi),null));
  }
  lathe(base:V3,height:number,rMax:number,radius:(localY:number)=>number,paint:string,solid=false) {
    const shape=lathe(0,height,rMax,radius,paint) as Extract<Shape,{kind:'custom'}>;
    const at=center(base);
    this.model.shapes.push(custom(add(shape.min,at),add(shape.max,at),
      q=>shape.inside([q[0]-at[0],q[1]-at[1],q[2]-at[2]]),paint));
    if(solid) this.solids.push({min:lower([base[0]-rMax,base[1],base[2]-rMax]),max:lower([base[0]+rMax,base[1]+height,base[2]+rMax])});
  }
  spike(a:V3,b:V3,ra:number,rb:number,paint:string,solid=false) {
    this.model.shapes.push(spike(center(a),center(b),ra,rb,paint));
    if(!solid)return;
    const mid:V3=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
    const midRadius=(ra+rb)/2;
    const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
    const length=Math.hypot(dx,dy,dz);
    // Project the circular cross-section onto each world axis.
    const radial=[Math.hypot(dy,dz)/length,Math.hypot(dx,dz)/length,Math.hypot(dx,dy)/length];
    for(const [start,end,radius] of [[a,mid,Math.max(ra,midRadius)],[mid,b,Math.max(rb,midRadius)]] as const){
      this.solids.push({
        min:[0,1,2].map(i=>Math.min(start[i],end[i])-radius*radial[i]) as [number,number,number],
        max:[0,1,2].map(i=>Math.max(start[i],end[i])+radius*radial[i]) as [number,number,number],
      });
    }
  }
  relief(lo:V3,hi:V3,plane:[Axis,Axis],pattern:(u:number,v:number)=>boolean,paint:string) {
    this.model.shapes.push(relief(lower(lo),upper(hi),plane,pattern,paint));
  }
  ring(axis:Axis,at:V3,r:number,tube:number,paint:string,solid=false) {
    this.model.shapes.push(torus(axis,center(at),r,tube,paint));
    if(!solid)return;
    const ext:V3=[axis===0?tube:r+tube,axis===1?tube:r+tube,axis===2?tube:r+tube];
    this.solids.push({min:lower([at[0]-ext[0],at[1]-ext[1],at[2]-ext[2]]),max:lower([at[0]+ext[0],at[1]+ext[1],at[2]+ext[2]])});
  }
  barnacles(x:number,y:number,z:number) {
    for(const [dx,dz,h,r] of [[0,0,4,2.3],[3,1,3,1.8],[-2,2,2,1.6],[1,-3,2,1.6]]) {
      const a:V3=[snap(x+dx*U)+U/2,y,snap(z+dz*U)+U/2], b=add(a,[0,h*U,0]);
      this.spike(a,b,r*U,1.12*U,h===2?'oxidized-steel':'barnacle-shell');
      this.drum(1,add(b,[0,-U/2,0]),.55*U,.5*U,'grime');
    }
  }
  // One continuous scallop. All inner faces expose one oxidized core.
  chip(lo:V3,hi:V3,length:Axis,bite:Axis,fromHigh:boolean) {
    const min=lower(lo),max=upper(hi);
    this.model.shapes.push({kind:'pattern',min,max,materialAt(q){
      const edge=Math.min(q[length]-min[length],max[length]-q[length]);
      const depth=Math.min(3,1+Math.floor(edge/(2*U)));
      const layer=Math.round((fromHigh?max[bite]-q[bite]:q[bite]-min[bite])/U);
      return layer<depth?null:layer===depth?'oxidized-steel':undefined;
    }});
  }
}

// The site ID distinguishes decks with coincident plans. A station is measured
// along the beam's wall (world X on the sides, world Z on the ends).
export function frameWear(id:string,originX:number,originZ:number,side:Side|'ceiling'){
  let salt=0;
  for(const c of id+'/'+side)salt=Math.imul(salt,31)+c.charCodeAt(0)|0;
  return (station:number)=>{
    const end=side==='bow'||side==='stern';
    const x=Math.round((originX+(end?0:station))/U);
    const z=Math.round((originZ+(end?station:0))/U);
    return (salt^Math.imul(x,73856093)^Math.imul(z,19349663))>>>0;
  };
}
type FrameWear=ReturnType<typeof frameWear>;

export function beam(p:RoomParts,x:number,h:number,hz:number,wear:number|FrameWear,wallDepth=U,scarOffset=0,
  gap?:readonly [number,number],solid=false,omitSouth=false,collision?:RoomParts['solids']) {
  p.auditMark?.('beam',`roof beam x=${x}`);
  const first=p.solids.length;
  const segs:readonly (readonly [number,number])[]=omitSouth&&gap
    ? [[-hz+wallDepth,Math.min(hz-wallDepth,gap[0])]]
    : gap
    ? [[-hz+wallDepth,Math.min(hz-wallDepth,gap[0])],[Math.max(-hz+wallDepth,gap[1]),hz-wallDepth]]
    : [[-hz+wallDepth,hz-wallDepth]];
  for(const [z0,z1] of segs){
    if(snap(z1)<=snap(z0))continue;
    const engineGirder=p.model.id==='RM-L03';
    p.block([x-U,h-4*U,z0],[x+U,h,z1],'door-frame',solid&&engineGirder);
    p.block([x-3*U,h-6*U,z0],[x+3*U,h-4*U,z1],'wall-rib',solid&&engineGirder);
    if(solid&&!engineGirder)p.solids.push({min:lower([x-3*U,h-6*U,z0]),max:lower([x+3*U,h,z1])});
  }
  collision?.push(...p.solids.slice(first));
  for(const sign of (omitSouth?[-1]:[-1,1]) as readonly (-1|1)[]) {
    p.auditMark?.('gusset',`roof knee x=${x} z=${sign*hz}`);
    const edge=sign*(hz-wallDepth);
    const inner=edge-sign*13*U;
    collision?.push({
      min:lower([x-2*U,h-heavyKneeDepth,Math.min(edge,inner)]),
      max:lower([x+2*U,h-6*U,Math.max(edge,inner)]),
    });
    // The first three cells sit flat on the rib's full flange. Each higher
    // step ends at the underside of the T beam, with the same mesh and collider.
    for(const [start,end,rise] of [[0,3,0],[3,5,1],[5,7,2],[7,9,4],[9,11,5],[11,13,7]]){
      const a=edge-sign*start*U,b=edge-sign*end*U;
      p.block([x-2*U,h-heavyKneeDepth+rise*U,Math.min(a,b)],
        [x+2*U,h-6*U,Math.max(a,b)],'door-frame',solid);
    }
  }
  p.auditMark?.('beam',`roof beam x=${x}`);
  if(typeof wear==='function'){
    const seed=wear(x);
    if(hash(seed+8)>=.68)return;
    const count=hash(seed)<.42?2:1;
    // Each scar gets a separate longitudinal bay, clear of the bearing knees.
    const limit=hz-wallDepth-13*U, bay=2*limit/count;
    for(let i=0;i<count;i++){
      const roll=seed+3*i;
      const length=(8+Math.floor(hash(roll+1)*11))*U;
      const start=snap(-limit+i*bay+hash(roll+2)*(bay-length));
      const left=hash(roll+3)<.5;
      p.chip([x+(left?-3:-1)*U,h-6*U,start],[x+(left?1:3)*U,h-4*U,start+length],2,0,!left);
    }
    return;
  }
  const scars=[[],[-.42],[.64],[-.69,.21]][wear%4];
  for(const [i,position] of scars.entries()){
    const start=snap(hz*position+scarOffset), left=(wear+i)%2===0, end=start+(6+wear%5)*U;
    if(gap && end>gap[0] && (omitSouth || start<gap[1]))continue;
    p.chip([x+(left?-3:0)*U,h-6*U,start],[x+(left?0:3)*U,h-4*U,end],2,0,!left);
  }
}

const heavyKneeDepth=14*U;
const heavyBeams=[-6,-2.25,2.25,6];
type Bounds={min:V3;max:V3};
const overlaps=(a:Bounds,b:Bounds)=>a.min.every((n,i)=>n<b.max[i]&&a.max[i]>b.min[i]);

const detailSmall=(id:string)=>id==='RM-S03'||id==='RM-S04'||id==='RM-S05';

const isUpperEngineRoof=(p:RoomParts,h:number)=>p.model.id==='RM-L03'&&h===7.75;
const ceilingPipeZ=(p:RoomParts,hz:number,h:number)=>isUpperEngineRoof(p,h)?hz-19*U:-hz+15*U;

type PipeEnd = {kind:'wall'|'join'|'roof';x?:number};
type PipeEnds = {west?:PipeEnd;east?:PipeEnd};
type PipeRun = {z:number;ends:PipeEnds};
export type AuditedCeilingPipe = {
  tube:number;
  solid:boolean;
  ends:readonly {kind:PipeEnd['kind'];x:number;cap?:number}[];
};

function ceilingPipe(p:RoomParts,hx:number,hz:number,h:number,frames?:readonly number[],ends?:PipeEnds,lineZ?:number){
  const medDetail=p.model.id==='RM-M02'||p.model.id==='RM-M03'||p.model.id==='RM-M04';
  const small=detailSmall(p.model.id);
  const cabin=p.model.id==='RM-S01'||p.model.id==='RM-S02';
  const mess=p.model.id==='RM-M01';
  const solidPipe=frames!==undefined||p.model.id==='RM-L02'||p.model.id==='CON-03'||medDetail||small||cabin||isUpperEngineRoof(p,h);
  // The single datum clears the beam flange and the tapered end of its knee.
  const y=h-8*U,z=lineZ??(frames?-hz+.6875:ceilingPipeZ(p,hz,h));
  const terminals=([-1,1] as const).map(sign=>{
    const spec=sign<0?ends?.west:ends?.east;
    const kind=spec?.kind??'wall';
    const x=spec?.x??sign*(hx-(kind==='wall'?4*U:0));
    return {kind,x,tip:kind==='join'?x:x-sign*2*U,cap:undefined as number|undefined};
  });
  const [west,east]=terminals;
  const start=mess?-hx+.75:west.tip,end=mess?hx-.75:east.tip;
  const tube=p.model.shapes.length;
  p.drum(0,[(start+end)/2,y,z],1.5*U,(end-start)/2,'copper-pipe',solidPipe);
  for(const [i,terminal] of terminals.entries()){
    if(terminal.kind==='join')continue;
    if(mess){
      const x=i===0?start-2*U:end+2*U;
      const wall=-hz+(hz<=3?U:4*U);
      p.cbox([x-3*U,y-3*U,wall],[x+3*U,y+3*U,z+2*U],U,'worn-steel');
    }else{
      const {x,tip}=terminal;
      terminal.cap=p.model.shapes.length;
      p.block([Math.min(x,tip),y-3*U,z-3*U],[Math.max(x,tip),y+3*U,z+3*U],'worn-steel',solidPipe);
    }
  }
  if(!mess)p.auditPipe?.({tube,solid:solidPipe,ends:terminals});
  if(frames || p.model.id==='CON-03'||medDetail||small||cabin){
    const bays=[-hx,...(frames??[]),hx];
    const clamps=frames ? bays.slice(1).flatMap((right,i)=>right-bays[i]>.5?[snap((right+bays[i])/2)]:[])
      : cabin?[.625]:small?[-1.35,1.35]:[-2.7,0,2.7];
    for(const x of clamps){
      for(const side of [-1,1]){
        const leg=z+side*2*U;
        p.block([x-U,y-2*U,leg-U/2],[x+U,h,leg+U/2],'worn-steel',false);
      }
      p.block([x-U,y-3*U,z-2*U],[x+U,y-1.5*U,z+2*U],'wall-skirt',false);
      p.block([x-2*U,h-U,z-3*U],[x+2*U,h,z+3*U],'worn-steel',false);
      p.solids.push({min:lower([x-2*U,y-3*U,z-3*U]),max:lower([x+2*U,h,z+3*U])});
    }
  }

}

function ceilingServices(p:RoomParts,hx:number,hz:number,h:number,beams:readonly number[],frames?:readonly number[],
  grilleOnly=false,pipeEnds?:PipeEnds,extraPipe?:PipeRun){
  p.auditMark?.('service','ceiling pipe and clamps');
  if(!grilleOnly && p.model.id!=='RM-S04'){
    ceilingPipe(p,hx,hz,h,frames,pipeEnds);
    if(extraPipe)ceilingPipe(p,hx,hz,h,frames,extraPipe.ends,extraPipe.z);
  }
  const medDetail=p.model.id==='RM-M02'||p.model.id==='RM-M03'||p.model.id==='RM-M04';
  const mess=p.model.id==='RM-M01';
  const grilleZ=hz-.625;
  const plannedGrilles=p.model.id==='RM-L01'||p.model.id==='RM-L02'?[-7,-4,4,7]
    :p.model.id==='CON-03'?[-1.1,1.1]:mess||medDetail?[-hx*.34,hx*.34]:[0];
  for(const planned of plannedGrilles){
    p.auditMark?.('service',`ceiling grille x=${planned}`);
    const x=snap([planned,planned+.65,planned-.65].find(n=>(frames??beams).every(b=>Math.abs(b-n)>.34))!);
    p.block([x-.25,h,grilleZ-4*U],[x+.25,h+4*U,grilleZ+4*U],'wall-skirt',false);
    p.carve([x-.25+U,h,grilleZ-3*U],[x+.25-U,h+3*U,grilleZ+3*U]);
    for(let n=-3;n<=3;n++)
      p.block([x+n*2*U,h+U,grilleZ-3*U],[x+n*2*U+U,h+2*U,grilleZ+3*U],'worn-steel',false);
  }
}

export function precisionCeiling(p:RoomParts,hx:number,hz:number,h:number,
  drawLamp:(p:RoomParts,x:number,h:number,z:number)=>void,wear:number|FrameWear=0,
  opts?:{topY?:number;hole?:readonly [number,number,number,number];noLamp?:boolean;inset?:number;bevelEast?:boolean;
    beamStations?:readonly number[];serviceFrames?:readonly number[];grilleOnly?:boolean;pipeEnds?:PipeEnds;extraPipe?:PipeRun;
    collisionWithoutFittings?: RoomParts['solids']}) {
  const topY=opts?.topY??h+4*U, hole=opts?.hole, pad=opts?.inset??0;
  const first=p.solids.length;
  p.auditMark?.('base','ceiling plate');
  const minX=-hx+pad, maxX=hx-pad, minZ=-hz+pad, maxZ=hz-pad;
  if(hole){
    const [x0,x1,z0,z1]=hole;
    if(opts?.bevelEast && maxX>x1){
      // Inset solid ceiling around stairwell and carve a 3-tier chamfered raised vault (3.25 -> 3.75 m)
      // across the entire east stair turn & mid-landing for generous headroom.
      const step0=1.50;
      for(const [x,z,a,b] of [[minX,minZ,x0,maxZ],[x0,minZ,x1,z0],[x1,minZ,maxX,z0],[x0,z1,step0,maxZ]])
        if(snap(a)>snap(x)&&snap(b)>snap(z))p.block([x,h,z],[a,topY,b],'door-frame');
      // 3-tier upward stepped chamfer over Flight-1 ascent into the raised 3.75 m turn corner.
      const tiers:readonly (readonly [number,number,number])[]=[
        [step0,1.8125,h+4*U],[1.8125,2.125,h+8*U],[2.125,2.4375,h+12*U],[2.4375,maxX,h+16*U],
      ];
      for(const [tx0,tx1,ty] of tiers)
        if(snap(tx1)>snap(tx0)&&ty<topY)p.block([tx0,ty,z1],[Math.min(maxX,tx1),topY,maxZ],'door-frame');
      // Keep the stairwell lip; the deck above covers the east turn.
      const lipEnd=Math.min(maxX,snap(x1+.25));
      if(lipEnd>x1)p.block([x1,Math.min(topY-4*U,h+20*U),z0],[lipEnd,topY,z1],'door-frame');
      // Sleek 1U coaming on west/north edges and flat portion of south edge only.
      for(const [x,z,a,b] of [[x0-2*U,z0-2*U,x0,z1+2*U],[x0,z0-2*U,x1,z0],[x0,z1,Math.min(x1,step0),z1+2*U]])
        p.block([x,h-U,z],[a,h,b],'wall-rib',true);
    }else{
      for(const [x,z,a,b] of [[minX,minZ,x0,maxZ],[x1,minZ,maxX,maxZ],[x0,minZ,x1,z0],[x0,z1,x1,maxZ]])
        if(snap(a)>snap(x)&&snap(b)>snap(z))p.block([x,h,z],[a,topY,b],'door-frame');
      for(const [x,z,a,b] of [[x0-2*U,z0-2*U,x0,z1+2*U],[x1,z0-2*U,x1+2*U,z1+2*U],
        [x0,z0-2*U,x1,z0],[x0,z1,x1,z1+2*U]])
        p.block([x,h-2*U,z],[a,h,b],'wall-rib',true);
    }
  }else p.block([minX,h,minZ],[maxX,topY,maxZ],'door-frame');
  const collision=opts?.collisionWithoutFittings;
  collision?.push(...p.solids.slice(first));
  const occupied:Bounds[]=[];
  const reserve=(min:V3,max:V3)=>{
    const bounds={min:lower(min),max:lower(max)};
    occupied.push(bounds);
    p.solids.push(bounds);
  };
  const count=Math.max(1,Math.round(2*hx/4));
  const beams=opts?.beamStations??Array.from({length:count},(_,i)=>snap(-hx+(i+.5)*2*hx/count));
  const wallDepth=p.model.id==='RM-M01'&&hz<=3?U:4*U;
  for(const [i,x] of beams.entries()){
    const beamGap=hole&&x+3*U>hole[0]&&x-3*U<hole[1]?[hole[2],hole[3]] as const:undefined;
    const omitSouth=!!(opts?.bevelEast&&x>0&&beamGap);
    const firstSolid=p.solids.length;
    beam(p,x,h,hz,typeof wear==='number'?wear*3+i:wear,wallDepth,0,beamGap,true,omitSouth,collision);
    occupied.push(...p.solids.slice(firstSolid));
  }
  // A fixture and its fasteners share one envelope. Separate assemblies require
  // disjoint interiors; touching the overhead steel is an intentional mounting face.
  const fit=(name:string,lo:V3,hi:V3,options:V3[],draw:(x:number,y:number,z:number)=>void)=>{
    for(const candidate of options){
      const at=lower(candidate),min=lower(add(lo,at)),max=lower(add(hi,at));
      if(min[0]<-hx||max[0]>hx||min[2]<-hz+.125||max[2]>hz-.125)continue;
      if(occupied.some(b=>overlaps(b,{min,max})))continue;
      reserve(min,max);
      draw(...at);
      return;
    }
    throw new Error(`No clear ceiling bay for ${name} in ${p.model.id}`);
  };
  const pipeStart=p.solids.length;
  ceilingServices(p,hx,hz,h,beams,opts?.serviceFrames,opts?.grilleOnly,opts?.pipeEnds,opts?.extraPipe);
  collision?.push(...p.solids.slice(pipeStart,pipeStart+3)); // Main pipe and its two end caps.
  if(!opts?.noLamp){
    p.auditMark?.('service','ceiling lamp');
    const lampSites:V3[]=[.8,-.8,1.5,-1.5,0].map(x=>[x,h,0]);
    fit('dead ceiling light',[-.625,-.344,-.125],[.625,0,.125],lampSites,(x,y,z)=>drawLamp(p,x,y,z));
  }
}

type Pit=readonly [number,number,number,number];
const corridorPits:Pit[]=[[.96,.49,.76,.46],[-1.09,-.53,.58,.49]];
const messPits:Pit[]=[[-2.58,1.72,1,.81],[2.42,.93,.98,.88],[-1.05,-1.76,1,.82],[1.28,2.32,1,.81]];
const stairsPits:Pit[]=[[-2.85,-1.65,.90,.70],[.35,-1.75,1.05,.72],[2.45,-1.70,.85,.68],[-2.85,1.60,.85,.75]];
const freezerPits:Pit[]=[[-2.55,.45,.90,.74],[2.42,-.35,.88,.84],[-.60,.35,.96,.76],[1.25,.85,.92,.72]];
const workshopPits:Pit[]=[[-.45,-1.55,.90,.72],[2.48,.40,.88,.84],[-.55,.25,.96,.76],[-2.45,.05,.88,.72]];
const chartPits:Pit[]=[[-2.40,-.95,.88,.72],[2.46,.15,.86,.82],[1.25,1.45,.92,.74],[.35,-.65,.96,.72]];
const freightPits:Pit[]=[[-4.8,-.25,1.4,.83],[.22,2.65,.85,1.45],[4.32,4.18,1.37,.87],[-3.64,-4.32,1.46,.93]];
const breachPits:Pit[]=[[-5.4,1.65,1.35,.88],[.85,3.35,1.45,.85],[5.25,1.95,1.25,.84],[-4.95,-2.05,1.15,.82]];
const enginePits:Pit[]=[[-5.94,.77,.92,1.43],[.24,-4.13,1.5,.97],[2.73,3.89,1.34,.85],[6.34,3.38,.82,.95]];
export type DeckGrid = { x:number; z:number; turns:number; thickness?:number };

function pitBank(x:number,z:number,w:number,d:number,a:number,b:number){
  const u=(a-x)/(w/2),v=(b-z)/(d/2);
  return Math.hypot(u+.13*Math.sin(v*3+x),v-.19*u)+.10*Math.sin(4*u+3*v+x)+.06*Math.cos(7*v-3*u);
}
const pitDepth=(bank:number)=>bank>1?0:bank>.73?1:bank>.43?2:3;

// Transform voxel centers, not minimum corners: quarter turns reverse one or both cell edges.
function plateFinish(x:number,z:number,grid?:DeckGrid){
  if(grid){
    x+=U/2; z+=U/2;
    for(let i=0;i<grid.turns;i++) [x,z]=[-z,x];
    x=grid.x+x-U/2; z=grid.z+z-U/2;
  }
  const row=Math.round(z/U), tileZ=Math.floor(row/26);
  const col=Math.round(x/U)+14*((tileZ%2+2)%2), tileX=Math.floor(col/28);
  const u=col-28*tileX, v=row-26*tileZ;
  if(!u||!v)return null;
  if(((tileX+tileZ*4)%9+9)%9===1&&u>2&&v>2&&u<25&&v<23&&v%7===2&&(u+v)%9<3)return 'deck-tread';
  return (tileX+tileZ)%2?'deck-plate-a':'deck-plate-b';
}
export function precisionDeck(p:RoomParts,hx:number,hz:number,corridor:boolean,
  pits:readonly Pit[]=corridor?corridorPits:p.model.id==='CON-03'?stairsPits:p.model.id==='RM-M02'?freezerPits:p.model.id==='RM-M03'?workshopPits:p.model.id==='RM-M04'?chartPits:messPits,
  hole?:readonly [number,number,number,number],grid?:DeckGrid) {
  p.auditMark?.('base','deck plate');
  const bottom=grid ? -(grid.thickness ?? .5) : -4*U;
  if(hole){
    const [x0,x1,z0,z1]=hole;
    for(const [x,z,a,b] of [[-hx,-hz,x0,hz],[x1,-hz,hx,hz],[x0,-hz,x1,z0],[x0,z1,x1,hz]]){
      if(snap(a)<=snap(x)||snap(b)<=snap(z))continue;
      p.block([x,bottom,z],[a,0,b],'deck-seam',false);
      p.solids.push({min:lower([x,bottom,z]),max:lower([a,0,b])});
    }
  }else{
    p.block([-hx,bottom,-hz],[hx,0,hz],'deck-seam',false);
    p.solids.push({min:[-hx,bottom,-hz],max:[hx,0,hz]});
  }
  p.model.shapes.push({kind:'pattern',min:[-hx,-U,-hz],max:[hx-U,-U,hz-U],materialAt([x,,z]){
    if(hole && x>=hole[0] && x<hole[1] && z>=hole[2] && z<hole[3])return;
    return grid?plateFinish(x,z,grid):plateFinish(x+hx,z+hz);
  }});
  for(const s of grid&&corridor?[]:[-1,1]){
    const z0=s<0?-hz+4*U:hz-11*U,z1=z0+7*U;
    p.carve([-hx+4*U,-2*U,z0],[hx-4*U,0,z1]);
    for(let x=-hx+4*U;x<hx-4*U;x+=(corridor?5:7)*U)
      p.block([x,-2*U,z0],[x+2*U,-U,z1],'worn-steel',false);
  }
  for(const [x,zBase,w,d] of pits){
    const z=zBase+(corridor?Math.sign(zBase)*(hz-1.21875):0);
    p.model.shapes.push({kind:'pattern',min:[x-w/2,-4*U,z-d/2],max:[x+w/2,-U,z+d/2],
      materialAt([a,y,b]){
        const margin=4*U+.65;
        if(a<-hx+margin || a+U>hx-margin || b<-hz+margin || b+U>hz-margin)return;
        if(hole && a+U>hole[0]-.15 && a<hole[1]+.15 && b+U>hole[2]-.15 && b<hole[3]+.15)return;
        if(p.model.id==='CON-03' && ((a+U>-1.05 && a<2.35 && b+U>.75 && b<2.60) ||
          (a+U>2.15 && a<3.45 && b+U>-.90 && b<2.60)))return;
        if(p.model.id==='RM-M02' && ((a+U>-3.55 && a<-2.33 && b<-1.88) ||
          (a+U>-2.15 && a<1.70 && b<-.80) || (a+U>-1.47 && a<-.23 && b<-.68) ||
          (a+U>-3.75 && a<2.46 && b+U>1.85)))return;
        if(p.model.id==='RM-M03' && ((a+U>-3.57 && a<-1.39 && b<-2.13) ||
          (a+U>1.00 && a<1.89 && b+U>.40) || (a+U>-.80 && a<.16 && b+U>.48) ||
          (a+U>-3.83 && a<-1.63 && b+U>1.93) || (a+U>1.37 && a<2.07 && b< -1.35 && b+U> -2.81)))return;
        if(p.model.id==='RM-M04' && ((a+U>-2.02 && a<2.02 && b<-2.12) ||
          (a+U>.67 && a<1.86 && b+U>-.33) || (a+U>1.82 && a<2.75 && b+U>2.27) ||
          (a+U>1.85 && a<2.86 && b+U>.05 && b<1.10) ||
          (a<-1.28 && b+U>1.86) || (a<-3.37 && b<-1.15) || (a+U>3.42 && b+U>-.70 && b<.70)))return;
        if(p.model.id==='RM-L03' && ((a+U>4.75 && a<5.85) ||
          (a+U>-5 && a<3.15 && b+U>-2.35 && b<2.35)))return;
        const bank=pitBank(x,z,w,d,a,b),depth=pitDepth(bank);
        if(!depth)return;
        if(y>=-depth*U)return null;
        if(y===-(depth+1)*U)return bank<.46?'grime':bank<.73?'oxidized-steel':'worn-steel';
      }});
  }
}

export type DeckBreak=readonly [left:number,right:number,front:number,back:number,drop:number];

// Reuse the weathered pit profile and merge its equal-height collision runs.
export function recessedDeckBay(p:RoomParts,hx:number,hz:number,grid:DeckGrid,seed:number){
  const w=Math.min(.5625,snap(hx-.8125)), d=Math.min(.375,snap(hz-.8125));
  const x=snap((seed%5-2)*Math.min(.375,(hx-w-.78125)/2));
  const z=snap(((seed>>>3)%3-1)*Math.min(.25,hz-d-.78125));
  const hole=[x-w,x+w,z-d,z+d] as const;
  precisionDeck(p,hx,hz,true,[],hole,grid);
  const [left,right,front,back]=hole, base=-(grid.thickness ?? .125);
  const depthAt=(a:number,b:number)=>pitDepth(pitBank(x,z,2*w,2*d,a,b));
  let previous=new Map<string,{min:V3;max:V3}>();
  for(let row=front;row<back;row+=U){
    const next=new Map<string,{min:V3;max:V3}>();
    for(let a=left;a<right;){
      const depth=depthAt(a,row),top=-depth*U;
      let end=a+U;
      while(end<right&&depthAt(end,row)===depth)end+=U;
      const key=`${a},${end},${depth}`;
      const box=previous.get(key);
      if(box){box.max=[end,top,row+U];next.set(key,box);}
      else{
        const solid={min:[a,base,row] as V3,max:[end,top,row+U] as V3};
        p.solids.push(solid);next.set(key,solid);
      }
      a=end;
    }
    previous=next;
  }
  p.model.shapes.push({kind:'pattern',min:[left,base,front],max:[right-U,-U,back-U],materialAt([a,y,b]){
    const depth=depthAt(a,b);
    if(y>=-depth*U)return;
    if(!depth&&y===-U)return plateFinish(a,b,grid)??'deck-seam';
    return depth===3?'grime':depth===2?'oxidized-steel':depth===1?'worn-steel':'deck-seam';
  }});
}
export function heavyDeck(p:RoomParts,hx:number,hz:number,breaks?:readonly DeckBreak[],grid?:DeckGrid) {
  if(!breaks){
    precisionDeck(p,hx,hz,false,p.model.id==='RM-L01'?freightPits:enginePits,undefined,grid);
    return;
  }
  const bottom=grid?-.5:-11*U;
  const rows=[...new Set([-hz,hz,...breaks.flatMap(([, ,front,back])=>[front,back])])].sort((a,b)=>a-b);
  for(let row=1;row<rows.length;row++){
    const front=rows[row-1],back=rows[row];
    let edge=-hx;
    const cuts=breaks.filter(([, ,z,end])=>z<=front && end>=back).sort(([a],[b])=>a-b);
    for(const [left,right,,,drop] of cuts){
      if(edge<left)p.block([edge,bottom,front],[left,0,back],'deck-seam');
      if(drop<11){
        p.block([left,bottom,front],[right,-drop*U,back],drop>=5?'oxidized-steel':'door-leaf');
        if(drop>=5){
          for(let rx=snap(left+.25);rx<right-.12;rx+=.5625)
            p.block([rx,-drop*U,front],[rx+2*U,-(drop-1)*U,back],'wall-skirt',false);
        }
      }
      edge=right;
    }
    p.block([edge,bottom,front],[hx,0,back],'deck-seam');
  }
  const inBreak=(x:number,z:number,pad=0)=>breaks.some(([l,r,f,b])=>x>=l-pad && x<r+pad && z>=f-pad && z<b+pad);
  p.model.shapes.push({kind:'pattern',min:[-hx,-U,-hz],max:[hx-U,-U,hz-U],materialAt([x,,z]){
    if(inBreak(x,z))return;
    return grid?plateFinish(x,z,grid):plateFinish(x+hx,z+hz);
  }});
  // Recessed drainage channels along intact hull sides (skip port breach x in [-4.2, 4.2]).
  const drains:readonly [number,number,number,number][]=[
    [-hx+4*U,hx-4*U,hz-11*U,hz-4*U],
    [-hx+4*U,-4.2,-hz+4*U,-hz+11*U],
    [4.2,hx-4*U,-hz+4*U,-hz+11*U],
  ];
  for(const [x0,x1,z0,z1] of drains){
    p.carve([x0,-2*U,z0],[x1,0,z1]);
    for(let x=x0;x<x1;x+=7*U)p.block([x,-2*U,z0],[x+2*U,-U,z1],'worn-steel',false);
  }
  for(const [x,z,w,d] of breachPits){
    p.model.shapes.push({kind:'pattern',min:[x-w/2,-4*U,z-d/2],max:[x+w/2,-U,z+d/2],
      materialAt([a,y,b]){
        const margin=4*U+.65;
        if(a<-hx+margin || a+U>hx-margin || b<-hz+margin || b+U>hz-margin)return;
        if(inBreak(a,b,.25))return;
        const u=(a-x)/(w/2),v=(b-z)/(d/2);
        const bank=Math.hypot(u+.13*Math.sin(v*3+x),v-.19*u)+.10*Math.sin(4*u+3*v+x)+.06*Math.cos(7*v-3*u);
        if(bank>1)return;
        const depth=bank>.73?1:bank>.43?2:3;
        if(y>=-depth*U)return null;
        if(y===-(depth+1)*U)return bank<.46?'grime':bank<.73?'oxidized-steel':'worn-steel';
      }});
  }
}

export function heavyCeiling(p:RoomParts,hx:number,hz:number,h:number,shaft:boolean,shaftX?:number,pipeEnds?:PipeEnds) {
  const breachHold=p.model.id==='RM-L02';
  const pad=breachHold?4*U:0, minX=-hx+pad, maxX=hx-pad, minZ=-hz+pad, maxZ=hz-pad;
  const hole=shaftX!==undefined?[Math.max(minX,shaftX-1.09375),Math.min(maxX,shaftX+1.09375),-2.09375,.09375] as const:undefined;
  const bays=shaft?[[-hx,-hz,-2,hz],[2,-hz,hx,hz],[-2,-hz,2,-2],[-2,2,2,hz]]
    :hole?[[minX,minZ,hole[0],maxZ],[hole[1],minZ,maxX,maxZ],[hole[0],minZ,hole[1],hole[2]],[hole[0],hole[3],hole[1],maxZ]]
    :[[minX,minZ,maxX,maxZ]];
  for(const [x,z,a,b] of bays)if(snap(a)>snap(x)&&snap(b)>snap(z))p.block([x,h,z],[a,8,b],'door-frame');
  for(const [i,x] of heavyBeams.entries()){
    const beamGap=hole&&x+3*U>hole[0]&&x-3*U<hole[1]?[hole[2],hole[3]] as const:undefined;
    beam(p,x,h,hz,shaft?0:i+1,4*U,(i-1.5)*.375,beamGap,breachHold||shaft);
  }
  ceilingServices(p,hx,hz,h,heavyBeams,undefined,false,pipeEnds);
  const y=h-8*U,z=ceilingPipeZ(p,hz,h);
  for(const x of [-6.75,-4.05,-1.35,1.35,4.05,6.75]){
    for(const side of [-1,1]){
      const leg=z+side*2*U;
      p.block([x-U,y-2*U,leg-U/2],[x+U,h,leg+U/2],'worn-steel',false);
    }
    p.block([x-U,y-3*U,z-2*U],[x+U,y-1.5*U,z+2*U],'wall-skirt',false);
    p.block([x-2*U,h-U,z-3*U],[x+2*U,h,z+3*U],'worn-steel',false);
    if(breachHold||isUpperEngineRoof(p,h))
      p.solids.push({min:lower([x-2*U,y-3*U,z-3*U]),max:lower([x+2*U,h,z+3*U])});
  }
  if(hole){
    const [x0,x1,z0,z1]=hole;
    for(const [x,z,a,b] of [[x0-2*U,z0-2*U,x0,z1+2*U],[x1,z0-2*U,x1+2*U,z1+2*U],
      [x0,z0-2*U,x1,z0],[x0,z1,x1,z1+2*U]])
      p.block([x,h-2*U,z],[a,h,b],'wall-rib',true);
  }
  if(shaft){
    // The folded steel collar hangs from the roof skin. Its foot flange meets the
    // inner face of each adjacent transverse girder, outside the 4 m clear opening.
    const edge=2, flange=heavyBeams[2]-3*U;
    for(const side of [-1,1]){
      const strip=(alongX:boolean,half:number,inner:number,outer:number,low:number,high:number,paint:string)=>{
        const a=side<0?-outer:inner, b=side<0?-inner:outer;
        p.block(alongX?[-half,low,a]:[a,low,-half],alongX?[half,high,b]:[b,high,half],paint,true);
      };
      for(const alongX of [true,false]){
        strip(alongX,alongX?edge:edge+2*U,edge,edge+2*U,h-4*U,h,'door-frame');
        strip(alongX,alongX?edge:flange,edge,flange,h-6*U,h-4*U,'worn-steel');
      }
    }
  }
}

const BREACH_PROFILE=[2.25,2.75,3,3.1875,3,3.125,2.875,2.375] as const;

export function heavyWall(p:RoomParts,side:Side,face:number,half:number,doors:Opening[],damagedAt:(along:number,y:number)=>boolean,ceiling?:number){
  const end=side==='bow'||side==='stern',dir=-Math.sign(face);
  const h=ceiling??(p.model.id==='RM-L01'||p.model.id==='RM-L02'?6:6.5);
  const allDoors=[...doors];
  if(p.model.id==='RM-L02'&&side==='port'){
    BREACH_PROFILE.forEach((top,i)=>allDoors.push({mid:i-3.5,width:1,sill:i===0||i===7?.375:0,top,open:true,raw:true}));
  }
  // In the assembled engine room the roof plate owns the entire perimeter above its soffit.
  precisionWall(p,side,face,half,isUpperEngineRoof(p,h)?h:8,allDoors,false,1,damagedAt,r=>{
    if(p.model.id==='RM-L01'&&side==='port'&&Math.abs(r+2.28)<=.65)return 0;
    if(p.model.id==='RM-L02'&&side==='starboard'&&Math.abs(r+6.705)<=.65)return 0;
    return !end&&heavyBeams.some(x=>Math.abs(r-x)<5*U)?h-heavyKneeDepth:h;
  },p.model.id==='RM-L03'&&!end?heavyBeams:undefined); // Large hulls apply their patina after sculpting the breach.
  if(p.model.id==='RM-L02'&&side==='port'){
    // Torn curled steel plates, exposed oxidized cross-sections, and severed hull rib stubs along the 8 m breach.
    for(let i=0;i<BREACH_PROFILE.length;i++){
      const x=i-4, top=BREACH_PROFILE[i];
      p.block([x,top,-6],[x+1,top+3*U,-5.84375],'oxidized-steel',true);
      p.cbox([x+.0625,top+2*U,-6.34375],[x+.90625,top+5*U,-6],U,'door-frame',true);
      if(i%2===1)p.cbox([x+.125,top+2*U,-5.84375],[x+.8125,top+4*U,-5.6875],U/2,'rust',true);
      if(i===0||i===7){
        p.block([x,.375-3*U,-6],[x+1,.375,-5.84375],'oxidized-steel',true);
        p.cbox([x+.125,.125,-6.28125],[x+.875,.375,-6],U,'door-frame',true);
      }
    }
    for(const [edge,s] of [[-4,-1],[4,1]] as const){
      const top=s<0?2.25:2.375;
      p.block([s<0?edge-4*U:edge,.375,-6],[s<0?edge:edge+4*U,top,-5.84375],'oxidized-steel',true);
      for(const y of [.88,1.72]){
        p.bar([edge+s*.14,y,-5.96],[edge+s*.42,y-.22,-6.50],.075,'rust',true);
        p.bar([edge+s*.12,y+.18,-5.88],[edge+s*.28,y+.10,-5.66],.055,'oxidized-steel',true);
      }
    }
    for(const [rx,top] of [[-2,3],[2,2.875]] as const){
      p.bar([rx,top+.18,-5.92],[rx+(rx<0?-.14:.14),top+.04,-6.34],.07,'oxidized-steel',true);
    }
  }
  if(p.model.id==='RM-L02'&&side==='starboard'){
    const upper=doors.find(d=>d.raw&&d.sill>3);
    if(upper){
      const a=snap(upper.mid-upper.width/2),b=snap(upper.mid+upper.width/2),sill=snap(upper.sill),top=snap(upper.top);
      // Keep frame jambs, lintel and sill strictly on the interior side of the 4U hull skin to prevent exterior coplanar clipping.
      p.cbox([a-.16,sill,face-.25],[a,top,face-4*U],U,'door-frame',true);
      p.cbox([b,sill,face-.25],[b+.16,top,face-4*U],U,'door-frame',true);
      p.cbox([a-.16,top,face-.25],[b+.16,top+4*U,face-4*U],U,'door-frame',true);
      p.block([a,sill-3*U,face-.25],[b,sill,face-4*U],'worn-steel',true);
      p.block([a,sill-U,face-4*U],[b,sill,face-U],'worn-steel',false);
    }
  }
  const pt=(a:number,y:number,d:number):V3=>end?[face+dir*d,y,a]:[a,y,face+dir*d];
  const clear=(a:number,y:number)=>!doors.some(o=>Math.abs(a-o.mid)<o.width/2+.4&&y>=o.sill-.25&&y<=o.top+.2);
  // The engine's installed twin leaves sweep the two forward corners; mount the existing
  // service fittings in the next clear bay on each side of those doors.
  const engineBow=ceiling!==undefined&&p.model.id==='RM-L03';
  const stations=engineBow&&side==='bow'?[-2.25,2.25]:[engineBow&&!end?-half+3:-half+.8,half-.8];
  for(const a of stations){
    if(p.model.id==='RM-L02'&&side==='starboard'&&a<-6)continue;
    const foot=pt(a,0,.29);
    p.barnacles(foot[0],0,foot[2]);
    for(const n of [-.15,.04,.22])p.spike(pt(a+n,0,.29),pt(a+n+.11,.45+Math.abs(n),.34),.065,U,'kelp-olive',false);
    if(!clear(a,1.7))continue;
    const axis=end?0:2;
    p.drum(axis,pt(a,1.7,.2),.26,.08,'door-frame');
    p.drum(axis,pt(a,1.7,.32),.12,.1,'copper-pipe');
    p.ring(axis,pt(a,1.7,.43),.21,.045,'fire-pipe');
    for(const offset of [-.13,.13])p.bar(pt(a+offset,1.56,.43),pt(a-offset,1.84,.43),U,'marine-brass');
    for(const [back,front,radius] of [[.12,.28,.26],[.22,.42,.12],[.385,.475,.255]]){
      const lo=pt(a-radius,1.7-radius,dir>0?back:front);
      const hi=pt(a+radius,1.7+radius,dir>0?front:back);
      p.solids.push({min:lower(lo),max:lower(hi)});
    }
  }
}

type Opening={mid:number;width:number;sill:number;top:number;open:boolean;frameStyle?:number;raw?:boolean};
// Depths in voxel cells, measured outward from each exposed face of the jamb.
const DOG_MOUNT={frameDepth:8,footDepth:2,lugDepth:3};
// Lay the same steel section through all eight depth cells. A damaged edge is
// visible from either compartment, and its collision ends at the surviving steel.
export function fittedFrame(p:RoomParts,style:number,width:number,sill:number,head:number,
  bounds:(a:number,b:number,y:number,top:number,back:number,front:number)=>[V3,V3]){
  const half=Math.round(width/(2*U)), top=Math.round(head/U), outer=half+5;
  const sillRows=Math.round(sill/U);
  const boxAt=(a:number,b:number,y:number,h:number,back:number,front:number,paint:string,solid=false)=>
    p.block(...bounds(a*U,b*U,y*U,h*U,back*U,front*U),paint,solid);
  const bite=(row:number,start:number,length:number)=>row<start||row>=start+length?0:
    Math.min(3,1+Math.floor(Math.min(row-start,start+length-1-row)/2));
  for(const sign of [-1,1]){
    const cut=(row:number)=>{
      if(row<sillRows)return 0;
      if(style===1&&sign<0)return bite(row,top-7,12);
      if(style===2&&sign>0)return bite(row,40,11);
      if(style===4)return sign<0?bite(row,22,11):bite(row,47,14);
      if(style===7)return sign<0?Math.max(bite(row,1,9),bite(row,14,7)):bite(row,5,12);
      return 0;
    };
    for(let y=0;y<top+5;){
      const loss=cut(y);
      let end=y+1;
      while(end<top+5&&cut(end)===loss)end++;
      const edge=sign*(half+loss),back=sign*outer;
      boxAt(Math.min(edge,back),Math.max(edge,back),y,end,0,8,'door-frame',true);
      if(loss)boxAt(Math.min(edge,edge+sign),Math.max(edge,edge+sign),y,end,0,8,'oxidized-steel');
      y=end;
    }
    for(const y of [10,top-10]){
      const broken=style===2&&sign>0&&y===10;
      for(const normal of [-1,1]){
        const face=normal<0?0:DOG_MOUNT.frameDepth;
        const mount=(i:number,j:number,lo:number,hi:number,depth:number,paint:string,offset=0)=>{
          const seat=face+normal*offset,back=seat+normal*depth;
          boxAt(Math.min(sign*i,sign*j),Math.max(sign*i,sign*j),lo,hi,Math.min(seat,back),Math.max(seat,back),paint,true);
        };
        const packer=y===10?1:0;
        mount(outer-2,outer,y,y+3,DOG_MOUNT.footDepth+packer,'door-frame');
        mount(outer,outer+(broken?1:3),y,y+3,DOG_MOUNT.footDepth,broken?'rust-dark':'marine-brass',packer);
        if(!broken){
          const drop=style===4&&sign>0?2:0;
          mount(outer+3,outer+5,y-drop,y+4-drop,DOG_MOUNT.lugDepth,'worn-steel',packer);
        }
      }
    }
  }
  for(let x=-half;x<half;){
    const loss=(i:number)=>style===6?bite(i,-8,17):style===1&&i< -half+4?2:0;
    const n=loss(x);
    let end=x+1;
    while(end<half&&loss(end)===n)end++;
    boxAt(x,end,top+n,top+5,0,8,'door-frame',true);
    if(n)boxAt(x,end,top+n,top+n+1,0,8,'oxidized-steel');
    x=end;
  }
  boxAt(-half,half,0,sillRows,0,8,'marine-steel',true);
  for(const face of [0,7]){
    for(let x=-7;x<7;x+=2){
      const y=top+1+(style===6?Math.floor((x+7)/5):0);
      boxAt(x,x+2,y,y+2,face,face+1,x===-7||x===5?'worn-steel':'marine-brass');
    }
    if(style===3)for(const y of [9,14,22])boxAt(-outer,-outer+1,y,y+3,face,face+1,'worn-steel');
    if(style===5){
      const outside=face===0?-1:8;
      boxAt(half+1,outer+2,23,39,outside,outside+1,'oxidized-steel',true);
      for(const y of [24,36])for(const x of [half+1,outer])boxAt(x,x+1,y,y+1,outside,outside+1,'worn-steel');
    }
    if(style===5||style===7)for(const sign of style===7?[-1,1]:[1]){
      const count=style===7?9:4;
      for(let i=0;i<count;i++){
        const x=sign*(half+2+(i*7%4)), y=Math.floor(i*1.45);
        boxAt(x-1,x+2,y,y+2,face,face+1,'barnacle-shell');
        boxAt(x,x+1,y+1,y+2,face,face+1,'grime');
      }
    }
  }
}
export function precisionWall(p:RoomParts,side:Side,face:number,half:number,h:number,doors:Opening[],mess:boolean,profile:number|FrameWear=0,
  damagedAt?:(along:number,y:number)=>boolean,ribLimit?:(along:number)=>number,ribStations?:readonly number[],
  sideReturns?:readonly [boolean,boolean]) {
  const end=side==='bow'||side==='stern',sign=face>0?-1:1,axis=end?0:2, along=end?2:0;
  const wear=typeof profile==='number'?profile:profile(0);
  const at=(a:number,y:number,depth:number):V3=>end?[face+sign*depth,y,a]:[a,y,face+sign*depth];
  const bounds=(a:number,b:number,y:number,top:number,back:number,front:number):[V3,V3]=>[
    at(a,y,sign>0?back:front),at(b,top,sign>0?front:back)];
  const finale=['CON-02','CON-04','RM-S01','RM-S02'].includes(p.model.id);
  const holes=doors.filter(d=>d.open).map(d=>finale&&d.frameStyle!==undefined
    ?{...d,width:2*snap(d.width/2)+10*U,sill:0,top:snap(d.top)+5*U}:d);
  const endTrim=!end&&(finale||p.model.id==='RM-L02'||p.model.id==='CON-03'||p.model.id==='RM-M02'||p.model.id==='RM-M03'||p.model.id==='RM-M04'||detailSmall(p.model.id))?4*U:0;
  const stops=[...new Set([-half+(sideReturns?.[0]===false?0:endTrim),...holes.flatMap(d=>[snap(d.mid-d.width/2),snap(d.mid+d.width/2)]),half-(sideReturns?.[1]===false?0:endTrim)])].sort((a,b)=>a-b);
  const skin=(a:number,b:number,y:number,top:number)=>{
    if(top<=y)return;
    p.auditMark?.('base',`${side} wall plate`);
    // The mess side skins sit behind their stiffeners so both central aisles retain 2 m.
    const plate=mess&&!end&&Math.abs(face)<=3?U:4*U, rib=plate+3*U;
    const medical=p.model.id==='RM-S03';
    const safeRoom=p.model.id==='CON-03'||p.model.id==='CON-04';
    const wallDamage=safeRoom?undefined:damagedAt;
    p.block(...bounds(a,b,y,top,0,plate),medical?'med-white':safeRoom?'med-green':'wall-top',false);
    const [skinMin,skinMax]=bounds(a,b,y,top,0,finale?plate:rib);
    p.solids.push({min:skinMin,max:skinMax});
    const strip=(bottom:number,upper:number,back:number,front:number,paint:string)=>{
      const low=Math.max(bottom,y), high=Math.min(upper,top);
      if(high<=low)return;
      p.block(...bounds(a,b,low,high,back,front),paint,false);
      if(finale&&front>plate){
        const [min,max]=bounds(a,b,low,high,plate,front);
        p.solids.push({min,max});
      }
      if(wallDamage && front>plate)
        p.carve(...bounds(a,b,low,high,plate,front),q=>wallDamage(q[along]-U/2,q[1]-U/2));
    };
    strip(0,1.25,0,plate,medical?'med-mint':'wall-mid');
    strip(0,.42,0,plate,'wall-mid-gray-2');
    strip(0,.29,0,plate,'wall-mid-gray-4');
    p.auditMark?.('wainscot',`${side} skirting`);
    strip(0,7*U,0,plate+2*U,'wall-skirt');
    p.auditMark?.('wainscot',`${side} waist rail`);
    strip(1.22,1.31,plate,plate+2*U,medical?'marine-steel':'door-frame');
    if(medical && y<1.22){
      const [lo,hi]=bounds(a,b,Math.max(y,.30),Math.min(top,1.22),plate-U,plate);
      if(hi[1]>lo[1])p.model.shapes.push({kind:'pattern',min:lower(lo),max:upper(hi),materialAt(q){
        if(Math.round(q[1]/U)%10===0||Math.round(q[along]/U)%16===0)return 'med-white';
      }});
    }
    const automaticCount=Math.max(1,Math.round(2*half/4));
    const stations=ribStations??Array.from({length:automaticCount},(_,i)=>-half+(i+.5)*2*half/automaticCount);
    const ribCount=stations.length;
    for(const [index,r] of stations.entries()){
      if(r-.0625<a || r+.0625>b)continue;
      const ribTop=ribLimit?Math.min(top,ribLimit(r)):end?top:top-heavyKneeDepth;
      if(ribTop<=y)continue;
      p.auditMark?.('rib',`${side} rib at ${r}`);
      const placed=typeof profile==='function';
      const seed=placed?profile(r):wear;
      const selected=!safeRoom&&(placed?hash(seed)<.55:(side==='port'||side==='starboard'&&wear%3===1)&&index===(wear+(face>0?1:0))%ribCount);
      const chipY=placed?snap(.38+hash(seed+1)*(h-heavyKneeDepth-1.04)):.43+.31*((wear+index)%4);
      const chipHeight=placed?(7+Math.floor(hash(seed+2)*8))*U:.31;
      const fracture=placed&&selected&&hash(seed+3)<.44&&chipY>=y+6*U&&chipY+chipHeight+6*U<=ribTop;
      const drawRib=(bottom:number,ribTop:number,brokenBelow:boolean,brokenAbove:boolean)=>{
        if(snap(ribTop)<=snap(bottom))return;
        const left=r-2*U,right=r+2*U;
        if(finale){
          const [min,max]=bounds(left,right,bottom,ribTop,plate,rib);
          p.solids.push({min,max});
        }
        const weatherRows=6;
        if(brokenBelow||brokenAbove){
          const [lo,hi]=bounds(left,right,bottom,ribTop,plate,rib);
          const min=lower(lo), max=upper(hi);
          p.model.shapes.push({kind:'pattern',min,max,materialAt(q){
            const fromBottom=brokenBelow?(q[1]-min[1])/U:Infinity;
            const fromTop=brokenAbove?(max[1]-q[1])/U:Infinity;
            const row=Math.min(fromBottom,fromTop);
            const col=(q[along]-min[along])/U;
            const layer=(sign>0?q[axis]-min[axis]:max[axis]-q[axis])/U;
            if(layer<2 && col!==1 && col!==2)return;
            if(row<weatherRows){
              // The face flange breaks back first, leaving one side of the mounting web.
              const mirrored=(seed+index+(fromTop<fromBottom?1:0))%2!==0;
              const edge=mirrored?3-col:col;
              const inset=layer===2?[6,4,2,5][edge]:layer===1?(edge===1?2:4):(edge===1?0:2);
              if(row<inset)return;
              if(row<inset+2)return placed&&layer<2&&row===inset?'worn-steel':'oxidized-steel';
            }
            return layer===2?'wall-rib':'door-frame';
          }});
        }else{
          p.block(...bounds(r-U,r+U,bottom,ribTop,plate,rib),'door-frame',false);
          p.block(...bounds(left,right,bottom,ribTop,rib-U,rib),'wall-rib',false);
        }
        if(selected&&!fracture&&(placed||y===0)&&bottom+(brokenBelow?weatherRows*U:0)<=chipY&&
          ribTop-(brokenAbove?weatherRows*U:0)>chipY+chipHeight){
          if(placed)p.chip(...bounds(left,right,chipY,chipY+chipHeight,rib-U,rib),1,along,hash(seed+4)<.5);
          else p.chip(...bounds(left,right,chipY,chipY+chipHeight,rib-3*U,rib),1,axis,sign>0);
        }
      };
      let start=y, brokenBelow=false;
      if(wallDamage){
        const left=snap(r-2*U),right=snap(r+2*U);
        for(let row=snap(y);row<snap(ribTop);row+=U){
          for(let a=left;a<right;a+=U){
            if(!wallDamage(a,row))continue;
            drawRib(start,row,brokenBelow,true);
            start=row+U;
            brokenBelow=true;
            break;
          }
        }
      }
      if(fracture){
        drawRib(start,chipY,brokenBelow,true);
        drawRib(chipY+chipHeight,ribTop,true,false);
      }else drawRib(start,ribTop,brokenBelow,false);
      if(y===0){
        if(top>.19)p.block(...bounds(r+.15,r+.21,.09,.15,plate+2*U,plate+3*U),'worn-steel',false);
      }
    }
  };
  for(let i=1;i<stops.length;i++){
    const a=stops[i-1],b=stops[i];
    if(snap(b)<=snap(a))continue;
    const hole=holes.find(d=>Math.abs((a+b)/2-d.mid)<d.width/2);
    if(hole){skin(a,b,0,hole.sill);skin(a,b,snap(hole.top),h);}
    else skin(a,b,0,h);
  }
  for(const d of doors.filter(d=>!d.raw&&(end||d.open))){
    p.auditMark?.('frame',`${side} door frame at ${d.mid}`);
    if(finale&&d.frameStyle!==undefined){
      if(d.open&&d.frameStyle>=0)fittedFrame(p,d.frameStyle,d.width,d.sill,d.top,
        (a,b,y,t,back,front)=>bounds(a+d.mid,b+d.mid,y,t,back,front));
      continue;
    }
    const a=snap(d.mid-d.width/2),b=snap(d.mid+d.width/2),top=snap(d.top);
    // Both faces of a shared transverse doorway use the same station identity.
    const station=wear+({bow:0,stern:1,port:2,starboard:3}[side])+Math.abs(Math.round(d.mid/U));
    const style=d.frameStyle??[2,0,3,1][station%4];
    for(const [left,right] of [[a-.16,a],[b,b+.16]]){
      p.cbox(...bounds(left,right,0,top+.14,0,.25),U,'door-frame');
      const leftJamb=right===a;
      if(d.frameStyle!==undefined){
        // Cut towards the jamb from the opening, across the full frame depth.
        if(style===1&&leftJamb || style>=2&&!leftJamb){
          const y=style===1?.47:style===2?1.41:top-.30;
          p.chip(...bounds(leftJamb?a-4*U:b,leftJamb?a:b+4*U,y,y+.25,0,.25),1,along,leftJamb);
        }
      }else if(style===1 && leftJamb)
        p.chip(...bounds(left,right,.39,.72,.125,.25),1,axis,sign>0);
      if(d.frameStyle===undefined && style===2 && !leftJamb)
        p.chip(...bounds(left,right,1.41,1.63,.125,.25),1,axis,sign>0);
      if(d.frameStyle===undefined && style===3 && !leftJamb)
        p.chip(...bounds(left,right,top-.20,top+.09,.125,.25),1,axis,sign>0);
      for(const y of [.29,top-.27])p.cbox(...bounds(left-.03,right+.03,y,y+.10,.21,.28),U/2,'marine-brass');
      const root=at((left+right)/2,0,.235);
      p.barnacles(root[0],0,root[2]);
    }
    p.cbox(...bounds(a-.15,b+.15,top,top+.16,0,.25),U,'door-frame');
    if(d.frameStyle!==undefined && style>=2){
      const x=style===2?a+.24:b-.56;
      p.chip(...bounds(x,x+.24,top,top+4*U,0,.25),along,1,false);
    }else if(style===2)p.chip(...bounds(a+.24,a+.46,top,top+.16,.125,.25),along,axis,sign>0);
    else if(style===3)p.chip(...bounds(b-.24,b+.09,top,top+.16,.125,.25),along,axis,sign>0);
    p.block(...bounds(a,b,0,d.sill,0,.20),'worn-steel',false);
    if(!d.open){
      p.cbox(...bounds(a,b,d.sill,top,.085,.17),U,'door-leaf');
      p.ring(axis,at(d.mid,1.16,.19),.16,U,'marine-brass');
    }
  }
}

// Complete wall for room assembly. The structural primitive is also used by
// heavy hulls, which must cut their breach before applying the surface finish.
export function finishedPrecisionWall(...args:Parameters<typeof precisionWall>){
  precisionWall(...args);
  const [p,side,face,half,,doors]=args;
  p.precisionPatina(side,face,half,doors);
}
