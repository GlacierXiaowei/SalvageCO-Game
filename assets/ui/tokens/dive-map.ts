// UI_design_cover.pen: WIxyv 水下界面｜M 探索地图（全屏叠层，保留水下 HUD 在底层）。
import { COLORS } from './base.ts';

export const DIVE_MAP = {
  titleX: 56, titleY: 36, titleFont: 34,
  closeRight: 41, closeTop: 32, closeSize: 55,
  viewX: 340, viewY: 100, viewWidth: 1230, viewHeight: 880,
  sideCenter: 1690,
  tabY: 112, tabWidth: 100, tabHeight: 54, tabGap: 14, tabFont: 24,
  zoomY: 470, zoomButton: 36, zoomTrack: 172, zoomThumb: 24, zoomThickness: 8, zoomFont: 28,
  actionY: 760, actionWidth: 140, actionHeight: 48, actionGap: 16, actionFont: 18,
  legendX: 168, legendBottom: 100, legendGap: 14, legendLabelGap: 10, legendFont: 16, legendIcon: 18,
  playerSize: 28, chestSize: 22, monsterSize: 20, layer: 45,
  roomPad: 6,
} as const;

/** 缩放与迷雾参数（倍率相对「整层适配视口」的基准）。 */
export const DIVE_MAP_VIEW = {
  zoomMax: 5, zoomStep: 1.25, wheelStep: 1.12, fogOpacity: 0.1,
  /** 玩家聚焦时的默认放大倍率。 */
  focusZoom: 2,
} as const;

export const DIVE_MAP_COLORS = {
  viewFill: '#0F1826',
  scrim: COLORS.scrimDark,
} as const;

export const DIVE_MAP_CSS_VARIABLES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(DIVE_MAP)
    .map(([key, value]) => ['--fx-dive-map-screen-' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), value + 'px'])),
  '--fx-dive-map-screen-fog-opacity': String(DIVE_MAP_VIEW.fogOpacity),
  '--fx-dive-map-screen-view-fill': DIVE_MAP_COLORS.viewFill,
  '--fx-dive-map-screen-layer': String(DIVE_MAP.layer),
};
