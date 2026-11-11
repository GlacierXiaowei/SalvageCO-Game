// 体素样张预览场景的摆放。纯 TS，不 import 引擎；assets/scene.pack.ts 按这里的结果生成实体。
import { GALLERY, type GalleryStop } from '../data/gallery.ts';
import { voxelColor } from '../data/palette.ts';
import { VOXEL_SAMPLES, type V3 } from '../data/voxel-samples.ts';
import { modelBounds } from './voxelize.ts';

/** 模型都绕 Y 转半圈（四元数 [0, 1, 0, 0]），正面朝着站在 +Z 一侧的人。 */
export const GALLERY_TURN = [0, 1, 0, 0] as const;
export interface GalleryPiece { model: string; pos: V3 }
export interface GalleryBlock { id: string; pos: V3; size: V3; material: string }
/** color 是线性 RGB，最大分量归一到 1；亮度只由 intensity 决定。 */
export interface GalleryLight { pos: V3; color: V3; intensity: number; range: number }
export interface GalleryLayout {
  pieces: GalleryPiece[];
  /** 地面和台子。 */
  blocks: GalleryBlock[];
  lights: GalleryLight[];
  spawn: V3;
}

export function galleryBase(stop: GalleryStop): V3 {
  const [o, d] = [GALLERY.origin, GALLERY.deepOffset];
  return stop === 'shallow' ? o : [o[0] + d[0], o[1] + d[1], o[2] + d[2]];
}

/** 小件在前排台子上，大件在后排地上；每排居中。 */
export function galleryLayout(stop: GalleryStop): GalleryLayout {
  const base = galleryBase(stop);
  const at = (x: number, y: number, z: number): V3 => [base[0] + x, base[1] + y, base[2] + z];
  const pieces: GalleryPiece[] = [], blocks: GalleryBlock[] = [], lights: GalleryLight[] = [];
  const { floor, pedestal } = GALLERY;
  blocks.push({ id: 'floor', pos: at(0, -floor.thickness / 2, floor.centerZ), size: [floor.size[0], floor.thickness, floor.size[1]], material: 'floor' });
  for (const [large, rowZ] of [[false, GALLERY.rows.small], [true, GALLERY.rows.large]] as const) {
    const models = VOXEL_SAMPLES.filter(m => m.pedestal !== large);
    const width = (m: typeof models[number]) => {
      const [lo, hi] = modelBounds(m);
      return Math.max(hi[0] - lo[0], m.pedestal ? pedestal.size : 0);
    };
    const total = models.reduce((sum, m) => sum + width(m), 0) + GALLERY.modelGap * (models.length - 1);
    let cursor = -total / 2;
    for (const model of models) {
      const [lo, hi] = modelBounds(model);
      const w = width(model), cx = cursor + w / 2;
      const floorY = model.pedestal ? pedestal.height : 0;
      // 转半圈后局部 x、z 取反：把包围盒中心对到 (cx, rowZ)，底面落在地面或台面上。
      const ox = cx + (lo[0] + hi[0]) / 2, oz = rowZ + (lo[2] + hi[2]) / 2, oy = floorY - lo[1];
      pieces.push({ model: model.id, pos: at(ox, oy, oz) });
      if (model.pedestal) blocks.push({ id: `stand-${model.id}`, pos: at(cx, pedestal.height / 2, rowZ),
        size: [pedestal.size, pedestal.height, pedestal.size], material: 'steel' });
      for (const l of model.lights ?? []) {
        const [r, g, b] = voxelColor(l.color).color, top = Math.max(r, g, b);
        lights.push({ pos: at(ox - l.at[0], oy + l.at[1], oz - l.at[2]), color: [r / top, g / top, b / top],
          intensity: l.intensity, range: l.range });
      }
      cursor += w + GALLERY.modelGap;
    }
  }
  return { pieces, blocks, lights, spawn: at(...GALLERY.eye) };
}
