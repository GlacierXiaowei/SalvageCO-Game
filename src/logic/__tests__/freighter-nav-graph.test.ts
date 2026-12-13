import { describe, expect, it } from 'vitest';
import { inside, type Box } from '../../data/arena-ship-gallery.ts';
import { buildFreighterNavGraph } from '../../data/freighter-nav-graph.ts';
import { MONSTER_RESPAWN_RULES, MONSTER_SPAWN_ROOMS } from '../../data/monster-spawns.ts';
import type { Point } from '../../data/ship.ts';
import { MonsterDirector } from '../monster-director.ts';
import { createMonsterSpawnSampler, spawnExtent, supported } from '../monster-spawn-sampler.ts';
import { ShipNav } from '../ship-nav3d.ts';

describe('freighter navigation',()=>{
  it('rejects unsupported seams even when all four corners have support',()=>{
    const tiles:Box[]=[{min:[-1,-.2,-1],max:[.3,0,1]},{min:[.31,-.2,-1],max:[1,0,1]}];
    expect(supported([0,1,0],[1,1,1],tiles)).toBe(false);
    tiles[1].min=[.3,-.2,-1];
    expect(supported([0,1,0],[1,1,1],tiles)).toBe(true);
  });

  for(const seed of [4,7,42])for(const mode of ['full','deck'] as const){
    it(mode+' seed '+seed+' maps passages and samples live first waves and replacements',()=>{
      const g=buildFreighterNavGraph(seed,mode),nav=new ShipNav(g);
      const sampleRoomPosition=createMonsterSpawnSampler(g);
      const byId=new Map(g.regions.map(r=>[r.id,r]));
      expect(byId.size).toBe(g.regions.length);
      if(mode==='deck')expect(g.regions.every(r=>r.deck.startsWith('L'))).toBe(true);
      for(const room of MONSTER_SPAWN_ROOMS){
        expect(g.availableRoomIds.has(room.id),room.id).toBe(mode==='full'||room.deck.startsWith('L'));
      }
      expect(g.doors.filter(d=>d.hinged)).toHaveLength(g.pieces.filter(p=>p.opened!==undefined).length);
      for(const d of g.doors)expect(byId.get(d.rooms[0])!.deck).toBe(byId.get(d.rooms[1])!.deck);
      expect(g.doors.filter(d=>d.locked)).toHaveLength(mode==='full'?2:1);
      const shafts=g.regions.filter(r=>r.shaft);
      expect(shafts).toHaveLength(mode==='full'?8:3);
      if(mode==='deck') expect(shafts.every(r=>r.shaft==='V4')).toBe(true);
      for(const r of shafts){
        const p:Point=[r.min[0]+.21,r.min[1]+1,0];
        expect(nav.isInSafeZone(p,false)).toBe(false);
        expect(nav.isInSafeZone(p,true)).toBe(true);
        expect(nav.isInSafeZone([r.min[0]+.3,p[1],0],false)).toBe(true);
        expect(nav.isInSafeZone([r.min[0]+.1,p[1],0],true)).toBe(false);
      }
      for(const p of [[-20,-26,-10],[30,-22,7],[17,-18,9],[40,-18,0],[-50,-25,1]] as Point[])
        expect(nav.isInSafeZone(p,false)).toBe(false);
      expect(nav.region([-20,-17.5,0])!.id).toBe('deckCargoLanes');
      expect(nav.region([17,-18,9])!.id).toBe('l2StarboardWing');
      for(const p of [[-20,-17.5,0],[-20,-26,-13],[-6,-34,-9],[17,-18,12],[-57,-25,10]] as Point[])
        expect(nav.isInSafeZone(p,false)).toBe(false);
      if(mode==='full'){
        expect(nav.canMove('eel',[-6,-34,-6],[-6,-34,-8])).toBe(false);
        expect(nav.sameDeck([-6,-30,4],[-6,-30,1])).toBe(false);
        expect(nav.clear([-6,-34,-6],[-6,-34,-8],[.1,.1,.1])).toBe(false);
      }
      for(const id of ['RM-S05','RM-M04','V4','V6','openSea'])
        expect(sampleRoomPosition(id,'A',Math.random,new Map())).toBeUndefined();
      if(seed===4&&mode==='full'){
        for(const room of MONSTER_SPAWN_ROOMS.filter(r=>r.limits.D)){
          const p=sampleRoomPosition(room.id,'D',()=>.5,new Map())!;
          expect(g.surfaces.some((_,i)=>nav.onSurface('spider',p,i)),room.id).toBe(true);
        }
        for(const k of ['A','B'] as const){
          const p=sampleRoomPosition('openDeckContainer',k,()=>.5,new Map())!;
          expect(g.spawnZones.get('openDeckContainer')!.some(b=>inside(p,b))).toBe(true);
        }
        expect(nav.nodes('crab').every(n=>n.door||nav.region(n.p)===n.r)).toBe(true);
        expect(nav.path('crab',[12,-35.27,-1],[12,-31.27,0]).reached).toBe(false);
      }
      const floors=g.solids.filter(b=>!g.seals.includes(b)&&b.max[1]-b.min[1]<=.5);
      let replacements=0;
      for(const contract of (mode==='deck'?['C','B'] as const:['A','S','SS','SSS'] as const)){
        const director=new MonsterDirector({seed,contract,availableRoomIds:g.availableRoomIds,sampleRoomPosition});
        const {planned,placed}=director.summary();
        expect(placed,JSON.stringify(director.anomalies)).toBeGreaterThanOrEqual(planned*.9);
        function check(){
          const occupied:{p:Point;e:Point}[]=[];
          for(const {pos:p,kind,roomId,alive,deck} of director.records.values()){
            if(!alive)continue;
            const r=nav.region(p)!;
            expect(byId.get(r.id)!.deck).toBe(deck);
            expect(g.spawnZones.get(roomId)!.some(b=>inside(p,b))).toBe(true);
            expect(['RM-S05','RM-M04']).not.toContain(r.id);
            expect(nav.isInSafeZone(p,false)).toBe(false);
            if(roomId==='foreCorridor')expect(p[0]).toBeGreaterThanOrEqual(-34);
            const model=MONSTER_RESPAWN_RULES[kind].model;
            const face=kind==='D'?g.surfaces.findIndex((f,i)=>nav.onSurface(model,p,i,r)&&nav.isValid(model,p,i)):-1;
            const e=spawnExtent(kind,g.surfaces[face]?.axis);
            expect(nav.isValid(model,p,face),roomId+kind).toBe(true);
            expect(nav.clear(p,p,e)).toBe(true);
            if(kind==='B'||kind==='E'||kind==='D'&&face<0)expect(supported(p,e,floors)).toBe(true);
            const hits=(b:Box)=>p.every((v,i)=>v+e[i]>b.min[i]+1e-6&&v-e[i]<b.max[i]-1e-6);
            expect(g.doorSweeps.some(hits)).toBe(false);
            if(roomId!=='openDeckContainer')expect(g.containers.some(hits)).toBe(false);
            expect(occupied.some(o=>p.every((v,i)=>Math.abs(v-o.p[i])<e[i]+o.e[i]-1e-6))).toBe(false);
            occupied.push({p,e});
          }
        }
        check();
        for(const id of [...director.records.keys()])director.killMonster(id);
        replacements+=director.stepRespawns(91,[]).length;
        check();
      }
      expect(replacements).toBeGreaterThan(0);
    },30000);
  }
});
