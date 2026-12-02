/** 靶场与正式背包独立，编号按检视工作台从左至右。 */
export const LAB_TOOLS = ['crowbar', 'lance', 'harpoon', 'shotgun', 'saw', 'mine', 'repair'] as const;
export type LabTool = typeof LAB_TOOLS[number];
export const LAB_NAMES = {
  crowbar: '精密撬棍', lance: '长柄捕鲸钢矛', harpoon: '深海鱼叉枪', shotgun: '水下气动喷子',
  saw: '深海液压破拆锯', mine: '震荡水雷', repair: '便携修复器', goggles: '全景夜视仪',
} as const;

export const ARSENAL = {
  crowbar: { damage: 8, range: 1.7, cooldown: 0.4, hitDelay: 0.15 },
  // 蓄力突刺：冲刺 0.90→3.30m、0.22→0.42s，速度前快后慢（末速为初速 falloff 倍）；矛尖前探 thrustReach 在出矛 reachRamp 内伸满，对齐视觉矛尖约 2.4m。
  lance: { damage: 20, multiplier: 1.5, range: 2.45, minRush: 0.90, rushRange: 3.3, thrustReach: 2.35, reachRamp: 0.08, falloff: 0.25, cooldown: 0.7, chargeDelay: 0.15, stabDelay: 0.14, windup: 0.8, stamina: 25, travelTime: 0.42, moveScale: 0.8 },
  harpoon: { damage: 30, range: 12.6, dropAfter: 9.8, capacity: 12, clip: 4, cooldown: 0.3, reload: 1.4, speed: 25, drop: 28 },
  shotgun: { damage: 60, range: 8.0, fullRange: 2.2, nearRadius: 0.40, capacity: 18, clip: 2, cooldown: 1.1, reload: 1.5, spread: 0.24, impulse: 8.5, recoilSpeed: 7.5, recoilDrag: 5.5 },
  saw: { damage: 12, range: 1.7, interval: 0.2, stepSize: 0.1, breakTime: 1, seconds: 64, heatTime: 4, moveScale: 0.8 },
  mine: { damage: 45, capacity: 4, radius: 3.3, slowFactor: 0.2, slowSeconds: 2, fuse: 2.1, throwDelay: 0.14, speed: 5.0, lift: 2.15, drop: 2.9 },
  repair: { capacity: 4, time: 5, heal: 40 },
  dash: { damage: 25, range: 4.5, duration: 0.32, falloff: 0.45, initial: 2, max: 3, recharge: 30 },
} as const;
