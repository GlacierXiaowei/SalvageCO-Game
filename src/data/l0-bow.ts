import { buildCeilingUvLamp, RoomParts } from './room-models.ts';
import { onWall } from './decals.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const frame = 'door-frame', rim = 'worn-steel', shadow = 'wall-skirt';
const zinc = 'galvanized-pipe', oxide = 'oxide-red-primer', yellow = 'safety-yellow';

// Drawing dimensions below are in 1/32 m cells. Large curved cross-sections
// get stepped colliders so a swimmer can skim the edge of a flange or drum.
const pt = (x: number, y: number, z: number): V3 => [x * U, y * U, z * U];
function plate(p: RoomParts, a: V3, b: V3, color: string, bevel = 0) {
  if (bevel) p.cbox(pt(...a), pt(...b), bevel * U, color, true);
  else p.block(pt(...a), pt(...b), color);
}
function tube(p: RoomParts, a: V3, b: V3, r: number, color: string) {
  p.bar(pt(...a), pt(...b), r * U, color, true);
}
function drum(p: RoomParts, axis: 0|1|2, at: V3, radius: number, half: number, color: string) {
  p.drum(axis, pt(...at), radius * U, half * U, color);
  drumSolid(p,axis,at,radius,half);
}
function drumSolid(p: RoomParts, axis: 0|1|2, at: V3, radius: number, half: number) {
  const vertical = axis === 1 ? 2 : 1;
  const cross = 3 - axis - vertical;
  const step = radius < 5 ? 2 * radius : Math.ceil(radius / 3);
  for (let h = -radius; h < radius; h += step) {
    const top = Math.min(h + step, radius);
    const nearest = Math.max(h, -top, 0);
    const width = Math.sqrt(radius ** 2 - nearest ** 2);
    const lo: [number,number,number] = [...at], hi: [number,number,number] = [...at];
    lo[axis] -= half; hi[axis] += half;
    lo[vertical] += h; hi[vertical] += top;
    lo[cross] -= width; hi[cross] += width;
    p.solids.push({min:pt(...lo), max:pt(...hi)});
  }
}
function toroid(p: RoomParts, axis: 0|1|2, at: V3, r: number, section: number, color: string) {
  p.ring(axis, pt(...at), r * U, section * U, color);
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const count = Math.max(8, Math.ceil(2 * Math.PI * r / 5));
  for (let i = 0; i < count; i++) {
    const a = 2 * Math.PI * i / count, b = 2 * Math.PI * (i + 1) / count;
    const lo: [number,number,number] = [...at], hi: [number,number,number] = [...at];
    lo[axis] -= section; hi[axis] += section;
    lo[u] += r * Math.min(Math.cos(a), Math.cos(b)) - section;
    hi[u] += r * Math.max(Math.cos(a), Math.cos(b)) + section;
    lo[v] += r * Math.min(Math.sin(a), Math.sin(b)) - section;
    hi[v] += r * Math.max(Math.sin(a), Math.sin(b)) + section;
    p.solids.push({min:pt(...lo), max:pt(...hi)});
  }
}
function studs(p: RoomParts, xs: number[], zs: number[], y: number) {
  for (const x of xs) for (const z of zs) drum(p, 1, [x,y,z], 1.8, 1, zinc);
}

// The latch needs one cell of running clearance. On the hinge side the web
// meets the leaf at its forward corner, which is also the runtime pivot.
function deckDoorFrame(wide:boolean){
  const p=new RoomParts(wide?'l0-door-frame-b':'l0-door-frame-a');
  const half=wide?32:26, head=wide?78:74;
  plate(p,[-4,0,-half-5],[4,4,half+5],'marine-steel');
  for(const [back,front,inset,outer] of [[-4,-3,0,5],[-3,3,2,3],[3,4,0,5]]){
    plate(p,[back,4,-half-outer],[front,head,-half-inset],frame);
    plate(p,[back,4,half+Math.max(1,inset)],[front,head,half+outer],frame);
    plate(p,[back,head+inset,-half-5],[front,head+outer,half+5],frame);
  }
  for(const y of [14,38,62])
    plate(p,[0,y,-half-2],[2,y+5,-half],zinc);
  return p;
}

