import type { Point, Solid } from '../data/ship.ts';
import {
  TUTORIAL_ARENA_BOUNDS, TUTORIAL_ARENA_FLOOR, TUTORIAL_DUMMIES, TUTORIAL_GATES, TUTORIAL_SAFE_ROOM, TUTORIAL_SUB,
  TUTORIAL_WAVES, TUTORIAL_WAYPOINTS, TUTORIAL_SAFE_ROOM_WAYPOINT, TUTORIAL_CHECKPOINT, TUTORIAL_DOOR, tutorialShipSolids,
  type TutorialGateId, type TutorialWaypoint,
} from '../data/tutorial-ship.ts';
import { createArena, spawnArenaPlacements, type ArenaPlacement, type ArenaSandbox } from './monster-arena.ts';

export const TUTORIAL_WAVE_DELAY = 1.0;

export type TutorialEncounterPhase = 'idle' | 'fighting' | 'waiting' | 'waiting_crab_brief' | 'cleared';
export type TutorialWaypointStage = 'none' | 'front' | 'dummies' | 'combat' | 'chest' | 'safe-room' | 'extract';
export type TutorialWaveState = 'idle' | 'wave1' | 'wave2' | 'waiting_crab_brief' | 'wave3' | 'cleared';

const flowWaypoints: Record<Exclude<TutorialWaypointStage, 'none'>, Pick<TutorialWaypoint, 'id' | 'pos'>> = {
  front: TUTORIAL_WAYPOINTS[0], dummies: TUTORIAL_WAYPOINTS[1], combat: TUTORIAL_WAYPOINTS[2],
  chest: TUTORIAL_WAYPOINTS[3], 'safe-room': TUTORIAL_SAFE_ROOM_WAYPOINT, extract: TUTORIAL_WAYPOINTS[4],
};

export function isTutorialWaypointStage(value: unknown): value is TutorialWaypointStage {
  return value === 'none' || (typeof value === 'string' && Object.hasOwn(flowWaypoints, value));
}

export function tutorialFlowWaypoint(stage: TutorialWaypointStage) {
  return stage === 'none' ? null : flowWaypoints[stage];
}

export function tutorialWaveState(enc: TutorialEncounter): TutorialWaveState {
  if (enc.phase === 'idle' || enc.phase === 'cleared' || enc.phase === 'waiting_crab_brief') return enc.phase;
  return enc.wave === 1 ? 'wave1' : enc.wave === 2 ? 'wave2' : 'wave3';
}

export interface TutorialEncounter {
  wave: number;
  phase: TutorialEncounterPhase;
  delayLeft: number;
  cleared: boolean;
}

export interface TutorialEncounterStepResult {
  spawnedWave: number | null;
  justCleared: boolean;
}

export interface TutorialSceneState {
  gates: Record<TutorialGateId, boolean>;
  doorOpen: boolean;
  doorProgress: number;
  waypoints: readonly TutorialWaypoint[];
  activeWaypointIndex: number;
  completedWaypoints: string[];
  encounter: TutorialEncounter;
  encounterStarted: boolean;
  chestOpened: boolean;
  completed: boolean;
}

export function toggleTutorialDoor(scene: TutorialSceneState, [x,y,z]: Point) {
  if (Math.hypot(x-TUTORIAL_DOOR[0], y-TUTORIAL_DOOR[1], z-TUTORIAL_DOOR[2]) > 3) return false;
  scene.doorOpen = !scene.doorOpen;
  return true;
}

export function stepTutorialDoor(scene: TutorialSceneState, dt: number) {
  const step = dt / .25;
  scene.doorProgress = scene.doorOpen ? Math.min(1, scene.doorProgress + step) : Math.max(0, scene.doorProgress - step);
}

export interface TutorialSceneStepResult {
  arrivedWaypointId: string | null;
  spawnedWave: number | null;
  justCleared: boolean;
  openedGates: TutorialGateId[];
}

