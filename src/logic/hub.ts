import { HUB } from '../data/config.ts';
import { STATIONS, type StationId } from '../data/hub.ts';
import type { Point } from '../data/ship.ts';

/** 大厅里只在水平面上走：W 朝镜头的水平朝向，不随俯仰变化。对角线不加速。 */
export function walkDelta(yaw: number, input: { forward: number; right: number }, dt: number): [number, number] {
  const x = Math.sin(yaw) * input.forward + Math.cos(yaw) * input.right;
  const z = -Math.cos(yaw) * input.forward + Math.sin(yaw) * input.right;
  const k = HUB.walkSpeed * dt / Math.max(1, Math.hypot(x, z));
  return [x * k, z * k];
}

/** 准星对准、且够得着的设施；和开箱用同一种「对准再按 F」。 */
export function stationAt(eye: Point, yaw: number, pitch: number): StationId | null {
  const forward = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  let best: StationId | null = null, nearest: number = HUB.interactDistance;
  for (const station of STATIONS) {
    const delta = station.pos.map((v, i) => v - eye[i]);
    const along = delta.reduce((sum, v, i) => sum + v * forward[i], 0);
    const miss = Math.hypot(...delta.map((v, i) => v - forward[i] * along));
    if (along > 0 && along < nearest && miss < HUB.interactRadius) { nearest = along; best = station.id; }
  }
  return best;
}
