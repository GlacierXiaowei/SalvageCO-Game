import { RoomParts } from '../room-models.ts';
import { type V3 } from '../voxel-shapes.ts';

const floor = 'survey-floor', white = 'survey-white', silver = 'survey-silver', iron = 'survey-basalt';
const teal = 'survey-teal-steel', yellow = 'survey-yellow', lamp = 'survey-lamp';
const seam = 'deck-seam', tread = 'deck-tread', u = 1 / 32;
type Draw = (p: RoomParts) => void;
export type ShellChunk = {id: string; pos: V3; build: () => RoomParts};
const chunks: ShellChunk[] = [];
function place(id: string, pos: V3, draw: Draw) {
  chunks.push({id, pos, build: () => {
    const p = new RoomParts(id);
    draw(p);
    return p;
  }});
}
function ibeam(p: RoomParts, lo: V3, hi: V3, axis: 0|2, color = teal) {
  const flange=.10, inset=.10;
  p.block(lo,[hi[0],lo[1]+flange,hi[2]],color);
  p.block([lo[0],hi[1]-flange,lo[2]],hi,color);
  p.block([lo[0]+(axis===2?inset:0),lo[1]+flange,lo[2]+(axis===0?inset:0)],
    [hi[0]-(axis===2?inset:0),hi[1]-flange,hi[2]-(axis===0?inset:0)],color);
}

// A narrow reveal between steel plates exposes the continuously welded underdeck.
function deck(width:number,length:number,drain:boolean):Draw {
  return p=>{
    const x0=-width/2,z0=-length/2;
    p.block([x0,-.26,z0],[-x0,-.04,-z0],seam);
    const nx=Math.round(width/2),nz=Math.max(1,Math.round(length/2.4));
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const x=x0+i*width/nx, z=z0+j*length/nz;
      p.block([x+u,-.06,z+u],[x+width/nx,0,z+length/nz],floor,false);
      for(const dx of [.10,width/nx-.13])for(const dz of [.11,length/nz-.14])
        p.block([x+dx,-u,z+dz],[x+dx+.045,u,z+dz+.045],tread,false);
    }
    if(drain){
      p.block([x0+.38,0,z0],[x0+.74,.037,-z0],iron,false);
      for(let z=z0+.11;z< -z0-.07;z+=.23)
        p.block([x0+.41,.03,z],[x0+.70,.065,z+.065],silver,false);
      p.block([x0+.86,0,z0],[x0+.925,.032,-z0],yellow,false);
    }
  };
}
for(const x of [-12,-4,4,12])for(const z of [-8.5,.5])place('hull-deck-'+(Math.abs(x)===12?'outer':'inner'),[x,0,z],deck(8,9,Math.abs(x)===12));
for(const x of [-11,11])place('dock-deck',[x,0,9],deck(10,8,true));
place('aft-sill',[0,0,12.5],deck(12,1,false));

// A port is cut through the bulkhead and all fascia, so the window shows the actual sea.
function windowBay(side:number,length:number,height:number,port:boolean):Draw {
  return p=>{
    const x0=Math.min(0,side*.24),x1=Math.max(0,side*.24),half=length/2,front=-side;
    const slab=(y:number,h:number,out:number,paint:string)=>{
      p.block([Math.min(x0,front*out),y,-half],[Math.max(x1,front*out),y+h,half],paint,false);
    };
    slab(0,height,0,white);slab(0,.21,.13,iron);slab(.21,1.12,.075,teal);slab(1.32,.10,.11,silver);
    const cy=3.28, r=1.12;
    if(port){
      p.carve([-.48,cy-r,-r],[.48,cy+r,r],([,y,z])=>(y-cy)**2+z*z<r*r);
      p.ring(0,[front*.11,cy,0],1.18,.105,iron);
      p.ring(0,[front*.20,cy,0],1.13,.050,silver);
      p.ring(0,[front*.075,cy,0],1.36,.054,teal);
      for(let i=0;i<16;i++){
        const a=i*Math.PI/8;
        p.drum(0,[front*.15,cy+1.29*Math.sin(a),1.29*Math.cos(a)],.061,.050,silver);
      }
    }
    // Steel bulkhead and laminated glazing stop the player at the hull skin.
    p.solids.push({min:[x0,0,-half],max:[x1,height,half]});
    for(const z of [-half+.13,half-.13]){
      p.cbox([-.18,0,z-.10],[.18,height,z+.10],.055,silver,true);
      for(const y of [.60,1.14,4.92])p.drum(0,[front*.20,y,z],.058,.06,iron);
    }
    p.block([Math.min(0,front*.29),height-1.08,-half],[Math.max(0,front*.29),height-.64,half],teal,true);
    for(const z of [-half+.46,half-.46])
      p.spike([front*.22,height-1.16,z],[front*.95,height-.17,z],.13,.085,teal,true);
    for(const y of [height-.48,height-.30])p.bar([front*.32,y,-half],[front*.32,y,half],.059,silver,true);
  };
}
for(const s of [-1,1]){
  for(const z of [-10.875,-6.625,-2.375,1.875])
    place('hull-bay-'+(s<0?'port':'stbd'),[s*16,0,z],windowBay(s,4.25,7,true));
  for(const z of [6.25,10.75])
    place('dock-bay-'+(s<0?'port':'stbd'),[s*16,0,z],windowBay(s,4.5,8.5,true));
}
function forwardWall(p:RoomParts){
  p.block([-4,0,-.16],[4,7,.09],white);
  p.block([-4,.16,.085],[4,1.33,.18],teal,false);
  p.block([-4,0,.09],[4,.21,.25],iron,false);
  for(const x of [-3.90,3.90]){
    p.cbox([x-.085,.04,.06],[x+.085,6.93,.29],.06,silver,true);
    p.bar([x,5.89,.26],[x,6.83,1.0],.12,teal,true);
  }
  p.cbox([-1.18,.05,.085],[1.18,2.72,.31],.20,teal,true);
  p.cbox([-.98,.12,.28],[.98,2.54,.38],.12,silver,true);
  p.block([-.024,.16,.36],[.024,2.5,.40],iron,false);
  for(const x of [-.46,.46]){p.drum(2,[x,1.82,.40],.28,.054,iron);p.drum(2,[x,1.82,.46],.212,.027,'survey-glass');}
}
for(const x of [-12,-4,4,12])place('fore-bulkhead',[x,0,-13],forwardWall);