export const beamSillKey=(wide:boolean,recessed:boolean)=>
  `beam-sill-${wide?'b':'a'}${recessed?'-recessed':''}`;
function beamSill(wide:boolean,recessed:boolean){
  const p=new RoomParts(beamSillKey(wide,recessed));
  const half=wide?32:26;
  // The side tabs meet the recessed webs between the jamb flanges.
  plate(p,[-4,0,-half],[recessed?8:4,4,half],'marine-steel');
  plate(p,[-3,0,-half-2],[3,4,-half],'marine-steel');
  plate(p,[-3,0,half],[3,4,half+2],'marine-steel');
  return p;
}

function companionway(sealed=false) {
  const p = new RoomParts(sealed?'l0-v6-sealed':'l0-v6-companionway');
  // Four butt-jointed plates leave a 48 × 46 cell well under the north-wall ladder.
  for(const [x,z,a,b] of [[-64,-64,-24,64],[24,-64,64,64],[-24,-64,24,-57],[-24,-11,24,64]])
    plate(p,[x,-4,z],[a,0,b],'deck-plate-b');
  for(const [x,z,a,b] of [[-26,-59,-24,-9],[24,-59,26,-9],[-24,-59,24,-57],[-24,-11,24,-9]]){
    plate(p,[x,0,z],[a,3,b],rim);
    plate(p,[x,3,z],[a,4,b],yellow);
  }
  for(let x=-22;x<22;x+=6)
    plate(p,[x,0,-8],[x+3,1,-5],shadow);
  for (const [lo, hi] of [
    [[-64,0,-64],[-59,84,64]], [[-59,0,-64],[59,84,-59]],
    [[-59,0,59],[59,84,64]], [[59,0,-64],[64,84,-27]],
    [[59,0,27],[64,84,64]], [[59,74,-27],[64,84,27]],
  ] as const) {
    plate(p,lo,hi,'wall-top');
    if (lo[1]===0) p.block(pt(lo[0],0,lo[2]),pt(hi[0],17,hi[2]),'wall-mid',false);
  }
  // Safe-room exit green on the interior upper skin only; exterior weather-deck facade stays wall-top.
  for (const [lo, hi] of [
    [[-60,17,-59],[-59,84,59]], [[-59,17,-60],[59,84,-59]],
    [[-59,17,59],[59,84,60]], [[59,17,-59],[60,84,-27]],
    [[59,17,27],[60,84,59]], [[59,74,-27],[60,84,27]],
  ] as const) {
    p.block(pt(lo[0],lo[1],lo[2]),pt(hi[0],hi[1],hi[2]),'med-green',false);
  }
  for (const sign of [-1,1]) {
    const [z0,z1] = sign<0 ? [-64,-58] : [58,64];
    for (const x of [-55,0,55]) plate(p,[x-2,4,z0],[x+2,83,z1],rim);
    const z = sign*28;
    plate(p,[57,0,z-2],[64,76,z+2],frame);
    if(sign>0)plate(p,[-59,0,53],[59,4,59],shadow);
    else for(const [x0,x1] of [[-59,-26],[26,59]])
      plate(p,[x0,0,-59],[x1,4,-53],shadow);
  }
  plate(p,[57,0,-26],[64,4,26],frame);
  plate(p,[57,74,-30],[64,78,30],frame);
  p.translated(pt(0,84,0), mount => {
    const lamp = buildCeilingUvLamp();
    mount.model.shapes.push(...lamp.model.shapes);
    mount.solids.push(...lamp.solids);
    if (lamp.model.lights) (mount.model.lights ??= []).push(...lamp.model.lights);
    mount.scatters.push(...lamp.scatters);
  });
  // An unbroken outer eave seals the wall heads. Each half of the folded
  // 3.5 m roof climbs toward the raised longitudinal seam.
  plate(p,[-64,84,-64],[64,88,64],'deck-plate-b');
  for (let i=0; i<8; i++) {
    const y = 88+i;
    plate(p,[-56,88,-56+i*7],[56,y+2,-49+i*7],'wall-rib');
    plate(p,[-56,88,49-i*7],[56,y+2,56-i*7],'wall-rib');
    for (const x of [-37,0,37]) {
      plate(p,[x-1,y+2,-56+i*7],[x+1,y+3,-49+i*7],zinc);
      plate(p,[x-1,y+2,49-i*7],[x+1,y+3,56-i*7],zinc);
    }
  }
  plate(p,[-56,96,-2],[56,99,2],frame,1);
  if (sealed) {
    plate(p,[-24,-4,-57],[24,0,-11],'deck-plate-b');
    plate(p,[59,4,-26],[64,74,26],'wall-top');
    return p;
  }
  // EXIT faces -X and is integral to the model in isolated prop previews.
  plate(p,[55,76,-16],[57,86,16],'med-green',1);
  const letters=['111010101110111','100010100100010','110001000100010','100010100100010','111010101110010'];
  for (let row=0; row<letters.length; row++) for (let col=0; col<letters[row].length; col++) {
    if (letters[row][col]==='1') {
      const z = col*2-15, y = 85-row*2;
      p.block(pt(54,y-1,z),pt(55,y+1,z+2),'med-white',false);
    }
  }
  // North-wall grab rails return into the bulkhead above the vertical shaft.
  for (const x of [-10,10]) {
    tube(p,[x,2,-52],[x,42,-52],1.4,zinc);
    for (const y of [4,40]) tube(p,[x,y,-59],[x,y,-52],1.3,frame);
  }
  for (const y of [6,16,26,36]) tube(p,[-10,y,-52],[10,y,-52],1.4,rim);
  p.decals.push(onWall('deck-l0','+x',-59*U,0,1.875));
  return p;
}

