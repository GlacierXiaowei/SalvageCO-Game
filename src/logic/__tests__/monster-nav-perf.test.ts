import { expect, it } from 'vitest';
import { buildFreighterNavGraph } from '../../data/freighter-nav-graph.ts';
import { MONSTER_STATS } from '../../data/arena-gallery.ts';
import { FIRST_SPAWN_QUOTAS, MONSTER_RESPAWN_RULES, SPAWN_KINDS } from '../../data/monster-spawns.ts';
import type { Point } from '../../data/ship.ts';
import { brainAt, ShipAI, type Actor, type Brain } from '../monster-ai.ts';
import { createRng } from '../loot.ts';

it('runs a full SSS wave through doors, cross-room pursuit and the leash for 300 frames', () => {
  const start = performance.now();
  const graph = buildFreighterNavGraph(42, 'full');
  const ai = new ShipAI(graph, createRng(42)), nav = ai.nav;
  for (const k of SPAWN_KINDS) nav.nodes(MONSTER_RESPAWN_RULES[k].model);
  const built = performance.now();
  // Concurrent encounters on both sides of real doorways. All bodies stay active,
  // even when a player would normally unload distant decks.
  const units: { b: Brain; a: Actor; target: Point; others: Point[] }[] = [];
  const doors = graph.doors.filter(d => d.hinged && !d.locked &&
    !graph.regions.some(r => r.shaft && d.rooms.includes(r.id)));
  for (const k of SPAWN_KINDS) {
    const kind = MONSTER_RESPAWN_RULES[k].model;
    for (let i = 0; i < FIRST_SPAWN_QUOTAS.SSS[k]; i++) {
      const ordinal = units.length;
      const side = i % 2, sign = side ? 1 : -1;
      const eligible = doors.filter(d => nav.inRoom(kind, graph.regions.find(r => r.id === d.rooms[side])!)
        .some(n => n.face < 0 && !n.door && nav.isReachableNode(kind,n)));
      const d = eligible[ordinal % eligible.length];
      const pos = (distance: number): Point => [d.pos[0]+sign*d.normal[0]*distance,d.pos[1]+1.3,d.pos[2]+sign*d.normal[2]*distance];
      const node = nav.nearest(kind, pos(i % 3 ? 2.5 : .65),
        n => n.r.id === d.rooms[side] && n.face < 0 && !n.door && nav.isReachableNode(kind,n));
      if (!node) throw Error(kind + ':' + d.rooms[side]);
      const b = brainAt(kind, node, ordinal);
      b.phase = 'chase';
      b.memory = 1.35;
      const target = pos(-2);
      const a = {pos:node.p, yaw:0, face:node.face};
      units.push({ b, a, target, others: [] });
      ai.brains.set(String(ordinal), b);
    }
  }
  const edge = units[0];
  edge.a.pos = nav.nearest('drowned',[17.5,-34.5,-1], n => n.r.id==='westCorridor')!.p;
  edge.b.patrolAnchor = nav.nearest('drowned',[0,-34.5,-1], n => n.r.id==='RM-L02')!.p;
  edge.target = [19.8,-34.5,-1];
  for (const {b} of units) nav.prepareAnchor(b.kind,b.patrolAnchor);
  const ready = performance.now();
  let calls = 0, maxCalls = 0, total = 0, peak = 0, worst = 0;
  const path = nav.path.bind(nav);
  nav.path = (...args) => { calls++; return path(...args); };
  for (let frame = -5; frame < 300; frame++) {
    const t = performance.now();
    const before = calls;
    ai.updateDoors(1/60);
    for (const u of units) {
      const { b,a,target,others } = u;
      let count = 0;
      for (const other of units) if (other !== u) others[count++] = other.a.pos;
      const player: Point = [target[0]+.45*Math.sin(frame/18),target[1],target[2]+.4*Math.cos(frame/18)];
      ai.tick(b,a,player,1/60,true,MONSTER_STATS[b.kind].speed,false,others,false,player);
    }
    const elapsed = performance.now()-t;
    maxCalls = Math.max(maxCalls,calls-before);
    if (frame < 0) continue;
    total += elapsed;
    if (elapsed > peak) { peak = elapsed; worst = frame; }
  }
  process.stdout.write('monster-nav ' + JSON.stringify({ bodies:units.length, boxes:graph.solids.length,
    buildMs:built-start, setupMs:ready-built, calls, maxCalls, meanMs:total/300, peakMs:peak, worst }) + '\n');
  expect(calls).toBeGreaterThan(units.length);
  expect(maxCalls).toBeLessThanOrEqual(2);
  expect(total/300).toBeLessThan(2.5);
  expect(peak).toBeLessThan(8);
}, 60000);
