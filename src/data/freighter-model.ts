import { CARGO_DECK_BREAKS, RoomParts } from './room-models.ts';
import { BREACH_HOLD_X, SHAFTS, SHIP_SHELLS, SOCKET_SIZES, type Deck } from './room-modules.ts';
import type { PlacedRoom } from '../logic/ship-assembler.ts';
import { type V3 } from './voxel-shapes.ts';

export type HullGroup = 'bow'|'mid'|'stern'|'topsides';
export type HullPiece = { key:string; group:HullGroup; parts:RoomParts; pos:V3 };
const dark='wall-skirt', steel='door-frame', blue='wall-mid';
const unit=1/32;
const quantize=(v:number)=>Math.round(v/unit)*unit;
const impactEdge=CARGO_DECK_BREAKS.filter(([,,front])=>front===-6);
// qEbU8 hull offsets in 1/32 m voxels, at quarter-metre stations from the two stems.
const b1BowOffsets=[35,48,68,83,95,106,116,125,133,141,148,154,161,166,172,177,182,187,192,196,201,205,209,213,
  216,220,223,226,230,233,235,238,241,244,246,249,251,253,255,257,259,261,263,265,267,268,270,271,273,274,275,277,
  278,279,280,281,282,283,283,284,285,285,286,286,287,287,287,288];
const b1SternOffsets=[35,71,100,122,139,155,168,180,190,200,209,217,225,232,238,244,249,254,259,263,267,270,274,
  276,279,281,283,284,286,287,287,288];
export function breadth(x:number,length:number,beam:number) {
  if(length===SHIP_SHELLS.B1.halfX && beam===SHIP_SHELLS.B1.halfZ){
    const offsets=x<0?b1BowOffsets:b1SternOffsets;
    const at=Math.min(offsets.length-1,Math.max(0,(length-Math.abs(x))*4));
    const lo=Math.floor(at), fraction=at-lo;
    return Math.round(offsets[lo]*(1-fraction)+offsets[Math.ceil(at)]*fraction)*unit;
  }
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
  const skin=new Map<number,RoomParts['solids'][number]>();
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
        // Carry the torn cargo deck through the joint and the outer shell.
        // A full-depth break leaves seawater all the way to the room's jagged edge.
        let cursor=x0;
        for(const [start,end,,,drop] of impactEdge){
          const from=Math.max(x0,breachX+start-x),to=Math.min(x1,breachX+end-x);
          if(from>=to)continue;
          if(cursor<from)p.block([cursor,-thickness,a],[from,sill,-width],'oxidized-steel');
          if(drop<11)p.block([from,-thickness,a],[to,-drop*unit,-width],'oxidized-steel');
          cursor=to;
        }
        if(cursor<x1)p.block([cursor,-thickness,a],[x1,sill,-width],'oxidized-steel');
        p.block([x0,head,a],[x1,top-floor,b],blue);
        continue;
      }
      const h=top-floor+surface;
      const previous=skin.get(sign);
      const merge=previous&&previous.max[0]===x0&&previous.min[2]===a&&previous.max[2]===b&&previous.max[1]===h;
      p.block([x0,-thickness,a],[x1,h,b],deck==='B2'?'oxidized-steel':blue,!merge);
      if(merge)previous.max=[x1,h,b];
      else skin.set(sign,p.solids[p.solids.length-1]);
      p.block([x0,h-.16,a],[x1,h,b],deck==='L0'?'safety-yellow':steel,false);
      if(i===0 && step===.5) p.block([x0,0,a-.03125],[x0+.125,h,b+.03125],dark);
      if(left+step<halfX) {
        const next=breadth(mid+step,halfX,halfZ);
        if(Math.abs(next-width)>.16)
          p.block([Math.max(x0,x1-.125),-thickness,Math.min(sign*next,outer)],[x1,h,Math.max(sign*next,outer)],blue);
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
  const roof=(r:PlacedRoom)=>r.pos[1]+(r.module.startsWith('RM-L')?8:4);
  for(const [deck,{minX,maxX,halfX,halfZ,floor}] of Object.entries(SHIP_SHELLS)){
    const occupied=rooms.filter(r=>r.pos[1]<=floor && roof(r)>=floor);
    const upper=deck==='L+1'||deck==='L+2';
    let previous='',start=0;
    let active:{pos:V3;size:V3}[]=[];
    for(let x=minX;x<maxX;x+=.25){
      const width=upper?halfZ:breadth(x+.125,halfX,halfZ)+.03125;
      const y=floor+(deck==='L0'&&x< -45?2:0);
      const cuts=occupied.filter(r=>Math.abs(r.pos[0]-x-.125)<r.size[0]/2)
        .map(r=>[r.pos[2]-r.size[2]/2,r.pos[2]+r.size[2]/2,roof(r)===y?.125:0]);
      if(deck==='B2'&&Math.abs(x+.125-BREACH_HOLD_X[0])<4.5)cuts.push([-width,-halfZ,0]);
      const vent=SHAFTS.V5;
      if(floor>=SHIP_SHELLS.L0.floor&&Math.abs(x+.125-vent.x)<vent.footprint[0]/2)
        cuts.push([vent.z-vent.footprint[1]/2,vent.z+vent.footprint[1]/2,0]);
      // The room below ends 0.125 m beneath FFL. Its roof supports a thin
      // continuous top sheet, except where another room or an actual shaft owns it.
      const edges=[...new Set([-width,width,...cuts.flatMap(([a,b])=>[a,b]).filter(z=>Math.abs(z)<width)])].sort((a,b)=>a-b);
      const spans:number[][]=[];
      for(let j=1;j<edges.length;j++){
        const lo=edges[j-1],hi=edges[j];
        const thick=Math.min(deck==='B2'?.5:.25,...cuts.filter(([a,b])=>a<hi&&b>lo).map(c=>c[2]));
        if(!thick)continue;
        const last=spans.at(-1);
        if(last&&last[1]===lo&&last[2]===thick)last[1]=hi;
        else spans.push([lo,hi,thick]);
      }
      const key=JSON.stringify([y,spans]);
      if(previous!==key){start=x;active=[];previous=key;}
      spans.forEach(([lo,hi,thick],i)=>{
        const pos:V3=[(start+x+.25)/2,y-thick/2,(lo+hi)/2],size:V3=[x+.25-start,thick,hi-lo];
        if(active[i])Object.assign(active[i],{pos,size});
        else {active[i]={pos,size};plates.push(active[i]);}
      });
    }
  }
  plates.push({pos:[0,SHIP_SHELLS.B2.floor-.75,0],size:[200,.5,140]});
  return plates;
}

