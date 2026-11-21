import { RoomParts } from './room-models.ts';
import { SHAFTS, SHIP_SHELLS, type Deck } from './room-modules.ts';
import { type V3 } from './voxel-shapes.ts';

export type HullGroup = 'bow'|'mid'|'stern'|'topsides';
export type HullPiece = { key:string; group:HullGroup; parts:RoomParts; pos:V3 };
const dark='wall-skirt', steel='door-frame', blue='wall-mid';
const unit=1/32;
const quantize=(v:number)=>Math.round(v/unit)*unit;
function breadth(x:number,length:number,beam:number) {
  const run=x<0?Math.min(20,length*.34):8;
  const t=Math.max(0,(Math.abs(x)-length+run)/run);
  return quantize(beam*Math.sqrt(Math.max(.015,1-t*t)));
}

function hullStrip(deck:Deck,x:number):RoomParts {
  const {floor,halfX,halfZ}=SHIP_SHELLS[deck];
  const p=new RoomParts(`${deck}-${x}`);
  const top=deck==='B2'?SHIP_SHELLS.B1.floor:deck==='B1'?SHIP_SHELLS.L0.floor:floor+1;
  const thickness=deck==='B2'?.5:.25;
  for(let i=0;i<8;i++) {
    const left=x+i*.5, mid=left+.25, width=breadth(mid,halfX,halfZ);
    const raised=deck==='L0' && mid< -36;
    const surface=raised?2:0;
    const intervals:(readonly [number,number])[]=[];
    for(const [name,shaft] of Object.entries(SHAFTS)) {
      if(!(shaft.decks as readonly Deck[]).includes(deck)||Math.abs(mid-shaft.x)>=shaft.footprint[0]/2) continue;
      if(deck==='B2'||(deck==='L0'&&name==='V6')) continue;
      intervals.push([shaft.z-shaft.footprint[1]/2,shaft.z+shaft.footprint[1]/2]);
    }
    // B1 takes its floor from the upper catwalk anywhere the breach hold can be drawn.
    if(deck==='B1' && mid>=-18 && mid<10) intervals.push([-7,5]);
    const x0=i*.5,x1=x0+.5;
    const slab=(a:number,b:number)=>{
      if(b>a) p.block([x0,surface-thickness,a],[x1,surface,b],deck==='L0'?'deck-plate-a':'deck-plate-b');
    };
    let edge=-width;
    for(const [a,b] of intervals.sort((a,b)=>a[0]-b[0])) {slab(edge,Math.min(a,width));edge=Math.max(edge,b);}
    slab(edge,width);
    for(const sign of [-1,1]) {
      const outer=sign*width,inner=sign*(width-.1875);
      const a=Math.min(inner,outer),b=Math.max(inner,outer);
      if(deck==='L0'&&sign<0&&mid>=-24&&mid< -16) continue;
      if(deck==='B2'&&sign<0&&((mid>=-14&&mid< -6)||(mid>=-2&&mid<6))) continue;
      const h=top-floor+surface;
      p.block([x0,-thickness,a],[x1,h,b],deck==='B2'?'oxidized-steel':blue);
      p.block([x0,h-.16,a],[x1,h,b],deck==='L0'?'safety-yellow':steel,false);
      if(i===0) p.block([x0,0,a-.035],[x0+.125,h,b+.035],dark);
      if(i<7 || left+.5<halfX) {
        const next=breadth(mid+.5,halfX,halfZ);
        if(Math.abs(next-width)>.16)
          p.block([x1-.125,-thickness,Math.min(sign*next,outer)],[x1,h,Math.max(sign*next,outer)],blue);
      }
    }
    if(left===-halfX||left+.5===halfX || (raised&&left+.5===-36)) {
      const end=left===-halfX?x0:x1-.1875;
      p.block([end,-thickness,-width],[end+.1875,raised?2:top-floor,width],blue);
    }
    // Close the horizontal step between different deck footprints.
    if(deck!=='B2'){
      const lower=SHIP_SHELLS[deck==='L0'?'B1':'B2'];
      const inside=Math.abs(mid)>=lower.halfX?0:breadth(mid,lower.halfX,lower.halfZ);
      for(const side of [-1,1]){
        const a=side*inside,b=side*width;
        if(inside<width) p.block([x0,-thickness,Math.min(a,b)],[x1,-thickness+.0625,Math.max(a,b)],dark,false);
      }
    }
  }
  return p;
}

function deckhouse(level:number) {
  const p=new RoomParts(`house-${level}`), hx=[14,11,10][level],hz=[8,7.6,8][level];
  const h=[3.25,3,3.25][level],glass='marine-glass';
  for(const side of [-1,1]){
    const z=side<0?-hz:hz-.18;
    p.block([-hx,0,z],[hx,1.08,z+.18],'wall-mid');
    p.block([-hx,1.08,z],[hx,h,z+.18],'wall-top');
    for(let x=-hx+.7;x<hx-1;x+=2.15)
      p.block([x,1.25,z-.04],[x+1.4,2.13,z+.22],glass);
  }
  if(level===0) {
    for(const s of [-1,1]) {
      const a=s<0?-hz:1.3,b=s<0?-1.3:hz;
      p.block([-hx,0,a],[-hx+.20,h,b],'wall-top');
      p.block([-hx-.125,0,s<0?-1.55:1.30],[-hx+.24,2.7,s<0?-1.3:1.55],'safety-yellow');
    }
    p.block([-hx,2.67,-1.55],[-hx+.22,h,1.55],'safety-yellow');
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
    const left=s<0?-hx:3,right=s<0?-3:hx;
    p.block([left,h,-2],[right,h+.16,2],'deck-plate-b');
  }
  if(level===2) for(let z=-2;z<2;z+=.30)
    p.block([-3,h,z],[3,h+.13,z+.09],steel);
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

export function hullPieces():HullPiece[] {
  const out:HullPiece[]=[];
  const place=(key:string,group:HullGroup,parts:RoomParts,pos:V3)=>out.push({key,group,parts,pos});
  for(const deck of ['L0','B1','B2'] as const) {
    const {halfX,floor}=SHIP_SHELLS[deck];
    for(let x=-halfX;x<halfX;x+=4) place(`${deck.toLowerCase()}-${x<0?'n':'p'}${Math.abs(x)}`,
      x< -20?'bow':x<20?'mid':'stern',hullStrip(deck,x),[x,floor,0]);
  }
  for(let i=0;i<3;i++) place(`house-${i}`,'topsides',deckhouse(i),[i===2?34:36,[-28,-24.75,-21.75][i],0]);
  const funnel=new RoomParts('funnel');
  funnel.block([-1.6,0,-1.36],[1.6,3.15,1.36],'paint-red');
  funnel.block([-1.68,3.15,-1.44],[1.68,4,1.44],dark);
  funnel.block([-1.21,3.94,-1.04],[1.21,4.03,1.04],'deck-seam');
  place('funnel','topsides',funnel,[42,-18.35,0]);
  for(const x of [-10,2]){
    const patch=new RoomParts('breach-blank');
    patch.block([-4,-.5,0],[4,4,.1875],'oxidized-steel');
    place(`patch-${x<0?'n10':'p2'}`,'mid',patch,[x,-35.5,-7]);
  }
  for(let n=0;n<3;n++) place(`stack-${n}`,'topsides',container(n),[[-30,-13,9][n],-28,-5.95]);
  place('derrick','topsides',crane(),[-21,-28,-5.65]);
  place('derrick','topsides',crane(),[1.5,-28,4.9]);
  place('submarine','topsides',sub(),[-26,-15,-42]);
  return out;
}
