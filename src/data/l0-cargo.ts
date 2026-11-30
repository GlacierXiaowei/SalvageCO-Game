import { RoomParts, holdRandom } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';
import type { VoxelMesh } from '../logic/voxel-mesh.ts';

const U = VOXEL_UNIT.standard;
const snap = (v:number) => Math.round(v / U) * U;
const height = 83 * U; // 2.59 m ISO envelope on the 1/32 m grid.
const paints = {blue:'cargo-blue', coral:'retro-coral', green:'switchboard-jade', ochre:'safety-yellow'} as const;
type Color = keyof typeof paints;
type State = 'closed' | 'open' | 'ruptured';
const colors = Object.keys(paints) as Color[];
const states:State[] = ['closed','open','ruptured'];
const dark = 'wall-skirt', iron = 'worn-steel', bright = 'marine-steel';
export const l0FreightKey = (color:Color,state:State) => `l0-freight-${color}-${state}`;

/** The layout owns state probabilities. Stable slot IDs keep neighbouring boxes independent. */
export function rollL0Freight(seed:number, slot:number, probabilities:{open:number; ruptured:number}) {
  const rng = holdRandom(seed ^ Math.imul(slot + 1, 0x9e3779b1));
  const color = colors[Math.floor(rng() * colors.length)];
  const roll = rng();
  const state:State = roll < probabilities.open ? 'open' : roll < probabilities.open + probabilities.ruptured ? 'ruptured' : 'closed';
  return {color,state,key:l0FreightKey(color,state)};
}

// A wave of torn corrugations. The central six bays share a full-height swim opening.
const sideTears:readonly [number,number][] = [
  [.875,1.41],[.625,1.94],[.39,2.19],[.32,2.26],[.28,2.31],
  [.28,2.31],[.32,2.34],[.36,2.28],[.43,2.17],[.78,1.91],[1.03,1.59],
];
function sideWall(p:RoomParts, sign:number, paint:string, ruptured:boolean) {
  const depth = (outer:number,inner:number):[number,number] => sign>0 ? [inner,outer] : [-outer,-inner];
  for(let i=0;i<18;i++){
    const x=-2.8125+i*.3125;
    const opening=ruptured && i>=3 && i<14 ? sideTears[i-3] : undefined;
    const spans=opening?[[.1875,opening[0]],[opening[1],height-.1875]]:[[.1875,height-.1875]];
    for(const [bottom,top] of spans){
      const [z0,z1]=depth(1.15625,1.09375);
      p.block([x,bottom,z0],[x+.3125,top,z1],paint);
      const [r0,r1]=depth(1.21875,1.15625);
      p.cbox([x+.0625,bottom,r0],[x+.21875,top,r1],U,paint,true);
      if(opening){
        const y=bottom===.1875?top-U:bottom;
        p.block([x,y,z0],[x+.3125,y+U,z1],'oxidized-steel',false);
      }
    }
  }
  if(ruptured){
    // Torn flanges attach to the surviving ribs on each shoulder; neither spans the passage.
    for(const [x,y,dy] of [[-1.81,.87,.30],[-1.52,1.94,-.32],[1.32,1.03,.25],[1.21,1.91,-.21]]){
      p.spike([x,y,sign*1.16],[x+.18,y+dy,sign*1.38],.082,.023,iron,true);
    }
  }
  for(const y of [.09375,height-.1875]){
    const [z0,z1]=depth(1.25,1.0625);
    p.cbox([-2.875,y,z0],[2.875,y+.15625,z1],U,paint,true);
  }
  const [a,b]=depth(1.25,1.1875);
  p.block([-2.68,1.89,a],[-2.03,2.24,b],dark,true);
  p.relief([-2.63,1.94,a],[-2.08,2.19,b],[0,1],
    (x,y)=>x<-.14 || Math.abs(y)<U || (x>-.07 && (Math.abs(x) < U || x>.13)), 'enamel-cream');
}

