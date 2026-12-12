import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { resolveGameEntity } from '../../assets/shared/scene-refs.ts';
import { ANGLER_LIGHT, LURE_COLORS, anglerMeshKey } from '../data/game-models.ts';
import { lightColor } from '../data/palette.ts';
import type { Point } from '../data/ship.ts';
import { facingQuat } from '../logic/atmosphere.ts';
import type { Monster } from '../logic/combat.ts';
import { weaponView } from './weapon-view.ts';
import { createResultVfx3D } from './result-vfx.ts';
import { reportViewAssetProgress } from './types.ts';

interface MonsterView { root: EntityHandle; light: EntityHandle | null; pos: [number, number, number]; yaw: number; pitch: number; dead: number }
const turn = (from: number, to: number, k: number): number => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

/** 正式怪物与结算背景。手持武器和弹体由同场景作用域下的共享 weaponView 管理。 */
export const combatView: Plugin.Object<{ meshes: Record<string, string>; materials: string[] }> = {
  name: 'salvage/combat-view', inject: ['world', 'assets', 'salvagePlayer', 'gameScene'],
  async apply(ctx, config) {
    const { world, assets, salvagePlayer: state } = ctx;
    if (!assets) throw new Error('Salvage combat view requires assets');
    const camera = resolveGameEntity(world, ctx.gameScene, 'camera');
    await ctx.plugin(weaponView, { dive: true }).await();
    await ctx.effect(async function* () {
      const entries = state.ship ? [] : Object.entries(config.meshes);
      const completeAsset = reportViewAssetProgress(state, entries.length + config.materials.length,
        65, 80, 'LOADING // 正在载入深海装备');
      const meshes = new Map<string, ReturnType<Awaited<ReturnType<typeof assets.load<'mesh'>>>['unwrap']>>();
      for (const [key, guid] of entries) {
        const mesh = (await assets.load(assets.parseGuid(guid), 'mesh')).unwrap();
        meshes.set(key, mesh);
        yield () => assets.release(mesh).unwrap();
        completeAsset();
      }
      const materials: ReturnType<Awaited<ReturnType<typeof assets.load<'material'>>>['unwrap']>[] = [];
      for (const guid of config.materials) {
        const material = (await assets.load(assets.parseGuid(guid), 'material')).unwrap();
        materials.push(material);
        yield () => assets.release(material).unwrap();
        completeAsset();
      }
      const meshOf = (key: string) => {
        const mesh = meshes.get(key);
        if (mesh === undefined) throw new Error(`combat view has no mesh "${key}"; add it to world.pack.ts`);
        return mesh;
      };
      const roots = new Set<EntityHandle>();
      /** 一个体素模型实体；给了 parent 就挂在它下面（删除根会连带删除）。 */
      const model = (name: string, key: string, parent?: EntityHandle, pos: Point = [0, 0, 0]): EntityHandle => {
        const entity = world.spawn({ component: Name, data: { value: name } }, { component: Transform, data: { pos: [...pos] } },
          { component: MeshFilter, data: { assetHandle: meshOf(key) } }, { component: MeshRenderer, data: { materials: [...materials] } },
          ...(parent === undefined ? [] : [{ component: ChildOf, data: { parent } }])).unwrap();
        if (parent === undefined) roots.add(entity);
        return entity;
      };
      const lamp = (parent: EntityHandle, at: Point, color: string, intensity: number, range: number): EntityHandle =>
        world.spawn({ component: Transform, data: { pos: [...at] } },
          { component: PointLight, data: { color: lightColor(color), intensity, range } },
          { component: ChildOf, data: { parent } }).unwrap();
      // 删除根会连带删除子实体；场景已经拆掉时句柄可能失效，这里不当成错误。
      const drop = (entity: EntityHandle) => { world.despawn(entity); roots.delete(entity); };

      const monsters = new Map<string, MonsterView>();
      let seed: number | undefined;
      const clearDive = () => {
        for (const view of monsters.values()) drop(view.root);
        monsters.clear();
      };
      yield clearDive;

      function monsterView(m: Monster): MonsterView {
        let view = monsters.get(m.id);
        if (view) return view;
        const root = model(`angler-${m.id}`, anglerMeshKey(m.lure), undefined, m.pos);
        const light = lamp(root, ANGLER_LIGHT.at, LURE_COLORS[m.lure], ANGLER_LIGHT.intensity, ANGLER_LIGHT.range);
        view = { root, light, pos: [...m.pos], yaw: 0, pitch: 0, dead: 0 };
        monsters.set(m.id, view);
        return view;
      }
      function updateMonster(m: Monster, dt: number) {
        const view = monsterView(m), smooth = Math.min(1, dt * 18);
        let bob = Math.sin(m.age * 1.3) * 0.12, scale = m.hurt > 0 ? 1.12 : 1;
        let yaw = view.yaw, pitch = 0;
        if (m.state === 'dead') {
          // 死了：诱饵灯灭掉（灯泡换成不发光的那个网格），头朝下慢慢沉一小段。怪物不掉东西（GDD §12.4）。
          if (view.light !== null) {
            world.despawn(view.light); view.light = null;
            world.set(view.root, MeshFilter, { assetHandle: meshOf(anglerMeshKey('dead')) }).unwrap();
          }
          view.dead = Math.min(2, view.dead + dt);
          bob = -view.dead * 0.6; pitch = -1.1; scale = 1;
        } else if (m.state !== 'idle') {
          const goal = m.state === 'chase' ? state.position : m.home;
          const dx = goal[0] - m.pos[0], dy = goal[1] - m.pos[1], dz = goal[2] - m.pos[2];
          if (Math.hypot(dx, dz) > 0.05) yaw = Math.atan2(dx, -dz);
          pitch = Math.atan2(dy, Math.max(0.5, Math.hypot(dx, dz))) * 0.6;
        }
        for (const axis of [0, 1, 2]) view.pos[axis] += (m.pos[axis] - view.pos[axis]) * smooth;
        view.yaw = turn(view.yaw, yaw, Math.min(1, dt * 6));
        view.pitch += (pitch - view.pitch) * Math.min(1, dt * 6);
        world.set(view.root, Transform, { pos: [view.pos[0], view.pos[1] + bob, view.pos[2]],
          quat: facingQuat(view.yaw, view.pitch), scale: [scale, scale, scale] }).unwrap();
      }
      const warmup = ctx.get('diveRenderWarmup');
      for (const [key, mesh] of meshes) warmup?.mesh(key, mesh, materials);
      const resultVfx = await createResultVfx3D(world, assets, camera, warmup);
      yield () => resultVfx.dispose();

      world.addSystem(Update, {
        name: 'salvage-combat-view', after: [FixedUpdate], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          const dt = world.getResource(Time).delta;
          resultVfx.step(state, dt);
          if (state.session.screen !== 'dive' && !state.resultBackdropActive) { if (monsters.size) clearDive(); return; }
          if (seed !== state.seed) { clearDive(); seed = state.seed; }
          for (const m of state.combat.monsters) updateMonster(m, dt);
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-combat-view').unwrap();
    });
  },
};
