
import { COLORS, FONT_SIZES, settleEasing } from './base.ts';

export const TREASURE_MOTION = {
  reelSpinMs: 920,
  reelStaggerMs: 180,
  reelSettleMs: 150,
  spinMs: 1430,
  reelCycles: 4,
  reelEasing: 'cubic-bezier(0.25, 0.08, 0.12, 1)',
  overlayEnterMs: 180,
  revealLeadMs: 140,
  revealMs: 140,
  revealEnterMs: 190,
  revealOffset: 12,
  glowPulseMs: 1400,
  overlayExitMs: 180,
  exitOffset: 14,
  exitEasing: 'cubic-bezier(0.36, 0, 0.78, 0.55)',
  easing: settleEasing,
} as const;

// Pencil mkLND, ENFcc, W9v9w coordinates on the 1920 × 1080 stage.
export const TREASURE_LAYOUT = {
  'title-left': 266, 'code-left': 430,
  'info-width': 120, 'info-height': 44, 'flat-cut': 8,
  'screen-x': 752, 'screen-y': 240, 'screen-width': 416, 'screen-height': 274,
  'crt-scan-start': 8, 'crt-scan-end': 10, 'crt-scan-pitch': 12,
  'crt-label-x': 20, 'crt-label-y': 14, 'crt-tracking': 2,
  'crt-rule-x': 18, 'crt-rule-y': 42, 'crt-rule-width': 380,
  'reel-row-x': 28, 'reel-row-y': 66, 'reel-width': 112, 'reel-height': 120, 'reel-gap': 12,
  'pixel-size': 8, 'pixel-art-size': 64,
  'crt-footer-x': 28, 'crt-footer-y': 208, 'crt-footer-width': 360, 'crt-footer-height': 42,
  'draw-left': 148, 'draw-right': 157, 'draw-top': 910, 'draw-width': 340, 'draw-height': 86,
  'draw-gap': 16, 'draw-pad-x': 20, 'draw-label-font': 26, 'draw-price-font': 32,
  'modal-width': 920, 'modal-height': 720, 'modal-header': 78,
  'modal-wedge-top': 224, 'modal-wedge-bottom': 196, 'modal-title-x': 28, 'modal-title-y': 16,
  'modal-subtitle-x': 244, 'modal-subtitle-y': 26, 'modal-close-x': 839, 'modal-close-y': 11,
  'modal-body-x': 40, 'modal-body-y': 116, 'modal-body-w': 840,
  'modal-tag-w': 124, 'modal-tag-h': 42, 'modal-tag-font': 18,
  'modal-row-gap': 12, 'modal-pity-h': 96, 'modal-copy-gap': 20, 'modal-copy-line': 32,
  'modal-confirm-x': 658, 'modal-confirm-y': 616,
  'modal-dot-x': 40, 'modal-dot-y': 632, 'modal-dot-size': 5,
  'modal-dot-step-x': 16, 'modal-dot-step-y': 14, 'modal-dot-stagger': 8,
  'reward-grid-left': 260, 'reward-grid-top': 247, 'reward-grid-width': 1400,
  'reward-column-width': 220, 'reward-row-height': 230, 'reward-column-gap': 60, 'reward-row-gap': 56,
  'reward-single-top': 425,
  'reward-art': 170, 'reward-icon': 108, 'reward-ticket-width': 56, 'reward-ticket-height': 42,
  'reward-skin-icon': 64, 'reward-yen-font': 64,
  'reward-caption-top': 188, 'reward-caption-height': 36, 'reward-converted-font': FONT_SIZES.body,
  'continue-left': 842, 'continue-top': 928, 'continue-width': 236, 'continue-height': 52, 'continue-font': 18,
} as const;

