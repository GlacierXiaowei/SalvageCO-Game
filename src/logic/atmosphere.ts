import { ATMOSPHERE, CULLING, DARKNESS, HEADLAMP, TUNING } from '../data/config.ts';
import type { Screen } from './session.ts';

/** 相机插件每帧写进雾、主光、天空光、背景色和头灯的一组值。 */
export interface Air {
  fogNear: number; fogFar: number; color: [number, number, number];
  sun: number; sky: number;
  /** 头灯强度：大厅里关着，下水后常亮（GDD §12.1：照明不做电池）。 */
  lamp: number;
  /** 相机远裁剪面：潜水时贴着雾的尽头，远处的东西不画（性能硬约束 13）。 */
  far: number;
}
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** 越深越暗：0 为水面亮度，1 为最暗。按 0.02 取整，避免每帧都改写组件。 */
export function darkness(y: number): number {
  const k = (DARKNESS.brightAt - y) / (DARKNESS.brightAt - DARKNESS.darkAt);
  return Math.round(Math.max(0, Math.min(1, k)) * 50) / 50;
}

/** 大厅是室内；潜水和结算用水下的大气，按眼睛的深度变暗。 */
export function airAt(screen: Screen, y: number): Air {
  if (screen === 'base') {
    const a = ATMOSPHERE.hub;
    return { fogNear: a.fogNear, fogFar: a.fogFar, color: [...a.fogColor], sun: a.sun, sky: a.sky, lamp: 0, far: TUNING.cameraFar };
  }
  const a = ATMOSPHERE.dive, k = darkness(y), fogFar = mix(a.fogFar, DARKNESS.deepFogFar, k);
  return {
    fogNear: mix(a.fogNear, DARKNESS.deepFogNear, k), fogFar, far: fogFar + CULLING.farMargin,
    color: [0, 1, 2].map(i => mix(a.fogColor[i], DARKNESS.deepColor[i], k)) as [number, number, number],
    sun: a.sun * mix(1, DARKNESS.sunFloor, k), sky: a.sky * mix(1, DARKNESS.skyFloor, k),
    lamp: HEADLAMP.intensity,
  };
}

/** 模型正前方为 -Z 时，朝向 (yaw, pitch) 的旋转四元数 [x, y, z, w]：先绕 X 仰俯，再绕 Y 转向。 */
export function facingQuat(yaw: number, pitch: number): [number, number, number, number] {
  const sy = Math.sin(-yaw / 2), cy = Math.cos(-yaw / 2), sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
  return [cy * sp, sy * cp, -sy * sp, cy * cp];
}
/** 视线方向：和相机、准星判定用的是同一个约定。 */
export const forwardOf = (yaw: number, pitch: number): [number, number, number] =>
  [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
