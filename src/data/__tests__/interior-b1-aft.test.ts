import { expect, it } from 'vitest';
import { furnishB1Aft } from '../interior-b1-aft.ts';
import { RoomParts } from '../room-models.ts';
import type { V3 } from '../voxel-shapes.ts';

function occupied(p:RoomParts, lo:V3, hi:V3) {
  return p.solids.some(({min,max})=>min.every((v,i)=>v<hi[i] && max[i]>lo[i]));
}

it('keeps the washroom entrance and the cross-aisle clear between the fixed fittings',()=>{
  const p=new RoomParts('CON-02');
  furnishB1Aft(p,'washroom');
  expect(occupied(p,[1.5,.65,-1.53],[1.6,.89,-1.43])).toBe(true); // north vanity
  expect(occupied(p,[-.725,.125,-1.75],[.725,2,.40])).toBe(false);
  expect(occupied(p,[-2.75,.125,-1],[2.75,2,.35])).toBe(false);
});

it('reserves a 1.6 m inspection aisle between the occupied operator stations and the switchboard',()=>{
  const p=new RoomParts('CON-02');
  furnishB1Aft(p,'engineControl');
  expect(occupied(p,[2.15,.2,-2],[2.5,2.4,2])).toBe(true);
  expect(occupied(p,[-.4,.125,-2.8],[1.2,2,1.75])).toBe(false);
});