function door(p:RoomParts, sign:number, open:boolean, paint:string){
  const angle=(open?(sign>0?111:102):0)*Math.PI/180, sin=Math.sin(angle), cos=Math.cos(angle);
  // The locking rods remain on the outside face when the leaves swing past 90°.
  const point=(along:number,y:number,out=0):V3=>[2.81+sin*along+out*cos,y,sign*(1.109375-cos*along+out*sin)];
  const leaf=1.09375, count=open?14:1;
  for(let i=0;i<count;i++){
    const corners=[point(i*leaf/count,0),point((i+1)*leaf/count,0),
      point(i*leaf/count,0,.09375),point((i+1)*leaf/count,0,.09375)];
    const xs=corners.map(q=>q[0]), zs=corners.map(q=>q[2]);
    p.block([Math.min(...xs),.1875,Math.min(...zs)],[Math.max(...xs),height-.1875,Math.max(...zs)],paint);
  }
  for(const y of [.35,.98,1.62,2.16]){
    p.bar(point(.05,y,.09375),point(leaf-.06,y,.09375),.035,paint,true);
    p.bar(point(0,y-.095),point(0,y+.095),.056,iron,true);
  }
  for(const t of [.27,.79]){
    p.bar(point(t,.26,.13),point(t,height-.25,.13),.038,bright,true);
    for(const y of [.38,1.45,2.19]) p.bar(point(t-.065,y,.12),point(t+.065,y,.12),.051,dark,true);
    p.bar(point(t,.95,.14),point(t+.18,.89,.145),.039,'marine-brass',true);
  }
}

function freight(color:Color,state:State){
  const p=new RoomParts(l0FreightKey(color,state)), paint=paints[color];
  const edge=2.8125;
  for(const x of [-2.75,0,2.75]) p.cbox([x-.12,0,-1.125],[x+.12,.09375,1.125],U,dark,true);
  p.block([-edge,.0625,-1.125],[edge,.1875,1.125],dark);
  for(let i=0;i<9;i++) {
    const z=-1.09375+i*.25;
    p.block([-edge,.1875,z],[edge,.21875,z+.21875],i%4?'table-oak':'wood-walnut');
  }
  p.block([-edge,height-.15625,-1.125],[edge,height-.09375,1.125],paint);
  for(let i=0;i<16;i++) {
    const x=-2.68+i*.34375;
    p.cbox([x,height-.09375,-1.06],[x+.1875,height-.03125,1.06],U,paint,true);
  }
  for(const sign of [-1,1]) sideWall(p,sign,paint,state==='ruptured' && sign===1);
  for(const sign of [-1,1]){
    const x=sign*2.90625;
    for(const y of [.0625,height-.1875]) p.block([x-.09375,y,-1.1875],[x+.09375,y+.15625,1.1875],paint);
    for(const z of [-1.14,1.14]){
      p.cbox([x-.09375,.16,z-.09375],[x+.09375,height-.16,z+.09375],U,paint,true);
      for(const y of [0,height-.1875]){
        p.rbox([x-.09375,y,z-.11],[x+.09375,y+.1875,z+.11],U,iron,true);
        p.carve([x-.033,y+.075,z-.13],[x+.033,y+.13,z+.13]);
      }
    }
  }
  p.block([-2.9375,.1875,-1.10],[-2.84375,height-.1875,1.10],paint);
  for(const z of [-.86,-.52,-.18,.16,.50,.84]) p.cbox([-2.984,.25,z],[-2.9375,2.335,z+.16],U,paint,true);
  for(const side of [-1,1]) door(p,side,state==='open',paint);
  if(state==='closed'){
    // Closed cargo is solid to a diver. Three independent bays reserve its concealed interior.
    for(let i=0;i<3;i++) p.solids.push({min:[-2.84375+i*1.875,.21875,-1.09375],max:[-.96875+i*1.875,height-.15625,1.09375]});
  }
  return p;
}

