import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const frame = 'fore-slate', plate = 'fore-plate', steel = 'fore-inox', iron = 'fore-forging';
const flange = 'fore-flange', base = 'fore-base', emergency = 'fore-emergency';
const graphite = 'console-ink', rubber = 'crt-off', white = 'fore-label', red = 'fore-primer';
const ochre = 'fore-ochre', blue = 'fore-navy', canvas = 'fore-webbing';

// Draw each assembly in integer cells, with its working face towards local +Z.
function fixture(p:RoomParts, x:number, z:number, turn:0|1|2|3=0) {
  function at(a:number,y:number,b:number):V3 {
    const dx=[a,-b,-a,b][turn], dz=[b,a,-b,-a][turn];
    return [(x+dx)*U,y*U,(z+dz)*U];
  }
  function bounds(a:V3,b:V3):[V3,V3] {
    const l=at(...a),h=at(...b);
    return [[Math.min(l[0],h[0]),l[1],Math.min(l[2],h[2])],
      [Math.max(l[0],h[0]),h[1],Math.max(l[2],h[2])]];
  }
  const axis=(i:0|1|2)=>turn%2 && i!==1 ? (i===0?2:0) : i;
  return {
    at,
    box(a:V3,b:V3,c:string,solid=true){p.block(...bounds(a,b),c,solid);},
    bevel(a:V3,b:V3,c:string,n=1){p.cbox(...bounds(a,b),n*U,c,true);},
    round(a:V3,b:V3,c:string,n=2){p.rbox(...bounds(a,b),n*U,c,true);},
    rod(a:V3,b:V3,r:number,c:string,solid=true){p.bar(at(...a),at(...b),r*U,c,solid);},
    cone(a:V3,b:V3,r:number,end:number,c:string){p.spike(at(...a),at(...b),r*U,end*U,c,true);},
    disc(i:0|1|2,a:V3,r:number,d:number,c:string,solid=true){p.drum(axis(i),at(...a),r*U,d*U,c,solid);},
    ring(i:0|1|2,a:V3,r:number,t:number,c:string){p.ring(axis(i),at(...a),r*U,t*U,c,true);},
    turn(a:V3,h:number,r:number,profile:(y:number)=>number,c:string){
      p.lathe(at(...a),h*U,r*U,y=>profile(y/U)*U,c,true);
    },
  };
}
type Fixture=ReturnType<typeof fixture>;

const shelves=[5,28,51,74] as const;
function rack(s:Fixture, half:number, depth:number, top:number, sump=false) {
  for(const x of [-half,half-2]) for(const z of [-depth,depth-2]){
    s.box([x,0,z],[x+2,top,z+2],frame);
    s.box([x-1,0,z-1],[x+3,2,z+3],base);
  }
  for(const x of [-half,half-2]){
    s.rod([x+1,8,-depth],[x+1,top-3,depth-1],1,steel);
    s.box([x,top-2,-depth],[x+2,top,depth],plate);
  }
  for(const y of shelves){
    s.box([-half,y-2,-depth],[half,y,depth],flange);
    s.box([-half,y-2,depth-1],[half,y+1,depth+1],plate);
    s.rod([-half,y+5,depth],[half,y+5,depth],1,steel);
  }
  s.box([-half,top-2,-depth],[half,top,-depth+2],frame);
  if(sump){
    s.box([-half,0,-depth],[half,2,depth],graphite);
    s.box([-half,2,depth-1],[half,5,depth+1],steel);
    s.box([-half,2,-depth],[half,5,-depth+2],steel);
    for(const x of [-half,half-2])s.box([x,2,-depth],[x+2,5,depth],steel);
  }
}

function pail(s:Fixture,x:number,y:number,z:number,r:number,h:number,color:string) {
  s.turn([x,y,z],h,r,v=>v<2?r-1:v<h-2?r-.5:r,color);
  for(const dy of [1,h-1])s.disc(1,[x,y+dy,z],r+.4,.8,steel);
  s.disc(1,[x,y+h,z],r-1,.6,color);
  s.box([x-2,y+3,z+r-1],[x+3,y+7,z+r],white,false);
  // Folded wire bail with two ears and a dark grip above the lid.
  for(const sign of [-1,1])s.rod([x+sign*r,y+h-3,z],[x+sign*(r-2),y+h+3,z],.75,steel,false);
  s.rod([x-r+2,y+h+3,z],[x+r-2,y+h+3,z],.8,graphite);
}

