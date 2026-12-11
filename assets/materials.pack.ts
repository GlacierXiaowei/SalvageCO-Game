import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, RenderQueue } from '@forgeax/engine/types';
import { LIT, UNLIT, VOXEL_SURFACES, WATER } from '../src/data/palette.ts';
import { GRADES } from '../src/view/collectible-fx.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';

// 颜色表在 src/data/palette.ts；这里只把它变成材质资产。
export { MATERIAL_NAMES } from '../src/data/palette.ts';

const { metal, gloss, glow, 'cockpit-glass': cockpitGlass } = VOXEL_SURFACES;
const waterBlend = {
  depthWriteEnabled: false, cullMode: 'none',
  blend: {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  },
} as const;
const sparkBlend = {
  depthWriteEnabled: false, cullMode: 'none',
  blend: {
    color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  },
} as const;
const itemFx = (grade: number, mode: number, renderState: typeof sparkBlend | typeof waterBlend) => Materials.standard({
  surfaceModule: mode < 2 ? 'salvage_lab::collectible_fx' : 'salvage_lab::collectible_palette', queue: RenderQueue.Transparent, renderState,
  parameters: [{ name: 'grade', type: 'f32' }, { name: 'mode', type: 'f32' }, { name: 'clock', type: 'f32' }], values: { grade, mode, clock: 0 } });
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.materials, name: 'Salvage / Plain surfaces',
  build: () => ok({
    ...Object.fromEntries(Object.entries(LIT).map(([id, m]) =>
      [`material/${id}`, Materials.lambert({ baseColor: m.color })])),
    ...Object.fromEntries(Object.entries(UNLIT).map(([id, color]) => [`material/${id}`, Materials.unlit(color)])),
    'material/water': Materials.unlit(WATER, { renderState: { cullMode: 'none' } }),
    // 体素模型：底色白色，颜色在顶点色里。
    // 哑光体素：挂水下焦散着色模块（surface_v1 内部锁定全哑光 metallic=0 / roughness=1 与顶点色）；
    // causticsStrength 默认 0（与基线一致），由 src/view/underwater-caustics.ts 在船外淡入。
    'material/voxel-matte': Materials.standard({
      surfaceModule: 'salvage_underwater::caustics',
      parameters: [{ name: 'causticsStrength', type: 'f32' }, { name: 'lampDim', type: 'f32' }],
      values: { causticsStrength: 0, lampDim: 1 } }),
    'material/voxel-metal': Materials.standard({ baseColor: [1, 1, 1, 1], ...metal }),
    'material/voxel-gloss': Materials.standard({ baseColor: [1, 1, 1, 1], ...gloss }),
    'material/voxel-glow': Materials.unlit([glow.strength, glow.strength, glow.strength, 1]),
    'material/voxel-cockpit-glass': Materials.unlit([1, 1, 1, cockpitGlass.opacity], {
      queue: RenderQueue.Transparent, renderState: { ...waterBlend, cullMode: 'back' } }),
    // 藏品本体：全品质统一走 collectible_surface（360° 固有色自亮保底 + 菲涅尔轮廓光，固定本体色提亮），无点光。
    ...Object.fromEntries(['matte', 'metal', 'gloss'].map((kind, k) =>
      [`material/item-lit-${kind}`, Materials.standard({
        surfaceModule: 'salvage_lab::collectible_surface',
        parameters: [{ name: 'kind', type: 'f32' }, { name: 'lampDim', type: 'f32' }],
        values: { kind: k, lampDim: 1 } })])),
    'material/item-translucent': Materials.unlit([1,1,1,.28], {
      queue: RenderQueue.Transparent, renderState: { ...waterBlend, cullMode: 'back' } }),
    'material/item-glow': Materials.unlit([.88,.88,.88,1]),
    // 藏品体素粒子：品质色与古董七彩各用独立 surface，按 mode 区分微粒与轻雾。
    ...Object.fromEntries(GRADES.flatMap((grade, g) => [['spark', 0, sparkBlend], ['mist', 1, waterBlend]].map(([name, mode, blend]) =>
      [`material/item-${name}-${grade}`, itemFx(g, mode as number, blend as typeof sparkBlend)]))),
    'material/item-antique-spark': itemFx(0, 2, sparkBlend),
    'material/item-antique-mist': itemFx(0, 3, waterBlend),
    'material/lab-hardware': Materials.standard({
      surfaceModule: 'salvage_lab::active_hardware',
      parameters: [{ name: 'effectKind', type: 'f32' }, { name: 'activity', type: 'f32' }],
      values: { effectKind: 0, activity: 0 } }),
    'material/lab-shell': Materials.standard({
      surfaceModule: 'salvage_lab::pressure_shell', queue: RenderQueue.Transparent, renderState: waterBlend,
      parameters: [{ name: 'effectKind', type: 'f32' }], values: { effectKind: 0 } }),
    'material/uv-scatter': Materials.standard({
      surfaceModule: 'salvage_lab::uv_scatter', queue: RenderQueue.Transparent, renderState: sparkBlend,
      parameters: [{ name: 'strength', type: 'f32' }], values: { strength: 0.26 } }),
    'material/lab-droplets': Materials.unlit([1, 1, 1, 1], { queue: RenderQueue.Transparent, renderState: waterBlend }),
    'material/lab-sparks': Materials.unlit([1, 1, 1, 1], { queue: RenderQueue.Transparent, renderState: sparkBlend }),
    // 震荡水雷体素水雾块：半透明无光照，多块叠加出体积感（线性 RGB，浅亮海蓝 / 青白泡沫）。
    'material/lab-mist-sea': Materials.unlit([0.22, 0.62, 0.95, 0.46], { queue: RenderQueue.Transparent, renderState: waterBlend }),
    'material/lab-mist-foam': Materials.unlit([0.70, 0.92, 1.0, 0.38], { queue: RenderQueue.Transparent, renderState: waterBlend }),
    'material/lab-mist-mutant': Materials.unlit([0.66, 0.14, 0.56, 0.42], { queue: RenderQueue.Transparent, renderState: waterBlend }),
    'material/lab-mist-spore': Materials.unlit([0.88, 0.34, 0.72, 0.34], { queue: RenderQueue.Transparent, renderState: waterBlend }),
    // E 技能体素潮浪的深蓝浪身（与上面两块水雾材质混排，叠出厚水的层次）。
    'material/lab-wave-deep': Materials.unlit([0.08, 0.40, 0.88, 0.52], { queue: RenderQueue.Transparent, renderState: waterBlend }),
    'material/lab-shard-steel': Materials.lambert({ baseColor: [0.141, 0.184, 0.198, 1] }),
    'material/lab-shard-rust': Materials.lambert({ baseColor: [0.080, 0.065, 0.053, 1] }),
    'material/lab-shard-brass': Materials.lambert({ baseColor: [0.397, 0.231, 0.044, 1] }),
    // 实怪死亡瓦解碎块：变异血肉（暗紫红）与甲壳（深蓝黑）。
    'material/lab-shard-flesh': Materials.lambert({ baseColor: [0.20, 0.08, 0.14, 1] }),
    'material/lab-shard-chitin': Materials.lambert({ baseColor: [0.045, 0.06, 0.11, 1] }),
  }),
});
