export const STAGE = {
  width: 1920,
  height: 1080,
} as const;

export const settleEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';

export const BASE_MOTION = {
  renderFrameCount: 10,
  renderFrameTimeoutMs: 4000,
  hoverTravel: 4,
  hoverIn: { duration: 120, easing: settleEasing },
  hoverOut: { duration: 135, easing: settleEasing },
  pressIn: { duration: 70, easing: 'ease-out' },
  routeLeave: { duration: 175, easing: 'cubic-bezier(0.36, 0, 0.78, 0.55)' },
  routeEnter: { duration: 240, easing: settleEasing },
  routeRailEnter: { duration: 260, easing: settleEasing },
  routeRailOffset: 1280,
  routeSideOffset: 540,
  routeHeaderOffset: -100,
  modalEnter: { duration: 220, easing: settleEasing },
  scrimEnter: { duration: 180, easing: 'ease-out' },
  modalRevealMs: 160,
  modalShadowMs: 270,
  modalFoldMs: 95,
  modalLeave: { duration: 165, easing: 'cubic-bezier(0.36, 0, 0.78, 0.55)' },
  hudValueHop: { duration: 240, offset: 4, easing: settleEasing },
  modalPin: { dx: 54, dy: -32, scale: 1.85, easing: 'cubic-bezier(0.44, 0.00, 0.74, 0.04)', samples: 48 },
  modalPinLeave: {
    dx: 112,
    dy: -120,
    visibleRatio: 0.25,
    scale: 1.85,
    easing: 'cubic-bezier(0.38, 0.05, 0.78, 0.45)',
    samples: 48,
  },
} as const;

export const COLORS = {
  // 浅色波普五色 + 辅助色
  ink: '#171B28',
  white: '#FFFFFF',
  hazardYellow: '#FFD348',
  accentCyan: '#28D8DE',
  accentMagenta: '#FF467B',
  primaryGold: '#FFD373',
  tickerBlack: '#000000',
  avatarNeutral: '#F4F4F4',
  capsuleDark: '#23293B',
  scrimDark: 'rgba(11, 22, 34, 0.55)', // #0B16228C
  textMuted: 'rgba(23, 27, 40, 0.72)', // #171B28B8
  halftoneDark: 'rgba(23, 27, 40, 0.12)',
  halftoneDialog: '#171B2816',
  halftoneWhite: '#FFFFFF1A',
  halftoneWhiteCard: '#FFFFFF1E', // #171B281E

  // 深色水下 HUD 与浮窗基底（SKILL.md & e9Ow3）
  darkPanel: '#1E2638',
  darkControl: '#253047',
  darkStroke: '#475569',
  darkCooldownStroke: '#94A3B8',
  darkHeader: '#0F131E',
  darkTrack: '#1E293B',
  darkTextMuted: '#CBD5E1',
  darkCanvasBg: '#0E1724',
} as const;

export type LoadingThemeId = 'orange' | 'blue' | 'gray' | 'pink';

export const LOADING_THEMES: Record<LoadingThemeId, {
  readonly name: string;
  readonly bg: string;
  readonly pattern: string;
}> = {
  orange: { name: '活力橘橙', bg: '#F26B2E', pattern: '#2B120624' },
  blue: { name: '沉稳深海蓝', bg: '#2071BD', pattern: '#09223B2E' },
  gray: { name: '工业灰白', bg: '#DEDEDE', pattern: '#171B281F' },
  pink: { name: '低饱和浅灰粉', bg: '#FAA0AD', pattern: '#6B1D2924' },
} as const;

export const STROKES = {
  panel: 6,
  card: 5,
  control: 4,
  controlSm: 3.5,
  detail: 3,
  shadowXs: 2,
  shadowS: 3,
  shadowM: 4,
  shadowL: 5,
} as const;

export const OFFSETS = {
  xs: 5,
  s: 6,
  closeDark: 7,
  m: 9,
  l: 12,
  modal: 14,
  strokeless: 7,
} as const;

