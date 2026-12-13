import { seabedPieces } from './seabed-model.ts';
import { upperHullPieces } from './l1-l2-assets.ts';
import { TUNING } from './config.ts';
import { CARGO_DECK_BREAKS, RoomParts, type RoomSolid } from './room-models.ts';
import { BREACH_HOLD_X, SHAFTS, SHIP_SHELLS, SOCKET_SIZES, SUB_DIVE } from './room-modules.ts';
import { quatMul, turnY, type Quat } from '../logic/placement.ts';
import { assembleShip, type PlacedRoom } from '../logic/ship-assembler.ts';
import { cbox, custom, cyl, rod, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

export type HullGroup = 'bow'|'mid'|'stern'|'topsides';
export type HullPiece = { key:string; group:HullGroup; parts:RoomParts; pos:V3 };
export const hullLegacySolids = new WeakMap<RoomParts,RoomParts['solids']>();
const swimmerDiameter = 2*TUNING.playerRadius;
type ShellSolid = RoomSolid & {quat:Quat};

function replaceHullSolids(p:RoomParts, solids:RoomSolid[]) {
  if(solids.length>=p.solids.length)return;
  hullLegacySolids.set(p,p.solids);
  p.solids=solids;
}

function envelope(solids:readonly RoomSolid[]):RoomSolid {
  const min:[number,number,number]=[Infinity,Infinity,Infinity],max:[number,number,number]=[-Infinity,-Infinity,-Infinity];
  for(const b of solids)for(let i=0;i<3;i++){
    min[i]=Math.min(min[i],b.min[i]);max[i]=Math.max(max[i],b.max[i]);
  }
  return {min,max};
}

// Preserve height and window edges. Only adjacent strips sharing a face height
// can merge, and a contour may drift at most half a swimmer's diameter.
function joinHullStrips(solids:readonly RoomSolid[], drift=swimmerDiameter/2) {
  const runs:{box:RoomSolid; zMin:number; zMax:number}[]=[];
  for(const b of [...solids].sort((a,b)=>a.min[0]-b.min[0])){
    const run=runs.find(r=>r.box.max[0]===b.min[0]&&r.box.min[1]===b.min[1]&&r.box.max[1]===b.max[1]
      &&r.box.min[2]<b.max[2]&&b.min[2]<r.box.max[2]
      &&Math.max(r.zMin,b.min[2])-Math.min(r.box.min[2],b.min[2])<=drift
      &&Math.max(r.box.max[2],b.max[2])-Math.min(r.zMax,b.max[2])<=drift);
    if(run){
      run.box=envelope([run.box,b]);
      run.zMin=Math.max(run.zMin,b.min[2]);run.zMax=Math.min(run.zMax,b.max[2]);
    }else runs.push({box:b,zMin:b.min[2],zMax:b.max[2]});
  }
  return runs.map(r=>r.box);
}

function shellPanel(solids:readonly RoomSolid[],side:number,level=false) {
  // Fit the outer face, so even at the stems the deep transverse returns do
  // not turn the whole bay into a solid volume.
  let w=0,x=0,y=0,z=0,xx=0,yy=0,xy=0,xz=0,yz=0;
  for(const b of solids){
    const a=(b.max[0]-b.min[0])*(b.max[1]-b.min[1]);
    const u=(b.min[0]+b.max[0])/2,v=(b.min[1]+b.max[1])/2,d=side<0?b.min[2]:b.max[2];
    w+=a;x+=a*u;y+=a*v;z+=a*d;xx+=a*u*u;yy+=a*v*v;xy+=a*u*v;xz+=a*u*d;yz+=a*v*d;
  }
  xx-=x*x/w; yy-=y*y/w; xy-=x*y/w; xz-=x*z/w; yz-=y*z/w;
  const det=xx*yy-xy*xy;
  const sx=level||det<=unit**2 ? (xx>0?xz/xx:0) : (xz*yy-yz*xy)/det;
  const sy=level||det<=unit**2 ? 0 : (yz*xx-xz*xy)/det;
  const yaw=Math.atan(-sx), roll=Math.atan(sy/Math.hypot(1,sx));
  const c=Math.cos(yaw),s=Math.sin(yaw),d=Math.cos(roll),t=Math.sin(roll);
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const b of solids)for(const x of [b.min[0],b.max[0]])for(const y of [b.min[1],b.max[1]]){
    // Keep the solid skin thickness, but do not copy the old stem fill.
    const outer=side<0?b.min[2]:b.max[2];
    const inner=level?(side<0?b.max[2]:b.min[2]):outer-side*Math.min(.5,b.max[2]-b.min[2]);
    for(const z of [outer,inner]){
      const u=c*x-s*z, v=s*x+c*z;
      const p=[u,d*y+t*v,-t*y+d*v];
      for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);}
    }
  }
  const [u,v,n]=lo.map((l,i)=>(l+hi[i])/2), depth=t*v+d*n;
  const center=[c*u+s*depth,d*v-t*n,-s*u+c*depth];
  const half=lo.map((l,i)=>(hi[i]-l)/2);
  const box:ShellSolid={min:[center[0]-half[0],center[1]-half[1],center[2]-half[2]],
    max:[center[0]+half[0],center[1]+half[1],center[2]+half[2]],
    quat:quatMul(turnY(yaw),[Math.sin(roll/2),0,0,Math.cos(roll/2)])};
  const extent=[Math.abs(c)*half[0]+Math.abs(s*t)*half[1]+Math.abs(s*d)*half[2],
    Math.abs(d)*half[1]+Math.abs(t)*half[2],
    Math.abs(s)*half[0]+Math.abs(c*t)*half[1]+Math.abs(c*d)*half[2]];
  const bounds:RoomSolid={min:[center[0]-extent[0],center[1]-extent[1],center[2]-extent[2]],
    max:[center[0]+extent[0],center[1]+extent[1],center[2]+extent[2]]};
  return {box,bounds};
}
const steel='door-frame';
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

