import { ladderWell, RoomParts } from './room-models.ts';
import { BREACH_HOLD_X, SHAFTS, SHIP_SHELLS, SOCKET_SIZES, type Deck } from './room-modules.ts';
import type { PlacedRoom } from '../logic/ship-assembler.ts';
import { type V3 } from './voxel-shapes.ts';

export type HullGroup = 'bow'|'mid'|'stern'|'topsides';
export type HullPiece = { key:string; group:HullGroup; parts:RoomParts; pos:V3 };
const dark='wall-skirt', steel='door-frame', blue='wall-mid';
const unit=1/32;
const quantize=(v:number)=>Math.round(v/unit)*unit;
export function breadth(x:number,length:number,beam:number) {
  const run=x<0?Math.min(20,length*.34):8;
  const t=Math.max(0,(Math.abs(x)-length+run)/run);
  const curved=quantize(beam*Math.sqrt(Math.max(.015,1-t*t)));
  return length===SHIP_SHELLS.B2.halfX && x>=SHAFTS.V5.x ? Math.max(6.25,curved) : curved;
}

function hullStrip(deck:Deck,x:number,breachX:number):RoomParts {
  const {floor,halfX,halfZ}=SHIP_SHELLS[deck];
  const p=new RoomParts(`${deck}-${x}`);
  const top=deck==='B2'?SHIP_SHELLS.B1.floor-.25:deck==='B1'?SHIP_SHELLS.L0.floor-.25:floor+1;
  const thickness=deck==='B2'?.5:.25;
  const step=(x < -halfX+20 || x+4>halfX-8)?unit:.5;
  for(let i=0;i<4/step;i++) {
    const left=x+i*step, mid=left+step/2, width=breadth(mid,halfX,halfZ);
    const raised=deck==='L0' && mid< -36;
    const surface=raised?2:0;
    const x0=i*step,x1=x0+step;
    for(const sign of [-1,1]) {
      const outer=sign*(width+.21875),inner=sign*(width+.03125);
      const a=Math.min(inner,outer),b=Math.max(inner,outer);
      if(deck==='L0'&&sign<0&&mid>=-24&&mid< -16) continue;
      if(deck==='B2'&&sign<0&&mid>=breachX-4.5&&mid<breachX+4.5){
        // Follow the eight stepped bays of the finished cargo wall, including both torn sill ends.
        const bay=Math.floor(mid-breachX+4);
        const edgeRib=bay<0||bay>7;
        const head=edgeRib?1.875:[2.25,2.75,3,3.1875,3,3.125,2.875,2.375][bay]+(bay===1?.5:.28125);
        const sill=edgeRib?.50:bay===0||bay===7?.125:0;
        p.block([x0,-thickness,a],[x1,sill,b],'oxidized-steel');
        p.block([x0,head,a],[x1,top-floor,b],blue);
        continue;
      }
      const h=top-floor+surface;
      p.block([x0,-thickness,a],[x1,h,b],deck==='B2'?'oxidized-steel':blue,step===.5);
      if(step===unit && i%8===0){
        const w=breadth(left+.125,halfX,halfZ);
        p.solids.push({min:[x0,-thickness,sign<0?-w-.21875:w+.03125],max:[x0+.25,h,sign<0?-w-.03125:w+.21875]});
      }
      p.block([x0,h-.16,a],[x1,h,b],deck==='L0'?'safety-yellow':steel,false);
      if(i===0 && step===.5) p.block([x0,0,a-.03125],[x0+.125,h,b+.03125],dark);
      if(left+step<halfX) {
        const next=breadth(mid+step,halfX,halfZ);
        if(Math.abs(next-width)>.16)
          p.block([Math.max(x0,x1-.125),-thickness,Math.min(sign*next,outer)],[x1,h,Math.max(sign*next,outer)],blue,false);
      }
    }
    if(left===-halfX||left+step===halfX) {
      const end=left===-halfX?x0:deck==='B2'?x1:x1-.1875;
      p.block([end,-thickness,-width],[end+.1875,raised?2:top-floor,width],blue);
    }
  }
  return p;
}

