import { toSave } from '../../../src/logic/save.ts';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { createUiFactoryContext, popButton } from '../components.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { createSession } from '../../../src/logic/session.ts';
import { createGuideUi } from '../guide-controller.ts';
import { HUB_NEWS, HUB_TIPS, renderHubPage } from '../hub-pages.ts';
import {
  buildModalPinKeyframes, buildModalPinLeaveKeyframes, createPopMotion,
} from '../pop-motion.ts';
import { MOTION, OFFSETS, STAGE } from '../tokens.ts';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};
const html = readFileSync(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../salvage.ui.css', import.meta.url), 'utf8');

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createMotionDom(reducedMotion = false) {
  const view = parseHTML('<html><body></body></html>');
  const doc = view.document;
  const root = doc.body;
  const animations = new Map<HTMLElement, {
    frames: Keyframe[];
    timing: KeyframeAnimationOptions;
    frame: Record<string, string>;
    finish(): void;
  }>();

  let clock = 0;
  let nextFrame: FrameRequestCallback | undefined;
  Object.defineProperty(doc, 'defaultView', {
    value: Object.assign(new EventTarget(), {
      Event: view.Event,
      performance: { now: () => clock, timeOrigin: 0 },
      setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
      location: { search: '' },
      close() {},
      CSS: { registerProperty() {}, supports: () => true },
      matchMedia: (query: string) => ({ matches: reducedMotion && query === '(prefers-reduced-motion: reduce)' }),
      getComputedStyle(node: HTMLElement) {
        return {
          getPropertyValue: (name: string) =>
            animations.get(node)?.frame[name] ?? (node.style.getPropertyValue(name) || ''),
        };
      },
      requestAnimationFrame: (tick: FrameRequestCallback) => {
        nextFrame = tick;
        return 1;
      },
      cancelAnimationFrame() { nextFrame = undefined; },
    }),
  });

  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (value: string) => value });

  Object.defineProperty(root.constructor.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
      let finish!: () => void;
      let reject!: (error: Error) => void;
      const finished = new Promise<void>((resolve, fail) => {
        finish = resolve;
        reject = fail;
      });
      const initial = Object.fromEntries(
        Object.entries(frames[0] ?? {}).map(([key, value]) => [
          key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`),
          String(value),
        ]),
      );
      animations.set(this, { frames, timing, frame: initial, finish });
      return {
        finished,
        cancel: () => {
          animations.delete(this);
          reject(new Error('cancelled'));
        },
      };
    },
  });
  Object.defineProperty(root.constructor.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  });

  const finishAll = async () => {
    for (const anim of [...animations.values()]) anim.finish();
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };

  const stepFrame = async (dt: number = MOTION.loadingMinMs) => {
    const cb = nextFrame;
    nextFrame = undefined;
    clock += dt;
    cb?.(clock);
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };

  return { view, doc, root, animations, finishAll, stepFrame };
}

function dispatchPointer(view: Window & typeof globalThis, target: EventTarget, type: string, extra: Record<string, unknown> = {}) {
  const event = Object.assign(new view.Event(type, { bubbles: true }), extra);
  target.dispatchEvent(event);
}

it('enters steady 4px hover lift without floating, interrupts cleanly on press/out, and clears inline styles on rest', async () => {
  const { view, doc, root, animations, finishAll } = createMotionDom(false);
  let locked = false;
  const ctx = createUiFactoryContext(doc, src => src);
  const btn = popButton(ctx, { label: '开始', tier: 'm', variant: 'primary' });
  root.append(btn);
  const controller = createPopMotion(root, { isLocked: () => locked });
  cleanup = () => {
    controller.dispose();
    ctx.dispose();
  };

  const face = btn.querySelector<HTMLElement>('.pop-face')!;
  const shadow = btn.querySelector<HTMLElement>('.pop-shadow')!;
  const offset = OFFSETS.m;

  dispatchPointer(view, btn, 'pointerover');
  expect(animations.get(face)?.frames.at(-1)).toEqual({ left: `-${MOTION.hoverTravel}px`, top: `-${MOTION.hoverTravel}px` });
  expect(animations.get(shadow)?.frames.at(-1)).toEqual({
    marginLeft: `${offset + MOTION.hoverTravel}px`,
    marginTop: `${offset + MOTION.hoverTravel}px`,
  });

  // Completing hover-in holds steady at 4px lift with no infinite float loop.
  await finishAll();
  expect(animations.size).toBe(0);
  expect(face.style.getPropertyValue('left')).toBe(`-${MOTION.hoverTravel}px`);
  expect(shadow.style.getPropertyValue('margin-left')).toBe(`${offset + MOTION.hoverTravel}px`);

  // Pressing interrupts into 70ms ease-out without collapsing shadow to 0.
  dispatchPointer(view, btn, 'pointerdown', { button: 0 });
  await Promise.resolve();
  expect(animations.get(face)?.timing).toMatchObject({ duration: 70, easing: 'ease-out' });
  expect(animations.get(face)?.frames).toEqual([
    { left: `-${MOTION.hoverTravel}px`, top: `-${MOTION.hoverTravel}px` },
    { left: `${offset}px`, top: `${offset}px` },
  ]);
  expect(animations.get(shadow)?.frames).toEqual([
    { marginLeft: `${offset + MOTION.hoverTravel}px`, marginTop: `${offset + MOTION.hoverTravel}px` },
    { marginLeft: `${offset}px`, marginTop: `${offset}px` },
  ]);

  // Releasing while pointer remains on the button rebounds to steady 4px hover lift.
  await finishAll();
  dispatchPointer(view, doc, 'pointerup');
  await finishAll();
  expect(animations.size).toBe(0);
  expect(face.style.getPropertyValue('left')).toBe(`-${MOTION.hoverTravel}px`);
  expect(shadow.style.getPropertyValue('margin-left')).toBe(`${offset + MOTION.hoverTravel}px`);

  // Moving pointer out returns to rest and strips inline left/top/margin-left/margin-top once settled.
  dispatchPointer(view, btn, 'pointerout');
  await finishAll();
  expect(animations.size).toBe(0);
  expect(face.style.getPropertyValue('left')).toBe('');
  expect(face.style.getPropertyValue('top')).toBe('');
  expect(shadow.style.getPropertyValue('margin-left')).toBe('');
  expect(shadow.style.getPropertyValue('margin-top')).toBe('');

  // Disabled or locked buttons do not start hover animations.
  btn.disabled = true;
  dispatchPointer(view, btn, 'pointerover');
  expect(animations.size).toBe(0);
  dispatchPointer(view, btn, 'pointerout');
  btn.disabled = false;
  locked = true;
  dispatchPointer(view, btn, 'pointerover');
  expect(animations.size).toBe(0);
});

it('skips hover displacement and float under prefers-reduced-motion: reduce', async () => {
  const { view, doc, root, animations } = createMotionDom(true);
  const ctx = createUiFactoryContext(doc, src => src);
  const btn = popButton(ctx, { label: '开始', tier: 's', variant: 'default' });
  root.append(btn);
  const controller = createPopMotion(root);
  cleanup = () => {
    controller.dispose();
    ctx.dispose();
  };

  dispatchPointer(view, btn, 'pointerover');
  dispatchPointer(view, btn, 'pointerdown', { button: 0 });
  await Promise.resolve();
  expect(animations.size).toBe(0);
  expect(btn.querySelector<HTMLElement>('.pop-face')!.style.getPropertyValue('left')).toBe('');
  expect(btn.querySelector<HTMLElement>('.pop-shadow')!.style.getPropertyValue('margin-left')).toBe('');
});

it('builds Plan A pin-close keyframes that descend diagonally in screen space and land flush at (0,0,1)', () => {
  const frames = buildModalPinKeyframes();
  expect(frames[0]).toEqual({
    offset: 0,
    transform: `translate(${MOTION.modalPin.dx.toFixed(2)}px, ${(MOTION.modalPin.dy - STAGE.height).toFixed(2)}px) scale(${MOTION.modalPin.scale.toFixed(4)})`,
  });
  expect(frames.at(-1)).toEqual({
    offset: 1,
    transform: 'translate(0.00px, 0.00px) scale(1.0000)',
  });

  const lockstepFrames = buildModalPinKeyframes(MOTION.modalPin.samples, STAGE.height, { x: 1183, y: 15 });
  expect(lockstepFrames[0]).toEqual({
    offset: 0,
    left: `${(1183 + MOTION.modalPin.dx).toFixed(2)}px`,
    top: `${(15 + MOTION.modalPin.dy - STAGE.height).toFixed(2)}px`,
    transform: `scale(${MOTION.modalPin.scale.toFixed(4)})`,
  });
  expect(lockstepFrames.at(-1)).toEqual({
    offset: 1,
    left: '1183.00px',
    top: '15.00px',
    transform: 'scale(1.0000)',
  });

  const leaveFrames = buildModalPinLeaveKeyframes({
    origin: { x: 472, y: 11 },
    startLeft: 472,
    startTop: 11,
    startScale: 1,
    panelStartY: 0,
    endScreenX: 112,
    endScreenY: -111,
    endScale: MOTION.modalPinLeave.scale,
  });
  expect(leaveFrames[0]).toEqual({
    offset: 0,
    left: '472.00px',
    top: '11.00px',
    transform: 'scale(1.0000)',
  });
  expect(leaveFrames.at(-1)).toEqual({
    offset: 1,
    left: '584.00px',
    top: `${(11 - 111 - STAGE.height).toFixed(2)}px`,
    transform: `scale(${MOTION.modalPinLeave.scale.toFixed(4)})`,
  });
});

it('drives the three-beat modal reveal and Plan A pin-close, and cleanly cancels on mid-flight Escape', async () => {
  vi.useFakeTimers();
  const { view, doc, root, animations, finishAll, stepFrame } = createMotionDom(false);
  Object.defineProperty(root, 'getBoundingClientRect', { value: () => STAGE });
  class UiPort extends EventTarget {
    start() {}
    postMessage() {}
  }
  const port = new UiPort();
  const ui = await createGuideUi(
    { guid: 'pop-motion-modal', html, css: '' },
    { uiRoot: root, controlMode: { read: () => 'pointer', subscribe: () => () => {} }, port: port as unknown as MessagePort },
    { get: async () => toSave(createSession(1), true), set: async () => {} },
  );
  cleanup = () => ui.dispose();

  const shadow = ui.host.shadowRoot!;
  const settle = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };
  await settle();
  // Finish initial boot loading transition.
  port.dispatchEvent(new MessageEvent('message', {
    data: { ...publicSession(createSession(1)), channel: 'salvage/state', saveLoaded: true, newGameSequence: 0, save: {} },
  }));
  await settle();
  for (let i = 0; i < 10 && !shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')!.hidden; i++) {
    await finishAll();
    await stepFrame();
  }
  expect(shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')!.hidden).toBe(true);

  // Open settings modal (has Plan A pin-close).
  shadow.querySelector<HTMLElement>('[data-ui-action="menu-settings"]')!.click();
  await settle();
  const entry = shadow.querySelector<HTMLElement>('.modal-stack-entry')!;
  const pinButton = entry.querySelector<HTMLElement>('.pop-modal-pin-close')!;
  expect(entry.dataset.modalPhase).toBe('enter');
  expect(entry.dataset.modalReveal).toBe('hidden');
  expect(entry.dataset.hasPinClose).toBe('true');
  expect(animations.get(pinButton)?.frames[0]).toMatchObject({
    left: `${MOTION.modalPin.dx.toFixed(2)}px`,
    top: `${(MOTION.modalPin.dy - STAGE.height).toFixed(2)}px`,
    transform: `scale(${MOTION.modalPin.scale.toFixed(4)})`,
  });
  expect(css).toMatch(/\.pop-modal-pin-close\s*>\s*\.pop-shadow[\s\S]*?visibility:\s*hidden;/);

  // Beat 1 finishes -> Beat 2 content fade-in (shadows remain collapsed).
  await finishAll();
  expect(entry.dataset.modalPhase).toBe('open');
  expect(entry.dataset.modalReveal).toBe('content');
  expect(animations.has(pinButton)).toBe(false);

  // Beat 2 completes -> Beat 3 synchronized shadow pop-out.
  await vi.advanceTimersByTimeAsync(MOTION.modalRevealMs);
  expect(entry.dataset.modalReveal).toBe('shadow');

  // Beat 3 completes -> settled (no transition delay left to block hover).
  await vi.advanceTimersByTimeAsync(MOTION.modalShadowMs);
  expect(entry.dataset.modalReveal).toBe('settled');

  // Re-open confirm modal and press Escape during Beat 2 -> cleanly cancels reveal timer and transitions to leave.
  shadow.querySelector<HTMLElement>('[data-ui-action="menu-settings-reset"]')!.click();
  await finishAll();
  const [, confirmEntry] = [...shadow.querySelectorAll<HTMLElement>('.modal-stack-entry')];
  expect(confirmEntry.dataset.modalReveal).toBe('content');
  doc.dispatchEvent(Object.assign(new view.Event('keydown'), { code: 'Escape' }));
  expect(confirmEntry.dataset.modalPhase).toBe('leave');
  await vi.advanceTimersByTimeAsync(MOTION.modalRevealMs + MOTION.modalShadowMs);
  expect(confirmEntry.dataset.modalReveal).toBe('hidden');
  await finishAll();

  // Normal Escape from settled Settings launches pin-close up-right via Tween (with 95ms fold delay).
  doc.dispatchEvent(Object.assign(new view.Event('keydown'), { code: 'Escape' }));
  expect(entry.dataset.modalPhase).toBe('leave');
  const settledPinLeave = animations.get(pinButton);
  expect(settledPinLeave?.timing).toMatchObject({ duration: MOTION.modalLeave.duration, delay: MOTION.modalFoldMs });
  expect(Number.parseFloat(String(settledPinLeave?.frames.at(-1)?.top))).toBeLessThan(-STAGE.height);
  await finishAll();
  expect(animations.size).toBe(0);

  // Fast Escape interrupting Settings during enter keeps shadow hidden and launches pin-close from live pose without dropping with panel.
  shadow.querySelector<HTMLElement>('[data-ui-action="menu-settings"]')!.click();
  await settle();
  const fastEntry = shadow.querySelector<HTMLElement>('.modal-stack-entry')!;
  const fastPin = fastEntry.querySelector<HTMLElement>('.pop-modal-pin-close')!;
  doc.dispatchEvent(Object.assign(new view.Event('keydown'), { code: 'Escape' }));
  expect(fastEntry.dataset.modalPhase).toBe('leave');
  expect(fastEntry.dataset.pinShadow).toBe('hidden');
  const interruptedPinLeave = animations.get(fastPin);
  expect(interruptedPinLeave?.timing).toMatchObject({ duration: MOTION.modalLeave.duration, delay: 0 });
  expect(interruptedPinLeave?.frames[0]).toEqual({
    offset: 0,
    left: `${MOTION.modalPin.dx.toFixed(2)}px`,
    top: `${(MOTION.modalPin.dy - STAGE.height).toFixed(2)}px`,
    transform: `scale(${MOTION.modalPin.scale.toFixed(4)})`,
  });
  expect(Number.parseFloat(String(interruptedPinLeave?.frames.at(-1)?.top))).toBeLessThan(-STAGE.height);
  await finishAll();
  expect(animations.size).toBe(0);
});

it('renders verbatim hub marquee copy in seamless dual-group rails and splits contract arrows into their own layer', () => {
  const { doc } = createMotionDom(true);
  const ctx = createUiFactoryContext(doc, src => src);
  cleanup = () => ctx.dispose();
  const page = renderHubPage(ctx, 125000);

  expect(HUB_NEWS).toEqual([
    '打捞合同报价再探新低，潜水员质疑风险补贴去向',
    '行业快讯：打捞公司盈利模式曝光，入场费成关注焦点',
    '新型打捞设备亮相，首批海试即将启动',
    '海底神殿已经被多家勘察队找到，最终打捞权究竟花落谁家？',
    '紧急救援协会就救援事项作出回应，声称背包物品遗失属不可抗力，并拒绝赔偿',
    '大量海底古董被打捞，古玩市场即将迎来大洗牌！',
  ]);
  expect(HUB_TIPS).toEqual([
    '备用背包就是你的安全箱！紧急救援组织也无法夺取的财产！',
    '全民夜视镜时代——头顶灯终将走向没落',
    '三分钟速成水下潜能！临时抱佛脚的来！',
    '远程武器终究是版本答案！与怪物保持距离才是自保之计',
    '除了上锁的房间，保险箱也需要撬棍才能开启',
  ]);

  const newsGroups = page.querySelectorAll('.hub-ticker--news .hub-ticker-group');
  const tipsGroups = page.querySelectorAll('.hub-ticker--tips .hub-ticker-group');
  expect(newsGroups).toHaveLength(2);
  expect(tipsGroups).toHaveLength(2);
  expect(newsGroups[1].getAttribute('aria-hidden')).toBe('true');
  expect(tipsGroups[1].getAttribute('aria-hidden')).toBe('true');
  expect([...newsGroups[0].querySelectorAll('.hub-ticker-copy')].map(el => el.textContent)).toEqual([...HUB_NEWS]);
  expect([...tipsGroups[0].querySelectorAll('.hub-ticker-copy')].map(el => el.textContent)).toEqual([...HUB_TIPS]);

  // Verify reduced-motion CSS disables marquee scroll animation.
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.hub-ticker-rail\s*\{\s*animation:\s*none;/);
  // Verify contract arrows are rendered as a dedicated animated child layer.
  expect(page.querySelector('.hub-entrance--contract .hub-contract-arrows > .pop-vector')).not.toBeNull();
});

it('simulates button press-in and rebound on hub Space and KeyE shortcuts without moving the pointer', async () => {
  vi.useFakeTimers();
  const { view, doc, root, animations, finishAll, stepFrame } = createMotionDom(false);
  Object.defineProperty(root, 'getBoundingClientRect', { value: () => STAGE });
  class UiPort extends EventTarget {
    start() {}
    postMessage() {}
  }
  const port = new UiPort();
  const ui = await createGuideUi(
    { guid: 'pop-motion-shortcuts', html, css: '' },
    { uiRoot: root, controlMode: { read: () => 'pointer', subscribe: () => () => {} }, port: port as unknown as MessagePort },
    { get: async () => toSave(createSession(1), true), set: async () => {} },
  );
  cleanup = () => ui.dispose();

  const shadow = ui.host.shadowRoot!;
  const settle = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };
  await settle();
  port.dispatchEvent(new MessageEvent('message', {
    data: { ...publicSession(createSession(1)), contractGuideSeen: true, channel: 'salvage/state', saveLoaded: true, newGameSequence: 0, startSequence: 0, save: {} },
  }));
  await settle();
  for (let i = 0; i < 10 && !shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')!.hidden; i++) {
    await finishAll();
    await stepFrame();
  }

  // Enter hub via Start Page Space key.
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Space' }));
  await settle();
  await finishAll();
  await finishAll();
  port.dispatchEvent(new MessageEvent('message', {
    data: { ...publicSession(createSession(1)), contractGuideSeen: true, channel: 'salvage/state', saveLoaded: true, newGameSequence: 0, startSequence: 1, save: {},
      sceneMode: 'lobby', sceneCamera: 'ready', sceneReady: true, lobbyStationIndex: 0, lobbyStationSeq: 1 },
  }));
  await settle();
  for (let frameId = 1; frameId <= MOTION.renderFrameCount; frameId++) {
    doc.defaultView!.dispatchEvent(new CustomEvent('forgeax:frame-completed', { detail: {
      frameId, presentation: 'ready', barrelDistortion: { camera: {} },
    } }));
  }
  await settle();
  for (let i = 0; i < 10 && !shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')!.hidden; i++) {
    await finishAll();
    await stepFrame();
  }
  expect(shadow.querySelector<HTMLElement>('[data-slot="hub"]')!.hidden).toBe(false);

  // Pressing Space in hub depresses the Contract button first, then activates on keyup.
  const contract = shadow.querySelector<HTMLButtonElement>('.hub-entrance--contract')!;
  const contractFace = contract.querySelector<HTMLElement>('.pop-face')!;
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Space' }));
  expect(contract.classList.contains('is-key-pressed')).toBe(true);
  expect(animations.get(contractFace)?.frames.at(-1)).toEqual({ left: `${OFFSETS.l}px`, top: `${OFFSETS.l}px` });
  expect(shadow.querySelectorAll('.modal-stack-entry')).toHaveLength(0);

  doc.dispatchEvent(Object.assign(new view.Event('keyup', { cancelable: true }), { code: 'Space' }));
  for (let i = 0; i < 4; i++) await finishAll();
  await stepFrame(1000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(contract.classList.contains('is-key-pressed')).toBe(false);
  expect(shadow.querySelector<HTMLElement>('[data-slot="contracts"]')!.hidden).toBe(false);
  expect(shadow.querySelectorAll('.modal-stack-entry')).toHaveLength(0);

  // Escape returns to the hub; KeyE depresses and activates Equipment button.
  doc.dispatchEvent(Object.assign(new view.Event('keydown'), { code: 'Escape' }));
  for (let i = 0; i < 4; i++) await finishAll();
  await stepFrame(1000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(shadow.querySelectorAll('.modal-stack-entry')).toHaveLength(0);

  const equipment = shadow.querySelector<HTMLButtonElement>('.hub-entrance--equipment')!;
  const equipFace = equipment.querySelector<HTMLElement>('.pop-face')!;
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'KeyE' }));
  expect(equipment.classList.contains('is-key-pressed')).toBe(true);
  expect(animations.get(equipFace)?.frames.at(-1)).toEqual({ left: `${OFFSETS.m}px`, top: `${OFFSETS.m}px` });
  doc.dispatchEvent(Object.assign(new view.Event('keyup', { cancelable: true }), { code: 'KeyE' }));
  for (let i = 0; i < 3; i++) await finishAll();
  await stepFrame(1000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(shadow.querySelector<HTMLElement>('[data-slot="equipment"]')!.hidden).toBe(false);
  expect(shadow.querySelectorAll('.modal-stack-entry')).toHaveLength(0);
});

it('separates onPress and onRelease by pointer and keyboard hold duration, including reduced-motion keyboard taps', async () => {
  vi.useFakeTimers();
  const { view, doc, root, finishAll } = createMotionDom(false);
  const ctx = createUiFactoryContext(doc, src => src);
  const btn = popButton(ctx, { label: '确认', tier: 'm', variant: 'primary' });
  root.append(btn);
  const events: Array<{ stage: 'press' | 'release'; at: number }> = [];
  const controller = createPopMotion(root, {
    onPress: () => events.push({ stage: 'press', at: Date.now() }),
    onRelease: () => events.push({ stage: 'release', at: Date.now() }),
  });
  cleanup = () => {
    controller.dispose();
    ctx.dispose();
  };

  // Pointer hold separates press & release across hold duration.
  dispatchPointer(view, btn, 'pointerdown', { button: 0 });
  expect(events).toEqual([{ stage: 'press', at: Date.now() }]);
  await vi.advanceTimersByTimeAsync(180);
  expect(events).toHaveLength(1);
  dispatchPointer(view, doc, 'pointerup');
  expect(events).toHaveLength(2);
  expect(events[1].stage).toBe('release');
  expect(events[1].at - events[0].at).toBe(180);

  // pressKey holds until keyup and separates press from release + onActivate.
  events.length = 0;
  let activated = 0;
  controller.pressKey(btn, 'Space', () => { activated++; });
  expect(events.map(e => e.stage)).toEqual(['press']);
  expect(activated).toBe(0);
  await vi.advanceTimersByTimeAsync(220);
  expect(events).toHaveLength(1);
  doc.dispatchEvent(Object.assign(new view.Event('keyup', { cancelable: true }), { code: 'Space' }));
  await finishAll();
  expect(events.map(e => e.stage)).toEqual(['press', 'release']);
  expect(events[1].at - events[0].at).toBe(220);
  expect(activated).toBe(1);

  // Reduced-motion mode still fires onPress/onRelease for interactive keyboard actions, and ignores disabled buttons.
  const reducedDom = createMotionDom(true);
  const reducedCtx = createUiFactoryContext(reducedDom.doc, src => src);
  const reducedBtn = popButton(reducedCtx, { label: '开始', tier: 'm', variant: 'primary' });
  reducedDom.root.append(reducedBtn);
  const reducedEvents: string[] = [];
  const reducedController = createPopMotion(reducedDom.root, {
    reducedMotion: () => true,
    onPress: () => reducedEvents.push('press'),
    onRelease: () => reducedEvents.push('release'),
  });
  reducedController.tapKey(reducedBtn);
  reducedController.pressKey(reducedBtn, 'Space', () => reducedEvents.push('activate'));
  expect(reducedEvents).toEqual(['press', 'release', 'press', 'release', 'activate']);
  reducedEvents.length = 0;
  reducedBtn.disabled = true;
  reducedController.tapKey(reducedBtn);
  expect(reducedEvents).toEqual([]);
  reducedController.dispose();
  reducedCtx.dispose();
});
