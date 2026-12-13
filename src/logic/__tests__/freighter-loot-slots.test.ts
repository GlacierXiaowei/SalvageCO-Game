import { it, expect } from 'vitest';
import { check, scene, world, overlaps } from '../../../scripts/audit-loot-slots.ts';
import { freighterLootSlots, groundSlots, treasureDoors } from '../../data/freighter-loot-slots.ts';
import { CONTRACTS, CONTRACT_ORDER, type ContainerKind } from '../../data/config.ts';
import { CONTAINER_MODELS } from '../../data/game-models.ts';
import { allocateLoot, rollContractBox } from '../loot-allocator.ts';
import { trueValue } from '../loot.ts';
import { ITEMS } from '../../data/config.ts';
import { containerDrop, containerFacing, containerPoint, containerPose } from '../placement.ts';

it('rotates body, hinge and ejection together, retaining legacy Z signs',()=>{
  const pos=[4,2,3] as const;
  expect(containerFacing(pos)).toBe(-1);
  expect(containerFacing([4,2,-3])).toBe(1);
  for(const [f,x,z] of [['north',0,-1],['south',0,1],['east',1,0],['west',-1,0]] as const) {
    expect(containerFacing(pos,f)).toEqual([x,z]);
    for(const kind of ['locker','gold'] as const){
      const model=CONTAINER_MODELS[kind];
      const pose=containerPose(pos,model,1,f);
      const [,s,,c]=pose.body.quat;
      expect(-2*s*c).toBeCloseTo(x);
      expect(2*s*s-1).toBeCloseTo(z);
      expect(pose.lid.pos).toEqual(containerPoint(pose.body.pos,model.hinge,f));
      expect(pose.lid.pos).toEqual(containerPose(pos,model,0,f).lid.pos);
      const drop=containerDrop(pos,kind,.2,0,1,f);
      expect(drop.desired).toEqual([4+x*.9,2.2,3+z*.9]);
      for(const p of [drop.from,drop.probeOrigin])expect((p[0]-4)*x+(p[2]-3)*z).toBeGreaterThan(0);
    }
  }
});

it('checks all fixed positions and every open freight site against mounted ship geometry',()=>{
  const covered=new Set<string>();
  for(const seed of [1,2,3]){
    const {boxes,ship,pieces}=scene(seed);
    const slots=freighterLootSlots(seed);
    const shapes=slots.map(s=>s.allowedKinds.flatMap(k=>world(s,k)));
    for(const d of treasureDoors){
      const door=ship.rooms.find(r=>r.module===d.roomId)!.doors[0];
      expect(door.pos).toEqual(d.pos);
      expect(door.normal[2]).toBe(containerFacing(d.pos,d.facing)[1]);
      expect(slots.filter(s=>s.treasureRoomId===d.roomId)).toHaveLength(2);
    }
    for(const [i,s] of slots.entries()){
      if(s.containerSlotId){
        covered.add(s.containerSlotId);
        expect(pieces.some(p=>'slot' in p && p.slot===s.containerSlotId && p.key.endsWith('-open') &&
          p.pos[1]+7/32===s.pos[1])).toBe(true);
      }
      const nearby=boxes.filter(b=>b.max.every((v,j)=>v>=s.pos[j]-2)&&b.min.every((v,j)=>v<=s.pos[j]+2.5));
      const replaced=nearby.find(b=>b.locker && overlaps(shapes[i][0],b))?.locker;
      if(s.replacesLocker)expect(replaced,s.id).toBeTruthy();
      const obstacles=nearby.filter(b=>!s.replacesLocker || b.locker!==replaced);
      for(const [j,t] of slots.entries())if(i!==j && Math.hypot(...t.pos.map((v,a)=>v-s.pos[a]))<3)
        obstacles.push(...shapes[j]);
      for(const kind of s.allowedKinds)expect(check(s,kind,obstacles),s.id+' '+kind).toBeUndefined();
    }
    for(const {pos:[x,y,z]} of groundSlots){
      expect(boxes.some(b=>b.max[1]===y && b.min[0]<=x && b.max[0]>=x && b.min[2]<=z && b.max[2]>=z)).toBe(true);
      const area={key:'pickup',min:[x-.36,y,z-.36] as const,max:[x+.36,y+1.2,z+.36] as const};
      expect([...boxes,...shapes.flat()].some(b=>overlaps(area,b))).toBe(false);
    }
  }
  expect(covered.size).toBe(24);
},60000);

