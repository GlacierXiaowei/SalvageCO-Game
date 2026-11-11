import { RULES } from '../data/config.ts';
export type V3 = readonly [number, number, number];
export interface SwimInput { forward: number; right: number; up: number; sprint: boolean }
/** capacityKg 可升级（GDD §7.1），默认取初始负重上限。 */
export function swimDelta(yaw: number, pitch: number, input: SwimInput, kg: number, dt: number,
  capacityKg: number = RULES.capacityKg): V3 {
  const x = Math.sin(yaw) * Math.cos(pitch) * input.forward + Math.cos(yaw) * input.right;
  const y = Math.sin(pitch) * input.forward + input.up;
  const z = -Math.cos(yaw) * Math.cos(pitch) * input.forward + Math.sin(yaw) * input.right;
  const length = Math.max(1, Math.hypot(x, y, z));
  const speed = (input.sprint ? RULES.sprintSpeed : RULES.walkSpeed) * speedFactor(kg, capacityKg) * dt / length;
  return [x * speed, y * speed, z * speed];
}
export function speedFactor(kg: number, capacityKg: number = RULES.capacityKg): number {
  return Math.max(RULES.minimumSpeedFactor, 1 - Math.max(0, kg - capacityKg) * RULES.penaltyPerKg);
}
