import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const frame = 'super-trim', steel = 'marine-steel', brass = 'marine-brass', rubber = 'rubber-carbon';
const paper = 'file-paper', orange = 'recorder-orange', porcelain = 'wash-porcelain';

// Furniture dimensions are whole 1/32 m cells. Each work face is local +Z.
function station(p:RoomParts, x:number, z:number, turn:0|1|3=0) {
  const at = (a:number,y:number,b:number):V3 => [
    (x+(turn===0?a:turn===1?-b:b))*U, y*U, (z+(turn===0?b:turn===1?a:-a))*U,
  ];
  function bounds(a:number,y:number,b:number,c:number,h:number,d:number):[V3,V3] {
    const l=at(a,y,b), r=at(c,h,d);
    return [[Math.min(l[0],r[0]),l[1],Math.min(l[2],r[2])],[Math.max(l[0],r[0]),r[1],Math.max(l[2],r[2])]];
  }
  return {
    at, bounds,
    plate(a:number,y:number,b:number,c:number,h:number,d:number,paint:string) {
      p.block(...bounds(a,y,b,c,h,d),paint);
    },
    bevel(a:number,y:number,b:number,c:number,h:number,d:number,paint:string,r=1) {
      p.cbox(...bounds(a,y,b,c,h,d),r*U,paint,true);
    },
    round(a:number,y:number,b:number,c:number,h:number,d:number,paint:string,r:number) {
      p.rbox(...bounds(a,y,b,c,h,d),r*U,paint,true);
    },
    disc(axis:0|1|2,a:number,y:number,b:number,r:number,half:number,paint:string) {
      p.drum(turn && axis!==1 ? (axis===0?2:0) : axis,at(a,y,b),r*U,half*U,paint,true);
    },
    rod(a:V3,b:V3,r:number,paint:string) { p.bar(at(...a),at(...b),r*U,paint,true); },
    rim(axis:0|1|2,a:number,y:number,b:number,r:number,t:number,paint:string) {
      p.ring(turn && axis!==1 ? (axis===0?2:0) : axis,at(a,y,b),r*U,t*U,paint,true);
    },
    turned(a:number,y:number,b:number,h:number,r:number,profile:(v:number)=>number,paint:string) {
      p.lathe(at(a,y,b),h*U,r*U,v=>profile(v/U)*U,paint,true);
    },
  };
}
type Station = ReturnType<typeof station>;

function archiveCabinet(s:Station, drawers:boolean) {
  const {plate,bevel,disc}=s;
  bevel(-12,0,-9,12,4,9,frame);
  bevel(-13,4,-10,13,drawers?48:69,10,'archive-green');
  if(drawers){
    for(let i=0;i<4;i++){
      const y=5+i*10, front=i===2?19:11;
      if(i===2){
        plate(-11,y,10,11,y+1,front,frame);
        for(const a of [-11,10]) plate(a,y,10,a+1,y+6,front,'archive-face');
        for(let b=11;b<front;b+=2) plate(-9,y+1,b,9,y+8,b+1,paper);
      }
      bevel(-12,y,front-1,12,y+9,front+1,'archive-face');
      plate(-4,y+4,front+1,4,y+6,front+2,brass);
    }
  }else{
    for(const a of [-12,1]){
      bevel(a,6,10,a+11,67,12,'archive-face');
      plate(a+2,53,12,a+9,57,13,brass);
      plate(a+3,54,13,a+8,56,14,paper);
      for(const y of [13,16,19]) plate(a+2,y,12,a+9,y+1,13,frame);
    }
    disc(2,-3,36,13,1.5,1,brass);
    plate(2,30,12,4,38,14,steel);
  }
}

