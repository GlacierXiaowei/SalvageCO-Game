// 单点 Design Token 定义：1:1 对齐 docs/art/design/tokens.md、design.md 与 Pencil UI_design_cover.pen 变量表。
// 所有 CSS 变量均以 --fx- 为前缀以通过 ForgeaX UI 导入器作用域校验。

export const STAGE = {
  width: 1920,
  height: 1080,
} as const;

const settleEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';

export const MOTION = {
  hoverTravel: 4,
  hoverIn: { duration: 120, easing: settleEasing },
  hoverOut: { duration: 135, easing: settleEasing },
  pressIn: { duration: 70, easing: 'ease-out' },
  startEnterSweep: {
    duration: 240,
    travel: 42,
    easing: settleEasing,
    wrap: { exit: 0.45, hide: 0.46, jump: 0.50, show: 0.51 },
  },
  loadingFadeIn: { duration: 400, easing: 'ease-out' },
  loadingFadeOut: { duration: 300, easing: 'ease-in-out' },
  loadingMinMs: 320,
  loadingPatternMs: 5000,
  modalEnter: { duration: 220, easing: settleEasing },
  scrimEnter: { duration: 180, easing: 'ease-out' },
  modalRevealMs: 160,
  modalShadowMs: 270,
  modalFoldMs: 95,
  modalLeave: { duration: 165, easing: 'cubic-bezier(0.36, 0, 0.78, 0.55)' },
  modalPin: { dx: 54, dy: -32, scale: 1.85, easing: 'cubic-bezier(0.44, 0.00, 0.74, 0.04)', samples: 48 },
  modalPinLeave: {
    dx: 112,
    dy: -120,
    visibleRatio: 0.25,
    scale: 1.85,
    easing: 'cubic-bezier(0.38, 0.05, 0.78, 0.45)',
    samples: 48,
  },
  hubTickerSpeedPx: 72,
  hubTickerNewsMs: 58000,
  hubTickerTipsMs: 44000,
} as const;

