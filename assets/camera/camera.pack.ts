import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { type EntityHandle, FixedUpdate, Update } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import { quat, vec3 } from '@forgeax/engine/math';
import type { PhysicsWorld } from '@forgeax/engine/physics';
import type { Plugin } from '@forgeax/engine/plugin';
import { AMBIENT_OCCLUSION_ALGORITHMS, AMBIENT_OCCLUSION_QUALITIES, AmbientOcclusion, Camera, DirectionalLight, Fog, MeshFilter, MeshRenderer, PointLight, Points, PointShapeValue, PointSizeUnitsValue, Skylight, SpotLight } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, readPresentationWorldMatrix, sceneEntity, Transform, worldResolveSceneEntity } from '@forgeax/engine/scene';
import { ATMOSPHERE, HEADLAMP, RENDER, TUNING } from '../../src/data/config.ts';
import { airAt, forwardOf, headlampFillScale, headlampScale, isInsideShip, stepSmooth } from '../../src/logic/atmosphere.ts';
import '../../src/view/types.ts';
import { assetGuid, PACKAGE_IDS } from '../shared/asset-refs.ts';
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
    const lampFillResolved = worldResolveSceneEntity(
      world,
      ctx.gameScene.root,
      sceneEntity(ctx.gameScene.sourceKey ?? 'scene/showcase', 'headlampFill'),
    );
    const lampFill = lampFillResolved.ok ? lampFillResolved.value : undefined;
    let hasLens: boolean | undefined;
    let applied = '';
    let outsideMix: number | null = null;
    let lampBase = 0;
    let lampScale = 1;
    let currentFov: number = TUNING.cameraFov;
    let appliedFov: number = TUNING.cameraFov;
    let lastFocusMode: 'saw' | 'charge' | 'dash' | null = null;
    let lastMs = performance.now();
    const rayOffsets: readonly [number, number][] = [[0, 0], [0.09, 0], [-0.09, 0], [0, 0.09], [0, -0.09]];
    const rayDebugEnabled = (() => {
      const lab = player.roomLabSearch;
      if (lab && new URLSearchParams(lab).get('ray-debug') === '1') return true;
      const loc = (globalThis as { location?: { search?: string } }).location?.search;
      return !!loc && new URLSearchParams(loc).get('ray-debug') === '1';
    })();
    interface RaySample { dir: readonly [number, number, number]; dist: number; hit: boolean; hitEntity: { entity: unknown; name: string | null } | null }
    const lastRays: RaySample[] = [];
    let lastRawDists: number[] = [];
    const sampleWallDistance = (eye: readonly number[], yaw: number, pitch: number): number => {
      try {
        const pw = world.getResource<PhysicsWorld>('PhysicsWorld');
        if (!pw || typeof pw.raycast !== 'function') return HEADLAMP.farDist;
        const dists: number[] = [];
        if (rayDebugEnabled) lastRays.length = 0;
        const origin = vec3.create(eye[0], eye[1], eye[2]);
        for (const [dy, dp] of rayOffsets) {
          const d = forwardOf(yaw + dy, pitch + dp);
          // 传入 0xffff_0001 过滤掩码排除玩家自身球形碰撞体（collisionGroups: 0x0002_ffff），从眼位直测前方真实墙距。
          const hit = pw.raycast(origin, vec3.create(d[0], d[1], d[2]), HEADLAMP.farDist, 0xffff_0001);
          const dist = hit ? hit.timeOfImpact : HEADLAMP.farDist;
          dists.push(dist);
          if (rayDebugEnabled) {
            let hitEntity: { entity: unknown; name: string | null } | null = null;
            if (hit) {
              const ent = hit.entity;
              const nameRes = ent !== undefined ? world.get(ent as EntityHandle, Name) : undefined;
              hitEntity = { entity: ent, name: nameRes?.ok ? nameRes.value.value : null };
            }
            lastRays.push({ dir: d, dist, hit: Boolean(hit), hitEntity });
          }
        }
        if (rayDebugEnabled) lastRawDists = [...dists];
        dists.sort((a, b) => a - b);
        return dists[1] ?? HEADLAMP.farDist;
      } catch {
        return HEADLAMP.farDist;
      }
    };
    /**
     * 大厅与沉船共用一套雾、主光和天空光；水下按玩家是否位于货轮封闭舱室内以约 0.6s 平滑切换船内基准与船外 +10% 亮度。
     */
    const applyAir = (pos: readonly [number, number, number], dt: number) => {
      const screen = player.roomLab || player.gallery !== null ? 'dive' : player.session.screen;
      const outsideTarget = player.roomLab || player.gallery !== null ? 0 : isInsideShip(pos) ? 0 : 1;
      if (screen === 'base' || outsideMix === null) {
        outsideMix = outsideTarget;
      } else {
        outsideMix += (outsideTarget - outsideMix) * (1 - Math.exp(-dt / ATMOSPHERE.dive.transitionSeconds));
        if (Math.abs(outsideTarget - outsideMix) < 1e-4) outsideMix = outsideTarget;
      }
      const air = airAt(screen, outsideMix, player.nightVision);
      lampBase = air.lamp;
      const key = `${air.fogNear}|${air.fogFar}|${air.far}|${air.sun}|${air.sky}|${air.lamp}|${air.castShadow}|${air.exposure}|${air.color.join(',')}|${air.sunColor.join(',')}|${air.skyColor.join(',')}|${air.groundColor.join(',')}`;
      if (key === applied) return;
      applied = key;
      if (fog !== undefined) world.set(fog, Fog, { near: air.fogNear, far: air.fogFar, color: air.color }).unwrap();
      if (sun !== undefined) world.set(sun, DirectionalLight, { intensity: air.sun, color: air.sunColor, castShadow: air.castShadow }).unwrap();
      if (ambient !== undefined) world.set(ambient, Skylight, { intensity: air.sky, color: air.skyColor, groundColor: air.groundColor }).unwrap();
      if (lamp !== undefined && air.lamp === 0) world.set(lamp, SpotLight, { intensity: 0 }).unwrap();
      if (lampFill !== undefined && air.lamp === 0) world.set(lampFill, PointLight, { intensity: 0 }).unwrap();
      // 背景色跟着雾色走，远处的东西才是「沉进黑里」而不是贴在一块亮色幕布上。
      // 远裁剪面跟着雾收缩：雾外的东西由引擎的视锥剔除丢掉。
      if (hasLens) world.set(camera, Camera, { clearColor: [...air.color, 1], far: air.far, exposure: air.exposure }).unwrap();
    };
    // 画面效果（config.ts 的 RENDER）：屏幕空间环境光遮蔽，插件在的时候一直开着。
    let effects = false;
    const applyEffects = (on: boolean) => {
      if (on === effects || !hasLens) return;
      effects = on;
      if (on) {
        const { algorithm, quality, ...aoParams } = RENDER.ao;
        world.addComponent(camera, {
          component: AmbientOcclusion,
          data: {
            ...aoParams,
            algorithm: AMBIENT_OCCLUSION_ALGORITHMS.indexOf(algorithm),
            quality: AMBIENT_OCCLUSION_QUALITIES.indexOf(quality),
          },
        }).unwrap();
      } else world.removeComponent(camera, AmbientOcclusion).unwrap();
    };
    ctx.effect(function* () {
      yield () => applyEffects(false);
      // 仅在 ?ray-debug=1 时按需创建头灯 5 射线可视化 Points（缺省零实体、零开销）。
      const DOTS_PER_RAY = 18, PTS_PER_RAY = DOTS_PER_RAY + 1, TOTAL_PTS = rayOffsets.length * PTS_PER_RAY;
      let rayDebugDisposed = false;
      let rayDebugCloud: {
        entity: ReturnType<typeof world.spawn> extends { unwrap(): infer E } ? E : never;
        meshHandle: number;
        matHandle: number;
        positions: Float32Array;
        colors: Float32Array;
        sizes: Float32Array;
      } | undefined;
      if (rayDebugEnabled) {
        const assets = ctx.get('assets');
        if (assets) {
          void assets.load(assetGuid(PACKAGE_IDS.materials, 'material/lab-droplets'), 'material').then(res => {
            if (!res.ok) return;
            if (rayDebugDisposed) { assets.release(res.value).unwrap(); return; }
            const positions = new Float32Array(TOTAL_PTS * 3);
            const colors = new Float32Array(TOTAL_PTS * 4);
            const sizes = new Float32Array(TOTAL_PTS * 2);
            for (let i = 0; i < TOTAL_PTS; i++) {
              positions.set([i % 2 ? 6 : -6, (i >> 1) % 2 ? 6 : -6, (i >> 2) % 2 ? 6 : -6], i * 3);
            }
            const meshHandle = assets.create(createMeshBuilder({
              attributes: { position: positions, color: colors, uv1: sizes },
              submeshes: [{ topology: 'point-list' as const }],
            }).build().unwrap()).unwrap();
            const entity = world.spawn(
              { component: Name, data: { value: 'headlamp-ray-debug' } },
              { component: Transform, data: { pos: [0, 0, 0] } },
              { component: MeshFilter, data: { assetHandle: meshHandle } },
              { component: MeshRenderer, data: { materials: [res.value] } },
              { component: Points, data: { size: 1, sizeUnits: PointSizeUnitsValue.world, shape: PointShapeValue.square } },
            ).unwrap();
            rayDebugCloud = { entity, meshHandle, matHandle: res.value, positions, colors, sizes };
          });
        }
        yield () => {
          rayDebugDisposed = true;
          delete (globalThis as Record<string, unknown>).__headlampRayDebug;
          if (rayDebugCloud) {
            const assets = ctx.get('assets');
            world.despawn(rayDebugCloud.entity).unwrap();
            assets?.release(rayDebugCloud.meshHandle as never).unwrap();
            assets?.release(rayDebugCloud.matHandle as never).unwrap();
            rayDebugCloud = undefined;
          }
        };
      }
      world.addSystem(Update, {
        name: 'salvage-camera', after: [FixedUpdate, 'salvage-input'], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          if (player.entity === null) return;
          hasLens ??= world.hasComponent(camera, Camera);
          applyEffects(true);
          const nowMs = performance.now();
          const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
          lastMs = nowMs;
          const matrix = readPresentationWorldMatrix(world, player.entity);
          const p: [number, number, number] = matrix ? [matrix[12], matrix[13], matrix[14]] : [player.position[0], player.position[1], player.position[2]];
          applyAir(p, dt);
          // 动态视角 FOV：恒定 70°；钢矛蓄力与电锯开锯同档聚焦到 54°（体力半途耗尽时 charge 停涨，焦距锁住不回弹）；
          // E 技能冲刺期间快速拉宽到 85° 出速度感（极短缓动入场 + 柔和回正）；喷子开火叠加一次瞬间弹宽（punch）。
          const baseFov: number = TUNING.cameraFov, focusFov = 54, dashFov = 85;
          const cue = player.fovCue;
          let targetFov: number = baseFov;
          let tau = lastFocusMode === 'charge' ? 0.08 : lastFocusMode === 'dash' ? 0.12 : 0.09;
          if (cue?.mode === 'charge') {
            lastFocusMode = 'charge';
            const c = Math.min(1, Math.max(0, cue.charge));
            const eased = 0.28 + 0.72 * (1 - Math.pow(1 - Math.min(1, c / 0.78), 2.6));
            targetFov = baseFov - (baseFov - focusFov) * eased;
            tau = 0.05;
          } else if (cue?.mode === 'saw') {
            lastFocusMode = 'saw';
            targetFov = focusFov;
            tau = 0.06;
          } else if (cue?.mode === 'dash') {
            lastFocusMode = 'dash';
            targetFov = dashFov;
            tau = 0.02;
          }
          currentFov += (targetFov - currentFov) * (1 - Math.exp(-dt / tau));
          if (Math.abs(targetFov - currentFov) < 0.01) {
            currentFov = targetFov;
            if (targetFov === baseFov) lastFocusMode = null;
          }
          const punch = player.punch;
          let punchFov = 0, punchPitch = 0;
          if (punch && punch.left > 0) {
            punch.left = Math.max(0, punch.left - dt);
            const k = (punch.left / punch.duration) ** 2;
            punchFov = punch.fov * k; punchPitch = punch.pitch * k;
            if (punch.left === 0) player.punch = undefined;
          }
          const shownFov = currentFov + punchFov;
          if (hasLens && Math.abs(shownFov - appliedFov) > 1e-4) {
            appliedFov = shownFov;
            world.set(camera, Camera, { fov: shownFov * Math.PI / 180 }).unwrap();
          }
          let { yaw, pitch } = player;
          const resultShake = player.resultShake;
          if (resultShake && resultShake.left > 0) {
            resultShake.left = Math.max(0, resultShake.left - dt);
            const k = resultShake.dur > 0 ? (resultShake.left / resultShake.dur) ** 2 : 0;
            const t = nowMs * 0.055;
            yaw += Math.sin(t * 1.13) * 0.022 * resultShake.amp * k;
            pitch += Math.cos(t * 1.47) * 0.018 * resultShake.amp * k;
            if (resultShake.left <= 0) player.resultShake = null;
          }
          // 屏幕震动：只在相机 Transform 上叠加高频衰减的位置/俯仰/横滚偏移，player.yaw/pitch 不动，震完归零。
          const shake = player.shake;
          let eye = p, dPitch = punchPitch, roll = 0;
          if (shake && shake.left > 0) {
            shake.left = Math.max(0, shake.left - dt);
            const k = shake.amp * (shake.left / shake.duration) ** 2, t = nowMs / 1000;
            const side = forwardOf(yaw + Math.PI / 2, 0);
            const sx = Math.sin(t * 71) * 0.6 + Math.sin(t * 43 + 1.7) * 0.4, sy = Math.sin(t * 83 + 0.6) * 0.6 + Math.sin(t * 37 + 2.9) * 0.4;
            eye = [p[0] + side[0] * sx * 0.15 * k, p[1] + sy * 0.12 * k, p[2] + side[2] * sx * 0.15 * k];
            dPitch += Math.sin(t * 59 + 0.3) * 0.035 * k;
            roll = Math.sin(t * 47 + 1.1) * 0.055 * k;
            if (shake.left === 0) player.shake = undefined;
          }
          const forward = forwardOf(yaw, pitch + dPitch);
          const target = [eye[0] + forward[0], eye[1] + forward[1], eye[2] + forward[2]];
          const right = forwardOf(yaw + Math.PI / 2, 0);
          const up = [right[0] * Math.sin(roll), Math.cos(roll), right[2] * Math.sin(roll)];
          const rotation = quat.fromLookAt(quat.create(), eye, target, up);
          world.set(camera, Transform, { pos: eye, quat: Array.from(rotation) }).unwrap();
          // 头灯双光：前向聚光后移并按前方墙距平滑调光，周身泛光跟随玩家身体照开四周与脚下。
          if (lamp !== undefined || lampFill !== undefined) {
            const lampOn = lampBase > 0 && (player.roomLab || player.gallery !== null || player.lightSeconds > 0);
            let chosenDist: number = HEADLAMP.farDist;
            let targetScale = 1;
            if (lampOn) {
              chosenDist = sampleWallDistance(p, yaw, pitch);
              targetScale = headlampScale(chosenDist);
              lampScale = stepSmooth(lampScale, targetScale, dt);
            } else {
              lampScale = 1;
            }
            if (rayDebugEnabled) {
              (globalThis as Record<string, unknown>).__headlampRayDebug = {
                dists: lampOn ? lastRawDists : [],
                hitEntities: lampOn ? lastRays.map(r => r.hitEntity) : [],
                chosenDist, targetScale, lampScale, farDist: HEADLAMP.farDist,
              };
              if (rayDebugCloud) {
                const { positions, colors, sizes, entity, meshHandle } = rayDebugCloud;
                if (lampOn && lastRays.length === rayOffsets.length) {
                  for (let r = 0; r < lastRays.length; r++) {
                    const ray = lastRays[r], endDist = ray.dist;
                    const ex = ray.dir[0] * endDist, ey = ray.dir[1] * endDist, ez = ray.dir[2] * endDist;
                    const base = r * PTS_PER_RAY;
                    // 视觉起点略低于眼位（-0.18m），呈 5 条细 3D 光束射向真实落点，避免挡住准星。
                    for (let j = 0; j < DOTS_PER_RAY; j++) {
                      const t = (j + 1) / (DOTS_PER_RAY + 1);
                      const idx = base + j;
                      positions.set([ex * t, -0.18 + (ey + 0.18) * t, ez * t], idx * 3);
                      colors.set(ray.hit ? [1.0, 0.25, 0.05, 0.95] : [0.15, 1.0, 0.35, 0.90], idx * 4);
                      sizes[idx * 2] = 0.006;
                    }
                    const tip = base + DOTS_PER_RAY;
                    positions.set([ex, ey, ez], tip * 3);
                    colors.set(ray.hit ? [1.0, 0.85, 0.12, 1.0] : [0.25, 1.0, 0.45, 0.95], tip * 4);
                    sizes[tip * 2] = ray.hit ? 0.018 : 0.012;
                  }
                } else {
                  colors.fill(0);
                  sizes.fill(0);
                }
                world.set(entity, Transform, { pos: [p[0], p[1], p[2]] }).unwrap();
                ctx.get('assets')?.writeRange(meshHandle as never, [
                  { attribute: 'position', first: 0, values: positions },
                  { attribute: 'color', first: 0, values: colors },
                  { attribute: 'uv1', first: 0, values: sizes },
                ]).unwrap();
              }
            }
            if (lamp !== undefined) {
              const back = HEADLAMP.setback;
              const direction = forwardOf(yaw, pitch - HEADLAMP.tiltDownDeg * Math.PI / 180);
              world.set(lamp, Transform, { pos: [p[0] - direction[0] * back, p[1] - direction[1] * back, p[2] - direction[2] * back] }).unwrap();
              world.set(lamp, SpotLight, { direction, intensity: lampOn ? lampBase * lampScale : 0 }).unwrap();
            }
            if (lampFill !== undefined) {
              world.set(lampFill, Transform, { pos: [p[0], p[1] + HEADLAMP.fill.yOffset, p[2]] }).unwrap();
              world.set(lampFill, PointLight, { intensity: lampOn ? HEADLAMP.fill.intensity * headlampFillScale(lampScale) : 0 }).unwrap();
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