function thinner(s:Fixture,x:number,y:number) {
  s.bevel([x-4,y,-5],[x+4,y+13,4],steel);
  s.box([x-3,y+3,4],[x+3,y+9,5],white,false);
  s.box([x-2,y+5,5],[x+2,y+6,6],red,false);
  s.disc(1,[x-2,y+14,0],1.6,1,red);
  s.rod([x+1,y+15,-2],[x+1,y+15,2],1,frame);
}

function brushBox(s:Fixture,x:number,y:number){
  s.bevel([x-7,y,-5],[x+7,y+6,5],blue);
  for(const a of [-4,0,4]){
    s.rod([x+a,y+5,0],[x+a+1,y+10,0],1,'fore-timber');
    s.box([x+a-1,y+9,-1],[x+a+2,y+12,2],steel);
    s.box([x+a-1,y+12,-1],[x+a+2,y+15,2],canvas);
  }
  s.rod([x-5,y+6,3],[x-5,y+9,3],.8,steel);
  s.disc(0,[x,y+9,3],2,5,white);
}

function paintStock(s:Fixture,half:number,phase:number){
  rack(s,half,11,96,true);
  const colors=[red,'fore-hullgray',blue,white];
  for(const [level,y] of shelves.entries()){
    let item=0;
    for(let x=-half+10;x<=half-9;x+=18,item++){
      const kind=(item+level*2+phase)%8;
      if(kind===5)thinner(s,x,y);
      else if(kind===6 && level>0)brushBox(s,x,y);
      else pail(s,x,y,0,kind%3===0?7:5,kind%3===0?15:10,colors[(item+phase+level)%4]);
    }
  }
}

function mixBench(s:Fixture){
  for(const x of [-28,25]) for(const z of [-9,7])s.box([x,0,z],[x+3,32,z+3],frame);
  s.box([-28,6,-9],[28,8,10],frame);
  s.bevel([-30,31,-12],[30,34,12],steel);
  s.box([-29,34,-12],[29,38,-10],steel);
  // Open mixing pot, immersed paddle, scale with a raised weighing pan.
  s.disc(1,[-16,35,0],7,1,plate);
  for(let y=36;y<48;y+=2)s.ring(1,[-16,y,0],6.4,1.2,steel);
  s.rod([-17,36,0],[-12,54,1],1,graphite);
  s.bevel([2,34,-4],[19,38,7],frame);
  s.disc(1,[10,40,1],5,2,steel);
  s.disc(2,[11,37,7],2,1,white);
  // Half-mask and its two bayonet filter cartridges on the lower shelf.
  s.round([-7,8,1],[2,15,8],rubber);
  for(const x of [-8,3])s.disc(0,[x,11,5],3,2,'instrument-red');
  s.ring(1,[-3,10,-1],4,1,graphite);
}

export function buildPaintLocker(p:RoomParts,height:number) {
  paintStock(fixture(p,-91,-6,3),57,0);
  paintStock(fixture(p,0,75,2),88,1);
  paintStock(fixture(p,91,24,1),35,3);
  mixBench(fixture(p,88,-51,1));
  const vent=fixture(p,88,-18,1), top=height/U;
  vent.disc(1,[0,(top+21)/2,0],5,(top-21)/2,steel);
  for(const y of [24,46,77,top-2])vent.disc(1,[0,y,0],6.5,1.5,frame);
  vent.bevel([-8,12,-6],[8,27,7],frame);
  for(let y=15;y<26;y+=3)vent.box([-6,y,7],[6,y+1,9],steel);
  const spill=fixture(p,76,-77);
  spill.turn([0,0,0],21,8,y=>y<2||y>18?8:7,blue);
  spill.disc(1,[0,21,0],8,1,ochre);
  spill.box([-3,7,-7],[3,14,-6],white,false);
}

function pump(s:Fixture,x:number,y:number){
  s.bevel([x-11,y,-8],[x+12,y+2,8],base);
  s.disc(2,[x+3,y+10,0],8,6,emergency);
  s.disc(2,[x+3,y+10,7],5,2,steel);
  s.disc(2,[x+3,y+10,9],3,1,rubber);
  s.disc(0,[x-5,y+9,0],5,5,frame);
  for(const a of [-9,-6,-3])s.disc(0,[x+a,y+9,0],6,1,steel);
  for(const a of [-10,10])s.rod([x+a,y+2,-6],[x+a,y+18,-6],1,frame);
  s.rod([x-10,y+18,-6],[x+10,y+18,-6],1.3,frame);
}

