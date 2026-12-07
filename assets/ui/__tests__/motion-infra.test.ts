import { afterEach, expect, it, vi } from 'vitest';
import { createSingleFlightQueue } from '../action-queue.ts';
import { cancelTweens, tweenFloat, tweenTo, type TweenMode } from '../tween.ts';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function element(reducedMotion = false) {
  const inline = new Map<string, string>();
  const running: { frame: Record<string, string>; finish: () => void; cancel: () => void }[] = [];
  const computed = {
    getPropertyValue(name: string) {
      for (const animation of [...running].reverse()) {
        if (name in animation.frame) return animation.frame[name];
      }
      return inline.get(name) ?? ({ opacity: '1', rotate: 'none', scale: 'none', filter: 'none' }[name] ?? '0px');
    },
  };
  const animate = vi.fn((frames: Keyframe[], _timing: KeyframeAnimationOptions) => {
    const completion = deferred();
    const animation = {
      frame: Object.fromEntries(Object.entries(frames[0]).map(([property, value]) => [
        property.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), String(value),
      ])),
      finish: completion.resolve,
      cancel() {
        running.splice(running.indexOf(animation), 1);
        completion.reject(new Error('Animation cancelled'));
      },
    };
    running.push(animation);
    return { finished: completion.promise, cancel: animation.cancel };
  });
  const el = {
    animate,
    ownerDocument: {
      defaultView: {
        CSS: { registerProperty() {} },
        matchMedia: (query: string) => ({ matches: reducedMotion && query === '(prefers-reduced-motion: reduce)' }),
        getComputedStyle: () => computed,
      },
    },
    style: { setProperty: (name: string, value: string) => inline.set(name, value) },
  };
  return { el: el as unknown as HTMLElement, animate, inline, running, computed };
}

afterEach(() => vi.restoreAllMocks());

it('derives its starting values from style and commits only the requested targets', async () => {
  const { el, animate, inline, running } = element();
  inline.set('opacity', '0.5');
  const handle = tweenTo(el, { x: 20, y: -5, rotate: 30, scale: 1.1, opacity: 0.8, filter: 'brightness(0.9)' },
    { duration: 120, easing: 'ease-out', delay: 30 });
  expect(animate.mock.calls[0][0][0]).toMatchObject({ opacity: '0.5', filter: 'none' });
  expect(animate.mock.calls[0][1]).toMatchObject({ duration: 120, easing: 'ease-out', delay: 30 });
  running[0].finish();
  await expect(handle.finished).resolves.toBe(true);
  expect(Object.fromEntries(inline)).toMatchObject({
    left: '20px', top: '-5px', rotate: '30deg',
    scale: '1.1', opacity: '0.8', filter: 'brightness(0.9)',
  });
  expect(running).toHaveLength(0);
});

it('starts a replacement on the interrupted channel at the real current frame', async () => {
  const { el, animate, running, computed } = element();
  const first = tweenTo(el, { opacity: 0.2, scale: 1.2 }, { duration: 100 });
  running[0].frame = { opacity: '0.6', scale: '1.1' };
  const second = tweenTo(el, { opacity: 1 }, { duration: 100 });
  await expect(first.finished).resolves.toBe(false);
  expect(animate.mock.calls[1][0][0]).toMatchObject({ opacity: '0.6' });
  expect(computed.getPropertyValue('scale')).toBe('1.1');
  running[0].finish();
  await expect(second.finished).resolves.toBe(true);
});

it('keeps simultaneous axes and cancellation isolated across channels', async () => {
  const { el, running, inline, computed } = element();
  const x = tweenTo(el, { x: 20 }, { channel: 'x', duration: 100 });
  const y = tweenTo(el, { y: 40 }, { channel: 'y', duration: 100 });
  running[0].frame = { left: '10px' };
  running[1].frame = { top: '25px' };
  cancelTweens(el, 'x');
  await expect(x.finished).resolves.toBe(false);
  expect(computed.getPropertyValue('top')).toBe('25px');
  expect(inline.get('left')).toBe('10px');
  running[0].finish();
  await expect(y.finished).resolves.toBe(true);
  expect(inline.get('top')).toBe('40px');

  const anotherX = tweenTo(el, { x: 0 }, { channel: 'x', duration: 100 });
  const anotherY = tweenTo(el, { y: 0 }, { channel: 'y', duration: 100 });
  cancelTweens(el);
  await expect(Promise.all([anotherX.finished, anotherY.finished])).resolves.toEqual([false, false]);
  expect(running).toHaveLength(0);
});

it('can interrupt a floating loop in mid-cycle', async () => {
  const { el, animate, running } = element();
  const loop = tweenFloat(el, 'hover', [{ scale: 0.9 }, { scale: 1.1 }], { duration: 1000 });
  expect(animate.mock.calls[0][1].iterations).toBe(Infinity);
  running[0].frame = { scale: '1.05' };
  const press = tweenTo(el, { scale: 1 }, { channel: 'hover', duration: 100 });
  await expect(loop.finished).resolves.toBe(false);
  expect(animate.mock.calls[1][0][0]).toMatchObject({ scale: '1.05' });
  press.cancel();
  await expect(press.finished).resolves.toBe(false);
});

