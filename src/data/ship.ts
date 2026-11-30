import type { ContainerKind, ItemId } from './config.ts';

// 沉船的规则层数据：尺寸、碰撞盒、容器位、散件、怪物巢。坐标 x 为船头(-) / 船尾(+)，y 为高度，z 为左舷(-) / 右舷(+)。
// 2026-11-11 缩船（负责人嫌 180 × 28 米太大太空旷，尺寸由 AI 定）：80 × 14 米，三层，每层净高 3.25 米。实现暂定，待试玩。
// 结构不变（GDD §10.5 已确认）：小船在船身中段正上方，主舱口在中段，往船头、船尾各一条支线，2 号货舱侧壁有破洞。
// 所有尺寸都是 1/32 米的整数倍：画面用的体素网格（ship-model.ts）和这里的碰撞盒是同一份数据算出来的。
export type Point = readonly [number, number, number];
export interface Solid { id: string; pos: Point; size: Point; material: string }
export const SHIP = {
  length: 80, width: 14,
  /** 三层地板的上表面，以及船外海床的高度。 */
  deck: -25, middle: -28.5, bottom: -32, seabed: -32.25,
  /** 各层的游泳高度（返航路线检查用）。 */
  laneY: [-23.6, -26.9, -30.4],
  /** 舱口：甲板正中一个（主舱口），中层地板在 ±hatchX 各一个；x 方向半长、z 方向半宽。 */
  hatchX: 25.5, hatchHalf: 2, hatchHalfZ: 1.5,
  /** 厚度：地板、船壳、横舱壁、走廊隔墙。 */
  slab: 0.25, hull: 0.375, wall: 0.25, partition: 0.1875,
  /** 中央走廊半宽；门洞半宽与门高（门上有门楣）。 */
  aisle: 1.5, doorHalf: 1, doorHeight: 2.25,
  /** 甲板四周的舷墙高度，以及舷墙上的缺口（x 范围）。 */
  bulwark: 0.75, bulwarkGaps: { port: [[-9, -5]], star: [[-30, -28], [4, 7]] } as Record<'port' | 'star', readonly (readonly [number, number])[]>,
  /** 2 号货舱左舷破洞的中心，以及 x、y 方向的半长。 */
  hole: [-14, -30.75, -7] as Point, holeHalf: [2, 1.25] as const,
  /** 铁律 5 的上限；缩船后实际最远返航路线约 100 米（ship.test.ts 逐个容器位检查）。 */
  maxReturn: 180,
  /** 横舱壁位置；相邻两道之间是一个舱室，门开在舱室中点。 */
  bulkheads: [-40, -31, -20, -8, 8, 20, 31, 40],
  /** 船尾甲板上的驾驶楼：外墙范围、墙高、朝船头的门的半宽。 */
  bridge: { x0: 30, x1: 38, halfZ: 3.5, height: 3, doorHalf: 0.75 },
} as const;
/**
 * 地板上的舱口中心 x。中层地板正中不开舱口（缩船时改的，实现暂定）：下到第 3 层要先沿走廊游到船头或船尾的舱口，
 * 2 号货舱的破洞才仍然是快约 40% 的捷径（GDD §10.5），第 3 层也才比第 2 层明显更远。
 */
export const HATCHES = { deck: [0], middle: [-SHIP.hatchX, SHIP.hatchX] } as const;
/** 第 2、3 层的地板与天花板高度。 */
export const LEVELS = [
  { level: 2, floor: SHIP.middle, ceiling: SHIP.deck - SHIP.slab },
  { level: 3, floor: SHIP.bottom, ceiling: SHIP.middle - SHIP.slab },
] as const;

