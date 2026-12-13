import { expect, it } from 'vitest';
import { assembleShip } from '../../logic/ship-assembler.ts';
import { rotate, shipLayout } from '../../logic/freighter-layout.ts';
import { quatMul } from '../../logic/placement.ts';
import { TUNING } from '../config.ts';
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

it('leaves room for the diver to swim through the open anchor locker doorway',()=>{
  const {pieces}=shipLayout(1854627974);
  const nearby=pieces.filter(p=>p.opened===undefined&&Math.abs(p.pos[0]+45)<24&&
    Math.abs(p.pos[1]+32)<5&&Math.abs(p.pos[2]+3.5)<12);
  for(const p of nearby){
    for(const {min,max,quat} of p.parts().solids){
      const center=min.map((v,i)=>(max[i]+v)/2);
      for(let z=-2.65;z>=-5.4;z-=.05){
        const at=rotate([-45.3-p.pos[0],-31.14-p.pos[1],z-p.pos[2]],(4-p.turns%4)%4);
        const a=at[0]-center[0],b=at[1]-center[1],c=at[2]-center[2];
        const local=quat?quatMul(quatMul([-quat[0],-quat[1],-quat[2],quat[3]],[a,b,c,0]),quat):[a,b,c];
        const distance=Math.hypot(...local.slice(0,3).map((v,i)=>Math.max(0,Math.abs(v)-(max[i]-min[i])/2)));
        if(distance<TUNING.playerRadius)throw new Error(`${p.key} obstructs the anchor swim lane at z=${z}`);
      }
    }
  }
});