// Each waterplane expands fore/aft as well as athwartships. Sampling the
// accepted deck offsets at homologous stations preserves the room envelope.
export function waterplane(x:number,y:number) {
  const lower=y< -32, a=SHIP_SHELLS[lower?'B2':'B1'], b=SHIP_SHELLS[lower?'B1':'L0'];
  const t=Math.min(1,Math.max(0,(y-(lower?-36.5:-32))/(lower?4.5:4)));
  const f=t+.27*t*(1-t), length=a.halfX+(b.halfX-a.halfX)*f;
  if(Math.abs(x)>length)return 0;
  const relative=x/length;
  return (1-f)*breadth(relative*a.halfX,a.halfX,a.halfZ)+f*breadth(relative*b.halfX,b.halfX,b.halfZ);
}

// The last station on either stem is a transverse closing plate.
const edgeStep=.125;
function deckEdge(x:number){
  const {halfX,halfZ}=SHIP_SHELLS.L0;
  if(Math.abs(x)>=halfX-edgeStep)return 0;
  return breadth(x,halfX,halfZ);
}

function shellBay(x:number,side:number,breachX:number|null,lower:boolean) {
  const p=new RoomParts('shell');
  const nearStem=x< -34||x>=34,step=nearStem?.125:.25,dy=nearStem?.125:.25;
  const base=lower?-36.5:-32,limit=lower?-32:-28.25;
  // Merge adjacent identical station boxes, including their physics.
  for(let y=base;y<limit;y+=dy){
    let last:{a:number;b:number;start:number;paint:string}|undefined;
    const flush=(end:number)=>{
      if(last)p.block([last.start,y-base,Math.min(side*last.a,side*last.b)],
        [end,y-base+dy,Math.max(side*last.a,side*last.b)],last.paint);
    };
    for(let i=0;i<=4;i+=step){
      const wx=x+i+step/2,hiY=Math.min(y+dy,limit);
      const forward=wx+Math.sign(wx)*step/2, aft=wx-Math.sign(wx)*step/2;
      const width=waterplane(aft,hiY),below=waterplane(forward,y);
      // Both ends of the plank share a section with the next station.
      // Taking the lower/outer envelopes also closes diagonals at the rake.
      const gap=breachX!==null&&side<0&&lower&&wx>=breachX-4.75&&wx<breachX+4.75;
      let a=quantize(Math.min(width,below)),b=quantize(width)+.21875;
      // Close the rake at the stems, including the advancing end of each course.
      const tip=waterplane(forward+Math.sign(wx)*unit,y+dy)===0;
      if(tip)a=0;
      const draft=Math.abs(Math.abs(wx)-49)<.5&&Math.round((y+36.5)*8)%6===0;
      const paint=draft||y>=-31&&y< -30.5?'hull-white':
        y< -31?'hull-red':(i<.09375||y===-29.75)?'hull-steel-alt':'hull-steel';
      if(i===4||gap||!width){flush(i);last=undefined;continue;}
      if(last&&last.a===a&&last.b===b&&last.paint===paint)continue;
      flush(i);last={a,b,start:i,paint};
    }
  }
  const shellEnd=p.solids.length;
  if(!lower){
    // A single upright section owns the deck joint, the bulwark and its cap.
    // Merge straight runs so neighbouring shell courses cannot show through the deck.
    const inBoardingGate=(wx:number)=>side<0&&wx>=-22&&wx< -18;
    for(let i=0;i<4;){
      const station=x+i+edgeStep/2,inside=deckEdge(station);
      const outsideAt=(wx:number)=>Math.max(deckEdge(wx),deckEdge(wx-Math.sign(wx)*edgeStep))+.375;
      const outside=outsideAt(station);
      const deckY=station< -45?-26:-28;
      const boarding=inBoardingGate(station);
      const cap=boarding?deckY:deckY+1.125;
      let end=i+edgeStep;
      while(end<4){
        const next=x+end+edgeStep/2;
        if(deckEdge(next)!==inside||outsideAt(next)!==outside||(next< -45)!==(station< -45)||
          inBoardingGate(next)!==boarding)break;
        end+=edgeStep;
      }
      const z0=Math.min(side*inside,side*outside),z1=Math.max(side*inside,side*outside);
      p.block([i,-28.25-base,z0],[end,cap-base,z1],'hull-steel');
      if(!boarding)p.block([i,cap-base-.15625,z0],[end,cap-base,z1],'hull-white',false);
      i=end;
    }
  }
  const bulwarkEnd=p.solids.length;
  const headers:RoomSolid[]=[],jambs:RoomSolid[]=[],sills:RoomSolid[]=[];
  // Match the torn sill and header of the inner cargo liner, bay by bay.
  if(breachX!==null&&lower&&side<0)for(let i=0;i<4;i+=.25){
    const dx=x+i+.125-breachX;
    if(Math.abs(dx)>=4.75)continue;
    const j=Math.floor(dx+4),edge=j<0||j>7;
    const head=edge?1.875:[2.25,2.75,3,3.1875,3,3.125,2.875,2.375][j]+(j===1?.5:.28125);
    const rim=-quantize(waterplane(x+i,-36+head))-.21875;
    const headerStart=p.solids.length;
    p.block([i,.5+head,rim],[i+.25,.5+head+.125,-7],'hull-steel-alt');
    for(let y=-36+head+.125;y< -32;y+=.25){
      const hi=Math.min(-32,y+.25),w=quantize(waterplane(x+i,hi));
      p.block([i,y-base,-w-.21875],[i+.25,hi-base,-quantize(waterplane(x+i,y))],'hull-red');
    }
    headers.push(envelope(p.solids.slice(headerStart)));
    // At each intact jamb a folded return closes the void between the liner
    // and the curved shell. The severed ribs project into the opening inboard of it.
    if(Math.abs(dx)===4.625){
      const left=dx<0?i:i+.25-3*unit;
      const jambStart=p.solids.length;
      // The rim above and the sill below already run through to the liner.
      for(let y=-36+.5;y< -36+head;){
        const hi=Math.min(y+.25,-36+head);
        const outer=quantize(waterplane(x+i,hi))+.21875;
        p.block([left,y-base,-outer],[left+3*unit,hi-base,-7],'hull-steel-alt');
        y=hi;
      }
      jambs.push(envelope(p.solids.slice(jambStart)));
    }
    const innerBottom=(a:number,b:number,surface:number)=>{
      const outer=quantize(waterplane(x+i,base+surface))+.21875;
      p.block([a,0,-outer],[b,surface,-7],'hull-red');
      sills.push(p.solids.at(-1)!);
      p.block([a,surface-unit,-outer+unit],[b,surface,-7],'deck-plate-b',false);
    };
    let cursor=i;
    const sill=edge?.5:j===0||j===7?.125:0;
    for(const [start,end,,,drop] of impactEdge){
      const from=Math.max(i,breachX+start-x),to=Math.min(i+.25,breachX+end-x);
      if(from>=to)continue;
      if(cursor<from)innerBottom(cursor,from,.5+sill);
      if(drop<11)innerBottom(from,to,.5-drop*unit);
      cursor=to;
    }
    if(cursor<i+.25)innerBottom(cursor,i+.25,.5+sill);
  }
  const skin=p.solids.slice(0,shellEnd), bulwark=p.solids.slice(shellEnd,bulwarkEnd);
  const breach=[...joinHullStrips(headers),...jambs,...joinHullStrips(sills)];
  hullLegacySolids.set(p,p.solids);
  p.solids=breach;
  return {p,skin,bulwark};
}

