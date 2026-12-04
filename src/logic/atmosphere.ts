import { ATMOSPHERE, CAMERA_OUTPUT, CULLING, DARKNESS, HEADLAMP, LIGHT_COLORS, NIGHT_VISION, RENDER, TUNING } from '../data/config.ts';
import { SHIP } from '../data/ship.ts';
import type { Screen } from './session.ts';

/** 相机插件每帧写进雾、主光、天空光、背景色和头灯的一组值。 */
export interface Air {
  fogNear: number; fogFar: number; color: [number, number, number];
  sun: number; sky: number;
  sunColor: [number, number, number]; skyColor: [number, number, number]; groundColor: [number, number, number];
  castShadow: boolean;
  /** 相机曝光倍率。 */
  exposure: number;
  /** 水下头灯的强度。 */
  lamp: number;
  /** 相机远裁剪面：潜水时贴着雾的尽头，远处的东西不画（性能硬约束 13）。 */
  far: number;
}
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** 从下水点到沉船甲板线性变暗，区间外保持端点亮度。 */
export function darkness(y: number): number {
  const entry = TUNING.spawn[1];
  return Math.max(0, Math.min(1, (entry - y) / (entry - SHIP.deck)));
}

/** 大厅是室内；潜水和结算用水下的大气，按眼睛的深度变暗。开启夜视仪时切为去雾全彩照明。 */
export function airAt(screen: Screen, y: number, nightVision = false): Air {
  const baseColors = {
    sunColor: [...LIGHT_COLORS.sun] as [number, number, number],
    skyColor: [...LIGHT_COLORS.sky] as [number, number, number],
    groundColor: [...LIGHT_COLORS.ground] as [number, number, number],
    castShadow: RENDER.sunShadow.castShadow,
  };
  if (screen === 'base') {
    const a = ATMOSPHERE.hub;
    return { fogNear: a.fogNear, fogFar: a.fogFar, color: [...a.fogColor], sun: a.sun, sky: a.sky, ...baseColors, exposure: CAMERA_OUTPUT.exposure, lamp: 0, far: TUNING.cameraFar };
  }
  if (nightVision) {
    return {
      fogNear: NIGHT_VISION.fogNear, fogFar: NIGHT_VISION.fogFar, far: NIGHT_VISION.fogFar + CULLING.farMargin,
      color: [...NIGHT_VISION.fogColor],
      sun: NIGHT_VISION.sun, sky: NIGHT_VISION.sky,
      sunColor: [...NIGHT_VISION.sunColor], skyColor: [...NIGHT_VISION.skyColor], groundColor: [...NIGHT_VISION.groundColor],
      castShadow: false, exposure: NIGHT_VISION.exposure, lamp: NIGHT_VISION.lamp,
    };
  }
  const a = ATMOSPHERE.dive, k = darkness(y), fogFar = mix(a.fogFar, DARKNESS.deepFogFar, k);
  return {
    fogNear: mix(a.fogNear, DARKNESS.deepFogNear, k), fogFar, far: fogFar + CULLING.farMargin,
    color: [0, 1, 2].map(i => mix(a.fogColor[i], DARKNESS.deepColor[i], k)) as [number, number, number],
    sun: a.sun * mix(1, DARKNESS.sunFloor, k), sky: a.sky * mix(1, DARKNESS.skyFloor, k),
    ...baseColors, exposure: CAMERA_OUTPUT.exposure, lamp: HEADLAMP.intensity,
  };
}

/** 模型正前方为 -Z 时，朝向 (yaw, pitch) 的旋转四元数 [x, y, z, w]：先绕 X 仰俯，再绕 Y 转向。 */
export function facingQuat(yaw: number, pitch: number): [number, number, number, number] {
  const sy = Math.sin(-yaw / 2), cy = Math.cos(-yaw / 2), sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
  return [cy * sp, sy * cp, -sy * sp, cy * cp];
}
/** 根据前方障碍物距离计算头灯平滑目标倍率，避免贴墙过曝。 */
export function headlampScale(distance: number): number {
  const t = Math.max(0, Math.min(1, (distance - HEADLAMP.nearDist) / (HEADLAMP.farDist - HEADLAMP.nearDist)));
  const smooth = t * t * (3 - 2 * t);
  return HEADLAMP.minScale + (1 - HEADLAMP.minScale) * smooth;
}

/** 非对称指数平滑插值：变暗快、回亮慢，防止扫过栏杆/门框时忽亮忽暗。 */
export function stepSmooth(current: number, target: number, dt: number, dimRate = HEADLAMP.dimRate, brightenRate = HEADLAMP.brightenRate): number {
  const rate = target < current ? dimRate : brightenRate;
  const alpha = 1 - Math.exp(-rate * Math.max(0, dt));
  return current + (target - current) * alpha;
}

/** 视线方向：和相机、准星判定用的是同一个约定。 */
export const forwardOf = (yaw: number, pitch: number): [number, number, number] =>
  [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
