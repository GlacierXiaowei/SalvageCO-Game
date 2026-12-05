/** 靶场与正式背包独立，编号按检视工作台从左至右。 */
export const LAB_TOOLS = ['crowbar', 'lance', 'harpoon', 'shotgun', 'saw', 'mine', 'repair'] as const;
export type LabTool = typeof LAB_TOOLS[number];
export const LAB_NAMES = {
  crowbar: '精密撬棍', lance: '长柄捕鲸钢矛', harpoon: '深海复合弓弩', shotgun: '水下气动喷子',
  saw: '深海液压破拆锯', mine: '震荡水雷', repair: '便携修复器', goggles: '全景夜视仪',
} as const;

export const HAND_STYLES = ['a', 'b', 'c'] as const;
export type HandStyle = typeof HAND_STYLES[number];
export const HAND_NAMES = { a: '冰白科考', b: '深海战术潜蓝', c: '极简素白轻潜' } as const;

export const ARSENAL = {
  fist: { damage: 2, range: 1.45, cooldown: 0.32, hitDelay: 0.10 },
  crowbar: { damage: 8, range: 1.7, cooldown: 0.4, hitDelay: 0.15 },
  // 蓄力突刺：冲刺 0.90→3.60m、0.26→0.50s，速度前快后慢（末速为初速 falloff 倍）；矛尖前探 thrustReach 在出矛 reachRamp 内伸满，对齐视觉矛尖约 2.4m。
  lance: { damage: 20, multiplier: 1.5, range: 2.45, minRush: 0.90, rushRange: 3.6, thrustReach: 2.35, reachRamp: 0.08, falloff: 0.35, cooldown: 0.7, chargeDelay: 0.15, stabDelay: 0.14, windup: 0.8, stamina: 25, travelTime: 0.50, moveScale: 0.8 },
  harpoon: { damage: 15, range: 12.6, dropAfter: 9.8, capacity: 16, clip: 4, cooldown: 0.3, reload: 1.4, speed: 25, drop: 28, pickupRadius: 2, pickupDelay: 0.25 },
  shotgun: { damage: 60, range: 8.0, fullRange: 2.2, nearRadius: 0.40, capacity: 8, reservePack: 12, shellRepairPrice: 2400, clip: 2, cooldown: 1.1, reload: 1.5, spread: 0.24, impulse: 8.5, recoilSpeed: 11, recoilDrag: 5.0 },
  saw: { damage: 12, range: 1.7, radius: 0.45, interval: 0.2, stepSize: 0.1, breakTime: 1, seconds: 64, heatTime: 4, moveScale: 0.8 },
  mine: { damage: 50, capacity: 4, radius: 3.3, slowFactor: 0.2, slowSeconds: 2, fuse: 2.1, throwDelay: 0.14, speed: 5.0, lift: 2.15, drop: 2.9 },
  repair: { capacity: 6, time: 5, heal: 40 },
  dash: { damage: 25, range: 4.5, duration: 0.28, falloff: 0.45, initial: 2, max: 3, recharge: 10 },
} as const;

/** 打击顿挫（秒）：命中瞬间冻结手持武器与被击目标的动画（不冻视角与移动），解冻时才放击退、血花与微震。 */
export const HIT_STOP = {
  fist: 0.02,
  crowbar: 0.035, lance: 0.045, thrust: 0.065, shotgun: 0.055, saw: 0.018,
  harpoon: 0.03, mine: 0.05, dash: 0.04, shieldBreak: 0.08,
  /** 击杀实怪的那一下：加长顿挫。 */
  kill: 0.1,
} as const;

/**
 * 护盾（寄居蟹 / 木桩护盾靶）：未破盾且不在后摇破绽时按 reduction 减伤；每次命中按武器累加击破值，满 5 碎盾。
 * 喷子击破值按与伤害相同的距离衰减：≤ 2.2 m 为 2.5，到 8.0 m 线性降到 1.0；钢矛突刺按蓄力比例 1.0–1.5。
 */
export const SHIELD = {
  reduction: 0.95, poise: 5, breakDamage: 20,
  hits: { fist: 0, crowbar: 0.5, harpoon: 0.5, lance: 1.0, thrust: 1.5, saw: 1.0, mine: 5.0, dash: 1.0, shotgun: 2.5, shotgunNear: 2.5, shotgunFar: 1.0 },
} as const;
