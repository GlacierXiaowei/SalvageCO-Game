import { buildGalley, buildFireStation } from './interior-l0.ts';
import { buildAnchorLocker, buildDamageControl, buildPaintLocker } from './interior-b1-fore.ts';
import { furnishB2 } from './interior-b2.ts';
import { RoomParts, buildRoom, buildCrewLoungeFurniture, buildL0TeaLounge, officerBench, lifejacketLocker, corridorEnd, ENGINE_SERVICE_NORTH, remainingPane, indoorLegacySolids, type Fracture, type RoomSolid } from './room-models.ts';
import { UPPER_JUNCTIONS, type UpperJunctionId, L0_JUNCTIONS, B1_JUNCTIONS, B2_JUNCTIONS, SOCKET_SIZES, fixedRoomSockets, fixedRoomSize, type L0JunctionId, type B1JunctionId, type B2JunctionId, type JunctionId, ROOM_MODULES, type RoomModuleId, type Side, type Socket } from './room-modules.ts';
import { beam, frameWear, precisionCeiling, precisionDeck, precisionWall, recessedDeckBay, type DeckGrid } from './room-kit.ts';
import type { V3 } from './voxel-shapes.ts';
import { onWall } from './decals.ts';
import { BRIDGE_WINDOW_HEADER_DEPTH } from './l1-l2-assets.ts';
import { assembleShip, type PlacedRoom } from '../logic/ship-assembler.ts';

function useIndoorCollision(p:RoomParts,solids:RoomSolid[]){
  indoorLegacySolids.set(p,p.solids);
  p.solids=solids;
}

// Fixture envelopes in the same 1/32 m grid and orientation as the furnishings.
function fixtureBox(x:number,z:number,turn:0|1|2|3,low:V3,high:V3):RoomSolid{
  const at=([a,y,b]:V3):V3=>[(x+[a,-b,-a,b][turn])/32,y/32,(z+[b,a,-b,-a][turn])/32];
  const a=at(low),b=at(high);
  return {min:[Math.min(a[0],b[0]),a[1],Math.min(a[2],b[2])],
    max:[Math.max(a[0],b[0]),b[1],Math.max(a[2],b[2])]};
}

const b2StoresCollision=[
  fixtureBox(3,-44,0,[-65,0,-14],[65,99,13]),
  fixtureBox(-78,-23,3,[-28,0,-14],[28,98,13]),
  fixtureBox(-79,31,3,[-22,34,-13],[23,101,5]),
  fixtureBox(-44,-8,0,[-20,0,-13],[19,29,13]),
  fixtureBox(-65,35,0,[-19,0,-16],[19,23,18]),
  fixtureBox(-65,35,0,[-13,23,-9],[12,39,11]), // Toolbox on the crate.
  fixtureBox(-28,-17,0,[-16,108,-4],[28,120,4]),
  fixtureBox(-28,-17,0,[-5,72,-4],[7,108,5]), // Hoist and hook.
  fixtureBox(76,9,1,[-39,0,-14],[40,103,13]),
  fixtureBox(42,-7,0,[-20,0,-13],[20,35,13]),
];

const b1FurnishedCollision={
  anchorLocker:[
    ...[-71,71].map(z=>fixtureBox(-66,z,0,[-27,0,-27],[27,30,28])),
    ...[-71,71].map(z=>fixtureBox(-85,z,0,[-6,28,-6],[6,120,6])),
    fixtureBox(77,-5,1,[-27,0,-12],[27,34,13]),
    fixtureBox(80,66,1,[-23,0,-10],[23,60,12]),
    fixtureBox(77,-60,1,[-20,0,-15],[20,40,15]),
    fixtureBox(77,-5,1,[7,34,0],[21,44,15]), // Bench vise.
    fixtureBox(-85,0,3,[-34,42,-2],[31,53,14]), // Header and handwheels.
    fixtureBox(-85,0,3,[-34,49,-3],[-26,120,5]),
    fixtureBox(0,0,0,[-36,0,-93],[48,2,99]), // Center raised deck plate.
  ],
  paintLocker:[
    fixtureBox(-91,-6,3,[-58,0,-13],[58,101,13]),
    fixtureBox(0,75,2,[-89,0,-13],[89,101,13]),
    fixtureBox(91,24,1,[-36,0,-13],[36,101,13]),
    fixtureBox(88,-51,1,[-30,0,-12],[30,38,12]),
    fixtureBox(88,-18,1,[-7,21,-7],[7,120,7]), // Vent riser.
    fixtureBox(88,-51,1,[-23,34,-7],[-9,54,8]), // Mixing pot and paddle.
    fixtureBox(88,-51,1,[2,34,-4],[19,42,8]), // Scale.
    fixtureBox(76,-77,0,[-8,0,-8],[8,22,8]), // Spill bin.
  ],
  engineControl:[
    {min:[-2.4375,0,-2.4375],max:[-1.96875,.6875,2.625]},
    {min:[-2.4375,.6875,-2.4375],max:[-1.59375,.84375,2.625]},
    {min:[2.09375,0,-2.9375],max:[2.84375,2.46875,2.5]},
    {min:[2.40625,2.46875,-2.84375],max:[2.71875,2.71875,2.40625]},
    {min:[-1.34375,0,2.625],max:[-.71875,.875,3.34375]},
    {min:[-.71875,.71875,2.625],max:[.59375,.875,3.34375]},
    {min:[-.6875,1.40625,2.890625],max:[.28125,1.84375,3.34375]}, // Wall-mounted PPE rail and gear.
    {min:[.375,0,2.75],max:[.5625,.71875,3.34375]},
    {min:[.875,1.0625,2.65625],max:[1.875,2.34375,3.3125]},
    {min:[-1.34375,0,-1.53125],max:[-.8125,.9375,-.96875]},
    {min:[-1.34375,0,.6875],max:[-.8125,.9375,1.25]},
    {min:[-.5625,0,1.9375],max:[0,.9375,2.4375]},
    {min:[-2.375,.84375,.15625],max:[-1.75,1.0625,1.875]}, // CRT bank.
    {min:[-2.375,.84375,-2.375],max:[-1.8125,.9375,-.09375]}, // Gauge bank.
    {min:[.21875,.875,2.875],max:[.4375,1.25,3.0625]}, // Desk fixture.
    ...[-1.96875,1.65625].map((z):RoomSolid=>({min:[2.375,2.71875,z-.1875],max:[2.75,3.75,z+.1875]})),
  ],
} satisfies Partial<Record<B1JunctionId,RoomSolid[]>>;

const optimizedStair=(spec:Spec)=>spec.id==='CON-03'&&spec.grid!==undefined&&
  !spec.l0&&spec.upper!=='L+2';

export const ROOM_GROUPS = {
  // Keep the furnished junctions within the per-pack cooking budget.
  junctions:['CON-02','CON-04'],
  small:['CON-01','RM-S01','RM-S02','RM-S03','RM-S04','RM-S05'],
  medium:['CON-03','RM-M01','RM-M02','RM-M03','RM-M04'],
  freight:['RM-L01'], breach:['RM-L02'], engine:['RM-L03'],
} as const satisfies Record<string,readonly RoomModuleId[]>;
type Spec = {l0?:boolean; upper?:'L+1'|'L+2'; grid?:DeckGrid; id:RoomModuleId; side:Side|'interior'; sockets:readonly Socket[]; mask:number; shaftX?:number;
  junction?:JunctionId; wear?:number; hydrant?:boolean; passage?:'open'|'portal'|'mouth'; cap?:'floor'; variant?: import("./room-models.ts").ShipVariant; doorStyles?:readonly [number,number]};