export function deckPlates(rooms:readonly PlacedRoom[]) {
  const plates:{pos:V3;size:V3}[]=[];
  for(const [deck,{halfX,halfZ,floor}] of Object.entries(SHIP_SHELLS)){
    const occupied=rooms.filter(r=>r.pos[1]<=floor && r.pos[1]+(r.module.startsWith('RM-L')?8:4)>=floor);
    let previous='',start=0;
    let active:{pos:V3;size:V3}[]=[];
    for(let x=-halfX;x<halfX;x+=.25){
      const width=breadth(x+.125,halfX,halfZ)+.03125;
      const extent=(r:PlacedRoom,axis:0|2)=>r.module==='CON-01'&&axis===(r.turns%2?0:2)?1.625:r.size[axis]/2;
      const cuts=occupied.filter(r=>Math.abs(r.pos[0]-x-.125)<extent(r,0))
        .map(r=>[r.pos[2]-extent(r,2),r.pos[2]+extent(r,2)]).sort((a,b)=>a[0]-b[0]);
      if(deck==='L0'&&Math.abs(x+.125-SHAFTS.V5.x)<2){
        cuts.push([-2,2]);cuts.sort((a,b)=>a[0]-b[0]);
      }
      const spans:number[][]=[];
      let edge=-width;
      for(const [lo,hi] of cuts){
        if(Math.min(width,lo)>edge)spans.push([edge,Math.min(width,lo)]);
        edge=Math.max(edge,hi);
      }
      if(edge<width)spans.push([edge,width]);
      const y=floor+(deck==='L0'&&x< -45?2:0), thick=deck==='B2'?.5:.25;
      const key=JSON.stringify([y,spans]);
      if(previous!==key){start=x;active=[];previous=key;}
      spans.forEach(([lo,hi],i)=>{
        const pos:V3=[(start+x+.25)/2,y-thick/2,(lo+hi)/2],size:V3=[x+.25-start,thick,hi-lo];
        if(active[i])Object.assign(active[i],{pos,size});
        else {active[i]={pos,size};plates.push(active[i]);}
      });
    }
  }
  plates.push({pos:[0,SHIP_SHELLS.B2.floor-.75,0],size:[200,.5,140]});
  return plates;
}

function deckhouse(level:number,center:number) {
  const p=new RoomParts(`house-${level}`), hx=[15,11,10][level],hz=[8,7.6,8][level];
  const h=[4,2.25,3.25][level],glass='marine-glass';
  for(const side of [-1,1]){
    const z=side<0?-hz:hz-.18;
    p.block([-hx,0,z],[hx,1.08,z+.18],'wall-mid');
    p.block([-hx,1.08,z],[hx,h,z+.18],'wall-top');
    for(let x=-hx+.7;x<hx-1;x+=2.15)
      p.block([x,1.25,z-.04],[x+1.4,2.13,z+.22],glass);
  }
  if(level===0) {
    for(const s of [-1,1]) {
      const a=s<0?-hz:3,b=s<0?-3:hz;
      p.block([-hx,0,a],[-hx+.20,h,b],'wall-top');

    }

  } else {
    p.block([-hx,0,-hz],[-hx+.22,h,hz],'wall-top');
    for(let z=-hz+.4;z<hz-1;z+=1.65)
      p.block([-hx-.09,1.16,z],[-hx,2.51,z+1.36],glass);
  }
  p.block([hx-.19,0,-hz],[hx,h,hz],'wall-top');
  // Skylight over V5. Bars leave the exhaust well open.
  for(const s of [-1,1]){
    const a=s<0?-hz:2,b=s<0?-2:hz;
    p.block([-hx,h,a],[hx,h+.16,b],'deck-plate-b');
    const exhaust=SHAFTS.V5.x-center;
    const left=s<0?-hx:exhaust+2,right=s<0?exhaust-2:hx;
    p.block([left,h,-2],[right,h+.16,2],'deck-plate-b');
  }
  if(level===2) for(let z=-2;z<2;z+=.30)
    p.block([SHAFTS.V5.x-center-2,h,z],[SHAFTS.V5.x-center+2,h+.13,z+.09],steel);
  return p;
}

function container(mode:number) {
  const p=new RoomParts(`stack-${mode}`);
  for(const [x,y,z,paint] of [[-3,0,-2.45,'cargo-blue'],[-3,0,.08,'wall-mid'],
    [mode===2?-2.5:-3,2.60,mode===1?.08:-2.45,mode===2?'paint-red':'safety-yellow']] as const){
    p.block([x,y,z],[x+6,y+.13,z+2.38],dark);
    p.block([x,y+2.46,z],[x+6,y+2.60,z+2.38],paint);
    p.block([x,y,z],[x+.13,y+2.57,z+2.38],paint);
    p.block([x+5.87,y,z],[x+6,y+2.57,z+(mode===0?.74:2.38)],paint);
    for(const side of [z,z+2.25]){
      const ranges=mode===1&&side===z?[[0,1.95],[3.58,6]]:[[0,6]];
      for(const [a,b] of ranges) {
        p.block([x+a,y,side],[x+b,y+2.55,side+.13],paint);
        for(let n=a+.16;n<b-.1;n+=.375) p.block([x+n,y+.10,side-.035],[x+n+.09,y+2.46,side+.16],paint,false);
      }
    }
  }
  return p;
}

