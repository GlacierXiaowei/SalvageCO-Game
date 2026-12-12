import { modelBounds } from '../../logic/voxelize.ts';
import { expect, it } from 'vitest';
import { l0DeckModels, l0LegacyCollisionModels, l0ShipDeck } from '../l0-deck-assets.ts';
import { l0FreightModels, type CargoSolid } from '../l0-cargo.ts';
import { collisionLab, deckCollisionViews } from '../collision-lab.ts';

it('limits every deck freight model to 20 physical boxes, including the sloped wreck', () => {
  expect(Object.keys(l0FreightModels)).toHaveLength(17);
  for(const [key,build] of Object.entries(l0FreightModels)){
    const { solids }=build();
    if(key.endsWith('-closed')||key==='l0-hanging-freight'){
      expect(solids,key).toHaveLength(1);
    }else{
      expect(solids.length,key).toBeLessThanOrEqual(20);
    }
    expect(solids.every(({min,max})=>max.every((v,i)=>v>min[i])),key).toBe(true);
  }
});

it('seats eastern stacks on intact flanges and keeps the entire replacement crane clear', () => {
  const deck=l0ShipDeck(4,true);
  expect(deck.filter(p=>p.key==='l0-hatch-panel')).toHaveLength(12);
  expect(deck.some(p=>p.key.includes('torn')||p.key==='l0-hanging-freight')).toBe(false);
  const crane=deck.find(p=>p.key==='l0-crane-1'&&p.pos[0]===4)!;
  const [,max]=modelBounds(crane.parts().model);
  const left=crane.pos[0]+(max[0]+1/32)*Math.cos(crane.yaw!)+(max[2]+1/32)*Math.sin(crane.yaw!);
  expect(left).toBeGreaterThan(0);
  const boxes=deck.filter(p=>p.slot?.startsWith('D')&&p.pos[0]===-4);
  expect(boxes).toHaveLength(12);
  const ribs=deck.filter(p=>p.key==='l0-hatch-panel'&&p.pos[0]>-7).flatMap(p=>p.parts().solids.map(b=>b.max[1]+p.pos[1]));
  for(const box of boxes){
    expect(box.pos[0]+modelBounds(box.parts().model)[1][0]+1/32).toBeLessThan(left);
    if(box.tier!==0)continue;
    const rail=deck.find(p=>p.key==='l0-hatch-bearers'&&p.pos[0]===box.pos[0]&&p.pos[2]===box.pos[2])!;
    expect(rail.pos[1]).toBe(Math.max(...ribs));
    const top=rail.pos[1]+Math.max(...rail.parts().solids.map(s=>s.max[1]));
    expect(box.pos[1]+Math.min(...box.parts().solids.map(s=>s.min[1]))).toBe(top);
    expect(box.pos[1]+modelBounds(box.parts().model)[0][1]).toBe(top);
  }
});

it('covers the exposed hatch ribs and both mirrored crane repairs', () => {
  const contains = (key:string, [x,y,z]:[number,number,number]) =>
    (l0DeckModels['l0-'+key]().solids as CargoSolid[]).some(({min,max,quat=[0,0,0,1]}) => {
      const [a,b,c,d]=quat;
      const rel=[x,y,z].map((v,i)=>v-(min[i]+max[i])/2);
      const [u,v,w]=rel;
      const t=[2*(c*v-b*w),2*(a*w-c*u),2*(b*u-a*v)];
      const local=[u+d*t[0]-b*t[2]+c*t[1],v+d*t[1]-c*t[0]+a*t[2],w+d*t[2]-a*t[1]+b*t[0]];
      return local.every((q,i)=>Math.abs(q)<=(max[i]-min[i])/2+1e-8);
    });
  for(const [bay,x] of [[2,-1.9375],[5,6.8125]]) {
    const key='hatch-torn-'+bay;
    expect(contains(key,[x,.94,5.32]),key).toBe(true);
    expect(contains(key,[x,.34,5.32]),key).toBe(true);
  }
  for(const n of [1,2]) {
    const sign=n===1?1:-1;
    const [stayX,stayY,stayZ]=n===1?[36,136,-18.5]:[27,128.5,-13.5];
    for(const [x,y,z] of [[40,81,28],[42,3,42],[29,21,29],[5,90,10],[5,90,-10],
      [stayX,stayY,stayZ-8],[stayX,stayY,stayZ+8],
      n===1?[202,130,-88]:[165,110,-68]] as const) {
      expect(contains('crane-'+n,[sign*x/32,y/32,z/32]), `${n}: ${x},${y},${z}`).toBe(true);
    }
  }
});

