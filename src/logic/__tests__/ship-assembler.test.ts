import { describe, expect, it } from 'vitest';
import { CONTRACT_ORDER } from '../../data/config.ts';
import { ROOM_MODULES } from '../../data/room-modules.ts';
import { assembleShip } from '../ship-assembler.ts';
import { deckPlates, hullPieces } from '../../data/freighter-model.ts';
import { makePart, placedSpecs } from '../../data/freighter-parts.ts';

const seeds = [101, 208, ...Array.from({ length: 22 }, (_, i) => i)];
const shells = { L0: [58, -28, 11], B1: [52, -32, 9], B2: [44, -36, 7] };
const caps = { L0: 7, B1: 10, B2: 9 };

describe('assembleShip', () => {
  it('lines all four shaft edges up to the next floor and keeps hull caps below the walking surface',()=>{
    const hull=hullPieces();
    for(const [key,from,to] of [['well-collar',3.375,3.875],['hold-collar',6.125,7.375]] as const){
      const {solids}=hull.find(p=>p.key===key)!.parts;
      const covered=(x:number,z:number)=>solids.some(({min,max})=>min[0]<=x&&x<=max[0]&&
        min[2]<=z&&z<=max[2]&&min[1]<=from&&max[1]>=to);
      for(const [x,z] of [[-1.1,0],[1.1,0],[0,-1.1],[0,1.1]])expect(covered(x,z)).toBe(true);
      expect(covered(0,0)).toBe(false);
    }
    for(const [floor,upper] of [[-36,-32],[-32,-28]]){
      const strips=hull.filter(p=>p.pos[1]===floor&&/^(b1|b2)-/i.test(p.key));
      expect(strips.length).toBeGreaterThan(0);
      for(const p of strips)expect(Math.max(...p.parts.solids.map(s=>s.max[1]))+floor).toBeLessThanOrEqual(upper-.25);
    }
  });
  it.each([0,42])('preserves the breached deck and shaft clearance in template %i',seed=>{
    const ship=assembleShip(seed,'A');
    const plates=deckPlates(ship.rooms);
    const hold=ship.rooms[ship.catwalk.room];
    for(const [x,z] of [[hold.pos[0],hold.pos[2]-5.5],[-4,-2]]){
      expect(plates.filter(({pos,size})=>Math.abs(x-pos[0])<size[0]/2&&Math.abs(z-pos[2])<size[2]/2
        && pos[1]+size[1]/2>=shells.B2[1] && (x===-4||pos[1]<-35))).toHaveLength(0);
    }
    const part=makePart(placedSpecs(hold)[0]);
    const ladderX=-4-hold.pos[0]+.6;
    for(const y of [3.45,6.05])expect(part.solids.some(({min,max})=>
      ladderX>=min[0]&&ladderX<=max[0]&&y>=min[1]&&y<=max[1]&&-1>=min[2]&&-1<=max[2])).toBe(false);
  });
  it('reproduces the entire ship from a seed and contract', () => {
    expect(assembleShip(101, 'A')).toEqual(assembleShip(101, 'A'));
    expect(assembleShip(101 + 2 ** 32, 'A').rooms).toEqual(assembleShip(101, 'A').rooms);
  });

  it('keeps all rooms, breach and doors fixed across seeds while varying loot', () => {
    const ships = seeds.map(seed => assembleShip(seed, 'A'));
    for(const ship of ships){
      expect(ship.rooms).toEqual(ships[0].rooms);
      expect(ship.breach).toEqual(ships[0].breach);
    }
    expect(new Set(ships.map(ship => ship.chests
      .filter(chest => ship.rooms[chest.room].module === 'RM-L02')
      .map(chest => chest.slot).sort().join(','))).size).toBeGreaterThan(1);
  });

  it('connects every B2 compartment horizontally and preserves an independent route for each cargo exit',()=>{
    const {rooms}=assembleShip(42,'A'), b2=rooms.filter(r=>r.deck==='B2');
    const required=['RM-S05','RM-M03','RM-S04','RM-L01','RM-L02','RM-L03'];
    for(const id of required)expect(b2.filter(r=>r.module===id)).toHaveLength(1);
    expect(b2.some(r=>r.module==='RM-S02'||r.module==='RM-S01')).toBe(true);
    for(const r of b2.filter(r=>required.includes(r.module)))expect(r.doors.every(d=>Array.isArray(d.peer)),r.module).toBe(true);
    const hold=rooms.find(r=>r.module==='RM-L02')!, engine=rooms.find(r=>r.module==='RM-L03')!;
    const walk=(start:number,blocked:Set<number>)=>{
      const seen=new Set([start]), queue=[start];
      for(const index of queue)for(const door of rooms[index].doors){
        if(!Array.isArray(door.peer))continue;
        const next=door.peer[0];
        if(rooms[next].deck!=='B2'||blocked.has(next)||seen.has(next))continue;
        seen.add(next);queue.push(next);
      }
      return seen;
    };
    expect(walk(rooms.indexOf(hold),new Set()).size).toBe(b2.length);
    const exits=hold.doors.filter(d=>d.normal[0]===1).map(d=>(d.peer as readonly [number,number])[0]);
    const entrances=engine.doors.map(d=>(d.peer as readonly [number,number])[0]);
    for(const i of [0,1]){
      const blocked=new Set([rooms.indexOf(hold),rooms.indexOf(engine),exits[1-i],entrances[1-i]]);
      expect(walk(exits[i],blocked).has(entrances[i])).toBe(true);
    }
  });

  it('keeps the four B2 gallery bays distinct, mostly intact and equipped with a single hydrant',()=>{
    const {rooms}=assembleShip(42,'A');
    const bays=rooms.filter(r=>r.deck==='B2'&&r.module==='CON-01').sort((a,b)=>a.pos[0]-b.pos[0]);
    const wear=bays.map(room=>placedSpecs(room,rooms).find(s=>s.side==='port')!.wear!);
    expect(new Set(wear).size).toBe(4);
    expect(wear).toContain(0);
    expect(wear.filter(w=>w>=4).length).toBeLessThanOrEqual(2);
    expect(bays.filter(r=>r.hydrant)).toHaveLength(1);
  });

  it.each(seeds)('fits and connects the modules for seed %i', seed => {
    const ship = assembleShip(seed, 'SSS');
    expect(Object.keys(ROOM_MODULES)).toHaveLength(16);
    for (const [id, module] of Object.entries(ROOM_MODULES)) {
      const count = ship.rooms.filter(room => room.module === id).length;
      expect(count, id).toBeGreaterThanOrEqual(module.count[0]);
      expect(count, id).toBeLessThanOrEqual(module.count[1]);
    }
    expect(ship.rooms.filter(room => room.module === 'RM-L02').map(room => room.deck)).toEqual(['B2']);
    expect(ship.rooms.filter(r => r.module === 'RM-L01').map(r => r.deck)).toEqual(['B2']);
    expect(ship.rooms.filter(r => r.module === 'CON-03' && r.pos[0] === 24).map(r => r.pos))
      .toEqual([[24,-28,0], [24,-32,0], [24,-36,0]]);
    const [landing, landingDoor] = ship.catwalk.door;
    expect(ship.rooms[ship.catwalk.room].module).toBe('RM-L02');
    expect(ship.rooms[landing].deck).toBe('B1');
    expect(ship.rooms[landing].doors[landingDoor]).toMatchObject({ state: 'open', peer: 'catwalk', pos: ship.catwalk.pos });
    for (const [deck, x, z] of [['B1', 24, 0], ['B2', -32, 0]]) {
      const room = ship.rooms.find(r => r.deck === deck && r.pos[0] === x && r.pos[2] === z);
      expect(room?.doors.some(door => door.state === 'open')).toBe(true);
    }
    expect(ship.rooms.filter(room => room.module === 'RM-L03').map(room => room.pos)).toEqual([[36, -36, 0]]);
    expect(ship.breach[2]).toBe(-7);
    for (const [i, room] of ship.rooms.entries()) {
      const [halfX, floor, halfZ] = shells[room.deck];
      expect(Math.abs(room.pos[0]) + room.size[0] / 2).toBeLessThanOrEqual(halfX);
      expect(room.pos[1]).toBe(floor);
      expect(Math.abs(room.pos[2]) + room.size[2] / 2).toBeLessThanOrEqual(halfZ);
      for (const other of ship.rooms.slice(i + 1)) {
        const overlap = [0, 2].every(axis =>
          Math.abs(room.pos[axis] - other.pos[axis]) < (room.size[axis] + other.size[axis]) / 2)
          && room.pos[1] < other.pos[1] + other.size[1] && other.pos[1] < room.pos[1] + room.size[1];
        if (overlap) throw new Error(`${room.module} at ${room.pos} overlaps ${other.module} at ${other.pos}`);
      }
      for (const [j, door] of room.doors.entries()) {
        expect(door.state).toBe(door.peer === undefined ? 'sealed' : 'open');
        if (typeof door.peer !== 'object') continue;
        const [r, d] = door.peer;
        expect(r).not.toBe(i);
        const peer = ship.rooms[r].doors[d];
        expect(peer.peer).toEqual([i, j]);
        if (peer.type !== door.type) expect([peer.type, door.type].sort()).toEqual(['A', 'B']);
        expect(peer.pos).toEqual(door.pos);
        expect(peer.normal).toEqual(door.normal.map(n => n === 0 ? 0 : -n));
      }
    }
  });

  it.each(CONTRACT_ORDER)('respects the %s contract quotas and proves all box return routes', rank => {
    for (const seed of seeds) {
      const ship = assembleShip(seed, rank);
      expect(ship.submarine).toEqual([-26, -15, -42]);
      expect(ship.chests.length).toBeGreaterThan(0);
      expect(ship.chests.length).toBeLessThanOrEqual(26);
      expect(ship.maxReturnMeters).toBeLessThanOrEqual(180);
      for (const [deck, cap] of Object.entries(caps)) {
        expect(ship.chests.filter(chest => ship.rooms[chest.room].deck === deck).length).toBeLessThanOrEqual(cap);
      }
      for (const chest of ship.chests) {
        const path = chest.returnPath;
        expect(path[0]).toEqual(chest.pos);
        expect(path.at(-1)).toEqual(ship.submarine);
        expect(path.some(point => point === ship.breach || point === ship.boarding)).toBe(true);
        const meters = path.slice(1).reduce((sum, point, i) =>
          sum + Math.hypot(...point.map((value, axis) => value - path[i][axis])), 0);
        expect(chest.returnMeters).toBeCloseTo(meters);
        expect(meters).toBeLessThanOrEqual(ship.maxReturnMeters + 1e-9);
      }
      const engineWave = ship.waves.find(wave => ship.rooms[wave.room].module === 'RM-L03');
      expect(engineWave?.count).toBeGreaterThanOrEqual(5);
      expect(engineWave?.count).toBeLessThanOrEqual(7);
      expect(engineWave?.elites).toBe(1);
      expect(ship.waves.every(wave => !['CON-03', 'CON-04'].includes(ship.rooms[wave.room].module))).toBe(true);
    }
  });
});