it('snaps to a target and skips floating under reduced motion', async () => {
  const { el, animate, inline } = element(true);
  await expect(tweenTo(el, { y: 15 }, { duration: 100, delay: 20 }).finished).resolves.toBe(true);
  await expect(tweenFloat(el, 'hover', [{ y: 10 }, { y: 20 }], { duration: 100 }).finished).resolves.toBe(true);
  expect(inline.get('top')).toBe('15px');
  expect(animate).not.toHaveBeenCalled();
});

it('snaps to a target and skips floating without Element.animate', async () => {
  const { el, inline } = element();
  Object.defineProperty(el, 'animate', { value: undefined });
  await expect(tweenTo(el, { x: 5, opacity: 0.4 }, { duration: 100 }).finished).resolves.toBe(true);
  await expect(tweenFloat(el, 'hover', [{ x: 4 }, { x: 6 }], { duration: 100 }).finished).resolves.toBe(true);
  expect(inline.get('left')).toBe('5px');
  expect(inline.get('opacity')).toBe('0.4');
});

const modes = [
  { mode: 'offset', x: 'left', y: 'top' },
  { mode: 'margin', x: 'margin-left', y: 'margin-top' },
  { mode: 'transform', x: '--fx-tween-x', y: '--fx-tween-y' },
] satisfies readonly { mode: TweenMode; x: string; y: string }[];

it.each(modes)('starts $mode replacements at the current frame, including in a float cycle', async ({ mode, x, y }) => {
  const { el, animate, running, inline } = element();
  inline.set('left', '-3px');
  inline.set('top', '-3px');
  const loop = tweenFloat(el, 'hover', [{ y: 3 }, { y: 9 }], { mode, duration: 200 });
  running[0].frame = { [y]: '6.25px' };
  const settle = tweenTo(el, { x: 4, y: 5 }, { mode, channel: 'hover', duration: 100 });
  await expect(loop.finished).resolves.toBe(false);
  expect(animate.mock.calls[1][0]).toEqual([
    { [mode === 'margin' ? 'marginLeft' : x]: mode === 'offset' ? '-3px' : '0px', [mode === 'margin' ? 'marginTop' : y]: '6.25px' },
    { [mode === 'margin' ? 'marginLeft' : x]: '4px', [mode === 'margin' ? 'marginTop' : y]: '5px' },
  ]);
  running[0].finish();
  await expect(settle.finished).resolves.toBe(true);
  expect(inline.get(y)).toBe('5px');
  expect(inline.get('left')).toBe(mode === 'offset' ? '4px' : '-3px');
  expect(inline.get('translate')).toBe(mode === 'transform' ? 'var(--fx-tween-x, 0px) var(--fx-tween-y, 0px)' : undefined);
});

it.each(modes)('snaps to the $mode endpoint with reduced motion', async ({ mode, x }) => {
  const { el, animate, inline } = element(true);
  const handle = tweenTo(el, { x: 8 }, { mode, duration: 100 });
  await expect(handle.finished).resolves.toBe(true);
  const float = tweenFloat(el, 'hover', [{ x: 4 }, { x: 6 }], { mode, duration: 100 });
  await expect(float.finished).resolves.toBe(true);
  expect(inline.get(x)).toBe('8px');
  expect(animate).not.toHaveBeenCalled();
});

it('can compensate the opposite margin during a flex-centered slide', async () => {
  const { el, animate, running, inline } = element();
  inline.set('margin-top', '12px');
  inline.set('margin-bottom', '-12px');
  const handle = tweenTo(el, { y: 1080 }, { mode: 'margin', balanceMargin: true, duration: 100 });
  expect(animate.mock.calls[0][0]).toEqual([
    { marginTop: '12px', marginBottom: '-12px' },
    { marginTop: '1080px', marginBottom: '-1080px' },
  ]);
  running[0].finish();
  await expect(handle.finished).resolves.toBe(true);
});

it('runs the first queued action immediately, drops later calls and accepts a new flight after completion', async () => {
  const queue = createSingleFlightQueue();
  const first = deferred();
  const dropped = vi.fn();
  const start = vi.fn(() => first.promise);
  expect(queue.enqueue(start)).toBe(true);
  expect(start).toHaveBeenCalledOnce();
  expect(queue.isBusy()).toBe(true);
  expect(queue.enqueue(dropped)).toBe(false);
  queue.clear();
  expect(queue.isBusy()).toBe(true);
  expect(queue.enqueue(dropped)).toBe(false);
  first.resolve();
  await first.promise;
  expect(dropped).not.toHaveBeenCalled();
  const next = vi.fn();
  expect(queue.enqueue(next)).toBe(true);
  expect(next).toHaveBeenCalledOnce();
  expect(queue.isBusy()).toBe(false);
});

it('unlocks after either a thrown action or a rejected promise', async () => {
  const queue = createSingleFlightQueue();
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failure = new Error('transition failed');
  expect(queue.enqueue(() => { throw failure; })).toBe(true);
  expect(queue.isBusy()).toBe(false);
  const asyncAction = deferred();
  expect(queue.enqueue(() => asyncAction.promise)).toBe(true);
  asyncAction.reject(failure);
  await expect(asyncAction.promise).rejects.toBe(failure);
  expect(queue.isBusy()).toBe(false);
  expect(report).toHaveBeenCalledTimes(2);
  expect(queue.enqueue(() => {})).toBe(true);
});