// Panelled overheads carry T rails, ventilator grilles and recessed paired luminous tubes.
function overhead(p:RoomParts){
  p.block([-4,0,-2.125],[4,.19,2.125],floor);
  for(let i=0;i<4;i++)for(let j=0;j<2;j++){
    const x=-4+i*2,z=-2.125+j*2.125;
    p.cbox([x+.06,-.09,z+.06],[x+1.94,.015,z+2.06],.05,silver,false);
  }
  ibeam(p,[-4,-.49,-2.12],[4,0,-1.76],0);
  ibeam(p,[-3.96,-.27,-1.76],[-3.66,0,2.12],2);
  p.cbox([-.66,-.17,-1.39],[.66,0,1.51],.09,iron,true);
  for(const x of [-.40,0,.40]){
    p.rbox([x-.105,-.205,-1.22],[x+.105,-.14,1.33],.05,lamp);
    for(const z of [-1.29,1.36])p.block([x-.135,-.22,z-.07],[x+.135,-.14,z+.07],white,false);
  }
  for(const x of [-2.35,2.35]){
    p.block([x-.51,-.14,-.55],[x+.51,-.06,.65],iron,false);
    for(let j=0;j<7;j++)p.block([x-.46,-.181,-.49+j*.16],[x+.46,-.11,-.42+j*.16],teal,false);
  }
}
for(const x of [-12,-4,4,12])for(const z of [-10.875,-6.625,-2.375,1.875,6.125,10.375]){
  place('overhead-panel',[x,z>4?8.5:7,z],overhead);
}
function shoulder(p:RoomParts){
  p.block([-4,6.93,-.13],[4,8.52,.16],silver);
  ibeam(p,[-4,6.74,-.24],[4,7.11,.24],0);
  for(const x of [-3.6,-1.20,1.20,3.6])
    p.block([x-.055,7.16,-.18],[x+.055,8.39,.21],teal,true);
}
for(const x of [-12,-4,4,12])place('roof-step',[x,0,4],shoulder);

// A framed launch portal opens onto the ocean. Stepped haunches leave a clear 12 m mouth.
function portal(p:RoomParts){
  for(const s of [-1,1]){
    const panel=(a:number,b:number,y0:number,y1:number,color:string,front:number)=>{
      p.block([Math.min(s*a,s*b),y0,-front],[Math.max(s*a,s*b),y1,.18],color,true);
    };
    panel(7.85,16,0,8.52,white,.15); panel(7.85,16,.22,1.35,teal,.21);
    for(let j=0;j<8;j++){
      const inner=7.85-j*.29,y=5.50+j*.26;
      panel(inner-.29,inner,y,8.5,silver,.22);
      panel(inner-.37,inner-.28,y-.025,y+.32,teal,.31);
    }
    panel(7.63,7.87,0,5.8,teal,.31);
    p.block([s*8.5-.16,0,-.52],[s*8.5+.16,8.48,-.16],iron,true);
    for(const y of [1,2.6,4.2,5.8,7.4])p.drum(2,[s*8.50,y,-.55],.085,.042,silver);
  }
  p.block([-6.0,7.58,-.24],[6.0,8.5,.19],white);
  ibeam(p,[-5.97,7.42,-.33],[5.97,7.74,.10],0);
}
place('launch-portal',[0,0,13],portal);

