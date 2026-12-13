import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDiveHud } from '../../../assets/ui/dive-hud.ts';
import { diveExitCue, projectWaypoint } from '../../../assets/ui/dive-minimap.ts';
import { createGuideView, type State } from '../../../assets/ui/guide-view.ts';
import { STAGE } from '../../../assets/ui/tokens.ts';
import { TUNING } from '../../data/config.ts';
import { ARSENAL } from '../../data/combat-arsenal.ts';
import { SUB_DIVE } from '../../data/room-modules.ts';
import { SHIP, type Point, type Solid } from '../../data/ship.ts';
import {
  TUTORIAL_ARENA_BOUNDS, TUTORIAL_ARENA_FLOOR, TUTORIAL_BOUNDS, TUTORIAL_CHEST,
  TUTORIAL_DUMMIES, TUTORIAL_GATES, TUTORIAL_HATCH_PLUG, TUTORIAL_SHIP_CHUNKS,
  TUTORIAL_SAFE_ROOM, TUTORIAL_SAFE_ROOM_WAYPOINT, TUTORIAL_SUB, TUTORIAL_WAVES, TUTORIAL_WAYPOINTS, tutorialShipSolids,
} from '../../data/tutorial-ship.ts';
import { createDive, stepDive, stepDiveAfterFailure } from '../dive.ts';
import { moveTarget } from '../combat-sandbox.ts';
import { MINE_KEY, REPAIR_KIT_KEY } from '../consumable-slots.ts';
import { stepMonsterArena } from '../monster-arena.ts';
import { swimDelta } from '../movement.ts';
import { extractionDistance, segmentBlocked } from '../navigation.ts';
import { publicDive, publicSession } from '../projection.ts';
import { toSave } from '../save.ts';
import { createSession } from '../session.ts';
import {
  activeTutorialWaypoint, checkWaypointArrival, createTutorialArena, createTutorialEncounter,
  createTutorialSceneState, openTutorialGate, stepTutorialEncounter, stepTutorialScene,
  tutorialActiveSolids, toggleTutorialDoor, stepTutorialDoor,
} from '../tutorial-scene.ts';

import { tutorialDoorPose } from '../../data/tutorial-ship.ts';

afterEach(() => vi.unstubAllGlobals());

const insideSolid = (p: readonly [number, number, number], solids: readonly Solid[]) =>
  solids.some(s => [0, 1, 2].every(i => Math.abs(p[i] - s.pos[i]) <= s.size[i] / 2 + 1e-6));

