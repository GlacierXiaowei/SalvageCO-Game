import { expect, it } from 'vitest';
import { upperHullPieces } from '../../data/l1-l2-assets.ts';
import { cellIndex } from '../voxel-mesh.ts';
import { voxelizeModel } from '../voxelize.ts';

it.each(['port','starboard'])('seals the %s lifeboat below its open gunwale', side => {
  const boat=upperHullPieces().find(piece=>piece.key==='l1-boat-'+side)!;
  const {cells,origin,size,unit}=voxelizeModel(boat.parts.model);
  const [nx,ny,nz]=size;
  const grid=(axis:number,m:number)=>Math.floor((m-origin[axis])/unit);
  const rim=grid(1,1.0625);
  const x=grid(0,0),z=grid(2,0);
  // The central aisle is open to the sky. Flood it with the gunwale as
  // waterline: escaping through any other face means a leak in the hull.
  for(let y=grid(1,.5);y<ny;y++)expect(cells[cellIndex(size,x,y,z)]).toBe(0);
  const start=cellIndex(size,x,rim-1,z);
  const visited=new Uint8Array(cells.length);
  const queue=[start];
  visited[start]=1;
  for(let i=0;i<queue.length;i++){
    const id=queue[i],x=id%nx,y=Math.floor(id/nx)%ny,z=Math.floor(id/(nx*ny));
    if(x===0||x===nx-1||z===0||z===nz-1||y===0)
      throw new Error('Open boat hull at voxel '+[x,y,z]);
    for(const step of [-1,1,-nx,nx,-nx*ny,nx*ny]){
      if(step===nx&&y===rim-1)continue;
      const next=id+step;
      if(!cells[next]&&!visited[next]){visited[next]=1;queue.push(next);}
    }
  }
});
