// UI_design_cover.pen: e9Ow3 and the three underwater HUD artboards.
import type { Quality } from '../../../src/data/config.ts';
import { CHAMFERS, COLORS, SIZES, STROKES } from './base.ts';

const pixels = {
  timerX: 840, timerY: 24, timerWidth: 240, timerHeight: 64,
  timerClockX: 10, timerClockY: 10, timerClockWidth: 144, timerClockHeight: 46, timerClockFont: 38,
  bubblesX: 176, bubblesY: 14, bubblesWidth: 46, bubblesHeight: 42,
  cashX: 860, cashY: 98, cashWidth: 200, cashHeight: 48,
  cashSignX: 20, cashSignY: 5, cashSignFont: 30, cashAmountX: 52, cashAmountY: 4, cashAmountWidth: 128, cashAmountFont: 31,
  healthX: 740, healthY: 913, healthWidth: 440, healthHeight: 30,
  meterInset: 5, badgeX: 364, badgeY: 7, badgeWidth: 66, badgeHeight: 16, badgeFont: 13, badgeCut: 4,
  mapX: 24, mapY: 24, mapSize: 248, mapPadding: 14, mapPlayerSize: 16, mapChestSize: 12,
  mapLegendX: 170, mapLegendY: 210, mapLegendWidth: 70, mapLegendHeight: 32, mapLegendKey: 24, mapLegendGap: 6,
  staminaX: 412, staminaY: 472, staminaWidth: 28, staminaHeight: 136,
  slotY: 956, slotSize: SIZES.slotHud, slotGap: 14, toolX: 795, potentialX: 24, lightX: 1738, bagX: 1824,
  slotIcon: 36, wingIcon: 42, potentialIcon: 32, lightIconWidth: 40, lightIconHeight: 32, bagIconWidth: 40, bagIconHeight: 45,
  slotKeyTop: 4, slotKeyRight: 10, slotKeyFont: 13,
  slotBarX: 7, slotBarY: 60, slotBarHeight: 6, slotBarWidth: 58,
  countY: 38, countHeight: 19, countPadding: 5, countRadius: 3, countFont: 14,
  wingKeyWidth: 32, wingKeyHeight: 24, wingKeyGap: 4, wingKeyFont: 16,
  warningX: 620, warningY: 914, warningWidth: 108, warningHeight: 28, warningFont: 15, warningGap: 5,
  statusX: 780, statusY: 876, statusWidth: 360, statusGap: 10, overweightWidth: 60, ammoWidth: 78,
  reticleX: 942, reticleY: 538, reticleWidth: 36, reticleHeight: 4, reticleLeg: 14,
  promptY: 594, promptWidth: 200, promptHeight: 48, promptPadX: 24, promptFont: 20,
  chargeX: 939, chargeY: 554, chargeWidth: 42, chargeHeight: 6, actionX: 666, actionY: 524, actionHeight: 32, actionKey: 30, actionGap: 8, actionFont: 20,
  openingLabelY: 726, openingMeterY: 756, toolLabelY: 800, toolMeterY: 829,
  meterHeight: 28, meterLabelHeight: 26, meterLabelFont: 18,
  pickupX: 1272, pickupY: 353, pickupWidth: 344, pickupTop: 14, pickupBottom: 16, pickupPadding: 12,
  rowWidth: 320, rowHeight: 64, rowGap: 10, rowIconX: 10, rowIconY: 10, rowIconSize: 44,
  rowCopyX: 64, rowNameY: 10, rowMetaY: 36, rowNameFont: 16, rowMetaFont: 15,
  rowKeyX: 284, rowKeyY: 18, rowKeySize: 26, replacementX: 204, replacementWidth: 72, replacementFont: 12,
  takeAllWidth: 144, takeAllHeight: 40, takeAllGap: 18, takeAllRight: 4, takeAllKeyWidth: 30, takeAllFont: 16,
  exitSize: 52, exitInsetX: 50, exitInsetY: 50,
  healthCut: 7, fillTip: 8, fillHeel: 6,
  escWidth: 480, escHeight: 382, escHeaderHeight: 76, escHeaderLeft: 28, escHeaderRight: 20,
  escBodyTop: 32, escBodyX: 60, escBtnWidth: 360, escBtnGap: 26, escBtnFont: 24,
  invX: 1492, invY: 164, invWidth: 376, invHeight: 740, invChamfer: 16,
  invHeaderHeight: 66, invTitleLeft: 22, invCloseRight: 16, invTitleFont: 26,
  invBodyX: 20, invBodyTop: 16, invBodyGap: 16,
  invSectionWidth: 336, invLootHeight: 198, invToolsHeight: 224, invSafeHeight: 120,
  invSectionTitleX: 16, invSectionTitleY: 10, invSectionTitleFont: 18,
  invGridX: 24, invLootGridY: 44, invSlotGapX: 14, invSlotGapY: 12, invSlotSize: SIZES.slotBag,
  invReserveY: 42, invPermanentLabelY: 116, invPermanentY: 140, invPermanentLabelFont: 13,
  invSlotIcon: 30, invSlotBarX: 5, invSlotBarBottom: 4, invSlotBarHeight: 5, invSlotCountBottom: 11,
  invSlotKeyTop: 3, invSlotKeyRight: 5, invSlotKeyFont: 12,
  invSafeSlotX: 24, invSafeSlotY: 44, invSafeHintX: 98, invSafeHintWidth: 126, invSafeHintFont: 13,
  invSafeBtnX: 236, invSafeBtnY: 54, invSafeBtnWidth: 80, invSafeBtnHeight: 40, invSafeBtnCut: 7,
  detailWidth: 496, detailHeight: 336, detailToolHeight: 236, detailCompactHeight: 152, detailChamfer: CHAMFERS.m,
  detailCloseRight: 20, detailCloseTop: 16,
  detailIconBoxX: 32, detailIconBoxY: 30, detailIconBoxSize: 84, detailIconSize: 48,
  detailCopyX: 134, detailTitleY: 36, detailTitleFont: 28, detailMetaY: 78, detailMetaFont: 24,
  detailDescY: 144, detailDescWidth: 432, detailDescFont: 19,
  detailActionsY: 252, detailDropWidth: 154, detailSaveWidth: 160, detailBtnHeight: 48, detailBtnCut: 8, detailBtnGap: 18,
} as const;

