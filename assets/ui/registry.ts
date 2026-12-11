import type { ItemId, Tool } from '../../src/data/config.ts';

// 单点资产与占位注册表：集中管理 8 张背景底图、64 枚 SVG 图标与未实装功能占位数据。
// 严禁在界面模板或业务组件中散落写死图片路径或占位结构。

export type BgMode = 'image' | '3d';

export interface BgPlate {
  readonly id: BgPlateId;
  readonly mode: BgMode;
  readonly src: string;
  readonly label: string;
}

export type BgPlateId =
  | 'mothershipMenu'
  | 'salvageHub'
  | 'contractBoard'
  | 'divePrep'
  | 'cockpitTransition'
  | 'equipmentBay'
  | 'treasureSlot'
  | 'corePotential';

/** 各画面底图注册表：mode 为 'image' 时渲染底图，切 '3d' 后背景容器自动隐藏透出 3D 场景。 */
export const BG_PLATES: Record<BgPlateId, BgPlate> = {
  mothershipMenu: {
    id: 'mothershipMenu',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-mothership-menu-v01.png',
    label: '开始界面母船作业舱',
  },
  salvageHub: {
    id: 'salvageHub',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-salvage-hub-v02.png',
    label: '打捞大厅',
  },
  contractBoard: {
    id: 'contractBoard',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-contract-board-bg-v02.png',
    label: '合同公告板',
  },
  divePrep: {
    id: 'divePrep',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-dive-prep-bg-v01.png',
    label: '出击整备台',
  },
  cockpitTransition: {
    id: 'cockpitTransition',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-cockpit-transition-bg-v01.png',
    label: '驾驶舱过渡',
  },
  equipmentBay: {
    id: 'equipmentBay',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-equipment-bay-bg-v01.png',
    label: '整顿装备',
  },
  treasureSlot: {
    id: 'treasureSlot',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-treasure-slot-bg-v01.png',
    label: '深海秘宝',
  },
  corePotential: {
    id: 'corePotential',
    mode: 'image',
    src: 'ui/bg/DeepCleaner-core-potential-bg-v01.png',
    label: '核心潜能',
  },
};

/**
 * 17 种打捞藏品图标映射（1:1 覆盖 config.ts 中 ITEMS 全部键名）。
 */
export const ITEM_ICONS: Record<ItemId, string> = {
  chip: 'ui/icons/chip.png',
  watch: 'ui/icons/watch.png',
  knife: 'ui/icons/knife.png',
  telescope: 'ui/icons/telescope.png',
  coral: 'ui/icons/coral.png',
  drone: 'ui/icons/drone.png',
  amber: 'ui/icons/amber.png',
  candelabrum: 'ui/icons/candelabrum.png',
  porcelain: 'ui/icons/porcelain.png',
  casket: 'ui/icons/casket.png',
  dumbbell: 'ui/icons/dumbbell.png',
  pearl: 'ui/icons/pearl.png',
  seal: 'ui/icons/seal.png',
  clipper: 'ui/icons/clipper.png',
  ruby: 'ui/icons/ruby.png',
  crown: 'ui/icons/crown.png',
  heart: 'ui/icons/heart.png',
};

export const ANTIQUE_ICONS: Partial<Record<ItemId, string>> = {
  amber: 'ui/icons/amber-antique.png',
  candelabrum: 'ui/icons/candelabrum-antique.png',
  porcelain: 'ui/icons/porcelain-antique.png',
  pearl: 'ui/icons/pearl-antique.png',
  seal: 'ui/icons/seal-antique.png',
  crown: 'ui/icons/crown-antique.png',
  heart: 'ui/icons/heart-antique.png',
};

export const PRODUCT_PHOTOS: Readonly<Record<string, string>> = {
  crowbar: 'ui/icons/crowbar.png',
  lance: 'ui/icons/lance.png',
  harpoon: 'ui/icons/harpoon.png',
  shotgun: 'ui/icons/shotgun.png',
  saw: 'ui/icons/saw.png',
  shockMine: 'ui/icons/shock-mine.png',
  repair: 'ui/icons/repair.png',
  shellPack: 'ui/icons/shell-pack.png',
  goggles: 'ui/icons/goggles.png',
};

export function lootIcon({ id, antique }: { id: ItemId; antique?: boolean }): string {
  return antique ? ANTIQUE_ICONS[id] ?? ITEM_ICONS[id] : ITEM_ICONS[id];
}

export function toolIcon({ id, icon }: { id: string; icon: string }): string | undefined {
  return PRODUCT_PHOTOS[id] ?? TOOL_ICONS[icon as keyof typeof TOOL_ICONS];
}

