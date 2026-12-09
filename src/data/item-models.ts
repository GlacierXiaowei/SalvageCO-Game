import type { ItemId } from './config.ts';
import { COLLECTIBLES } from './collectible-models.ts';
import type { VoxelModel } from './voxel-shapes.ts';

// 主网格保留给 GAME_MESHES 的物品样张，局内使用完整藏品部件。
export const ITEM_MODELS = Object.fromEntries(
  COLLECTIBLES.map(({ id, parts }) => [id, parts[0].model]),
) as Record<ItemId, VoxelModel>;
