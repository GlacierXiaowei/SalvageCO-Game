import { AssetRegistry } from '@forgeax/engine/assets-runtime';
import { createWorldContext, defineComponent, World } from '@forgeax/engine/ecs';
import { INPUT_SNAPSHOT_RESOURCE_KEY } from '@forgeax/engine/input';
import { ChildOf, Children, Name, Transform, worldInstantiateSceneAsset, sceneEntity, worldResolveSceneEntity, scenePlugin } from '@forgeax/engine/scene';
import type { SceneAsset } from '@forgeax/engine/types';
export async function pluginFixture() {
  const assets = new AssetRegistry();
  const world = new World({ assets });
  const ctx = await createWorldContext(world, [scenePlugin()]);
  const SceneInstance = defineComponent('SceneInstance', { source: { type: 'asset<scene>' }, mapping: { type: 'array<entity>' }, state: { type: 'unique<SceneInstanceState>' } });
  world.components.register(SceneInstance).unwrap();
  for (const component of [ChildOf, Children, Name, Transform]) world.components.register(component).unwrap();
  const asset: SceneAsset = { kind: 'scene', entities: {
    player: { components: { Transform: { pos: [0, 0.7, 4] }, Name: { value: 'Diver' } } },
    camera: { components: { Transform: {} } },
  } };
  const source = assets.create(asset).unwrap();
  const root = worldInstantiateSceneAsset(world, source, asset, undefined, new Set(), undefined, 'scene/showcase').unwrap();
  assets.release(source).unwrap();
  const entity = (key: string) => worldResolveSceneEntity(world, root, sceneEntity('scene/showcase', key)).unwrap();
  const off = () => false;
  world.insertResource(INPUT_SNAPSHOT_RESOURCE_KEY, {
    keyboard: { downCode: off, justPressedCode: off }, mouse: { pointerLocked: false, movementDelta: { x: 0, y: 0 }, justPressed: off },
  });
  ctx.provide('physics', {} as never);
  ctx.provide('gameScene', { root });
  return { world, ctx, assets, entity };
}
