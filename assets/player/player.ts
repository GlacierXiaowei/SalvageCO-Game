import { FixedTime, FixedUpdate, Update } from '@forgeax/engine/ecs';
import { FRAME_START_SCAN_SYSTEM_NAME, INPUT_SNAPSHOT_RESOURCE_KEY, type InputSnapshot } from '@forgeax/engine/input';
import { vec3 } from '@forgeax/engine/math';
import { CharacterController, type PhysicsWorld } from '@forgeax/engine/physics';
import type { Plugin } from '@forgeax/engine/plugin';
import { Transform } from '@forgeax/engine/scene';
import { CONTRACT_ORDER, HUB, TUNING, UPGRADES, type ContractId, type Tool } from '../../src/data/config.ts';
import { GALLERY, type GalleryStop } from '../../src/data/gallery.ts';
import { LAB_ORIGIN, LAB_VIEWS } from '../../src/data/room-models.ts';
import { HUB_SPAWN, type StationId } from '../../src/data/hub.ts';
import { galleryLayout } from '../../src/logic/gallery.ts';
import { createEdgeLatch } from '../../src/logic/input-latch.ts';
import { turnLook } from '../../src/logic/look.ts';
import { canSprint, dropItem, stepDive, targetAt } from '../../src/logic/dive.ts';
import { stationAt, walkDelta } from '../../src/logic/hub.ts';
import { bagKg } from '../../src/logic/inventory.ts';
import { publicChart, reveal } from '../../src/logic/minimap.ts';
import { swimDelta } from '../../src/logic/movement.ts';
import { publicSession } from '../../src/logic/projection.ts';
import { applySave, toSave } from '../../src/logic/save.ts';
import { acceptContract, closePanel, createSession, finishDive, launch, openPanel, purchaseKit, purchaseUpgrade, repayLoan,
  returnToBase, startDive } from '../../src/logic/session.ts';
import { TUTORIAL_STEPS, acknowledgeWelcome, createTutorial, finishTutorial, stepTutorial, tutorialDone,
  tutorialStep } from '../../src/logic/tutorial.ts';
import type { SalvagePlayer } from '../../src/view/types.ts';
import { resolveGameEntity } from '../shared/scene-refs.ts';
import { sampleInput } from './player-input.ts';

/** 月池控制台拒绝下水的原因，界面据此显示一句提示。 */
type HubAlert = 'noContract' | 'cannotAfford';