function wedges(s:Fixture,x:number,y:number){
  for(let row=0;row<3;row++)for(let j=0;j<3-row;j++){
    const a=x+j*6+row*3, base=y+row*4;
    // Three decreasing runs give each timber a broad heel and thin toe.
    for(let k=0;k<3;k++)s.box([a,base,-8+6*k],[a+5,base+4-k,-2+6*k],'fore-timber');
  }
}

function shore(s:Fixture,y:number,z:number) {
  s.disc(0,[-9,y,z],3.5,17,plate);
  s.disc(0,[16,y,z],2.1,9,steel);
  for(const x of [-26,26])s.box([x-1,y-5,z-5],[x+1,y+5,z+5],frame);
  s.disc(0,[8,y,z],4,2,ochre);
}

function rescueStores(s:Fixture,west:boolean){
  rack(s,35,11,93);
  if(west){
    for(const x of [-22,1,20])wedges(s,x-6,5);
    for(let row=0;row<2;row++)for(const x of [-20,0,20]){
      const y=28+7*row;
      s.round([x-9,y,-8],[x+9,y+7,8],canvas);
      s.box([x-2,y+1,7],[x+2,y+6,8],blue,false);
    }
    for(const z of [-5,5])shore(s,56,z);
    for(const x of [-20,0,20]){
      s.ring(2,[x,82,0],6,2.2,steel);
      s.bevel([x-4,86,-2],[x+4,91,3],frame);
      s.disc(0,[x,89,1],1.4,5,steel);
    }
  }else{
    for(const x of [-16,15])pump(s,x,5);
    // Rolled discharge hose: spiral face, cheeks, bearing blocks and coupling.
    for(const x of [-17,16]){
      s.bevel([x-10,28,-7],[x+10,31,7],plate);
      s.disc(2,[x,39,0],10,5,frame);
      s.disc(2,[x,39,5],9,1,canvas);
      for(const r of [3,6,9])s.ring(2,[x,39,6],r,.8,graphite);
      s.disc(2,[x,39,7],2,2,steel);
      s.rod([x+8,36,5],[x+12,33,5],1.8,canvas);
      s.disc(0,[x+12,33,5],2.4,2,steel);
    }
    for(const z of [-5,5])shore(s,56,z);
    for(const x of [-18,15]){
      s.bevel([x-13,74,-8],[x+13,87,8],plate,2);
      s.box([x-13,83,-8],[x+13,85,9],frame);
      for(const a of [-7,7])s.box([x+a-1,81,8],[x+a+1,86,10],steel);
    }
  }
}

function breathingSets(s:Fixture){
  for(const y of [24,49,67])s.box([-24,y,-2],[24,y+3,2],frame);
  for(const [i,x] of [-16,0,16].entries()){
    s.bevel([x-5,24,1],[x+5,61,5],graphite);
    s.turn([x,28,8],29,5.5,y=>y<3?3+y*.8:y>23?Math.max(2,5.5-(y-23)*.6):5.5,i===1?'fore-bottle-silver':ochre);
    s.disc(1,[x,43,8],5.8,1.5,frame);
    s.disc(1,[x,58,8],2,2,steel);
    s.rod([x,59,8],[x+6,59,8],1.2,red);
    s.rod([x+5,58,7],[x+7,40,7],1,rubber);
  }
}

function stretcher(s:Fixture){
  for(const x of [-23,23])s.bevel([x-2,33,-2],[x+2,61,4],frame);
  for(const y of [36,55])s.rod([-33,y,5],[33,y,5],1.6,steel);
  for(const x of [-28,28])s.rod([x,36,5],[x,55,5],1.2,steel);
  s.round([-28,37,4],[28,55,7],blue);
  s.box([-4,42,7],[4,50,8],white,false);
  s.box([-3,45,8],[3,47,9],emergency,false);
  s.box([-1,43,8],[1,49,9],emergency,false);
  s.round([17,38,7],[26,54,9],canvas);
  for(const x of [-15,8])s.box([x-2,36,7],[x+2,55,8],graphite);
}

