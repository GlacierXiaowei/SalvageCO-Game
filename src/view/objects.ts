import { FixedUpdate, Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import { HEADLAMP, ITEMS, type ContainerKind, type ItemId } from '../data/config.ts';
import { CONTAINER_MODELS, containerSolids, type ContainerPart, containerMeshKey } from '../data/game-models.ts';
import { lightColor } from '../data/palette.ts';
import { flyingLootPosition, type Container, type GroundItem } from '../logic/dive.ts';
import { containerPose, itemLift } from '../logic/placement.ts';
import { COLLECTIBLE_BY_ID } from '../data/collectible-models.ts';
import { loadCollectibleAssets, mountCollectible, type ItemRefs } from './collectible-fx.ts';
import { reportViewAssetProgress } from './types.ts';

interface ContainerView { lid: EntityHandle; last: number; lockerColliders: EntityHandle[] }
type ItemView = ReturnType<typeof mountCollectible>;

function spawnContainerColliders(world:World, parent:EntityHandle, kind:ContainerKind, part:ContainerPart) {
  const pivot = part==='lid' ? CONTAINER_MODELS[kind].hinge : [0,0,0];
  return containerSolids(kind,part).map(({min,max}) =>
    world.spawn({component:ChildOf,data:{parent}},
      {component:Transform,data:{pos:min.map((v,i)=>(v+max[i])/2-pivot[i])}},
      {component:RigidBody,data:{type:part==='lid'?RigidBodyTypeValue.kinematic:RigidBodyTypeValue.static}},
      {component:Collider,data:{shape:ColliderShapeValue.cuboid,halfExtents:max.map((v,i)=>(v-min[i])/2)}}).unwrap(),
  );
}

/** Child transforms keep mechanical parts and gem lights aligned in both the dive and the gallery. */
export function attachContainerPart(world:World, parent:EntityHandle, kind:ContainerKind, part:ContainerPart, solid=true) {
  const shape = CONTAINER_MODELS[kind];
  const pivot = part==='lid' ? shape.hinge : [0,0,0];
  const colliders = solid ? spawnContainerColliders(world,parent,kind,part) : [];
  const lamps = part==='body' && shape.light ? [shape.light] : shape[part].lights ?? [];
  for (const lamp of lamps) world.spawn({component:ChildOf,data:{parent}},
    {component:Transform,data:{pos:lamp.at.map((v,i)=>v-pivot[i])}},
    {component:PointLight,data:{color:lightColor(lamp.color),intensity:lamp.intensity,range:lamp.range}}).unwrap();
  return colliders;
}

const lockerAtRest = (lid:number) => lid === 0 || lid === 1;

export const objects: Plugin.Object<ItemRefs & { collectibles: ItemRefs; itemRadii: Record<ItemId, number> }> = {
  name: 'salvage/objects', inject: ['world', 'assets', 'salvagePlayer'],
  async apply(ctx, config) {
    const { world, assets, salvagePlayer: state } = ctx;
    if (!assets) throw new Error('Salvage objects require assets');
    await ctx.effect(async function* () {
      const entries = Object.entries(config.meshes);
      const fxAssetCount = Object.keys(config.collectibles.meshes).length + config.collectibles.materials.length;
      const completeAsset = reportViewAssetProgress(state, entries.length + config.materials.length + fxAssetCount,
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
      const fx = yield* loadCollectibleAssets(assets, config.collectibles, completeAsset);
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
      const remove = (entity: EntityHandle) => { world.despawn(entity).unwrap(); entities.delete(entity); };

      const makeContainer = (c: Container) => {
        const shape = CONTAINER_MODELS[c.kind], pose = containerPose(c.pos, shape, c.lid);
        const body = model(`${c.id}-body`, containerMeshKey(c.kind, 'body'), pose.body.pos, pose.body.quat);
        const lid = model(`${c.id}-lid`, containerMeshKey(c.kind, 'lid'), pose.lid.pos, pose.lid.quat);
        attachContainerPart(world,body,c.kind,'body');
        const locker = c.kind === 'locker';
        const lidColliders = attachContainerPart(world,lid,c.kind,'lid',!locker || lockerAtRest(c.lid));
        containers.set(c.id, { lid, last: c.lid, lockerColliders: locker ? lidColliders : [] });
      };
      const makeItem = (item: GroundItem, index: number): ItemView => mountCollectible(world, {
        pos: [item.pos[0], item.pos[1] - itemLift(item.id), item.pos[2]],
        item: COLLECTIBLE_BY_ID[item.id], grade: ITEMS[item.id].quality,
        antique: item.antique, baseR: config.itemRadii[item.id],
      }, fx.meshes, fx.materials, index);
      const clearItems = () => {
        for (const view of items.values()) view.dispose();
        items.clear();
      };
      yield () => {
        clearItems();
        for (const entity of entities) world.despawn(entity).unwrap();
      };
      world.addSystem(Update, {
        name: 'salvage-objects', after: [FixedUpdate], before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn() {
          clock += world.getResource(Time).delta;
          fx.updateClock(clock);
          const dim = HEADLAMP.surfaceDim.item;
          fx.setLampDim(dim + (1 - dim) * (state.lampSurface ?? 1));
          if (seed !== state.seed) {
            for (const entity of [...entities]) remove(entity);
            containers.clear(); clearItems(); seed = state.seed;
            for (const c of state.containers) makeContainer(c);
          }
          for (const c of state.containers) {
            const view = containers.get(c.id)!;
            if (view.last === c.lid) continue;
            view.last = c.lid;
            const pose = containerPose(c.pos, CONTAINER_MODELS[c.kind], c.lid);
            world.set(view.lid, Transform, { pos: pose.lid.pos, quat: pose.lid.quat }).unwrap();
            if (c.kind === 'locker') {
              if (lockerAtRest(c.lid)) {
                if (!view.lockerColliders.length) view.lockerColliders = spawnContainerColliders(world,view.lid,c.kind,'lid');
              } else {
                for (const collider of view.lockerColliders.splice(0)) world.despawn(collider).unwrap();
              }
            }
          }
          state.ground.forEach((item, index) => {
            const view = items.get(item.uid);
            if (item.taken) {
              if (view) { view.dispose(); items.delete(item.uid); }
              return;
            }
            const shown = view ?? makeItem(item, index);
            if (!view) items.set(item.uid, shown);
            shown.update(clock);
          });
          state.flyingLoot.forEach((flight, index) => {
            const { item } = flight;
            const view = items.get(item.uid) ?? makeItem(item, state.ground.length + index);
            items.set(item.uid, view);
            const [x, y, z] = flyingLootPosition(flight);
            view.update(clock, [x, y - itemLift(item.id), z]);
          });
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-objects').unwrap();
    });
  },
};
