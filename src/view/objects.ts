import { FixedTime, FixedUpdate, Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import { HEADLAMP, TUNING, type ContainerKind, type ItemId } from '../data/config.ts';
import { CONTAINER_MODELS, containerSolids, type ContainerPart, containerMeshKey } from '../data/game-models.ts';
import { lightColor } from '../data/palette.ts';
import { flyingLootPosition, type Container, type GroundItem } from '../logic/dive.ts';
import { containerPose, itemLift } from '../logic/placement.ts';
import { COLLECTIBLE_BY_ID } from '../data/collectible-models.ts';
import { ITEM_MATS, mountCollectible, type ItemRefs } from './collectible-fx.ts';
import { createLootResidency, lootAssetNeeds, lootParticleSeed } from './loot-residency.ts';
import { reportViewAssetProgress } from './types.ts';

interface ContainerView { body: EntityHandle; lid: EntityHandle; last: number; lockerColliders: EntityHandle[] }
type ItemView = ReturnType<typeof mountCollectible>;
const BOX_PRELOAD_RADIUS = 6;
const DISPLAY_RADIUS = 20;
const PARTICLES_PER_UPDATE = 8;

type Needs = ReturnType<typeof lootAssetNeeds>;
type ResidentItem = {
  view: ItemView;
  needs: Needs;
  outsideAt?: number;
  retiring: boolean;
};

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
      const fx = createLootResidency(assets, config.collectibles);
      yield () => fx.dispose();
      const nearby = (pos: readonly number[], radius: number) => {
        const [x,y,z] = state.position;
        return (pos[0]-x)**2 + (pos[1]-y)**2 + (pos[2]-z)**2 <= radius**2;
      };
      const needsCache = new WeakMap<Container['contents'][number], Needs>();
      const needsFor = (uid: string, item: Container['contents'][number]) => {
        let needs = needsCache.get(item);
        if (!needs) {
          needs = lootAssetNeeds(COLLECTIBLE_BY_ID[item.id], item.antique, lootParticleSeed(uid));
          needsCache.set(item, needs);
        }
        return needs;
      };
      const boxNeeds = () => state.containers
        .filter(c => c.lid < TUNING.lootLaunchLid && (c.opening.started || nearby(c.pos, BOX_PRELOAD_RADIUS)))
        .flatMap(c => c.contents.map((item, i) => needsFor(`${c.id}-${i}`, item)));
      const keys = (needs: readonly Needs[]) => [
        ...needs.flatMap(n => n.model), ...needs.flatMap(n => n.particles),
      ];
      const first = keys([...state.ground.filter(item => !item.taken && nearby(item.pos, DISPLAY_RADIUS))
        .map(item => needsFor(item.uid, item)), ...boxNeeds()]);
      if (state.sceneMode === 'dive') first.push(...ITEM_MATS);
      const completeAsset = reportViewAssetProgress(state, entries.length + config.materials.length + new Set(first).size,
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
      await fx.prime(first, completeAsset);
      const entities = new Set<EntityHandle>();
      const containers = new Map<string, ContainerView>();
      const items = new Map<string, ResidentItem>();
      let ground = state.ground;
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
        const shape = CONTAINER_MODELS[c.kind], pose = containerPose(c.pos, shape, c.lid, c.facing);
        const body = model(`${c.id}-body`, containerMeshKey(c.kind, 'body'), pose.body.pos, pose.body.quat);
        const lid = model(`${c.id}-lid`, containerMeshKey(c.kind, 'lid'), pose.lid.pos, pose.lid.quat);
        attachContainerPart(world,body,c.kind,'body');
        const locker = c.kind === 'locker';
        const lidColliders = attachContainerPart(world,lid,c.kind,'lid',!locker || lockerAtRest(c.lid));
        containers.set(c.id, { body, lid, last: c.lid, lockerColliders: locker ? lidColliders : [] });
      };
      const makeItem = (item: GroundItem): ItemView => mountCollectible(world, {
        pos: [item.pos[0], item.pos[1] - itemLift(item.id), item.pos[2]],
        item: COLLECTIBLE_BY_ID[item.id], grade: COLLECTIBLE_BY_ID[item.id].grade,
        antique: item.antique, baseR: config.itemRadii[item.id],
      }, fx.meshes, fx.materials, lootParticleSeed(item.uid), true);
      const clearItems = () => {
        for (const item of items.values()) item.view.dispose();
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
          if (seed !== state.seed) {
            for (const entity of [...entities]) remove(entity);
            containers.clear(); clearItems(); seed = state.seed;
          }
          let boxBudget = 2;
          for (const c of state.containers) {
            const view = containers.get(c.id);
            if (state.ship && !nearby(c.pos, 36)) {
              if (view) { remove(view.body); remove(view.lid); containers.delete(c.id); }
              continue;
            }
            if (!view) {
              if (!state.ship || boxBudget-- > 0) makeContainer(c);
              continue;
            }
            if (view.last === c.lid) continue;
            view.last = c.lid;
            const pose = containerPose(c.pos, CONTAINER_MODELS[c.kind], c.lid, c.facing);
            world.set(view.lid, Transform, { pos: pose.lid.pos, quat: pose.lid.quat }).unwrap();
            if (c.kind === 'locker') {
              if (lockerAtRest(c.lid)) {
                if (!view.lockerColliders.length) view.lockerColliders = spawnContainerColliders(world,view.lid,c.kind,'lid');
              } else {
                for (const collider of view.lockerColliders.splice(0)) world.despawn(collider).unwrap();
              }
            }
          }
          if (ground !== state.ground) {
            clearItems();
            ground = state.ground;
          }
          const tick = world.getResource(FixedTime).tick;
          const visible = new Map<string, { item: GroundItem; needs: Needs; flight?: GroundItem['pos'] }>();
          for (const flight of state.flyingLoot) {
            const { item } = flight;
            const pos = flyingLootPosition(flight);
            if (nearby(pos, DISPLAY_RADIUS)) visible.set(item.uid, { item, needs: needsFor(item.uid, item), flight: pos });
          }
          for (const item of ground) {
            if (item.taken) {
              items.get(item.uid)?.view.dispose();
              items.delete(item.uid);
            } else if (nearby(item.pos, DISPLAY_RADIUS)) {
              visible.set(item.uid, { item, needs: needsFor(item.uid, item) });
            }
          }
          // A retiring instance owns its handles until its last entity is gone.
          fx.sync(keys([
            ...[...visible.values()].filter(({item}) => !items.has(item.uid)).map(({needs}) => needs),
            ...boxNeeds(), ...[...items.values()].map(({needs}) => needs),
          ]));
          const dim = HEADLAMP.surfaceDim.item;
          fx.tick(clock, dim + (1 - dim) * (state.lampSurface ?? 1));
          let budget = PARTICLES_PER_UPDATE;
          for (const [uid, { item, needs, flight }] of visible) {
            let resident = items.get(uid);
            if (!resident) {
              if (!fx.ready(needs.model)) continue;
              const view = makeItem(item);
              resident = { view, needs, retiring: false };
              items.set(uid, resident);
            }
            if (resident.retiring) continue;
            resident.outsideAt = undefined;
            if (budget && fx.ready(needs.particles)) budget -= resident.view.prepareParticles(budget);
            resident.view.update(clock, flight && [flight[0], flight[1] - itemLift(item.id), flight[2]]);
          }
          for (const [uid, resident] of items) {
            if (!resident.retiring && visible.has(uid)) continue;
            resident.outsideAt ??= tick;
            if (!budget || tick <= resident.outsideAt) continue;
            resident.retiring = true;
            budget -= resident.view.retire(budget);
            if (resident.view.retired) items.delete(uid);
          }
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-objects').unwrap();
    });
  },
};