function archive(p:RoomParts) {
  for(const x of [-66,-38,-10]) archiveCabinet(station(p,x,-43),false);
  for(const z of [-9,21]) archiveCabinet(station(p,-77,z,3),true);
  const safe=station(p,74,20,1);
  safe.bevel(-17,0,-12,17,5,12,frame);
  safe.bevel(-18,5,-13,18,45,13,'locker-blue',2);
  safe.bevel(-16,7,13,16,43,15,frame);
  safe.bevel(-14,9,15,14,41,17,'locker-blue');
  safe.disc(2,3,28,18,5,1,rubber);
  safe.disc(2,3,28,20,3,1,brass);
  safe.rod([-9,23,20],[-2,20,20],1.4,steel);
  for(const y of [13,33]) safe.disc(1,15,y,15,2,4,steel);

  // Voyage data capsule on resilient mounts, inside an open shipping cage.
  const cage=station(p,72,-29,1);
  cage.bevel(-20,0,-14,20,5,14,frame);
  for(const a of [-17,17]) for(const b of [-11,11]){
    cage.disc(1,a,7,b,2,2,rubber);
    cage.plate(a-1,9,b-1,a+1,43,b+1,steel);
  }
  for(const a of [-17,16]) cage.plate(a,42,-12,a+2,44,12,frame);
  for(const b of [-12,10]) cage.plate(-18,42,b,18,44,b+2,frame);
  cage.bevel(-18,9,-12,18,13,12,'locker-blue');
  for(const a of [-9,9]) cage.bevel(a-3,13,-9,a+3,19,9,rubber);
  cage.disc(0,0,25,0,10,15,orange);
  for(const a of [-15,-10,10,15]) cage.disc(0,a,25,0,10.5,1,a===-10||a===10?paper:orange);
  cage.bevel(-9,12,12,9,18,14,brass);
  for(const a of [-6,-3,1,5]) cage.plate(a,14,14,a+1,16,15,frame);

  const desk=station(p,10,-15);
  for(const a of [-23,21]) for(const b of [-9,8]) desk.plate(a,0,b,a+2,27,b+2,frame);
  desk.plate(-23,6,-9,23,9,-7,frame);
  desk.bevel(-26,26,-12,26,30,12,'wood-walnut');
  desk.plate(-25,30,-11,25,31,11,'table-oak');
  desk.plate(-22,31,-7,4,32,9,'chart-water');
  p.relief(desk.at(-22,32,-7),desk.at(4,33,9),[0,2],
    (x,z)=>Math.abs(z-.07*Math.sin(14*x)-.23*x)<.03,'archive-green');
  for(const a of [-22,4]) desk.disc(2,a,33,1,2,8,paper);
  desk.bevel(8,31,0,22,34,9,'overall-navy');
  desk.plate(9,32,9,21,33,10,paper);
  desk.disc(1,17,32,-7,4,1,frame);
  desk.rod([17,33,-7],[18,44,-7],1.1,brass);
  desk.rod([18,44,-7],[12,47,-6],1.1,brass);
  p.spike(desk.at(12,47,-6),desk.at(10,43,-4),2*U,5*U,'archive-face',true);

  const chair=station(p,21,7);
  for(const [a,b] of [[0,-8],[8,-3],[5,7],[-5,7],[-8,-3]]){
    chair.disc(0,a,2,b,2,1.5,rubber);
    chair.rod([a,3,b],[a,5,b],1,steel);
    chair.rod([a,5,b],[0,6,0],1.1,steel);
  }
  chair.disc(1,0,8,0,2.5,3,rubber);
  chair.disc(1,0,12,0,1.5,2,steel);
  chair.round(-8,14,-7,8,18,7,'overall-navy',2);
  chair.rod([0,15,5],[0,22,8],1.4,steel);
  chair.round(-7,21,7,7,29,10,'overall-navy',2);
}

