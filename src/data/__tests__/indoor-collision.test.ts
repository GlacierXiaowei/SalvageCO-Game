import { expect, it } from 'vitest';
import { assembleShip } from '../../logic/ship-assembler.ts';
import { makePart, placedSpecs } from '../freighter-parts.ts';
import { indoorLegacySolids } from '../room-models.ts';

it('keeps the collision budget and legacy comparison scoped to the first indoor batch',()=>{
  const {rooms}=assembleShip(1854627974,'A');
  const targetJunctions=new Set(['anchorLocker','paintLocker','engineControl','n2']);
  const targetDecks=new Set(['B2','B1','L+1']);
  let before=0,after=0;
  for(const room of rooms){
    const compare=room.junction!==undefined&&targetJunctions.has(room.junction)||
      room.module==='CON-03'&&targetDecks.has(room.deck);
    let roomCount=0;
    for(const spec of placedSpecs(room,rooms)){
      const part=makePart(spec);
      const legacy=indoorLegacySolids.get(part);
      expect(indoorLegacySolids.has(part)).toBe(compare);
      if(!legacy)continue;
      before+=legacy.length;
      roomCount+=part.solids.length;
    }
    if(compare){
      expect(roomCount).toBeGreaterThan(0);
      expect(roomCount).toBeLessThanOrEqual(90);
      after+=roomCount;
    }
  }
  expect(before).toBe(5584);
  expect(after).toBeLessThanOrEqual(450);
});
