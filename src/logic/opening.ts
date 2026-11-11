import { RULES, TUNING } from '../data/config.ts';

/** 开箱进度状态。进度 0..1，按真实时间推进。 */
export interface Opening { progress: number; idle: number; done: boolean; started: boolean }
export const createOpening = (): Opening => ({ progress: 0, idle: 0, done: false, started: false });

/**
 * 按住 F 或点按间隔 ≤ tapGrace 时按真实时间增长；
 * 停手超过 tapGrace 后增长在 deceleration 内迅速减至 0，停留 dwell，再逐渐回退（rollbackRamp 内加速到 rollbackRate）。
 * seconds=0 的容器在任意输入时立即开启。
 */
export function stepOpening(o: Opening, dt: number, input: boolean, seconds: number): Opening {
  if (o.done) return o;
  if (input) o.started = true;
  if (!o.started) return o;
  const { deceleration, dwell, rollbackRamp, rollbackRate } = TUNING.opening;
  o.idle = input ? 0 : o.idle + dt;
  if (input && seconds <= 0) { o.progress = 1; o.done = true; return o; }
  if (o.idle <= RULES.tapGrace) {
    o.progress += dt / seconds;
  } else {
    const t = o.idle - RULES.tapGrace;
    if (t < deceleration) o.progress += (dt / seconds) * (1 - t / deceleration);
    else if (t > deceleration + dwell) {
      const r = Math.min(1, (t - deceleration - dwell) / rollbackRamp) * rollbackRate;
      o.progress -= r * dt;
    }
  }
  o.progress = Math.max(0, Math.min(1, o.progress));
  if (o.progress >= 1) o.done = true;
  return o;
}