/** 武器、消耗品与潜水装备图标映射。 */
export const TOOL_ICONS = {
  // 核心三件局内工具（与 COMBAT.tools 一一对应）
  crowbar: 'ui/icons/item-crowbar.svg',
  harpoon: 'ui/icons/item-harpoon-gun.svg',
  repair: 'ui/icons/item-repair-kit.svg',
  // 扩展道具与装备槽位图标
  divingKnife: 'ui/icons/item-diving-knife.svg',
  shockMine: 'ui/icons/item-shock-mine.svg',
  shockSpear: 'ui/icons/item-shock-spear.svg',
  sonarBeacon: 'ui/icons/item-sonar-beacon.svg',
  spareTool: 'ui/icons/item-spare-tool.svg',
  divingSuit: 'ui/icons/equip-diving-suit.svg',
  helmetLight: 'ui/icons/equip-helmet-light.svg',
  oxygenTank: 'ui/icons/equip-oxygen-tank.svg',
  salvageBag: 'ui/icons/equip-salvage-bag.svg',
} as const satisfies Record<Tool | string, string>;

/** 通用 UI、导航、小地图、怪物、潜能与勋章占位图标。 */
export const UI_ICONS = {
  arrowBack: 'ui/icons/arrow-back.svg',
  chevronLeft: 'ui/icons/arrow-chevron-left.svg',
  chevronRight: 'ui/icons/arrow-chevron-right.svg',
  arrowExpand: 'ui/icons/arrow-expand.svg',
  avatarDefault: 'ui/icons/avatar-diver-default.svg',
  backpack: 'ui/icons/backpack.svg',
  checkStroke: 'ui/icons/check-stroke.svg',
  check: 'ui/icons/check.svg',
  chestTreasure: 'ui/icons/chest-treasure.svg',
  closeStroke: 'ui/icons/close-stroke.svg',
  close: 'ui/icons/close.svg',
  currencyYenBadge: 'ui/icons/currency-yen-badge.svg',
  currencyYen: 'ui/icons/currency-yen.svg',
  diveNightVision: 'ui/icons/dive-night-vision.svg',
  dnaPotential: 'ui/icons/dna-potential.svg',
  filter: 'ui/icons/filter.svg',
  helmContract: 'ui/icons/helm-contract.svg',
  // TODO(placeholder): 暂复用占位图标，后续替换此行即可全局生效
  medalPlaceholder: 'ui/icons/medal-placeholder.svg',
  menuHamburger: 'ui/icons/menu-hamburger.svg',
  minimapBoatGuide: 'ui/icons/minimap-boat-guide.svg',
  minimapChestClosed: 'ui/icons/minimap-chest-closed.svg',
  minimapChestOpened: 'ui/icons/minimap-chest-opened.svg',
  minimapMonsterDot: 'ui/icons/minimap-monster-dot.svg',
  minimapPlayerArrow: 'ui/icons/minimap-player-arrow.svg',
  monsterAbyssEel: 'ui/icons/monster-abyss-eel.svg',
  monsterAngler: 'ui/icons/monster-angler.svg',
  o2Bubbles: 'ui/icons/o2-bubbles.svg',
  // TODO(placeholder): 暂复用占位图标，后续替换此行即可全局生效
  potentialLocked: 'ui/icons/potential-locked.svg',
  potentialSkillBolt: 'ui/icons/potential-skill-bolt.svg',
  refreshTicketBadge: 'ui/icons/refresh-ticket-badge.svg',
  refreshTicket: 'ui/icons/refresh-ticket.svg',
  refresh: 'ui/icons/refresh.svg',
  reset: 'ui/icons/reset.svg',
  settingsGear: 'ui/icons/settings-gear.svg',
  skinHelmetCyan: 'ui/icons/skin-helmet-cyan.svg',
  warningBadge: 'ui/icons/warning-badge.svg',
  warning: 'ui/icons/warning.svg',
  wrenchEquipment: 'ui/icons/wrench-equipment.svg',
} as const;

/** 加载页 45° 交错平铺暗纹 SVG 组（IFbf8）。 */
export const LOADING_PATTERNS = {
  helm: 'ui/icons/loading-pattern-helm.svg',
  chest: 'ui/icons/loading-pattern-chest.svg',
  oxygen: 'ui/icons/loading-pattern-oxygen.svg',
  wreck: 'ui/icons/loading-pattern-wreck.svg',
} as const;
export const LOADING_STATUSES = {
  boot: 'LOADING // 正在加载标题界面',
  toHub: 'LOADING // 正在进入作业平台',
  newGame: 'LOADING // 正在初始化新存档',
  toStart: 'LOADING // 正在返回标题界面',
  returnHub: 'LOADING // 正在返回作业平台',
  toDive: 'LOADING // 正在潜入作业海域',
} as const;
export const LOADING_STATUS = 'LOADING // 前往七号平台';