const sides=['bow','stern','port','starboard'] as const;
const offset=(s:Socket)=>s.pos[s.normal[0]===0?0:2];
const join={kind:'join'} as const;
const roofEnd={kind:'roof'} as const;

function pipeEndHeader(p:RoomParts,edge:number,h:number,hz:number){
  const inner=edge-Math.sign(edge)*.0625;
  p.block([Math.min(edge,inner),h-5/32,-hz+.125],[Math.max(edge,inner),h,hz-.125],'door-frame');
}

export function partKey({id,side,sockets,mask,shaftX,doorStyles,variant,cap,wear,hydrant,passage,junction,grid,l0,upper}:Spec) {
  if(junction)return `con-02/join-${junction.toLowerCase()}`;
  const profile=side==='interior'?'':sockets.map(s=>`${s.type}${offset(s)}`).join('');
  const frames=doorStyles?`-frames-${doorStyles.join('')}`:'';
  const deck=upper&&grid?`-l${upper[2]}-${grid.x}-${grid.z}-r${grid.turns}`:l0?'-l0':grid?.thickness===.125?(side==='interior'?`-b1-${grid.x}-${grid.z}-r${grid.turns}`:'-b1'):grid?'-b2':'';
  return `${id.toLowerCase()}/${side}-${mask}${profile.toLowerCase()}${shaftX===undefined?'':shaftX<0?'-west':'-east'}${cap?`-${cap}`:''}${frames}${variant?`-${variant}`:''}${wear?`-wear${wear}`:''}${hydrant?'-hydrant':''}${passage?`-${passage}`:''}${deck}`;
}
function builtJunction(id:B2JunctionId){
  const site=B2_JUNCTIONS[id],p=new RoomParts('CON-02');
  const hx=site.size[0]/2,hz=site.size[2]/2,ceiling=3.75;
  const grid={x:site.x,z:site.z,turns:0};
  const collision=id==='n2'?[] as RoomSolid[]:undefined;
  precisionDeck(p,hx,hz,true,[],undefined,grid);
  collision?.push(...p.solids);
  // Frame stations land on solid web between the door jambs. The aft station in the
  // west corridor spans the full open turn, from the north wall to the south wall.
  const cabin = id==='n1'||id==='n2'||id==='n3';
  const stations = cabin ? [-1.5,1.5] : {
    foreCorridor: [-36.5, -33.5], westCorridor: [3.25, 8.5, 13.5],
    southTurn: [], portGallery: [21.75, 25.75], starboardGallery: [21.75, 25.75],
  }[id].map(x => x - site.x);
  precisionCeiling(p, hx, hz, ceiling, () => {}, frameWear(id,site.x,site.z,'ceiling'), {
    topY: 3.875, inset: cabin ? .125 : 0, noLamp: true, serviceFrames: stations, grilleOnly: id==='n2', beamStations: stations,
    collisionWithoutFittings:collision,
    pipeEnds:id==='starboardGallery'?{west:roofEnd}:undefined,
  });
  if(id==='starboardGallery')pipeEndHeader(p,-hx,ceiling,hz);
  const acrossTurn = 18.75 - site.x;
  if (id === 'westCorridor') {
    const north = site.z - hz;
    const south = B2_JUNCTIONS.southTurn.z + B2_JUNCTIONS.southTurn.size[2] / 2;
    p.translated([0, 0, (north + south)/2 - site.z], span => {
      beam(span, acrossTurn, ceiling, (south - north)/2, frameWear(id,site.x,(north+south)/2,'ceiling'), 4/32, 0, undefined, true);
    });
  }

  const wallStart=p.solids.length;
  for (const side of sides) {
    const end = side === 'bow' || side === 'stern';
    let half = end ? hz : hx;
    const face = (side === 'bow' || side === 'port' ? -1 : 1) * (end ? hx : hz);
    let centerShift = 0;
    if (side === 'stern' && id === 'southTurn') continue;
    if (side === 'stern' && id === 'westCorridor') {
      // One X=20 wall owns both sides of Z=1. Its south end is the open passage at Z=3.
      const north = site.z - hz;
      const south = B2_JUNCTIONS.starboardGallery.z - B2_JUNCTIONS.starboardGallery.size[2]/2;
      half = (south - north)/2;
      centerShift = (south + north)/2 - site.z;
    }
    const openings = site.sockets.filter(s => s.side === side).map(socket => {
      const [width,height] = SOCKET_SIZES[socket.type];
      const clear = socket.passage === 'clear';
      const span = socket.width ?? (2*Math.round(width*16) + 10)/32;
      const head = (Math.round((socket.pos[1] + height)*32) + 5)/32;
      return { mid: offset(socket) - centerShift, width: span, sill: 0,
        top: clear && span >= 3 ? ceiling : head, open: true, raw: true };
    });
    if (openings.some(d => d.top === ceiling && d.width >= 2*half)) continue;
    const ribs = end ? [] : [...stations];
    if ((side === 'port' && id === 'westCorridor') || (side === 'starboard' && id === 'southTurn')) {
      ribs.push(acrossTurn);
    }
    p.translated([0,0,centerShift], wall => {
      // At the open turn there is no transverse wall to fill the usual corner rebate.
      const returns: [boolean, boolean] = [id !== 'starboardGallery', id !== 'southTurn'];
      const wear=frameWear(id,site.x+(end?face:0),site.z+centerShift+(end?0:face),side);
      precisionWall(wall, side, face, half, ceiling, openings, false, wear, undefined, undefined, ribs, returns);
      wall.precisionPatina(side, face, half, openings);
    });
  }
  collision?.push(...p.solids.slice(wallStart));
  if(cabin) furnishB2(p,id);
  if(collision)useIndoorCollision(p,[...collision,...b2StoresCollision]);
  return p;
}

export function b2LampSites(id:JunctionId):V3[]{
  return id==='n1'||id==='n2'||id==='n3' ? [[0,3.75,0]] : [];
}

const b1Roof=3.75;
const isB1Junction=(id:JunctionId):id is B1JunctionId=>Object.hasOwn(B1_JUNCTIONS,id);

// Each transverse frame runs between physical bulkheads. The three connected
// bow bays and the central corner share long frames at their open interfaces.
function b1Frames(id:B1JunctionId):number[]{
  const site=B1_JUNCTIONS[id], x=site.x, hx=site.size[0]/2;
  switch(id){
    case 'anchorBypass': return [-44,-40,-36.5].map(at=>at-x);
    case 'b1ForeCorridor': return [-36.5,-32].map(at=>at-x);
    case 'anchorTurn': return [-36.5-x];
    case 'b1CentralCorridor': return [3.5,7,9,13.5,15,18.75].map(at=>at-x);
    case 'cargoTurn': return [3.5-x,7-x];
    default: {
      const count=Math.max(2,Math.round(hx/1.75));
      return Array.from({length:count},(_,i)=>Math.round((-hx+(i+.5)*2*hx/count)*32)/32);
    }
  }
}
const gratedB1=(id:B1JunctionId)=>id==='cargoLanding'||id==='cargoCatwalkWest'||id==='cargoCatwalkEast'||id==='engineCatwalk';
export function b1LampSites(id:B1JunctionId):V3[]{
  if(gratedB1(id)||id.endsWith('PipeBand'))return [];
  const frames=b1Frames(id),sites:V3[]=[];
  for(let n=1;n<frames.length;n++)
    if(frames[n]-frames[n-1]>=1.75)sites.push([(frames[n]+frames[n-1])/2,b1Roof,0]);
  // The bow connector is a slice of the full-width frame above the open return.
  if(id==='anchorTurn')sites.push([.71875,b1Roof,0]);
  return sites;
}

