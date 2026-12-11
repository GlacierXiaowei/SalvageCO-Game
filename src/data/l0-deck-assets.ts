import { bowModels } from './l0-bow.ts';
import { cargoModels, inwardFreightSlots, L0_FREIGHT_HEIGHT, L0_HATCH_BEARING, l0FreightModels, l0FreightSlots, l0HatchPlacement, mountedFreight } from './l0-cargo.ts';
import { l0DeckContours } from './l0-deck-collision.ts';
import { riggingModels } from './l0-rigging.ts';
import { RoomParts } from './room-models.ts';
import type { V3 } from './voxel-shapes.ts';

export const l0DeckModels: Record<string, () => RoomParts> = {
  ...cargoModels, ...riggingModels, ...bowModels,
};

export const l0LegacyCollisionModels: Record<string, () => RoomParts> = Object.fromEntries(
  Object.entries(l0FreightModels).map(([key, make]) => [key, () => make(true)]),
);
for (const [key, contour] of Object.entries(l0DeckContours)) {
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
  slot?: string; tier?: number;
};

export function l0ShipDeck(seed:number):DisplayPiece[] {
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
  mount('l0-v6-companionway',[-40,deck,0]);
  mount('l0-liferaft-cradle',[-40.5,deck,7.5]);
  mount('l0-fire-cabinet',[-37.75,deck,6]);
  mount('l0-cable-spool',[-37.75,deck,8.25]);
  for(const z of [6,7,8,9])mount('l0-strapped-crate',[-35.75,deck,z]);
  for(const z of [-5.5,5.5])mount('l0-stern-bitts',[52.25,deck,z]);

  for(const number of [1,2] as const){
    const x=number===1?-22:-6;
    for(const {key,at} of l0HatchPlacement(number)) mount(key,[x+at[0],deck+at[1],-1+at[2]]);
  }
  mount('l0-crane-1',[-33,deck,-1],3);
  mount('l0-crane-2',[4,deck,-1]);
  for(const side of ['north','south'])mount('l0-bridge-'+side,[7.5,deck,0]);
  const inward=inwardFreightSlots(seed);
  for(const [index,site] of l0FreightSlots.entries()){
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
