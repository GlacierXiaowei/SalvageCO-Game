import { COLORS, LOADING_THEMES } from './base.ts';
import { CONTRACT_CSS_VARIABLES, CONTRACT_GRADE_COLORS } from './contracts.ts';

export const RESULT_QUALITY = {
  white: CONTRACT_CSS_VARIABLES['--fx-color-contract-slate'],
  blue: LOADING_THEMES.blue.bg,
  purple: CONTRACT_CSS_VARIABLES['--fx-color-contract-purple'],
  gold: CONTRACT_GRADE_COLORS.gold,
  red: COLORS.accentMagenta,
} as const;

export const RESULT_MOTION = { levelMs: 420, pageMs: 180 } as const;

export const RESULT_LAYOUT = {
  'stripe-w': 320, 'stripe-h': 18,
  'dot-left': 48, 'dot-top': 56, 'dot-right-x': 1720, 'dot-right-y': 960,
  'dot-step-x': 24, 'dot-step-y': 22, 'dot-size': 6,
  'title-y': 96, 'title-font': 72, 'subtitle-y': 186, 'subtitle-font': 26, 'tracking': 2.5,
  'rescue-font': 28, 'sales-y': 317, 'sales-font': 48,
  'items-y': 437, 'item-w': 172, 'item-h': 178, 'icon': 54, 'item-gap': 6, 'row-gap': 28, 'column-gap': 32,
  'rescue-label-y': 420, 'rescue-item-y': 486, 'rescue-icon': 64, 'rescue-gap': 10, 'rescue-name-font': 18,
  'continue-x': 806, 'continue-y': 896, 'continue-w': 296, 'continue-h': 72,
  'card-x': 440, 'card-y': 516, 'card-w': 1040, 'card-h': 164, 'card-cut': 18,
  'inset': 28, 'badge-y': 22, 'badge-w': 96, 'badge-h': 42, 'level-font': 24,
  'name-x': 138, 'name-y': 25, 'gain-x': 284, 'meter-y': 86, 'meter-h': 54, 'meter-w': 984,
  'number-w': 176, 'number-h': 38, 'number-right': 12, 'number-top': 8, 'number-font': 19,
} as const;

export const RESULT_CSS_VARIABLES = Object.fromEntries(
  Object.entries(RESULT_LAYOUT).map(([name, value]) => ['--fx-result-' + name, value + 'px']),
);

