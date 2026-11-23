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

function beam(p:RoomParts,x:number,h:number,hz:number) {
  p.block([x-U,h-5*U,-hz+U],[x+U,h,hz-U],'door-frame',false);
  p.block([x-3*U,h-6*U,-hz+U],[x+3*U,h-4*U,hz-U],'wall-rib',false);
  for(const sign of [-1,1]) {
    const edge=sign*(hz-2*U), tip=edge-sign*.41;
    p.model.shapes.push(custom([x-2*U,h-.43,Math.min(edge,tip)],[x+U,h-U,Math.max(edge,tip)],
      ([,y,z])=>y>=h-.44+Math.floor(Math.abs(z-edge)/(2*U))*(2*U)*.78,'door-frame'));
  }
  const segments=Math.ceil((2*hz)*.125/(10*U));
  for(let i=0;i<segments;i++){
    const start=snap(-hz+(i+.54)*2*hz/segments);
    const length=snap(2*hz*.125/segments);
    p.chip([x-3*U,h-6*U,start],[x+U,h-4*U,start+length],2,0,false);
  }
}

type Bounds={min:V3;max:V3};
const overlaps=(a:Bounds,b:Bounds)=>a.min.every((n,i)=>n<b.max[i]&&a.max[i]>b.min[i]);

export function precisionCeiling(p:RoomParts,hx:number,hz:number,h:number,
  drawLamp:(p:RoomParts,x:number,h:number,z:number)=>void) {
  p.block([-hx,h,-hz],[hx,h+4*U,hz],'door-frame');
  const occupied:Bounds[]=[];
  const reserve=(min:V3,max:V3)=>{
    const bounds={min:lower(min),max:lower(max)};
    occupied.push(bounds);
    p.solids.push(bounds);
  };
  const count=Math.max(1,Math.round(2*hx/4));
  for(let i=0;i<count;i++){
    const x=snap(-hx+(i+.5)*2*hx/count);
    beam(p,x,h,hz);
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
  const left=-hx+.1875,right=-left, narrow=hz<2;
  fit('cable tray',[left,-.125,-.188],[right,0,.188],
    [[0,h-.219,-hz*.37],[0,h-.47,-hz*.4]],(_,y,z)=>{
      for(const dz of [-.15625,.15625])p.block([left,y-.125,z+dz-U],[right,y,z+dz+U],'galvanized-pipe',false);
      for(let x=left;x<right-.09;x+=narrow?1.36:1.84)p.block([x,y-.125,z-.15625],[x+.0625,y-.09375,z+.15625],'marine-steel',false);
      p.block([left,y-.09375,z-U],[right,y-.03125,z+U],'copper-pipe',false);
    });
  fit('double pipe',[left,-.125,-.125],[right,0.125,.344],[[0,h-.344,hz*.33],[0,h-.594,hz*.37]],(_,y,z)=>{
    for(const [i,paint] of ['galvanized-pipe','copper-pipe'].entries()){
      const pipeZ=z+i*.25,r=i?.0625:.085;
      p.drum(0,[0,y,pipeZ],r,right,paint);
      for(let x=-hx+.75;x<hx-.25;x+=3){
        p.drum(0,[x,y,pipeZ],r+.025,.045,'marine-steel');
        p.drum(0,[x+.12,y,pipeZ],r+.008,.05,'safety-yellow');
      }
    }
  });
  fit('ventilation duct',[left,-.25,-.15625],[right,0,.15625],
    [[0,h-.219,-hz*.72],[0,h-.469,-hz*.72],[0,h-.469,hz*.72]],(_,y,z)=>{
      p.block([left,y-.15625,z-.125],[right,y,z+.125],'galvanized-pipe',false);
      for(let x=-hx+.82;x<hx-.35;x+=3){
        p.block([x-.27,y-.19,z-.13],[x+.27,y-.15625,z+.13],'wall-skirt',false);
        for(let n=-3;n<=3;n++)p.block([x+n*.07,y-.21875,z-.10],[x+n*.07+U,y-.1875,z+.10],'worn-steel',false);
      }
    });
  const lampSites:V3[]=[.75,-.75,1.5,-1.5,0].map(x=>[x,h,0]);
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
export function precisionWall(p:RoomParts,side:Side,face:number,half:number,h:number,doors:Opening[],mess:boolean) {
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
    const step=2*half/Math.max(1,Math.round(2*half/4));
    for(let r=-half+step*.5;r<b;r+=step){
      if(r-.0625<a || r+.0625>b)continue;
      p.block(...bounds(r-U,r+U,y,top,plate,rib),'door-frame',false);
      p.block(...bounds(r-.0625,r+.0625,y,top,rib-U,rib),'wall-rib',false);
      if(y===0){
        const chipY=.52+.51*((Math.round((r+half)/step))%3);
        if(top>chipY+.34)p.chip(...bounds(r-.0625,r+.0625,chipY,chipY+.34,rib-3*U,rib),1,axis,sign>0);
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
    for(const [left,right] of [[a-.16,a],[b,b+.16]]){
      p.cbox(...bounds(left,right,0,top+.14,0,.25),U,'door-frame');
      p.chip(...bounds(left,right,.46,.75,.125,.25),1,axis,sign>0);
      for(const y of [.29,top-.27])p.cbox(...bounds(left-.03,right+.03,y,y+.10,.21,.28),U/2,'marine-brass');
      const root=at((left+right)/2,0,.235);
      p.barnacles(root[0],0,root[2]);
    }
    p.cbox(...bounds(a-.15,b+.15,top,top+.16,0,.25),U,'door-frame');
    p.chip(...bounds(a+.33,a+.55,top,top+.16,.125,.25),along,axis,sign>0);
    p.block(...bounds(a,b,0,d.sill,0,.20),'worn-steel',false);
    if(!d.open){
      p.cbox(...bounds(a,b,d.sill,top,.085,.17),U,'door-leaf');
      p.ring(axis,at(d.mid,1.16,.19),.16,U,'marine-brass');
    }
  }
}
