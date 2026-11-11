// 打捞物的体素模型（美术铁律 7、17、18）：每件 1/64 米，可交互配色。原点在底面中心，正前方为 -Z。
// 尺寸与造型均为实现暂定。金砖、瓷瓶、罗盘直接用美术定稿的样张；银锭是金砖换配色（参数化派生）。
import type { ItemId } from './config.ts';
import { compass, goldBar, vase } from './voxel-samples.ts';
import { VOXEL_UNIT, box, curve, custom, cyl, ell, lathe, rbox, rod, torus, type Shape, type VoxelModel } from './voxel-shapes.ts';

const u = VOXEL_UNIT.detail;
const item = (id: string, shapes: Shape[]): VoxelModel => ({ id, unit: u, pedestal: true, role: 'interactive', shapes });
/** 第 k 层格子所在的一薄片：格子中心在 k × u，取上下各 0.4 格。 */
const layer = (k: number): [number, number] => [(k - 0.4) * u, (k + 0.4) * u];

/** 黄铜阀门：一段带法兰的管子，中间鼓起，上面一只红色手轮。 */
function valve(): VoxelModel {
  const spokes = [0, 1, 2].map(i => {
    const [c, s] = [Math.cos(i * Math.PI / 3) * 0.1, Math.sin(i * Math.PI / 3) * 0.1];
    return rod([c, 0.265, s], [-c, 0.265, -s], 0.01, 'red');
  });
  return item('valve', [
    cyl(0, [0, 0.085, 0], 0.05, 0.16, 'brass'),
    ell([0, 0.085, 0], [0.09, 0.085, 0.09], 'brass'),
    ...[-0.15, 0.15].map(x => cyl(0, [x, 0.085, 0], 0.085, 0.016, 'copper')),
    cyl(0, [0, 0.085, 0], 0.03, 0.2, null),
    cyl(1, [0, 0.17, 0], 0.04, 0.012, 'copper'),
    cyl(1, [0, 0.21, 0], 0.016, 0.06, 'steel-bright'),
    torus(1, [0, 0.265, 0], 0.1, 0.014, 'red'),
    ...spokes,
    cyl(1, [0, 0.265, 0], 0.026, 0.016, 'brass'),
  ]);
}

/** 船员旧怀表：平放的黄铜表壳，纸表盘、两根指针，表冠上一个环，拖着一小段链子。 */
function watch(): VoxelModel {
  const [d0, d1] = layer(1), [t0, t1] = layer(2);
  return item('watch', [
    cyl(1, [0, u, 0], 0.085, u, 'brass'),
    cyl(1, [0, 2 * u, 0], 0.068, 0.4 * u, null),
    cyl(1, [0, u, 0], 0.068, 0.4 * u, 'paper'),
    ...[[0, -0.055], [0, 0.055], [-0.055, 0], [0.055, 0]].map(([x, z]) => box([x - 0.4 * u, d0, z - 0.4 * u], [x + 0.4 * u, d1, z + 0.4 * u], 'iron')),
    box([-0.4 * u, t0, -0.05], [0.4 * u, t1, 0], 'iron'),
    box([0, t0, -0.4 * u], [0.034, t1, 0.4 * u], 'iron'),
    cyl(1, [0, 2 * u, 0], 0.01, 0.4 * u, 'brass'),
    cyl(2, [0, u, -0.095], 0.014, 0.014, 'brass'),
    torus(1, [0, u, -0.13], 0.024, 0.01, 'brass'),
    rod([0.02, 0, -0.15], [0.09, 0, -0.12], 0.009, 'brass'),
    rod([0.09, 0, -0.12], [0.13, 0, -0.05], 0.009, 'brass'),
  ]);
}

/** 铜线盘：两片木盘夹着一卷铜线，线一圈圈有起伏。 */
function copperCoil(): VoxelModel {
  return item('copper-coil', [
    lathe(0.02, 0.2, 0.15, y => (Math.round(y / u) % 2 ? 0.142 : 0.126), 'copper'),
    cyl(1, [0, 0.012, 0], 0.17, 0.014, 'wood-light'),
    cyl(1, [0, 0.21, 0], 0.17, 0.014, 'wood-light'),
    cyl(1, [0, 0.215, 0], 0.06, 0.014, 'iron'),
    ...[0, 1, 2, 3].map(i => cyl(1, [Math.cos(i * Math.PI / 2 + 0.6) * 0.12, 0.226, Math.sin(i * Math.PI / 2 + 0.6) * 0.12], 0.014, 0.008, 'iron')),
    cyl(1, [0, 0.11, 0], 0.03, 0.14, null),
  ]);
}