/** 五层大货轮探索地图底图（来自 map_design.pen 简化游戏版，统一 25 px/m 比例尺）。 */
export const EXPLORE_MAP_DECKS = {
  'L+2': { src: 'ui/maps/deck-l2.svg', width: 1420, height: 798, scale: 25, originX: -270, originY: 411, label: 'L+2' },
  'L+1': { src: 'ui/maps/deck-l1.svg', width: 1420, height: 798, scale: 25, originX: -270, originY: 411, label: 'L+1' },
  'L0': { src: 'ui/maps/deck-l0.svg', width: 3100, height: 900, scale: 25, originX: 1550, originY: 432, label: 'L0' },
  'B1': { src: 'ui/maps/deck-b1.svg', width: 3100, height: 880, scale: 25, originX: 1550, originY: 432, label: 'B1' },
  'B2': { src: 'ui/maps/deck-b2.svg', width: 2400, height: 580, scale: 25, originX: 1200, originY: 387, label: 'B2' },
} as const;

/** 未实装系统与静态占位数据结构：统一在此维护，严禁散落写死在页面模板中。 */
export const PLACEHOLDERS = {
  // TODO(placeholder): 档案等级与头像系统尚未接入后端持久化，后续由档案模块替换
  diverProfile: {
    callsign: '潜水员 XXXX',
    title: '实习打捞员',
    level: 1,
    exp: 0,
    nextExp: 10000,
    signature: '潜入深海之前先查氧气表',
    avatarSrc: UI_ICONS.avatarDefault,
    frameSrc: UI_ICONS.skinHelmetCyan,
  },
  // TODO(placeholder): 荣誉勋章系统未实装，暂使用统一占位勋章条目
  medals: [
    { id: 'first-dive', name: '初次下潜', condition: '完成 1 次深海打捞', unlocked: false, icon: UI_ICONS.medalPlaceholder },
    { id: 'deep-survivor', name: '深渊生还', condition: '低耐久状态下安全撤离', unlocked: false, icon: UI_ICONS.medalPlaceholder },
  ],
  // TODO(placeholder): 核心潜能系统未实装，暂使用占位条目与锁态图标
  potentials: [
    { id: 'turbo-dive', name: '突飞猛进', level: 0, unlocked: false, icon: UI_ICONS.potentialSkillBolt },
    { id: 'iron-lung', name: '深肺扩容', level: 0, unlocked: false, icon: UI_ICONS.potentialLocked },
  ],
  // TODO(placeholder): 深海秘宝抽奖机未实装，暂使用占位条目
  treasure: {
    unlockThreshold: 300000,
    singleCost: 50000,
    tenCost: 500000,
    icon: UI_ICONS.chestTreasure,
    ticketIcon: UI_ICONS.refreshTicketBadge,
  },
  // TODO(placeholder): 通用「该功能尚未完成」提示弹窗默认文案
  unfinishedNotice: {
    title: '提示',
    heading: '该功能尚未完成',
    body: '当前功能模块正在开发中，请先体验已开放流程或查看公共组件样板。',
  },
} as const;

/** 全部已注册且必须随 UI 包一同打包的资源路径。 */
export const ALL_REGISTERED_RESOURCES: readonly string[] = Array.from(
  new Set([
    ...Object.values(BG_PLATES).map((plate) => plate.src),
    ...Object.values(ITEM_ICONS),
    ...Object.values(ANTIQUE_ICONS),
    ...Object.values(PRODUCT_PHOTOS),
    ...Object.values(TOOL_ICONS),
    ...Object.values(UI_ICONS),
    ...Object.values(LOADING_PATTERNS),
    ...Object.values(EXPLORE_MAP_DECKS).map((d) => d.src),
  ]),
).sort();

export type ResourceResolver = (reference: string) => string;

/** 按底图模式更新背景容器：mode === '3d' 时自动隐藏，透出底层 3D 场景。 */
export function applyBgPlate(
  layer: HTMLElement,
  img: HTMLImageElement,
  plate: BgPlate | null,
  resolveUrl: ResourceResolver,
): void {
  if (!plate || plate.mode === '3d') {
    layer.hidden = true;
    img.removeAttribute('src');
    return;
  }
  layer.hidden = false;
  const resolved = resolveUrl(plate.src);
  if (img.getAttribute('src') !== resolved) {
    img.setAttribute('src', resolved);
  }
  img.alt = plate.label;
}
