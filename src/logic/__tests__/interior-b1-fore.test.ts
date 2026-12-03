import { describe, expect, it } from 'vitest';
import { RoomParts } from '../../data/room-models.ts';
import { buildAnchorLocker, buildDamageControl, buildPaintLocker } from '../../data/interior-b1-fore.ts';
import { B1_JUNCTIONS } from '../../data/room-modules.ts';
import { l0ShipDeck } from '../../data/l0-deck-assets.ts';
import type { V3 } from '../../data/voxel-shapes.ts';

function furnishings(build:(p:RoomParts,h:number)=>void){
  const p=new RoomParts('CON-02');
  build(p,3.75);
  return p.solids;
}
describe('B1 forward interiors',()=>{
  for(const [id,build,depth] of [
    ['anchorLocker',buildAnchorLocker,1.7],['paintLocker',buildPaintLocker,1.7],
    ['damageControl',buildDamageControl,1.65],
  ] as const){
    it(id+' leaves the northern inward swing clear',()=>{
      const north=-B1_JUNCTIONS[id].size[2]/2;
      const min:V3=[-.9,.125,north], max:V3=[.9,2.25,north+depth];
      expect(furnishings(build).filter(b=>b.min.every((n,i)=>n<max[i]&&b.max[i]>min[i]))).toEqual([]);
    });
  }
  it('keeps a 1.4 m working aisle up to the south paint rack',()=>{
    expect(furnishings(buildPaintLocker).filter(b=>b.min[0]<.7&&b.max[0]>-.7&&b.min[2]<1.95)).toEqual([]);
  });
  it('registers both hanging chain crowns under the deck windlass pipes',()=>{
    const solids=furnishings(buildAnchorLocker),room=B1_JUNCTIONS.anchorLocker;
    const winches=l0ShipDeck(4).filter(piece=>piece.key.startsWith('l0-windlass-'));
    expect(winches).toHaveLength(2);
    for(const winch of winches){
      const x=winch.pos[0]-29/32-room.x;
      const z=winch.pos[2]+Math.sign(winch.pos[2])*7/32-room.z;
      for(const height of [2.0,3.0,3.75]){
        expect(solids.some(b=>b.min[1]<=height&&b.max[1]>=height&&
          b.min[0]<x+.19&&b.max[0]>x-.19&&b.min[2]<z+.19&&b.max[2]>z-.19)).toBe(true);
      }
    }
  });
});