/** 纯 AABB 碰撞盒判定：玩家进入信标半尺寸包络即视为到达。 */
export function checkWaypointArrival(pos: Point, waypoint: Pick<TutorialWaypoint, 'pos' | 'halfSize'>): boolean {
  return Math.abs(pos[0] - waypoint.pos[0]) <= waypoint.halfSize[0]
    && Math.abs(pos[1] - waypoint.pos[1]) <= waypoint.halfSize[1]
    && Math.abs(pos[2] - waypoint.pos[2]) <= waypoint.halfSize[2];
}

export function createTutorialEncounter(): TutorialEncounter {
  return { wave: 0, phase: 'idle', delayLeft: 0, cleared: false };
}

function spawnWave(enc: TutorialEncounter, arena: ArenaSandbox, waveNumber: number): void {
  const specs = TUTORIAL_WAVES[waveNumber - 1];
  const placements: ArenaPlacement[] = specs.map(({ kind, pos, yaw }) => ({
    kind,
    pos,
    yaw: yaw ?? Math.atan2(arena.position[0] - pos[0], arena.position[2] - pos[2]),
  }));
  arena.arena.mode = 'active';
  arena.arena.bolts = [];
  for (const target of spawnArenaPlacements(arena, placements)) target.monster!.alert = true;
  enc.wave = waveNumber;
  enc.phase = 'fighting';
  enc.delayLeft = 0;
}

/**
 * 推进新手实战区 3 波刷怪状态机：
 * - 初次进入：刷出第 1 波（1 只溺尸）
 * - 击杀第 1 波全部怪后 1s 自动刷第 2 波（2 只溺尸）
 * - 击杀第 2 波全部怪后 1s 自动刷第 3 波（1 只寄居蟹）
 * - 第 3 波击杀后标记 cleared = true
 */
export function stepTutorialEncounter(enc: TutorialEncounter, arena: ArenaSandbox, dt: number, pauseBeforeCrab = false): TutorialEncounterStepResult {
  if (enc.cleared) return { spawnedWave: null, justCleared: false };

  const stepDt = Math.max(0, dt);
  if (enc.phase === 'idle') {
    spawnWave(enc, arena, 1);
    return { spawnedWave: 1, justCleared: false };
  }

  if (enc.phase === 'fighting') {
    const alive = arena.targets.some(t => t.monster && t.hp > 0);
    if (alive) return { spawnedWave: null, justCleared: false };
    if (enc.wave >= TUTORIAL_WAVES.length) {
      enc.phase = 'cleared';
      enc.cleared = true;
      enc.delayLeft = 0;
      return { spawnedWave: null, justCleared: true };
    }
    if (pauseBeforeCrab && enc.wave === 2) {
      enc.phase = 'waiting_crab_brief';
      return { spawnedWave: null, justCleared: false };
    }
    enc.phase = 'waiting';
    enc.delayLeft = TUTORIAL_WAVE_DELAY;
    return { spawnedWave: null, justCleared: false };
  }

  if (enc.phase === 'waiting') {
    enc.delayLeft = Math.max(0, enc.delayLeft - stepDt);
    if (enc.delayLeft <= 1e-8) {
      const nextWave = enc.wave + 1;
      spawnWave(enc, arena, nextWave);
      return { spawnedWave: nextWave, justCleared: false };
    }
  }

  return { spawnedWave: null, justCleared: false };
}

export function createTutorialSceneState(waypoints: readonly TutorialWaypoint[] = TUTORIAL_WAYPOINTS): TutorialSceneState {
  return {
    gates: { W1: false, W2: false, W3: false },
    doorOpen: false, doorProgress: 0,
    waypoints,
    activeWaypointIndex: 0,
    completedWaypoints: [],
    encounter: createTutorialEncounter(),
    encounterStarted: false,
    chestOpened: false,
    completed: false,
  };
}

export function activeTutorialWaypoint(state: TutorialSceneState): TutorialWaypoint | null {
  return state.waypoints[state.activeWaypointIndex] ?? null;
}

export function isTutorialGateOpen(state: TutorialSceneState, gateId: TutorialGateId): boolean {
  return state.gates[gateId];
}

export function openTutorialGate(state: TutorialSceneState, gateId: TutorialGateId): boolean {
  if (state.gates[gateId]) return false;
  state.gates[gateId] = true;
  return true;
}