describe('tutorial ship data (single top-deck layout)', () => {
  it('loads only the 10 top chunks (00-top .. 09-top) without low/mid chunks or deck props', () => {
    expect(TUTORIAL_SHIP_CHUNKS).toHaveLength(10);
    expect(TUTORIAL_SHIP_CHUNKS.map(c => c.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `${String(i).padStart(2, '0')}-top`),
    );
    expect(TUTORIAL_SHIP_CHUNKS.every(c => c.band === 'top')).toBe(true);

    const solids = tutorialShipSolids();
    expect(solids.some(s => s.id.startsWith('prop-'))).toBe(false);
    expect(solids.some(s => s.id.startsWith('bulkhead-'))).toBe(false);
    expect(solids.some(s => s.id.startsWith('room-'))).toBe(false);
  });

  it('seals the main deck hatch 100% solid and seals perimeter air walls + hollow under-hull', () => {
    expect(TUTORIAL_HATCH_PLUG.pos).toEqual([0, -25.125, 0]);
    expect(TUTORIAL_HATCH_PLUG.size).toEqual([4.0, 0.25, 3.0]);

    const solids = tutorialShipSolids();
    // 主舱口地板正中完全实心，不可向下穿透
    expect(segmentBlocked([0, -24.5, 0], [0, -25.6, 0], solids, TUNING.playerRadius)).toBe(true);
    expect(insideSolid([0, -25.1, 0], solids)).toBe(true);
    // 船底下方 y <= -25.25 实心封堵
    expect(insideSolid([-20, -25.5, 0], solids)).toBe(true);
    expect(insideSolid([20, -25.5, 3], solids)).toBe(true);

    // 活动总包络 x∈[-56,+42], z∈[-11,+11], y∈[-25.0,-18.5] 六面全封闭
    const r = TUNING.playerRadius;
    expect(segmentBlocked([-55, -23.6, 0], [-57, -23.6, 0], solids, r)).toBe(true);
    expect(segmentBlocked([41, -23.6, 0], [43, -23.6, 0], solids, r)).toBe(true);
    expect(segmentBlocked([0, -23.6, -10], [0, -23.6, -12], solids, r)).toBe(true);
    expect(segmentBlocked([0, -23.6, 10], [0, -23.6, 12], solids, r)).toBe(true);
    expect(segmentBlocked([0, -19.5, 0], [0, -18.0, 0], solids, r)).toBe(true);
    expect(segmentBlocked([-48, -24.0, 0], [-48, -25.5, 0], solids, r)).toBe(true);
  });

  it('orients spawnYaw so forward swimming advances toward +X stern from the bow', () => {
    const [dx, dy, dz] = swimDelta(TUTORIAL_SUB.spawnYaw, 0, { forward: 1, right: 0, up: 0, sprint: false }, 0, 1);
    expect(dx).toBeGreaterThan(1.5);
    expect(dy).toBe(0);
    expect(Math.abs(dz)).toBeLessThan(1e-9);
    expect(TUTORIAL_SUB.mooring).toEqual([-48.0, -24.0, 0.0]);
    expect(TUTORIAL_SUB.extraction).toEqual([-48.0, -22.25, 0.0]);
    expect(TUTORIAL_SUB.spawn).toEqual([-36.0, -23.6, 0.0]);
  });

  it('places 3 gates, 5 shieldless dummies, 3 monster waves, and 1 bronze chest clear of the bridge', () => {
    expect(TUTORIAL_GATES.map(g => [g.id, g.x])).toEqual([['W1', -18.0], ['W2', 6.0], ['W3', 26.0]]);
    for (const g of TUTORIAL_GATES) {
      expect(g.min[1]).toBe(-25.0);
      expect(g.max[1]).toBe(-18.5);
      expect(g.min[2]).toBe(-7.5);
      expect(g.max[2]).toBe(7.5);
    }

    expect(TUTORIAL_DUMMIES).toHaveLength(5);
    expect(TUTORIAL_DUMMIES.every(d => !d.shield && !d.movable)).toBe(true);
    expect(TUTORIAL_DUMMIES.map(d => d.pos)).toEqual([
      [-10.0, -24.10, 0.0],
      [-8.9, -24.10, 0.0],
      [-7.8, -24.10, 0.0],
      [-2.0, -24.10, -3.2],
      [-2.0, -24.10, 3.2],
    ]);

    expect(TUTORIAL_WAVES).toHaveLength(3);
    expect(TUTORIAL_WAVES[0]).toEqual([{ kind: 'drowned', pos: [16.0, -24.115, 0.0] }]);
    expect(TUTORIAL_WAVES[1]).toEqual([
      { kind: 'drowned', pos: [17.0, -24.115, -1.0] },
      { kind: 'drowned', pos: [17.0, -24.115, 1.0] },
    ]);
    expect(TUTORIAL_WAVES[2]).toEqual([{ kind: 'crab', pos: [18.0, -24.376, 0.0] }]);

    expect(TUTORIAL_CHEST).toMatchObject({ id: 'tutorial-chest-1', kind: 'bronze', pos: [28.5, -25.0, 4.0] });
    expect(TUTORIAL_CHEST.pos[0]).toBeLessThan(SHIP.bridge.x0);
    expect(insideSolid([28.5, -24.7, 4.0], tutorialShipSolids())).toBe(false);
  });
});

