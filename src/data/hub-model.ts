import { RoomParts } from './room-models.ts';
import { LOBBY_LIGHTS, LOBBY_MOUNTS, LOBBY_SEA } from './lobby-layout.ts';
import { box, ell, type V3 } from './voxel-shapes.ts';

const red='survey-red',coal='survey-basalt',white='survey-white',tin='survey-silver',gold='survey-yellow',
  glass='survey-glass',green='survey-teal',aqua='survey-cyan';
function hull(p:RoomParts){
  // Each strake steps in towards the keel; the working deck is flush at Y=0.
  for(let i=0;i<9;i++){
    const t=i/8,w=4.78+1.22*t,z=6.46+.54*t;
    p.cbox([-w,-2.91+i*.31,-z],[w,-2.59+i*.31,z],.56,i<2?coal:i===7?white:red,true);
  }
  p.cbox([-6,-.12,-7],[6,0,7],.55,coal,true);
  for(const x of [-3,3])p.relief([x-.038,0,-5.2],[x+.038,.038,6.12],[0,2],(_,v)=>Math.abs(v%1.2)<.39,tin);
  for(const x of [-4.8,4.8])for(const z of [-4,0,4]){
    p.block([x-.52,0,z-.13],[x+.52,.035,z+.13],tin,false);
    p.relief([x-.49,.03,z-.10],[x+.49,.066,z+.10],[0,2],u=>Math.cos(u*46)>.1,coal);
  }
}
function bridge(p:RoomParts){
  p.cbox([-5.5,.0,-10.0],[5.5,2.15,-6.30],.48,white,true);
  p.cbox([-5.14,2.15,-9.78],[5.14,3.86,-6.48],.42,white,true);
  for(let i=-3;i<=3;i++){
    const x=i*1.33;
    p.cbox([x-.62,2.58,-6.50],[x+.62,3.61,-6.42],.12,coal);
    p.cbox([x-.54,2.67,-6.42],[x+.54,3.52,-6.36],.09,glass);
    p.bar([x-.40,2.81,-6.34],[x+.20,3.34,-6.34],.037,tin);
  }
  p.cbox([-5.38,3.85,-9.98],[5.38,4.04,-6.28],.34,red,true);
  p.block([-5.06,1.42,-6.31],[5.06,1.62,-6.24],red,false);
  for(const x of [-3.8,3.8]){p.cbox([x-.57,.02,-6.34],[x+.57,1.99,-6.17],.12,tin,true);
    p.drum(2,[x,1.40,-6.15],.27,.038,glass);p.bar([x+.28,.78,-6.10],[x+.28,1.05,-6.10],.041,coal);}
  p.spike([0,4,-8.52],[0,6.45,-8.52],.18,.08,white,true);
  p.rbox([-1.64,5.44,-8.69],[1.64,5.67,-8.35],.08,tin,true);
}
function side(p:RoomParts,s:number){
  const x=s*5.79,xi=s*3.90;
  p.block([x-.11,0,-5.80],[x+.11,3.25,1.62],white,true);
  p.block([x-.14,.32,-5.8],[x+.14,.59,1.62],red,false);
  for(const z of [1.65,5.59]){
    p.block([x-.12,0,z-.13],[x+.12,3.21,z+.13],coal,true);
    p.bar([x,2.21,z],[xi,3.12,z],.095,tin,true);
    p.bar([x,3.13,z],[xi,3.13,z],.13,coal,true);
  }
  p.cbox([Math.min(x,xi)-.16,3.24,1.40],[Math.max(x,xi)+.16,3.40,5.83],.19,white,true);
  p.block([xi-.07,3.19,1.58],[xi+.07,3.34,5.66],red,false);
  for(const z of [2.26,4.91,6.43]){
    p.drum(1,[x,.52,z],.0625,.52,tin,true);
  }
  for(const y of [.59,1.02])p.bar([x,y,1.67],[x,y,6.45],.042,tin,true);
}
function contracts(p:RoomParts){
  p.cbox([5.49,.74,-4.35],[5.66,2.86,.04],.11,coal,true);
  p.block([5.44,.88,-4.16],[5.50,2.72,-.14],tin,false);
  p.block([5.40,1.13,-3.90],[5.45,2.56,-1.47],'survey-sea',false);
  // White bathymetric contours and two pinned survey waypoints.
  p.relief([5.35,1.17,-3.86],[5.40,2.52,-1.50],[2,1],(u,v)=>Math.cos(18*(v+.19*Math.sin(u*3.1)))>.90,aqua);
  for(const [y,z] of [[1.65,-3.1],[2.18,-2.21]])p.drum(0,[5.31,y,z],.072,.041,gold);
  for(let i=0;i<3;i++){p.block([5.38,1.12+i*.46,-1.23],[5.44,1.50+i*.46,-.38],white,false);
    p.block([5.34,1.38+i*.46,-1.13],[5.40,1.43+i*.46,-.68],red,false);}
  p.bar([5.52,2.86,-2.20],[5.04,3.10,-2.20],.072,coal,true);
  p.cbox([4.91,2.94,-2.77],[5.19,3.11,-1.63],.058,coal,true);
  p.block([4.97,2.90,-2.66],[5.14,2.95,-1.74],white,false);
}
function equipment(p:RoomParts){
  p.cbox([-5.67,1.03,-5.38],[-5.51,2.91,1.51],.10,coal,true);
  for(const m of LOBBY_MOUNTS){
    const y=(m.min[1]+m.max[1])/2,z=(m.min[2]+m.max[2])/2;
    p.block([-5.52,y-.062,z-.12],[-5.33,y+.062,z+.12],tin,false);
  }
  p.cbox([-5.62,.83,-5.36],[-4.60,1.00,1.38],.07,tin,true);
  for(const z of [-4.95,-2.08,.98])p.rbox([-5.50,0,z-.27],[-4.73,.84,z+.27],.065,coal,true);
  for(let i=0;i<3;i++)p.block([-4.71,.21+i*.20,-4.98],[-4.64,.25+i*.20,-4.73],tin,false);
  // Upright pressure suit on its own plinth at the forward end of the bench.
  const z=-5.53,x=-4.01;
  p.drum(1,[x,.08,z],.49,.08,coal,true);
  for(const d of [-1,1]){
    p.bar([x+d*.16,.17,z],[x+d*.13,.90,z],.112,coal,true);
    p.bar([x+d*.27,1.36,z],[x+d*.38,.83,z+.08],.10,gold,true);
  }
  p.rbox([x-.28,.80,z-.18],[x+.28,1.46,z+.18],.11,gold,true);
  p.drum(1,[x,1.49,z],.235,.07,coal,true);
  p.model.shapes.push(ell([x,1.72,z],[.24,.25,.24],gold),ell([x+.065,1.72,z+.082],[.205,.165,.19],glass));
  p.solids.push({min:[x-.24,1.49,z-.24],max:[x+.24,1.97,z+.24]});
}
function arcade(p:RoomParts){
  const z=3.44;
  p.cbox([4.60,0,z-.87],[5.57,.23,z+.87],.12,coal,true);
  p.cbox([4.77,.23,z-.77],[5.52,2.69,z+.77],.09,green,true);
  for(const d of [-1,1]){
    const edge=z+d*.77;
    p.cbox([4.45,.22,edge-.065],[5.52,2.65,edge+.065],.075,coal,true);
    p.bar([4.45,1.30,edge],[4.62,2.48,edge],.052,aqua);
  }
  p.cbox([4.60,1.26,z-.68],[4.79,2.37,z+.68],.09,tin,true);
  p.carve([4.55,1.37,z-.58],[4.73,2.25,z+.58]);
  p.block([4.71,1.38,z-.57],[4.77,2.24,z+.57],green,false);
  p.cbox([4.32,.99,z-.76],[5.16,1.19,z+.76],.09,coal,true);
  for(const d of [-1,1])p.drum(1,[4.51,1.23,z+d*.47],.105,.05,d<0?gold:red,true);
  p.cbox([4.46,2.40,z-.69],[5.20,2.64,z+.69],.079,gold,true);
  for(let i=-2;i<=2;i++)p.drum(0,[4.43,2.52,z+i*.21],.048,.031,white);
  p.block([4.73,.49,z-.27],[4.82,.64,z+.27],coal,false);
}
function dna(p:RoomParts){
  const x=-4.76,z=3.42;
  for(const y of [.02,2.50]){
    p.lathe([x,y,z],.36,.78,h=>h<.08?.72:h<.26?.78:.69,coal,true);
    p.ring(1,[x,y+.24,z],.747,.045,aqua);
  }
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,c=Math.cos(a),s=Math.sin(a);
    if(i%3===0)p.bar([x+.64*c,.34,z+.64*s],[x+.64*c,2.54,z+.64*s],.054,tin,true);
    // Sparse reflected arcs reveal the liquid boundary without hiding the helix.
    if(i%3===1)for(const y of [.53,2.34])p.bar([x+.64*c,y,z+.64*s],[x+.64*Math.cos(a+.32),y,z+.64*Math.sin(a+.32)],.032,aqua);
  }
  const at=(n:number,d:number):V3=>[x+.31*Math.cos(n*.34+d),.39+n*.065,z+.31*Math.sin(n*.34+d)];
  for(let n=0;n<32;n++){
    for(const d of [0,Math.PI])p.bar(at(n,d),at(n+1,d),.060,d?aqua:'survey-sea');
    if(n%3===0)p.bar(at(n,0),at(n,Math.PI),.04,white);
  }
  p.solids.push({min:[x-.62,.37,z-.62],max:[x+.62,2.50,z+.62]});
  p.rbox([-4.29,.16,4.06],[-3.82,.89,4.62],.09,coal,true);
  p.block([-4.26,.89,4.10],[-3.88,.95,4.54],green);
  for(const y of [.21,.34])p.bar([x,y,3.98],[-4.07,y,4.25],.072,tin,true);
}
function crane(p:RoomParts){
  for(const x of [-5.32,5.32]){
    for(const z of [4.53,6.57]){
      p.cbox([x-.33,0,z-.38],[x+.33,.40,z+.38],.10,coal,true);
      p.drum(0,[x,.39,z],.24,.32,tin,true);
      p.spike([x,.44,z],[x*.84,5.39,8.50],.255,.198,red,true);
    }
    p.bar([x,.53,4.26],[x*.945,2.40,6.10],.16,coal,true);
    p.bar([x*.945,2.40,6.10],[x*.907,3.77,7.22],.091,tin,true);
  }
  p.cbox([-4.73,5.24,8.23],[4.73,5.68,8.77],.12,red,true);
  for(const x of [-1.58,1.58]){
    p.drum(0,[x,5.08,8.50],.28,.24,coal,true);
    for(const d of [-1,1]){
      p.bar([x+d*.10,5.07,8.50],[x+d*.10,3.35,8.50],.032,tin);
      p.bar([x+d*.10,3.35,8.50],[x,2.53,8.50+d*.49],.041,coal);
    }
  }
  p.cbox([1.48,0,5.15],[2.15,1.02,5.94],.11,coal,true);
  p.block([1.51,1.01,5.20],[2.11,1.08,5.89],red);
  p.drum(1,[1.76,1.14,5.59],.105,.07,gold,true);
}
export const HUB_CHUNKS=[
  ['hull',hull],['bridge',bridge],['port',(p:RoomParts)=>side(p,-1)],['starboard',(p:RoomParts)=>side(p,1)],
  ['contracts',contracts],['equipment',equipment],['arcade',arcade],['dna',dna],['crane',crane],
] as const;
export function hubPart(index:number){
  const [id,build]=HUB_CHUNKS[index],p=new RoomParts('hub-'+id);
  build(p);
  if(index===0)p.model.lights=LOBBY_LIGHTS;
  return p;
}
export function seaModel(){
  const {height,halfExtent:r}=LOBBY_SEA;
  const model=new RoomParts('hub-sea').model;
  model.unit=1;model.pivot=[0,-height+.5,0];model.shapes=[box([-r,0,-r],[r,0,r],'survey-sea')];
  for(let i=0;i<180;i++){
    const x=Math.round(Math.sin(i*3.43)*r),z=Math.round(Math.cos(i*1.79)*r);
    if(Math.abs(x)+Math.abs(z)>18)model.shapes.push(box([x,0,z],[x+1+i%5,0,z],i%3?'survey-sea':'survey-cyan'));
  }
  return model;
}