/** 银餐具组：衬着绒布的木托盘里并排一把刀、一把叉、一把勺。 */
function cutlery(): VoxelModel {
  const [s0, s1] = layer(2);
  const prong = (k: number): Shape => box([0.07, s0, (k - 0.3) * u], [0.135, s1, (k + 0.3) * u], 'silver');
  return item('silver', [
    rbox([-0.18, 0, -0.12], [0.18, 3 * u, 0.12], 0.012, 'wood-dark'),
    box([-0.16, 1.6 * u, -0.1], [0.16, 3.5 * u, 0.1], null),
    box([-0.16, layer(1)[0], -0.1], [0.16, layer(1)[1], 0.1], 'velvet'),
    // 刀
    box([-0.135, s0, -0.082], [-0.02, s1, -0.058], 'silver'),
    box([-0.02, s0, -0.098], [0.135, s1, -0.058], 'silver'),
    // 叉
    box([-0.135, s0, -0.02], [0.04, s1, 0.02], 'silver'),
    box([0.04, s0, -0.04], [0.07, s1, 0.04], 'silver'),
    prong(-2), prong(0), prong(2),
    // 勺
    box([-0.135, s0, 0.058], [0.05, s1, 0.082], 'silver'),
    ell([0.095, 2 * u, 0.07], [0.048, 0.5 * u, 0.034], 'silver'),
  ]);
}

/** 鎏金铜烛台：旋转体的底座、细腰、托盘，上面剩一截蜡烛。 */
function candlestick(): VoxelModel {
  const r = curve([[0, 0.1], [0.02, 0.1], [0.05, 0.04], [0.1, 0.024], [0.14, 0.044], [0.18, 0.022], [0.27, 0.024], [0.3, 0.062], [0.33, 0.068]]);
  return item('candlestick', [
    lathe(0, 0.33, 0.1, r, 'gold-bright'),
    lathe(0.02, 0.04, 0.1, r, 'gold-deep'),
    lathe(0.13, 0.15, 0.1, r, 'gold-deep'),
    lathe(0.29, 0.305, 0.1, r, 'gold-deep'),
    cyl(1, [0, 0.37, 0], 0.03, 0.05, 'paper'),
    box([-0.3 * u, 0.42, -0.3 * u], [0.3 * u, 0.445, 0.3 * u], 'iron'),
  ]);
}

/** 金币袋：扎口的帆布袋，袋口露出金币，旁边散落几枚。 */
function coinSack(): VoxelModel {
  return item('coins', [
    custom([-0.13, 0, -0.13], [0.13, 0.19, 0.13], ([x, y, z]) => (x / 0.13) ** 2 + ((y - 0.07) / 0.115) ** 2 + (z / 0.125) ** 2 <= 1, 'canvas'),
    cyl(1, [0, 0.19, 0], 0.05, 0.03, 'canvas'),
    torus(1, [0, 0.172, 0], 0.056, 0.013, 'wood-dark'),
    cyl(1, [0, 0.212, 0], 0.078, 0.012, 'canvas'),
    cyl(1, [0, 0.224, 0], 0.056, 0.008, 'gold-bright'),
    ...([[0.17, -0.05], [0.2, 0.03], [0.15, 0.09], [-0.18, 0.06], [-0.16, -0.08]] as const).map(([x, z], i) =>
      cyl(1, [x, i % 2 ? u : 0, z], 0.034, 0.4 * u, i === 2 ? 'gold-deep' : 'gold-bright')),
  ]);
}

/** 宝石项链：摆在绒垫上的金链，前半圈串着珍珠和金珠，正中一颗绿宝石坠子。 */
function necklace(): VoxelModel {
  const y = 3 * u, beads: Shape[] = [];
  for (let i = -4; i <= 4; i++) {
    if (i === 0) continue;
    const a = i * 0.3;
    beads.push(ell([Math.sin(a) * 0.1, y + 0.006, 0.02 - Math.cos(a) * 0.1], [0.015, 0.015, 0.015], i % 2 ? 'porcelain' : 'gold-bright'));
  }
  return item('necklace', [
    rbox([-0.15, 0, -0.15], [0.15, 0.045, 0.15], 0.02, 'velvet'),
    torus(1, [0, y, 0.02], 0.1, 0.012, 'gold-bright'),
    ...beads,
    ell([0, y + 0.004, -0.1], [0.036, 0.014, 0.042], 'gold-deep'),
    ell([0, y + 0.012, -0.1], [0.026, 0.018, 0.032], 'gem-green'),
  ]);
}