type Placement = {key:string; at:V3};
const skinY=.78125, plateBottom=.5625, ribTop=1;
function coaming(side:'north'|'south'|'west'|'east'){
  const p=new RoomParts(`l0-coaming-${side}`);
  const long=side==='north'||side==='south', sign=side==='north'||side==='west'?-1:1;
  const outer=long?6:8, half=long?8:5.5;
  const xyz=(along:number,y:number,fromEdge:number):V3=>long?[along,y,sign*(outer-fromEdge)]:[sign*(outer-fromEdge),y,along];
  const piece=(a:number,b:number,y0:number,y1:number,d0:number,d1:number,paint:string)=>{
    const l=xyz(a,y0,d0),h=xyz(b,y1,d1);
    p.block([Math.min(l[0],h[0]),y0,Math.min(l[2],h[2])],[Math.max(l[0],h[0]),y1,Math.max(l[2],h[2])],paint);
  };
  piece(-half,half,0,.125,0,.5,dark);
  piece(-half,half,.125,.6875,.09375,.40625,'wall-mid');
  piece(-half,half,.6875,.8125,0,.5,'door-frame');
  piece(-half,half,.4375,.53125,.40625,.65625,'door-frame');
  piece(-half,half,.53125,plateBottom,.4375,.65625,'rubber-carbon');
  const dogs=long?[-6.75,-4.5,-2.25,0,2.25,4.5,6.75]:[-4.4,-2.2,0,2.2,4.4];
  for(const a of dogs){
    piece(a-.21,a+.21,.125,.6875,0,.125,'door-frame');
    piece(a-.16,a+.16,.8125,.875,.10,.40,iron);
    p.lathe(xyz(a,.875,.24),.125,.09,h=>h<.035?.09:.057,'marine-brass',true);
    p.bar(xyz(a-.15,.94375,.24),xyz(a+.15,.94375,.24),.036,bright,true);
  }
  return p;
}

// Each interval is the missing steel between two jagged edges in a measured Z strip.
// With no missing interval the bearing sheet is continuous across that strip.
const breakRows:readonly (readonly [number,number,number,number])[]=[
  [-4.90625,-4.625,1.0,3.75],[-4.625,-4.3125,.375,4.75],
  [-4.3125,-4,.5,5.125],[-4,-3.625,.375,5.1875],
  [-3.625,-3.1875,-.75,5.25],[-3.1875,-2.8125,-.9375,5.3125],
  [-2.8125,-2.1875,-1.25,5.40625],[-2.1875,-1.6875,-1,6.3125],
  [-1.6875,-.875,-1.4375,6.6875],[-.875,.25,-1.125,6.4375],
  [.25,1.125,-1.5,6.8125],[1.125,2,-.9375,6.625],
  [2,2.875,-.625,6.875],[2.875,3.75,-.25,6.5625],
  [3.75,4,.3125,6.3125],[4,4.25,1.125,5.875],
  [4.25,4.5625,2.1875,5.4375],[4.5625,4.8125,3.375,4.6875],
];

// Two curled ends of the surviving hatch steel. Their cap is tangent to the container's
// underside. Both are cut back to the actual fracture rows rather than spanning the void.
const capZones=[
  {left:-.5,right:.8125,north:-5.5,south:-3.625},
  {left:5.125,right:6.25,north:-5.5,south:-2.5},
];
function capCovered(x:number,z:number){
  return capZones.some(b=>x>=b.left && x<=b.right && z>=b.north && z<b.south);
}

