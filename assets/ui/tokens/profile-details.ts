import { settleEasing } from './base.ts';

export const PROFILE_DETAILS_MOTION = {
  detailsTabEnter: {
    duration: 165,
    offsetY: 8,
    staggerStepMs: 28,
    easing: settleEasing,
  },
  detailsSeasonEnter: {
    duration: 150,
    offsetY: 6,
    easing: settleEasing,
  },
  detailsSeasonLeave: {
    duration: 115,
    offsetY: -6,
    easing: 'ease-out',
  },
  detailsExpandArrowMs: 170,
  detailsExpandReveal: {
    duration: 165,
    offsetY: 8,
    easing: settleEasing,
  },
} as const;

// Pencil career data: nlMQx, Z2dJJ, EnntN.
export const PROFILE_DETAILS_LAYOUT = {
  'header-wedge-top': 216, 'header-wedge-bottom': 180, 'subtitle-x': 236, 'header-right': 42,
  'inset': 38, 'tabs-top': 100, 'tab-overview-w': 112, 'tab-history-w': 132,
  'tab-season-w': 108, 'tabs-gap': 16, 'season-right': 6,
  'overview-top': 166, 'column-h': 614, 'column-gap': 30, 'column-inset': 26, 'column-title-y': 20,
  'metrics-y': 68, 'wide-h': 96, 'small-h': 88, 'money-gap': 14, 'pair-gap': 16,
  'wide-label-y': 14, 'wide-value-y': 42, 'small-label-y': 12, 'small-value-y': 40, 'small-inset': 12,
  'economy-list-y': 402, 'economy-row-h': 50, 'economy-row-gap': 10,
  'containers-label-y': 62, 'containers-y': 92, 'container-h': 36, 'container-gap': 8,
  'quality-label-y': 278, 'qualities-y': 310, 'quality-h': 32, 'quality-gap': 6,
  'best-y': 516, 'best-h': 64, 'best-label-y': 9, 'best-name-y': 30,
  'escape-h': 144, 'rate-value-y': 44, 'rate-note-y': 94, 'duration-value-y': 54,
  'exploration-label-y': 244, 'exploration-y': 282, 'exploration-row-h': 54, 'exploration-gap': 12,
  'row-inset': 14, 'container-inset': 10, 'metric-stroke': 2,
  'heading-font': 22, 'label-font': 15, 'small-label-font': 14, 'note-font': 13, 'item-font': 17,
  'wide-number-font': 34, 'small-number-font': 26, 'duration-font': 36,
  'row-number-font': 18, 'quality-number-font': 16,
  'history-y': 170, 'history-h': 608, 'history-card-w': 1244, 'history-row-h': 84, 'history-gap': 16,
  'history-row-inset': 24, 'history-scroll-inset': 3, 'history-scroll-bottom': 8, 'history-scroll-gap': 17,
  'scroll-track-w': 18, 'scroll-track-h': 590, 'scroll-thumb-inset': 4, 'scroll-thumb-min': 36,
  'stamp-size': 52, 'stamp-left': 19, 'stamp-top': 15, 'stamp-font': 32, 'stamp-long-font': 25,
  'history-location-x': 98, 'history-location-y': 14, 'history-location-font': 19, 'history-time-y': 46,
  'history-net-x': 640, 'history-net-y': 28,
  'status-right': 102, 'status-y': 23, 'status-w': 104, 'status-h': 38,
  'expand-right': 28, 'expand-y': 13,
  'expanded-pad-top': 8, 'expanded-pad-bottom': 19, 'expanded-column-gap': 36,
  'tiles-top': 10, 'tile-heading-h': 23, 'tile-size': 68, 'tile-gap': 14, 'tile-caption-gap': 5, 'tile-caption-h': 19,
  'monster-icon': 38, 'item-icon': 34,
} as const;

export const PROFILE_DETAILS_COLORS = {
  'card': '#F8FAFC',
  'row': '#F1F5F9',
  'merit-card': '#F0FDF4',
  'merit-label': '#15803D',
  'positive': '#16A34A',
  'rescue-row': '#FFF1F2',
} as const;

export const PROFILE_DETAILS_QUALITY = {
  white: { label: '普通', piece: '白件', fill: '#E2E8F0', ink: '#171B28', border: '#171B28' },
  blue: { label: '精良', piece: '蓝件', fill: '#DBEAFE', ink: '#1D4ED8', border: '#2563EB' },
  purple: { label: '稀有', piece: '紫件', fill: '#EDE9FE', ink: '#6D28D9', border: '#7C3AED' },
  gold: { label: '贵重', piece: '金件', fill: '#FEF3C7', ink: '#B45309', border: '#B45309' },
  red: { label: '极品', piece: '红件', fill: '#FFE4E6', ink: '#BE123C', border: '#BE123C' },
} as const;

export const PROFILE_DETAILS_CSS_VARIABLES = {
  ...Object.fromEntries(Object.entries(PROFILE_DETAILS_LAYOUT).map(([key, value]) => ['--fx-details-' + key, value + 'px'])),
  ...Object.fromEntries(Object.entries(PROFILE_DETAILS_COLORS).map(([key, value]) => ['--fx-details-color-' + key, value])),
  '--fx-details-tab-enter-time': `${PROFILE_DETAILS_MOTION.detailsTabEnter.duration}ms`,
  '--fx-details-tab-enter-offset': `${PROFILE_DETAILS_MOTION.detailsTabEnter.offsetY}px`,
  '--fx-details-tab-stagger-step': `${PROFILE_DETAILS_MOTION.detailsTabEnter.staggerStepMs}ms`,
  '--fx-details-season-enter-time': `${PROFILE_DETAILS_MOTION.detailsSeasonEnter.duration}ms`,
  '--fx-details-season-leave-time': `${PROFILE_DETAILS_MOTION.detailsSeasonLeave.duration}ms`,
  '--fx-details-expand-arrow-time': `${PROFILE_DETAILS_MOTION.detailsExpandArrowMs}ms`,
  '--fx-details-expand-reveal-time': `${PROFILE_DETAILS_MOTION.detailsExpandReveal.duration}ms`,
  '--fx-details-expand-reveal-offset': `${PROFILE_DETAILS_MOTION.detailsExpandReveal.offsetY}px`,
};
