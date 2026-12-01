import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { FixedUpdate, Update } from '@forgeax/engine/ecs';
import { quat, vec3 } from '@forgeax/engine/math';
import type { PhysicsWorld } from '@forgeax/engine/physics';
import type { Plugin } from '@forgeax/engine/plugin';
import { AmbientOcclusion, Camera, DirectionalLight, Fog, Skylight, SpotLight } from '@forgeax/engine/render';
import { PROPAGATE_TRANSFORMS_SYSTEM, readPresentationWorldMatrix, Transform } from '@forgeax/engine/scene';
import { HEADLAMP, HUB, RENDER, TUNING } from '../../src/data/config.ts';
import { SHIP } from '../../src/data/ship.ts';
import { airAt, forwardOf, headlampScale, stepSmooth } from '../../src/logic/atmosphere.ts';
import '../../src/view/types.ts';
import { findGameEntity, resolveGameEntity } from '../shared/scene-refs.ts';
export const camera: Plugin = {
  name: 'salvage/camera', inject: ['world', 'salvagePlayer', 'gameScene'],
  apply(ctx) {
    const { world, salvagePlayer: player } = ctx;
    const camera = resolveGameEntity(world, ctx.gameScene, 'camera');
    // 大气和头灯实体由场景 Pack 提供；只带玩家和相机的测试场景里没有它们，那时跳过。
    const fog = findGameEntity(world, ctx.gameScene, 'fog');
    const sun = findGameEntity(world, ctx.gameScene, 'sun');
    const ambient = findGameEntity(world, ctx.gameScene, 'ambient');
    const lamp = findGameEntity(world, ctx.gameScene, 'headlamp');
    const hasLens = world.get(camera, Camera).ok;
    let applied = '';
    let lampBase = 0;
    let lampScale = 1;
    let currentFov: number = TUNING.cameraFov;
    let appliedFov: number = TUNING.cameraFov;
    let lastFocusMode: 'saw' | 'charge' | null = null;
    let lastMs = performance.now();
    const rayOffsets: readonly [number, number][] = [[0, 0], [0.09, 0], [-0.09, 0], [0, 0.09], [0, -0.09]];
    const sampleWallDistance = (eye: readonly number[], yaw: number, pitch: number): number => {
      try {
        const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
        if (!pw || typeof pw.raycast !== 'function') return HEADLAMP.farDist;
        const dists: number[] = [];
        for (const [dy, dp] of rayOffsets) {
          const d = forwardOf(yaw + dy, pitch + dp);
          const start = vec3.create(eye[0] + d[0] * 0.45, eye[1] + d[1] * 0.45, eye[2] + d[2] * 0.45);
          const hit = pw.raycast(start, vec3.create(d[0], d[1], d[2]), HEADLAMP.farDist);
          dists.push(hit ? hit.timeOfImpact + 0.45 : HEADLAMP.farDist);
        }
        dists.sort((a, b) => a - b);
        return dists[1] ?? HEADLAMP.farDist;
      } catch {
        return HEADLAMP.farDist;
      }
    };
    /**
     * 大厅是室内、沉船在水下，而且越深越暗（GDD §12.1）：两块区域共用一套雾、主光和天空光，
     * 每帧按当前画面和眼睛的深度算一组值，变了才写进组件。
     */
    const applyAir = (y: number) => {
      // 体素样张预览场景用潜水时的大气。
      const air = player.roomLab ? airAt('dive', SHIP.deck, player.nightVision) : airAt(player.gallery ? 'dive' : player.session.screen, y, player.nightVision);
      lampBase = air.lamp;
      const key = `${air.fogNear}|${air.fogFar}|${air.far}|${air.sun}|${air.sky}|${air.lamp}|${air.castShadow}|${air.exposure}|${air.color.join(',')}|${air.sunColor.join(',')}|${air.skyColor.join(',')}|${air.groundColor.join(',')}`;
      if (key === applied) return;
      applied = key;
      if (fog !== undefined) world.set(fog, Fog, { near: air.fogNear, far: air.fogFar, color: air.color }).unwrap();
      if (sun !== undefined) world.set(sun, DirectionalLight, { intensity: air.sun, color: air.sunColor, castShadow: air.castShadow }).unwrap();
      if (ambient !== undefined) world.set(ambient, Skylight, { intensity: air.sky, color: air.skyColor, groundColor: air.groundColor }).unwrap();
      if (lamp !== undefined && air.lamp === 0) world.set(lamp, SpotLight, { intensity: 0 }).unwrap();
      // 背景色跟着雾色走，远处的东西才是「沉进黑里」而不是贴在一块亮色幕布上。
      // 远裁剪面跟着雾收缩：雾外的东西由引擎的视锥剔除丢掉。
      if (hasLens) world.set(camera, Camera, { clearColor: [...air.color, 1], far: air.far, exposure: air.exposure }).unwrap();
    };
    // 画面效果（config.ts 的 RENDER）：屏幕空间环境光遮蔽，插件在的时候一直开着。
    let effects = false;
    const applyEffects = (on: boolean) => {
      if (on === effects || !hasLens) return;
      effects = on;
      if (on) world.addComponent(camera, { component: AmbientOcclusion, data: { ...RENDER.ao } }).unwrap();
      else world.removeComponent(camera, AmbientOcclusion).unwrap();
    };
    ctx.effect(function* () {
      yield () => applyEffects(false);
      world.addSystem(Update, {
        name: 'salvage-camera', after: [FixedUpdate, 'salvage-input'], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          applyEffects(true);
          const nowMs = performance.now();
          const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
          lastMs = nowMs;
          const matrix = readPresentationWorldMatrix(world, player.entity);
          const p = matrix ? [matrix[12], matrix[13], matrix[14]] : [...player.position];
          // 潜水时眼睛就在碰撞球球心；大厅里人是站着的，眼睛在球心上方。
          if (player.session.screen === 'base' && !player.gallery) p[1] += HUB.eye;
          applyAir(p[1]);
          // 动态视角 FOV：彻底取消 Shift 拉伸（恒定 70°），仅钢矛蓄力与电锯开锯触发约 20%（70° → 56°）快节奏聚焦
          const baseFov: number = TUNING.cameraFov, focusFov = baseFov * 0.8;
          const cue = player.fovCue;
          let targetFov: number = baseFov;
          let tau = lastFocusMode === 'charge' ? 0.08 : 0.09;
          if (cue?.mode === 'charge') {
            lastFocusMode = 'charge';
            const c = Math.min(1, Math.max(0, cue.charge));
            const eased = 1 - Math.pow(1 - c, 2.4);
            targetFov = baseFov - (baseFov - focusFov) * eased;
            tau = 0.045;
          } else if (cue?.mode === 'saw') {
            lastFocusMode = 'saw';
            targetFov = focusFov;
            tau = 0.06;
          }
          currentFov += (targetFov - currentFov) * (1 - Math.exp(-dt / tau));
          if (Math.abs(targetFov - currentFov) < 0.01) {
            currentFov = targetFov;
            if (targetFov === baseFov) lastFocusMode = null;
          }
          if (hasLens && Math.abs(currentFov - appliedFov) > 1e-4) {
            appliedFov = currentFov;
            world.set(camera, Camera, { fov: currentFov * Math.PI / 180 }).unwrap();
          }
          const { yaw, pitch } = player;
          const forward = forwardOf(yaw, pitch);
          const target = [p[0] + forward[0], p[1] + forward[1], p[2] + forward[2]];
          const rotation = quat.fromLookAt(quat.create(), p, target, [0, 1, 0]);
          world.set(camera, Transform, { pos: p, quat: Array.from(rotation) }).unwrap();
          // 头灯在视线下方，沿自己的光轴后移，使光锥仍从眼前展开，并按前方墙距平滑调光。
          if (lamp !== undefined) {
            const back = HEADLAMP.setback;
            const direction = forwardOf(yaw, pitch - HEADLAMP.tiltDownDeg * Math.PI / 180);
            world.set(lamp, Transform, { pos: [p[0] - direction[0] * back, p[1] - direction[1] * back, p[2] - direction[2] * back] }).unwrap();
            if (lampBase > 0) {
              const targetScale = headlampScale(sampleWallDistance(p, yaw, pitch));
              lampScale = stepSmooth(lampScale, targetScale, dt);
              world.set(lamp, SpotLight, { direction, intensity: lampBase * lampScale }).unwrap();
            } else {
              lampScale = 1;
              world.set(lamp, SpotLight, { direction }).unwrap();
            }
          }
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-camera').unwrap();
    });
  },
};
export default definePack({
  schemaVersion: '2.0.0', plugins: true, packageId: definePackageId('019fb7ce-3c00-7000-8000-000000000000'),
  build: () => ok({ 'plugin/camera': { kind: 'plugin', module: { specifier: './camera.pack.ts', export: 'camera' } } }),
});
