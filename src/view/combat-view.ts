import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { resolveGameEntity } from '../../assets/shared/scene-refs.ts';
import { ANGLER_LIGHT, HAND_MESH, HAND_VIEW, LURE_COLORS, SPEAR_MESH, anglerMeshKey, spearModel, toolMeshKey, toolModel } from '../data/game-models.ts';
import { lightColor } from '../data/palette.ts';
import type { Point } from '../data/ship.ts';
import { facingQuat } from '../logic/atmosphere.ts';
import type { Monster } from '../logic/combat.ts';
import { activeDiveTool } from '../logic/dive.ts';
import { createResultVfx3D } from './result-vfx.ts';
import { reportViewAssetProgress } from './types.ts';

interface MonsterView { root: EntityHandle; light: EntityHandle | null; pos: [number, number, number]; yaw: number; pitch: number; dead: number }
const turn = (from: number, to: number, k: number): number => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

/**
 * 战斗的显示层：鮟鱇（含诱饵灯）、射出去的鱼叉、第一人称的手和手里的工具。
 * 只读 src/logic/combat.ts 的状态，不改规则；模型是 src/data/game-models.ts 里的体素网格，每个模型一个实体。
 * 发光的部位（诱饵灯、叉子尾部的标记）带同色点光，挂在模型下面跟着动（美术铁律 22）。只在潜水画面存在。
 */
export const combatView: Plugin.Object<{ meshes: Record<string, string>; materials: string[] }> = {
  name: 'salvage/combat-view', inject: ['world', 'assets', 'salvagePlayer', 'gameScene'],
  async apply(ctx, config) {
    const { world, assets, salvagePlayer: state } = ctx;
    if (!assets) throw new Error('Salvage combat view requires assets');
    const camera = resolveGameEntity(world, ctx.gameScene, 'camera');
    await ctx.effect(async function* () {
      const entries = Object.entries(config.meshes);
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
      const spears = new Map<number, EntityHandle>();
      const spearLight = spearModel().lights?.[0];
      let hand: EntityHandle | null = null, tool: EntityHandle | null = null, toolKey = '';
      let seed: number | undefined, shots = 0, kits = 0, kick = 0, dip = 0, clock = 0;
      const clearDive = () => {
        for (const view of monsters.values()) drop(view.root);
        for (const entity of spears.values()) drop(entity);
        monsters.clear(); spears.clear();
      };
      const clearHand = () => {
        if (hand !== null) world.despawn(hand);
        hand = null; tool = null; toolKey = '';
      };
      yield () => { clearHand(); for (const entity of [...roots]) drop(entity); };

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
      function updateHand(dt: number) {
        const c = state.combat;
        if (hand === null) { hand = model('diver-hand', HAND_MESH, camera, HAND_VIEW.pivot); shots = c.shotCount; kits = c.kits; }
        // 消耗时槽位立即清空，手里的修复器仍随使用动作收回。
        if (c.kits < kits) dip = 0.5;
        const equipped = activeDiveTool(state.session.dive) ?? (dip > 0 && c.tool === 'repair' ? 'repair' : undefined);
        const loaded = equipped === 'harpoon' && c.loaded;
        const key = `${equipped}|${loaded}`;
        if (key !== toolKey) {
          if (tool !== null) world.despawn(tool);
          tool = null;
          if (equipped) {
            const held = toolModel(equipped, loaded);
            tool = model(`tool-${equipped}`, toolMeshKey(equipped, loaded), hand, HAND_VIEW.grip);
            world.set(tool, Transform, { quat: [Math.sin(held.tilt / 2), 0, 0, Math.cos(held.tilt / 2)],
              scale: [held.scale, held.scale, held.scale] }).unwrap();
            for (const l of held.model.lights ?? []) lamp(tool, l.at, l.color, l.intensity, l.range);
          }
          toolKey = key;
        }
        // 发射和用掉修复器都只在状态里留下计数的变化，这里据此起一个短动作。
        if (c.shotCount > shots) kick = 0.18;
        shots = c.shotCount; kits = c.kits;
        kick = Math.max(0, kick - dt); dip = Math.max(0, dip - dt);
        const swing = Math.sin(Math.min(1, c.swing / 0.25) * Math.PI);
        const recoil = kick / 0.18, use = Math.sin(dip / 0.5 * Math.PI), lower = c.reload > 0 ? 1 : 0;
        const sway = Math.sin(clock * 1.6) * 0.006;
        world.set(hand, Transform, {
          pos: [HAND_VIEW.pivot[0], HAND_VIEW.pivot[1] + sway - lower * 0.1 - use * 0.03, HAND_VIEW.pivot[2] + recoil * 0.06],
          quat: facingQuat(-HAND_VIEW.yaw - swing * 0.3, HAND_VIEW.pitch - swing * 0.75 + recoil * 0.12 + use * 0.3 - lower * 0.35),
        }).unwrap();
      }

      const resultVfx = await createResultVfx3D(world, assets, camera);
      yield () => resultVfx.dispose();

      world.addSystem(Update, {
        name: 'salvage-combat-view', after: [FixedUpdate], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          const dt = world.getResource(Time).delta;
          clock += dt;
          resultVfx.step(state, dt);
          if (state.session.screen !== 'dive') { if (monsters.size || spears.size) clearDive(); clearHand(); return; }
          if (seed !== state.seed) { clearDive(); seed = state.seed; }
          for (const m of state.combat.monsters) updateMonster(m, dt);
          const flying = new Set<number>();
          for (const s of state.combat.shots) {
            flying.add(s.id);
            let entity = spears.get(s.id);
            if (entity === undefined) {
              entity = model(`spear-${s.id}`, SPEAR_MESH, undefined, s.pos);
              if (spearLight) lamp(entity, spearLight.at, spearLight.color, spearLight.intensity, spearLight.range);
              spears.set(s.id, entity);
            }
            world.set(entity, Transform, { pos: [...s.pos],
              quat: facingQuat(Math.atan2(s.dir[0], -s.dir[2]), Math.asin(Math.max(-1, Math.min(1, s.dir[1])))) }).unwrap();
          }
          for (const [id, entity] of spears) if (!flying.has(id)) { drop(entity); spears.delete(id); }
          updateHand(dt);
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-combat-view').unwrap();
    });
  },
};
