// Session-confirmed rules. Values marked provisional are implementation defaults for playtesting.
export const RULES = {
  slots: 8, capacityKg: 15, penaltyPerKg: 0.025, minimumSpeedFactor: 0.4,
  oxygenSeconds: 600, warningSeconds: 180,
  walkSpeed: 2, sprintSpeed: 3.5,
} as const;

// 实现暂定，待试玩。
export const TUNING = {
  lookSensitivity: 0.0025, pitchLimit: 1.48,
  pickupDistance: 1.2, containerDistance: 1.2,
  interactDistance: 3, // Submarine extraction only.
  interactRadius: 0.7, playerRadius: 0.36,
  lootLaunchLid: 0.5, lootFlightSeconds: 0.9,
  surfaceY: 0, spawn: [0, 0.7, 4] as const, ladder: [0, -0.4, 2] as const,
  opening: { tapInterval: 0.2, rollbackRate: 0.03 },
  lidSeconds: 0.45, hudInterval: 0.08,
  fogNear: 8, fogFar: 28, seed: 20261110,
  initialPitch: -0.15, cameraFar: 250, cameraFov: 76, // 【暂定】垂直视野，与 0.36 m 玩家碰撞球配合。
  /** 替换提示停留秒数；手动丢弃时物品落在潜水员下方的偏移。 */
  noticeSeconds: 4, dropBelow: 0.4, dropSpread: 0.35,
} as const;

// GDD §5.1：Shift 基础消耗已确认，其余体力基线暂定。
export const STAMINA = { max: 100, drainPerSecond: 10, recoverPerSecond: 10, recoverDelay: 1, resumeAt: 20 } as const;

// GDD §12.3 装备耐久：规则【已确认】，上限在 GDD 中为【待定】。实现暂定。
export const DURABILITY = { max: 100 } as const;

// GDD §十二 危险：武器与怪物清单【已确认】，伤害、射程、叉子数、修复器回复量与价格、怪物数量和位置在 GDD 中为【待定】。
// 以下为实现暂定（2026-11-10 授权自行补全），待试玩。
export type Tool = 'crowbar' | 'harpoon' | 'repair';
export const COMBAT = {
  /** 道具栏顺序即数字键 1、2、3（切换键位在 GDD §十一 为【待定】）。 */
  tools: ['crowbar', 'harpoon', 'repair'] as readonly Tool[],
  /** cone 为准星方向与目标方向夹角的余弦下限。 */
  crowbar: { damage: 34, range: 2.4, cone: 0.55, cooldown: 0.7 },
  /** 叉子数量有限；射出去的叉子停在命中处，游近即可捡回。 */
  harpoon: { damage: 60, speed: 30, range: 28, spears: 6, reload: 1.4, hitRadius: 0.9, collectRadius: 1.6 },
  repairKit: { restore: 50, price: 4000, carryMax: 3 },
  /** 鮟鱇比正常游速快、比加速慢：空手能甩掉，超重就危险。怪物不掉东西（§12.4【已确认】）。 */
  // 11-11 缩船后跟着改的（实现暂定）：舱室从 25 × 11 米缩到 12 × 5 米，原来的察觉距离 9 米比舱室还大，一露头就被发现。
  // 现在 4.5 米：从舱门进来看得见诱饵灯，再往里走才惊动它；放弃和拴绳距离按同样比例缩短。其余数值留到第 2 步调。
  angler: { hp: 100, speed: 2.6, damage: 18, reach: 1.7, biteInterval: 1.4, aggro: 4.5, giveUp: 12, leash: 14, radius: 0.7 },
  /** 合同等级越高怪越多（§4.8【已确认】）。 */
  monsters: { C: 0, B: 1, A: 1, S: 2, SS: 3, SSS: 4 },
} as const;

/** 第一人称检视动作唯一调参表：五段时长（s）、总时长（s）与被打断后的回归平滑时长（s）。 */
export const INSPECT = {
  stages: {
    raise: 0.4,
    palmUp: 0.8,
    faceA: 3.0,
    faceB: 3.0,
    putBack: 0.8,
  },
  duration: 8.0,
  returnSeconds: 0.24,
} as const;

