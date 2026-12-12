import { describe, expect, it } from 'vitest';
import { CONTRACT_ORDER } from '../../data/config.ts';
import { makePart, placedSpecs } from '../../data/freighter-parts.ts';
import { ROOM_MODULES } from '../../data/room-modules.ts';
import { shipLayout } from '../freighter-layout.ts';
import { assembleShip } from '../ship-assembler.ts';

const seeds = [101, 208, ...Array.from({ length: 22 }, (_, i) => i)];
const shells = { 'L+2': [14,46,-20,11], 'L+1': [16,50,-24,8], L0: [-58,58,-28,11], B1: [-52,52,-32,9], B2: [-44,44,-36,7] };
const caps = { L0: 7, B1: 10, B2: 9 };

describe('assembleShip', () => {
  it('places the seventeen VRazN footprints and exact wall apertures on B2', () => {
    const { rooms } = assembleShip(42, 'A');
    const sites = rooms.filter(r => r.deck === 'B2').map(r => [
      r.junction ?? r.module, [r.pos[0]-r.size[0]/2,r.pos[0]+r.size[0]/2,r.pos[2]-r.size[2]/2,r.pos[2]+r.size[2]/2],
      r.doors.map(d => [d.pos[0], d.pos[2]]).sort((a,b) => a[0]-b[0] || a[1]-b[1]),
    ]);
    const expected = [
      ['CON-04', [-42,-38,-2,2], [[-38,0]]],
      ['foreCorridor', [-38,-30,-1.5,1.5], [[-38,0],[-35,1.5],[-32,-1.5],[-30,0]]],
      ['RM-S05', [-34,-30,-5.5,-1.5], [[-32,-1.5]]],
      ['RM-S02', [-38,-32,1.5,5.5], [[-35,1.5]]],
      ['RM-L01', [-30,-14,-7,5], [[-30,0],[-14,-5],[-14,3]]],
      ['RM-L02', [-14,2,-7,5], [[-14,-5],[-14,3],[2,-1]]],
      ['westCorridor', [2,20,-3,1], [[2,-1],[5,-3],[6,1],[11,-3],[12,1],[17,-3],[17,1],[20,0]]],
      ['n1', [2,8,-7,-3], [[5,-3]]], ['n2', [8,14,-7,-3], [[11,-3]]], ['n3', [14,20,-7,-3], [[17,-3]]],
      ['RM-M03', [2,10,1,7], [[6,1]]], ['RM-S04', [10,14,1,7], [[12,1]]],
      ['southTurn', [14,20,1,6], [[17,1],[20,4.5]]],
      ['CON-03', [20,28,-3,3], [[20,0],[24,-3]]],
      ['portGallery', [20,28,-6,-3], [[24,-3],[28,-4.5]]],
      ['starboardGallery', [20,28,3,6], [[20,4.5],[28,4.5]]],
      ['RM-L03', [28,44,-6,6], [[28,-4.5],[28,4.5]]],
    ];
    expect(sites).toHaveLength(expected.length);
    for (const site of expected) expect(sites).toContainEqual(site);
    for (const r of rooms.filter(r => r.deck === 'B2')) expect(r.size[1]).toBe(r.module.startsWith('RM-L') ? 8 : 4);
    const doors = rooms.filter(r => r.deck === 'B2').flatMap(r => r.doors);
    for (const [x,z,type] of [[-30,0,'A'],[2,-1,'A'],[28,-4.5,'A'],[28,4.5,'A'],[-14,-5,'B'],[-14,3,'B']] as const) {
      expect(doors.filter(d => d.pos[0] === x && d.pos[2] === z).map(d => d.type)).toEqual([type,type]);
    }
  });

  it('keeps V6 east-only, V4 stacked, V5 unoccupied and N1–N3 permanently sealed', () => {
    const { shafts, rooms, chests, waves } = assembleShip(4, 'A');
    expect(Object.keys(shafts).sort()).toEqual(['V4','V5','V6']);
    expect(rooms.filter(r => r.module === 'CON-03').map(r => r.pos[1]).sort((a,b)=>a-b)).toEqual([-36,-32,-28,-24,-20]);
    expect(rooms.filter(r => r.module === 'CON-04').map(r => r.pos[1]).sort((a,b)=>a-b)).toEqual([-36,-32,-28]);
    for (const r of rooms.filter(r => r.module === 'CON-04')) {
      expect(r.doors).toHaveLength(1);
      expect(r.doors[0]).toMatchObject({ pos: [-38,r.pos[1]+0.125,0], width: 1.8, passage: 'clear', state: 'open' });
    }
    const cabins = rooms.filter(r => ['n1','n2','n3'].includes(r.junction ?? ''));
    expect(cabins).toHaveLength(3);
    for (const r of cabins) {
      const door = r.doors[0];
      expect(door).toMatchObject({state:'open',type:'A',normal:[0,0,1]});
      expect(Array.isArray(door.peer) && rooms[door.peer[0]].junction).toBe('westCorridor');
      expect([...chests,...waves].some(item => item.room === rooms.indexOf(r))).toBe(false);
    }
    const turn = rooms.find(r => r.junction === 'southTurn')!;
    expect(turn.doors.map(d => [d.width,d.passage,d.state])).toEqual([[6,'clear','open'],[3,'clear','open']]);
  });

  it('connects all five B1 dorms and follows the upper cargo and engine walkways through the drawn openings', () => {
    const { rooms } = assembleShip(42, 'A');
    const b1 = rooms.filter(r => r.deck === 'B1');
    const dorms = b1.filter(r => r.module === 'RM-S01');
    expect(dorms.map(r => [r.pos[0],r.pos[2],r.doors[0].pos[2]])).toEqual([
      [5,-3.5,-1.5],[11,-3.5,-1.5],[17,-3.5,-1.5],[11,3.5,1.5],[17,3.5,1.5],
    ]);
    const room = (name:string) => b1.find(r => (r.junction ?? r.module) === name)!;
    const path = (from:string, to:string, x:number, z:number) => {
      const door = room(from).doors.find(d => d.pos[0]===x && d.pos[2]===z);
      expect(door).toMatchObject({state:'open',peer:[rooms.indexOf(room(to)),expect.any(Number)]});
    };
    path('anchorLocker','anchorBypass',-45,-3.5);
    path('anchorBypass','anchorTurn',-36.5,-3.5);
    path('anchorTurn','b1ForeCorridor',-36.5,-1.5);
    path('paintLocker','b1ForeCorridor',-33.5,1.5);
    path('CON-04','b1ForeCorridor',-38,0);
    path('b1ForeCorridor','cargoLanding',-30,0);
    path('cargoLanding','cargoCatwalkWest',-29,3);
    path('cargoCatwalkWest','cargoCatwalkEast',-14,4);
    path('damageControl','cargoCatwalkWest',-24,5);
    path('tallyOffice','cargoCatwalkEast',-6,5);
    path('cargoCatwalkEast','cargoTurn',2,4);
    path('washroom','cargoTurn',5,5);
    path('cargoTurn','b1CentralCorridor',5,1.5);
    path('b1CentralCorridor','CON-03',20,0);
    path('CON-03','b1StairLobby',24,-3);
    path('crewLounge','b1StairLobby',24,-6);
    path('b1StairLobby','engineCatwalk',28,-4.5);
    path('engineCatwalk','engineTurn',44,-4.5);
    path('engineTurn','engineControl',47,-3);
    expect(b1.flatMap(r=>r.doors).every(d=>d.state==='open' && Array.isArray(d.peer))).toBe(true);
  });
  it('joins the OEcxM tailhouse through both kitchen doors and the open northern lounge', () => {
    const { rooms } = assembleShip(42, 'A');
    const deck = rooms.filter(r => r.deck === 'L0');
    const bySite = (site: string) => deck.find(r => (r.junction ?? r.module) === site)!;
    const target = (site: string, x: number, z: number) => {
      const door = bySite(site).doors.find(d => d.pos[0] === x && d.pos[2] === z)!;
      expect(door.state).toBe('open');
      if (!Array.isArray(door.peer)) return door.peer;
      const peer = rooms[door.peer[0]];
      return peer.junction ?? peer.module;
    };
    expect(bySite('RM-M01')).toMatchObject({pos:[44,-28,4],size:[12,4,8]});
    expect(bySite('RM-M02')).toMatchObject({pos:[31,-28,-1],size:[6,4,8],turns:3});
    expect(bySite('RM-M02').doors).toHaveLength(1);
    expect(bySite('CON-03').doors).toHaveLength(1);
    expect(bySite('CON-04').doors).toHaveLength(1);
    expect(bySite('l0V5').doors).toHaveLength(0);
    expect(target('CON-04',-38,0)).toBe('deck');
    expect(target('l0Pump',-39,-6)).toBe('deck');
    expect(target('l0Entrance',16,0)).toBe('deck');
    expect(target('l0Entrance',20,0)).toBe('CON-03');
    expect(bySite('l0NorthHall').doors.some(d=>d.pos[0]===24 && d.pos[2]===-3)).toBe(false);
    expect(target('l0Entrance',18,-3)).toBe('l0NorthHall');
    expect(target('l0NorthHall',28,-6.5)).toBe('l0ColdBypass');
    expect(target('l0ColdBypass',34,-6.5)).toBe('l0NorthMerge');
    expect(target('l0NorthMerge',38,-5)).toBe('l0Lounge');
    expect(target('l0Lounge',44,0)).toBe('RM-M01');
    expect(target('l0Entrance',18,3)).toBe('l0SouthLink');
    expect(target('l0Kitchen',20,5.5)).toBe('l0SouthLink');
    expect(target('l0Kitchen',34,5.5)).toBe('l0Service');
    expect(target('l0Kitchen',31,3)).toBe('RM-M02');
    expect(target('l0Service',38,4)).toBe('RM-M01');
    expect(deck.flatMap(r=>r.doors).every(d=>d.state==='open')).toBe(true);
  });

  it('joins both upper decks at their drawn doors and keeps the bridge corridor open', () => {
    const { ship: { rooms }, pieces } = shipLayout(4);
    for (const deck of ['L+1','L+2'] as const) {
      const upper = rooms.filter(room => room.deck === deck);
      const exits = upper.flatMap(room => room.doors.filter(d => d.peer === 'deck')
        .map(d => [d.pos[0], d.pos[2], d.width ?? 1.6]));
      const expected = deck === 'L+1' ? [[31,-6,2],[41,6,2],[48,-3,1.6]]
        : [[17,-6,2],[17,6,2],[34,-4,1.6]];
      expect(exits.sort((a,b)=>a[0]-b[0] || a[1]-b[1])).toEqual(expected);
      expect(upper.flatMap(room => room.doors).every(d => d.state === 'open' &&
        (Array.isArray(d.peer) || d.peer === 'deck'))).toBe(true);
      expect(upper.every(room => room.size[1] === 4)).toBe(true);
    }
    const officerStair = rooms.find(r => r.deck==='L+1' && r.module==='CON-03')!;
    expect(officerStair.doors.map(d=>Array.isArray(d.peer)&&rooms[d.peer[0]].junction)).toEqual(['l1Foyer']);
    expect(pieces.some(p=>p.key.startsWith('con-03/bow-')&&p.pos[1]===-24)).toBe(false);
    expect(pieces.some(p=>p.pos[0]===20&&p.pos[2]===0&&p.pos[1]>=-24&&p.pos[1]<-23.75&&
      (/frame|doorway|sill/.test(p.key)||p.opened!==undefined))).toBe(false);
    expect(rooms.find(r=>r.junction==='l1NorthStair')!.doors.some(d=>d.pos[0]===24 && d.pos[2]===-3)).toBe(false);
    const fixed = rooms.filter(r => r.deck.startsWith('L+') && r.module.startsWith('RM'));
    expect(fixed.map(r => [r.module,r.pos,r.size,r.turns,r.doors.map(d=>[d.pos[0],d.pos[2]])])).toEqual([
      ['RM-S01',[31,-24,0],[6,4,4],1,[[31,-2]]],
      ['RM-S01',[46,-24,3],[4,4,6],0,[[44,3]]],
      ['RM-S03',[44,-24,-3],[8,4,6],0,[[40,-3],[48,-3]]],
      ['RM-M04',[31,-20,2],[6,4,8],1,[[31,-2]]],
    ]);
    const bridge = rooms.find(room => room.junction === 'l2Bridge')!;
    expect(bridge.doors.find(d=>d.pos[0]===20 && d.pos[2]===-4.5)).toMatchObject({width:3,passage:'clear'});
    const stairs = rooms.find(room => room.deck==='L+2' && room.module==='CON-03')!;
    expect(stairs.doors.map(d=>[d.pos[0],d.pos[2]])).toEqual([[24,-3]]);
  });

  it('leaves at least 1.38 m between the V4 turn posts and east guardrail', () => {
    const { rooms } = assembleShip(4, 'A');
    const room = rooms.find(r => r.deck === 'B1' && r.module === 'CON-03')!;
    const spec = placedSpecs(room, rooms).find(s => s.side === 'interior')!;
    const { solids } = makePart(spec);
    const widths = [0.7375, 0.9625].map(z => {
      const atRail = solids.filter(b =>
        b.min[1] < 2.045 && b.max[1] > 2.045 && b.min[2] < z && b.max[2] > z);
      const west = atRail.filter(b => b.max[0] < 2.75).sort((a, b) => b.max[0] - a.max[0])[0];
      const east = atRail.filter(b => b.min[0] > 2.75).sort((a, b) => a.min[0] - b.min[0])[0];
      return east.min[0] - west.max[0];
    });
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(1.38);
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

  it.each([4,7,42])('fits and connects the modules for seed %i', seed => {
    const ship = assembleShip(seed, 'SSS');
    expect(Object.keys(ROOM_MODULES)).toHaveLength(16);
    expect(ship.rooms.filter(room => room.module === 'RM-L02').map(room => room.deck)).toEqual(['B2']);
    expect(ship.rooms.filter(r => r.module === 'RM-L01').map(r => r.deck)).toEqual(['B2']);
    const [landing, landingDoor] = ship.catwalk!.door;
    expect(ship.rooms[ship.catwalk!.room].module).toBe('RM-L02');
    expect(ship.rooms[landing].deck).toBe('B1');
    expect(ship.rooms[landing].doors[landingDoor]).toMatchObject({
      state:'open', peer:[ship.rooms.findIndex(r=>r.junction==='tallyOffice'),0], pos:ship.catwalk!.pos,
    });
    for (const [deck, x, z] of [['B1', 24, 0], ['B2', -40, 0]]) {
      const room = ship.rooms.find(r => r.deck === deck && r.pos[0] === x && r.pos[2] === z);
      expect(room?.doors.some(door => door.state === 'open')).toBe(true);
    }
    expect(ship.rooms.filter(room => room.module === 'RM-L03').map(room => room.pos)).toEqual([[36, -36, 0]]);
    expect(ship.breach![2]).toBe(-7);
    const platformOccupancy:string[] = [];
    for (const [i, room] of ship.rooms.entries()) {
      const [minX,maxX,floor,halfZ] = shells[room.deck];
      expect(room.pos[0]-room.size[0]/2).toBeGreaterThanOrEqual(minX);
      expect(room.pos[0]+room.size[0]/2).toBeLessThanOrEqual(maxX);
      expect(room.pos[1]).toBe(floor);
      expect(Math.abs(room.pos[2]) + room.size[2] / 2).toBeLessThanOrEqual(halfZ);
      for (const other of ship.rooms.slice(i + 1)) {
        const overlap = [0, 2].every(axis =>
          Math.abs(room.pos[axis] - other.pos[axis]) < (room.size[axis] + other.size[axis]) / 2)
          && room.pos[1] < other.pos[1] + other.size[1] && other.pos[1] < room.pos[1] + room.size[1];
        if (overlap) platformOccupancy.push([room.junction ?? room.module,other.junction ?? other.module].sort().join('/'));
      }
      for (const [j, door] of room.doors.entries()) {
        expect(door.state).toBe(door.peer === undefined || door.passage === 'blocked' ? 'sealed' : 'open');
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
    expect(platformOccupancy.sort()).toEqual([
      'RM-L01/cargoCatwalkWest','RM-L01/cargoLanding','RM-L02/cargoCatwalkEast','RM-L03/engineCatwalk',
    ]);
  });

  it.each(CONTRACT_ORDER)('respects the %s contract quotas and proves all box return routes', rank => {
    for (const seed of seeds) {
      const ship = assembleShip(seed, rank);
      expect(ship.submarine).toEqual([-27.2, -27.85, -21]);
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
      if (rank === 'C' || rank === 'B') {
        expect(new Set(ship.rooms.map(r => r.deck))).toEqual(new Set(['L0','L+1','L+2']));
        expect(ship.breach).toBeNull();
        expect(ship.catwalk).toBeNull();
        expect(engineWave).toBeUndefined();
        continue;
      }
      expect(engineWave?.count).toBeGreaterThanOrEqual(5);
      expect(engineWave?.count).toBeLessThanOrEqual(7);
      expect(engineWave?.elites).toBe(1);
      expect(ship.waves.every(wave => !['CON-03', 'CON-04'].includes(ship.rooms[wave.room].module))).toBe(true);
    }
  });
});

it('seals the deck wells, east entrance and the entire former port breach', () => {
  const {pieces,ship}=shipLayout(4,'deck');
  expect(ship.rooms.some(r=>r.deck.startsWith('B')||r.module==='CON-04')).toBe(false);
  expect(ship.rooms.filter(r=>r.module==='CON-03').map(r=>r.deck)).toEqual(['L0','L+1','L+2']);
  const seal=(key:string)=>pieces.find(p=>p.key===key)!;
  for(const [key,x,z] of [['l0-v4-seal',24,0],['l0-v5-seal',36,0],['l0-v6-sealed',-40,-1]] as const){
    const p=seal(key);
    expect(p.parts().solids.some(({min,max})=>min[1]<0 && max[1]+p.pos[1]===-28 &&
      min[0]+p.pos[0]<=x && max[0]+p.pos[0]>=x && min[2]+p.pos[2]<=z && max[2]+p.pos[2]>=z)).toBe(true);
  }
  expect(seal('l0-v6-sealed').parts().solids.some(({min,max})=>max[0]===2 && min[2]<0 && max[2]>0 && min[1]<1 && max[1]>2)).toBe(true);
  const port=pieces.filter(p=>p.key.startsWith('b2-')&&p.key.endsWith('-port'));
  expect(port.some(p=>p.key.startsWith('b2-intact-'))).toBe(true);
  for(let x=-10.75;x<=-1.25;x+=.125)for(let y=-36;y< -32;y+=.125){
    expect(port.some(p=>p.parts().solids.some(({min,max})=>min[0]+p.pos[0]<=x && x<=max[0]+p.pos[0] &&
      min[1]+p.pos[1]<=y && y<=max[1]+p.pos[1] && max[2]<0))).toBe(true);
  }
});