function poolSide(p:RoomParts) {
  p.block([-.16,-1.70,-3.5],[.16,.10,3.5],teal);
  p.block([-.25,-.12,-3.5],[.25,.16,3.5],iron,true);
  p.relief([-.25,.155,-3.5],[.25,.197,3.5],[2,0],(z,x)=>Math.cos((z+x)*9)>0,yellow);
  for(const z of [-3.08,-1.55,0,1.55,3.08]){
    p.cbox([-.16,.15,z-.16],[.16,.25,z+.16],.045,silver,true);
    p.bar([0,.22,z],[0,1.05,z],.045,yellow,true);
  }
  for(const y of [.59,1.05])p.bar([0,y,-3.08],[0,y,3.08],.048,yellow,true);
}
for(const x of [-6.02,6.02])place('pool-rail',[x,0,8.5],poolSide);
function poolEnd(p:RoomParts){
  p.block([-6,-1.70,-.12],[6,.10,.12],teal);
  p.block([-6,-.08,-.25],[6,.15,.25],iron);
  p.relief([-6,.15,-.25],[6,.196,.25],[0,2],(x,z)=>Math.cos((x+z)*9)>0,yellow);
  // Low threshold at the lift opening keeps seated POVs clear.
  for(const s of [-1,1])for(const x of [3.95,5.75]){
    p.bar([s*x,.18,0],[s*x,1.03,0],.05,yellow,true);
  }
  for(const s of [-1,1])for(const y of [.58,1.03])
    p.bar([s*3.95,y,0],[s*5.75,y,0],.05,yellow,true);
}
for(const z of [5,12])place('pool-lip',[0,0,z],poolEnd);

function craneRail(p:RoomParts) {
  ibeam(p,[-.27,6.53,-4.38],[.27,7.03,4.38],2,teal);
  p.block([-.09,7.03,-4.38],[.09,7.15,4.38],silver);
  for(const z of [-3.82,0,3.82]){
    p.cbox([-.42,6.39,z-.35],[.42,6.57,z+.35],.08,iron,true);
    p.block([-.20,6.52,z-.20],[.20,8.5,z+.20],teal,true);
    p.bar([0,7.31,z],[0,8.44,z+.78],.072,silver,true);
  }
}
for(const x of [-7.36,7.36])place('gantry-runway',[x,0,8.5],craneRail);
function craneBridge(p:RoomParts){
  for(const z of [-.63,.63]){
    ibeam(p,[-7.58,-.32,z-.22],[7.58,.28,z+.22],0,yellow);
    for(let i=0;i<16;i++){
      const x=-7.23+i*.92;
      p.block([x-.036,-.21,z-.19],[x+.036,.18,z+.19],yellow,false);
    }
  }
  for(const x of [-7.36,7.36]){
    p.cbox([x-.38,-.39,-1.10],[x+.38,-.08,1.10],.07,iron,true);
    for(const z of [-.82,.82])p.drum(0,[x,-.39,z],.21,.18,silver,true);
    p.cbox([x-.46,-.14,-1.16],[x+.46,.39,1.16],.08,yellow,true);
  }
  // Narrow service catwalk with segmented rail and end access cages.
  p.block([-6.84,-.02,-1.26],[6.84,.07,-.84],iron,true);
  for (const y of [.47,.81])p.bar([-6.82,y,-1.20],[6.82,y,-1.20],.034,yellow,true);
  for(let i=0;i<10;i++)p.bar([-6.77+i*1.50,.04,-1.20],[-6.77+i*1.50,.81,-1.20],.038,yellow,true);
  p.cbox([-1.22,.17,-.94],[1.22,.48,.96],.13,iron,true);
  p.cbox([-.94,.48,-.77],[.94,.77,.70],.09,yellow,true);
  for(const z of [-.48,.48])p.drum(0,[0,-.40,z],.32,.96,iron,true);
  for(const x of [-.82,-.64,-.46,-.28,-.10,.08,.26,.44,.62,.80])
    for(const z of [-.48,.48])p.ring(0,[x,-.40,z],.318,.035,silver);
}
place('gantry-bridge',[0,7.49,8.5],craneBridge);
function hoist(p:RoomParts){
  for(const x of [-.54,.54])for(const z of [-.27,.27]){
    p.bar([x,6.94,z],[x*.63,4.18,z*.60],.040,iron,true);
  }
  p.cbox([-.51,3.99,-.23],[.51,4.32,.23],.09,yellow,true);
  p.drum(2,[0,4.12,0],.24,.27,iron,true);
  p.drum(2,[0,4.12,-.26],.105,.04,silver);
  p.bar([0,3.99,0],[.01,3.65,0],.08,iron,true);
  p.bar([.01,3.65,0],[.18,3.47,0],.077,iron,true);
  p.spike([.18,3.47,0],[.30,3.68,0],.08,.033,iron,true);
  for(const s of [-1,1])p.bar([.12,3.55,0],[s*.8,2.79,0],.038,silver);
}
place('hoist-block',[0,0,8.5],hoist);