function planBoard(s:Fixture){
  s.bevel([-22,61,-2],[22,85,1],frame);
  s.box([-20,63,1],[20,83,2],white);
  // General arrangement, stepped bow, bridge and watertight subdivisions.
  for(const [a,b] of [[-18,18],[-16,17],[-14,16]])s.box([a,70+(a+18)/2,2],[b,71+(a+18)/2,3],blue,false);
  s.box([-13,68,2],[14,69,3],blue,false);
  s.box([5,73,2],[13,76,3],blue,false);
  for(let a=-12;a<16;a+=5)s.box([a,69,2],[a+1,74,3],plate,false);
  s.box([-17,78,2],[-4,80,3],blue,false);
  s.box([-16,65,2],[-10,66,3],red,false);
}

function toolBoard(s:Fixture){
  s.bevel([-24,27,-2],[24,75,1],frame);
  s.box([-22,29,1],[22,73,2],plate);
  // Hammer head, two cutter jaws with pivot, and a flared axe bit.
  s.rod([-15,33,4],[-13,63,4],1.6,'fore-timber');
  s.bevel([-19,61,3],[-7,66,7],iron);
  for(const sign of [-1,1]){
    s.rod([sign*5,34,5],[0,55,5],1.2,red);
    s.cone([0,55,5],[sign*3,61,5],2,1,steel);
  }
  s.disc(2,[0,55,6],2,1,iron);
  s.rod([12,33,5],[15,64,5],1.5,'fore-timber');
  s.bevel([10,60,3],[18,65,7],emergency);
  s.bevel([17,58,3],[21,66,7],steel);
}

export function buildDamageControl(p:RoomParts){
  rescueStores(fixture(p,-106,0,3),true);
  rescueStores(fixture(p,106,0,1),false);
  breathingSets(fixture(p,-54,45,2));
  stretcher(fixture(p,22,45,2));
  planBoard(fixture(p,19,45,2));
  toolBoard(fixture(p,69,-47));
}


// Eight welded panels with a rolled lip. The split side plates leave the well open.
function chainBin(p:RoomParts,x:number,z:number) {
  const s=fixture(p,x,z), radius=25;
  for(let b=-radius;b<radius;b++){
    const width=Math.min(radius,36-Math.max(Math.abs(b),Math.abs(b+1)));
    for(const sign of [-1,1]){
      const a=sign<0?-width:width-2;
      s.box([a,1,b],[a+2,25,b+1],frame);
      const lip=sign<0?-width-1:width-3;
      s.box([lip,24,b],[lip+4,27,b+1],flange);
    }
    s.box([-width,0,b],[width,2,b+1],iron);
  }
  for(const sign of [-1,1]){
    const b=sign<0?-25:23;
    s.box([-12,1,b],[12,25,b+2],frame);
    s.box([-12,24,b-1],[12,27,b+3],flange);
    for(const a of [-8,8])s.box([a-1,2,b-1],[a+1,24,b+3],frame);
  }
  for(let layer=0;layer<4;layer++){
    const count=7-layer, spread=16-layer*3;
    for(let n=0;n<count;n++){
      const theta=n*2*Math.PI/count+layer*.7;
      const a=spread*Math.cos(theta), b=spread*Math.sin(theta);
      s.ring(n%3===0?2:1,[a,7+layer*6,b],5,1.9,(n+layer)%3===0?'fore-hullgray':iron);
    }
  }
}

function hangingChain(p:RoomParts,x:number,z:number,top:number){
  const s=fixture(p,x,z);
  // Oval links have straight sides, rounded crowns and a central stud.
  // Quarter-turn each link; the next crown passes through the previous opening.
  for(let mid=24,index=0;mid<top;mid+=13,index++){
    const alongX=index%2===0;
    const point=(width:number,h:number):V3=>alongX?[width,mid+h,0]:[0,mid+h,width];
    const outline=[[-4,-4],[-4,4],[-3,7],[0,8],[3,7],[4,4],[4,-4],[3,-7],[0,-8],[-3,-7]] as const;
    for(let n=0;n<outline.length;n++){
      const a=outline[n],b=outline[(n+1)%outline.length];
      s.rod(point(a[0],a[1]),point(b[0],b[1]),1.8,index%2===0?iron:'fore-chain-edge');
    }
    s.rod(point(-3,0),point(3,0),1.6,iron);
  }
  for(const y of [top-4,top-2,top-1])s.ring(1,[0,y,0],5.4,1.6,frame);
  s.ring(1,[0,top-1,0],7,1.1,steel);
  for(const a of [-5,5])for(const b of [-5,5])s.disc(1,[a,top-2,b],1,1,iron);
}

