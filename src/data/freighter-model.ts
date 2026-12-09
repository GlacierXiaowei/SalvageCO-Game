import { seabedPieces } from './seabed-model.ts';
import { upperHullPieces } from './l1-l2-assets.ts';
import { CARGO_DECK_BREAKS, RoomParts } from './room-models.ts';
import { BREACH_HOLD_X, SHAFTS, SHIP_SHELLS, SOCKET_SIZES } from './room-modules.ts';
import { assembleShip, type PlacedRoom } from '../logic/ship-assembler.ts';
import { cyl, rod, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

export type HullGroup = 'bow'|'mid'|'stern'|'topsides';
export type HullPiece = { key:string; group:HullGroup; parts:RoomParts; pos:V3 };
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

function shellBay(x:number,side:number,breachX:number,lower:boolean) {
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
      const gap=side<0&&lower&&wx>=breachX-4.75&&wx<breachX+4.75;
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
  // Match the torn sill and header of the inner cargo liner, bay by bay.
  if(lower&&side<0)for(let i=0;i<4;i+=.25){
    const dx=x+i+.125-breachX;
    if(Math.abs(dx)>=4.75)continue;
    const j=Math.floor(dx+4),edge=j<0||j>7;
    const head=edge?1.875:[2.25,2.75,3,3.1875,3,3.125,2.875,2.375][j]+(j===1?.5:.28125);
    const rim=-quantize(waterplane(x+i,-36+head))-.21875;
    p.block([i,.5+head,rim],[i+.25,.5+head+.125,-7],'hull-steel-alt');
    for(let y=-36+head+.125;y< -32;y+=.25){
      const hi=Math.min(-32,y+.25),w=quantize(waterplane(x+i,hi));
      p.block([i,y-base,-w-.21875],[i+.25,hi-base,-quantize(waterplane(x+i,y))],'hull-red');
    }
    // At each intact jamb a folded return closes the void between the liner
    // and the curved shell. The severed ribs project into the opening inboard of it.
    if(Math.abs(dx)===4.625){
      const left=dx<0?i:i+.25-3*unit;
      // The rim above and the sill below already run through to the liner.
      for(let y=-36+.5;y< -36+head;){
        const hi=Math.min(y+.25,-36+head);
        const outer=quantize(waterplane(x+i,hi))+.21875;
        p.block([left,y-base,-outer],[left+3*unit,hi-base,-7],'hull-steel-alt');
        y=hi;
      }

    }
    const innerBottom=(a:number,b:number,surface:number)=>{
      const outer=quantize(waterplane(x+i,base+surface))+.21875;
      p.block([a,0,-outer],[b,surface,-7],'hull-red');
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
  return p;
}

function propulsion() {
  const p=new RoomParts('stern-gear');
  p.drum(0,[0,1.25,0],.25,2.25,'hull-steel',true);
  p.drum(0,[1.75,1.25,0],.375,.4375,'marine-brass',true);
  for(let blade=0;blade<5;blade++){
    const angle=blade*2*Math.PI/5;
    for(let k=0;k<6;k++){
      const r=.33+k*.19,t=angle+k*.080;
      const y=1.25+r*Math.cos(t),z=r*Math.sin(t),w=.14+.12*Math.sin(k*Math.PI/6);
      p.rbox([1.65+k*.04,y-w,z-w],[1.97+k*.04,y+w,z+w],.09,'marine-brass',true);
    }
  }
  p.drum(1,[3.5,3.0,0],.1875,1.875,'hull-steel',true);
  for(let i=0;i<12;i++){
    const lo=3.1875+i*unit,hi=5.125-i*2*unit,y=i*.1875;
    p.block([lo,y,-.15625],[hi,y+.1875,.15625],'hull-steel');
    if(i>0&&i<11)p.block([lo+unit,y,-.15625],[hi-unit,y+.1875,.15625],'hull-rudder',false);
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
  return [...groups.values()];
}

export function sub() {
  const p=new RoomParts('submarine');
  const yellow='survey-yellow',steel='survey-basalt',silver='survey-silver',glass='survey-glass';
  // Pressure barrel with laminated viewport at the negative-X nose.
  const radius=(x:number)=>1.07*Math.sqrt(Math.max(0,1-((x+.37)/3.54)**2));
  for(let i=0;i<64;i++){
    const x=-3.875+i*.109375,r=radius(x+.0546875);
    p.drum(0,[x+.0546875,.13,0],r,.0546875,x< -2.67?glass:yellow);
    // Three stacked chords follow the round pressure body without filling its corners.
    for(const [y0,y1,w] of [[-.94,-.54,.65],[-.54,.54,.96],[.54,.94,.65]]){
      p.solids.push({min:[x,.13+y0*r,-w*r],max:[x+.109375,.13+y1*r,w*r]});
    }
  }
  for(const x of [-2.65,-2.49,1.91,2.85])p.ring(0,[x,.13,0],radius(x),.055,x===-2.49?silver:steel);
  for(const side of [-1,1]){
    const z=side*.90;
    p.bar([-2.48,-1.28,z],[2.85,-1.28,z],.11,steel,true);
    for(const x of [-1.7,1.9])p.bar([x,-.48,z*.72],[x,-1.27,z],.085,silver,true);
    p.cbox([-.91,-.17,side>0?.94:-1.14],[1.17,.28,side>0?1.14:-.94],.09,steel,true);
    for(let j=0;j<6;j++)p.bar([-.72+j*.30,-.03,side*1.146],[-.59+j*.30,.19,side*1.146],.037,silver);
    // Paired articulated recovery arms; the claws remain open.
    const shoulder:V3=[-1.64,-.51,z*.89],elbow:V3=[-2.65,-1.20,z],wrist:V3=[-3.89,-.92,z*.83];
    p.bar(shoulder,elbow,.135,yellow,true);p.bar(elbow,wrist,.105,silver,true);
    p.bar([-1.85,-.55,z],[-2.56,-.94,z],.055,steel);
    for(const joint of [shoulder,elbow,wrist])p.drum(2,joint,.155,.105,steel,true);
    for(const t of [-1,1]){
      const jaw:V3=[-4.28,-.91+t*.19,z*.83];
      p.bar(wrist,jaw,.068,steel,true);p.spike(jaw,[-4.48,-.90+t*.09,z*.83],.075,.035,silver,true);
    }
    const lamp:V3=[-2.60,.64,side*.67];
    p.drum(0,lamp,.20,.24,steel,true);p.drum(0,[-2.86,lamp[1],lamp[2]],.157,.048,'survey-white',true);
    p.ring(0,[-2.91,lamp[1],lamp[2]],.167,.035,silver);
  }
  p.lathe([0,1.03,0],.47,.60,y=>y<.12?.60:.48,yellow,true);
  p.drum(1,[0,1.53,0],.53,.075,steel,true);
  p.drum(1,[0,1.62,0],.45,.035,silver,true);
  for(const x of [-.18,.18])p.bar([x,1.64,0],[x,1.76,0],.034,steel,true);
  p.bar([-.18,1.76,0],[.18,1.76,0],.037,steel,true);
  p.drum(0,[3.51,.12,0],.20,.69,steel,true);
  for(const x of [3.72,4.39])p.ring(0,[x,.12,0],.72,.095,yellow);
  // Shroud is hollow: reserve tangential collision segments, never a solid disk.
  for(let i=0;i<24;i++){
    const a=2*Math.PI*i/24,b=a+2*Math.PI/24;
    const y=.12+.72*Math.cos(a),z=.72*Math.sin(a);
    p.bar([3.73,y,z],[4.39,y,z],.095,yellow,true);
    p.bar([4.39,y,z],[4.39,.12+.72*Math.cos(b),.72*Math.sin(b)],.077,steel,true);
  }
  for(let i=0;i<5;i++){
    const a=i*2*Math.PI/5;
    p.spike([4.03,.12,0],[4.18,.12+.59*Math.cos(a),.59*Math.sin(a)],.15,.085,silver,true);
  }
  return p;
}

// Fine hatch dogs, viewport studs, glass reflections and machined lamp grilles.
export function subDetail(){
  const u=1/64,shapes:Shape[]=[];
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    shapes.push(cyl(0,[-2.70,.13+.809*Math.cos(a),.809*Math.sin(a)],.038,.036,'survey-silver'));
    if(i%2===0)shapes.push(cyl(1,[.385*Math.cos(a),1.665,.385*Math.sin(a)],.038,.025,'survey-basalt'));
  }
  for(const z of [-.67,.67])for(const d of [-.09,0,.09])
    shapes.push(rod([-2.922,.64+d,z-.105],[-2.922,.64+d,z+.105],.014,'survey-silver'));
  for(const sign of [-1,1])shapes.push(rod([-3.46,.65,sign*.102],[-3.27,.73,sign*.29],.026,'survey-sea'));
  return {id:'submarine-trim',unit:u,pedestal:false,role:'scenery',shapes} satisfies VoxelModel;
}

export function hullPieces(breachX:number=BREACH_HOLD_X[0]):HullPiece[] {
  const out:HullPiece[]=[];
  const place=(key:string,group:HullGroup,parts:RoomParts,pos:V3)=>out.push({key,group,parts,pos});
  for(let x=-58;x<58;x+=4)for(const lower of [true,false])for(const side of [-1,1]){
    const parts=shellBay(x,side,breachX,lower);
    if(parts.solids.length)place((lower?'b2-':'freeboard-')+(x+58)+'-'+(side<0?'port':'starboard'),
      x< -20?'bow':x<20?'mid':'stern',parts,[x,lower?-36.5:-32,0]);
  }
  const bulb=new RoomParts('bulb');
  for(let n=0;n<18;n++){
    const r=Math.sqrt(1-((n+.5-9)/9)**2);
    bulb.drum(0,[n*.25,0,0],1.25*r,.125,'hull-red',true);
  }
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
  place('submarine','topsides',sub(),[-26,-15,-42]);
  return out;
}
