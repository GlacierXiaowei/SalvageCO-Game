// assets/salvage.ui.html 里全部 data-slot 的名字。
// 控制器只能通过这里的名字取节点（编译期检查），ui.test.ts 再核对它与 HTML 完全一致：
// 改 HTML 或控制器时漏掉一边，测试会直接指出是哪个槽位。
export const SLOT_NAMES = [
  // 共用的第一人称层
  'scrim', 'nv-vignette', 'reticle', 'focus', 'target', 'open-bar', 'open-fill', 'actions', 'message', 'prompt',
  'coach', 'coach-card', 'lab-location',
  // 首次进入
  'welcome', 'welcome-eyebrow', 'welcome-title', 'welcome-body', 'welcome-start', 'welcome-skip',
  // 大厅
  'hub', 'company', 'money-label', 'hub-money', 'hub-contract',
  // 潜水
  'dive', 'vitals', 'oxygen-label', 'oxygen', 'oxygen-fill',
  'durability-label', 'durability', 'durability-num', 'stamina-label', 'stamina', 'stamina-num',
  'needle', 'boat-distance', 'boat-label', 'depth', 'depth-label',
  'load', 'bag-label', 'bag', 'bag-pips', 'weight-label', 'weight', 'weight-fill',
  'chart', 'chart-zone', 'chart-deck', 'chart-plans',
  'tools', 'notice', 'warning', 'hurt', 'hit',
  'inventory', 'bag-title', 'items', 'bag-total', 'bag-note',
  // 公告板
  'board', 'board-title', 'board-sub', 'board-close', 'ledger', 'repay', 'contracts',
  // 装备台
  'gear', 'gear-title', 'gear-sub', 'gear-close', 'gear-money-label', 'gear-money', 'gear-list',
  // 结算
  'result', 'ending', 'reason', 'sold', 'summary', 'to-base',
] as const;
export type SlotName = typeof SLOT_NAMES[number];
