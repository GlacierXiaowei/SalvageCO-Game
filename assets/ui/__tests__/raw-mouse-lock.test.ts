import { expect, it } from 'vitest';
import { preferRawMouseLock } from '../raw-mouse-lock.ts';

// 假画布与假文档：只验证请求选项、回退和恢复；实体鼠标手感需项目负责人试玩。
function fixture(native: (options?: unknown) => Promise<void> | undefined) {
  const listeners = new Set<(event: Event) => void>();
  const doc = {
    addEventListener: (_: string, listener: (event: Event) => void) => { listeners.add(listener); },
    removeEventListener: (_: string, listener: (event: Event) => void) => { listeners.delete(listener); },
  };
  const calls: unknown[] = [];
  const proto = { requestPointerLock(options?: unknown) { calls.push(options); return native(options); } };
  const canvas = Object.assign(Object.create(proto), { tagName: 'CANVAS', dataset: {} as Record<string, string> });
  const click = (target: unknown = canvas) => { for (const listener of listeners) listener({ target } as Event); };
  return { doc: doc as never, canvas, calls, click, listeners, proto };
}
const unsupported = () => Object.assign(new Error('raw input unavailable'), { name: 'NotSupportedError' });

it('requests the lock with raw mouse input', async () => {
  const f = fixture(() => Promise.resolve());
  preferRawMouseLock(f.doc);
  f.click();
  await f.canvas.requestPointerLock();
  expect(f.calls).toEqual([{ unadjustedMovement: true }]);
  expect(f.canvas.dataset.mouseLock).toBe('raw');
});

it('falls back to the default lock when raw input is unsupported', async () => {
  const f = fixture(options => options ? Promise.reject(unsupported()) : Promise.resolve());
  preferRawMouseLock(f.doc);
  f.click();
  await f.canvas.requestPointerLock();
  expect(f.calls).toEqual([{ unadjustedMovement: true }, undefined]);
  expect(f.canvas.dataset.mouseLock).toBe('adjusted');
});

it('leaves other lock failures to the engine', async () => {
  const f = fixture(() => Promise.reject(Object.assign(new Error('denied'), { name: 'SecurityError' })));
  preferRawMouseLock(f.doc);
  f.click();
  await expect(f.canvas.requestPointerLock()).rejects.toThrow('denied');
  expect(f.calls).toHaveLength(1);
});

it('tolerates browsers whose lock request returns nothing', () => {
  const f = fixture(() => undefined);
  preferRawMouseLock(f.doc);
  f.click();
  expect(f.canvas.requestPointerLock()).toBeUndefined();
});

it('wraps a canvas once and ignores other click targets', async () => {
  const f = fixture(() => Promise.resolve());
  preferRawMouseLock(f.doc);
  f.click({ tagName: 'BUTTON' });
  expect(Object.hasOwn(f.canvas, 'requestPointerLock')).toBe(false);
  f.click();
  const wrapped = f.canvas.requestPointerLock;
  f.click();
  expect(f.canvas.requestPointerLock).toBe(wrapped);
  await f.canvas.requestPointerLock();
  expect(f.calls).toEqual([{ unadjustedMovement: true }]);
});

it('restores the native request on dispose', () => {
  const f = fixture(() => Promise.resolve());
  const restore = preferRawMouseLock(f.doc);
  f.click();
  restore();
  expect(f.listeners.size).toBe(0);
  expect(f.canvas.requestPointerLock).toBe(f.proto.requestPointerLock);
});