function b1Grate(p:RoomParts,id:B1JunctionId){
  const site=B1_JUNCTIONS[id], hx=site.size[0]/2,hz=site.size[2]/2;
  const left=-hx,right=hx,front=-hz,back=hz;
  // All slats register in ship coordinates, including the 3 m west landing.
  const alongZ=id==='cargoLanding', start=alongZ?front:left,limit=alongZ?back:right;
  const origin=alongZ?site.z:site.x;
  for(let w=Math.floor((start+origin)*4)/4;w<limit+origin;w+=.25){
    const a=Math.max(start,w-origin), b=Math.min(limit,w-origin+.09375);
    if(b>a)p.block(alongZ?[left,-.09375,a]:[a,-.09375,front],alongZ?[right,0,b]:[b,0,back],'worn-steel',false);
  }
  // The swimmer is wider than the slots; the running surface is one envelope.
  p.solids.push({min:[left,-.09375,front],max:[right,0,back]});
  for(const z of [front,(front+back)/2-.03125,back-.0625])
    p.block([left,-.1875,z],[right,-.09375,z+.0625],'door-frame');
  for(const x of [left,right-.0625])p.block([x,-.09375,front],[x+.0625,0,back],'marine-steel',false);
  // Rails run along the drop and stop at the adjacent walking strips.
  const rail=(x0:number,z0:number,x1:number,z1:number,shareLastPost=false)=>{
    const count=Math.ceil(Math.hypot(x1-x0,z1-z0)/1.75);
    for(let i=0;i<=(shareLastPost?count-1:count);i++){
      const x=x0+(x1-x0)*i/count,z=z0+(z1-z0)*i/count;
      p.block([x-.03125,0,z-.03125],[x+.03125,.9375,z+.03125],'door-frame');
    }
    for(const [y,color] of [[.4375,'wall-rib'],[.90625,'marine-steel']] as const)
      p.bar([x0,y,z0],[x1,y,z1],.03125,color,true);
  };
  if(id==='cargoLanding'){
    rail(right-.0625,front+.125,right-.0625,back-.125);
    rail(left+.0625,front+.125,right-.0625,front+.125,true);
  } else if(id==='engineCatwalk'){
    const z=back-.09375, stairLeft=-3.125, stairRight=-1.875;
    rail(left+.125,z,stairLeft,z);
    rail(stairRight,z,right-.125,z);
    engineServiceSteps(p,back,ENGINE_SERVICE_NORTH.edge-site.z,stairLeft,stairRight,z);
  } else rail(id==='cargoCatwalkWest'?left+2.125:left+.125,front+.09375,right-.125,front+.09375);
  // Butt the steel against the upper hold's finished wall face. Keep full-
  // depth tongues only in its actual openings, where they meet the next FFL.
  const wall=.21875;
  if(id==='cargoLanding')fitOpening(p,[left,-.25,.75],[left+wall,1,back]);
  if(id==='cargoCatwalkWest'){
    fitOpening(p,[left,-.25,front],[left+wall,1,back]);
    for(const [a,b] of [[left,-3],[-1,right]])
      fitOpening(p,[a,-.25,back-wall],[b,1,back]);
  }
  if(id==='cargoCatwalkEast')for(const [a,b] of [[left,-2],[2,right]])
    fitOpening(p,[a,-.25,back-wall],[b,1,back]);
  if(id==='engineCatwalk')fitOpening(p,[left,-.25,front],[right,1,front+wall]);
}

function engineServiceSteps(p:RoomParts,oldEdge:number,edge:number,left:number,right:number,railZ:number){
  const run=.3125,bottom=-.5;
  // Weld a lip to the grating over the exact run of the lower service platform.
  p.block([ENGINE_SERVICE_NORTH.left,-.09375,oldEdge],[ENGINE_SERVICE_NORTH.right,0,edge],'worn-steel');
  p.block([ENGINE_SERVICE_NORTH.left,bottom,oldEdge],[ENGINE_SERVICE_NORTH.right,-.09375,edge],'door-frame');
  for(const [i,top] of [-.15625,-.34375].entries()){
    const front=edge+i*run,back=front+run;
    p.block([left,bottom,front],[right,top-.03125,back],'door-frame');
    p.block([left,top-.03125,front],[right,top,back-.03125],'worn-steel');
    p.block([left,top-.03125,back-.03125],[right,top,back],'marine-steel');
    // The chevrons are cut into the steel surface on both treads.
    p.relief([left+.09375,top-.03125,front+.0625],[right-.09375,top,back-.0625],[0,2],
      (u,v)=>(u+Math.abs(v-2))%4===0,'wall-rib');
  }

  const end=edge+2*run;
  for(const x of [left,right]){
    p.block([x-.03125,bottom,end-.03125],[x+.03125,bottom+.9375,end+.03125],'door-frame');
    for(const [height,color] of [[.4375,'wall-rib'],[.90625,'marine-steel']] as const)
      p.bar([x,height,railZ],[x,bottom+height,end],.03125,color,true);
  }
}

function b1PipeBand(p:RoomParts,id:B1JunctionId){
  const site=B1_JUNCTIONS[id],hx=site.size[0]/2,hz=site.size[2]/2;
  const sign=site.z>0?-1:1, inner=sign*hz;
  // The watertight casing seals the full utility bay. Pipes sit in a shallow
  // service recess on its inboard side, flush with the specified footprint.
  const face=inner-sign*.4375,outer=-inner;
  p.block([-hx,-.125,Math.min(face,outer)],[hx,3.875,Math.max(face,outer)],'wall-mid');
  for(const [y,r,color] of [[.75,.125,'galvanized-pipe'],[1.5,.15625,'copper-pipe'],[2.375,.1875,'galvanized-pipe']] as const){
    const z=face+sign*(r+.03125);
    p.drum(0,[0,y,z],r,hx,color,true);
    for(let x=-hx+.5;x<hx-.125;x+=2.5)p.drum(0,[x,y,z],r+.03125,.0625,'door-frame',true);
  }
  for(const x of [-hx,hx-.125])p.block([x,-.125,-hz],[x+.125,3.875,hz],'door-frame');
}

