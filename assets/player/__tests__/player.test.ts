import { expect, it } from 'vitest';
import { sampleInput } from '../player-input.ts';
import type { InputSnapshot } from '@forgeax/engine/input';
const snapshot = (down: (code: string) => boolean, just: (code: string) => boolean, click = false) =>
  ({ keyboard: { downCode: down, justPressedCode: just }, mouse: { button: () => click, justReleased: () => false, justPressed: (i: number) => click && i === 0 } }) as unknown as InputSnapshot;
it('freezes movement while unlocked but leaves Tab available', () => {
  const all = snapshot(() => true, () => true, true);
  expect(sampleInput(all, false)).toMatchObject({ forward: 0, up: 0, interact: false, pressed: false, takeAll: false,
    attack: false, reload: false, toolSlot: undefined, tab: true });
  const w = snapshot(key => key === 'KeyW' || key === 'KeyC', () => false);
  expect(sampleInput(w, true)).toMatchObject({ forward: 1, right: 0, up: -1, attack: false });
});
it('maps G, R, Y, E, left click and the number keys to take-all, reload, inspect, dash, attack and tool selection', () => {
  const input = snapshot(() => false, key => key === 'KeyG' || key === 'KeyR' || key === 'KeyY' || key === 'KeyE' || key === 'Digit2', true);
  expect(sampleInput(input, true)).toMatchObject({ takeAll: true, reload: true, inspect: true, dash: true, attack: true, toolSlot: 1 });
  expect(sampleInput(snapshot(() => false, key => key === 'KeyY' || key === 'KeyE'), false)).toMatchObject({ inspect: false, dash: false });
  expect(sampleInput(snapshot(() => false, key => key === 'Digit8'), true).toolSlot).toBe(7);
  expect(sampleInput(snapshot(() => false, key => key === 'Digit9'), true).toolSlot).toBeUndefined();
});