type ShellBay = ReturnType<typeof shellBay> & {x:number};
export const hullActivationBounds=new WeakMap<RoomParts,RoomSolid>();

function mergeShellRun(bays:ShellBay[],side:number,breachX:number|null,lower:boolean) {
  const nearBreach=(x:number)=>breachX!==null&&lower&&side<0&&x<breachX+4.75&&x+4>breachX-4.75;
  function emit(run:ShellBay[],solids:RoomSolid[],level:boolean) {
    if(!solids.length)return;
    const x=envelope(solids), mid=(x.min[0]+x.max[0])/2;
    const owner=run.reduce((a,b)=>Math.abs(b.x+2-mid)<Math.abs(a.x+2-mid)?b:a);
    const shift=(b:RoomSolid):RoomSolid=>({...b,min:[b.min[0]-owner.x,b.min[1],b.min[2]],
      max:[b.max[0]-owner.x,b.max[1],b.max[2]]});
    const {box,bounds}=shellPanel(solids,side,level);
    owner.p.solids.push(shift(box));
    const prior=hullActivationBounds.get(owner.p)??envelope(hullLegacySolids.get(owner.p)!);
    // The broad phase must follow the complete strip, including both ends
    // outside the mesh bay that owns this collider.
    hullActivationBounds.set(owner.p,envelope([prior,shift(bounds)]));
  }
  const worldX=(b:RoomSolid,x:number):RoomSolid=>({min:[b.min[0]+x,b.min[1],b.min[2]],max:[b.max[0]+x,b.max[1],b.max[2]]});
  // Put joins at bay boundaries. Use shorter angled panels near the flared
  // stems and run long strips down the sides, stopping at the breach bays.
  const limits=[-54,-46,-42,-34,-14,6,38,42,46,50,54,58];
  let run:ShellBay[]=[];
  for(const b of bays){
    // Fit the last port bow bay separately so the stem return clears the anchor bypass.
    const anchorBow=!lower&&side<0&&b.x===-50;
    if(anchorBow||limits.includes(b.x)||nearBreach(b.x)||run.some(a=>nearBreach(a.x))){
      emit(run,run.flatMap(a=>a.skin.map(s=>worldX(s,a.x))),!lower&&b.x<=-46&&!(side<0&&b.x===-46));
      run=[];
    }
    run.push(b);
  }
  emit(run,run.flatMap(a=>a.skin.map(s=>worldX(s,a.x))),false);
  if(lower)return;
  // The bulwark is vertical. Keep its top heights and the boarding notch.
  const rails=new Map<string,RoomSolid[]>();
  for(const b of bays)for(const solid of b.bulwark){
    const s=worldX(solid,b.x), end=s.max[0];
    const key=(limits.find(x=>end<=x)??58)+'/'+s.max[1];
    const list=rails.get(key)??[];
    list.push(s);rails.set(key,list);
  }
  for(const solids of rails.values()){
    // Equal-height runs on either side of the gate are separate.
    let strip:RoomSolid[]=[];
    for(const s of solids){
      if(strip.length&&strip[strip.length-1].max[0]<s.min[0]){emit(bays,strip,true);strip=[];}
      strip.push(s);
    }
    emit(bays,strip,true);
  }
}