type B1Opening=Parameters<typeof precisionWall>[5][number];
function b1Window(p:RoomParts,side:'bow'|'port',face:number,left:number,right:number,collision?:RoomSolid[]):B1Opening{
  const sill=.71875,head=3.1875,edge=.125;
  // Narrow sidelights share the adjacent steel door jamb and corner post.
  const jamb=right-left<1?.0625:edge;
  const first=p.solids.length;
  const piece=(a:number,b:number,y:number,t:number,d0:number,d1:number,color:string)=>
    p.block(side==='bow'?[face+d0,y,a]:[a,y,face+d0],side==='bow'?[face+d1,t,b]:[b,t,face+d1],color);
  piece(left,right,sill,sill+edge,0,.21875,'door-frame');
  piece(left,right,head-edge,head,0,.21875,'door-frame');
  for(const s of [-1,1]){
    const a=s<0?left:right-jamb;
    piece(a,a+jamb,sill+edge,head-edge,0,.21875,'marine-steel');
  }
  collision?.push(...p.solids.slice(first));
  const axis=side==='bow'?'x':'z',glass=face+.0625,start=left+jamb,end=right-jamb;
  if(side==='bow'){
    // The panorama keeps a broad fractured sheet across the transom. Deep
    // tongues lie between the swimming lanes, with smaller remnants on the sill.
    remainingPane(p,axis,glass,start,end,head-edge,true,[
      [0,1.03],[.025,.61],[.08,.37],[.14,.48],[.18,.16],[.227,1.04],
      [.25,.73],[.28,.87],[.35,.25],[.42,.48],[.48,.17],[.54,0],[.61,.31],
      [.67,.97],[.72,.62],[.75,.71],[.82,.22],[.88,.35],[.94,.22],[1,1.22],
    ],collision,.25);
    remainingPane(p,axis,glass,start,end,sill+edge,false,[
      [0,.65],[.035,.2],[.10,.28],[.17,0],[.23,0],[.28,.47],[.33,.28],
      [.40,.22],[.47,0],[.63,.12],[.70,.42],[.75,.17],[.83,0],[.90,.13],[.97,.24],[1,.67],
    ],collision,.25);
  }else{
    // Opposite corners survived in the two tall sidelights beside the door.
    const headProfile:Fracture=[
      [0,.78],[.12,.50],[.3,.34],[.44,.49],[.64,.21],[.78,.3],[1,.07],
    ];
    const sillProfile:Fracture=[
      [0,.06],[.18,.14],[.36,.08],[.57,.25],[.70,.16],[.84,.23],[1,.35],
    ];
    const mirror=(profile:typeof headProfile)=>left<0?profile:profile.map(([t,h])=>[1-t,h] as const).reverse();
    remainingPane(p,axis,glass,start,end,head-edge,true,mirror(headProfile));
    remainingPane(p,axis,glass,start,end,sill+edge,false,mirror(sillProfile));
  }
  return {mid:(left+right)/2,width:right-left,sill,top:head,open:true,raw:true};
}

import { furnishB1Aft } from './interior-b1-aft.ts';
function buildB1Junction(id:B1JunctionId){
  const site=B1_JUNCTIONS[id],p=new RoomParts('CON-02'),hx=site.size[0]/2,hz=site.size[2]/2;
  if(gratedB1(id)){b1Grate(p,id);return p;}
  if(id.endsWith('PipeBand')){b1PipeBand(p,id);return p;}
  const bays=Math.max(1,Math.round(hx/3.5));
  for(let n=0;n<bays;n++){
    const start=Math.round((-hx+2*hx*n/bays)*32)/32,end=Math.round((-hx+2*hx*(n+1)/bays)*32)/32;
    const mid=(start+end)/2,grid={x:site.x+mid,z:site.z,turns:0,thickness:.125};
    const seed=(Math.imul(Math.round(grid.x*32),73)^Math.imul(Math.round(grid.z*32),193))>>>0;
    p.translated([mid,0,0],q=>{
      if(id==='crewLounge')precisionDeck(q,(end-start)/2,hz,true,[],undefined,grid);
      else recessedDeckBay(q,(end-start)/2,hz,grid,seed);
    });
  }
  const collision=id==='anchorLocker'||id==='paintLocker'||id==='engineControl'?[] as RoomSolid[]:undefined;
  const frames=b1Frames(id);
  if(id==='engineTurn'){
    // Close the exposed edge below the landing. Its west face butts against
    // the engine-room wall at x=44, clear of the grating and its stringers.
    p.block([-hx,-.375,-hz],[-hx+.125,-.125,hz],'wall-top');
  }
  // The roof plate meets the next deck's upper lamina at +3.875.
  precisionCeiling(p,hx,hz,b1Roof,()=>{},0,{
    topY:3.875,noLamp:true,serviceFrames:frames,beamStations:[],
    grilleOnly:['anchorLocker','paintLocker','engineControl','engineTurn','b1StairLobby','b1ForeCorridor'].includes(id),
    collisionWithoutFittings:collision,
  });
  for(const x of frames){
    if(id==='crewLounge')continue;
    let north=site.z-hz,south=site.z+hz;
    if(id==='b1StairLobby')north=B1_JUNCTIONS.crewLounge.z-B1_JUNCTIONS.crewLounge.size[2]/2;
    if(site.x+x===-36.5){
      if(id==='b1ForeCorridor'||id==='anchorTurn')continue;
      if(id==='anchorBypass')south=1.5;
    }
    if(site.x+x===3.5||site.x+x===7){
      if(id==='cargoTurn')continue;
      if(id==='b1CentralCorridor')south=5;
    }
    const midZ=(north+south)/2;
    p.translated([0,0,midZ-site.z],q=>{
      const roof=collision?[] as RoomSolid[]:undefined;
      beam(q,x,b1Roof,(south-north)/2,frameWear(id,site.x,midZ,'ceiling'),.125,0,undefined,true,false,roof);
      if(roof)for(const {min,max} of roof)collision!.push({
        min:[min[0],min[1],min[2]+midZ-site.z],
        max:[max[0],max[1],max[2]+midZ-site.z],
      });
    });
  }
  for(const side of sides){
    const start=p.solids.length;
    const end=side==='bow'||side==='stern',half=end?hz:hx;
    const face=(side==='bow'||side==='port'?-1:1)*(end?hx:hz);
    const openings:B1Opening[]=site.sockets.filter(s=>s.side===side).map(s=>{
      const [width,height]=SOCKET_SIZES[s.type];
      return {mid:offset(s),width:s.width??(2*Math.round(width*16)+10)/32,sill:0,
        top:s.width!==undefined&&s.width>=2?b1Roof:(Math.round((s.pos[1]+height)*32)+5)/32,open:true,raw:true};
    });
    if(openings.some(d=>d.width>=2*half&&d.top===b1Roof))continue;
    if(id==='engineControl'&&side==='bow')openings.push(b1Window(p,side,face,-half+.25,half-.25,collision));
    const wallStart=id==='engineControl'&&side==='bow'?p.solids.length:start;
    if(id==='tallyOffice'&&side==='port'){
      openings.push(b1Window(p,side,face,-half+.125,-.96875),b1Window(p,side,face,.96875,half-.125));
    }
    const returns=([-hx,hx] as const).map((_,n)=>{
      const endSide=n===0?'bow':'stern';
      return !site.sockets.some(s=>s.side===endSide&&s.width!==undefined&&
        Math.abs(offset(s)-(side==='port'?-hz:hz))<=s.width/2);
    }) as [boolean,boolean];
    const wear=frameWear(id,site.x+(end?face:0),site.z+(end?0:face),side);
    precisionWall(p,side,face,half,b1Roof,openings,false,wear,undefined,undefined,end?[]:frames,returns);
    p.precisionPatina(side,face,half,openings);
    collision?.push(...p.solids.slice(wallStart));
  }
  if(id==='anchorLocker'){
    // The two windlass pipes descend through this liner, outboard of the nearest beam.
    for(const z of [-71/32,71/32]){
      const x=-85/32, bore=5/32;
      fitOpening(p,[x-bore,b1Roof,z-bore],[x+bore,3.875,z+bore]);
    }
  }
  if(id==='anchorLocker')buildAnchorLocker(p,b1Roof);
  if(id==='paintLocker')buildPaintLocker(p,b1Roof);
  if(id==='damageControl')buildDamageControl(p);
  if(id==='crewLounge')buildCrewLoungeFurniture(p);
  furnishB1Aft(p,id);
  if(id==='anchorLocker'||id==='paintLocker'||id==='engineControl')
    useIndoorCollision(p,[{min:[-hx,-.125,-hz],max:[hx,0,hz]},...collision!,...b1FurnishedCollision[id]]);
  return p;
}