// 作业平台大厅（2026-11-10 项目负责人新增方向，尚未并入 GDD）。数值实现暂定，待试玩。
export const HUB = { walkSpeed: 3.4, gravity: 18, eye: 1.25, interactDistance: 3, interactRadius: 1.1 } as const;
// 大厅与海里的大气：切换画面时由相机插件写进 Fog / DirectionalLight / Skylight。
// 水下以船内压黑基准为底（较原最深基准再压黑 15%），船外环境光与雾色整体提亮 10%，跨舱口约 0.6s 指数平滑过渡。
export const ATMOSPHERE = {
  dive: {
    fogNear: 6, fogFar: 12,
    fogColor: [0.0068, 0.05185, 0.07055] as readonly [number, number, number],
    sun: 0.10625, sky: 0.0578,
    outsideBoost: 1.1,
    transitionSeconds: 0.6,
  },
  // 大厅是室内：雾退到看不见的距离，主光压低，靠三盏点光把公告板、装备架和月池提出来。
  // 雾色就是窗外的天色：黄昏的深蓝。海面在远处渐渐融进天色，就是海平线。
  hub: { fogNear: 30, fogFar: 150, fogColor: [0.07, 0.13, 0.22], sun: 0.3, sky: 0.5 },
} as const;
export const LIGHT_COLORS = {
  sun: [0.84, 0.92, 0.96] as readonly [number, number, number],
  sky: [0.84, 0.92, 0.96] as readonly [number, number, number],
  ground: [0.06, 0.11, 0.15] as readonly [number, number, number],
} as const;
/** 全彩清晰夜视仪视觉参数（去雾去污、纯白中性光还原物体本色，不泛绿不泛白；预览验证用，暂定）。 */
export const NIGHT_VISION = {
  fogNear: 14, fogFar: 26, fogColor: [0.035, 0.10, 0.15] as readonly [number, number, number],
  sun: 0.72, sunColor: [1, 1, 1] as readonly [number, number, number],
  sky: 0.96, skyColor: [0.95, 0.98, 1] as readonly [number, number, number],
  groundColor: [0.44, 0.50, 0.56] as readonly [number, number, number],
  exposure: 1.0,
  lamp: 0,
} as const;
/**
 * 头灯双光方案：前向主聚光后移并配合前方宽采样平滑降光，range 匹配 12m 雾距避免远射；
 * 周身补光（fill）为 4.5m 无阴影 PointLight，照开角色前后左右墙壁与脚下，贴墙同步柔和收敛。
 * 降光距离取前方墙距与准星所对藏品/宝箱距离的较小值。
 * surfaceDim：头灯开启时手持武器（held）与藏品本体（item）的受光倍率（夜视仪、关灯时为 1），按 dimRate/brightenRate 平滑切换。
 * range 从灯源算起，锥角为半角，强度单位为坎德拉。
 */
export const HEADLAMP = {
  intensity: 175, setback: 4.1, range: 16, tiltDownDeg: 5,
  innerConeDeg: 8.5, outerConeDeg: 19.0, color: [1, 1, 1] as readonly [number, number, number],
  minScale: 0.38, nearDist: 0.8, farDist: 2.4, dimRate: 8, brightenRate: 2.5,
  surfaceDim: { held: 0.6, item: 0.8 },
  fill: {
    intensity: 8, range: 4.5, decay: 1.6, yOffset: -0.15,
    color: [0.92, 0.97, 1] as readonly [number, number, number],
    minScale: 0.28,
  },
} as const;
/**
 * 画面渲染管线配置（现行实机定案，保持既有画面表现不变）：
 * - antialias: 默认 'fxaa'（后续设置页提供 3 档：'none' 关 / 'fxaa' 低 / 'msaa' 高）。
 * - ssr: 禁用屏幕空间反射（体素全哑光且无反射需求）。
 * - ao: 半分辨率 GTAO 轻柔接触阴影，显式锁定 'high' 保持既有画面（后续设置页提供 'medium' / 'high' 两档，不提供关闭）。
 * - sunShadow: 通用主光阴影；diveSunShadow 覆写正式下潜的级联与距离（夜视仪关闭投影）。
 */