function propulsion() {
  const p=new RoomParts('stern-gear');
  p.drum(0,[0,1.25,0],.25,2.25,'hull-steel',true);
  p.drum(0,[1.75,1.25,0],.375,.4375,'marine-brass',true);
  const bladeStart=p.solids.length-1;
  for(let blade=0;blade<5;blade++){
    const angle=blade*2*Math.PI/5;
    for(let k=0;k<6;k++){
      const r=.33+k*.19,t=angle+k*.080;
      const y=1.25+r*Math.cos(t),z=r*Math.sin(t),w=.14+.12*Math.sin(k*Math.PI/6);
      p.rbox([1.65+k*.04,y-w,z-w],[1.97+k*.04,y+w,z+w],.09,'marine-brass',true);
    }
  }
  const propeller=envelope(p.solids.slice(bladeStart));
  p.drum(1,[3.5,3.0,0],.1875,1.875,'hull-steel',true);
  const rudder=p.solids.length-1;
  for(let i=0;i<12;i++){
    const lo=3.1875+i*unit,hi=5.125-i*2*unit,y=i*.1875;
    p.block([lo,y,-.15625],[hi,y+.1875,.15625],'hull-steel');
    if(i>0&&i<11)p.block([lo+unit,y,-.15625],[hi-unit,y+.1875,.15625],'hull-rudder',false);
  }
  // Retain the exposed section of shaft and combine the rudder and stock.
  const shaft=p.solids[0];
  replaceHullSolids(p,[{min:[-1.25,shaft.min[1],shaft.min[2]],max:shaft.max},
    propeller,envelope(p.solids.slice(rudder))]);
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
    const step=deck==='L0'?edgeStep:.25;
    for(let x=minX;x<maxX;x+=step){
      const station=x+step/2;
      // Only the two bridge wings project to the ship's full beam.
      const width=deck==='L+2' && x>=20?6:upper?halfZ:deck==='L0'?deckEdge(station):breadth(station,halfX,halfZ)+.03125;
      const y=floor+(deck==='L0'&&x< -45?2:0);
      const cuts=occupied.filter(r=>roof(r)>=y && Math.abs(r.pos[0]-station)<r.size[0]/2)
        .map(r=>[r.pos[2]-r.size[2]/2,r.pos[2]+r.size[2]/2,roof(r)===y?.125:0]);
      if(deck==='B2'&&Math.abs(station-BREACH_HOLD_X[0])<4.75)cuts.push([-width,-halfZ,0]);
      if(deck==='L0' && ((x>=-29.5 && x<-14.5)||(x>=-13.5 && x<1.5)))
        cuts.push([-6.5,4.5,0]); // 2A coamings surround a real cargo opening.
      const vent=SHAFTS.V5;
      if(floor>=SHIP_SHELLS.L0.floor&&Math.abs(station-vent.x)<vent.footprint[0]/2)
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
        const pos:V3=[(start+x+step)/2,y-thick/2,(lo+hi)/2],size:V3=[x+step-start,thick,hi-lo];
        if(active[i])Object.assign(active[i],{pos,size});
        else {active[i]={pos,size};plates.push(active[i]);}
      });
    }
  }

  return plates;
}