function display(p:RoomParts) {
  p.lathe([0,0,0],.26,2.13,y=>y<.075?2.13:y<.18?2.04:1.99,iron,true);
  p.ring(1,[0,.18,0],2.02,.044,yellow);
  p.drum(1,[0,.27,0],1.91,.055,floor,true);
  p.ring(1,[0,.325,0],1.72,.035,silver);
  for(const a of [-.6,1.48,3.54]){
    const x=Math.cos(a)*1.35,z=Math.sin(a)*1.35;
    p.drum(1,[x,.36,z],.22,.065,iron,true);
    p.drum(1,[x,.50,z],.14,.096,yellow,true);
  }
}
place('exhibition-dais',[-2.8,0,-3.7],display);
function casework(p:RoomParts){
  p.cbox([-.78,.04,-.48],[.78,.71,.48],.12,teal,true);
  p.cbox([-.80,.69,-.50],[.80,.83,.50],.08,silver,true);
  for(const x of [-.57,.57]){
    p.block([x-.055,.09,-.49],[x+.055,.71,-.45],iron,false);
    p.block([x-.083,.62,-.52],[x+.083,.75,-.47],yellow,false);
  }
  p.block([-.30,.27,-.51],[.30,.49,-.47],white,false);
  p.relief([-.24,.32,-.535],[.22,.43,-.50],[0,1],x=>Math.cos(x*80)>.25,iron);
  for(const x of [-.58,.58])p.block([x-.14,0,-.35],[x+.14,.085,.35],iron,false);
}
for(const pos of [[-3.45,.33,-3.8],[-1.77,.33,-3.56],[-3.42,1.16,-3.8],[-9.25,0,-10.62],[-7.64,0,-10.62],[-9.25,.83,-10.62]] as const)
  place('research-case',pos,casework);

// Water uses broad wave trains and narrow asymmetric streaks; the risers form actual glancing silhouettes.
function waterPatch(p:RoomParts){
  const unit=.375, extent=102;
  p.model.unit=unit;p.model.pivot=[-unit/2,-unit/2,-unit/2];
  const wave=(x:number,z:number)=>Math.sin(z*.36+x*.08+Math.sin(x*.095)*1.7)
    + .58*Math.sin(z*.67-x*.105+.4*Math.sin(x*.21))+.32*Math.cos(x*.17+z*.21);
  p.model.shapes.push({kind:'pattern',min:[-extent,-unit,-extent],max:[extent,unit,extent],
    materialAt:([x,y,z])=>{
      const h=wave(x,z);
      if(y>0&&h<1.38)return null;
      if(y===0&&h<-.53)return null;
      const gleam=Math.sin(z*1.4+x*.11+1.4*Math.sin(x*.31));
      if(h>1.39&&gleam>.77)return 'survey-haze';
      return h>.55?'survey-water-light':h<-.65?'survey-water-dark':'survey-sea';
    }});
}
place('open-sea',[0,-1.56,0],waterPatch);
// Pool surface sits above the outer swell. Short intersecting ripples catch the skylight.
function poolWater(p:RoomParts){
  const unit=.125;
  p.model.unit=unit;p.model.pivot=[-unit/2,-unit/2,-unit/2];
  p.model.shapes.push({kind:'pattern',min:[-6,-unit,-3.5],max:[6-unit,unit,3.5-unit],
    materialAt:([x,y,z])=>{
      const h=Math.sin(z*3.08+x*.61+Math.sin(x*1.24))+.55*Math.sin(x*.93-z*3.53);
      if(y>0&&h<.72)return null;
      if(h>1.32&&Math.sin(x*1.71)>.46)return 'survey-haze';
      return h>.48?'survey-water-light':h<-.47?'survey-water-dark':'survey-sea';
    }});
}
place('moonpool-water',[0,-.69,8.5],poolWater);
export const shellChunks: readonly ShellChunk[] = chunks;