function fitOpening(p:RoomParts,lo:[number,number,number],hi:[number,number,number]){
  p.carve(lo,hi);
  p.solids=p.solids.flatMap(b=>{
    if(lo.some((v,i)=>v>=b.max[i]||hi[i]<=b.min[i]))return [b];
    const min=[...b.min] as [number,number,number],max=[...b.max] as [number,number,number],out:typeof p.solids=[];
    for(const i of [0,1,2] as const){
      if(min[i]<lo[i]){const at=[...max] as typeof max;at[i]=lo[i];out.push({min:[...min],max:at});min[i]=lo[i];}
      if(max[i]>hi[i]){const at=[...min] as typeof min;at[i]=hi[i];out.push({min:at,max:[...max]});max[i]=hi[i];}
    }
    return out;
  });
}

const l0Frames:Record<L0JunctionId,readonly number[]>={
  l0Pump:[-43.5,-40.5], l0Entrance:[18], l0SouthLink:[18], l0NorthHall:[18,22,26],
  l0ColdBypass:[29.5,32.5], l0NorthMerge:[35,37], l0V5:[], l0Service:[35,37],
  l0Kitchen:[21.5,25,28.5,32.5], l0Lounge:[40,44,48],
};
type JunctionPipeEnds = NonNullable<Parameters<typeof precisionCeiling>[6]>['pipeEnds'];
const l0PipeEnds:Partial<Record<L0JunctionId,JunctionPipeEnds>>={
  l0NorthHall:{east:join},
  l0ColdBypass:{west:join,east:join},
  l0NorthMerge:{west:join,east:join},
  l0Lounge:{west:join},
};
export function l0LampSites(id:L0JunctionId):V3[]{
  if(id==='l0V5')return [];
  const site=L0_JUNCTIONS[id],frames=l0Frames[id];
  const bays=frames.length===1?[frames[0]+1]:frames.slice(1).map((right,i)=>(right+frames[i])/2);
  return bays.map(x=>[x-site.x,3.75,0]);
}

// Two walls on opposite sides of a room boundary stop at the same plan vertex.
// Close the outside turn in the room that owns the missing quadrant.
const l0OutsideCorners: Partial<Record<L0JunctionId, readonly (readonly [number, number, 1 | -1])[]>> = {
  l0NorthHall: [[20, -3, -1], [28, -5, -1]],
  l0NorthMerge: [[34, -5, 1]],
  l0Lounge: [[38, -2, 1]],
};

function closeOutsideCorner(p:RoomParts, x:number, z:number, direction:1|-1, zDirection:1|-1=-1){
  // Cell heights and depths match the adjoining precisionWall finish.
  const bands = [
    [0, 7, 6, 'wall-skirt'], [7, 9, 4, 'wall-mid-gray-4'],
    [9, 13, 4, 'wall-mid-gray-2'], [13, 39, 4, 'wall-mid'],
    [39, 42, 6, 'door-frame'], [42, 120, 4, 'wall-top'],
  ] as const;
  for(const [bottom, top, cells, paint] of bands){
    const depth=cells/32, edge=x+direction*depth;
    const zEdge=z+zDirection*depth;
    p.block([Math.min(x,edge),bottom/32,Math.min(z,zEdge)],[Math.max(x,edge),top/32,Math.max(z,zEdge)],paint);
  }
}

function buildL0Junction(id:L0JunctionId){
  const site=L0_JUNCTIONS[id],p=new RoomParts('CON-02'),hx=site.size[0]/2,hz=site.size[2]/2;
  if(id==='l0V5'){
    // Place the liner outside the four-metre clear throat. Adjacent rooms
    // leave the innermost sheet to this piece, up to the upper deck plate.
    for(const [x,z,x1,z1] of [[-2.03125,-2.03125,-2,2.03125],[2,-2.03125,2.03125,2.03125],
      [-2,-2.03125,2,-2],[-2,2,2,2.03125]]){
      p.block([x,0,z],[x1,3.875,z1],'door-frame');
    }
    return p;
  }
  const frames=l0Frames[id].map(x=>x-site.x);
  const bays=Math.max(1,Math.round(hx/3));
  for(let i=0;i<bays;i++){
    const edge=(n:number)=>Math.round((-hx+n*hx*2/bays)*32)/32;
    const start=edge(i),end=edge(i+1),mid=(start+end)/2;
    const grid={x:site.x+mid,z:site.z,turns:0,thickness:.125};
    const seed=(Math.imul(Math.round(grid.x*32),73)^Math.imul(Math.round(grid.z*32),193))>>>0;
    p.translated([mid,0,0],q=>recessedDeckBay(q,(end-start)/2,hz,grid,seed));
  }
  const ceiling=site.size[1]-.25;
  precisionCeiling(p,hx,hz,ceiling,()=>{},0,{topY:id==='l0Pump'?4:3.875,noLamp:true,
    serviceFrames:frames,grilleOnly:id==='l0Kitchen',beamStations:[],pipeEnds:l0PipeEnds[id]});
  const roofWear=frameWear(id,site.x,site.z,'ceiling');
  for(const x of frames){
    // At X=18 the north hall, entrance and service link form one open bay.
    if(site.x+x===18){
      if(id==='l0Entrance')beam(p,x,3.75,8,roofWear,.125,0,undefined,true);
    }else beam(p,x,3.75,hz,roofWear,.125,0,undefined,true);
  }
  for(const side of sides){
    const end=side==='bow'||side==='stern',half=end?hz:hx;
    const face=(side==='bow'||side==='port'?-1:1)*(end?hx:hz);
    const openings=site.sockets.filter(s=>s.side===side).map(s=>{
      const [width,height]=SOCKET_SIZES[s.width===2?'B':s.type];
      return {mid:offset(s),width:s.passage==='clear'?s.width!:(2*Math.round(width*16)+10)/32,
        sill:0,top:s.passage==='clear'?3.75:(Math.round((s.pos[1]+height)*32)+5)/32,open:true,raw:true};
    });
    if(openings.some(d=>d.width>=2*half&&d.top===3.75))continue;
    const returns=([-hx,hx] as const).map((_,i)=>!site.sockets.some(s=>
      s.side===(i?'stern':'bow')&&s.passage==='clear'&&Math.abs(offset(s)-(side==='port'?-hz:hz))<=s.width!/2
    )) as [boolean,boolean];
    const wear=frameWear(id,site.x+(end?face:0),site.z+(end?0:face),side);
    precisionWall(p,side,face,half,3.75,openings,false,wear,undefined,undefined,end?[]:frames,returns);
    p.precisionPatina(side,face,half,openings);
  }
  for(const [x,z,direction] of l0OutsideCorners[id] ?? [])
    closeOutsideCorner(p,x-site.x,z-site.z,direction);
  if(id==='l0Entrance'){
    p.cbox([-hx+.125,2.59,-.60],[-hx+.1875,2.97,.60],1/32,'enamel-cream',true);
    p.decals.push(onWall('lab-exit','+x',-hx+.1875,0,2.78));
  }
  if(id==='l0Lounge')buildL0TeaLounge(p);
  if(id==='l0Kitchen')buildGalley(p,ceiling);
  if(id==='l0Pump')buildFireStation(p);
  if(['l0Lounge','l0NorthMerge','l0Service'].includes(id))
    fitOpening(p,[34-1/32-site.x,0,-2-1/32-site.z],[38+1/32-site.x,4,2+1/32-site.z]);
  return p;
}

// Stations are in ship coordinates. The north openings at X=28 and X=38 have
// no transverse bulkhead: a station on either side must end at an actual rib.
const upperFrames:Record<UpperJunctionId,readonly number[]>={
  l1Foyer:[19], l1NorthStair:[21.5,26.5], l1NorthShaft:[29,33,36.5],
  l1Southwest:[21.5,25.5], l1Cross:[39], l1Muster:[39,43], l1Briefing:[30,33.5,36.5],
  l1V5:[], l2Bridge:[15,18.75], l2NorthStair:[21.5,26.5],
  l2NorthChart:[29,33], l2Radio:[21.5,25.5],
};