export const LOADING_LAYOUT = {
  layer: 60,
  left: 64,
  labelTop: 858,
  labelMinWidth: 320,
  width: 1784,
  labelHeight: 54,
  labelPadLeft: 42,
  labelPadRight: 34,
  labelFont: 28,
  labelLine: 34,
  labelTracking: 1.5,
  meterTop: 932,
  meterHeight: 78,
  meterInset: 12,
  meterFillWidth: 1600,
  meterFillHeight: 54,
  meterFillCutRight: 22,
  meterFillCutLeft: 11,
  meterBadgeLeft: 156,
  meterBadgeWidth: 138,
  meterTextTop: 18,
  meterTextRight: 121,
  meterFont: 34,
  meterLine: 41,
  meterTracking: 1,
  labelCut: 12,
  meterCut: 16,
  meterBadgeCut: 10,
  labelMark: 'M2 2 H32 L22 52 H12 L2 42 Z',
  patternCell: 113,
  patternIcons: [
    { key: 'helm', left: -28, top: -28, width: 56, height: 56 },
    { key: 'chest', left: -24.9167, top: -20.9167, width: 49.8333, height: 43.1667 },
    { key: 'oxygen', left: -12.9167, top: -27.5833, width: 25.8333, height: 52.5 },
    { key: 'wreck', left: -26.6667, top: -23.5833, width: 53.3333, height: 49.8333 },
  ],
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

export const UI_CSS_VARIABLES: Readonly<Record<string, string>> = {
  '--fx-stage-height': `${STAGE.height}px`,
  '--fx-start-enter-sweep-time': `${MOTION.startEnterSweep.duration}ms`,
  '--fx-start-enter-sweep-travel': `${MOTION.startEnterSweep.travel}px`,
  '--fx-loading-layer': String(LOADING_LAYOUT.layer),
  '--fx-loading-fade-in-time': `${MOTION.loadingFadeIn.duration}ms`,
  '--fx-loading-fade-out-time': `${MOTION.loadingFadeOut.duration}ms`,
  '--fx-loading-min-time': `${MOTION.loadingMinMs}ms`,
  '--fx-loading-pattern-time': `${MOTION.loadingPatternMs}ms`,
  '--fx-loading-pattern-travel': `${LOADING_LAYOUT.patternCell * 2}px`,
  '--fx-loading-left': `${LOADING_LAYOUT.left}px`,
  '--fx-loading-label-top': `${LOADING_LAYOUT.labelTop}px`,
  '--fx-loading-label-min-width': `${LOADING_LAYOUT.labelMinWidth}px`,
  '--fx-loading-width': `${LOADING_LAYOUT.width}px`,
  '--fx-loading-label-height': `${LOADING_LAYOUT.labelHeight}px`,
  '--fx-loading-label-pad-left': `${LOADING_LAYOUT.labelPadLeft}px`,
  '--fx-loading-label-pad-right': `${LOADING_LAYOUT.labelPadRight}px`,
  '--fx-loading-label-font': `${LOADING_LAYOUT.labelFont}px`,
  '--fx-loading-label-line': `${LOADING_LAYOUT.labelLine}px`,
  '--fx-loading-label-tracking': `${LOADING_LAYOUT.labelTracking}px`,
  '--fx-loading-meter-top': `${LOADING_LAYOUT.meterTop}px`,
  '--fx-loading-meter-height': `${LOADING_LAYOUT.meterHeight}px`,
  '--fx-loading-meter-inset': `${LOADING_LAYOUT.meterInset}px`,
  '--fx-loading-meter-fill-width': `${LOADING_LAYOUT.meterFillWidth}px`,
  '--fx-loading-meter-fill-height': `${LOADING_LAYOUT.meterFillHeight}px`,
  '--fx-loading-meter-fill-cut-right': `${LOADING_LAYOUT.meterFillCutRight}px`,
  '--fx-loading-meter-fill-cut-left': `${LOADING_LAYOUT.meterFillCutLeft}px`,
  '--fx-loading-meter-badge-left': `${LOADING_LAYOUT.meterBadgeLeft}px`,
  '--fx-loading-meter-badge-width': `${LOADING_LAYOUT.meterBadgeWidth}px`,
  '--fx-loading-meter-text-top': `${LOADING_LAYOUT.meterTextTop}px`,
  '--fx-loading-meter-text-right': `${LOADING_LAYOUT.meterTextRight}px`,
  '--fx-loading-meter-font': `${LOADING_LAYOUT.meterFont}px`,
  '--fx-loading-meter-line': `${LOADING_LAYOUT.meterLine}px`,
  '--fx-loading-meter-tracking': `${LOADING_LAYOUT.meterTracking}px`,
  '--fx-hover-travel': `${MOTION.hoverTravel}px`,
  '--fx-modal-enter-time': `${MOTION.modalEnter.duration}ms`,
  '--fx-modal-reveal-time': `${MOTION.modalRevealMs}ms`,
  '--fx-modal-shadow-time': `${MOTION.modalShadowMs}ms`,
  '--fx-modal-fold-time': `${MOTION.modalFoldMs}ms`,
  '--fx-modal-settle-ease': MOTION.modalEnter.easing,
  '--fx-modal-pin-dx': `${MOTION.modalPin.dx}px`,
  '--fx-modal-pin-dy': `${MOTION.modalPin.dy}px`,
  '--fx-modal-pin-scale': String(MOTION.modalPin.scale),
  '--fx-modal-pin-ease': MOTION.modalPin.easing,
  '--fx-modal-pin-leave-dx': `${MOTION.modalPinLeave.dx}px`,
  '--fx-modal-pin-leave-dy': `${MOTION.modalPinLeave.dy}px`,
  '--fx-modal-pin-leave-scale': String(MOTION.modalPinLeave.scale),
  '--fx-modal-pin-leave-ease': MOTION.modalPinLeave.easing,
  '--fx-hub-ticker-news-time': `${MOTION.hubTickerNewsMs}ms`,
  '--fx-hub-ticker-tips-time': `${MOTION.hubTickerTipsMs}ms`,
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
};

/** 注入单点 CSS 变量到 UI host（确保 TS Token 与 CSS 运行时严格同源）。 */
export function applyDesignTokens(target: HTMLElement): void {
  for (const [key, value] of Object.entries(UI_CSS_VARIABLES)) {
    target.style.setProperty(key, value);
  }
}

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
