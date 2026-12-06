import { COLLECTIBLES, type Collectible, type Grade } from './collectible-models.ts';
import { heightGauge } from './container-gallery.ts';
import { RoomParts } from './room-models.ts';
import type { Piece, View } from '../logic/freighter-layout.ts';
import type { V3 } from './voxel-shapes.ts';

export interface DisplaySite { pos: V3; grade: Grade; item?: Collectible; antique?: boolean; baseR: number }
// Horizontal outer radius (m) of each model about its spin axis, measured from the voxel meshes
// (max of hypot(width,depth)/2 and the true radius under rotation). Re-measure if a model changes.
const BASE_R:Record<string,number> = {heart:.30, ruby:.19, clipper:.30, seal:.23, amber:.19, casket:.27};
// Bare grade pedestals (B row) share one reference radius.
const BARE_R = .20;
const deck = -25;
const top = deck + .76;
const showcase:DisplaySite[] = COLLECTIBLES.map((item,i)=>({
  item, grade:item.grade, pos:[(2.5-i)*1.25, top, 0], baseR:BASE_R[item.id],
}));
const comparison:DisplaySite[] = [false,true].map((antique,i)=>({
  pos:[2.1-i*.78,top,2.8], item:COLLECTIBLES[4], grade:'purple', antique, baseR:BASE_R[COLLECTIBLES[4].id],
}));
const grades:Grade[] = ['white','blue','purple','gold','red'];
const spectrum:DisplaySite[] = grades.map((grade,i)=>({pos:[-.3-i*.78,top,2.8],grade,baseR:BARE_R}));
export const ITEM_SITES = [...showcase,...comparison,...spectrum];

// One reusable steel museum bench. Its .5 m measuring strip sits on the visitor-facing edge.
export function exhibitBench() {
  const p = new RoomParts('item-bench');
  p.block([-.36,0,-.23],[.36,.06,.23],'worn-steel');
  p.block([-.29,.06,-.17],[.29,.61,.17],'paint-navy');
  p.block([-.36,.55,-.23],[.36,.65,.23],'worn-steel');
  p.block([-.38,.65,-.25],[.38,.75,.25],'deck-plate-a');
  p.block([-.25,.69,-.28125],[.25,.72,-.25],'paint-navy',false);
  for(let i=0;i<=8;i++)
    p.block([(-8+2*i)/32,22/32,-10/32],[(-7+2*i)/32,(i%4===0?24:23)/32,-9/32],'enamel-cream',false);
  return p;
}
export function itemGallery() {
  const pieces:Piece[]=[{key:'plate',pos:[0,deck-.125,1],turns:0,outside:false,
    deckSize:[13,.25,12],parts:()=>new RoomParts('plate')},
    {key:'container-height-gauge',pos:[4.65,deck,0],turns:2,outside:false,parts:heightGauge}];
  for (const {pos:[x,,z]} of ITEM_SITES)
    pieces.push({key:'item-bench',pos:[x,deck,z],turns:0,outside:false,parts:exhibitBench});
  const views:View[] = showcase.map(({pos:[x,y,z],item})=>{
    const extent = .98 / item!.inspectScale;
    return {eye:[x-.25*extent,y+item!.height*.5+.28*extent,z-.88*extent],look:[x,y+item!.height*.5,z]};
  });
  // 6 古董对照 | 7 展台特写 | 8 总览 | 9 五档品质一字排开
  views.push({eye:[1.71,top+.40,1.64],look:[1.71,top+.16,2.8]},
    {eye:[-3.16,top+.62,-1.7],look:[-3.125,top+.16,0]},
    {eye:[0,deck+3.6,-7],look:[0,deck+.65,1.1]},
    {eye:[-1.86,top+1.1,-.28],look:[-1.86,top+.62,2.8]});
  return {pieces,views};
}