describe('tutorial scene logic: waypoints, 3-wave encounter, and gates', () => {
  it('detects waypoint arrival with AABB bounds', () => {
    const wp = TUTORIAL_WAYPOINTS[0];
    expect(checkWaypointArrival(wp.pos, wp)).toBe(true);
    expect(checkWaypointArrival([wp.pos[0] + wp.halfSize[0], wp.pos[1], wp.pos[2]], wp)).toBe(true);
    expect(checkWaypointArrival([wp.pos[0] + wp.halfSize[0] + 0.01, wp.pos[1], wp.pos[2]], wp)).toBe(false);
    expect(checkWaypointArrival([wp.pos[0], wp.pos[1] - wp.halfSize[1] - 0.01, wp.pos[2]], wp)).toBe(false);
  });

  it('spawns 3 waves with 1.0s inter-wave delay and preserves dummies', () => {
    const arena = createTutorialArena();
    const enc = createTutorialEncounter();
    const dummiesBefore = arena.targets.filter(t => !t.monster);
    expect(dummiesBefore).toHaveLength(5);

    const step1 = stepTutorialEncounter(enc, arena, 1 / 60);
    expect(step1.spawnedWave).toBe(1);
    expect(enc.wave).toBe(1);
    expect(arena.targets.filter(t => t.monster && t.hp > 0)).toHaveLength(1);
    expect(arena.targets.find(t => t.monster)!.monster).toMatchObject({ kind: 'drowned', alert: true, phase: 'chase' });

    // 击杀第 1 波：进入 1.0s 等待，0.9s 内不刷第 2 波，满 1.0s 自动刷第 2 波
    for (const t of arena.targets) if (t.monster) t.hp = 0;
    expect(stepTutorialEncounter(enc, arena, 1 / 60).spawnedWave).toBeNull();
    expect(enc.phase).toBe('waiting');
    expect(stepTutorialEncounter(enc, arena, 0.9).spawnedWave).toBeNull();
    expect(stepTutorialEncounter(enc, arena, 0.1).spawnedWave).toBe(2);
    expect(enc.wave).toBe(2);
    expect(arena.targets.filter(t => t.monster && t.hp > 0).map(t => t.monster!.kind)).toEqual(['drowned', 'drowned']);

    // 击杀第 2 波：1.0s 后刷第 3 波（寄居蟹带护盾）
    for (const t of arena.targets) if (t.monster) t.hp = 0;
    stepTutorialEncounter(enc, arena, 1 / 60);
    expect(enc.phase).toBe('waiting');
    expect(stepTutorialEncounter(enc, arena, 1.0).spawnedWave).toBe(3);
    expect(enc.wave).toBe(3);
    const wave3Alive = arena.targets.filter(t => t.monster && t.hp > 0);
    expect(wave3Alive).toHaveLength(1);
    expect(wave3Alive[0].monster!.kind).toBe('crab');
    expect(wave3Alive[0].shield).toBe(true);

    // 击杀第 3 波：标记全清，木桩靶仍在
    wave3Alive[0].hp = 0;
    const clearRes = stepTutorialEncounter(enc, arena, 1 / 60);
    expect(clearRes.justCleared).toBe(true);
    expect(enc.cleared).toBe(true);
    expect(enc.phase).toBe('cleared');
    expect(arena.targets.filter(t => !t.monster)).toHaveLength(5);
  });

  it('uses the arena dash against live targets and disengages survivors at zero durability', () => {
    const scene = createTutorialSceneState();
    const arena = createTutorialArena(scene);
    const dive = createDive(1, {
      tutorialMode: true,
      combat: Object.assign(arena, { monsters: [], hits: 0, shotCount: 0, swing: 0 }),
    });
    arena.position = [12, -24.115, 0];
    stepTutorialScene(scene, arena.position, arena, 0, { startEncounter: true });
    const monster = arena.targets.find(t => t.monster)!;
    const start = [...monster.pos];
    const yaw = Math.PI / 2;
    for (let i = 0; i < 24; i++) {
      stepDive(dive, 1 / 60, arena.position, null, false, false, { yaw, dash: i === 0 });
    }
    expect(arena.position[0]).toBeGreaterThan(start[0]);
    expect(monster.hp).toBeLessThan(monster.maxHp);

    monster.hp = monster.maxHp;
    dive.durability = 0;
    stepDive(dive, 1 / 60, arena.position, null, false, false, { yaw });
    expect(dive.phase).toBe('failure');
    expect(monster.monster).toMatchObject({ alert: false, phase: 'flee' });
    const beforeRetreat = monster.pos[0];
    stepDiveAfterFailure(dive, arena.position, 0.25);
    expect(arena.targets).toContain(monster);
    expect(monster.pos[0]).toBeLessThan(beforeRetreat);
  });

  it('manages gate blocking, waypoint progression, and auto-opens W3 on wave 3 clear', () => {
    const state = createTutorialSceneState();
    const arena = createTutorialArena(state);

    // W1 初始关闭，阻挡穿越 x = -18
    expect(segmentBlocked([-20, -23.6, 0], [-16, -23.6, 0], tutorialActiveSolids(state.gates), TUNING.playerRadius)).toBe(true);
    openTutorialGate(state, 'W1');
    expect(segmentBlocked([-20, -23.6, 0], [-16, -23.6, 0], tutorialActiveSolids(state.gates), TUNING.playerRadius)).toBe(false);

    // 依次到达 W1 信标、木桩区信标
    expect(activeTutorialWaypoint(state)?.id).toBe('gate-w1');
    const r1 = stepTutorialScene(state, TUTORIAL_WAYPOINTS[0].pos, arena, 1 / 60);
    expect(r1.arrivedWaypointId).toBe('gate-w1');
    expect(activeTutorialWaypoint(state)?.id).toBe('dummies');

    openTutorialGate(state, 'W2');
    stepTutorialScene(state, TUTORIAL_WAYPOINTS[1].pos, arena, 1 / 60);
    expect(activeTutorialWaypoint(state)?.id).toBe('combat');

    // 进入实战区自动触发第 1 波
    const rCombat = stepTutorialScene(state, [12, -23.6, 0], arena, 1 / 60);
    expect(rCombat.spawnedWave).toBe(1);
    expect(state.gates.W3).toBe(false);

    // 快速推进 3 波全部击杀 -> 自动开启 W3
    for (const t of arena.targets) if (t.monster) t.hp = 0;
    stepTutorialScene(state, [12, -23.6, 0], arena, 1 / 60);
    stepTutorialScene(state, [12, -23.6, 0], arena, 1.0);
    for (const t of arena.targets) if (t.monster) t.hp = 0;
    stepTutorialScene(state, [12, -23.6, 0], arena, 1 / 60);
    stepTutorialScene(state, [12, -23.6, 0], arena, 1.0);
    for (const t of arena.targets) if (t.monster) t.hp = 0;
    const rFinal = stepTutorialScene(state, [12, -23.6, 0], arena, 1 / 60);
    expect(rFinal.justCleared).toBe(true);
    expect(rFinal.openedGates).toEqual(['W3']);
    expect(state.gates.W3).toBe(true);
    const solids = tutorialActiveSolids(state.gates);
    expect(segmentBlocked([24, -23.6, 0], [28, -23.6, 0], solids, TUNING.playerRadius)).toBe(false);
    const [cx, , cz] = TUTORIAL_CHEST.pos;
    const y = TUTORIAL_SAFE_ROOM_WAYPOINT.pos[1];
    const doorApproach: Point = [cx, y, 0];
    expect(segmentBlocked([cx, y, cz], doorApproach, solids, TUNING.playerRadius)).toBe(false);
    const blocked = () => {
      const {body} = tutorialDoorPose(state.doorProgress);
      const size: Point = state.doorProgress === 1 ? [body.size[2],body.size[1],body.size[0]] : body.size;
      return segmentBlocked(doorApproach, TUTORIAL_SAFE_ROOM_WAYPOINT.pos, [...solids,{...body,size}], TUNING.playerRadius);
    };
    expect(blocked()).toBe(true);
    expect(toggleTutorialDoor(state,[24,y,0])).toBe(false);
    expect(toggleTutorialDoor(state,[29,y,0])).toBe(true);
    stepTutorialDoor(state,.125);
    expect(tutorialDoorPose(state.doorProgress).quat[1]).toBeCloseTo(Math.sin(Math.PI/8));
    stepTutorialDoor(state,.125);
    expect(blocked()).toBe(false);
    expect(toggleTutorialDoor(state,[31,y,0])).toBe(true);
    stepTutorialDoor(state,.25);
    expect(blocked()).toBe(true);
  });

  it('protects the occupied bridge and consumes a carried repair charge normally', () => {
    const arena = createTutorialArena();
    const room = TUTORIAL_SAFE_ROOM_WAYPOINT.pos;
    const doorstep: Point = [TUTORIAL_SAFE_ROOM.min[0] - 1, room[1], 0];
    const enc = createTutorialEncounter();
    stepTutorialEncounter(enc, arena, 1 / 60);
    const monster = arena.targets.find(t => t.monster)!;
    monster.pos = doorstep;
    moveTarget(arena, monster, [room[0] - doorstep[0], 0, 0]);
    expect(monster.pos[0] + monster.size[0] / 2).toBeLessThanOrEqual(TUTORIAL_SAFE_ROOM.min[0]);

    const dive = createDive(1, { combat: Object.assign(arena, { monsters: [], hits: 0, shotCount: 0, swing: 0 }),
      loadout: ['product:crowbar', REPAIR_KIT_KEY, MINE_KEY] });
    dive.durability = 40;
    stepDive(dive, 1 / 60, room, null, false, false, { attack: true });
    expect(publicDive(dive).safe).toBe(true);
    expect(arena.events.some(e => e.kind === 'swing')).toBe(false);
    stepDive(dive, 1 / 60, room, null, false, false, { toolSlot: 2, attack: true });
    expect([arena.mines, arena.pendingStrike, arena.projectiles.length]).toEqual([ARSENAL.mine.capacity, null, 0]);
    stepDive(dive, 1 / 60, room, null, false, false, { toolSlot: 1, attack: true });
    expect(arena.repairing).toBe(true);
    for (let i = 0; i < Math.ceil(ARSENAL.repair.time * 60); i++) stepDive(dive, 1 / 60, room, null, false, false);
    expect(dive.durability).toBe(40 + ARSENAL.repair.heal);
    expect(arena.kits).toBe(ARSENAL.repair.capacity - 1);
    stepDive(dive, 1 / 60, doorstep, null, false, false, { toolSlot: 0, attack: true });
    expect(publicDive(dive).safe).toBe(false);
    expect(arena.events.some(e => e.kind === 'swing')).toBe(true);
    expect(TUTORIAL_WAYPOINTS.some(wp => wp.id === TUTORIAL_SAFE_ROOM_WAYPOINT.id)).toBe(false);
  });

  it('constrains monsters to ArenaState.bounds and floorY overrides', () => {
    const arena = createTutorialArena();
    expect(arena.arena.bounds).toEqual(TUTORIAL_ARENA_BOUNDS);
    expect(arena.arena.floorY).toBe(TUTORIAL_ARENA_FLOOR);

    const enc = createTutorialEncounter();
    stepTutorialEncounter(enc, arena, 1 / 60);
    const drowned = arena.targets.find(t => t.monster)!;
    // 把玩家放在区域边界外（例如驾驶楼内），怪物追击移动仍被限制在 TUTORIAL_ARENA_BOUNDS 内
    arena.position = [32, -23.6, 0];
    for (let i = 0; i < 180; i++) {
      stepMonsterArena(arena, {
        forward: 0, right: 0, up: 0, sprint: false, yaw: 0, pitch: 0,
        held: false, pressed: false, released: false, dash: false, reload: false, reset: false, hurt: false,
      }, 1 / 60);
    }
    expect(drowned.pos[0]).toBeLessThanOrEqual(TUTORIAL_ARENA_BOUNDS.max[0]);
    expect(drowned.pos[0]).toBeGreaterThanOrEqual(TUTORIAL_ARENA_BOUNDS.min[0]);
    expect(drowned.pos[1]).toBeGreaterThanOrEqual(TUTORIAL_ARENA_FLOOR);
  });
});