export function upperLampSites(id:UpperJunctionId):V3[]{
  if(id==='l1Foyer')return [];
  const site=UPPER_JUNCTIONS[id],frames=upperFrames[id];
  // In the two-metre cross passages the fixture follows the long axis.
  if(frames.length===1)return [[frames[0]-site.x+.46875,3.75,0]];
  return frames.slice(1).map((right,i)=>[(frames[i]+right)/2-site.x,3.75,0]);
}

const upperCorners:Partial<Record<UpperJunctionId,readonly (readonly [number,number,1|-1,1|-1])[]>>={
  l1NorthShaft:[[28,-3,1,-1]],
  l1Cross:[[38,-2,1,-1]],
  l1Muster:[[40,0,-1,1]],
  l2Bridge:[[20,-3,-1,-1]],
  l2NorthChart:[[28,-3,1,-1]],
};

import { buildBridgeInterior, buildRadioInterior, buildBriefingInterior } from './interior-upper.ts';

const officerStairCutX=21;
const upperPipeEnds:Partial<Record<UpperJunctionId,JunctionPipeEnds>>={
  l1Foyer:{east:join},
  l1NorthStair:{west:join,east:join},
  l1NorthShaft:{west:join,east:join},
  l1Cross:{west:join},
  l1Southwest:{west:join},
  l2NorthStair:{west:join,east:join},
  l2NorthChart:{west:join},
};

// Each room owns its half of the solid wall end, joined on the plan boundary.
function finishOfficerStairWall(p:RoomParts,originX:number,face:number,inward:-1|1,top:number){
  const x=officerStairCutX-originX,back=x+1/32;
  const range=(depth:number)=>[Math.min(face,face+inward*depth),Math.max(face,face+inward*depth)] as const;
  const [lo,hi]=range(7/32);
  fitOpening(p,[20-originX,0,lo],[back,top,hi]);
  for(const [bottom,height,depth,paint] of [
    [0,7/32,6/32,'wall-skirt'],[7/32,9/32,4/32,'wall-mid-gray-4'],
    [9/32,13/32,4/32,'wall-mid-gray-2'],[13/32,39/32,4/32,'wall-mid'],
    [39/32,42/32,6/32,'door-frame'],[42/32,top,4/32,'wall-top'],
  ] as const){
    const [z0,z1]=range(depth);
    p.block([x,bottom,z0],[back,height,z1],paint);
  }
}

function buildUpperJunction(id:UpperJunctionId){
  const site=UPPER_JUNCTIONS[id],p=new RoomParts('CON-02');
  const hx=site.size[0]/2,hz=site.size[2]/2,roof=3.75;
  if(id==='l1V5'){
    for(const [x,z,x1,z1] of [[-2.03125,-2.03125,-2,2.03125],[2,-2.03125,2.03125,2.03125],
      [-2,-2.03125,2,-2],[-2,2,2,2.03125]])
      p.block([x,-.125,z],[x1,3.875,z1],'door-frame');
    return p;
  }
  const bays=Math.max(1,Math.round(hx/3));
  for(let i=0;i<bays;i++){
    const edge=(n:number)=>Math.round((-hx+n*2*hx/bays)*32)/32;
    const start=edge(i),end=edge(i+1),mid=(start+end)/2;
    const grid={x:site.x+mid,z:site.z,turns:0,thickness:.125};
    const seed=(Math.imul(Math.round(grid.x*32),73)^Math.imul(Math.round(grid.z*32),193))>>>0;
    p.translated([mid,0,0],q=>recessedDeckBay(q,(end-start)/2,hz,grid,seed));
  }
  const frames=upperFrames[id].map(x=>x-site.x);
  precisionCeiling(p,hx,hz,roof,()=>{},0,{
    topY:3.875,noLamp:true,serviceFrames:frames,grilleOnly:id==='l1Briefing',beamStations:[],
    pipeEnds:id==='l2Bridge'?{west:{kind:'wall',x:-hx+BRIDGE_WINDOW_HEADER_DEPTH},east:join}:upperPipeEnds[id],
    extraPipe:id==='l1Foyer'?{z:UPPER_JUNCTIONS.l1Southwest.z-UPPER_JUNCTIONS.l1Southwest.size[2]/2+.6875-site.z,
      ends:{east:join}}:undefined,
  });
  for(const x of frames){
    if(id==='l1Cross')continue;
    if(id==='l1Muster'&&x+site.x===39)
      p.translated([0,0,-site.z],q=>beam(q,x,roof,6,frameWear(id,site.x,0,'ceiling'),.125,0,undefined,true));
    else beam(p,x,roof,hz,frameWear(id,site.x,site.z,'ceiling'),.125,0,undefined,true);
  }
  for(const side of sides){
    if(id==='l2Bridge'&&side==='bow')continue; // Sill, jambs and fractured panes belong to the exterior.
    if(id==='l1Foyer'&&side==='stern')continue;
    const end=side==='bow'||side==='stern',half=end?hz:hx;
    const face=(side==='bow'||side==='port'?-1:1)*(end?hx:hz);
    const openings=site.sockets.filter(s=>s.side===side).map(s=>{
      const [width,height]=SOCKET_SIZES[s.width===2?'B':s.type];
      return {mid:offset(s),width:s.passage==='clear'?s.width!:(2*Math.round(width*16)+10)/32,
        sill:0,top:s.passage==='clear'?roof:(Math.round((s.pos[1]+height)*32)+5)/32,open:true,raw:true};
    });
    if(openings.some(d=>d.width>=2*half&&d.top===roof))continue;
    const returns=([-hx,hx] as const).map((_,i)=>
      !(id==='l2Bridge'&&!i)&&!site.sockets.some(s=>s.side===(i?'stern':'bow')&&
        s.passage==='clear'&&Math.abs(offset(s)-(side==='port'?-hz:hz))<=s.width!/2)
    ) as [boolean,boolean];
    const wear=frameWear(id,site.x+(end?face:0),site.z+(end?0:face),side);
    precisionWall(p,side,face,half,roof,openings,false,wear,undefined,undefined,end?[]:frames,returns);
    p.precisionPatina(side,face,half,openings);
    if(id==='l1NorthStair'&&side==='starboard')finishOfficerStairWall(p,site.x,face,-1,roof);
    if(id==='l1Southwest'&&side==='port')finishOfficerStairWall(p,site.x,face,1,roof);
  }
  for(const [x,z,sx,sz] of upperCorners[id]??[])closeOutsideCorner(p,x-site.x,z-site.z,sx,sz);
  if(id==='l1Foyer')p.decals.push(onWall('deck-l1','+x',-hx+.125,-2.1875,1.875));
  if(id==='l1Southwest'){
    // Recess the bench into the lining, leaving one steel cell behind the back.
    fitOpening(p,[21-site.x,0,5.375-site.z],[25.375-site.x,1.0625,5.96875-site.z]);
    // Flush the opposing rib tips across the seating bay: 5.375 - 3.15625 m clear.
    fitOpening(p,[21-site.x,0,3.15625-site.z],[25.375-site.x,2.1875,3.25-site.z]);
    p.translated([21-site.x,0,5.375-site.z],officerBench);
  }
  if(id==='l1Muster')p.translated([38.21875-site.x,0,-site.z],lifejacketLocker);
  if(['l1NorthShaft','l1Cross','l1Muster','l1Briefing'].includes(id))
    fitOpening(p,[34-1/32-site.x,-.125,-2-1/32-site.z],[38+1/32-site.x,3.875,2+1/32-site.z]);
  if(id==='l2Bridge')buildBridgeInterior(p);
  if(id==='l2Radio')buildRadioInterior(p);
  if(id==='l1Briefing')buildBriefingInterior(p,roof);
  return p;
}

