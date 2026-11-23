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
  spike(a:V3,b:V3,ra:number,rb:number,paint:string,solid=false) {
    this.model.shapes.push(spike(center(a),center(b),ra,rb,paint));
    if(!solid)return;
    const mid:V3=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
    const midRadius=(ra+rb)/2;
    for(const [start,end,radius] of [[a,mid,Math.max(ra,midRadius)],[mid,b,Math.max(rb,midRadius)]] as const){
      this.solids.push({
        min:[snap(Math.min(start[0],end[0])-radius),snap(Math.min(start[1],end[1])),snap(Math.min(start[2],end[2])-radius)],
        max:[snap(Math.max(start[0],end[0])+radius),snap(Math.max(start[1],end[1])),snap(Math.max(start[2],end[2])+radius)],
      });
    }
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

function beam(p:RoomParts,x:number,h:number,hz:number,wear:number,wallDepth=U,scarOffset=0) {
  p.block([x-U,h-5*U,-hz+wallDepth],[x+U,h,hz-wallDepth],'door-frame',false);
  p.block([x-3*U,h-6*U,-hz+wallDepth],[x+3*U,h-4*U,hz-wallDepth],'wall-rib',false);
  for(const sign of [-1,1]) {
    const edge=sign*(hz-(wallDepth===U?2*U:wallDepth)), tip=edge-sign*.41;
    const base=wallDepth===U?h-.43:h-heavyKneeDepth;
    const minZ=Math.min(edge,tip),maxZ=Math.max(edge,tip)-(wallDepth===U?0:U);
    p.model.shapes.push(custom([x-2*U,base,minZ],[x+U,h-U,maxZ],
      ([,y,z])=>y>=base-(wallDepth===U?.01:0)+Math.floor(Math.abs(z-edge)/(2*U))*(2*U)*.78,'door-frame'));
  }
  const scars=[[],[-.42],[.64],[-.69,.21]][wear%4];
  for(const [i,position] of scars.entries()){
    const start=snap(hz*position+scarOffset), left=(wear+i)%2===0;
    p.chip([x+(left?-3:0)*U,h-6*U,start],[x+(left?0:3)*U,h-4*U,start+(6+wear%5)*U],2,0,!left);
  }
}

const heavyKneeDepth=14*U;
const heavyBeams=[-6,-2.25,2.25,6];
type Bounds={min:V3;max:V3};
const overlaps=(a:Bounds,b:Bounds)=>a.min.every((n,i)=>n<b.max[i]&&a.max[i]>b.min[i]);

function ceilingServices(p:RoomParts,hx:number,hz:number,h:number,beams:number[]){
  const mess=p.model.id==='RM-M01';
  // The single datum clears the beam flange and the tapered end of its knee.
  const y=h-8*U,z=-hz+15*U;
  const end=hx-(mess?.75:6*U);
  p.drum(0,[0,y,z],1.5*U,end,'copper-pipe');
  for(const sign of [-1,1]){
    if(mess){
      const x=sign*(end+2*U),wall=-hz+(hz<=3?U:4*U);
      p.cbox([x-3*U,y-3*U,wall],[x+3*U,y+3*U,z+2*U],U,'worn-steel');
    }else{
      const x=sign*(hx-4*U);
      p.block([Math.min(x,x-sign*2*U),y-3*U,z-3*U],
        [Math.max(x,x-sign*2*U),y+3*U,z+3*U],'worn-steel',false);
    }
  }

  const grilleZ=hz-.625;
  for(const planned of p.model.id==='RM-L01'?[-7,-4,4,7]:mess?[-hx*.34,hx*.34]:[0]){
    const x=snap([planned,planned+.65,planned-.65].find(n=>beams.every(b=>Math.abs(b-n)>.34))!);
    p.block([x-.25,h,grilleZ-4*U],[x+.25,h+4*U,grilleZ+4*U],'wall-skirt',false);
    p.carve([x-.25+U,h,grilleZ-3*U],[x+.25-U,h+3*U,grilleZ+3*U]);
    for(let n=-3;n<=3;n++)
      p.block([x+n*2*U,h+U,grilleZ-3*U],[x+n*2*U+U,h+2*U,grilleZ+3*U],'worn-steel',false);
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
  ceilingServices(p,hx,hz,h,beams);
  const lampSites:V3[]=[.8,-.8,1.5,-1.5,0].map(x=>[x,h,0]);
  fit('dead ceiling light',[-.625,-.344,-.125],[.625,0,.125],lampSites,(x,y,z)=>drawLamp(p,x,y,z));
}

type Pit=readonly [number,number,number,number];
const corridorPits:Pit[]=[[.96,.49,.76,.46],[-1.09,-.53,.58,.49]];
const messPits:Pit[]=[[-2.58,1.72,1,.81],[2.42,.93,.98,.88],[-1.05,-1.76,1,.82],[1.28,2.32,1,.81]];
const freightPits:Pit[]=[[-4.8,-.25,1.4,.83],[.22,2.65,.85,1.45],[4.32,4.18,1.37,.87],[-3.64,-4.32,1.46,.93]];
const enginePits:Pit[]=[[-5.94,.77,.92,1.43],[.24,-4.13,1.5,.97],[2.73,3.89,1.34,.85],[6.34,3.38,.82,.95]];
export function precisionDeck(p:RoomParts,hx:number,hz:number,corridor:boolean,pits:readonly Pit[]=corridor?corridorPits:messPits) {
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
  for(const [x,zBase,w,d] of pits){
    const z=zBase+(corridor?Math.sign(zBase)*(hz-1.21875):0);
    p.model.shapes.push({kind:'pattern',min:[x-w/2,-4*U,z-d/2],max:[x+w/2,-U,z+d/2],
      materialAt([a,y,b]){
        const margin=4*U+.65;
        if(a<-hx+margin || a+U>hx-margin || b<-hz+margin || b+U>hz-margin)return;
        if(p.model.id==='RM-L03' && ((a+U>4.75 && a<5.85) ||
          (a+U>-5 && a<3.15 && b+U>-2.35 && b<2.35)))return;
        const u=(a-x)/(w/2),v=(b-z)/(d/2);
        const bank=Math.hypot(u+.13*Math.sin(v*3+x),v-.19*u)+.10*Math.sin(4*u+3*v+x)+.06*Math.cos(7*v-3*u);
        if(bank>1)return;
        const depth=bank>.73?1:bank>.43?2:3;
        if(y>=-depth*U)return null;
        if(y===-(depth+1)*U)return bank<.46?'grime':bank<.73?'oxidized-steel':'worn-steel';
      }});
  }
}

export function heavyDeck(p:RoomParts,hx:number,hz:number) {
  precisionDeck(p,hx,hz,false,p.model.id==='RM-L01'?freightPits:enginePits);
}

export function heavyCeiling(p:RoomParts,hx:number,hz:number,h:number,shaft:boolean) {
  const bays=shaft?[[-hx,-hz,-2,hz],[2,-hz,hx,hz],[-2,-hz,2,-2],[-2,2,2,hz]]:[[-hx,-hz,hx,hz]];
  for(const [x,z,a,b] of bays)p.block([x,h,z],[a,8,b],'door-frame');
  for(const [i,x] of heavyBeams.entries())beam(p,x,h,hz,i+1,4*U,(i-1.5)*.375);
  ceilingServices(p,hx,hz,h,heavyBeams);
  const y=h-8*U,z=-hz+15*U;
  for(const x of [-6.75,-4.05,-1.35,1.35,4.05,6.75]){
    for(const side of [-1,1]){
      const leg=z+side*2*U;
      p.block([x-U,y-2*U,leg-U/2],[x+U,h,leg+U/2],'worn-steel',false);
    }
    p.block([x-U,y-3*U,z-2*U],[x+U,y-1.5*U,z+2*U],'wall-skirt',false);
    p.block([x-2*U,h-U,z-3*U],[x+2*U,h,z+3*U],'worn-steel',false);
  }
  for(const s of [-1,1]){
    if(shaft)for(const axis of [0,2]){
      const pt=(n:number,y:number,d:number):V3=>axis===0?[s*d,y,n]:[n,y,s*d];
      for(const y of [h+.09,7.25,7.875]){
        p.bar(pt(-2,y,2),pt(2,y,2),.09,'worn-steel');
        for(let n=-1.75;n<2;n+=.5)p.drum(axis as 0|2,pt(n,y,1.92),.047,U,'marine-steel');
      }
    }
  }
}

export function heavyWall(p:RoomParts,side:Side,face:number,half:number,doors:Opening[],damagedAt:(along:number,y:number)=>boolean){
  const end=side==='bow'||side==='stern',dir=-Math.sign(face);
  const h=p.model.id==='RM-L01'?6:6.5;
  precisionWall(p,side,face,half,8,doors,false,1,damagedAt,r=>{
    if(p.model.id==='RM-L01'&&side==='port'&&Math.abs(r+2.28)<=.65)return 0;
    return !end&&heavyBeams.some(x=>Math.abs(r-x)<5*U)?h-heavyKneeDepth:h;
  });
  const pt=(a:number,y:number,d:number):V3=>end?[face+dir*d,y,a]:[a,y,face+dir*d];
  const clear=(a:number,y:number)=>!doors.some(o=>Math.abs(a-o.mid)<o.width/2+.4&&y>=o.sill-.25&&y<=o.top+.2);
  for(const a of [-half+.8,half-.8]){
    const foot=pt(a,0,.29);
    p.barnacles(foot[0],0,foot[2]);
    for(const n of [-.15,.04,.22])p.spike(pt(a+n,0,.29),pt(a+n+.11,.45+Math.abs(n),.34),.065,U,'kelp-olive',true);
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

type Opening={mid:number;width:number;sill:number;top:number;open:boolean;frameStyle?:number};
export function precisionWall(p:RoomParts,side:Side,face:number,half:number,h:number,doors:Opening[],mess:boolean,wear=0,
  damagedAt?:(along:number,y:number)=>boolean,ribLimit?:(along:number)=>number) {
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
      const low=Math.max(bottom,y), high=Math.min(upper,top);
      if(high<=low)return;
      p.block(...bounds(a,b,low,high,back,front),paint,false);
      if(damagedAt && front>plate)
        p.carve(...bounds(a,b,low,high,plate,front),q=>damagedAt(q[along]-U/2,q[1]-U/2));
    };
    strip(0,1.25,0,plate,'wall-mid');
    strip(0,.42,0,plate,'wall-mid-gray-2');
    strip(0,.29,0,plate,'wall-mid-gray-4');
    strip(0,7*U,0,plate+2*U,'wall-skirt');
    strip(1.22,1.31,plate,plate+2*U,'door-frame');
    const ribCount=Math.max(1,Math.round(2*half/4)),step=2*half/ribCount;
    for(let r=-half+step*.5;r<b;r+=step){
      if(r-.0625<a || r+.0625>b)continue;
      const ribTop=ribLimit?Math.min(top,ribLimit(r)):top;
      if(ribTop<=y)continue;
      const index=Math.round((r+half)/step-.5);
      const selected=side==='port' || (side==='starboard' && wear%3===1);
      const chipY=.43+.31*((wear+index)%4);
      const drawRib=(bottom:number,ribTop:number,brokenBelow:boolean,brokenAbove:boolean)=>{
        if(snap(ribTop)<=snap(bottom))return;
        const left=r-2*U,right=r+2*U;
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
              const mirrored=(wear+index+(fromTop<fromBottom?1:0))%2!==0;
              const edge=mirrored?3-col:col;
              const inset=layer===2?[6,4,2,5][edge]:layer===1?(edge===1?2:4):(edge===1?0:2);
              if(row<inset)return;
              if(row<inset+2)return 'oxidized-steel';
            }
            return layer===2?'wall-rib':'door-frame';
          }});
        }else{
          p.block(...bounds(r-U,r+U,bottom,ribTop,plate,rib),'door-frame',false);
          p.block(...bounds(left,right,bottom,ribTop,rib-U,rib),'wall-rib',false);
        }
        if(y===0 && selected && index===(wear+(face>0?1:0))%ribCount &&
          bottom+(brokenBelow?weatherRows*U:0)<=chipY && ribTop-(brokenAbove?weatherRows*U:0)>chipY+.31)
          p.chip(...bounds(left,right,chipY,chipY+.31,rib-3*U,rib),1,axis,sign>0);
      };
      let start=y, brokenBelow=false;
      if(damagedAt){
        const left=snap(r-2*U),right=snap(r+2*U);
        for(let row=snap(y);row<snap(ribTop);row+=U){
          for(let a=left;a<right;a+=U){
            if(!damagedAt(a,row))continue;
            drawRib(start,row,brokenBelow,true);
            start=row+U;
            brokenBelow=true;
            break;
          }
        }
      }
      drawRib(start,ribTop,brokenBelow,false);
      if(y===0){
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