function rack(s:Station,half:number,wall:number) {
  // The back edge is -11. The tie plates stop on the inside face of the bulkhead.
  for(const a of [-half,half-2]) for(const b of [-11,9]){
    s.plate(a,0,b,a+2,98,b+2,frame);
    s.bevel(a-1,0,b-1,a+3,2,b+3,steel);
  }
  for(const y of [6,32,58,84]){
    s.plate(-half,y,-11,half,y+2,11,'locker-blue');
    s.plate(-half,y-2,10,half,y,11,steel);
    for(const a of [-half+4,half-9]) s.plate(a,y-2,11,a+5,y,12,'deck-line-yellow');
  }
  for(const a of [-half+1,half-1]){
    s.plate(a-2,89,wall,a+2,97,wall+1,steel);
    s.rod([a,95,wall+2],[a,91,-10],1.25,'galvanized-pipe');
    s.plate(a-2,96,-11,a+2,98,11,'locker-blue');
  }
  s.rod([-half+2,10,-10],[half-2,81,-10],1,'galvanized-pipe');
}
function carton(s:Station,x:number,y:number,z:number,w:number,h:number,d:number,paint:string,label:string) {
  s.bevel(x,y,z,x+w,y+h,z+d,paint);
  const mid=x+Math.floor(w/2);
  s.plate(mid-1,y+h,z,mid+1,y+h+1,z+d,label);
  s.plate(x+2,y+2,z+d,x+w-2,y+5,z+d+1,label);
}
function helmet(s:Station,x:number,y:number,z:number,paint:string) {
  s.disc(1,x,y+1,z,6,1,paint);
  s.turned(x,y+2,z,5,5,t=>Math.sqrt(Math.max(0,25-t*t)),paint);
  s.bevel(x-1,y+5,z-3,x+1,y+7,z+3,paint);
}
function piston(s:Station,x:number,y:number) {
  // Eye and shank of the connecting rod are visible under the stepped crown.
  s.rim(2,x,y+5,1,4,1.5,'cast-iron');
  s.bevel(x-2,y+8,-1,x+2,y+15,3,steel);
  s.turned(x,y+13,0,9,8,t=>t<2?6:8,steel);
  for(const dy of [17,20]) s.disc(1,x,y+dy,0,8,.6,frame);
  s.disc(2,x,y+15,6,2,1,'cast-iron');
}
function flangeValve(s:Station,x:number,y:number) {
  s.bevel(x-6,y,-5,x+6,y+3,5,frame);
  s.disc(0,x,y+8,0,6,9,'cast-iron');
  for(const dx of [-10,10]){
    s.disc(0,x+dx,y+8,0,8,1.5,'galvanized-pipe');
    for(const dy of [-4,4]) for(const b of [-4,4])
      s.disc(0,x+dx+Math.sign(dx)*1.5,y+8+dy,b,1,1,brass);
  }
  s.disc(1,x,y+14,0,4,2,brass);
  s.disc(1,x,y+18,0,1.5,2,steel);
  s.rim(1,x,y+21,0,6,1,'hull-rudder');
  s.rod([x-5,y+21,0],[x+5,y+21,0],1,'hull-rudder');
}
function spool(s:Station,x:number,y:number,r:number) {
  s.bevel(x-11,y,-7,x+11,y+2,7,frame);
  s.disc(0,x,y+r+2,0,r-2,9,rubber);
  for(const dx of [-10,10]) s.disc(0,x+dx,y+r+2,0,r,1.2,'locker-blue');
  for(const dx of [-7,-4,-1,2,5,8]) s.rim(0,x+dx,y+r+2,0,r-2,1.1,'cast-iron');
  s.disc(0,x,y+r+2,0,2.5,12,steel);
}
function pumpCase(s:Station,x:number,y:number) {
  s.bevel(x,y,-9,x+23,y+14,9,'archive-green');
  s.bevel(x-1,y+12,-9,x+24,y+15,9,'archive-face');
  for(const dx of [3,17]){
    s.plate(x+dx,y+5,9,x+dx+3,y+13,10,steel);
    s.plate(x+dx,y+9,10,x+dx+3,y+11,11,brass);
  }
  s.plate(x+7,y+4,9,x+15,y+8,10,paper);
  s.rod([x+8,y+16,0],[x+15,y+16,0],1,frame);
}
function palletBase(s:Station) {
  for(const x of [-19,-2,15]) s.plate(x,0,-11,x+4,4,11,'wood-walnut');
  for(let x=-20;x<20;x+=8) s.plate(x,4,-13,x+7,6,13,'table-oak');
  s.plate(19,4,-13,20,6,13,'table-oak');
}
function westTools(s:Station) {
  // Cantilever saddles carry two hollow tubes and a stepped spare propeller shaft.
  for(const a of [-19,16]){
    s.plate(a,67,-13,a+3,101,-11,frame);
    for(const y of [72,91]){
      s.plate(a,y,-11,a+3,y+2,4,steel);
      s.rod([a+1,y-5,-10],[a+1,y,3],1,steel);
      s.plate(a,y+2,3,a+3,y+5,5,'deck-line-yellow');
    }
  }
  for(const b of [-7,0]){
    s.disc(0,0,77,b,3,22,'galvanized-pipe');
    s.disc(0,22,77,b,2,.6,frame);
  }
  s.disc(0,0,96,-3,3,22,steel);
  for(const a of [-11,8]) s.disc(0,a,97,-3,4,3,'cast-iron');
  s.bevel(-22,34,-13,22,65,-11,'locker-blue');
  for(const a of [-14,-3]){
    s.plate(a-1,38,-10,a+2,54,-8,steel);
    s.rim(2,a,39,-9,2,1,steel);
    s.rod([a,53,-9],[a-3,56,-9],1.4,steel);
    s.rod([a,53,-9],[a+3,56,-9],1.4,steel);
    s.rod([a-3,56,-9],[a-3,60,-9],1.4,steel);
    s.rod([a+3,56,-9],[a+3,60,-9],1.4,steel);
    s.plate(a-1,56,-11,a+1,58,-8,brass);
  }
  s.rod([6,58,-9],[18,58,-9],1.4,steel);
  s.rod([12,43,-9],[12,61,-9],1,brass);
  for(const a of [6,18]){
    s.rod([a,58,-9],[a,46,-9],1.2,steel);
    s.rod([a,46,-9],[(a+12)/2,44,-9],1.2,steel);
  }
  s.plate(11,57,-11,14,59,-8,brass);
}
function stores(p:RoomParts) {
  const heavy=station(p,3,-44);
  rack(heavy,64,-16);
  for(const x of [-51,-31,-11]) piston(heavy,x,8);
  for(const x of [14,41]) flangeValve(heavy,x,8);
  for(const x of [-58,-31]) pumpCase(heavy,x,34);
  for(const x of [12,41]) spool(heavy,x,34,9);
  for(const x of [-47,-16]) flangeValve(heavy,x,60);
  for(const x of [5,32]) pumpCase(heavy,x,60);
  for(const x of [-58,-28,5,32]) carton(heavy,x,86,-8,24,13,16,'table-oak',paper);

  const west=station(p,-78,-23,3);
  rack(west,27,-14);
  for(const x of [-13,13]) spool(west,x,8,9);
  for(const x of [-14,12]) piston(west,x,34);
  for(const x of [-24,2]) pumpCase(west,x,60);
  for(const x of [-23,2]) carton(west,x,86,-8,20,11,16,'locker-blue',paper);
  westTools(station(p,-79,31,3));

  const pallet=station(p,-44,-8);
  palletBase(pallet);
  for(const a of [-10,9]){
    pallet.turned(a,6,0,23,9,t=>t<2||t>20?9:8,'galvanized-pipe');
    const at=pallet.at(a,6,0);
    p.carve(...pallet.bounds(a-6,7,-6,a+6,30,6),q=>Math.hypot(q[0]-at[0],q[2]-at[2])<6*U);
  }
  const crate=station(p,-65,35);
  crate.bevel(-18,0,-15,18,23,15,'wood-walnut');
  for(let a=-18;a<18;a+=6) crate.plate(a,2,15,a+5,21,16,'table-oak');
  for(const y of [1,17]) crate.plate(-18,y,16,18,y+3,18,'stash-pine');
  crate.plate(-6,8,16,6,13,17,paper);
  pumpCase(crate,-12,23);
  // A hoist between frame stations. Short ceiling shoes hold the I-section clear of the lamp.
  const hoist=station(p,-28,-17);
  for(const a of [-12,23]) hoist.bevel(a-3,116,-4,a+3,120,4,steel);
  hoist.plate(-16,114,-4,28,116,4,frame);
  hoist.plate(-16,110,-1,28,114,1,'galvanized-pipe');
  hoist.plate(-16,108,-4,28,110,4,frame);
  for(const b of [-4,4]) hoist.disc(2,1,111,b,3,1,rubber);
  hoist.bevel(-5,96,-4,7,108,4,'safety-yellow',2);
  hoist.disc(2,1,101,4,4,1,frame);
  for(const a of [-2,4]) for(let i=0;i<7;i++) hoist.rim(i%2?0:2,a,95-i*3,1,2,0.85,steel);
  hoist.rim(2,1,75,1,3,1,brass);
  p.carve(...hoist.bounds(2,75,-1,6,79,3));

  const shelves=station(p,76,9,1);
  rack(shelves,38,-16);
  for(const a of [-34,-16]){
    carton(shelves,a,8,-8,16,13,15,paper,'chart-water');
    shelves.plate(a+3,21,-3,a+11,22,2,frame);
    shelves.bevel(a+4,22,-2,a+10,25,1,paper);
  }
  for(const a of [4,20]){
    carton(shelves,a,8,-8,14,10,16,'supply-berry',paper);
    carton(shelves,a,19,-8,14,8,16,'cargo-blue',paper);
    // A pleated oil-filter sample and keeper cap identify the replacement cartridges.
    shelves.disc(0,a+6,29,0,2,4,'frost-ice');
    for(const dx of [2,5,8,10]) shelves.disc(0,a+dx,29,0,2.5,.6,'cast-iron');
  }
  for(let i=0;i<7;i++){
    const a=-31+i*10,paint=i<3?'med-green':i<5?'cargo-blue':'oil-can';
    shelves.round(a-4,34,-5,a+4,48,4,paint,2);
    shelves.disc(1,a-1,49,-1,2,1,paper);
    shelves.rod([a+3,48,-2],[a+3,51,-2],1,paint);
    shelves.rod([a+3,51,-2],[a,51,-2],1,paint);
    shelves.plate(a-2,39,4,a+3,44,5,paper);
  }
  for(const a of [-32,-13]){
    for(let i=0;i<4;i++) shelves.bevel(a,60+i*3,-7,a+16,63+i*3,7,i===2?orange:'overall-navy');
  }
  for(const a of [11,27]) helmet(shelves,a,60,0,'deck-line-yellow');
  carton(shelves,-34,86,-8,24,13,16,'cargo-blue',paper);
  for(const a of [-7,15]){
    carton(shelves,a,86,-8,19,8,15,'table-oak','archive-face');
    carton(shelves,a,95,-7,18,6,14,'supply-berry',paper);
    shelves.bevel(a+5,101,-3,a+11,103,3,'overall-navy');
    for(const dx of [5,7,9,11]) shelves.plate(a+dx,101,2,a+dx+1,103,5,'overall-navy');
    shelves.plate(a+3,101,0,a+5,103,3,'overall-navy');
  }

  const wrapped=station(p,42,-7);
  palletBase(wrapped);
  for(const y of [6,16,26]){
    for(const a of [-18,1]) carton(wrapped,a,y,-11,17,9,22,'table-oak',paper);
  }
  for(const y of [10,23,31]){
    for(const a of [-19,18]) wrapped.plate(a,y,-12,a+1,y+2,12,'packing-film');
    for(const b of [-12,11]) wrapped.plate(-19,y,b,19,y+2,b+1,'packing-film');
  }
  wrapped.plate(-7,16,12,5,22,13,paper);
}