export const RENDER = {
  antialias: 'fxaa' as 'none' | 'fxaa' | 'msaa',
  ssr: false,
  ao: {
    algorithm: 'gtao' as 'ssao' | 'gtao',
    quality: 'high' as 'low' | 'medium' | 'high',
    radius: 0.25,
    intensity: 0.35,
    resolutionScale: 0.5,
    directLightingStrength: 0.15,
  },
  sunShadow: {
    castShadow: true,
    mapSize: 512,
    cascadeCount: 2,
    shadowDistance: 36,
    normalBias: 0.06,
  },
  diveSunShadow: { cascadeCount: 1, shadowDistance: 16 },
} as const;
/**
 * 水下低能见度剔除（性能硬约束 13）：潜水时相机的远裁剪面收到「雾的尽头 + farMargin」，再远的东西已经完全沉进雾色里，
 * 引擎的视锥剔除直接把它们（沉船的分块、远处的容器）丢掉。大厅里用 TUNING.cameraFar。
 */
export const CULLING = { farMargin: 4 } as const;
/** 相机输出：Neutral 色调映射、禁用 3D LUT 与 Bloom 泛光（与现行实机一致）。 */
export const CAMERA_OUTPUT = {
  tonemap: 'neutral' as const,
  exposure: 1.0,
  bloom: false,
  bloomIntensity: 0,
} as const;
// 装备升级：负重上限可升级【已确认】（GDD §7.1）；潜水服耐久升级与全部档位、价格为实现暂定。
export const UPGRADES = {
  capacity: { levels: [15, 20, 25, 30], prices: [60000, 180000, 500000] },
  suit: { levels: [100, 130, 160, 200], prices: [50000, 150000, 400000] },
} as const;
export type UpgradeId = keyof typeof UPGRADES;

// GDD §4.7–§4.9 经济。启动资金、维护账单金额【暂定】；船贷总额在 GDD 中为【提案】，
// 等级解锁门槛与评委版起步等级为【待定】。以下取值是实现暂定（2026-11-10 授权自行补全），待试玩校准。
// 评委版只换这份配置，不分叉代码（§4.8 技术约束）。
export const ECONOMY = {
  startMoney: 100000, loan: 5000000,
  /** 轻微磨损按掉了多少耐久收 0–wearMax；破损再加 breach；单次封顶 cap。 */
  maintenance: { wearMax: 3000, breach: 6000, cap: 9000 },
  /** 按累计出售额解锁合同等级，只涨不跌，不与还贷挂钩。 */
  unlockAt: { C: 0, B: 0, A: 0, S: 300000, SS: 1000000, SSS: 3000000 },
  /** 基地还款按钮的固定档位。 */
  repaySteps: [10000, 100000, 1000000],
} as const;