function hatchPlate(bay:number,broken:boolean){
  const p=new RoomParts(broken?`l0-hatch-torn-${bay}`:'l0-hatch-panel');
  const x0=broken?-7.5+bay*2.5:-1.25, x1=x0+2.5;
  const spans=(z:number):readonly (readonly [number,number])[]=>{
    const gap=broken?breakRows.find(row=>z>=row[0]&&z<row[1]):undefined;
    return gap?[[x0,Math.min(x1,gap[2])],[Math.max(x0,gap[3]),x1]]:[[x0,x1]];
  };
  const cuts=broken?Array.from(new Set([-5.5,...breakRows.map(row=>row[0]),breakRows[breakRows.length-1][1],
    ...capZones.map(b=>b.south),5.5])).sort((a,b)=>a-b):[-5.5,5.5];
  for(let i=0;i<cuts.length-1;i++){
    const z0=cuts[i],z1=cuts[i+1];
    for(const [a,b] of spans((z0+z1)/2)){
      if(b<=a) continue;
      p.block([a,plateBottom,z0],[b,skinY-U,z1],'door-frame');
      const finish=Math.min(b,x1-U);
      if(finish>a) p.block([a,skinY-U,z0],[finish,skinY,z1],'wall-rib');
      if(b<x1) p.block([Math.max(a,b-2*U),plateBottom,z0],[b,skinY,z1],'oxidized-steel');
      if(a>x0) p.block([a,plateBottom,z0],[Math.min(b,a+2*U),skinY,z1],'oxidized-steel');
    }
  }
  // Pairs of closely spaced web + cap flanges traverse each separate pontoon.
  for(const along of [.55,1.81]){
    const wx=snap(x0+along);
    let start:number|undefined;
    for(let i=0;i<cuts.length;i++){
      const z=(cuts[i]+cuts[i+1])/2;
      const solid=i<cuts.length-1&&(!broken||!capCovered(wx,z))&&spans(z).some(([a,b])=>wx-.09375>=a && wx+.09375<=b);
      if(solid&&start===undefined) start=cuts[i];
      if(!solid && start!==undefined) {
        const z0=Math.max(-5.4375,start),z1=Math.min(5.4375,cuts[i]);
        p.block([wx-U,skinY,z0],[wx+U,ribTop-2*U,z1],'door-frame');
        p.block([wx-.09375,ribTop-2*U,z0],[wx+.09375,ribTop,z1],iron);
        start=undefined;
      }
    }
  }
  // Recessed lifting sockets sit at the ends of each separately removable pontoon.
  for(const z of [-5.03,5.03]){
    const x=snap(x0+1.16);
    if((broken&&capCovered(x,z))||!spans(z).some(([a,b])=>a<x-.25 && b>x+.25)) continue;
    p.cbox([x-.22,skinY,z-.14],[x+.22,skinY+2*U,z+.14],U,'door-frame',true);
    p.carve([x-.15,skinY+U,z-.085],[x+.15,skinY+3*U,z+.085]);
    p.bar([x,skinY+2*U,z-.10],[x,skinY+2*U,z+.10],U,iron,true);
  }
  return p;
}

function hatchMark(n:1|2){
  const p=new RoomParts(`l0-hatch-mark-${n}`);
  p.cbox([-.48,skinY,-.78],[.48,skinY+2*U,.78],U,dark,true);
  const glyph=n===1?['010','110','010','010','111']:['111','001','111','100','111'];
  p.relief([-.3,skinY+2*U,-.5],[.3,skinY+3*U,.5],[0,2],
    (u,v)=>glyph[Math.floor((v+.5)/.2)][Math.floor((u+.3)/.2)]==='1','enamel-cream');
  return p;
}

/** Bent plate tongues narrow down each free edge. Their webs turn with the sheet. */
function foldedRibs(){
  const p=new RoomParts('l0-hatch-folds');
  function tongue(root:V3,tip:V3,width:number,sideAxis:0|2){
    const steps=12;
    for(let i=0;i<steps;i++){
      const t=i/steps,h=(i+1)/steps, blend=(k:number,s:number)=>root[k]+s*(tip[k]-root[k]);
      const x=blend(0,t),z=blend(2,t),x1=blend(0,h),z1=blend(2,h);
      const y=blend(1,t),y1=blend(1,h),w=width*(1-.70*t)/2;
      const dx=sideAxis===0?w:U, dz=sideAxis===2?w:U;
      p.block([Math.min(x,x1)-dx,Math.min(y,y1)-2*U,Math.min(z,z1)-dz],
        [Math.max(x,x1)+dx,Math.max(y,y1)+U,Math.max(z,z1)+dz],i>8?'oxidized-steel':'wall-rib');
    }
    p.bar([root[0],root[1]+U,root[2]],[tip[0],tip[1]+U,tip[2]],.064,iron,true);
  }
  tongue([6.66,skinY,.72],[6.02,2.03,.96],1.0,2); // east peeled upwards
  tongue([3.84,skinY,-4.95],[3.99,-.48,-4.36],.79,0);
  tongue([4.05,skinY,4.85],[4.33,-.34,4.10],.96,0);
  return p;
}

