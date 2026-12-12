import { L0_FREIGHT_HEIGHT, l0FreightModels } from './l0-cargo.ts';
import { hullLegacySolids, hullPieces } from './freighter-model.ts';
import { l0DeckModels, l0ExteriorLegacySolids, l0RemainingDeckContours, l0ShipDeck, type DisplayPiece } from './l0-deck-assets.ts';
import { upperLegacySolids } from './l1-l2-assets.ts';
import { RoomParts } from './room-models.ts';
import { seabedLegacySolids } from './seabed-model.ts';
import type { V3 } from './voxel-shapes.ts';

export const deckCollisionViews: { name:string; eye:V3; look:V3 }[] = [
  { name:'hatch-torn-2', eye:[-9,-21,5], look:[-7.25,-28,-1] },
  { name:'hatch-torn-5', eye:[3,-21,5], look:[.25,-28,-1] },
  { name:'crane-1', eye:[-37,-23,4], look:[-31,-24,-1] },
  { name:'crane-2', eye:[6,-23,6], look:[2,-24,-2] },
];

type Station = { key:string; pos:V3; parts:()=>RoomParts; turns:number; outside:boolean };
const sideShell=(key:string)=>/^(b2-|freeboard-)/.test(key);

function exteriorComparisonPieces(deck:DisplayPiece[], hull:ReturnType<typeof hullPieces>):Station[] {
  const byKey=new Map<string,Station>();
  for(const p of deck)if(Object.hasOwn(l0RemainingDeckContours,p.key)&&!byKey.has(p.key))byKey.set(p.key,p);
  for(const p of hull)if(hullLegacySolids.has(p.parts)||upperLegacySolids.has(p.parts)||l0ExteriorLegacySolids.has(p.parts)
    ||(seabedLegacySolids.has(p.parts)&&p.parts.solids.length))
    byKey.set(p.key,{key:p.key,pos:p.pos,parts:()=>p.parts,turns:0,outside:true});
  return [...byKey.values()];
}

function exteriorStation(p:Station) {
  const parts=p.parts();
  const solids=hullLegacySolids.get(parts)??upperLegacySolids.get(parts)??l0ExteriorLegacySolids.get(parts)??parts.solids;
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for(const {min,max} of solids)for(let i=0;i<3;i++){
    low[i]=Math.min(low[i],min[i]); high[i]=Math.max(high[i],max[i]);
  }
  const x=(low[0]+high[0])/2,z=(low[2]+high[2])/2;
  const a=-p.turns*Math.PI/2, c=Math.cos(a),s=Math.sin(a);
  const look:V3=[p.pos[0]+x*c+z*s,p.pos[1]+(low[1]+high[1])/2,p.pos[2]-x*s+z*c];
  const side=p.key.endsWith('-port')?-1:1;
  const shell=sideShell(p.key);
  const eye:V3=[look[0]+(shell?0:3),look[1]+(shell?.7:2.8),
    look[2]+side*(shell?4:Math.max(4,Math.min(8,(high[2]-low[2])/2+2)))];
  return {name:p.key,eye,look};
}

export function shipCollisionViews(seed:number,breachX:number): {name:string;eye:V3;look:V3}[] {
  return [...deckCollisionViews,
    {name:'con03-b2',eye:[21,-34.55,-1.5],look:[25,-34.66,1]},
    {name:'con03-b1',eye:[21,-30.55,-1.5],look:[25,-30.66,1]},
    {name:'con03-l1',eye:[21,-22.55,-1.5],look:[25,-22.66,1]},
    {name:'bow-front',eye:[-66,-29.9,2],look:[-54,-31,0]},
    {name:'forecastle',eye:[-47.9,-20.74,-6.71],look:[-51,-26,1]},
    {name:'suspended-platform',eye:[4.94,-24.05,-1.21],look:[7.5,-23.1,-3.5]},
    {name:'bow-seabed-rocks',eye:[-57,-32,8],look:[-47,-36,2]},
    {name:'seabed-edge',eye:[-76,-34,-60],look:[-93,-36.5,-72]},
    ...exteriorComparisonPieces(l0ShipDeck(seed),hullPieces(breachX)).map(exteriorStation)];
}

