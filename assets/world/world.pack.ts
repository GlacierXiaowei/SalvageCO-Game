import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { assetGuid, guidText, PACKAGE_IDS } from '../shared/asset-refs.ts';
import { AUDIO_ENGINE_RESOURCE_KEY, AudioListener } from '@forgeax/engine/audio';
import { Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import { RigidBody, type PhysicsWorld } from '@forgeax/engine/physics';
import { Context, joinPluginFiber, mountPluginAsset, type Plugin } from '@forgeax/engine/plugin';
import { Camera, MeshRenderer } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, worldDespawnScene } from '@forgeax/engine/scene';
import { resolveGameEntity } from '../shared/scene-refs.ts';
import type { SalvagePlayer, SceneMode } from '../../src/view/types.ts';
import { DiveRenderWarmup } from '../../src/view/dive-render-warmup.ts';
export { objects } from '../../src/view/objects.ts';
import { prepareShipDive } from '../../src/logic/dive.ts';
export { combatView } from '../../src/view/combat-view.ts';
export { underwaterVfx } from '../../src/view/underwater-vfx.ts';
export { underwaterCaustics } from '../../src/view/underwater-caustics.ts';
export { soundView } from '../../src/view/sound-view.ts';
import { collectibleAssetRefs } from '../collectibles.pack.ts';
import { COLLECTIBLES } from '../../src/data/collectible-models.ts';
import { collectibleRadius } from '../../src/data/item-gallery.ts';
import { GAME_MESHES } from '../../src/data/game-models.ts';
import { VOXEL_SURFACE_ORDER } from '../../src/data/palette.ts';
import { SOUNDS, type SoundId } from '../../src/data/sounds.ts';
import type { ItemId } from '../../src/data/config.ts';
import type { ItemRefs } from '../../src/view/collectible-fx.ts';
const WORLD_PACKAGE = definePackageId('019fb7ce-3a00-7000-8000-000000000000');
/** 体素模型的四个材质槽（顺序即 VOXEL_SURFACE_ORDER）。 */
const VOXEL_MATERIAL_REFS = VOXEL_SURFACE_ORDER.map(surface =>
  ({ $asset: guidText(assetGuid(PACKAGE_IDS.materials, `material/voxel-${surface}`)) }));
/** 显示插件要加载的网格：GAME_MESHES 里名字以 prefixes 之一开头的那些。 */
const meshRefs = (...prefixes: string[]) => Object.fromEntries(Object.keys(GAME_MESHES)
  .filter(key => prefixes.some(prefix => key.startsWith(prefix)))
  .map(key => [key, { $asset: guidText(assetGuid(PACKAGE_IDS.models, key)) }]));
type Stage = Exclude<SceneMode, 'none'>;

function hasHeldModel(world: World, camera: EntityHandle): boolean {
  const anchors = world.query({ read: [ChildOf, Name] }).unwrap();
  for (const anchor of anchors) {
    if (anchor.get(ChildOf).parent !== camera || anchor.get(Name).value !== 'lab-weapon-anchor') continue;
    for (const part of world.query({ read: [ChildOf], with: [MeshRenderer] }).unwrap()) {
      if (part.get(ChildOf).parent === anchor.entity) return true;
    }
  }
  return false;
}
interface SceneConfig {
  player: string;
  soundView: string;
  scenes: Record<Stage, string>;
  views: Record<'camera' | 'objects' | 'combatView' | 'roomLab' | 'underwaterVfx' | 'underwaterCaustics', string>;
  collectibles: ItemRefs;
  itemRadii: Record<ItemId, number>;
}