// Rotate after greedy meshing: the grid travels with the ISO shell, its corrugations and locks.
const tiltedAt:V3=[2.875,1.1875,-4.375];
const yaw=10*Math.PI/180, pitch=3*Math.PI/180;
const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
const capReference=skinY+.25;
const capHeight=(x:number,z:number)=>tiltedAt[1]-Math.tan(pitch)*((x-tiltedAt[0])*cy+(z-tiltedAt[2])*sy);
function capStrips(){
  const strips:{left:number;right:number;north:number;south:number}[]=[];
  for(const b of capZones){
    const cuts=[b.north,...breakRows.map(r=>r[0]).filter(z=>z>b.north && z<b.south),b.south];
    for(let i=0;i<cuts.length-1;i++){
      const north=cuts[i],south=cuts[i+1];
      const gap=breakRows.find(r=>north>=r[0] && north<r[1]);
      const pieces=gap?[[b.left,Math.min(b.right,gap[2])],[Math.max(b.left,gap[3]),b.right]]:[[b.left,b.right]];
      for(const [left,right] of pieces) if(right>left) strips.push({left,right,north,south});
    }
  }
  return strips;
}
function creasedSteel(){
  const p=new RoomParts('l0-hatch-creased-steel');
  for(const {left,right,north,south} of capStrips()){
    p.block([left,skinY,north],[right,capReference,south],'wall-rib',false);
    for(let x=left;x<right;x+=.25){
      const end=Math.min(x+.25,right);
      for(let z=north;z<south;z+=.25){
        const back=Math.min(z+.25,south);
        p.solids.push({min:[x,skinY,z],max:[end,capHeight(x,z),back]});
      }
    }
  }
  return p;
}
function tilt(x:number,y:number,z:number):V3 {
  const run=x*cp+y*sp;
  return [run*cy-z*sy,-x*sp+y*cp,run*sy+z*cy];
}
export function transformL0CargoMesh(key:string,mesh:VoxelMesh):VoxelMesh{
  if(key==='l0-hatch-creased-steel'){
    for(let i=0;i<mesh.positions.length;i+=3){
      const [x,y,z]=mesh.positions.subarray(i,i+3);
      mesh.positions[i+1]=skinY+(y-skinY)*(capHeight(x,z)-skinY)/(capReference-skinY);
      if(mesh.normals[i+1]>.5){
        mesh.normals[i]=sp*cy; mesh.normals[i+1]=cp; mesh.normals[i+2]=sp*sy;
      }
    }
    return mesh;
  }
  if(key!=='l0-hanging-freight') return mesh;
  for(const attributes of [mesh.positions,mesh.normals]) for(let i=0;i<attributes.length;i+=3){
    const v=tilt(attributes[i],attributes[i+1],attributes[i+2]);
    attributes[i]=v[0]; attributes[i+1]=v[1]; attributes[i+2]=v[2];
  }
  return mesh;
}
function tiltedBox(){
  const p=freight('coral','closed');
  p.model.id='l0-hanging-freight';
  p.solids=[];
  const corners:V3[]=[];
  for(const x of [-3,3])for(const y of [0,height])for(const z of [-1.25,1.25])corners.push(tilt(x,y,z));
  const lo=corners[0].map((_,i)=>Math.floor(Math.min(...corners.map(q=>q[i]))/U)*U);
  const hi=corners[0].map((_,i)=>Math.ceil(Math.max(...corners.map(q=>q[i]))/U)*U);

  // Project the closed body into narrow X/Z columns. Each column follows the pitched belly and
  // ends separately; the void beside and below the hanging half remains accessible.
  const step=4*U;
  const bearing=creasedSteel().solids;
  for(let x=lo[0];x<hi[0];x+=step){
    let previous:{bottom:number;top:number;z1:number}|undefined;
    for(let z=lo[2];z<hi[2];z+=step){
      let bottom=Infinity, top=-Infinity;
      for(const dx of [U/2,step-U/2])for(const dz of [U/2,step-U/2]){
        const run=(x+dx)*cy+(z+dz)*sy, lateral=-(x+dx)*sy+(z+dz)*cy;
        if(Math.abs(lateral)>1.25) continue;
        // Solve inverse rotation for -3 <= local X <= 3 and 0 <= local Y <= height.
        const lower=Math.max((run*cp-3)/sp,-run*sp/cp);
        const upper=Math.min((run*cp+3)/sp,(height-run*sp)/cp);
        if(upper<=lower) continue;
        bottom=Math.min(bottom,snap(lower)); top=Math.max(top,snap(upper));
      }
      if(top<=bottom){previous=undefined;continue;}
      // A column bordering the seat has a square underside. Trim its overhang back to
      // the bearing steel where the actual angled mesh already makes contact.
      const wx=x+tiltedAt[0],wz=z+tiltedAt[2];
      for(const seat of bearing){
        if(wx<seat.max[0] && wx+step>seat.min[0] && wz<seat.max[2] && wz+step>seat.min[2])
          bottom=Math.max(bottom,seat.max[1]-tiltedAt[1]);
      }
      if(top<=bottom){previous=undefined;continue;}
      if(previous && previous.bottom===bottom && previous.top===top && previous.z1===z){
        previous.z1+=step;
        p.solids[p.solids.length-1].max=[x+step,top,previous.z1];
      }else{
        p.solids.push({min:[x,bottom,z],max:[x+step,top,z+step]});
        previous={bottom,top,z1:z+step};
      }
    }
  }
  return p;
}

