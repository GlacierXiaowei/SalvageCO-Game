import { FixedUpdate, Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import { ITEMS, type ContainerKind } from '../data/config.ts';
import { CONTAINER_MODELS, containerSolids, type ContainerPart, containerMeshKey, itemMeshKey } from '../data/game-models.ts';
import { lightColor } from '../data/palette.ts';
import { type Container, type GroundItem } from '../logic/dive.ts';
import { ITEM_AURA, ITEM_SPIN, containerPose, itemLift, turnY } from '../logic/placement.ts';
import { reportViewAssetProgress } from './types.ts';

interface ContainerView { lid: EntityHandle; last: number }
interface ItemView { mesh: EntityHandle; light: EntityHandle | null; phase: number }

/** Child transforms keep mechanical parts and gem lights aligned in both the dive and the gallery. */
export function attachContainerPart(world:World, parent:EntityHandle, kind:ContainerKind, part:ContainerPart) {
  const shape = CONTAINER_MODELS[kind];
  const pivot = part==='lid' ? shape.hinge : [0,0,0];
  const local = (p:readonly number[]) => p.map((v,i)=>v-pivot[i]);
  for (const {min,max} of containerSolids(kind,part)) {
    world.spawn({component:ChildOf,data:{parent}},
      {component:Transform,data:{pos:local(min.map((v,i)=>(v+max[i])/2))}},
      {component:RigidBody,data:{type:part==='lid'?RigidBodyTypeValue.kinematic:RigidBodyTypeValue.static}},
      {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:max.map((v,i)=>(v-min[i])/2)}}).unwrap();
  }
  const lamps = part==='body' && shape.light ? [shape.light] : shape[part].lights ?? [];
  for (const lamp of lamps) world.spawn({component:ChildOf,data:{parent}},
    {component:Transform,data:{pos:local(lamp.at)}},
    {component:PointLight,data:{color:lightColor(lamp.color),intensity:lamp.intensity,range:lamp.range}}).unwrap();
}

export const objects: Plugin.Object<{ meshes: Record<string, string>; materials: string[] }> = {
  name: 'salvage/objects', inject: ['world', 'assets', 'salvagePlayer'],
  async apply(ctx, config) {
    const { world, assets, salvagePlayer: state } = ctx;
    if (!assets) throw new Error('Salvage objects require assets');
    await ctx.effect(async function* () {
      const entries = Object.entries(config.meshes);
      const completeAsset = reportViewAssetProgress(state, entries.length + config.materials.length,
        60, 65, 'LOADING // 正在部署打捞物资');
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
      const entities = new Set<EntityHandle>();
      const containers = new Map<string, ContainerView>();
      const items = new Map<string, ItemView>();
      let seed: number | undefined, clock = 0;
      const keep = (entity: EntityHandle) => { entities.add(entity); return entity; };
      const model = (name: string, key: string, pos: readonly number[], quat: readonly number[]) => {
        const mesh = meshes.get(key);
        if (mesh === undefined) throw new Error(`objects view has no mesh "${key}"; add it to world.pack.ts`);
        return keep(world.spawn(
          { component: Name, data: { value: name } }, { component: Transform, data: { pos: [...pos], quat: [...quat] } },
          { component: MeshFilter, data: { assetHandle: mesh } }, { component: MeshRenderer, data: { materials: [...materials] } },
        ).unwrap());
      };
      const light = (pos: readonly number[], color: string, intensity: number, range: number) => keep(world.spawn(
        { component: Transform, data: { pos: [...pos] } },
        { component: PointLight, data: { color: lightColor(color), intensity, range } }).unwrap());
      const remove = (entity: EntityHandle) => { world.despawn(entity).unwrap(); entities.delete(entity); };

      const makeContainer = (c: Container) => {
        const shape = CONTAINER_MODELS[c.kind], pose = containerPose(c.pos, shape, c.lid);
        const body = model(`${c.id}-body`, containerMeshKey(c.kind, 'body'), pose.body.pos, pose.body.quat);
        const lid = model(`${c.id}-lid`, containerMeshKey(c.kind, 'lid'), pose.lid.pos, pose.lid.quat);
        containers.set(c.id, { lid, last: c.lid });
        attachContainerPart(world,body,c.kind,'body');
        attachContainerPart(world,lid,c.kind,'lid');
      };
      const makeItem = (item: GroundItem, index: number): ItemView => {
        const lift = itemLift(item.id), phase = index * 1.7;
        const mesh = model(item.uid, itemMeshKey(item.id), [item.pos[0], item.pos[1] - lift, item.pos[2]], turnY(phase));
        // 紫色及以上的物品带一圈品质色的光，真的照亮它自己和周围的地板。
        const aura = ITEM_AURA[ITEMS[item.id].quality];
        return { mesh, phase, light: aura ? light([item.pos[0], item.pos[1] + aura.above, item.pos[2]], aura.color, aura.intensity, aura.range) : null };
      };
      yield () => { for (const entity of entities) world.despawn(entity).unwrap(); };
      world.addSystem(Update, {
        name: 'salvage-objects', after: [FixedUpdate], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          clock += world.getResource(Time).delta;
          if (seed !== state.seed) {
            for (const entity of [...entities]) remove(entity);
            containers.clear(); items.clear(); seed = state.seed;
            for (const c of state.containers) makeContainer(c);
          }
          for (const c of state.containers) {
            const view = containers.get(c.id)!;
            if (view.last === c.lid) continue;
            view.last = c.lid;
            const pose = containerPose(c.pos, CONTAINER_MODELS[c.kind], c.lid);
            world.set(view.lid, Transform, { pos: pose.lid.pos, quat: pose.lid.quat }).unwrap();
          }
          state.ground.forEach((item, index) => {
            const view = items.get(item.uid);
            if (item.taken) {
              if (view) { remove(view.mesh); if (view.light !== null) remove(view.light); items.delete(item.uid); }
              return;
            }
            const shown = view ?? makeItem(item, index);
            if (!view) items.set(item.uid, shown);
            // 慢慢转、微微浮动：水里的东西是活的，也和不动的场景分得开。
            const bob = Math.sin(clock * ITEM_SPIN.bobRate + shown.phase) * ITEM_SPIN.bob;
            world.set(shown.mesh, Transform, { pos: [item.pos[0], item.pos[1] - itemLift(item.id) + bob, item.pos[2]],
              quat: turnY(shown.phase + clock * ITEM_SPIN.rate) }).unwrap();
          });
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-objects').unwrap();
    });
  },
};