describe('cross-module adaptations: navigation, minimap, and waypoint projection', () => {
  it('supports optional extractionPoint in extractionDistance and diveExitCue', () => {
    expect(extractionDistance(SUB_DIVE.extraction)).toBe(0);
    expect(extractionDistance(TUTORIAL_SUB.extraction, TUTORIAL_SUB.extraction)).toBe(0);
    expect(extractionDistance([-45, -22.25, 0], TUTORIAL_SUB.extraction)).toBeCloseTo(3, 6);

    const cue = diveExitCue({
      position: [-41, -22.25, 0],
      yaw: Math.PI / 2,
      pitch: 0,
      extractionPoint: TUTORIAL_SUB.extraction,
    });
    expect(cue).not.toBeNull();
  });

  it('projects 3D waypoints onto 2D stage coordinates and detects off-screen / behind targets', () => {
    const pose = { position: [-36, -23.6, 0], yaw: Math.PI / 2, pitch: 0 };
    const ahead = projectWaypoint(pose, [-20, -23.6, 0], STAGE);
    expect(ahead.offScreen).toBe(false);
    expect(ahead.behind).toBe(false);
    expect(ahead.x).toBeCloseTo(STAGE.width / 2, 6);
    expect(ahead.y).toBeCloseTo(STAGE.height / 2, 6);
    expect(ahead.distance).toBeCloseTo(16, 6);

    const rightOff = projectWaypoint(pose, [-35, -23.6, 15], STAGE);
    expect(rightOff.offScreen).toBe(true);
    expect(rightOff.behind).toBe(false);
    expect(rightOff.x).toBeCloseTo(STAGE.width, 6);

    const behind = projectWaypoint(pose, TUTORIAL_SUB.extraction, STAGE);
    expect(behind.offScreen).toBe(true);
    expect(behind.behind).toBe(true);
  });

  it('shows the tutorial player marker and keeps the extraction cue without a chart', async () => {
    const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom');
    const { document } = parseHTML('<html><body></body></html>');
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' }) as ShadowRoot;
    shadow.innerHTML = await readFile(new URL('../../../assets/salvage.ui.html', import.meta.url), 'utf8');
    const view = createGuideView({ host, resourceUrl: (src: string) => ({ ok: true, value: src }) } as never, host, () => false);
    const hud = createDiveHud(view);
    const session = createSession(1);
    const state: State = {
      ...publicSession(session),
      screen: 'dive',
      pointerLocked: true,
      channel: 'salvage/state',
      position: [-42, -22.25, 0],
      yaw: Math.PI / 2,
      pitch: 0,
      chart: null,
      bagOpen: false,
      alert: null,
      saveLoaded: true,
      startSequence: 1,
      newGameSequence: 0,
      save: toSave(session, true),
      gallery: null,
      roomLab: false,
      roomLabSeed: 0,
      sceneMode: 'dive',
      sceneReady: true,
      sceneFailed: false,
      tutorialMode: true,
      extractionPoint: TUTORIAL_SUB.extraction,
    };
    hud.renderHud(state, false);
    expect(shadow.querySelector<HTMLElement>('.dive-minimap')?.hidden).toBe(false);
    expect(shadow.querySelector<HTMLElement>('.dive-map-regions .dive-map-player')?.hidden).toBe(false);
    expect(shadow.querySelector<HTMLElement>('.dive-map-regions canvas')?.dataset.mapDeck).toBeUndefined();
    expect(shadow.querySelector<HTMLElement>('.dive-exit-arrow')?.hidden).toBe(false);
  });
});