const sides=['north','south','west','east'] as const;
export const cargoModels:Record<string,()=>RoomParts>={};
for(const color of colors)for(const state of states) cargoModels[l0FreightKey(color,state)]=()=>freight(color,state);
for(const side of sides) cargoModels[`l0-coaming-${side}`]=()=>coaming(side);
cargoModels['l0-hatch-panel']=()=>hatchPlate(0,false);
for(let bay=2;bay<6;bay++) cargoModels[`l0-hatch-torn-${bay}`]=()=>hatchPlate(bay,true);
for(const n of [1,2] as const) cargoModels[`l0-hatch-mark-${n}`]=()=>hatchMark(n);
cargoModels['l0-hatch-folds']=foldedRibs;
cargoModels['l0-hatch-creased-steel']=creasedSteel;
cargoModels['l0-hanging-freight']=tiltedBox;

export function l0HatchPlacement(n:1|2):Placement[] {
  const parts:Placement[]=sides.map(side=>({key:`l0-coaming-${side}`,at:[0,0,0]}));
  for(let bay=0;bay<6;bay++){
    const torn=n===2&&bay>=2;
    parts.push(torn?{key:`l0-hatch-torn-${bay}`,at:[0,0,0]}:
      {key:'l0-hatch-panel',at:[-6.25+bay*2.5,0,0]});
  }
  parts.push({key:`l0-hatch-mark-${n}`,at:[-6.32,0,2.75]});
  if(n===2)parts.push({key:'l0-hatch-folds',at:[0,0,0]},{key:'l0-hatch-creased-steel',at:[0,0,0]},
    {key:'l0-hanging-freight',at:tiltedAt});
  return parts;
}
