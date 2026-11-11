import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, type MeshAsset, type SamplerAsset, type TextureAsset } from '@forgeax/engine/types';
import { DECALS, DECAL_TEXEL, type Decal } from '../src/data/decals.ts';
import { voxelColor } from '../src/data/palette.ts';
import { assetGuid, PACKAGE_IDS } from './shared/asset-refs.ts';

const srgb = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** 贴画的像素转成 rgba8 sRGB 字节；第 0 行是贴画的最上面。不生成 mip，远处也保持硬边。 */
function decalTexture(decal: Decal): TextureAsset {
  const data = new Uint8Array(decal.width * decal.height * 4);
  for (let y = 0; y < decal.height; y++) for (let x = 0; x < decal.width; x++) {
    const name = decal.pixel(x, y);
    if (name === null) continue;
    const [r, g, b] = voxelColor(name).color;
    data.set([srgb(r), srgb(g), srgb(b), 255], (y * decal.width + x) * 4);
  }
  return { kind: 'texture', shape: { viewDimension: '2d', extent: { width: decal.width, height: decal.height } },
    format: 'rgba8unorm-srgb', colorSpace: 'srgb', data, mips: { kind: 'none' } };
}

/**
 * 朝 -Z 的一张矩形片，中心在原点。从 -Z 一侧看过去，+X 在左边，所以 u 从 +X 往 -X 增大，图案才不会左右颠倒；
 * 三角形从这一侧看是逆时针，否则会被当成背面剔掉。
 */
function decalQuad(decal: Decal) {
  const w = decal.width * DECAL_TEXEL / 2, h = decal.height * DECAL_TEXEL / 2;
  const builder = createMeshBuilder();
  const vertices = builder.appendVertices({
    position: new Float32Array([w, -h, 0, -w, -h, 0, -w, h, 0, w, h, 0]),
    normal: new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]),
    uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
  });
  if (!vertices.ok) return vertices;
  const indices = builder.appendIndices([0, 1, 2, 0, 2, 3]);
  if (!indices.ok) return indices;
  return builder.build();
}

/** 最近邻、不重复：一个像素就是一格方块。 */
const SAMPLER: SamplerAsset = { kind: 'sampler', magFilter: 'nearest', minFilter: 'nearest', mipmapFilter: 'nearest',
  addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' };

export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.decals, name: 'Salvage / Decals',
  build() {
    const out: Record<string, TextureAsset | SamplerAsset | MeshAsset | ReturnType<typeof Materials.standard>> = {
      'sampler/pixel': SAMPLER,
    };
    for (const decal of DECALS) {
      const quad = decalQuad(decal);
      if (!quad.ok) return quad;
      out[`texture/${decal.id}`] = decalTexture(decal);
      out[`mesh/${decal.id}`] = quad.value;
      // 透明的像素直接裁掉，不做半透明混合。
      out[`material/${decal.id}`] = Materials.standard({ baseColor: [1, 1, 1, 1], roughness: 0.9, alphaCutoff: 0.5,
        baseColorTexture: { texture: assetGuid(PACKAGE_IDS.decals, `texture/${decal.id}`),
          sampler: assetGuid(PACKAGE_IDS.decals, 'sampler/pixel') } });
    }
    return ok(out);
  },
});
