import { describe, expect, it } from 'vitest';
import { buildBriefingInterior, buildBridgeInterior, buildRadioInterior } from '../interior-upper.ts';
import { RoomParts } from '../room-models.ts';
import type { V3 } from '../voxel-shapes.ts';

function furniture(draw:(p:RoomParts)=>void){
  const p=new RoomParts('CON-02');
  draw(p);
  return p.solids;
}
function clear(boxes:RoomParts['solids'],min:V3,max:V3){
  expect(boxes.filter(b=>min.every((v,i)=>v<b.max[i] && max[i]>b.min[i]))).toEqual([]);
}
describe('upper furniture in its room coordinates',()=>{
  it('keeps the broken window above the sill and both crossing aisles clear',()=>{
    const boxes=furniture(buildBridgeInterior);
    clear(boxes,[-3,1.125,-5.8],[-.65,3.4,5.8]);
    clear(boxes,[-1.23,.1,-5.8],[.07,2.65,5.8]);
    for(const z of [-4.48,4.48])clear(boxes,[-2.7,.1,z-.65],[3,2.65,z+.65]);
    clear(boxes,[1.13,.1,-4.5],[2.43,2.65,4.5]);
  });
  it('reserves the whole first 1.6 m for the radio door and its approach',()=>{
    clear(furniture(buildRadioInterior),[-4,0,-1.5],[-2.4,3.75,1.5]);
  });
  it('preserves the briefing aisle, door landings and V5 boundary',()=>{
    const boxes=furniture(p=>buildBriefingInterior(p,3.75));
    // Both rows leave 0.875 m between the seat backs and the wall skins.
    clear(boxes,[-2.30,.13,-1.875],[2.30,1.32,-1]);
    clear(boxes,[-2.30,.13,1],[2.30,1.32,1.875]);
    clear(boxes,[2.60,.13,-1.16],[2.93,2.25,1.16]);
    clear(boxes,[-5,.13,-.52],[-3.35,2.16,1.50]);
    clear(boxes,[3.38,.13,-.80],[5,2.16,.80]);
    expect(Math.min(...boxes.map(b=>b.min[2]))).toBeGreaterThanOrEqual(-2);
    // The hanger terminates at the shell height, even with a different ceiling.
    expect(Math.max(...furniture(p=>buildBriefingInterior(p,4.25)).map(b=>b.max[1]))).toBe(4.25);
  });
  it('only emits positive, finite collision volumes',()=>{
    for(const boxes of [furniture(buildBridgeInterior),furniture(buildRadioInterior),furniture(p=>buildBriefingInterior(p,3.75))])
      expect(boxes.filter(b=>!b.min.every((v,i)=>Number.isFinite(b.max[i]-v)&&b.max[i]>v))).toEqual([]);
  });
});
