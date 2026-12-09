import { ATMOSPHERE, CAMERA_OUTPUT, CULLING, HEADLAMP, LIGHT_COLORS, NIGHT_VISION, RENDER, TUNING } from '../data/config.ts';
import { SHIP_SHELLS } from '../data/room-modules.ts';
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

/** 判定世界坐标是否位于五层货轮封闭舱室包络内（结合 SHIP_SHELLS，不含露天 L0 主甲板与外走廊）。 */
export function isInsideShip(pos: readonly [number, number, number]): boolean {
  const [x, y, z] = pos;
  const az = Math.abs(z);
  const { B2, B1, L0, 'L+1': L1, 'L+2': L2 } = SHIP_SHELLS;
  if (y >= B2.floor && y < B1.floor) return x >= B2.minX && x <= B2.maxX && az <= B2.halfZ;
  if (y >= B1.floor && y < L0.floor) return x >= B1.minX && x <= B1.maxX && az <= B1.halfZ;
  if (y >= L0.floor && y < L1.floor) {
    const inSuperstructure = x >= L1.minX && x <= L1.maxX && az <= L1.halfZ;
    const inBowPump = x >= -45 && x <= -39 && z >= -8 && z <= -4;
    return inSuperstructure || inBowPump;
  }
  if (y >= L1.floor && y < L2.floor) return x >= L1.minX && x <= L1.maxX && az <= 6;
  if (y >= L2.floor && y < L2.floor + 4) return x >= L2.minX && x <= 34 && az <= 6;
  return false;
}

/** 大厅是室内；潜水和结算以船内压黑为基准，outside ∈ [0, 1] 表示向船外（+10% 亮度）的过渡权重；开启夜视仪时切为去雾全彩照明。 */
export function airAt(screen: Screen, outside = 0, nightVision = false): Air {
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
  const a = ATMOSPHERE.dive;
  const k = Math.max(0, Math.min(1, outside));
  const boost = mix(1, a.outsideBoost, k);
  return {
    fogNear: a.fogNear, fogFar: a.fogFar, far: a.fogFar + CULLING.farMargin,
    color: [a.fogColor[0] * boost, a.fogColor[1] * boost, a.fogColor[2] * boost],
    sun: a.sun * boost, sky: a.sky * boost,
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
/** 检视期间将头灯目标压到贴墙最暗档，结束后按当前障碍距离恢复。 */
export function headlampTargetScale(distance: number, inspecting = false): number {
  return inspecting ? HEADLAMP.minScale : headlampScale(distance);
}
/** 周身泛光随主头灯近墙缩放同步柔和收敛，防止贴墙刺眼。 */
export function headlampFillScale(spotScale: number): number {
  const t = Math.max(0, Math.min(1, (spotScale - HEADLAMP.minScale) / (1 - HEADLAMP.minScale)));
  return HEADLAMP.fill.minScale + (1 - HEADLAMP.fill.minScale) * t;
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
