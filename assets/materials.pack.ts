import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok } from '@forgeax/engine/types';
import { LIT, UNLIT, VOXEL_SURFACES, WATER } from '../src/data/palette.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';

// 颜色表在 src/data/palette.ts；这里只把它变成材质资产。
export { MATERIAL_NAMES } from '../src/data/palette.ts';

const { matte, metal, gloss, glow } = VOXEL_SURFACES;
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.materials, name: 'Salvage / Plain surfaces',
  build: () => ok({
    ...Object.fromEntries(Object.entries(LIT).map(([id, m]) =>
      [`material/${id}`, Materials.standard({ baseColor: m.color, roughness: m.roughness })])),
    ...Object.fromEntries(Object.entries(UNLIT).map(([id, color]) => [`material/${id}`, Materials.unlit(color)])),
    'material/water': Materials.unlit(WATER, { renderState: { cullMode: 'none' } }),
    // 体素模型：底色白色，颜色在顶点色里。
    'material/voxel-matte': Materials.standard({ baseColor: [1, 1, 1, 1], ...matte }),
    'material/voxel-metal': Materials.standard({ baseColor: [1, 1, 1, 1], ...metal }),
    'material/voxel-gloss': Materials.standard({ baseColor: [1, 1, 1, 1], ...gloss }),
    'material/voxel-glow': Materials.unlit([glow.strength, glow.strength, glow.strength, 1]),
  }),
});