it('splits ordinary quality pools by contract and preserves locker counts',()=>{
  expect(CONTRACTS.C).toMatchObject({ordinary:[5,7],bronze:[0,1],chance:{bronze:.3},total:[5,8],ground:[1,2],minValue:20000});
  expect(CONTRACTS.B).toMatchObject({bronze:[2,3],total:[10,15]});
  for(const contract of CONTRACT_ORDER) for(const kind of ['small','locker'] as const){
    const counts={white:0,blue:0,purple:0,gold:0,red:0};
    for(let i=0;i<200;i++){
      const loot=rollContractBox(kind,()=>(i+.5)/200,contract);
      expect(loot.length).toBe(kind==='locker'&&i>=100?2:1);
      counts[ITEMS[loot[0].id].quality]++;
    }
    const high=contract.startsWith('S');
    expect(Object.values(counts)).toEqual(kind==='small'
      ? high?[140,52,7,1,0]:contract==='C'?[160,40,0,0,0]:[130,70,0,0,0]
      : high?[120,74,5,1,0]:contract==='C'?[140,60,0,0,0]:[110,90,0,0,0]);
  }
});

for(const contract of CONTRACT_ORDER)it(contract+' allocates 100 seeded ships',()=>{
  const rule=CONTRACTS[contract];
  for(let seed=1;seed<=100;seed++){
    const slots=freighterLootSlots(seed);
    const byId=new Map(slots.map(s=>[s.id,s]));
    const r=allocateLoot({contract,seed,slots,groundSlots});
    if(!r.ok)throw Error(JSON.stringify(r.error));
    const {containers,ground,totalValue,treasureRoomIds}=r;
    const count=(k:ContainerKind)=>containers.filter(b=>b.kind===k).length;
    const range=(n:number,[lo,hi]:readonly [number,number])=>expect(n>=lo&&n<=hi,contract+':'+seed).toBe(true);
    if(!contract.startsWith('S'))expect(containers.filter(b=>b.kind==='small'||b.kind==='locker')
      .every(b=>b.contents.every(l=>['white','blue'].includes(ITEMS[l.id].quality)))).toBe(true);
    range(containers.length,rule.total);
    range(ground.length,rule.ground);
    range(count('small')+count('locker'),rule.ordinary);
    for(const k of ['bronze','gold','platinum','safe','ruby'] as const)range(count(k),rule[k]);
    expect(new Set([...ground,...containers].map(b=>b.slotId)).size).toBe(ground.length+containers.length);
    expect(containers.every(b=>{
      const slot=byId.get(b.slotId)!;
      return rule.decks.includes(slot.deck)&&slot.allowedKinds.includes(b.kind);
    })).toBe(true);
    for(const d of treasureDoors)if(rule.decks.includes(d.deck)){
      const kinds=containers.filter(b=>byId.get(b.slotId)!.roomId===d.roomId).map(b=>b.kind);
      expect(kinds).toHaveLength(2);
      if(treasureRoomIds.includes(d.roomId)){
        const {first,second}=rule.treasure!;
        expect(kinds).toContain(first);
        kinds.splice(kinds.indexOf(first),1);
        expect(second).toContain(kinds[0]);
      }else expect(kinds.some(k=>k==='safe'||k==='ruby')).toBe(false);
    }
    expect(totalValue).toBe([...containers.flatMap(c=>c.contents),...ground.map(g=>g.loot)].reduce((n,l)=>n+trueValue(l),0));
    expect(totalValue).toBeGreaterThanOrEqual(rule.minValue);
  }
});