function foremast() {
  const p = new RoomParts('l0-foremast');
  plate(p,[-16,0,-16],[16,4,16],frame,2);
  studs(p,[-12,12],[-12,12],5);
  p.lathe(pt(0,4,0),13*U,11*U,y=>(11-5*y/(13*U))*U,rim,true);
  drum(p,1,[0,61,0],6,45,'wall-top');
  for (const y of [19,66,102]) drum(p,1,[0,y,0],7,1.5,frame);
  // A three-metre topmast carries the bent spar and both yard lights above
  // the three-high cargo stacks on the bridge's line of sight.
  const topmast=96;
  drum(p,1,[0,106+topmast/2,0],6,topmast/2,'wall-top');
  for(const y of [106,154,198])drum(p,1,[0,y,0],7,1.5,frame);
  // The upper spar is kinked 45° from vertical along the +X/+Z diagonal.
  const spar = (s: number): V3 => [s/Math.SQRT2,106+topmast+s,s/Math.SQRT2];
  for (let i=0;i<8;i++) {
    p.spike(pt(...spar(i*9)),pt(...spar((i+1)*9)),(6-i*.35)*U,(6-(i+1)*.35)*U,i===0?oxide:'wall-top',true);
  }
  for (const x of [-6,6]) {
    tube(p,[x,10,-8],[x,101+topmast,-8],1.15,zinc);
    for (const y of [27,61,95,129,163,197]) tube(p,[x,y,-8],[x*.6,y,-3],1.3,frame);
  }
  for (let y=14;y<102+topmast;y+=10) tube(p,[-6,y,-8],[6,y,-8],1.05,rim);
  const [cx,cy,cz] = spar(48);
  tube(p,[cx,cy,cz-28],[cx,cy,cz+28],2.2,frame);
  for (const s of [-1,1]) {
    tube(p,[cx-5,cy-7,cz-5],[cx,cy,cz+s*23],1.3,zinc);
    const z=cz+s*25;
    drum(p,1,[cx,cy+2,z],4,1.5,shadow);
    drum(p,1,[cx,cy+6,z],3.4,3,s<0?'paint-red':'med-green');
    drum(p,1,[cx,cy+10,z],4,1,frame);
    for (const x of [-2.5,2.5]) tube(p,[cx+x,cy+3,z-2],[cx+x,cy+9,z-2],.8,zinc);
  }
  return p;
}

