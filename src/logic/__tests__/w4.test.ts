import { expect, it } from 'vitest';
import { CONTRACTS, CONTRACT_ORDER } from '../../data/config.ts';
import { SUB_DIVE } from '../../data/room-modules.ts';
import { createDive, prepareShipDive, stepDive, updateShipResidents } from '../dive.ts';
import { publicChart } from '../minimap.ts';
import { shipVariant } from '../ship-assembler.ts';
import { applyTestAccountPreset, createSession, finishDive, startDive } from '../session.ts';
import { utilityMesh } from '../../view/weapon-view.ts';

it('selects panorama for both goggles keys',()=>{
  expect(utilityMesh('inst:goggles:3')).toBe('mesh/lab/panorama');
  expect(utilityMesh('product:goggles')).toBe('mesh/lab/panorama');
});

it('settles five ship monster types once after unloading',()=>{
  const session=createSession(41);
  applyTestAccountPreset(session);
  expect(startDive(session,'SSS',undefined,true)).toBe(true);
  const ship=prepareShipDive(session.dive);
  const stats=session.company.profile.stats;
  const before=stats.defeatedMonsters;
  const kinds=['drowned','crab','eel','spider','juggernaut'];
  kinds.forEach((kind,i)=>ship.killed.set(i,kind));
  session.dive.phase='success';
  finishDive(session);
  expect(finishDive(session)).toBeNull();
  expect(stats.defeatedMonsters).toBe(before+5);
  expect(stats.history[0].defeatedMonsters).toEqual(kinds.map(kind=>({kind,count:1})));
},60000);

for (const contract of CONTRACT_ORDER) for (const seed of [7,42]) {
  it(`plans ${contract} seed ${seed} before any resident is mounted`, () => {
    const session = createSession(seed-1);
    applyTestAccountPreset(session);
    expect(startDive(session,contract,undefined,true)).toBe(true);
    const dive = session.dive;
    const { layout, graph, director, totalValue, combat, ai } = prepareShipDive(dive);
    const deck = contract === 'C' || contract === 'B';
    expect(layout.ship.rooms).toHaveLength(deck ? 31 : 77);
    expect(publicChart(session.explored,SUB_DIVE.spawn,shipVariant(contract)).decks).toHaveLength(deck ? 3 : 5);
    if (deck) {
      expect(layout.ship.rooms.every(r=>r.deck.startsWith('L'))).toBe(true);
      expect(layout.pieces.filter(p=>/ship-b[12]|^rm-l0|^b[12]-.*interior/.test(p.key))).toHaveLength(0);
      expect(dive.containers.every(c=>c.id.startsWith('L'))).toBe(true);
    }
    const rule = CONTRACTS[contract];
    expect(dive.containers.length).toBeGreaterThanOrEqual(rule.total[0]);
    expect(dive.containers.length).toBeLessThanOrEqual(rule.total[1]);
    expect(totalValue).toBeGreaterThanOrEqual(rule.minValue);
    expect(layout.pieces.filter(p=>p.key.endsWith('-empty') && p.key.startsWith('rm-s01/')))
      .toHaveLength(dive.containers.filter(c=>c.replacesLocker).length);
    expect(graph.doors.filter(p=>p.locked)).toHaveLength(dive.redDoors.length);
    expect(combat.targets).toHaveLength(0);
    expect(combat.monsters).toHaveLength(0);
    for (const m of director.records.values()) {
      expect(ai.nav.isInSafeZone(m.pos,false)).toBe(false);
      expect(['RM-S05','RM-M04']).not.toContain(ai.nav.region(m.pos)!.id);
      if (m.kind==='B') expect(['anchorLocker','n1']).not.toContain(m.roomId);
      if (deck) expect(m.deck.startsWith('L')).toBe(true);
    }
    expect(director.anomalies).toEqual([]);
  }, 60000);
}

it('shares red doors, combat records and extraction with the running arena', () => {
  const dive = createDive(42,{contract:'SSS',formal:true,loadout:['fixed:crowbar']});
  const ship = prepareShipDive(dive);
  const { director, combat, ai } = ship;
  expect(dive.redDoors).toHaveLength(2);
  const door = dive.redDoors[0], target = {type:'red-door' as const,id:door.id};
  const bar = dive.slotInstances!['fixed:crowbar'];
  bar.uses = 0;
  stepDive(dive,.2,door.pos,target,false,true);
  expect(dive.redDoorPrompt).toBe('似乎需要使用撬棍才能打开');
  bar.uses = 3;
  for (let i=0;i<25;i++) stepDive(dive,.2,door.pos,target,false,true);
  expect(bar.uses).toBe(2);
  expect(ship.graph.doors.find(p=>p.rooms.includes(door.id))!.locked).toBe(false);
  expect(door.locked).toBe(false);
  const near = SUB_DIVE.spawn;
  updateShipResidents(ship,near);
  expect(combat.targets).toHaveLength(2);
  const [id,t] = [...ship.active][0];
  t.hp -= 5;
  stepDive(dive,.016,near,null,false,false);
  const hp = t.hp;
  updateShipResidents(ship,[100,0,0]);
  expect(combat.targets).toHaveLength(0);
  expect(director.pendingRespawns).toBe(0);
  updateShipResidents(ship,near);
  expect(ship.active.get(id)!.hp).toBe(hp);
  for(let i=0;i<40;i++) updateShipResidents(ship,near);
  for(const unit of combat.targets) unit.hp=0;
  stepDive(dive,.016,near,null,false,false);
  expect(ship.killed.has(id)).toBe(true);
  expect(director.pendingRespawns).toBeGreaterThan(1);
  updateShipResidents(ship,near);
  expect(combat.targets).toContain(t);
  t.monster!.deathTime=3.17;
  stepDive(dive,.016,near,null,false,false);
  updateShipResidents(ship,near);
  expect(ship.active.has(id)).toBe(true);
  stepDive(dive,.016,near,null,false,false);
  updateShipResidents(ship,near);
  expect(combat.targets).not.toContain(t);
  expect(ship.active.has(id)).toBe(false);
  updateShipResidents(ship,[100,0,0]);
  director.stepRespawns(91,[[100,0,0]]);
  expect(director.summary().respawns).toBeGreaterThan(1);
  updateShipResidents(ship,near);
  for(const b of ai.brains.values()) b.phase='chase';
  stepDive(dive,.016,SUB_DIVE.extraction,{type:'boat',id:'boat'},false,true);
  expect(dive.phase).toBe('success');
  expect(combat.arena.extracted).toBe(true);
  expect([...ai.brains.values()].every(b=>b.phase==='patrol')).toBe(true);
},60000);
