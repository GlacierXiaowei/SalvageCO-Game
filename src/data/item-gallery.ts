import { voxelizeModel } from '../logic/voxelize.ts';
import { COLLECTIBLES, type Collectible, type Grade } from './collectible-models.ts';
import { heightGauge } from './container-gallery.ts';
import { RoomParts } from './room-models.ts';
import type { Piece, View } from '../logic/freighter-layout.ts';
import type { V3 } from './voxel-shapes.ts';

export interface DisplaySite { pos: V3; grade: Grade; item?: Collectible; antique?: boolean; onBench?: boolean; baseR: number }
// Work in mesh space (pivot included) and scan occupied cells, not the authoring shapes' loose bounds.
export function collectibleRadius(item:Collectible){
  if(item.particleRadius!==undefined)return item.particleRadius;
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity,reach=0;
  for(const {model,rotor} of item.parts){
    const {cells,size:[nx,ny],unit,origin}=voxelizeModel(model);
    for(let i=0;i<cells.length;i++){
      if(cells[i]===0)continue;
      const x=origin[0]+i%nx*unit, z=origin[2]+Math.floor(i/(nx*ny))*unit;
      minX=Math.min(minX,x); maxX=Math.max(maxX,x+unit);
      minZ=Math.min(minZ,z); maxZ=Math.max(maxZ,z+unit);
      const dx=Math.max(Math.abs(x),Math.abs(x+unit)), dz=Math.max(Math.abs(z),Math.abs(z+unit));
      // A rotor can tumble about its local origin. Its mount translates only vertically.
      const y=origin[1]+Math.floor(i/nx)%ny*unit;
      reach=Math.max(reach,dx*dx+dz*dz+(rotor?Math.max(y*y,(y+unit)**2):0));
    }
  }
  return Math.max(Math.hypot(maxX-minX,maxZ-minZ)/2,Math.sqrt(reach));
}
const deck=-25, top=deck+.76;
export const ROW_SIZE=6;
export const ITEM_ROWS=Math.ceil(COLLECTIBLES.length/ROW_SIZE);
export const ITEM_VIEW={comparison:COLLECTIBLES.length,bench:COLLECTIBLES.length+1,
  overview:COLLECTIBLES.length+2,spectrum:COLLECTIBLES.length+3,firstRow:COLLECTIBLES.length+4};
function displaySites(radii:number[]):DisplaySite[]{
  const showcase:DisplaySite[]=COLLECTIBLES.map((item,i)=>{
    const row=Math.floor(i/ROW_SIZE), count=Math.min(ROW_SIZE,COLLECTIBLES.length-row*ROW_SIZE);
    const onBench=row===2;
    return {item,grade:item.grade,pos:[((count-1)/2-i%ROW_SIZE)*1.25,onBench?deck+.75:top,-2.5*row],
      baseR:radii[i],onBench};
  });
  const amber=COLLECTIBLES[4];
  const comparison:DisplaySite[]=[false,true].map((antique,i)=>({
    pos:[2.1-i*.78,top,2.8],item:amber,grade:amber.grade,antique,baseR:radii[4],
  }));
  const grades:Grade[]=['white','blue','purple','gold','red'];
  const spectrum:DisplaySite[]=grades.map((grade,i)=>({pos:[-.3-i*.78,top,2.8],grade,baseR:.20}));
  return [...showcase,...comparison,...spectrum];
}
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
export function itemGallery(radii:number[]) {
  const sites=displaySites(radii);
  const pieces:Piece[]=[{key:'plate',pos:[0,deck-.125,-2],turns:0,outside:false,
    deckSize:[13,.25,18],parts:()=>new RoomParts('plate')},
    {key:'container-height-gauge',pos:[4.65,deck,0],turns:2,outside:false,parts:heightGauge}];
  for (const {pos:[x,,z]} of sites)
    pieces.push({key:'item-bench',pos:[x,deck,z],turns:0,outside:false,parts:exhibitBench});
  const views:View[] = sites.slice(0,COLLECTIBLES.length).map(({pos:[x,y,z],item})=>{
    const extent = .98 / item!.inspectScale;
    if(item!.id==='watch')return {eye:[x-.50*extent,y+.74*extent,z-.58*extent],look:[x,y+item!.height*.4,z]};
    return {eye:[x-.25*extent,y+item!.height*.5+.28*extent,z-.88*extent],look:[x,y+item!.height*.5,z]};
  });
  // Additional stops follow the 17 individual exhibits in ITEM_VIEW order.
  views.push({eye:[1.71,top+.40,1.64],look:[1.71,top+.16,2.8]},
    {eye:[-3.16,top+.62,-1.7],look:[-3.125,top+.16,0]},
    {eye:[0,deck+5.4,-10.2],look:[0,deck+.75,-1.6]},
    {eye:[-1.86,top+1.1,-.28],look:[-1.86,top+.62,2.8]});
  for(let row=0;row<ITEM_ROWS;row++){
    const z=-2.5*row;
    views.push({eye:[0,top+1.9,z-3.9],look:[0,top+.15,z]});
  }
  return {pieces,views,sites};
}