function machineryBed(p: RoomParts, halfWidth: number) {
  plate(p,[-40,0,-halfWidth],[40,4,halfWidth],shadow,2);
  plate(p,[-38,4,-halfWidth+1],[38,7,halfWidth-1],frame,2);
  studs(p,[-33,33],[-halfWidth+5,halfWidth-5],7);
}

function windlass(side: -1|1) {
  const p = new RoomParts(side===-1?'l0-windlass-port':'l0-windlass-starboard');
  machineryBed(p,21);
  const x=-6, y=24, chainZ=side*7;
  for (const z of [-15,15]) {
    plate(p,[x-8,6,z-2],[x+8,22,z+2],'machine-petrol',2);
    drum(p,2,[x,y,z],6,2,'machine-petrol');
  }
  drum(p,2,[x,y,0],3,20,zinc);
  for (const offset of [-3.5,3.5]) drum(p,2,[x,y,chainZ+offset],13,1.5,rim);
  drum(p,2,[x,y,chainZ],9,3.5,shadow);
  for (let i=0;i<10;i++) {
    const a=i*Math.PI/5, dx=Math.cos(a), dy=Math.sin(a);
    tube(p,[x+9*dx,y+9*dy,chainZ],[x+12*dx,y+12*dy,chainZ],1.6,'oxidized-steel');
  }
  // The bail and alternating chain links lead down into a flared chain pipe.
  const pipeX=-29;
  toroid(p,1,[pipeX,9,chainZ],6,2,zinc);
  p.carve(pt(pipeX-4,7,chainZ-4),pt(pipeX+4,11,chainZ+4));
  for (let i=0;i<7;i++) {
    const t=i/6;
    toroid(p,i%2===0?2:0,[pipeX+t*16,10+t*21,chainZ],2.65,1.2,'oxidized-steel');
  }
  plate(p,[5,7,-14],[28,22,14],'machine-petrol',3);
  p.rbox(pt(16,17,-11),pt(35,30,11),3*U,'machine-olive',true);
  for (let rx=19;rx<=31;rx+=4) plate(p,[rx,21,-11],[rx+1,30,11],rim,1);
  drum(p,2,[0,24,-side*8],9,3,'machine-petrol');
  toroid(p,2,[4,31,-side*16],6,1.4,yellow);
  tube(p,[4,25,-side*16],[4,37,-side*16],1.1,yellow);
  tube(p,[-2,31,-side*16],[10,31,-side*16],1.1,yellow);
  tube(p,[4,31,-side*16],[4,24,-side*8],1.5,rim);
  return p;
}

function mooringWinch() {
  const p = new RoomParts('l0-mooring-winch');
  machineryBed(p,24);
  const cy=24;
  for (const x of [-28,28]) {
    plate(p,[x-3,6,-16],[x+3,11,16],'machine-petrol',1);
    for (const z of [-12,12]) tube(p,[x,10,z],[x,cy,0],3,'machine-petrol');
    drum(p,0,[x,cy,0],5,3,frame);
  }
  drum(p,0,[0,cy,0],3,35,zinc);
  drum(p,0,[0,cy,0],8,24,'machine-petrol');
  for (const x of [-24,24]) {
    drum(p,0,[x,cy,0],13,1.5,'machine-olive');
    toroid(p,0,[x,cy,0],12,1.5,rim);
  }
  // The spooling line ends at the forward guide roller bolted to the bed.
  for (let x=-20; x<=8; x+=3) p.ring(0,pt(x,cy,0),8*U,1.5*U,'enamel-cream');
  drumSolid(p,0,[-6.5,cy,0],9.5,15);
  tube(p,[9,25,8],[16,14,18],1.45,'enamel-cream');
  for (const x of [10,22]) plate(p,[x-1,6,16],[x+1,15,20],frame,1);
  drum(p,0,[16,14,18],2,6,zinc);
  drum(p,0,[32,cy,0],7,3,'machine-petrol');
  tube(p,[-33,cy,0],[-35,34,8],1.3,rim);
  tube(p,[-35,34,8],[-35,37,10],2,yellow);
  return p;
}

