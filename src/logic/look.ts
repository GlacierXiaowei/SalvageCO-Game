import { TUNING } from '../data/config.ts';

/** 沿用引擎 game-3d 示例的位移积分；输入只取 InputSnapshot，不乘 dt。 */
export function turnLook(yaw: number, pitch: number, dx: number, dy: number) {
  return {
    yaw: yaw + dx * TUNING.lookSensitivity,
    pitch: Math.max(-TUNING.pitchLimit, Math.min(TUNING.pitchLimit, pitch - dy * TUNING.lookSensitivity)),
  };
}