export const scene: Plugin.Object<SceneConfig> = {
  name: 'game-3d/scene',
  inject: ['world', 'assets', 'physics', 'pluginPrograms', 'gameHost'],
  async apply(ctx, config) {
    const { assets, world } = ctx;
    if (!assets) throw new Error('scene owner requires assets');

    await ctx.effect(async function* () {
      const playerFiber = (await mountPluginAsset(ctx, config.player)).unwrap();
      yield joinPluginFiber(playerFiber);
      await playerFiber.await();
      const soundFiber = (await mountPluginAsset(ctx, config.soundView)).unwrap();
      yield joinPluginFiber(soundFiber);
      await soundFiber.await();
      const player = ctx.get('salvagePlayer') as SalvagePlayer;
      const views: Record<Stage, string[]> = {
        dive: [config.views.roomLab, config.views.objects, config.views.combatView, config.views.underwaterVfx, config.views.underwaterCaustics],
        gallery: [],
        lobby: [config.views.roomLab],
        'room-lab': [config.views.roomLab, config.views.underwaterVfx, config.views.underwaterCaustics],
      };
      let stopped = false;
      let disposeStage: (() => Promise<void>) | undefined;
      let work: Promise<void> | undefined;
      const wanted = () => stopped ? 'none' : player.desiredStage();
      const reconcile = async () => {
        while (player.sceneMode !== wanted()) {
          if (disposeStage) {
            player.bindSceneEntity(player.sceneMode, null);
            await disposeStage();
            disposeStage = undefined;
            player.bindSceneEntity('none', null);
          }
          const mode = wanted();
          if (mode === 'none') break;

          player.bindSceneEntity(mode, null);
          const lobby = mode === 'lobby';
          player.reportLoadProgress(lobby ? 10 : 15, lobby
            ? 'LOADING // 正在加载作业平台' : 'LOADING // 正在定位作业海域');
          const sourceKey = `scene/${mode}`;
          // This scope is disposed only by the stage manager, after the player unbinds.
          const scope = new Context();
          const closeScope = joinPluginFiber(scope.fiber);
          scope.provide('world', world);
          scope.provide('assets', assets);
          scope.provide('pluginPrograms', ctx.pluginPrograms);
          scope.provide('salvagePlayer', player);
          scope.provide('collectibleRefs', { refs: config.collectibles, itemRadii: config.itemRadii });
          if (ctx.gameHost) scope.provide('gameHost', ctx.gameHost);
          try {
            let mounted = false;
            const dispose = await scope.effect(async function* () {
              const handle = (await assets.load(assets.parseGuid(config.scenes[mode]), 'scene')).unwrap();
              yield () => assets.release(handle).unwrap();
              if (wanted() !== mode) return;
              if (!lobby) player.reportLoadProgress(35, 'LOADING // 正在构建海底沉船');
              if (mode === 'dive' && !player.tutorialMode && !player.inspectLab && !player.ship) prepareShipDive(player);
              const root = assets.instantiate(handle, world).unwrap();
              yield () => worldDespawnScene(world, root).unwrap();
              const gameScene = { root, sourceKey };
              const camera = resolveGameEntity(world, gameScene, 'camera');
              const warmup = mode === 'dive' && player.diveWarmupRequested
                ? new DiveRenderWarmup(world, assets, camera) : undefined;
              if (warmup) yield () => warmup.dispose();
              if (warmup) yield scope.provide('diveRenderWarmup', warmup);
              const lens = world.get(camera, Camera).unwrap();
              world.removeComponent(camera, Camera).unwrap();
              yield scope.provide('gameScene', gameScene);
              const cameraView = (await mountPluginAsset(scope, config.views.camera)).unwrap();
              yield joinPluginFiber(cameraView);
              await cameraView.await();
              if (wanted() !== mode) return;
              player.reportLoadProgress(lobby ? 20 : 45, lobby
                ? 'LOADING // 正在加载母船资源' : 'LOADING // 正在校准水下视角');
              for (const guid of views[mode]) {
                if (wanted() !== mode) return;
                const child = (await mountPluginAsset(scope, guid)).unwrap();
                yield joinPluginFiber(child);
                await child.await();
              }
              if (wanted() !== mode) return;
              const diver = resolveGameEntity(world, gameScene, 'player');
              const activate = () => {
                world.addComponent(camera, { component: Camera, data: lens }).unwrap();
                if (world.hasResource(AUDIO_ENGINE_RESOURCE_KEY)) {
                  world.addComponent(camera, { component: AudioListener, data: {} }).unwrap();
                }
                player.bindSceneEntity(mode, diver);
              };
              yield () => {
                if (world.hasComponent(camera, AudioListener)) world.removeComponent(camera, AudioListener).unwrap();
                if (world.hasComponent(camera, Camera)) world.removeComponent(camera, Camera).unwrap();
              };
              if (mode === 'dive') {
                const physics = world.getResource<PhysicsWorld>('PhysicsWorld');
                const bodies = Array.from(world.query({ with: [RigidBody] }).unwrap(), row => row.entity);
                let preparing = true;
                let drawNext = false;
                let restore: (() => void) | undefined;
                let warmupUntil = 0;
                yield () => restore?.();
                const name = 'salvage-dive-entry';
                world.addSystem(Update, {
                  name, queries: [], after: ['salvage-weapon-render', 'salvage-camera'],
                  before: [PROPAGATE_TRANSFORMS_SYSTEM],
                  fn() {
                    if (restore && (!player.diveWarmupRequested || performance.now() >= warmupUntil)) {
                      restore();
                      restore = undefined;
                      warmup?.dispose();
                    }
                    if (restore) warmup?.tagCamera();
                    if (drawNext) {
                      drawNext = false;
                      if (wanted() === mode && player.diveWarmupRequested) restore = warmup?.draw();
                    }
                    if (!preparing || wanted() !== mode || !physics.hasBody(diver)
                      || !bodies.every(body => !world.hasComponent(body, RigidBody) || physics.hasBody(body))
                      || !hasHeldModel(world, camera)) return;
                    preparing = false;
                    warmupUntil = performance.now() + 4000;
                    activate();
                    drawNext = warmup !== undefined;
                  },
                }).unwrap();
                yield () => world.removeSystem(Update, name).unwrap();
              } else activate();
              mounted = true;
            }, `salvage/stage/${mode}`);
            if (mounted) {
              disposeStage = async () => { await dispose(); await closeScope(); };
              continue;
            }
            await dispose();
          } catch (error) {
            ctx.logger.error(`Salvage stage ${mode} could not load`, error);
            await closeScope();
            const current = wanted() === mode;
            player.bindSceneEntity('none', null, current);
            if (current) break;
            continue;
          }
          await closeScope();
          player.bindSceneEntity('none', null);
        }
      };
      const schedule = () => {
        if (work || stopped) return;
        // Player route changes can originate inside an ECS system.
        work = Promise.resolve().then(reconcile).catch(error => {
          ctx.logger.error('Salvage stage cleanup failed', error);
        }).finally(() => { work = undefined; });
      };
      player.onStageChange = schedule;
      yield async () => {
        stopped = true;
        delete player.onStageChange;
        await work;
        await reconcile();
      };
      schedule();
    });
  },
};