function spareAnchor() {
  const p = new RoomParts('l0-spare-anchor');
  // The anchor rests horizontally in two notched timber saddles, eye aft.
  for (const x of [-19,15]) {
    plate(p,[x-4,0,-13],[x+4,3,13],'wood-walnut',1);
    for (const s of [-1,1]) plate(p,[x-3,3,s<0?-10:4],[x+3,6,s<0?-4:10],'table-oak',1);
  }
  tube(p,[-29,6,0],[28,6,0],3.3,'oxidized-steel');
  toroid(p,1,[33,6,0],5,1.8,rim);
  tube(p,[21,7,-16],[21,7,16],2.2,rim);
  for (const s of [-1,1]) {
    tube(p,[-29,6,0],[-22,6,s*13],3.6,'oxidized-steel');
    tube(p,[-22,6,s*13],[-10,6,s*21],3.1,'oxidized-steel');
    // Broad palms taper into pointed bills, stepped in plan as forged plates.
    for (let i=0;i<9;i++) {
      const z=s*(19+i/2), width=(9-i)*.65+1;
      plate(p,[-15+i*2,4,z-width],[-13+i*2,8,z+width],i<6?'oxidized-steel':rim);
    }
  }
  return p;
}

function liferaftCradle() {
  const p = new RoomParts('l0-liferaft-cradle');
  for (const z of [-13,13]) plate(p,[-48,0,z-3],[48,4,z+3],frame,1);
  for (const x of [-38,-11,11,38]) {
    plate(p,[x-2,2,-14],[x+2,5,14],rim);
    for (const z of [-13,13]) tube(p,[x,5,z],[x,13,z],1.7,zinc);
  }
  for (const x of [-24,24]) {
    p.rbox(pt(x-21,6,-12),pt(x+21,30,12),8*U,'med-white',true);
    // Equator seam and paired retaining straps follow the canister contour.
    for (const z of [-12,12]) plate(p,[x-14,17,z-1],[x+14,19,z+1],'wall-rib',1);
    for (const dx of [-12,12]) {
      for (const side of [-1,1]) {
        plate(p,[x+dx-1,7,side<0?-13:11],[x+dx+2,23,side<0?-11:13],'machine-petrol');
        tube(p,[x+dx,23,side*12],[x+dx,30,side*7],1.4,'machine-petrol');
        plate(p,[x+dx-2,14,side<0?-14:11],[x+dx+2,19,side<0?-11:14],zinc,1);
      }
      plate(p,[x+dx-1,29,-8],[x+dx+2,31,8],'machine-petrol');
    }
    plate(p,[x-5,20,-13],[x+5,23,-11],oxide);
    tube(p,[x+17,13,-7],[x+20,8,-12],1,'enamel-cream');
  }
  return p;
}

function cableSpool() {
  const p = new RoomParts('l0-cable-spool');
  // V blocks keep the wooden reel chocked against rolling on the deck.
  for (const x of [-19,19]) {
    plate(p,[x-3,0,-24],[x+3,3,24],'wood-walnut',1);
    for (const z of [-17,17]) plate(p,[x-3,3,z-4],[x+3,8,z+4],'table-oak',1);
  }
  const cy=24;
  drum(p,0,[0,cy,0],12,19,'wood-walnut');
  for (let x=-16;x<=16;x+=3) p.ring(0,pt(x,cy,0),14*U,2*U,'rubber-carbon');
  p.drum(0,pt(0,cy,0),14*U,17*U,'rubber-carbon');
  drumSolid(p,0,[0,cy,0],16,18);
  for (const s of [-1,1]) {
    drum(p,0,[s*19,cy,0],22,2,'table-oak');
    toroid(p,0,[s*20,cy,0],21,1.3,'wood-walnut');
    drum(p,0,[s*21,cy,0],6,2,frame);
    drum(p,0,[s*23,cy,0],3,1,'rubber-carbon');
    for (const z of [-11,0,11]) {
      const h=Math.floor(Math.sqrt(20*20-z*z));
      p.block(pt(s<0?-21:20,cy-h,z),pt(s<0?-20:21,cy+h,z+1),'wood-walnut',false);
    }
    for (const y of [-9,9]) for (const z of [-9,9]) drum(p,0,[s*21,cy+y,z],1.5,1.2,rim);
  }
  tube(p,[12,16,11],[15,6,18],1.6,shadow);
  return p;
}

