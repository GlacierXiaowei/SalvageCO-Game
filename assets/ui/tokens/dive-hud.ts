// UI_design_cover.pen: e9Ow3 and the three underwater HUD artboards.
import type { Quality } from '../../../src/data/config.ts';
import { COLORS, SIZES, STROKES } from './base.ts';

const pixels = {
  timerX: 840, timerY: 20, timerWidth: 240, timerHeight: 64,
  timerClockX: 10, timerClockY: 10, timerClockWidth: 144, timerClockHeight: 46, timerClockFont: 38,
  bubblesX: 176, bubblesY: 14, bubblesWidth: 46, bubblesHeight: 42,
  cashX: 860, cashY: 94, cashWidth: 200, cashHeight: 48,
  cashSignX: 20, cashSignY: 5, cashSignFont: 30, cashAmountX: 52, cashAmountY: 4, cashAmountWidth: 128, cashAmountFont: 31,
  healthX: 740, healthY: 929, healthWidth: 440, healthHeight: 30,
  meterInset: 5, badgeX: 364, badgeY: 7, badgeWidth: 66, badgeHeight: 16, badgeFont: 13, badgeCut: 4,
  mapX: 94, mapY: 52, mapSize: 248, mapPadding: 14, mapPlayerSize: 16, mapChestSize: 12,
  mapLegendX: 170, mapLegendY: 210, mapLegendWidth: 70, mapLegendHeight: 32, mapLegendKey: 24, mapLegendGap: 6,
  coachY: 154,
  staminaX: 324, staminaY: 472, staminaWidth: 28, staminaHeight: 136,
  slotY: 972, slotSize: SIZES.slotHud, slotGap: 14, toolX: 795, potentialX: 94, lightX: 1668, bagX: 1754,
  slotIcon: 36, wingIcon: 42, potentialIcon: 32, lightIconWidth: 40, lightIconHeight: 32, bagIconWidth: 40, bagIconHeight: 45,
  slotKeyTop: 4, slotKeyRight: 10, slotKeyFont: 13,
  slotBarX: 7, slotBarY: 60, slotBarHeight: 6, slotBarWidth: 58,
  countY: 38, countHeight: 19, countPadding: 5, countRadius: 3, countFont: 14,
  wingKeyWidth: 32, wingKeyHeight: 24, wingKeyGap: 4, wingKeyFont: 16,
  warningX: 620, warningY: 930, warningWidth: 108, warningHeight: 28, warningFont: 15, warningGap: 5,
  statusX: 780, statusY: 893, statusWidth: 360, statusGap: 10, overweightWidth: 60, ammoWidth: 78,
  reticleX: 930, reticleY: 538, reticleWidth: 60, reticleHeight: 4, reticleLeg: 22,
  chargeY: 554, chargeHeight: 6, actionX: 650, actionY: 524, actionHeight: 32, actionKey: 30, actionGap: 8, actionFont: 20,
  openingLabelY: 742, openingMeterY: 772, toolLabelY: 816, toolMeterY: 845,
  meterHeight: 28, meterLabelHeight: 26, meterLabelFont: 18,
  pickupX: 1328, pickupY: 340, pickupWidth: 344, pickupTop: 14, pickupBottom: 16, pickupPadding: 12,
  rowWidth: 320, rowHeight: 64, rowGap: 10, rowIconX: 10, rowIconY: 10, rowIconSize: 44,
  rowCopyX: 64, rowNameY: 10, rowMetaY: 36, rowNameFont: 16, rowMetaFont: 15,
  rowKeyX: 284, rowKeyY: 18, rowKeySize: 26, replacementX: 204, replacementWidth: 72, replacementFont: 12,
  takeAllWidth: 144, takeAllHeight: 40, takeAllGap: 18, takeAllRight: 4, takeAllKeyWidth: 30, takeAllFont: 16,
  exitSize: 52, exitInsetX: 70, exitInsetY: 55,
  healthCut: 7, fillTip: 8, fillHeel: 6,
  escWidth: 480, escHeight: 382, escHeaderHeight: 76, escHeaderLeft: 28, escHeaderRight: 20,
  escBodyTop: 32, escBodyX: 60, escBtnWidth: 360, escBtnGap: 26, escBtnFont: 24,
} as const;

export const DIVE_HUD = {
  ...pixels, toolSlots: 4, pickupRows: 4, staminaEpsilon: .001, lowDurability: .5,
  timerCut: 10, timerWedgeTop: 70, timerWedgeBottom: 88, cashCut: 9, slotCut: 9,
  mapCut: 12, rowCut: 7, pickupCut: 12, warningCut: 6, replacementCut: 5,
  plateStroke: STROKES.detail, rowStroke: 2, staminaStroke: STROKES.panel, staminaTrack: 10, staminaFill: STROKES.card,
  staminaPath: 'M22 6c-16 32-16 92 0 124',
  staminaFillPath: 'M22 130c-16-32-16-92 0-124',
  exitPath: 'M26 3l23 42-23-9-23 9z', exitStroke: STROKES.detail,
  oxygenPulse: '1s', openingPush: '100ms',
} as const;

export const DIVE_COLORS = {
  map: '#0B141EE6', mapRoom: '#7C644D', mapAisle: '#4B5E73', staminaTrack: '#CBD5E166',
  badge: '#171B28C2', badgeLowText: '#FF85A6', count: '#171B28E6', reticle: '#FFFFFFCC',
  slotTrack: '#334155', readySlotTrack: '#171B2844',
  pickupRow: '#1D2436', pickupStroke: '#2E3A54', pickupIcon: '#0F172A', replacementText: '#E2E8F0',
} as const;

export const DIVE_PICKUP_QUALITY = {
  white: COLORS.white, blue: '#60A5FA', purple: '#C084FC', gold: COLORS.hazardYellow, red: COLORS.accentMagenta,
} as const satisfies Record<Quality, string>;

const cssName = (key: string) => key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
export const DIVE_HUD_CSS_VARIABLES = Object.fromEntries([
  ...Object.entries(pixels).map(([key, value]) => ['--fx-dive-' + cssName(key), value + 'px']),
  ...Object.entries(DIVE_COLORS).map(([key, color]) => ['--fx-dive-color-' + cssName(key), color]),
  ['--fx-dive-oxygen-pulse', DIVE_HUD.oxygenPulse],
  ['--fx-dive-opening-push', DIVE_HUD.openingPush],
  ['--fx-dive-row-stroke', DIVE_HUD.rowStroke + 'px'],
]);
