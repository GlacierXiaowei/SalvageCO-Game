import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, RenderQueue } from '@forgeax/engine/types';
import { LIT, UNLIT, VOXEL_SURFACES, WATER } from '../src/data/palette.ts';
import { GRADES } from '../src/view/collectible-fx.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';

// 颜色表在 src/data/palette.ts；这里只把它变成材质资产。
export { MATERIAL_NAMES } from '../src/data/palette.ts';

const { matte, metal, gloss, glow } = VOXEL_SURFACES;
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
  surfaceModule: 'salvage_lab::collectible_fx', queue: RenderQueue.Transparent, renderState,
  parameters: [{ name: 'grade', type: 'f32' }, { name: 'mode', type: 'f32' }], values: { grade, mode } });
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.materials, name: 'Salvage / Plain surfaces',
  build: () => ok({
    ...Object.fromEntries(Object.entries(LIT).map(([id, m]) =>
      [`material/${id}`, Materials.lambert({ baseColor: m.color })])),
    ...Object.fromEntries(Object.entries(UNLIT).map(([id, color]) => [`material/${id}`, Materials.unlit(color)])),
    'material/water': Materials.unlit(WATER, { renderState: { cullMode: 'none' } }),
    // 体素模型：底色白色，颜色在顶点色里。
    'material/voxel-matte': Materials.standard({ baseColor: [1, 1, 1, 1], ...matte }),
    'material/voxel-metal': Materials.standard({ baseColor: [1, 1, 1, 1], ...metal }),
    'material/voxel-gloss': Materials.standard({ baseColor: [1, 1, 1, 1], ...gloss }),
    'material/voxel-glow': Materials.unlit([glow.strength, glow.strength, glow.strength, 1]),
    // 藏品 A 版（主排）：原生标准体素材质，无自发光、无点光；B 版 item-lit-* 走 collectible_surface 做克制微亮。
    'material/item-matte': Materials.standard({ baseColor: [1,1,1,1], roughness: .94, metallic: 0 }),
    'material/item-metal': Materials.standard({ baseColor: [1,1,1,1], roughness: .32, metallic: .72 }),
    'material/item-gloss': Materials.standard({ baseColor: [1,1,1,1], roughness: .24, metallic: .04, clearcoat: .56, staticSwitches: { clearcoat: true } }),
    ...Object.fromEntries(GRADES.flatMap((grade, g) => ['matte', 'metal', 'gloss'].map((kind, k) =>
      [`material/item-lit-${kind}-${grade}`, Materials.standard({
        surfaceModule: 'salvage_lab::collectible_surface',
        parameters: [{ name: 'grade', type: 'f32' }, { name: 'kind', type: 'f32' }],
        values: { grade: g, kind: k } })]))),
    'material/item-translucent': Materials.unlit([1,1,1,.28], {
      queue: RenderQueue.Transparent, renderState: { ...waterBlend, cullMode: 'back' } }),
    'material/item-glow': Materials.unlit([.88,.88,.88,1]),
    // 藏品体素粒子：同一份 salvage_lab::collectible_fx，按 mode 切换（0 品质方块微粒 1 品质体素轻雾 2 古董七彩微粒 3 古董七彩轻雾）。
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