const markingGrid=1/16;
function deckPaint(x:number,z:number,y:number) {
  const az=Math.abs(z), yellow='deck-line-yellow';
  let lane=Infinity, zebra=false;
  if(y<=-26){
    // Signed distance to the union keeps both edges continuous through a real
    // turn or junction. Every arm ends at a door, equipment landing or stair.
    const half=.625;
    const strip=(x0:number,x1:number,z0:number,z1:number)=>
      Math.max(x0-x,x-x1,z0-z,z-z1);
    const distance=Math.min(
      strip(-20-half,-20+half,-11,-8.875+half),                  // boarding
      strip(-36.75-half,-20+half,-8.875-half,-8.875+half),
      strip(-36.75-half,-36.75+half,-8.875-half,3.625+half),    // ahead of crane
      strip(-36.75-half,-31.5+half,3.625-half,3.625+half),
      strip(-31.5-half,-31.5+half,3.625-half,6.125+half),
      strip(-31.5-half,15+half,6.125-half,6.125+half),           // hatch service aisle
      strip(15-half,15+half,-9.5-half,9.5+half),                 // deckhouse forecourt
      strip(15,16,-half,half),                                  // west door
      strip(15-half,51.25+half,9.5-half,9.5+half),
      strip(15-half,51.25+half,-9.5-half,-9.5+half),
      strip(51.25-half,51.25+half,-9.5-half,9.5+half));
    if(distance<=0){
      const doorway=x>=15&&az<half,landing=x>=-20-half&&x<=-20+half&&z<=-10.5;
      if(distance>-.09375&&!doorway&&!landing)return yellow;
      if((landing||doorway)&&(Math.floor((x+z)*3)&1)===0)return yellow;
      return 'deck-walkway';
    }
    // Corner marks sit on the work side, clear of the walkway and the boxes.
    // The port passages between stacked boxes have no through route.
    for(const corner of [[-29.5,-6.875],[-14.5,-6.875],[-13.5,4.875],[1.5,4.875]]){
      const [cx,cz]=corner,sign=cx===-29.5||cx===-13.5?1:-1;
      const u=(x-cx)*sign,v=(z-cz)*Math.sign(cz);
      if(u>=0&&v>=0&&((u<.75&&v<.09375)||(u<.09375&&v<.3125)))return yellow;
    }
  }else if(y===-24){
    lane=Math.min(Math.abs(az-7),Math.abs(x-17),Math.abs(x-49));
    zebra=(Math.abs(x-(z<0?31:41))<1||Math.abs(z+3)<1&&x>48);
  }else{
    lane=x<20?Math.min(Math.abs(x-17),Math.abs(az-8.125)):Math.min(Math.abs(az-4.75),Math.abs(x-39.5));
    zebra=x<20&&Math.abs(x-17)<1.1&&az<7.5;
  }
  if(lane>=.5625&&lane<.6875||lane<.5625&&zebra&&(Math.floor((x+z)*2)&1)===0)return yellow;
  if(lane<.5625)return 'deck-walkway';
  const row=Math.floor(z/1.5), shifted=x+(row&1)*1.5;
  if(z-row*1.5<markingGrid||shifted-Math.floor(shifted/3)*3<markingGrid)return 'deck-seam';
  return (Math.floor(shifted/3)+row)&1?'deck-plate-a':'deck-plate-b';
}

// Fixed ship plan. The seed changes dressing and doors, never the deck cuts.
function weatherDecks():HullPiece[] {
  const groups=new Map<string,HullPiece>();
  const paintCache=new Map<number,string>();
  for(const {pos:[cx,cy,cz],size:[sx,sy,sz]} of deckPlates(assembleShip(4,'A').rooms)){
    const y=cy+sy/2;
    if(y< -28)continue;
    const z0=cz-sz/2,z1=cz+sz/2,end=cx+sx/2;
    for(let x=cx-sx/2;x<end;){
      const ox=Math.floor(x/8)*8,hi=Math.min(end,ox+8);
      const key='weather-'+(ox+64)+'-'+(-y);
      let piece=groups.get(key);
      if(!piece){
        const parts=new RoomParts(key);
        piece={key,group:ox< -20?'bow':ox<20?'mid':'stern',parts,pos:[ox,y,0]};groups.set(key,piece);
      }
      const {parts}=piece;
      parts.block([x-ox,-sy,z0],[hi-ox,0,z1],'deck-plate-a');
      parts.model.shapes.push({kind:'pattern',min:[x-ox,-unit,z0],max:[hi-ox-unit,-unit,z1-unit],
        materialAt:([local,,z])=>{
          const gx=Math.floor((local+ox+unit/2)*16),gz=Math.floor((z+unit/2)*16);
          const index=((y+30)*2048+gx+1024)*512+gz+256;
          let paint=paintCache.get(index);
          if(!paint){paint=deckPaint((gx+.5)/16,(gz+.5)/16,y);paintCache.set(index,paint);}
          return paint;
        }});
      x=hi;
    }
  }
  for(const {parts,pos} of groups.values())
    replaceHullSolids(parts,pos[1]===-26?[envelope(parts.solids)]:joinHullStrips(parts.solids));
  return [...groups.values()];
}

const cockpitCenter:V3=[-2.72,.48,0];
const cockpitRadius=1.01;
const canopyDepth=.89, cockpitBulkhead=-2.22;