export default definePack({
  schemaVersion: '2.0.0', plugins: true,
  packageId: WORLD_PACKAGE,
  build: () => ok({
    'plugin/scene': {
      kind: 'plugin',
      module: { specifier: './world.pack.ts', export: 'scene' },
      config: {
        player: { $asset: 'c034cc6c-b31f-5b16-89d6-4db4d05939d8' },
        soundView: { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/sound-view')) },
        scenes: Object.fromEntries(['dive', 'gallery', 'room-lab', 'lobby'].map(mode =>
          [mode, { $asset: guidText(assetGuid(PACKAGE_IDS.scene, `scene/${mode}`)) }])),
        views: {
          camera: { $asset: '2056f194-6791-5504-8ae1-d67c2bdfa28a' },
          objects: { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/objects')) },
          combatView: { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/combat-view')) },
          roomLab: { $asset: guidText(assetGuid(PACKAGE_IDS.preview, 'plugin/room-lab')) },
          underwaterVfx: { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/underwater-vfx')) },
          underwaterCaustics: { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/underwater-caustics')) },
        },
        collectibles: collectibleAssetRefs(),
        itemRadii: Object.fromEntries(COLLECTIBLES.map(item => [item.id, collectibleRadius(item)])),
      },
    },
    'plugin/sound-view': {
      kind: 'plugin',
      module: { specifier: './world.pack.ts', export: 'soundView' },
      config: {
        clips: Object.fromEntries((Object.keys(SOUNDS) as SoundId[]).map(id => [id, { $asset: SOUNDS[id].guid }])),
      },
    },
    // 怪物和容器使用通用体素材质，藏品使用独立的模型和材质。
    'plugin/combat-view': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'combatView' },
      config: { meshes: meshRefs('mesh/angler/'), materials: VOXEL_MATERIAL_REFS },
    },
    'plugin/objects': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'objects' },
      config: { meshes: meshRefs('mesh/container/'), materials: VOXEL_MATERIAL_REFS,
        collectibles: collectibleAssetRefs(),
        itemRadii: Object.fromEntries(COLLECTIBLES.map(item => [item.id, collectibleRadius(item)])) },
    },
    'plugin/underwater-vfx': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'underwaterVfx' },
      config: { dropletsMaterial: { $asset: guidText(assetGuid(PACKAGE_IDS.materials, 'material/lab-droplets')) } },
    },
    'plugin/underwater-caustics': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'underwaterCaustics' },
      config: { matteMaterialGuids: [{ $asset: guidText(assetGuid(PACKAGE_IDS.materials, 'material/voxel-matte')) }] },
    },
  }),
});