// Two wall saddles hold the horizontal header; the clamped riser meets the roof.
function washHeader(s:Fixture,top:number){
  for(const a of [-29,26]){
    s.bevel([a-3,44,-8],[a+3,52,-5],base);
    s.box([a-2,46,-5],[a+2,50,1],plate);
  }
  s.disc(0,[0,47,1],2.6,31,steel);
  s.disc(1,[-30,(47+top)/2,1],2.6,(top-47)/2,steel);
  for(const y of [65,94,top-1]){
    s.box([-32,y-1,-8],[-28,y+1,1],frame);
    s.disc(1,[-30,y,1],3.6,1,flange);
  }
  for(const a of [-17,18]){
    s.disc(0,[a,47,1],4,4,plate);
    s.disc(2,[a,47,6],2,4,steel);
    s.ring(2,[a,47,11],5.5,1.2,emergency);
    s.rod([a-5,47,11],[a+5,47,11],1,emergency);
    s.rod([a,42,11],[a,52,11],1,emergency);
    s.disc(2,[a,47,12],1.4,1,steel);
    s.cone([a,44,2],[a,36,7],2.4,1.4,steel);
  }
}

function chainBench(s:Fixture){
  for(const a of [-24,21])for(const b of [-10,8]){
    s.bevel([a-1,0,b-1],[a+4,2,b+4],base);
    s.box([a,2,b],[a+3,31,b+3],frame);
  }
  s.box([-24,6,-10],[24,9,11],plate);
  s.box([-26,28,-11],[26,31,12],frame);
  s.bevel([-27,31,-12],[27,34,13],flange);
  // Bolted bench vise with two parallel jaws and a transverse screw handle.
  s.bevel([7,34,0],[21,36,11],base);
  s.bevel([9,36,2],[19,41,10],blue);
  for(const b of [0,8])s.box([8,40,b],[20,44,b+2],steel);
  s.disc(2,[14,38,12],2,3,iron);
  s.rod([10,35,15],[18,41,15],1,steel);
}

function shackleStand(s:Fixture){
  for(const a of [-21,18]){
    s.bevel([a-2,0,-10],[a+5,3,12],base);
    s.box([a,3,-1],[a+3,59,3],frame);
    s.rod([a+1,4,9],[a+1,19,1],1.6,plate);
  }
  s.box([-22,6,-2],[22,10,2],plate);
  s.bevel([-23,54,-2],[23,60,4],flange);
  // Two bow shackles, with an open throat between the jaws and a removable pin.
  for(const a of [-10,10]){
    s.rod([a,57,3],[a,56,9],2,base);
    for(const side of [-1,1]){
      s.rod([a,54,8],[a+side*6,50,8],2.3,iron);
      s.rod([a+side*6,50,8],[a+side*6,39,8],2.3,iron);
      s.disc(0,[a+side*6,38,8],3,2,plate);
    }
    s.disc(0,[a,38,8],1.6,9,steel);
  }
}

export function buildAnchorLocker(p:RoomParts,height:number){
  // Windlass mount (-46.75, ±2) plus its chain-pipe offset (-29, ±7) cells.
  // Each well extends inboard from the pipe to clear both the hull and north door.
  for(const side of [-1,1]){
    chainBin(p,-66,side*71);
    hangingChain(p,-85,side*71,height/U);
  }
  washHeader(fixture(p,-85,0,3),height/U);
  chainBench(fixture(p,77,-5,1));
  shackleStand(fixture(p,80,66,1));
  const reel=fixture(p,77,-60,1);
  for(const a of [-16,16]){
    reel.bevel([a-3,0,-10],[a+3,4,11],base);
    for(const b of [-8,8])reel.rod([a,3,b],[a,25,0],2.4,base);
    reel.disc(0,[a,25,0],15,1.5,frame);
  }
  reel.disc(0,[0,25,0],12,15,canvas);
  for(let a=-13;a<=13;a+=3)reel.ring(0,[a,25,0],11.7,1.4,canvas);
  reel.disc(0,[0,25,0],3,20,steel);
  const lane=fixture(p,0,0);
  // Offset the plate to clear the inboard lips of both wells.
  lane.bevel([-36,0,-93],[48,2,99],'fore-deck-plate');
  p.relief(lane.at(-35,2,-92),lane.at(47,3,98),[0,2],
    (a,b)=>(Math.round((a+b)/U)+384)%12<2 && (Math.round((a-b)/U)+384)%12<6,'fore-tread');
}
