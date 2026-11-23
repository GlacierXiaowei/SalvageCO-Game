import { describe, expect, it } from 'vitest';
import { buildRoom, reserveMessObject, type RoomSolid } from '../../data/room-models.ts';

describe('mess furniture placement', () => {
  it('slides a second object along its mounting surface until both boxes clear', () => {
    const occupied: RoomSolid[] = [];
    const cup: RoomSolid = {min:[-.125,.84375,-.125],max:[.125,1.03,.125]};
    const a=reserveMessObject(occupied,cup,[0,0,0],[-1,1]);
    const b=reserveMessObject(occupied,cup,[0,0,0],[-1,1]);
    expect(a).toEqual([0,0,0]);
    expect(Math.abs(b[0])).toBe(.25);
    expect(occupied).toHaveLength(2);
    expect(occupied[1].max[0]-occupied[1].min[0]).toBe(.25);
  });

  it('makes the urn and serving shutter solid at swimming height', () => {
    const room=buildRoom('RM-M01',{},undefined,'interior');
    const contains=(x:number,y:number,z:number)=>room.solids.some(({min,max})=>
      x>min[0] && x<max[0] && y>min[1] && y<max[1] && z>min[2] && z<max[2]);
    expect(contains(-.39,1.12,.33)).toBe(true);
    expect(contains(-2.75,1.89,-2.66)).toBe(true);
    expect(contains(-.39,1.45,.33)).toBe(false);
  });

  it('moves the vending cabinet, collision and enamel fascia together in the larger mess', () => {
    const regular=buildRoom('RM-M01',{},undefined,'interior');
    const inspection=buildRoom('RM-M01',{},undefined,'interior',undefined,[9,3,7.25]);
    const vending=(room:typeof regular)=>room.solids.find(({min,max})=>min[0]>2 && min[1]===0 && max[1]===2)!;
    const before=vending(regular), after=vending(inspection);
    expect(after.min).toEqual([before.min[0]+.5,0,before.min[2]-.625]);
    expect(after.max).toEqual([before.max[0]+.5,2,before.max[2]-.625]);
    const badge=(room:typeof regular)=>room.decals.find(d=>d.decal==='mess-soda')!.pos;
    expect(badge(inspection)).toEqual([badge(regular)[0]+.5,badge(regular)[1],badge(regular)[2]-.625]);
  });
});
