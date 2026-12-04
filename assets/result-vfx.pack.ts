import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, RenderQueue } from '@forgeax/engine/types';

export const RESULT_VFX_PACKAGE_ID = definePackageId('019fb7ce-4500-7000-8000-000000000000');

const planarWaterBlend = {
  depthWriteEnabled: false,
  depthCompare: 'always',
  cullMode: 'none',
  fog: false,
  blend: {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  },
} as const;

export default definePack({
  schemaVersion: '2.0.0',
  packageId: RESULT_VFX_PACKAGE_ID,
  name: 'Salvage / Result screen 3D planar voxel VFX materials',
  build: () => ok({
    // 撤离成功：与水雷/潮浪同源的清透无光照半透明体素水幕材质（线性 RGB）
    'material/result-water-sea': Materials.unlit([0.18, 0.62, 0.96, 0.50], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    'material/result-water-foam': Materials.unlit([0.76, 0.96, 1.0, 0.44], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    'material/result-water-deep': Materials.unlit([0.08, 0.42, 0.90, 0.54], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    // 紧急救援：红色潜航傀同源体素冲击波环材质
    'material/result-red-core': Materials.unlit([0.98, 0.14, 0.30, 0.68], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    'material/result-red-deep': Materials.unlit([0.64, 0.05, 0.16, 0.54], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    'material/result-red-bright': Materials.unlit([1.0, 0.54, 0.62, 0.46], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    // 平面硬边方形粒子专用透明材质（颜色由顶点色驱动）
    'material/result-droplets': Materials.unlit([1, 1, 1, 1], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
    // 3D 海底压暗幕布 Quad 专用无光照透明双面材质（颜色与透明度由顶点色 RGBA 驱动）
    'material/result-ocean-veil': Materials.unlit([1, 1, 1, 1], { queue: RenderQueue.Transparent, renderState: planarWaterBlend }),
  }),
});