function locker(s:Station,open:boolean) {
  const {plate,bevel}=s;
  bevel(-15,0,-8,15,4,8,frame);
  plate(-16,4,-9,16,65,-7,'locker-blue');
  for(const a of [-16,-1,14]) plate(a,4,-7,a+2,65,9,'locker-blue');
  for(const y of [4,49,63]) plate(-16,y,-8,16,y+2,9,'locker-blue');
  for(const a of [-15,1]){
    if(open && a===-15){
      // A cracked-open leaf in four adjoining steps leaves the hanging rail visible.
      for(let i=0;i<5;i++) bevel(a+i,6,9+i*2,a+i+2,63,12+i*2,'locker-blue');
      plate(a+4,29,19,a+7,34,21,brass);
      s.rod([-14,46,0],[-2,46,0],1,steel);
      s.rod([-8,46,0],[-8,42,0],1,brass);
      s.rod([-13,39,0],[-8,42,0],1,brass);
      s.rod([-8,42,0],[-3,39,0],1,brass);
      bevel(-13,25,-1,-3,40,3,'overall-navy');
      for(const leg of [-13,-7]) bevel(leg,10,-1,leg+4,26,3,'overall-navy');
      for(const arm of [-14,-4]) bevel(arm,28,1,arm+3,39,4,orange);
      plate(-13,35,3,-3,37,4,'deck-line-yellow');
      helmet(s,-8,51,0,orange);
    }else{
      bevel(a,6,9,a+14,63,11,'locker-blue');
      for(const y of [12,15,18,54,57]) plate(a+2,y,11,a+12,y+1,12,frame);
      plate(a+3,46,11,a+11,49,12,paper);
      plate(a+2,29,11,a+4,36,13,brass);
    }
  }
}

