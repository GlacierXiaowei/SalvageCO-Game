// 体素样张的预览场景（2026-11-11，美术定稿用）。不是游戏内容：只有网址里带 ?gallery 时才会进来。
// 放在相机远裁剪面之外，和沉船、大厅互不可见。用的是潜水时的雾、光和头灯（src/logic/atmosphere.ts），
// 按眼睛深度变暗，所以摆了两份：浅水（小船附近的亮度）和深水（沉船甲板的亮度）。
import { RENDER } from './config.ts';
import type { V3 } from './voxel-samples.ts';

export type GalleryStop = 'shallow' | 'deep';
export const GALLERY = {
  /** 浅水那份的地面中心。沉船在原点附近、大厅在 z = 400，相机远裁剪面 250。 */
  origin: [-400, -6, 0] as V3,
  /** 深水那份相对浅水那份的偏移：地面在 -25，和沉船甲板同一深度；错开 60 米，互相看不见。 */
  deepOffset: [0, -19, -60] as V3,
  /** 两个模型之间的空隙。 */
  modelGap: 1.6,
  /** 小件放在台子上，台面高度与边长。 */
  pedestal: { height: 1.1, size: 0.7 },
  /** 前排小件、后排大件的 z。人站在 +Z 一侧往 -Z 看。 */
  rows: { small: 0, large: -6 },
  /** 进来时眼睛的位置（相对地面中心）和视线俯仰。 */
  eye: [0, 1.7, 4] as V3, pitch: -0.12,
  /** 地面大小（x, z）和厚度。 */
  floor: { size: [40, 26] as const, thickness: 0.5, centerZ: -4 },
  /**
   * 预览场景里开的画面效果（负责人 11-11 定）：只用基础光照，不投影、不加光晕；
   * 保留屏幕空间环境光遮蔽，给接缝、凹槽、物体相接的地方一点立体感。
   * 引擎默认只压暗环境光，深水里环境光很弱、几乎看不出来；directLightingStrength 让它也压暗一部分头灯光。
   * 11-11 起游戏画面也开，数值搬到了 config.ts 的 RENDER。
   */
  render: RENDER,
} as const;