export function spawnTutorialCrab(state: TutorialSceneState, arena: ArenaSandbox): boolean {
  if (state.encounter.phase !== 'waiting_crab_brief') return false;
  spawnWave(state.encounter, arena, 3);
  return true;
}

export function startTutorialCheckpoint(state: TutorialSceneState, arena: ArenaSandbox): void {
  openTutorialGate(state, 'W1');
  openTutorialGate(state, 'W2');
  arena.layout = { ...arena.layout, solids: tutorialSolidBoxes(state.gates) };
  arena.position = TUTORIAL_CHECKPOINT;
  state.encounterStarted = true;
  spawnWave(state.encounter, arena, 1);
}

/** 合并当前生效的静态船体碰撞盒与未开启的分段空气墙。 */
export function tutorialActiveSolids(gates: Readonly<Record<TutorialGateId, boolean>>): Solid[] {
  const solids = tutorialShipSolids();
  for (const gate of TUTORIAL_GATES) {
    if (!gates[gate.id]) {
      solids.push({ id: `gate-${gate.id}`, pos: gate.pos, size: gate.size, material: 'hull' });
    }
  }
  return solids;
}

export function tutorialSolidBoxes(gates: Readonly<Record<TutorialGateId, boolean>>): { min: Point; max: Point }[] {
  return tutorialActiveSolids(gates).map(({ pos, size }) => ({
    min: [pos[0] - size[0] / 2, pos[1] - size[1] / 2, pos[2] - size[2] / 2],
    max: [pos[0] + size[0] / 2, pos[1] + size[1] / 2, pos[2] + size[2] / 2],
  }));
}

export function createTutorialArena(state?: TutorialSceneState): ArenaSandbox {
  const gates = state?.gates ?? { W1: false, W2: false, W3: false };
  const arena = createArena(
    { spawn: TUTORIAL_SUB.spawn, solids: tutorialSolidBoxes(gates), targets: TUTORIAL_DUMMIES, safeRoom: TUTORIAL_SAFE_ROOM },
    [],
    { bounds: { min: [...TUTORIAL_ARENA_BOUNDS.min] as Point, max: [...TUTORIAL_ARENA_BOUNDS.max] as Point }, floorY: TUTORIAL_ARENA_FLOOR },
  );
  arena.arena.mode = 'active';
  arena.lookYaw = TUTORIAL_SUB.spawnYaw;
  return arena;
}

/** 推进新手场景状态：信标碰撞盒触发、实战 3 波刷怪推进与第 3 波全清开启 W3 空气墙。 */
export function stepTutorialScene(
  state: TutorialSceneState,
  pos: Point,
  arena: ArenaSandbox,
  dt: number,
  options: { startEncounter?: boolean; autoStartEncounter?: boolean; pauseBeforeCrab?: boolean; trackWaypoints?: boolean } = {},
): TutorialSceneStepResult {
  const openedGates: TutorialGateId[] = [];
  let arrivedWaypointId: string | null = null;

  const wp = options.trackWaypoints === false ? null : activeTutorialWaypoint(state);
  if (wp && checkWaypointArrival(pos, wp)) {
    arrivedWaypointId = wp.id;
    if (!state.completedWaypoints.includes(wp.id)) state.completedWaypoints.push(wp.id);
    state.activeWaypointIndex++;
    if (state.activeWaypointIndex >= state.waypoints.length) state.completed = true;
  }

  if (
    !state.encounterStarted
    && (options.startEncounter || (options.autoStartEncounter !== false && state.gates.W2 && pos[0] >= TUTORIAL_ARENA_BOUNDS.min[0]))
  ) {
    state.encounterStarted = true;
  }

  let spawnedWave: number | null = null;
  let justCleared = false;
  if (state.encounterStarted) {
    const res = stepTutorialEncounter(state.encounter, arena, dt, options.pauseBeforeCrab);
    spawnedWave = res.spawnedWave;
    justCleared = res.justCleared;
    if (justCleared && openTutorialGate(state, 'W3')) {
      openedGates.push('W3');
      arena.layout = { ...arena.layout, solids: tutorialSolidBoxes(state.gates) };
    }
  }

  return { arrivedWaypointId, spawnedWave, justCleared, openedGates };
}
