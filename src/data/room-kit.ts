import { VOXEL_UNIT, box, cbox, custom, lathe, rbox, relief, spike, torus, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';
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
  abstract drum(axis:Axis,center:V3,radius:number,half:number,paint:string):void;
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
  lathe(base:V3,height:number,rMax:number,radius:(localY:number)=>number,paint:string) {
    const shape=lathe(0,height,rMax,radius,paint) as Extract<Shape,{kind:'custom'}>;
    const at=center(base);
    this.model.shapes.push(custom(add(shape.min,at),add(shape.max,at),
      q=>shape.inside([q[0]-at[0],q[1]-at[1],q[2]-at[2]]),paint));
  }
  spike(a:V3,b:V3,ra:number,rb:number,paint:string) {
    this.model.shapes.push(spike(center(a),center(b),ra,rb,paint));
  }
  relief(lo:V3,hi:V3,plane:[Axis,Axis],pattern:(u:number,v:number)=>boolean,paint:string) {
    this.model.shapes.push(relief(lower(lo),upper(hi),plane,pattern,paint));
  }
  ring(axis:Axis,at:V3,r:number,tube:number,paint:string) {
    this.model.shapes.push(torus(axis,center(at),r,tube,paint));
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

function beam(p:RoomParts,x:number,h:number,hz:number,wear:number) {
  p.block([x-U,h-5*U,-hz+U],[x+U,h,hz-U],'door-frame',false);
  p.block([x-3*U,h-6*U,-hz+U],[x+3*U,h-4*U,hz-U],'wall-rib',false);
  for(const sign of [-1,1]) {
    const edge=sign*(hz-2*U), tip=edge-sign*.41;
    p.model.shapes.push(custom([x-2*U,h-.43,Math.min(edge,tip)],[x+U,h-U,Math.max(edge,tip)],
      ([,y,z])=>y>=h-.44+Math.floor(Math.abs(z-edge)/(2*U))*(2*U)*.78,'door-frame'));
  }
  const scars=[[],[-.42],[.64],[-.69,.21]][wear%4];
  for(const [i,position] of scars.entries()){
    const start=snap(hz*position), left=(wear+i)%2===0;
    p.chip([x+(left?-3:0)*U,h-6*U,start],[x+(left?0:3)*U,h-4*U,start+(6+wear%5)*U],2,0,!left);
  }
}

type Bounds={min:V3;max:V3};
const overlaps=(a:Bounds,b:Bounds)=>a.min.every((n,i)=>n<b.max[i]&&a.max[i]>b.min[i]);

type ServiceKind='duct'|'tray'|'water'|'copper';
const feeds:Record<ServiceKind,{z:number;wall:number;turn:number;width:number;halfHeight:number}>={
  duct:{z:-.96875,wall:.40625,turn:.375,width:.109375,halfHeight:.09375},
  tray:{z:-.53125,wall:.8125,turn:1.0625,width:.09375,halfHeight:.0625},
  water:{z:1,wall:.40625,turn:.375,width:.0625,halfHeight:.0625},
  copper:{z:.625,wall:.75,turn:1.0625,width:.046875,halfHeight:.046875},
};
const feedY=2.6875;

function serviceRoute(kind:ServiceKind,hx:number,hz:number,h:number,beams:number[]):V3[] {
  const {z,wall,turn,halfHeight,width}=feeds[kind], lane=snap(Math.sign(z)*(hz-wall));
  const bend=hx-turn;
  const points:V3[]=[[-hx,feedY,z],[-bend,feedY,z],[-bend,feedY,lane]];
  // The offset stays inside the end bay. Only the short span beneath each
  // transverse flange or knee drops, then the service returns to the wall datum.
  const clearance=hz-Math.abs(lane)-width<.49?.469:.219;
  const under=snap(Math.min(feedY,h-clearance-halfHeight-U));
  if(under<feedY)for(const x of beams){
    points.push([x-.28125,feedY,lane],[x-.28125,under,lane],
      [x+.28125,under,lane],[x+.28125,feedY,lane]);
  }
  points.push([bend,feedY,lane],[bend,feedY,z],[hx,feedY,z]);
  return points.filter((q,i)=>i===0||points[i-1].some((v,k)=>v!==q[k]));
}

function ceilingServices(p:RoomParts,hx:number,hz:number,h:number,beams:number[],occupied:Bounds[]){
  for(const kind of ['duct','tray','water','copper'] as const){
    const {z,width,halfHeight}=feeds[kind],points=serviceRoute(kind,hx,hz,h,beams);
    const ext:V3=[width,halfHeight,width],parts:Bounds[]=[];
    const addPart=(min:V3,max:V3)=>{
      const b={min:lower(min),max:lower(max)};
      const other=occupied.find(other=>overlaps(other,b));
      if(other)throw new Error(`Overlapping ${kind} service in ${p.model.id}: ${JSON.stringify([b,other])}`);
      parts.push(b);
    };
    for(let j=1;j<points.length;j++){
      const start=points[j-1],end=points[j],axis=(start[0]!==end[0]?0:start[1]!==end[1]?1:2);
      const middle:V3=[(start[0]+end[0])/2,(start[1]+end[1])/2,(start[2]+end[2])/2];
      const lo=coord([0,1,2],i=>Math.max(i===0?-hx:-Infinity,Math.min(start[i],end[i])-(i===axis?0:ext[i])));
      const hi=coord([0,1,2],i=>Math.min(i===0?hx:Infinity,Math.max(start[i],end[i])+(i===axis?0:ext[i])));
      addPart(lo,hi);
      if(kind==='water'||kind==='copper'){
        p.drum(axis,middle,width,Math.abs(start[axis]-end[axis])/2,kind==='water'?'galvanized-pipe':'copper-pipe');
        if(j<points.length-1)p.drum(1,end,width+U/4,width,'worn-steel');
      }else{
        p.block(lo,hi,kind==='duct'?'galvanized-pipe':'door-frame',false);
        if(j<points.length-1)p.block(add(end,coord(ext,n=>-n)),add(end,ext),'worn-steel',false);
        if(kind==='tray'&&axis!==1){
          const a=axis===0?2:0;
          const lowerSlot=[...lo] as [number,number,number],upperSlot=[...hi] as [number,number,number];
          lowerSlot[a]+=U;upperSlot[a]-=U;lowerSlot[1]+=U;
          p.carve(lowerSlot,upperSlot);
          lowerSlot[a]=middle[a]-U/2;upperSlot[a]=middle[a]+U/2;upperSlot[1]=lowerSlot[1]+U;
          p.block(lowerSlot,upperSlot,'copper-pipe',false);
          for(let pos=lo[axis]+.65;pos<hi[axis]-.09;pos+=1.4){
            const a0=[...lo] as [number,number,number],a1=[...hi] as [number,number,number];
            a0[axis]=pos;a1[axis]=pos+U;a0[1]=hi[1]-U;
            p.block(a0,a1,'marine-steel',false);
          }
        }
      }
    }
    for(const sign of [-1,1]){
      const x=sign*(hx-.28125);
      const lo:V3=[sign<0?-hx:hx-.25,feedY-halfHeight-U,z-width-U];
      const hi:V3=[sign<0?-hx+.25:hx,feedY+halfHeight+U,z+width+U];
      addPart(lo,hi);
      if(kind==='copper'||kind==='water'){
        p.drum(0,[x,feedY,z],width+U,U,'marine-brass');
        p.drum(0,[sign*(hx-.25),feedY,z],width+U/4,U,'safety-yellow');
      }else p.cbox(lo,hi,U,kind==='tray'?'machine-olive':'door-frame');
    }
    const lane=points[2][2];
    for(const planned of hx>3?[-hx*.28,hx*.28]:[0]){
      const x=[planned,planned+.55,planned-.55].find(n=>beams.every(b=>Math.abs(b-n)>.38))!;
      const hangerZ=lane+Math.sign(lane)*(width-U/2);
      const foot=feedY+halfHeight-U;
      addPart([x-U,foot,hangerZ-U],[x+U,h,hangerZ+U]);
      p.block([x-U,foot,hangerZ-U],[x+U,h,hangerZ+U],'door-frame',false);
      p.block([x-2*U,h-U,hangerZ-2*U],[x+2*U,h,hangerZ+2*U],'worn-steel',false);
    }
    if(kind==='duct'){
      const positions=hz<2?[0]:[-hx*.34,hx*.34];
      for(const planned of positions){
        const x=[planned,planned+.65,planned-.65].find(n=>beams.every(b=>Math.abs(b-n)>.64))!;
        const y=feedY-halfHeight;
        const lo:V3=[x-.25,y-2*U,lane-.14],hi:V3=[x+.25,y+U,lane+.14];
        addPart(lo,hi);p.block(lo,hi,'wall-skirt',false);
        for(let n=-3;n<=3;n++)p.block([x+n*.0625,y-3*U,lane-.11],[x+n*.0625+U,y-2*U,lane+.11],'worn-steel',false);
      }
    }
    occupied.push(...parts);
    p.solids.push(...parts);
  }
}

export function precisionCeiling(p:RoomParts,hx:number,hz:number,h:number,
  drawLamp:(p:RoomParts,x:number,h:number,z:number)=>void,wear=0) {
  p.block([-hx,h,-hz],[hx,h+4*U,hz],'door-frame');
  const occupied:Bounds[]=[];
  const reserve=(min:V3,max:V3)=>{
    const bounds={min:lower(min),max:lower(max)};
    occupied.push(bounds);
    p.solids.push(bounds);
  };
  const count=Math.max(1,Math.round(2*hx/4)),beams:number[]=[];
  for(let i=0;i<count;i++){
    const x=snap(-hx+(i+.5)*2*hx/count);
    beams.push(x);
    beam(p,x,h,hz,wear*3+i);
    reserve([x-3*U,h-6*U,-hz+U],[x+3*U,h,hz-U]);
    for(const s of [-1,1]){
      const edge=s*(hz-2*U), tip=edge-s*.41;
      reserve([x-2*U,h-.44,Math.min(edge,tip)],[x+2*U,h,Math.max(edge,tip)]);
    }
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
  ceilingServices(p,hx,hz,h,beams,occupied);
  const lampSites:V3[]=[.8,-.8,1.5,-1.5,0].map(x=>[x,h,0]);
  fit('dead ceiling light',[-.625,-.344,-.125],[.625,0,.125],lampSites,(x,y,z)=>drawLamp(p,x,y,z));
}

type Pit=readonly [number,number,number,number];
const corridorPits:Pit[]=[[.96,.49,.76,.46],[-1.09,-.53,.58,.49]];
const messPits:Pit[]=[[-2.58,1.72,1,.81],[2.42,.93,.98,.88],[-1.05,-1.76,1,.82],[1.28,2.32,1,.81]];
export function precisionDeck(p:RoomParts,hx:number,hz:number,corridor:boolean) {
  p.block([-hx,-4*U,-hz],[hx,0,hz],'deck-seam',false);
  p.solids.push({min:[-hx,-4*U,-hz],max:[hx,0,hz]});
  p.model.shapes.push({kind:'pattern',min:[-hx,-U,-hz],max:[hx-U,-U,hz-U],materialAt([x,,z]){
    const row=Math.round((z+hz)/U), tileZ=Math.floor(row/26);
    const col=Math.round((x+hx)/U)+(tileZ%2)*14, tileX=Math.floor(col/28);
    const u=col%28,v=row%26;
    if(!u || !v)return null;
    if((tileX+tileZ*4)%9===1 && u>2 && v>2 && u<25 && v<23 && v%7===2 && (u+v)%9<3)return 'deck-tread';
    return (tileX+tileZ)%2?'deck-plate-a':'deck-plate-b';
  }});
  for(const s of [-1,1]){
    const z0=s<0?-hz+4*U:hz-11*U,z1=z0+7*U;
    p.carve([-hx+4*U,-2*U,z0],[hx-4*U,0,z1]);
    for(let x=-hx+4*U;x<hx-4*U;x+=(corridor?5:7)*U)
      p.block([x,-2*U,z0],[x+2*U,-U,z1],'worn-steel',false);
  }
  for(const [x,zBase,w,d] of corridor?corridorPits:messPits){
    const z=zBase+(corridor?Math.sign(zBase)*(hz-1.21875):0);
    p.model.shapes.push({kind:'pattern',min:[x-w/2,-4*U,z-d/2],max:[x+w/2,-U,z+d/2],
      materialAt([a,y,b]){
        const u=(a-x)/(w/2),v=(b-z)/(d/2);
        const bank=Math.hypot(u+.13*Math.sin(v*3+x),v-.19*u)+.10*Math.sin(4*u+3*v+x)+.06*Math.cos(7*v-3*u);
        if(bank>1)return;
        const depth=bank>.73?1:bank>.43?2:3;
        if(y>=-depth*U)return null;
        if(y===-(depth+1)*U)return bank<.46?'grime':bank<.73?'oxidized-steel':'worn-steel';
      }});
  }
}

type Opening={mid:number;width:number;sill:number;top:number;open:boolean};
export function precisionWall(p:RoomParts,side:Side,face:number,half:number,h:number,doors:Opening[],mess:boolean,wear=0) {
  const end=side==='bow'||side==='stern',sign=face>0?-1:1,axis=end?0:2, along=end?2:0;
  const at=(a:number,y:number,depth:number):V3=>end?[face+sign*depth,y,a]:[a,y,face+sign*depth];
  const bounds=(a:number,b:number,y:number,top:number,back:number,front:number):[V3,V3]=>[
    at(a,y,sign>0?back:front),at(b,top,sign>0?front:back)];
  const holes=doors.filter(d=>d.open);
  const stops=[-half,...holes.flatMap(d=>[snap(d.mid-d.width/2),snap(d.mid+d.width/2)]),half].sort((a,b)=>a-b);
  const skin=(a:number,b:number,y:number,top:number)=>{
    if(top<=y)return;
    // The mess side skins sit behind their stiffeners so both central aisles retain 2 m.
    const plate=mess&&!end&&Math.abs(face)<=3?U:4*U, rib=plate+3*U;
    p.block(...bounds(a,b,y,top,0,plate),'wall-top',false);
    p.solids.push({min:bounds(a,b,y,top,0,rib)[0],max:bounds(a,b,y,top,0,rib)[1]});
    const strip=(bottom:number,upper:number,back:number,front:number,paint:string)=>{
      if(Math.min(upper,top)>Math.max(bottom,y))p.block(...bounds(a,b,Math.max(bottom,y),Math.min(upper,top),back,front),paint,false);
    };
    strip(0,1.25,0,plate,'wall-mid');
    strip(0,.42,0,plate,'wall-mid-gray-2');
    strip(0,.29,0,plate,'wall-mid-gray-4');
    strip(0,7*U,0,plate+2*U,'wall-skirt');
    strip(1.22,1.31,plate,plate+2*U,'door-frame');
    const ribCount=Math.max(1,Math.round(2*half/4)),step=2*half/ribCount;
    for(let r=-half+step*.5;r<b;r+=step){
      if(r-.0625<a || r+.0625>b)continue;
      p.block(...bounds(r-U,r+U,y,top,plate,rib),'door-frame',false);
      p.block(...bounds(r-.0625,r+.0625,y,top,rib-U,rib),'wall-rib',false);
      if(y===0){
        const index=Math.round((r+half)/step-.5);
        const selected=side==='port' || (side==='starboard' && wear%3===1);
        if(selected && index===(wear+(face>0?1:0))%ribCount){
          const chipY=.43+.31*((wear+index)%4);
          if(top>chipY+.31)p.chip(...bounds(r-.0625,r+.0625,chipY,chipY+.31,rib-3*U,rib),1,axis,sign>0);
        }
        if(top>.19)p.block(...bounds(r+.15,r+.21,.09,.15,plate+2*U,plate+3*U),'worn-steel',false);
      }
    }
  };
  for(let i=1;i<stops.length;i++){
    const a=stops[i-1],b=stops[i],hole=holes.find(d=>Math.abs((a+b)/2-d.mid)<d.width/2);
    if(hole){skin(a,b,0,hole.sill);skin(a,b,snap(hole.top),h);}
    else skin(a,b,0,h);
  }
  for(const d of doors.filter(d=>end||d.open)){
    const a=snap(d.mid-d.width/2),b=snap(d.mid+d.width/2),top=snap(d.top);
    // Both faces of a shared transverse doorway use the same station identity.
    const station=wear+({bow:0,stern:1,port:2,starboard:3}[side])+Math.abs(Math.round(d.mid/U));
    const style=[2,0,3,1][station%4];
    for(const [left,right] of [[a-.16,a],[b,b+.16]]){
      p.cbox(...bounds(left,right,0,top+.14,0,.25),U,'door-frame');
      const leftJamb=right===a;
      if(style===1 && leftJamb)
        p.chip(...bounds(left,right,.39,.72,.125,.25),1,axis,sign>0);
      if(style===2 && !leftJamb)
        p.chip(...bounds(left,right,1.41,1.63,.125,.25),1,axis,sign>0);
      if(style===3 && !leftJamb)
        p.chip(...bounds(left,right,top-.20,top+.09,.125,.25),1,axis,sign>0);
      for(const y of [.29,top-.27])p.cbox(...bounds(left-.03,right+.03,y,y+.10,.21,.28),U/2,'marine-brass');
      const root=at((left+right)/2,0,.235);
      p.barnacles(root[0],0,root[2]);
    }
    p.cbox(...bounds(a-.15,b+.15,top,top+.16,0,.25),U,'door-frame');
    if(style===2)p.chip(...bounds(a+.24,a+.46,top,top+.16,.125,.25),along,axis,sign>0);
    if(style===3)p.chip(...bounds(b-.24,b+.09,top,top+.16,.125,.25),along,axis,sign>0);
    p.block(...bounds(a,b,0,d.sill,0,.20),'worn-steel',false);
    if(!d.open){
      p.cbox(...bounds(a,b,d.sill,top,.085,.17),U,'door-leaf');
      p.ring(axis,at(d.mid,1.16,.19),.16,U,'marine-brass');
    }
  }
}