/** 黄铜船钟：钟口朝下立着，肩上两道铜箍，顶上一个吊环，钟舌拖一截绳。 */
function bell(): VoxelModel {
  const r = curve([[0, 0.17], [0.03, 0.16], [0.1, 0.12], [0.2, 0.095], [0.26, 0.07], [0.29, 0.03]]);
  return item('bell', [
    lathe(0, 0.29, 0.17, r, 'brass'),
    lathe(0.02, 0.04, 0.17, r, 'copper'),
    lathe(0.19, 0.205, 0.17, r, 'copper'),
    lathe(0, 0.24, 0.17, h => r(h) - 0.024, null),
    cyl(1, [0, 0.305, 0], 0.03, 0.02, 'brass'),
    torus(0, [0, 0.35, 0], 0.03, 0.012, 'brass'),
    rod([0, 0.24, 0], [0, 0.07, 0], 0.009, 'iron'),
    ell([0, 0.05, 0], [0.03, 0.03, 0.03], 'iron'),
    rod([0, 0.03, 0], [0.07, 0, 0.09], 0.009, 'canvas'),
  ]);
}

/** 鸽血红宝石：八角切面，立在一个金爪托上。 */
function ruby(): VoxelModel {
  const claws = [0, 1, 2, 3].map(i => {
    const [c, s] = [Math.cos(i * Math.PI / 2 + Math.PI / 4), Math.sin(i * Math.PI / 2 + Math.PI / 4)];
    return rod([c * 0.03, 0.02, s * 0.03], [c * 0.07, 0.115, s * 0.07], 0.01, 'gold-bright');
  });
  return item('ruby', [
    cyl(1, [0, 0.012, 0], 0.055, 0.012, 'gold-deep'),
    custom([-0.09, 0.02, -0.09], [0.09, 0.17, 0.09], ([x, y, z]) => {
      const k = y < 0.11 ? 0.25 + 0.75 * (y - 0.02) / 0.09 : 1 - 0.4 * (y - 0.11) / 0.06;
      const w = 0.078 * k;
      return Math.abs(x) + Math.abs(z) <= w * 1.35 && Math.max(Math.abs(x), Math.abs(z)) <= w;
    }, 'gem-red'),
    ...claws,
  ]);
}

/** 镶宝石金冠：一圈金箍上八个尖，箍上红、绿、蓝宝石相间，尖顶缀珍珠，里面衬红绒。 */
function crown(): VoxelModel {
  const peak = (a: number) => 0.05 + 0.085 * Math.abs(Math.cos(a * 4)) ** 3;
  const gems: Shape[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, [c, s] = [Math.cos(a), Math.sin(a)];
    gems.push(ell([c * 0.113, 0.034, s * 0.113], [0.017, 0.019, 0.017], ['gem-red', 'gem-green', 'enamel-blue'][i % 3]),
      ell([c * 0.105, 0.142, s * 0.105], [0.013, 0.013, 0.013], 'porcelain'));
  }
  return item('crown', [
    custom([-0.09, 0.02, -0.09], [0.09, 0.1, 0.09], ([x, y, z]) => {
      const d = Math.hypot(x, z) / 0.09;
      return d <= 1 && y <= 0.055 + 0.04 * (1 - d * d);
    }, 'velvet'),
    lathe(0, 0.136, 0.12, () => 0.11, 'gold-bright', (a, y) => y <= peak(a), 0.022),
    lathe(0, 0.016, 0.125, () => 0.117, 'gold-deep', () => true, 0.03),
    lathe(0.05, 0.062, 0.125, () => 0.115, 'gold-deep', () => true, 0.028),
    ...gems,
  ]);
}

/** 每种物品对应的模型。 */
export const ITEM_MODELS: Record<ItemId, VoxelModel> = {
  valve: valve(), watch: watch(), copperCoil: copperCoil(), silver: cutlery(),
  silverIngot: goldBar('silver', 'steel-bright', 'silver-ingot'), vase: vase(), candlestick: candlestick(), compass: compass(),
  goldBar: goldBar(), coins: coinSack(), necklace: necklace(), bell: bell(), ruby: ruby(), crown: crown(),
};