export const DIVE_HUD = {
  ...pixels, toolSlots: 4, pickupRows: 4, staminaEpsilon: .001, lowDurability: .5,
  timerCut: 10, timerWedgeTop: 70, timerWedgeBottom: 88, cashCut: 9, slotCut: 9,
  mapCut: 12, rowCut: 7, pickupCut: 12, warningCut: 6, replacementCut: 5, promptCut: 9, promptStroke: STROKES.card,
  plateStroke: STROKES.detail, rowStroke: 2, staminaStroke: STROKES.panel, staminaTrack: 10, staminaFill: STROKES.card,
  staminaPath: 'M22 6c-16 32-16 92 0 124',
  staminaFillPath: 'M22 130c-16-32-16-92 0-124',
  exitPath: 'M26 3l23 42-23-9-23 9z', exitStroke: STROKES.detail,
  oxygenPulse: '1s', openingPush: '100ms',
  invHeaderWedgeTop: 128, invHeaderWedgeBottom: 108, invSectionStroke: 2.5,
  invSafeDepositPath: 'M6 10l6-6 6 6-6 10z m0 0h12',
} as const;

export const DIVE_COLORS = {
  map: '#0B141EE6', mapRoom: '#7C644D', mapAisle: '#4B5E73', staminaTrack: '#CBD5E166',
  badge: '#171B28C2', badgeLowText: '#FF85A6', count: '#171B28E6', reticle: '#FFFFFF',
  slotTrack: '#334155', readySlotTrack: '#171B2844',
  pickupRow: '#1D2436', pickupStroke: '#2E3A54', pickupIcon: '#0F172A', replacementText: '#E2E8F0',
  invSectionBg: '#111624', invSectionBorder: '#2E3A54', invSlotEmptyBg: '#0B101B', invSlotEmptyBorder: '#334155',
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
  ['--fx-dive-inv-section-stroke', DIVE_HUD.invSectionStroke + 'px'],
]);
