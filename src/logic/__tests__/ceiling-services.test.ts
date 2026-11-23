import { expect, it } from 'vitest';
import { RoomParts } from '../../data/room-models.ts';
import { precisionCeiling } from '../../data/room-kit.ts';
import { cellIndex } from '../voxel-mesh.ts';
import { voxelizeModel } from '../voxelize.ts';

function ceiling(hx:number,hz:number,height:number) {
  const parts=new RoomParts('service-test');
  precisionCeiling(parts,hx,hz,height,()=>{});
  return parts;
}

it('mates all four service cross sections at both bulkheads of the enlarged rooms',()=>{
  const corridor=voxelizeModel(ceiling(4,1.625,2.8125).model);
  const mess=voxelizeModel(ceiling(4.5,3.625,3).model);
  function section(grid:typeof corridor,x:number,z:number){
    const size=grid.size,mask:boolean[]=[];
    for(let dy=-4;dy<=4;dy++)for(let dz=-4;dz<=4;dz++){
      const idx=[x,2.6875+dy/32,z+dz/32].map((v,i)=>Math.floor((v-grid.origin[i])*32));
      mask.push(Boolean(grid.cells[cellIndex(size,idx[0],idx[1],idx[2])]));
    }
    return mask;
  }
  for(const z of [-.96875,-.53125,.625,1]){
    for(const sign of [-1,1]){
      const a=section(corridor,sign*(4-1/64),z);
      const b=section(mess,-sign*(4.5-1/64),z);
      // Higher rows in the corridor may already be ceiling steel.
      expect(a.slice(0,72)).toEqual(b.slice(0,72));
      expect(a[40]).toBe(true);
    }
  }
});

it.each([[2,1.21875,2.8125,1],[4,1.625,2.8125,1],[4,3,3,2],[4.5,3.625,3,2]])(
  'routes around structural steel and installs the requested number of vents for %s x %s',
  (hx,hz,height,count)=>{
    const parts=ceiling(hx,hz,height);
    const vents=parts.model.shapes.filter(s=>s.kind==='box'&&s.material==='wall-skirt');
    expect(vents).toHaveLength(count);
  });
