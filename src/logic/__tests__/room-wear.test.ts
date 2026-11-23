import { expect, it } from 'vitest';
import { RoomParts } from '../../data/room-models.ts';
import { precisionWall } from '../../data/room-kit.ts';
import { voxelizeModel } from '../voxelize.ts';
import type { Side } from '../../data/room-modules.ts';

const wall=(side:Side,station:number,door:boolean)=>{
  const p=new RoomParts('CON-01');
  const face=(side==='bow'||side==='port')?-3:3;
  precisionWall(p,side,face,3,2.8125,door?[{mid:0,width:1.625,sill:.125,top:2.3125,open:true}]:[],false,station);
  return p;
};

it('bakes four distinct jamb/lintel occupancies including a fully intact doorway',()=>{
  const signatures=new Set<string>();
  const volume:number[]=[];
  for(let station=0;station<4;station++){
    const grid=voxelizeModel(wall('bow',station,true).model);
    const bits=Array.from(grid.cells,n=>n?1:0);
    signatures.add(bits.join(''));
    volume.push(bits.reduce<number>((n,v)=>n+v,0));
  }
  expect(signatures.size).toBe(4);
  expect(volume[1]).toBeGreaterThan(Math.max(volume[0],volume[2],volume[3]));
});

it('chips at most two wall ribs across each entire room',()=>{
  for(const station of [0,1,2]){
    const marks=(['bow','port','stern','starboard'] as const).flatMap(s=>wall(s,station,false).model.shapes)
      .filter(s=>s.kind==='pattern').length;
    expect(marks).toBe(station===1?2:1);
  }
});
