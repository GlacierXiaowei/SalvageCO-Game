import { Time, Update } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { resolveGameEntity } from '../../assets/shared/scene-refs.ts';
import { HEADLAMP, RULES } from '../data/config.ts';
import { forwardOf } from '../logic/atmosphere.ts';
import {
  BUBBLES, SNOW, boxFade, bubbleAlpha, bubblePosition, createBubbleEmitter, createSnow, crosshairFade, lampLit,
  nearFade, snowAlpha, snowOffset, stepBubbleEmitter, type Bubble, type Vec3,
} from '../logic/underwater-vfx.ts';
import './types.ts';

interface BubbleSlot { bubble: Bubble | undefined; age: number }

/**
 * 第一人称水下介质粒子：回环盒海雪（跟随相机位置、世界里缓漂）+ 克制的呼吸 / 冲刺气泡（面罩边缘生成后脱离相机在 3D 世界空间上浮）。
 * 复用引擎原生 Points（方块）与透明材质 material/lab-droplets；基地界面不绘制。
 */
export const underwaterVfx: Plugin.Object<{ dropletsMaterial: string }> = {
  name: 'salvage/underwater-vfx', inject: ['world', 'assets', 'salvagePlayer', 'gameScene'],
  async apply(ctx, { dropletsMaterial }) {
    const { world, assets, salvagePlayer: player } = ctx;
    if (!assets) throw new Error('Underwater VFX requires assets');
    const registry = assets, camera = resolveGameEntity(world, ctx.gameScene, 'camera');
    await ctx.effect(async function* () {
      const droplets = (await registry.load(registry.parseGuid(dropletsMaterial), 'material')).unwrap();
      yield () => registry.release(droplets).unwrap();
      // Sea snow and breath/dash bubbles share the same point layout and material.
      ctx.get('diveRenderWarmup')?.points('underwater-snow-bubbles', droplets);

      function createCloud(name: string, count: number) {
        const positions = new Float32Array(count * 3), colors = new Float32Array(count * 4), sizes = new Float32Array(count * 2);
        const mesh = {
          attributes: { position: positions, color: colors, uv1: sizes }, submeshes: [{ topology: 'point-list' as const }],
        };
        return { positions, colors, sizes, mesh, name, count };
      }
      const snow = createCloud('underwater-marine-snow', SNOW.count);
      const bubbles = createCloud('underwater-breath-bubbles', BUBBLES.capacity);
      const motes = createSnow(Math.random);
      const rest: [number, number, number] = [0, 0, 0];
      // 初始位置撒在真实活动范围内（透明度为 0），保证引擎按真实范围建包围体。
      motes.forEach((mote, i) => snow.positions.set(snowOffset(mote, 0, [0, 0, 0], rest), i * 3));
      for (let i = 0; i < bubbles.count; i++) {
        bubbles.positions.set([i % 2 ? 6 : -6, (i >> 1) % 2 ? 6 : -6, (i >> 2) % 2 ? 6 : -6], i * 3);
      }

      const spawnCloud = (cloud: ReturnType<typeof createCloud>) => {
        const handle = registry.create(createMeshBuilder(cloud.mesh).build().unwrap()).unwrap();
        const entity = world.spawn(
          { component: Name, data: { value: cloud.name } }, { component: Transform, data: { pos: [0, 0, 0] } },
          { component: MeshFilter, data: { assetHandle: handle } }, { component: MeshRenderer, data: { materials: [droplets] } },
          { component: Points, data: { size: 1, sizeUnits: PointSizeUnitsValue.world, shape: PointShapeValue.square } },
        ).unwrap();
        return { handle, entity };
      };
      const snowView = spawnCloud(snow), bubbleView = spawnCloud(bubbles);
      yield () => { world.despawn(snowView.entity).unwrap(); registry.release(snowView.handle).unwrap(); };
      yield () => { world.despawn(bubbleView.entity).unwrap(); registry.release(bubbleView.handle).unwrap(); };
      const upload = (cloud: ReturnType<typeof createCloud>, handle: number, withPositions: boolean) => {
        registry.writeRange(handle as never, [
          ...(withPositions ? [{ attribute: 'position' as const, first: 0, values: cloud.positions }] : []),
          { attribute: 'color', first: 0, values: cloud.colors }, { attribute: 'uv1', first: 0, values: cloud.sizes },
        ]).unwrap();
      };

      const slots: BubbleSlot[] = Array.from({ length: BUBBLES.capacity }, () => ({ bubble: undefined, age: 0 }));
      const emitter = createBubbleEmitter(Math.random);
      const off: [number, number, number] = [0, 0, 0];
      let time = 0, shown = false, bubblesShown = false;

      function clearAll() {
        snow.colors.fill(0); snow.sizes.fill(0); bubbles.colors.fill(0); bubbles.sizes.fill(0);
        for (const slot of slots) slot.bubble = undefined;
        upload(snow, snowView.handle, false); upload(bubbles, bubbleView.handle, false);
        shown = bubblesShown = false;
      }

      const name = 'salvage-underwater-vfx';
      world.addSystem(Update, {
        name, after: ['salvage-camera'], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          const preview = player.roomLab || player.gallery !== null, screen = player.session.screen;
          if (!preview && screen === 'base') { if (shown || bubblesShown) clearAll(); return; }
          const dt = Math.min(0.05, world.getResource(Time).delta);
          time += dt;
          const eye = world.get(camera, Transform).unwrap().pos as unknown as Vec3;
          const forward = forwardOf(player.yaw, player.pitch);
          const nightVision = player.nightVision;
          const lampOn = !nightVision && (preview || player.lightSeconds > 0);
          const lampDir = forwardOf(player.yaw, player.pitch - HEADLAMP.tiltDownDeg * Math.PI / 180);

          for (let i = 0; i < motes.length; i++) {
            const o = snowOffset(motes[i], time, eye, off);
            const dist = Math.hypot(o[0], o[1], o[2]) || 1e-3;
            const cosView = (o[0] * forward[0] + o[1] * forward[1] + o[2] * forward[2]) / dist;
            const fade = nearFade(dist) * crosshairFade(cosView, dist) * boxFade(o);
            // 灯在眼后 setback 米：用灯到粒子的方向和灯轴夹角判定是否在光锥里。
            const lx = o[0] + lampDir[0] * HEADLAMP.setback, ly = o[1] + lampDir[1] * HEADLAMP.setback, lz = o[2] + lampDir[2] * HEADLAMP.setback;
            const lit = lampOn ? lampLit((lx * lampDir[0] + ly * lampDir[1] + lz * lampDir[2]) / (Math.hypot(lx, ly, lz) || 1)) : 0;
            const alpha = snowAlpha({ lit, nightVision }) * fade;
            const tone = motes[i].tone;
            snow.positions.set(o, i * 3);
            snow.colors.set([tone[0], tone[1], tone[2], alpha], i * 4);
            snow.sizes[i * 2] = alpha > 0.002 ? motes[i].size : 0;
          }
          world.set(snowView.entity, Transform, { pos: [eye[0], eye[1], eye[2]] }).unwrap();
          upload(snow, snowView.handle, true);
          shown = true;

          if (preview || screen === 'dive') {
            const mood = {
              sprinting: player.fovCue?.mode === 'sprint' || player.fovCue?.mode === 'dash' || player.combat.rush?.kind === 'dash',
              lowOxygen: screen === 'dive' && !preview && player.oxygen < RULES.warningSeconds,
            };
            const cluster = stepBubbleEmitter(emitter, dt, mood, { eye, yaw: player.yaw, pitch: player.pitch }, Math.random);
            for (const bubble of cluster ?? []) {
              const slot = slots.find(s => s.bubble === undefined) ?? slots.reduce((a, b) => (b.age > a.age ? b : a));
              slot.bubble = bubble; slot.age = 0;
            }
          }
          let alive = 0;
          for (let i = 0; i < slots.length; i++) {
            const slot = slots[i], bubble = slot.bubble;
            if (bubble !== undefined) {
              slot.age += dt;
              if (slot.age >= bubble.life) slot.bubble = undefined;
            }
            const live = slot.bubble;
            if (live === undefined) { bubbles.colors[i * 4 + 3] = 0; bubbles.sizes[i * 2] = 0; continue; }
            const p = bubblePosition(live, slot.age), a = bubbleAlpha(slot.age, live.life);
            // 世界坐标转相对 eye 偏移并把云锚定到 eye（零旋转），保证世界空间运动且不被远距视锥剔除。
            bubbles.positions.set([p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], i * 3);
            bubbles.colors.set([BUBBLES.color[0], BUBBLES.color[1], BUBBLES.color[2], a], i * 4);
            bubbles.sizes[i * 2] = live.size * (1 - 0.3 * (slot.age / live.life));
            alive++;
          }
          if (alive > 0 || bubblesShown) {
            world.set(bubbleView.entity, Transform, { pos: [eye[0], eye[1], eye[2]] }).unwrap();
            upload(bubbles, bubbleView.handle, true);
            bubblesShown = alive > 0;
          }
        },
      }).unwrap();
      yield () => world.removeSystem(Update, name).unwrap();
    });
  },
};
