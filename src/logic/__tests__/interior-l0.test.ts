import { describe,expect,it } from 'vitest';
import { RoomParts } from '../../data/room-models.ts';
import { buildGalley,buildFireStation } from '../../data/interior-l0.ts';
import { l0LampSites } from '../../data/freighter-parts.ts';
import type { V3 } from '../../data/voxel-shapes.ts';

const kitchen=new RoomParts('galley'), pump=new RoomParts('fire-station');
buildGalley(kitchen,3.75);
buildFireStation(pump);
function overlaps(room:RoomParts,low:V3,high:V3) {
  return room.solids.filter(b=>low.every((n,i)=>n<b.max[i]&&high[i]>b.min[i]));
}
describe('L0 service interiors',()=>{
  it('keeps a 1.5 m approach to all four doors and the full cross passage clear',()=>{
    expect(overlaps(kitchen,[-7,0,-.75],[7,2.25,.75])).toHaveLength(0);
    expect(overlaps(kitchen,[-7,0,-.175],[7,2.25,1.175])).toHaveLength(0);
    expect(overlaps(kitchen,[3.25,0,-2.5],[4.75,2.25,.75])).toHaveLength(0);
    expect(overlaps(pump,[-2.65,0,-.75],[3,2.25,.75])).toHaveLength(0);
  });
  it('seats both exhaust trunks on the ceiling and keeps the sink basins hollow',()=>{
    for(const x of [-124,-10]) {
      const duct=overlaps(kitchen,[(x-1)/32,3.74,-63/32],[(x+1)/32,3.76,-62/32]);
      expect(duct.length).toBeGreaterThan(0);
      expect(duct.every(b=>b.max[1]===3.75)).toBe(true);
    }
    for(const x of [-133,-106,-79])
      expect(overlaps(kitchen,[x/32,23/32,54/32],[(x+1)/32,31/32,61/32])).toHaveLength(0);
  });
  it('centres the pump fixture and leaves clear space under its mount',()=>{
    expect(l0LampSites('l0Pump')).toEqual([[0,3.75,0]]);
    expect(overlaps(pump,[-.6,3.4,-.25],[.6,3.75,.25])).toHaveLength(0);
  });
});
