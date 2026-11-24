import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, type TextureAsset } from '@forgeax/engine/types';
import { LIT, UNLIT, VOXEL_SURFACES, WATER } from '../src/data/palette.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';

// 颜色表在 src/data/palette.ts；这里只把它变成材质资产。
export { MATERIAL_NAMES } from '../src/data/palette.ts';

const f32Buf = new Float32Array(1);
const u32Buf = new Uint32Array(f32Buf.buffer);
function floatToHalf(value: number): number {
  const v = Math.max(0, Math.min(1, value));
  if (v === 0) return 0;
  if (v === 1) return 0x3c00;
  f32Buf[0] = v;
  const x = u32Buf[0];
  const exp = ((x >> 23) & 0xff) - 127 + 15;
  if (exp <= 0) return exp < -10 ? 0 : ((0x800000 | (x & 0x7fffff)) >> (14 - exp));
  return ((x >> 16) & 0x8000) | (exp << 10) | ((x >> 13) & 0x3ff);
}

/** 16^3 线性 rgba16float 3D LUT：在感知空间压实暗部灰位并温和提纯中间调。 */
function buildPopLutTexture(): TextureAsset {
  const size = 16;
  const half = new Uint16Array(size * size * size * 4);
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const sCurve = 0.34;
  const satBoost = 1.16;
  let offset = 0;
  for (let z = 0; z < size; z++) {
    const bLin = z / (size - 1);
    for (let y = 0; y < size; y++) {
      const gLin = y / (size - 1);
      for (let x = 0; x < size; x++) {
        const rLin = x / (size - 1);
        const toPerceptual = (c: number) => c ** (1 / 2.2);
        const toLinear = (p: number) => clamp01(p) ** 2.2;
        const curve = (p: number) => p * (1 - sCurve) + (p * p * (3 - 2 * p)) * sCurve;
        let rp = curve(toPerceptual(rLin));
        let gp = curve(toPerceptual(gLin));
        let bp = curve(toPerceptual(bLin));
        const luma = 0.2126 * rp + 0.7152 * gp + 0.0722 * bp;
        rp = clamp01(luma + (rp - luma) * satBoost);
        gp = clamp01(luma + (gp - luma) * satBoost);
        bp = clamp01(luma + (bp - luma) * satBoost);
        half[offset++] = floatToHalf(toLinear(rp));
        half[offset++] = floatToHalf(toLinear(gp));
        half[offset++] = floatToHalf(toLinear(bp));
        half[offset++] = 0x3c00;
      }
    }
  }
  return {
    kind: 'texture',
    shape: { viewDimension: '3d', extent: { width: size, height: size, depth: size } },
    format: 'rgba16float',
    colorSpace: 'linear',
    mips: { kind: 'none' },
    data: new Uint8Array(half.buffer, half.byteOffset, half.byteLength),
  };
}

const { matte, metal, gloss, glow } = VOXEL_SURFACES;
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.materials, name: 'Salvage / Plain surfaces',
  build: () => ok({
    'texture/pop-lut': buildPopLutTexture(),
    ...Object.fromEntries(Object.entries(LIT).map(([id, m]) =>
      [`material/${id}`, Materials.lambert({ baseColor: m.color })])),
    ...Object.fromEntries(Object.entries(UNLIT).map(([id, color]) => [`material/${id}`, Materials.unlit(color)])),
    'material/water': Materials.unlit(WATER, { renderState: { cullMode: 'none' } }),
    // 体素模型：底色白色，颜色在顶点色里。
    'material/voxel-matte': Materials.standard({ baseColor: [1, 1, 1, 1], ...matte }),
    'material/voxel-metal': Materials.standard({ baseColor: [1, 1, 1, 1], ...metal }),
    'material/voxel-gloss': Materials.standard({ baseColor: [1, 1, 1, 1], ...gloss }),
    'material/voxel-glow': Materials.unlit([glow.strength, glow.strength, glow.strength, 1]),
  }),
});