export function makePart(spec:Spec,shaftRise?:number) {
  const {id,side,sockets,mask}=spec;
  if(spec.junction){
    if(Object.hasOwn(UPPER_JUNCTIONS,spec.junction))return buildUpperJunction(spec.junction as UpperJunctionId);
    if(Object.hasOwn(L0_JUNCTIONS,spec.junction))return buildL0Junction(spec.junction as L0JunctionId);
    return isB1Junction(spec.junction)?buildB1Junction(spec.junction):builtJunction(spec.junction as B2JunctionId);
  }
  const states=Object.fromEntries(sockets.map((s,i)=>[`${s.side}:${offset(s)}`,mask&(1<<i)?'open' as const:'sealed' as const]));
  if(spec.passage==='mouth'){
    // The hub has a 4 m envelope; return both flanks onto the corridor's 3.25 m shell.
    const p=new RoomParts(id), sign=side==='bow'||side==='port'?-1:1;
    const xFace=side==='bow'||side==='stern';
    const ledge=(lo:number,hi:number,y:number,top:number)=>{
      const face=sign<0?-2:1.875;
      p.block(xFace?[face,y,lo]:[lo,y,face],xFace?[face+.125,top,hi]:[hi,top,face+.125],'wall-mid');
    };
    for(const [lo,hi] of [[-2,-1.625],[1.625,2]])ledge(lo,hi,0,3.875);
    ledge(-1.625,1.625,2.8125,3.875);
    return p;
  }
  if(spec.passage){
    const p=new RoomParts(id);
    corridorEnd(p,side as 'bow'|'stern',true,spec.passage==='portal');
    return p;
  }
  const officerStair=spec.upper==='L+1'&&id==='CON-03';
  const collision=optimizedStair(spec)?[] as RoomSolid[]:undefined;
  const p=buildRoom(id,states,sockets,side,spec.shaftX,spec.l0?fixedRoomSize(id,'L0'):undefined,spec.wear,spec.doorStyles,shaftRise,spec.variant,spec.hydrant,spec.grid,
    officerStair,collision);
  if(officerStair){
    if(side==='port')finishOfficerStairWall(p,24,-3,1,4);
    if(side==='starboard')finishOfficerStairWall(p,24,3,-1,4);
    if(side==='interior'){
      const first=p.solids.length;
      const cut=officerStairCutX-24;
      p.block([-4,3.75,-3],[-3.875,3.875,3],'door-frame');
      p.block([-3.875,3.75,-3],[cut,3.875,-2.875],'door-frame');
      p.block([-3.875,3.75,2.875],[cut,3.875,3],'door-frame');
      collision!.push(...p.solids.slice(first));
    }
    if(side==='port'||side==='starboard')collision!.splice(0,collision!.length,...p.solids);
  }
  if(spec.upper==='L+1'&&id==='RM-S01'&&spec.grid?.turns===1)
    fitOpening(p,[-2-1/32,-.125,-3],[2+1/32,3.875,-3+1/32]);
  if(spec.l0&&id==='RM-M01'&&(side==='bow'||side==='port'))fitOpening(p,[-6,0,-4],[-6+1/32,4,-2+1/32]);
  if(spec.l0&&id==='RM-M02'&&side==='starboard')fitOpening(p,[-3-1/32,0,3-1/32],[1+1/32,4,3]);
  // The folded underside flanges reach z=-4.422 at the roof skin. Cut to
  // the enclosing voxel edge so the hanging steel clears the north lip.
  if(spec.variant&&id==='RM-L02'&&side==='interior')fitOpening(p,[-2,7,-4.4375],[7,8,5]);
  if(side==='interior'&&spec.variant){
    if(id==='CON-04')
      p.decals.push(onWall(spec.cap==='floor'?'deck-b2':'deck-b1','+x',-1.875,0,1.875));
    if(id==='CON-03'&&spec.grid&&!officerStair)
      p.decals.push(onWall(spec.upper==='L+2'?'deck-l2':spec.l0?'deck-l0':spec.variant==='bottom'?'deck-b2':'deck-b1','+x',-3.875,-2.1875,1.875));
  }
  // The full-width B/B leaves swing into the breach hold. Trim the low growth
  // in front of its two jambs without touching the wall skin or cargo fittings.
  if(id==='RM-L02'&&spec.variant&&side==='bow')
    for(const z of [-4,4])fitOpening(p,[-7.78125,0,z-1.25],[-7.5,.6875,z+1.25]);
  // The 8 m rooms own their upper bulkheads. Carry each B1 opening through
  // the underlying steel, ribs and their collision on the cargo/engine side.
  if(spec.variant){
    // The first hold's ceiling already reaches the outer wall line. Its mesh
    // owns the soffit above each cut; a second face here flickers in raking light.
    if(id==='RM-L01'&&side==='bow')fitOpening(p,[-8,3.625,-.5],[-7.25,8,2.5]);
    if((id==='RM-L01'&&side==='stern')||(id==='RM-L02'&&(side==='bow'||side==='stern'))){
      const x=side==='bow'?-8:7.25;
      fitOpening(p,[x,3.625,4],[x+.75,id==='RM-L01'?8:7.75,6]);
      if(id==='RM-L02'){
        // The end wall owns the 4U roof rebate. Return only its plate here:
        // the usual inner flange would overlap the adjoining ceiling panel.
        const inner=side==='bow'?-7.875:7.25;
        fitOpening(p,[inner,7.75,4],[inner+.625,8,6]);
      }
    }
    // The breach hold omits the last 4U of its longitudinal skins wherever
    // an end wall takes the corner. At catwalk height that end wall is gone.
    if(id==='RM-L02'&&side==='starboard'){
      for(const x of [-8,7.875])
        p.block([x,3.625,5.875],[x+.125,7.75,6],'wall-top');
    }
    if(id==='RM-L01'&&side==='starboard')fitOpening(p,[-3,3.625,5.25],[-1,6.625,6]);
    if(id==='RM-L02'&&side==='starboard')fitOpening(p,[-2,3.625,5.25],[2,7.75,6]);
    if(id==='RM-L03'){
      if(side==='bow')fitOpening(p,[-8,3.625,-6],[-7.25,7.75,-3]);
      if(side==='stern'){
        fitOpening(p,[7.25,3.625,-6],[8,7.75,-3]);
        fitOpening(p,[7.25,3.875,-3],[8,7.75,4]);
      }
    }
  }
  if(spec.variant){
    // The upper landing owns the 4U deck sheet. Reserve that thickness in
    // the lower wall/ceiling, but keep the outgoing stairs inside the well.
    const top=id.startsWith('RM-L')?8:4, lip=top-.125;
    const stairs=id==='CON-03'&&side==='interior'&&spec.variant!=='top';
    const shaft=id==='CON-04'&&side==='interior';
    const minY=shaft?(spec.cap==='floor'?-.5:-.125):stairs&&spec.variant!=='bottom'?-.125:-Infinity;
    const openFlight=(x:number,z:number)=>x>=-2.15625&&x<2.25&&z>=-.875&&z<.875;
    const prior=p.model.clip;
    p.model.clip=v=>v[1]>=minY&&
      (v[1]<lip||stairs&&openFlight(v[0],v[2])||shaft&&Math.abs(v[0])<1&&v[2]>=-1.875&&v[2]<1)&&(!prior||prior(v));
    const clipSolids=(solids:RoomSolid[])=>solids.flatMap(b=>{
      // Tilted handrails above the lip are already inside the stairwell.
      if(b.quat)return [b];
      const min=[...b.min] as [number,number,number],max=[...b.max] as [number,number,number];
      min[1]=Math.max(minY,min[1]);
      if(max[1]<=min[1])return [];
      if(max[1]<=lip)return [{min,max}];
      const result:typeof p.solids=[];
      if(min[1]<lip)result.push({min,max:[max[0],lip,max[2]]});
      if(stairs||shaft){
        const x0=stairs?-2.15625:-1,x1=stairs?2.25:1,z0=stairs?-.875:-1.875,z1=stairs?.875:1;
        const a=Math.max(x0,min[0]),b=Math.min(x1,max[0]),c=Math.max(z0,min[2]),d=Math.min(z1,max[2]);
        if(a<b&&c<d)result.push({min:[a,Math.max(lip,min[1]),c],max:[b,max[1],d]});
      }
      return result;
    });
    p.solids=clipSolids(p.solids);
    if(collision)useIndoorCollision(p,clipSolids(collision));
  }
  return p;
}
function* baseSpecs(id:RoomModuleId):Generator<Spec> {
  const all=ROOM_MODULES[id].sockets;
  const interiorSockets=id==='CON-01'?all.filter(s=>s.normal[2]!==0):[];
  for(let mask=0;mask<1<<interiorSockets.length;mask++)
    for(const shaftX of id==='RM-L02'?[-6,6]:[undefined])
      yield {id,side:'interior',sockets:interiorSockets,mask,shaftX};
  for(const side of sides) {
    const original=all.filter(s=>s.side===side);
    const profiles=[original];
    if(id==='CON-02') {
      profiles.push(original.map(s=>({...s,type:'B'})));
      profiles.push(original.map(s=>({...s,pos:[s.pos[0]+Math.abs(s.normal[2]),s.pos[1],s.pos[2]+Math.abs(s.normal[0])]})));
    }
    for(const sockets of profiles) for(let mask=0;mask<1<<sockets.length;mask++) yield {id,side,sockets,mask};
    if((id==='RM-L01'&&side==='stern')||(id==='RM-L03'&&side==='bow')){
      for(let north=0;north<4;north++)for(let south=0;south<4;south++){
        if(north!==south)yield {id,side,sockets:original,mask:3,doorStyles:[north,south]};
      }
    }
    if(id==='RM-L02'&&side==='stern'){
      for(let south=0;south<4;south++)yield {id,side,sockets:original,mask:2,doorStyles:[0,south]};
    }
    if(id==='CON-03'&&(side==='bow'||side==='port')){
      for(let style=0;style<4;style++)yield {id,side,sockets:original,mask:1,doorStyles:[style,0]};
    }
    if(((id==='RM-M02'||id==='RM-M04')&&side==='bow')||(id==='RM-M03'&&(side==='bow'||side==='port'))){
      for(let style=0;style<4;style++)yield {id,side,sockets:original,mask:1,doorStyles:[style,0]};
    }
  }
}
export function* roomSpecs(id:RoomModuleId):Generator<Spec> {
  for(const spec of baseSpecs(id)) yield spec;
}
// Stair floors and the middle observation wall vary by level. The other ship walls share the same cut.
function shipGeometry(spec:Spec):Spec {
  if(spec.id==='CON-03' && spec.side!=='interior' && !(spec.side==='stern' && spec.variant==='middle'))
    return {...spec,variant:'ship'};
  return spec;
}
let installed:PlacedRoom[]|undefined;
function installedRooms(){return installed??=assembleShip(42,'A').rooms;}
export function* shipSpecs(id:RoomModuleId):Generator<Spec> {
  const seen=new Set<string>();
  for(const room of installedRooms())if(room.module===id){
    for(const spec of placedSpecs(room,installedRooms())){
      const key=partKey(spec);
      if(!seen.has(key)){seen.add(key);yield spec;}
    }
  }
}
export function placedSpecs(room:PlacedRoom,rooms:readonly PlacedRoom[]=[room]):Spec[] {
  const id=room.module;
  if(room.junction)return [{id,side:'interior',sockets:[],mask:0,junction:room.junction}];
  const sockets=fixedRoomSockets(id,room.deck).map((s,i):Socket=>{
    const d=room.doors[i];
    let x=d.pos[0]-room.pos[0],z=d.pos[2]-room.pos[2];
    for(let t=0;t<room.turns;t++) [x,z]=[z,-x];
    return {...s,type:d.type,pos:[x,d.pos[1]-room.pos[1],z],
      ...(room.deck==='L0'&&s.width===2&&s.passage!=='clear'?{type:'B' as const,width:2.3125}:{})};
  });
  // The weather house owns its deck plate as well as its walls.
  if(id==='CON-04'&&room.deck==='L0'&&room.pos[2]<20)return [];
  return (['interior',...sides] as const).filter(side=>!(id==='CON-03'&&room.deck==='L+1'&&side==='bow')).map(side=>{
    const chosen=sockets.filter(s=>side==='interior'?id==='CON-01'&&s.normal[2]!==0:s.side===side);
    const mask=chosen.reduce((m,s,i)=>m|(room.doors[sockets.indexOf(s)].state==='open'?1<<i:0),0);
    const variant:Spec['variant']=id!=='CON-03'?'ship':room.deck==='B2'?'bottom':room.deck==='L+2'?'top':'middle';
    const cap=id==='CON-04'&&side==='interior'?(room.deck==='B2'?'floor' as const:undefined):undefined;
    const location={x:room.pos[0],z:room.pos[2],turns:room.turns};
    const upper=room.deck==='L+1'||room.deck==='L+2'?room.deck:undefined;
    const grid=room.deck==='B2'?location:id!=='CON-04'?{...location,thickness:.125}:undefined;
    const wallVariant=id==='CON-03'&&side==='stern'&&room.deck!=='B1'?'ship':variant;
    const spec:Spec=shipGeometry({id,side,sockets:chosen,mask,variant:wallVariant,cap,grid,l0:room.deck==='L0',upper});
    if(id==='CON-02' && mask===0 && side!=='interior'){
      const firstBlind=room.doors.findIndex(d=>d.state==='sealed');
      if(firstBlind>=0 && sockets[firstBlind].side===side)spec.hydrant=true;
    }
    if(id==='CON-01'){
      const [x,y,z]=room.pos;
      const cellX=Math.floor(x/4),cellZ=Math.floor(z/4);
      const hash=Math.imul(cellX,73856093)^Math.imul(cellZ,19349663)^Math.imul(y,83492791)^11;
      const mixed=Math.imul(hash^(hash>>>16),0x85ebca6b);
      const wear=((cellX+cellZ)&1)*3+((mixed^(mixed>>>13))>>>0)%3;
      if(side==='interior'&&(wear===4||wear===5))spec.wear=wear;
      if(side==='starboard'||side==='port')spec.wear=wear;
      if(side==='port'&&room.hydrant)spec.hydrant=true;
    }
    if(side!=='interior'&&(id==='CON-01'||id==='CON-02')){
      const link=chosen.length?room.doors[sockets.indexOf(chosen[0])].peer:undefined;
      const peer=typeof link==='object'?rooms[link[0]]:undefined;
      if(peer?.module==='CON-01'||id==='CON-01'&&peer?.module==='CON-02')
        spec.passage=id==='CON-02'?'mouth':peer.module==='CON-02'||side==='stern'?'portal':'open';
    }
    return spec;
  });
}
