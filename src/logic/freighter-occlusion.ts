import { ROOM_MODULES, SOCKET_SIZES } from '../data/room-modules.ts';
import type { AssembledShip } from './ship-assembler.ts';
import type { V3 } from '../data/voxel-shapes.ts';

// Test the whole aperture, including the jambs and sill, not just its centre.
export function exteriorOcclusion({rooms,breach,catwalk}:AssembledShip){
  const openings:{center:V3;half:V3}[]=[];
  if(breach){
    const [width,height]=ROOM_MODULES['RM-L02'].breach!.size;
    openings.push({center:breach,half:[width/2,height/2,0]});
  }
  const volumes=rooms.map(({pos,size,doors},index)=>{
    let exposed=index===catwalk?.room;
    for(const door of doors){
      if(door.peer!=='deck'||door.state!=='open')continue;
      exposed=true;
      const [x,y,z]=door.pos,[width,height]=SOCKET_SIZES[door.type];
      const radius=(door.width??width)/2;
      openings.push({center:[x,y+height/2,z],half:door.normal[0]?[0,height/2,radius]:[radius,height/2,0]});
    }
    return {pos,size,exposed};
  });
  return ([x,y,z]:readonly number[])=>{
    let inside=false;
    for(const {pos,size,exposed} of volumes){
      if(y<pos[1]||y>=pos[1]+size[1]||Math.abs(x-pos[0])>size[0]/2||Math.abs(z-pos[2])>size[2]/2)continue;
      // Overlapping catwalk and double-height hold: an exposed volume wins.
      if(exposed)return false;
      inside=true;
    }
    if(!inside)return false;
    for(const {center,half} of openings){
      const dx=Math.max(0,Math.abs(x-center[0])-half[0]);
      const dy=Math.max(0,Math.abs(y-center[1])-half[1]);
      const dz=Math.max(0,Math.abs(z-center[2])-half[2]);
      if(dx*dx+dy*dy+dz*dz<=36)return false;
    }
    return true;
  };
}