export function sub() {
  const p=new RoomParts('submarine'), yellow='survey-yellow', graphite='survey-basalt', alloy='survey-silver';
  const clamp=(t:number)=>Math.min(1,Math.max(0,t));
  // A broad monocoque surrounds the crew sphere and tapers to a detachable tail cassette.
  const envelope=(x:number)=>{
    const bow=clamp((x+2.82)/.76), tail=clamp((4.15-x)/1.55);
    return [.86+.19*bow, .82+.27*bow].map(r=>r*(.55+.45*Math.sin(Math.PI*.5*tail)));
  };
  const lo=-2.82, hi=4.15;
  for(let i=0;i<32;i++){
    const a=lo+(hi-lo)*i/32,b=lo+(hi-lo)*(i+1)/32,[ry,rz]=envelope((a+b)/2);
    for(const [low,high,w] of [[-1,-.67,.66],[-.67,-.29,.91],[-.29,.29,1],[.29,.67,.91],[.67,1,.66]]){
      p.solids.push({min:[a,.18+ry*low,-rz*w],max:[b,.18+ry*high,rz*w]});
    }
  }
  p.model.shapes.push(custom([lo,-.89,-1.11],[hi,1.25,1.11],([x,y,z])=>{
    const [ry,rz]=envelope(x);
    return ((y-.18)/ry)**2+(z/rz)**2<=1;
  },yellow));
  // Segment the removable pressure jackets with dark moats and narrow polished clamp lands.
  for(const x of [-1.66,.92,2.44,3.46]){
    const [ry,rz]=envelope(x);
    for(const [dx,w,mat] of [[0,.054,graphite],[.07,.023,alloy]] as const){
      p.model.shapes.push(custom([x+dx-w,-.92,-1.14],[x+dx+w,1.29,1.14],([,y,z])=>{
        const s=((y-.18)/(ry+.031))**2+(z/(rz+.031))**2;return s<=1&&s>.89;
      },mat));
    }
  }
  const dome=cockpitCenter,r=cockpitRadius;
  // Recess the crew bay behind the pressure rings, leaving the lower hull as its sill.
  p.carve([-2.83,-.19,-1.12],[cockpitBulkhead,1.26,1.12]);
  const nose=dome[0]-canopyDepth;
  p.model.shapes.push({kind:'pattern',min:[nose,dome[1]-r,-r],max:[cockpitBulkhead,dome[1]+r,r],
    materialAt:([x,y,z])=>{
      const dx=Math.min(0,(x-dome[0])*r/canopyDepth),dy=y-dome[1];
      const radius=Math.hypot(dx,dy,z);
      if(radius>r || radius<r-.065)return;
      return y<-.12 ? 'fore-navy' : 'sub-canopy';
    }});
  // Step the collider around the canopy, including voxel corners and mesh overlap.
  const pad=unit;
  for(let i=0;i<=10;i++){
    const a=nose+canopyDepth*i/10,b=i===10?cockpitBulkhead:nose+canopyDepth*(i+1)/10;
    const rad=r*Math.sqrt(1-(Math.min(0,b-dome[0])/canopyDepth)**2);
    for(const [low,high] of [[-1,-.73],[-.73,-.42],[-.42,.42],[.42,.73],[.73,1]]){
      const width=rad*Math.sqrt(1-Math.max(low,-high,0)**2);
      p.solids.push({min:[a-pad,dome[1]+low*rad-pad,-width-pad],max:[b+pad,dome[1]+high*rad+pad,width+pad]});
    }
  }
  // Seat the aft edge of the glass into a gasket and taper the pressure shell into the hull.
  const gasket=-2.34375, collarEnd=-2.00;
  const collarSection=(x:number)=>{
    const t=clamp((x-cockpitBulkhead)/(collarEnd-cockpitBulkhead));
    const [ry,rz]=envelope(x);
    return [.48-.30*t,r+(ry-r)*t,r+(rz-r)*t];
  };
  p.model.shapes.push({kind:'pattern',min:[gasket,-.75,-1.10],max:[collarEnd,1.50,1.10],
    materialAt:([x,y,z])=>{
      const [cy,ry,rz]=collarSection(x);
      const q=((y-cy)/ry)**2+(z/rz)**2;
      if(q>1 || (x<cockpitBulkhead && q<.79))return;
      return x<gasket+2*unit?'rubber-carbon':yellow;
    }});
  // The existing canopy collider covers the gasket; follow the taper behind it.
  for(let i=0;i<4;i++){
    const a=cockpitBulkhead+(collarEnd-cockpitBulkhead)*i/4,b=cockpitBulkhead+(collarEnd-cockpitBulkhead)*(i+1)/4;
    const [ca,ya,za]=collarSection(a),[cb,yb,zb]=collarSection(b);
    for(const [low,high] of [[-1,-.73],[-.73,-.42],[-.42,.42],[.42,.73],[.73,1]]){
      const width=Math.max(za,zb)*Math.sqrt(1-Math.max(low,-high,0)**2);
      p.solids.push({min:[a-pad,Math.min(ca+low*ya,cb+low*yb)-pad,-width-pad],
        max:[b+pad,Math.max(ca+high*ya,cb+high*yb)+pad,width+pad]});
    }
  }
  p.ring(0,dome,1.018,.077,yellow);
  p.ring(0,[-2.80,.48,0],1.0,.049,alloy);
  p.rbox([-3.36,-.34,-.63],[cockpitBulkhead,-.13,.63],.07,alloy,true);

  // Low floor rails, a raked bucket seat and a separate headrest, all facing -X.
  p.cbox([-2.93,-.14,-.29],[-2.27,-.01,.29],.05,graphite,true);
  p.rbox([-2.94,-.04,-.34],[-2.32,.14,.34],.095,'item-drone-slate',true);
  p.cbox([-2.52,.10,-.32],[-2.31,.43,.32],.048,'fore-slate',true);
  p.cbox([-2.45,.37,-.32],[-2.25,.77,.32],.06,'item-drone-slate',true);
  p.rbox([-2.45,.73,-.22],[-2.23,.99,.22],.08,'fore-slate',true);
  for(const side of [-1,1]){
    const z=side*.31;
    p.rbox([-2.94,.04,z-.07],[-2.35,.23,z+.07],.062,graphite,true);
    p.bar([-2.48,.76,z],[-2.61,.32,z],.083,'fore-slate',true);
    p.bar([-2.46,.74,side*.17],[-2.54,.40,side*.116],.030,yellow);
    p.bar([-2.54,.40,side*.116],[-2.69,.14,side*.045],.030,yellow);
  }
  p.cbox([-2.72,.117,-.075],[-2.62,.175,.075],.025,alloy);

  // The instrument face rises towards the bow, leaving a sightline over the controls.
  p.cbox([-3.37,-.14,-.23],[-3.10,.18,.23],.056,graphite,true);
  p.rbox([-3.46,.12,-.44],[-3.04,.29,.44],.058,'fore-slate',true);
  p.cbox([-3.45,.26,-.237],[-3.22,.43,.237],.036,graphite,true);
  p.cbox([-3.40,.43,-.166],[-3.26,.46,.166],.019,'sub-instrument');
  p.cbox([-3.24,.30,-.166],[-3.20,.41,.166],.019,'sub-instrument');
  for(const side of [-1,1]){
    const z=side*.327;
    p.drum(1,[-3.15,.28,z],.066,.041,'rubber-carbon',true);
    p.bar([-3.15,.30,z],[-3.11,.46,z],.033,alloy,true);
    p.bar([-3.11,.46,z-.047],[-3.11,.46,z+.047],.041,yellow,true);
  }
  for(const side of [-1,1]){
    const z=side*.75, cy=-.51, ductX=-3.15, radius=.373;
    p.bar([-2.54,-.37,z],[-3.16,cy,z],.12,graphite,true);
    // Cast annular nozzle, a clear channel through the impeller and separate collision sectors.
    p.model.shapes.push(custom([ductX-.26,cy-radius-.015,z-radius-.015],[ductX+.28,cy+radius+.015,z+radius+.015],([x,y,zz])=>{
      const d=Math.hypot(y-cy,zz-z),outer=radius+.015*Math.cos((x-ductX)*10);
      return d<outer && d>outer-.083;
    },yellow));
    for(const x of [ductX-.25,ductX+.23])p.ring(0,[x,cy,z],radius-.034,.037,alloy);
    for(let j=0;j<12;j++){
      const a=j*Math.PI/6,y=cy+(radius-.037)*Math.cos(a),v=z+(radius-.037)*Math.sin(a);
      p.solids.push({min:[ductX-.27,y-.09,v-.09],max:[ductX+.28,y+.09,v+.09]});
    }
    p.drum(0,[ductX-.03,cy,z],.106,.172,alloy,true);
    for(let j=0;j<5;j++){
      const a=j*2*Math.PI/5+.32*side;
      p.spike([ductX-.08,cy+.04*Math.cos(a),z+.04*Math.sin(a)],
        [ductX+.045,cy+.276*Math.cos(a+.57),z+.276*Math.sin(a+.57)],.069,.038,graphite,true);
    }
    // Arm links keep the ram, wrist pin and finger gaps well below the view port.
    const shoulder:V3=[-1.80,-.65,side*.63],elbow:V3=[-2.90,-1.19,side*.65],wrist:V3=[-3.86,-1.04,side*.53];
    p.bar(shoulder,elbow,.137,yellow,true);p.bar(elbow,wrist,.085,alloy,true);
    p.bar([-2.07,-.64,side*.60],[-2.82,-.99,side*.63],.065,graphite);
    for(const joint of [shoulder,elbow,wrist])p.drum(2,joint,.133,.12,graphite,true);
    for(const finger of [-1,1]){
      const knuckle:V3=[-4.23,-1.04+finger*.21,side*.53];
      p.spike(wrist,knuckle,.095,.073,yellow,true);
      p.spike(knuckle,[-4.46,-1.04+finger*.10,side*.53],.078,.027,alloy,true);
    }
    // Forked landing frame and longitudinal runners.
    p.bar([-2.23,-1.32,side*.82],[3.33,-1.32,side*.82],.104,graphite,true);
    p.bar([-2.54,-1.12,side*.82],[-2.23,-1.32,side*.82],.087,alloy,true);
    for(const x of [-1.67,.79,2.68])p.bar([x,-.51,side*.55],[x+.27,-1.30,side*.82],.084,alloy,true);
    // Side battery fairings are individually removable; engraved cooling slots reveal their dark core.
    const near=side>0?.89:-1.125,far=side>0?1.125:-.89;
    p.cbox([-.98,-.34,near],[2.17,.19,far],.12,graphite,true);
    for(let j=0;j<10;j++)p.bar([-.78+j*.276,-.21,side*1.123],[-.63+j*.276,.08,side*1.123],.035,alloy);
    p.bar([-.98,.50,side*.95],[2.13,.50,side*.95],.047,alloy);
    const light:V3=[-2.92,1.11,side*.73];
    p.bar([-2.34,.88,side*.68],light,.10,graphite,true);p.drum(0,light,.172,.19,yellow,true);
    p.drum(0,[-3.12,1.11,side*.73],.145,.041,'survey-white',true);
    p.ring(0,[-3.15,1.11,side*.73],.148,.032,graphite);
    p.bar([2.85,.69,side*.56],[3.86,.74,side*.70],.052,graphite,true);
  }
  // Tail skid shields an aft umbilical drum, leaving the detachable cassette visible.
  p.drum(0,[4.16,.18,0],.39,.12,graphite,true);p.drum(0,[4.29,.18,0],.26,.12,alloy,true);
  p.drum(0,[4.42,.18,0],.14,.062,graphite,true);
  p.lathe([0,1.08,0],.38,.48,h=>h<.09?.48:.40,yellow,true);
  p.drum(1,[0,1.47,0],.465,.055,graphite,true);
  p.drum(1,[0,1.54,0],.417,.046,alloy,true);
  for(const x of [-.19,.19])p.bar([x,1.57,0],[x,1.729,0],.037,graphite,true);
  p.bar([-.19,1.729,0],[.19,1.729,0],.037,graphite,true);
  return p;
}
// Fine fitting bolts share the sub mesh while keeping the pressure body on the coarser grid.
export function subDetail(){
  const shapes:Shape[]=[];
  for(const side of [-1,1]){
    for(let i=0;i<6;i++){
      const a=side*(.33+.36*i);
      shapes.push(cyl(0,[-2.864,.48+.985*Math.cos(a),.985*Math.sin(a)],.039,.025,'survey-basalt'));
    }
    for(const d of [-.065,.065])shapes.push(rod([-3.178,1.11+d,side*.73-.098],[-3.178,1.11+d,side*.73+.098],.014,'survey-silver'));
  }
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;shapes.push(cyl(1,[.335*Math.cos(a),1.597,.335*Math.sin(a)],.033,.022,'survey-basalt'));
  }
  return {id:'submarine-trim',unit:1/64,pedestal:false,role:'scenery',shapes} satisfies VoxelModel;
}