const colors = {
  'crt-body': '#4B6B24', 'crt-border': '#18280A', 'crt-ink': '#0F2A0E',
  'crt-window': '#7FA63E', 'crt-text': '#9EE046', 'crt-scan': '#18280A24',
  'rarity-blue': '#60A5FA', 'rarity-purple': '#C084FC', 'rarity-red': '#FF334B', 'chest-gold-light': '#FFF1A4',
  'purple-core': '#DFACFF', 'red-core': '#FF8FA3',
} as const;

const glows = {
  white: { color: COLORS.white, core: COLORS.white, outer: 152, inner: 96, outerBlur: 36, innerBlur: 16, outerAlpha: 0.5, innerAlpha: 0.7 },
  blue: { color: colors['rarity-blue'], core: colors['rarity-blue'], outer: 160, inner: 100, outerBlur: 36, innerBlur: 16, outerAlpha: 0.9, innerAlpha: 0.95 },
  purple: { color: colors['rarity-purple'], core: colors['purple-core'], outer: 170, inner: 108, outerBlur: 40, innerBlur: 18, outerAlpha: 0.95, innerAlpha: 1 },
  gold: { color: COLORS.hazardYellow, core: colors['chest-gold-light'], outer: 184, inner: 114, outerBlur: 44, innerBlur: 20, outerAlpha: 1, innerAlpha: 1 },
  red: { color: colors['rarity-red'], core: colors['red-core'], outer: 196, inner: 120, outerBlur: 48, innerBlur: 22, outerAlpha: 1, innerAlpha: 1 },
} as const;

export const TREASURE_PIXELS = {
  chest: [
    '00000000', '01111110', '10011001', '11111111',
    '10100101', '10000001', '01111110', '00000000',
  ],
  ticket: [
    '00000000', '01111110', '11000011', '01011010',
    '01011010', '11000011', '01111110', '00000000',
  ],
  gem: [
    '00000000', '00111100', '01011010', '11111111',
    '01011010', '00100100', '00011000', '00000000',
  ],
} as const;

const px = (val: number) => val + 'px';

export const TREASURE_CSS_VARIABLES = {
  ...Object.fromEntries(Object.entries(TREASURE_LAYOUT).map(([key, value]) => ['--fx-treasure-' + key, px(value)])),
  ...Object.fromEntries(Object.entries(colors).map(([key, value]) => ['--fx-color-treasure-' + key, value])),
  ...Object.fromEntries(Object.entries(glows).flatMap(([quality, glow]) => {
    const prefix = '--fx-treasure-' + quality + '-';
    return [
      [prefix + 'color', glow.color], [prefix + 'core', glow.core],
      [prefix + 'outer', px(glow.outer)], [prefix + 'inner', px(glow.inner)],
      [prefix + 'outer-blur', px(glow.outerBlur)], [prefix + 'inner-blur', px(glow.innerBlur)],
      [prefix + 'outer-alpha', String(glow.outerAlpha)], [prefix + 'inner-alpha', String(glow.innerAlpha)],
    ];
  })),
  '--fx-treasure-reel-time': TREASURE_MOTION.reelSpinMs + 'ms',
  '--fx-treasure-reel-stagger': TREASURE_MOTION.reelStaggerMs + 'ms',
  '--fx-treasure-reel-steps': String(TREASURE_MOTION.reelCycles * 3),
  '--fx-treasure-reel-easing': TREASURE_MOTION.reelEasing,
  '--fx-treasure-overlay-enter-time': TREASURE_MOTION.overlayEnterMs + 'ms',
  '--fx-treasure-reveal-time': TREASURE_MOTION.revealEnterMs + 'ms',
  '--fx-treasure-reveal-offset': px(TREASURE_MOTION.revealOffset),
  '--fx-treasure-glow-pulse-time': TREASURE_MOTION.glowPulseMs + 'ms',
  '--fx-treasure-exit-time': TREASURE_MOTION.overlayExitMs + 'ms',
  '--fx-treasure-exit-offset': px(TREASURE_MOTION.exitOffset),
  '--fx-treasure-exit-easing': TREASURE_MOTION.exitEasing,
  '--fx-treasure-easing': TREASURE_MOTION.easing,
};