/** 第 2、3 层各舱段的名字（GDD §10.5），从船头到船尾，与 SHIP.bulkheads 相邻两道之间的舱段一一对应。 */
export const SECTION_ZONES = {
  2: ['锁链舱', '前部货舱', '前部货舱', '中央走廊', '船员区', '食堂', '船长室'],
  3: ['船头仓库', '1号货舱', '2号货舱', '底舱', '3号货舱', '3号货舱', '机舱'],
} as const;
/** 各舱段中点的 x（门口）。 */
const MID = SHIP.bulkheads.slice(1).map((b, i) => (SHIP.bulkheads[i] + b) / 2);

/**
 * 舱里和甲板上的大件杂物（货箱、木桶、床铺、桌子、机器、锚链、断桅）：让船不空旷，也挡视线。
 * 每件一个碰撞盒，画面由 ship-model.ts 按 kind 生成体素。舱内的都不高于 1.2 米，低于各层的游泳高度，不挡返航路线。
 * 摆位实现暂定：舱内的靠走廊一侧的墙角，离门口、容器位、怪物巢都有距离（ship.test.ts、combat.test.ts 会核对）。
 */
export type PropKind = 'crates' | 'barrels' | 'bunk' | 'table' | 'engine' | 'chains' | 'desk' | 'mast' | 'winch';
export interface Prop { id: string; kind: PropKind; min: Point; max: Point }
const PROP_SIZE: Record<Exclude<PropKind, 'mast' | 'winch'>, Point> = {
  crates: [1.6, 1.2, 1.2], barrels: [1.5, 1, 0.75], bunk: [2, 1.2, 0.9], table: [2, 0.8, 1.1],
  engine: [2.4, 1.2, 1.4], chains: [1.6, 0.6, 1.4], desk: [1.6, 0.8, 0.8],
};
/** [层, 舱段, 舷侧(-1 左 / 1 右), 靠哪道舱壁('a' 船头侧 / 'b' 船尾侧), 种类]。 */
const ROOM_PROPS: readonly (readonly [2 | 3, number, -1 | 1, 'a' | 'b', keyof typeof PROP_SIZE])[] = [
  [3, 0, 1, 'a', 'crates'], [3, 0, -1, 'b', 'barrels'],
  [3, 1, 1, 'b', 'crates'], [3, 1, -1, 'a', 'crates'], [3, 1, -1, 'b', 'barrels'],
  [3, 2, 1, 'a', 'barrels'], [3, 2, 1, 'b', 'crates'], [3, 2, -1, 'b', 'crates'],
  [3, 4, 1, 'a', 'crates'], [3, 4, -1, 'b', 'barrels'], [3, 5, 1, 'b', 'crates'], [3, 5, -1, 'a', 'crates'],
  [3, 6, 1, 'a', 'engine'], [3, 6, -1, 'a', 'engine'],
  [2, 0, 1, 'a', 'chains'], [2, 0, -1, 'a', 'chains'],
  [2, 1, 1, 'b', 'crates'], [2, 1, -1, 'a', 'barrels'], [2, 2, 1, 'a', 'crates'], [2, 2, -1, 'b', 'crates'],
  [2, 4, 1, 'a', 'bunk'], [2, 4, 1, 'b', 'bunk'], [2, 4, -1, 'a', 'bunk'], [2, 4, -1, 'b', 'bunk'],
  [2, 5, 1, 'a', 'table'], [2, 5, -1, 'b', 'table'],
  [2, 6, 1, 'b', 'desk'], [2, 6, -1, 'a', 'crates'],
];
export const PROPS: readonly Prop[] = (() => {
  const out: Prop[] = [];
  const gapX = 0.6, gapZ = SHIP.aisle + 0.4;
  for (const [level, section, side, end, kind] of ROOM_PROPS) {
    const [w, h, d] = PROP_SIZE[kind], floor = level === 2 ? SHIP.middle : SHIP.bottom;
    const a = SHIP.bulkheads[section], b = SHIP.bulkheads[section + 1];
    const x0 = end === 'a' ? a + gapX : b - gapX - w;
    const z0 = side > 0 ? gapZ : -gapZ - d;
    out.push({ id: `prop-${level}-${section}-${side > 0 ? 'star' : 'port'}-${end}`, kind, min: [x0, floor, z0], max: [x0 + w, floor + h, z0 + d] });
  }
  const free = (id: string, kind: PropKind, min: Point, size: Point) =>
    out.push({ id, kind, min, max: [min[0] + size[0], min[1] + size[1], min[2] + size[2]] });
  // 中段没有走廊隔墙：杂物靠船壳放。
  for (const [level, floor] of [[2, SHIP.middle], [3, SHIP.bottom]] as const) {
    free(`prop-${level}-mid-crates`, 'crates', [-7.4, floor, 4.9], PROP_SIZE.crates);
    free(`prop-${level}-mid-barrels`, 'barrels', [5.8, floor, -6.1], PROP_SIZE.barrels);
  }
  free('prop-3-mid-crates-aft', 'crates', [5.7, SHIP.bottom, 4.9], PROP_SIZE.crates);
  // 甲板：断桅、绞盘、几只货箱和木桶。
  free('prop-deck-mast', 'mast', [-22.3, SHIP.deck, -0.3], [0.6, 3, 0.6]);
  free('prop-deck-winch', 'winch', [-13, SHIP.deck, 3.6], [1.4, 0.9, 1.2]);
  free('prop-deck-crates', 'crates', [12, SHIP.deck, -5.2], PROP_SIZE.crates);
  free('prop-deck-barrels', 'barrels', [-6.2, SHIP.deck, -5.6], PROP_SIZE.barrels);
  return out;
})();

