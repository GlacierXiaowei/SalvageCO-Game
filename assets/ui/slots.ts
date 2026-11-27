// assets/salvage.ui.html 里全部 data-slot 的名字。
// 控制器只能通过这里的名字取节点（编译期检查），ui.test.ts 再核对它与 HTML 一致。
export const SLOT_NAMES = [
  // 底层实验场与背景底图
  'nv-vignette',
  'lab-location',
  'bg-layer',
  'bg-image',
  'bg-pattern',
  // 1920x1080 等比缩放舞台
  'stage',
  // 无走动 2D 大厅入口
  'hub',
  'hub-topbar',
  'hub-brand',
  'hub-cash',
  'hub-contract',
  'hub-actions',
  // 水下 HUD 底座
  'dive',
  'dive-timer',
  'dive-cash',
  'dive-health',
  'dive-tools',
  'dive-esc',
  'hurt',
  'hit',
  'reticle',
  'focus',
  'target',
  'open-bar',
  'open-fill',
  'actions',
  'message',
  'inventory',
  'bag-slots',
  'bag-total',
  // 潜后结算底座
  'result',
  'result-card',
  // 引导与欢迎
  'coach',
  'coach-card',
  'welcome',
  'welcome-card',
  // 全局暗幕、弹窗容器与组件样板预览台
  'scrim',
  'modal-layer',
  'showcase',
  // 第一人称锁鼠提示（仅用于 dive / ?room-lab / ?gallery）
  'prompt',
] as const;

export type SlotName = typeof SLOT_NAMES[number];
