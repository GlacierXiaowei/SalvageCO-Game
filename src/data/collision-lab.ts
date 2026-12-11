import { L0_FREIGHT_HEIGHT, l0FreightModels } from './l0-cargo.ts';
import { l0DeckModels, type DisplayPiece } from './l0-deck-assets.ts';
import { RoomParts } from './room-models.ts';
import type { V3 } from './voxel-shapes.ts';

export const deckCollisionViews: { name:string; eye:V3; look:V3 }[] = [
  { name:'hatch-torn-2', eye:[-9,-21,5], look:[-7.25,-28,-1] },
  { name:'hatch-torn-5', eye:[3,-21,5], look:[.25,-28,-1] },
  { name:'crane-1', eye:[-37,-23,4], look:[-31,-24,-1] },
  { name:'crane-2', eye:[6,-23,6], look:[2,-24,-2] },
];

export function collisionLab() {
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
  return { pieces, views, stationIds };
}