/** 舷墙实际存在的 x 区间（去掉缺口）。 */
export function bulwarkRuns(side: 'port' | 'star'): [number, number][] {
  const half = SHIP.length / 2, runs: [number, number][] = [];
  let x = -half;
  for (const [a, b] of [...SHIP.bulwarkGaps[side]].sort((p, q) => p[0] - q[0])) { if (a > x) runs.push([x, a]); x = b; }
  if (x < half) runs.push([x, half]);
  return runs;
}

export function shipSolids(): Solid[] {
  const out: Solid[] = [];
  const HL = SHIP.length / 2, HW = SHIP.width / 2;
  const { slab, hull, wall, partition, aisle, doorHalf, doorHeight, hatchHalf, hatchHalfZ } = SHIP;
  /** 用最小角和最大角给一个盒子。 */
  const span = (id: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, material = 'hull') =>
    out.push({ id, pos: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: [x1 - x0, y1 - y0, z1 - z0], material });
  const floor = (id: string, top: number, hatches: readonly number[]) => {
    const xs = [-HL, ...hatches.flatMap(x => [x - hatchHalf, x + hatchHalf]), HL].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) {
      const a = xs[i - 1], b = xs[i], mid = (a + b) / 2;
      if (hatches.some(h => Math.abs(mid - h) < hatchHalf)) {
        span(`${id}-${i}-port`, a, b, top - slab, top, -HW, -hatchHalfZ, 'floor');
        span(`${id}-${i}-star`, a, b, top - slab, top, hatchHalfZ, HW, 'floor');
      } else span(`${id}-${i}`, a, b, top - slab, top, -HW, HW, 'floor');
    }
  };
  floor('deck', SHIP.deck, HATCHES.deck);
  floor('middle', SHIP.middle, HATCHES.middle);
  floor('bottom', SHIP.bottom, []);
  span('seabed', -HL - 60, HL + 60, SHIP.seabed - 1, SHIP.seabed, -HW - 60, HW + 60, 'floor');
  // 船壳：从海床到甲板。左舷在 2 号货舱留一个破洞，直接通外海。
  const y0 = SHIP.seabed, y1 = SHIP.deck;
  span('bow', -HL, -HL + hull, y0, y1, -HW, HW);
  span('stern', HL - hull, HL, y0, y1, -HW, HW);
  span('starboard', -HL, HL, y0, y1, HW - hull, HW);
  const [hx, hy] = SHIP.hole, [hw, hh] = SHIP.holeHalf;
  span('port-bow', -HL, hx - hw, y0, y1, -HW, -HW + hull);
  span('port-stern', hx + hw, HL, y0, y1, -HW, -HW + hull);
  span('hole-header', hx - hw, hx + hw, hy + hh, y1, -HW, -HW + hull);
  // 舷墙：甲板四周一圈矮墙，有缺口。
  const top = SHIP.deck + SHIP.bulwark;
  for (const [a, b] of bulwarkRuns('port')) span(`rail-port-${a}`, a, b, SHIP.deck, top, -HW, -HW + wall);
  for (const [a, b] of bulwarkRuns('star')) span(`rail-star-${a}`, a, b, SHIP.deck, top, HW - wall, HW);
  span('rail-bow', -HL, -HL + wall, SHIP.deck, top, -HW, HW);
  span('rail-stern', HL - wall, HL, SHIP.deck, top, -HW, HW);
  for (const { level, floor: f, ceiling: c } of LEVELS) {
    // 横舱壁：走廊处开一个门洞，门洞上方是门楣。
    for (const x of SHIP.bulkheads.slice(1, -1)) {
      span(`bulkhead-${level}-${x}-port`, x - wall / 2, x + wall / 2, f, c, -HW + hull, -doorHalf);
      span(`bulkhead-${level}-${x}-star`, x - wall / 2, x + wall / 2, f, c, doorHalf, HW - hull);
      span(`bulkhead-${level}-${x}-lintel`, x - wall / 2, x + wall / 2, f + doorHeight, c, -doorHalf, doorHalf);
    }
    // 走廊两侧的隔墙：每个舱室在中点开门。中段不设隔墙，是一整块十字通道。
    for (let i = 1; i < SHIP.bulkheads.length; i++) {
      const a = SHIP.bulkheads[i - 1], b = SHIP.bulkheads[i], mid = (a + b) / 2;
      if (a < 0 && b > 0) continue;
      for (const z of [-aisle, aisle]) {
        const z0 = z - partition / 2, z1 = z + partition / 2;
        span(`room-left-${level}-${i}-${z}`, a, mid - doorHalf, f, c, z0, z1);
        span(`room-right-${level}-${i}-${z}`, mid + doorHalf, b, f, c, z0, z1);
        span(`room-lintel-${level}-${i}-${z}`, mid - doorHalf, mid + doorHalf, f + doorHeight, c, z0, z1);
      }
    }
  }
  // 驾驶楼：四面墙加屋顶，朝船头（-x）开门。
  const { x0, x1, halfZ, height, doorHalf: bd } = SHIP.bridge, roof = SHIP.deck + height;
  span('bridge-roof', x0, x1, roof, roof + slab, -halfZ, halfZ);
  span('bridge-back', x1 - partition, x1, SHIP.deck, roof, -halfZ, halfZ);
  for (const s of [-1, 1]) {
    span(`bridge-side-${s}`, x0, x1, SHIP.deck, roof, s > 0 ? halfZ - partition : -halfZ, s > 0 ? halfZ : -halfZ + partition);
    span(`bridge-front-${s}`, x0, x0 + partition, SHIP.deck, roof, s > 0 ? bd : -halfZ, s > 0 ? halfZ : -bd);
  }
  span('bridge-lintel', x0, x0 + partition, SHIP.deck + doorHeight, roof, -bd, bd);
  for (const p of PROPS) span(p.id, p.min[0], p.max[0], p.min[1], p.max[1], p.min[2], p.max[2]);
  return out;
}