export const SIZES = {
  xsH: 40,
  btnSH: 52,
  btnClose: 48,
  btnCloseDark: 40,
  plateLogo: 50,
  menuEntryPlate: 84,
  badgeLight: 64,
  btnPager: 52,
  btnModalH: 60,
  btnMH: 68,
  btnLH: 120,
  slotBag: 60,
  slotHud: 72,
  slotResultSuccess: 104,
  slotResultRescue: 128,
} as const;

export const CHAMFERS = {
  xs: 7,
  s: 10,
  m: 14,
  l: 20,
  strokeless: 12,
  // Asymmetric and screen-specific cuts from UI_design_cover.pen.
  titleTopRight: 28,
  titleBottomLeft: 22,
  settingsPanel: 28,
  confirmPanel: 24,
  fieldValue: 8,
  diverBadge: 18,
  contractTopRight: 24,
  contractBottomLeft: 18,
  equipmentTopRight: 18,
  menuPanel: 26,
  menuControl: 12,
  close: 6,
} as const;

export const FONT_SIZES = {
  titleXl: 34,
  titleLg: 30,
  section: 22,
  subEn: 20,
  body: 17,
  tabXs: 16,
  caption: 14,
} as const;

export const SPACING = {
  modalPad: 38,
  cardPad: 24,
  gapMd: 18,
  gapSm: 12,
} as const;

export const FONTS = {
  chinese: '"Noto Sans SC", "Microsoft YaHei UI", "PingFang SC", sans-serif',
  condensed: '"Barlow Condensed", "Bahnschrift", "DIN Alternate", "Segoe UI", sans-serif',
} as const;

export type UiTier = 'xs' | 's' | 'm' | 'l' | 'modal' | 'strokeless';

export const UI_TIERS = {
  xs: { offset: OFFSETS.xs, shadowStroke: STROKES.shadowXs, baseStroke: STROKES.controlSm, chamfer: CHAMFERS.xs, height: SIZES.xsH, fontSize: FONT_SIZES.tabXs },
  s: { offset: OFFSETS.s, shadowStroke: STROKES.shadowS, baseStroke: STROKES.control, chamfer: CHAMFERS.s, height: SIZES.btnSH, fontSize: FONT_SIZES.section },
  m: { offset: OFFSETS.m, shadowStroke: STROKES.shadowM, baseStroke: STROKES.card, chamfer: CHAMFERS.m, height: SIZES.btnMH, fontSize: 24 },
  l: { offset: OFFSETS.l, shadowStroke: STROKES.shadowL, baseStroke: STROKES.panel, chamfer: CHAMFERS.l, height: SIZES.btnLH, fontSize: 32 },
  modal: { offset: OFFSETS.modal, shadowStroke: STROKES.shadowL, baseStroke: STROKES.panel, chamfer: CHAMFERS.l, height: 376, fontSize: FONT_SIZES.titleXl },
  strokeless: { offset: OFFSETS.strokeless, shadowStroke: 0, baseStroke: STROKES.control, chamfer: CHAMFERS.strokeless, height: SIZES.btnModalH, fontSize: FONT_SIZES.subEn },
} as const;

/** 计算内层 45° 切角长度，使斜边描边等宽不发细。 */
export function innerChamfer(chamfer: number, stroke: number): number {
  return Math.max(2, Math.round(chamfer - stroke * (2 - Math.SQRT2)));
}

/** 生成 45° 右上 + 左下切角 SVG 路径（与 tokens.md 一致）。 */
export function chamferPolygonPath(w: number, h: number, topRight: number, bottomLeft = topRight): string {
  const limit = Math.floor(Math.min(w, h) / 2);
  const right = Math.min(topRight, limit), left = Math.min(bottomLeft, limit);
  return `M0 0 L${w - right} 0 L${w} ${right} L${w} ${h} L${left} ${h} L0 ${h - left} Z`;
}

