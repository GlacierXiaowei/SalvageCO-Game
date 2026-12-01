/** 靶场与正式背包独立，编号按检视工作台从左至右。 */
export const LAB_TOOLS = ['crowbar', 'lance', 'harpoon', 'shotgun', 'saw', 'mine', 'repair'] as const;
export type LabTool = typeof LAB_TOOLS[number];
export const LAB_NAMES = {
  crowbar: '精密撬棍', lance: '长柄捕鲸钢矛', harpoon: '深海鱼叉枪', shotgun: '水下气动喷子',
  saw: '深海液压破拆锯', mine: '震荡水雷', repair: '便携修复器', goggles: '全景夜视仪',
} as const;

export const ARSENAL = {
  crowbar: { damage: 8, range: 2.4, cooldown: 0.4, comboWindow: 0.92, finisherRecovery: 0.12 },
  lance: { damage: 20, multiplier: 1.5, range: 3.2, minRush: 0.8, cooldown: 0.7, chargeDelay: 0.15, windup: 0.8, stamina: 25, travelTime: 0.21, moveScale: 0.8 },
  harpoon: { damage: 30, range: 18, dropAfter: 14, capacity: 12, clip: 3, cooldown: 0.3, reload: 1.4, speed: 25, drop: 28 },
  shotgun: { damage: 60, range: 6, capacity: 18, cooldown: 1.1, spread: 0.37, impulse: 8.5, recoil: 0.13 },
  saw: { damage: 12, range: 2.4, interval: 0.2, stepSize: 0.1, breakTime: 1, seconds: 28, heatTime: 4, moveScale: 0.8 },
  mine: { damage: 45, capacity: 4, radius: 3.3, slowFactor: 0.2, slowSeconds: 2, fuse: 2.1, speed: 5.0, lift: 2.15, drop: 2.9 },
  repair: { capacity: 4, time: 5, heal: 40 },
  dash: { damage: 25, range: 3.5, duration: 0.25, initial: 2, max: 3, recharge: 30 },
} as const;