function deckhouse(level:number,center:number,hx:number) {
  const p=new RoomParts(`house-${level}`), hz=level===0?8:6;
  const h=4,glass='marine-glass';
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

  } else if(level===1) {
    p.block([-hx,0,-hz],[-hx+.22,h,hz],'wall-top');
    for(let z=-hz+.4;z<hz-1;z+=1.65)
      p.block([-hx-.09,1.16,z],[-hx,2.51,z+1.36],glass);
  } else {
    // The bridge's smashed front windows keep the central span swimmable.
    p.block([-hx,0,-hz],[-hx+.20,.75,hz],'wall-mid');
    p.block([-hx,3.5,-hz],[-hx+.20,h,hz],'wall-top');
    for(const z of [-4.5,-1.5,1.5,4.5])
      p.block([-hx,.75,z],[-hx+.20,3.5,z+.125],steel);
  }
  p.block([hx-.19,0,-hz],[hx,h,hz],'wall-top');
  // The next deck owns the intermediate ceiling, including its stair/exhaust cuts.
  if(level===1)
    p.block([SHIP_SHELLS['L+2'].maxX-center,h,-hz],[hx,h+.25,hz],'deck-plate-b');
  if(level===2){
    const vent=SHAFTS.V5, dx=vent.x-center, rx=vent.footprint[0]/2,rz=vent.footprint[1]/2;
    for(const [x0,x1,z0,z1] of [[-hx,dx-rx,-hz,hz],[dx+rx,hx,-hz,hz],
      [dx-rx,dx+rx,-hz,-rz],[dx-rx,dx+rx,rz,hz]])
      p.block([x0,h,z0],[x1,h+.25,z1],'deck-plate-b');
  }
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
  for(const [i,deck] of (['L0','L+1','L+2'] as const).entries()) {
    const shell=SHIP_SHELLS[deck];
    const minX=deck==='L0'?20:shell.minX, maxX=deck==='L0'?50:shell.maxX, center=(minX+maxX)/2;
    place(`house-${i}`,'topsides',deckhouse(i,center,(maxX-minX)/2),[center,shell.floor,0]);
  }
  const funnel=new RoomParts('funnel');
  const vent=SHAFTS.V5, rx=vent.footprint[0]/2,rz=vent.footprint[1]/2;
  for(const [y,top,lip,color] of [[0,3,.25,'paint-red'],[3,4,.375,dark]] as const){
    for(const [x0,x1,z0,z1] of [[-rx-lip,-rx,-rz-lip,rz+lip],[rx,rx+lip,-rz-lip,rz+lip],
      [-rx,rx,-rz-lip,-rz],[-rx,rx,rz,rz+lip]])
      funnel.block([x0,y,z0],[x1,top,z1],color);
  }
  place('funnel','topsides',funnel,[vent.x,SHIP_SHELLS['L+2'].floor+4.25,vent.z]);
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