export type Quality = 'white' | 'blue' | 'purple' | 'gold' | 'red';
/** antique: 该物品存在 [古董] 版（GDD §6.2，仅紫色及以上）。 */
export interface Item { id: ItemId; quality: Quality; price: number; kg: number; antique?: true }
// GDD §6.3 定稿名单，价格与重量暂定。
const itemTable = {
  chip: { id: 'chip', quality: 'white', price: 800, kg: 0.5 },
  watch: { id: 'watch', quality: 'white', price: 1500, kg: 0.2 },
  knife: { id: 'knife', quality: 'white', price: 2500, kg: 0.6 },
  telescope: { id: 'telescope', quality: 'blue', price: 5000, kg: 1 },
  coral: { id: 'coral', quality: 'blue', price: 7000, kg: 1.5 },
  drone: { id: 'drone', quality: 'blue', price: 9500, kg: 4 },
  amber: { id: 'amber', quality: 'purple', price: 25000, kg: 0.8, antique: true },
  candelabrum: { id: 'candelabrum', quality: 'purple', price: 30000, kg: 2.5, antique: true },
  porcelain: { id: 'porcelain', quality: 'purple', price: 35000, kg: 2, antique: true },
  casket: { id: 'casket', quality: 'purple', price: 45000, kg: 5 },
  dumbbell: { id: 'dumbbell', quality: 'gold', price: 20000, kg: 10 },
  pearl: { id: 'pearl', quality: 'gold', price: 80000, kg: 0.3, antique: true },
  seal: { id: 'seal', quality: 'gold', price: 150000, kg: 1.5, antique: true },
  clipper: { id: 'clipper', quality: 'gold', price: 350000, kg: 12 },
  ruby: { id: 'ruby', quality: 'red', price: 600000, kg: 0.1 },
  crown: { id: 'crown', quality: 'red', price: 800000, kg: 2, antique: true },
  heart: { id: 'heart', quality: 'red', price: 1000000, kg: 5, antique: true },
} as const;
export type ItemId = keyof typeof itemTable;
export const ITEMS: Record<ItemId, Item> = itemTable;
// GDD §6.2：开箱即鉴定，普通价格直接乘总倍率。
export const ANTIQUE = {
  chance: 0.2,
  appraisal: [
    { probability: 0.3, range: [0.8, 1.5] }, { probability: 0.2, range: [1.5, 2] },
    { probability: 0.4, range: [2, 3] }, { probability: 0.1, range: [3, 6] },
  ],
} as const;
export const PRICE_BANDS: Record<Quality, readonly [number, number]> = {
  white: [800, 3000], blue: [5000, 10000], purple: [20000, 50000],
  gold: [20000, 400000], red: [500000, Infinity],
};
export const QUALITY_COLORS: Record<Quality, string> = {
  white: '#ebedf0', blue: '#71b4ff', purple: '#c199e8', gold: '#e7c66c', red: '#f28086',
};
export type ContainerKind = 'small' | 'locker' | 'bronze' | 'gold' | 'platinum' | 'safe' | 'ruby';
export interface Chance<T> { value: T; probability: number }
export interface ContainerRule {
  seconds: number;
  quality: Chance<Quality>[];
  count: Chance<number>[];
  /** 两次抽取的不同品质池，或铜箱按首件品质追加一投。 */
  second?: { quality: Chance<Quality>[]; after?: Quality };
  /** 指定品质使用专属池，沿用该容器的古董规则。 */
  items?: Partial<Record<Quality, readonly ItemId[]>>;
  /** 省略为普通容器；'none' 只出普通版；'only' 只出古董版。 */
  antique?: 'mixed' | 'none' | 'only';
}
const fixedCount = (value: number): Chance<number>[] => [{ value, probability: 1 }];
const bronzeQuality: Chance<Quality>[] = [{ value: 'blue', probability: 0.4 }, { value: 'purple', probability: 0.6 }];
const premiumGold = ['pearl', 'seal', 'clipper'] as const;
// GDD §6.4 七档容器与掉落。
export const C_QUALITY: typeof BASIC_QUALITY = {
  small: [{ value: 'white', probability: .80 }, { value: 'blue', probability: .20 }],
  locker: [{ value: 'white', probability: .70 }, { value: 'blue', probability: .30 }],
};
export const BASIC_QUALITY: Record<'small' | 'locker', Chance<Quality>[]> = {
  small: [{ value: 'white', probability: .65 }, { value: 'blue', probability: .35 }],
  locker: [{ value: 'white', probability: .55 }, { value: 'blue', probability: .45 }],
};
export const CONTAINERS: Record<ContainerKind, ContainerRule> = {
  small: { seconds: 0, quality: [
    { value: 'white', probability: .70 }, { value: 'blue', probability: .26 },
    { value: 'purple', probability: .035 }, { value: 'gold', probability: .005 },
  ], count: fixedCount(1) },
  locker: { seconds: 0, quality: [
    { value: 'white', probability: .60 }, { value: 'blue', probability: .37 },
    { value: 'purple', probability: .025 }, { value: 'gold', probability: .005 },
  ], count: [{ value: 1, probability: 0.5 }, { value: 2, probability: 0.5 }] },
  bronze: { seconds: 2, quality: bronzeQuality, count: fixedCount(1), second: { quality: bronzeQuality, after: 'blue' } },
  gold: { seconds: 2, quality: [
    { value: 'purple', probability: 0.7 }, { value: 'gold', probability: 0.3 },
  ], count: fixedCount(2) },
  platinum: { seconds: 2, quality: [{ value: 'gold', probability: 1 }], count: fixedCount(1),
    second: { quality: [{ value: 'purple', probability: 0.5 }, { value: 'gold', probability: 0.5 }] },
    items: { gold: premiumGold } },
  safe: { seconds: 4, quality: [
    { value: 'gold', probability: 0.8 }, { value: 'red', probability: 0.2 },
  ], count: fixedCount(2), antique: 'none', items: { gold: premiumGold, red: ['ruby'] } },
  ruby: { seconds: 4, quality: [
    { value: 'red', probability: 0.7 }, { value: 'gold', probability: 0.3 },
  ], count: fixedCount(1), antique: 'only',
    second: { quality: [{ value: 'red', probability: 0.2 }, { value: 'gold', probability: 0.8 }] } },
};
export type ContractId = 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS';
export type LootDeck = 'L0' | 'B1' | 'B2' | 'L+1' | 'L+2';
type Range = readonly [number, number];
export interface ContractRule {
  id: ContractId; fee: number;
  /** 小货匣与柜子合计。 */
  ordinary: Range; bronze: Range; gold: Range; platinum: Range; safe: Range; ruby: Range;
  /** 「按概率刷」：命中后才按对应范围刷，否则为 0。 */
  chance?: Partial<Record<'bronze' | 'gold' | 'safe' | 'ruby', number>>;
  decks: readonly LootDeck[];
  total: Range;
  ground: Range;
  minValue: number;
  treasure: {
    chance: number;
    rooms: Range;
    first: ContainerKind;
    /** 第二箱按此优先顺序占用全船配额。 */
    second: readonly ContainerKind[];
    sharesPlatinumRoll?: true;
  } | null;
}
const none: Range = [0, 0];
const upperDecks = ['L0', 'L+1', 'L+2'] as const;
const allDecks = ['L0', 'B1', 'B2', 'L+1', 'L+2'] as const;
// GDD §4.8.2：宝藏房的双箱计入本表，各档与总数需同时达标。
export const CONTRACTS: Record<ContractId, ContractRule> = {
  C: { id: 'C', fee: 0, decks: upperDecks, ordinary: [5, 7], bronze: [0, 1], gold: none,
    platinum: none, safe: none, ruby: none, chance: { bronze: .3 }, ground: [1, 2], total: [5, 8], minValue: 20000, treasure: null },
  B: { id: 'B', fee: 5000, decks: upperDecks, ordinary: [8, 11], bronze: [2, 3], gold: [0, 1],
    platinum: none, safe: none, ruby: none, chance: { gold: 0.4 }, ground: [1, 2], total: [10, 15],
    minValue: 110000, treasure: null },
  A: { id: 'A', fee: 20000, decks: allDecks, ordinary: [8, 11], bronze: [5, 7], gold: [1, 3],
    platinum: [0, 1], safe: none, ruby: none, ground: [1, 3], total: [14, 22], minValue: 260000,
    treasure: { chance: 0.5, rooms: [1, 1], first: 'gold', second: ['platinum'], sharesPlatinumRoll: true } },
  S: { id: 'S', fee: 50000, decks: allDecks, ordinary: [8, 10], bronze: [6, 8], gold: [3, 5],
    platinum: [1, 2], safe: [0, 1], ruby: none, chance: { safe: 0.6 }, ground: [1, 3], total: [18, 26],
    minValue: 650000, treasure: { chance: 0.8, rooms: [1, 1], first: 'platinum', second: ['safe', 'platinum'] } },
  SS: { id: 'SS', fee: 120000, decks: allDecks, ordinary: [6, 8], bronze: [6, 8], gold: [5, 7],
    platinum: [2, 3], safe: [1, 2], ruby: [0, 1], chance: { ruby: 0.35 }, ground: [1, 3], total: [20, 29],
    minValue: 1300000, treasure: { chance: 1, rooms: [1, 2], first: 'platinum', second: ['safe', 'ruby', 'platinum'] } },
  SSS: { id: 'SSS', fee: 300000, decks: allDecks, ordinary: [6, 8], bronze: [4, 6], gold: [6, 8],
    platinum: [3, 4], safe: [2, 2], ruby: [0, 2], chance: { ruby: 0.8 }, ground: [1, 3], total: [22, 30],
    minValue: 2600000, treasure: { chance: 1, rooms: [2, 2], first: 'safe', second: ['ruby', 'platinum'] } },
};
export const CONTRACT_ORDER: readonly ContractId[] = ['C', 'B', 'A', 'S', 'SS', 'SSS'];
export const CONTRACT_A = CONTRACTS.A;
export const TEST_SUPPLEMENT: ContainerKind[] = ['small', 'locker', 'bronze', 'gold', 'platinum', 'safe', 'ruby'];
export const CONTAINER_LIMITS = { gold: 4, platinum: 2 } as const;
// testSupplement 只供规则测试与手感对照使用；正式流程关闭，否则每张合同都会多出保险箱和红宝石宝箱。
export const MODE = { id: 'full', rules: CONTAINERS, testSupplement: false } as const;
