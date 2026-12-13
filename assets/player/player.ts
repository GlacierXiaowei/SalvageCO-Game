import { shipVariant } from '../../src/logic/ship-assembler.ts';
import { ARSENAL } from '../../src/data/combat-arsenal.ts';
import { previewParams } from '../shared/preview-route.ts';
import { type EntityHandle, FixedTime, FixedUpdate, Update } from '@forgeax/engine/ecs';
import { FRAME_START_SCAN_SYSTEM_NAME, INPUT_SNAPSHOT_RESOURCE_KEY, type InputSnapshot } from '@forgeax/engine/input';
import { vec3 } from '@forgeax/engine/math';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue, type PhysicsWorld } from '@forgeax/engine/physics';
import type { Plugin } from '@forgeax/engine/plugin';
import { CameraView } from '@forgeax/engine/render';
import { DIVE_CAMERA_PHASE, type SceneCameraPhase } from '../../src/view/dive-render-warmup.ts';
import { Transform } from '@forgeax/engine/scene';
import { CONTRACT_ORDER, TUNING, UPGRADES, type ContractId } from '../../src/data/config.ts';
import { type GalleryStop } from '../../src/data/gallery.ts';
import { LAB_ORIGIN, LAB_VIEWS } from '../../src/data/room-models.ts';
import { HUB_SPAWN, type StationId } from '../../src/data/hub.ts';
import { LOBBY_CAMERAS } from '../../src/data/lobby-layout.ts';
import { createLobbyCameraTween, isLobbyRoute, LOBBY_STATIONS, lobbyCameraNow } from '../../src/logic/lobby-camera.ts';
import { SUB_DIVE, FREIGHTER_PREVIEW_X } from '../../src/data/room-modules.ts';
import { COLLECTIBLES } from '../../src/data/collectible-models.ts';
import { ROW_SIZE } from '../../src/data/item-gallery.ts';
import { createRng, plain, rollKind } from '../../src/logic/loot.ts';
import { itemLift } from '../../src/logic/placement.ts';
import { createOpening } from '../../src/logic/opening.ts';
import { createFullInstance } from '../../src/logic/equipment-bay.ts';
import type { createFreighterStream } from '../../src/view/freighter-streamer.ts';
import { extractionDistance } from '../../src/logic/navigation.ts';
import { galleryLayout } from '../../src/logic/gallery.ts';
import { createEdgeLatch } from '../../src/logic/input-latch.ts';
import { turnLook } from '../../src/logic/look.ts';
import { updateShipResidents, activeDiveTool, createDive, createTutorialGates, createTutorialSignals, nearbyGroundItems, canSprint, dropItem, inspectCollectible, inspectLoadoutTool, removeFromSafetyBox, stepDive, stepDiveAfterFailure, storeInSafetyBox, swapLoadoutSlots, syncDiveInstances, targetAt, toggleDiveNightVision, TUTORIAL_GATE_KEYS, type DiveOptions } from '../../src/logic/dive.ts';
import { isGogglesSlot } from '../../src/logic/consumable-slots.ts';
import { bagKg } from '../../src/logic/inventory.ts';
import { canSenseChartMonster, publicChart, reveal } from '../../src/logic/minimap.ts';
import { swimDelta } from '../../src/logic/movement.ts';
import { publicSession } from '../../src/logic/projection.ts';
import { applySave, toSave } from '../../src/logic/save.ts';
import { abortDive, acceptContract, applyEquipmentCommand, applyPotentialCommand, applyProfileCommand, applyTestAccountPreset, applyTreasureCommand, cancelFailedLaunch, closePanel, createSession, finishDive, launch, openPanel, purchaseKit, purchaseUpgrade,
  canEditSkipTutorial, completeTutorial, createNewGame, enterSavedGame, markContractGuideSeen, recordDiveDepth, refreshBoard, repayLoan, returnToBase, selectOffer, setSessionGameMode, setSkipTutorial, startDive } from '../../src/logic/session.ts';
import { TUTORIAL_CHECKPOINT, TUTORIAL_CHEST, TUTORIAL_DOOR, TUTORIAL_SUB } from '../../src/data/tutorial-ship.ts';
import { playSpatialSound } from '../../src/view/sound-view.ts';
import {
  activeTutorialWaypoint, checkWaypointArrival, createTutorialArena, createTutorialSceneState, openTutorialGate, stepTutorialScene,
  isTutorialWaypointStage, spawnTutorialCrab, startTutorialCheckpoint, tutorialFlowWaypoint,
  toggleTutorialDoor, stepTutorialDoor, tutorialSolidBoxes, tutorialWaveState, type TutorialWaypointStage,
} from '../../src/logic/tutorial-scene.ts';
import type { SalvagePlayer, SceneMode } from '../../src/view/types.ts';
import { playUiSound, setAudioVolume, setLoopSound } from '../../src/view/sound-view.ts';
import { SOUNDS, type SoundId } from '../../src/data/sounds.ts';
import { resolveGameEntity, type GameScene } from '../shared/scene-refs.ts';
import { sampleInput } from './player-input.ts';
import { COMBAT_LAYOUT } from '../../src/data/combat-gallery.ts';
import { cancelInspect, combatHud, createCombatSandbox, stepCombatSandbox } from '../../src/logic/combat-sandbox.ts';
import { ARENA_LAYOUT } from '../../src/data/arena-gallery.ts';
import { shipGallery } from '../../src/data/arena-ship-gallery.ts';
import { shipLayout } from '../../src/logic/freighter-layout.ts';
import { arenaHud, createArena, createShipArena, stepMonsterArena, type ArenaSandbox } from '../../src/logic/monster-arena.ts';

/** 下潜请求被拒绝的原因，界面据此显示提示。 */
type HubAlert = 'noContract' | 'cannotAfford';

