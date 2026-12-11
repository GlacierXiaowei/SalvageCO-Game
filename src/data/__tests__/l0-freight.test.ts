import { expect, it } from 'vitest';
import { l0ShipDeck } from '../l0-deck-assets.ts';
import { l0FreightModels } from '../l0-cargo.ts';

it('limits every deck freight model to 20 physical boxes, including the sloped wreck', () => {
  expect(Object.keys(l0FreightModels)).toHaveLength(17);
  for(const [key,build] of Object.entries(l0FreightModels)){
    const { solids }=build();
    expect(solids.length,key).toBeLessThanOrEqual(20);
    expect(solids.every(({min,max})=>max.every((v,i)=>v>min[i])),key).toBe(true);
  }
});

it('keeps the torn side open across the central bays and keeps its opposite wall solid', () => {
  const { solids }=l0FreightModels['l0-freight-green-ruptured']();
  const contains=(x:number,y:number,z:number)=>solids.some(({min,max})=>
    x>=min[0]&&x<=max[0]&&y>=min[1]&&y<=max[1]&&z>=min[2]&&z<=max[2]);
  for (const x of [-1,-.5,0,.5,1]) {
    expect(contains(x,1.25,1.15)).toBe(false);
    expect(contains(x,1.25,-1.15)).toBe(true);
    expect(contains(x,2.5,0)).toBe(true);
  }
});

it('keeps the inward-opening share within 65–75% for each dive, all on accessible ground tiers', () => {
  const seen = new Set<string>();
  for (let seed = -32; seed < 224; seed++) {
    const inward = l0ShipDeck(seed).filter(box => box.key.endsWith('-inward-open'));
    expect(inward.length).toBeGreaterThanOrEqual(10);
    expect(inward.every(box => box.tier === 0)).toBe(true);
    for (const box of inward) seen.add(box.slot!);
  }
  expect(seen.size).toBeGreaterThanOrEqual(14);
  const count = l0ShipDeck(4).filter(box => box.key.endsWith('-inward-open')).length;
  expect(count / seen.size).toBeGreaterThanOrEqual(.65);
  expect(count / seen.size).toBeLessThanOrEqual(.75);
});