function fireCabinet() {
  const p = new RoomParts('l0-fire-cabinet');
  for (const x of [-17,17]) plate(p,[x-3,0,-15],[x+3,7,15],shadow,1);
  plate(p,[-24,6,-16],[24,10,16],frame,1);
  p.rbox(pt(-23,10,-14),pt(23,54,14),2*U,'paint-red');
  // Keep the recessed hose bay open at the front.
  p.carve(pt(-19,17,-15),pt(4,46,-7));
  for (const [a,b] of [
    [[-23,10,-7],[23,54,14]], [[-23,10,-14],[-19,54,-7]],
    [[4,10,-14],[23,54,-7]], [[-19,10,-14],[4,17,-7]], [[-19,46,-14],[4,54,-7]],
  ] as const) p.solids.push({min:pt(a[0],a[1],a[2]),max:pt(b[0],b[1],b[2])});
  plate(p,[-19,17,-7],[4,46,-6],shadow);
  drum(p,2,[-7,31,-8],10,1.5,'door-leaf');
  for (const r of [4.5,8.5]) toroid(p,2,[-7,31,-10],r,1.5,'enamel-cream');
  drum(p,2,[-7,31,-10],2.2,1.8,yellow);
  tube(p,[-13,23,-10],[-16,20,-11],1.3,'enamel-cream');
  tube(p,[-16,20,-11],[-12,19,-11],1.6,yellow);
  plate(p,[7,13,-15],[21,50,-13],'oxide-red-primer',1);
  for (const y of [21,25,29]) plate(p,[10,y,-16],[18,y+1,-14],shadow);
  for (const y of [32,39]) tube(p,[8,y,-14],[8,y,-16],1.4,frame);
  tube(p,[8,32,-16],[8,39,-16],1.2,zinc);
  p.relief(pt(10,39,-16),pt(19,48,-14),[0,1],(x,y)=>Math.abs(x)<1.8*U||Math.abs(y)<1.8*U,'med-white');
  plate(p,[-24,53,-16],[24,56,16],'paint-red',1);
  return p;
}

function strappedCrate() {
  const p = new RoomParts('l0-strapped-crate');
  for (const x of [-17,17]) plate(p,[x-3,0,-15],[x+3,4,15],'wood-walnut',1);
  plate(p,[-23,4,-15],[23,30,15],'wood-walnut');
  for (let i=0;i<4;i++) {
    const z=-15+7.5*i;
    plate(p,[-23,30,z],[23,32,z+6.5],i===1?'stash-pine':'table-oak');
  }
  for (const s of [-1,1]) {
    for (let i=0;i<3;i++) {
      const y=5+8*i;
      plate(p,[-22,y,s<0?-16:15],[22,y+7,s<0?-15:16],i===1?'bench-ash':'table-oak');
    }
    for (const x of [-20,20]) plate(p,[x-2,4,s<0?-16:15],[x+2,31,s<0?-15:16],'wood-walnut');
  }
  for (const x of [-13,13]) {
    plate(p,[x-1.5,31,-16],[x+1.5,33,16],frame);
    for (const s of [-1,1]) {
      plate(p,[x-1.5,4,s<0?-16:15],[x+1.5,32,s<0?-15:16],frame);
      plate(p,[x-2.5,16,s<0?-16:15],[x+2.5,20,s<0?-15:16],rim);
    }
  }
  for (const x of [-23,23]) plate(p,[x<0?-24:23,4,-15],[x<0?-23:24,31,15],'table-oak');
  return p;
}