/** 生成与 1920×1080 画布等比适配的缩放系数。 */
export function computeStageScale(viewportWidth: number, viewportHeight: number): number {
  if (viewportWidth <= 0 || viewportHeight <= 0) return 1;
  return Math.min(viewportWidth / STAGE.width, viewportHeight / STAGE.height);
}

// Pencil WEN8L, also used by the existing field-of-view placeholder.
export const SETTINGS_SLIDER = {
  width: 320, trackY: 17, trackH: 18, inset: 4,
  thumbY: 8, thumbW: 26, thumbH: 36, markW: 4, markH: 16,
  fieldOfViewFill: 176, fieldOfViewThumbX: 168,
  valueX: 340, valueY: 2, valueW: 88, valueH: 48,
} as const;

export const BASE_CSS_VARIABLES = {
  '--fx-sync-left': '708px',
  '--fx-sync-width': '152px',
  '--fx-sync-thumb-left': '80px',
  '--fx-sync-thumb-top': '8px',
  '--fx-sync-thumb-width': '62px',
  '--fx-sync-thumb-height': '36px',
  '--fx-sync-line': '32px',
  '--fx-sync-off': '-70px',
  '--fx-settings-slider-width': `${SETTINGS_SLIDER.width}px`,
  '--fx-stage-height': `${STAGE.height}px`,
  '--fx-hover-travel': `${BASE_MOTION.hoverTravel}px`,
  '--fx-modal-enter-time': `${BASE_MOTION.modalEnter.duration}ms`,
  '--fx-modal-reveal-time': `${BASE_MOTION.modalRevealMs}ms`,
  '--fx-modal-shadow-time': `${BASE_MOTION.modalShadowMs}ms`,
  '--fx-modal-fold-time': `${BASE_MOTION.modalFoldMs}ms`,
  '--fx-modal-settle-ease': BASE_MOTION.modalEnter.easing,
  '--fx-modal-pin-dx': `${BASE_MOTION.modalPin.dx}px`,
  '--fx-modal-pin-dy': `${BASE_MOTION.modalPin.dy}px`,
  '--fx-modal-pin-scale': String(BASE_MOTION.modalPin.scale),
  '--fx-modal-pin-ease': BASE_MOTION.modalPin.easing,
  '--fx-modal-pin-leave-dx': `${BASE_MOTION.modalPinLeave.dx}px`,
  '--fx-modal-pin-leave-dy': `${BASE_MOTION.modalPinLeave.dy}px`,
  '--fx-modal-pin-leave-scale': String(BASE_MOTION.modalPinLeave.scale),
  '--fx-modal-pin-leave-ease': BASE_MOTION.modalPinLeave.easing,
  '--fx-color-ink': COLORS.ink,
  '--fx-color-white': COLORS.white,
  '--fx-color-hazard-yellow': COLORS.hazardYellow,
  '--fx-color-accent-cyan': COLORS.accentCyan,
  '--fx-color-accent-magenta': COLORS.accentMagenta,
  '--fx-color-primary-gold': COLORS.primaryGold,
  '--fx-color-ticker-black': COLORS.tickerBlack,
  '--fx-color-avatar-neutral': COLORS.avatarNeutral,
  '--fx-color-capsule-dark': COLORS.capsuleDark,
  '--fx-color-scrim-dark': COLORS.scrimDark,
  '--fx-color-text-muted': COLORS.textMuted,
  '--fx-color-halftone-dark': COLORS.halftoneDark,
  '--fx-color-dark-panel': COLORS.darkPanel,
  '--fx-color-dark-control': COLORS.darkControl,
  '--fx-color-dark-stroke': COLORS.darkStroke,
  '--fx-color-dark-cooldown-stroke': COLORS.darkCooldownStroke,
  '--fx-color-dark-header': COLORS.darkHeader,
  '--fx-color-dark-track': COLORS.darkTrack,
  '--fx-color-dark-text-muted': COLORS.darkTextMuted,
  '--fx-color-loading-orange': LOADING_THEMES.orange.bg,
  '--fx-color-loading-blue': LOADING_THEMES.blue.bg,
  '--fx-color-loading-gray': LOADING_THEMES.gray.bg,
  '--fx-color-loading-pink': LOADING_THEMES.pink.bg,
  '--fx-stroke-panel': `${STROKES.panel}px`,
  '--fx-stroke-card': `${STROKES.card}px`,
  '--fx-stroke-control': `${STROKES.control}px`,
  '--fx-stroke-control-sm': `${STROKES.controlSm}px`,
  '--fx-stroke-detail': `${STROKES.detail}px`,
  '--fx-stroke-shadow-xs': `${STROKES.shadowXs}px`,
  '--fx-stroke-shadow-s': `${STROKES.shadowS}px`,
  '--fx-stroke-shadow-m': `${STROKES.shadowM}px`,
  '--fx-stroke-shadow-l': `${STROKES.shadowL}px`,
  '--fx-offset-xs': `${OFFSETS.xs}px`,
  '--fx-offset-s': `${OFFSETS.s}px`,
  '--fx-offset-close-dark': `${OFFSETS.closeDark}px`,
  '--fx-offset-m': `${OFFSETS.m}px`,
  '--fx-offset-l': `${OFFSETS.l}px`,
  '--fx-offset-modal': `${OFFSETS.modal}px`,
  '--fx-offset-strokeless': `${OFFSETS.strokeless}px`,
  '--fx-size-xs-h': `${SIZES.xsH}px`,
  '--fx-size-btn-s-h': `${SIZES.btnSH}px`,
  '--fx-size-btn-close': `${SIZES.btnClose}px`,
  '--fx-size-btn-pager': `${SIZES.btnPager}px`,
  '--fx-size-btn-modal-h': `${SIZES.btnModalH}px`,
  '--fx-size-btn-m-h': `${SIZES.btnMH}px`,
  '--fx-size-btn-l-h': `${SIZES.btnLH}px`,
  '--fx-chamfer-xs': `${CHAMFERS.xs}px`,
  '--fx-chamfer-s': `${CHAMFERS.s}px`,
  '--fx-chamfer-m': `${CHAMFERS.m}px`,
  '--fx-chamfer-l': `${CHAMFERS.l}px`,
  '--fx-chamfer-strokeless': `${CHAMFERS.strokeless}px`,
  '--fx-chamfer-close': `${CHAMFERS.close}px`,
  '--fx-chamfer-confirm-panel': `${CHAMFERS.confirmPanel}px`,
  '--fx-size-btn-close-dark': `${SIZES.btnCloseDark}px`,
  '--fx-size-badge-light': `${SIZES.badgeLight}px`,
  '--fx-size-slot-hud': `${SIZES.slotHud}px`,
  '--fx-size-plate-logo': `${SIZES.plateLogo}px`,
  '--fx-font-size-title-xl': `${FONT_SIZES.titleXl}px`,
  '--fx-font-size-title-lg': `${FONT_SIZES.titleLg}px`,
  '--fx-font-size-section': `${FONT_SIZES.section}px`,
  '--fx-font-size-sub-en': `${FONT_SIZES.subEn}px`,
  '--fx-font-size-body': `${FONT_SIZES.body}px`,
  '--fx-font-size-tab-xs': `${FONT_SIZES.tabXs}px`,
  '--fx-font-size-caption': `${FONT_SIZES.caption}px`,
  '--fx-space-modal-pad': `${SPACING.modalPad}px`,
  '--fx-space-card-pad': `${SPACING.cardPad}px`,
  '--fx-space-gap-md': `${SPACING.gapMd}px`,
  '--fx-space-gap-sm': `${SPACING.gapSm}px`,
  '--fx-font-ui-chinese': FONTS.chinese,
  '--fx-font-ui-condensed': FONTS.condensed,
} as const;
