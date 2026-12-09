import type { InputSnapshot } from '@forgeax/engine/input';
import { CARRY_MAX } from '../../src/logic/equipment-bay.ts';
export function sampleInput(input: InputSnapshot, enabled: boolean) {
  const key = (code: string) => enabled && input.keyboard.downCode(code);
  const pressed = (code: string) => enabled && input.keyboard.justPressedCode(code);
  let toolSlot: number | undefined;
  for (let i = 0; i < CARRY_MAX; i++) {
    if (pressed(`Digit${i + 1}`)) { toolSlot = i; break; }
  }
  const wheel = enabled ? (input.mouse.wheelDelta ?? 0) : 0;
  const pickupStep = Number(pressed('ArrowDown')) - Number(pressed('ArrowUp'));
  return {
    forward: Number(key('KeyW')) - Number(key('KeyS')),
    right: Number(key('KeyD')) - Number(key('KeyA')),
    up: Number(key('Space')) - Number(key('KeyC')),
    sprint: key('ShiftLeft') || key('ShiftRight'),
    interact: key('KeyF'), pressed: pressed('KeyF'),
    // G 一键全拿（GDD §7.2）。
    takeAll: pressed('KeyG'),
    // 左键使用当前道具；获得鼠标锁定的那一次点击发生在锁定之前，不会算作出手。
    attack: enabled && input.mouse.justPressed(0),
    reload: pressed('KeyR'),
    inspect: pressed('KeyY'),
    dash: pressed('KeyE'),
    toolSlot,
    pickupStep, wheelStep: Math.sign(wheel),
    attackHeld: enabled && input.mouse.button(0), attackReleased: enabled && input.mouse.justReleased(0),
    tab: input.keyboard.justPressedCode('Tab'),
  };
}