function washroom(p:RoomParts) {
  const wc=station(p,0,0);
  // Stainless feet, opaque privacy panels and two doors parked at different angles.
  for(const x of [-84,-48,-12]){
    for(const z of [-50,-4]) wc.plate(x-1,0,z-1,x+2,7,z+2,steel);
    wc.bevel(x-1,6,-53,x+2,65,-2,'partition-aqua');
    wc.plate(x-1,64,-53,x+2,66,-2,steel);
  }
  for(const [i,x] of [-66,-30].entries()){
    const s=station(p,x,-36);
    s.turned(0,0,4,8,6,t=>t<2?6:4,porcelain);
    s.round(-8,7,-4,8,16,14,porcelain,4);
    s.round(-9,14,-5,9,17,15,'super-white',4);
    const center=s.at(0,0,5);
    p.carve(...s.bounds(-6,11,-2,6,18,12),q=>((q[0]-center[0])/(6*U))**2+((q[2]-center[2])/(7*U))**2<1);
    s.round(-8,15,-13,8,28,-6,porcelain,2);
    s.plate(-9,28,-14,9,30,-5,'super-white');
    s.rod([0,16,-10],[0,7,-10],1.5,'copper-pipe');
    s.plate(4,25,-6,7,27,-4,brass);
    s.rod([-16,23,6],[-13,23,6],1,steel);
    s.disc(0,-12,23,6,3,2,paper);
    // Hinge knuckles stay on the partition stile, slim steps follow the angled leaf.
    for(const y of [12,50]) s.disc(1,-16,y,33,1.5,2,brass);
    const stride=i===0?2:3;
    for(let j=0;j<7;j++){
      const a=-16+j*stride, b=33-j*(i===0?3:2);
      s.bevel(a,7,b-2,a+stride+1,57,b+2,'partition-aqua');
    }
    s.disc(2,-16+6*stride,32,34-6*(i===0?3:2),1.5,1,brass);
  }
  const urinal=station(p,-10,-23,3);
  urinal.bevel(-6,20,0,6,44,2,steel);
  urinal.round(-7,20,2,7,38,5,porcelain,3);
  urinal.round(-7,18,3,7,25,12,porcelain,3);
  p.carve(...urinal.bounds(-4,22,5,4,26,10));
  urinal.rod([0,36,4],[0,47,4],1,'copper-pipe');
  urinal.disc(2,0,43,4,2,1,brass);

  // Two separate basins and foot valves on a single welded stand against the north bulkhead.
  const sink=station(p,47,-43);
  for(const a of [-26,24]) for(const b of [-9,8]) sink.plate(a,0,b,a+2,25,b+2,steel);
  sink.bevel(-27,21,-11,27,24,11,'locker-blue');
  for(const a of [-27,-1,25]) sink.plate(a,24,-11,a+2,30,11,steel);
  for(const b of [-11,9]) sink.bevel(-27,24,b,27,30,b+2,steel);
  for(const a of [-13,13]){
    sink.disc(1,a,24,1,2,1,rubber);
    sink.rod([a,22,0],[a,13,0],1.5,'galvanized-pipe');
    sink.rod([a,13,0],[a,13,-13],1.5,'galvanized-pipe');
    sink.rod([a,30,-10],[a,43,-10],1.25,steel);
    sink.rod([a,43,-10],[a,43,0],1.25,steel);
    sink.rod([a,43,0],[a,40,0],1.25,steel);
    sink.rod([a,3,10],[a,12,-6],1,'copper-pipe');
    sink.bevel(a-3,2,6,a+3,4,14,rubber);
  }
  sink.bevel(-28,45,-17,28,69,-15,frame);
  sink.plate(-26,47,-15,26,67,-14,'mirror-silver');
  p.relief(sink.at(-25,47,-14),sink.at(26,67,-13),[0,1],
    (x,y)=>Math.abs(x-y*.72-.27)<.036||Math.abs(x-y*.72-.38)<.02,'frost-ice');
  for(const a of [-23,22]) sink.plate(a,50,-19,a+2,63,-17,steel);
  const soap=station(p,79,-43,1);
  soap.plate(-9,38,-12,9,40,-3,steel);
  soap.plate(-9,38,-13,9,46,-12,frame);
  for(const a of [-4,4]){
    soap.round(a-2,40,-10,a+2,48,-5,'med-green',1);
    soap.plate(a-1,48,-9,a+1,50,-6,steel);
    soap.plate(a-1,50,-9,a+1,51,-4,paper);
  }
  for(const [i,z] of [1,35].entries()) locker(station(p,77,z,1),i===0);
  const bench=station(p,44,23,1);
  for(const a of [-18,17]){
    bench.plate(a,0,-4,a+2,13,4,frame);
    bench.bevel(a-1,0,-6,a+3,2,6,steel);
  }
  for(const b of [-5,1]) bench.bevel(-21,13,b,21,16,b+4,'table-oak');
  // WC enamel plaque, lettering cut from a 1-cell pixel grid.
  wc.bevel(-84,66,-7,-69,74,-4,'overall-navy');
  const letters=['1000100111','1000101000','1010101000','1101101000','1000100111'];
  letters.forEach((row,j)=>[...row].forEach((pixel,i)=>{
    if(pixel==='1') wc.plate(-82+i,72-j,-4,-81+i,73-j,-3,paper);
  }));
}

export function furnishB2(p:RoomParts, id:'n1'|'n2'|'n3') {
  ({n1:archive,n2:stores,n3:washroom})[id](p);
}