/** gold: 该宝箱位可刷金质宝箱（GDD §10.5：只能刷在货舱和船头仓库）。 */
export interface Berth { id: string; pos: Point; level: number; zone: string; kind?: ContainerKind; gold?: true }
// 容器都靠在舱室里、面朝走廊：inner 是进门正对着的位置，outer 贴着船壳。位置实现暂定，待试玩。
const INNER = 4.5, OUTER = 6;
const D2 = SHIP.middle, D3 = SHIP.bottom;
export const ORDINARY_BERTHS: Berth[] = [
  { id: 'deck-front', pos: [-3.5, SHIP.deck, 3.5], level: 1, zone: '前甲板', kind: 'small' },
  { id: 'deck-back', pos: [3.5, SHIP.deck, 3.5], level: 1, zone: '后甲板', kind: 'small' },
  { id: 'deck-port', pos: [-3.5, SHIP.deck, -3.5], level: 1, zone: '前甲板', kind: 'small' },
  ...[2, 3, 4, 5, 6].map((s, i): Berth => ({ id: `middle-${i}`, pos: [MID[s], D2, INNER], level: 2,
    zone: SECTION_ZONES[2][s], kind: i > 1 ? 'locker' : 'small' })),
  { id: 'hold1-small', pos: [MID[1], D3, INNER], level: 3, zone: '1号货舱', kind: 'small' },
  { id: 'hold2-small', pos: [MID[2], D3, INNER], level: 3, zone: '2号货舱', kind: 'small' },
  // 以下为按 §10.5 区域表补齐的小容器位（舱室内偏离门口，返航先回到门口）。
  { id: 'corridor-port', pos: [0, D2, -INNER], level: 2, zone: '中央走廊', kind: 'small' },
  { id: 'crew-locker', pos: [MID[4] - 3, D2, OUTER], level: 2, zone: '船员区', kind: 'locker' },
  { id: 'crew-small', pos: [MID[4] + 3, D2, OUTER], level: 2, zone: '船员区', kind: 'small' },
  { id: 'mess-locker', pos: [MID[5] - 3, D2, OUTER], level: 2, zone: '食堂', kind: 'locker' },
  { id: 'mess-small', pos: [MID[5] + 3, D2, OUTER], level: 2, zone: '食堂', kind: 'small' },
  { id: 'hold1-small-2', pos: [MID[1] - 3, D3, OUTER], level: 3, zone: '1号货舱', kind: 'small' },
  { id: 'hold2-small-2', pos: [MID[2] - 3, D3, OUTER], level: 3, zone: '2号货舱', kind: 'small' },
  { id: 'chain-small', pos: [MID[0], D2, INNER], level: 2, zone: '锁链舱', kind: 'small' },
];
export const CHEST_BERTHS: Berth[] = [
  ...[0, 1, 2, 4, 5].map((s, i): Berth => ({ id: `lower-chest-${i}`, pos: [MID[s], D3, -INNER], level: 3,
    zone: SECTION_ZONES[3][s], gold: true })),
  ...[0, 1, 4, 5, 6].map((s, i): Berth => ({ id: `middle-chest-${i}`, pos: [MID[s], D2, -INNER], level: 2,
    zone: SECTION_ZONES[2][s] })),
];
// 华丽、保险箱、红宝石宝箱只刷在各自的专属位（§10.5）。位置实现暂定，待试玩。
export const PLATINUM_BERTHS: Berth[] = [
  { id: 'platinum-hold3', pos: [MID[4] + 4.5, D3, -OUTER], level: 3, zone: '3号货舱' },
  { id: 'platinum-bow', pos: [MID[0] - 2.5, D3, -OUTER], level: 3, zone: '船头仓库' },
];
export const SAFE_BERTHS: Berth[] = [
  { id: 'safe-captain', pos: [MID[6] + 2.5, D2, -OUTER], level: 2, zone: '船长室' },
  { id: 'safe-engine', pos: [MID[6] - 2, D3, -OUTER], level: 3, zone: '机舱' },
];
export const RUBY_BERTHS: Berth[] = [
  { id: 'ruby-engine', pos: [MID[6] + 2.5, D3, -OUTER], level: 3, zone: '机舱' },
];
export const ALL_BERTHS = (): Berth[] => [...ORDINARY_BERTHS, ...CHEST_BERTHS, ...PLATINUM_BERTHS, ...SAFE_BERTHS, ...RUBY_BERTHS, ...TEST_BERTHS];
export const TEST_BERTHS: Berth[] = [
  { id: 'test-small', kind: 'small', pos: [6, SHIP.deck, 3.5], level: 1, zone: '后甲板' },
  { id: 'test-locker', kind: 'locker', pos: [MID[4], D2, OUTER], level: 2, zone: '船员区' },
  { id: 'test-bronze', kind: 'bronze', pos: [MID[1], D3, OUTER], level: 3, zone: '1号货舱' },
  { id: 'test-gold', kind: 'gold', pos: [MID[2], D3, OUTER], level: 3, zone: '2号货舱' },
  { id: 'test-platinum', kind: 'platinum', pos: [MID[4], D3, INNER], level: 3, zone: '3号货舱' },
  { id: 'test-safe', kind: 'safe', pos: [MID[6], D2, OUTER], level: 2, zone: '船长室' },
  { id: 'test-ruby', kind: 'ruby', pos: [MID[6] - 2.5, D3, INNER], level: 3, zone: '机舱' },
];
/** 甲板上的散件：pos 是物品中心。 */
const LOOSE_Y = SHIP.deck + 0.3;
export const LOOSE_ITEMS: { id: ItemId; pos: Point }[] = [
  { id: 'valve', pos: [0, LOOSE_Y, 3] }, { id: 'silver', pos: [-1.5, LOOSE_Y, 2.6] },
  { id: 'valve', pos: [1.5, LOOSE_Y, 2.6] }, { id: 'silver', pos: [-3.6, LOOSE_Y, 1] },
  { id: 'valve', pos: [3.6, LOOSE_Y, 1] },
];
// 鮟鱇的巢：按顺序启用，合同等级决定用前几个。第一个在 3 号货舱（GDD §10.5），其余位置实现暂定，待试玩。
// 都悬在舱室靠船壳的一侧、离门口和容器有一段距离。
export const MONSTER_DENS: { id: string; pos: Point; zone: string }[] = [
  { id: 'den-hold3', pos: [MID[4] - 3.5, SHIP.laneY[2], -5.4], zone: '3号货舱' },
  { id: 'den-engine', pos: [MID[6], SHIP.laneY[2], 5.4], zone: '机舱' },
  { id: 'den-bow', pos: [MID[0], SHIP.laneY[2], 5.4], zone: '船头仓库' },
  { id: 'den-hold1', pos: [MID[1] - 3, SHIP.laneY[2], -5.4], zone: '1号货舱' },
];
/** 各种容器的碰撞盒尺寸（宽、高、深），和 game-models.ts 里的体素模型一致（models.test.ts 会核对）。 */
export const CONTAINER_SIZE: Record<ContainerKind, Point> = {
  small: [0.62, 0.37, 0.42], locker: [0.8, 1.93, 0.56], bronze: [0.82, 0.6, 0.54],
  gold: [0.94, 0.74, 0.62], platinum: [0.94, 0.74, 0.62], safe: [0.8, 0.95, 0.66], ruby: [1.16, 0.93, 0.75],
};
export const OBJECT_TUNING = {
  /** 准星选中散落物品的半径。 */
  itemSize: [0.55, 0.55, 0.55] as Point,
  /** 箱盖掀开、柜门拉开的最大角度。 */
  lidAngle: Math.PI * 0.58, doorAngle: Math.PI * 0.6,
  /** 开箱后物品落在容器正前方：间距、离容器中心的距离、离地高度（物品中心）。 */
  dropSpacing: 0.6, dropForward: 0.9, pickupHeight: 0.3,
} as const;