function crane() {
  const p=new RoomParts('derrick');
  p.block([-4,0,-3],[4,.25,3],'deck-plate-b');
  for(const s of [-1,1]){
    const z=s<0?-3:2.8;
    p.block([-4,.25,z],[4,2.36,z+.2],steel);
    const x=s<0?-4:3.8;
    p.block([x,.25,-3],[x+.20,2.36,-1],blue);
    p.block([x,.25,1],[x+.20,2.36,3],blue);
  }
  p.block([-4,2.35,-3],[4,2.60,3],steel);
  p.drum(1,[0,3.1,0],1.02,.5,'safety-yellow');
  for(const z of [-.46,.46]){
    p.bar([0,3.25,z],[1.1,6.35,z],.18,'safety-yellow',true);
    p.bar([1.1,6.35,z],[4.6,4.65,z],.14,'safety-yellow',true);
    p.bar([1.1,5.53,z],[4.6,4.65,z],.11,steel,true);
  }
  return p;
}

function sub() {
  const p=new RoomParts('submarine');
  for(let i=0;i<24;i++) {
    const x=-4.5+i*.375,r=Math.sqrt(1-((x+.1875)/4.5)**2);
    p.drum(0,[x+.1875,0,0],1.15*r,.1875,i<4?'marine-glass':'safety-yellow');
    p.solids.push({min:[x,-.8*r,-.86*r],max:[x+.375,.8*r,.86*r]});
  }
  p.block([-.88,.82,-.62],[.91,1.66,.62],steel);
  p.drum(1,[0,1.67,0],.57,.10,'door-frame');
  for(const z of [-1.02,1.02]) {
    p.bar([-2.8,-1.32,z],[2.83,-1.32,z],.095,steel,true);
    for(const x of [-1.8,1.8]) p.bar([x,-.51,z*.72],[x,-1.32,z],.08,steel,true);
  }
  return p;
}

export function hullPieces(breachX:number=BREACH_HOLD_X[0]):HullPiece[] {
  const out:HullPiece[]=[];
  const place=(key:string,group:HullGroup,parts:RoomParts,pos:V3)=>out.push({key,group,parts,pos});
  for(const deck of ['L0','B1','B2'] as const) {
    const {halfX,floor}=SHIP_SHELLS[deck];
    for(let x=-halfX;x<halfX;x+=4) place(`${deck.toLowerCase()}-${x<0?'n':'p'}${Math.abs(x)}${deck!=='L0'&&BREACH_HOLD_X.some(cx=>x<cx+4.5&&x+4>cx-4.5)?`-breach${breachX<0?'w':'e'}`:''}`,
      x< -20?'bow':x<20?'mid':'stern',hullStrip(deck,x,breachX),[x,floor,0]);
  }
  for(let i=0;i<3;i++) {
    const center=[35,36,34][i];
    place(`house-${i}`,'topsides',deckhouse(i,center),[center,[-28,-24,-21.75][i],0]);
  }
  const funnel=new RoomParts('funnel');
  funnel.block([-1.6,0,-1.36],[1.6,3.15,1.36],'paint-red');
  funnel.block([-1.68,3.15,-1.44],[1.68,4,1.44],dark);
  funnel.block([-1.21,3.94,-1.04],[1.21,4.03,1.04],'deck-seam');
  place('funnel','topsides',funnel,[42,-18.35,0]);
  for(const height of [3.5,4]){
    const ladder=new RoomParts('shaft');ladderWell(ladder,height);
    place(`shaft-${height}`,'topsides',ladder,[0,0,0]);
  }
  // Close the space around the bore from the lower ceiling to the next shaft floor.
  for(const [key,bottom,top] of [['well-collar',3.375,3.875],['hold-collar',6.125,7.375]] as const){
    const collar=new RoomParts(key), r=1.09375;
    for(const [x,z,a,b] of [[-2,-2,-r,2],[r,-2,2,2],[-r,-2,r,-r],[-r,r,r,2]])
      collar.block([x,bottom,z],[a,top,b],'wall-rib');
    place(key,'topsides',collar,[0,0,0]);
  }
  for(const [key,width,height] of [['a',1.6,2.2],['b',...SOCKET_SIZES.B]] as const){
    const door=new RoomParts('door');
    door.block([-.0625,0,-width/2],[.0625,height,width/2],'door-leaf');
    for(const s of [-1,1]) {
      door.drum(0,[s*.10,1.1,0],.16,.035,'marine-brass');
      door.bar([s*.12,1.1,-.18],[s*.12,1.1,.18],.035,'marine-brass');
    }
    place(`door-${key}`,'topsides',door,[0,0,0]);
  }
  for(let n=0;n<3;n++) place(`stack-${n}`,'topsides',container(n),[[-30,-13,9][n],-28,-5.95]);
  place('derrick','topsides',crane(),[-21,-28,-5.65]);
  place('derrick','topsides',crane(),[1.5,-28,4.9]);
  place('submarine','topsides',sub(),[-26,-15,-42]);
  return out;
}