export function intactPortModels(){
  return hullPieces(BREACH_HOLD_X[0],true).filter(h=>h.key.startsWith('b2-intact-'));
}

export function hullPieces(breachX:number=BREACH_HOLD_X[0],sealed=false):HullPiece[] {
  const out:HullPiece[]=[];
  const place=(key:string,group:HullGroup,parts:RoomParts,pos:V3)=>out.push({key,group,parts,pos});
  const shellRuns=Array.from({length:4},()=>[] as ShellBay[]);
  for(let x=-58;x<58;x+=4){
    for(const [i,[lower,side]] of [[true,-1],[true,1],[false,-1],[false,1]].entries()){
      const isLower=lower===true, sign=side===-1?-1:1;
      const b=shellBay(x,sign,sealed?null:breachX,isLower);
      if(!hullLegacySolids.get(b.p)!.length)continue;
      shellRuns[i].push({...b,x});
      const intact=sealed&&isLower&&sign<0&&x<breachX+4.75&&x+4>breachX-4.75;
      place((intact?'b2-intact-':isLower?'b2-':'freeboard-')+(x+58)+'-'+(sign<0?'port':'starboard'),
        x< -20?'bow':x<20?'mid':'stern',b.p,[x,isLower?-36.5:-32,0]);
    }
  }
  shellRuns.forEach((bays,i)=>mergeShellRun(bays,i%2===0?-1:1,sealed?null:breachX,i<2));
  const bulb=new RoomParts('bulb');
  for(let n=0;n<18;n++){
    const r=Math.sqrt(1-((n+.5-9)/9)**2);
    bulb.drum(0,[n*.25,0,0],1.25*r,.125,'hull-red',true);
  }
  replaceHullSolids(bulb,[envelope(bulb.solids)]);
  place('bow-bulb','bow',bulb,[-49,-35.65,0]);
  place('stern-gear','stern',propulsion(),[49,-35.875,0]);
  out.push(...weatherDecks(),...seabedPieces(breachX));
  out.push(...upperHullPieces());
  for(const [key,width,height] of [['a',1.6,2.2],['b',...SOCKET_SIZES.B]] as const){
    const door=new RoomParts('door');
    door.block([-.0625,0,-width/2],[.0625,height,width/2],'door-leaf');
    for(const s of [-1,1]) {
      door.drum(0,[s*.10,1.1,0],.16,.035,'marine-brass');
      door.bar([s*.12,1.1,-.18],[s*.12,1.1,.18],.035,'marine-brass');
    }
    place(`door-${key}`,'topsides',door,[0,0,0]);
  }
  place('submarine','topsides',sub(),SUB_DIVE.mooring);
  return out;
}
