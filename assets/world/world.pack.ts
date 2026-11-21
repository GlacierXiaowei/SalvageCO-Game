import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { assetGuid, guidText, PACKAGE_IDS } from '../shared/asset-refs.ts';
import { joinPluginFiber, mountPluginAsset, type Plugin } from '@forgeax/engine/plugin';
import { worldDespawnScene } from '@forgeax/engine/scene';
import type {} from '../shared/scene-refs.ts';
export { objects } from '../../src/view/objects.ts';
export { combatView } from '../../src/view/combat-view.ts';
export { soundView } from '../../src/view/sound-view.ts';
import { GAME_MESHES } from '../../src/data/game-models.ts';
import { VOXEL_SURFACE_ORDER } from '../../src/data/palette.ts';
import { SOUNDS } from '../../src/data/sounds.ts';
const WORLD_PACKAGE = definePackageId('019fb7ce-3a00-7000-8000-000000000000');
/** 体素模型的四个材质槽（顺序即 VOXEL_SURFACE_ORDER）。 */
const VOXEL_MATERIAL_REFS = VOXEL_SURFACE_ORDER.map(surface =>
  ({ $asset: guidText(assetGuid(PACKAGE_IDS.materials, `material/voxel-${surface}`)) }));
/** 显示插件要加载的网格：GAME_MESHES 里名字以 prefixes 之一开头的那些。 */
const meshRefs = (...prefixes: string[]) => Object.fromEntries(Object.keys(GAME_MESHES)
  .filter(key => prefixes.some(prefix => key.startsWith(prefix)))
  .map(key => [key, { $asset: guidText(assetGuid(PACKAGE_IDS.models, key)) }]));
export const scene: Plugin.Object<{ readonly scene: string; readonly children: readonly string[] }> =
  {
    name: 'game-3d/scene',
    inject: ['world', 'assets', 'physics', 'pluginPrograms'],
    async apply(ctx, config) {
      const assets = ctx.assets;
      if (!assets) throw new Error('scene owner requires assets');
      const loaded = await assets.load(assets.parseGuid(config.scene), 'scene');
      if (!loaded.ok) throw loaded.error;
      // Register each inverse immediately; generator disposal joins children before scene data.
      await ctx.effect(async function* () {
        const handle = loaded.value;
        yield () => {
          assets.release(handle).unwrap();
        };
        const root = assets.instantiate(handle, ctx.world).unwrap();
        yield () => worldDespawnScene(ctx.world, root).unwrap();
        yield ctx.provide('gameScene', { root });
        for (const guid of config.children) {
          const child = await mountPluginAsset(ctx, guid);
          if (!child.ok) throw child.error;
          yield joinPluginFiber(child.value);
        }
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
        scene: { $asset: guidText(assetGuid(PACKAGE_IDS.scene, 'scene/showcase')) },
        children: [
          { $asset: 'c034cc6c-b31f-5b16-89d6-4db4d05939d8' },
          { $asset: '2056f194-6791-5504-8ae1-d67c2bdfa28a' },
          { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/objects')) },
          { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/combat-view')) },
          { $asset: guidText(assetGuid(WORLD_PACKAGE, 'plugin/sound-view')) },
          { $asset: guidText(assetGuid(PACKAGE_IDS.preview, 'plugin/room-lab')) },
        ],
      },
    },
    // 音效：片段的 GUID 在 src/data/sounds.ts（来自 assets/audio/*.wav.meta.json）。
    'plugin/sound-view': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'soundView' },
      config: { clips: Object.fromEntries(Object.entries(SOUNDS).map(([id, sound]) => [id, { $asset: sound.guid }])) },
    },
    // 两个显示插件用的都是体素网格（assets/models.pack.ts）和四个体素材质。
    'plugin/combat-view': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'combatView' },
      config: { meshes: meshRefs('mesh/angler/', 'mesh/tool/', 'mesh/hand', 'mesh/spear'), materials: VOXEL_MATERIAL_REFS },
    },
    'plugin/objects': {
      kind: 'plugin', module: { specifier: './world.pack.ts', export: 'objects' },
      config: { meshes: meshRefs('mesh/container/', 'mesh/item/'), materials: VOXEL_MATERIAL_REFS },
    },
  }),
});