it('covers the four torn flanges and shoulder steps without overlapping or closing the swim path', () => {
  const { solids }=l0FreightModels['l0-freight-green-ruptured']();
  const contains=(x:number,y:number,z:number)=>solids.some(({min,max})=>
    x>=min[0]&&x<=max[0]&&y>=min[1]&&y<=max[1]&&z>=min[2]&&z<=max[2]);
  for (const x of [-1,-.5,0,.5,1]) {
    expect(contains(x,1.25,1.15)).toBe(false);
    expect(contains(x,1.25,-1.15)).toBe(true);
    expect(contains(x,2.5,0)).toBe(true);
  }
  for(const [x,y,z] of [
    [-1.72,1,1.3],[-1.43,1.8,1.3],[1.36,1.17,1.3],[1.28,1.81,1.3],
    [-1.72,.75,1.08],[-1.72,1.56,1.08],[1.39,.9,1.08],[1.39,1.8,1.08],
    [2.9,1.25,0],
  ])expect(contains(x,y,z)).toBe(true);
  for(const [i,a] of solids.entries())for(const b of solids.slice(i+1)){
    expect(a.min.every((v,axis)=>Math.max(v,b.min[axis])<Math.min(a.max[axis],b.max[axis]))).toBe(false);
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

it('compares both torn panels and both cranes with the original physics in both deck layouts', () => {
  const lab = collisionLab();
  const deck = l0ShipDeck(1854627974);
  for (const [station, legacyCount] of [
    ['hatch-torn-2', 2498], ['hatch-torn-5', 2133], ['crane-1', 1385], ['crane-2', 1221],
  ] as const) {
    const key = 'l0-' + station;
    const current = l0DeckModels[key]();
    expect(current.solids.length, key).toBeLessThanOrEqual(30);
    expect(current.solids.every(({min,max}) => max.every((v,i) => v > min[i]))).toBe(true);
    expect(l0LegacyCollisionModels[key]().solids).toHaveLength(legacyCount);
    expect(lab.pieces.filter(p => p.key === key)).toHaveLength(1);
    expect(deck.filter(p => p.key === key)).toHaveLength(1);
    expect(lab.stationIds).toContain(station);
    expect(deckCollisionViews.some(view => view.name === station)).toBe(true);
  }
});

it('preserves open vertical clearance through the torn hatch and deck space beside the crane bases', () => {
  const panels = [2,3,4,5].flatMap(n => l0DeckModels['l0-hatch-torn-' + n]().solids) as CargoSolid[];
  const crossesColumn = ({min,max,quat=[0,0,0,1]}:CargoSolid, x:number, z:number, margin:number) => {
    const [a,,c,d] = quat;
    const center = min.map((v,i) => (v+max[i])/2);
    const dx = ((max[0]-min[0])/2)*(1-2*c*c) + (max[1]-min[1])*Math.abs(c*d);
    const dz = ((max[2]-min[2])/2)*(1-2*a*a) + (max[1]-min[1])*Math.abs(a*d);
    return Math.abs(center[0]-x)<dx+margin && Math.abs(center[2]-z)<dz+margin;
  };
  for(const [x,z] of [[-.4,0],[0,0],[2,1.5],[4.5,0],[5.6,2]])
    expect(panels.some(box => crossesColumn(box,x,z,.3)), `${x},${z}`).toBe(false);
  for(const x of [-2.4,7.4])
    expect(panels.some(box => crossesColumn(box,x,0,0)), `${x},0`).toBe(true);
  for(const n of [1,2]) {
    const floor = l0DeckModels['l0-crane-' + n]().solids.filter(({min}) => min[1] < .5);
    expect(floor.some(box => crossesColumn(box,0,0,0))).toBe(true);
    expect(floor.some(box => crossesColumn(box,1.7,1.7,.25))).toBe(false);
  }
});
