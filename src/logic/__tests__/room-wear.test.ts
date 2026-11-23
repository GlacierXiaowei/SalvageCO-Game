import { expect, it } from 'vitest';
import { buildRoom, RoomParts } from '../../data/room-models.ts';
import { precisionWall } from '../../data/room-kit.ts';
import { cellIndex } from '../voxel-mesh.ts';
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

it.each([[8, 3, 6], [9, 3, 7.25]] as const)(
  'removes both layers of the vending-side rib across the wall impact in the %s m mess',
  (length, height, width) => {
    const room = buildRoom('RM-M01', {}, undefined, 'port', undefined, [length, height, width]);
    const grid = voxelizeModel(room.model);
    const cell = (x: number, y: number, z: number) => {
      const [i, j, k] = [x, y, z].map((v, axis) => Math.floor((v - grid.origin[axis]) / grid.unit));
      return grid.cells[cellIndex(grid.size, i, j, k)];
    };
    const x = length / 4 + 1 / 64;
    const plate = (width === 6 ? 1 : 4) * grid.unit;
    for (const offset of [plate + grid.unit / 2, plate + 2.5 * grid.unit]) {
      const z = -width / 2 + offset;
      expect(cell(x, 1.984375, z)).toBe(0);
      expect(cell(x, 2.546875, z)).not.toBe(0);
    }
  },
);