const player: Plugin = {
  name: 'salvage/player', provide: 'salvagePlayer', inject: ['world', 'physics', 'gameHost'],
  apply(ctx) {
    const { world, gameHost: host } = ctx;
    if (!host) throw new Error('Salvage requires GameHost');
    const initialScene = ctx.get('gameScene') as GameScene | undefined;
    const fixedEntity = initialScene ? resolveGameEntity(world, initialScene, 'player') : null;
    const session = createSession(TUNING.seed);
    let lab: ReturnType<typeof createCombatSandbox> | undefined;
    // ?room-lab=arena：同一套武器沙盒外加实怪（F1–F6 刷怪、K 切换主动交战 / 木桩呆立）。
    let arena: ArenaSandbox | undefined;
    let arenaSpawn: number | undefined;
    const arenaToggle = createEdgeLatch();
    const arenaDebugToggle = createEdgeLatch();
    const targetBodies = new Map<string,EntityHandle>();
    const labEdges = { dash:createEdgeLatch(), reset:createEdgeLatch(), hurt:createEdgeLatch() };
    let labSlot: number | undefined;
    let suppressHeldAttack = false;
    const fLatch = createEdgeLatch(), gLatch = createEdgeLatch(), attackLatch = createEdgeLatch(), reloadLatch = createEdgeLatch(), inspectLatch = createEdgeLatch(), dashLatch = createEdgeLatch();
    // 渲染帧里选中的道具，固定步消费一次。
    let pendingTool: number | undefined;
    let pickupStepLatch = 0, wheelLatch = 0;
    const releaseLatch = createEdgeLatch();
    let pauseOpen = false;
    let tutorialAttempt = 0;
    let tutorialRestartLeft = 0;
    let tutorialSearch = '';
    let waypointStage: TutorialWaypointStage = 'none';
    let tutorialSignals = createTutorialSignals();
    let checkpointKit: Pick<DiveOptions, 'instances' | 'loadout'> | null = null;
    let tutorialKit: DiveOptions;
    let tutorialTool: number | undefined;
    let tutorialSeed = TUNING.seed as number;
    // M 键全屏探索地图（UI-T11）：与背包互斥，打开时释放鼠标锁定，氧气与时间照常流逝。
    let mapOpen = false;
    let resultBackdropActive = false;
    let resultBackdropTimer: ReturnType<typeof setTimeout> | undefined;
    let resultVfxSeq = 0;
    const clearResultBackdropTimer = () => {
      if (resultBackdropTimer !== undefined) {
        clearTimeout(resultBackdropTimer);
        resultBackdropTimer = undefined;
      }
    };
    const releaseResultBackdrop = () => {
      clearResultBackdropTimer();
      resultBackdropActive = false;
      state.resultBackdropActive = false;
      state.resultVfxCue = { id: ++resultVfxSeq, outcome: 'clear' };
      state.resultShake = null;
    };
    const activateResultBackdrop = () => {
      clearResultBackdropTimer();
      state.resultVfxCue = null;
      state.resultShake = null;
      if (!state.sceneReady || state.sceneFailed || (fixedEntity === null && state.sceneMode !== 'dive')) {
        resultBackdropActive = false;
        state.resultBackdropActive = false;
        return;
      }
      resultBackdropActive = true;
      state.resultBackdropActive = true;
      resultBackdropTimer = setTimeout(() => {
        resultBackdropTimer = undefined;
        if (!resultBackdropActive) return;
        resultBackdropActive = false;
        state.resultBackdropActive = false;
        state.resultVfxCue = { id: ++resultVfxSeq, outcome: 'clear' };
        state.resultShake = null;
        syncStage();
        send();
      }, 6500);
    };
    const drain = () => { fLatch.consume(); gLatch.consume(); attackLatch.consume(); reloadLatch.consume(); inspectLatch.consume(); dashLatch.consume(); pendingTool = undefined; pickupStepLatch = 0; wheelLatch = 0; releaseLatch.consume(); };
    const diving = () => session.screen === 'dive' && state.phase === 'playing';
    let lobbyPreview = false;
    let formalLobby = false;
    let lobbyStationIndex = 0;
    let lobbyStationSeq = 0;
    const freePreview = () => session.screen === 'base' && (lobbyPreview || state.gallery !== null || state.roomLab);
    const desiredStage = (): SceneMode => {
      if (session.screen === 'dive') return 'dive';
      if (session.screen === 'result') return resultBackdropActive ? 'dive' : 'none';
      return lobbyPreview || state.roomLab ? 'room-lab' : state.gallery ? 'gallery' : formalLobby ? 'lobby' : 'none';
    };
    const stageAvailable = () => state.sceneReady && (fixedEntity !== null
      ? desiredStage() !== 'none'
      : state.sceneMode === desiredStage());
    // 新版 2D 大厅不再开启第一人称视角与步行；仅潜水局内及非大厅的 ?room-lab / ?gallery 试验场允许锁鼠与转视角。
    const active = () => !lobbyPreview && state.pointerLocked && stageAvailable() && (freePreview() || (diving() && !state.bagOpen && !mapOpen && !pauseOpen));
    let gate: boolean | undefined;
    const syncGate = () => {
      const allowed = stageAvailable() && ((diving() && !state.bagOpen && !mapOpen && !pauseOpen) || (!lobbyPreview && freePreview()));
      if (!allowed) state.pointerLocked = false;
      if (allowed !== gate) { gate = allowed; host.setPointerLockAllowed?.(allowed); }
    };
    let pendingTeleport = false;
    const teleport = (to: readonly [number, number, number]) => {
      state.position = to;
      const entity = state.entity;
      if (entity === null || !stageAvailable()) return;
      world.set(entity, Transform, { pos: [...to] }).unwrap();
      const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
      pendingTeleport = !pw.hasBody(entity);
      if (!pendingTeleport) pw.teleport(entity, vec3.create(...to));
    };
    let requested: SceneMode = 'none';
    const syncStage = () => {
      syncGate();
      const next = desiredStage();
      if (next === requested) return;
      requested = next;
      if (fixedEntity !== null) state.sceneMode = next;
      state.onStageChange?.();
    };
    /** 新的一局已经生成：把它平铺到 state 上（显示层和其他插件一直持有同一个对象），并把潜水员放到潜艇舱口旁。 */
    function enterDive(): void {
      if (session.tutorialPhase === 'underwater') {
        const dive = session.dive;
        tutorialSeed = dive.seed;
        tutorialKit = {
          loadout: [...dive.loadout!], instances: syncDiveInstances(dive) ?? undefined,
          capacityKg: dive.capacityKg, maxDurability: dive.maxDurability, lightSeconds: dive.lightSeconds,
          potential: session.company.potential,
        };
        waypointStage = 'none';
        checkpointKit = null;
        tutorialSignals = createTutorialSignals();
        enterTutorialDive('', false, true);
        return;
      }
      releaseResultBackdrop();
      pauseOpen = false;
      mapOpen = false;
      Object.assign(state, session.dive, {
        yaw: SUB_DIVE.yaw, pitch: SUB_DIVE.pitch, bagOpen: false, message: '', station: null, gallery: null,
        roomLab: false, inspectLab: false, tutorialMode: false, tutorialScene: undefined,
        tutorialGates: undefined,
        extractionPoint: undefined, waypoints: undefined, nightVision: session.dive.nightVisionActive,
      });
      alert = null;
      session.dive = state;
      teleport(SUB_DIVE.spawn);
      drain();
      syncStage();
    }
    /** 单层旧木船新手场景验收场（?tutorial-lab=1）：10 块顶层木船、3 段空气墙、3+2 木桩、3 波刷怪、1 铜宝箱与潜艇撤离。 */
    function enterTutorialDive(search = '', checkpoint = false, formal = false): void {
      tutorialSearch = search;
      tutorialTool = undefined;
      tutorialRestartLeft = 0;
      tutorialAttempt++;
      releaseResultBackdrop();
      pauseOpen = false;
      mapOpen = false;
      const tutorialScene = createTutorialSceneState();
      const arena = createTutorialArena(tutorialScene);
      if (checkpoint) {
        startTutorialCheckpoint(tutorialScene, arena);
        waypointStage = 'none';
      }
      const nvOn = new URLSearchParams(search).get('nv') === '1';
      const gates = formal ? checkpoint ? state.tutorialGates : createTutorialGates() : undefined;
      const dive = createDive(formal ? tutorialSeed : TUNING.seed + tutorialAttempt - 1, {
        contract: 'C',
        oxygenSeconds: 9999,
        ...(formal ? { ...tutorialKit, ...(checkpoint ? checkpointKit : null) } : {
          kits: 3, hasNightVision: true, nightVisionSeconds: 420, nightVisionActive: nvOn,
          loadout: ['fixed:crowbar', 'product:lance', 'fixed:harpoon', 'product:shotgun', 'product:saw', 'product:shockMine', 'product:repair', 'product:shellPack'],
        }),
        tutorialMode: true,
        extractionPoint: TUTORIAL_SUB.extraction,
        combat: Object.assign(arena, { monsters: [], hits: 0, shotCount: 0, swing: 0 }),
      });
      if (formal) {
        arena.surgeCooldown = null;
        arena.charges = 0;
        dive.tutorialGates = gates;
      }
      dive.containers = [{
        id: TUTORIAL_CHEST.id,
        kind: TUTORIAL_CHEST.kind,
        pos: TUTORIAL_CHEST.pos,
        level: 1,
        zone: TUTORIAL_CHEST.zone,
        test: true,
        opening: createOpening(),
        contents: rollKind(TUTORIAL_CHEST.kind, createRng(TUNING.seed)),
        lid: 0,
      }];
      dive.ground = [];
      session.contract = 'C';
      session.enteredGame = true;
      session.screen = 'dive';
      const activeWp = formal ? tutorialFlowWaypoint(waypointStage) : activeTutorialWaypoint(tutorialScene);
      Object.assign(state, dive, {
        yaw: TUTORIAL_SUB.spawnYaw,
        pitch: 0,
        bagOpen: false,
        message: '',
        station: null,
        gallery: null,
        roomLab: false,
        inspectLab: false,
        tutorialMode: true,
        tutorialScene,
        extractionPoint: TUTORIAL_SUB.extraction,
        waypoints: activeWp ? [{ id: activeWp.id, pos: activeWp.pos }] : [],
        nightVision: dive.nightVisionActive,
      });
      alert = null;
      state.fovCue = { mode: 'normal', charge: 0 };
      session.dive = state;
      teleport(checkpoint ? TUTORIAL_CHECKPOINT : TUTORIAL_SUB.spawn);
      drain();
      syncStage();
    }
    /** 检视验收展厅：带入完整潜水操控（拾取、背包、全武器 1–7 与全藏品展台），不限氧气。 */
    function enterInspectLab(search = ''): void {
      pauseOpen = false;
      const dive = createDive(TUNING.seed, {
        contract: 'C', safetyBox: true, oxygenSeconds: 9999, kits: 3,
        loadout: ['fixed:crowbar', 'product:lance', 'fixed:harpoon', 'product:shotgun', 'product:saw', 'product:shockMine', 'product:repair', 'product:shellPack'],
      });
      dive.containers = [];
      dive.ground = [
        ...COLLECTIBLES.map((item, i) => {
          const row = Math.floor(i / ROW_SIZE), count = Math.min(ROW_SIZE, COLLECTIBLES.length - row * ROW_SIZE);
          const x = FREIGHTER_PREVIEW_X + ((count - 1) / 2 - i % ROW_SIZE) * 1.25;
          const y = (row === 2 ? -24.25 : -24.24) + itemLift(item.id);
          return { ...plain(item.id), uid: `inspect-${item.id}`, pos: [x, y, -2.5 * row] as const, taken: false };
        }),
        { ...plain('amber'), antique: true, uid: 'inspect-amber-antique', pos: [FREIGHTER_PREVIEW_X + 1.32, -24.24 + itemLift('amber'), 2.8] as const, taken: false },
      ];
      session.contract = 'C';
      session.screen = 'dive';
      session.explored = new Set();
      mapOpen = false;
      Object.assign(state, dive, {
        yaw: 0, pitch: -0.18, bagOpen: false, message: '', station: null, gallery: null, roomLab: false, inspectLab: true,
        nightVision: new URLSearchParams(search).get('nv') === '1',
      });
      alert = null;
      session.dive = state;
      teleport([FREIGHTER_PREVIEW_X, -23.4, 2.2]);
      drain();
      syncStage();
    }
    /** 丢弃与开箱验收场（?drop-lab）：平坦甲板 + 小货匣/储物柜/铜箱 + 地面散件，不限氧气。 */
    function enterDropLab(search = ''): void {
      pauseOpen = false;
      const dive = createDive(TUNING.seed, {
        contract: 'C', safetyBox: true, oxygenSeconds: 9999, kits: 3,
        loadout: ['fixed:crowbar', 'product:lance', 'fixed:harpoon', 'product:shotgun', 'product:saw', 'product:shockMine', 'product:repair', 'product:shellPack'],
      });
      const deckY = -25;
      dive.containers = [
        { id: 'drop-lab-small', kind: 'small', pos: [FREIGHTER_PREVIEW_X - 1.4, deckY, 5.4], level: 1, zone: '测试甲板', test: true, opening: createOpening(), contents: [plain('watch')], lid: 0 },
        { id: 'drop-lab-locker', kind: 'locker', pos: [FREIGHTER_PREVIEW_X, deckY, 5.4], level: 1, zone: '测试甲板', test: true, opening: createOpening(), contents: [plain('knife'), plain('chip')], lid: 0 },
        { id: 'drop-lab-bronze', kind: 'bronze', pos: [FREIGHTER_PREVIEW_X + 1.4, deckY, 5.4], level: 1, zone: '测试甲板', test: true, opening: createOpening(), contents: [plain('amber'), plain('porcelain')], lid: 0 },
      ];
      dive.ground = [
        { ...plain('watch'), uid: 'drop-lab-watch', pos: [FREIGHTER_PREVIEW_X - 0.8, deckY + itemLift('watch'), 4.4], taken: false },
        { ...plain('knife'), uid: 'drop-lab-knife', pos: [FREIGHTER_PREVIEW_X + 0.8, deckY + itemLift('knife'), 4.4], taken: false },
      ];
      session.contract = 'C';
      session.screen = 'dive';
      session.explored = new Set();
      mapOpen = false;
      Object.assign(state, dive, {
        yaw: Math.PI, pitch: -0.15, bagOpen: false, message: '', station: null, gallery: null, roomLab: false, inspectLab: true,
        nightVision: new URLSearchParams(search).get('nv') !== '0',
      });
      alert = null;
      session.dive = state;
      teleport([FREIGHTER_PREVIEW_X, deckY + TUNING.playerRadius, 3.8]);
      drain();
      syncStage();
    }
    /** 直接选合同出发（测试与调试入口）。 */
    function begin(contract: ContractId): boolean {
      if (!startDive(session, contract)) return false;
      enterDive();
      return true;
    }
    /** 体素样张预览（美术定稿用）：保留完整操控，不计氧气、不推进引导、不动存档。 */
    function enterGallery(stop: GalleryStop): boolean {
      if (session.screen !== 'base' || session.panel) return false;
      Object.assign(state, { gallery: stop, roomLab: false, yaw: 0, pitch: -0.15, bagOpen: false, station: null });
      teleport(galleryLayout(stop).spawn);
      drain();
      syncStage();
      return true;
    }
    function enterRoomLab(stop = 0) {
      if (session.screen !== 'base' || session.panel) return;
      const labMode = new URLSearchParams(state.roomLabSearch).get('room-lab');
      if (labMode === 'lobby') {
        lobbyPreview = true;
        lobbyStationIndex = Math.max(0, Object.keys(LOBBY_CAMERAS).indexOf(
          new URLSearchParams(state.roomLabSearch).get('station') ?? 'hub',
        ));
        Object.assign(state, { roomLab:false, gallery:null, nightVision:false, bagOpen:false, station:null });
        drain();
        syncStage();
        return;
      }
      if (labMode === 'combat' || labMode === 'arena' || labMode === 'ai') {
        if (!lab) {
          if(labMode==='ai'){
            const labParams=new URLSearchParams(state.roomLabSearch);
            const seed=labParams.get('seed');
            const n=seed===null?TUNING.seed:Number(seed);
            if(!Number.isSafeInteger(n))throw new Error('Invalid room-lab seed');
            lab=arena=createShipArena(shipGallery(shipLayout(n)),labParams.get('ai-debug')==='1');state.roomLabSeed=n;
          }else if (labMode === 'arena') lab = arena = createArena(ARENA_LAYOUT);
          else lab = createCombatSandbox(COMBAT_LAYOUT);
          world.insertResource('salvage/combat-lab', lab);
        }
        Object.assign(state, { roomLab:true, gallery:'deep', yaw:labMode==='ai'?-Math.PI/2:0, pitch:0, bagOpen:false, station:null });
        teleport(lab.position);
        drain();
        syncStage();
        return;
      }
      const { eye, look } = LAB_VIEWS[stop], dx = look[0] - eye[0], dz = look[2] - eye[2];
      Object.assign(state, {
        roomLab: true, gallery: 'deep', yaw: Math.atan2(dx, -dz),
        pitch: Math.atan2(look[1] - eye[1], Math.hypot(dx, dz)),
        bagOpen: false, station: null,
      });
      teleport([LAB_ORIGIN[0] + eye[0], LAB_ORIGIN[1] + eye[1], LAB_ORIGIN[2] + eye[2]]);
      drain();
      syncStage();
    }
    function toHub(): void {
      tutorialTool = undefined;
      mapOpen = false;
      lobbyPreview = false;
      delete state.lobbyCameraRequest;
      delete state.lobbyTreasureSpin;
      delete state.lobbyTreasureSettled;
      releaseResultBackdrop();
      if (lab) {
        world.removeResource('salvage/combat-lab');
        for (const body of targetBodies.values()) world.despawn(body).unwrap();
        targetBodies.clear();
        lab = arena = undefined;
      }
      state.fovCue = { mode: 'normal', charge: 0 };
      pauseOpen = false;
      for (const body of targetBodies.values()) world.despawn(body).unwrap();
      targetBodies.clear();
      Object.assign(state, {
        yaw: 0, pitch: 0, bagOpen: false, station: null, gallery: null, roomLab: false, inspectLab: false,
        tutorialMode: false, tutorialScene: undefined, extractionPoint: undefined, waypoints: undefined,
        tutorialGates: undefined,
        nightVision: false,
      });
      teleport(HUB_SPAWN);
      drain();
      syncStage();
    }

    let alert: { code: HubAlert; left: number } | null = null;
    let loaded = false;
    let sceneCamera: SceneCameraPhase | undefined;
    let startSequence = 0;
    let newGameSequence = 0;
    const params = previewParams(globalThis.location?.search);
    const search = params.toString();
    const state: SalvagePlayer = Object.assign(session.dive, {
      entity: fixedEntity, yaw: 0, pitch: 0,
      position: HUB_SPAWN as readonly [number, number, number], bagOpen: false, pointerLocked: false, message: '',
      fovCue: { mode: 'normal', charge: 0 } as SalvagePlayer['fovCue'],
      station: null as StationId | null, alert: null as string | null, gallery: null as GalleryStop | null,
      roomLab: false, roomLabSeed: 0, roomLabSearch: search, nightVision: params.get('nv') === '1', session, begin,
      desiredStage, sceneMode: 'none' as SceneMode, sceneReady: fixedEntity !== null, sceneFailed: false,
      setLobbyStation(index: number) {
        lobbyStationIndex = index;
        lobbyStationSeq++;
        delete state.lobbyCameraRequest;
        send();
      },
      sceneLoadProgress: 0, sceneLoadStage: '',
      reportLoadProgress(progress: number, stage = state.sceneLoadStage) {
        if (state.sceneMode === 'none' || state.sceneMode !== desiredStage()) return;
        const next = Math.min(100, Math.max(0, Math.round(progress)));
        if (next < state.sceneLoadProgress || (next === state.sceneLoadProgress && stage === state.sceneLoadStage)) return;
        state.sceneLoadProgress = next;
        state.sceneLoadStage = stage;
        send();
      },
      bindSceneEntity(mode: SceneMode, entity: SalvagePlayer['entity'], failed = false) {
        sceneCamera = entity !== null && mode !== 'none' && (mode !== 'dive' || !state.diveWarmupRequested)
          ? 'ready' : undefined;
        state.sceneMode = mode;
        state.sceneReady = entity !== null;
        state.sceneFailed = failed;
        state.entity = entity;
        pendingTeleport = false;
        if (entity !== null) teleport(state.position);
        else {
          state.sceneLoadProgress = 0;
          state.sceneLoadStage = '';
          drain();
        }
        syncGate();
        if (entity !== null && state.sceneLoadProgress < 85) {
          state.reportLoadProgress(85, mode === 'lobby'
            ? 'LOADING // 正在渲染作业平台' : 'LOADING // 正在预热海底光影');
        } else send();
      },
    });

    const projection = () => {
      const chart = diving() && !state.tutorialMode ? publicChart(session.explored, state.position, shipVariant(session.dive.contract)) : null;
      return {
        ...publicSession(session, { diveAttempt: tutorialAttempt, waypointStage, signals: tutorialSignals,
          waveState: state.tutorialScene ? tutorialWaveState(state.tutorialScene.encounter) : 'idle' }),
        position: [...state.position], yaw: state.yaw, pitch: state.pitch,
        bagOpen: state.bagOpen, mapOpen, pauseOpen, pointerLocked: state.pointerLocked, message: state.message,
        station: state.station, alert: alert?.code ?? null, gallery: lobbyPreview ? 'deep' : state.gallery,
        ...(lobbyPreview || state.sceneMode === 'lobby'
          ? { lobbyPreview, lobbyStationIndex, lobbyStationSeq, lobbyTreasureSettled: state.lobbyTreasureSettled } : {}),
        roomLab: state.roomLab, roomLabSeed: state.roomLabSeed, nightVision: state.nightVision,
        extractionPoint: state.extractionPoint ? [...state.extractionPoint] : null,
        waypoints: state.waypoints ? state.waypoints.map(w => ({ id: w.id, ...(w.label !== undefined ? { label: w.label } : {}), pos: [...w.pos] })) : [],
        tutorialMode: Boolean(state.tutorialMode), tutorialAttempt,
        extractionMeters: diving() ? extractionDistance(state.position, state.extractionPoint) : null,
        combatLab: arena ? arenaHud(arena) : lab ? combatHud(lab) : null,
        diveStun: diving() ? state.combat.stun : 0,
        sceneMode: state.sceneMode, sceneReady: state.sceneReady, sceneFailed: state.sceneFailed,
        ...(sceneCamera ? { sceneCamera } : {}),
        diveWarmupRequested: state.diveWarmupRequested === true,
        sceneLoadProgress: state.sceneLoadProgress, sceneLoadStage: state.sceneLoadStage,
        chart,
        mapMonsters: chart ? state.combat.targets
          .filter(m => m.hp > 0 && canSenseChartMonster(state.position, m.pos, chart.deck))
          .map(m => ({ id: m.id, pos: [...m.pos] })) : [],
        saveLoaded: loaded, startSequence, newGameSequence, save: toSave(session),
      };
    };
    const seedDamagedDemo = (s: typeof session) => {
      const bay = s.company.equipment;
      bay.instances = {
        'fixed:crowbar': createFullInstance('crowbar'),
        'fixed:harpoon': { id: 'harpoon', ammo: 10 },
        'inst:shotgun:1': { id: 'shotgun', ammo: 5 },
        'inst:repair:2': { id: 'repair', uses: 3 },
        'inst:goggles:3': { id: 'goggles', seconds: 240 },
      };
      bay.carried[2] = 'inst:shotgun:1';
      bay.carried[3] = 'inst:repair:2';
      bay.carried[4] = 'inst:goggles:3';
      bay.owned = { ...bay.owned, shotgun: 1 };
      bay.nextInstanceId = 4;
      s.company.kits = 1;
    };
    const send = () => host.port?.postMessage({ channel: 'salvage/state', ...projection() });

    const renderScale = { maxRenderShortSide: 1080 };
    const syncCameraViews = () => {
      if (world.components.resolve(CameraView.name) !== CameraView) return;
      const entities = Array.from(world.query({ with: [CameraView] }).unwrap(), row => row.entity);
      for (const entity of entities) {
        world.set(entity, CameraView, { maxRenderShortSide: renderScale.maxRenderShortSide }).unwrap();
      }
    };

    ctx.effect(function* () {
      yield ctx.provide('salvagePlayer', state);
      world.insertResource('salvage/player', state);
      yield () => world.removeResource('salvage/player');
      world.insertResource('salvage/render-scale', renderScale);
      yield () => world.removeResource('salvage/render-scale');
      world.insertResource(DIVE_CAMERA_PHASE, (phase: SceneCameraPhase) => {
        if (state.sceneMode !== 'dive' || !state.sceneReady) return;
        sceneCamera = phase;
        if (phase === 'ready') state.diveWarmupRequested = false;
        send();
      });
      yield () => world.removeResource(DIVE_CAMERA_PHASE);
      syncGate();
      yield () => clearResultBackdropTimer();
      yield () => host.setPointerLockAllowed?.(false);
      // 调试与取景入口（`forgeax dev eval` 里用 world.getResource('salvage/debug')）
      world.insertResource('salvage/debug', {
        gallery: enterGallery, begin,
        leavePreview: () => { if (freePreview()) { toHub(); send(); } },
        place: (pos: readonly [number, number, number], yaw: number, pitch: number) => { teleport(pos); Object.assign(state, { yaw, pitch }); },
      });
      yield () => world.removeResource('salvage/debug');
      yield () => {
        if (lab) world.removeResource('salvage/combat-lab');
        for (const body of targetBodies.values()) world.despawn(body).unwrap();
      };

      let frame = sampleInput(world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY), false);
      if (params.has('inspect-lab')) enterInspectLab(search);
      else if (params.has('drop-lab')) enterDropLab(search);
      else if (params.has('tutorial-lab')) enterTutorialDive(search);
      else if (params.has('room-lab')) enterRoomLab();
      else if (params.has('gallery')) enterGallery('deep');
      if (freePreview() || state.inspectLab) enterSavedGame(session);
      let hudAge = 0;

      const receive = (e: MessageEvent) => {
        const data = e.data;
        if (data?.channel !== 'salvage/ui') return;
        if (data.action === 'dive-warmup-finished') {
          state.diveWarmupRequested = false;
          return;
        }
        if (data.action === 'render-scale') {
          const value = data.maxRenderShortSide;
          if (value === 720 || value === 1080 || value === 0) {
            renderScale.maxRenderShortSide = value;
            syncCameraViews();
          }
          return;
        }
        if (data.action === 'audio-volume') {
          setAudioVolume(world, data.audio);
          return;
        }
        if (data.action === 'audio-play' && typeof data.id === 'string' && Object.hasOwn(SOUNDS, data.id)) {
          playUiSound(world, data.id as SoundId, typeof data.rate === 'number' ? data.rate : 1);
          return;
        }
        if (data.action === 'audio-loop' && typeof data.key === 'string') {
          const id = typeof data.id === 'string' && Object.hasOwn(SOUNDS, data.id) ? (data.id as SoundId) : null;
          setLoopSound(world, data.key, id, { volume: typeof data.volume === 'number' ? data.volume : 1 });
          return;
        }
        if (data.action === 'lobby-camera') {
          if ((!lobbyPreview && state.sceneMode !== 'lobby') || !state.sceneReady || !lobbyStationSeq || data.stationSeq !== lobbyStationSeq
            || !isLobbyRoute(data.target) || !Number.isFinite(data.startMs) || data.startMs > lobbyCameraNow()) return;
          const prev = state.lobbyCameraRequest;
          if (prev && data.startMs < prev.startMs) return;
          const tween = createLobbyCameraTween(LOBBY_STATIONS[lobbyStationIndex], data.target, data.startMs, prev);
          if (tween) state.lobbyCameraRequest = data.instant === true && data.target !== 'launch' ? { ...tween, durationMs: 0 } : tween;
          return;
        }
        if (data.action === 'lobby-preview-reset' || data.action === 'lobby-camera-reset') {
          if ((data.action === 'lobby-preview-reset' ? lobbyPreview : state.sceneMode === 'lobby')
            && data.stationSeq === lobbyStationSeq && state.lobbyCameraRequest?.toStation === 'launch') {
            state.lobbyResetRequested = true;
          }
          return;
        }
        if (lobbyPreview && !['load', 'refresh-board', 'treasure-draw', 'potential-upgrade', 'potential-equip',
          'profile-update', 'profile-claim'].includes(data.action)
          && !(typeof data.action === 'string' && data.action.startsWith('equipment-'))) return;
        if (data.action === 'accept' && CONTRACT_ORDER.includes(data.contract)) acceptContract(session, data.contract, 'profile');
        else if (data.action === 'refresh-board') refreshBoard(session);
        else if (data.action === 'set-skip-tutorial' && typeof data.value === 'boolean') {
          setSkipTutorial(session, data.value);
        }
        else if (data.action === 'contract-guide-seen') markContractGuideSeen(session);
        else if (data.action === 'tutorial-complete' && session.tutorialPhase === 'lobby_outro') completeTutorial(session);
        else if (data.action === 'tutorial-gate' && diving() && state.tutorialGates) {
          const patch = data.gates && typeof data.gates === 'object' ? data.gates : data;
          for (const key of TUTORIAL_GATE_KEYS) {
            if (typeof patch[key] === 'boolean') state.tutorialGates[key] = patch[key];
          }
          if (typeof patch.allowWeapons === 'boolean') {
            for (const key of ['allowAttack', 'allowSwitch', 'allowInspect'] as const) {
              if (typeof patch[key] !== 'boolean') state.tutorialGates[key] = patch.allowWeapons;
            }
          }
          if (!state.tutorialGates.allowBag && state.bagOpen) state.bagOpen = false;
          frame = sampleInput(world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY), false);
          drain();
        }
        else if (data.action === 'tutorial-waypoint' && diving() && state.tutorialGates && isTutorialWaypointStage(data.stage)) {
          waypointStage = data.stage;
          const wp = tutorialFlowWaypoint(waypointStage);
          state.waypoints = wp ? [{ id: wp.id, pos: wp.pos }] : [];
        }
        else if (data.action === 'tutorial-spawn-crab' && diving() && state.tutorialGates && state.tutorialScene) {
          spawnTutorialCrab(state.tutorialScene, state.combat as unknown as ArenaSandbox);
        }
        else if (data.action === 'tutorial-select-slot' && diving() && state.tutorialGates
          && Number.isInteger(data.slot) && state.loadout?.[data.slot]) tutorialTool = data.slot;
        else if (data.action === 'potential-upgrade' || data.action === 'potential-equip') {
          const result = applyPotentialCommand(session, data);
          if (result?.ok === false) host.port?.postMessage({ channel: 'salvage/potential-rejected', result });
        }
        else if (data.action === 'treasure-draw') {
          const result = applyTreasureCommand(session, data);
          if (result?.ok === false) host.port?.postMessage({ channel: 'salvage/treasure-rejected', code: result.code });
          else if ((lobbyPreview || state.sceneMode === 'lobby') && result?.ok) state.lobbyTreasureSpin = result.batch.batchId;
        }
        else if (data.action === 'select-offer' && typeof data.offerId === 'string') {
          alert = selectOffer(session, data.offerId) ? null : { code: 'cannotAfford', left: TUNING.noticeSeconds };
        } else if (data.action === 'launch') {
          const start = () => {
            state.diveWarmupRequested = data.warmup === true;
            enterDive();
          };
          if (typeof data.offerId === 'string') {
            if (launch(session, data.offerId)) start();
            else alert = { code: 'cannotAfford', left: TUNING.noticeSeconds };
          } else {
            const requested = CONTRACT_ORDER.includes(data.contract);
            const ready = requested ? acceptContract(session, data.contract, 'profile') : session.contract !== null;
            if (ready && launch(session, undefined, 'profile')) start();
            else alert = { code: requested || ready ? 'cannotAfford' : 'noContract', left: TUNING.noticeSeconds };
          }
        } else if (data.action === 'cancel-launch' && state.sceneFailed && cancelFailedLaunch(session)) {
          state.sceneFailed = false;
          toHub();
        } else if (data.action === 'abort' && diving() && !state.tutorialGates) {
          if (abortDive(session)) { activateResultBackdrop(); state.bagOpen = false; pauseOpen = false; mapOpen = false; drain(); }
        } else if (data.action === 'result-vfx' && session.screen === 'result' && resultBackdropActive) {
          if (data.outcome === 'success' || data.outcome === 'rescue' || data.outcome === 'clear') {
            state.resultVfxCue = { id: ++resultVfxSeq, outcome: data.outcome };
            state.resultShake = data.outcome === 'rescue' ? { amp: 0.30, left: 0.26, dur: 0.26 } : null;
          }
          return;
        } else if (data.action === 'result-release-scene') releaseResultBackdrop();
        else if (data.action === 'pause' && diving()) { pauseOpen = true; mapOpen = false; }
        else if (data.action === 'close-map') mapOpen = false;
        else if ((data.action === 'toggle-map' || data.action === 'open-map')
            && diving() && stageAvailable() && !pauseOpen && !state.bagOpen) {
          mapOpen = data.action === 'open-map' || !mapOpen;
          if (mapOpen) cancelInspect(state.combat);
        }
        else if (data.action === 'resume' && diving()) pauseOpen = false;
        else if (data.action === 'toggle-bag' && diving() && !pauseOpen && !mapOpen && state.tutorialGates?.allowBag !== false) {
          state.bagOpen = !state.bagOpen;
          if (state.tutorialGates) tutorialSignals[state.bagOpen ? 'openedBag' : 'closedBag']++;
          if (state.bagOpen) cancelInspect(state.combat);
        }
        else if (data.action === 'inspect-item' && state.bagOpen && diving() && typeof data.index === 'number') {
          if (inspectCollectible(state, data.index)) {
            state.bagOpen = false;
            if (state.tutorialGates) tutorialSignals.closedBag++;
            drain();
          }
        }
        else if (data.action === 'inspect-tool' && state.bagOpen && diving() && typeof data.index === 'number') {
          if (inspectLoadoutTool(state, data.index)) {
            state.bagOpen = false;
            if (state.tutorialGates) {
              tutorialSignals.closedBag++;
              tutorialSignals.inspectedWeapon++;
            }
            drain();
          }
        }
        else if (data.action === 'panel' && (data.panel === 'board' || data.panel === 'gear')) openPanel(session, data.panel);
        else if (data.action === 'upgrade' && Object.hasOwn(UPGRADES, data.id)) purchaseUpgrade(session, data.id);
        else if (data.action === 'kit') purchaseKit(session);
        else if (typeof data.action === 'string' && data.action.startsWith('equipment-')) applyEquipmentCommand(session, data);
        else if (data.action === 'profile-update' || data.action === 'profile-claim') applyProfileCommand(session, data);
        else if (data.action === 'safety-store' && state.bagOpen && diving() && typeof data.index === 'number') storeInSafetyBox(state, data.index);
        else if (data.action === 'safety-remove' && state.bagOpen && diving()) removeFromSafetyBox(state);
        else if (data.action === 'swap-loadout' && state.bagOpen && diving() && typeof data.from === 'number' && typeof data.to === 'number') {
          swapLoadoutSlots(state, data.from, data.to);
        }
        else if (data.action === 'close') closePanel(session);
        else if ((data.action === 'leave-lobby' || data.action === 'return-title') && session.screen === 'base') {
          formalLobby = false;
          session.enteredGame = false;
          session.pendingSkipTutorial = session.skipTutorial;
          closePanel(session);
        }
        else if (data.action === 'start' && canEditSkipTutorial(session)) {
          enterSavedGame(session);
          startSequence++;
          formalLobby = true;
        }
        else if (data.action === 'new-game' && loaded && canEditSkipTutorial(session)) {
          const mode = data.mode === 'fast' ? 'fast' : 'normal';
          const fresh = createNewGame(TUNING.seed, mode, session.pendingSkipTutorial);
          Object.assign(session, fresh, { dive: state });
          Object.assign(state, fresh.dive, { message: '', alert: null, tutorialMode: false, tutorialScene: undefined, extractionPoint: undefined, waypoints: undefined, nightVision: false });
          alert = null;
          tutorialAttempt = 0;
          tutorialSignals = createTutorialSignals();
          newGameSequence++;
          formalLobby = true;
          toHub();
        }
        else if (data.action === 'base') {
          if (returnToBase(session, 'profile')) { formalLobby = true; toHub(); }
          else if (freePreview()) toHub();
        }
        else if (data.action === 'repay' && typeof data.amount === 'number') repayLoan(session, data.amount);
        else if (data.action === 'tutorial-select-loot'
          && state.tutorialGates && diving() && state.bagOpen && typeof data.index === 'number' && state.bag.items[data.index]) {
          tutorialSignals.selectedLoot++;
        }
        else if (data.action === 'drop' && typeof data.index === 'number' && diving() && state.tutorialGates?.allowDiscard !== false) {
          if (world.hasResource('PhysicsWorld')) {
            const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
            state.combat.layout.traceWall = (pos, d) => {
              const length = Math.hypot(...d);
              if (!length) return Infinity;
              const hit = pw.raycast(vec3.create(...pos), vec3.create(d[0] / length, d[1] / length, d[2] / length), length, 0xffff_0001);
              return hit ? hit.timeOfImpact / length : Infinity;
            };
          }
          dropItem(state, data.index, state.position);
        }
        else if (data.action === 'gallery' && !state.gallery) enterGallery('deep');
        else if (data.action === 'inspect-lab' && !state.inspectLab) {
          enterInspectLab(typeof data.search === 'string' ? data.search : '');
        }
        else if (data.action === 'drop-lab' && !state.inspectLab) {
          enterDropLab(typeof data.search === 'string' ? data.search : '');
        }
        else if (data.action === 'tutorial-lab' && !state.tutorialMode) {
          enterTutorialDive(typeof data.search === 'string' ? data.search : '');
        }
        else if (data.action === 'room-lab' && !state.roomLab && !lobbyPreview) {
          const search = typeof data.search === 'string' ? data.search : '';
          state.roomLabSearch = search;
          if (new URLSearchParams(search).get('nv') === '1') state.nightVision = true;
          enterRoomLab();
        } else if (data.action === 'load' && !loaded) {
          loaded = true;
          if (data.testAccount === true) {
            applyTestAccountPreset(session);
            session.tutorialDone = true;
            session.tutorialPhase = 'done';
          } else if (data.mode === 'fast' || data.mode === 'normal') {
            setSessionGameMode(session, data.mode);
            if (data.damaged) seedDamagedDemo(session);
          } else {
            applySave(session, data.save);
          }
        }
        syncStage();
        send();
      };
      host.port?.addEventListener('message', receive);
      host.port?.start();
      yield () => host.port?.removeEventListener('message', receive);

      world.addSystem(Update, {
        name: 'salvage-input', after: [FRAME_START_SCAN_SYSTEM_NAME], before: [FixedUpdate], queries: [],
        fn() {
          const input = world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY);
          if (state.ship && diving() && state.sceneReady) updateShipResidents(state.ship, state.position);
          const acquiredLock = !state.pointerLocked && input.mouse.pointerLocked;
          state.pointerLocked = input.mouse.pointerLocked;
          // 锁定帧可能还带着点回画面的左键；若仍按住，连同它的松开也跳过。
          const suppressAttack = acquiredLock || suppressHeldAttack;
          suppressHeldAttack = state.pointerLocked && suppressAttack && input.mouse.button(0);
          const gates = state.tutorialGates;
          if (stageAvailable() && (input.keyboard.justPressedCode('Tab') || input.keyboard.justPressedCode('KeyI')) && diving() && !pauseOpen && !mapOpen && gates?.allowBag !== false) {
            state.bagOpen = !state.bagOpen;
            if (gates) tutorialSignals[state.bagOpen ? 'openedBag' : 'closedBag']++;
            if (state.bagOpen) cancelInspect(state.combat);
            hudAge = TUNING.hudInterval;
          }
          if (input.keyboard.justPressedCode('KeyN') && (state.roomLab || state.gallery || diving())
            && (!gates || (!pauseOpen && !state.bagOpen && gates.allowNv))) {
            const previousNv = state.nightVisionActive;
            if (diving() && !state.inspectLab && (!state.tutorialMode || gates)) {
              if (toggleDiveNightVision(state)) {
                state.nightVision = state.nightVisionActive;
                playUiSound(world, 'nv-toggle');
              }
            } else {
              state.nightVision = !state.nightVision;
              if (state.tutorialMode && state.hasNightVision && state.nightVisionSeconds > 0) {
                state.nightVisionActive = state.nightVision;
              }
              playUiSound(world, 'nv-toggle');
            }
            if (gates && state.nightVisionActive !== previousNv) tutorialSignals.toggledNv++;
          }
          if (lab) {
            for (let i=1;i<=8;i++) if(input.keyboard.justPressedCode('Digit'+i)) labSlot=i;
            const enabled=active();
            labEdges.dash.push(enabled && input.keyboard.justPressedCode('KeyE'));
            labEdges.hurt.push(enabled && input.keyboard.justPressedCode('KeyH'));
            labEdges.reset.push(input.keyboard.justPressedCode('KeyT'));
            if (arena) {
              for (let i=1;i<=6;i++) if(input.keyboard.justPressedCode('F'+i)) arenaSpawn=i;
              arenaToggle.push(input.keyboard.justPressedCode('KeyK'));
              arenaDebugToggle.push(input.keyboard.justPressedCode('F8'));
            }
          } else if (state.roomLab) {
            if(params.get('room-lab')!=='lobby') for (let i = 0; i < LAB_VIEWS.length; i++) if (input.keyboard.justPressedCode(`Digit${i + 1}`)) enterRoomLab(i);
          } else if (state.gallery) {
            if (input.keyboard.justPressedCode('Digit1')) enterGallery('shallow');
            else if (input.keyboard.justPressedCode('Digit2')) enterGallery('deep');
            else if (input.keyboard.justPressedCode('Digit3')) enterRoomLab();
          }
          if (session.panel && input.keyboard.justPressedCode('Escape')) closePanel(session);
          const enabled = active();
          frame = sampleInput(input, enabled, suppressAttack);
          if (gates) {
            if (!gates.allowMove) frame.forward = frame.right = 0;
            if (!gates.allowVertical) frame.up = 0;
            if (!gates.allowSprint) frame.sprint = false;
            if (!gates.allowAttack) frame.attack = frame.attackHeld = frame.attackReleased = false;
            if (!gates.allowSwitch) {
              frame.toolSlot = undefined;
              frame.wheelStep = 0;
            }
            if (!gates.allowWeapons || !gates.allowKeyboard) frame.reload = frame.dash = false;
            if (!gates.allowInspect) frame.inspect = false;
            if (!gates.allowInteract) {
              frame.interact = frame.pressed = frame.takeAll = false;
              frame.pickupStep = 0;
              if (gates.allowExtract && enabled) frame.pressed = input.keyboard.justPressedCode('KeyF');
            }
            const pressed = (...codes: string[]) => codes.some(code => input.keyboard.justPressedCode(code));
            if (gates.allowMove && enabled && pressed('KeyW', 'KeyA', 'KeyS', 'KeyD')) tutorialSignals.movedWasd++;
            if (gates.allowVertical && enabled && pressed('Space', 'KeyC')) tutorialSignals.verticalMove++;
          }
          if (!enabled || acquiredLock) {
            attackLatch.consume();
            releaseLatch.consume();
          }
          if (!lab) fLatch.push(frame.pressed);
          gLatch.push(frame.takeAll);
          attackLatch.push(frame.attack);
          reloadLatch.push(frame.reload);
          inspectLatch.push(frame.inspect);
          dashLatch.push(frame.dash);
          releaseLatch.push(frame.attackReleased);
          wheelLatch += frame.wheelStep;
          if (frame.toolSlot !== undefined) pendingTool = frame.toolSlot;
          if (frame.pickupStep !== 0) pickupStepLatch += frame.pickupStep;
          if (enabled) {
            const { x, y } = input.mouse.movementDelta;
            // 眩晕期间只保留慢速视角微动（防晕 3D），移动与开火由沙盒锁定。
            const daze = (lab ?? state.combat).stun > 0 ? 0.25 : 1;
            const next = turnLook(state.yaw, state.pitch, x * daze, y * daze);
            if (gates && (state.yaw !== next.yaw || state.pitch !== next.pitch)) tutorialSignals.lookMoved++;
            Object.assign(state, next);
          }
          syncStage();
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-input').unwrap();

      world.addSystem(FixedUpdate, {
        name: 'salvage-swim', after: ['physicsSyncBackend'], before: ['physicsStepSimulation'], queries: [],
        fn() {
          const dt = world.getResource(FixedTime).delta;
          const entity = stageAvailable() ? state.entity : null;
          let sprinting = false;
          if (entity !== null) {
            const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
            if (pw.hasBody(entity)) {
              if (pendingTeleport) {
                pw.teleport(entity, vec3.create(...state.position));
                pendingTeleport = false;
              }
              const readPosition = () => Array.from(world.get(entity, Transform).unwrap().pos) as [number, number, number];
              if (lab) {
                const labInput={...frame, yaw:state.yaw, pitch:state.pitch, held:frame.attackHeld, pressed:attackLatch.consume(),
                  released:releaseLatch.consume(), dash:labEdges.dash.consume(), hurt:labEdges.hurt.consume(),
                  reset:labEdges.reset.consume(), reload:reloadLatch.consume(), inspect:inspectLatch.consume(), slot:labSlot};
                if (arena) stepMonsterArena(arena,{...labInput, spawn:arenaSpawn, toggleMode:arenaToggle.consume(), toggleDebug:arenaDebugToggle.consume()},dt);
                else stepCombatSandbox(lab,labInput,dt);
                labSlot=undefined; arenaSpawn=undefined;
                state.fovCue = lab.rush?.kind === 'dash'
                  ? { mode: 'dash', charge: 0 }
                  : lab.tool === 'lance' && lab.charging
                  ? { mode: 'charge', charge: lab.charge }
                  : lab.sawing
                    ? { mode: 'saw', charge: 0 }
                    : { mode: 'normal', charge: 0 };
                teleport(lab.position);
                const live=new Set(lab.targets.map(t=>t.id));
                for (const [id,body] of targetBodies) if(!live.has(id)){world.despawn(body).unwrap();targetBodies.delete(id);}
                for (const t of lab.targets) {
                  const body=targetBodies.get(t.id);
                  if(t.hp<=0) {
                    if(body!==undefined){world.despawn(body).unwrap();targetBodies.delete(t.id);}
                  } else if(body===undefined) {
                    targetBodies.set(t.id,world.spawn({component:Transform,data:{pos:[...t.pos]}},
                      {component:RigidBody,data:{type:RigidBodyTypeValue.kinematic}},
                      {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:t.size.map(v=>v/2)}}).unwrap());
                  } else world.set(body,Transform,{pos:[...t.pos]}).unwrap();
                }
                drain();
                if((hudAge+=dt)>=TUNING.hudInterval){send();hudAge=0;}
                return;
              }
              if (freePreview()) {
                const delta = swimDelta(state.yaw, state.pitch, frame, 0, dt * 2, state.capacityKg);
                pw.moveAndSlide(entity, vec3.create(...delta));
                state.position = readPosition();
                drain();
                if ((hudAge += dt) >= TUNING.hudInterval) { send(); hudAge = 0; }
                return;
              }
              if (state.phase === 'failure' && (session.screen === 'dive' || resultBackdropActive)) {
                stepDiveAfterFailure(state, state.position, dt);
                if (state.tutorialMode && session.screen === 'dive' && (tutorialRestartLeft -= dt) <= 0) {
                  enterTutorialDive(tutorialSearch, Boolean(state.tutorialGates?.deathCheckpointActive && checkpointKit),
                    session.tutorialPhase === 'underwater');
                  hudAge = TUNING.hudInterval;
                }
              }
              if (diving() && !pauseOpen) {
                const combat = state.combat;
                const stunned = combat.stun > 0;
                const sprint = !stunned && frame.sprint && canSprint(state);
                const moving = !stunned && (frame.forward !== 0 || frame.right !== 0 || frame.up !== 0);
                const gates = state.tutorialGates;
                if (!state.tutorialMode) combat.layout.traceWall = (pos, d) => {
                  const length = Math.hypot(...d);
                  if (!length) return Infinity;
                  const hit = pw.raycast(vec3.create(...pos), vec3.create(d[0]/length,d[1]/length,d[2]/length), length, 0xffff_0001);
                  return hit ? hit.timeOfImpact / length : Infinity;
                };
                const speed = combat.rush ? 0 : combat.charging || combat.sawing ? ARSENAL.saw.moveScale : 1;
                const delta = swimDelta(state.yaw, state.pitch, { ...frame, sprint }, bagKg(state.bag),
                  dt * speed * state.potentialModifiers.swimSpeedMultiplier, state.capacityKg);
                if (!stunned && (!state.freighterMoveReady || state.freighterMoveReady(delta))) {
                  pw.moveAndSlide(entity, vec3.create(...delta));
                }
                state.position = readPosition();
                recordDiveDepth(session, state.position[1]);
                const interactPressed = fLatch.consume(), takeAll = gLatch.consume();
                const target = active() ? targetAt(state, state.position, state.yaw, state.pitch) : null;
                const pressed = interactPressed && !stunned && (!gates || gates.allowInteract || target?.type === 'boat');
                const toggleDoor: ReturnType<typeof createFreighterStream>['toggleDoor'] | undefined = state.toggleFreighterDoor;
                if (state.tutorialScene) {
                  const scene = state.tutorialScene;
                  if (pressed && active() && !target && toggleTutorialDoor(scene, state.position)) {
                    playSpatialSound(world, scene.doorOpen ? 'door-open' : 'door-close', TUTORIAL_DOOR);
                  }
                  stepTutorialDoor(scene, dt);
                } else if (pressed && active() && !target) toggleDoor?.(state.redDoors);
                const redDoor = pressed && target?.type === 'red-door'
                  ? state.redDoors.find(door => door.id === target.id && door.locked) : undefined;
                let tool = tutorialTool ?? pendingTool, pickupStep = pickupStepLatch;
                tutorialTool = undefined;
                const wheel = wheelLatch !== 0;
                if (wheelLatch) {
                  if (nearbyGroundItems(state, state.position).length) pickupStep += wheelLatch;
                  else if (tool === undefined) tool = ((state.activeSlot + wheelLatch) % 4 + 4) % 4;
                }
                pendingTool = undefined; pickupStepLatch = 0; wheelLatch = 0;
                const attack = attackLatch.consume();
                const inspect = inspectLatch.consume();
                sprinting = sprint && moving;
                const wasSprinting = state.fovCue?.mode === 'sprint';
                const slotBefore = state.activeSlot, shotsBefore = combat.shotCount, inspectBefore = combat.inspect;
                const nvBefore = state.nightVisionActive;
                const prevSelected = state.selectedPickupUid;
                stepDive(state, dt, state.position, target, frame.interact, pressed, {
                  takeAll, sprinting, moving, attack, attackHeld: frame.attackHeld, attackReleased: releaseLatch.consume(),
                  reload: reloadLatch.consume(), inspect,
                  dash: dashLatch.consume() && ((state.tutorialMode && !gates) || session.company.potential.equippedActive === 'surge'),
                  wheel, bagOpen: state.bagOpen,
                  toolSlot: tool, pickupStep, yaw: state.yaw, pitch: state.pitch,
                });
                if (redDoor && !redDoor.locked) toggleDoor?.(state.redDoors, redDoor);
                const holdingGoggles = isGogglesSlot(state.loadout?.[state.activeSlot] ?? null);
                if (holdingGoggles && attack && nvBefore !== state.nightVisionActive && state.nightVisionSeconds > 0) {
                  playUiSound(world, 'nv-toggle');
                  if (gates) tutorialSignals.toggledNv++;
                }
                if (gates) {
                  if (sprinting && !wasSprinting) tutorialSignals.sprinted++;
                  if (attack && !holdingGoggles && !combat.safe && combat.stun <= 0) tutorialSignals.attacked++;
                  if (state.activeSlot !== slotBefore) tutorialSignals.switchedSlot++;
                  if (activeDiveTool(state) === 'harpoon' && combat.shotCount > shotsBefore) tutorialSignals.firedCrossbow++;
                  if (inspect && combat.inspect && combat.inspect !== inspectBefore) tutorialSignals.inspectedWeapon++;
                }
                state.nightVision = state.nightVisionActive;
                if (state.phase === 'playing' && state.tutorialScene) {
                  const scene = state.tutorialScene;
                  const arrived = gates && scene.waypoints.find(wp => wp.id === tutorialFlowWaypoint(waypointStage)?.id
                    && checkWaypointArrival(state.position, wp));
                  const startEncounter = Boolean(arrived && waypointStage === 'combat' && !scene.encounterStarted);
                  if (startEncounter) {
                    syncDiveInstances(state);
                    checkpointKit = {
                      loadout: [...state.loadout!],
                      instances: Object.fromEntries(Object.entries(state.slotInstances!).map(([key, item]) => [key, { ...item }])),
                    };
                  }
                  const res = stepTutorialScene(scene, state.position, combat as unknown as ArenaSandbox, dt,
                    { startEncounter, autoStartEncounter: !gates, pauseBeforeCrab: Boolean(gates), trackWaypoints: !gates });
                  let gateChanged = res.openedGates.length > 0;
                  const arrivedId = gates ? (arrived ? arrived.id : null) : res.arrivedWaypointId;
                  if (arrivedId === 'gate-w1' && openTutorialGate(scene, 'W1')) {
                    if (gates) waypointStage = 'none';
                    gateChanged = true;
                  }
                  if (arrivedId === 'dummies' && openTutorialGate(scene, 'W2')) {
                    if (gates) waypointStage = 'combat';
                    gateChanged = true;
                  }
                  if (startEncounter) waypointStage = 'none';
                  if (gateChanged) combat.layout = { ...combat.layout, solids: tutorialSolidBoxes(scene.gates) };
                  const activeWp = gates ? tutorialFlowWaypoint(waypointStage) : activeTutorialWaypoint(scene);
                  state.waypoints = activeWp ? [{ id: activeWp.id, pos: activeWp.pos }] : [];
                  if (gateChanged || res.arrivedWaypointId || res.spawnedWave || res.justCleared) hudAge = TUNING.hudInterval;
                }
                if (combat.position !== state.position) {
                  const from = state.position, to = combat.position;
                  const rush = vec3.create(to[0]-from[0],to[1]-from[1],to[2]-from[2]);
                  if (!stunned && combat.stun <= 0 && (!state.freighterMoveReady || state.freighterMoveReady(rush))) {
                    pw.moveAndSlide(entity, rush);
                  }
                  state.position = readPosition();
                  combat.position = state.position;
                }
                state.fovCue = combat.rush?.kind === 'dash' ? { mode: 'dash', charge: 0 }
                  : combat.charging ? { mode: 'charge', charge: combat.charge }
                  : { mode: combat.sawing ? 'saw' : sprinting ? 'sprint' : 'normal', charge: 0 };
                if ((!state.tutorialMode && reveal(session.explored, state.position, shipVariant(session.dive.contract))) || tool !== undefined || pickupStep !== 0
                    || state.selectedPickupUid !== prevSelected || (pressed && (target?.type === 'container' || target?.type === 'red-door'))) {
                  hudAge = TUNING.hudInterval;
                }
                const restartingTutorial = state.tutorialMode && state.phase === 'failure';
                if (restartingTutorial || finishDive(session)) {
                  state.bagOpen = false;
                  pauseOpen = false;
                  mapOpen = false;
                  drain();
                  if (restartingTutorial) tutorialRestartLeft = 1;
                  else activateResultBackdrop();
                  syncStage();
                  hudAge = TUNING.hudInterval;
                }
              }
            }
          }
          if (alert && (alert.left -= dt) <= 0) alert = null;
          state.alert = alert?.code ?? null;
          hudAge += dt;
          if (hudAge >= TUNING.hudInterval) { send(); hudAge = 0; }
        },
      }).unwrap();
      yield () => world.removeSystem(FixedUpdate, 'salvage-swim').unwrap();
      const unregister = host.gameProjection?.registerRead({
        id: 'salvage', title: 'Deep Salvage state', read: projection,
      });
      if (unregister) yield unregister;
    });
  },
};

export default player;