const player: Plugin = {
  name: 'salvage/player', provide: 'salvagePlayer', inject: ['world', 'physics', 'gameHost', 'gameScene'],
  apply(ctx) {
    const { world, gameHost: host } = ctx;
    if (!host) throw new Error('Salvage requires GameHost');
    const entity = resolveGameEntity(world, ctx.gameScene, 'player');
    const session = createSession(TUNING.seed);
    const tutorial = createTutorial();
    const fLatch = createEdgeLatch(), gLatch = createEdgeLatch(), attackLatch = createEdgeLatch(), reloadLatch = createEdgeLatch();
    // 渲染帧里选中的道具，固定步消费一次。
    let pendingTool: Tool | undefined;
    const drain = () => { fLatch.consume(); gLatch.consume(); attackLatch.consume(); reloadLatch.consume(); pendingTool = undefined; };
    const diving = () => session.screen === 'dive' && state.phase === 'playing';
    const walking = () => session.screen === 'base' && !state.gallery;
    const welcome = () => tutorialStep(tutorial) === 'welcome';
    // 能转视角、能移动：鼠标已锁定，且没有鼠标界面挡在前面。
    const active = () => state.pointerLocked
      && (state.gallery !== null || (diving() ? !state.bagOpen : walking() && !session.panel && !welcome()));
    // 大厅和潜水都是第一人称，允许点击画面锁定鼠标；背包和结算是鼠标界面（GDD §十一）。
    // 大厅里打开面板时不关门：点面板外的画面会重新锁定，等于「关掉面板继续走」。
    let gate: boolean | undefined;
    const syncGate = () => {
      const allowed = (diving() && !state.bagOpen) || walking() || state.gallery !== null;
      if (allowed !== gate) { gate = allowed; host.setPointerLockAllowed?.(allowed); }
    };
    /** 交出鼠标：关门会让引擎立刻退出锁定，随后按当前画面把门重新打开。 */
    const releasePointer = () => { gate = false; host.setPointerLockAllowed?.(false); syncGate(); };
    const teleport = (to: readonly [number, number, number]) => {
      state.position = to;
      const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
      if (pw?.hasBody(entity)) pw.teleport(entity, vec3.create(...to));
    };
    /** 新的一局已经生成：把它平铺到 state 上（显示层和其他插件一直持有同一个对象），并把潜水员放到小船边。 */
    function enterDive(): void {
      Object.assign(state, session.dive, { yaw: 0, pitch: TUNING.initialPitch, bagOpen: false, message: '', station: null });
      session.dive = state;
      teleport(TUNING.spawn);
      drain();
      syncGate();
    }
    /** 直接选合同出发（测试与调试入口；游戏里走公告板接合同、月池下水）。 */
    function begin(contract: ContractId): boolean {
      if (!startDive(session, contract)) return false;
      enterDive();
      return true;
    }
    /** 体素样张预览（美术定稿用）：只在大厅里能进，进去以后自由游动，不计氧气、不推进引导、不动存档。 */
    function enterGallery(stop: GalleryStop): boolean {
      if (session.screen !== 'base' || session.panel) return false;
      Object.assign(state, { gallery: stop, roomLab: false, yaw: 0, pitch: GALLERY.pitch, bagOpen: false, station: null });
      teleport(galleryLayout(stop).spawn);
      drain();
      syncGate();
      return true;
    }
    function enterRoomLab(stop = 0) {
      if (session.screen !== 'base' || session.panel) return;
      const {eye,look}=LAB_VIEWS[stop], dx=look[0]-eye[0], dz=look[2]-eye[2];
      Object.assign(state, {roomLab:true,gallery:'deep',yaw:Math.atan2(dx,-dz),pitch:Math.atan2(look[1]-eye[1],Math.hypot(dx,dz)),
        bagOpen:false,station:null});
      teleport([LAB_ORIGIN[0]+eye[0], LAB_ORIGIN[1]+eye[1], LAB_ORIGIN[2]+eye[2]]);
      drain();
      syncGate();
    }
    function toHub(): void {
      Object.assign(state, { yaw: 0, pitch: 0, bagOpen: false, station: null });
      fall = 0; grounded = false;
      teleport(HUB_SPAWN);
      drain();
      syncGate();
    }
    // 大厅里的竖直速度由这里积分；引擎只负责碰撞（moveAndSlide 不含重力，见 engine-physics/src/physics-world.ts）。
    let fall = 0, grounded = false;
    // 面板打开后要先看到鼠标确实放开了，之后的「重新锁定」才算玩家点了面板外面。
    let panelArmed = false;
    let alert: { code: HubAlert; left: number } | null = null;
    // 存档由界面侧读回来；没读到之前不往外写，免得用新档覆盖旧档。
    let loaded = false;
    let turned = 0, toolUsed = false;
    const initialNv = new URLSearchParams(globalThis.location?.search).get('nv') === '1';
    const state: SalvagePlayer = Object.assign(session.dive, { entity, yaw: 0, pitch: 0,
      position: HUB_SPAWN as readonly [number, number, number], bagOpen: false, pointerLocked: false, message: '',
      station: null as StationId | null, alert: null as string | null, gallery: null as GalleryStop | null, roomLab: false, roomLabSeed: 0, nightVision: initialNv, session, begin });

    function useStation(station: StationId): void {
      if (station === 'dock') {
        const had = session.contract !== null;
        if (launch(session)) enterDive();
        else alert = { code: had ? 'cannotAfford' : 'noContract', left: TUNING.noticeSeconds };
        return;
      }
      if (openPanel(session, station)) { panelArmed = false; releasePointer(); }
    }

    ctx.effect(function* () {
      yield ctx.provide('salvagePlayer', state);
      syncGate();
      yield () => host.setPointerLockAllowed?.(false);
      // 调试与取景入口（`forgeax dev eval` 里用 world.getResource('salvage/debug')）：进预览场景、直接开一局、
      // 把潜水员摆到指定位置和朝向。只用来截图调画面，验收脚本不用它。
      world.insertResource('salvage/debug', { gallery: enterGallery, begin,
        place: (pos: readonly [number, number, number], yaw: number, pitch: number) => { teleport(pos); Object.assign(state, { yaw, pitch }); } });
      yield () => world.removeResource('salvage/debug');
      let frame = sampleInput(world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY), false);
      let labRequested = new URLSearchParams(globalThis.location?.search).has('room-lab');
      let hudAge = 0;
      const projection = () => ({ ...publicSession(session), position: [...state.position], yaw: state.yaw, pitch: state.pitch,
        bagOpen: state.bagOpen, pointerLocked: state.pointerLocked, message: state.message,
        station: state.station, alert: alert?.code ?? null, gallery: state.gallery, roomLab: state.roomLab, roomLabSeed: state.roomLabSeed, nightVision: state.nightVision,
        chart: publicChart(session.explored, state.position),
        coach: tutorialStep(tutorial), coachIndex: tutorial.index, coachTotal: TUTORIAL_STEPS.length,
        // 注意不要叫 loaded：潜水状态里的 loaded 是「鱼叉已上膛」。
        saveLoaded: loaded, save: { ...toSave(session, tutorialDone(tutorial)) },
        // 音效层的回报：只说明「触发了」，证明不了喇叭里有声音。
        sound: state.sound ? { ...state.sound, played: { ...state.sound.played } } : null });
      const send = () => host.port?.postMessage({ channel: 'salvage/state', ...projection() });
      const receive = (e: MessageEvent) => {
        const data = e.data;
        if (data?.channel !== 'salvage/ui') return;
        // 界面只转发意图；能不能做由规则层判断。
        if (data.action === 'accept' && CONTRACT_ORDER.includes(data.contract)) acceptContract(session, data.contract);
        else if (data.action === 'upgrade' && Object.hasOwn(UPGRADES, data.id)) purchaseUpgrade(session, data.id);
        else if (data.action === 'kit') purchaseKit(session);
        else if (data.action === 'close') closePanel(session);
        else if (data.action === 'skip') finishTutorial(tutorial);
        else if (data.action === 'base') { if (returnToBase(session)) toHub(); }
        else if (data.action === 'repay' && typeof data.amount === 'number') repayLoan(session, data.amount);
        else if (data.action === 'drop' && typeof data.index === 'number' && diving()) dropItem(state, data.index, state.position);
        else if (data.action === 'gallery' && !state.gallery) enterGallery('deep');
        else if (data.action === 'room-lab' && !state.roomLab) {
          const search = typeof data.search === 'string' ? data.search : '';
          state.roomLabSearch = search;
          if (new URLSearchParams(search).get('nv') === '1') state.nightVision = true;
          labRequested = true;
        }
        else if (data.action === 'load' && !loaded) {
          loaded = true;
          if (applySave(session, data.save)?.tutorialDone) finishTutorial(tutorial);
        }
        syncGate();
        send();
      };
      host.port?.addEventListener('message', receive);
      host.port?.start();
      yield () => host.port?.removeEventListener('message', receive);
      world.addSystem(Update, {
        name: 'salvage-input', after: [FRAME_START_SCAN_SYSTEM_NAME], before: [FixedUpdate], queries: [],
        fn() {
          const input = world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY);
          state.pointerLocked = input.mouse.pointerLocked;
          if (input.keyboard.justPressedCode('Tab') && diving()) state.bagOpen = !state.bagOpen;
          if (input.keyboard.justPressedCode('KeyN') && (state.roomLab || state.gallery || diving())) state.nightVision = !state.nightVision;
          // 开场那段话：点一下画面（鼠标随之锁定）就开始。
          if (walking() && welcome() && state.pointerLocked) acknowledgeWelcome(tutorial);
          // 预览场景里 1 / 2 在浅水、深水两份样张之间来回。
          if (state.roomLab) {
            for (let i=0;i<LAB_VIEWS.length;i++) if(input.keyboard.justPressedCode(`Digit${i+1}`)) enterRoomLab(i);
          } else if (state.gallery) {
            if (input.keyboard.justPressedCode('Digit1')) enterGallery('shallow');
            else if (input.keyboard.justPressedCode('Digit2')) enterGallery('deep');
            else if (input.keyboard.justPressedCode('Digit3')) enterRoomLab();
          }
          if (session.panel) {
            if (!state.pointerLocked) {
              if (panelArmed && (input.keyboard.justPressedCode('Escape') || input.keyboard.justPressedCode('KeyF'))) closePanel(session);
              panelArmed = true;
            } else if (panelArmed) closePanel(session);
          }
          const enabled = active();
          frame = sampleInput(input, enabled);
          fLatch.push(frame.pressed);
          gLatch.push(frame.takeAll);
          attackLatch.push(frame.attack);
          reloadLatch.push(frame.reload);
          if (frame.tool) pendingTool = frame.tool;
          if (enabled) {
            const { x, y } = input.mouse.movementDelta;
            const next = turnLook(state.yaw, state.pitch, x, y);
            turned += Math.abs(next.yaw - state.yaw) + Math.abs(next.pitch - state.pitch);
            Object.assign(state, next);
          }
          syncGate();
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-input').unwrap();
      world.addSystem(FixedUpdate, {
        name: 'salvage-swim', after: ['physicsSyncBackend'], before: ['physicsStepSimulation'], queries: [],
        fn() {
          const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
          if (!pw.hasBody(entity)) return;
          if (labRequested) { enterRoomLab(); labRequested = false; }
          const dt = world.getResource(FixedTime).delta;
          const readPosition = () => Array.from(world.get(entity, Transform).unwrap().pos) as [number, number, number];
          let moved = 0, sprinting = false;
          if (state.gallery) {
            // 预览场景：只游动，体力不限，不走潜水规则和引导。
            const delta = swimDelta(state.yaw, state.pitch, frame, 0, dt, state.capacityKg);
            pw.moveAndSlide(entity, vec3.create(...delta));
            state.position = readPosition();
            drain();
            if ((hudAge += dt) >= TUNING.hudInterval) { send(); hudAge = 0; }
            return;
          }
          if (diving()) {
            // 体力耗尽只是不能加速；超重只减速（铁律 6）。
            const sprint = frame.sprint && canSprint(state);
            const moving = frame.forward !== 0 || frame.right !== 0 || frame.up !== 0;
            const delta = swimDelta(state.yaw, state.pitch, { ...frame, sprint }, bagKg(state.bag), dt, state.capacityKg);
            pw.moveAndSlide(entity, vec3.create(...delta));
            state.position = readPosition();
            const pressed = fLatch.consume(), takeAll = gLatch.consume();
            const target = active() ? targetAt(state, state.position, state.yaw, state.pitch) : null;
            const tool = pendingTool; pendingTool = undefined;
            const attack = attackLatch.consume();
            if (attack || tool) toolUsed = true;
            sprinting = sprint && moving;
            stepDive(state, dt, state.position, target, frame.interact, pressed, { takeAll, sprinting,
              attack, reload: reloadLatch.consume(), tool, yaw: state.yaw, pitch: state.pitch });
            // 探索地图：进到没去过的舱室就记下来，并马上告诉界面（GDD §10.4）。
            if (reveal(session.explored, state.position)) hudAge = TUNING.hudInterval;
            // 撤离或紧急救援后立刻结算一次，转到结算画面。
            if (finishDive(session)) { state.bagOpen = false; syncGate(); hudAge = TUNING.hudInterval; }
          } else if (walking()) {
            const free = active();
            const [dx, dz] = free ? walkDelta(state.yaw, frame, dt) : [0, 0];
            fall = grounded ? -HUB.gravity * dt : fall - HUB.gravity * dt;
            const from = state.position;
            pw.moveAndSlide(entity, vec3.create(dx, fall * dt, dz));
            grounded = world.get(entity, CharacterController).unwrap().grounded === true;
            state.position = readPosition();
            moved = Math.hypot(state.position[0] - from[0], state.position[2] - from[2]);
            const [x, y, z] = state.position;
            state.station = free ? stationAt([x, y + HUB.eye, z], state.yaw, state.pitch) : null;
            const pressed = fLatch.consume();
            drain();
            if (pressed && state.station) useStation(state.station);
          } else drain();
          if (alert && (alert.left -= dt) <= 0) alert = null;
          state.alert = alert?.code ?? null;
          const progressed = stepTutorial(tutorial, { screen: session.screen, panel: session.panel, contract: session.contract !== null,
            turned, moved, depth: session.screen === 'dive' ? -state.position[1] : 0, sprinting,
            opened: session.screen === 'dive' && state.containers.some(c => c.opening.done),
            carrying: session.screen === 'dive' && state.bag.items.length > 0, bagOpen: state.bagOpen, toolUsed });
          turned = 0; toolUsed = false;
          hudAge += dt;
          if (progressed || hudAge >= TUNING.hudInterval) { send(); hudAge = 0; }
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
