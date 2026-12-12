import { bowModels } from './l0-bow.ts';
import { quatMul, turnY } from '../logic/placement.ts';
import { cargoModels, deckFreightSlots, inwardFreightSlots, L0_FREIGHT_HEIGHT, L0_HATCH_BEARING, l0FreightModels, l0FreightSlots, l0HatchPlacement, mountedFreight, type CargoSolid } from './l0-cargo.ts';
import { l0DeckContours } from './l0-deck-collision.ts';
import { riggingModels } from './l0-rigging.ts';
import { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

const u = VOXEL_UNIT.standard;
const cells = (a: V3): V3 => [a[0]*u,a[1]*u,a[2]*u];
const box = (min: V3, max: V3): CargoSolid => ({min:cells(min),max:cells(max)});
function beam(a: V3, b: V3, halfHeight: number, halfWidth: number): CargoSolid {
  const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
  const pitch=Math.atan2(dy,Math.hypot(dx,dz))/2, span=Math.hypot(dx,dy,dz)/2;
  const [x,y,z]: V3 = [(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
  return {...box([x-span,y-halfHeight,z-halfWidth],[x+span,y+halfHeight,z+halfWidth]),
    quat:quatMul(turnY(Math.atan2(-dz,dx)),[0,0,Math.sin(pitch),Math.cos(pitch)])};
}

function solidEnvelope(solids:readonly CargoSolid[]):CargoSolid {
  const ext=(key:'min'|'max',pick:typeof Math.min):V3=>[
    pick(...solids.map(s=>s[key][0])),pick(...solids.map(s=>s[key][1])),pick(...solids.map(s=>s[key][2])),
  ];
  return {min:ext('min',Math.min),max:ext('max',Math.max)};
}

// Each disconnected piece of the torn panel keeps its own footprint. Fit the
// folded face in that footprint, with no collision projecting into the tear.
function innerHatch(parts: RoomParts): CargoSolid[] {
  const drop=(z:number)=>Math.max(0,Math.min(.5*(z+5.25),.38*(5.25-z)));
  function folded(x0:number,x1:number,z0:number,z1:number,bottom:number,top:number): CargoSolid[] {
    const cuts=[z0,...[-5.25,5.25].filter(z=>z>z0&&z<z1),z1];
    return cuts.slice(1).map((b,i)=>{
      const a=cuts[i], z=(a+b)/2, slope=(drop(a)-drop(b))/(b-a);
      const angle=Math.atan(slope), y=(bottom+top)/2-drop(z);
      const sin=Math.abs(Math.sin(angle)), length=(b-a)/2;
      const half=Math.min((top-bottom)/2,length/(2*(sin||1)));
      const span=(length-half*sin)/Math.cos(angle);
      return {min:[x0,y-half,z-span],max:[x1,y+half,z+span],
        quat:[Math.sin(-angle/2),0,0,Math.cos(angle/2)]};
    });
  }
  return parts.model.shapes.flatMap(shape=>{
    if(shape.kind!=='box')return [];
    const [x,y,z]=shape.min, [right,top,end]=shape.max;
    if (shape.material==='door-leaf' && y===.5625)
      return folded(x,right+u,z,end+u,.5625,.78125);
    // A rib's underside flange identifies its continuous span; merge that
    // flange with the web and give the upper flange its actual separate run.
    if (shape.material==='worn-steel' && (y===.3125 || y>=.875))
      return folded(x,right+u,z,end+u,y===.3125?y:.78125, y===.3125?.5625:top+u);
    return [];
  });
}

function coaming(north: boolean): CargoSolid[] {
  const plate=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number)=>
    north?box([x0,y0,-z1],[x1,y1,-z0]):box([x0,y0,z0],[x1,y1,z1]);
  return [plate(-256,256,0,26,176,192),plate(-256,256,14,18,171,176),
    ...[-216,-144,-72,0,72,144,216].map(x=>plate(x-6,x+6,26,32,179,189))];
}

function bridge(north: boolean): CargoSolid[] {
  const s=north?1:-1, tip=north?-64:-80, end=tip-16;
  const plate=(a:V3,b:V3)=>box([a[0],a[1],Math.min(s*a[2],s*b[2])],[b[0],b[1],Math.max(s*a[2],s*b[2])]);
  const brace=(a:V3,b:V3,h:number,w:number)=>beam([a[0],a[1],s*a[2]],[b[0],b[1],s*b[2]],h,w);
  return [plate([-14,0,-160],[14,177,-144]),
    brace([-11,159,-147],[-11,169,end],15,3.5),
    brace([10,159,-147],[10,169,end],15,4.5),
    plate([-16,176,-160],[16,181,end]),
    plate([-16,181,-157],[-7,208,tip-4]),
    plate([9,181,-157],[16,208,end+8])];
}

function bowStairs(): CargoSolid[] {
  // Project the eight tread edges onto one sloped slab, including its ends.
  const ramp=beam([43,-4.15,0],[-43,64.65,0],4.5,32);
  const solids=[ramp];
  for(const z of [-30,30]) {
    solids.push(beam([38,2,z],[-38,62,z],2,2));
    solids.push(beam([35,28,z],[-35,84,z],7.5,2));
    solids.push(box([33,6,z-2],[37,37,z+2]),box([-37,62,z-2],[-33,93,z+2]));
  }
  return solids;
}

function companionway(): CargoSolid[] {
  const solids = [
    box([-64,-4,-64],[-24,0,64]),box([24,-4,-64],[64,0,64]),
    box([-24,-4,-64],[24,4,-57]),box([-24,-4,-11],[24,4,64]),
    box([-26,0,-57],[-24,4,-11]),box([24,0,-57],[26,4,-11]),
    box([-64,0,-64],[-59,84,64]),box([-59,0,-64],[59,84,-58]),
    box([-59,0,58],[59,84,64]),box([57,0,-64],[64,84,-26]),
    box([57,0,26],[64,84,64]),box([57,74,-26],[64,84,26]),
    box([57,0,-26],[64,4,26]),box([-64,84,-64],[64,88,64]),
    box([-11.4,0,-54],[11.4,43.4,-50.6]),box([-56,96,-2],[56,99,2]),
  ];
  for(let i=0;i<4;i++) {
    const a=56-i*14, b=a-14, y=92+i*2;
    solids.push(box([-56,88,-a],[56,y,-b]),box([-56,88,b],[56,y,a]));
  }
  return solids;
}

function foremast(): CargoSolid[] {
  const solids=[box([-16,0,-16],[16,6,16]),box([-11,4,-11],[11,17,11]),
    box([-7,16,-10],[7,204,6]),box([-7,18,-7],[7,21,7]),
    box([-7,64,-7],[7,68,7]),box([-7,100,-7],[7,108,7]),
    box([-7,152,-7],[7,156,7]),box([-7,196,-7],[7,200,7])];
  const spar=(s:number):V3=>[s/Math.SQRT2,202+s,s/Math.SQRT2];
  for(const [a,b,r] of [[0,24,6],[24,48,5],[48,72,4]])
    solids.push(beam(spar(a),spar(b),r,r));
  const [x,y,z]=spar(48);
  solids.push(box([x-2.2,y-2.2,z-28],[x+2.2,y+2.2,z+28]));
  for(const s of [-1,1]){
    solids.push(beam([x-5,y-7,z-5],[x,y,z+s*23],1.3,1.3));
    solids.push(box([x-4,y+.5,z+s*25-4],[x+4,y+11,z+s*25+4]));
  }
  return solids;
}

function windlass(side: -1|1): CargoSolid[] {
  const ends = side < 0
    ? [box([-14,7,-24],[11.4,38.4,-2]),box([-14,7,-2],[35,38.4,17])]
    : [box([-14,7,2],[11.4,38.4,24]),box([-14,7,-17],[35,38.4,2])];
  return [box([-40,0,-21],[40,7,21]),...ends];
}

function mooringWinch(): CargoSolid[] {
  return [box([-40,0,-24],[40,7,24]),box([-25.5,10.5,-13.5],[25.5,37.5,13.5]),
    box([-38,6,-16],[-25.5,39,16]),box([25.5,6,-16],[35,31,16])];
}

function liferaftCradle(): CargoSolid[] {
  return [box([-48,0,-16],[48,6,16]),box([-45,6,-14],[45,25,14]),
    box([-43,25,-10],[43,31,10])];
}

function cableSpool(): CargoSolid[] {
  const solids=[box([-22,0,-24],[22,8,24]),box([-18,8,-16],[18,40,16])];
  for(const x of [-19,19]){
    solids.push(box([x-2,2,-13],[x+2,8,13]),box([x-2,8,-19],[x+2,15,19]),
      box([x-2,15,-22.3],[x+2,33,22.3]),box([x-2,33,-19],[x+2,40,19]),
      box([x-2,40,-13],[x+2,46.3,13]));
  }
  solids.push(box([-24,18,-6],[24,30,6]));
  return solids;
}

function sternBitts(): CargoSolid[] {
  const solids=[box([-24,0,-12],[24,3,12])];
  for(const x of [-12,12]){
    solids.push(box([x-9,3,-9],[x+9,7,9]),box([x-7,7,-7],[x+7,21,7]),
      box([x-9,21,-9],[x+9,26,9]));
  }
  return solids;
}

// The 0.72 m player diameter rules out the close rail, grille and
// machinery gaps consolidated here. Keep the larger openings split.
export const l0RemainingDeckContours: Record<string,(parts: RoomParts)=>CargoSolid[]> = {
  'l0-coaming-north':()=>coaming(true),
  'l0-coaming-south':()=>coaming(false),
  'l0-hatch-torn-3':innerHatch,
  'l0-hatch-torn-4':innerHatch,
  'l0-bridge-north':()=>bridge(true),
  'l0-bridge-south':()=>bridge(false),
  'l0-bow-stairs':bowStairs,
  'l0-wave-wall':()=>[-1,1].map(side=>beam([-23,21,0],[5,21,side*224],21,5)),
  'l0-stern-bitts':sternBitts,
  'l0-v6-companionway':companionway,
  'l0-foremast':foremast,
  'l0-windlass-port':()=>windlass(-1),
  'l0-windlass-starboard':()=>windlass(1),
  'l0-mooring-winch':mooringWinch,
  'l0-spare-anchor':parts=>[solidEnvelope(parts.solids)],
  'l0-liferaft-cradle':liferaftCradle,
  'l0-cable-spool':cableSpool,
  'l0-fire-cabinet':()=>[box([-20,0,-15],[20,6,15]),box([-24,6,-16],[24,10,16]),
    box([-23,10,-16],[23,53,14]),box([-24,53,-16],[24,56,16])],
};

function boardingGate(): CargoSolid[] {
  const solids=[box([-58,0,-9],[0,31,-3]),box([-58,31,-10],[0,36,-2]),
    beam([58,15.5,-6],[10.5,15.5,-6+47.5*2/3],15.5,2.5),
    beam([58,33.5,-6],[10.5,33.5,-6+47.5*2/3],2.5,3.5),
    box([-8,0,-3],[-2,21,2]),box([-13.5,19.5,-1.5],[-3.5,22.5,1.5])];
  for(const side of [-1,1]){
    const boxAt=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number)=>
      box([Math.min(side*x0,side*x1),y0,z0],[Math.max(side*x0,side*x1),y1,z1]);
    solids.push(boxAt(60,64,0,36,-12,0));
    for(const y of [7,26])solids.push(boxAt(55,62,y-2,y+5,-9,-3));
  }
  return solids;
}

export const l0ExteriorLegacySolids = new WeakMap<RoomParts, CargoSolid[]>();
export function applyL0ExteriorContour(key: string, parts: RoomParts): void {
  if(key!=='l0-boarding-gate'&&!key.startsWith('l0-buoy-'))return;
  l0ExteriorLegacySolids.set(parts,parts.solids);
  parts.solids=key==='l0-boarding-gate'?boardingGate():[solidEnvelope(parts.solids)];
}

export const l0DeckModels: Record<string, () => RoomParts> = {
  ...cargoModels, ...riggingModels, ...bowModels,
  'l0-v4-seal':()=>{
    const p=new RoomParts('l0-v4-seal');
    p.block([-69/32,-.125,-28/32],[72/32,0,28/32],'deck-plate-b');
    return p;
  },
  'l0-v5-seal':()=>{
    const p=new RoomParts('l0-v5-seal');
    p.block([-2,-.125,-2],[2,0,2],'deck-plate-b');
    return p;
  },
};

export const l0LegacyCollisionModels: Record<string, () => RoomParts> = Object.fromEntries(
  Object.entries(l0FreightModels).map(([key, make]) => [key, () => make(true)]),
);
for (const [key, contour] of Object.entries({...l0DeckContours,...l0RemainingDeckContours})) {
  const build = l0DeckModels[key];
  l0LegacyCollisionModels[key] = build;
  l0DeckModels[key] = () => {
    const parts = build();
    parts.solids = contour(parts);
    return parts;
  };
}

const deck = -28, forecastle = -26;
export type DisplayPiece = {
  key: string; pos: V3; turns: number; parts: () => RoomParts; outside: boolean;
  plates?: { pos: V3; size: V3 }[];
  slot?: string; tier?: number; yaw?: number;
};

export function l0ShipDeck(seed:number,sealed=false):DisplayPiece[] {
  const pieces:DisplayPiece[]=[];
  const mount=(key:string,pos:V3,turns=0)=>{
    const piece:DisplayPiece={key,pos,turns,parts:l0DeckModels[key],outside:true};
    pieces.push(piece);
    return piece;
  };
  mount('l0-wave-wall',[-52.25,forecastle,0]);
  mount('l0-foremast',[-50,forecastle,-.5]);
  mount('l0-windlass-port',[-46.75,forecastle,-2]);
  mount('l0-windlass-starboard',[-46.75,forecastle,2]);
  mount('l0-mooring-winch',[-49.75,forecastle,4.75]);
  mount('l0-spare-anchor',[-50.25,forecastle,-6],1);
  for(const [z0,z1] of [[-10.25,-8],[-2,4],[6,10.25]])
    mount('l0-step-'+(z1-z0),[-45,deck,(z0+z1)/2]);
  for(const z of [-3,5]){
    mount('l0-step-backing',[-45,deck,z]);
    mount('l0-bow-stairs',[-43.75,deck,z]);
  }
  mount(sealed?'l0-v6-sealed':'l0-v6-companionway',[-40,deck,0]);
  if(sealed){
    mount('l0-v4-seal',[24,deck,0]);
    mount('l0-v5-seal',[36,deck,0]);
  }
  mount('l0-liferaft-cradle',[-40.5,deck,7.5]);
  mount('l0-fire-cabinet',[-37.75,deck,6]);
  mount('l0-cable-spool',[-37.75,deck,8.25]);
  for(const z of [6,7,8,9])mount('l0-strapped-crate',[-35.75,deck,z]);
  for(const z of [-5.5,5.5])mount('l0-stern-bitts',[52.25,deck,z]);

  for(const number of [1,2] as const){
    const x=number===1?-22:-6;
    for(const {key,at} of l0HatchPlacement(number,sealed||number===1)) mount(key,[x+at[0],deck+at[1],-1+at[2]]);
  }
  mount('l0-crane-1',[-33,deck,-1],3);
  // Swing past the south lashing bridge while keeping the hook north of the E6 stack.
  if(sealed)mount('l0-crane-1',[4,deck,-1],1).yaw=-100*Math.PI/180;
  else mount('l0-crane-2',[4,deck,-1]);
  for(const side of ['north','south'])mount('l0-bridge-'+side,[7.5,deck,0]);
  const slots=sealed?deckFreightSlots:l0FreightSlots;
  const inward=inwardFreightSlots(seed,slots);
  for(const [index,site] of slots.entries()){
    const x=site.x+3,z=site.z+1.25;
    const base=deck+(site.hatch?L0_HATCH_BEARING:0);
    if(site.hatch) mount('l0-hatch-bearers',[x,base-.125,z]);
    for(const [tier,{key,turns}] of mountedFreight(seed,site,index,inward).entries()){
      const box=mount(key,[x,base+tier*L0_FREIGHT_HEIGHT,z],turns);
      box.slot=site.id;
      box.tier=tier;
    }
  }
  return pieces;
}

// Isolated 2A exhibition coordinates.
export function l0DeckGallery() {
  const pieces: DisplayPiece[] = [];
  function mount(key: string, pos: V3, turns = 0) {
    pieces.push({key, pos, turns, parts: l0DeckModels[key], outside: false});
  }
  function platform(x: number, z: number, width: number, depth: number, y = deck) {
    const pos: V3 = [x, y - .125, z];
    pieces.push({key:'plate', pos, turns:0, parts:() => new RoomParts('plate'), outside:false,
      plates:[{pos, size:[width,.25,depth]}]});
  }
  mount('l0-freight-blue-closed', [-7.5,deck,34]);
  mount('l0-freight-coral-open', [0,deck,34], 1);
  mount('l0-freight-green-ruptured', [7.5,deck,34]);
  platform(0,34,23,9);

  mount('l0-crane-1', [-6,deck,-26]);
  mount('l0-crane-2', [6,deck,-36]);
  platform(-6,-26,6,6);
  platform(6,-36,6,6);

  for (const number of [1,2] as const) {
    const cx = number === 1 ? -22 : -6;
    for (const {key,at} of l0HatchPlacement(number))
      mount(key,[cx + at[0], deck + at[1], -1 + at[2]]);
    // Only the surrounding deck is supported; the entire volume below each lid stays open.
    platform(cx,-7.5,16,1);
    platform(cx,5.5,16,1);
  }
  platform(-30.5,-1,1,14);
  platform(2.5,-1,1,14);

  mount('l0-bridge-north', [7.5,deck,0]);
  mount('l0-bridge-south', [7.5,deck,0]);
  platform(7.5,0,6,12);
  mount('l0-v6-companionway', [-40,forecastle,0]);
  // Four deck strips preserve the open V6 well below the hut.
  platform(-48.5,0,13,14,forecastle);
  platform(-36,0,4,14,forecastle);
  platform(-40,-4.5,4,5,forecastle);
  platform(-40,4.5,4,5,forecastle);
  const bowProps: [string,number,number][] = [
    ['foremast',-50,0], ['windlass-port',-47,-2.75], ['windlass-starboard',-47,2.75],
    ['mooring-winch',-51,4.5], ['spare-anchor',-52,-3.5], ['liferaft-cradle',-42,5],
    ['cable-spool',-39,5], ['fire-cabinet',-37,4.75], ['strapped-crate',-35.25,4.75],
  ];
  for (const [name,x,z] of bowProps) mount('l0-'+name,[x,forecastle,z]);

  const stations: {name:string; eye:V3; look:V3}[] = [
    {name:'containers', eye:[5,-21,49], look:[0,-26.7,34]},
    {name:'cranes', eye:[-13,-18,-14], look:[0,-23,-30]},
    {name:'hatches', eye:[-12,-6,16], look:[-14,-27,-1]},
    {name:'bridge', eye:[17,-22,4], look:[7.5,-24,0]},
    {name:'bow', eye:[-29,-16,14], look:[-44,-24.5,0]},
    {name:'tear', eye:[0,-17,7], look:[-5,-27,-1]},
    {name:'door', eye:[0,-26.65,40.5], look:[0,-26.65,32]},
    {name:'side', eye:[9.5,-25.8,38.25], look:[7.5,-26.7,34]},
    {name:'exit', eye:[-40.9,-24.65,0], look:[-38,-23.8,0]},
    {name:'winches', eye:[-44,-21.5,5.5], look:[-49,-25.1,0]},
    {name:'stores', eye:[-36,-23.1,.75], look:[-39,-25.55,4.9]},
    {name:'cab', eye:[-1.5,-23.25,-21], look:[-5.75,-25,-26]},
  ];
  return {pieces, views:stations, stationIds:stations.map(s=>s.name)};
}