export function collisionLab(seed=1854627974) {
  const y = -28;
  const keys = Object.keys(l0FreightModels);
  const pieces: DisplayPiece[] = [];
  const views: { eye: V3; look: V3 }[] = [];
  const stationIds: string[] = [];
  const mount = (key: string, pos: V3) =>
    pieces.push({ key, pos, turns: 0, parts: l0DeckModels[key], outside: true });
  const view = (name: string, eye: V3, look: V3) => {
    stationIds.push(name);
    views.push({ eye, look });
  };

  // Start at an inward-opening leaf, then visit the outward door and side rupture.
  const first = ['l0-freight-blue-inward-open', 'l0-freight-coral-open', 'l0-freight-green-ruptured'];
  const roster = [...first, ...keys.filter(key => !first.includes(key))];
  for (const [i, key] of roster.entries()) {
    const x = (i % 3) * 12, z = Math.floor(i / 3) * 9;
    mount(key, [x, y + (key==='l0-hanging-freight'?1.25:0), z]);
    const name = key.replace('l0-freight-', '').replace('l0-', '');
    if (key.endsWith('-ruptured')) view(name, [x, y + 1.3, z + 4], [x, y + 1.3, z]);
    else if(key==='l0-hanging-freight')view(name,[x+5,y+3,z+4],[x,y+2,z]);
    else view(name, [x + 6, y + 1.3, z], [x, y + 1.3, z]);
  }
  for (const [z, key] of [[0, 'l0-freight-ochre-closed'], [3.5, 'l0-freight-blue-closed']] as const) {
    for (let tier = 0; tier < 3; tier++) mount(key, [38, y + tier * L0_FREIGHT_HEIGHT, z]);
  }
  // Put the narrow lane after the three approach shots so Digit4 selects it.
  stationIds.splice(3, 0, 'stack');
  views.splice(3, 0, { eye: [43, y + 1.3, 1.75], look: [38, y + 1.3, 1.75] });
  const pos: V3 = [18, y - .125, 22.5];
  pieces.push({ key: 'plate', pos, turns: 0, parts: () => new RoomParts('plate'), outside: false,
    plates: [{ pos, size: [56, .25, 57] }] });
  // Assemble the torn pontoons with their shared origin and no floor beneath the gap.
  for (const bay of [3, 4]) mount('l0-hatch-torn-' + bay, [0, y, -17]);
  for (const bay of [2, 5]) {
    const x = bay === 2 ? -1.25 : 6.25;
    mount('l0-hatch-torn-' + bay, [0, y, -17]);
    view('hatch-torn-' + bay, [x, y + 5, -10], [x, y, -17]);
  }
  for (const n of [1, 2]) {
    const x = 6 + n * 18;
    mount('l0-crane-' + n, [x, y, -17]);
    view('crane-' + n, [x + (n === 1 ? 5 : -5), y + 4, -8], [x, y + 3, -18]);
    const support: V3 = [x, y - .125, -17];
    pieces.push({ key:'plate', pos:support, turns:0, parts:() => new RoomParts('plate'), outside:false,
      plates:[{ pos:support, size:[6,.25,6] }] });
  }
  const exterior=exteriorComparisonPieces(l0ShipDeck(seed),hullPieces());
  for(const [i,p] of exterior.filter(p=>!sideShell(p.key)).entries()){
    const pos:V3=[(i%7)*64,y,64+Math.floor(i/7)*54];
    const isolated={...p,pos,outside:false};
    pieces.push(isolated);
    const {name,eye,look}=exteriorStation(isolated);
    view(name,eye,look);
  }
  // A shallow offset bay can share a collider with its neighbours. Keep the
  // original layout of the hull strip in the lab so those spans still line up.
  for(const p of exterior.filter(p=>sideShell(p.key))){
    const isolated={...p,pos:[p.pos[0],p.pos[1],p.pos[2]+380] as V3};
    pieces.push(isolated);
    const {name,eye,look}=exteriorStation(isolated);
    view(name,eye,look);
  }
  return { pieces, views, stationIds };
}
