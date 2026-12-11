// assets/salvage.ui.html 里全部 data-slot 的名字。
// 控制器只能通过这里的名字取节点（编译期检查），ui.test.ts 再核对它与 HTML 一致。
export const SLOT_NAMES = [
  // 底层实验场与背景底图
  'nv-vignette',
  'lab-location',
  'bg-layer',
  'bg-image',
  // 1920x1080 等比缩放舞台
  'stage',
  // 开始、过渡与打捞大厅
  'start-screen',
  'loading-screen',
  'hub',
  'contracts',
  'equipment',
  'treasure',
  'potential',
  'prep',
  'cockpit',
  // 水下 HUD 底座
  'dive',
  'dive-timer',
  'dive-cash',
  'dive-health',
  'dive-tools',
  'dive-minimap',
  'dive-exit',
  'dive-waypoints',
  'dive-stamina',
  'dive-status',
  'dive-low-durability',
  'dive-potential',
  'dive-light',
  'dive-bag',
  'hurt',
  'hit',
  'reticle',
  'dive-hitmark',
  'focus',
  'dive-charge',
  'dive-charge-fill',
  'open-bar',
  'open-fill',
  'actions',
  'dive-tool-progress',
  'dive-tool-label',
  'dive-tool-fill',
  'dive-pickup',
  'inventory',
  'dive-map',
  // 潜后结算底座
  'result',
  'result-card',
  // 全局暗幕、弹窗容器与组件样板预览台
  'scrim',
  'modal-layer',
  'tutorial-layer',
  'showcase',
  // 第一人称锁鼠提示（仅用于 dive / ?room-lab / ?gallery）
  'prompt',
] as const;

export type SlotName = typeof SLOT_NAMES[number];