function bowStairs() {
  const p=new RoomParts('l0-bow-stairs');
  // Eight nosings rise westward to the forecastle. The stringers are open underneath.
  for(let i=0;i<8;i++){
    const x=40-(i+1)*10, y=(i+1)*8;
    plate(p,[x,y-3,-32],[x+10,y,32],'deck-plate-b');
    plate(p,[x+8,y-3,-32],[x+10,y,32],i===0||i===7?yellow:rim);
    for(const z of [-29,26]) plate(p,[x,y-6,z],[x+10,y-3,z+3],frame);
  }
  for(const z of [-30,30]){
    tube(p,[38,2,z],[-38,62,z],2,frame);
    for(const [x,y] of [[35,8],[-5,40],[-35,64]])
      tube(p,[x,y,z],[x,y+27,z],1.6,zinc);
    tube(p,[35,35,z],[-35,91,z],1.7,zinc);
    tube(p,[35,21,z],[-35,77,z],1.25,rim);
  }
  return p;
}

function forecastleStep(span:number,behindStairs=false){
  const p=new RoomParts(behindStairs?'l0-step-backing':'l0-step-'+span), end=span*16;
  // X=0 is the step face. The upper deck sheet covers its top quarter metre.
  plate(p,[-5,0,-end],[0,56,end],'wall-mid');
  plate(p,[-2,0,-end],[1,7,end],shadow);
  if(behindStairs)return p;
  for(let z=-end+9;z<end;z+=32){
    plate(p,[0,7,z-2],[2,56,z+2],frame);
    plate(p,[2,7,z-3],[3,56,z+3],rim);
  }
  return p;
}

function waveWall(){
  const p=new RoomParts('l0-wave-wall');
  // A shallow chevron with the nose facing the bow. Each folded bay meets its neighbour.
  for(const side of [-1,1]) for(let i=0;i<14;i++){
    const z=side>0?i*16:-(i+1)*16;
    const x=-24+2*i, top=42-Math.floor(i/4)*2;
    plate(p,[x,0,z],[x+4,top,z+16],'wall-mid');
    plate(p,[x-1,top-2,z],[x+5,top,z+16],rim);
    if(i%3===1){
      tube(p,[x+3,top-3,z+8],[x+14,3,z+8],2,frame);
      plate(p,[x+2,0,z+4],[x+17,3,z+12],frame,1);
    }
  }
  return p;
}

function sternBitts(){
  const p=new RoomParts('l0-stern-bitts');
  plate(p,[-24,0,-12],[24,3,12],frame,2);
  for(const x of [-12,12]){
    drum(p,1,[x,5,0],9,2,rim);
    drum(p,1,[x,14,0],7,8,'machine-petrol');
    drum(p,1,[x,23,0],9,2,frame);
    drum(p,1,[x,25,0],8,1,yellow);
  }
  return p;
}

export const bowModels: Record<string, () => RoomParts> = {
  'l0-step-backing':()=>forecastleStep(2,true),
  'l0-bow-stairs':bowStairs, 'l0-wave-wall':waveWall, 'l0-stern-bitts':sternBitts,
  ...Object.fromEntries([2.25,6,4.25].map(span=>['l0-step-'+span,()=>forecastleStep(span)])),
  'l0-door-frame-a':()=>deckDoorFrame(false),
  'l0-door-frame-b':()=>deckDoorFrame(true),
  ...Object.fromEntries([false,true].flatMap(wide=>[false,true].map(recessed=>
    [beamSillKey(wide,recessed),()=>beamSill(wide,recessed)]))),
  'l0-v6-companionway': ()=>companionway(),
  'l0-v6-sealed': ()=>companionway(true),
  'l0-foremast': foremast,
  'l0-windlass-port': () => windlass(-1),
  'l0-windlass-starboard': () => windlass(1),
  'l0-mooring-winch': mooringWinch,
  'l0-spare-anchor': spareAnchor,
  'l0-liferaft-cradle': liferaftCradle,
  'l0-cable-spool': cableSpool,
  'l0-fire-cabinet': fireCabinet,
  'l0-strapped-crate': strappedCrate,
};
